'use strict';
const http    = require('http');
const path    = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');
const log     = require('./logger');

function createServer(engine) {
  const app    = express();
  const server = http.createServer(app);
  const wss    = new WebSocketServer({ server });

  app.use(express.json());
  app.use(express.static(path.join(__dirname, '../public')));

  /* ── REST endpoints ────────────────────────────── */

  // Current snapshot (polled as fallback)
  app.get('/api/snapshot', (_, res) => res.json(engine.snapshot()));

  // Manual close a leg
  app.post('/api/close', async (req, res) => {
    const { symbol, side } = req.body;
    if (!symbol || !side) return res.status(400).json({ error: 'symbol and side required' });
    try {
      await engine.closeOneLeg(symbol, side);
      res.json({ ok: true });
    } catch (e) {
      log.error('Manual close error', { msg: e.message });
      res.status(500).json({ error: e.message });
    }
  });

  /* ── WebSocket broadcast ────────────────────────── */

  const clients = new Set();

  wss.on('connection', ws => {
    clients.add(ws);
    log.debug('Dashboard client connected');

    // send current state immediately
    ws.send(JSON.stringify({ type: 'snapshot', data: engine.snapshot() }));

    ws.on('close', () => clients.delete(ws));
    ws.on('error', () => clients.delete(ws));
  });

  // forward engine updates to all WS clients
  engine.onUpdate(snap => {
    const msg = JSON.stringify({ type: 'snapshot', data: snap });
    for (const ws of clients) {
      if (ws.readyState === 1) ws.send(msg);
    }
  });

  // forward log entries to dashboard
  log.onLog(entry => {
    const msg = JSON.stringify({ type: 'log', data: entry });
    for (const ws of clients) {
      if (ws.readyState === 1) ws.send(msg);
    }
  });

  return server;
}

module.exports = { createServer };
