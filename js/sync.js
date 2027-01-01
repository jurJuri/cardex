// Backup to a secret GitHub Gist. Reads, merges, then writes, so two devices never erase each other.
import { exportData, mergeData, onChange, validBackup } from './store.js';

const FILE = 'cardex-collection.json', API = 'https://api.github.com';
let cfg = JSON.parse(localStorage.getItem('gist') || 'null');
let busy = null, again = false, error = '', timer, dirty = localStorage.getItem('gistDirty') === '1';
const subs = new Set();
export const onStatus = f => subs.add(f);
const tell = () => subs.forEach(f => f());
const keep = () => localStorage.setItem('gist', JSON.stringify(cfg));
export const status = () => ({ on: !!cfg, at: cfg?.at, busy: !!busy, error });

class HttpError extends Error { constructor(s) { super(`GitHub ${s}`); this.status = s; } }
async function api(path, opt = {}, token = cfg.token) {
  const r = await fetch(API + path, { ...opt, cache: 'no-store', headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, ...(opt.body && { 'content-type': 'application/json' }) } });
  if (!r.ok) throw new HttpError(r.status);
  return r.json();
}
const files = () => JSON.stringify({ description: 'Cardex collection backup', files: { [FILE]: { content: JSON.stringify(exportData()) } } });

/** Returns an error message, or nothing when it worked. */
export async function connect(token) {
  try {
    let found = null;
    for (let p = 1; p < 11 && !found; p++) {
      const l = await api(`/gists?per_page=100&page=${p}`, {}, token);
      found = l.find(g => g.files[FILE]);
      if (l.length < 100) break;
    }
    found ??= await api('/gists', { method: 'POST', body: JSON.stringify({ ...JSON.parse(files()), public: false }) }, token);
    cfg = { token, id: found.id, at: 0 }; keep(); dirty = true;
    await now(true);
    if (error) { const e = error; disconnect(); return e; }
  } catch (e) { return say(e); }
}
export function disconnect() { cfg = null; error = ''; localStorage.removeItem('gist'); clearTimeout(timer); tell(); }

const say = e => (e.status === 401 ? 'GitHub did not accept the token. It may be mistyped or expired.' : e.status === 403 ? 'This token is not allowed to use gists.' : e.status === 404 ? 'The backup gist was not found, or the token cannot use gists.' : e.status ? `GitHub had a problem (${e.status}). Try again later.` : e.message === 'bad' ? 'The backup on GitHub is damaged, so it was left untouched.' : 'No connection. Changes will be saved when you are online.');

async function run() {
  const g = await api(`/gists/${cfg.id}`), f = g.files[FILE];
  let there = true;
  if (f) {
    const text = f.truncated ? await (await fetch(f.raw_url, { cache: 'no-store' })).text() : f.content;
    let d; try { d = JSON.parse(text); } catch { throw new Error('bad'); }
    if (!validBackup(d)) throw new Error('bad');
    there = mergeData(d).changedThere;
  }
  if (there) await api(`/gists/${cfg.id}`, { method: 'PATCH', body: files() });
}
export function now(force) {
  clearTimeout(timer);
  if (!cfg) return;
  if (busy) { again = true; return busy; }
  if (!force && !dirty && Date.now() - cfg.at < 60000) return;
  dirty = false;
  busy = run().then(() => { error = ''; if (cfg) { cfg.at = Date.now(); keep(); } }).catch(e => { error = say(e); dirty = true; }).finally(() => {
    busy = null; localStorage.setItem('gistDirty', dirty ? '1' : '0'); tell();
    if (again) { again = false; dirty = true; now(); }
  });
  tell();
  return busy;
}
onChange(from => { if (from === 'local' && cfg) { dirty = true; localStorage.setItem('gistDirty', '1'); clearTimeout(timer); timer = setTimeout(now, 4000); } });
addEventListener('online', () => now());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { if (dirty) now(); } else now(); });
