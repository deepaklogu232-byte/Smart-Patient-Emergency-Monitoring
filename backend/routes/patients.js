/**
 * routes/patients.js
 * -----------------------------------------------------------------------------
 * Module 2 & Module 6 REST APIs:
 *   POST   /api/patients              - Register patient + permanent address
 *   GET    /api/patients              - List / search patients
 *   GET    /api/patients/:id          - Fetch single patient + device + history
 *   PUT    /api/patients/:id          - Update patient details
 *   DELETE /api/patients/:id          - Delete patient
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db, getNextPatientId } = require('../database');
const { cleanString, validatePatientPayload } = require('../utils/validators');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const PATIENT_SELECT = `
  p.id, p.patient_id, p.full_name, p.age, p.gender, p.phone, p.emergency_contact, p.email,
  p.door_no, p.street, p.area, p.city, p.district, p.state, p.pin_code, p.address,
  p.latitude, p.longitude, p.location_source, p.location_updated_at, p.is_demo,
  p.created_at, p.updated_at,
  d.device_id, d.wifi_status, d.wifi_rssi, d.emergency_button,
  COALESCE(d.emergency_status, 'Normal') AS emergency_status,
  d.last_temperature, d.last_heart_rate, d.last_spo2, d.last_sensors_json,
  d.last_communication_at
`;

// GET /api/patients?search=...
router.get('/', (req, res, next) => {
  try {
    const search = cleanString(req.query.search || '');
    let patients;

    if (search) {
      const pattern = `%${search}%`;
      patients = db
        .prepare(
          `SELECT ${PATIENT_SELECT}
           FROM patients p
           LEFT JOIN devices d ON d.patient_id = p.patient_id
           WHERE p.patient_id LIKE ? COLLATE NOCASE
              OR p.full_name LIKE ? COLLATE NOCASE
              OR p.phone LIKE ? COLLATE NOCASE
              OR p.city LIKE ? COLLATE NOCASE
              OR p.pin_code LIKE ? COLLATE NOCASE
           ORDER BY p.id DESC`
        )
        .all(pattern, pattern, pattern, pattern, pattern);
    } else {
      patients = db
        .prepare(
          `SELECT ${PATIENT_SELECT}
           FROM patients p
           LEFT JOIN devices d ON d.patient_id = p.patient_id
           ORDER BY p.id DESC`
        )
        .all();
    }

    res.json({
      patients,
      nextPatientId: getNextPatientId()
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/patients/:id (Supports Patient ID like PT-1001, includes readings & alerts history)
router.get('/:id', (req, res, next) => {
  try {
    const patientId = cleanString(req.params.id).toUpperCase();
    const patient = db
      .prepare(
        `SELECT ${PATIENT_SELECT}
         FROM patients p
         LEFT JOIN devices d ON d.patient_id = p.patient_id
         WHERE p.patient_id = ?`
      )
      .get(patientId);

    if (!patient) {
      return res.status(404).json({ message: `Patient ${patientId} was not found.` });
    }

    const readings = db
      .prepare(
        `SELECT * FROM sensor_readings
         WHERE patient_id = ?
         ORDER BY id DESC
         LIMIT 50`
      )
      .all(patientId);

    const alerts = db
      .prepare(
        `SELECT * FROM emergency_alerts
         WHERE patient_id = ?
         ORDER BY id DESC
         LIMIT 50`
      )
      .all(patientId);

    res.json({ patient, readings, alerts });
  } catch (err) {
    next(err);
  }
});

// POST /api/patients
router.post('/', (req, res, next) => {
  try {
    const { valid, errors, data } = validatePatientPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        message: 'Please fix the validation errors in the registration form.',
        errors
      });
    }

    if (data.email) {
      const existingEmail = db
        .prepare('SELECT patient_id FROM patients WHERE LOWER(email) = LOWER(?)')
        .get(data.email);
      if (existingEmail) {
        return res.status(409).json({
          message: 'A patient with this email address is already registered.',
          errors: { email: 'This email address is already registered.' }
        });
      }
    }

    const newPatientId = getNextPatientId();

    db.prepare(
      `INSERT INTO patients (
         patient_id, full_name, age, gender, phone, emergency_contact, email,
         door_no, street, area, city, district, state, pin_code, address
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newPatientId,
      data.full_name,
      data.age,
      data.gender,
      data.phone,
      data.emergency_contact,
      data.email,
      data.door_no,
      data.street,
      data.area,
      data.city,
      data.district,
      data.state,
      data.pin_code,
      data.address
    );

    const created = db
      .prepare(
        `SELECT ${PATIENT_SELECT}
         FROM patients p
         LEFT JOIN devices d ON d.patient_id = p.patient_id
         WHERE p.patient_id = ?`
      )
      .get(newPatientId);

    broadcastEvent('patient_changed', { action: 'created', patient_id: newPatientId });

    res.status(201).json({
      message: `Patient ${newPatientId} registered successfully.`,
      patient: created
    });
  } catch (err) {
    next(err);
  }
});

// PUT /api/patients/:id
router.put('/:id', requireRole('admin', 'doctor'), (req, res, next) => {
  try {
    const patientId = cleanString(req.params.id).toUpperCase();
    const existing = db.prepare('SELECT * FROM patients WHERE patient_id = ?').get(patientId);

    if (!existing) {
      return res.status(404).json({ message: `Patient ${patientId} was not found.` });
    }

    const { valid, errors, data } = validatePatientPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        message: 'Please fix the validation errors before saving.',
        errors
      });
    }

    if (data.email) {
      const dup = db
        .prepare('SELECT patient_id FROM patients WHERE LOWER(email) = LOWER(?) AND patient_id != ?')
        .get(data.email, patientId);
      if (dup) {
        return res.status(409).json({
          message: 'Another patient already uses this email address.',
          errors: { email: 'Email is already assigned to another patient.' }
        });
      }
    }

    db.exec('BEGIN');
    try {
      db.prepare(
        `UPDATE patients
         SET full_name = ?, age = ?, gender = ?, phone = ?, emergency_contact = ?, email = ?,
             door_no = ?, street = ?, area = ?, city = ?, district = ?, state = ?, pin_code = ?, address = ?,
             updated_at = datetime('now')
         WHERE patient_id = ?`
      ).run(
        data.full_name,
        data.age,
        data.gender,
        data.phone,
        data.emergency_contact,
        data.email,
        data.door_no,
        data.street,
        data.area,
        data.city,
        data.district,
        data.state,
        data.pin_code,
        data.address,
        patientId
      );

      db.prepare("UPDATE appointments SET patient_name = ?, updated_at = datetime('now') WHERE patient_id = ?").run(
        data.full_name,
        patientId
      );
      db.prepare('UPDATE emergency_alerts SET patient_name = ? WHERE patient_id = ?').run(data.full_name, patientId);

      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    const updated = db
      .prepare(
        `SELECT ${PATIENT_SELECT}
         FROM patients p
         LEFT JOIN devices d ON d.patient_id = p.patient_id
         WHERE p.patient_id = ?`
      )
      .get(patientId);

    broadcastEvent('patient_changed', { action: 'updated', patient_id: patientId });

    res.json({
      message: `Patient ${patientId} updated successfully.`,
      patient: updated
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/patients/:id
router.delete('/:id', requireRole('admin'), (req, res, next) => {
  try {
    const patientId = cleanString(req.params.id).toUpperCase();
    const result = db.prepare('DELETE FROM patients WHERE patient_id = ?').run(patientId);

    if (!result || result.changes === 0) {
      return res.status(404).json({ message: `Patient ${patientId} was not found.` });
    }

    broadcastEvent('patient_changed', { action: 'deleted', patient_id: patientId });

    res.json({
      message: `Patient ${patientId} and associated records were deleted.`
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
