// The user's own data. Everything is a small record with a timestamp, so two devices can be
// merged by keeping the newest version of each record. Deleting leaves a marker (x: 1).
//   c:<uid>   an owned card   { id, lang, fin, cond, qty, paid, at }
//   k:<uid>   a collection    { n, at, items: ["<cardKey>|<lang>", ...] }
//   f:<ref>   a favourite     { at }
//   h:<day>   daily value     { v, n }
import { cardByKey, finIndex, price } from './data.js';

const DB = 'cardex', STORE = 'kv';
let recs = {};
const listeners = new Set();
let derived = null;

const idb = () => new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
let conn;
async function tx(mode, fn) {
  conn ??= await idb();
  return new Promise((ok, no) => {
    const t = conn.transaction(STORE, mode), q = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(q.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
  });
}

export async function loadStore() {
  recs = (await tx('readonly', s => s.get('recs'))) ?? {};
  navigator.storage?.persist?.();
}

let saving = Promise.resolve();
function commit(origin = 'local') {
  derived = null;
  const snap = { ...recs };
  saving = saving.then(() => tx('readwrite', s => s.put(snap, 'recs'))).catch(e => {
    console.error(e);
    dispatchEvent(new CustomEvent('storefail'));
  });
  for (const f of listeners) f(origin);
  return saving;
}
export const onChange = f => { listeners.add(f); return () => listeners.delete(f); };

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// Never earlier than the version being replaced, even if this device's clock is behind.
const stamp = k => Math.max(Date.now(), (recs[k]?.u ?? 0) + 1);
const put = (k, v) => { recs[k] = { ...v, u: stamp(k) }; };
const kill = k => { if (recs[k]) recs[k] = { x: 1, u: stamp(k) }; };

// --- Derived views -------------------------------------------------------------------------------
function all() {
  if (derived) return derived;
  const owned = [], cols = [], favs = [], hist = [];
  for (const [k, r] of Object.entries(recs)) {
    if (r.x) continue;
    const id = k.slice(2);
    if (k[0] === 'c') owned.push({ uid: id, ...r, i: cardByKey(r.id) });
    else if (k[0] === 'k') cols.push({ id, ...r });
    else if (k[0] === 'f') favs.push({ ref: id, ...r });
    else if (k[0] === 'h') hist.push({ day: id, ...r });
  }
  const groups = new Map(), counts = new Map();
  for (const o of owned) {
    const ref = `${o.id}|${o.lang}`;
    if (!groups.has(ref)) groups.set(ref, { ref, id: o.id, i: o.i, lang: o.lang, qty: 0, at: 0, value: 0, copies: [] });
    const g = groups.get(ref);
    g.copies.push(o); g.qty += o.qty; g.at = Math.max(g.at, o.at); g.value += valueOf(o);
    counts.set(o.id, (counts.get(o.id) ?? 0) + o.qty);
  }
  hist.sort((a, b) => a.day.localeCompare(b.day));
  return (derived = { owned, cols, favs, hist, groups, counts });
}
export const valueOf = o => (o.i < 0 ? 0 : price(o.i, finIndex(o.i, o.fin)).now * o.qty);
export const owned = () => all().owned;
export const groups = () => [...all().groups.values()];
export const group = ref => all().groups.get(ref);
export const ownedCount = key => all().counts.get(key) ?? 0;
export const ownsRef = ref => all().groups.has(ref);
export const collections = () => all().cols;
export const collection = id => all().cols.find(c => c.id === id);
export const favorites = () => all().favs;
export const isFav = ref => { const r = recs[`f:${ref}`]; return !!r && !r.x; };
export const history = () => all().hist;

export function totals() {
  let now = 0, change = 0, qty = 0, paid = 0, paidNow = 0;
  for (const o of owned()) {
    qty += o.qty;
    if (o.i < 0) continue;
    const p = price(o.i, finIndex(o.i, o.fin));
    now += p.now * o.qty;
    if (p.now && p.avg30) change += (p.now - p.avg30) * o.qty;
    if (o.paid != null) { paid += o.paid * o.qty; paidNow += p.now * o.qty; }
  }
  return { now, change, qty, paid, paidNow, hasPaid: owned().some(o => o.paid != null) };
}

// --- Changes -------------------------------------------------------------------------------------
export function addCard({ id, lang, fin, cond = 'NM', qty = 1, paid = null }, collectionId) {
  // Identical copies are counted together instead of filling the list with duplicates.
  const same = owned().find(o => o.id === id && o.lang === lang && o.fin === fin && o.cond === cond && (o.paid ?? null) === paid);
  let key;
  if (same) { key = same.uid; const { uid: _, i: __, ...r } = same; put(`c:${key}`, { ...r, qty: r.qty + qty, at: Date.now() }); }
  else { key = uid(); put(`c:${key}`, { id, lang, fin, cond, qty, paid, at: Date.now() }); }
  if (collectionId) toCollection(collectionId, `${id}|${lang}`, true);
  snapshot(); commit();
  return key;
}
export function editCard(id, patch) { put(`c:${id}`, { ...recs[`c:${id}`], ...patch }); snapshot(); commit(); }
export function removeCard(id) { kill(`c:${id}`); snapshot(); commit(); }
/** Undo for a quick add: takes back qty copies. */
export function takeBack(id, qty) {
  const r = recs[`c:${id}`];
  if (!r || r.x) return;
  if (r.qty > qty) put(`c:${id}`, { ...r, qty: r.qty - qty }); else kill(`c:${id}`);
  snapshot(); commit();
}

export function toggleFav(ref) { const k = `f:${ref}`; if (isFav(ref)) kill(k); else put(k, { at: Date.now() }); commit(); return isFav(ref); }

export function newCollection(n) { const id = uid(); put(`k:${id}`, { n, at: Date.now(), items: [] }); commit(); return id; }
export function renameCollection(id, n) { put(`k:${id}`, { ...recs[`k:${id}`], n }); commit(); }
export function deleteCollection(id) { kill(`k:${id}`); commit(); }
function toCollection(id, ref, on) {
  const c = recs[`k:${id}`];
  if (!c || c.x) return;
  const items = c.items.filter(r => r !== ref);
  if (on) items.push(ref);
  put(`k:${id}`, { ...c, items, at: Date.now() });
}
export function setInCollection(id, refs, on) { for (const r of [].concat(refs)) if (!on || !recs[`k:${id}`].items.includes(r)) toCollection(id, r, on); commit(); }
export function orderCollection(id, items) { put(`k:${id}`, { ...recs[`k:${id}`], items }); commit(); }

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Remembers today's total so the value chart can grow over time. */
export function snapshot() {
  derived = null;
  const t = totals(), k = `h:${today()}`;
  if (!t.qty && !recs[k]) return false;
  if (recs[k]?.v === t.now && recs[k]?.n === t.qty) return false;
  put(k, { v: t.now, n: t.qty });
  derived = null;
  return true;
}
export function dailySnapshot() { if (snapshot()) commit(); }

// --- Backup --------------------------------------------------------------------------------------
export const exportData = () => ({ app: 'cardex', format: 1, saved: new Date().toISOString(), recs });
export function validBackup(d) {
  return d?.app === 'cardex' && d.recs && typeof d.recs === 'object' && Object.entries(d.recs).every(([k, r]) =>
    /^[ckfh]:/.test(k) && r && typeof r.u === 'number' && (r.x || k[0] !== 'c' || (typeof r.id === 'string' && r.qty > 0)) && (r.x || k[0] !== 'k' || Array.isArray(r.items)));
}
/** Newest version of each record wins. Returns whether either side was missing something. */
export function mergeData(d) {
  let mine = false, theirs = false;
  const other = d.recs;
  for (const [k, r] of Object.entries(other)) {
    const m = recs[k];
    if (!m || r.u > m.u) { recs[k] = r; mine = true; } else if (m.u > r.u) theirs = true;
  }
  for (const k in recs) if (!(k in other)) { theirs = true; break; }
  if (mine) commit('sync');
  return { changedHere: mine, changedThere: theirs };
}
export function wipe() { for (const k in recs) kill(k); return commit(); }
