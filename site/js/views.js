// Every screen except the scanner. Each function returns { el, refresh }.
import * as D from './data.js';
import * as S from './store.js';
import * as sync from './sync.js';
import { html, raw, el, $, $$, icon, euro, euroOr, parseEuro, plural, fmtDate, actions, sheet, menu, ask, askText, chips, onChips, toast, buzz, esc } from './ui.js';

const pref = (k, d) => { try { return JSON.parse(localStorage.getItem(`p:${k}`)) ?? d; } catch { return d; } };
const setPref = (k, v) => localStorage.setItem(`p:${k}`, JSON.stringify(v));
export const refOf = (i, lang) => `${D.cardKey(i)}|${lang}`;
export const parseRef = ref => { const p = ref.lastIndexOf('|'); return { i: D.cardByKey(ref.slice(0, p)), lang: ref.slice(p + 1), id: ref.slice(0, p) }; };
export const go = h => { location.hash = h; };
export const cardHref = ref => `#/card/${encodeURIComponent(ref)}`;
export const back = () => (history.state?.in ? history.back() : go('#/'));
const topBar = (title, right = '') => html`<header class="bar-top"><button class="round" data-act="back" aria-label="Back">${icon('left')}</button><h1>${title}</h1>${right}</header>`;
const CONDS = [['NM', 'Near Mint'], ['EX', 'Excellent'], ['GD', 'Good'], ['PL', 'Played'], ['PO', 'Poor']];
const condName = c => CONDS.find(x => x[0] === c)?.[1] ?? c;
/** English and Italian share a card, so new taps default to the language used last. */
export const westLang = i => (D.isJa(i) ? 'ja' : D.langsOf(i).includes(pref('lang', 'en')) ? pref('lang', 'en') : 'en');

// --- Pictures ------------------------------------------------------------------------------------
export function pic(i, lang, size = 'low', eager = false) {
  const src = i >= 0 ? D.image(i, lang, size) : '', name = i >= 0 ? D.card(i, lang).name : 'Unknown card';
  return html`<span class="pic ${src ? '' : 'none'}" data-n="${name}">${src && html`<img src="${src}" alt="${name}" ${raw(eager ? '' : 'loading="lazy"')} decoding="async" draggable="false" data-fb="${D.imageFallback(i, size)}">`}</span>`;
}
document.addEventListener('load', e => { if (e.target.matches?.('.pic img')) e.target.classList.add('ok'); }, true);
document.addEventListener('error', e => {
  const m = e.target;
  if (!m.matches?.('img')) return;
  if (m.matches('.pic img')) {
    if (m.dataset.fb && m.src !== m.dataset.fb) { m.src = m.dataset.fb; m.dataset.fb = ''; } else { m.parentElement.classList.add('none'); m.remove(); }
  } else if (m.dataset.alt) m.replaceWith(el(html`<b>${m.dataset.alt}</b>`));
}, true);

/** One card in a grid. item: { ref, i, lang, qty?, value? } */
function tile(t, o = {}) {
  if (t.i < 0) return html`<span class="tile off" data-ref="${t.ref}"><span class="pic none" data-n="Card no longer in the database"></span></span>`;
  const c = D.card(t.i, t.lang), has = o.tick && S.ownedCount(c.key);
  const p = t.copies ? t.value / t.qty : D.basePrice(t.i).now;
  return html`<a class="tile ${o.dim && !S.ownsRef(t.ref) ? 'off' : ''}" href="${cardHref(t.ref)}" data-ref="${t.ref}" draggable="false">${has ? html`<span class="own">${icon('check')}</span>` : ''}${t.qty > 1 ? html`<span class="qty">×${t.qty}</span>` : ''}${t.lang !== 'en' && !o.noLang ? html`<span class="lg">${D.LANG_SHORT[t.lang]}</span>` : ''}${pic(t.i, t.lang)}<span class="n">${c.name}</span><small>${euroOr(p)}</small></a>`;
}

/** Grid that adds more cards as you scroll, and keeps its place when refreshed. */
function grid(host, opts = {}) {
  let list = [], shown = 0, io;
  const g = el('<div class="grid"></div>');
  host.append(g);
  const step = n => {
    g.querySelector('.more')?.remove();
    g.insertAdjacentHTML('beforeend', String(html`${list.slice(shown, shown + n).map(t => tile(t, opts))}`));
    shown = Math.min(list.length, shown + n);
    if (shown < list.length) { const m = el('<i class="more"></i>'); g.append(m); io ??= new IntersectionObserver(e => e.some(x => x.isIntersecting) && step(48), { rootMargin: '900px' }); io.disconnect(); io.observe(m); }
  };
  return { el: g, set(l, keep) { const n = keep ? Math.max(48, shown) : 48; list = l; shown = 0; g.textContent = ''; step(n); } };
}

// --- Long press: quick actions -------------------------------------------------------------------
let pressed = false;
export function longPress(root) {
  let id, x, y;
  const stop = () => clearTimeout(id);
  root.addEventListener('pointerdown', e => {
    const t = e.target.closest('.tile[data-ref]');
    pressed = false;
    if (!t || t.closest('.arrange, .pickgrid') || e.button) return;
    x = e.clientX; y = e.clientY; stop();
    id = setTimeout(() => { pressed = true; buzz(15); quick(t.dataset.ref); }, 430);
  });
  root.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 9) stop(); });
  for (const n of ['pointerup', 'pointercancel']) root.addEventListener(n, stop);
  root.addEventListener('scroll', stop, true);
  root.addEventListener('contextmenu', e => { if (e.target.closest('.tile, .pic')) { e.preventDefault(); if (!pressed && e.target.closest('.tile[data-ref]') && e.pointerType === 'mouse') quick(e.target.closest('.tile').dataset.ref); } });
  root.addEventListener('click', e => { if (pressed) { e.preventDefault(); e.stopPropagation(); pressed = false; } }, true);
}
function quick(ref) {
  const { i, lang } = parseRef(ref), g = S.group(ref), fav = S.isFav(ref);
  if (i < 0) return menu('Unknown card', [g && ['trash', 'Remove from my cards', () => removeAll(g), 'danger']]);
  const n = D.card(i, lang).name;
  menu(n, [
    ['plus', g ? 'Add another copy' : 'Add to my cards', () => addSheet(i, lang)],
    ['heart', fav ? 'Remove from favorites' : 'Add to favorites', () => { S.toggleFav(ref); toast(fav ? 'Removed from favorites' : 'Added to favorites'); }],
    ['folder', 'Put in a collection', () => collectionSheet([ref])],
    g && ['trash', 'Remove from my cards', () => removeAll(g), 'danger'],
  ]);
}
async function removeAll(g) {
  const n = g.i >= 0 ? D.card(g.i, g.lang).name : 'this card';
  if (await ask({ title: `Remove ${n}?`, text: g.qty > 1 ? `This removes all ${g.qty} copies from your cards.` : 'This removes it from your cards.', ok: 'Remove', danger: true })) { g.copies.forEach(c => S.removeCard(c.uid)); toast('Removed'); }
}

export function collectionSheet(refs) {
  const mark = c => refs.every(r => c.items.includes(r));
  const n = el(html`<div><h2 class="sheet-title">Put in a collection</h2><div class="menu">${S.collections().sort((a, b) => b.at - a.at).map(c => html`<button data-act="in" data-id="${c.id}" class="${mark(c) ? 'on' : ''}">${icon('folder')}<span>${c.n}</span>${mark(c) ? icon('check') : ''}</button>`)}<button data-act="new">${icon('plus')}<span>New collection</span></button></div></div>`);
  const s = sheet(n, { label: 'Put in a collection' });
  actions(n, {
    in: b => { const c = S.collection(b.dataset.id), on = !mark(c); S.setInCollection(c.id, refs, on); s.close(); toast(on ? `Added to ${c.n}` : `Removed from ${c.n}`); },
    new: async () => { s.close(); const name = await askText({ title: 'New collection', placeholder: 'Name', ok: 'Create' }); if (name) { S.setInCollection(S.newCollection(name), refs, true); toast(`Added to ${name}`); } },
  });
}

// --- Add or edit a copy --------------------------------------------------------------------------
export function addSheet(i, lang, copy, onDone) {
  const c = D.card(i, lang), langs = D.langsOf(i);
  const v = copy ? { lang: copy.lang, fin: copy.fin, cond: copy.cond, qty: copy.qty } : { lang, fin: c.finishes[0], cond: 'NM', qty: 1 };
  const n = el(html`<form>
    <div class="who">${pic(i, lang, 'low', true)}<div><h2>${c.name}</h2><p>${D.setName(c.set, lang)} ${D.numberText(i)}</p></div></div>
    ${langs.length > 1 ? html`<span class="lab">Language</span>${chips('lang', langs.map(l => [l, D.LANG[l]]), v.lang)}` : ''}
    <span class="lab">Finish</span>${chips('fin', c.finishes.map((f, k) => [f, html`${f}<small>${D.price(i, k).now ? euro(D.price(i, k).now) : ''}</small>`]), v.fin)}
    <span class="lab">Condition</span>${chips('cond', CONDS, v.cond)}
    <div class="qp"><div><span class="lab">Copies</span><div class="step"><button type="button" data-act="less" aria-label="Fewer">${icon('minus')}</button><output>${v.qty}</output><button type="button" data-act="more" aria-label="More">${icon('plus')}</button></div></div>
    <label><span class="lab">Price paid for each (optional)</span><input class="field" name="paid" inputmode="decimal" autocomplete="off" placeholder="€" value="${copy?.paid != null ? (copy.paid / 100).toFixed(2) : ''}"></label></div>
    <div class="foot"><button class="btn main wide">${copy ? 'Save changes' : 'Add to my cards'}</button>${copy ? html`<button type="button" class="btn wide danger" data-act="del" style="margin-top:10px">Remove this copy</button>` : ''}</div></form>`);
  const s = sheet(n, { label: copy ? 'Edit copy' : 'Add card' });
  onChips(n, (k, x) => { v[k] = x; });
  const q = d => { v.qty = Math.min(999, Math.max(1, v.qty + d)); $('output', n).textContent = v.qty; };
  actions(n, { less: () => q(-1), more: () => q(1), del: () => { S.removeCard(copy.uid); s.close(); toast('Removed'); } });
  n.onsubmit = e => {
    e.preventDefault();
    const paid = parseEuro(n.paid.value);
    if (!D.isJa(i)) setPref('lang', v.lang);
    if (copy) { S.editCard(copy.uid, { ...v, paid }); toast('Saved'); }
    else { const id = S.addCard({ id: c.key, ...v, paid }); toast(`${c.name} added`, ['Undo', () => S.takeBack(id, v.qty)]); buzz(); }
    s.close(); onDone?.(v);
  };
}

// --- Home ----------------------------------------------------------------------------------------
const SORTS = { recent: 'Recently added', high: 'Highest price', low: 'Lowest price', name: 'Name', set: 'Set and number', dex: 'Pokédex number' };
const priceOf = t => (t.copies ? t.value / t.qty : D.basePrice(t.i).now);
function sorted(list, by) {
  const nm = t => (t.i < 0 ? '~' : D.card(t.i, t.lang).name);
  const f = { recent: (a, b) => b.at - a.at, high: (a, b) => priceOf(b) - priceOf(a), low: (a, b) => (priceOf(a) || 1e12) - (priceOf(b) || 1e12), name: (a, b) => nm(a).localeCompare(nm(b)), set: (a, b) => a.i - b.i, dex: (a, b) => (D.dexOf(a.i)[0] ?? 9999) - (D.dexOf(b.i)[0] ?? 9999) }[by];
  return list.sort((a, b) => (a.i < 0) - (b.i < 0) || (a.i < 0 ? 0 : f(a, b)));
}
const sortMenu = (now, opts, done) => menu('Sort by', opts.map(k => [null, SORTS[k], () => done(k), k === now ? 'on' : '']));
const deltaText = (d, base, tail = 'vs 30 day average') => {
  if (!Math.round(d)) return html`<span class="delta" style="color:var(--dim)">No change ${tail}</span>`;
  return html`<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${euro(Math.abs(d))}${base ? ` (${Math.abs(d / base * 100).toFixed(1)}%)` : ''} ${tail}</span>`;
};
const empty = (h, p, btn = '') => html`<div class="empty"><h3>${h}</h3><p>${p}</p>${btn}</div>`;
const scanBtn = html`<a class="btn main" href="#/scan">${icon('camera')}Scan a card</a>`;

export const TABS = ['Cards', 'Collections', 'Favorites', 'Sets', 'Pokémon'];
const MARK = '<svg viewBox="0 0 512 512" aria-hidden="true"><rect x="82" y="92" width="210" height="294" rx="26" fill="#6b7278" transform="rotate(-13 187 239)"/><rect x="170" y="112" width="210" height="294" rx="26" fill="#f4f5f3" transform="rotate(7 275 259)"/><circle cx="275" cy="259" r="58" fill="none" stroke="#0f1011" stroke-width="22"/><circle cx="275" cy="259" r="18" fill="#0f1011"/></svg>';
export const dock = on => html`<nav class="dock" aria-label="Main"><a href="#/" aria-label="My cards" ${raw(on === 'home' ? 'aria-current="page"' : '')}>${icon('cards')}</a><a href="#/scan" aria-label="Scan">${icon('camera')}</a><a href="#/search" aria-label="Search" ${raw(on === 'search' ? 'aria-current="page"' : '')}>${icon('search')}</a></nav>`;

export function home() {
  const p = el(html`<main class="page home" tabindex="-1">
    <header class="head"><div class="brand">${raw(MARK)}<span>Cardex</span></div><a class="ib" href="#/search" aria-label="Search">${icon('search')}</a><a class="ib" href="#/settings" aria-label="Settings">${icon('gear')}</a></header>
    <div class="tabs" role="tablist">${TABS.map((t, i) => html`<button class="tab" role="tab" data-i="${i}" aria-selected="false">${t} <b></b></button>`)}<i class="ink"></i></div>
    <div class="pager">${TABS.map(t => html`<section class="panel" role="tabpanel" aria-label="${t}"></section>`)}</div>${dock('home')}</main>`);
  const pager = $('.pager', p), tabs = $$('.tab', p), ink = $('.ink', p), panels = $$('.panel', p), strip = $('.tabs', p);
  const views = [cardsTab, collectionsTab, favoritesTab, setsTab, pokemonTab].map((f, i) => f(panels[i]));
  const fresh = [];
  let cur = -1;
  const show = i => { for (const k of [i, i - 1, i + 1]) if (views[k] && !fresh[k]) { fresh[k] = true; views[k].refresh(); } };
  const place = () => {
    const w = pager.clientWidth;
    if (!w) return;
    const x = pager.scrollLeft / w, a = Math.max(0, Math.min(4, Math.floor(x))), b = Math.min(4, a + 1), f = Math.max(0, x - a);
    const A = tabs[a], B = tabs[b], l = A.offsetLeft + (B.offsetLeft - A.offsetLeft) * f, wd = A.offsetWidth + (B.offsetWidth - A.offsetWidth) * f;
    ink.style.transform = `translateX(${l + 8}px) scaleX(${wd - 16})`;
    const n = Math.max(0, Math.min(4, Math.round(x)));
    if (n !== cur) {
      cur = n; setPref('tab', n); show(n);
      tabs.forEach((t, i) => t.setAttribute('aria-selected', i === n));
      panels.forEach((t, i) => { t.inert = i !== n; });
      strip.scrollTo({ left: tabs[n].offsetLeft - strip.clientWidth / 2 + tabs[n].offsetWidth / 2, behavior: 'smooth' });
    }
  };
  pager.addEventListener('scroll', place, { passive: true });
  new ResizeObserver(() => { const n = cur < 0 ? pref('tab', 0) : cur; pager.scrollTo({ left: n * pager.clientWidth, behavior: 'instant' }); place(); }).observe(pager);
  strip.addEventListener('click', e => { const t = e.target.closest('.tab'); if (t) { if (+t.dataset.i === cur) panels[cur].scrollTo({ top: 0, behavior: 'smooth' }); else pager.scrollTo({ left: t.dataset.i * pager.clientWidth, behavior: Math.abs(t.dataset.i - cur) > 1 ? 'instant' : 'smooth' }); } });
  $('.dock a', p).addEventListener('click', () => panels[cur]?.scrollTo({ top: 0, behavior: 'smooth' }));
  const refresh = () => {
    const d = [S.totals().qty, S.collections().length, S.favorites().length, setsOwned().size, monsOwned().size];
    tabs.forEach((t, i) => { $('b', t).textContent = d[i]; });
    fresh.length = 0; if (cur >= 0) show(cur);
    place();
  };
  refresh();
  return { el: p, refresh };
}

function cardsTab(h) {
  const f = pref('cardFilter', { lang: '', rarity: '', dup: false });
  h.append(el(html`<div><a class="value" href="#/value"><span><small>Total value</small><span class="total"></span><span class="dl"></span></span><i class="round">${icon('right')}</i></a>
    <div class="row2"><a class="btn split" href="#/search">Browse cards ${icon('cards')}</a><a class="btn main split" href="#/scan">Scan ${icon('camera')}</a></div>
    <div class="tools"><button class="tool" data-act="filter" aria-label="Filter">${icon('sliders')}</button><button class="tool" data-act="sort"><span></span>${icon('down')}</button></div><div class="void"></div></div>`));
  const g = grid(h);
  const refresh = keep => {
    const t = S.totals(), by = pref('cardSort', 'recent');
    $('.total', h).textContent = euro(t.now);
    $('.dl', h).innerHTML = t.qty ? deltaText(t.change, t.now - t.change) : '';
    let l = S.groups();
    const any = l.length;
    if (f.lang) l = l.filter(x => x.lang === f.lang);
    if (f.rarity) l = l.filter(x => x.i >= 0 && D.card(x.i).rarity === f.rarity);
    if (f.dup) l = l.filter(x => x.qty > 1);
    $('[data-act=sort] span', h).textContent = SORTS[by];
    const on = f.lang || f.rarity || f.dup;
    $('[data-act=filter]', h).classList.toggle('on', !!on);
    $('.tools', h).hidden = !any; $('.tools', h).style.display = any ? '' : 'none';
    $('.void', h).innerHTML = any ? l.length ? '' : empty('No cards match', 'Change or clear the filter to see your cards.', html`<button class="btn" data-act="clear">Clear filter</button>`) : empty('Your first card goes here', 'Point the camera at a card, check the match, and add it.', scanBtn);
    g.set(sorted(l, by), keep !== false);
  };
  const save = () => { setPref('cardFilter', f); refresh(false); };
  actions(h, {
    sort: () => sortMenu(pref('cardSort', 'recent'), ['recent', 'high', 'low', 'name', 'set', 'dex'], k => { setPref('cardSort', k); refresh(false); }),
    clear: () => { Object.assign(f, { lang: '', rarity: '', dup: false }); save(); },
    filter: () => {
      const rs = [...new Set(S.groups().filter(x => x.i >= 0).map(x => D.card(x.i).rarity).filter(Boolean))].sort();
      const n = el(html`<div><h2 class="sheet-title">Filter</h2><span class="lab">Language</span>${chips('lang', [['', 'All'], ...Object.entries(D.LANG)], f.lang)}<span class="lab">Copies</span>${chips('dup', [['', 'All'], ['1', 'Duplicates only']], f.dup ? '1' : '')}<span class="lab">Rarity</span>${chips('rarity', [['', 'All'], ...rs.map(r => [r, r])], f.rarity)}<button class="btn main wide" data-act="ok" style="margin-top:22px">Show cards</button></div>`);
      const s = sheet(n, { label: 'Filter' });
      onChips(n, (k, v) => { f[k] = k === 'dup' ? !!v : v; save(); });
      actions(n, { ok: s.close });
    },
  });
  return { refresh };
}

function fan(items) {
  const t = items.map(parseRef).filter(x => x.i >= 0), l = [t[1], t[2], t[0]];
  return html`<span class="fan">${l.map(x => (x ? pic(x.i, x.lang) : raw('<span class="pic"></span>')))}</span>`;
}
const colValue = c => c.items.reduce((a, r) => a + (S.group(r)?.value ?? 0), 0);
function collectionsTab(h) {
  const refresh = () => {
    const by = pref('colSort', 'used'), l = S.collections().sort(by === 'name' ? (a, b) => a.n.localeCompare(b.n) : by === 'value' ? (a, b) => colValue(b) - colValue(a) : (a, b) => b.at - a.at);
    h.innerHTML = l.length ? html`<div class="tools" style="margin-top:0"><button class="tool" data-act="sort">${{ used: 'Recently used', name: 'Name', value: 'Value' }[by]}${icon('down')}</button><span class="gap"></span><button class="tool" data-act="new" aria-label="New collection">${icon('plus')}</button></div>
      <div class="cols">${l.map(c => html`<div class="col"><a href="#/collection/${c.id}">${fan(c.items)}</a><div class="cap"><span><h3>${c.n}</h3><small>${plural(c.items.length, 'card')}${colValue(c) ? ` · ${euro(colValue(c))}` : ''}</small></span><button class="ib" data-act="menu" data-id="${c.id}" aria-label="Options for ${c.n}">${icon('dots')}</button></div></div>`)}</div>`
      : empty('Make your own collections', 'Group cards any way you like: a binder page, a favorite artist, cards to trade.', html`<button class="btn main" data-act="new">${icon('plus')}New collection</button>`);
  };
  actions(h, {
    new: newCol, menu: b => colMenu(b.dataset.id),
    sort: () => menu('Sort by', [['used', 'Recently used'], ['name', 'Name'], ['value', 'Value']].map(([k, t]) => [null, t, () => { setPref('colSort', k); refresh(); }, k === pref('colSort', 'used') ? 'on' : ''])),
  });
  return { refresh };
}
async function newCol() { const n = await askText({ title: 'New collection', placeholder: 'Name', ok: 'Create' }); if (n) go(`#/collection/${S.newCollection(n)}`); }
function colMenu(id, after) {
  const c = S.collection(id);
  menu(c.n, [
    ['pen', 'Rename', async () => { const n = await askText({ title: 'Rename collection', value: c.n, ok: 'Save' }); if (n) S.renameCollection(id, n); }],
    ['trash', 'Delete collection', async () => { if (await ask({ title: `Delete ${c.n}?`, text: 'The cards stay in your cards. Only this group is deleted.', ok: 'Delete', danger: true })) { after?.(); S.deleteCollection(id); toast('Collection deleted'); } }, 'danger'],
  ]);
}

function favoritesTab(h) {
  h.append(el('<div class="top"></div>'));
  const g = grid(h);
  const refresh = keep => {
    const by = pref('favSort', 'recent'), l = S.favorites().map(f => ({ ...f, ...parseRef(f.ref) }));
    $('.top', h).innerHTML = l.length ? html`<div class="tools" style="margin-top:0"><button class="tool" data-act="sort">${SORTS[by]}${icon('down')}</button></div>` : empty('No favorites yet', 'Touch and hold any card, or tap the heart on its page.');
    g.set(sorted(l, by), keep !== false);
  };
  actions(h, { sort: () => sortMenu(pref('favSort', 'recent'), ['recent', 'high', 'low', 'name'], k => { setPref('favSort', k); refresh(false); }) });
  return { refresh };
}

// --- Sets ----------------------------------------------------------------------------------------
function setsOwned() {
  const m = new Map();
  for (const k of new Set(S.owned().map(o => o.i))) if (k >= 0) { const s = D.setOf(k).i; m.set(s, (m.get(s) ?? 0) + 1); }
  return m;
}
const pct = (a, b) => (a && a < b ? Math.max(1, Math.min(99, Math.round(a / b * 100))) : a ? 100 : 0);
const logo = s => html`<span class="logo">${D.setLogo(s) ? html`<img src="${D.setLogo(s)}" alt="" loading="lazy" data-alt="${s.ab || s.n}">` : html`<b>${s.ab || s.n}</b>`}</span>`;
const setRow = (s, n) => html`<a class="setrow" href="#/set/${encodeURIComponent(s.id)}">${logo(s)}<span><h3>${s.n}</h3><span class="meta"><span>${s.r === 'j' ? 'JP · ' : ''}${s.ab ? `${s.ab} · ` : ''}${n} / ${s.t}</span><span>${pct(n, s.t)}%</span></span><span class="bar">${n ? html`<i style="width:${pct(n, s.t)}%"></i>` : ''}</span></span></a>`;
function setsTab(h) {
  h.append(el('<div><div class="pick0"></div><div class="body"></div></div>'));
  let v = pref('setView', 'mine');
  const refresh = () => {
    const own = setsOwned();
    $('.pick0', h).innerHTML = chips('v', [['mine', 'Mine'], ['w', 'English / Italian'], ['j', 'Japanese']], v);
    const l = D.db.sets.filter(s => (v === 'mine' ? own.has(s.i) : s.r === v)), eras = new Map();
    for (const s of l) { const k = `${s.r}|${s.s}`; (eras.get(k) ?? eras.set(k, []).get(k)).push(s); }
    $('.body', h).innerHTML = l.length ? html`<div style="height:12px"></div>${[...eras].map(([k, x], i) => html`<details class="era" ${raw(v === 'mine' || i === 0 ? 'open' : '')}><summary><span>${x[0].s}${x[0].r === 'j' ? html` <em>Japanese</em>` : ''}</span>${icon('down')}</summary>${v === 'mine' || i === 0 ? x.map(s => setRow(s, own.get(s.i) ?? 0)) : ''}</details>`)}` : empty('No sets started', 'Sets show up here as soon as you add a card from them. You can also browse every set above.', scanBtn);
    // Long lists are filled in only when a group is opened.
    $$('details', h).forEach((d, i) => d.addEventListener('toggle', () => { if (d.open && d.children.length === 1) d.insertAdjacentHTML('beforeend', String(html`${[...eras.values()][i].map(s => setRow(s, own.get(s.i) ?? 0))}`)); }));
  };
  onChips(h, (_, x) => { v = x; setPref('setView', v); refresh(); });
  return { refresh };
}

export function setPage(id) {
  const s = D.setById.get(id);
  if (!s) return notFound('This set is not in the database.');
  const p = el(html`<main class="page" tabindex="-1"><header class="bar-top"><button class="round" data-act="back" aria-label="Back">${icon('left')}</button><label class="find">${icon('search')}<input type="search" placeholder="Search this set" aria-label="Search this set" enterkeyhint="search" autocomplete="off"></label></header>
    <div class="scroll"><div class="hero"><div><h1>${s.n}</h1><p>${s.a ? html`${s.a}<br>` : ''}<span class="cnt"></span>${s.d ? ` · ${fmtDate(s.d)}` : ''}</p></div>${D.setLogo(s) ? html`<img src="${D.setLogo(s)}" alt="">` : ''}</div><span class="bar"></span>
    <div class="tools"><span class="f"></span></div></div></main>`);
  const g = grid($('.scroll', p), { tick: true, noLang: true }), st = { show: 'all', lang: s.r === 'j' ? 'ja' : s.it ? pref('lang', 'en') : 'en', q: '', sort: 'set' };
  const refresh = keep => {
    const all = D.setCards[s.i], n = all.filter(i => S.ownedCount(D.cardKey(i))).length;
    $('.cnt', p).textContent = `${n} of ${all.length} cards`;
    $('.bar', p).innerHTML = n ? `<i style="width:${pct(n, all.length)}%"></i>` : '';
    $('.f', p).innerHTML = html`<span class="chips line">${chips('show', [['all', 'All'], ['own', 'Owned'], ['miss', 'Missing']], st.show)}${s.it ? chips('lang', [['en', 'EN'], ['it', 'IT']], st.lang) : ''}<button class="tool" data-act="sort">${SORTS[st.sort]}${icon('down')}</button></span>`;
    let l = all;
    if (st.show !== 'all') l = l.filter(i => !!S.ownedCount(D.cardKey(i)) === (st.show === 'own'));
    const q = D.fold(st.q.trim());
    if (q) l = l.filter(i => { const c = D.card(i, 'it'), e = D.card(i, 'en'); return D.fold(`${c.name} ${e.name} ${e.alt} ${e.num} ${e.num.replace(/^0+/, '')}`).includes(q); });
    g.set(sorted(l.map(i => ({ i, lang: st.lang, ref: refOf(i, st.lang) })), st.sort), keep !== false);
  };
  onChips(p, (k, v) => { st[k] = v; refresh(false); });
  $('input', p).oninput = e => { st.q = e.target.value; refresh(false); };
  actions(p, { back, sort: () => sortMenu(st.sort, ['set', 'high', 'low', 'name'], k => { st.sort = k; refresh(false); }) });
  refresh();
  return { el: p, refresh };
}

// --- Pokémon -------------------------------------------------------------------------------------
function monsOwned() {
  const m = new Map();
  for (const i of new Set(S.owned().map(o => o.i))) if (i >= 0) for (const d of D.dexOf(i)) m.set(d, (m.get(d) ?? 0) + 1);
  return m;
}
const mon = (d, n) => { const s = D.db.species[d - 1], t = D.byDex.get(d)?.length ?? 0; return html`<a class="tile mon ${n ? '' : 'miss'}" href="#/pokemon/${d}"><span class="no">#${String(d).padStart(4, '0')}</span><span class="pic" data-n="${s[1]}"><img src="${D.sprite(d)}" alt="" loading="lazy" decoding="async"></span><span class="n">${s[1]}</span><small>${n} / ${t}</small></a>`; };
function pokemonTab(h) {
  h.append(el('<div><div class="pick0"></div><div class="body"></div></div>'));
  let v = pref('monView', 'mine');
  const refresh = () => {
    const own = monsOwned(), gens = new Map();
    D.db.species.forEach((s, k) => { if (v === 'all' || own.has(k + 1)) (gens.get(s[0]) ?? gens.set(s[0], []).get(s[0])).push(k + 1); });
    $('.pick0', h).innerHTML = chips('v', [['mine', 'Mine'], ['all', 'All Pokémon']], v);
    $('.body', h).innerHTML = gens.size ? html`<div style="height:12px"></div>${[...gens].sort((a, b) => a[0] - b[0]).map(([g, l], i) => html`<details class="era" ${raw(v === 'mine' || i === 0 ? 'open' : '')}><summary><span>Generation ${g} <em>${D.regions[g - 1] ?? ''}${v === 'all' ? ` ${l.filter(d => own.has(d)).length}/${l.length}` : ''}</em></span>${icon('down')}</summary><div class="grid">${v === 'mine' || i === 0 ? l.map(d => mon(d, own.get(d) ?? 0)) : ''}</div></details>`)}` : empty('No Pokémon yet', 'Each Pokémon you own a card of appears here, sorted by generation.', scanBtn);
    $$('details', h).forEach((d, i) => d.addEventListener('toggle', () => { const b = $('.grid', d); if (d.open && !b.children.length) b.innerHTML = html`${[...gens].sort((a, b) => a[0] - b[0])[i][1].map(x => mon(x, own.get(x) ?? 0))}`; }));
  };
  onChips(h, (_, x) => { v = x; setPref('monView', v); refresh(); });
  return { refresh };
}
export function pokemonPage(d) {
  const s = D.db.species[d - 1];
  if (!s) return notFound('This Pokémon is not in the database.');
  const p = el(html`<main class="page" tabindex="-1">${topBar('')}<div class="scroll"><div class="hero" style="margin-top:0"><div><h1>${s[1]}</h1><p>#${String(d).padStart(4, '0')} · ${s[3]}<br><span class="cnt"></span></p></div><img src="${D.artwork(d)}" alt="" width="110" height="84"></div><div class="tools"><span class="f"></span></div></div></main>`);
  const all = D.byDex.get(+d) ?? [], g = grid($('.scroll', p), { tick: true, noLang: false }), st = { r: '', show: 'all', sort: 'recent' };
  const refresh = keep => {
    $('.cnt', p).textContent = `${plural(all.length, 'card')} · ${all.filter(i => S.ownedCount(D.cardKey(i))).length} owned`;
    $('.f', p).innerHTML = html`<span class="chips line">${chips('r', [['', 'All'], ['w', 'EN / IT'], ['j', 'JP']], st.r)}<button class="chip" data-act="own" aria-pressed="${String(st.show === 'own')}">Owned</button><button class="tool" data-act="sort">${st.sort === 'recent' ? 'Newest' : SORTS[st.sort]}${icon('down')}</button></span>`;
    let l = all.filter(i => (!st.r || D.setOf(i).r === st.r) && (st.show === 'all' || S.ownedCount(D.cardKey(i))));
    l = l.map(i => ({ i, lang: westLang(i), ref: refOf(i, westLang(i)), at: Date.parse(D.setOf(i).d) || 0 }));
    g.set(sorted(l, st.sort), keep !== false);
  };
  onChips(p, (k, v) => { st[k] = v; refresh(false); });
  actions(p, { back, own: () => { st.show = st.show === 'own' ? 'all' : 'own'; refresh(false); }, sort: () => menu('Sort by', [['recent', 'Newest'], ['high', SORTS.high], ['low', SORTS.low]].map(([k, t]) => [null, t, () => { st.sort = k; refresh(false); }, k === st.sort ? 'on' : ''])) });
  refresh();
  return { el: p, refresh };
}

// --- One collection ------------------------------------------------------------------------------
export function collectionPage(id) {
  if (!S.collection(id)) return notFound('This collection was deleted.');
  const p = el(html`<main class="page" tabindex="-1">${topBar('', html`<button class="round" data-act="menu" aria-label="Options">${icon('dots')}</button>`)}<div class="scroll"><div class="hero" style="margin-top:0"><div><h1 class="t"></h1><p class="cnt"></p></div></div><div class="tools"><button class="tool" data-act="add">${icon('plus')}Add cards</button><button class="tool" data-act="arrange">${icon('move')}<span>Arrange</span></button></div><div class="void"></div></div></main>`);
  const g = grid($('.scroll', p), { dim: true });
  let arr = false;
  const refresh = keep => {
    const c = S.collection(id);
    if (!c) return;
    $('.t', p).textContent = c.n;
    const own = c.items.filter(S.ownsRef).length;
    $('.cnt', p).textContent = `${plural(c.items.length, 'card')}${own < c.items.length ? ` · ${own} owned` : ''} · ${euro(colValue(c))}`;
    $('[data-act=arrange]', p).style.display = c.items.length > 1 ? '' : 'none';
    $('.void', p).innerHTML = c.items.length ? '' : empty('Nothing in here yet', 'Pick from your cards, or touch and hold any card in the app and choose “Put in a collection”.');
    g.set(c.items.map(r => ({ ...(S.group(r) ?? {}), ref: r, ...parseRef(r) })), keep !== false || arr);
  };
  arrange(g.el, () => arr, () => S.orderCollection(id, [...$$('.tile', g.el).map(t => t.dataset.ref), ...S.collection(id).items.filter(r => !$$('.tile', g.el).some(t => t.dataset.ref === r))]));
  actions(p, {
    back, menu: () => colMenu(id, back), add: () => pickSheet(id),
    arrange: b => { arr = !arr; b.classList.toggle('on', arr); $('span', b).textContent = arr ? 'Done' : 'Arrange'; g.el.classList.toggle('arrange', arr); if (arr) toast('Drag cards into the order you want'); },
  });
  refresh();
  return { el: p, refresh };
}
/** Drag and drop ordering that works with a finger or a mouse. */
function arrange(g, on, done) {
  let t, ghost, dx, dy, sc, raf, y = 0, moved;
  const frame = () => { const h = sc.getBoundingClientRect(); if (y < h.top + 70) sc.scrollTop -= 9; else if (y > h.bottom - 70) sc.scrollTop += 9; raf = requestAnimationFrame(frame); };
  g.addEventListener('click', e => on() && e.preventDefault(), true);
  g.addEventListener('pointerdown', e => {
    if (!on() || !(t = e.target.closest('.tile'))) return;
    e.preventDefault(); g.setPointerCapture(e.pointerId);
    const im = $('.pic', t), r = im.getBoundingClientRect();
    dx = e.clientX - r.left; dy = e.clientY - r.top; y = e.clientY; moved = false;
    ghost = el('<div class="ghost"></div>'); ghost.append(im.cloneNode(true)); Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: `${r.left}px`, top: `${r.top}px` });
    $('#layers').append(ghost); t.classList.add('held'); sc = g.closest('.scroll'); raf = requestAnimationFrame(frame); buzz();
  });
  g.addEventListener('pointermove', e => {
    if (!t) return;
    y = e.clientY; ghost.style.left = `${e.clientX - dx}px`; ghost.style.top = `${e.clientY - dy}px`;
    const o = document.elementFromPoint(e.clientX, e.clientY)?.closest('.tile');
    if (o && o !== t && o.parentElement === g) { const l = [...g.children]; g.insertBefore(t, l.indexOf(t) < l.indexOf(o) ? o.nextSibling : o); moved = true; }
  });
  const end = () => { if (!t) return; cancelAnimationFrame(raf); ghost.remove(); t.classList.remove('held'); t = null; if (moved) done(); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
}
function pickSheet(id) {
  const c = S.collection(id), sel = new Set(c.items), first = new Set(sel);
  const n = el(html`<div><h2 class="sheet-title">Add to ${c.n}</h2><label class="find" style="margin-bottom:14px">${icon('search')}<input type="search" placeholder="Search my cards" aria-label="Search my cards" autocomplete="off"></label><div class="grid pickgrid"></div><div class="foot"><button class="btn main wide" data-act="ok">Done</button></div></div>`);
  const s = sheet(n, { cls: 'tall', label: 'Add cards' });
  const draw = q => {
    const l = sorted(S.groups().filter(x => x.i >= 0 && (!q || D.fold(`${D.card(x.i, x.lang).name} ${D.card(x.i).name} ${D.setOf(x.i).n}`).includes(D.fold(q)))), 'recent');
    $('.grid', n).innerHTML = l.length ? html`${l.slice(0, 300).map(t => html`<button class="tile pick" data-act="t" data-ref="${t.ref}" aria-pressed="${String(sel.has(t.ref))}">${pic(t.i, t.lang)}<span class="n">${D.card(t.i, t.lang).name}</span></button>`)}` : html`<div style="grid-column:1/-1">${empty(q ? 'No match' : 'No cards yet', q ? 'Try another name.' : 'Scan or add some cards first, then group them here.')}</div>`;
  };
  $('input', n).oninput = e => draw(e.target.value.trim());
  actions(n, { t: b => { const r = b.dataset.ref; if (sel.has(r)) sel.delete(r); else sel.add(r); b.setAttribute('aria-pressed', sel.has(r)); }, ok: () => { const add = [...sel].filter(r => !first.has(r)), del = [...first].filter(r => !sel.has(r)); if (add.length) S.setInCollection(id, add, true); if (del.length) S.setInCollection(id, del, false); s.close(); } });
  draw('');
}

// --- One card ------------------------------------------------------------------------------------
export function cardPage(ref) {
  let { i, lang } = parseRef(ref);
  if (i < 0) return notFound('This card is not in the database any more.');
  if (!D.langsOf(i).includes(lang)) lang = D.langsOf(i)[0];
  const p = el(html`<main class="page cardpage" tabindex="-1"><div class="bg"></div><header class="bar-top"><button class="round" data-act="back" aria-label="Back">${icon('left')}</button><span style="flex:1"></span><button class="round" data-act="fav" aria-label="Favorite">${icon('heart')}</button><button class="round" data-act="more" aria-label="Options">${icon('dots')}</button></header><div class="scroll"></div></main>`);
  const sc = $('.scroll', p);
  let fin = S.group(ref)?.copies[0]?.fin ?? D.card(i, lang).finishes[D.price(i, 0).now ? 0 : Math.max(0, D.card(i).finishes.findIndex((_, k) => D.price(i, k).now))];
  const r = () => refOf(i, lang);
  const priceBox = () => {
    const x = D.price(i, D.finIndex(i, fin)), d = x.now && x.avg30 ? x.now - x.avg30 : 0, ja = D.isJa(i);
    return html`<div class="pricebox"><div><small>${fin} · Near Mint</small><div class="price">${x.now ? euro(x.now) : 'No price yet'}</div>${x.now && x.avg30 ? deltaText(d, x.avg30) : ''}</div><button class="addb" data-act="add" aria-label="Add to my cards">${icon('plus')}</button></div>
      <p class="note">${!x.now ? 'None of the free price sources list this card. The links below may help.' : x.usd ? 'TCGplayer market price, converted from dollars.' : `Cardmarket trend price${ja ? ' for the Japanese card' : D.langsOf(i).length > 1 ? ' for all languages together, so an Italian copy may sell for more or less' : ''}.${x.low ? ` Lowest offer ${euro(x.low)}.` : ''}`}</p>`;
  };
  const draw = () => {
    const c = D.card(i, lang), s = c.set, ls = D.langsOf(i), dex = D.dexOf(i), o = dex.length ? (D.byDex.get(dex[0]) ?? []).filter(k => k !== i && D.setOf(k).r === s.r).slice(0, 14) : [];
    $('.bg', p).innerHTML = D.image(i, lang) ? html`<img src="${D.image(i, lang)}" alt="">` : '';
    sc.innerHTML = html`<div class="big">${pic(i, lang, 'high', true)}</div><div class="name"><h1>${c.name}</h1><p>${c.alt && c.alt !== c.name ? html`${c.alt}<br>` : ''}${D.numberText(i)} ${D.numberText(i) ? '·' : ''} ${D.setName(s, lang)}</p></div>
      ${ls.length > 1 ? html`<div style="display:grid;justify-items:center;margin-bottom:18px">${chips('lang', ls.map(l => [l, D.LANG[l]]), lang)}</div>` : ''}
      <section class="box"><div class="pb">${priceBox()}</div>${c.finishes.length > 1 ? html`<div class="fins">${chips('fin', c.finishes.map((f, k) => [f, html`${f}<small>${D.price(i, k).now ? euro(D.price(i, k).now) : ''}</small>`]), fin)}</div>` : ''}</section>
      <div class="mine"></div>
      <section class="box"><h2>Card details</h2><dl class="facts">${[['Rarity', c.rarity], ['Expansion', html`<a href="#/set/${encodeURIComponent(s.id)}">${D.setName(s, lang)} ›</a>`], ['Released', fmtDate(s.d)], ['Card number', D.numberText(i)], ['Language', D.LANG[lang]], ['Illustrator', c.illustrator], ['Finishes', c.finishes.join(', ')]].filter(x => x[1]).map(([a, b]) => html`<div><dt>${a}</dt><dd>${b}</dd></div>`)}</dl></section>
      ${o.length ? html`<h2 class="sub"><a href="#/pokemon/${dex[0]}">Other ${D.db.species[dex[0] - 1][1]} cards ›</a></h2><div class="strip">${o.map(k => tile({ i: k, lang: westLang(k), ref: refOf(k, westLang(k)) }, { tick: true, noLang: true }))}</div>` : ''}
      <section class="box" style="margin-top:16px"><h2>Marketplaces</h2>${links(i, lang).map(([n, sub, u]) => html`<a class="line" href="${u}" target="_blank" rel="noopener noreferrer"><span>${n}<small>${sub}</small></span>${icon('out')}</a>`)}</section>`;
    tilt($('.big .pic', p)); mine();
  };
  const mine = () => {
    const l = S.owned().filter(o => o.i === i), t = l.reduce((a, o) => a + S.valueOf(o), 0), f = $('[data-act=fav]', p);
    $('.mine', p).innerHTML = l.length ? html`<section class="box"><h2>Your cards <span style="color:var(--dim);font-weight:500">${euro(t)}</span></h2>${l.map(o => html`<button class="line" data-act="edit" data-id="${o.uid}"><span>${o.qty > 1 ? `${o.qty} × ` : ''}${o.fin}, ${D.LANG[o.lang]}<small>${condName(o.cond)}${o.paid != null ? html` · paid ${euro(o.paid)} ${S.valueOf(o) ? profit(S.valueOf(o) - o.paid * o.qty) : ''}` : ''}</small></span><span class="num">${euroOr(S.valueOf(o))}</span>${icon('right')}</button>`)}</section>` : '';
    const on = S.isFav(r()); f.setAttribute('aria-pressed', on); $('svg', f).style.cssText = on ? 'fill:var(--fav);color:var(--fav)' : '';
  };
  const profit = d => html`<span class="${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '−'}${euro(Math.abs(d))}</span>`;
  onChips(sc, (k, v) => { if (k === 'fin') { fin = v; $('.pb', p).innerHTML = priceBox(); } else { lang = v; setPref('lang', v); history.replaceState(history.state, '', cardHref(r())); const t = sc.scrollTop; draw(); sc.scrollTop = t; } });
  actions(p, {
    back, add: () => addSheet(i, lang, null), fav: () => { toast(S.toggleFav(r()) ? 'Added to favorites' : 'Removed from favorites'); buzz(); },
    edit: b => addSheet(i, lang, S.owned().find(o => o.uid === b.dataset.id)), more: () => quick(r()),
  });
  draw();
  return { el: p, refresh: mine };
}
function links(i, lang) {
  const c = D.card(i, 'en'), s = c.set, n = D.numberText(i), e = encodeURIComponent, ja = D.isJa(i);
  const word = { en: 'english', it: 'italiano', ja: 'japanese' }[lang], q = `${D.card(i, lang === 'it' ? 'it' : 'en').name} ${n || s.n} pokemon ${word}`;
  return [
    ['Cardmarket', 'Offers in Europe', `https://www.cardmarket.com/en/Pokemon/Products/Search?searchString=${e(`${c.name}${ja ? '' : ` ${s.n}`}`)}`],
    ['eBay', 'For sale now', `https://www.ebay.it/sch/i.html?_nkw=${e(q)}`],
    ['eBay sold', 'What it really sold for', `https://www.ebay.it/sch/i.html?_nkw=${e(q)}&LH_Sold=1&LH_Complete=1`],
    c.tcgplayer && ['TCGplayer', 'United States', `https://www.tcgplayer.com/product/${c.tcgplayer}`],
  ].filter(Boolean);
}
function tilt(c) {
  const f = e => { const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; c.classList.add('live'); c.style.cssText = `--ry:${(x - .5) * 22}deg;--rx:${(.5 - y) * 16}deg;--gx:${(1 - x) * 130 - 15}%`; };
  const off = () => { c.classList.remove('live'); c.style.cssText = ''; };
  c.addEventListener('pointerdown', f); c.addEventListener('pointermove', f);
  for (const n of ['pointerup', 'pointercancel', 'pointerleave']) c.addEventListener(n, off);
}

// --- Search --------------------------------------------------------------------------------------
export function searchPage() {
  const p = el(html`<main class="page" tabindex="-1"><header class="bar-top"><label class="find">${icon('search')}<input type="search" placeholder="Name, set or number" aria-label="Search all cards" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false"><button class="ib" data-act="x" aria-label="Clear" hidden>${icon('close')}</button></label></header>
    <div class="scroll" style="padding-bottom:calc(110px + var(--bot))"><div class="f" style="margin:6px 0 14px"></div><div class="void"></div></div>${dock('search')}</main>`);
  const g = grid($('.scroll', p), { tick: true }), inp = $('input', p);
  let q = '', reg = pref('searchReg', ''), id;
  const refresh = keep => {
    $('.f', p).innerHTML = chips('r', [['', 'All'], ['w', 'English / Italian'], ['j', 'Japanese']], reg);
    $('[data-act=x]', p).hidden = !q;
    const l = q ? D.search(q, reg) : [];
    $('.void', p).innerHTML = !q ? empty('Find any card', 'Try “pikachu 151”, “charizard 199” or “リザードン”. Pokémon names work in English, Italian and Japanese.') : l.length ? '' : empty('No cards found', 'Check the spelling, or search with just the name or just the number.');
    g.set(l.map(i => ({ i, lang: westLang(i), ref: refOf(i, westLang(i)) })), keep !== false);
  };
  inp.oninput = () => { clearTimeout(id); id = setTimeout(() => { q = inp.value.trim(); refresh(false); $('.scroll', p).scrollTop = 0; }, 140); };
  inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
  onChips(p, (_, v) => { reg = v; setPref('searchReg', v); refresh(false); });
  actions(p, { x: () => { inp.value = q = ''; refresh(false); inp.focus(); } });
  refresh();
  return { el: p, refresh, shown: () => { if (!q && matchMedia('(hover: hover)').matches) inp.focus(); } };
}

// --- Value over time -----------------------------------------------------------------------------
export function valuePage() {
  const p = el(html`<main class="page" tabindex="-1">${topBar('Value')}<div class="scroll"></div></main>`);
  actions(p, { back });
  const refresh = () => {
    const t = S.totals(), h = S.history(), top = sorted(S.groups().filter(x => x.i >= 0), 'high').slice(0, 12), d = t.paidNow - t.paid;
    $('.scroll', p).innerHTML = html`<div style="margin:8px 0 18px"><span class="total">${euro(t.now)}</span>${t.qty ? deltaText(t.change, t.now - t.change) : ''}</div>
      <section class="set-sec"><h2>Over time</h2>${h.length > 1 ? html`<div class="chart"></div>` : html`<p>The app notes your total each day you open it. The chart appears from the second day.</p>`}</section>
      ${t.hasPaid ? html`<section class="set-sec"><h2>Profit and loss</h2><p>Only cards where you entered the price you paid.</p><dl class="facts" style="margin-top:6px"><div><dt>Paid</dt><dd class="num">${euro(t.paid)}</dd></div><div><dt>Worth now</dt><dd class="num">${euro(t.paidNow)}</dd></div><div><dt>Difference</dt><dd class="num ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '+' : '−'}${euro(Math.abs(d))}</dd></div></dl></section>` : ''}
      ${top.length ? html`<h2 class="sub">Most valuable</h2><div class="grid">${top.map(x => tile(x))}</div>` : empty('Nothing to add up yet', 'Your total appears here once you add a card.', scanBtn)}`;
    if (h.length > 1) chart($('.chart', p), h);
  };
  refresh();
  return { el: p, refresh, shown: refresh };
}
function chart(box, all) {
  const h = all.slice(-365), W = box.clientWidth || 340, H = 190, B = 22, T = 14, t0 = Date.parse(h[0].day), t1 = Date.parse(h.at(-1).day), vs = h.map(x => x.v);
  let lo = Math.min(...vs), hi = Math.max(...vs); const padv = (hi - lo || hi * .1 || 100) * .12; lo = Math.max(0, lo - padv); hi += padv;
  const X = d => (Date.parse(d) - t0) / (t1 - t0 || 1) * W, Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - B - T), pts = h.map(x => [X(x.day), Y(x.v)]);
  const line = pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(''), day = d => fmtDate(d, { day: 'numeric', month: 'short' }), mid = (lo + hi) / 2;
  box.innerHTML = html`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Total value from ${day(h[0].day)} (${euro(vs[0])}) to ${day(h.at(-1).day)} (${euro(vs.at(-1))})">${[hi - padv * .5, mid].map(v => html`<line x1="0" x2="${W}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="0" y="${Y(v) - 5}">${euro(Math.round(v))}</text>`)}<line x1="0" x2="${W}" y1="${H - B}" y2="${H - B}" stroke="var(--s3)"/>
    <path d="${line}L${W} ${H - B}L0 ${H - B}Z" fill="var(--own)" opacity=".12"/><path d="${line}" fill="none" stroke="var(--own)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="4" fill="var(--own)" stroke="var(--s1)" stroke-width="2"/>
    <text x="0" y="${H - 5}">${day(h[0].day)}</text><text x="${W}" y="${H - 5}" text-anchor="end">${day(h.at(-1).day)}</text><g class="cur" visibility="hidden"><line y1="${T}" y2="${H - B}" stroke="var(--dim)"/><circle r="5" fill="var(--own)" stroke="var(--s1)" stroke-width="2"/></g></svg><div class="tipbox" hidden></div>`;
  const cur = $('.cur', box), tip = $('.tipbox', box);
  const mv = e => { const x = e.clientX - box.getBoundingClientRect().left; let k = 0; pts.forEach((q, i) => { if (Math.abs(q[0] - x) < Math.abs(pts[k][0] - x)) k = i; }); const [px, py] = pts[k]; cur.setAttribute('visibility', 'visible'); $('line', cur).setAttribute('x1', px); $('line', cur).setAttribute('x2', px); $('circle', cur).setAttribute('cx', px); $('circle', cur).setAttribute('cy', py); tip.hidden = false; tip.innerHTML = html`${euro(h[k].v)}<small>${day(h[k].day)} · ${plural(h[k].n, 'card')}</small>`; tip.style.left = `${Math.max(52, Math.min(W - 52, px))}px`; };
  box.onpointermove = box.onpointerdown = mv; box.onpointerleave = () => { cur.setAttribute('visibility', 'hidden'); tip.hidden = true; };
}

// --- Settings ------------------------------------------------------------------------------------
export function settingsPage() {
  const p = el(html`<main class="page" tabindex="-1">${topBar('Settings')}<div class="scroll" style="padding-top:8px"></div></main>`);
  const refresh = () => {
    if (p.contains(document.activeElement) && document.activeElement.matches('input')) return;
    const s = sync.status(), n = S.totals().qty;
    $('.scroll', p).innerHTML = html`<section class="set-sec"><h2>GitHub backup</h2>${s.on ? html`<div class="state ${s.error ? 'bad' : ''}"><i></i><span>${s.error || (s.busy ? 'Saving…' : s.at ? `Saved ${new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'Connected')}</span></div><p>Changes are saved to a secret gist on your GitHub account. Connect another device with the same kind of token to see the same cards there.</p><div class="row2" style="margin-top:14px"><button class="btn" data-act="now">Sync now</button><button class="btn" data-act="off">Disconnect</button></div>`
      : html`<p>Keeps a copy of your collection in a secret gist on your GitHub account, so a lost phone does not mean lost cards. A secret gist is hidden from search, but anyone who has its link can read it.</p><ol><li><a href="https://github.com/settings/tokens/new?scopes=gist&description=Cardex%20backup" target="_blank" rel="noopener">Create a GitHub token</a>. Only “gist” should be ticked.</li><li>For expiration, pick how long it should work, then tap Generate token.</li><li>Copy the token and paste it here.</li></ol><form><input class="field" name="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ghp_…" aria-label="GitHub token"><button class="btn main wide">Connect</button></form><p style="margin-top:12px">The token stays on this device and is only sent to GitHub.</p>`}</section>
      <section class="set-sec"><h2>Backup file</h2><p>${n ? `${plural(n, 'card')} on this device.` : 'No cards on this device yet.'} A file works without any account.</p><div class="row2" style="margin-top:14px"><button class="btn" data-act="save">${icon('file')}Save file</button><button class="btn" data-act="load">Restore</button></div><input type="file" accept=".json,application/json" hidden></section>
      ${standalone() ? '' : html`<section class="set-sec"><h2>Put it on your Home Screen</h2><p>${/iPhone|iPad/.test(navigator.userAgent) ? 'In Safari, tap Share, then “Add to Home Screen”. It opens full screen, works offline, and iPhone will not clear your cards after a week without use. Do this before adding cards: the Home Screen app keeps its own separate storage.' : 'Open the browser menu and choose “Install app” or “Add to Home screen”. It then opens full screen and works offline.'}</p></section>`}
      <section class="set-sec"><h2>Prices and cards</h2><p>${D.db.cards.length.toLocaleString()} cards in ${D.db.sets.length} sets. Prices from ${fmtDate(D.db.at, { dateStyle: 'medium' })}, refreshed daily. Card data and pictures come from TCGdex, prices from Cardmarket and TCGplayer.</p><p style="margin-top:8px">A personal fan project, not connected to Nintendo or The Pokémon Company.</p></section>
      <section class="set-sec"><h2>Start over</h2><p>Deletes every card, collection and favorite${s.on ? ', here and in the GitHub backup' : ' on this device'}.</p><button class="btn danger wide" data-act="wipe">Delete everything</button></section>`;
    const f = $('form', p);
    if (f) f.onsubmit = async e => { e.preventDefault(); const t = f.tok.value.trim(), b = $('button', f); if (!t) return f.tok.focus(); b.disabled = true; b.textContent = 'Connecting…'; document.activeElement.blur(); const err = await sync.connect(t); if (err) { b.disabled = false; b.textContent = 'Connect'; toast(err); } else { toast('Backup is on'); refresh(); } };
    $('input[type=file]', p).onchange = async e => { try { const d = JSON.parse(await e.target.files[0].text()); if (!S.validBackup(d)) throw 0; S.mergeData(d); toast('Backup restored'); } catch { toast('That file is not a Cardex backup'); } };
  };
  actions(p, {
    back, now: () => sync.now(true), load: () => $('input[type=file]', p).click(),
    off: async () => { if (await ask({ title: 'Disconnect the backup?', text: 'Your cards stay on this device and the last copy stays on GitHub. New changes will not be saved there.', ok: 'Disconnect' })) { sync.disconnect(); refresh(); } },
    save: async () => { const f = new File([JSON.stringify(S.exportData())], `cardex-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' }); if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} } else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); } },
    wipe: async () => { if (await ask({ title: 'Delete everything?', text: 'All your cards, collections and favorites will be gone. This cannot be undone.', ok: 'Delete everything', danger: true })) { S.wipe(); toast('Everything was deleted'); } },
  });
  sync.onStatus(() => p.isConnected && refresh());
  refresh();
  return { el: p, refresh };
}
export const standalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;

export function notFound(t) {
  const p = el(html`<main class="page" tabindex="-1">${topBar('')}<div class="scroll">${empty('Not found', t)}</div></main>`);
  actions(p, { back });
  return { el: p, refresh() {} };
}
