import { type Request, type Response, type NextFunction } from "express";

interface RateRecord {
  count: number;
  resetAt: number;
}

/**
 * Creates a lightweight in-memory rate limiter keyed by client IP.
 * Bypassed under Jest tests so automated test suites remain deterministic.
 */
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const store = new Map<string, RateRecord>();

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.JEST_WORKER_ID) {
      next();
      return;
    }

    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const record = store.get(key);

    if (!record || now > record.resetAt) {
      store.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (record.count >= maxRequests) {
      res.status(429).json({
        message: "Too many requests. Please wait a moment and try again.",
      });
      return;
    }

    record.count += 1;
    next();
  };
}

export const sendOtpLimiter = createRateLimiter(5, 60_000);
export const verifyOtpLimiter = createRateLimiter(10, 60_000);

