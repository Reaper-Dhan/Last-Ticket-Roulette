// Read-only file server for the built game. Never serves anything outside `root`.
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gz': 'application/gzip',
  '.flac': 'audio/flac',
  '.txt': 'text/plain; charset=utf-8',
};

function plain(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end(`${message}\n`);
}

const inside = (root, file) => file.startsWith(root + path.sep);

async function resolveFile(root, url) {
  let pathname;
  try {
    pathname = decodeURIComponent(url.split(/[?#]/, 1)[0]);
  } catch {
    return null;
  }
  if (!pathname.startsWith('/') || pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname.split('/').some((part) => part.startsWith('.'))) return null; // no dotfiles, no ".."
  const base = path.resolve(root);
  const file = path.join(base, pathname.endsWith('/') ? `${pathname}index.html` : pathname);
  if (!inside(base, file)) return null;
  try {
    const real = await realpath(file); // a symlink must not lead out either
    if (!inside(await realpath(base), real)) return null;
    const info = await stat(real);
    return info.isFile() ? { file: real, size: info.size, fixed: pathname.startsWith('/assets/'), tag: `"${info.size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"` } : null;
  } catch {
    return null;
  }
}

export function staticHandler(root) {
  return async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') return plain(res, 405, 'Method not allowed');
      const found = await resolveFile(root, req.url ?? '/');
      if (!found) {
        const built = await resolveFile(root, '/index.html');
        if (!built) return plain(res, 503, 'The game is not built yet: dist/ is missing. Run "npm run build", then reload.');
        return plain(res, 404, 'Not found');
      }
      // the build names these after what is in them, so they never change
      const cache = found.fixed ? 'public, max-age=31536000, immutable' : 'no-cache';
      // an unchanged file is not sent twice
      if (req.headers['if-none-match'] === found.tag) return res.writeHead(304, { ETag: found.tag, 'Cache-Control': cache }).end();
      res.writeHead(200, {
        ETag: found.tag,
        'Content-Type': TYPES[path.extname(found.file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': found.size,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(found.file).on('error', () => res.destroy()).pipe(res);
    } catch {
      if (!res.headersSent) plain(res, 500, 'Server error');
      else res.destroy();
    }
  };
}
