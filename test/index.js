// `node --test test/` on Node 22+ loads a directory argument as a module, so gather every suite here.
import { readdirSync } from 'node:fs';

for (const file of readdirSync(new URL('.', import.meta.url)).sort()) {
  if (file.endsWith('.test.js')) await import(`./${file}`);
}
