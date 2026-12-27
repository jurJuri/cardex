// Offline support. App files: newest when online, saved copy otherwise. Big versioned files and
// pictures: saved copy first.
const APP = 'app-1', BIG = 'big-1', PICS = 'pics-1', MAX_PICS = 2500;
const SHELL = ['./', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', ...['app', 'data', 'store', 'sync', 'views', 'ui', 'scan', 'scan-worker'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => ![APP, BIG, PICS].includes(n)).map(n => caches.delete(n)))).then(() => self.clients.claim())));

async function newest(req, key) {
  const c = await caches.open(APP), net = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()); return r; });
  net.catch(() => {});
  const old = await c.match(key);
  if (!old) return net;
  return Promise.race([net, new Promise(r => setTimeout(r, 3000, old))]).catch(() => old);
}
async function big(req) {
  const c = await caches.open(BIG), hit = await c.match(req);
  if (hit) return hit;
  const r = await fetch(req);
  if (r.ok) {
    const p = new URL(req.url).pathname, copy = r.clone();
    // Keep only the latest version of each file.
    for (const k of await c.keys()) if (new URL(k.url).pathname === p) await c.delete(k);
    c.put(req, copy).catch(() => {});
  }
  return r;
}
let n = 0;
async function picture(req) {
  const c = await caches.open(PICS), hit = await c.match(req.url);
  if (hit) return hit;
  const r = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
  if (r.ok) { c.put(req.url, r.clone()).catch(() => {}); if (++n % 100 === 0) c.keys().then(k => k.slice(0, Math.max(0, k.length - MAX_PICS)).forEach(x => c.delete(x))); }
  return r;
}
self.addEventListener('fetch', e => {
  const { request: q } = e, u = new URL(q.url);
  if (q.method !== 'GET') return;
  if (u.origin === location.origin) {
    if (u.pathname.endsWith('/data/version.json')) return;
    if (/\/(data|model|vendor)\//.test(u.pathname)) return e.respondWith(big(q));
    if (q.mode === 'navigate') return e.respondWith(newest(q, './'));
    return e.respondWith(newest(q, q));
  }
  if (q.destination === 'image' && (u.hostname === 'assets.tcgdex.net' || u.hostname === 'raw.githubusercontent.com')) e.respondWith(picture(q));
});
