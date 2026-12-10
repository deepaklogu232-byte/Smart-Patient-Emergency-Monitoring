/**
 * utils/security.js
 * -----------------------------------------------------------------------------
 * Production security headers, CORS allowlist middleware, and sliding-window
 * rate limiter for authentication & device endpoints.
 * -----------------------------------------------------------------------------
 */

const cors = require('cors');
const { IS_PRODUCTION, ALLOWED_ORIGINS } = require('../config/env');

/**
 * Sets defensive HTTP response headers.
 */
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self)');
  if (IS_PRODUCTION) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

/**
 * Configures CORS using an explicit origin allowlist.
 * Requests with no `Origin` header (e.g., Pico W HTTP client, curl, same-origin
 * page loads) are permitted; browser cross-origin requests must match the
 * allowlist (`ALLOWED_ORIGINS` in production, or localhost in development).
 */
function createCorsMiddleware() {
  return cors({
    origin(origin, callback) {
      if (!origin) {
        return callback(null, true);
      }

      if (ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }

      if (!IS_PRODUCTION && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }

      const err = new Error(`CORS policy blocked origin: ${origin}`);
      err.status = 403;
      return callback(err);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key']
  });
}

/**
 * Lightweight in-memory rate limiter for auth & telemetry endpoints.
 */
function createRateLimiter({ windowMs = 60_000, maxRequests = 60, message = 'Too many requests, please try again later.' } = {}) {
  const hits = new Map();

  // Periodically prune expired entries to avoid unbounded memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now > entry.resetAt) hits.delete(key);
    }
  }, windowMs);
  if (cleanupTimer.unref) cleanupTimer.unref();

  return (req, res, next) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    let entry = hits.get(key);

    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;
    if (entry.count > maxRequests) {
      return res.status(429).json({ message });
    }
    next();
  };
}

module.exports = {
  securityHeaders,
  createCorsMiddleware,
  createRateLimiter
};
