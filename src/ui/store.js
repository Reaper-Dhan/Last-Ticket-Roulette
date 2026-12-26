import { recordOf } from './record.js';

const KEY = 'last-ticket:v1';
const OLD_KEY = 'hollow-six:v1'; // from before the game got its present name: records and settings are carried over

export const DEFAULTS = {
  master: 0.8, music: 0.6, sfx: 0.8, mute: false,
  quality: 'high', reducedMotion: null, captions: true, assist: true, confirm3d: true, blood: true, chat: true, heart: true,
  noticed: false, guided: false, name: '', best: 0, rivals: 3, look: 'random',
  prologue: false, chapters: 0, endRed: false, endDoor: false,
  run: 0, // the part the solo story goes on from
};

export function load() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD_KEY) || '{}');
  } catch { /* no storage, or nonsense in it */ }
  return { ...DEFAULTS, ...saved, record: recordOf(saved?.record) };
}

export function save(settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* private mode: keep playing */ }
}

export function prefersReducedMotion() {
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}
