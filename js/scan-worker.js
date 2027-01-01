// Runs the recognition off the main thread, so the camera picture stays smooth.
import * as ort from '../vendor/ort.wasm.min.mjs';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
const DIM = 128, W = 192, H = 256, LW = 448, LH = 352;
let net, lang, ids, fp, n;
const buf = async u => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.arrayBuffer(); };
const open = b => ort.InferenceSession.create(new Uint8Array(b), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });

async function init(v, m0) {
  const [m, l, f] = await Promise.all([buf(`../model/cards.onnx?v=${m0}`), buf(`../model/lang.onnx?v=${m0}`), buf(`../data/fp.bin?v=${v}-${m0}`)]);
  n = new Uint32Array(f, 0, 1)[0]; ids = new Uint32Array(f, 4, n); fp = new Int8Array(f, 4 + 4 * n, n * DIM);
  net = await open(m); lang = await open(l);
  await net.run({ rgb: new ort.Tensor('float32', new Float32Array(H * W * 3), [1, H, W, 3]) });
}
/** rgba: k crops of 192x256. Returns the best matching cards over all crops. */
async function match(rgba, k) {
  const x = new Float32Array(k * W * H * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4) { x[j++] = rgba[i]; x[j++] = rgba[i + 1]; x[j++] = rgba[i + 2]; }
  const { fp: { data: q } } = await net.run({ rgb: new ort.Tensor('float32', x, [k, H, W, 3]) });
  const best = new Float32Array(n).fill(-9);
  for (let c = 0; c < k; c++) {
    const e = q.subarray(c * DIM, c * DIM + DIM);
    for (let r = 0, o = 0; r < n; r++) { let s = 0; for (let d = 0; d < DIM; d += 4) s += e[d] * fp[o++] + e[d + 1] * fp[o++] + e[d + 2] * fp[o++] + e[d + 3] * fp[o++]; if (s > best[r]) best[r] = s; }
  }
  const top = [];
  for (let r = 0; r < n; r++) if (top.length < 12 || best[r] > top[11][1]) { top.push([ids[r], best[r]]); top.sort((a, b) => b[1] - a[1]); if (top.length > 12) top.pop(); }
  return top.map(t => [t[0], t[1] / 300]);
}
/** Likelihood (as a logit) that the printed text is Italian rather than English. */
async function italian(rgba) {
  const x = new Float32Array(LW * LH);
  for (let i = 0, j = 0; i < rgba.length; i += 4) x[j++] = rgba[i] * .299 + rgba[i + 1] * .587 + rgba[i + 2] * .114;
  return (await lang.run({ gray: new ort.Tensor('float32', x, [1, LH, LW]) })).it.data[0];
}
onmessage = async ({ data: m }) => {
  try { postMessage({ id: m.id, ok: m.t === 'init' ? (await init(m.v, m.m), true) : m.t === 'match' ? await match(m.rgba, m.k) : await italian(m.rgba) }); } catch (e) { postMessage({ id: m.id, err: String(e?.message ?? e) }); }
};
