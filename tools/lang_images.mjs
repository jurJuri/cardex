// Downloads larger English and Italian pictures of the same cards, to learn the printed language.
// Usage: node lang_images.mjs <siteDir> <outDir> <count> <part> <parts>
import fs from 'node:fs/promises'; import path from 'node:path'; import { pool } from './lib.mjs';
const [, , site, dir, count, part, parts] = process.argv;
const cat = JSON.parse(await fs.readFile(path.join(site, 'data/catalog.json')));
await fs.mkdir(dir, { recursive: true });
const both = cat.cards.map((r, i) => i).filter(i => cat.sets[cat.cards[i][0]].r === 'w' && (cat.cards[i][6] & 3) === 3);
const step = both.length / count, pick = Array.from({ length: +count }, (_, k) => both[Math.floor(k * step)]).filter((_, k) => k % parts == part);
let ok = 0;
await pool(pick.flatMap(i => ['en', 'it'].map(l => [i, l])), 16, async ([i, l]) => {
  const r = cat.cards[i], f = path.join(dir, `${i}_${l}.webp`);
  try { await fs.access(f); ok++; return; } catch {}
  try { const x = await fetch(`https://assets.tcgdex.net/${l}/${cat.sets[r[0]].p}/${r[1]}/high.webp`, { signal: AbortSignal.timeout(20000) }); if (x.ok) { await fs.writeFile(f, Buffer.from(await x.arrayBuffer())); ok++; } } catch {}
});
console.log('part', part, ok);
