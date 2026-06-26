// src/utils/rateLimiter.ts
// ─────────────────────────────────────────────────────────────────────────────
// GoRentals Production-Grade Sliding Window Rate Limiter
// Handles IP-based and User-based request limiting with precise Retry-After header calculations.
// ─────────────────────────────────────────────────────────────────────────────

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

interface ClientRecord {
  timestamps: number[];
}

// In-memory request store. In serverless, this is local to the container instance.
const memoryStore = new Map<string, ClientRecord>();

// Cleanup stale records periodically (every 5 minutes)
if (typeof setInterval !== 'undefined') {
  setInterval(() => {
    const now = Date.now();
    for (const [key, record] of memoryStore.entries()) {
      // Find maximum window across all rules to clean up stale entries safely
      const maxWindow = 60 * 1000;
      const validTimestamps = record.timestamps.filter(t => now - t < maxWindow);
      if (validTimestamps.length === 0) {
        memoryStore.delete(key);
      } else {
        record.timestamps = validTimestamps;
      }
    }
  }, 5 * 60 * 1000);
}

export interface RateLimitResult {
  isBlocked: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Perform rate limit check for a given request.
 * 
 * @param ip Client IP Address
 * @param userId Authenticated User ID (if available)
 * @param pathname Request path (e.g. /api/auth/login)
 */
export function checkRateLimit(
  ip: string,
  userId: string | undefined,
  pathname: string
): RateLimitResult {
  const now = Date.now();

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

  let record = memoryStore.get(clientKey);
  if (!record) {
    record = { timestamps: [] };
    memoryStore.set(clientKey, record);
  }

  // Filter out timestamps outside the sliding window
  record.timestamps = record.timestamps.filter(t => now - t < rule.windowMs);

  const requestCount = record.timestamps.length;

  if (requestCount >= rule.limit) {
    // Client has exceeded limit
    const oldestTimestamp = record.timestamps[0];
    const msUntilExpiry = rule.windowMs - (now - oldestTimestamp);
    const retryAfterSeconds = Math.max(1, Math.ceil(msUntilExpiry / 1000));

    // Log abuse
    console.warn(
      `[RateLimiter] ABUSE DETECTED: key=${clientKey} route=${pathname} ip=${ip} count=${requestCount + 1} limit=${rule.limit} retryAfter=${retryAfterSeconds}s`
    );

    return {
      isBlocked: true,
      limit: rule.limit,
      remaining: 0,
      retryAfterSeconds,
    };
  }

  // Allow request and add timestamp to sliding window
  record.timestamps.push(now);

  return {
    isBlocked: false,
    limit: rule.limit,
    remaining: rule.limit - record.timestamps.length,
    retryAfterSeconds: 0,
  };
}
