/**
 * backend/middleware/auth.js
 * -----------------------------------------------------------------------------
 * Secure staff password hashing (scrypt), HMAC-signed HttpOnly session cookies,
 * SQLite-backed session lookup/revocation, and Role-Based Access Control (RBAC).
 * -----------------------------------------------------------------------------
 */

const crypto = require('node:crypto');
const { db } = require('../database');
const { SESSION_SECRET, SESSION_TTL_HOURS, IS_PRODUCTION } = require('../config/env');

const SESSION_COOKIE_NAME = 'hms_staff_session';
const VALID_STAFF_ROLES = ['admin', 'doctor', 'nurse'];

/**
 * Hashes a plain-text password with a random 16-byte salt using scrypt.
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Constant-time password verification against stored `salt:hash`.
 */
function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(rawToken) {
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');
  return `${rawToken}.${sig}`;
}

function verifySignedToken(cookieValue) {
  if (!cookieValue || typeof cookieValue !== 'string' || !cookieValue.includes('.')) return null;
  const parts = cookieValue.split('.');
  if (parts.length !== 2) return null;
  const [rawToken, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(rawToken).digest('hex');

  const bufA = Buffer.from(providedSig, 'utf8');
  const bufB = Buffer.from(expectedSig, 'utf8');
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  return rawToken;
}

function hashSessionToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = decodeURIComponent(pair.slice(idx + 1).trim());
    if (key) result[key] = val;
  }
  return result;
}

/**
 * Creates a persistent session in SQLite and attaches an HttpOnly cookie.
 */
function createStaffSession(req, res, userId) {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAtIso = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

  db.prepare(
    `INSERT INTO staff_sessions (token_hash, user_id, expires_at)
     VALUES (?, ?, ?)`
  ).run(tokenHash, userId, expiresAtIso);

  const signed = signToken(rawToken);
  const useSecure = IS_PRODUCTION || req.secure || req.get('x-forwarded-proto') === 'https';

  res.cookie(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(useSecure),
    maxAge: SESSION_TTL_HOURS * 3600 * 1000,
    path: '/'
  });
}

function clearStaffSession(req, res) {
  const cookies = parseCookies(req);
  const rawToken = verifySignedToken(cookies[SESSION_COOKIE_NAME]);
  if (rawToken) {
    db.prepare('DELETE FROM staff_sessions WHERE token_hash = ?').run(hashSessionToken(rawToken));
  }
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
}

/**
 * Resolves the currently authenticated staff user from cookie + SQLite session,
 * or returns null if unauthenticated / expired.
 */
function getAuthenticatedStaffUser(req) {
  const cookies = parseCookies(req);
  const rawToken = verifySignedToken(cookies[SESSION_COOKIE_NAME]);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.full_name, u.role, u.is_active, s.expires_at
       FROM staff_sessions s
       JOIN staff_users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row) return null;

  if (!row.is_active || Date.parse(row.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM staff_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    role: row.role
  };
}

/**
 * Middleware: Requires an active staff login session.
 */
function requireAuth(req, res, next) {
  const user = getAuthenticatedStaffUser(req);
  if (!user) {
    return res.status(401).json({ message: 'Staff authentication required. Please log in.' });
  }
  req.user = user;
  next();
}

/**
 * Middleware: Enforces Role-Based Access Control (RBAC).
 * @param {...string} allowedRoles
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Staff authentication required.' });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Access denied for role "${req.user.role}". Required role: ${allowedRoles.join(' or ')}.`
      });
    }
    next();
  };
}

module.exports = {
  SESSION_COOKIE_NAME,
  VALID_STAFF_ROLES,
  hashPassword,
  verifyPassword,
  createStaffSession,
  clearStaffSession,
  getAuthenticatedStaffUser,
  requireAuth,
  requireRole
};
