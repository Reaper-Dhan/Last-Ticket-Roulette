// What this player has done: results, streaks and stamps. Kept in this browser only.

export const STAMPS = {
  first: ['Off the platform', 'Win any game'],
  terminus: ['End of the line', 'Finish the solo story'],
  answers: ['Both answers', 'See both endings of the story'],
  pair: ['Two tickets', 'Beat the Conductor in co-op'],
  rival: ['Double booking', 'Win a duel'],
  crowd: ['Standing room only', 'Win Full Carriage at a table of eight'],
  nerve: ['Steady hands', 'Fire two blanks at yourself in one turn'],
  heavy: ['Express delivery', 'Take two lives with one shell'],
  thread: ['By a thread', 'Win with one life left'],
  spotless: ['Not a scratch', 'Win Full Carriage without losing a life'],
  streak: ['Regular traveller', 'Win five games in a row'],
};

export const emptyRecord = () => ({
  played: {}, won: {}, streak: 0, bestStreak: 0, blanks: 0, taken: 0, stamps: [],
});
/** A stored record from any earlier version: what is missing is filled in, and what is no longer kept is dropped. */
export function recordOf(saved) {
  const record = emptyRecord();
  for (const key of Object.keys(record)) record[key] = saved?.[key] ?? record[key];
  record.stamps = record.stamps.filter((id) => Object.hasOwn(STAMPS, id));
  return record;
}

/** Adds a stamp. Returns its id if it is new, so it can be announced. */
export function stamp(record, id) {
  if (record.stamps.includes(id)) return [];
  record.stamps.push(id);
  return [id];
}

const steady = new WeakMap(); // record -> blanks at yourself, one after the other, in the turn under way
/** Counts what `seat` did in a batch of events. Returns the stamps it earned. */
export function watch(record, events, seat) {
  const got = [];
  let shot = null;
  for (const e of events) {
    if (e.type === 'turnStart') steady.delete(record);
    else if (e.type === 'fire') {
      shot = e;
      if (e.by === seat && e.target === seat && e.kind === 'blank') {
        record.blanks += 1;
        steady.set(record, (steady.get(record) ?? 0) + 1);
        if (steady.get(record) >= 2) got.push(...stamp(record, 'nerve'));
      } else steady.delete(record);
    } else if (e.type === 'hurt' && shot?.by === seat && e.seat !== seat) {
      record.taken += e.amount;
      if (e.amount >= 2) got.push(...stamp(record, 'heavy'));
    }
  }
  return got;
}

/** One finished game (or part, when the Conductor wins it). Returns the stamps it earned. */
export function result(record, { mode, won, lives = 0, maxLives = 0, seats = 0 }) {
  record.played[mode] = (record.played[mode] ?? 0) + 1;
  if (!won) {
    record.streak = 0;
    return [];
  }
  record.won[mode] = (record.won[mode] ?? 0) + 1;
  record.streak += 1;
  record.bestStreak = Math.max(record.bestStreak, record.streak);
  return [
    ['first', true], ['terminus', mode === 'solo'], ['pair', mode === 'coop'], ['rival', mode === 'duel'],
    ['crowd', mode === 'last' && seats === 8], ['thread', lives === 1 && maxLives > 1],
    ['spotless', mode === 'last' && lives >= maxLives && maxLives > 1], ['streak', record.streak >= 5],
  ].flatMap(([id, yes]) => (yes ? stamp(record, id) : []));
}
