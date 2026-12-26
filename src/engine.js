// Last Ticket Roulette rules engine: pure, seedable, no DOM / three / node APIs. See CONTRACT.md.

const item = (id, name, cost, blurb) => Object.freeze({ id, name, cost, blurb });

export const ITEMS = Object.freeze({
  fork: item('fork', 'Tuning Fork', 1, 'Learn whether the chambered shell is live. Only you hear it.'),
  timetable: item('timetable', 'Timetable', 1, 'Learn one unknown later shell, by its place in the gun.'),
  brake: item('brake', 'Brake Cord', 1, 'Eject the chambered shell, for all to see. Only you see what comes up next.'),
  thermos: item('thermos', 'Thermos', 2, 'Regain 1 life. With a partner, you may pour it for them.'),
  coal: item('coal', 'Hot Coal', 1, 'If the chambered shell is live, it hits for 1 more.'),
  points: item('points', 'Points Lever', 1, 'Swap the chambered shell with the last one in the gun. Only you see what comes up.'),
  badge: item('badge', 'Brass Badge', 2, 'The next live shell that hits you costs 1 life less.'),
  whistle: item('whistle', 'Whistle', 1, 'One opponent loses their nerve, and cannot buy or use items on their next turn.'),
});

// `conExtra`: lives the Conductor gets on top, in co-op only.
const round = (name, lives, conExtra) => Object.freeze({ name, lives, conExtra });

// The tube holds twelve; every load is anything from half of that to all of it.
export const MIN_LOAD = 6;
export const MAGAZINE = 12;
// Halfway through a load, the trolley comes by and restocks the rack.
export const trolleyAt = (size) => Math.ceil(size / 2);

export const ROUNDS = Object.freeze([
  round('Departure', 3, 1),
  round('Tunnel', 4, 1),
  round('Terminus', 5, 2),
]);

// Full Carriage is a single round of its own. A bigger table gets fewer lives each, or it would never end.
export const LAST_SEATS = Object.freeze(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);
export const lastLives = (seated) => (seated <= 4 ? 4 : 3);
export const MAX_LIVES = 8; // the most a private table can ask for
const roundsLast = (seated, lives = lastLives(seated)) => Object.freeze([round('Full Carriage', lives, 0)]);

const mode = (id, order, teams, bestOf) =>
  Object.freeze({
    id,
    order: Object.freeze(order),
    seats: Object.freeze([...new Set(order)]),
    teams: Object.freeze(Object.fromEntries(Object.entries(teams).map(([k, v]) => [k, Object.freeze(v)]))),
    bestOf,
  });

export const MODES = Object.freeze({
  solo: mode('solo', ['p1', 'con'], { A: ['p1'], B: ['con'] }, null),
  duel: mode('duel', ['p1', 'p2'], { A: ['p1'], B: ['p2'] }, 3),
  coop: mode('coop', ['p1', 'con', 'p2', 'con'], { A: ['p1', 'p2'], B: ['con'] }, null),
  last: lastMode(LAST_SEATS.slice(0, 4)),
});

/** Full Carriage between the given seats, two to eight of them, clockwise. Every seat is its own team, A to H. */
function lastMode(taken) {
  const order = LAST_SEATS.filter((s) => taken.includes(s));
  if (order.length < 2 || order.length !== taken.length) throw new Error('Full Carriage needs two to eight different seats.');
  return mode('last', order, Object.fromEntries(order.map((s) => ['ABCDEFGH'[LAST_SEATS.indexOf(s)], [s]])), null);
}

const ITEM_IDS = Object.keys(ITEMS);
const MAX_FARE = 9;
const START_FARE = 2;
const RACK_SIZE = 4;
const MAX_DAMAGE = 3;
const BAG_SIZE = 4;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(seed) {
  if (typeof seed === 'number' && Number.isInteger(seed)) return seed >>> 0;
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Random numbers from 0 to 1 that are the same for the same seed (a number or any text). */
const randomFrom = (seed) => mulberry32(hashSeed(seed));

// `rng` (returns 0..1) replaces the seeded generator; the server passes a cryptographic one.
// `seats`: who is at the table, for Full Carriage (four unless told). `lives`: how many each gets there.
export function createGame({ mode: modeId = 'solo', seed, rng: source, round: firstRound = 0, names = {}, seats: taken, lives: wanted } = {}) {
  if (!Object.hasOwn(MODES, modeId)) throw new Error(`There is no mode "${modeId}".`);
  const last = modeId === 'last';
  const M = last && taken ? lastMode(taken) : MODES[modeId];
  if (wanted !== undefined && !(last && Number.isInteger(wanted) && wanted >= 1 && wanted <= MAX_LIVES)) throw new Error('That number of lives is not allowed.');
  const rounds = last ? roundsLast(M.seats.length, wanted) : ROUNDS;
  if (!rounds[firstRound]) throw new Error(`There is no round ${firstRound}.`);
  const teams = Object.keys(M.teams);
  const noScore = () => Object.fromEntries(teams.map((t) => [t, 0]));
  const seats = M.seats;
  const rng = source ?? (seed === undefined || seed === null ? Math.random : randomFrom(seed));
  const int = (n) => Math.floor(rng() * n);
  const per = (make) => Object.fromEntries(seats.map((s) => [s, make(s)]));

  // Hidden: the order of the load and who has seen which shell. Never stored on `state`.
  let shells = []; // { kind, seen: {seat: bool} }
  let started = false;
  let pos = 0; // index into M.order
  let duelToss = 0;

  const state = { mode: modeId, score: noScore() };

  const alive = (seat) => state.lives[seat] > 0;
  const teamOf = (seat) => teams.find((t) => M.teams[t].includes(seat));
  const foesOf = (seat) => seats.filter((s) => teamOf(s) !== teamOf(seat) && alive(s));
  const foeTeam = (seat) => teams.find((t) => t !== teamOf(seat));
  const partnerOf = (seat) => M.teams[teamOf(seat)].find((s) => s !== seat);

  // Solo and co-op: p1 opens. Duel: a coin toss, the other passenger next, then a fresh toss.
  // Full Carriage: any seat.
  function opener(r) {
    if (last) return int(M.order.length);
    if (modeId !== 'duel') return 0;
    if (r !== 1) duelToss = int(2);
    else duelToss = 1 - duelToss;
    return duelToss;
  }

  function reset(r) {
    const cfg = rounds[r];
    const lives = per((s) => cfg.lives + (modeId === 'coop' && s === 'con' ? cfg.conExtra : 0));
    shells = [];
    Object.assign(state, {
      round: r,
      turn: M.order[0],
      phase: 'play',
      seats: [...seats],
      lives,
      maxLives: { ...lives },
      fare: per(() => START_FARE),
      nerve: per(() => 0),
      damage: 1,
      coal: false,
      rack: Array(RACK_SIZE).fill(null),
      bag: per(() => []),
      badge: per(() => false),
      silenced: per(() => false),
      loadSize: 0,
      shellIndex: 0,
      blankLeft: 0,
      liveLeft: 0,
      winner: null,
    });
    // Public, Full Carriage only: the survivor, and who last aimed at each seat.
    if (last) Object.assign(state, { winnerSeat: null, grudge: per(() => null) });
  }
  reset(firstRound);

  function reload(events) {
    const size = MIN_LOAD + int(MAGAZINE - MIN_LOAD + 1);
    const counts = [];
    for (let k = 1; k < size; k++) if (k / size >= 0.33 && k / size <= 0.56) counts.push(k);
    const live = counts[int(counts.length)];
    shells = Array.from({ length: size }, (_, i) => ({ kind: i < live ? 'live' : 'blank', seen: per(() => false) }));
    for (let i = size - 1; i > 0; i--) {
      const j = int(i + 1);
      [shells[i], shells[j]] = [shells[j], shells[i]];
    }
    fillRack();
    state.loadSize = size;
    state.shellIndex = 0;
    state.liveLeft = live;
    state.blankLeft = size - live;
    events.push({ type: 'loaded', size, live, blank: size - live, rack: [...state.rack] });
  }

  const fillRack = () => { state.rack = state.rack.map((id) => id ?? ITEM_IDS[int(ITEM_IDS.length)]); };

  function gainFare(seat, amount, events) {
    const gained = Math.min(amount, MAX_FARE - state.fare[seat]);
    if (gained <= 0) return;
    state.fare[seat] += gained;
    events.push({ type: 'fare', seat, amount: gained });
  }

  function beginRound(r) {
    reset(r);
    started = true;
    pos = opener(r);
    state.turn = M.order[pos];
    const events = [{ type: 'roundStart', round: r, name: rounds[r].name, lives: { ...state.maxLives } }];
    reload(events);
    if (modeId === 'duel') { // going first is worth a lot, so the other one starts behind a badge
      const second = foesOf(state.turn)[0];
      state.badge[second] = true;
      events.push({ type: 'badge', seat: second });
    }
    events.push({ type: 'turnStart', seat: state.turn, blocked: false, damage: 1 });
    events.push({ type: 'chamber', index: 0 });
    return events;
  }

  // The chambered shell leaves the gun (fired or ejected).
  function removeShell() {
    const { kind } = shells[state.shellIndex];
    state[kind === 'live' ? 'liveLeft' : 'blankLeft'] -= 1;
    state.shellIndex += 1;
    state.coal = false;
  }

  // Bring the next shell up, reloading if the gun is empty and passing the turn if asked.
  function advance(passTurn, events) {
    if (state.shellIndex >= state.loadSize) {
      reload(events);
      for (const s of seats) if (alive(s)) gainFare(s, 1, events);
    } else if (state.shellIndex === trolleyAt(state.loadSize)) {
      fillRack();
      events.push({ type: 'restock', rack: [...state.rack] });
      for (const s of seats) if (alive(s)) gainFare(s, 1, events);
    }
    if (passTurn) nextTurn(events);
    events.push({ type: 'chamber', index: state.shellIndex });
  }

  function nextTurn(events) {
    state.silenced[state.turn] = false;
    if (M.order[pos] !== state.turn) pos = M.order.indexOf(state.turn);
    // Skip the dead, and never hand one seat two turns running while someone else can act.
    const other = seats.some((x) => x !== state.turn && alive(x));
    do pos = (pos + 1) % M.order.length;
    while (!alive(M.order[pos]) || (other && M.order[pos] === state.turn));
    state.turn = M.order[pos];
    state.damage = 1 + state.nerve[state.turn];
    events.push({ type: 'turnStart', seat: state.turn, blocked: state.silenced[state.turn], damage: state.damage });
  }

  const standing = () => teams.filter((t) => M.teams[t].some(alive));

  function endRound(winner, events, forfeited = false) {
    state.winner = winner;
    state.score[winner] += 1;
    let over = false;
    if (last) {
      over = true;
      state.phase = 'over';
      state.winnerSeat = M.teams[winner][0];
    } else if (modeId === 'duel') {
      over = forfeited || state.score[winner] > M.bestOf / 2;
      state.phase = over ? 'over' : 'roundOver';
    } else if (winner === 'B') {
      over = true;
      state.phase = 'lost';
    } else {
      over = state.round === rounds.length - 1;
      state.phase = over ? 'won' : 'roundOver';
    }
    events.push({ type: 'roundEnd', winner });
    if (over) events.push({ type: 'gameEnd', winner });
  }

  // Nerve, kept per seat: every blank fired at yourself makes your next hit on somebody else take one life
  // more. It stays until that hit lands. `damage` is what the seat whose turn it is would do.
  function setNerve(seat, nerve, events) {
    state.nerve[seat] = Math.min(MAX_DAMAGE - 1, nerve);
    state.damage = 1 + state.nerve[state.turn];
    events.push({ type: 'nerve', seat, nerve: state.nerve[seat], damage: 1 + state.nerve[seat] });
  }

  // A shot at yourself never passes the gun on, and never costs more than one life (two with a coal).
  function fire(by, target, events) {
    const { kind } = shells[state.shellIndex];
    const self = by === target;
    const damage = (self ? 1 : state.damage) + (state.coal ? 1 : 0);
    events.push({ type: 'fire', by, target, kind });
    if (last && by !== target) state.grudge[target] = by;
    removeShell();
    if (kind === 'blank') {
      gainFare(target, 1, events);
    } else {
      const warded = state.badge[target];
      state.badge[target] = false;
      const amount = Math.min(state.lives[target], damage - (warded ? 1 : 0));
      state.lives[target] -= amount;
      events.push({ type: 'hurt', seat: target, amount, warded });
      if (!alive(target)) {
        state.badge[target] = false;
        state.silenced[target] = false;
        events.push({ type: 'out', seat: target });
      }
    }
    if (self && kind === 'blank' && state.damage < MAX_DAMAGE) setNerve(by, state.nerve[by] + 1, events);
    else if (!self && kind === 'live' && state.nerve[by]) setNerve(by, 0, events);
    const left = standing();
    if (left.length === 1) return endRound(left[0], events);
    advance(!self || !alive(by), events);
  }

  // What `seat` may know about each shell of the current load.
  function knownTo(seat) {
    const deduced = state.blankLeft === 0 ? 'live' : state.liveLeft === 0 ? 'blank' : null;
    return shells.map((c, i) => (i < state.shellIndex || c.seen[seat] ? c.kind : deduced));
  }

  const unknownLater = (seat) => knownTo(seat).flatMap((k, i) => (i > state.shellIndex && k === null ? [i] : []));

  // The seats a whistle may still be blown at.
  const deafTargets = (seat) => foesOf(seat).filter((s) => !state.silenced[s]);

  // Why an action is not allowed, or null if it is.
  function refusal(seat, action) {
    if (!seats.includes(seat)) return `There is no seat "${seat}" at this table.`;
    if (!started) return 'The game has not started yet.';
    if (state.phase !== 'play') return 'The round is over.';
    if (seat !== state.turn) return 'It is not your turn.';
    switch (action?.type) {
      case 'shoot':
        if (!seats.includes(action.target)) return 'There is nobody there to aim at.';
        return alive(action.target) ? null : 'They are already out.';
      case 'buy': {
        if (state.silenced[seat]) return 'The whistle is ringing: no items this turn.';
        const slot = action.slot;
        const id = Number.isInteger(slot) && slot >= 0 && slot < RACK_SIZE ? state.rack[slot] : null;
        if (!id) return 'That shop slot is empty.';
        if (state.bag[seat].length >= BAG_SIZE) return 'Your hands are full: four items at most.';
        if (state.fare[seat] < ITEMS[id].cost) return `Not enough coins for the ${ITEMS[id].name}.`;
        return null;
      }
      case 'use':
        return useRefusal(seat, action);
      case 'give': {
        if (modeId !== 'coop') return 'There is nobody to hand it to.';
        if (!held(seat, action.index)) return 'There is no item there.';
        if (action.to !== partnerOf(seat)) return 'You can only hand items to your partner.';
        if (!alive(action.to)) return 'Your partner is out.';
        return state.bag[action.to].length >= BAG_SIZE ? "Your partner's hands are full." : null;
      }
      default:
        return 'Unknown action.';
    }
  }

  function held(seat, index) {
    return Number.isInteger(index) && index >= 0 ? state.bag[seat][index] : undefined;
  }

  function useRefusal(seat, { index, target }) {
    if (state.silenced[seat]) return 'The whistle is ringing: no items this turn.';
    const id = held(seat, index);
    if (!id) return 'There is no item there.';
    const aimed = target !== undefined && target !== null;
    if (id === 'thermos') {
      const who = aimed ? target : seat;
      if (who !== seat && !(modeId === 'coop' && who === partnerOf(seat))) return 'You cannot pour it for them.';
      if (!alive(who)) return 'Your partner is out.';
      return state.lives[who] >= state.maxLives[who] ? 'Those lives are already full.' : null;
    }
    if (id === 'whistle') {
      const open = deafTargets(seat);
      if (!aimed) {
        if (foesOf(seat).length > 1) return 'Choose who the whistle is for.';
        return open.length ? null : 'They are already deafened.';
      }
      return open.includes(target) ? null : 'The whistle will do nothing there.';
    }
    if (aimed && target !== seat) return `The ${ITEMS[id].name} is not aimed at anyone.`;
    if (id === 'coal' && state.coal) return 'This shell already has coal on it.';
    if (id === 'points' && state.loadSize - state.shellIndex < 2) return 'There is no other shell to swap with.';
    if (id === 'timetable' && unknownLater(seat).length === 0) return 'The timetable has nothing new to tell you.';
    if (id === 'badge' && state.badge[seat]) return 'You already wear a badge.';
    return null;
  }

  function reveal(seat, position, source, events) {
    shells[position].seen[seat] = true;
    events.push({ type: 'reveal', seat, position, kind: shells[position].kind, source });
  }

  function useItem(seat, { index, target }, events) {
    const id = state.bag[seat][index];
    const later = id === 'timetable' ? unknownLater(seat) : null;
    const who =
      id === 'thermos' ? (target ?? seat) : id === 'whistle' ? (target ?? deafTargets(seat)[0]) : undefined;
    state.bag[seat].splice(index, 1);
    events.push({ type: 'use', seat, id, index, ...(who === undefined ? {} : { target: who }) });
    switch (id) {
      case 'fork':
        reveal(seat, state.shellIndex, 'fork', events);
        break;
      case 'timetable':
        reveal(seat, later[int(later.length)], 'timetable', events);
        break;
      case 'brake':
        events.push({ type: 'eject', kind: shells[state.shellIndex].kind });
        removeShell();
        advance(false, events);
        reveal(seat, state.shellIndex, 'brake', events);
        break;
      case 'thermos':
        state.lives[who] += 1;
        events.push({ type: 'heal', seat: who, amount: 1 });
        break;
      case 'coal':
        state.coal = true;
        events.push({ type: 'coal' });
        break;
      case 'points': {
        const i = state.shellIndex;
        const last = state.loadSize - 1;
        [shells[i], shells[last]] = [shells[last], shells[i]];
        state.coal = false;
        events.push({ type: 'swap' });
        reveal(seat, i, 'points', events);
        break;
      }
      case 'badge':
        state.badge[seat] = true;
        events.push({ type: 'badge', seat });
        break;
      case 'whistle':
        state.silenced[who] = true;
        events.push({ type: 'silenced', seat: who });
        if (state.nerve[who]) setNerve(who, 0, events);
        break;
    }
  }

  function newMatch() {
    state.score = noScore();
    return beginRound(firstRound);
  }

  return {
    get state() {
      return state;
    },
    names: { ...names },
    start: newMatch,
    // A fresh match between the same seats (duel, Full Carriage, and co-op once it is won).
    rematch() {
      if (state.phase !== 'over' && !(modeId === 'coop' && state.phase === 'won')) throw new Error('There is no rematch to be had yet.');
      return newMatch();
    },
    // For a player who is not there, or takes too long: their turn goes by without a shot.
    pass(seat) {
      if (state.phase !== 'play' || state.turn !== seat) return [];
      const events = [{ type: 'pass', seat }];
      nextTurn(events);
      events.push({ type: 'chamber', index: state.shellIndex });
      return events;
    },
    // For a player who will not be back. Full Carriage: they are out. Duel: the match is their rival's.
    forfeit(seat) {
      if (modeId === 'duel' && seats.includes(seat) && state.phase !== 'over') {
        const events = [{ type: 'out', seat, left: true }];
        state.lives[seat] = 0;
        if (state.phase === 'play') endRound(foeTeam(seat), events, true);
        else {
          state.phase = 'over';
          state.winner = foeTeam(seat);
          events.push({ type: 'gameEnd', winner: state.winner });
        }
        return events;
      }
      if (!last || state.phase !== 'play' || !seats.includes(seat) || !alive(seat)) return [];
      const events = [{ type: 'out', seat, left: true }];
      state.lives[seat] = 0;
      state.badge[seat] = state.silenced[seat] = false;
      const left = standing();
      if (left.length === 1) endRound(left[0], events);
      else if (state.turn === seat) nextTurn(events);
      return events;
    },
    nextRound() {
      if (state.phase !== 'roundOver') throw new Error('There is no next round yet.');
      return beginRound(state.round + 1);
    },
    retryRound() {
      if (state.phase !== 'lost') throw new Error('Only a lost round can be retried.');
      return beginRound(state.round);
    },
    act(seat, action) {
      const why = refusal(seat, action);
      if (why) throw new Error(why);
      const events = [];
      if (action.type === 'shoot') fire(seat, action.target, events);
      else if (action.type === 'use') useItem(seat, action, events);
      else if (action.type === 'give') {
        const [id] = state.bag[seat].splice(action.index, 1);
        state.bag[action.to].push(id);
        events.push({ type: 'give', seat, to: action.to, id });
      } else {
        const id = state.rack[action.slot];
        const { cost } = ITEMS[id];
        state.fare[seat] -= cost;
        state.rack[action.slot] = null;
        state.bag[seat].push(id);
        events.push({ type: 'buy', seat, slot: action.slot, id, cost });
      }
      return events;
    },
    legal(seat) {
      if (!started || state.phase !== 'play' || seat !== state.turn) return [];
      const all = seats.map((target) => ({ type: 'shoot', target }));
      state.rack.forEach((_, slot) => all.push({ type: 'buy', slot }));
      state.bag[seat].forEach((id, index) => {
        if (id === 'whistle') for (const target of foesOf(seat)) all.push({ type: 'use', index, target });
        else all.push({ type: 'use', index });
        if (modeId === 'coop' && seat !== 'con') {
          const to = partnerOf(seat);
          if (id === 'thermos') all.push({ type: 'use', index, target: to });
          all.push({ type: 'give', index, to });
        }
      });
      return all.filter((a) => !refusal(seat, a));
    },
    view(seat) {
      return { ...structuredClone(state), known: knownTo(seat) };
    },
    eventsFor(seat, events) {
      return events.map((e) => {
        const copy = structuredClone(e);
        if (copy.type === 'reveal' && copy.seat !== seat) delete copy.kind;
        return copy;
      });
    },
  };
}
