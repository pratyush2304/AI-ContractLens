import type { NextFunction, Request, Response } from 'express';

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();

export function checkRateLimit(
  namespace: string,
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const fullKey = `${namespace}:${key}`;
  const entry = buckets.get(fullKey) ?? { timestamps: [] };
  entry.timestamps = entry.timestamps.filter((ts) => ts > cutoff);

  if (entry.timestamps.length >= maxRequests) {
    const oldest = entry.timestamps[0] ?? now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(fullKey, entry);
    return { allowed: false, retryAfterSeconds };
  }

  entry.timestamps.push(now);
  buckets.set(fullKey, entry);
  return { allowed: true };
}

export function createIpRateLimitMiddleware(options: {
  namespace: string;
  maxRequests: number;
  windowMs: number;
  keyFn?: (req: Request) => string;
  message?: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const identity = options.keyFn ? options.keyFn(req) : req.ip || 'unknown-ip';
    const result = checkRateLimit(
      options.namespace,
      identity,
      options.maxRequests,
      options.windowMs
    );
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error:
          options.message ||
          `Too many requests. Please wait ${result.retryAfterSeconds} seconds and try again.`,
      });
      return;
    }
    next();
  };
}

export function resetRateLimitsForTests(): void {
  buckets.clear();
}
