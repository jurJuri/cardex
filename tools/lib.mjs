export async function getJSON(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'card-collection-app/1.0' }, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (r.ok) return await r.json();
    } catch {}
    await new Promise(s => setTimeout(s, 500 * 2 ** i));
  }
  return null;
}

export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let n = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (n < items.length) { const i = n++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

export async function readState(dir, name, fallback) {
  try { return JSON.parse(gunzipSync(await fs.readFile(path.join(dir, `${name}.json.gz`)))); } catch { return fallback; }
}
export async function writeState(dir, name, data) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${name}.json.gz`), gzipSync(JSON.stringify(data), { level: 9 }));
}
