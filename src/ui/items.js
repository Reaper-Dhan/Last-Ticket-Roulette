// Display copy for items. Names and costs from the engine win when it provides them.
const BASE = {
  fork: { name: 'Tuning Fork', cost: 1, short: 'See the next shell', blurb: 'Shows only you whether the next shell is live or blank.' },
  timetable: { name: 'Timetable', cost: 1, short: 'See one later shell', blurb: 'Shows only you one shell further down the load. Your odds for the shells before it change too.' },
  brake: { name: 'Brake Cord', cost: 1, short: 'Skip a shell, see the next', blurb: 'Throws out the next shell for all to see. Then only you see the one after it.' },
  thermos: { name: 'Thermos', cost: 2, short: '+1 life', blurb: 'Restores 1 life. In co-op it may go to your living partner.' },
  coal: { name: 'Hot Coal', cost: 1, short: 'Next shell: 2 lives', blurb: 'If the next shell is live, it takes 2 lives instead of 1. Nothing else makes a shot hit harder.' },
  points: { name: 'Points Lever', cost: 1, short: 'Swap in the last shell', blurb: 'The next shell changes places with the last one, and only you see what came up.' },
  badge: { name: 'Brass Badge', cost: 2, short: 'Block 1 damage', blurb: 'The next live shell that hits you takes 1 life less.' },
  whistle: { name: 'Whistle', cost: 1, short: 'A rival gets no items', blurb: 'One opponent cannot buy or use items on their next turn.' },
};

export function itemTable(engineItems) {
  const table = structuredClone(BASE);
  for (const [key, value] of Object.entries(engineItems ?? {})) {
    const id = value?.id ?? key;
    table[id] = { short: '', ...table[id], ...value, ...(BASE[id] ? { blurb: BASE[id].blurb } : {}) };
    table[id].blurb ||= value?.effect ?? '';
  }
  return table;
}
