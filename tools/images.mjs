// Lists the picture used to recognise each card, and downloads them.
// Usage: node images.mjs <siteDir> <imageDir> <w|it|j>
import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from './lib.mjs';

const TD = 'https://assets.tcgdex.net', TP = 'https://tcgplayer-cdn.tcgplayer.com/product';
export function refImages(cat) {
  return cat.cards.map(r => {
    const s = cat.sets[r[0]];
    if (s.r === 'w') {
      const u = l => `${TD}/${l}/${s.p}/${r[1]}/low.webp`;
      return { w: r[6] & 1 ? u('en') : r[7] ? `${TP}/${r[7]}_200w.jpg` : r[6] & 2 ? u('it') : null, it: r[6] & 2 ? u('it') : null };
    }
    return { j: r[7] ? `${TP}/${r[7]}_200w.jpg` : r[6] & 4 ? `${TD}/ja/${s.p}/${r[10]}/low.webp` : null };
  });
}
export const fileFor = url => url.replace(/^https:\/\/[^/]+\//, '').replace(/\//g, '_');

if (process.argv[1]?.endsWith('images.mjs')) {
  const [, , site, dir, kind] = process.argv;
  const cat = JSON.parse(await fs.readFile(path.join(site, 'data/catalog.json')));
  await fs.mkdir(dir, { recursive: true });
  const have = new Set(await fs.readdir(dir));
  const urls = refImages(cat).map(x => x[kind]).filter(Boolean).filter(u => !have.has(fileFor(u)));
  let ok = 0, bad = 0;
  await pool(urls, 28, async u => {
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
        if (r.status === 404 || r.status === 403) break;
        if (r.ok) { await fs.writeFile(path.join(dir, fileFor(u)), Buffer.from(await r.arrayBuffer())); ok++; return; }
      } catch {}
      await new Promise(s => setTimeout(s, 800 * (i + 1)));
    }
    bad++;
  });
  console.log(kind, 'downloaded', ok, 'failed', bad);
}
