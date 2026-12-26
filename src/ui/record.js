// What this player has done: results, streaks, stamps and the daily ticket. Kept in this browser only.

export const STAMPS = {
  first: ['Off the platform', 'Win any game'],
  terminus: ['End of the line', 'Finish the solo story'],
  answers: ['Both answers', 'See both endings of the story'],
  pair: ['Two tickets', 'Beat the Conductor in co-op'],
  rival: ['Double booking', 'Win a duel'],
  crowd: ['Full carriage', 'Win Last Ticket at a table of eight'],
  nerve: ['Steady hands', 'Fire two blanks at yourself before your next hit'],
  heavy: ['Express delivery', 'Take three lives with one shell'],
  thread: ['By a thread', 'Win with one life left'],
  spotless: ['Not a scratch', 'Win Last Ticket without losing a life'],
  streak: ['Regular traveller', 'Win five games in a row'],
  season: ['Season ticket', 'Play the daily ticket seven days in a row'],
};
export const DAILY_RIVALS = 3;

export const emptyRecord = () => ({
  played: {}, won: {}, streak: 0, bestStreak: 0, blanks: 0, taken: 0, stamps: [],
  daily: { day: null, place: 0, lives: 0, run: 0, bestRun: 0, days: 0, wins: 0 },
});
/** A stored record from any earlier version, with whatever is missing filled in. */
export const recordOf = (saved) => {
  const blank = emptyRecord();
  return { ...blank, ...saved, daily: { ...blank.daily, ...saved?.daily } };
};

const two = (n) => String(n).padStart(2, '0');
/** The player's own calendar day. */
export const dayOf = (date = new Date()) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const dayBefore = (day) => {
  const [y, m, d] = day.split('-').map(Number);
  return dayOf(new Date(y, m - 1, d - 1, 12));
};
export const dailySeed = (day) => `hollow six, daily ticket, ${day}`;

/** Adds a stamp. Returns its id if it is new, so it can be announced. */
export function stamp(record, id) {
  if (record.stamps.includes(id)) return [];
  record.stamps.push(id);
  return [id];
}

/** Counts what `seat` did in a batch of events. Returns the stamps it earned. */
export function watch(record, events, seat) {
  const got = [];
  let shot = null;
  for (const e of events) {
    if (e.type === 'fire') {
      shot = e;
      if (e.by === seat && e.target === seat && e.kind === 'blank') record.blanks += 1;
    } else if (e.type === 'hurt' && shot?.by === seat && e.seat !== seat) {
      record.taken += e.amount;
      if (e.amount >= 3) got.push(...stamp(record, 'heavy'));
    } else if (e.type === 'nerve' && e.seat === seat && e.nerve >= 2) got.push(...stamp(record, 'nerve'));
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

/** Today's daily ticket. Only the first finish of a day counts; later ones are practice. */
export function dailyDone(record, day, { place, lives }) {
  const d = record.daily;
  if (d.day === day) return { counted: false, got: [] };
  const run = d.day === dayBefore(day) ? d.run + 1 : 1;
  Object.assign(d, { day, place, lives, run, bestRun: Math.max(d.bestRun, run), days: d.days + 1, wins: d.wins + (place === 1 ? 1 : 0) });
  return { counted: true, got: run >= 7 ? stamp(record, 'season') : [] };
}
/** Days in a row, still alive if yesterday was played. */
export const dailyRun = (record, day) => ([day, dayBefore(day)].includes(record.daily.day) ? record.daily.run : 0);

export const PLACE = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
export function dailyText(record, url) {
  const { day, place, lives, run } = record.daily;
  return [
    `Hollow Six, daily ticket ${day}`,
    [`${PLACE[place]} of ${DAILY_RIVALS + 1}`, ...(place === 1 ? [`${lives} ${lives === 1 ? 'life' : 'lives'} left`] : []), ...(run > 1 ? [`${run} days in a row`] : [])].join(' · '),
    url,
  ].join('\n');
}
