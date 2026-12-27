// Camera scanner: finds the card inside the frame, shows its price, adds it to the collection.
import * as D from './data.js';
import * as S from './store.js';
import { pic, addSheet, cardHref, refOf, back, go } from './views.js';
import { html, el, $, icon, euro, euroOr, actions, chips, onChips, sheet, sheetOpen, toast, buzz } from './ui.js';

const W = 192, H = 256, LW = 448, LH = 352, SURE = .84, MAYBE = .77; // real cards score .79 to .98, tables and other things up to .73
let worker, ready, seq = 0;
const wait = new Map();
const call = (t, m = {}, tr = []) => new Promise((ok, no) => { const id = ++seq; wait.set(id, [ok, no]); worker.postMessage({ id, t, ...m }, tr); });
function engine() {
  if (ready) return ready;
  worker = new Worker(new URL('./scan-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }) => { const w = wait.get(data.id); wait.delete(data.id); if (data.err) w[1](new Error(data.err)); else w[0](data.ok); };
  worker.onerror = e => { for (const w of wait.values()) w[1](new Error(e.message || 'scanner')); wait.clear(); };
  ready = call('init', { v: D.db.version, m: D.db.model }).catch(e => { ready = null; worker.terminate(); throw e; });
  return ready;
}

// Shrinks in two steps, because phones skip pixels when shrinking a lot at once.
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; return x; };
let mid, small, text;
function crop(src, x, y, w, h) {
  mid ??= cv(W * 2, H * 2); small ??= cv(W, H);
  mid.fillStyle = small.fillStyle = '#000'; mid.fillRect(0, 0, W * 2, H * 2);
  mid.drawImage(src, x, y, w, h, 0, 0, W * 2, H * 2);
  small.drawImage(mid.canvas, 0, 0, W, H);
  return small.getImageData(0, 0, W, H).data;
}
async function match(src, rects) {
  const all = new Uint8ClampedArray(rects.length * W * H * 4);
  rects.forEach((r, i) => all.set(crop(src, ...r), i * W * H * 4));
  return call('match', { rgba: all, k: rects.length }, [all.buffer]);
}
/** The lower part of the card, where the attacks and rules are printed. */
async function italian(src, [x, y, w, h]) {
  text ??= cv(LW, LH);
  text.drawImage(src, x, y + h * .44, w, h * .56, 0, 0, LW, LH);
  const d = text.getImageData(0, 0, LW, LH).data;
  return call('lang', { rgba: d }, [d.buffer]);
}
const grow = ([x, y, w, h], f) => [x - w * (f - 1) / 2, y - h * (f - 1) / 2, w * f, h * f];

export function openScanner() {
  const p = el(html`<div class="scan" role="dialog" aria-label="Scan a card"><video playsinline muted autoplay></video>
    <div class="guide"><i></i><i></i><i></i><i></i></div>
    <div class="top"><button class="round" data-act="close" aria-label="Close scanner">${icon('close')}</button><span class="gap" aria-live="polite"></span><button class="round" data-act="torch" aria-label="Light" hidden>${icon('bolt')}</button><button class="round" data-act="photo" aria-label="Use a photo">${icon('photo')}</button></div>
    <div class="hint"><p aria-live="polite"></p><button class="btn" data-act="near" hidden>See closest matches</button></div><section class="found" aria-live="polite"></section><input type="file" accept="image/*" hidden></div>`);
  document.body.append(p);
  const video = $('video', p), guide = $('.guide', p), hint = $('.hint p', p), near = $('[data-act=near]', p), found = $('.found', p);
  let stream, alive = true, box, cur = null, added = 0, worth = 0, votes = [], misses = 0, photo = null, skip = -1, last = null;

  const layout = () => {
    const w = Math.min(p.clientWidth, 620), h = p.clientHeight, gh = Math.min(w * .74 * 1.4, h * .55), gw = gh / 1.4, l = (p.clientWidth - gw) / 2, t = Math.max(68, h * .105);
    Object.assign(guide.style, { width: `${gw}px`, height: `${gh}px`, left: `${l}px`, top: `${t}px` }); $('.hint', p).style.top = `${t + gh + 18}px`;
    box = [l, t, gw, gh];
  };
  new ResizeObserver(layout).observe(p); layout();
  /** Where the frame on screen sits inside the real camera picture. */
  const rect = () => { const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(p.clientWidth / vw, p.clientHeight / vh), ox = (vw * k - p.clientWidth) / 2, oy = (vh * k - p.clientHeight) / 2; return [(box[0] + ox) / k, (box[1] + oy) / k, box[2] / k, box[3] / k]; };
  const say = t => { if (hint.textContent !== t) hint.textContent = t; };

  async function camera() {
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'Unsupported' });
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!alive) return s.getTracks().forEach(t => t.stop());
    stream = s; video.srcObject = s; await video.play().catch(() => {});
    const t = s.getVideoTracks()[0], c = t.getCapabilities?.() ?? {};
    $('[data-act=torch]', p).hidden = !c.torch;
    if (c.focusMode?.includes('continuous')) t.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  }
  const stop = () => { stream?.getTracks().forEach(t => t.stop()); stream = null; };
  function problem(title, t, retry) {
    $('.msg', p)?.remove();
    p.append(el(html`<div class="msg"><h2>${title}</h2><p>${t}</p>${retry ? html`<button class="btn main" data-act="retry">Try again</button>` : ''}<button class="btn" data-act="photo">Use a photo instead</button><a class="btn" href="#/search">Search by name</a></div>`));
    $('.top', p).style.zIndex = 5;
  }
  async function begin() {
    $('.msg', p)?.remove();
    say('Getting the scanner ready…');
    const e = engine();
    try { await camera(); } catch (x) {
      e.catch(() => {});
      if (!alive) return;
      return x.name === 'NotAllowedError' ? problem('The camera is blocked', 'Allow camera access for this site in your browser settings, then try again.', true) : problem('No camera found', 'This device or browser does not give the app a camera.', x.name !== 'Unsupported');
    }
    try { await e; } catch (x) { console.error(x); if (alive) problem('The scanner did not load', 'It needs a connection the first time. After that it works offline.', true); return; }
    if (alive) loop();
  }

  let looping = false;
  async function loop() {
    if (looping) return; looping = true;
    while (alive && stream) {
      const t = performance.now();
      if (!sheetOpen() && !photo && video.videoWidth && !document.hidden) { try { await look(); } catch (e) { console.error(e); await pause(600); } }
      await pause(Math.max(30, 140 - (performance.now() - t)));
    }
    looping = false;
  }
  const pause = ms => new Promise(r => setTimeout(r, ms));
  async function look() {
    const r = rect(), top = await match(video, [r, grow(r, .88), grow(r, 1.14)]);
    if (!alive || photo) return;
    const [i, s] = top[0];
    last = top; near.hidden = !!cur || misses < 24 || s < .6;
    if (s < MAYBE) { misses++; votes = []; if (!cur) say(misses > 25 ? 'Hold the card flat, fill the frame, avoid glare' : 'Fit the card in the frame'); if (misses > 3) { guide.classList.remove('hit'); skip = -1; } return; }
    misses = 0; votes.push(i); if (votes.length > 4) votes.shift();
    const same = votes.filter(v => v === i).length;
    // A very clear match needs two looks, an unsure one needs three of the last four.
    if (i === skip) return say('Next card, please');
    if (same >= (s > SURE ? 2 : 3)) {
      guide.classList.add('hit'); say('');
      // seen is what the camera recognised, i may since have been corrected by hand.
      const old = cur && cur.seen !== i ? top.find(t => t[0] === cur.seen)?.[1] ?? 0 : 0;
      if (!cur || cur.seen !== i && s - old > .05 && same >= 3) { skip = -1; show(i, top); }
      if (cur.seen === i) await readLanguage(video, r);
    } else if (!cur) say('Hold still…');
  }
  async function readLanguage(src, r) {
    const c = cur;
    if (!c || c.fixed || c.looks >= 9 || D.langsOf(c.i).length < 2) return;
    const v = await italian(src, r); c.sum += Math.max(-4, Math.min(4, v)); c.looks++;
    if (cur !== c || c.fixed) return;
    const l = c.sum > 0 ? 'it' : 'en';
    if (l !== c.lang && Math.abs(c.sum) > 1) { c.lang = l; draw(); }
  }

  function show(i, top) {
    const f = D.card(i).finishes;
    cur = { i, seen: i, lang: D.isJa(i) ? 'ja' : 'en', list: top.map(t => t[0]), scores: new Map(top), fin: f[Math.max(0, f.findIndex((_, k) => D.price(i, k).now))], sum: 0, looks: 0, fixed: false, done: 0 };
    near.hidden = true; buzz(20); draw(); found.classList.add('in');
  }
  function draw() {
    const { i, lang, fin } = cur, c = D.card(i, lang), pr = D.price(i, D.finIndex(i, fin)), have = S.group(refOf(i, lang))?.qty ?? 0;
    // Other cards that look practically the same, usually a reprint in another set.
    const twins = cur.list.filter(k => k !== i && cur.scores.get(k) > (cur.scores.get(i) ?? 0) - .05).length;
    found.innerHTML = html`<div class="who">${pic(i, lang, 'low', true)}<div><h2>${c.name}</h2><p>${D.setName(c.set, lang)} ${D.numberText(i)}${have ? ` · you have ${have}` : ''}</p><div class="price">${euroOr(pr.now)}</div></div><button class="ib" data-act="dismiss" aria-label="Dismiss">${icon('close')}</button></div>
      ${D.langsOf(i).length > 1 || c.finishes.length > 1 ? html`<div class="chips line" style="margin-inline:-16px">${D.langsOf(i).length > 1 ? chips('lang', [['en', 'EN'], ['it', 'IT']], lang) : ''}${c.finishes.length > 1 ? chips('fin', c.finishes.map(f => [f, f]), fin) : ''}</div>` : ''}
      <div class="act"><button class="btn main" data-act="add">${icon(cur.done ? 'check' : 'plus')}${cur.done ? `Added${cur.done > 1 ? ` ×${cur.done}` : ''}, add another` : 'Add to my cards'}</button><button class="btn" data-act="details" aria-label="Add with details">${icon('sliders')}</button><button class="btn" data-act="open" aria-label="Open card page">${icon('right')}</button></div>
      <button class="btn wide" data-act="other" style="margin-top:8px;background:none;min-height:44px;color:var(--dim)">${twins ? `Not this one? ${twins === 1 ? '1 other card looks' : `${twins} other cards look`} the same` : 'Not this card?'}</button>`;
  }
  const count = () => { $('.gap', p).textContent = added ? `${added} added · ${euro(worth)}` : ''; };
  const dismiss = () => { skip = cur?.seen ?? -1; cur = null; votes = []; found.classList.remove('in'); guide.classList.remove('hit'); if (photo) { photo = null; video.play().catch(() => {}); if (!stream) problem('No camera', 'Choose another photo, or search by name.', true); } };
  function others(list = cur.list, lang = cur?.lang) {
    const n = el(html`<div><h2 class="sheet-title">Which card is it?</h2><div class="grid pickgrid">${list.map(k => html`<button class="tile" data-act="pick" data-k="${k}">${pic(k, lang, 'low', true)}<span class="n">${D.card(k).name}</span><small>${D.setOf(k).n}</small><small>${D.numberText(k)}${D.numberText(k) ? ' · ' : ''}${euroOr(D.basePrice(k).now)}</small></button>`)}</div><a class="btn wide" href="#/search" style="margin-top:20px">${icon('search')}Search by name</a></div>`);
    const s = sheet(n, { cls: 'tall', label: 'Which card is it?' });
    actions(n, { pick: b => { const k = +b.dataset.k; if (!cur) { show(k, last); s.close(); return; } const f = D.card(k).finishes; Object.assign(cur, { i: k, fin: f[Math.max(0, f.findIndex((_, j) => D.price(k, j).now))], done: 0, lang: D.isJa(k) ? 'ja' : D.langsOf(k).includes(cur.lang) ? cur.lang : 'en' }); s.close(); draw(); } });
  }
  actions(p, {
    close: back, dismiss, other: () => others(), near: () => others(last.map(t => t[0]), 'en'), retry: begin,
    open: () => go(cardHref(refOf(cur.i, cur.lang))),
    add: () => {
      const c = cur, v = D.price(c.i, D.finIndex(c.i, c.fin)).now, id = S.addCard({ id: D.cardKey(c.i), lang: c.lang, fin: c.fin });
      c.done++; added++; worth += v; buzz([15, 40, 15]); draw(); count();
      toast(`${D.card(c.i, c.lang).name} added`, ['Undo', () => { S.takeBack(id, 1); added--; worth -= v; c.done--; count(); if (cur) draw(); }]);
    },
    details: () => { const c = cur; addSheet(c.i, c.lang, null, v => { added += v.qty; worth += D.price(c.i, D.finIndex(c.i, v.fin)).now * v.qty; c.done += v.qty; count(); if (cur) draw(); }); },
    torch: async b => { const on = !b.classList.contains('on'); try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); b.classList.toggle('on', on); } catch { b.hidden = true; } },
    photo: () => $('input', p).click(),
  });
  onChips(found, (k, v) => { cur[k] = v; if (k === 'lang') cur.fixed = true; draw(); });

  $('input', p).onchange = async e => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    $('.msg', p)?.remove(); say('Looking at your photo…'); photo = true; cur = null; found.classList.remove('in');
    try {
      const im = await createImageBitmap(f, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(f)); await engine();
      const w = im.width, h = im.height, full = Math.min(w, h / 1.4), rects = [[0, 0, w, h]];
      for (const k of [1, .85, .7, .55, .42]) for (const [dx, dy] of k > .9 ? [[0, 0]] : [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) { const cw = full * k, ch = cw * 1.4; rects.push([Math.max(0, (w - cw) / 2 + dx * cw * .16), (h - ch) / 2 + dy * ch * .13, cw, ch]); }
      const best = new Map(); let where = rects[0], hi = 0;
      for (const r of rects) { const t = await match(im, [r]); if (t[0][1] > hi) { hi = t[0][1]; where = r; } for (const [i, s] of t) best.set(i, Math.max(s, best.get(i) ?? 0)); if (hi > .9) break; }
      if (!alive) return;
      const top = [...best].sort((a, b) => b[1] - a[1]).slice(0, 12);
      if (top[0][1] < MAYBE - .04) { toast('No card found in that photo. Try one where the card fills the picture.'); dismiss(); say(''); return; }
      say(''); show(top[0][0], top); await readLanguage(im, where);
    } catch (x) { console.error(x); toast('That photo could not be opened'); dismiss(); }
  };
  const vis = () => { if (document.hidden) stop(); else if (!stream && !$('.msg', p)) camera().then(loop).catch(() => problem('The camera stopped', 'Try again to turn it back on.', true)); };
  document.addEventListener('visibilitychange', vis);
  begin();
  return { close() { alive = false; stop(); document.removeEventListener('visibilitychange', vis); p.remove(); } };
}
