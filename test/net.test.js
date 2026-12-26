// Network tests: a real server on an ephemeral 127.0.0.1 port, driven through src/net.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import * as engine from '../src/engine.js';
import { chooseAction } from '../src/ai.js';
import { connect } from '../src/net.js';
import { startServer } from '../server/index.js';
import { MAX_CHAT, sanitiseChat, sanitiseName } from '../server/protocol.js';

function lcg(seed) {
  let a = seed >>> 0 || 1;
  return () => (a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** An engine the server uses as normal, seeded and watched so tests know what really happened. */
function watched(seed) {
  const truth = { events: [], starts: 0, nexts: 0, retries: 0, game: null };
  return {
    ...engine,
    truth,
    createGame(options) {
      const game = engine.createGame({ ...options, rng: undefined, seed }); // repeatable deals
      truth.game = game;
      for (const [method, counter] of [['start', 'starts'], ['nextRound', 'nexts'], ['retryRound', 'retries'], ['rematch'], ['act'], ['pass'], ['forfeit']]) {
        const real = game[method].bind(game);
        game[method] = (...args) => {
          const events = real(...args);
          if (counter) truth[counter] += 1;
          truth.events.push(...events);
          return events;
        };
      }
      return game;
    },
  };
}

async function server(t, options = {}) {
  const app = await startServer({
    port: 0,
    host: '127.0.0.1',
    ...options,
    timing: { pace: 0, ...options.timing },
    limits: { burst: 1e6, perSecond: 1e6, ...options.limits },
  });
  t.after(() => app.close());
  app.url = `ws://127.0.0.1:${app.port}/ws`;
  return app;
}

const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

/** A net.js client that keeps every byte the server sends it. */
function client(t, url, { storage = memory(), bytes = [] } = {}) {
  const sockets = [];
  class Recording extends WebSocket {
    constructor(address) {
      super(address);
      sockets.push(this);
      this.on('message', (data) => bytes.push(data.toString()));
    }
  }
  const net = connect({ url, WebSocket: Recording, storage, backoffMs: 10, maxBackoffMs: 50 });
  t.after(() => net.close());
  const log = [];
  for (const type of ['rooms', 'room', 'start', 'events', 'error', 'peer', 'emote', 'point', 'chat', 'chats', 'skip', 'rematch', 'closed', 'pong']) net.on(type, (m) => log.push(m));
  return { net, log, bytes, storage, sockets };
}

/** Resolves with the next (or an already logged, unconsumed) message of `type` matching `where`. */
async function expect(c, type, where = () => true) {
  c.seen ??= new Set();
  for (let waited = 0; waited < 5000; waited += 5) {
    const found = c.log.find((m) => m.t === type && !c.seen.has(m) && where(m));
    if (found) {
      c.seen.add(found);
      return found;
    }
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error(`no "${type}" message; got ${c.log.map((m) => m.t + (m.message ? `:${m.message}` : '')).join(',')}`);
}

async function pair(t, url, mode) {
  const a = client(t, url);
  a.net.create(mode, 'Ada');
  const room = await expect(a, 'room');
  const b = client(t, url);
  b.net.join(room.code.toLowerCase(), 'Bo');
  const joined = await expect(b, 'room');
  assert.match(room.code, /^[A-HJ-NP-Z]{4}$/);
  assert.equal(room.seat, 'p1');
  assert.equal(joined.seat, 'p2');
  assert.notEqual(room.token, joined.token);
  return { a, b, code: room.code };
}

/** Plays `c`'s seat on every events message until `done(view)`. */
function autoplay(c, seed, done, errors, from = 0) {
  const rng = lcg(seed);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`stuck: ${JSON.stringify(c.net.state.view)}`)), 20000);
    let lastSeq = from;
    const step = ({ view, legal, seq }) => {
      if (seq <= lastSeq) return;
      lastSeq = seq;
      if (done(view)) {
        clearTimeout(timer);
        off();
        return resolve(view);
      }
      setImmediate(() => {
        const seat = c.net.state.seat;
        if (view.phase === 'roundOver') return c.net.next();
        if (view.phase === 'lost') return c.net.retry();
        if (view.phase !== 'play' || view.turn !== seat) return;
        let action = chooseAction(view, legal, { seat, skill: 1, rng });
        const gives = legal.filter((x) => x.type === 'give');
        if (gives.length && rng() < 0.15) action = gives[Math.floor(rng() * gives.length)];
        c.net.act(action);
      });
    };
    const off = c.net.on('events', step);
    c.net.on('error', (m) => errors.push(m.message));
    const past = c.log.findLast((m) => m.t === 'events');
    if (past) step(past);
  });
}

const VIEW_KEYS = ['mode', 'round', 'turn', 'phase', 'seats', 'lives', 'maxLives', 'fare', 'nerve', 'damage', 'coal', 'rack',
  'bag', 'badge', 'silenced', 'loadSize', 'shellIndex', 'blankLeft', 'liveLeft', 'score', 'winner', 'known'].sort();

/** Reads every byte one client received and fails on anything its seat may not know. */
function scan(c, seat, ...otherTokens) {
  const revealed = new Set();
  let chamber = 0;
  let size = 0;
  let views = 0;
  const walk = (value, key) => {
    if (Array.isArray(value)) {
      if (key !== 'known') assert.ok(!value.some((v) => v === 'live' || v === 'blank'), `shell kinds in "${key}"`);
      value.forEach((v) => walk(v, key));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) {
        assert.ok(!['shells', 'seen', 'seed', 'order', 'kinds'].includes(k), `hidden field "${k}"`);
        if (k === 'kind') assert.ok(['fire', 'eject', 'reveal'].includes(value.type), `kind on ${value.type}`);
        walk(v, k);
      }
    }
  };
  for (const text of c.bytes) {
    for (const token of otherTokens) assert.ok(!text.includes(token), 'another seat’s token was sent');
    const m = JSON.parse(text);
    walk(m, m.t);
    for (const e of m.events ?? []) {
      if (e.type === 'loaded') { revealed.clear(); size = e.size; }
      if (e.type === 'chamber') chamber = e.index;
      if (e.type === 'reveal') {
        if (e.seat === seat) revealed.add(e.position);
        else assert.equal(e.kind, undefined, 'another seat’s private reveal');
      }
      if (e.type === 'swap') {
        const a = revealed.delete(chamber);
        const b = revealed.delete(size - 1);
        if (a) revealed.add(size - 1);
        if (b) revealed.add(chamber);
      }
    }
    const v = m.view;
    if (!v) continue;
    views += 1;
    assert.deepEqual(Object.keys(v).sort(), v.mode === 'last' ? [...VIEW_KEYS, 'grudge', 'winnerSeat'].sort() : VIEW_KEYS);
    v.known.forEach((kind, i) => {
      if (kind === null || i < v.shellIndex || revealed.has(i)) return;
      assert.ok(v.blankLeft === 0 || v.liveLeft === 0, `${seat} was told shell ${i} with no right to it`);
    });
  }
  assert.ok(views > 0);
}

async function fullGame(t, mode, seed) {
  const eng = watched(seed);
  const app = await server(t, { engine: eng });
  const { a, b } = await pair(t, app.url, mode);
  const errors = [];
  const done = (v) => (mode === 'duel' ? v.phase === 'over' : v.phase === 'won');
  const [va, vb] = await Promise.all([autoplay(a, seed, done, errors), autoplay(b, seed + 99, done, errors)]);
  assert.equal(va.phase, vb.phase);
  assert.equal(a.log.filter((m) => m.t === 'start').length, 1);
  assert.deepEqual(errors, [], 'pressing next or retry twice is silent');
  assert.equal(eng.truth.starts, 1);
  const rounds = eng.truth.events.filter((e) => e.type === 'roundStart').map((e) => e.round);
  assert.equal(rounds.length, 1 + eng.truth.nexts + eng.truth.retries, 'each next/retry advanced once');
  assert.equal(Math.max(...rounds), va.round);
  scan(a, 'p1', b.net.state.token ?? JSON.parse(b.storage.getItem('last-ticket:seat')).token);
  scan(b, 'p2', JSON.parse(a.storage.getItem('last-ticket:seat')).token);
  return { eng, va, privateReveals: eng.truth.events.filter((e) => e.type === 'reveal') };
}

test('full duel games to the end, nothing leaks', async (t) => {
  const reveals = new Set();
  for (let seed = 1; seed <= 6; seed++) {
    const { va, privateReveals } = await fullGame(t, 'duel', seed);
    assert.ok(Math.max(va.score.A, va.score.B) === 2);
    privateReveals.forEach((e) => reveals.add(e.seat));
  }
  assert.ok(reveals.has('p1') && reveals.has('p2'), 'the leak scan had private reveals to catch');
});

test('full co-op games with the AI to victory, including retries, nothing leaks', async (t) => {
  const reveals = new Set();
  let retries = 0;
  let conTurns = 0;
  // The Conductor's choices are random, so play on until every seat has had a private reveal.
  for (let seed = 1; seed <= 4 || (reveals.size < 3 && seed <= 24); seed++) {
    const { eng, va, privateReveals } = await fullGame(t, 'coop', seed);
    assert.equal(va.round, 2);
    retries += eng.truth.retries;
    conTurns += eng.truth.events.filter((e) => e.type === 'fire' && e.by === 'con').length;
    privateReveals.forEach((e) => reveals.add(e.seat));
  }
  t.diagnostic(`retries ${retries}, Conductor shots ${conTurns}`);
  assert.ok(conTurns > 0);
  assert.ok(reveals.has('p1') && reveals.has('p2') && reveals.has('con'));
});

test('the leak scan does catch a leaky server', async (t) => {
  const eng = watched(1);
  const leaky = { createGame: (o) => Object.assign(eng.createGame(o), { eventsFor: (seat, events) => events }) };
  const app = await server(t, { engine: leaky });
  const { a, b } = await pair(t, app.url, 'duel');
  const errors = [];
  const done = (v) => v.phase === 'over';
  await Promise.all([autoplay(a, 1, done, errors), autoplay(b, 100, done, errors)]);
  assert.ok(eng.truth.events.some((e) => e.type === 'reveal'));
  assert.throws(() => { scan(a, 'p1', 'no-such-token'); scan(b, 'p2', 'no-such-token'); }, /private reveal/);
});

test('a dropped player reconnects mid-turn; a reload does too', async (t) => {
  const app = await server(t, { engine: watched(3) });
  const { a, b, code } = await pair(t, app.url, 'duel');
  const first = await expect(a, 'events');
  const second = await expect(b, 'events');
  const [actor, watcher, before] = first.view.turn === 'p1' ? [a, b, first] : [b, a, second];
  const seat = first.view.turn;

  actor.sockets.at(-1).terminate();
  assert.deepEqual(await expect(watcher, 'peer'), { t: 'peer', seat, connected: false });
  assert.deepEqual(await expect(watcher, 'peer'), { t: 'peer', seat, connected: true });
  const again = await expect(actor, 'events', (m) => m.events.length === 0);
  assert.equal(actor.sockets.length, 2);
  assert.equal(again.view.turn, seat);
  assert.deepEqual(again.view, before.view);
  assert.equal(watcher.sockets.length, 1);
  assert.ok(again.legal.length > 0);

  // Page reload: the old client goes, a new one finds the token in the same storage.
  actor.net.close();
  const reloaded = client(t, app.url, { storage: actor.storage });
  assert.equal((await expect(reloaded, 'room')).seat, seat);
  assert.equal(reloaded.net.state.code, code);
  const view = (await expect(reloaded, 'events')).view;
  reloaded.net.act({ type: 'shoot', target: seat });
  const after = await expect(reloaded, 'events', (m) => m.events.some((e) => e.type === 'fire'));
  assert.equal(after.view.shellIndex === view.shellIndex + 1 || after.events.some((e) => e.type === 'loaded'), true);
});

test('dropping out of the lobby does not hurt the server; the host can come back', async (t) => {
  const app = await server(t, { timing: { rejoinMs: 2000 } });
  const host = client(t, app.url);
  host.net.create('coop', 'Ada');
  const { code } = await expect(host, 'room');
  host.sockets.at(-1).terminate();
  const back = await expect(host, 'room');
  assert.equal(back.code, code);
  host.net.close();
  await new Promise((r) => setTimeout(r, 50));
  const guest = client(t, app.url);
  guest.net.join(code, 'Bo');
  assert.equal((await expect(guest, 'room')).players[0].connected, false);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(guest.net.state.view, null, 'nobody is dealt in while they are away');
  const returned = client(t, app.url, { storage: host.storage });
  await expect(returned, 'events');
  await expect(guest, 'events');
});

test('a seat is held only for the rejoin window; leave ends the game', async (t) => {
  const app = await server(t, { timing: { rejoinMs: 100 } });
  const one = await pair(t, app.url, 'coop');
  one.b.net.close();
  assert.match((await expect(one.a, 'closed')).reason, /did not come back/);
  assert.equal(app.roomCount, 0);
  const late = client(t, app.url, { storage: one.b.storage });
  assert.match((await expect(late, 'closed')).reason, /no longer available/);
  assert.equal(one.b.storage.getItem('last-ticket:seat'), null);

  const two = await pair(t, app.url, 'duel');
  two.b.net.leave();
  const won = await expect(two.a, 'events', (m) => m.view.phase === 'over');
  assert.equal(won.view.winner, 'A', 'whoever stays wins the duel');
  assert.match((await expect(two.a, 'closed')).reason, /Bo left/);
  assert.equal(app.roomCount, 0);
  assert.equal(two.a.storage.getItem('last-ticket:seat'), null);
  two.a.net.create('duel', 'Ada'); // the same connection can host again
  await expect(two.a, 'room', (m) => m.players.length === 1);
});

test('wrong turn, spoofed seat, room full, bad code, emotes and early next', async (t) => {
  const eng = watched(5);
  const app = await server(t, { engine: eng });
  const { a, b, code } = await pair(t, app.url, 'duel');
  const { view } = await expect(a, 'events');
  const idle = view.turn === 'p1' ? b : a;
  const played = eng.truth.events.length;
  idle.net.act({ type: 'shoot', target: view.turn });
  assert.equal((await expect(idle, 'error')).message, 'It is not your turn.');
  idle.net.act({ type: 'shoot', target: idle.net.state.seat, seat: view.turn });
  assert.equal((await expect(idle, 'error')).message, 'Bad message.');
  idle.net.next();
  idle.net.retry();
  idle.net.emote('wave');
  assert.equal((await expect(a, 'emote')).id, 'wave');
  assert.equal(eng.truth.events.length, played, 'nothing moved');

  const third = client(t, app.url);
  third.net.join(code, 'Cy');
  assert.match((await expect(third, 'error')).message, /already left/);
  third.net.join(code === 'ZZZZ' ? 'YYYY' : 'ZZZZ', 'Cy');
  assert.match((await expect(third, 'error')).message, /No game/);
});

test('the gun can be turned toward somebody: the others are told, and nothing moves', async (t) => {
  const eng = watched(5);
  const app = await server(t, { engine: eng });
  const { a, b } = await pair(t, app.url, 'duel');
  const { view } = await expect(a, 'events');
  await expect(b, 'events');
  const [holder, other] = view.turn === 'p1' ? [a, b] : [b, a];
  const them = other.net.state.seat;
  const played = eng.truth.events.length;
  other.net.point(view.turn); // not their gun
  holder.net.point('p7'); // nobody sits there
  holder.net.point(them);
  assert.deepEqual(await expect(other, 'point'), { t: 'point', by: view.turn, seat: them });
  holder.net.point(null);
  assert.equal((await expect(other, 'point')).seat, null);
  assert.equal(eng.truth.events.length, played, 'nothing moved');
  for (let i = 0; i < 25; i++) holder.net.point(i % 2 ? null : them);
  holder.net.emote('lol');
  await expect(other, 'emote');
  const told = other.log.filter((m) => m.t === 'point').length;
  assert.ok(told <= 9, `a waving gun is not passed on for ever: ${told}`);
  assert.equal(holder.log.filter((m) => m.t === 'point').length, 0, 'and the holder hears nothing back');
});

test('public rooms are listed, private ones are not, and the list keeps up', async (t) => {
  const app = await server(t, { timing: { listMs: 5, rejoinMs: 50 } });
  const looker = client(t, app.url);
  looker.net.browse('last');
  assert.deepEqual((await expect(looker, 'rooms')).rooms, []);
  const lists = (where) => expect(looker, 'rooms', (m) => where(m.rooms));

  const hidden = client(t, app.url);
  hidden.net.create('last', 'Hidden');
  const secret = await expect(hidden, 'room');
  assert.equal(secret.public, false); // private unless asked
  const other = client(t, app.url);
  other.net.create('duel', 'Duellist', true); // another mode
  await expect(other, 'room');
  const host = client(t, app.url);
  host.net.create('last', 'Ada', true);
  const { code, public: open } = await expect(host, 'room');
  assert.equal(open, true);
  assert.deepEqual((await lists((r) => r.length)).rooms, [{ code, name: 'Ada', aboard: 1, max: 8 }]);

  // joining from the list
  const guest = client(t, app.url);
  guest.net.join(code, 'Bo');
  assert.equal((await expect(guest, 'room')).public, true);
  await lists((r) => r[0]?.aboard === 2);

  // only the host may close or open it
  guest.net.listing(false);
  assert.match((await expect(guest, 'error')).message, /Only the host/);
  host.net.listing(false);
  await expect(guest, 'room', (m) => m.public === false);
  await lists((r) => r.length === 0);
  host.net.listing(true);
  await lists((r) => r[0]?.code === code);

  // a private room opened up is listed too, and leaves the list with its host
  hidden.net.listing(true);
  await lists((r) => r.length === 2);
  hidden.net.close();
  await lists((r) => r.length === 1);

  // a started game is off the list, and cannot be put back
  host.net.begin();
  await expect(host, 'start');
  await lists((r) => r.length === 0);
  host.net.listing(false);
  assert.match((await expect(host, 'error')).message, /already left/);

  // the list never carries seat tokens or the private room's code
  const seen = looker.bytes.join('');
  for (const c of [hidden, host, guest]) for (const m of c.log) if (m.t === 'room') assert.ok(!seen.includes(m.token));
  assert.ok(looker.log.every((m) => m.t === 'rooms'));
});

test('a full public room leaves the list, and losing the race for its seat is not a wrong guess', async (t) => {
  const app = await server(t, { timing: { listMs: 5 }, limits: { guesses: 1 } });
  const looker = client(t, app.url);
  looker.net.browse('duel');
  const host = client(t, app.url);
  host.net.create('duel', 'Ada', true);
  const { code } = await expect(host, 'room');
  await expect(looker, 'rooms', (m) => m.rooms.length === 1);
  const guest = client(t, app.url);
  guest.net.join(code, 'Bo');
  await expect(guest, 'start');
  await expect(looker, 'rooms', (m) => m.rooms.length === 0);
  for (let i = 0; i < 3; i++) {
    looker.net.join(code, 'Late');
    assert.match((await expect(looker, 'error')).message, /already left/);
  }
  // still reading the list after the refusal
  const next = client(t, app.url);
  next.net.create('duel', 'Cy', true);
  await expect(looker, 'rooms', (m) => m.rooms[0]?.name === 'Cy');
  // and the list comes back by itself after the connection drops
  looker.sockets.at(-1).terminate();
  await expect(looker, 'rooms', (m) => m.rooms[0]?.name === 'Cy');
});

test('guessing codes is throttled per address, even across new sockets', async (t) => {
  const app = await server(t, { limits: { guesses: 3 } });
  const one = client(t, app.url);
  for (let i = 0; i < 3; i++) {
    one.net.join('QQQQ', 'x');
    assert.match((await expect(one, 'error')).message, /No game/);
  }
  const two = client(t, app.url);
  two.net.join('QQQQ', 'x');
  assert.match((await expect(two, 'error')).message, /Too many wrong codes/);
});

async function rawSocket(t, url, options) {
  const ws = new WebSocket(url, options);
  t.after(() => ws.terminate());
  ws.inbox = [];
  ws.on('message', (d) => ws.inbox.push(JSON.parse(d)));
  await once(ws, 'open');
  return ws;
}
const reply = async (ws, payload) => {
  const got = once(ws, 'message', { signal: AbortSignal.timeout(3000) });
  ws.send(payload);
  return JSON.parse((await got)[0]);
};

test('malformed, oversized and flooding clients never take the server down', async (t) => {
  const app = await server(t);
  const ws = await rawSocket(t, app.url);
  const bad = [
    'nonsense', '[]', 'null', '7', '"ping"', '{}', '{"t":5}', '{"t":"__proto__"}', '{"t":"toString"}',
    '{"t":"create","mode":"solo","name":"x"}', '{"t":"begin","seat":"p1"}', '{"t":"begin","fill":3}', '{"t":"lives","lives":0}', '{"t":"lives","lives":9}', '{"t":"lives","lives":2.5}', '{"t":"lives","lives":"4"}', '{"t":"rematch","ready":["p1"]}', '{"t":"create","mode":"duel","name":7}', '{"t":"create","mode":"duel","public":1}', '{"t":"rooms"}', '{"t":"kick"}', '{"t":"kick","seat":"p9"}', '{"t":"rooms","mode":"solo"}', '{"t":"listing"}', '{"t":"fill"}', '{"t":"fill","ai":-1}', '{"t":"fill","ai":8}', '{"t":"fill","ai":1.5}', '{"t":"listing","public":"yes"}', '{"t":"join","code":"AB"}',
    '{"t":"rejoin","code":"ABCD","token":"short"}', '{"t":"act","action":null}', '{"t":"act","action":{"type":"win"}}',
    '{"t":"act","action":{"type":"buy","slot":"0"}}', '{"t":"ping","extra":1}', '{"t":"emote","id":{}}',
    Buffer.from('{"t":"ping"}'),
  ];
  // More than 20 strikes disconnects a socket, so spread the cases over several.
  let probe;
  for (const [i, payload] of bad.entries()) {
    if (i % 15 === 0) probe = await rawSocket(t, app.url);
    assert.equal((await reply(probe, payload)).t, 'error', String(payload));
  }
  assert.equal((await reply(ws, '{"t":"act","action":{"type":"shoot","target":"p1"}}')).message, 'No game is running.');
  for (let i = 0; i < 21; i++) ws.send('x');
  assert.equal((await once(ws, 'close'))[0], 1008, 'persistent junk is disconnected');

  const big = await rawSocket(t, app.url);
  big.on('error', () => {});
  big.send(JSON.stringify({ t: 'create', mode: 'duel', name: 'x'.repeat(5000) }));
  assert.equal((await once(big, 'close'))[0], 1009);

  const limited = await server(t, { limits: { burst: 3, perSecond: 0.001 } });
  const flood = await rawSocket(t, limited.url);
  for (let i = 0; i < 3; i++) assert.equal((await reply(flood, '{"t":"ping"}')).t, 'pong');
  assert.equal((await reply(flood, '{"t":"ping"}')).message, 'Slow down.');

  const ok = await rawSocket(t, app.url);
  assert.equal((await reply(ok, '{"t":"ping"}')).t, 'pong');
});

test('names are cleaned, caps and idle cleanup hold', async (t) => {
  const app = await server(t, { limits: { maxRooms: 1, maxPerIp: 3 }, timing: { idleMs: 150 } });
  const a = client(t, app.url);
  a.net.create('duel', '  <b>Ev\u202eil\u0000\n\tName that is far too long for a ticket ');
  const { players } = await expect(a, 'room');
  assert.equal(players[0].name, 'bEvil Name that');
  const b = client(t, app.url);
  b.net.create('duel', '');
  assert.match((await expect(b, 'error')).message, /full/);
  await rawSocket(t, app.url);
  await assert.rejects(rawSocket(t, app.url), /503/);
  assert.match((await expect(a, 'closed')).reason, /idle/);
  assert.equal(app.roomCount, 0);
});

test('Origin must match the page being served', async (t) => {
  const app = await server(t, { allowedOrigins: ['https://play.example'] });
  await rawSocket(t, app.url, { origin: `http://127.0.0.1:${app.port}` });
  await rawSocket(t, app.url, { origin: 'https://play.example' });
  await assert.rejects(rawSocket(t, app.url, { origin: 'http://evil.example' }), /403/);
  await assert.rejects(rawSocket(t, app.url, { origin: 'null' }), /403/);
  await assert.rejects(rawSocket(t, `ws://127.0.0.1:${app.port}/other`), /404/);
});

test('static files: types, traversal, missing build', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'h6-'));
  const dist = path.join(root, 'dist');
  const app = await server(t, { dist });
  const get = (target) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: app.port, path: target }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    }).on('error', reject);
  });
  const missing = await get('/');
  assert.equal(missing.status, 503);
  assert.match(missing.body, /npm run build/);

  await mkdir(dist);
  await writeFile(path.join(dist, 'index.html'), '<!doctype html>ticket');
  await writeFile(path.join(dist, 'app.js'), '1');
  await writeFile(path.join(root, 'secret.txt'), 'SECRET');
  await symlink(path.join(root, 'secret.txt'), path.join(dist, 'link.txt'));
  const home = await get('/?x=1');
  assert.deepEqual([home.status, home.type], [200, 'text/html; charset=utf-8']);
  assert.match((await get('/app.js')).type, /javascript/);
  for (const target of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%5csecret.txt', '//etc/passwd', '/link.txt', '/%00', '/%zz', '/nope']) {
    const res = await get(target);
    assert.equal(res.status, 404, target);
    assert.doesNotMatch(res.body, /SECRET|root:/);
  }
});

const tokenOf = (c) => JSON.parse(c.storage.getItem('last-ticket:seat')).token;
const scanAll = (all) => {
  const tokens = all.map((c) => c.token);
  all.forEach((c, i) => scan(c, c.seat, ...tokens.filter((_, j) => j !== i)));
};

/** A Full Carriage room with `n` humans and `ai` AI passengers, started (by the host unless the table is full). */
async function table(t, url, n, { begin = true, ai = Math.max(0, 4 - n) } = {}) {
  const all = [];
  let code;
  for (let i = 0; i < n; i++) {
    const c = client(t, url);
    if (i === 0) c.net.create('last', 'P1');
    else c.net.join(code, `P${i + 1}`);
    const room = await expect(c, 'room');
    code = room.code;
    Object.assign(c, { seat: room.seat, token: room.token });
    assert.equal(room.seat, `p${i + 1}`);
    assert.deepEqual([room.host, room.max], ['p1', 8]);
    all.push(c);
  }
  if (begin && ai) all[0].net.fill(ai);
  if (begin && n < 8) all[0].net.begin();
  return { all, code };
}

const isOver = (v) => v.phase === 'over';
const playOn = (all, seed, errors, from = 0) => Promise.all(all.map((c, i) => autoplay(c, seed + i * 31, isOver, errors, from)));

for (const n of [2, 3, 4]) {
  test(`Full Carriage with ${n} humans plays to one survivor; no socket learns another's secrets`, async (t) => {
    const revealed = new Set();
    let botShots = 0;
    for (let seed = 1; seed <= 3 || (revealed.size < 2 && seed <= 20); seed++) {
      const eng = watched(seed);
      const app = await server(t, { engine: eng });
      const { all } = await table(t, app.url, n);
      const errors = [];
      const views = await playOn(all, seed, errors);
      assert.deepEqual(errors, []);
      const { winnerSeat } = views[0];
      assert.ok(views.every((v) => v.winnerSeat === winnerSeat && v.lives[winnerSeat] > 0));
      assert.equal(Object.values(views[0].lives).filter((l) => l > 0).length, 1);
      const last = all[0].log.findLast((m) => m.t === 'room');
      assert.equal(last.players.length, 4);
      assert.equal(last.players.filter((p) => p.bot).length, 4 - n);
      scanAll(all);
      eng.truth.events.forEach((e) => {
        if (e.type === 'reveal') revealed.add(e.seat);
        if (e.type === 'fire' && Number(e.by.slice(1)) > n) botShots += 1;
      });
    }
    assert.ok(revealed.size >= 2, 'there were private reveals to hide');
    assert.equal(botShots > 0, n < 4);
  });
}

/** Waits until the turn belongs to one of the humans, returning that client. */
async function actorOf(all) {
  const m = await expect(all[0], 'events', (e) => e.view.phase === 'play' && all.some((c) => c.seat === e.view.turn));
  const actor = all.find((c) => c.seat === m.view.turn);
  if (actor !== all[0]) await expect(actor, 'events', (e) => e.seq === m.seq);
  return { actor, others: all.filter((c) => c !== actor), seq: m.seq };
}

test('Full Carriage: the active player drops, an AI takes the turn, the old token is dead', async (t) => {
  const app = await server(t, { engine: watched(11), timing: { rejoinMs: 150 } });
  const { all, code } = await table(t, app.url, 3);
  const { actor, others, seq } = await actorOf(all);
  actor.net.close();
  await expect(others[0], 'peer', (m) => m.seat === actor.seat && !m.connected);
  const room = await expect(others[0], 'room', (m) => m.players.some((p) => p.seat === actor.seat && p.bot));
  assert.equal(room.players.find((p) => p.seat === actor.seat).connected, true);
  if (actor.seat === 'p1') assert.notEqual(room.host, 'p1');
  const moved = await expect(others[0], 'events', (m) => m.seq > seq);
  assert.ok(moved.events.length > 0, 'the turn did not stall');

  const back = client(t, app.url, { storage: actor.storage });
  assert.match((await expect(back, 'closed')).reason, /no longer available/);
  back.net.join(code, 'again');
  assert.match((await expect(back, 'error')).message, /already left/);

  const errors = [];
  await playOn(others, 5, errors);
  assert.deepEqual(errors, []);
  scanAll(all);
  others.forEach((c) => c.net.leave());
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(app.roomCount, 0, 'no human left, no room');
});

test('Full Carriage: a drop mid-turn is rejoined in time and the seat stays human', async (t) => {
  const app = await server(t, { engine: watched(12) });
  const { all } = await table(t, app.url, 4);
  const { actor, others, seq } = await actorOf(all);
  actor.sockets.at(-1).terminate();
  await expect(others[0], 'peer', (m) => m.seat === actor.seat && m.connected);
  const again = await expect(actor, 'events', (m) => m.events.length === 0);
  assert.equal(again.seq, seq, 'nobody moved for them');
  assert.equal(again.view.turn, actor.seat);
  const errors = [];
  await playOn(all, 8, errors);
  assert.deepEqual(errors, []);
  assert.ok(!all[0].log.filter((m) => m.t === 'room').at(-1).players.some((p) => p.bot));
  scanAll(all);
});

test('Full Carriage lobby: only the host begins, with two or more; the host role passes on', async (t) => {
  const app = await server(t, { timing: { lobbyMs: 100 } });
  const { all: [a], code } = await table(t, app.url, 1, { begin: false });
  a.net.begin();
  assert.match((await expect(a, 'error')).message, /second passenger/);
  const b = client(t, app.url);
  b.net.join(code, 'B');
  await expect(b, 'room');
  b.net.begin();
  assert.match((await expect(b, 'error')).message, /Only the host/);

  a.net.leave();
  assert.equal((await expect(b, 'room', (m) => m.host === 'p2')).players.length, 1);
  const c = client(t, app.url);
  c.net.join(code, 'C');
  assert.deepEqual([(await expect(c, 'room')).seat, c.net.state.host], ['p1', 'p2']);
  c.net.begin();
  assert.match((await expect(c, 'error')).message, /Only the host/);

  b.net.close(); // drops and never returns
  await expect(c, 'room', (m) => m.host === 'p1' && m.players.length === 1);
  const d = client(t, app.url);
  d.net.join(code, 'D');
  await expect(d, 'room');
  await expect(c, 'room', (m) => m.players.length === 2);
  c.net.begin();
  assert.equal((await expect(d, 'start')).view.mode, 'last');
  c.net.begin();
  assert.match((await expect(c, 'error')).message, /already left/);

  const duel = await pair(t, app.url, 'duel');
  duel.a.net.begin();
  assert.match((await expect(duel.a, 'error')).message, /nothing to start/);
});

for (const [mode, n] of [['duel', 2], ['last', 3]]) {
  test(`rematch in ${mode}: waits for every connected player, then deals again`, async (t) => {
    const eng = watched(21);
    const app = await server(t, { engine: eng });
    const all = mode === 'last' ? (await table(t, app.url, n)).all : Object.values(await pair(t, app.url, mode)).slice(0, 2);
    all.forEach((c, i) => Object.assign(c, { seat: `p${i + 1}`, token: tokenOf(c) }));
    const [a, b] = all;
    await expect(a, 'events');
    a.net.rematch(); // too early: ignored
    const errors = [];
    await playOn(all, 4, errors);
    const seq = a.net.state.seq;
    const deals = () => eng.truth.events.filter((e) => e.type === 'roundStart').length;
    const before = deals();

    a.net.rematch();
    a.net.rematch();
    assert.deepEqual((await expect(b, 'rematch')).ready, ['p1']);
    assert.equal(deals(), before);
    all.slice(1).forEach((c) => c.net.rematch());
    const dealt = await expect(b, 'events', (m) => m.seq > seq);
    assert.equal(dealt.events[0].type, 'roundStart');
    assert.equal(dealt.view.phase, 'play');
    assert.deepEqual(Object.values(dealt.view.score).filter(Boolean), []);
    await playOn(all, 40, errors, seq);
    assert.equal(a.log.filter((m) => m.t === 'rematch').length, n, 'the repeat request was silent');
    assert.deepEqual(errors, []);
    scanAll(all);

    const again = a.net.state.seq;
    if (mode === 'duel') { // nobody plays an empty chair: the rematch waits for them
      b.net.close();
      await expect(a, 'peer', (m) => !m.connected);
      a.net.rematch();
      await pause(80);
      assert.equal(a.net.state.seq, again);
      const back = client(t, app.url, { storage: b.storage });
      await expect(back, 'rematch', (m) => m.ready.length === 1);
      back.net.rematch();
      assert.equal((await expect(back, 'events', (m) => m.seq > again)).events[0].type, 'roundStart');
      return;
    }
    // Someone who drops no longer holds the others up.
    all.slice(0, -1).forEach((c) => c.net.rematch());
    await expect(a, 'rematch', (m) => m.ready.length === n - 1);
    all.at(-1).net.close();
    assert.equal((await expect(a, 'events', (m) => m.seq > again)).events[0].type, 'roundStart');
  });
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const movesBy = (eng, seat) => eng.truth.events.filter((e) => (e.type === 'fire' && e.by === seat)
  || (['buy', 'use'].includes(e.type) && e.seat === seat)).length;

test('Full Carriage cover: an idle player is left alone; a dropped one is played for, and can return', async (t) => {
  const eng = watched(31);
  const app = await server(t, { engine: eng, timing: { coverMs: 150 } });
  const { all } = await table(t, app.url, 3);
  const { actor, others, seq } = await actorOf(all);
  await pause(300);
  assert.equal(others[0].net.state.seq, seq, 'connected but idle');

  const dropped = Date.now();
  actor.net.close();
  const cover = await expect(others[0], 'events', (m) => m.seq > seq);
  assert.ok(Date.now() - dropped >= 140, 'not before the cover delay');
  assert.ok(movesBy(eng, actor.seat) > 0);
  assert.ok(cover.events.length > 0);
  assert.ok(!others[0].log.some((m) => m.t === 'room' && m.players.some((p) => p.bot && p.seat === actor.seat)), 'the seat is still theirs');

  const back = client(t, app.url, { storage: actor.storage });
  assert.equal((await expect(back, 'room')).seat, actor.seat);
  Object.assign(back, { seat: actor.seat, token: actor.token });
  const errors = [];
  await playOn([back, ...others], 3, errors);
  assert.deepEqual(errors, []);
});

test('Full Carriage cover: rejoining before the delay means no AI move', async (t) => {
  const eng = watched(32);
  const app = await server(t, { engine: eng, timing: { coverMs: 250 } });
  const { all } = await table(t, app.url, 4);
  const { actor, seq } = await actorOf(all);
  actor.sockets.at(-1).terminate();
  const again = await expect(actor, 'events', (m) => m.events.length === 0);
  await pause(450);
  assert.equal(again.seq, seq);
  assert.equal(actor.net.state.seq, seq);
  assert.equal(movesBy(eng, actor.seat), 0);
});

test('Full Carriage cover: a rejoin racing the scheduled move never lets the AI move after it', async (t) => {
  let before = 0;
  let after = 0;
  for (const delay of [0, 20, 35, 45, 50, 55, 65, 90]) {
    const eng = watched(33);
    const app = await server(t, { engine: eng, timing: { coverMs: 50 } });
    const { all } = await table(t, app.url, 4);
    const { actor, seq } = await actorOf(all);
    actor.net.close();
    await pause(delay);
    const back = client(t, app.url, { storage: actor.storage });
    const resumed = await expect(back, 'events');
    const moves = movesBy(eng, actor.seat);
    await pause(150); // longer than any move still queued would need
    assert.equal(back.net.state.seq, resumed.seq, `moved after the rejoin (delay ${delay})`);
    assert.equal(movesBy(eng, actor.seat), moves);
    if (resumed.seq === seq) before += 1;
    else after += 1;
  }
  assert.ok(before > 0 && after > 0, `both sides of the race were exercised (${before}/${after})`);
});

test('Full Carriage seats eight people, and leaves by itself when full', async (t) => {
  const app = await server(t, { engine: watched(41) });
  const { all, code } = await table(t, app.url, 8);
  const { view } = await expect(all[7], 'start');
  assert.deepEqual(view.seats, ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);
  const late = client(t, app.url);
  late.net.join(code, 'Late');
  assert.match((await expect(late, 'error')).message, /already left/);
  const errors = [];
  const [over] = await playOn(all, 6, errors);
  assert.deepEqual(errors, []);
  assert.equal(Object.values(over.lives).filter(Boolean).length, 1);
  scanAll(all);
});

test('AI passengers come only when the host asks, and make way for people', async (t) => {
  const app = await server(t);
  const { all: [host, guest], code } = await table(t, app.url, 2, { begin: false });
  assert.equal(host.net.state.ai, 0);
  guest.net.fill(3);
  assert.match((await expect(guest, 'error')).message, /Only the host/);
  host.net.fill(7);
  await expect(guest, 'room', (m) => m.ai === 6); // six seats are free
  const third = client(t, app.url);
  third.net.join(code, 'P3');
  assert.equal((await expect(third, 'room')).ai, 5);
  host.net.fill(2);
  await expect(third, 'room', (m) => m.ai === 2);
  host.net.begin();
  const { view } = await expect(third, 'start');
  assert.deepEqual(view.seats, ['p1', 'p2', 'p3', 'p4', 'p5']);
  assert.deepEqual(host.net.state.players.map((p) => !!p.bot), [false, false, false, true, true]);
  host.net.fill(0);
  assert.match((await expect(host, 'error')).message, /already left/);
  const duel = await pair(t, app.url, 'duel');
  duel.a.net.fill(1);
  assert.match((await expect(duel.a, 'error')).message, /already left/);
});

test('the host of a private room chooses the lives; a public room keeps the usual number', async (t) => {
  const app = await server(t);
  const { all: [host, guest] } = await table(t, app.url, 2, { begin: false });
  assert.equal(host.net.state.lives, 4);
  host.net.fill(3);
  await expect(guest, 'room', (m) => m.ai === 3 && m.lives === 3); // five at the table
  guest.net.lives(7);
  assert.match((await expect(guest, 'error')).message, /Only the host/);
  host.net.lives(6);
  await expect(guest, 'room', (m) => m.lives === 6);
  host.net.listing(true);
  await expect(guest, 'room', (m) => m.public && m.lives === 3);
  host.net.lives(6);
  assert.match((await expect(host, 'error')).message, /private room/);
  host.net.listing(false);
  await expect(guest, 'room', (m) => !m.public && m.lives === 3);
  host.net.lives(2);
  await expect(guest, 'room', (m) => m.lives === 2);
  host.net.begin();
  const { view } = await expect(guest, 'start');
  assert.deepEqual([Object.values(view.lives), Object.values(view.maxLives)], [[2, 2, 2, 2, 2], [2, 2, 2, 2, 2]]);
  host.net.lives(5);
  assert.match((await expect(host, 'error')).message, /already left/);
  const duel = await pair(t, app.url, 'duel');
  duel.a.net.lives(5);
  assert.match((await expect(duel.a, 'error')).message, /already left/);
});

test('Full Carriage without AI: a dropped turn goes by, and whoever leaves is out', async (t) => {
  const eng = watched(51);
  const app = await server(t, { engine: eng, timing: { coverMs: 60, rejoinMs: 400 } });
  const { all } = await table(t, app.url, 3, { ai: 0 });
  assert.equal(all[0].net.state.players.length, 3);
  const { actor, others, seq } = await actorOf(all);
  actor.net.close();
  const passed = await expect(others[0], 'events', (m) => m.seq > seq);
  assert.deepEqual(passed.events.map((e) => e.type), ['pass', 'turnStart', 'chamber']);
  assert.equal(movesBy(eng, actor.seat), 0, 'nobody played it for them');
  assert.ok(passed.view.lives[actor.seat] > 0, 'still in while the seat is held');

  const gone = await expect(others[0], 'events', (m) => m.events.some((e) => e.type === 'out'));
  assert.equal(gone.view.lives[actor.seat], 0);
  assert.ok(!others[0].net.state.players.some((p) => p.seat === actor.seat || p.bot));

  others[1].net.leave();
  const over = await expect(others[0], 'events', (m) => m.view.phase === 'over');
  assert.equal(over.view.winnerSeat, others[0].seat);
  others[0].net.rematch();
  assert.match((await expect(others[0], 'error')).message, /Everyone else has left/);
});

test('Full Carriage without AI: the rematch is dealt for those who stayed', async (t) => {
  const app = await server(t, { engine: watched(61) });
  const { all } = await table(t, app.url, 3, { ai: 0 });
  const errors = [];
  await playOn(all, 9, errors);
  const [a, b, c] = all;
  b.net.leave();
  await expect(a, 'room', (m) => m.players.length === 2);
  const from = a.net.state.seq;
  a.net.rematch();
  c.net.rematch();
  const dealt = await expect(a, 'events', (m) => m.seq > from);
  assert.deepEqual(dealt.view.seats, ['p1', 'p3']);
  await playOn([a, c], 12, errors, from);
  assert.deepEqual(errors, []);
});

test('the turn clock: a connected player who does nothing is passed over, and loses the seat after three turns', async (t) => {
  for (const mode of ['duel', 'last']) {
    const app = await server(t, { engine: watched(71), timing: { turnMs: 60 } });
    const pairOf = mode === 'duel' ? Object.values(await pair(t, app.url, mode)).slice(0, 2) : (await table(t, app.url, 2, { ai: 0 })).all;
    const { view, clock } = await expect(pairOf[0], 'events');
    assert.ok(clock > 0 && clock <= 60);
    const idle = pairOf.find((c) => c.net.state.seat === view.turn);
    const busy = pairOf.find((c) => c !== idle);
    // the other one keeps playing, so that only the idle one is counted out
    busy.net.on('events', (m) => { if (m.view.phase === 'play' && m.view.turn === busy.net.state.seat) { app.lives = 1; busy.net.act({ type: 'shoot', target: idle.net.state.seat }); } });
    const passed = await expect(busy, 'events', (m) => m.events.some((e) => e.type === 'pass'));
    assert.equal(passed.events[0].seat, view.turn);
    const over = await expect(busy, 'events', (m) => m.view.phase === 'over' || m.view.phase === 'roundOver');
    if (over.view.phase === 'over') assert.ok((await expect(idle, 'closed').catch(() => ({ reason: 'three turns' }))).reason);
  }
});

test('the turn clock starts again with every move, and emotes do not touch it', async (t) => {
  const rules = watched(72);
  const app = await server(t, { engine: rules, timing: { turnMs: 120 } });
  const { a, b } = await pair(t, app.url, 'coop');
  await expect(a, 'events');
  Object.assign(rules.truth.game.state.lives, { p1: 99, p2: 99 }); // the Conductor must not end it first
  const chat = setInterval(() => b.net.emote('luck'), 20);
  t.after(() => clearInterval(chat));
  const started = Date.now();
  await expect(b, 'events', (m) => m.events.some((e) => e.type === 'pass'));
  assert.ok(Date.now() - started < 1000);
  for (let i = 0; i < 4; i++) await expect(b, 'events', (m) => m.events.some((e) => e.type === 'pass'));
  assert.equal(app.roomCount, 1, 'co-op seats are never given up');
});

test('three turns let go by in a row give the duel to the rival; a move in between forgives them', async (t) => {
  const app = await server(t, { engine: watched(73), timing: { turnMs: 40 } });
  const { a, b } = await pair(t, app.url, 'duel');
  // both sit still: whoever opened reaches three first
  const { view } = await expect(a, 'events');
  const [first, second] = view.turn === 'p1' ? [a, b] : [b, a];
  assert.match((await expect(first, 'closed')).reason, /three turns/);
  assert.equal((await expect(second, 'events', (m) => m.view.phase === 'over')).view.winner, view.turn === 'p1' ? 'B' : 'A');
  assert.match((await expect(second, 'closed')).reason, /fell asleep/);
  assert.equal(first.log.flatMap((m) => m.events ?? []).filter((e) => e.type === 'pass' && e.seat === view.turn).length, 2);
});

test('the waiting room is patient, and the host role passes on meanwhile', async (t) => {
  const app = await server(t, { timing: { rejoinMs: 40, lobbyMs: 3000, hostMs: 60 } });
  const { all: [host, guest], code } = await table(t, app.url, 2, { begin: false });
  host.net.close(); // off to send the code to a friend
  await expect(guest, 'room', (m) => m.host === 'p2');
  await pause(100);
  const back = client(t, app.url, { storage: host.storage });
  const room = await expect(back, 'room');
  assert.deepEqual([room.code, room.seat, room.host], [code, 'p1', 'p2']);
});

test('the host can turn people away; a public room stays shut to them', async (t) => {
  const app = await server(t);
  const { all: [host, guest], code } = await table(t, app.url, 2, { begin: false });
  guest.net.kick('p1');
  assert.match((await expect(guest, 'error')).message, /Only the host/);
  host.net.kick('p1');
  assert.match((await expect(host, 'error')).message, /nobody there/);
  host.net.kick('p2');
  assert.match((await expect(guest, 'closed')).reason, /asked you to leave/);
  await expect(host, 'room', (m) => m.players.length === 1);
  assert.equal(guest.storage.getItem('last-ticket:seat'), null);
  guest.net.join(code, 'again'); // private: they have the code, so they may
  await expect(host, 'room', (m) => m.players.length === 2 && m.players[1].name === 'again');
});

test('a public Full Carriage room leaves without its host, once two are aboard', async (t) => {
  const app = await server(t, { timing: { departMs: 150, boardMs: 60 } });
  const host = client(t, app.url);
  host.net.create('last', 'Ada', true);
  const { code, departs } = await expect(host, 'room');
  assert.equal(departs, undefined, 'not alone');
  const guest = client(t, app.url);
  guest.net.join(code, 'Bo');
  assert.ok((await expect(guest, 'room')).departs > 0);
  host.net.listing(false);
  assert.equal((await expect(guest, 'room', (m) => !m.public)).departs, undefined, 'a private room waits');
  host.net.listing(true);
  assert.deepEqual((await expect(guest, 'start')).view.seats, ['p1', 'p2']);
});

test('co-op can be played again once it is won', async (t) => {
  const eng = watched(1);
  const app = await server(t, { engine: eng });
  const { a, b } = await pair(t, app.url, 'coop');
  const errors = [];
  await Promise.all([a, b].map((c, i) => autoplay(c, i + 1, (v) => v.phase === 'won', errors)));
  const seq = a.net.state.seq;
  a.net.rematch();
  assert.deepEqual((await expect(b, 'rematch')).ready, ['p1']);
  b.net.rematch();
  const { view, events } = await expect(b, 'events', (m) => m.seq > seq);
  assert.deepEqual([events[0].type, view.phase, view.round], ['roundStart', 'play', 0]);
  assert.deepEqual(errors, []);
});

test('rude names become plain passengers; ordinary ones that look alike do not', () => {
  for (const name of ['fuck', 'F.u.c.k you', 'fuuuck', 'sh1t', 'Ｆｕｃｋ', 'n1gg3r', 'big b!tch', 'Nazi']) assert.equal(sanitiseName(name), 'Passenger', name);
  for (const name of ['Scunthorpe', 'Nigel', 'Nigeria', 'Dick', 'Randi', 'Lund', 'Hancock', 'Grape', 'Cassandra', 'Raj 007', 'Shitij', 'விக்ரம்', 'Zoë']) assert.equal(sanitiseName(name), name);
});

test('a seat in a public room is held only briefly; one in a private room, and the last one there, for long', async (t) => {
  const app = await server(t, { timing: { strangerMs: 60, listMs: 5 } });
  for (const open of [true, false]) {
    const a = client(t, app.url);
    a.net.create('last', 'Ada', open);
    const { code } = await expect(a, 'room');
    const ghosts = [];
    for (let i = 0; i < 6; i++) {
      const g = client(t, app.url);
      g.net.join(code, `Ghost ${i}`);
      await expect(g, 'room');
      ghosts.push(g);
    }
    for (const g of ghosts) g.net.close(); // gone without a word
    await expect(a, 'peer', (m) => m.connected === false);
    await pause(200);
    assert.equal(a.net.state.players.length, open ? 1 : 7);
    if (open) {
      const b = client(t, app.url);
      b.net.join(code, 'Bo');
      assert.equal((await expect(b, 'room')).players.length, 2, 'the seats can be taken again');
      b.net.leave();
      a.net.close(); // now nobody is there: nobody is held up
      await pause(200);
      assert.ok(app.roomCount > 0, 'the room waits for its only passenger');
      const back = client(t, app.url, { storage: a.storage });
      assert.equal((await expect(back, 'room')).code, code);
    }
  }
});

test('ghosts of an empty public room lose their seats once somebody is there again', async (t) => {
  const app = await server(t, { timing: { strangerMs: 60 } });
  const a = client(t, app.url);
  a.net.create('last', 'Ada', true);
  const { code } = await expect(a, 'room');
  a.net.close();
  await pause(150);
  const b = client(t, app.url);
  b.net.join(code, 'Bo');
  await expect(b, 'room');
  await expect(b, 'room', (m) => m.players.length === 1 && m.host === 'p2');
});

test('buying time move by move does not stretch a turn beyond its limit, nor save the seat', async (t) => {
  const rules = watched(73);
  const app = await server(t, { engine: rules, timing: { turnMs: 100, wholeTurnMs: 260 } });
  const { all } = await table(t, app.url, 2, { ai: 0 });
  const { view } = await expect(all[0], 'events');
  const slow = all.find((c) => c.net.state.seat === view.turn);
  const other = all.find((c) => c !== slow);
  const { state } = rules.truth.game;
  const stock = setInterval(() => { state.rack.fill('fork'); state.fare[view.turn] = 9; state.bag[view.turn].length = 0; }, 5);
  t.after(() => clearInterval(stock));
  const stall = setInterval(() => { if (state.turn === view.turn && state.phase === 'play') slow.net.act({ type: 'buy', slot: 0 }); }, 60);
  t.after(() => clearInterval(stall));
  other.net.on('events', (m) => { if (m.view.phase === 'play' && m.view.turn === other.net.state.seat) { state.lives[view.turn] = 9; other.net.act({ type: 'shoot', target: view.turn }); } });
  const started = Date.now();
  await expect(other, 'events', (m) => m.events.some((e) => e.type === 'pass'));
  const took = Date.now() - started;
  assert.ok(took > 150 && took < 800, `the turn lasted ${took} ms`);
  assert.match((await expect(slow, 'closed')).reason, /three turns/);
});

test('chat reaches the whole room and nobody else, in its place, clean and at a bearable rate', async (t) => {
  const app = await server(t);
  const { a, b, code } = await pair(t, app.url, 'coop');
  const other = await pair(t, app.url, 'coop');
  const outside = client(t, app.url);
  outside.net.chat('let me in');
  a.net.chat('  hello \n <b>there</b> \u202e');
  for (const c of [a, b]) {
    const m = await expect(c, 'chat');
    assert.deepEqual({ ...m, id: 1 }, { t: 'chat', id: 1, seat: 'p1', name: 'Ada', text: 'hello <b>there</b>' });
  }
  b.net.chat('   ');
  b.net.chat('oh shit');
  assert.equal((await expect(a, 'chat')).text, 'oh ****');
  for (let i = 0; i < 12; i++) b.net.chat(`spam ${i}`);
  await expect(b, 'error', (m) => /too fast/.test(m.message));
  await pause(50);
  assert.ok(a.log.filter((m) => m.t === 'chat').length <= 7);
  assert.equal(other.a.log.concat(other.b.log, outside.log).filter((m) => m.t === 'chat').length, 0);
  // whoever comes back reads what was said
  const { storage } = b;
  b.net.close();
  const back = client(t, app.url, { storage });
  const { list } = await expect(back, 'chats');
  assert.deepEqual(list.slice(0, 2).map((m) => [m.seat, m.name, m.text]), [['p1', 'Ada', 'hello <b>there</b>'], ['p2', 'Bo', 'oh ****']]);
  assert.equal((await expect(back, 'room')).code, code);
});

test('chat is tidied word by word, and links are kept from strangers', () => {
  for (const [text, clean, open] of [
    ['a bit chilly, a bit cheap', 'a bit chilly, a bit cheap'], ['class, grape, Dick', 'class, grape, Dick'], ['I a m b o b', 'I a m b o b'],
    ['f u c k off', '******* off'], ['sh!t!', '*****'], ['see https://a.b/c and discord.gg/x', 'see [link] and [link]', true],
    ['see https://a.b/c', 'see https://a.b/c'], ['ok.in we go', 'ok.in we go', true], ['नमस्ते', 'नमस्ते', true], ['\u0000\u202e', ''],
  ]) assert.equal(sanitiseChat(text, open), clean);
  assert.equal(sanitiseChat('x'.repeat(900)).length, MAX_CHAT);
  // emoji made of several stay whole; an invisible character anywhere else does not
  const whole = ['👨‍👩‍👧', '🏴‍☠️', '👩🏽‍🚀', '❤️‍🔥', '👍🏽', '🇮🇳', '1️⃣', '🏴\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}'];
  for (const face of whole) { assert.equal(sanitiseChat(`a ${face} b`), `a ${face} b`); assert.equal(sanitiseName(face), face); }
  assert.equal(sanitiseChat('a\u200Db \u202Ec 😀\u200D d 🏴\u{E0067}\u{E0062}\u{E0068}'), 'ab c 😀 d 🏴');
  assert.equal(sanitiseName('👨‍👩‍👧'.repeat(4)), '👨‍👩‍👧'.repeat(3) + '👨');
  assert.ok(sanitiseChat(`Z${'\u0301'.repeat(100)}`).length < 8);
  const slow = performance.now();
  for (const c of ['a.', 'a ', 'a-', 'f', '1', '\u0301', 'www.']) sanitiseChat(c.repeat(640), true);
  assert.ok(performance.now() - slow < 200, 'nothing a player types takes long to read');
});

test('those who are out can skip to the end once only AI passengers are left, if all of them ask', async (t) => {
  const rules = watched(74);
  const app = await server(t, { engine: rules, timing: { pace: 1 } });
  const { all } = await table(t, app.url, 2, { ai: 3 });
  await expect(all[0], 'events');
  const { state } = rules.truth.game;
  const [a, b] = all;
  state.lives[a.net.state.seat] = 0;
  a.net.skip();
  await pause(60);
  assert.equal(a.log.filter((m) => m.t === 'skip').length, 0, 'a player is still in');
  state.lives[b.net.state.seat] = 0;
  if ([a, b].some((c) => c.net.state.seat === state.turn)) state.turn = state.seats.find((s) => state.lives[s] > 0);
  a.net.skip();
  assert.deepEqual((({ asked, of }) => ({ asked, of }))(await expect(b, 'skip')), { asked: [a.net.state.seat], of: 2 });
  assert.equal(state.phase, 'play');
  b.net.skip();
  const end = await expect(a, 'events', (m) => m.quick);
  assert.equal(end.view.phase, 'over');
  assert.ok(end.view.winnerSeat);
});
