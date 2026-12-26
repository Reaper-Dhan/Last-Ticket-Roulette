import { createGame, MODES } from '../src/engine.js';
import { chooseAction, liveChance, ROUND_SKILL } from '../src/ai.js';

export function lcg(seed) {
  let a = seed >>> 0 || 1;
  return () => (a = (Math.imul(a, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export const shoot = (target) => ({ type: 'shoot', target });
export const teamOf = (mode, seat) => (MODES[mode].teams.A.includes(seat) ? 'A' : 'B');

/**
 * A sensible passenger: heals, listens with the fork, coals a sure live shell,
 * gambles on themselves when a blank is the better bet and there is nerve to gain, and in co-op picks on the Conductor.
 */
export function sensiblePolicy(view, legal) {
  const me = view.turn;
  const p = liveChance(view);
  const get = (id) =>
    legal.find((a) => a.type === 'use' && view.bag[me][a.index] === id && !a.target) ??
    (view.bag[me].includes(id) ? undefined : legal.find((a) => a.type === 'buy' && view.rack[a.slot] === id));
  if (view.lives[me] < view.maxLives[me]) {
    const heal = get('thermos');
    if (heal) return heal;
  }
  // With three rivals a badge is plainly worth its fare.
  if (view.mode === 'last' && !view.badge[me]) {
    const badge = get('badge');
    if (badge) return badge;
  }
  if (p > 0 && p < 1) {
    const fork = get('fork');
    if (fork) return fork;
  }
  if (p === 1 && !view.coal) {
    const coal = get('coal');
    if (coal) return coal;
  }
  return shoot(p === 0 || (p < 0.5 && view.damage < 3 && view.lives[me] > 1) ? me : favourite(view, me));
}

// Duel and co-op have one foe; in Full Carriage go for the weakest, then whoever last aimed here.
function favourite(view, me) {
  if (view.mode === 'duel') return me === 'p1' ? 'p2' : 'p1';
  if (view.mode !== 'last') return 'con';
  const at = view.seats.indexOf(me);
  return view.seats.map((_, k) => view.seats[(at + k) % view.seats.length]).slice(1)
    .filter((s) => view.lives[s] > 0)
    .sort((a, b) => view.lives[a] - view.lives[b] || (view.grudge[me] === b) - (view.grudge[me] === a))[0];
}

export const randomPolicy = (rng) => (view, legal) => legal[Math.floor(rng() * legal.length)];

export const aiPolicy = (rng, skill) => (view, legal) =>
  chooseAction(view, legal, { seat: view.turn, skill: skill ?? ROUND_SKILL[view.mode][view.round], rng });

/** Play the current round to its end; returns the winning team. `check` runs after every action. */
export function playRound(game, policyFor, check) {
  let steps = 0;
  while (game.state.phase === 'play') {
    if (++steps > 2000) throw new Error('round did not terminate');
    const seat = game.state.turn;
    const action = policyFor(seat)(game.view(seat), game.legal(seat));
    const events = game.act(seat, action);
    check?.(game, events, seat, action);
  }
  return game.state.winner;
}

/**
 * A started game whose load begins with `order` (e.g. ['live','blank']) and satisfies `extra`.
 * The order is read from a twin with the same seed by ejecting shell after shell.
 */
export function rig(order, { mode = 'solo', round = 0, extra = () => true } = {}) {
  for (let seed = 1; seed < 50000; seed++) {
    const make = () => {
      const g = createGame({ mode, seed, round });
      g.start();
      return g;
    };
    const twin = make();
    if (twin.state.loadSize < order.length || !extra(twin.state)) continue;
    const seat = twin.state.turn;
    const ok = order.every((kind, i) => {
      if (i > 0 && twin.state.shellIndex === 0) return false;
      twin.state.bag[seat] = ['brake'];
      return twin.act(seat, { type: 'use', index: 0 }).find((e) => e.type === 'eject').kind === kind;
    });
    if (ok) return make();
  }
  throw new Error('no seed found');
}

export const give = (game, ...ids) => (game.state.bag[game.state.turn] = [...ids]);
export const use = (game, index = 0, target) =>
  game.act(game.state.turn, { type: 'use', index, ...(target ? { target } : {}) });
export const types = (events) => events.map((e) => e.type);
