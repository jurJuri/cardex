// Start-up and navigation. Screens are kept in a stack, so going back keeps your place.
import { loadData } from './data.js';
import { loadStore, onChange, dailySnapshot } from './store.js';
import * as V from './views.js';
import * as sync from './sync.js';
import { $, el, html, closeSheets, sheetOpen, toast } from './ui.js';

const app = $('#app'), stack = [];
const routes = [
  [/^#\/set\/(.+)$/, m => V.setPage(decodeURIComponent(m[1]))],
  [/^#\/pokemon\/(\d+)$/, m => V.pokemonPage(+m[1])],
  [/^#\/collection\/(.+)$/, m => V.collectionPage(m[1])],
  [/^#\/card\/(.+)$/, m => V.cardPage(decodeURIComponent(m[1]))],
  [/^#\/search$/, () => V.searchPage()], [/^#\/value$/, () => V.valuePage()], [/^#\/settings$/, () => V.settingsPage()],
];
const isHome = h => !h || h === '#' || h === '#/';

function show(page, hash) {
  page.hash = hash; page.depth = history.state?.d ?? 0;
  stack.at(-1)?.el.setAttribute('inert', '');
  if (stack.length && booted) page.el.classList.add('push');
  app.append(page.el); stack.push(page);
  page.el.addEventListener('animationend', () => page.el.classList.remove('push'), { once: true });
  page.el.focus?.({ preventScroll: true }); page.shown?.();
}
function popTo(n) {
  stack.splice(n).reverse().forEach((p, i) => { if (i) return p.el.remove(); p.el.classList.remove('push'); p.el.classList.add('pop'); setTimeout(() => p.el.remove(), 260); });
  const t = stack.at(-1);
  t.el.removeAttribute('inert');
  if (t.dirty) { t.dirty = false; t.refresh(); }
  t.shown?.();
}
let scan = null, depth = 0, booted = false;
async function route() {
  const h = location.hash;
  // state.in marks pages opened from inside the app, so Back knows where it may go.
  if (history.state?.d == null) history.replaceState({ d: ++depth, in: stack.length > 0 }, '');
  else depth = history.state.d;
  if (sheetOpen()) closeSheets();
  if (scan && h !== '#/scan') { scan.close(); scan = null; }
  if (!stack.length) { const home = V.home(); show(home, '#/'); if (isHome(h)) return; }
  if (h === '#/scan') { if (!scan) { scan = {}; const m = await import('./scan.js'); if (location.hash === '#/scan') scan = m.openScanner(); else scan = null; } return; }
  if (isHome(h)) { if (stack.length > 1) popTo(1); return; }
  const at = stack.findIndex(p => p.hash === h && p.depth === history.state.d);
  if (at >= 0) { if (at < stack.length - 1) popTo(at + 1); return; }
  if (h === '#/search' && stack.length > 1) { const s = stack.findIndex(p => p.hash === h); if (s >= 0) { popTo(s + 1); return; } }
  for (const [re, f] of routes) { const m = h.match(re); if (m) return show(f(m), h); }
  location.replace('#/');
}

let queued = false;
onChange(() => {
  if (queued) return; queued = true;
  requestAnimationFrame(() => { queued = false; stack.forEach((p, i) => { if (i === stack.length - 1) p.refresh(); else p.dirty = true; }); });
});
addEventListener('storefail', () => toast('Could not save on this device. Is the storage full?'));

async function start() {
  try {
    await Promise.all([loadData(), loadStore()]);
  } catch (e) {
    console.error(e);
    app.replaceChildren(el(html`<div class="boot"><img src="icons/icon.svg" alt="" width="72" height="72"><p>The card database could not be loaded. Check your connection and try again.</p><button class="btn main" onclick="location.reload()">Try again</button></div>`));
    return;
  }
  app.textContent = '';
  V.longPress(app);
  dailySnapshot();
  addEventListener('hashchange', route);
  await route();
  booted = true;
  sync.now();
  if ('serviceWorker' in navigator && !/^(localhost|127\.)/.test(location.hostname) || new URLSearchParams(location.search).has('sw')) {
    // On the very first visit the card list arrives before the offline helper runs, so store it now.
    const keep = () => { const u = JSON.parse(localStorage.getItem('dataUrls') || '[]'); if (u[1]) [`data/catalog.json${u[0]}`, `data/prices.json${u[1]}`].forEach(x => fetch(x).catch(() => {})); };
    if (!navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener('controllerchange', keep, { once: true });
    navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
  }
}
start();
