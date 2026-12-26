// One interface for solo (engine in the browser) and online (server) play.
// Both hand the turn loop batches: { events, view, legal, fresh }.

import { PASSENGERS } from './story.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const copy = (x) => JSON.parse(JSON.stringify(x));

/** Engine in the browser: you are p1, every other seat plays itself. */
export function createLocalSession({ engine, ai, mode = 'solo', rivals = 3, seed, speed = 1, emit }) {
  const names = mode === 'last' ? { ...PASSENGERS, p1: 'You' } : { p1: 'You', con: 'the Conductor' };
  const seats = mode === 'last' ? Object.keys(PASSENGERS).slice(0, rivals + 1) : undefined; // you and the AI passengers
  const game = engine.createGame({ mode, seed, round: 0, names, seats });
  const seat = 'p1';
  let left = false;

  const send = (events, fresh = false) => {
    emit({ events: game.eventsFor(seat, events), view: copy(game.view(seat)), legal: game.legal(seat), fresh });
  };

  return {
    online: false,
    mode,
    seat,
    names,
    bots: mode === 'last' ? seats.slice(1) : ['con'],
    get view() { return game.view(seat); },
    start: () => send(game.start(), true),
    act(action) { send(game.act(seat, action)); },
    next: () => send(game.nextRound()),
    retry: () => send(game.retryRound()),
    rematch: () => send(game.rematch()),
    emote() {},
    leave() { left = true; },
    aiTurn: () => !left && game.state.phase === 'play' && game.state.turn !== seat,
    /** An AI seat takes one action. `gate` resolves when the game is not paused. */
    async drive(gate) {
      await sleep((600 + Math.random() * 600) * speed);
      await gate();
      if (!this.aiTurn()) return;
      const who = game.state.turn;
      const legal = game.legal(who);
      let events;
      try {
        const table = ai?.ROUND_SKILL?.[mode];
        const skill = table?.[game.state.round] ?? table?.[0];
        events = game.act(who, ai.chooseAction(game.view(who), legal, { seat: who, skill, rng: Math.random }));
      } catch (err) {
        console.warn(err); // any plain shot, so the table never freezes
        events = game.act(who, legal.find((a) => a.type === 'shoot' && a.target !== who) ?? legal[0]);
      }
      send(events);
    },
  };
}

/** True if a reload should try to take back a seat (net.js keeps the token in sessionStorage). */
export function hasSavedSeat() {
  try { return !!sessionStorage.getItem('hollow-six:seat'); } catch { return false; }
}

const UNREACHABLE_MS = 8000;

/**
 * Online play. `hooks`: rooms(mode, list) room(info) peer(seat, connected) emote(seat, id) error(text)
 * closed(reason) status(status) unreachable().
 */
export function createNetSession({ net: netModule, emit, hooks, url }) {
  const net = netModule.connect(url ? { url } : {});
  let opened = false;
  let dead = false;
  let timer = setTimeout(() => {
    // a busy page can run this before an 'open' that is already waiting: look once more
    timer = setTimeout(() => {
      if (opened || dead) return;
      session.drop();
      hooks.unreachable();
    }, 1000);
  }, UNREACHABLE_MS);

  const session = {
    online: true,
    mode: null,
    seat: null,
    names: {},
    players: [],
    view: null,
    connected: false,
    pending: false,
    aiTurn: () => false,
    browse(mode) { net.browse(mode); },
    create(mode, name, open) { net.create(mode, name, open); },
    listing(open) { net.listing(open); },
    fill(ai) { net.fill(ai); },
    lives(n) { net.lives(n); },
    join(code, name) { net.join(code, name); },
    act(action) { session.pending = true; net.act(action); },
    next() { net.next(); },
    retry() { net.retry(); },
    emote(id) { net.emote(id); },
    begin() { net.begin(); },
    rematch() { net.rematch(); },
    /** Stop listening and close the socket, keeping the seat for a reload. */
    drop() {
      dead = true;
      clearTimeout(timer);
      net.close();
    },
    leave() {
      net.leave();
      session.drop();
    },
  };

  const on = (type, fn) => net.on(type, (m) => { if (!dead) fn(m); });
  on('status', ({ status }) => {
    session.connected = status === 'open';
    if (session.connected) opened = true;
    else session.pending = false;
    hooks.status(status);
  });
  on('room', (m) => {
    Object.assign(session, { mode: m.mode, seat: m.seat, players: m.players, ai: m.ai });
    session.names = { con: 'The Conductor', ...Object.fromEntries(m.players.map((p) => [p.seat, p.name])) };
    session.bots = m.players.filter((p) => p.bot).map((p) => p.seat);
    hooks.room({ code: m.code, mode: m.mode, seat: m.seat, players: m.players, host: m.host, max: m.max, public: m.public, ai: m.ai, lives: m.lives });
  });
  on('rooms', (m) => hooks.rooms(m.mode, m.rooms ?? []));
  // 'start' is always followed by 'events', which carries the same view plus what happened
  on('events', (m) => {
    session.view = m.view;
    session.pending = false;
    emit({ events: m.events, view: m.view, legal: m.legal });
  });
  on('peer', (m) => {
    session.players = session.players.map((p) => (p.seat === m.seat ? { ...p, connected: m.connected } : p));
    hooks.peer(m.seat, m.connected);
  });
  on('rematch', (m) => hooks.rematch(m.ready ?? []));
  on('emote', (m) => hooks.emote(m.seat, m.id));
  on('error', (m) => {
    session.pending = false;
    hooks.error(m.message);
  });
  on('closed', (m) => {
    session.drop();
    hooks.closed(m.reason);
  });
  return session;
}
