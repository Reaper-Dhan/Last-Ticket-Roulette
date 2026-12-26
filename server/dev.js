// `npm run dev`: the game server and Vite side by side. Extra arguments go to Vite (e.g. --host).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const run = (args) => spawn(process.execPath, args, { stdio: 'inherit', cwd: here('..') });

const children = [
  run(['--watch-path=server', '--watch-path=src/engine.js', '--watch-path=src/ai.js', here('index.js')]),
  run([here('../node_modules/vite/bin/vite.js'), ...process.argv.slice(2)]),
];

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill('SIGTERM');
}
for (const child of children) {
  child.on('exit', (code) => stop(code ?? 0));
  child.on('error', (err) => { console.error(err.message); stop(1); });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
