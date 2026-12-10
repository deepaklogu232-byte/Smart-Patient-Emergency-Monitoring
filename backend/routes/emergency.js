/**
 * routes/emergency.js
 * -----------------------------------------------------------------------------
 * Module 4 & Module 7 REST APIs for Emergency Alerts:
 *   GET    /api/emergency      - List emergency alerts with patient & address info
 *   PATCH  /api/emergency/:id  - Mark alert as Acknowledged or Resolved
 *   DELETE /api/emergency/:id  - Delete an alert record
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db } = require('../database');
const { cleanString, validateAlertStatusUpdate } = require('../utils/validators');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/emergency?status=&patient_id=
router.get('/', (req, res, next) => {
  try {
    const statusFilter = cleanString(req.query.status || '');
    const patientId = cleanString(req.query.patient_id || '').toUpperCase();

    const conditions = [];
    const params = [];

    if (statusFilter) {
      const check = validateAlertStatusUpdate({ status: statusFilter });
      if (!check.valid) return res.status(400).json({ message: check.error });
      conditions.push('ea.status = ?');
      params.push(check.status);
    }

    if (patientId) {
      conditions.push('ea.patient_id = ?');
      params.push(patientId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const alerts = db
      .prepare(
        `SELECT ea.*, p.phone, p.emergency_contact, p.address,
                p.latitude, p.longitude, p.location_updated_at
         FROM emergency_alerts ea
         JOIN patients p ON p.patient_id = ea.patient_id
         ${whereClause}
         ORDER BY
           CASE ea.status WHEN 'Active' THEN 0 WHEN 'Acknowledged' THEN 1 ELSE 2 END,
           ea.id DESC`
      )
      .all(...params);

    res.json({ alerts });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/emergency/:id (supports status: 'Acknowledged' | 'Resolved')
router.patch('/:id', (req, res, next) => {
  try {
    const alertId = cleanString(req.params.id).toUpperCase();
    const statusCheck = validateAlertStatusUpdate(req.body);
    if (!statusCheck.valid) {
      return res.status(400).json({ message: statusCheck.error });
    }

    const existing = db.prepare('SELECT * FROM emergency_alerts WHERE alert_id = ?').get(alertId);
    if (!existing) {
      return res.status(404).json({ message: `Emergency alert ${alertId} was not found.` });
    }

    const nowIso = new Date().toISOString();
    const newStatus = statusCheck.status;

    db.exec('BEGIN');
    try {
      if (newStatus === 'Acknowledged') {
        db.prepare(
          `UPDATE emergency_alerts
           SET status = 'Acknowledged',
               acknowledged_at = COALESCE(acknowledged_at, ?)
           WHERE alert_id = ?`
        ).run(nowIso, alertId);
      } else if (newStatus === 'Resolved') {
        db.prepare(
          `UPDATE emergency_alerts
           SET status = 'Resolved',
               acknowledged_at = COALESCE(acknowledged_at, ?),
               resolved_at = ?
           WHERE alert_id = ?`
        ).run(nowIso, nowIso, alertId);

        const remaining = db
          .prepare(
            `SELECT COUNT(*) AS count
             FROM emergency_alerts
             WHERE patient_id = ? AND status IN ('Active', 'Acknowledged')`
          )
          .get(existing.patient_id);

        if (!remaining || remaining.count === 0) {
          db.prepare(
            `UPDATE devices
             SET emergency_status = 'Normal', emergency_button = 0, updated_at = datetime('now')
             WHERE patient_id = ?`
          ).run(existing.patient_id);
        }
      } else {
        db.prepare("UPDATE emergency_alerts SET status = 'Active' WHERE alert_id = ?").run(alertId);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    const updated = db.prepare('SELECT * FROM emergency_alerts WHERE alert_id = ?').get(alertId);
    broadcastEvent('emergency_updated', { alert: updated });

    res.json({
      message: `Emergency alert ${alertId} marked as ${newStatus}.`,
      alert: updated
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/emergency/:id
router.delete('/:id', requireRole('admin'), (req, res, next) => {
  try {
    const alertId = cleanString(req.params.id).toUpperCase();
    const existing = db.prepare('SELECT * FROM emergency_alerts WHERE alert_id = ?').get(alertId);
    if (!existing) {
      return res.status(404).json({ message: `Emergency alert ${alertId} was not found.` });
    }

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM emergency_alerts WHERE alert_id = ?').run(alertId);

      const remaining = db
        .prepare(
          `SELECT COUNT(*) AS count
           FROM emergency_alerts
           WHERE patient_id = ? AND status IN ('Active', 'Acknowledged')`
        )
        .get(existing.patient_id);

      if (!remaining || remaining.count === 0) {
        db.prepare(
          `UPDATE devices
           SET emergency_status = 'Normal', emergency_button = 0, updated_at = datetime('now')
           WHERE patient_id = ?`
        ).run(existing.patient_id);
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    broadcastEvent('emergency_updated', { deleted: alertId });
    res.json({ message: `Emergency alert ${alertId} deleted.` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
