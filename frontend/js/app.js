/**
 * public/js/app.js
 * -----------------------------------------------------------------------------
 * Frontend controller for:
 * SMART PATIENT EMERGENCY MONITORING AND HOSPITAL MANAGEMENT SYSTEM USING
 * RASPBERRY PI PICO W.
 * Connects Modules 1-6 + Appointments to the Express/SQLite REST API & SSE.
 * -----------------------------------------------------------------------------
 */

document.addEventListener('DOMContentLoaded', () => {
  const { departments } = window.HOSPITAL_DATA;

  const currentPage = document.body.dataset.page || 'auth';
  let patientsCache = [];
  let pendingConfirmAction = null;
  let sseSource = null;
  let currentUser = null;

  // =========================================================================
  // Helpers
  // =========================================================================
  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatDateTime(isoOrSql) {
    if (!isoOrSql) return '--';
    const d = new Date(isoOrSql.includes('T') ? isoOrSql : `${isoOrSql.replace(' ', 'T')}Z`);
    if (Number.isNaN(d.getTime())) return isoOrSql;
    return d.toLocaleString();
  }

  function formatSensors(row) {
    const parts = [];
    if (row.temperature !== null && row.temperature !== undefined) parts.push(`Temp: ${row.temperature}°C`);
    if (row.heart_rate !== null && row.heart_rate !== undefined) parts.push(`HR: ${row.heart_rate} BPM`);
    if (row.spo2 !== null && row.spo2 !== undefined) parts.push(`SpO2: ${row.spo2}%`);

    if (parts.length === 0 && row.sensors_json) {
      try {
        const parsed = JSON.parse(row.sensors_json);
        for (const [k, v] of Object.entries(parsed)) {
          parts.push(`${k}: ${v}`);
        }
      } catch {
        // Ignore
      }
    }
    if (parts.length === 0 && row.last_sensors_json) {
      try {
        const parsed = JSON.parse(row.last_sensors_json);
        for (const [k, v] of Object.entries(parsed)) {
          parts.push(`${k}: ${v}`);
        }
      } catch {
        // Ignore
      }
    }

    return parts.length > 0 ? parts.join(' | ') : 'No optional sensor attached';
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4200);
  }

  function clearFormErrors(formElement) {
    formElement.querySelectorAll('.field-error').forEach((el) => {
      el.textContent = '';
    });
    formElement.querySelectorAll('.is-invalid').forEach((el) => {
      el.classList.remove('is-invalid');
    });
  }

  function showFieldError(inputId, message) {
    const input = document.getElementById(inputId);
    const errorEl = document.querySelector(`[data-error-for="${inputId}"]`);
    if (input) input.classList.add('is-invalid');
    if (errorEl) errorEl.textContent = message;
  }

  function getAlertBadgeHtml(status) {
    if (status === 'Resolved') return '<span class="status-badge status-completed">Resolved</span>';
    if (status === 'Acknowledged') return '<span class="status-badge status-confirmed">Acknowledged</span>';
    return '<span class="status-badge status-emergency">Active</span>';
  }

  function getDeviceStatusBadge(status) {
    const isEmergency = status === 'Emergency';
    return `<span class="status-badge ${isEmergency ? 'status-emergency' : 'status-normal'}">${escapeHtml(status || 'Normal')}</span>`;
  }

  function getConnectionBadge(connStatus) {
    if (connStatus === 'Online') return '<span class="status-badge status-completed">Online</span>';
    if (connStatus === 'Offline') return '<span class="status-badge status-cancelled">Offline</span>';
    return `<span class="status-badge status-pending">${escapeHtml(connStatus || 'Awaiting Heartbeat')}</span>`;
  }

  function getAppointmentBadgeClass(status) {
    switch (status) {
      case 'Pending':
        return 'status-pending';
      case 'Confirmed':
        return 'status-confirmed';
      case 'Completed':
        return 'status-completed';
      case 'Cancelled':
        return 'status-cancelled';
      default:
        return 'status-pending';
    }
  }

  function getTodayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  // =========================================================================
  // Live SSE Auto-Refresh
  // =========================================================================
  function setLiveState(connected, text) {
    const pill = document.getElementById('dashLivePill');
    const label = document.getElementById('dashLiveText');
    const hero = document.getElementById('heroLiveStatus');
    if (pill) pill.classList.toggle('offline', !connected);
    if (label) label.textContent = text;
    if (hero) hero.textContent = connected ? 'Connected' : 'Reconnecting...';
  }

  function initLiveEventStream() {
    if (typeof EventSource === 'undefined') {
      setLiveState(false, 'Auto-Refresh: Polling (15s)');
      return;
    }

    if (sseSource) sseSource.close();
    sseSource = new EventSource('/api/events');

    sseSource.addEventListener('connected', () => {
      setLiveState(true, 'Live Auto-Refresh: Connected');
    });

    sseSource.addEventListener('device_update', async (event) => {
      try {
        const data = JSON.parse(event.data);
        const simPrefix = data.reading && data.reading.is_simulated ? '[SIMULATION MODE] ' : '';
        if (data.reading && data.reading.emergency_status === 'Emergency') {
          showToast(
            `${simPrefix}EMERGENCY PUSH BUTTON: ${data.patient_name} (${data.reading.patient_id})`,
            'error'
          );
        } else if (data.reading) {
          showToast(
            `${simPrefix}Pico W ${data.reading.message_type} received for ${data.reading.patient_id}`,
            'success'
          );
        }
      } catch {
        // Ignore
      }
      await refreshAllActiveData();
    });

    sseSource.addEventListener('emergency_updated', refreshAllActiveData);
    sseSource.addEventListener('location_updated', refreshAllActiveData);
    sseSource.addEventListener('patient_changed', refreshAllActiveData);
    sseSource.addEventListener('demo_changed', refreshAllActiveData);

    sseSource.onerror = () => {
      setLiveState(false, 'Connection lost — reconnecting...');
    };
  }

  async function refreshAllActiveData() {
    const tasks = [populatePatientDropdowns()];
    if (
      document.getElementById('kpiTotalPatients') ||
      document.getElementById('locationsTableBody') ||
      document.getElementById('patientMapContainer')
    ) {
      tasks.push(loadDashboard());
    }
    if (document.getElementById('devicesTableBody')) tasks.push(loadDevices());
    if (document.getElementById('alertsTableBody')) tasks.push(loadEmergencyAlerts());
    if (document.getElementById('patientsTableBody')) {
      const searchEl = document.getElementById('patientSearchInput');
      tasks.push(loadPatients(searchEl ? searchEl.value.trim() : ''));
    }
    if (document.getElementById('appointmentsTableBody')) tasks.push(loadAppointments());

    await Promise.all(tasks);

    const historySel = document.getElementById('historyPatientSelect');
    if (historySel && historySel.value) {
      await loadPatientHistory(historySel.value);
    }
  }

  // Fallback polling every 15s when authenticated
  setInterval(() => {
    if (!currentUser) return;
    if (document.getElementById('kpiTotalPatients') || document.getElementById('locationsTableBody')) {
      loadDashboard();
    }
    if (document.getElementById('devicesTableBody')) loadDevices();
    if (document.getElementById('alertsTableBody')) loadEmergencyAlerts();
  }, 15000);

  // =========================================================================
  // Navigation
  // =========================================================================
  const navContainer = document.getElementById('mainNav');
  const mobileToggle = document.getElementById('mobileMenuToggle');

  document.body.addEventListener('click', (event) => {
    const historyTrigger = event.target.closest('.open-history-btn');
    if (historyTrigger) {
      const pid = historyTrigger.dataset.patientId;
      const historySelect = document.getElementById('historyPatientSelect');
      if (historySelect) {
        historySelect.value = pid;
        loadPatientHistory(pid);
        document.getElementById('historySection')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.href = `/patients.html?patient=${encodeURIComponent(pid)}#historySection`;
      }
    }
  });

  if (mobileToggle && navContainer) {
    mobileToggle.addEventListener('click', () => {
      const isOpen = navContainer.classList.toggle('open');
      mobileToggle.setAttribute('aria-expanded', String(isOpen));
    });
  }

  // =========================================================================
  // Patient Select Dropdown Sync
  // =========================================================================
  async function populatePatientDropdowns() {
    try {
      const data = await ApiClient.getPatients();
      patientsCache = data.patients || [];
      const optionsHtml = patientsCache
        .map(
          (p) =>
            `<option value="${escapeHtml(p.patient_id)}">${escapeHtml(p.patient_id)} — ${escapeHtml(p.full_name)}</option>`
        )
        .join('');

      ['simPatientId', 'locPatientId', 'historyPatientSelect', 'bookPatientSelect'].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = optionsHtml || '<option value="">Register a patient first</option>';
        if (prev && patientsCache.some((p) => p.patient_id === prev)) {
          el.value = prev;
        }
      });
    } catch {
      // Handled gracefully
    }
  }

  // =========================================================================
  // MODULE 1: ADMIN DASHBOARD
  // =========================================================================
  function renderActiveAlertCards(containerId, alerts) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const unresolved = (alerts || []).filter((a) => a.status !== 'Resolved');
    if (unresolved.length === 0) {
      container.innerHTML = '';
      return;
    }

    container.innerHTML = unresolved
      .map(
        (a) => `
        <div class="emergency-alert-card" role="alert">
          <div>
            <div class="emergency-alert-title">
              <span>EMERGENCY ALERT (${escapeHtml(a.status)}): ${escapeHtml(a.patient_name)} (${escapeHtml(a.patient_id)})</span>
              ${a.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}
            </div>
            <div class="emergency-alert-meta">
              <strong>Phone:</strong> ${escapeHtml(a.phone)} &nbsp;|&nbsp;
              <strong>Emergency Contact:</strong> ${escapeHtml(a.emergency_contact)}<br />
              <strong>Registered Address:</strong> ${escapeHtml(a.address)}<br />
              <strong>Sensor Info:</strong> ${escapeHtml(formatSensors(a))} &nbsp;|&nbsp;
              <strong>Alert Time:</strong> ${escapeHtml(formatDateTime(a.created_at))}
            </div>
          </div>
          <div class="table-actions">
            ${
              a.status === 'Active'
                ? `<button type="button" class="btn btn-secondary btn-sm alert-status-btn" data-id="${escapeHtml(a.alert_id)}" data-status="Acknowledged">Acknowledge</button>`
                : ''
            }
            <button type="button" class="btn btn-primary btn-sm alert-status-btn" data-id="${escapeHtml(a.alert_id)}" data-status="Resolved">Resolve</button>
            <button type="button" class="btn btn-secondary btn-sm open-history-btn" data-patient-id="${escapeHtml(a.patient_id)}">History</button>
          </div>
        </div>`
      )
      .join('');
  }

  async function loadDashboard() {
    try {
      const data = await ApiClient.getDashboard();
      const { stats, recentEmergencyAlerts, latestSensorReadings, patientLocations } = data;

      const kpiPatients = document.getElementById('kpiTotalPatients');
      const kpiAlerts = document.getElementById('kpiTotalAlerts');
      const kpiNormal = document.getElementById('kpiNormalDevices');
      if (kpiPatients) kpiPatients.textContent = stats.totalPatients;
      if (kpiAlerts) kpiAlerts.textContent = stats.totalEmergencyAlerts;
      if (kpiNormal) kpiNormal.textContent = stats.normalPatientDevices;

      renderActiveAlertCards('dashboardEmergencyAlerts', recentEmergencyAlerts);

      const alertsTable = document.getElementById('dashboardRecentAlertsTable');
      if (alertsTable) {
        alertsTable.innerHTML =
          !recentEmergencyAlerts || recentEmergencyAlerts.length === 0
            ? '<tr><td colspan="4" class="empty-state">No emergency alerts recorded yet.</td></tr>'
            : recentEmergencyAlerts
                .slice(0, 5)
                .map(
                  (a) => `
                  <tr>
                    <td><span class="mono-id">${escapeHtml(a.alert_id)}</span> ${a.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}</td>
                    <td><strong>${escapeHtml(a.patient_name)}</strong><br /><small>${escapeHtml(a.patient_id)}</small></td>
                    <td><small>${escapeHtml(formatDateTime(a.created_at))}</small></td>
                    <td>${getAlertBadgeHtml(a.status)}</td>
                  </tr>`
                )
                .join('');
      }

      const readingsTable = document.getElementById('dashboardLatestReadingsTable');
      if (readingsTable) {
        readingsTable.innerHTML =
          !latestSensorReadings || latestSensorReadings.length === 0
            ? '<tr><td colspan="4" class="empty-state">No Pico W readings received yet.</td></tr>'
            : latestSensorReadings
                .slice(0, 6)
                .map(
                  (r) => `
                  <tr>
                    <td><span class="mono-id">${escapeHtml(r.patient_id)}</span><br /><small>${escapeHtml(r.device_id)}</small></td>
                    <td>${escapeHtml(r.message_type)} ${r.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}</td>
                    <td><small>${escapeHtml(formatSensors(r))}</small></td>
                    <td><small>${escapeHtml(formatDateTime(r.recorded_at))}</small></td>
                  </tr>`
                )
                .join('');
      }

      // Patient Information Overview table on Admin Dashboard
      const dashPatientsBody = document.getElementById('dashboardPatientsOverviewTable');
      if (dashPatientsBody) {
        dashPatientsBody.innerHTML =
          !patientLocations || patientLocations.length === 0
            ? '<tr><td colspan="6" class="empty-state">No registered patients found. Click "Load Demo Data" or register a new patient.</td></tr>'
            : patientLocations
                .map(
                  (p) => `
                  <tr>
                    <td><span class="mono-id">${escapeHtml(p.patient_id)}</span></td>
                    <td><strong>${escapeHtml(p.full_name)}</strong></td>
                    <td>${escapeHtml(p.age)} yrs / ${escapeHtml(p.gender)}</td>
                    <td>${escapeHtml(p.phone)}<br /><small style="color:var(--blue-700);"><strong>Emerg:</strong> ${escapeHtml(p.emergency_contact)}</small></td>
                    <td style="max-width:250px;"><small>${escapeHtml(p.address)}</small></td>
                    <td>${getDeviceStatusBadge(p.emergency_status)}</td>
                  </tr>`
                )
                .join('');
      }

      // Update Location Management table and map (Module 5)
      renderLocationsTable(patientLocations || []);
      if (window.PatientMap) {
        window.PatientMap.updateMarkers(patientLocations || []);
      }
    } catch (error) {
      setLiveState(false, 'Server communication error');
      showToast(error.message || 'Unable to load dashboard.', 'error');
    }
  }

  document.getElementById('refreshDashboardBtn')?.addEventListener('click', () => {
    loadDashboard().then(() => showToast('Dashboard refreshed.', 'success'));
  });

  // =========================================================================
  // MODULE 2: PATIENT REGISTRATION & EDIT
  // =========================================================================
  const registerForm = document.getElementById('patientRegisterForm');
  const regSuccessBanner = document.getElementById('regSuccessBanner');

  async function refreshNextPatientIdPreview() {
    const previewEl = document.getElementById('nextPatientIdPreview');
    const regInputEl = document.getElementById('regPatientId');
    if (!previewEl || !regInputEl) return;
    try {
      const { nextPatientId } = await ApiClient.getPatients();
      if (nextPatientId) {
        previewEl.textContent = nextPatientId;
        regInputEl.value = `${nextPatientId} (Auto-assigned)`;
      }
    } catch {
      // Ignore
    }
  }

  function readAndValidatePatientForm(prefix) {
    const val = (s) => document.getElementById(`${prefix}${s}`).value.trim();
    const payload = {
      full_name: val('FullName'),
      age: Number(val('Age')),
      gender: val('Gender'),
      phone: val('Phone'),
      emergency_contact: val('EmergencyContact'),
      door_no: val('DoorNo'),
      street: val('Street'),
      area: val('Area'),
      city: val('City'),
      district: val('District'),
      state: val('State'),
      pin_code: val('PinCode')
    };

    let valid = true;
    if (payload.full_name.length < 2) {
      showFieldError(`${prefix}FullName`, 'Patient name is required.');
      valid = false;
    }
    if (!val('Age') || !Number.isInteger(payload.age) || payload.age < 0 || payload.age > 120) {
      showFieldError(`${prefix}Age`, 'Age must be between 0 and 120.');
      valid = false;
    }
    if (!payload.gender) {
      showFieldError(`${prefix}Gender`, 'Select gender.');
      valid = false;
    }
    if (payload.phone.replace(/\D/g, '').length < 7) {
      showFieldError(`${prefix}Phone`, 'Enter a valid phone number.');
      valid = false;
    }
    if (payload.emergency_contact.replace(/\D/g, '').length < 7) {
      showFieldError(`${prefix}EmergencyContact`, 'Enter a valid emergency contact number.');
      valid = false;
    }
    if (!payload.door_no) {
      showFieldError(`${prefix}DoorNo`, 'Door number is required.');
      valid = false;
    }
    if (payload.street.length < 2) {
      showFieldError(`${prefix}Street`, 'Street name is required.');
      valid = false;
    }
    if (payload.area.length < 2) {
      showFieldError(`${prefix}Area`, 'Area is required.');
      valid = false;
    }
    if (payload.city.length < 2) {
      showFieldError(`${prefix}City`, 'City is required.');
      valid = false;
    }
    if (payload.district.length < 2) {
      showFieldError(`${prefix}District`, 'District is required.');
      valid = false;
    }
    if (payload.state.length < 2) {
      showFieldError(`${prefix}State`, 'State is required.');
      valid = false;
    }
    if (!/^[A-Za-z0-9\-\s]{4,12}$/.test(payload.pin_code)) {
      showFieldError(`${prefix}PinCode`, 'Enter a valid PIN code.');
      valid = false;
    }

    return { valid, payload };
  }

  function applyPatientServerErrors(errors, prefix) {
    const map = {
      full_name: `${prefix}FullName`,
      age: `${prefix}Age`,
      gender: `${prefix}Gender`,
      phone: `${prefix}Phone`,
      emergency_contact: `${prefix}EmergencyContact`,
      door_no: `${prefix}DoorNo`,
      street: `${prefix}Street`,
      area: `${prefix}Area`,
      city: `${prefix}City`,
      district: `${prefix}District`,
      state: `${prefix}State`,
      pin_code: `${prefix}PinCode`
    };
    Object.entries(errors || {}).forEach(([k, msg]) => {
      if (map[k]) showFieldError(map[k], msg);
    });
  }

  if (registerForm) {
    registerForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearFormErrors(registerForm);
      regSuccessBanner.classList.remove('visible');

      const { valid, payload } = readAndValidatePatientForm('reg');
      if (!valid) return;

      const btn = document.getElementById('regSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        const { patient } = await ApiClient.createPatient(payload);
        showToast(`Patient ${patient.patient_id} registered!`, 'success');
        registerForm.reset();
        await refreshNextPatientIdPreview();
        await refreshAllActiveData();

        regSuccessBanner.innerHTML = `
          <strong>Patient Registered!</strong> Assigned Patient ID:
          <span class="mono-id">${escapeHtml(patient.patient_id)}</span> (${escapeHtml(patient.full_name)}).
        `;
        regSuccessBanner.classList.add('visible');
      } catch (error) {
        applyPatientServerErrors(error.errors, 'reg');
        showToast(error.message || 'Registration failed.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Register Patient';
      }
    });

    document.getElementById('regResetBtn')?.addEventListener('click', () => {
      clearFormErrors(registerForm);
      regSuccessBanner.classList.remove('visible');
      setTimeout(refreshNextPatientIdPreview, 0);
    });
  }

  // =========================================================================
  // MODULE 3: RP2040 DEVICE MONITORING & SIMULATION MODE
  // =========================================================================
  async function loadDevices() {
    const tbody = document.getElementById('devicesTableBody');
    const countLabel = document.getElementById('deviceCountLabel');
    if (!tbody) return;

    try {
      const { devices } = await ApiClient.getDevices();
      countLabel.textContent = `${devices.length} device${devices.length === 1 ? '' : 's'}`;

      if (!devices || devices.length === 0) {
        tbody.innerHTML =
          '<tr><td colspan="7" class="empty-state">No Pico W devices have communicated yet. Power on <code>pico_w.py</code> or use Simulation Mode below.</td></tr>';
        return;
      }

      tbody.innerHTML = devices
        .map((d) => {
          const rssiText = d.wifi_rssi !== null && d.wifi_rssi !== undefined ? ` (${d.wifi_rssi} dBm)` : '';
          return `
            <tr>
              <td><span class="mono-id">${escapeHtml(d.device_id)}</span> ${d.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}</td>
              <td><strong>${escapeHtml(d.patient_id)}</strong><br /><small>${escapeHtml(d.patient_name)}</small></td>
              <td>${getConnectionBadge(d.connection_status)}</td>
              <td>${escapeHtml(d.wifi_status)}${escapeHtml(rssiText)}</td>
              <td><small>${escapeHtml(formatSensors(d))}</small></td>
              <td>
                <span class="status-badge ${d.emergency_button ? 'status-emergency' : 'status-normal'}">
                  ${d.emergency_button ? 'Pressed (Emergency)' : 'Released (Normal)'}
                </span>
              </td>
              <td><small>${escapeHtml(formatDateTime(d.last_communication_at))}</small></td>
            </tr>`;
        })
        .join('');
    } catch (error) {
      showToast(error.message || 'Failed to load Pico W devices.', 'error');
    }
  }

  document.getElementById('refreshDevicesBtn')?.addEventListener('click', () => {
    loadDevices().then(() => showToast('Devices refreshed.', 'success'));
  });

  const simForm = document.getElementById('simDeviceForm');

  async function sendSimulationPacket({ messageType, emergencyButton, temp, hr }) {
    if (!simForm) return;
    clearFormErrors(simForm);
    const patientId = document.getElementById('simPatientId').value;
    const deviceId = document.getElementById('simDeviceId').value.trim() || 'PICO-W-SIM-01';
    const wifiStatus = document.getElementById('simWifiStatus').value;

    const payload = {
      patient_id: patientId,
      device_id: deviceId,
      message_type: messageType,
      wifi_status: wifiStatus,
      emergency_button: emergencyButton,
      emergency_status: emergencyButton ? 'Emergency' : 'Normal'
    };

    if (temp !== '' && temp !== undefined && temp !== null) payload.temperature = Number(temp);
    if (hr !== '' && hr !== undefined && hr !== null) payload.heart_rate = Number(hr);

    try {
      await ApiClient.simulateDeviceReading(payload);
      await refreshAllActiveData();
    } catch (error) {
      if (error.errors) {
        if (error.errors.patient_id) showFieldError('simPatientId', error.errors.patient_id);
        if (error.errors.temperature) showFieldError('simTemp', error.errors.temperature);
        if (error.errors.heart_rate) showFieldError('simHeartRate', error.errors.heart_rate);
      }
      showToast(error.message || 'Simulation packet failed.', 'error');
    }
  }

  if (simForm) {
    simForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msgType = document.getElementById('simMessageType').value;
      await sendSimulationPacket({
        messageType: msgType,
        emergencyButton: msgType === 'emergency',
        temp: document.getElementById('simTemp').value.trim(),
        hr: document.getElementById('simHeartRate').value.trim()
      });
    });

    document.getElementById('simHeartbeatBtn')?.addEventListener('click', () => {
      sendSimulationPacket({ messageType: 'heartbeat', emergencyButton: false, temp: '', hr: '' });
    });

    document.getElementById('simEmergencyBtn')?.addEventListener('click', () => {
      sendSimulationPacket({
        messageType: 'emergency',
        emergencyButton: true,
        temp: document.getElementById('simTemp').value.trim(),
        hr: document.getElementById('simHeartRate').value.trim()
      });
    });
  }

  // =========================================================================
  // MODULE 4: EMERGENCY ALERTS
  // =========================================================================
  async function loadEmergencyAlerts() {
    const tbody = document.getElementById('alertsTableBody');
    const countLabel = document.getElementById('alertsCountLabel');
    if (!tbody) return;

    const status = document.getElementById('alertStatusFilter').value;

    try {
      const { alerts } = await ApiClient.getEmergencyAlerts({ status });
      countLabel.textContent = `${alerts.length} alert${alerts.length === 1 ? '' : 's'}`;

      renderActiveAlertCards('alertsProminentCards', alerts);

      if (!alerts || alerts.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" class="empty-state">No emergency alerts found.</td></tr>';
        return;
      }

      tbody.innerHTML = alerts
        .map(
          (a) => `
          <tr>
            <td><span class="mono-id">${escapeHtml(a.alert_id)}</span><br />${a.is_simulated ? '<span class="sim-tag" style="margin-top:4px;">SIMULATED DATA</span>' : ''}</td>
            <td><strong>${escapeHtml(a.patient_name)}</strong><br /><small>${escapeHtml(a.patient_id)}</small></td>
            <td>
              <div>${escapeHtml(a.phone)}</div>
              <small style="color:var(--blue-700);"><strong>Emerg:</strong> ${escapeHtml(a.emergency_contact)}</small>
            </td>
            <td style="max-width:210px;"><small>${escapeHtml(a.address)}</small></td>
            <td><small>${escapeHtml(formatSensors(a))}</small></td>
            <td><small>${escapeHtml(formatDateTime(a.created_at))}</small></td>
            <td>${getAlertBadgeHtml(a.status)}</td>
            <td>
              <div class="table-actions">
                ${
                  a.status === 'Active'
                    ? `<button type="button" class="btn btn-secondary btn-sm alert-status-btn" data-id="${escapeHtml(a.alert_id)}" data-status="Acknowledged">Acknowledge</button>`
                    : ''
                }
                ${
                  a.status !== 'Resolved'
                    ? `<button type="button" class="btn btn-primary btn-sm alert-status-btn" data-id="${escapeHtml(a.alert_id)}" data-status="Resolved">Resolve</button>`
                    : ''
                }
                <button type="button" class="btn btn-secondary btn-sm open-history-btn" data-patient-id="${escapeHtml(a.patient_id)}">History</button>
                <button type="button" class="btn btn-danger btn-sm alert-delete-btn" data-id="${escapeHtml(a.alert_id)}">Delete</button>
              </div>
            </td>
          </tr>`
        )
        .join('');
    } catch (error) {
      showToast(error.message || 'Failed to load emergency alerts.', 'error');
    }
  }

  document.getElementById('alertStatusFilter')?.addEventListener('change', loadEmergencyAlerts);
  document.getElementById('refreshAlertsBtn')?.addEventListener('click', loadEmergencyAlerts);

  document.body.addEventListener('click', async (event) => {
    const loadDemoBtn = event.target.closest('.load-demo-btn');
    if (loadDemoBtn) {
      loadDemoBtn.disabled = true;
      try {
        const res = await ApiClient.loadDemoData();
        showToast(res.message, 'success');
        await refreshAllActiveData();
      } catch (error) {
        showToast(error.message || 'Failed to load demo data.', 'error');
      } finally {
        loadDemoBtn.disabled = false;
      }
      return;
    }

    const clearDemoBtn = event.target.closest('.clear-demo-btn');
    if (clearDemoBtn) {
      openConfirmModal({
        title: 'Clear Demo Data',
        message:
          'Remove all fictional demo patients, simulated sensor readings, demo emergency alerts, and demo appointments? Actual user-created records will NEVER be deleted.',
        confirmLabel: 'Clear Demo Data',
        onConfirm: async () => {
          const res = await ApiClient.clearDemoData();
          showToast(res.message, 'success');
          await refreshAllActiveData();
        }
      });
      return;
    }

    const delAlertBtn = event.target.closest('.alert-delete-btn');
    if (delAlertBtn) {
      const alertId = delAlertBtn.dataset.id;
      openConfirmModal({
        title: 'Delete Emergency Alert',
        message: `Delete emergency alert ${alertId} from SQLite?`,
        confirmLabel: 'Delete Alert',
        onConfirm: async () => {
          await ApiClient.deleteEmergencyAlert(alertId);
          showToast(`Alert ${alertId} deleted.`, 'success');
          await refreshAllActiveData();
        }
      });
      return;
    }

    const btn = event.target.closest('.alert-status-btn');
    if (!btn) return;
    const alertId = btn.dataset.id;
    const newStatus = btn.dataset.status;
    btn.disabled = true;

    try {
      await ApiClient.updateEmergencyStatus(alertId, newStatus);
      showToast(`Alert ${alertId} marked as ${newStatus}.`, 'success');
      await refreshAllActiveData();
    } catch (error) {
      showToast(error.message || 'Could not update alert status.', 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // =========================================================================
  // MODULE 5: LOCATION MANAGEMENT (NO GPS MODULE)
  // =========================================================================
  function renderLocationsTable(patients) {
    const tbody = document.getElementById('locationsTableBody');
    if (!tbody) return;

    if (!patients || patients.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No registered patients yet.</td></tr>';
      return;
    }

    tbody.innerHTML = patients
      .map((p) => {
        const hasCoords =
          p.latitude !== null && p.latitude !== undefined && p.longitude !== null && p.longitude !== undefined;
        const addrUrl = window.PatientMap.googleMapsAddressUrl(p.address);
        const coordUrl = hasCoords ? window.PatientMap.googleMapsCoordUrl(p.latitude, p.longitude) : '';

        return `
          <tr>
            <td>
              <span class="mono-id">${escapeHtml(p.patient_id)}</span><br />
              <strong>${escapeHtml(p.full_name)}</strong>
            </td>
            <td style="max-width:240px;">
              <span class="contact-label" style="display:block; margin-bottom:2px;">Registered Address</span>
              <small>${escapeHtml(p.address)}</small>
            </td>
            <td>
              <span class="contact-label" style="display:block; margin-bottom:2px;">Live Shared Location</span>
              ${
                hasCoords
                  ? `<code>${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}</code><br /><small style="color:var(--text-muted);">${escapeHtml(p.location_source || '')}</small>`
                  : '<small style="color:var(--text-muted);">No browser location shared yet</small>'
              }
            </td>
            <td><small>${hasCoords ? escapeHtml(formatDateTime(p.location_updated_at)) : '--'}</small></td>
            <td>
              <div class="table-actions">
                ${
                  hasCoords
                    ? `<a class="btn btn-primary btn-sm" href="${coordUrl}" target="_blank" rel="noopener noreferrer">Open Live GPS in Google Maps</a>`
                    : ''
                }
                <a class="btn btn-secondary btn-sm" href="${addrUrl}" target="_blank" rel="noopener noreferrer">Registered Address in Maps</a>
              </div>
            </td>
          </tr>`;
      })
      .join('');
  }

  const locationForm = document.getElementById('locationConsentForm');

  async function submitConsentedCoordinates(lat, lng, sourceLabel) {
    clearFormErrors(locationForm);
    const patientId = document.getElementById('locPatientId').value;
    const consent = document.getElementById('locConsentCheck').checked;

    if (!patientId) {
      showFieldError('locPatientId', 'Select a patient first.');
      return;
    }
    if (!consent) {
      showFieldError('locConsentCheck', 'Please check the consent box before saving location.');
      return;
    }

    try {
      await ApiClient.saveConsentedLocation({
        patient_id: patientId,
        latitude: lat,
        longitude: lng,
        consent: true,
        source: sourceLabel
      });
      showToast(`Consented location updated for ${patientId}.`, 'success');
      await loadDashboard();
      window.PatientMap.focusPatient(patientId);
    } catch (error) {
      showToast(error.message || 'Failed to save location.', 'error');
    }
  }

  if (locationForm) {
    document.getElementById('shareBrowserLocBtn')?.addEventListener('click', () => {
      clearFormErrors(locationForm);
      if (!document.getElementById('locConsentCheck').checked) {
        showFieldError('locConsentCheck', 'Explicit consent is required to share browser location.');
        return;
      }
      if (!navigator.geolocation) {
        showToast('Browser Geolocation API is not supported on this device.', 'error');
        return;
      }

      const btn = document.getElementById('shareBrowserLocBtn');
      btn.disabled = true;
      btn.textContent = 'Requesting Browser Location...';

      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          btn.disabled = false;
          btn.textContent = 'Share My Browser Location';
          await submitConsentedCoordinates(
            pos.coords.latitude,
            pos.coords.longitude,
            'Browser/Smartphone Geolocation (Consented)'
          );
        },
        (geoErr) => {
          btn.disabled = false;
          btn.textContent = 'Share My Browser Location';
          showToast(`Location not shared: ${geoErr.message}`, 'error');
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    });

    locationForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const lat = Number(document.getElementById('locManualLat').value);
      const lng = Number(document.getElementById('locManualLng').value);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        showToast('Enter valid latitude and longitude values.', 'error');
        return;
      }
      await submitConsentedCoordinates(lat, lng, 'Authorized Manual Entry (Consented)');
    });
  }

  document.getElementById('refreshLocationBtn')?.addEventListener('click', () => {
    loadDashboard().then(() => showToast('Locations refreshed.', 'success'));
  });

  // =========================================================================
  // MODULE 6: PATIENT HISTORY
  // =========================================================================
  async function loadPatientHistory(patientId) {
    const container = document.getElementById('patientHistoryContainer');
    if (!patientId) {
      container.innerHTML = '<div class="card empty-state">Select a patient to view history.</div>';
      return;
    }

    container.innerHTML = '<div class="card">Loading patient history...</div>';

    try {
      const { patient, readings, alerts } = await ApiClient.getPatientById(patientId);
      const hasCoords =
        patient.latitude !== null && patient.latitude !== undefined && patient.longitude !== null && patient.longitude !== undefined;

      container.innerHTML = `
        <div class="card" style="margin-bottom:1.25rem; background:var(--blue-50);">
          <h3 style="margin-top:0; color:var(--blue-950);">${escapeHtml(patient.full_name)} (<span class="mono-id">${escapeHtml(patient.patient_id)}</span>)</h3>
          <div class="grid-2">
            <div>
              <div><strong>Age / Gender:</strong> ${escapeHtml(patient.age)} yrs / ${escapeHtml(patient.gender)}</div>
              <div><strong>Phone:</strong> ${escapeHtml(patient.phone)}</div>
              <div><strong>Emergency Contact:</strong> ${escapeHtml(patient.emergency_contact)}</div>
            </div>
            <div>
              <div><strong>Registered Address:</strong> ${escapeHtml(patient.address)}</div>
              <div style="margin-top:0.35rem;">
                <strong>Live Shared Location:</strong>
                ${
                  hasCoords
                    ? `<code>${Number(patient.latitude).toFixed(5)}, ${Number(patient.longitude).toFixed(5)}</code> (Updated ${escapeHtml(formatDateTime(patient.location_updated_at))}) <a class="btn btn-primary btn-sm" href="${window.PatientMap.googleMapsCoordUrl(patient.latitude, patient.longitude)}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>`
                    : 'No live browser location shared yet'
                }
              </div>
            </div>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3 style="margin-top:0;">Previous Emergency Alerts (${alerts.length})</h3>
            <div class="table-wrapper">
              <table style="min-width:480px;">
                <thead>
                  <tr>
                    <th>Alert ID</th>
                    <th>Date &amp; Time</th>
                    <th>Sensor Info</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    alerts.length === 0
                      ? '<tr><td colspan="4" class="empty-state">No emergency alerts for this patient.</td></tr>'
                      : alerts
                          .map(
                            (al) => `
                            <tr>
                              <td><span class="mono-id">${escapeHtml(al.alert_id)}</span> ${al.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}</td>
                              <td><small>${escapeHtml(formatDateTime(al.created_at))}</small></td>
                              <td><small>${escapeHtml(formatSensors(al))}</small></td>
                              <td>${getAlertBadgeHtml(al.status)}</td>
                            </tr>`
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>

          <div class="card">
            <h3 style="margin-top:0;">Previous Sensor Readings (${readings.length})</h3>
            <div class="table-wrapper">
              <table style="min-width:480px;">
                <thead>
                  <tr>
                    <th>Reading ID</th>
                    <th>Type</th>
                    <th>Sensors</th>
                    <th>Date &amp; Time</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    readings.length === 0
                      ? '<tr><td colspan="4" class="empty-state">No sensor readings logged yet.</td></tr>'
                      : readings
                          .map(
                            (r) => `
                            <tr>
                              <td><span class="mono-id">${escapeHtml(r.reading_id)}</span> ${r.is_simulated ? '<span class="sim-tag">SIMULATED DATA</span>' : ''}</td>
                              <td>${escapeHtml(r.message_type)}</td>
                              <td><small>${escapeHtml(formatSensors(r))}</small></td>
                              <td><small>${escapeHtml(formatDateTime(r.recorded_at))}</small></td>
                            </tr>`
                          )
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } catch (error) {
      container.innerHTML = `<div class="card" style="color:var(--danger-text);">${escapeHtml(error.message)}</div>`;
    }
  }

  document.getElementById('loadHistoryBtn')?.addEventListener('click', () => {
    loadPatientHistory(document.getElementById('historyPatientSelect').value);
  });

  document.getElementById('historyPatientSelect')?.addEventListener('change', (e) => {
    loadPatientHistory(e.target.value);
  });

  // =========================================================================
  // PATIENTS MANAGEMENT & APPOINTMENTS
  // =========================================================================
  const patientsTableBody = document.getElementById('patientsTableBody');
  const patientSearchInput = document.getElementById('patientSearchInput');

  async function loadPatients(search = '') {
    try {
      const { patients } = await ApiClient.getPatients(search);
      document.getElementById('patientCountLabel').textContent = `${patients.length} record${patients.length === 1 ? '' : 's'}`;

      if (!patients || patients.length === 0) {
        patientsTableBody.innerHTML = '<tr><td colspan="6" class="empty-state">No patients matched your search.</td></tr>';
        return;
      }

      patientsTableBody.innerHTML = patients
        .map(
          (p) => `
          <tr>
            <td><span class="mono-id">${escapeHtml(p.patient_id)}</span></td>
            <td><strong>${escapeHtml(p.full_name)}</strong><br /><small>${escapeHtml(p.age)} yrs / ${escapeHtml(p.gender)}</small></td>
            <td>${escapeHtml(p.phone)}<br /><small style="color:var(--blue-700);"><strong>Emerg:</strong> ${escapeHtml(p.emergency_contact)}</small></td>
            <td style="max-width:230px;"><small>${escapeHtml(p.address)}</small></td>
            <td>${getDeviceStatusBadge(p.emergency_status)}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="btn btn-secondary btn-sm open-history-btn" data-patient-id="${escapeHtml(p.patient_id)}">History</button>
                <button type="button" class="btn btn-secondary btn-sm patient-edit-btn" data-id="${escapeHtml(p.patient_id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm patient-delete-btn" data-id="${escapeHtml(p.patient_id)}" data-name="${escapeHtml(p.full_name)}">Delete</button>
              </div>
            </td>
          </tr>`
        )
        .join('');
    } catch (error) {
      showToast(error.message || 'Failed to load patients.', 'error');
    }
  }

  if (patientsTableBody) {
    document.getElementById('patientSearchForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      loadPatients(patientSearchInput.value.trim());
    });

    patientSearchInput?.addEventListener('input', () => {
      loadPatients(patientSearchInput.value.trim());
    });

    document.getElementById('clearPatientSearchBtn')?.addEventListener('click', () => {
      patientSearchInput.value = '';
      loadPatients('');
    });

    patientsTableBody.addEventListener('click', (event) => {
      const editBtn = event.target.closest('.patient-edit-btn');
      if (editBtn) {
        openEditPatientModal(editBtn.dataset.id);
        return;
      }
      const delBtn = event.target.closest('.patient-delete-btn');
      if (delBtn) {
        const id = delBtn.dataset.id;
        const name = delBtn.dataset.name;
        openConfirmModal({
          title: 'Delete Patient Record',
          message: `Delete ${name} (${id}) and all associated device readings, alerts, and appointments?`,
          confirmLabel: 'Delete Patient',
          onConfirm: async () => {
            await ApiClient.deletePatient(id);
            showToast(`Patient ${id} deleted.`, 'success');
            await refreshAllActiveData();
          }
        });
      }
    });
  }

  // Edit Patient Modal
  const editModal = document.getElementById('editPatientModal');
  const editForm = document.getElementById('editPatientForm');

  async function openEditPatientModal(patientId) {
    if (!editForm || !editModal) return;
    clearFormErrors(editForm);
    try {
      const { patient } = await ApiClient.getPatientById(patientId);
      document.getElementById('editPatientId').value = patient.patient_id;
      document.getElementById('editFullName').value = patient.full_name;
      document.getElementById('editAge').value = patient.age;
      document.getElementById('editGender').value = patient.gender;
      document.getElementById('editPhone').value = patient.phone;
      document.getElementById('editEmergencyContact').value = patient.emergency_contact;
      document.getElementById('editDoorNo').value = patient.door_no;
      document.getElementById('editStreet').value = patient.street;
      document.getElementById('editArea').value = patient.area;
      document.getElementById('editCity').value = patient.city;
      document.getElementById('editDistrict').value = patient.district;
      document.getElementById('editState').value = patient.state;
      document.getElementById('editPinCode').value = patient.pin_code;
      editModal.classList.add('open');
    } catch (error) {
      showToast(error.message || 'Unable to load patient.', 'error');
    }
  }

  function closeEditModal() {
    editModal?.classList.remove('open');
  }

  if (editModal && editForm) {
    document.getElementById('closeEditPatientModal')?.addEventListener('click', closeEditModal);
    document.getElementById('cancelEditPatientBtn')?.addEventListener('click', closeEditModal);

    editForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearFormErrors(editForm);
      const id = document.getElementById('editPatientId').value;
      const { valid, payload } = readAndValidatePatientForm('edit');
      if (!valid) return;

      try {
        await ApiClient.updatePatient(id, payload);
        closeEditModal();
        showToast(`Updated ${id}.`, 'success');
        await refreshAllActiveData();
      } catch (error) {
        applyPatientServerErrors(error.errors, 'edit');
        showToast(error.message || 'Update failed.', 'error');
      }
    });
  }

  // Appointments sub-module
  const bookForm = document.getElementById('appointmentBookForm');
  const bookDept = document.getElementById('bookDepartment');
  const bookDoc = document.getElementById('bookDoctor');
  let appointmentsCache = [];

  function populateApptDoctors(deptSelectEl, docSelectEl, selectedDoctor = '') {
    const dept = departments.find((d) => d.name === deptSelectEl.value);
    docSelectEl.innerHTML = dept
      ? dept.doctors.map((doc) => `<option value="${escapeHtml(doc)}">${escapeHtml(doc)}</option>`).join('')
      : '<option value="">Select department first</option>';
    if (selectedDoctor && dept && dept.doctors.includes(selectedDoctor)) {
      docSelectEl.value = selectedDoctor;
    }
  }

  function initDepartments() {
    if (!bookDept && !document.getElementById('editApptDept')) return;
    const deptOptions =
      '<option value="">Select department</option>' +
      departments.map((d) => `<option value="${escapeHtml(d.name)}">${escapeHtml(d.name)}</option>`).join('');
    if (bookDept && bookDoc) {
      bookDept.innerHTML = deptOptions;
      bookDept.addEventListener('change', () => populateApptDoctors(bookDept, bookDoc));
    }

    const editDept = document.getElementById('editApptDept');
    const editDoc = document.getElementById('editApptDoctor');
    if (editDept && editDoc) {
      editDept.innerHTML = deptOptions;
      editDept.addEventListener('change', () => populateApptDoctors(editDept, editDoc));
    }
  }

  if (bookForm) {
    document.getElementById('toggleBookApptBtn')?.addEventListener('click', () => {
      bookForm.style.display = bookForm.style.display === 'none' ? 'block' : 'none';
    });

    bookForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const pid = document.getElementById('bookPatientSelect').value;
      const match = patientsCache.find((p) => p.patient_id === pid);
      if (!match) {
        showToast('Select a valid patient.', 'error');
        return;
      }

      try {
        const { appointment } = await ApiClient.createAppointment({
          patient_id: pid,
          patient_name: match.full_name,
          department: bookDept.value,
          doctor_name: bookDoc.value,
          appointment_date: document.getElementById('bookDate').value,
          reason: document.getElementById('bookReason').value.trim()
        });
        showToast(`Appointment ${appointment.appointment_id} booked.`, 'success');
        bookForm.reset();
        document.getElementById('bookDate').value = getTodayISO();
        bookForm.style.display = 'none';
        await loadAppointments();
      } catch (error) {
        showToast(error.message || 'Booking failed.', 'error');
      }
    });
  }

  async function loadAppointments() {
    const tbody = document.getElementById('appointmentsTableBody');
    if (!tbody) return;
    try {
      const { appointments } = await ApiClient.getAppointments();
      appointmentsCache = appointments || [];
      if (appointmentsCache.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No appointments scheduled yet.</td></tr>';
        return;
      }
      tbody.innerHTML = appointmentsCache
        .map(
          (a) => `
          <tr>
            <td><span class="mono-id">${escapeHtml(a.appointment_id)}</span></td>
            <td><strong>${escapeHtml(a.patient_name)}</strong><br /><small>${escapeHtml(a.patient_id)}</small></td>
            <td>${escapeHtml(a.department)}<br /><small>${escapeHtml(a.doctor_name)}</small></td>
            <td>${escapeHtml(a.appointment_date)}</td>
            <td><small>${escapeHtml(a.reason)}</small></td>
            <td><span class="status-badge ${getAppointmentBadgeClass(a.status)}">${escapeHtml(a.status)}</span></td>
            <td>
              <div class="table-actions">
                <select class="status-select appt-status-select" data-id="${escapeHtml(a.appointment_id)}">
                  ${['Pending', 'Confirmed', 'Completed', 'Cancelled']
                    .map((s) => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${s}</option>`)
                    .join('')}
                </select>
                <button type="button" class="btn btn-secondary btn-sm appt-edit-btn" data-id="${escapeHtml(a.appointment_id)}">Edit</button>
                <button type="button" class="btn btn-danger btn-sm appt-delete-btn" data-id="${escapeHtml(a.appointment_id)}">Delete</button>
              </div>
            </td>
          </tr>`
        )
        .join('');
    } catch (error) {
      showToast(error.message || 'Failed to load appointments.', 'error');
    }
  }

  const apptTbodyEl = document.getElementById('appointmentsTableBody');
  const editApptModal = document.getElementById('editAppointmentModal');
  const editApptForm = document.getElementById('editAppointmentForm');

  if (apptTbodyEl) {
    apptTbodyEl.addEventListener('change', async (e) => {
      const sel = e.target.closest('.appt-status-select');
      if (!sel) return;
      try {
        await ApiClient.updateAppointmentStatus(sel.dataset.id, sel.value);
        showToast(`Appointment ${sel.dataset.id} updated.`, 'success');
        await loadAppointments();
      } catch (error) {
        showToast(error.message || 'Update failed.', 'error');
      }
    });

    apptTbodyEl.addEventListener('click', (e) => {
      const editBtn = e.target.closest('.appt-edit-btn');
      if (editBtn) {
        const appt = appointmentsCache.find((a) => a.appointment_id === editBtn.dataset.id);
        if (!appt) return;
        document.getElementById('editApptId').value = appt.appointment_id;
        document.getElementById('editApptPatient').value = `${appt.patient_id} — ${appt.patient_name}`;
        document.getElementById('editApptDept').value = appt.department;
        populateApptDoctors(document.getElementById('editApptDept'), document.getElementById('editApptDoctor'), appt.doctor_name);
        document.getElementById('editApptDate').value = appt.appointment_date;
        document.getElementById('editApptStatus').value = appt.status;
        document.getElementById('editApptReason').value = appt.reason;
        editApptModal?.classList.add('open');
        return;
      }

      const delBtn = e.target.closest('.appt-delete-btn');
      if (delBtn) {
        const apptId = delBtn.dataset.id;
        openConfirmModal({
          title: 'Delete Appointment',
          message: `Delete appointment ${apptId} from SQLite?`,
          confirmLabel: 'Delete Appointment',
          onConfirm: async () => {
            await ApiClient.deleteAppointment(apptId);
            showToast(`Appointment ${apptId} deleted.`, 'success');
            await loadAppointments();
          }
        });
      }
    });
  }

  if (editApptModal && editApptForm) {
    document.getElementById('closeEditApptModal')?.addEventListener('click', () => editApptModal.classList.remove('open'));
    document.getElementById('cancelEditApptBtn')?.addEventListener('click', () => editApptModal.classList.remove('open'));

    editApptForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('editApptId').value;
      try {
        await ApiClient.updateAppointment(id, {
          department: document.getElementById('editApptDept').value,
          doctor_name: document.getElementById('editApptDoctor').value,
          appointment_date: document.getElementById('editApptDate').value,
          status: document.getElementById('editApptStatus').value,
          reason: document.getElementById('editApptReason').value.trim()
        });
        editApptModal.classList.remove('open');
        showToast(`Appointment ${id} saved.`, 'success');
        await loadAppointments();
      } catch (error) {
        showToast(error.message || 'Failed to update appointment.', 'error');
      }
    });
  }

  // Confirmation Modal
  const confirmModal = document.getElementById('confirmModal');
  const confirmProceedBtn = document.getElementById('confirmProceedBtn');

  function openConfirmModal({ title, message, confirmLabel, onConfirm }) {
    if (!confirmModal) return;
    document.getElementById('confirmModalTitle').textContent = title;
    document.getElementById('confirmModalMessage').textContent = message;
    confirmProceedBtn.textContent = confirmLabel || 'Confirm';
    pendingConfirmAction = onConfirm;
    confirmModal.classList.add('open');
  }

  function closeConfirmModal() {
    confirmModal?.classList.remove('open');
    pendingConfirmAction = null;
  }

  if (confirmModal && confirmProceedBtn) {
    document.getElementById('closeConfirmModal')?.addEventListener('click', closeConfirmModal);
    document.getElementById('confirmCancelBtn')?.addEventListener('click', closeConfirmModal);

    confirmProceedBtn.addEventListener('click', async () => {
      if (!pendingConfirmAction) return;
      confirmProceedBtn.disabled = true;
      try {
        await pendingConfirmAction();
        closeConfirmModal();
      } catch (error) {
        showToast(error.message || 'Action failed.', 'error');
      } finally {
        confirmProceedBtn.disabled = false;
      }
    });
  }

  // =========================================================================
  // Staff Authentication, Initial Admin Setup & RBAC UI (Multi-Page)
  // =========================================================================
  const authGateView = document.getElementById('authGateView');
  const appWorkspace = document.getElementById('appWorkspace');
  const mainNavEl = document.getElementById('mainNav');
  const staffUserBar = document.getElementById('staffUserBar');
  const setupAdminCard = document.getElementById('setupAdminCard');
  const loginStaffCard = document.getElementById('loginStaffCard');

  function applyRolePermissions(user) {
    const isAdmin = user && user.role === 'admin';
    document.getElementById('navStaffBtn')?.classList.toggle('is-hidden', !isAdmin);
    const staffSection = document.getElementById('staffSection');
    if (staffSection) {
      staffSection.classList.toggle('is-hidden', !isAdmin);
      staffSection.classList.toggle('active', isAdmin);
    }
    document.querySelectorAll('.load-demo-btn, .clear-demo-btn').forEach((btn) => {
      btn.classList.toggle('is-hidden', !isAdmin);
    });
  }

  async function enterAuthenticatedApp(user) {
    currentUser = user;
    appWorkspace?.classList.remove('is-hidden');
    mainNavEl?.classList.remove('is-hidden');
    staffUserBar?.classList.remove('is-hidden');

    const staffNameEl = document.getElementById('currentStaffName');
    if (staffNameEl) staffNameEl.textContent = user.full_name;
    const roleEl = document.getElementById('currentStaffRole');
    if (roleEl) {
      roleEl.textContent = user.role;
      roleEl.className = `role-badge role-${user.role}`;
    }

    applyRolePermissions(user);
    initLiveEventStream();
    await populatePatientDropdowns();

    const loaders = [];
    if (
      document.getElementById('kpiTotalPatients') ||
      document.getElementById('locationsTableBody') ||
      document.getElementById('patientMapContainer')
    ) {
      loaders.push(loadDashboard().then(() => window.PatientMap?.refreshSize()));
    }
    if (document.getElementById('devicesTableBody')) loaders.push(loadDevices());
    if (document.getElementById('alertsTableBody')) loaders.push(loadEmergencyAlerts());
    if (document.getElementById('nextPatientIdPreview')) loaders.push(refreshNextPatientIdPreview());
    if (document.getElementById('patientsTableBody')) loaders.push(loadPatients());
    if (document.getElementById('appointmentsTableBody')) loaders.push(loadAppointments());
    if (user.role === 'admin' && document.getElementById('staffUsersTableBody')) {
      loaders.push(loadStaffUsers());
    }

    await Promise.all(loaders);

    const historySel = document.getElementById('historyPatientSelect');
    if (historySel) {
      const requestedPid = new URLSearchParams(window.location.search).get('patient');
      if (requestedPid && patientsCache.some((p) => p.patient_id === requestedPid)) {
        historySel.value = requestedPid;
      }
      if (historySel.value) {
        await loadPatientHistory(historySel.value);
      }
    }
  }

  function showAuthGate(setupRequired) {
    currentUser = null;
    if (sseSource) {
      sseSource.close();
      sseSource = null;
    }
    authGateView?.classList.remove('is-hidden');
    setupAdminCard?.classList.toggle('is-hidden', !setupRequired);
    loginStaffCard?.classList.toggle('is-hidden', setupRequired);
  }

  ApiClient.setUnauthorizedHandler(() => {
    if (currentPage !== 'auth') {
      window.location.replace('/index.html');
    }
  });

  document.getElementById('setupAdminForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    clearFormErrors(form);

    const payload = {
      full_name: document.getElementById('setupFullName').value.trim(),
      username: document.getElementById('setupUsername').value.trim(),
      password: document.getElementById('setupPassword').value
    };

    try {
      await ApiClient.setupInitialAdmin(payload);
      window.location.href = '/dashboard.html';
    } catch (error) {
      if (error.errors) {
        if (error.errors.full_name) showFieldError('setupFullName', error.errors.full_name);
        if (error.errors.username) showFieldError('setupUsername', error.errors.username);
        if (error.errors.password) showFieldError('setupPassword', error.errors.password);
      }
      showToast(error.message || 'Setup failed.', 'error');
    }
  });

  document.getElementById('loginStaffForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    clearFormErrors(form);

    try {
      await ApiClient.login({
        username: document.getElementById('loginUsername').value.trim(),
        password: document.getElementById('loginPassword').value
      });
      window.location.href = '/dashboard.html';
    } catch (error) {
      showFieldError('loginPassword', error.message || 'Invalid credentials.');
      showToast(error.message || 'Sign in failed.', 'error');
    }
  });

  document.getElementById('logoutBtn')?.addEventListener('click', async () => {
    try {
      await ApiClient.logout();
    } catch {
      // Proceed to redirect regardless
    }
    window.location.href = '/index.html';
  });

  async function loadStaffUsers() {
    if (!currentUser || currentUser.role !== 'admin') return;
    const tbody = document.getElementById('staffUsersTableBody');
    if (!tbody) return;
    try {
      const { users } = await ApiClient.getStaffUsers();
      tbody.innerHTML = (users || [])
        .map(
          (u) => `
          <tr>
            <td><span class="mono-id">${escapeHtml(u.username)}</span></td>
            <td><strong>${escapeHtml(u.full_name)}</strong></td>
            <td><span class="role-badge role-${escapeHtml(u.role)}">${escapeHtml(u.role)}</span></td>
            <td><span class="status-badge ${u.is_active ? 'status-normal' : 'status-cancelled'}">${u.is_active ? 'Active' : 'Disabled'}</span></td>
            <td>
              ${
                u.id !== currentUser.id
                  ? `<button type="button" class="btn btn-secondary btn-sm toggle-staff-btn" data-id="${u.id}" data-active="${u.is_active ? 1 : 0}">
                       ${u.is_active ? 'Disable' : 'Enable'}
                     </button>`
                  : '<small style="color:var(--text-muted);">Current Session</small>'
              }
            </td>
          </tr>`
        )
        .join('');
    } catch (error) {
      showToast(error.message || 'Failed to load staff users.', 'error');
    }
  }

  document.getElementById('refreshStaffBtn')?.addEventListener('click', loadStaffUsers);

  document.getElementById('createStaffForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await ApiClient.createStaffUser({
        full_name: document.getElementById('newStaffName').value.trim(),
        username: document.getElementById('newStaffUsername').value.trim(),
        role: document.getElementById('newStaffRole').value,
        password: document.getElementById('newStaffPassword').value
      });
      e.target.reset();
      showToast('Staff account created.', 'success');
      await loadStaffUsers();
    } catch (error) {
      showToast(error.message || 'Failed to create staff user.', 'error');
    }
  });

  document.getElementById('staffUsersTableBody')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.toggle-staff-btn');
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const currentlyActive = btn.dataset.active === '1';
    try {
      await ApiClient.updateStaffUser(id, { is_active: !currentlyActive });
      showToast('Staff access updated.', 'success');
      await loadStaffUsers();
    } catch (error) {
      showToast(error.message || 'Failed to update staff status.', 'error');
    }
  });

  // =========================================================================
  // Initialization
  // =========================================================================
  initDepartments();
  const bookDateEl = document.getElementById('bookDate');
  if (bookDateEl) bookDateEl.value = getTodayISO();

  ApiClient.getAuthStatus()
    .then((status) => {
      if (status.authenticated && status.user) {
        if (currentPage === 'auth') {
          window.location.replace('/dashboard.html');
          return;
        }
        enterAuthenticatedApp(status.user);
      } else {
        if (currentPage !== 'auth') {
          window.location.replace('/index.html');
          return;
        }
        showAuthGate(Boolean(status.setupRequired));
      }
    })
    .catch(() => {
      if (currentPage !== 'auth') {
        window.location.replace('/index.html');
        return;
      }
      showAuthGate(false);
    });
});
