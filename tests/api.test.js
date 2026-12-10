/**
 * tests/api.test.js
 * -----------------------------------------------------------------------------
 * Complete Backend Integration Test Suite:
 * - Isolated temporary SQLite database (via process.env.DB_PATH)
 * - Ephemeral runtime secrets/passwords (zero hardcoded secrets in source)
 * - Initial Admin Setup, Login, Logout & Session Cookie verification
 * - Role-Based Access Control (admin, doctor, nurse)
 * - Separation of Pico W API (x-api-key) from staff login auth
 * - CORS allowlist validation
 * - All Hospital & Monitoring REST APIs + SSE + Demo Load/Clear safety
 * -----------------------------------------------------------------------------
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

// Configure isolated test environment BEFORE requiring app/config
const testDbPath = path.join(os.tmpdir(), `hms-cloud-test-${Date.now()}.db`);
const testApiKey = crypto.randomBytes(24).toString('hex');
const testSessionSecret = crypto.randomBytes(32).toString('hex');
const testAdminPassword = crypto.randomBytes(12).toString('hex');
const testNursePassword = crypto.randomBytes(12).toString('hex');
const testDoctorPassword = crypto.randomBytes(12).toString('hex');

process.env.DB_PATH = testDbPath;
process.env.RP2040_API_KEY = testApiKey;
process.env.SESSION_SECRET = testSessionSecret;
process.env.ALLOWED_ORIGINS = 'https://allowed-hms.onrender.com';

const app = require('../backend/server');
const { db } = require('../backend/database');

function extractCookie(setCookieHeader) {
  if (!setCookieHeader) return '';
  return setCookieHeader.split(';')[0];
}

async function requestJson(baseUrl, reqPath, options = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  const body = await res.json().catch(() => ({}));
  return {
    status: res.status,
    headers: res.headers,
    body
  };
}

async function runTests() {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    console.log('1. Testing public /api/health, frontend HTML pages & CORS policy...');
    const health = await requestJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.status, 'ok');

    for (const pagePath of ['/', '/index.html', '/dashboard.html', '/patients.html', '/emergency.html', '/location.html']) {
      const pageRes = await fetch(`${baseUrl}${pagePath}`);
      assert.equal(pageRes.status, 200, `Expected 200 for ${pagePath}`);
    }

    const allowedCors = await requestJson(baseUrl, '/api/health', {
      headers: { Origin: 'https://allowed-hms.onrender.com' }
    });
    assert.equal(allowedCors.status, 200);
    assert.equal(allowedCors.headers.get('access-control-allow-origin'), 'https://allowed-hms.onrender.com');

    const blockedCors = await requestJson(baseUrl, '/api/health', {
      headers: { Origin: 'https://evil-untrusted-site.example' }
    });
    assert.equal(blockedCors.status, 403);

    console.log('2. Testing unauthenticated access protection & Initial Admin Setup...');
    const unauthDash = await requestJson(baseUrl, '/api/dashboard');
    assert.equal(unauthDash.status, 401);

    const statusBefore = await requestJson(baseUrl, '/api/auth/status');
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.body.setupRequired, true);

    const setupRes = await requestJson(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({
        full_name: 'Primary Admin',
        username: 'admin_test',
        password: testAdminPassword
      })
    });
    assert.equal(setupRes.status, 201);
    assert.equal(setupRes.body.user.role, 'admin');
    const adminCookie = extractCookie(setupRes.headers.get('set-cookie'));
    assert.ok(adminCookie.includes('hms_staff_session='));

    // Second setup attempt must be forbidden
    const setupAgain = await requestJson(baseUrl, '/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify({ full_name: 'Dup', username: 'dup', password: testAdminPassword })
    });
    assert.equal(setupAgain.status, 403);

    console.log('3. Testing RBAC staff creation (doctor & nurse) and role enforcement...');
    const createNurse = await requestJson(baseUrl, '/api/auth/users', {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: JSON.stringify({
        full_name: 'Nurse Test',
        username: 'nurse_test',
        role: 'nurse',
        password: testNursePassword
      })
    });
    assert.equal(createNurse.status, 201);

    const createDoctor = await requestJson(baseUrl, '/api/auth/users', {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: JSON.stringify({
        full_name: 'Doctor Test',
        username: 'doctor_test',
        role: 'doctor',
        password: testDoctorPassword
      })
    });
    assert.equal(createDoctor.status, 201);

    const nurseLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'nurse_test', password: testNursePassword })
    });
    assert.equal(nurseLogin.status, 200);
    const nurseCookie = extractCookie(nurseLogin.headers.get('set-cookie'));

    const doctorLogin = await requestJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username: 'doctor_test', password: testDoctorPassword })
    });
    assert.equal(doctorLogin.status, 200);
    const doctorCookie = extractCookie(doctorLogin.headers.get('set-cookie'));

    // Nurse cannot access Admin-only endpoints or edit patients
    const nurseUsersList = await requestJson(baseUrl, '/api/auth/users', { headers: { Cookie: nurseCookie } });
    assert.equal(nurseUsersList.status, 403);

    const nurseClearDemo = await requestJson(baseUrl, '/api/demo', { method: 'DELETE', headers: { Cookie: nurseCookie } });
    assert.equal(nurseClearDemo.status, 403);

    // Doctor cannot delete patients or manage staff
    const doctorUsersList = await requestJson(baseUrl, '/api/auth/users', { headers: { Cookie: doctorCookie } });
    assert.equal(doctorUsersList.status, 403);

    console.log('4. Testing SSE /api/events with staff session cookie...');
    const sseController = new AbortController();
    const sseRes = await fetch(`${baseUrl}/api/events`, {
      headers: { Cookie: nurseCookie },
      signal: sseController.signal
    });
    assert.equal(sseRes.status, 200);
    const chunk = await sseRes.body.getReader().read();
    assert.match(new TextDecoder().decode(chunk.value), /event: connected/);
    sseController.abort();

    console.log('5. Testing dashboard & 10 demo patients (authenticated)...');
    const dash = await requestJson(baseUrl, '/api/dashboard', { headers: { Cookie: adminCookie } });
    assert.equal(dash.status, 200);
    assert.equal(dash.body.stats.demoPatientsCount, 10);
    assert.equal(dash.body.stats.totalEmergencyAlerts, 2);

    console.log('6. Testing patient registration, search, and doctor edit...');
    const createPat = await requestJson(baseUrl, '/api/patients', {
      method: 'POST',
      headers: { Cookie: nurseCookie },
      body: JSON.stringify({
        full_name: 'Cloud Verification Patient',
        age: 33,
        gender: 'Female',
        phone: '+91 90000 77001',
        emergency_contact: '+91 90000 77002',
        door_no: '12C',
        street: 'Cloud Lane',
        area: 'Tech Park',
        city: 'Bengaluru',
        district: 'Bengaluru Urban',
        state: 'Karnataka',
        pin_code: '560001'
      })
    });
    assert.equal(createPat.status, 201);
    const createdPid = createPat.body.patient.patient_id;

    // Nurse cannot edit patient (403); Doctor can (200)
    const nurseEdit = await requestJson(baseUrl, `/api/patients/${createdPid}`, {
      method: 'PUT',
      headers: { Cookie: nurseCookie },
      body: JSON.stringify({ ...createPat.body.patient, age: 34 })
    });
    assert.equal(nurseEdit.status, 403);

    const doctorEdit = await requestJson(baseUrl, `/api/patients/${createdPid}`, {
      method: 'PUT',
      headers: { Cookie: doctorCookie },
      body: JSON.stringify({ ...createPat.body.patient, age: 34 })
    });
    assert.equal(doctorEdit.status, 200);
    assert.equal(doctorEdit.body.patient.age, 34);

    console.log('7. Testing Pico W API separation (NO staff cookie, ONLY x-api-key)...');
    const picoNoKey = await requestJson(baseUrl, '/api/device/readings', {
      method: 'POST',
      body: JSON.stringify({ patient_id: createdPid })
    });
    assert.equal(picoNoKey.status, 401);

    const picoBadKey = await requestJson(baseUrl, '/api/device/readings', {
      method: 'POST',
      headers: { 'x-api-key': 'wrong-device-key' },
      body: JSON.stringify({ patient_id: createdPid })
    });
    assert.equal(picoBadKey.status, 403);

    const picoSuccess = await requestJson(baseUrl, '/api/device/readings', {
      method: 'POST',
      headers: { 'x-api-key': testApiKey },
      body: JSON.stringify({
        patient_id: createdPid,
        device_id: 'PICO-W-CLOUD-TEST',
        message_type: 'emergency',
        wifi_status: 'Connected',
        emergency_button: true,
        sensors: { temperature: 38.7, heart_rate: 120 }
      })
    });
    assert.equal(picoSuccess.status, 201);
    const alertId = picoSuccess.body.alert.alert_id;

    console.log('8. Testing emergency Acknowledge/Resolve, consented location & appointments...');
    const ackRes = await requestJson(baseUrl, `/api/emergency/${alertId}`, {
      method: 'PATCH',
      headers: { Cookie: nurseCookie },
      body: JSON.stringify({ status: 'Resolved' })
    });
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.body.alert.status, 'Resolved');

    const locRes = await requestJson(baseUrl, '/api/location', {
      method: 'POST',
      headers: { Cookie: nurseCookie },
      body: JSON.stringify({
        patient_id: createdPid,
        latitude: 12.9716,
        longitude: 77.5946,
        consent: true
      })
    });
    assert.equal(locRes.status, 200);

    const apptRes = await requestJson(baseUrl, '/api/appointments', {
      method: 'POST',
      headers: { Cookie: nurseCookie },
      body: JSON.stringify({
        patient_id: createdPid,
        patient_name: 'Cloud Verification Patient',
        department: 'Cardiology',
        doctor_name: 'Dr. Elena Vance',
        appointment_date: '2026-12-24',
        reason: 'Post-alert cardiology check'
      })
    });
    assert.equal(apptRes.status, 201);

    console.log('9. Testing Admin Clear Demo Data preserves user patient & Logout invalidates session...');
    const clearDemo = await requestJson(baseUrl, '/api/demo', {
      method: 'DELETE',
      headers: { Cookie: adminCookie }
    });
    assert.equal(clearDemo.status, 200);

    const checkUserStillExists = await requestJson(baseUrl, `/api/patients/${createdPid}`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(checkUserStillExists.status, 200);

    const reloadDemo = await requestJson(baseUrl, '/api/demo/load', {
      method: 'POST',
      headers: { Cookie: adminCookie }
    });
    assert.equal(reloadDemo.status, 200);
    assert.equal(reloadDemo.body.summary.insertedPatients, 10);

    const logoutRes = await requestJson(baseUrl, '/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: nurseCookie }
    });
    assert.equal(logoutRes.status, 200);

    const afterLogout = await requestJson(baseUrl, '/api/dashboard', { headers: { Cookie: nurseCookie } });
    assert.equal(afterLogout.status, 401);

    console.log('\nALL CLOUD DEPLOYMENT, RBAC, CORS, PICO W & API TESTS PASSED!');
  } finally {
    server.close();
    try {
      db.close();
    } catch {
      // Ignore
    }
    for (const suffix of ['', '-wal', '-shm']) {
      fs.rmSync(`${testDbPath}${suffix}`, { force: true });
    }
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
