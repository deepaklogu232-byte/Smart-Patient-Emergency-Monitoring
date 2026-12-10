/**
 * routes/auth.js
 * -----------------------------------------------------------------------------
 * Staff Authentication & Role-Based Access Control (RBAC) Management Routes:
 *   GET   /api/auth/status    - Check current session & whether initial setup is needed
 *   POST  /api/auth/setup     - One-time initial Admin setup when 0 staff users exist
 *   POST  /api/auth/login     - Authenticate staff user and set HttpOnly cookie
 *   POST  /api/auth/logout    - Revoke session and clear cookie
 *   GET   /api/auth/me        - Fetch logged-in user profile
 *   GET   /api/auth/users     - [Admin] List staff accounts
 *   POST  /api/auth/users     - [Admin] Create new staff account (admin/doctor/nurse)
 *   PATCH /api/auth/users/:id - [Admin] Update staff role or active status
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db } = require('../database');
const { cleanString } = require('../utils/validators');
const {
  VALID_STAFF_ROLES,
  hashPassword,
  verifyPassword,
  createStaffSession,
  clearStaffSession,
  getAuthenticatedStaffUser,
  requireAuth,
  requireRole
} = require('../middleware/auth');

const router = express.Router();

function validateCredentials({ username, password, full_name, role }, requireProfile = false) {
  const errors = {};
  const cleanUser = cleanString(username || '').toLowerCase();
  const cleanName = cleanString(full_name || '');

  if (!cleanUser || !/^[a-z0-9._-]{3,40}$/.test(cleanUser)) {
    errors.username = 'Username must be 3 to 40 characters (letters, numbers, ., _, -).';
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    errors.password = 'Password must be between 8 and 128 characters.';
  }
  if (requireProfile) {
    if (!cleanName || cleanName.length < 2 || cleanName.length > 80) {
      errors.full_name = 'Full name must be between 2 and 80 characters.';
    }
    if (role && !VALID_STAFF_ROLES.includes(role)) {
      errors.role = `Role must be one of: ${VALID_STAFF_ROLES.join(', ')}.`;
    }
  }
  return {
    valid: Object.keys(errors).length === 0,
    errors,
    username: cleanUser,
    full_name: cleanName
  };
}

// GET /api/auth/status
router.get('/status', (req, res, next) => {
  try {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM staff_users').get();
    const setupRequired = !countRow || countRow.count === 0;
    const user = getAuthenticatedStaffUser(req);

    res.json({
      setupRequired,
      authenticated: Boolean(user),
      user
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/setup (Only allowed when zero staff accounts exist)
router.post('/setup', (req, res, next) => {
  try {
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM staff_users').get();
    if (countRow && countRow.count > 0) {
      return res.status(403).json({
        message: 'Initial admin setup is already complete. Please sign in.'
      });
    }

    const check = validateCredentials(req.body || {}, true);
    if (!check.valid) {
      return res.status(400).json({ message: 'Invalid setup details.', errors: check.errors });
    }

    const hash = hashPassword(req.body.password);
    const result = db
      .prepare(
        `INSERT INTO staff_users (username, full_name, role, password_hash, is_active)
         VALUES (?, ?, 'admin', ?, 1)`
      )
      .run(check.username, check.full_name, hash);

    const created = db
      .prepare('SELECT id, username, full_name, role FROM staff_users WHERE id = ?')
      .get(result.lastInsertRowid);

    createStaffSession(req, res, created.id);
    res.status(201).json({
      message: 'Initial administrator account created and signed in.',
      user: created
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post('/login', (req, res, next) => {
  try {
    const username = cleanString((req.body && req.body.username) || '').toLowerCase();
    const password = req.body && typeof req.body.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      return res.status(400).json({ message: 'Username and password are required.' });
    }

    const user = db
      .prepare('SELECT id, username, full_name, role, password_hash, is_active FROM staff_users WHERE username = ?')
      .get(username);

    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ message: 'Invalid username or password.' });
    }

    if (!user.is_active) {
      return res.status(403).json({ message: 'This staff account is deactivated. Contact an administrator.' });
    }

    createStaffSession(req, res, user.id);

    res.json({
      message: `Signed in as ${user.full_name} (${user.role}).`,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  clearStaffSession(req, res);
  res.json({ message: 'Logged out successfully.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// GET /api/auth/users [Admin Only]
router.get('/users', requireAuth, requireRole('admin'), (req, res, next) => {
  try {
    const users = db
      .prepare('SELECT id, username, full_name, role, is_active, created_at FROM staff_users ORDER BY id ASC')
      .all();
    res.json({ users });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/users [Admin Only]
router.post('/users', requireAuth, requireRole('admin'), (req, res, next) => {
  try {
    const requestedRole = cleanString((req.body && req.body.role) || 'nurse').toLowerCase();
    const check = validateCredentials({ ...(req.body || {}), role: requestedRole }, true);

    if (!check.valid) {
      return res.status(400).json({ message: 'Invalid staff account details.', errors: check.errors });
    }

    const existing = db.prepare('SELECT id FROM staff_users WHERE username = ?').get(check.username);
    if (existing) {
      return res.status(409).json({
        message: 'Username already exists.',
        errors: { username: 'This username is already taken.' }
      });
    }

    const result = db
      .prepare(
        `INSERT INTO staff_users (username, full_name, role, password_hash, is_active)
         VALUES (?, ?, ?, ?, 1)`
      )
      .run(check.username, check.full_name, requestedRole, hashPassword(req.body.password));

    const created = db
      .prepare('SELECT id, username, full_name, role, is_active, created_at FROM staff_users WHERE id = ?')
      .get(result.lastInsertRowid);

    res.status(201).json({
      message: `Staff user ${created.username} (${created.role}) created.`,
      user: created
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/auth/users/:id [Admin Only]
router.patch('/users/:id', requireAuth, requireRole('admin'), (req, res, next) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ message: 'Invalid user ID.' });
    }

    const existing = db.prepare('SELECT id, username, role, is_active FROM staff_users WHERE id = ?').get(targetId);
    if (!existing) {
      return res.status(404).json({ message: 'Staff user not found.' });
    }

    const newRole = req.body && req.body.role ? cleanString(req.body.role).toLowerCase() : existing.role;
    if (!VALID_STAFF_ROLES.includes(newRole)) {
      return res.status(400).json({ message: `Role must be one of: ${VALID_STAFF_ROLES.join(', ')}.` });
    }

    const newActive =
      req.body && req.body.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

    if (targetId === req.user.id && (!newActive || newRole !== 'admin')) {
      return res.status(400).json({ message: 'You cannot deactivate yourself or remove your own admin role.' });
    }

    db.prepare('UPDATE staff_users SET role = ?, is_active = ? WHERE id = ?').run(newRole, newActive, targetId);
    if (!newActive) {
      db.prepare('DELETE FROM staff_sessions WHERE user_id = ?').run(targetId);
    }

    const updated = db
      .prepare('SELECT id, username, full_name, role, is_active, created_at FROM staff_users WHERE id = ?')
      .get(targetId);

    res.json({ message: `Updated ${updated.username}.`, user: updated });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
