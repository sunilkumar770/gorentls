// src/utils/rateLimiter.ts
// ─────────────────────────────────────────────────────────────────────────────
// GoRentals Production-Grade Supabase-backed Distributed Rate Limiter
// Handles IP-based and User-based request limiting in serverless environments.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from '@supabase/supabase-js';

interface LimitRule {
  limit: number;
  windowMs: number;
}

// Route-specific limits configuration
const ROUTE_RULES: Record<string, LimitRule> = {
  '/login':            { limit: 5,  windowMs: 60 * 1000 },
  '/signup':           { limit: 3,  windowMs: 60 * 1000 },
  '/api/auth':         { limit: 5,  windowMs: 60 * 1000 },
  '/api/payments':     { limit: 10, windowMs: 60 * 1000 },
  '/api/disputes':     { limit: 5,  windowMs: 60 * 1000 },
  '/api/webhooks':     { limit: 30, windowMs: 60 * 1000 },
  '/contact':          { limit: 3,  windowMs: 60 * 1000 },
  '/otp':              { limit: 3,  windowMs: 60 * 1000 },
  'default':           { limit: 60, windowMs: 60 * 1000 },
};

export interface RateLimitResult {
  isBlocked: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Perform distributed rate limit check for a given request via Supabase RPC.
 * 
 * @param ip Client IP Address
 * @param userId Authenticated User ID (if available)
 * @param pathname Request path (e.g. /api/auth/login)
 */
export async function checkRateLimit(
  ip: string,
  userId: string | undefined,
  pathname: string
): Promise<RateLimitResult> {
  // Find matching rule based on path prefix matching
  let ruleKey = 'default';
  for (const prefix of Object.keys(ROUTE_RULES)) {
    if (prefix !== 'default' && pathname.startsWith(prefix)) {
      ruleKey = prefix;
      break;
    }
  }
  const rule = ROUTE_RULES[ruleKey];

  // Identify client using User ID first (if authenticated) or IP address as fallback
  const clientKey = userId ? `user:${userId}:${ruleKey}` : `ip:${ip}:${ruleKey}`;
  const windowStart = new Date(Date.now() - rule.windowMs).toISOString();

  // Initialize service client
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  try {
    const { data, error } = await supabase.rpc('check_and_increment_rate_limit', {
      p_key: clientKey,
      p_limit: rule.limit,
      p_window_start: windowStart,
    });

    if (error || !data) {
      console.error('[RateLimiter] Database rate limiting RPC failed:', error);
      const isSensitive = pathname.startsWith('/login') ||
                          pathname.startsWith('/signup') ||
                          pathname.startsWith('/api/auth') ||
                          pathname.startsWith('/otp') ||
                          pathname.startsWith('/checkout') ||
                          pathname.startsWith('/api/payments');
      // Fail-closed for sensitive endpoints (prevent brute force/abuse), fail-open for others
      return {
        isBlocked: isSensitive,
        limit: rule.limit,
        remaining: 0,
        retryAfterSeconds: isSensitive ? 60 : 0,
      };
    }

    const allowed = data.allowed as boolean;
    const count = data.count as number;
    const remaining = Math.max(0, rule.limit - count);
    const retryAfterSeconds = allowed ? 0 : Math.max(1, Math.ceil(rule.windowMs / 1000));

    if (!allowed) {
      console.warn(
        `[RateLimiter] ABUSE DETECTED: key=${clientKey} route=${pathname} ip=${ip} count=${count} limit=${rule.limit} retryAfter=${retryAfterSeconds}s`
      );
    }

    return {
      isBlocked: !allowed,
      limit: rule.limit,
      remaining,
      retryAfterSeconds,
    };
  } catch (err) {
    console.error('[RateLimiter] Unexpected error:', err);
    const isSensitive = pathname.startsWith('/login') ||
                        pathname.startsWith('/signup') ||
                        pathname.startsWith('/api/auth') ||
                        pathname.startsWith('/otp') ||
                        pathname.startsWith('/checkout') ||
                        pathname.startsWith('/api/payments');
    // Fail-closed for sensitive endpoints (prevent brute force/abuse), fail-open for others
    return {
      isBlocked: isSensitive,
      limit: rule.limit,
      remaining: 0,
      retryAfterSeconds: isSensitive ? 60 : 0,
    };
  }
}
