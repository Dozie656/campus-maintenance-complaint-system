import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

/*
 * Rate limiting is optional infrastructure: the Upstash REST credentials only
 * exist in deployed environments. The client is therefore built on first use
 * rather than at module load, because this module is imported by the complaint
 * and auth routes and a top-level throw took the whole submission surface down
 * (500 on POST /api/complaints) anywhere without Redis.
 */

const LIMITS = {
  complaintSubmit: { window: "60 s", max: 10 },
  auth: { window: "60 s", max: 5 },
  aiTriage: { window: "60 s", max: 3 },
  adminApi: { window: "60 s", max: 60 },
} as const;

export type RateLimitKey = keyof typeof LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  reset: number;
}

interface RateLimiter {
  limit: (identifier: string) => Promise<{ success: boolean; remaining: number; reset: number }>;
}

let limiters: Record<RateLimitKey, RateLimiter> | null = null;

function readLimiters(): Record<RateLimitKey, RateLimiter> | null {
  if (limiters) return limiters;
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!redisUrl || !redisToken) return null;
  const redis = new Redis({ url: redisUrl, token: redisToken });
  const built = {} as Record<RateLimitKey, RateLimiter>;
  for (const key of Object.keys(LIMITS) as RateLimitKey[]) {
    const { window, max } = LIMITS[key];
    built[key] = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(max, window),
      analytics: true,
    });
  }
  limiters = built;
  return limiters;
}

export async function checkRateLimit(
  key: RateLimitKey,
  identifier: string,
): Promise<RateLimitResult> {
  const limiter = readLimiters()?.[key];
  // No Redis configured: nothing to throttle against, so allow the request.
  if (!limiter) {
    return { allowed: true, remaining: LIMITS[key].max, reset: 0 };
  }
  const result = await limiter.limit(identifier);
  return {
    allowed: result.success,
    remaining: result.remaining,
    reset: result.reset,
  };
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": result.remaining.toString(),
    "X-RateLimit-Remaining": result.remaining.toString(),
    "X-RateLimit-Reset": result.reset.toString(),
  };
}