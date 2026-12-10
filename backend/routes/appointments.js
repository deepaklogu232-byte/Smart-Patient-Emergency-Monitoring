/**
 * routes/appointments.js
 * -----------------------------------------------------------------------------
 * REST API routes for Appointment Booking and Management:
 *   GET    /api/appointments                       - List/search/filter visits
 *   POST   /api/appointments                       - Book a new appointment
 *   PUT    /api/appointments/:appointmentId        - Edit appointment details
 *   PATCH  /api/appointments/:appointmentId/status - Update appointment status
 *   PATCH  /api/appointments/:appointmentId/cancel - Cancel an appointment
 *   DELETE /api/appointments/:appointmentId        - Delete appointment record
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db, getNextAppointmentId } = require('../database');
const {
  cleanString,
  validateAppointmentPayload,
  validateAppointmentStatus
} = require('../utils/validators');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/appointments?search=...&status=...
router.get('/', (req, res, next) => {
  try {
    const search = cleanString(req.query.search || '');
    const status = cleanString(req.query.status || '');

    const conditions = [];
    const params = [];

    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        `(appointment_id LIKE ? COLLATE NOCASE
          OR patient_id LIKE ? COLLATE NOCASE
          OR patient_name LIKE ? COLLATE NOCASE
          OR doctor_name LIKE ? COLLATE NOCASE
          OR department LIKE ? COLLATE NOCASE
          OR reason LIKE ? COLLATE NOCASE)`
      );
      params.push(pattern, pattern, pattern, pattern, pattern, pattern);
    }

    if (status) {
      const statusCheck = validateAppointmentStatus(status);
      if (!statusCheck.valid) {
        return res.status(400).json({ message: statusCheck.error });
      }
      conditions.push('status = ?');
      params.push(statusCheck.status);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const appointments = db
      .prepare(
        `SELECT id, appointment_id, patient_id, patient_name, department, doctor_name,
                appointment_date, reason, status, is_demo, created_at, updated_at
         FROM appointments
         ${whereClause}
         ORDER BY appointment_date DESC, id DESC`
      )
      .all(...params);

    res.json({ appointments });
  } catch (err) {
    next(err);
  }
});

// POST /api/appointments
router.post('/', (req, res, next) => {
  try {
    const { valid, errors, data } = validateAppointmentPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        message: 'Please fix the validation errors in the appointment form.',
        errors
      });
    }

    const patient = db
      .prepare('SELECT patient_id, full_name FROM patients WHERE patient_id = ?')
      .get(data.patient_id);

    if (!patient) {
      return res.status(404).json({
        message: `Patient ID ${data.patient_id} does not exist. Register the patient first.`,
        errors: { patient_id: `No registered patient found with ID ${data.patient_id}.` }
      });
    }

    const appointmentId = getNextAppointmentId();

    db.prepare(
      `INSERT INTO appointments (
         appointment_id, patient_id, patient_name, department, doctor_name,
         appointment_date, reason, status, is_demo
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', 0)`
    ).run(
      appointmentId,
      patient.patient_id,
      data.patient_name || patient.full_name,
      data.department,
      data.doctor_name,
      data.appointment_date,
      data.reason
    );

    const created = db
      .prepare('SELECT * FROM appointments WHERE appointment_id = ?')
      .get(appointmentId);

    broadcastEvent('patient_changed', { action: 'appointment_created', appointment_id: appointmentId });

    res.status(201).json({
      message: `Appointment ${appointmentId} scheduled successfully.`,
      appointment: created
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/appointments/:appointmentId
router.put('/:appointmentId', requireRole('admin', 'doctor'), (req, res, next) => {
  try {
    const appointmentId = cleanString(req.params.appointmentId).toUpperCase();
    const existing = db.prepare('SELECT * FROM appointments WHERE appointment_id = ?').get(appointmentId);

    if (!existing) {
      return res.status(404).json({ message: `Appointment ${appointmentId} was not found.` });
    }

    const { valid, errors, data } = validateAppointmentPayload({
      ...req.body,
      patient_id: existing.patient_id,
      patient_name: existing.patient_name
    });

    if (!valid) {
      return res.status(400).json({ message: 'Validation failed.', errors });
    }

    const statusCheck = req.body.status
      ? validateAppointmentStatus(req.body.status)
      : { valid: true, status: existing.status };

    if (!statusCheck.valid) {
      return res.status(400).json({ message: statusCheck.error });
    }

    db.prepare(
      `UPDATE appointments
       SET department = ?, doctor_name = ?, appointment_date = ?, reason = ?, status = ?, updated_at = datetime('now')
       WHERE appointment_id = ?`
    ).run(data.department, data.doctor_name, data.appointment_date, data.reason, statusCheck.status, appointmentId);

    const updated = db.prepare('SELECT * FROM appointments WHERE appointment_id = ?').get(appointmentId);
    broadcastEvent('patient_changed', { action: 'appointment_updated', appointment_id: appointmentId });

    res.json({
      message: `Appointment ${appointmentId} updated successfully.`,
      appointment: updated
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/appointments/:appointmentId/status
router.patch('/:appointmentId/status', requireRole('admin', 'doctor'), (req, res, next) => {
  try {
    const appointmentId = cleanString(req.params.appointmentId).toUpperCase();
    const statusCheck = validateAppointmentStatus(req.body && req.body.status);

    if (!statusCheck.valid) {
      return res.status(400).json({ message: statusCheck.error });
    }

    const result = db
      .prepare("UPDATE appointments SET status = ?, updated_at = datetime('now') WHERE appointment_id = ?")
      .run(statusCheck.status, appointmentId);

    if (!result || result.changes === 0) {
      return res.status(404).json({ message: `Appointment ${appointmentId} was not found.` });
    }

    const updated = db.prepare('SELECT * FROM appointments WHERE appointment_id = ?').get(appointmentId);
    broadcastEvent('patient_changed', { action: 'appointment_status', appointment_id: appointmentId });

    res.json({
      message: `Appointment ${appointmentId} updated to ${statusCheck.status}.`,
      appointment: updated
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/appointments/:appointmentId/cancel
router.patch('/:appointmentId/cancel', requireRole('admin', 'doctor'), (req, res, next) => {
  try {
    const appointmentId = cleanString(req.params.appointmentId).toUpperCase();
    const result = db
      .prepare("UPDATE appointments SET status = 'Cancelled', updated_at = datetime('now') WHERE appointment_id = ?")
      .run(appointmentId);

    if (!result || result.changes === 0) {
      return res.status(404).json({ message: `Appointment ${appointmentId} was not found.` });
    }

    const updated = db.prepare('SELECT * FROM appointments WHERE appointment_id = ?').get(appointmentId);
    res.json({
      message: `Appointment ${appointmentId} has been cancelled.`,
      appointment: updated
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/appointments/:appointmentId
router.delete('/:appointmentId', requireRole('admin'), (req, res, next) => {
  try {
    const appointmentId = cleanString(req.params.appointmentId).toUpperCase();
    const result = db.prepare('DELETE FROM appointments WHERE appointment_id = ?').run(appointmentId);

    if (!result || result.changes === 0) {
      return res.status(404).json({ message: `Appointment ${appointmentId} was not found.` });
    }

    broadcastEvent('patient_changed', { action: 'appointment_deleted', appointment_id: appointmentId });
    res.json({ message: `Appointment ${appointmentId} deleted.` });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
