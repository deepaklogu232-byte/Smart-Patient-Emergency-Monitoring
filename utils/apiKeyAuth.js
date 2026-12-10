/**
 * utils/apiKeyAuth.js
 * -----------------------------------------------------------------------------
 * Separate device authentication middleware for Raspberry Pi Pico W endpoints.
 * Reads RP2040_API_KEY strictly from environment variables (never hardcoded).
 * Uses constant-time comparison (`crypto.timingSafeEqual`).
 * -----------------------------------------------------------------------------
 */

const crypto = require('node:crypto');
const { getRp2040ApiKey } = require('../config/env');

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Express middleware verifying `x-api-key` or `Authorization: Bearer <key>`.
 */
function requireRp2040ApiKey(req, res, next) {
  const configuredKey = getRp2040ApiKey();
  if (!configuredKey) {
    return res.status(503).json({
      message: 'Device API authentication is not configured on the server (missing RP2040_API_KEY).'
    });
  }

  const headerKey = req.get('x-api-key');
  const authHeader = req.get('authorization');
  const bearerKey = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const providedKey = (headerKey || bearerKey || '').trim();

  if (!providedKey) {
    return res.status(401).json({
      message: 'Missing device API key. Provide it in the "x-api-key" header.'
    });
  }

  if (!safeEqual(providedKey, configuredKey)) {
    return res.status(403).json({
      message: 'Invalid device API key.'
    });
  }

  next();
}

module.exports = {
  requireRp2040ApiKey
};
