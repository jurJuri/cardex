// Read-only card database: catalogue, prices, pictures and search.
const TD = 'https://assets.tcgdex.net';
const TP = 'https://tcgplayer-cdn.tcgplayer.com/product';

export const db = { sets: [], cards: [], species: [], ready: false, at: null };
let raw, prices;
const byKey = new Map();
export const byDex = new Map();
export const setCards = [];
export const setById = new Map();

const getJSON = async (url, opt) => {
  const r = await fetch(url, opt);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
};

export async function loadData() {
  // version.json is never cached, so the two big files are only downloaded when they changed.
  let q = '';
  try {
    const v = await getJSON('data/version.json', { cache: 'no-store' });
    q = `?v=${v.v}`;
    const p = `?v=${v.v}-${encodeURIComponent(v.at)}`;
    [raw, prices] = await Promise.all([getJSON(`data/catalog.json${q}`), getJSON(`data/prices.json${p}`)]);
    db.model = v.m;
    localStorage.setItem('dataUrls', JSON.stringify([q, p, v.m]));
  } catch (e) {
    const old = JSON.parse(localStorage.getItem('dataUrls') || 'null');
    if (!old) throw e;
    db.model = old[2];
    [raw, prices] = await Promise.all([getJSON(`data/catalog.json${old[0]}`), getJSON(`data/prices.json${old[1]}`)]);
  }
  db.version = raw.v;
  db.sets = raw.sets;
  db.cards = raw.cards;
  db.species = raw.species;
  db.at = prices.at;
  raw.sets.forEach((s, i) => { s.i = i; setCards[i] = []; setById.set(s.id, s); });
  raw.cards.forEach((r, i) => {
    byKey.set(cardKey(i), i);
    setCards[r[0]].push(i);
    for (const d of dexOf(i)) (byDex.get(d) ?? byDex.set(d, []).get(d)).push(i);
  });
  db.ready = true;
}

const row = i => raw.cards[i];
export const setOf = i => raw.sets[row(i)[0]];
export const isJa = i => setOf(i).r === 'j';
/** Stable id stored in the collection. It never depends on the position in the file. */
export function cardKey(i) {
  const r = row(i), s = raw.sets[r[0]];
  return s.r === 'w' ? `w:${s.id}-${r[1]}` : r[7] ? `j:${r[7]}` : `j:${s.id}:${r[1]}:${r[2]}`;
}
export const cardByKey = k => byKey.get(k) ?? -1;
export const dexOf = i => { const d = row(i)[5]; return d ? (Array.isArray(d) ? d : [d]) : []; };

export const card = (i, lang) => {
  const r = row(i), s = raw.sets[r[0]];
  return {
    i, key: cardKey(i), set: s,
    name: lang === 'it' && r[3] ? r[3] : r[2],
    alt: s.r === 'j' ? r[3] || '' : '',
    num: r[1], rarity: raw.rar[r[4]], illustrator: raw.ill[r[8]],
    finishes: r[9].map(f => raw.fin[f]), tcgplayer: r[7],
  };
};
export const langsOf = i => (isJa(i) ? ['ja'] : setOf(i).it ? ['en', 'it'] : ['en']);
export const setName = (s, lang) => (lang === 'it' && s.a ? s.a : s.n);
export const numberText = i => {
  const n = row(i)[1], s = setOf(i);
  if (!n) return '';
  return n.includes('/') || !s.o || !/^\d+$/.test(n) ? n : `${n.padStart(3, '0')}/${String(s.o).padStart(3, '0')}`;
};

export function image(i, lang, size = 'low') {
  const r = row(i), s = raw.sets[r[0]];
  const mask = { en: 1, it: 2, ja: 4 };
  const td = l => `${TD}/${l}/${s.p}/${s.r === 'j' ? r[10] : r[1]}/${size}.webp`;
  if (s.r === 'j') return r[6] & 4 ? td('ja') : r[7] ? tp(r[7], size) : '';
  if (lang && r[6] & mask[lang]) return td(lang);
  if (r[6] & 1) return td('en');
  if (r[6] & 2) return td('it');
  return r[7] ? tp(r[7], size) : '';
}
const tp = (id, size) => `${TP}/${id}_${size === 'low' ? '200w' : 'in_1000x1000'}.jpg`;
/** Second choice when the first picture is missing on the server. */
export function imageFallback(i, size = 'low') { const r = row(i); return r[7] ? tp(r[7], size) : ''; }

export const setLogo = s => (s.logo ? `${TD}/en/${s.p}/logo.webp` : '');
export const setSymbol = s => (s.sym ? `${TD}/${s.sym}.webp` : '');
export const sprite = d => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${d}.png`;
export const artwork = d => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/${d}.png`;

// --- Prices, in euro cents -----------------------------------------------------------------------
/** { now, avg30, low, usd } for one finish. usd means the only source was TCGplayer. */
export function price(i, fin = 0) {
  const p = prices.p[i], o = fin * 4;
  return { now: p[o] || 0, avg30: p[o + 1] || 0, low: p[o + 2] || 0, usd: !!p[o + 3] };
}
export function finIndex(i, label) {
  const n = row(i)[9].findIndex(f => raw.fin[f] === label);
  return n < 0 ? 0 : n;
}
export const basePrice = i => { const n = row(i)[9].length; for (let f = 0; f < n; f++) { const p = price(i, f); if (p.now) return p; } return price(i, 0); };

// --- Search --------------------------------------------------------------------------------------
export const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u0302\u0304-\u036f]/g, '').normalize('NFC').replace(/[’']/g, '').replace(/[-.:]/g, ' ');
let index;
function buildIndex() {
  index = raw.cards.map((r, i) => {
    const s = raw.sets[r[0]];
    const sp = dexOf(i).map(d => raw.species[d - 1]).filter(Boolean).map(x => `${x[2]} ${x[3]}`).join(' ');
    return fold(`${r[2]} ${r[3] || ''} ${sp} ${s.n} ${s.a || ''} ${s.ab || ''} ${r[1]} ${String(r[1]).replace(/^0+/, '')}`);
  });
}
/** Every word must match; names that start with the query come first. region: '', 'w' or 'j'. */
export function search(q, region = '', limit = 600) {
  if (!index) buildIndex();
  const words = fold(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const out = [];
  for (let i = 0; i < index.length; i++) {
    if (region && setOf(i).r !== region) continue;
    const t = index[i];
    if (words.every(w => t.includes(w))) out.push([t.startsWith(words[0]) ? 0 : t.includes(` ${words[0]}`) ? 1 : 2, i]);
  }
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map(x => x[1]);
}

export const regions = ['Kanto', 'Johto', 'Hoenn', 'Sinnoh', 'Unova', 'Kalos', 'Alola', 'Galar', 'Paldea'];
export const LANG = { en: 'English', it: 'Italian', ja: 'Japanese' };
export const LANG_SHORT = { en: 'EN', it: 'IT', ja: 'JP' };

/** Extra facts (HP, attacks, exact release) straight from the free TCGdex service, when online. */
export async function liveDetails(i, lang) {
  const s = setOf(i), r = row(i);
  if (s.r === 'j') return null;
  try { return await getJSON(`https://api.tcgdex.net/v2/${lang === 'it' ? 'it' : 'en'}/cards/${encodeURIComponent(`${s.id}-${r[1]}`)}`); } catch { return null; }
}
