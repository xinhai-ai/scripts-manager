import { isTrustProxyEnabled } from '@/lib/env';

interface Bucket {
  timestamps: number[];
  blockedUntil?: number;
}

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  blockDurationMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const MAX_BUCKETS = 10_000;
const globalForRateLimit = globalThis as unknown as {
  rateLimitStore?: Map<string, Bucket>;
};

function getStore(): Map<string, Bucket> {
  if (!globalForRateLimit.rateLimitStore) {
    globalForRateLimit.rateLimitStore = new Map<string, Bucket>();
  }
  return globalForRateLimit.rateLimitStore;
}

function pruneStore(store: Map<string, Bucket>, now: number, maxWindowMs: number): void {
  if (store.size <= MAX_BUCKETS) return;
  for (const [key, bucket] of store.entries()) {
    const lastTs = bucket.timestamps[bucket.timestamps.length - 1] ?? 0;
    const blockExpired = !bucket.blockedUntil || bucket.blockedUntil <= now;
    if (blockExpired && now - lastTs > maxWindowMs) {
      store.delete(key);
    }
    if (store.size <= MAX_BUCKETS * 0.8) break;
  }
}

export function checkRateLimit(
  key: string,
  options: RateLimitOptions,
  now: number = Date.now()
): RateLimitResult {
  const store = getStore();
  pruneStore(store, now, Math.max(options.windowMs, options.blockDurationMs ?? 0));

  const bucket = store.get(key) ?? { timestamps: [] };

  if (bucket.blockedUntil && bucket.blockedUntil > now) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil((bucket.blockedUntil - now) / 1000),
    };
  }

  const windowStart = now - options.windowMs;
  bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

  if (bucket.timestamps.length >= options.limit) {
    if (options.blockDurationMs) {
      bucket.blockedUntil = now + options.blockDurationMs;
    }
    store.set(key, bucket);
    const oldest = bucket.timestamps[0] ?? now;
    const retryMs = options.blockDurationMs
      ? options.blockDurationMs
      : Math.max(1000, oldest + options.windowMs - now);

    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(retryMs / 1000),
    };
  }

  bucket.timestamps.push(now);
  bucket.blockedUntil = undefined;
  store.set(key, bucket);

  return {
    allowed: true,
    remaining: Math.max(0, options.limit - bucket.timestamps.length),
    retryAfterSeconds: 0,
  };
}

export function resetRateLimit(key: string): void {
  getStore().delete(key);
}

const VALID_IP_REGEX = /^[0-9a-fA-F:.]{2,45}$/;

export function sanitizeIp(candidate: string | null | undefined): string {
  if (!candidate) return 'unknown';
  const trimmed = candidate.trim();
  if (!VALID_IP_REGEX.test(trimmed)) return 'unknown';
  return trimmed;
}

export function extractClientIp(headers: Headers): string {
  if (!isTrustProxyEnabled()) {
    return 'direct';
  }

  const realIp = headers.get('x-real-ip');
  if (realIp) {
    const parsed = sanitizeIp(realIp);
    if (parsed !== 'unknown') return parsed;
  }

  const forwardedFor = headers.get('x-forwarded-for');
  if (forwardedFor) {
    const first = forwardedFor.split(',')[0];
    const parsed = sanitizeIp(first);
    if (parsed !== 'unknown') return parsed;
  }

  return 'unknown';
}
