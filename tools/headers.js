// Writes the response headers for the Cloudflare copy of the game: node tools/headers.js <page> <folder> <out>
// An inline script in the page, if there is one, is allowed by its hash, so the policy is made fresh for every build.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const [page, folder, out] = process.argv.slice(2);
const hashes = [...readFileSync(page, 'utf8').matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)]
  .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);

const policy = [
  "default-src 'self'",
  `script-src ${["'self'", ...hashes].join(' ')} https://static.cloudflareinsights.com`,
  "script-src-attr 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", // textures inside the models arrive as blobs
  "font-src 'self' data:",
  "connect-src 'self' wss://games.r34p3r-dhan.in data: blob: https://cloudflareinsights.com",
  'worker-src blob: data:',
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

writeFileSync(out, `${folder}*
  Content-Security-Policy: ${policy}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()
  Strict-Transport-Security: max-age=31536000
${folder}assets/*
  Cache-Control: public, max-age=31536000, immutable
`);
console.log(`headers for ${folder}: ${hashes.length} script hash(es)`);
