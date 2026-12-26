// Rooms, seats and the authoritative game. Each seat only ever receives its own view and events.
import { Buffer } from 'node:buffer';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { CODE_ALPHABET, bucket, sanitiseChat } from './protocol.js';

const SEATS = { duel: ['p1', 'p2'], coop: ['p1', 'p2'], last: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'] };
// AI passengers in Full Carriage, by seat: fixed to the passenger models.
const BOT_NAMES = {
  p1: 'Big Anselm', p2: 'Mr. Quill', p3: 'Old Tamsin', p4: 'Corporal Ode', p5: 'Miss Vesper', p6: 'Doctor Rao', p7: 'Ilse Brandt', p8: 'Tommy Pell',
};
const STRIKES = 3; // turns let go by in a row before a seat is given up
const CHAT_KEPT = 40; // lines a room remembers, for whoever joins or comes back
const GRACE_MS = 15000; // for a move, however late in the turn its player comes back
const ALONE = 'Everyone else has left the train.';
const secureRandom = () => randomInt(2 ** 32) / 2 ** 32;

// Rough time a client needs to animate each event, so the Conductor does not talk over it.
const ANIMATION_MS = {
  roundStart: 2000, loaded: 1800, restock: 500, turnStart: 500, chamber: 400, buy: 600, use: 800, give: 600,
  reveal: 900, eject: 900, swap: 900, heal: 700, coal: 700, badge: 600, silenced: 700,
  fire: 1600, fare: 300, hurt: 900, out: 1200, nerve: 500, pass: 500, roundEnd: 2000, gameEnd: 2000,
};

export function createRooms({ engine, ai, send, limits, timing }) {
  const rooms = new Map();
  const lookers = new Map(); // sockets reading the list of public rooms -> the mode they want
  let listTimer = null;

  const seated = (room) => SEATS[room.mode].map((s) => room.seats[s]).filter(Boolean);
  const humans = (room) => seated(room).filter((p) => !p.bot);
  const present = (room) => humans(room).filter((p) => p.ws);
  const players = (room) => seated(room).map((p) => ({
    seat: p.seat, name: p.name, connected: !!(p.bot || p.ws), ...(p.bot ? { bot: true } : {}),
  }));
  const touch = (room) => { room.touched = Date.now(); };
  const fail = (ws, message) => send(ws, { t: 'error', message });
  const seatOf = (ws) => (ws.ref ? { room: ws.ref.room, player: ws.ref.room.seats[ws.ref.seat] } : null);

  // Full Carriage: what the host of a private room chose, or else what suits the size of the table
  const livesIn = (room) => room.lives ?? engine.lastLives(room.game?.state.seats.length ?? seated(room).length + room.ai);

  function sendRoom(room, player) {
    send(player.ws, {
      t: 'room', code: room.code, token: player.token, seat: player.seat, mode: room.mode, players: players(room),
      host: room.host, max: SEATS[room.mode].length, public: room.public, ai: room.ai,
      ...(room.mode === 'last' ? { lives: livesIn(room) } : {}),
      ...(room.departAt ? { departs: Math.max(0, room.departAt - Date.now()) } : {}),
    });
  }

  const announce = (room) => present(room).forEach((p) => sendRoom(room, p));
  // ---- the list of public rooms: only those still waiting, with a seat free and somebody aboard
  const listed = (mode) => [...rooms.values()]
    .filter((r) => r.public && !r.game && r.mode === mode && present(r).length && seated(r).length < SEATS[mode].length)
    .slice(0, limits.maxListed)
    .map((r) => ({ code: r.code, name: (r.seats[r.host] ?? humans(r)[0]).name, aboard: seated(r).length, max: SEATS[mode].length }));
  const sendList = (ws, mode) => send(ws, { t: 'rooms', mode, rooms: listed(mode) });

  // Changes come in bursts; everyone reading the list hears about them together.
  function listChanged(room) {
    if (!room.public || listTimer) return;
    listTimer = setTimeout(() => {
      listTimer = null;
      for (const [ws, mode] of lookers) sendList(ws, mode);
    }, timing.listMs);
    listTimer.unref?.();
  }

  const sendReady = (room) => present(room).forEach((p) => send(p.ws, { t: 'rematch', ready: [...room.ready].sort() }));

  function newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
  }

  function seatPlayer(room, seat, name, ws) {
    const player = { seat, name, ws, ip: ws.ip, token: randomBytes(24).toString('base64url'), dropTimer: null };
    room.seats[seat] = player;
    ws.ref = { room, seat };
    lookers.delete(ws);
    listChanged(room);
    return player;
  }

  function closeRoom(room, reason) {
    if (!rooms.delete(room.code)) return;
    listChanged(room);
    stopAI(room);
    stopClock(room);
    clearTimeout(room.departTimer);
    clearTimeout(room.hostTimer);
    for (const p of humans(room)) {
      clearTimeout(p.dropTimer);
      if (!p.ws) continue;
      p.ws.ref = null;
      send(p.ws, { t: 'closed', reason });
    }
  }

  function sendEvents(room, player, events, more = {}) {
    const { game } = room;
    send(player.ws, {
      t: 'events',
      events: game.eventsFor(player.seat, events),
      view: game.view(player.seat),
      legal: game.legal(player.seat),
      seq: room.seq,
      ...more,
      ...(room.clockAt ? { clock: Math.max(0, room.clockAt - Date.now()) } : {}),
    });
  }

  // ---- the turn clock: one player who has wandered off must not hold up the rest
  function stopClock(room) {
    clearTimeout(room.clock);
    room.clock = null;
    room.clockAt = 0;
  }
  function startClock(room) {
    stopClock(room);
    const { phase, turn } = room.game.state;
    if (phase !== 'play' || aiMoves(room, turn) || !room.seats[turn]?.ws) return; // the dropped have a clock of their own
    const animation = Math.max(0, room.readyAt - Date.now());
    // each move has its own time, but all of them together must fit into the turn
    const ms = Math.max(0, Math.min(animation + timing.turnMs, room.turnEnds - Date.now()));
    room.clockAt = Date.now() + ms;
    room.clock = setTimeout(() => {
      try {
        timeUp(room, room.seats[turn]);
      } catch (err) {
        console.error('Turn clock failed:', err);
        closeRoom(room, 'The Conductor lost the thread. Please start a new game.');
      }
    }, ms);
  }
  function timeUp(room, player) {
    stopClock(room);
    player.strikes = (player.strikes ?? 0) + 1;
    // in co-op there is nobody to give the seat to, and the partner may still win alone
    if (player.strikes >= STRIKES && room.mode !== 'coop') return dismiss(room, player, 'You let three turns go by, and lost your seat.', `${player.name} fell asleep.`);
    broadcast(room, room.game.pass(player.seat));
  }

  // Shown the door: told why, then gone like anyone else who leaves.
  function dismiss(room, player, why, reason) {
    const { ws } = player;
    if (ws) {
      ws.ref = null;
      player.ws = null;
      send(ws, { t: 'closed', reason: why });
    }
    vacate(room, player, reason);
  }

  function broadcast(room, events, more) {
    room.seq += 1;
    stopAI(room);
    const animation = Math.min(events.reduce((ms, e) => ms + (ANIMATION_MS[e.type] ?? 300), 0), 12000) * timing.pace;
    room.readyAt = Date.now() + animation;
    if (events.some((e) => e.type === 'turnStart')) {
      room.mover = null;
      room.turnEnds = room.readyAt + timing.wholeTurnMs;
      room.graced = false;
    } else room.turnEnds += animation;
    if (events.some((e) => e.type === 'roundStart')) room.skips.clear();
    startClock(room);
    for (const p of present(room)) sendEvents(room, p, events, more);
    scheduleAI(room);
  }

  function stopAI(room) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
  }

  const aiSeat = (room, seat) => seat === 'con' || !!room.seats[seat]?.bot;

  // Full Carriage: a dropped player's turn does not hold up the others while their seat is held. If the
  // players let AI passengers aboard, one plays it for them; if not, the turn goes by.
  const absent = (room, seat) => room.mode === 'last' && !!room.seats[seat] && !room.seats[seat].bot && !room.seats[seat].ws;
  const aiMoves = (room, seat) => aiSeat(room, seat) || absent(room, seat);

  // A pending move is left alone, so sockets coming and going cannot keep pushing it back.
  function scheduleAI(room) {
    if (!room.game) return; // still in the lobby
    const { phase, turn } = room.game.state;
    if (phase !== 'play' || room.covering !== turn) room.covering = null;
    if (phase !== 'play' || !aiMoves(room, turn) || !present(room).length) return stopAI(room); // or nobody watching
    if (room.aiTimer) return;
    // The wait for an absent player comes once; the rest of that turn is played at the usual pace.
    const wait = absent(room, turn) && room.covering !== turn ? timing.coverMs : (room.mover === turn ? 250 + randomInt(300) : 600 + randomInt(700)) * timing.pace; // a pause to think, once a turn
    room.aiTimer = setTimeout(() => {
      room.aiTimer = null;
      if (!aiMoves(room, turn)) return; // they came back
      if (absent(room, turn)) {
        if (!room.ai) return broadcast(room, room.game.pass(turn));
        room.covering = turn;
      }
      aiTurn(room, turn);
    }, Math.max(0, room.readyAt - Date.now()) + wait);
  }

  function aiTurn(room, seat) {
    const { game, mode } = room;
    room.mover = seat;
    let events;
    try {
      const legal = game.legal(seat);
      try {
        const skill = ai.ROUND_SKILL?.[mode]?.[game.state.round];
        events = game.act(seat, ai.chooseAction(game.view(seat), legal, { seat, skill, rng: Math.random }));
      } catch (err) {
        console.error('AI move failed, taking a plain shot:', err.message);
        events = game.act(seat, legal.find((a) => a.type === 'shoot' && a.target !== seat) ?? legal[0]);
      }
      broadcast(room, events);
    } catch (err) {
      console.error('Room closed after a game error:', err);
      closeRoom(room, 'The Conductor lost the thread. Please start a new game.');
    }
  }

  // Nobody is left in but AI passengers. A seat held for somebody who dropped is still theirs.
  const canSkip = (room) => room?.mode === 'last' && room.game?.state.phase === 'play'
    && !humans(room).some((p) => room.game.state.lives[p.seat] > 0);
  /** The rest of the game in one go, once everybody watching has asked for it. */
  function trySkip(room) {
    if (!canSkip(room) || !room.skips.size || !present(room).length || !present(room).every((p) => room.skips.has(p.seat))) return;
    const { game } = room;
    stopAI(room);
    const all = [];
    try {
      while (game.state.phase === 'play') {
        const seat = game.state.turn;
        const legal = game.legal(seat);
        all.push(...game.act(seat, ai.chooseAction(game.view(seat), legal, { seat, skill: ai.ROUND_SKILL?.last?.[0], rng: Math.random })));
      }
    } catch (err) {
      console.error('Room closed after a game error:', err);
      return closeRoom(room, 'The Conductor lost the thread. Please start a new game.');
    }
    touch(room);
    broadcast(room, all, { quick: true });
  }

  const sendChat = (room, ws) => { if (room.chat.length) send(ws, { t: 'chats', list: room.chat }); };

  // ---- before the game
  /** Two-seat rooms, and full tables, leave as soon as everybody is really there. */
  function startIfFull(room) {
    if (!room.game && seated(room).length === SEATS[room.mode].length && present(room).length === humans(room).length) startGame(room);
  }
  /** Takes along the AI passengers the host asked for. */
  function depart(room) {
    for (const s of SEATS.last.filter((x) => !room.seats[x]).slice(0, room.ai)) {
      room.seats[s] = { seat: s, name: BOT_NAMES[s], ws: null, token: null, dropTimer: null, bot: true };
    }
    touch(room);
    clearTimeout(room.departTimer);
    room.departAt = 0;
    announce(room);
    startGame(room);
  }
  /** A public Full Carriage room does not wait for its host for ever. */
  function setDeparture(room, arrival = false) {
    clearTimeout(room.departTimer);
    if (room.game || !room.public || room.mode !== 'last' || present(room).length < 2) {
      room.departAt = 0;
      return;
    }
    room.departAt ||= Date.now() + timing.departMs;
    if (arrival) room.departAt = Math.max(room.departAt, Date.now() + timing.boardMs);
    room.departTimer = setTimeout(() => depart(room), room.departAt - Date.now());
  }
  // A seat in a public room is only held briefly while others wait there: it could go to somebody else.
  const patience = (room) => (room.game ? timing.rejoinMs : room.public && present(room).length ? timing.strangerMs : timing.lobbyMs);
  const holdAbsent = (room) => humans(room).forEach((p) => { if (!p.ws) holdSeat(room, p); });
  function holdSeat(room, player) {
    clearTimeout(player.dropTimer);
    player.dropTimer = setTimeout(() => {
      try {
        vacate(room, player, `${player.name} did not come back.`);
      } catch (err) {
        console.error('Takeover failed:', err);
        closeRoom(room, 'The Conductor lost the thread. Please start a new game.');
      }
    }, patience(room));
  }
  function mindHost(room) {
    clearTimeout(room.hostTimer);
    if (room.game || room.seats[room.host]?.ws) return;
    room.hostTimer = setTimeout(() => {
      const next = present(room)[0];
      if (room.game || room.seats[room.host]?.ws || !next) return;
      room.host = next.seat;
      announce(room);
    }, timing.hostMs);
  }

  function startGame(room) {
    const names = Object.fromEntries(seated(room).map((p) => [p.seat, p.name]));
    if (room.mode === 'coop') names.con = 'The Conductor';
    // Crypto-backed shuffles: a 32-bit seed could be brute-forced from the announced load and rack.
    room.game = engine.createGame({
      mode: room.mode, names, rng: secureRandom, ...(room.mode === 'last' ? { seats: seated(room).map((p) => p.seat), lives: room.lives ?? undefined } : {}),
    });
    clearTimeout(room.departTimer);
    clearTimeout(room.hostTimer);
    room.departAt = 0;
    holdAbsent(room); // no longer the patience of the waiting room
    listChanged(room);
    const events = room.game.start();
    for (const p of present(room)) send(p.ws, { t: 'start', view: room.game.view(p.seat) });
    broadcast(room, events);
  }

  const finished = (room) => room.game?.state.phase === 'over' || (room.mode === 'coop' && room.game?.state.phase === 'won');

  // Every connected passenger has asked: deal a fresh match. With two seats, both have to be there.
  function tryRematch(room) {
    if (!room.ready.size || !finished(room)) return;
    if (!present(room).length || !present(room).every((p) => room.ready.has(p.seat))) return;
    if (seated(room).length < 2) return present(room).forEach((p) => fail(p.ws, ALONE));
    if (room.mode !== 'last' && present(room).length < 2) return;
    room.ready.clear();
    room.readyAt = 0;
    // without AI passengers, those who left leave a smaller table
    if (room.mode === 'last' && seated(room).length !== room.game.state.seats.length) startGame(room);
    else broadcast(room, room.game.rematch());
  }

  // A passenger is gone for good (left, or never came back).
  function vacate(room, player, reason) {
    clearTimeout(player.dropTimer);
    if (player.ws) player.ws.ref = null;
    player.ws = null;
    if (room.mode !== 'last' && room.game) {
      const events = room.game.forfeit(player.seat); // a duel is won by whoever stays
      if (events.length) {
        room.seq += 1;
        stopClock(room);
        for (const p of present(room)) sendEvents(room, p, events);
      }
      return closeRoom(room, reason);
    }
    room.ready.delete(player.seat);
    if (room.game?.state.turn === player.seat) stopAI(room); // no longer waiting for them
    // The old token stops working. An AI takes the seat only if the players let AI passengers aboard.
    let events = [];
    if (room.game && room.ai) Object.assign(player, { bot: true, token: null });
    else {
      delete room.seats[player.seat];
      if (room.game) events = room.game.forfeit(player.seat);
    }
    listChanged(room);
    const left = humans(room);
    if (!left.length) return closeRoom(room, reason);
    if (!left.some((p) => p.seat === room.host)) room.host = (left.find((p) => p.ws) ?? left[0]).seat;
    setDeparture(room);
    announce(room);
    if (events.length) broadcast(room, events);
    else if (room.game && aiMoves(room, room.game.state.turn)) stopClock(room);
    trySkip(room);
    tryRematch(room);
    scheduleAI(room);
  }

  const handlers = {
    create(ws, { mode, name, public: open }) {
      if (ws.ref) return fail(ws, 'Leave the current game first.');
      if (rooms.size >= limits.maxRooms) return fail(ws, 'The train is full. Try again later.');
      if ([...rooms.values()].filter((r) => r.ip === ws.ip).length >= limits.maxRoomsPerIp) {
        return fail(ws, 'Too many games open from this address.');
      }
      const room = { code: newCode(), mode, public: open, ai: 0, lives: null, ip: ws.ip, host: 'p1', seats: {}, game: null, seq: 0, readyAt: 0, aiTimer: null, covering: null, ready: new Set(), clock: null, clockAt: 0, turnEnds: 0, graced: false, skips: new Set(), chat: [], chatId: 0, departTimer: null, departAt: 0, hostTimer: null, barred: new Set() };
      touch(room);
      rooms.set(room.code, room);
      sendRoom(room, seatPlayer(room, 'p1', name, ws));
    },

    join(ws, { code, name }) {
      if (ws.ref) return fail(ws, 'Leave the current game first.');
      if (!ws.guesses.peek()) return fail(ws, 'Too many wrong codes. Wait a minute.');
      const room = rooms.get(code);
      if (!room) {
        ws.guesses.take();
        return fail(ws, 'No game has that code.');
      }
      if (room.barred.has(ws.ip)) return fail(ws, 'The host has closed that room to you.');
      const seat = room.game ? null : SEATS[room.mode].find((s) => !room.seats[s]);
      if (!seat) {
        if (!room.public) ws.guesses.take(); // losing the race for a listed seat is not a guess
        return fail(ws, room.game ? 'That train has already left.' : 'That compartment is full.');
      }
      const alone = !present(room).length;
      seatPlayer(room, seat, name, ws);
      if (alone) holdAbsent(room); // there is somebody to hold up now
      room.ai = Math.min(room.ai, SEATS[room.mode].length - seated(room).length); // people come first
      touch(room);
      setDeparture(room, true);
      announce(room);
      sendChat(room, ws);
      startIfFull(room);
    },

    rooms(ws, { mode }) {
      if (ws.ref) return fail(ws, 'Leave the current game first.');
      lookers.set(ws, mode);
      sendList(ws, mode);
    },

    // The host may open the room to everyone, or take it off the list, until the game starts.
    listing(ws, { public: open }) {
      const seat = seatOf(ws);
      if (!seat || seat.room.game) return fail(ws, 'The train has already left.');
      const { room, player } = seat;
      if (player.seat !== room.host) return fail(ws, 'Only the host can change that.');
      if (room.public === open) return;
      room.public = true; // so that the change is told either way
      listChanged(room);
      room.public = open;
      if (open) room.lives = null; // strangers get the usual game
      holdAbsent(room);
      setDeparture(room);
      touch(room);
      announce(room);
    },

    // The host says how many AI passengers to take along: none, unless asked for.
    fill(ws, { ai: wanted }) {
      const seat = seatOf(ws);
      if (seat?.room.mode !== 'last' || seat.room.game) return fail(ws, 'The train has already left.');
      const { room, player } = seat;
      if (player.seat !== room.host) return fail(ws, 'Only the host can change that.');
      room.ai = Math.min(wanted, SEATS.last.length - seated(room).length);
      touch(room);
      announce(room);
    },

    // The host of a private room says how many lives everyone gets.
    lives(ws, { lives }) {
      const seat = seatOf(ws);
      if (seat?.room.mode !== 'last' || seat.room.game) return fail(ws, 'The train has already left.');
      const { room, player } = seat;
      if (player.seat !== room.host) return fail(ws, 'Only the host can change that.');
      if (room.public) return fail(ws, 'Only a private room can change the lives.');
      room.lives = lives;
      touch(room);
      announce(room);
    },

    // The host may turn somebody away until the game starts. From a public room, for good.
    kick(ws, { seat: target }) {
      const seat = seatOf(ws);
      if (!seat || seat.room.game) return fail(ws, 'The train has already left.');
      const { room, player } = seat;
      if (player.seat !== room.host) return fail(ws, 'Only the host can do that.');
      const guest = room.seats[target];
      if (!guest || guest === player) return fail(ws, 'There is nobody there.');
      if (room.public && guest.ip !== player.ip) room.barred.add(guest.ip);
      dismiss(room, guest, 'The host asked you to leave.', `${guest.name} was asked to leave.`);
    },

    begin(ws) {
      const seat = seatOf(ws);
      if (seat?.room.mode !== 'last') return fail(ws, 'There is nothing to start.');
      const { room, player } = seat;
      if (room.game) return fail(ws, 'The train has already left.');
      if (player.seat !== room.host) return fail(ws, 'Only the host can start.');
      if (present(room).length < 2) return fail(ws, 'Waiting for a second passenger.');
      depart(room);
    },

    rematch(ws) {
      const seat = seatOf(ws);
      const room = seat?.room;
      if (!room?.game || !finished(room)) return;
      if (seated(room).length < 2) return fail(ws, ALONE);
      if (room.ready.has(seat.player.seat)) return;
      room.ready.add(seat.player.seat);
      touch(room);
      sendReady(room);
      tryRematch(room);
    },

    rejoin(ws, { code, token }) {
      if (ws.ref) return fail(ws, 'Leave the current game first.');
      // `closed`, not `error`: the client must forget the token.
      const refuse = () => send(ws, { t: 'closed', reason: 'That seat is no longer available.' });
      if (!ws.guesses.peek()) return fail(ws, 'Too many wrong codes. Wait a minute.');
      const room = rooms.get(code);
      const given = Buffer.from(token);
      const player = room && humans(room).find((p) => {
        const real = Buffer.from(p.token);
        return real.length === given.length && timingSafeEqual(real, given);
      });
      if (!player) {
        ws.guesses.take();
        return refuse();
      }
      const old = player.ws;
      const alone = !present(room).length;
      if (old) {
        old.ref = null;
        send(old, { t: 'closed', reason: 'Your seat was taken over by another window.' });
      }
      clearTimeout(player.dropTimer);
      player.ws = ws;
      ws.ref = { room, seat: player.seat };
      if (alone && !room.game) holdAbsent(room);
      touch(room);
      setDeparture(room);
      sendRoom(room, player);
      sendChat(room, ws);
      for (const p of humans(room)) if (p !== player && p.ws) send(p.ws, { t: 'peer', seat: player.seat, connected: true });
      listChanged(room);
      if (room.game) {
        if (room.game.state.turn === player.seat && !room.clockAt) {
          room.readyAt = 0;
          if (!room.graced) room.turnEnds = Math.max(room.turnEnds, Date.now() + GRACE_MS); // once a turn
          room.graced = true;
          startClock(room);
        }
        send(ws, { t: 'start', view: room.game.view(player.seat) });
        sendEvents(room, player, []);
        if (room.ready.size) send(ws, { t: 'rematch', ready: [...room.ready].sort() });
        if (room.game.state.turn === player.seat) {
          stopAI(room); // any move waiting to be made for them
          room.covering = null;
        }
        room.readyAt = 0;
        scheduleAI(room);
      } else startIfFull(room);
    },

    act(ws, { action }) {
      const seat = seatOf(ws);
      if (!seat?.room.game) return fail(ws, 'No game is running.');
      const { room, player } = seat;
      let events;
      try {
        events = room.game.act(player.seat, action); // seat comes from the connection, never the message
      } catch (err) {
        return fail(ws, String(err?.message ?? 'That is not allowed.').slice(0, 200));
      }
      // buying one thing after another is no turn: only a shot that ends it counts
      if (events.some((e) => e.type === 'turnStart' || e.type === 'roundEnd')) player.strikes = 0;
      touch(room);
      broadcast(room, events);
    },

    // Out, with only AI passengers still in: everybody watching may ask to see how it ends, at once.
    skip(ws) {
      const seat = seatOf(ws);
      const { room, player } = seat ?? {};
      if (!canSkip(room) || room.game.state.lives[player.seat] > 0) return;
      room.skips.add(player.seat);
      const watching = present(room);
      for (const p of watching) send(p.ws, { t: 'skip', asked: watching.filter((x) => room.skips.has(x.seat)).map((x) => x.seat), of: watching.length });
      trySkip(room);
    },

    chat(ws, { text }) {
      const seat = seatOf(ws);
      if (!seat) return;
      const { room, player } = seat;
      player.words ??= bucket(5, 0.5); // kept with the seat, so reconnecting does not refill it
      if (!player.words.take()) return fail(ws, 'One moment. You are writing too fast.');
      const clean = sanitiseChat(text, room.public);
      if (!clean) return;
      const said = { id: ++room.chatId, seat: player.seat, name: player.name, text: clean };
      room.chat.push(said);
      if (room.chat.length > CHAT_KEPT) room.chat.shift();
      touch(room);
      for (const p of present(room)) send(p.ws, { t: 'chat', ...said });
    },

    // Both players may press these; only the first one moves the game.
    next(ws) { advance(ws, 'roundOver', 'nextRound'); },
    retry(ws) { advance(ws, 'lost', 'retryRound'); },

    emote(ws, { id }) {
      const seat = seatOf(ws);
      if (!seat || !ws.emotes.take()) return;
      for (const p of humans(seat.room)) if (p.ws) send(p.ws, { t: 'emote', seat: seat.player.seat, id });
    },

    // The one whose turn it is turns the gun toward somebody, or away again. Only for show: nothing is fired.
    point(ws, { seat: target }) {
      const seat = seatOf(ws);
      const state = seat?.room.game?.state;
      if (!state || state.phase !== 'play' || state.turn !== seat.player.seat) return;
      if (target !== null && !(state.lives[target] > 0)) return;
      ws.points ??= bucket(8, 3);
      if (!ws.points.take()) return;
      for (const p of present(seat.room)) if (p !== seat.player) send(p.ws, { t: 'point', by: seat.player.seat, seat: target });
    },

    leave(ws) {
      const seat = seatOf(ws);
      if (!seat) return;
      ws.ref = null;
      seat.player.ws = null;
      vacate(seat.room, seat.player, `${seat.player.name} left the train.`);
    },

    ping(ws) { send(ws, { t: 'pong' }); },
  };

  function advance(ws, phase, method) {
    const room = seatOf(ws)?.room;
    if (!room?.game || room.game.state.phase !== phase) return;
    touch(room);
    let events;
    try {
      events = room.game[method]();
    } catch (err) {
      return fail(ws, String(err?.message).slice(0, 200));
    }
    broadcast(room, events);
  }

  const sweep = setInterval(() => {
    const cutoff = Date.now() - timing.idleMs;
    for (const room of [...rooms.values()]) if (room.touched < cutoff) closeRoom(room, 'The carriage sat idle too long.');
  }, Math.max(20, Math.min(timing.idleMs / 4, 30000)));
  sweep.unref?.(); // Workers timers may have no unref

  return {
    get size() { return rooms.size; },
    handle(ws, message) { handlers[message.t](ws, message); },
    disconnect(ws) {
      lookers.delete(ws);
      const seat = seatOf(ws);
      if (!seat) return;
      const { room, player } = seat;
      ws.ref = null;
      player.ws = null;
      for (const p of humans(room)) if (p.ws) send(p.ws, { t: 'peer', seat: player.seat, connected: false });
      listChanged(room);
      holdSeat(room, player);
      if (room.game?.state.turn === player.seat) stopClock(room);
      setDeparture(room);
      mindHost(room);
      trySkip(room);
      tryRematch(room);
      scheduleAI(room);
    },
    close() {
      clearInterval(sweep);
      lookers.clear();
      for (const room of [...rooms.values()]) closeRoom(room, 'The server is shutting down.');
      clearTimeout(listTimer);
    },
  };
}
