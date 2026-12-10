/**
 * db/demoData.js
 * -----------------------------------------------------------------------------
 * Idempotent Fictional Demonstration Dataset Loader & Clearer.
 *
 * Strict Safety & Integrity Rules:
 * - All 10 patient records use clearly fictional names and clearly fictional
 *   reserved phone numbers (+91 90000 XXXXX).
 * - Never invents GPS coordinates (latitude and longitude remain NULL).
 * - Marks all sample sensor readings and emergency alerts as SIMULATED DATA
 *   (`is_simulated = 1`) and tags all demo rows with `is_demo = 1` + `demo_key`.
 * - Clearing demo data NEVER deletes user-created records (`is_demo = 0`).
 * -----------------------------------------------------------------------------
 */

const FICTIONAL_DEMO_PATIENTS = [
  {
    demo_key: 'DEMO_PAT_01',
    full_name: 'Aarav Vance (Fictional Demo)',
    age: 34,
    gender: 'Male',
    phone: '+91 90000 10001',
    emergency_contact: '+91 90000 20001',
    email: 'aarav.vance.demo@example.edu',
    door_no: '14/B',
    street: 'Lotus Temple Road',
    area: 'Indiranagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pin_code: '560038'
  },
  {
    demo_key: 'DEMO_PAT_02',
    full_name: 'Meera Thorne (Fictional Demo)',
    age: 58,
    gender: 'Female',
    phone: '+91 90000 10002',
    emergency_contact: '+91 90000 20002',
    email: 'meera.thorne.demo@example.edu',
    door_no: '218',
    street: '4th Block Main Road',
    area: 'Jayanagar',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pin_code: '560041'
  },
  {
    demo_key: 'DEMO_PAT_03',
    full_name: 'Rohan Sterling (Fictional Demo)',
    age: 27,
    gender: 'Male',
    phone: '+91 90000 10003',
    emergency_contact: '+91 90000 20003',
    email: 'rohan.sterling.demo@example.edu',
    door_no: '77',
    street: 'Park Avenue Cross',
    area: 'Koramangala',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pin_code: '560034'
  },
  {
    demo_key: 'DEMO_PAT_04',
    full_name: 'Ananya Mercer (Fictional Demo)',
    age: 64,
    gender: 'Female',
    phone: '+91 90000 10004',
    emergency_contact: '+91 90000 20004',
    email: 'ananya.mercer.demo@example.edu',
    door_no: '512',
    street: 'Cathedral Garden Street',
    area: 'Teynampet',
    city: 'Chennai',
    district: 'Chennai',
    state: 'Tamil Nadu',
    pin_code: '600018'
  },
  {
    demo_key: 'DEMO_PAT_05',
    full_name: 'Kabir Lin (Fictional Demo)',
    age: 42,
    gender: 'Male',
    phone: '+91 90000 10005',
    emergency_contact: '+91 90000 20005',
    email: 'kabir.lin.demo@example.edu',
    door_no: '89',
    street: 'Bhandarkar Road',
    area: 'Deccan Gymkhana',
    city: 'Pune',
    district: 'Pune',
    state: 'Maharashtra',
    pin_code: '411004'
  },
  {
    demo_key: 'DEMO_PAT_06',
    full_name: 'Diya Alvarez (Fictional Demo)',
    age: 19,
    gender: 'Female',
    phone: '+91 90000 10006',
    emergency_contact: '+91 90000 20006',
    email: 'diya.alvarez.demo@example.edu',
    door_no: '305',
    street: 'Jubilee Enclave Street',
    area: 'Madhapur',
    city: 'Hyderabad',
    district: 'Rangareddy',
    state: 'Telangana',
    pin_code: '500081'
  },
  {
    demo_key: 'DEMO_PAT_07',
    full_name: 'Vikram Patel-Demo (Fictional Demo)',
    age: 51,
    gender: 'Male',
    phone: '+91 90000 10007',
    emergency_contact: '+91 90000 20007',
    email: 'vikram.patel.demo@example.edu',
    door_no: '19/C',
    street: 'Sardar Patel Marg',
    area: 'Navrangpura',
    city: 'Ahmedabad',
    district: 'Ahmedabad',
    state: 'Gujarat',
    pin_code: '380009'
  },
  {
    demo_key: 'DEMO_PAT_08',
    full_name: 'Nisha Brooks (Fictional Demo)',
    age: 38,
    gender: 'Female',
    phone: '+91 90000 10008',
    emergency_contact: '+91 90000 20008',
    email: 'nisha.brooks.demo@example.edu',
    door_no: '64',
    street: 'Marine Drive Lane',
    area: 'Ernakulam South',
    city: 'Kochi',
    district: 'Ernakulam',
    state: 'Kerala',
    pin_code: '682016'
  },
  {
    demo_key: 'DEMO_PAT_09',
    full_name: 'Dev Foster (Fictional Demo)',
    age: 46,
    gender: 'Other',
    phone: '+91 90000 10009',
    emergency_contact: '+91 90000 20009',
    email: 'dev.foster.demo@example.edu',
    door_no: '8/12',
    street: 'Residency Cross Road',
    area: 'Civil Lines',
    city: 'Jaipur',
    district: 'Jaipur',
    state: 'Rajasthan',
    pin_code: '302006'
  },
  {
    demo_key: 'DEMO_PAT_10',
    full_name: 'Tara Nair-Demo (Fictional Demo)',
    age: 70,
    gender: 'Female',
    phone: '+91 90000 10010',
    emergency_contact: '+91 90000 20010',
    email: 'tara.nair.demo@example.edu',
    door_no: '402',
    street: 'Sampige Main Road',
    area: 'Malleshwaram',
    city: 'Bengaluru',
    district: 'Bengaluru Urban',
    state: 'Karnataka',
    pin_code: '560003'
  }
];

function formatAddress(p) {
  return [p.door_no, p.street, p.area, p.city, p.district, p.state, p.pin_code].join(', ');
}

/**
 * Loads all fictional demo records idempotently (never duplicates existing demo_keys).
 */
function loadDemoDataset(db, helpers) {
  const { getNextPatientId, getNextAppointmentId, getNextReadingId, getNextAlertId } = helpers;

  const now = Date.now();
  const recentIso = (minutesAgo) => new Date(now - minutesAgo * 60000).toISOString();
  const recentOnlineIso = new Date(now - 10 * 1000).toISOString();

  const patientIdByDemoKey = {};
  let insertedPatients = 0;
  let insertedDevices = 0;
  let insertedReadings = 0;
  let insertedAlerts = 0;
  let insertedAppointments = 0;

  db.exec('BEGIN');
  try {
    // 1. Insert 10 Fictional Patients if not already present by demo_key
    const findPatientByDemoKey = db.prepare('SELECT patient_id FROM patients WHERE demo_key = ?');
    const findPatientByEmail = db.prepare('SELECT patient_id FROM patients WHERE LOWER(email) = LOWER(?)');
    const insertPatient = db.prepare(`
      INSERT INTO patients (
        patient_id, full_name, age, gender, phone, emergency_contact, email,
        door_no, street, area, city, district, state, pin_code, address,
        is_demo, demo_key
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    for (const p of FICTIONAL_DEMO_PATIENTS) {
      const existing = findPatientByDemoKey.get(p.demo_key);
      if (existing) {
        patientIdByDemoKey[p.demo_key] = existing.patient_id;
        continue;
      }

      const emailConflict = findPatientByEmail.get(p.email);
      const safeEmail = emailConflict ? `${p.demo_key.toLowerCase()}.${Date.now()}@example.edu` : p.email;
      const patientId = getNextPatientId();

      insertPatient.run(
        patientId,
        p.full_name,
        p.age,
        p.gender,
        p.phone,
        p.emergency_contact,
        safeEmail,
        p.door_no,
        p.street,
        p.area,
        p.city,
        p.district,
        p.state,
        p.pin_code,
        formatAddress(p),
        p.demo_key
      );

      patientIdByDemoKey[p.demo_key] = patientId;
      insertedPatients++;
    }

    // 2. Sample Pico W Device Connection Statuses & Readings (SIMULATED DATA)
    // Patients 2 (Meera Thorne) and 4 (Ananya Mercer) have Emergency alerts!
    const sampleDevices = [
      {
        demo_key: 'DEMO_DEV_01',
        patient_demo_key: 'DEMO_PAT_01',
        device_id: 'PICO-W-DEMO-01',
        wifi_status: 'Connected',
        wifi_rssi: -52,
        emergency_button: 0,
        emergency_status: 'Normal',
        temperature: 36.7,
        heart_rate: 74,
        spo2: 98,
        message_type: 'reading',
        last_comm: recentOnlineIso
      },
      {
        demo_key: 'DEMO_DEV_02',
        patient_demo_key: 'DEMO_PAT_02',
        device_id: 'PICO-W-DEMO-02',
        wifi_status: 'Connected',
        wifi_rssi: -58,
        emergency_button: 1,
        emergency_status: 'Emergency',
        temperature: 38.9,
        heart_rate: 124,
        spo2: 94,
        message_type: 'emergency',
        last_comm: recentOnlineIso
      },
      {
        demo_key: 'DEMO_DEV_03',
        patient_demo_key: 'DEMO_PAT_03',
        device_id: 'PICO-W-DEMO-03',
        wifi_status: 'Connected',
        wifi_rssi: -61,
        emergency_button: 0,
        emergency_status: 'Normal',
        temperature: null,
        heart_rate: null,
        spo2: null,
        message_type: 'heartbeat',
        last_comm: recentOnlineIso
      },
      {
        demo_key: 'DEMO_DEV_04',
        patient_demo_key: 'DEMO_PAT_04',
        device_id: 'PICO-W-DEMO-04',
        wifi_status: 'Weak',
        wifi_rssi: -79,
        emergency_button: 1,
        emergency_status: 'Emergency',
        temperature: 38.6,
        heart_rate: 118,
        spo2: 95,
        message_type: 'emergency',
        last_comm: recentIso(4)
      },
      {
        demo_key: 'DEMO_DEV_05',
        patient_demo_key: 'DEMO_PAT_05',
        device_id: 'PICO-W-DEMO-05',
        wifi_status: 'Connected',
        wifi_rssi: -49,
        emergency_button: 0,
        emergency_status: 'Normal',
        temperature: 36.9,
        heart_rate: 78,
        spo2: 99,
        message_type: 'reading',
        last_comm: recentOnlineIso
      },
      {
        demo_key: 'DEMO_DEV_06',
        patient_demo_key: 'DEMO_PAT_06',
        device_id: 'PICO-W-DEMO-06',
        wifi_status: 'Disconnected',
        wifi_rssi: null,
        emergency_button: 0,
        emergency_status: 'Normal',
        temperature: 36.5,
        heart_rate: 70,
        spo2: null,
        message_type: 'reading',
        last_comm: recentIso(35)
      }
    ];

    const findDeviceByDemoKey = db.prepare('SELECT device_id FROM devices WHERE demo_key = ?');
    const findDeviceByPatient = db.prepare('SELECT device_id FROM devices WHERE patient_id = ?');
    const insertDevice = db.prepare(`
      INSERT INTO devices (
        device_id, patient_id, wifi_status, wifi_rssi, emergency_button,
        emergency_status, last_sensors_json, last_temperature, last_heart_rate,
        last_spo2, last_message_type, last_communication_at, is_simulated, is_demo, demo_key
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
    `);

    const findReadingByDemoKey = db.prepare('SELECT reading_id FROM sensor_readings WHERE demo_key = ?');
    const insertReading = db.prepare(`
      INSERT INTO sensor_readings (
        reading_id, patient_id, device_id, message_type, wifi_status, wifi_rssi,
        emergency_button, emergency_status, temperature, heart_rate, spo2,
        sensors_json, is_simulated, recorded_at, is_demo, demo_key
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 1, ?)
    `);

    for (const dev of sampleDevices) {
      const pid = patientIdByDemoKey[dev.patient_demo_key];
      if (!pid) continue;

      const sensorsObj = {};
      if (dev.temperature !== null) sensorsObj.temperature_c = dev.temperature;
      if (dev.heart_rate !== null) sensorsObj.heart_rate_bpm = dev.heart_rate;
      if (dev.spo2 !== null) sensorsObj.spo2_percent = dev.spo2;
      const sensorsJson = Object.keys(sensorsObj).length > 0 ? JSON.stringify(sensorsObj) : null;

      if (!findDeviceByDemoKey.get(dev.demo_key) && !findDeviceByPatient.get(pid)) {
        insertDevice.run(
          dev.device_id,
          pid,
          dev.wifi_status,
          dev.wifi_rssi,
          dev.emergency_button,
          dev.emergency_status,
          sensorsJson,
          dev.temperature,
          dev.heart_rate,
          dev.spo2,
          dev.message_type,
          dev.last_comm,
          dev.demo_key
        );
        insertedDevices++;
      }

      const readingDemoKey = dev.demo_key.replace('DEV', 'SEN');
      if (!findReadingByDemoKey.get(readingDemoKey)) {
        insertReading.run(
          getNextReadingId(),
          pid,
          dev.device_id,
          dev.message_type,
          dev.wifi_status,
          dev.wifi_rssi,
          dev.emergency_button,
          dev.emergency_status,
          dev.temperature,
          dev.heart_rate,
          dev.spo2,
          sensorsJson,
          dev.last_comm,
          readingDemoKey
        );
        insertedReadings++;
      }
    }

    // 3. Sample Emergency Alerts for 2 Patients (SIMULATED DATA)
    const sampleAlerts = [
      {
        demo_key: 'DEMO_ALT_01',
        patient_demo_key: 'DEMO_PAT_02',
        device_id: 'PICO-W-DEMO-02',
        temperature: 38.9,
        heart_rate: 124,
        spo2: 94,
        status: 'Active',
        created_at: recentIso(3),
        acknowledged_at: null
      },
      {
        demo_key: 'DEMO_ALT_02',
        patient_demo_key: 'DEMO_PAT_04',
        device_id: 'PICO-W-DEMO-04',
        temperature: 38.6,
        heart_rate: 118,
        spo2: 95,
        status: 'Acknowledged',
        created_at: recentIso(14),
        acknowledged_at: recentIso(11)
      }
    ];

    const findAlertByDemoKey = db.prepare('SELECT alert_id FROM emergency_alerts WHERE demo_key = ?');
    const findPatientName = db.prepare('SELECT full_name FROM patients WHERE patient_id = ?');
    const insertAlert = db.prepare(`
      INSERT INTO emergency_alerts (
        alert_id, patient_id, patient_name, device_id, temperature, heart_rate,
        spo2, sensors_json, alert_message, status, is_simulated, acknowledged_at,
        created_at, is_demo, demo_key
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 1, ?)
    `);

    for (const al of sampleAlerts) {
      if (findAlertByDemoKey.get(al.demo_key)) continue;
      const pid = patientIdByDemoKey[al.patient_demo_key];
      if (!pid) continue;
      const pRow = findPatientName.get(pid);
      if (!pRow) continue;

      const sensorsJson = JSON.stringify({
        temperature_c: al.temperature,
        heart_rate_bpm: al.heart_rate,
        spo2_percent: al.spo2
      });

      insertAlert.run(
        getNextAlertId(),
        pid,
        pRow.full_name,
        al.device_id,
        al.temperature,
        al.heart_rate,
        al.spo2,
        sensorsJson,
        `[SIMULATED DATA] Emergency push button triggered on ${al.device_id} (Temp ${al.temperature}°C, HR ${al.heart_rate} BPM, SpO2 ${al.spo2}%).`,
        al.status,
        al.acknowledged_at,
        al.created_at,
        al.demo_key
      );
      insertedAlerts++;
    }

    // 4. Sample Appointment Records
    const sampleAppointments = [
      {
        demo_key: 'DEMO_APT_01',
        patient_demo_key: 'DEMO_PAT_01',
        department: 'Cardiology',
        doctor_name: 'Dr. Elena Vance',
        appointment_date: '2026-12-10',
        reason: 'Routine cardiac follow-up (Simulated Demo)',
        status: 'Confirmed'
      },
      {
        demo_key: 'DEMO_APT_02',
        patient_demo_key: 'DEMO_PAT_02',
        department: 'General Medicine',
        doctor_name: 'Dr. Arthur Reid',
        appointment_date: '2026-12-09',
        reason: 'Urgent post-alert clinical evaluation (Simulated Demo)',
        status: 'Pending'
      },
      {
        demo_key: 'DEMO_APT_03',
        patient_demo_key: 'DEMO_PAT_03',
        department: 'Orthopedics',
        doctor_name: 'Dr. Hannah Brooks',
        appointment_date: '2026-12-11',
        reason: 'Sports ankle recovery assessment (Simulated Demo)',
        status: 'Pending'
      },
      {
        demo_key: 'DEMO_APT_04',
        patient_demo_key: 'DEMO_PAT_04',
        department: 'Neurology',
        doctor_name: 'Dr. Marcus Sterling',
        appointment_date: '2026-12-10',
        reason: 'Dizziness & blood pressure review (Simulated Demo)',
        status: 'Confirmed'
      },
      {
        demo_key: 'DEMO_APT_05',
        patient_demo_key: 'DEMO_PAT_05',
        department: 'Dermatology',
        doctor_name: 'Dr. Sophia Lin',
        appointment_date: '2026-12-07',
        reason: 'Annual skin screening (Simulated Demo)',
        status: 'Completed'
      },
      {
        demo_key: 'DEMO_APT_06',
        patient_demo_key: 'DEMO_PAT_07',
        department: 'Cardiology',
        doctor_name: 'Dr. Samuel Carter',
        appointment_date: '2026-12-12',
        reason: 'ECG screening consultation (Simulated Demo)',
        status: 'Pending'
      },
      {
        demo_key: 'DEMO_APT_07',
        patient_demo_key: 'DEMO_PAT_08',
        department: 'Pediatrics',
        doctor_name: 'Dr. Nora Patel',
        appointment_date: '2026-12-06',
        reason: 'Family wellness consultation (Simulated Demo)',
        status: 'Completed'
      },
      {
        demo_key: 'DEMO_APT_08',
        patient_demo_key: 'DEMO_PAT_10',
        department: 'General Medicine',
        doctor_name: 'Dr. Claire Foster',
        appointment_date: '2026-12-08',
        reason: 'Senior geriatric checkup (Simulated Demo)',
        status: 'Cancelled'
      }
    ];

    const findApptByDemoKey = db.prepare('SELECT appointment_id FROM appointments WHERE demo_key = ?');
    const insertAppt = db.prepare(`
      INSERT INTO appointments (
        appointment_id, patient_id, patient_name, department, doctor_name,
        appointment_date, reason, status, is_demo, demo_key
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    for (const apt of sampleAppointments) {
      if (findApptByDemoKey.get(apt.demo_key)) continue;
      const pid = patientIdByDemoKey[apt.patient_demo_key];
      if (!pid) continue;
      const pRow = findPatientName.get(pid);
      if (!pRow) continue;

      insertAppt.run(
        getNextAppointmentId(),
        pid,
        pRow.full_name,
        apt.department,
        apt.doctor_name,
        apt.appointment_date,
        apt.reason,
        apt.status,
        apt.demo_key
      );
      insertedAppointments++;
    }

    db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_v4_initialized', '1')").run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    insertedPatients,
    insertedDevices,
    insertedReadings,
    insertedAlerts,
    insertedAppointments
  };
}

/**
 * Deletes ONLY demo-flagged records (`is_demo = 1`) and NEVER deletes any
 * user-created records (`is_demo = 0`).
 */
function clearDemoDataset(db) {
  let deleted = {
    alerts: 0,
    readings: 0,
    devices: 0,
    appointments: 0,
    patients: 0
  };

  db.exec('BEGIN');
  try {
    deleted.alerts = db.prepare('DELETE FROM emergency_alerts WHERE is_demo = 1').run().changes || 0;
    deleted.readings = db.prepare('DELETE FROM sensor_readings WHERE is_demo = 1').run().changes || 0;
    deleted.devices = db.prepare('DELETE FROM devices WHERE is_demo = 1').run().changes || 0;
    deleted.appointments = db.prepare('DELETE FROM appointments WHERE is_demo = 1').run().changes || 0;

    // Protect any demo patient row if a user manually attached real/user-created child records to it
    deleted.patients = db
      .prepare(
        `DELETE FROM patients
         WHERE is_demo = 1
           AND patient_id NOT IN (
             SELECT patient_id FROM appointments WHERE is_demo = 0
             UNION SELECT patient_id FROM sensor_readings WHERE is_demo = 0
             UNION SELECT patient_id FROM emergency_alerts WHERE is_demo = 0
             UNION SELECT patient_id FROM devices WHERE is_demo = 0
           )`
      )
      .run().changes || 0;

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return deleted;
}

module.exports = {
  FICTIONAL_DEMO_PATIENTS,
  loadDemoDataset,
  clearDemoDataset
};
