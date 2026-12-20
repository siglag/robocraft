// Serves the production build (dist/client) for the public address: files as they are, and the
// app shell for every page route. Hashed assets are cached for good; the shell never is.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/client/', import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};

const fileAt = (path) => {
  try {
    return statSync(path).isFile() ? path : null;
  } catch {
    return null;
  }
};

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  const safe = normalize(join(root, path));
  const file = (safe.startsWith(root) && fileAt(safe)) || join(root, '_shell.html');
  const shell = file.endsWith('_shell.html');
  res.writeHead(200, {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream',
    'Cache-Control': path.startsWith('/assets/')
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
    ...(shell ? { 'Cloudflare-CDN-Cache-Control': 'no-store' } : {}),
  });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`web on :${port}`));
