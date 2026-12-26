// Last Ticket Roulette on Cloudflare: a Worker serves the game under /last-ticket/ and hands its ws to one Durable Object, the Station,
// which runs the same rooms as the Node server.
//
// One object for every room is deliberate. Rooms are few and capped, and a single object awake all day
// stays inside the free plan's daily duration. Rooms live in memory: a new deployment ends running games.
import { DurableObject } from 'cloudflare:workers';
import * as engine from '../src/engine.js';
import * as ai from '../src/ai.js';
import { DEFAULT_LIMITS, DEFAULT_TIMING } from './config.js';
import { bucket, parseMessage, MAX_PAYLOAD } from './protocol.js';
import { createRooms } from './rooms.js';

const HOME = '/last-ticket/'; // the games site gives each game a folder; `npm run deploy` lays the files out to match
const SILENT_MS = 35000; // clients ping every 10 s

const sameOrigin = (request) => {
  const origin = request.headers.get('Origin');
  if (origin === null) return true; // not a browser; it could forge any value anyway
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch {
    return false;
  }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') return Response.redirect(`${url.origin}${HOME}${url.search}`, 302); // the workers.dev address
    if (url.pathname !== `${HOME}ws`) {
      const found = await env.ASSETS.fetch(request);
      if (found.status !== 404) return found;
      // while a new version spreads, its files can be missing for a moment: nobody may remember that for a year
      const missing = new Response(found.body, found);
      missing.headers.set('Cache-Control', 'no-store');
      return missing;
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    if (!sameOrigin(request)) return new Response('Forbidden', { status: 403 });
    return env.STATION.getByName('main').fetch(request);
  },
};

function send(peer, message) {
  if (!peer?.open) return;
  try {
    peer.socket.send(JSON.stringify(message));
  } catch {
    peer.open = false; // its close event does the rest
  }
}

export class Station extends DurableObject {
  peers = new Set();
  guessers = new Map(); // address -> bucket, so reconnecting does not reset the count
  rooms = null;
  watch = null;

  // Timers keep the object awake and billed, so they only run while somebody is here.
  wake() {
    this.rooms ??= createRooms({ engine, ai, send, limits: DEFAULT_LIMITS, timing: DEFAULT_TIMING });
    this.watch ??= setInterval(() => this.patrol(), 10000);
  }

  patrol() {
    const cutoff = Date.now() - SILENT_MS;
    for (const peer of [...this.peers]) if (peer.heard < cutoff) this.drop(peer, 1001, 'silent');
    const here = new Set([...this.peers].map((p) => p.ip));
    for (const [ip, b] of this.guessers) if (!here.has(ip) && b.full()) this.guessers.delete(ip);
    if (this.peers.size || this.rooms.size) return;
    clearInterval(this.watch);
    this.watch = null;
    this.rooms.close();
    this.rooms = null;
  }

  drop(peer, code, reason) {
    if (!this.peers.delete(peer)) return;
    peer.open = false;
    try { peer.socket.close(code, reason); } catch { /* already closed */ }
    try {
      this.rooms?.disconnect(peer);
    } catch (err) {
      console.error('Disconnect handling failed:', err);
    }
  }

  fetch(request) {
    const ip = request.headers.get('CF-Connecting-IP') ?? '?';
    let fromIp = 0;
    for (const p of this.peers) if (p.ip === ip) fromIp++;
    if (this.peers.size >= DEFAULT_LIMITS.maxConnections || fromIp >= DEFAULT_LIMITS.maxPerIp) {
      return new Response('Full', { status: 503 });
    }
    this.wake();
    const [client, socket] = Object.values(new WebSocketPair());
    socket.accept();
    if (!this.guessers.has(ip)) this.guessers.set(ip, bucket(DEFAULT_LIMITS.guesses, DEFAULT_LIMITS.guesses / 60));
    const peer = { socket, ip, ref: null, open: true, heard: Date.now(), guesses: this.guessers.get(ip), emotes: bucket(4, 1) };
    this.peers.add(peer);

    const rate = bucket(DEFAULT_LIMITS.burst, DEFAULT_LIMITS.perSecond);
    let strikes = 0;
    const strike = (message) => {
      if (++strikes > 20) return this.drop(peer, 1008, 'too many bad messages');
      send(peer, { t: 'error', message });
    };
    socket.addEventListener('message', ({ data }) => {
      if (!peer.open) return;
      try {
        peer.heard = Date.now();
        const size = typeof data === 'string' ? data.length : MAX_PAYLOAD + 1;
        if (size > MAX_PAYLOAD) return this.drop(peer, 1009, 'message too big');
        if (!rate.take()) return strike('Slow down.');
        const message = parseMessage(data);
        if (!message) return strike('Bad message.');
        this.rooms.handle(peer, message);
      } catch (err) {
        console.error('Message handling failed:', err);
        send(peer, { t: 'error', message: 'Server error.' });
      }
    });
    socket.addEventListener('close', () => this.drop(peer, 1000, 'bye'));
    socket.addEventListener('error', () => this.drop(peer, 1011, 'error'));
    return new Response(null, { status: 101, webSocket: client });
  }
}
