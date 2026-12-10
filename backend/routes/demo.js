/**
 * routes/demo.js
 * -----------------------------------------------------------------------------
 * REST API endpoints for managing fictional demonstration data safely:
 *   POST   /api/demo/load  - Idempotently loads 10 fictional patients & sample data
 *   DELETE /api/demo       - Clears ONLY demo records (is_demo = 1), preserving
 *                            all user-created records (is_demo = 0).
 * -----------------------------------------------------------------------------
 */

const express = require('express');
const { loadDemoData, clearDemoData } = require('../database');
const { broadcastEvent } = require('../utils/eventBus');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth, requireRole('admin'));

// POST /api/demo/load
router.post('/load', (req, res, next) => {
  try {
    const summary = loadDemoData();
    broadcastEvent('demo_changed', { action: 'loaded', summary });

    const totalAdded =
      summary.insertedPatients +
      summary.insertedDevices +
      summary.insertedReadings +
      summary.insertedAlerts +
      summary.insertedAppointments;

    res.json({
      message:
        totalAdded > 0
          ? `Loaded demo data (${summary.insertedPatients} patients, ${summary.insertedAlerts} emergency alerts, ${summary.insertedAppointments} appointments).`
          : 'Demo data is already loaded (no duplicates inserted).',
      summary
    });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/demo
router.delete('/', (req, res, next) => {
  try {
    const deleted = clearDemoData();
    broadcastEvent('demo_changed', { action: 'cleared', deleted });

    res.json({
      message: `Cleared demo data (${deleted.patients} demo patients, ${deleted.alerts} alerts, ${deleted.appointments} appointments). User-created records were preserved.`,
      deleted
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
