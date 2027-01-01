// Small helpers shared by every screen.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Raw(s);
const out = v => (v == null || v === false || v === true ? '' : v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : esc(v));
/** Template tag that escapes every value unless it was made by html or raw. */
export const html = (t, ...v) => new Raw(t.reduce((a, s, i) => a + s + (i < v.length ? out(v[i]) : ''), ''));
export function el(markup) { const t = document.createElement('template'); t.innerHTML = String(markup).trim(); return t.content.firstElementChild; }
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
/** One listener per container: handlers are looked up from data-act on the tapped element. */
export function actions(root, map) {
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (b && root.contains(b) && map[b.dataset.act]) { e.preventDefault(); map[b.dataset.act](b, e); }
  });
}

const money = new Intl.NumberFormat(navigator.language, { style: 'currency', currency: 'EUR' });
export const euro = c => money.format(c / 100);
export const euroOr = c => (c ? euro(c) : 'No price');
export function parseEuro(s) {
  let t = String(s).replace(/[^\d.,]/g, '');
  if (!t) return null;
  const d = Math.max(t.lastIndexOf(','), t.lastIndexOf('.'));
  // The last separator is the decimal point unless three digits follow it, as in 1.250
  if (d >= 0 && t.length - d - 1 <= 2) t = `${t.slice(0, d).replace(/[.,]/g, '')}.${t.slice(d + 1)}`; else t = t.replace(/[.,]/g, '');
  const n = Math.round(parseFloat(t) * 100);
  return Number.isFinite(n) ? n : null;
}
export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
export const fmtDate = (d, o = { year: 'numeric', month: 'short' }) => (d ? new Date(d).toLocaleDateString(undefined, o) : '');

const P = {
  cards: '<rect x="3.5" y="6.2" width="10" height="14" rx="2.2" transform="rotate(-9 8.5 13.2)"/><path d="M12.6 4.2l5.6.9a2.2 2.2 0 0 1 1.8 2.5l-1.5 9.7a2.2 2.2 0 0 1-2 1.8"/>',
  camera: '<path d="M4.5 7.5h2.6l1.5-2.3h6.8l1.5 2.3h2.6a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V9.500a2 2 0 0 1 2-2z"/><circle cx="12" cy="13.2" r="3.6"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.6"/><path d="M15.8 15.800L20.5 20.5"/>',
  gear: '<path d="M10.3 3.500h3.400l.5 2.5 1.7 1 2.4-.900 1.7 3-1.9 1.600v2l1.9 1.6-1.7 3-2.4-.900-1.7 1-.500 2.500h-3.400l-.500-2.5-1.7-1-2.4.900-1.7-3 1.9-1.600v-2L4 9.100l1.7-3 2.4.900 1.7-1z"/><circle cx="12" cy="12" r="2.8"/>',
  right: '<path d="M9.5 5.500L16 12l-6.5 6.5"/>', left: '<path d="M14.5 5.500L8 12l6.5 6.5"/>', down: '<path d="M6 9.500l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', check: '<path d="M5 12.500l4.7 4.700L19 7.5"/>',
  dots: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></g>',
  heart: '<path d="M12 20S4 15.3 4 9.300A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.300C20 15.3 12 20 12 20z"/>',
  sliders: '<path d="M4 8h9M18 8h2M4 16h2M11 16h9"/><circle cx="15.5" cy="8" r="2.3"/><circle cx="8.5" cy="16" r="2.3"/>',
  out: '<path d="M8 16L16.5 7.500M9.5 7h7.500v7.5"/>', trash: '<path d="M5 7h14M10 7V4.800h4V7M6.8 7l.8 12.200h8.800L17.2 7"/>', pen: '<path d="M5 19l1-4L15.8 5.200l3 3L9 18z"/>',
  folder: '<path d="M3.8 18.200V6.500h5.700l2 2.300h8.700v9.400z"/>', move: '<path d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01" stroke-width="3"/>',
  bolt: '<path d="M13 3L5.5 13.500H12L11 21l7.5-10.500H12z"/>', photo: '<rect x="4" y="5" width="16" height="14" rx="2.2"/><path d="M4.5 16.500l4.5-4.5 3.5 3.5 2.5-2.5 4.5 4.5"/><circle cx="15" cy="9" r="1.2"/>',
  cloud: '<path d="M7.5 18.500a4 4 0 0 1-.4-8 5.3 5.3 0 0 1 10.2 1.2 3.5 3.5 0 0 1-.6 6.800z"/>', file: '<path d="M12 4v11M7.5 10.800L12 15.300l4.5-4.500M5 19.500h14"/>',
};
export const icon = (n, cls = '') => raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`);

export const buzz = (n = 10) => navigator.vibrate?.(n);

export function toast(text, action) {
  const t = el(html`<div class="toast"><span>${text}</span>${action && html`<button>${action[0]}</button>`}</div>`);
  $('#toasts').replaceChildren(t);
  const end = () => { t.classList.add('gone'); setTimeout(() => t.remove(), 250); };
  const id = setTimeout(end, action ? 5000 : 2600);
  if (action) $('button', t).onclick = () => { clearTimeout(id); end(); action[1](); };
}

// --- Bottom sheets -------------------------------------------------------------------------------
const open = [];
/** Shows a panel from the bottom. Closes by the backdrop, Escape, dragging down, or close(). */
export function sheet(content, { cls = '', onClose, label = 'Options' } = {}) {
  const back = document.activeElement;
  const w = el(html`<div class="sheet-wrap"><div class="scrim"></div><div class="sheet ${cls}" role="dialog" aria-modal="true" aria-label="${label}" tabindex="-1"><div class="grab"><i></i></div><div class="sheet-body"></div></div></div>`);
  const s = $('.sheet', w), body = $('.sheet-body', w);
  body.append(content instanceof Node ? content : el(content));
  $('#layers').append(w);
  s.focus({ preventScroll: true });
  requestAnimationFrame(() => requestAnimationFrame(() => w.classList.add('in')));
  let done = false;
  const close = () => {
    if (done) return; done = true;
    open.splice(open.indexOf(close), 1);
    s.style.transform = ''; w.classList.remove('in');
    setTimeout(() => w.remove(), 280); back?.focus?.({ preventScroll: true }); onClose?.();
  };
  open.push(close);
  $('.scrim', w).onclick = close;
  let y0 = null, dy = 0, t0;
  s.addEventListener('touchstart', e => { y0 = body.scrollTop <= 0 || e.target.closest('.grab') ? e.touches[0].clientY : null; dy = 0; t0 = Date.now(); }, { passive: true });
  s.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy > 0 && (body.scrollTop <= 0 || e.target.closest('.grab'))) { s.style.transition = 'none'; s.style.transform = `translateY(${dy}px)`; if (e.cancelable) e.preventDefault(); } else { y0 = null; s.style.transform = ''; }
  }, { passive: false });
  s.addEventListener('touchend', () => { s.style.transition = ''; if (y0 != null && (dy > 110 || dy > 40 && dy / (Date.now() - t0) > .5)) close(); else s.style.transform = ''; y0 = null; });
  return { close, el: s, body };
}
addEventListener('keydown', e => { if (e.key === 'Escape') open.at(-1)?.(); });
export const closeSheets = () => [...open].reverse().forEach(f => f());
export const sheetOpen = () => open.length > 0;

/** List of choices: [icon, text, handler, 'danger' | 'on'] */
export function menu(title, items) {
  const n = el(html`<div>${title && html`<h2 class="sheet-title">${title}</h2>`}<div class="menu">${items.filter(Boolean).map((x, i) => html`<button data-i="${i}" class="${x[3] ?? ''}">${x[0] && icon(x[0])}<span>${x[1]}</span>${x[3] === 'on' && icon('check')}</button>`)}</div></div>`);
  const s = sheet(n, { label: title || 'Menu' }), list = items.filter(Boolean);
  n.addEventListener('click', e => { const b = e.target.closest('[data-i]'); if (b) { s.close(); list[b.dataset.i][2](); } });
  return s;
}
export function ask({ title, text, ok, danger }) {
  return new Promise(res => {
    let v = false;
    const n = el(html`<div><h2 class="sheet-title">${title}</h2><p class="sheet-text">${text}</p><div class="row2"><button class="btn" data-act="no">Cancel</button><button class="btn ${danger ? 'danger' : 'main'}" data-act="yes">${ok}</button></div></div>`);
    const s = sheet(n, { label: title, onClose: () => res(v) });
    actions(n, { no: s.close, yes: () => { v = true; s.close(); } });
  });
}
export function askText({ title, value = '', placeholder = '', ok }) {
  return new Promise(res => {
    let v = null;
    const n = el(html`<form><h2 class="sheet-title">${title}</h2><input class="field" maxlength="60" enterkeyhint="done" aria-label="${title}" placeholder="${placeholder}" value="${value}"><button class="btn main wide">${ok}</button></form>`);
    const s = sheet(n, { label: title, onClose: () => res(v) }), i = $('input', n);
    n.onsubmit = e => { e.preventDefault(); if (i.value.trim()) { v = i.value.trim(); s.close(); } else i.focus(); };
    i.focus(); i.select();
  });
}
/** Row of single-choice chips. */
export const chips = (name, opts, val) => html`<div class="chips" data-chips="${name}" role="group">${opts.map(([v, t]) => html`<button type="button" class="chip" data-v="${v}" aria-pressed="${String(String(v) === String(val))}">${t}</button>`)}</div>`;
export function onChips(root, fn) {
  root.addEventListener('click', e => {
    const c = e.target.closest('.chip[data-v]'), g = c?.closest('[data-chips]');
    if (!g) return;
    for (const x of $$('.chip', g)) x.setAttribute('aria-pressed', x === c);
    fn(g.dataset.chips, c.dataset.v, c);
  });
}
