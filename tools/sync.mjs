// Keeps a small local copy ("state") of the free card databases up to date.
// Only new cards and recently released sets are downloaded again.
// Usage: node sync.mjs <stateDir> [--prices-only]
import { getJSON, pool, readState, writeState } from './lib.mjs';

const dir = process.argv[2];
const pricesOnly = process.argv.includes('--prices-only');
const API = 'https://api.tcgdex.net/v2';
const RECENT = 150 * 864e5;

const slimVariant = v => {
  const o = { t: v.type };
  if (v.foil) o.f = v.foil;
  if (v.stamp) o.s = v.stamp;
  if (v.subtype) o.u = v.subtype;
  if (v.size && v.size !== 'standard') o.z = v.size;
  if (v.thirdParty?.cardmarket) o.c = v.thirdParty.cardmarket;
  if (v.thirdParty?.tcgplayer) o.p = v.thirdParty.tcgplayer;
  return o;
};
const slimCard = c => {
  const tp = Object.values(c.pricing?.tcgplayer ?? {}).find(x => x?.productId)?.productId;
  return {
    id: c.id, l: c.localId, n: c.name, r: c.rarity, k: c.category, d: c.dexId, a: c.illustrator,
    i: c.image ? 1 : 0, v: (c.variants_detailed ?? []).map(slimVariant),
    c: c.pricing?.cardmarket?.idProduct, p: tp,
  };
};

async function syncLang(lang, withDetails) {
  const old = await readState(dir, `tcgdex-${lang}`, { sets: [], cards: {} });
  const briefs = await getJSON(`${API}/${lang}/sets`);
  if (!briefs?.length) throw new Error(`no sets for ${lang}`);
  const full = (await pool(briefs, 12, s => getJSON(`${API}/${lang}/sets/${encodeURIComponent(s.id)}`)))
    .filter(s => s && s.serie?.id !== 'tcgp');
  const sets = full.map(s => ({
    id: s.id, n: s.name, d: s.releaseDate, s: s.serie, o: s.cardCount?.official, t: s.cardCount?.total,
    logo: s.logo, sym: s.symbol, ab: s.abbreviation?.official,
    cards: s.cards.map(c => [c.localId, c.image ? 1 : 0, withDetails ? 0 : c.name]),
  }));
  // A partial outage must never shrink the collection data.
  if (sets.length < old.sets.length * 0.95) throw new Error(`${lang}: only ${sets.length} sets, had ${old.sets.length}`);
  const cards = {};
  if (withDetails) {
    const want = [];
    for (const s of full) {
      const recent = Date.now() - Date.parse(s.releaseDate || 0) < RECENT;
      for (const c of s.cards) {
        if (old.cards[c.id] && !recent) cards[c.id] = old.cards[c.id];
        else want.push(c.id);
      }
    }
    const got = await pool(want, 20, id => getJSON(`${API}/${lang}/cards/${encodeURIComponent(id)}`));
    got.forEach((c, i) => { const v = c ? slimCard(c) : old.cards[want[i]]; if (v) cards[want[i]] = v; });
    console.log(lang, 'sets', sets.length, 'cards', Object.keys(cards).length, 'downloaded', want.length);
  } else console.log(lang, 'sets', sets.length);
  await writeState(dir, `tcgdex-${lang}`, { sets, cards });
}

async function syncTcg(cat, name) {
  const base = `https://tcgcsv.com/tcgplayer/${cat}`;
  const old = await readState(dir, name, []);
  const oldBy = new Map(old.map(g => [g.id, g]));
  const groups = (await getJSON(`${base}/groups`))?.results;
  if (!groups?.length || groups.length < old.length * 0.95) throw new Error(`${name}: bad group list`);
  const out = await pool(groups, 6, async g => {
    const prev = oldBy.get(g.groupId);
    const recent = Date.now() - Date.parse(g.publishedOn || 0) < RECENT;
    const [p, r] = await Promise.all([
      prev && (pricesOnly || !recent) ? null : getJSON(`${base}/${g.groupId}/products`),
      getJSON(`${base}/${g.groupId}/prices`),
    ]);
    const cards = p ? p.results.flatMap(x => {
      const e = Object.fromEntries((x.extendedData ?? []).map(y => [y.name, y.value]));
      if (!(e.Rarity || e.Number || e.CardType || e.HP)) return [];
      return [[x.productId, x.name, e.Number ?? 0, e.Rarity ?? 0, x.imageCount ? 1 : 0]];
    }) : prev?.cards ?? [];
    const prices = r ? r.results.map(x => [x.productId, x.subTypeName, x.marketPrice ?? x.midPrice ?? 0, x.lowPrice ?? 0]) : prev?.prices ?? [];
    return { id: g.groupId, ab: g.abbreviation || '', n: g.name, d: g.publishedOn?.slice(0, 10), cards, prices };
  });
  console.log(name, 'groups', out.length, 'cards', out.reduce((a, g) => a + g.cards.length, 0));
  await writeState(dir, name, out);
}

async function syncCardmarket() {
  const j = await getJSON('https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json');
  if (!(j?.priceGuides?.length > 10000)) throw new Error('bad cardmarket price guide');
  const m = {};
  for (const x of j.priceGuides) {
    m[x.idProduct] = [x.trend || x.avg || x.avg30 || x.low || 0, x.avg30 || 0, x.low || 0,
      x['trend-holo'] || x['avg-holo'] || x['avg30-holo'] || x['low-holo'] || 0, x['avg30-holo'] || 0, x['low-holo'] || 0];
  }
  const fx = await getJSON('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR');
  const old = await readState(dir, 'cardmarket', { usd: 0.9 });
  await writeState(dir, 'cardmarket', { at: j.createdAt, usd: fx?.rates?.EUR ?? old.usd, m });
  console.log('cardmarket', Object.keys(m).length, 'usd->eur', fx?.rates?.EUR);
}

async function syncSpecies() {
  if ((await readState(dir, 'species', [])).length) return;
  const csv = async f => (await (await fetch(`https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/${f}.csv`)).text()).trim().split('\n').slice(1).map(l => l.split(','));
  const [sp, names] = await Promise.all([csv('pokemon_species'), csv('pokemon_species_names')]);
  const by = {};
  for (const [id, lang, name] of names) (by[id] ??= {})[lang] = name;
  await writeState(dir, 'species', sp.map(r => [+r[0], +r[2], by[r[0]]?.[9] ?? r[1], by[r[0]]?.[8] ?? '', by[r[0]]?.[11] ?? by[r[0]]?.[1] ?? '']));
  console.log('species', sp.length);
}

const jobs = [syncCardmarket(), syncTcg(85, 'tcg-ja'), syncTcg(3, 'tcg-en'), syncSpecies()];
if (!pricesOnly) jobs.push(syncLang('en', true), syncLang('ja', true), syncLang('it', false));
await Promise.all(jobs);
