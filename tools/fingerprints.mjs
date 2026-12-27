// Makes the picture fingerprints the scanner compares with. Known pictures are kept from the
// last run, so a daily update only has to look at new cards.
// Usage: node fingerprints.mjs <stateDir> <siteDir> [localImageDir]
import fs from 'node:fs/promises'; import path from 'node:path';
import sharp from 'sharp'; import ort from 'onnxruntime-node';
import { pool } from './lib.mjs'; import { refImages, fileFor } from './images.mjs';
const [, , dir, site, local] = process.argv, DIM = 128, W = 192, H = 256, SCALE = 300;
sharp.concurrency(1);
const cat = JSON.parse(await fs.readFile(path.join(site, 'data/catalog.json'))), urls = refImages(cat).map(x => x.w ?? x.j);
const known = new Map();
try {
  const names = JSON.parse(await fs.readFile(path.join(dir, 'fp-names.json'))), b = await fs.readFile(path.join(dir, 'fp-known.bin'));
  names.forEach((n, i) => known.set(n, b.subarray(i * DIM, i * DIM + DIM)));
} catch {}
const net = await ort.InferenceSession.create(path.join(site, 'model/cards.onnx'), { intraOpNumThreads: 2, interOpNumThreads: 1 });
const t0 = Date.now();
const todo = [...new Set(urls.filter(u => u && !known.has(fileFor(u))))];
async function pixels(u) {
  let b = local && await fs.readFile(path.join(local, fileFor(u))).catch(() => null);
  for (let i = 0; !b && !local && i < 3; i++) { try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (r.ok) b = Buffer.from(await r.arrayBuffer()); else if (r.status < 429) return null; } catch {} }
  if (!b) return null;
  try { const m = await sharp(b).metadata(), s = sharp(b); if (m.width > m.height * 1.05) s.rotate(90); return await s.flatten({ background: '#000' }).resize(W, H, { fit: 'fill', kernel: 'cubic' }).removeAlpha().toColourspace('srgb').raw().toBuffer(); } catch { return null; }
}
const B = 32, chunks = []; for (let i = 0; i < todo.length; i += B) chunks.push(todo.slice(i, i + B));
let made = 0;
await pool(chunks, 6, async c => {
  const px = await Promise.all(c.map(pixels)), ok = c.filter((_, i) => px[i]?.length === W * H * 3), x = new Float32Array(ok.length * W * H * 3);
  if (!ok.length) return;
  px.filter(p => p?.length === W * H * 3).forEach((p, i) => x.set(p, i * W * H * 3));
  const e = (await net.run({ rgb: new ort.Tensor('float32', x, [ok.length, H, W, 3]) })).fp.data;
  ok.forEach((u, i) => { const q = Buffer.alloc(DIM); for (let d = 0; d < DIM; d++) q.writeInt8(Math.max(-127, Math.min(127, Math.round(e[i * DIM + d] * SCALE))), d); known.set(fileFor(u), q); made++; });
  if (made % 3200 < ok.length) console.log(made, 'of', todo.length, `${Math.round((Date.now() - t0) / 1000)}s`);
});
const use = urls.map((u, i) => [i, u && known.get(fileFor(u))]).filter(x => x[1]);
const out = Buffer.alloc(4 + use.length * (4 + DIM)); out.writeUInt32LE(use.length, 0);
use.forEach(([i, q], r) => { out.writeUInt32LE(i, 4 + 4 * r); q.copy(out, 4 + 4 * use.length + r * DIM); });
await fs.writeFile(path.join(site, 'data/fp.bin'), out);
const names = [...new Set(urls.filter(u => u && known.has(fileFor(u))).map(fileFor))];
await fs.writeFile(path.join(dir, 'fp-names.json'), JSON.stringify(names)); await fs.writeFile(path.join(dir, 'fp-known.bin'), Buffer.concat(names.map(n => known.get(n))));
console.log('fingerprints', use.length, 'of', urls.length, 'new', made, 'without picture', todo.length - made);
