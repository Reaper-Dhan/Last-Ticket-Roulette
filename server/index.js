// Last Ticket Roulette server: serves dist/ and runs the authoritative game at /ws.
import http from 'node:http';
import os from 'node:os';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import * as defaultEngine from '../src/engine.js';
import * as defaultAI from '../src/ai.js';
import { bucket, parseMessage, MAX_PAYLOAD } from './protocol.js';
import { createRooms } from './rooms.js';
import { DEFAULT_LIMITS, DEFAULT_TIMING } from './config.js';
import { staticHandler } from './static.js';

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));

export { DEFAULT_LIMITS, DEFAULT_TIMING };

// Browsers always send Origin on a WebSocket: it must be the page this server is serving.
function originAllowed(req, allowed) {
  const { origin, host } = req.headers;
  if (origin === undefined) return true; // not a browser; it could forge any value anyway
  if (allowed.includes(origin)) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.host === String(host).toLowerCase();
  } catch {
    return false;
  }
}

function send(ws, message) {
  if (!ws || ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > 1 << 20) return ws.terminate(); // reader has stalled
  ws.send(JSON.stringify(message));
}

export async function startServer({
  port = 8790,
  host = '0.0.0.0',
  dist = DIST,
  engine = defaultEngine,
  ai = defaultAI,
  limits: limitOverrides,
  timing: timingOverrides,
  allowedOrigins = [],
} = {}) {
  const limits = { ...DEFAULT_LIMITS, ...limitOverrides };
  const timing = { ...DEFAULT_TIMING, ...timingOverrides };
  const rooms = createRooms({ engine, ai, send, limits, timing });
  const server = http.createServer(staticHandler(dist));
  server.maxConnections = limits.maxConnections * 3;
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD, perMessageDeflate: false });
  const perIp = new Map();
  const guessers = new Map(); // address -> bucket, so reconnecting does not reset the count

  function reject(socket, status) {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  }

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    const ip = req.socket.remoteAddress ?? '?';
    if ((req.url ?? '').split('?')[0] !== '/ws') return reject(socket, '404 Not Found');
    if (!originAllowed(req, allowedOrigins)) return reject(socket, '403 Forbidden');
    if (wss.clients.size >= limits.maxConnections || (perIp.get(ip) ?? 0) >= limits.maxPerIp) {
      return reject(socket, '503 Service Unavailable');
    }
    wss.handleUpgrade(req, socket, head, (ws) => connection(ws, ip));
  });

  function connection(ws, ip) {
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
    if (!guessers.has(ip)) guessers.set(ip, bucket(limits.guesses, limits.guesses / 60));
    ws.ip = ip;
    ws.ref = null;
    ws.alive = true;
    ws.guesses = guessers.get(ip);
    ws.emotes = bucket(4, 1);
    const rate = bucket(limits.burst, limits.perSecond);
    let strikes = 0;

    const strike = (message) => {
      if (++strikes > 20) return ws.close(1008, 'too many bad messages');
      send(ws, { t: 'error', message });
    };

    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {}); // oversized or broken frames; 'close' follows
    ws.on('message', (data, isBinary) => {
      if (ws.readyState !== ws.OPEN) return;
      try {
        if (!rate.take()) return strike('Slow down.');
        const message = isBinary ? null : parseMessage(data.toString());
        if (!message) return strike('Bad message.');
        rooms.handle(ws, message);
      } catch (err) {
        console.error('Message handling failed:', err);
        send(ws, { t: 'error', message: 'Server error.' });
      }
    });
    ws.on('close', () => {
      const left = perIp.get(ip) - 1;
      if (left > 0) perIp.set(ip, left);
      else perIp.delete(ip);
      try {
        rooms.disconnect(ws);
      } catch (err) {
        console.error('Disconnect handling failed:', err);
      }
    });
  }

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
    for (const [ip, b] of guessers) if (!perIp.has(ip) && b.full()) guessers.delete(ip);
  }, timing.heartbeatMs);
  heartbeat.unref();

  await new Promise((resolve, reject_) => {
    server.once('error', reject_);
    server.listen(port, host, () => {
      server.off('error', reject_);
      resolve();
    });
  });

  return {
    port: server.address().port,
    get roomCount() { return rooms.size; },
    async close() {
      clearInterval(heartbeat);
      rooms.close();
      for (const ws of wss.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

export function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

async function main() {
  const port = Number(process.env.PORT || 8790);
  const host = process.env.HOST || '0.0.0.0';
  const allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  let app;
  try {
    app = await startServer({ port, host, allowedOrigins });
  } catch (err) {
    console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to another number.` : err.message);
    process.exit(1);
  }
  console.log(`Last Ticket Roulette is boarding.\n  This machine: http://localhost:${app.port}`);
  if (host === '0.0.0.0') for (const ip of lanAddresses()) console.log(`  Same network: http://${ip}:${app.port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => process.exit(0)));
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main();
