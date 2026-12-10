/**
 * public/js/map.js
 * -----------------------------------------------------------------------------
 * Module 5: Interactive Location Map.
 * Displays ONLY explicitly consented live browser/smartphone locations saved
 * in SQLite. Never invents GPS coordinates. Includes Open in Google Maps link.
 * -----------------------------------------------------------------------------
 */

window.PatientMap = (() => {
  let leafletMap = null;
  let markersLayer = null;
  let markersByPatientId = new Map();
  let cachedLocations = [];

  function googleMapsCoordUrl(lat, lng) {
    return `https://www.google.com/maps?q=${encodeURIComponent(lat)},${encodeURIComponent(lng)}`;
  }

  function googleMapsAddressUrl(address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
  }

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildPopupHtml(p) {
    const isEmergency = p.emergency_status === 'Emergency';
    return `
      <div style="min-width: 230px; font-family: Inter, sans-serif; line-height: 1.45;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px;">
          <strong style="color:#0a2540;">${escapeHtml(p.full_name)}</strong>
          <span style="padding:2px 8px; border-radius:999px; font-size:11px; font-weight:700; background:${isEmergency ? '#fdeaea' : '#e6f7ee'}; color:${isEmergency ? '#b42318' : '#117a43'};">
            ${escapeHtml(p.emergency_status || 'Normal')}
          </span>
        </div>
        <div style="font-size:12px; color:#486581;">
          <div><strong>Patient ID:</strong> ${escapeHtml(p.patient_id)}</div>
          <div><strong>Live Shared Location:</strong> ${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}</div>
          <div><strong>Updated:</strong> ${escapeHtml(p.location_updated_at || 'Unknown')}</div>
          <div><strong>Registered Address:</strong> ${escapeHtml(p.address)}</div>
        </div>
        <div style="margin-top:8px;">
          <a href="${googleMapsCoordUrl(p.latitude, p.longitude)}" target="_blank" rel="noopener noreferrer"
             style="display:inline-block; padding:5px 10px; border-radius:6px; background:#1d6fd6; color:#fff; text-decoration:none; font-size:12px; font-weight:600;">
            Open in Google Maps
          </a>
        </div>
      </div>
    `;
  }

  function ensureLeafletInitialized(container) {
    if (typeof window.L === 'undefined') return false;

    if (!leafletMap) {
      leafletMap = window.L.map(container, { zoomControl: true }).setView([20.5937, 78.9629], 5);

      window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(leafletMap);

      markersLayer = window.L.layerGroup().addTo(leafletMap);
    }

    return true;
  }

  function renderNoCoordsMessage(container) {
    if (leafletMap) {
      markersLayer.clearLayers();
      return;
    }
    container.innerHTML =
      '<div class="empty-state" style="padding:3rem 1rem;">No consented browser/smartphone coordinates have been shared yet.<br /><small>Since the Pico W has no GPS module, coordinates appear here only after an authorized user shares their browser location with consent.</small></div>';
  }

  function renderFallbackCards(container, withCoords) {
    container.innerHTML = `
      <div class="map-fallback-grid">
        <div class="map-fallback-note">Interactive coordinate view (offline fallback):</div>
        <div class="grid-2" style="margin-top:0.75rem;">
          ${withCoords
            .map(
              (p) => `
              <div class="card" style="padding:0.9rem; border-left: 4px solid ${p.emergency_status === 'Emergency' ? '#dc2626' : '#1d6fd6'};">
                <strong>${escapeHtml(p.full_name)}</strong> (${escapeHtml(p.patient_id)})
                <div style="font-size:0.84rem; color:var(--text-secondary); margin-top:0.35rem;">
                  <div>Live Shared Coordinates: <code>${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)}</code></div>
                  <div>Updated: ${escapeHtml(p.location_updated_at || '--')}</div>
                </div>
                <div style="margin-top:0.55rem;">
                  <a class="btn btn-primary btn-sm" href="${googleMapsCoordUrl(p.latitude, p.longitude)}" target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
                </div>
              </div>`
            )
            .join('')}
        </div>
      </div>
    `;
  }

  function updateMarkers(patients = []) {
    cachedLocations = patients;
    const container = document.getElementById('patientMapContainer');
    if (!container) return;

    const withCoords = patients.filter(
      (p) => p.latitude !== null && p.latitude !== undefined && p.longitude !== null && p.longitude !== undefined
    );

    if (withCoords.length === 0) {
      if (ensureLeafletInitialized(container)) {
        markersLayer.clearLayers();
      } else {
        renderNoCoordsMessage(container);
      }
      return;
    }

    if (!ensureLeafletInitialized(container)) {
      renderFallbackCards(container, withCoords);
      return;
    }

    markersLayer.clearLayers();
    markersByPatientId.clear();

    const bounds = [];
    for (const p of withCoords) {
      const isEmergency = p.emergency_status === 'Emergency';
      const icon = window.L.divIcon({
        className: 'custom-map-pin-wrapper',
        html: `<div class="map-pin ${isEmergency ? 'map-pin-emergency' : 'map-pin-normal'}" title="${escapeHtml(p.full_name)}"></div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });

      const marker = window.L.marker([p.latitude, p.longitude], { icon }).bindPopup(buildPopupHtml(p));
      marker.addTo(markersLayer);
      markersByPatientId.set(p.patient_id, marker);
      bounds.push([p.latitude, p.longitude]);
    }

    if (bounds.length === 1) {
      leafletMap.setView(bounds[0], 14);
    } else {
      leafletMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    }
  }

  function focusPatient(patientId) {
    const p = cachedLocations.find((item) => item.patient_id === patientId);
    if (!p || p.latitude === null || p.longitude === null) return false;

    if (leafletMap) {
      leafletMap.invalidateSize();
      leafletMap.setView([p.latitude, p.longitude], 15, { animate: true });
      const marker = markersByPatientId.get(patientId);
      if (marker) marker.openPopup();
    }
    return true;
  }

  function refreshSize() {
    if (leafletMap) {
      setTimeout(() => {
        leafletMap.invalidateSize();
      }, 120);
    }
  }

  return {
    updateMarkers,
    focusPatient,
    refreshSize,
    googleMapsCoordUrl,
    googleMapsAddressUrl
  };
})();
