// Shape, size and rate checks for everything a client can send. Nothing here touches the game.

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
export const MAX_PAYLOAD = 1024;

const SEAT_IDS = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'con']);
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isSlot = (v) => Number.isInteger(v) && v >= 0 && v < 4;
const only = (obj, keys) => Object.keys(obj).every((k) => keys.includes(k));

// Names are shown to strangers. Letters are folded first, so 5h1t and ｓｈｉｔ are the same word.
const FOLD = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', '@': 'a', $: 's', '!': 'i', '|': 'i' };
const RUDE_ANYWHERE = /n+i+g+(?:g+|u+)(?:e+r+|a+)|f+a+g+g+o+t|f+u+c+k|c+u+n+t+(?!h)|p+e+d+o+p+h|h+i+t+l+e+r|m+a+d+a+r+c+h+o+d|b+h+e+n+c+h+o+d|c+h+u+t+i+y+a|b+i+t+c+h/;
const RUDE_ALONE = /\b(?:s+h+i+t+(?:s|ty|head)?|fag+s?|rape(?:r|d|s)?|rapist|nazis?|kikes?|spics?|chinks?|trann(?:y|ies)|retard(?:s|ed)?|sluts?|cocks?|dick ?heads?|whores?|puss(?:y|ies)|penis|vagina|porn|kkk|assholes?|gaandu?|bhosdi\w*)\b/;
export function isRude(name) {
  const plain = name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[0134578@$!|]/g, (c) => FOLD[c] ?? c);
  return RUDE_ALONE.test(plain.replace(/[^a-z]+/g, ' ')) || RUDE_ANYWHERE.test(plain.replace(/[^a-z]+/g, ''));
}

// Some emoji are several joined by an invisible character: a family, the pirate flag. Between two pictures the
// joiner stays, and so do the flags of England, Scotland and Wales. Everywhere else what cannot be seen goes.
const UNSEEN = /((?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D(?=\p{Extended_Pictographic})|(?<=\u{1F3F4})\u{E0067}\u{E0062}(?:\u{E0065}\u{E006E}\u{E0067}|\u{E0073}\u{E0063}\u{E0074}|\u{E0077}\u{E006C}\u{E0073})\u{E007F})|\p{C}/gu;
const seen = (text) => text.replace(UNSEEN, (_, kept) => kept ?? '');
/** The first `n` characters, without half an emoji left hanging. */
const clip = (text, n) => [...text].slice(0, n).join('').replace(/[\u200D\u{E0020}-\u{E007E}]+$/u, '').trim();

export function sanitiseName(raw) {
  const text = typeof raw === 'string' ? raw : '';
  // control, format (bidi overrides), unassigned, markup brackets
  const name = clip(seen(text.slice(0, 200).replace(/\s+/gu, ' ')).replace(/[<>]/g, '').trim(), 16);
  return name && !isRude(name) ? name : 'Passenger';
}

// ---- chat. Shown as plain text only; what people write to strangers is tidied, never refused.
export const MAX_CHAT = 160;
const EDGES = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;
// "ok.in we go" is only a missing space: the endings that are also words need a path after them
const LINK = /(?:https?:\/\/|www\.)\S+|(?<![\w@.-])[\w-]+(?:\.[\w-]+)*\.(?:(?:com|net|org|io|gg|xyz|ru|app|dev)(?![\w-])(?:\/\S*)?|[a-z]{2,8}\/\S+)/giu;
const stars = (text) => '*'.repeat(Math.min(8, [...text].length));
// Word by word: run together, "a bit chilly" would hold a word it does not. Spelt-out words are read as one.
const maskRude = (text) => text
  .replace(/(?<!\S)(?:\S\s){2,}\S(?!\S)/gu, (run) => (isRude(run.replace(/\s/g, '')) ? stars(run) : run))
  .replace(/\S+/gu, (word) => (isRude(word) || isRude(word.replace(EDGES, '')) ? stars(word) : word));
/** One line of chat, or '' if nothing is left of it. Links are taken out where strangers may be reading. */
export function sanitiseChat(raw, strangers = false) {
  const line = seen(String(raw ?? '').slice(0, 640).replace(/\s+/gu, ' ')).replace(/(\p{M}{3})\p{M}+/gu, '$1').trim();
  const text = clip(line, MAX_CHAT);
  return maskRude(strangers ? text.replace(LINK, '[link]') : text);
}

// Returns a fresh object holding only known fields, or null.
function cleanAction(a) {
  if (!isObject(a)) return null;
  const { type, target, slot, index, to } = a;
  switch (type) {
    case 'shoot':
      return only(a, ['type', 'target']) && SEAT_IDS.has(target) ? { type, target } : null;
    case 'buy':
      return only(a, ['type', 'slot']) && isSlot(slot) ? { type, slot } : null;
    case 'use':
      if (!only(a, ['type', 'index', 'target']) || !isSlot(index)) return null;
      if (target === undefined) return { type, index };
      return SEAT_IDS.has(target) ? { type, index, target } : null;
    case 'give':
      return only(a, ['type', 'index', 'to']) && isSlot(index) && SEAT_IDS.has(to) ? { type, index, to } : null;
    default:
      return null;
  }
}

const isName = (v) => v === undefined || typeof v === 'string';
const isFlag = (v) => v === undefined || typeof v === 'boolean';
const isMode = (v) => ['duel', 'coop', 'last'].includes(v);
const isCode = (v) => typeof v === 'string' && /^[A-Za-z]{4}$/.test(v);

const PARSERS = {
  create: (m) => only(m, ['t', 'mode', 'name', 'public']) && isMode(m.mode) && isName(m.name) && isFlag(m.public)
    && { t: 'create', mode: m.mode, name: sanitiseName(m.name), public: m.public === true },
  rooms: (m) => only(m, ['t', 'mode']) && isMode(m.mode) && { t: 'rooms', mode: m.mode },
  fill: (m) => only(m, ['t', 'ai']) && Number.isInteger(m.ai) && m.ai >= 0 && m.ai < 8 && { t: 'fill', ai: m.ai },
  lives: (m) => only(m, ['t', 'lives']) && Number.isInteger(m.lives) && m.lives >= 1 && m.lives <= 8 && { t: 'lives', lives: m.lives },
  kick: (m) => only(m, ['t', 'seat']) && SEAT_IDS.has(m.seat) && { t: 'kick', seat: m.seat },
  listing: (m) => only(m, ['t', 'public']) && typeof m.public === 'boolean' && { t: 'listing', public: m.public },
  join: (m) => only(m, ['t', 'code', 'name']) && isCode(m.code) && isName(m.name)
    && { t: 'join', code: m.code.toUpperCase(), name: sanitiseName(m.name) },
  rejoin: (m) => only(m, ['t', 'code', 'token']) && isCode(m.code)
    && typeof m.token === 'string' && /^[A-Za-z0-9_-]{32}$/.test(m.token)
    && { t: 'rejoin', code: m.code.toUpperCase(), token: m.token },
  act: (m) => {
    const action = only(m, ['t', 'action']) && cleanAction(m.action);
    return action && { t: 'act', action };
  },
  emote: (m) => only(m, ['t', 'id'])
    && ((Number.isInteger(m.id) && m.id >= 0 && m.id < 32) || (typeof m.id === 'string' && /^[a-z0-9_-]{1,24}$/i.test(m.id)))
    && { t: 'emote', id: m.id },
  point: (m) => only(m, ['t', 'seat']) && (m.seat === null || SEAT_IDS.has(m.seat)) && { t: 'point', seat: m.seat },
  chat: (m) => only(m, ['t', 'text']) && typeof m.text === 'string' && { t: 'chat', text: m.text },
  skip: (m) => only(m, ['t']) && { t: 'skip' },
  begin: (m) => only(m, ['t']) && { t: 'begin' },
  rematch: (m) => only(m, ['t']) && { t: 'rematch' },
  next: (m) => only(m, ['t']) && { t: 'next' },
  retry: (m) => only(m, ['t']) && { t: 'retry' },
  leave: (m) => only(m, ['t']) && { t: 'leave' },
  ping: (m) => only(m, ['t']) && { t: 'ping' },
};

/** Parse one text frame. Returns a clean message or null. */
export function parseMessage(text) {
  let m;
  try {
    m = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(m) || typeof m.t !== 'string' || !Object.hasOwn(PARSERS, m.t)) return null;
  return PARSERS[m.t](m) || null;
}

/** Token bucket: `take()` is false once the burst is spent and refill has not caught up. */
export function bucket(burst, perSecond, now = Date.now) {
  let tokens = burst;
  let last = now();
  const refill = () => {
    const t = now();
    tokens = Math.min(burst, tokens + ((t - last) / 1000) * perSecond);
    last = t;
  };
  return {
    take() {
      refill();
      if (tokens < 1) return false;
      tokens -= 1;
      return true;
    },
    peek() {
      refill();
      return tokens >= 1;
    },
    full() {
      refill();
      return tokens >= burst;
    },
  };
}
