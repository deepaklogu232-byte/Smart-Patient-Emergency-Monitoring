/**
 * config/env.js
 * -----------------------------------------------------------------------------
 * Centralized runtime configuration loaded from environment variables.
 * Never stores hardcoded secrets, passwords, or API keys in source code.
 * -----------------------------------------------------------------------------
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;

// Persistent SQLite storage path (e.g., /var/data/hospital.db on Render Disk)
const DEFAULT_DB_PATH = path.join(__dirname, '..', 'db', 'hospital.db');
const DB_PATH = path.resolve(process.env.DB_PATH || DEFAULT_DB_PATH);

// Ensure parent directory exists (critical for newly mounted persistent disks)
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

// Staff session signing secret:
// - In production, SESSION_SECRET must be set via environment variable.
// - In local dev/test, generate a fresh ephemeral secret per process if omitted.
let sessionSecret = process.env.SESSION_SECRET || '';
if (!sessionSecret) {
  if (IS_PRODUCTION) {
    throw new Error('FATAL: SESSION_SECRET environment variable must be set in production.');
  }
  sessionSecret = crypto.randomBytes(32).toString('hex');
}

// Parse comma-separated CORS allowlist (e.g., "https://my-app.onrender.com")
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function getRp2040ApiKey() {
  return (process.env.RP2040_API_KEY || '').trim();
}

module.exports = {
  NODE_ENV,
  IS_PRODUCTION,
  PORT,
  DB_PATH,
  SESSION_SECRET: sessionSecret,
  SESSION_TTL_HOURS: Number(process.env.SESSION_TTL_HOURS) || 12,
  ALLOWED_ORIGINS: allowedOrigins,
  INITIAL_ADMIN_USERNAME: (process.env.INITIAL_ADMIN_USERNAME || '').trim(),
  INITIAL_ADMIN_PASSWORD: process.env.INITIAL_ADMIN_PASSWORD || '',
  getRp2040ApiKey
};
