// One interface for solo (engine in the browser) and online (server) play.
// Both hand the turn loop batches: { events, view, legal, fresh }.

import { PASSENGERS } from './story.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const copy = (x) => JSON.parse(JSON.stringify(x));

/** Engine in the browser: you are p1, every other seat plays itself. */
export function createLocalSession({ engine, ai, mode = 'solo', rivals = 3, round = 0, seed, speed = 1, emit }) {
  const names = mode === 'last' ? { ...PASSENGERS, p1: 'You' } : { p1: 'You', con: 'the Conductor' };
  const seats = mode === 'last' ? Object.keys(PASSENGERS).slice(0, rivals + 1) : undefined; // you and the AI passengers
  const game = engine.createGame({ mode, seed, round, names, seats });
  const seat = 'p1';
  let left = false;
  let mover = null; // the AI seat that has already done something this turn

  const send = (events, more = {}) => {
    emit({ events: game.eventsFor(seat, events), view: copy(game.view(seat)), legal: game.legal(seat), ...more });
  };
  const aiTurn = () => !left && game.state.phase === 'play' && game.state.turn !== seat;
  /** One action by the AI seat whose turn it is. */
  function aiMove() {
    const who = game.state.turn;
    const legal = game.legal(who);
    try {
      const table = ai?.ROUND_SKILL?.[mode];
      const skill = table?.[game.state.round] ?? table?.[0];
      return game.act(who, ai.chooseAction(game.view(who), legal, { seat: who, skill, rng: Math.random }));
    } catch (err) {
      console.warn(err); // any plain shot, so the table never freezes
      return game.act(who, legal.find((a) => a.type === 'shoot' && a.target !== who) ?? legal[0]);
    }
  }

  return {
    online: false,
    mode,
    seat,
    names,
    bots: mode === 'last' ? seats.slice(1) : ['con'],
    get view() { return game.view(seat); },
    start: () => send(game.start(), { fresh: true }),
    act(action) { send(game.act(seat, action)); },
    next: () => send(game.nextRound()),
    retry: () => send(game.retryRound()),
    rematch: () => send(game.rematch()),
    emote() {},
    point() {},
    leave() { left = true; },
    aiTurn,
    playAI() {
      const who = game.state.turn;
      const events = aiMove();
      mover = events.some((e) => e.type === 'turnStart') ? null : who;
      send(events);
    },
    /** You are out: play the rest at once. False if there is nothing to skip. */
    skip() {
      if (!aiTurn() || game.state.lives[seat] > 0) return false;
      const events = [];
      while (aiTurn()) events.push(...aiMove());
      send(events, { quick: true });
      return true;
    },
    /** An AI seat takes one action. `gate` resolves when the game is not paused. */
    async drive(gate) {
      // a pause to think, once a turn
      await sleep((mover === game.state.turn ? 250 + Math.random() * 300 : 600 + Math.random() * 600) * speed);
      await gate();
      if (aiTurn()) this.playAI();
    },
  };
}

/** True if a reload should try to take back a seat (net.js keeps the token in sessionStorage). */
export function hasSavedSeat() {
  try { return !!sessionStorage.getItem('last-ticket:seat'); } catch { return false; }
}

const UNREACHABLE_MS = 8000;

/**
 * Online play. `hooks`: rooms(mode, list) room(info) peer(seat, connected) emote(seat, id) point(by, seat) error(text)
 * chat(line) chats(lines) skip(asked, of)
 * closed(reason) status(status) unreachable().
 */
export function createNetSession({ net: netModule, emit, hooks, url }) {
  const net = netModule.connect(url ? { url } : {});
  let opened = false;
  let dead = false;
  let pointedAt = 0;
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
    kick(seat) { net.kick(seat); },
    fill(ai) { net.fill(ai); },
    lives(n) { net.lives(n); },
    join(code, name) { net.join(code, name); },
    act(action) { session.pending = true; net.act(action); },
    next() { net.next(); },
    retry() { net.retry(); },
    emote(id) { net.emote(id); },
    point(seat) { pointedAt = Date.now(); net.point(seat); },
    chat(text) { net.chat(text); },
    skip() { net.skip(); },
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
    hooks.room({ code: m.code, mode: m.mode, seat: m.seat, players: m.players, host: m.host, max: m.max, public: m.public, ai: m.ai, lives: m.lives, departAt: m.departs ? Date.now() + m.departs : 0 });
  });
  on('rooms', (m) => hooks.rooms(m.mode, m.rooms ?? []));
  // 'start' is always followed by 'events', which carries the same view plus what happened
  on('events', (m) => {
    session.view = m.view;
    session.pending = false;
    session.clockAt = m.clock ? Date.now() + m.clock : 0; // when the present turn runs out
    emit({ events: m.events, view: m.view, legal: m.legal, quick: m.quick });
  });
  on('peer', (m) => {
    session.players = session.players.map((p) => (p.seat === m.seat ? { ...p, connected: m.connected } : p));
    hooks.peer(m.seat, m.connected);
  });
  on('rematch', (m) => hooks.rematch(m.ready ?? []));
  on('emote', (m) => hooks.emote(m.seat, m.id));
  on('point', (m) => hooks.point(m.by, m.seat));
  on('chat', (m) => hooks.chat(m));
  on('chats', (m) => hooks.chats(m.list ?? []));
  on('skip', (m) => hooks.skip(m.asked.length, m.of));
  on('error', (m) => {
    // a server from before the gun could be turned: it will not learn, so do not ask again
    if (m.message === 'Bad message.' && Date.now() - pointedAt < 4000) {
      session.point = () => {};
      return;
    }
    session.pending = false;
    hooks.error(m.message);
  });
  on('closed', (m) => {
    session.drop();
    hooks.closed(m.reason);
  });
  return session;
}
