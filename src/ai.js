// The Conductor's mind (it can also sit in a passenger's seat, for tests). It sees only
// view(seat) and the legal actions: it never cheats.

/** Skill per mode and round, 0..1, tuned by simulation (test/sim.test.js). */
export const ROUND_SKILL = Object.freeze({
  solo: Object.freeze([0.12, 0.42, 0.52]),
  duel: Object.freeze([0.7, 0.7, 0.7]),
  coop: Object.freeze([0.44, 0.62, 0.65]),
  last: Object.freeze([0.15]),
});

/** Chance the chambered shell is live, from the announced counts and what `view.known` holds. */
export function liveChance(view) {
  const known = view.known ?? [];
  const here = known[view.shellIndex];
  if (here) return here === 'live' ? 1 : 0;
  let unknown = 0;
  let knownLive = 0;
  for (let i = view.shellIndex; i < view.loadSize; i++) {
    if (known[i] === 'live') knownLive++;
    else if (!known[i]) unknown++;
  }
  return unknown ? Math.min(1, Math.max(0, (view.liveLeft - knownLive) / unknown)) : 0;
}

const hit = (view, seat) => Math.min(view.lives[seat], view.damage + (view.coal ? 1 : 0) - (view.badge[seat] ? 1 : 0));

// Worth of a live shell landing on `seat`, in rough "lives": the last one counts most.
function worth(view, seat) {
  const dmg = hit(view, seat);
  return dmg * (1 + 1 / view.lives[seat]) + (dmg >= view.lives[seat] ? 4 : 0);
}

// Whom to aim at: finish someone off if possible, but do not hound one passenger.
function pickFoe(view, foes, rng) {
  if (foes.length < 2) return foes[0];
  const finish = foes.filter((s) => hit(view, s) >= view.lives[s]);
  if (finish.length && rng() < 0.75) return finish[Math.floor(rng() * finish.length)];
  const weights = foes.map((s) => 1 / Math.sqrt(view.lives[s]));
  let roll = rng() * weights.reduce((a, b) => a + b, 0);
  return foes.find((_, i) => (roll -= weights[i]) < 0) ?? foes[0];
}

// Last Ticket: spread the aim by threat, weakness and who aimed at us last. Seat names never weigh.
function pickRival(view, me, foes, rng) {
  const weights = foes.map((s) => {
    const threat = 1 + view.lives[s] / view.maxLives[s] + 0.1 * view.bag[s].length;
    const weak = hit(view, s) >= view.lives[s] ? 1.2 : 0.5 / view.lives[s];
    return (threat + weak) * (view.grudge?.[me] === s ? 1.6 : 1);
  });
  let roll = rng() * weights.reduce((a, b) => a + b, 0);
  return foes.find((_, i) => (roll -= weights[i]) < 0) ?? foes[0];
}

function plan(view, legal, me, skill, rng) {
  const sharp = () => rng() < (view.mode === 'last' ? 0.7 : 0.03 + 0.97 * skill * skill);
  const coop = view.mode === 'coop';
  const mine = view.bag[me];
  const allies = coop && me !== 'con' ? ['p1', 'p2'] : [me];
  const partner = allies.find((s) => s !== me && view.lives[s] > 0);
  const foes = view.seats.filter((s) => !allies.includes(s) && view.lives[s] > 0);
  const foe = view.mode === 'last' ? pickRival(view, me, foes, rng) : pickFoe(view, foes, rng);

  const use = (id, target) =>
    legal.find((a) => a.type === 'use' && mine[a.index] === id && (target === undefined || a.target === target));
  const buy = (id) => legal.find((a) => a.type === 'buy' && view.rack[a.slot] === id);
  // Use a held item, or buy it so that the next call can use it.
  const get = (id, target) => {
    const held = use(id, target);
    if (held) return held;
    if (mine.includes(id) || view.silenced[me]) return undefined;
    return buy(id);
  };

  let p = liveChance(view);
  const sure = p === 0 || p === 1;
  const shellsLeft = view.loadSize - view.shellIndex;

  if (view.lives[me] < view.maxLives[me] && sharp()) {
    const heal = use('thermos') && !use('thermos').target ? use('thermos') : mine.includes('thermos') ? undefined : get('thermos');
    if (heal) return heal;
  }
  if (partner && view.lives[partner] < view.maxLives[partner] && sharp()) {
    const pour = use('thermos', partner);
    if (pour) return pour;
  }
  // Pass the badge to a partner in more danger.
  if (partner && view.lives[partner] < view.lives[me] && !view.badge[partner] && !view.bag[partner].includes('badge') && sharp()) {
    const hand = legal.find((a) => a.type === 'give' && mine[a.index] === 'badge');
    if (hand) return hand;
  }
  if (!sure && sharp()) {
    const look = get('fork');
    if (look) return look;
  }

  // A tired or careless Conductor misjudges the odds.
  if (!sure) p = Math.min(1, Math.max(0, p + (rng() - 0.5) * (1 - skill) * 0.9));

  const fare = (seat) => (view.fare[seat] < 9 ? 0.3 : 0);
  const selfValue = (1 - p) * (fare(me) + 0.55) - p * worth(view, me);
  const foeValue = p * worth(view, foe) - (1 - p) * (fare(foe) + 0.15);

  if (p === 1 && !view.coal && view.lives[foe] > hit(view, foe) && sharp()) {
    const coal = get('coal');
    if (coal) return coal;
  }
  // Nothing good to do with this shell: be rid of it.
  if (p > 0 && p < 1 && Math.max(selfValue, foeValue) < -0.05 && sharp()) {
    const out = get('brake') ?? get('points');
    if (out) return out;
  }
  if (!view.badge[me] && view.lives[me] <= 3 && sharp()) {
    const badge = get('badge');
    if (badge) return badge;
  }
  if (view.bag[foe].length + view.fare[foe] >= 3 && sharp() && rng() < 0.6) {
    const whistle = get('whistle', foe) ?? buy('whistle');
    if (whistle && (whistle.type === 'use' || !mine.includes('whistle'))) return whistle;
  }
  if (shellsLeft > 2 && view.fare[me] >= 3 && sharp()) {
    const read = get('timetable');
    if (read) return read;
  }

  let self = selfValue >= foeValue;
  if (p === 0) self = true;
  if (p === 1) self = false;
  // A careless player gambles on themselves: the lower the skill, the longer the odds taken.
  if (!sure && p < (1 - skill) * 0.95 && view.lives[me] > hit(view, me)) self = true;
  // Now and then, a whim.
  if (!sure && rng() < (1 - skill) * 0.25) self = !self;
  const target = self ? me : foe;
  return legal.find((a) => a.type === 'shoot' && a.target === target);
}

export function chooseAction(view, legal, { seat, skill = 0.5, rng = Math.random } = {}) {
  let pick;
  try {
    pick = plan(view, legal, seat ?? view.turn, Math.min(1, Math.max(0, skill)), rng);
  } catch {
    pick = undefined; // a broken view must never stall the table
  }
  return pick ?? legal?.find((a) => a.type === 'shoot' && a.target !== (seat ?? view?.turn)) ?? legal?.[0];
}
