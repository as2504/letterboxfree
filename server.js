// Local dev server. In production the same files run on Vercel: public/ as static, api/ as functions.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import feed from './api/feed.js';
import films from './api/films.js';
import library from './api/library.js';
import refresh from './api/refresh.js';

try { process.loadEnvFile('.env'); } catch { /* .env is optional */ }

const root = fileURLToPath(new URL('./public', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json; charset=utf-8',
};
const api = { '/api/feed': feed, '/api/films': films, '/api/library': library, '/api/refresh': refresh };

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  try {
    if (api[pathname]) {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 4.5e6) { res.writeHead(413).end(); return; }
      }
      try { req.body = body ? JSON.parse(body) : undefined; } catch { res.writeHead(400).end(); return; }
      return await api[pathname](req, res);
    }
    const file = normalize(join(root, pathname === '/' ? 'index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(data);
  } catch (e) {
    if (res.headersSent) return res.end();
    res.writeHead(['ENOENT', 'EISDIR'].includes(e.code) ? 404 : 500).end('Not found');
  }
}).listen(Number(process.env.PORT) || 3000, '127.0.0.1', function () {
  console.log(`http://localhost:${this.address().port}`);
});
