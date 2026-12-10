/**
 * public/js/api.js
 * -----------------------------------------------------------------------------
 * Centralized REST API client matching Module 7 backend endpoints.
 * Includes timeout handling for clean communication failure reporting.
 * -----------------------------------------------------------------------------
 */

const ApiClient = (() => {
  const BASE_URL = '/api';
  const DEFAULT_TIMEOUT_MS = 10000;
  let onUnauthorizedHandler = null;

  function setUnauthorizedHandler(fn) {
    onUnauthorizedHandler = fn;
  }

  async function request(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

    try {
      const config = {
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {})
        },
        signal: controller.signal,
        ...options
      };

      const response = await fetch(`${BASE_URL}${path}`, config);
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 401 && !path.startsWith('/auth/') && typeof onUnauthorizedHandler === 'function') {
          onUnauthorizedHandler();
        }
        const error = new Error(payload.message || `Request failed with status ${response.status}`);
        error.status = response.status;
        error.errors = payload.errors || {};
        throw error;
      }

      return payload;
    } catch (err) {
      if (err.name === 'AbortError') {
        throw new Error('Request timed out while communicating with the server.');
      }
      if (err instanceof TypeError) {
        throw new Error('Network communication failure: unable to reach the server.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    setUnauthorizedHandler,
    getHealth: () => request('/health'),

    // Authentication & RBAC
    getAuthStatus: () => request('/auth/status'),
    setupInitialAdmin: (data) =>
      request('/auth/setup', { method: 'POST', body: JSON.stringify(data) }),
    login: (data) =>
      request('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
    logout: () =>
      request('/auth/logout', { method: 'POST' }),
    getStaffUsers: () => request('/auth/users'),
    createStaffUser: (data) =>
      request('/auth/users', { method: 'POST', body: JSON.stringify(data) }),
    updateStaffUser: (id, data) =>
      request(`/auth/users/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(data)
      }),

    getDashboard: () => request('/dashboard'),

    // Patients (Module 2 & Module 6)
    getPatients: (search = '') => {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      return request(`/patients${qs}`);
    },
    getPatientById: (id) => request(`/patients/${encodeURIComponent(id)}`),
    createPatient: (data) =>
      request('/patients', { method: 'POST', body: JSON.stringify(data) }),
    updatePatient: (id, data) =>
      request(`/patients/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
    deletePatient: (id) =>
      request(`/patients/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // Pico W Device Monitoring & Simulation (Module 3)
    getDevices: () => request('/device/devices'),
    getDeviceReadingsByPatient: (patientId) =>
      request(`/device/readings/${encodeURIComponent(patientId)}`),
    simulateDeviceReading: (data) =>
      request('/device/simulate', { method: 'POST', body: JSON.stringify(data) }),

    // Emergency Alerts (Module 4)
    getEmergencyAlerts: ({ status = '', patientId = '' } = {}) => {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (patientId) params.set('patient_id', patientId);
      const qs = params.toString();
      return request(`/emergency${qs ? `?${qs}` : ''}`);
    },
    updateEmergencyStatus: (alertId, status) =>
      request(`/emergency/${encodeURIComponent(alertId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      }),
    deleteEmergencyAlert: (alertId) =>
      request(`/emergency/${encodeURIComponent(alertId)}`, { method: 'DELETE' }),

    // Location Management (Module 5)
    saveConsentedLocation: (data) =>
      request('/location', { method: 'POST', body: JSON.stringify(data) }),

    // Demo Data Controls
    loadDemoData: () => request('/demo/load', { method: 'POST' }),
    clearDemoData: () => request('/demo', { method: 'DELETE' }),

    // Hospital Appointments
    getAppointments: ({ search = '', status = '' } = {}) => {
      const params = new URLSearchParams();
      if (search) params.set('search', search);
      if (status) params.set('status', status);
      const qs = params.toString();
      return request(`/appointments${qs ? `?${qs}` : ''}`);
    },
    createAppointment: (data) =>
      request('/appointments', { method: 'POST', body: JSON.stringify(data) }),
    updateAppointment: (id, data) =>
      request(`/appointments/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(data)
      }),
    updateAppointmentStatus: (id, status) =>
      request(`/appointments/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status })
      }),
    cancelAppointment: (id) =>
      request(`/appointments/${encodeURIComponent(id)}/cancel`, { method: 'PATCH' }),
    deleteAppointment: (id) =>
      request(`/appointments/${encodeURIComponent(id)}`, { method: 'DELETE' })
  };
})();
