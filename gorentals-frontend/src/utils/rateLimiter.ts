// src/utils/rateLimiter.ts
// ─────────────────────────────────────────────────────────────────────────────
// GoRentals Production-Grade Supabase-backed Distributed Rate Limiter
// Handles IP-based and User-based request limiting in serverless environments.
// ─────────────────────────────────────────────────────────────────────────────
import { createClient } from '@supabase/supabase-js';
import { SENSITIVE_ROUTES } from '@/lib/rateLimitConfig';

interface LimitRule {
  limit: number;
  windowMs: number;
}

// Route-specific limits configuration
const ROUTE_RULES: Record<string, LimitRule> = {
  '/login':            { limit: 5,  windowMs: 60 * 1000 },
  '/signup':           { limit: 3,  windowMs: 60 * 1000 },
  '/api/auth':         { limit: 5,  windowMs: 60 * 1000 },
  '/forgot-password':  { limit: 3,  windowMs: 60 * 1000 },
  '/reset-password':   { limit: 5,  windowMs: 60 * 1000 },
  '/api/payments':     { limit: 10, windowMs: 60 * 1000 },
  '/api/disputes':     { limit: 5,  windowMs: 60 * 1000 },
  '/api/owner/onboarding': { limit: 30, windowMs: 60 * 1000 },
  '/api/owner/onboarding/verify-gstin': { limit: 10, windowMs: 60 * 1000 },
  '/api/owner/onboarding/verify-bank':  { limit: 10, windowMs: 60 * 1000 },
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

// Circuit-breaker state
let dbFailureCount = 0;
let circuitOpenUntil = 0;

function circuitBreakerFallback(isSensitive: boolean, rule: LimitRule): RateLimitResult {
  return {
    isBlocked: isSensitive, // fail-closed for sensitive routes during DB down, fail-open for others
    limit: rule.limit,
    remaining: 0,
    retryAfterSeconds: isSensitive ? 30 : 0,
  };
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
  const isSensitive = SENSITIVE_ROUTES.some(route => pathname.startsWith(route) || pathname === route);

  // Check if circuit breaker is open or environment variables are missing
  if (Date.now() < circuitOpenUntil || !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return circuitBreakerFallback(isSensitive, rule);
  }

  // Initialize service client
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  try {
    const windowSeconds = Math.ceil(rule.windowMs / 1000);
    const { data, error } = await supabase.rpc('check_and_increment_rate_limit', {
      p_key: clientKey,
      p_limit: rule.limit,
      p_window_seconds: windowSeconds,
    });

    if (error || !data || data.length === 0) {
      throw error || new Error('No data returned from rate limiter RPC');
    }

    dbFailureCount = 0; // Reset failure counter on success

    const result = data[0];
    const allowed = !result.is_blocked;
    const count = result.current_count;
    const remaining = Math.max(0, rule.limit - count);
    const retryAfterSeconds = allowed ? 0 : windowSeconds;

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
    dbFailureCount++;
    console.error(`[RateLimiter] Database rate limiting RPC failed (fail count: ${dbFailureCount}):`, err);

    if (dbFailureCount >= 3) {
      circuitOpenUntil = Date.now() + 30000; // Open circuit for 30 seconds
      console.warn('[RateLimiter] Circuit breaker opened! Falling back to circuitBreakerFallback for 30s.');
    }

    return circuitBreakerFallback(isSensitive, rule);
  }
}
