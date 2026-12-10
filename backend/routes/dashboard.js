/**
 * routes/dashboard.js
 * -----------------------------------------------------------------------------
 * Module 1 REST API: Admin Dashboard summary metrics, patient info overview,
 * recent emergency alerts, and latest sensor readings.
 *   GET /api/dashboard
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db } = require('../database');
const { computeConnectionStatus } = require('./device');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/dashboard
router.get('/', (req, res, next) => {
  try {
    const totalPatientsRow = db.prepare('SELECT COUNT(*) AS count FROM patients').get();
    const demoPatientsRow = db.prepare('SELECT COUNT(*) AS count FROM patients WHERE is_demo = 1').get();
    const totalAlertsRow = db.prepare('SELECT COUNT(*) AS count FROM emergency_alerts').get();
    const activeAlertsRow = db
      .prepare("SELECT COUNT(*) AS count FROM emergency_alerts WHERE status IN ('Active', 'Acknowledged')")
      .get();
    const normalDevicesRow = db
      .prepare("SELECT COUNT(*) AS count FROM devices WHERE emergency_status = 'Normal'")
      .get();

    const recentEmergencyAlerts = db
      .prepare(
        `SELECT ea.*, p.phone, p.emergency_contact, p.address, p.latitude, p.longitude, p.location_updated_at
         FROM emergency_alerts ea
         JOIN patients p ON p.patient_id = ea.patient_id
         ORDER BY
           CASE ea.status WHEN 'Active' THEN 0 WHEN 'Acknowledged' THEN 1 ELSE 2 END,
           ea.id DESC
         LIMIT 8`
      )
      .all();

    const latestSensorReadings = db
      .prepare(
        `SELECT sr.*, p.full_name AS patient_name
         FROM sensor_readings sr
         JOIN patients p ON p.patient_id = sr.patient_id
         ORDER BY sr.id DESC
         LIMIT 10`
      )
      .all();

    const devicesRaw = db
      .prepare(
        `SELECT d.*, p.full_name AS patient_name, p.phone, p.emergency_contact
         FROM devices d
         JOIN patients p ON p.patient_id = d.patient_id
         ORDER BY d.updated_at DESC`
      )
      .all();

    const devices = devicesRaw.map((d) => ({
      ...d,
      connection_status: computeConnectionStatus(d.last_communication_at)
    }));

    const patientLocations = db
      .prepare(
        `SELECT p.patient_id, p.full_name, p.age, p.gender, p.phone, p.emergency_contact, p.address,
                p.latitude, p.longitude, p.location_source, p.location_updated_at, p.is_demo,
                COALESCE(d.emergency_status, 'Normal') AS emergency_status,
                d.device_id, d.last_temperature, d.last_heart_rate, d.last_spo2
         FROM patients p
         LEFT JOIN devices d ON d.patient_id = p.patient_id
         ORDER BY p.id DESC`
      )
      .all();

    res.json({
      stats: {
        totalPatients: totalPatientsRow ? totalPatientsRow.count : 0,
        demoPatientsCount: demoPatientsRow ? demoPatientsRow.count : 0,
        totalEmergencyAlerts: totalAlertsRow ? totalAlertsRow.count : 0,
        activeEmergencyAlerts: activeAlertsRow ? activeAlertsRow.count : 0,
        normalPatientDevices: normalDevicesRow ? normalDevicesRow.count : 0
      },
      recentEmergencyAlerts,
      latestSensorReadings,
      devices,
      patientLocations
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
