/**
 * server.js
 * -----------------------------------------------------------------------------
 * Cloud-Ready Entry Point for:
 * SMART PATIENT EMERGENCY MONITORING AND HOSPITAL MANAGEMENT SYSTEM
 * USING RASPBERRY PI PICO W.
 * -----------------------------------------------------------------------------
 */

const path = require('node:path');
const express = require('express');
const { PORT, NODE_ENV, IS_PRODUCTION } = require('./config/env');
const { db, initializeDatabase } = require('./database');
const { registerSseClient } = require('./utils/eventBus');
const { requireAuth } = require('./middleware/auth');
const { securityHeaders, createCorsMiddleware, createRateLimiter } = require('./middleware/security');

const authRouter = require('./routes/auth');
const patientsRouter = require('./routes/patients');
const appointmentsRouter = require('./routes/appointments');
const dashboardRouter = require('./routes/dashboard');
const { router: deviceRouter } = require('./routes/device');
const emergencyRouter = require('./routes/emergency');
const locationRouter = require('./routes/location');
const demoRouter = require('./routes/demo');

const app = express();

// Trust Render / reverse-proxy headers for accurate IP rate-limiting & secure cookies
app.set('trust proxy', 1);
app.disable('x-powered-by');

// Initialize SQLite schema & one-time fictional demo dataset
initializeDatabase();

// Global security headers & CORS policy
app.use(securityHeaders);
app.use('/api', createCorsMiddleware());

// Parse JSON and URL-encoded bodies safely
app.use(express.json({ limit: '256kb' }));
app.use(express.urlencoded({ extended: true, limit: '256kb' }));

// Serve static frontend files
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');
app.use(express.static(FRONTEND_DIR));

// Public health check for cloud load balancers (Render)
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1 AS ok').get();
    res.json({
      status: 'ok',
      environment: NODE_ENV,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(503).json({ status: 'error', message: 'Database unavailable' });
  }
});

// Rate limiters for auth & Pico W telemetry ingestion
const authLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 25,
  message: 'Too many authentication attempts. Please wait a minute and try again.'
});
const deviceLimiter = createRateLimiter({
  windowMs: 60_000,
  maxRequests: 180,
  message: 'Device telemetry rate limit exceeded.'
});

// Staff Authentication & RBAC routes
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/setup', authLimiter);
app.use('/api/auth', authRouter);

// Staff-authenticated Server-Sent Events (SSE) stream
app.get('/api/events', requireAuth, registerSseClient);

// Pico W device endpoint uses separate x-api-key auth inside routes/device.js
app.use('/api/device/readings', deviceLimiter);
app.use('/api/device', deviceRouter);

// Staff-protected Hospital & Monitoring APIs
app.use('/api/dashboard', dashboardRouter);
app.use('/api/patients', patientsRouter);
app.use('/api/emergency', emergencyRouter);
app.use('/api/location', locationRouter);
app.use('/api/appointments', appointmentsRouter);
app.use('/api/demo', demoRouter);

// Unknown API routes -> 404 JSON
app.use('/api', (req, res) => {
  res.status(404).json({
    message: `API endpoint not found: ${req.method} ${req.originalUrl}`
  });
});

// Clean multi-page HTML routes & fallback
for (const page of ['dashboard', 'patients', 'emergency', 'location']) {
  app.get(`/${page}`, (req, res) => {
    res.sendFile(path.join(FRONTEND_DIR, `${page}.html`));
  });
}

app.get('/{*splat}', (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
});

// Production error-handling middleware (no stack-trace leakage in production)
app.use((err, req, res, next) => {
  console.error('[Server Error]', IS_PRODUCTION ? err.message : err);

  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Malformed JSON in request body.' });
  }

  const statusCode = err.status || 500;
  const clientMessage =
    IS_PRODUCTION && statusCode >= 500
      ? 'An internal server error occurred.'
      : err.message || 'An unexpected server error occurred.';

  res.status(statusCode).json({ message: clientMessage });
});

if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`\nSmart Patient Emergency Monitoring & HMS (${NODE_ENV}) listening on port ${PORT}`);
  });

  const shutdown = (signal) => {
    console.log(`\nReceived ${signal}. Closing server and SQLite database...`);
    server.close(() => {
      try {
        db.close();
      } catch {
        // Ignore if already closed
      }
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = app;
