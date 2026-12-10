/**
 * utils/eventBus.js
 * -----------------------------------------------------------------------------
 * Server-Sent Events (SSE) broadcaster for real-time dashboard auto-refresh.
 * Whenever the RP2040 sends telemetry or an alert is acknowledged, all open
 * browser dashboards receive the event immediately.
 * -----------------------------------------------------------------------------
 */

const clients = new Set();

/**
 * Registers an Express response object as an active SSE client.
 * @param {import('express').Request} req
 * @param {import('express').Response} res
 */
function registerSseClient(req, res) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  // Send initial connected confirmation event
  res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

  clients.add(res);

  // Keepalive comment every 25s to prevent proxy/browser idle disconnects
  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
      clients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(res);
  });
}

/**
 * Broadcasts an event to all connected SSE clients.
 * @param {string} eventName
 * @param {object} payload
 */
function broadcastEvent(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(frame);
    } catch {
      clients.delete(client);
    }
  }
}

module.exports = {
  registerSseClient,
  broadcastEvent
};
