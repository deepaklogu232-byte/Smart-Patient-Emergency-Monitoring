/**
 * backend/database.js
 * -----------------------------------------------------------------------------
 * SQLite database initialization using configurable persistent DB_PATH,
 * non-destructive schema migration, staff user/session tables, and idempotent
 * fictional demo dataset loader.
 * -----------------------------------------------------------------------------
 */

const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { DB_PATH, INITIAL_ADMIN_USERNAME, INITIAL_ADMIN_PASSWORD } = require('./config/env');
const { loadDemoDataset, clearDemoDataset } = require('./demoData');

const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA busy_timeout = 5000;');

function hasColumn(tableName, columnName) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return cols.some((col) => col.name === columnName);
}

function ensureColumn(tableName, columnName, definition) {
  if (!hasColumn(tableName, columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition};`);
  }
}

function hashPasswordSync(plainPassword) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function getNextPatientId() {
  const row = db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(patient_id, 4) AS INTEGER)) AS max_num
       FROM patients
       WHERE patient_id GLOB 'PT-[0-9]*'`
    )
    .get();
  const nextNumber = row && row.max_num ? row.max_num + 1 : 1001;
  return `PT-${nextNumber}`;
}

function getNextAppointmentId() {
  const row = db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(appointment_id, 5) AS INTEGER)) AS max_num
       FROM appointments
       WHERE appointment_id GLOB 'APT-[0-9]*'`
    )
    .get();
  const nextNumber = row && row.max_num ? row.max_num + 1 : 2001;
  return `APT-${nextNumber}`;
}

function getNextReadingId() {
  const row = db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(reading_id, 5) AS INTEGER)) AS max_num
       FROM sensor_readings
       WHERE reading_id GLOB 'SEN-[0-9]*'`
    )
    .get();
  const nextNumber = row && row.max_num ? row.max_num + 1 : 4001;
  return `SEN-${nextNumber}`;
}

function getNextAlertId() {
  const row = db
    .prepare(
      `SELECT MAX(CAST(SUBSTR(alert_id, 5) AS INTEGER)) AS max_num
       FROM emergency_alerts
       WHERE alert_id GLOB 'ALT-[0-9]*'`
    )
    .get();
  const nextNumber = row && row.max_num ? row.max_num + 1 : 3001;
  return `ALT-${nextNumber}`;
}

function loadDemoData() {
  return loadDemoDataset(db, {
    getNextPatientId,
    getNextAppointmentId,
    getNextReadingId,
    getNextAlertId
  });
}

function clearDemoData() {
  return clearDemoDataset(db);
}

/**
 * Optionally bootstraps the initial Admin account ONLY when environment
 * variables INITIAL_ADMIN_USERNAME and INITIAL_ADMIN_PASSWORD are supplied
 * and no staff users exist yet. Never hardcodes credentials in source code.
 */
function bootstrapInitialAdminFromEnv() {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM staff_users').get();
  if (countRow && countRow.count > 0) return;

  if (INITIAL_ADMIN_USERNAME && INITIAL_ADMIN_PASSWORD && INITIAL_ADMIN_PASSWORD.length >= 8) {
    db.prepare(
      `INSERT INTO staff_users (username, full_name, role, password_hash, is_active)
       VALUES (?, ?, 'admin', ?, 1)`
    ).run(
      INITIAL_ADMIN_USERNAME.toLowerCase(),
      'Hospital Administrator',
      hashPasswordSync(INITIAL_ADMIN_PASSWORD)
    );
  }
}

function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'doctor', 'nurse')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES staff_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      age INTEGER NOT NULL CHECK (age >= 0 AND age <= 120),
      gender TEXT NOT NULL CHECK (gender IN ('Male', 'Female', 'Other')),
      phone TEXT NOT NULL,
      emergency_contact TEXT NOT NULL,
      email TEXT UNIQUE,
      door_no TEXT NOT NULL,
      street TEXT NOT NULL,
      area TEXT NOT NULL,
      city TEXT NOT NULL,
      district TEXT NOT NULL,
      state TEXT NOT NULL,
      pin_code TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      location_source TEXT,
      location_updated_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL UNIQUE,
      patient_id TEXT NOT NULL UNIQUE,
      wifi_status TEXT NOT NULL DEFAULT 'Unknown',
      wifi_rssi INTEGER,
      emergency_button INTEGER NOT NULL DEFAULT 0,
      emergency_status TEXT NOT NULL DEFAULT 'Normal' CHECK (emergency_status IN ('Normal', 'Emergency')),
      last_sensors_json TEXT,
      last_temperature REAL,
      last_heart_rate INTEGER,
      last_spo2 INTEGER,
      last_message_type TEXT,
      last_communication_at TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_key TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reading_id TEXT NOT NULL UNIQUE,
      patient_id TEXT NOT NULL,
      device_id TEXT NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'reading' CHECK (message_type IN ('heartbeat', 'reading', 'emergency')),
      wifi_status TEXT NOT NULL DEFAULT 'Connected',
      wifi_rssi INTEGER,
      emergency_button INTEGER NOT NULL DEFAULT 0,
      emergency_status TEXT NOT NULL CHECK (emergency_status IN ('Normal', 'Emergency')),
      temperature REAL,
      heart_rate INTEGER,
      spo2 INTEGER,
      sensors_json TEXT,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_key TEXT,
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS emergency_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alert_id TEXT NOT NULL UNIQUE,
      patient_id TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      device_id TEXT NOT NULL,
      temperature REAL,
      heart_rate INTEGER,
      spo2 INTEGER,
      sensors_json TEXT,
      alert_message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Acknowledged', 'Resolved')),
      is_simulated INTEGER NOT NULL DEFAULT 0,
      acknowledged_at TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_key TEXT,
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      appointment_id TEXT NOT NULL UNIQUE,
      patient_id TEXT NOT NULL,
      patient_name TEXT NOT NULL,
      department TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      appointment_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Confirmed', 'Completed', 'Cancelled')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      demo_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(patient_id) ON DELETE CASCADE ON UPDATE CASCADE
    );
  `);

  for (const table of ['patients', 'devices', 'sensor_readings', 'emergency_alerts', 'appointments']) {
    ensureColumn(table, 'is_demo', 'INTEGER NOT NULL DEFAULT 0');
    ensureColumn(table, 'demo_key', 'TEXT');
  }

  // Clean expired sessions on startup
  db.prepare("DELETE FROM staff_sessions WHERE expires_at <= datetime('now')").run();

  bootstrapInitialAdminFromEnv();

  const metaRow = db.prepare("SELECT value FROM app_meta WHERE key = 'demo_v4_initialized'").get();
  if (!metaRow) {
    loadDemoData();
  }
}

module.exports = {
  db,
  DB_PATH,
  initializeDatabase,
  getNextPatientId,
  getNextAppointmentId,
  getNextReadingId,
  getNextAlertId,
  loadDemoData,
  clearDemoData
};
