// What can be said with one tap. The id is what travels; an id this version does not know is ignored.
export const EMOTES = [['nice', 'Nice shot', 'Z'], ['careful', 'Careful!', 'X'], ['trust', 'Trust me', 'C'], ['luck', 'Good luck', 'V']];

/** The row under your thumb: [id, emoji, what it is called]. */
export const FACES = [
  ['lol', '😂', 'Laughing'], ['scream', '😱', 'Screaming'], ['dead', '💀', 'Dead'], ['fire', '🔥', 'Fire'],
  ['cry', '😭', 'Crying'], ['clap', '👏', 'Clapping'], ['clown', '🤡', 'Clown'], ['love', '❤️', 'Heart'],
];
/** Offered while the gun is on you. */
export const PLEAS = [['scream', '😱', 'Screaming'], ['pray', '🙏', 'Please, no'], ['cool', '😎', 'Not scared'], ['clown', '🤡', 'Clown']];
/** What an AI passenger shows when the gun is on them. */
export const DREAD = [['scream', '😱', 'Screaming'], ['pray', '🙏', 'Please, no'], ['sweat', '😰', 'Sweating'], ['eyes', '👀', 'Staring'], ['cry', '😭', 'Crying']];

const known = new Map([...FACES, ...PLEAS, ...DREAD].map(([id, face, name]) => [id, { face, name }]));
for (const [id, text] of EMOTES) known.set(id, { text });
/** { face, name } for an emoji, { text } for words, or undefined. */
export const emoteOf = (id) => known.get(id);

/** For writing: a keyboard without emoji has these beside the line. */
export const PICKER = [...'😂🤣😅😎😏🤔😱😰😭😡🤯🥶💀👻🤡👀🙏👏👍👎💪🤝🔥💥🎯🎲🍀🏆💸🫡🚂'].concat('❤️');
