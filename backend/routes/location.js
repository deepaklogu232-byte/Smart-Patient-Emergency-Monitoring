/**
 * routes/location.js
 * -----------------------------------------------------------------------------
 * Module 5 & Module 7 REST API for Consented Location Management:
 *   POST /api/location - Stores consented smartphone/browser latitude & longitude
 *                        with update timestamp for a registered patient.
 *                        (No GPS module on Pico W; never invents coordinates.)
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db } = require('../database');
const { validateLocationPayload } = require('../utils/validators');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// POST /api/location
router.post('/', (req, res, next) => {
  try {
    const { valid, errors, data } = validateLocationPayload(req.body);
    if (!valid) {
      return res.status(400).json({
        message: 'Invalid or unconsented location payload.',
        errors
      });
    }

    const patient = db
      .prepare('SELECT patient_id, full_name FROM patients WHERE patient_id = ?')
      .get(data.patient_id);

    if (!patient) {
      return res.status(404).json({
        message: `Patient ${data.patient_id} was not found.`,
        errors: { patient_id: `Patient ${data.patient_id} is not registered.` }
      });
    }

    const updatedAtIso = new Date().toISOString();

    db.prepare(
      `UPDATE patients
       SET latitude = ?, longitude = ?, location_source = ?, location_updated_at = ?, updated_at = datetime('now')
       WHERE patient_id = ?`
    ).run(data.latitude, data.longitude, data.source, updatedAtIso, patient.patient_id);

    const updatedPatient = db
      .prepare(
        `SELECT patient_id, full_name, address, latitude, longitude, location_source, location_updated_at
         FROM patients
         WHERE patient_id = ?`
      )
      .get(patient.patient_id);

    broadcastEvent('location_updated', { patient: updatedPatient });

    res.json({
      message: `Consented live location saved for ${patient.patient_id}.`,
      location: updatedPatient
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
