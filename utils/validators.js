/**
 * utils/validators.js
 * -----------------------------------------------------------------------------
 * Server-side validation helpers for Patient Registration, Pico W Device
 * Readings (modular optional sensors + emergency push button + Wi-Fi/heartbeat),
 * Emergency Alert status transitions, and Consented Location Updates.
 * -----------------------------------------------------------------------------
 */

const VALID_GENDERS = ['Male', 'Female', 'Other'];
const VALID_ALERT_STATUSES = ['Active', 'Acknowledged', 'Resolved'];
const VALID_WIFI_STATUSES = ['Connected', 'Disconnected', 'Weak', 'Unknown'];
const VALID_APPOINTMENT_STATUSES = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];
const VALID_DEPARTMENTS = [
  'Cardiology',
  'Neurology',
  'Orthopedics',
  'Pediatrics',
  'General Medicine',
  'Dermatology'
];

function cleanString(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ');
}

function formatFullAddress({ door_no, street, area, city, district, state, pin_code }) {
  return [door_no, street, area, city, district, state, pin_code]
    .filter(Boolean)
    .join(', ');
}

/**
 * Validates Patient Registration / Edit fields (Module 2).
 * Does NOT invent or require GPS coordinates.
 */
function validatePatientPayload(body = {}) {
  const errors = {};

  const fullName = cleanString(body.full_name);
  const ageNum = Number(body.age);
  const gender = cleanString(body.gender);
  const phone = cleanString(body.phone);
  const emergencyContact = cleanString(body.emergency_contact);
  const email = cleanString(body.email || '').toLowerCase();

  const doorNo = cleanString(body.door_no);
  const street = cleanString(body.street);
  const area = cleanString(body.area);
  const city = cleanString(body.city);
  const district = cleanString(body.district);
  const state = cleanString(body.state);
  const pinCode = cleanString(body.pin_code);

  if (!fullName || fullName.length < 2 || fullName.length > 100) {
    errors.full_name = 'Patient name must be between 2 and 100 characters.';
  } else if (!/^[a-zA-Z\s.'()-]+$/.test(fullName)) {
    errors.full_name = 'Patient name contains unsupported characters.';
  }

  if (
    body.age === undefined ||
    body.age === null ||
    body.age === '' ||
    !Number.isInteger(ageNum) ||
    ageNum < 0 ||
    ageNum > 120
  ) {
    errors.age = 'Age must be a whole number between 0 and 120.';
  }

  if (!VALID_GENDERS.includes(gender)) {
    errors.gender = `Gender must be one of: ${VALID_GENDERS.join(', ')}.`;
  }

  const phoneDigits = phone.replace(/\D/g, '');
  if (!phone || phoneDigits.length < 7 || phoneDigits.length > 15 || !/^[+\d\s()-]+$/.test(phone)) {
    errors.phone = 'Enter a valid phone number (7 to 15 digits).';
  }

  const emergDigits = emergencyContact.replace(/\D/g, '');
  if (!emergencyContact || emergDigits.length < 7 || emergDigits.length > 15 || emergencyContact.length > 100) {
    errors.emergency_contact = 'Enter a valid emergency contact number (7 to 15 digits).';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (email && (email.length > 120 || !emailRegex.test(email))) {
    errors.email = 'Enter a valid email address.';
  }

  if (!doorNo || doorNo.length > 30) {
    errors.door_no = 'Door number is required (max 30 characters).';
  }
  if (!street || street.length < 2 || street.length > 100) {
    errors.street = 'Street name must be between 2 and 100 characters.';
  }
  if (!area || area.length < 2 || area.length > 100) {
    errors.area = 'Area is required (2 to 100 characters).';
  }
  if (!city || city.length < 2 || city.length > 80) {
    errors.city = 'City is required (2 to 80 characters).';
  }
  if (!district || district.length < 2 || district.length > 80) {
    errors.district = 'District is required (2 to 80 characters).';
  }
  if (!state || state.length < 2 || state.length > 80) {
    errors.state = 'State is required (2 to 80 characters).';
  }
  if (!pinCode || !/^[A-Za-z0-9\-\s]{4,12}$/.test(pinCode)) {
    errors.pin_code = 'Enter a valid PIN code (4 to 12 characters).';
  }

  const address = formatFullAddress({
    door_no: doorNo,
    street,
    area,
    city,
    district,
    state,
    pin_code: pinCode
  });

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      full_name: fullName,
      age: ageNum,
      gender,
      phone,
      emergency_contact: emergencyContact,
      email: email || null,
      door_no: doorNo,
      street,
      area,
      city,
      district,
      state,
      pin_code: pinCode,
      address
    }
  };
}

/**
 * Validates incoming Pico W device readings (`POST /api/device/readings`).
 * Sensors are modular and OPTIONAL (only validated if supplied).
 */
function validateDeviceReadingPayload(body = {}) {
  const errors = {};

  const patientId = cleanString(body.patient_id).toUpperCase();
  const deviceId = cleanString(body.device_id || 'PICO-W-01') || 'PICO-W-01';
  const messageType = cleanString(body.message_type || 'reading').toLowerCase(); // 'heartbeat' | 'reading' | 'emergency'
  const wifiStatus = cleanString(body.wifi_status || 'Connected');
  const buttonPressed =
    body.emergency_button === true ||
    body.emergency_button === 1 ||
    body.emergency_button === 'true' ||
    body.emergency_button === 'Pressed' ||
    cleanString(body.emergency_status) === 'Emergency';

  const emergencyStatus = buttonPressed ? 'Emergency' : 'Normal';
  const isSimulated =
    body.is_simulated === true || body.is_simulated === 1 || body.is_simulated === 'true' ? 1 : 0;

  if (!patientId || !/^PT-\d{4,}$/.test(patientId)) {
    errors.patient_id = 'Valid patient_id is required (e.g., PT-1001).';
  }
  if (deviceId.length > 50) {
    errors.device_id = 'device_id must be 50 characters or fewer.';
  }
  if (!['heartbeat', 'reading', 'emergency'].includes(messageType)) {
    errors.message_type = 'message_type must be heartbeat, reading, or emergency.';
  }
  if (!VALID_WIFI_STATUSES.includes(wifiStatus)) {
    errors.wifi_status = `wifi_status must be one of: ${VALID_WIFI_STATUSES.join(', ')}.`;
  }

  // Modular optional sensors (accept either top-level fields or `sensors: {...}` object)
  const sensorInput = body.sensors && typeof body.sensors === 'object' ? body.sensors : {};
  const rawTemp = body.temperature !== undefined ? body.temperature : sensorInput.temperature;
  const rawHr = body.heart_rate !== undefined ? body.heart_rate : sensorInput.heart_rate;
  const rawSpo2 = body.spo2 !== undefined ? body.spo2 : sensorInput.spo2;

  let temperature = null;
  if (rawTemp !== undefined && rawTemp !== null && rawTemp !== '') {
    const t = Number(rawTemp);
    if (!Number.isFinite(t) || t < 20 || t > 50) {
      errors.temperature = 'Optional temperature (°C) must be between 20.0 and 50.0.';
    } else {
      temperature = Number(t.toFixed(1));
    }
  }

  let heartRate = null;
  if (rawHr !== undefined && rawHr !== null && rawHr !== '') {
    const hr = Number(rawHr);
    if (!Number.isInteger(hr) || hr < 20 || hr > 250) {
      errors.heart_rate = 'Optional heart_rate (BPM) must be a whole number between 20 and 250.';
    } else {
      heartRate = hr;
    }
  }

  let spo2 = null;
  if (rawSpo2 !== undefined && rawSpo2 !== null && rawSpo2 !== '') {
    const s = Number(rawSpo2);
    if (!Number.isInteger(s) || s < 50 || s > 100) {
      errors.spo2 = 'Optional spo2 (%) must be a whole number between 50 and 100.';
    } else {
      spo2 = s;
    }
  }

  // Build modular sensor JSON object containing only sensors actually provided
  const modularSensors = {};
  if (temperature !== null) modularSensors.temperature_c = temperature;
  if (heartRate !== null) modularSensors.heart_rate_bpm = heartRate;
  if (spo2 !== null) modularSensors.spo2_percent = spo2;

  // Include any additional modular numeric/string sensor entries safely
  for (const [key, val] of Object.entries(sensorInput)) {
    if (['temperature', 'heart_rate', 'spo2'].includes(key)) continue;
    const safeKey = cleanString(key).slice(0, 40);
    if (safeKey && (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean')) {
      modularSensors[safeKey] = val;
    }
  }

  let wifiRssi = null;
  if (body.wifi_rssi !== undefined && body.wifi_rssi !== null && body.wifi_rssi !== '') {
    const rssi = Number(body.wifi_rssi);
    if (!Number.isFinite(rssi) || rssi < -120 || rssi > 0) {
      errors.wifi_rssi = 'wifi_rssi must be between -120 and 0 dBm.';
    } else {
      wifiRssi = Math.round(rssi);
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      patient_id: patientId,
      device_id: deviceId,
      message_type: buttonPressed ? 'emergency' : messageType,
      wifi_status: wifiStatus,
      wifi_rssi: wifiRssi,
      emergency_button: buttonPressed ? 1 : 0,
      emergency_status: emergencyStatus,
      temperature,
      heart_rate: heartRate,
      spo2,
      sensors_json: Object.keys(modularSensors).length > 0 ? JSON.stringify(modularSensors) : null,
      is_simulated: isSimulated
    }
  };
}

/**
 * Validates consented location submission (`POST /api/location`).
 * Requires explicit consent flag (`consent: true`).
 */
function validateLocationPayload(body = {}) {
  const errors = {};
  const patientId = cleanString(body.patient_id).toUpperCase();
  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const consent = body.consent === true || body.consent === 'true' || body.consent === 1;
  const source = cleanString(body.source || 'Browser Geolocation (Consented)') || 'Browser Geolocation (Consented)';

  if (!patientId || !/^PT-\d{4,}$/.test(patientId)) {
    errors.patient_id = 'Valid patient_id is required (e.g., PT-1001).';
  }
  if (!consent) {
    errors.consent = 'Explicit user consent is required before saving browser/smartphone location.';
  }
  if (body.latitude === undefined || body.latitude === null || body.latitude === '' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    errors.latitude = 'Latitude must be a valid number between -90 and 90.';
  }
  if (body.longitude === undefined || body.longitude === null || body.longitude === '' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    errors.longitude = 'Longitude must be a valid number between -180 and 180.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      patient_id: patientId,
      latitude: Number(latitude.toFixed(6)),
      longitude: Number(longitude.toFixed(6)),
      source: source.slice(0, 80)
    }
  };
}

/**
 * Validates Emergency Alert status updates (`PATCH /api/emergency/:id`).
 */
function validateAlertStatusUpdate(body = {}) {
  const status = cleanString(body.status);
  if (!VALID_ALERT_STATUSES.includes(status)) {
    return {
      valid: false,
      error: `Alert status must be one of: ${VALID_ALERT_STATUSES.join(', ')}.`
    };
  }
  return { valid: true, status };
}

/**
 * Validates appointment booking input fields.
 */
function validateAppointmentPayload(body = {}) {
  const errors = {};
  const patientId = cleanString(body.patient_id).toUpperCase();
  const patientName = cleanString(body.patient_name);
  const department = cleanString(body.department);
  const doctorName = cleanString(body.doctor_name);
  const appointmentDate = cleanString(body.appointment_date);
  const reason = cleanString(body.reason);

  if (!patientId || !/^PT-\d{4,}$/.test(patientId)) {
    errors.patient_id = 'Enter a valid Patient ID (e.g., PT-1001).';
  }
  if (!patientName || patientName.length < 2 || patientName.length > 100) {
    errors.patient_name = 'Patient name must be between 2 and 100 characters.';
  }
  if (!VALID_DEPARTMENTS.includes(department)) {
    errors.department = `Department must be one of: ${VALID_DEPARTMENTS.join(', ')}.`;
  }
  if (!doctorName || doctorName.length < 3 || doctorName.length > 100) {
    errors.doctor_name = 'Please select a valid doctor name.';
  }
  if (!appointmentDate || !/^\d{4}-\d{2}-\d{2}$/.test(appointmentDate)) {
    errors.appointment_date = 'Appointment date must be in YYYY-MM-DD format.';
  }
  if (!reason || reason.length < 4 || reason.length > 300) {
    errors.reason = 'Reason must be between 4 and 300 characters.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    data: {
      patient_id: patientId,
      patient_name: patientName,
      department,
      doctor_name: doctorName,
      appointment_date: appointmentDate,
      reason
    }
  };
}

function validateAppointmentStatus(status) {
  const cleaned = cleanString(status);
  if (!VALID_APPOINTMENT_STATUSES.includes(cleaned)) {
    return {
      valid: false,
      error: `Status must be one of: ${VALID_APPOINTMENT_STATUSES.join(', ')}.`
    };
  }
  return { valid: true, status: cleaned };
}

module.exports = {
  VALID_GENDERS,
  VALID_ALERT_STATUSES,
  VALID_WIFI_STATUSES,
  VALID_APPOINTMENT_STATUSES,
  VALID_DEPARTMENTS,
  cleanString,
  formatFullAddress,
  validatePatientPayload,
  validateDeviceReadingPayload,
  validateLocationPayload,
  validateAlertStatusUpdate,
  validateAppointmentPayload,
  validateAppointmentStatus
};
