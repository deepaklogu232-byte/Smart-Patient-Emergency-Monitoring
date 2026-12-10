/**
 * routes/device.js
 * -----------------------------------------------------------------------------
 * Module 3 & Module 7 REST APIs for Raspberry Pi Pico W (RP2040):
 *   POST /api/device/readings            - Pico W Wi-Fi REST API (API key required)
 *   POST /api/device/simulate            - Website Simulation Mode testing (is_simulated=1)
 *   GET  /api/device/readings/:patientId - Fetch device info & readings for a patient
 *   GET  /api/device/devices             - List all linked Pico W devices & status
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { db, getNextReadingId, getNextAlertId } = require('../database');
const { cleanString, validateDeviceReadingPayload } = require('../utils/validators');
const { requireRp2040ApiKey } = require('../middleware/apiKeyAuth');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

// Threshold (seconds) for considering a Pico W Online vs Offline based on last heartbeat
const DEVICE_ONLINE_WINDOW_SEC = 60;

function computeConnectionStatus(lastCommIso) {
  if (!lastCommIso) return 'Awaiting Heartbeat';
  const lastMs = Date.parse(lastCommIso);
  if (Number.isNaN(lastMs)) return 'Offline';
  const diffSec = (Date.now() - lastMs) / 1000;
  return diffSec <= DEVICE_ONLINE_WINDOW_SEC ? 'Online' : 'Offline';
}

function handleIncomingDeviceReading(rawBody, forceSimulated = false) {
  const payload = forceSimulated ? { ...rawBody, is_simulated: 1 } : rawBody;
  const { valid, errors, data } = validateDeviceReadingPayload(payload);

  if (!valid) {
    return { status: 400, body: { message: 'Invalid Pico W device payload.', errors } };
  }

  const patient = db
    .prepare('SELECT patient_id, full_name, phone, emergency_contact, address FROM patients WHERE patient_id = ?')
    .get(data.patient_id);

  if (!patient) {
    return {
      status: 404,
      body: {
        message: `Patient ${data.patient_id} not found. Register the patient before linking a Pico W device.`,
        errors: { patient_id: `Patient ${data.patient_id} does not exist.` }
      }
    };
  }

  const nowIso = new Date().toISOString();
  const readingId = getNextReadingId();
  let createdAlert = null;

  // Check if another patient already owns this exact device_id
  const conflictingDevice = db
    .prepare('SELECT patient_id FROM devices WHERE device_id = ? AND patient_id != ?')
    .get(data.device_id, patient.patient_id);

  if (conflictingDevice) {
    return {
      status: 409,
      body: {
        message: `Device ${data.device_id} is currently linked to ${conflictingDevice.patient_id}. Use a unique device_id per patient.`
      }
    };
  }

  db.exec('BEGIN');
  try {
    // Upsert device status for Module 3 (Device Management)
    db.prepare(
      `INSERT INTO devices (
         device_id, patient_id, wifi_status, wifi_rssi, emergency_button,
         emergency_status, last_sensors_json, last_temperature, last_heart_rate,
         last_spo2, last_message_type, last_communication_at, is_simulated, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(patient_id) DO UPDATE SET
         device_id = excluded.device_id,
         wifi_status = excluded.wifi_status,
         wifi_rssi = excluded.wifi_rssi,
         emergency_button = excluded.emergency_button,
         emergency_status = excluded.emergency_status,
         last_sensors_json = COALESCE(excluded.last_sensors_json, devices.last_sensors_json),
         last_temperature = COALESCE(excluded.last_temperature, devices.last_temperature),
         last_heart_rate = COALESCE(excluded.last_heart_rate, devices.last_heart_rate),
         last_spo2 = COALESCE(excluded.last_spo2, devices.last_spo2),
         last_message_type = excluded.last_message_type,
         last_communication_at = excluded.last_communication_at,
         is_simulated = excluded.is_simulated,
         updated_at = datetime('now')`
    ).run(
      data.device_id,
      patient.patient_id,
      data.wifi_status,
      data.wifi_rssi,
      data.emergency_button,
      data.emergency_status,
      data.sensors_json,
      data.temperature,
      data.heart_rate,
      data.spo2,
      data.message_type,
      nowIso,
      data.is_simulated
    );

    // Record reading/heartbeat in SQLite history
    db.prepare(
      `INSERT INTO sensor_readings (
         reading_id, patient_id, device_id, message_type, wifi_status, wifi_rssi,
         emergency_button, emergency_status, temperature, heart_rate, spo2,
         sensors_json, is_simulated, recorded_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      readingId,
      patient.patient_id,
      data.device_id,
      data.message_type,
      data.wifi_status,
      data.wifi_rssi,
      data.emergency_button,
      data.emergency_status,
      data.temperature,
      data.heart_rate,
      data.spo2,
      data.sensors_json,
      data.is_simulated,
      nowIso
    );

    // Trigger Emergency Alert when emergency button / emergency signal is received
    if (data.emergency_status === 'Emergency') {
      const alertId = getNextAlertId();
      const simTag = data.is_simulated ? '[SIMULATION MODE] ' : '';
      const sensorSummary = [];
      if (data.temperature !== null) sensorSummary.push(`Temp ${data.temperature}°C`);
      if (data.heart_rate !== null) sensorSummary.push(`HR ${data.heart_rate} BPM`);
      if (data.spo2 !== null) sensorSummary.push(`SpO2 ${data.spo2}%`);

      const alertMessage =
        `${simTag}Emergency push button triggered on ${data.device_id}` +
        (sensorSummary.length > 0 ? ` (${sensorSummary.join(', ')})` : ' (no optional sensor attached)');

      db.prepare(
        `INSERT INTO emergency_alerts (
           alert_id, patient_id, patient_name, device_id, temperature, heart_rate,
           spo2, sensors_json, alert_message, status, is_simulated, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`
      ).run(
        alertId,
        patient.patient_id,
        patient.full_name,
        data.device_id,
        data.temperature,
        data.heart_rate,
        data.spo2,
        data.sensors_json,
        alertMessage,
        data.is_simulated,
        nowIso
      );

      createdAlert = db
        .prepare('SELECT * FROM emergency_alerts WHERE alert_id = ?')
        .get(alertId);
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const savedReading = db.prepare('SELECT * FROM sensor_readings WHERE reading_id = ?').get(readingId);

  broadcastEvent('device_update', {
    reading: savedReading,
    alert: createdAlert,
    patient_name: patient.full_name
  });

  if (createdAlert) {
    broadcastEvent('emergency_alert', {
      alert: createdAlert,
      patient
    });
  }

  return {
    status: 201,
    body: {
      message:
        data.emergency_status === 'Emergency'
          ? `Emergency signal ${readingId} recorded and alert ${createdAlert.alert_id} created.`
          : `Device ${data.message_type} ${readingId} recorded.`,
      reading: savedReading,
      alert: createdAlert
    }
  };
}

// POST /api/device/readings (Pico W hardware endpoint, protected by API key)
router.post('/readings', requireRp2040ApiKey, (req, res, next) => {
  try {
    const result = handleIncomingDeviceReading(req.body, false);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/device/simulate (Staff-authenticated Simulation Mode endpoint; always sets is_simulated = 1)
router.post('/simulate', requireAuth, requireRole('admin', 'doctor', 'nurse'), (req, res, next) => {
  try {
    const result = handleIncomingDeviceReading(req.body, true);
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// GET /api/device/devices (Module 3 Device Management list)
router.get('/devices', requireAuth, (req, res, next) => {
  try {
    const rows = db
      .prepare(
        `SELECT d.*, p.full_name AS patient_name, p.phone, p.emergency_contact
         FROM devices d
         JOIN patients p ON p.patient_id = d.patient_id
         ORDER BY d.updated_at DESC`
      )
      .all();

    const devices = rows.map((d) => ({
      ...d,
      connection_status: computeConnectionStatus(d.last_communication_at)
    }));

    res.json({ devices });
  } catch (err) {
    next(err);
  }
});

// GET /api/device/readings/:patientId
router.get('/readings/:patientId', requireAuth, (req, res, next) => {
  try {
    const patientId = cleanString(req.params.patientId).toUpperCase();
    const patient = db
      .prepare('SELECT patient_id, full_name FROM patients WHERE patient_id = ?')
      .get(patientId);

    if (!patient) {
      return res.status(404).json({ message: `Patient ${patientId} was not found.` });
    }

    const deviceRow = db.prepare('SELECT * FROM devices WHERE patient_id = ?').get(patientId);
    const device = deviceRow
      ? { ...deviceRow, connection_status: computeConnectionStatus(deviceRow.last_communication_at) }
      : null;

    const readings = db
      .prepare(
        `SELECT * FROM sensor_readings
         WHERE patient_id = ?
         ORDER BY id DESC
         LIMIT 50`
      )
      .all(patientId);

    res.json({ patient, device, readings });
  } catch (err) {
    next(err);
  }
});

module.exports = {
  router,
  computeConnectionStatus
};
