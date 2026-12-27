// Local preview: node serve.mjs [port] [testDir]   (testDir is served under /_test/)
import http from 'node:http'; import fs from 'node:fs/promises'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site');
const T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', wasm: 'application/wasm', webmanifest: 'application/manifest+json' };
http.createServer(async (q, r) => {
  const u = decodeURIComponent(new URL(q.url, 'http://x').pathname), base = u.startsWith('/_test/') && process.argv[3] ? path.resolve(process.argv[3]) : root;
  const f = path.normalize(path.join(base, base === root ? u : u.slice(6)));
  try { if (!f.startsWith(base)) throw 0; const p = f.endsWith(path.sep) ? path.join(f, 'index.html') : f, b = await fs.readFile(p); r.writeHead(200, { 'content-type': T[p.split('.').pop()] ?? 'application/octet-stream', 'cache-control': 'no-cache' }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(process.argv[2] ?? 5177, '127.0.0.1');
