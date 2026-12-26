// The gunshots: a recorded Winchester Model 12, mastered by tools/audio/shots.py.
// Until the files arrive, or if they never do, a synthesised shot stands in so a trigger is never silent.
import ShotWorker from './shot.worker.js?worker&inline';
import { renderShot } from './shot.js';

const RATE = 48000, FILES = ['shot1', 'shot2', 'shot3'];
const raw = {}; // name -> encoded file
let spare = null; // the stand-in, as samples
let asked = false;

function standIn() {
  try {
    const worker = new ShotWorker();
    worker.onmessage = ({ data }) => { spare = data; worker.terminate(); };
    worker.onerror = () => worker.terminate(); // it is then made on demand
    worker.postMessage({ rate: RATE, seed: 1 });
  } catch (err) {
    console.warn('shots', err);
  }
}

async function get(name) {
  const res = await fetch(`audio/${name}.flac`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  raw[name] = await res.arrayBuffer();
}

let arriving = null;
export function prepareShots() {
  if (asked) return;
  asked = true;
  standIn();
  arriving = Promise.allSettled([...FILES, 'pump'].map(get));
}

/** Fills `into` = { shots, pump } for a context, as the files come in. */
export async function decodeShots(ctx, into) {
  const files = await arriving;
  files?.forEach((f) => { if (f.status === 'rejected') console.warn('sound', f.reason); });
  // decoding takes the bytes away, so hand over a copy
  const open = (name) => (raw[name] ? ctx.decodeAudioData(raw[name].slice(0)).catch((err) => { console.warn('sound', name, err); return null; }) : null);
  const [pump, ...shots] = await Promise.all(['pump', ...FILES].map(open));
  const good = shots.filter(Boolean);
  if (good.length) into.shots = good;
  if (pump) into.pump = pump;
}

/** One synthesised shot, for a trigger pulled before the recordings are in. */
export function spareShot(ctx) {
  spare ??= renderShot(RATE, 1);
  const buf = ctx.createBuffer(2, spare[0].length, RATE);
  spare.forEach((d, c) => buf.getChannelData(c).set(d));
  return buf;
}
