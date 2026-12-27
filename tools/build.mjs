// Turns the synced state into the compact files the app loads:
//   data/catalog.json  sets and cards       data/prices.json  prices in euro cents
// Usage: node build.mjs <stateDir> <siteDir>
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readState } from './lib.mjs';

const [, , dir, site] = process.argv;
const S = n => readState(dir, n);
const [en, it, ja, tcgEn, tcgJa, cm, species] = await Promise.all(
  ['tcgdex-en', 'tcgdex-it', 'tcgdex-ja', 'tcg-en', 'tcg-ja', 'cardmarket', 'species'].map(S));

const num = s => String(s).split('/')[0].trim().replace(/^([A-Za-z-]*)0+(?=\d)/, '$1').toLowerCase();
const table = () => { const l = [], m = new Map(); return { l, of: v => { if (!m.has(v)) { m.set(v, l.length); l.push(v); } return m.get(v); } }; };
const title = s => s.replace(/\b[a-z]/g, m => m.toUpperCase());
const rar = table(), ill = table(), fin = table();
rar.of(''); ill.of('');

// --- Pokémon species from an English card name -------------------------------------------------
const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f’'.:]/g, '').replace(/♀/g, ' f').replace(/♂/g, ' m').replace(/[^a-z0-9]+/g, ' ').trim();
const bySpecies = new Map(species.map(s => [plain(s[2]), s[0]]));
bySpecies.set('nidoran f', 29); bySpecies.set('nidoran m', 32); bySpecies.set('nidoran', 29);
const dexOf = name => name.split(/&|\band\b/).flatMap(part => {
  const w = plain(part.replace(/\([^)]*\)/g, '')).split(' ');
  for (let n = Math.min(3, w.length); n; n--) for (let i = 0; i + n <= w.length; i++) {
    const d = bySpecies.get(w.slice(i, i + n).join(' '));
    if (d) return [d];
  }
  return [];
});

// --- Prices -------------------------------------------------------------------------------------
const cents = v => Math.round((v || 0) * 100);
const tcgPrice = new Map();
for (const g of [...tcgEn, ...tcgJa]) for (const [pid, sub, market, low] of g.prices) {
  if (!tcgPrice.has(pid)) tcgPrice.set(pid, {});
  tcgPrice.get(pid)[sub] = [market, low];
}
const usd = cm.usd;
const SUBS = { normal: ['Normal', 'Unlimited', '1st Edition', 'Holofoil', 'Unlimited Holofoil', '1st Edition Holofoil'], holo: ['Holofoil', 'Unlimited Holofoil', '1st Edition Holofoil', 'Normal'], reverse: ['Reverse Holofoil', 'Holofoil', 'Normal'] };
function price(cmId, mode, pid, type) {
  const c = cm.m[cmId];
  if (c) {
    const a = c.slice(0, 3), b = c.slice(3);
    const x = mode === 'foil' ? b : a[0] ? a : b;
    if (x[0]) return [cents(x[0]), cents(x[1]), cents(x[2]), 0];
  }
  const t = tcgPrice.get(pid);
  if (t) for (const s of SUBS[type] ?? SUBS.normal) if (t[s]?.[0]) return [cents(t[s][0] * usd), 0, cents(t[s][1] * usd), 1];
  return [0, 0, 0, 0];
}

const TYPE = { normal: 'Normal', holo: 'Holo', reverse: 'Reverse holo' };
const nice = s => s.replace(/[-_]/g, ' ').replace(/\b\w/g, m => m.toUpperCase()).replace('1st Edition', '1st Edition').replace('Pokeball', 'Poké Ball').replace('Masterball', 'Master Ball');
/** One entry per finish that really has its own price: [label, cmId, mode, tcgplayerId, type] */
function finishes(c) {
  const vs = c.v.filter(v => !v.z);
  const list = (vs.length ? vs : c.v.length ? c.v : [{ t: 'normal' }]).map(v => ({ ...v, extra: [v.f, ...(v.s ?? []), v.u === 'unlimited' ? null : v.u].filter(Boolean) }));
  const out = [], seen = new Set();
  const baseCm = list.find(v => !v.extra.length && v.c)?.c ?? c.c ?? list.find(v => v.c)?.c;
  const mainType = list.find(v => !v.extra.length && v.t !== 'reverse')?.t;
  for (const v of list.sort((a, b) => a.extra.length - b.extra.length || (a.t === 'reverse') - (b.t === 'reverse'))) {
    const label = v.extra.length ? `${v.t === 'reverse' ? 'Reverse · ' : ''}${v.extra.map(nice).join(' · ')}` : TYPE[v.t] ?? nice(v.t);
    if (seen.has(label)) continue;
    if (v.extra.length && !(v.c && v.c !== baseCm)) continue; // same product, no price of its own
    seen.add(label);
    const id = v.c ?? (v.extra.length ? 0 : baseCm);
    out.push([label, id, v.t === 'reverse' && !v.extra.length && mainType ? 'foil' : 'plain', v.p ?? c.p ?? 0, v.t]);
  }
  return out.length ? out : [['Normal', baseCm, 'plain', c.p ?? 0, 'normal']];
}

const sets = [], cards = [], prices = [];
function add(row, fs) {
  const f = fs.map(x => fin.of(x[0])), p = fs.map(x => price(x[1], x[2], x[3], x[4]));
  cards.push([...row, f]);
  prices.push(p.flatMap(x => x));
}
const dexField = d => !d?.length ? 0 : d.length === 1 ? d[0] : d;

// --- English / Italian sets ---------------------------------------------------------------------
const itSets = new Map(it.sets.map(s => [s.id, { n: s.n, c: new Map(s.cards.map(c => [c[0], c])) }]));
const EXTRA = { bwp: 1407, dpp: 1421, np: 1423, sma: 2594, hgssp: 1453, xyp: 1451, smp: 1861, svp: 22872, mep: 24451, sve: 24382, mee: 24461, '30th-c': 24837, cel25cc: 2931 };
const tcgEnBy = new Map(tcgEn.map(g => [g.id, g]));
for (const s of en.sets.sort((a, b) => (b.d ?? '').localeCompare(a.d ?? ''))) {
  if (!s.cards.length) continue;
  const i = it.sets.length && itSets.get(s.id);
  const g = tcgEnBy.get(EXTRA[s.id]);
  const byNum = g && new Map(g.cards.filter(c => c[2]).map(c => [num(c[2]), c]));
  const si = sets.push({
    id: s.id, r: 'w', n: s.n, a: i && i.n !== s.n ? i.n : 0, d: s.d, s: s.s.name, o: s.o, t: s.cards.length,
    p: `${s.s.id}/${s.id}`, logo: s.logo ? 1 : 0, sym: s.sym?.replace('https://assets.tcgdex.net/', '') ?? 0, ab: s.ab ?? '', it: i ? 1 : 0,
  }) - 1;
  for (const [l, img] of s.cards) {
    const c = en.cards[`${s.id}-${l}`];
    if (!c) continue;
    const ci = i && i.c.get(l);
    const alt = byNum?.get(num(l));
    if (alt && !c.p && !c.v.some(v => v.p)) c.p = alt[0];
    const pid = c.v.find(v => v.p && !v.s && !v.f)?.p ?? c.p ?? c.v.find(v => v.p)?.p ?? 0;
    add([si, l, c.n, ci && ci[2] !== c.n ? ci[2] : 0, rar.of(c.r && c.r !== 'None' ? title(c.r) : ''), dexField(c.d?.length ? c.d : c.k === 'Pokemon' ? dexOf(c.n) : []), (img ? 1 : 0) | (ci?.[1] ? 2 : 0), pid, ill.of(c.a ?? '')], finishes(c));
  }
}

// --- Japanese sets ------------------------------------------------------------------------------
const JA_SETS = { PMCG1: 23721, PMCG2: 23722, PMCG3: 23723, PMCG4: 23724, PMCG5: 23725, PMCG6: 23726, neo1: 23727, neo2: 23728, neo3: 23720, neo4: 23729, VS1: 24180, web1: 24141, E1: 23730, E2: 23731, E3: 23732, E4: 23733, E5: 23734, ADV1: 24129, PCG1: 24117, PCG2: 24114, PCG3: 24135, PCG4: 24103, PCG5: 24101, PCG6: 24085, PCG7: 24084, PCG8: 24099, PCG9: 24090, BW8a: 23904 };
const eras = [['2025-08', 'MEGA'], ['2023-01', 'Scarlet & Violet'], ['2019-11', 'Sword & Shield'], ['2016-12', 'Sun & Moon'], ['2013-11', 'XY'], ['2010-12', 'Black & White'], ['2009-09', 'LEGEND'], ['2008-10', 'Platinum'], ['2006-10', 'Diamond & Pearl'], ['2004-03', 'PCG'], ['2003-01', 'ADV'], ['2001-07', 'Pokémon e / VS'], ['1999-12', 'neo'], ['0', 'Original']];
const key = s => s.toLowerCase().replace(/[^a-z0-9+-]/g, '');
const groupsBy = new Map();
for (const g of tcgJa) for (const k of new Set([key(g.ab), key(g.n.split(':')[0])])) if (k) (groupsBy.get(k) ?? groupsBy.set(k, []).get(k)).push(g);
const dexInfo = new Map(), usedJa = new Set();
const link = (g, c) => { if (!dexInfo.has(g.id)) dexInfo.set(g.id, []); dexInfo.get(g.id).push(c); };
const jaSetName = new Map();
for (const s of ja.sets) {
  if (!s.cards.length) continue;
  const gs = JA_SETS[s.id] ? tcgJa.filter(g => g.id === JA_SETS[s.id]) : groupsBy.get(key(s.id)) ?? groupsBy.get(key(s.id).replace(/p$/, '+')) ?? [];
  for (const g of gs) { jaSetName.set(g.id, s); for (const [l] of s.cards) { const c = ja.cards[`${s.id}-${l}`]; if (c) link(g, c); } }
}
const PATTERN = /\s*\(((?:Mirror (?:Holofoil|Holo|Foil))|(?:[A-Z][\w ]*(?:Pattern|Stamped)))\)/;
const FINISH = { 'Mirror Holofoil': 'Reverse holo', 'Mirror Holo': 'Reverse holo', 'Mirror Foil': 'Reverse holo' };
let linked = 0, total = 0;
for (const g of tcgJa.sort((a, b) => (b.d ?? '').localeCompare(a.d ?? ''))) {
  if (!g.cards.length) continue;
  const promo = !g.ab && g.d > '2026-06' && !jaSetName.has(g.id); // these have no real release date
  if (promo) g.d = '';
  const s = jaSetName.get(g.id), pool = dexInfo.get(g.id) ?? [];
  const byNum = new Map(pool.map(c => [num(c.l), c]));
  const byDex = new Map();
  for (const c of pool) if (c.d?.length === 1) byDex.set(c.d[0], byDex.has(c.d[0]) ? null : c);
  const merged = new Map();
  for (const [pid, name, no, r, img] of g.cards) {
    const pat = name.match(PATTERN)?.[1];
    let n = name.replace(PATTERN, '').replace(/\s*-\s*[\w-]*\d+\/[\w-]+\s*/, ' ').replace(/\s+/g, ' ').trim();
    const k = no ? `${no}|${plain(n)}` : pat ? plain(n) : `#${pid}`;
    if (!merged.has(k)) merged.set(k, { n, no, r, items: [] });
    merged.get(k).items.push([pat ? FINISH[pat] ?? pat.replace(' Pattern', '').replace('Poke Ball', 'Poké Ball') : '', pid, img]);
  }
  const si = sets.push({
    id: `j${g.id}`, r: 'j', n: g.n.replace(/^[\w+:-]+: (?=\S)/, m => /^(SV|SS|SM):/.test(m) || /\d|^[a-z]/.test(m) || g.ab && key(m) === key(g.ab) ? '' : m), a: s?.n ?? 0, d: g.d ?? '', s: promo ? 'Promos and special cards' : eras.find(e => (g.d ?? '9') >= e[0])[1],
    o: s?.o ?? 0, t: merged.size, p: s ? `${s.s.id}/${s.id}` : 0, ab: g.ab || s?.id || '',
  }) - 1;
  for (const m of merged.values()) {
    m.items.sort((a, b) => !!a[0] - !!b[0]);
    const pid = m.items[0][1], dex = dexOf(m.n);
    const printed = m.no && /\d/.test(m.no);
    let c = printed ? byNum.get(num(m.no)) : dex.length === 1 && [...merged.values()].filter(x => dexOf(x.n)[0] === dex[0]).length === 1 ? byDex.get(dex[0]) : null;
    if (c && printed && c.d?.length && dex.length && !c.d.some(d => dex.includes(d))) c = null;
    total++; if (c) linked++;
    const special = c?.v.filter(v => v.f || v.s) ?? [];
    const holoOnly = c?.v.length && c.v.every(v => v.t === 'holo') || !c && !tcgPrice.get(pid)?.Normal && !!tcgPrice.get(pid)?.Holofoil;
    const base = c && (c.v.find(v => v.c && !v.f && !v.s?.length)?.c ?? c.c ?? c.v.find(v => v.c)?.c);
    const fs = m.items.map(([label, id]) => {
      if (!label) return [holoOnly ? 'Holo' : 'Normal', base, 'plain', id, holoOnly ? 'holo' : 'normal'];
      const v = special.find(v => v.c && v.c !== base && label.toLowerCase().replace(/[^a-z]/g, '').replace('pok', 'poke') .startsWith((v.f ?? v.s[0]).replace(/[^a-z]/g, '').slice(0, 6)));
      if (label === 'Reverse holo') return [label, base && c.v.some(v => v.t === 'reverse' && !v.f) ? base : 0, 'foil', id, 'holo'];
      return [label, v?.c ?? 0, 'plain', id, 'holo'];
    });
    add([si, m.no || '', m.n, c?.n ?? 0, rar.of(m.r && m.r !== 'None' ? title(m.r) : c?.r && c.r !== 'None' ? title(c.r) : ''), dexField(c?.d?.length ? c.d : dex), c?.i ? 4 : 0, m.items[0][2] ? pid : 0, ill.of(c?.a ?? '')], fs);
    if (c?.i) cards.at(-1).push(c.l);
  }
}

const body = JSON.stringify({ sets, rar: rar.l, ill: ill.l, fin: fin.l, cards, species: species.map(s => s.slice(1)) });
const v = createHash('sha1').update(body).digest('hex').slice(0, 10);
const out = path.join(site, 'data');
await fs.mkdir(out, { recursive: true });
await fs.writeFile(path.join(out, 'catalog.json'), `{"v":"${v}",${body.slice(1)}`);
await fs.writeFile(path.join(out, 'prices.json'), JSON.stringify({ v, at: cm.at, usd, p: prices }));
// m changes when the recognition models change, so phones fetch the new ones together.
const model = createHash('sha1');
for (const f of ['cards.onnx', 'lang.onnx']) model.update(await fs.readFile(path.join(site, 'model', f)).catch(() => ''));
await fs.writeFile(path.join(out, 'version.json'), JSON.stringify({ v, at: cm.at, m: model.digest('hex').slice(0, 10) }));
const w = cards.filter(c => sets[c[0]].r === 'w').length;
const priced = (r) => { let a = 0, b = 0; cards.forEach((c, i) => { if (sets[c[0]].r === r) { a++; if (prices[i].some((x, j) => j % 4 === 0 && x)) b++; } }); return `${b}/${a}`; };
const img = r => { const l = cards.filter(c => sets[c[0]].r === r); return `${l.filter(c => c[6] || c[7]).length}/${l.length}`; };
console.log({ v, sets: sets.length, western: w, japanese: cards.length - w, linked: `${linked}/${total}`, pricedW: priced('w'), pricedJ: priced('j'), imagesW: img('w'), imagesJ: img('j') });
