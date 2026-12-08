import { isIP } from 'node:net';

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
};

type Bucket = {
  count: number;
  resetAt: number;
};

type RateLimitOptions = {
  key: string;
  limit: number;
  windowMs: number;
};

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 5_000;

function cleanupExpiredBuckets(now: number) {
  if (buckets.size < MAX_BUCKETS) return;

  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function getClientIp(request: Request) {
  // Other hosts must explicitly configure a header overwritten by their trusted proxy.
  // Never expose the origin directly when TRUSTED_PROXY_IP_HEADER is enabled.
  const header = process.env.VERCEL === '1' ? 'x-vercel-forwarded-for' : process.env.TRUSTED_PROXY_IP_HEADER;
  if (!header) return 'unknown';
  const value = request.headers.get(header)?.trim();
  if (!value || value.includes('%') || !isIP(value)) return 'unknown';
  // Normalize equivalent IPv6 spellings so they cannot create fresh buckets.
  return isIP(value) === 6 ? new URL(`http://[${value}]/`).hostname.slice(1, -1) : value;
}

export function rateLimit({ key, limit, windowMs }: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  cleanupExpiredBuckets(now);

  const current = buckets.get(key);

  if (!current || current.resetAt <= now) {
    if (!current && buckets.size >= MAX_BUCKETS) {
      return { allowed: false, limit, remaining: 0, resetAt: now + windowMs };
    }
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });

    return {
      allowed: true,
      limit,
      remaining: limit - 1,
      resetAt,
    };
  }

  current.count = Math.min(current.count + 1, limit + 1);
  buckets.set(key, current);

  return {
    allowed: current.count <= limit,
    limit,
    remaining: Math.max(0, limit - current.count),
    resetAt: current.resetAt,
  };
}

export function getRateLimitHeaders(result: RateLimitResult) {
  return {
    'Cache-Control': 'no-store',
    'X-RateLimit-Limit': String(result.limit),
    'X-RateLimit-Remaining': String(result.remaining),
    'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
    ...(!result.allowed ? { 'Retry-After': String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))) } : {}),
  };
}
