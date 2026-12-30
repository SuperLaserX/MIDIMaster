// The first content of the page: Recent, My devices and Continue, drawn from what this browser keeps, while the device
// list (the large files) still loads. It imports only small files; js/shell/home.js draws the whole page in its place.
// The theme is set here too, so that a light page does not start dark.

import { Settings, recentDevices, pinnedDevices, continueTarget, startCards } from '../core/settings.js';
import { applyTheme } from '../core/theme.js';
import { UX } from '../core/ux.js';

/** A small element maker: core/ui/dom.js would bring more files. */
function el(tag, cls, ...children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children.filter(Boolean));
  return e;
}
function icon(name) {
  const e = el('wa-icon');
  e.setAttribute('name', name);
  e.setAttribute('aria-hidden', 'true');
  return e;
}

/** The line that something loads. */
function loading(text) {
  const e = el('div', 'boot-line', el('span', 'spinner'), el('span', '', text));
  e.setAttribute('role', 'status');
  return e;
}

/**
 * What to draw: {opening: model} for the page of a device, {recent, pinned, go, counts} for the front page (cards
 * {id, maker, model, type}; go: the Continue button's {hash, text}, or null), or null for any other page.
 */
export function earlyContent(hash, { demo = false, ux = UX } = {}) {
  const { cards, counts } = startCards();
  const card = (id) => (cards[id] && typeof cards[id].model === 'string' ? { id, ...cards[id] } : null);
  // an engine stands as its unit, once (devices/engines.js; keepStartCards wrote the unit's id on its card)
  const list = (ids) => { const seen = new Set(); return (Array.isArray(ids) ? ids.map(card).filter(Boolean) : []).map((c) => ({ ...c, id: c.unit || c.id })).filter((c) => !seen.has(c.id) && seen.add(c.id)); };
  const [first, id] = String(hash || '').replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  if (first === 'd') return { opening: card(id)?.model || '' };
  if (first) return null;
  const to = continueTarget({ demo, resume: ux.resumeLastPage });
  const dev = to ? card(to.id) : null;
  if (ux.start === 'open' && dev) return { opening: dev.model };
  return {
    counts, pinned: list(pinnedDevices()), recent: list(recentDevices()),
    go: dev ? { id: dev.id, hash: `#/d/${dev.id}${to.page ? `/${to.page}` : ''}`, text: `Continue: ${dev.full || dev.model}${to.label ? `, ${to.label}` : ''}` } : null,
  };
}

/** Draw it in `view`, in the classes and the order of the front page. go(hash): opens a page (the shell reads it). */
export function drawEarly(view, content, go) {
  if (!content) return false;
  const open = (hash, model) => { view.replaceChildren(loading(`Opening the ${model}`)); go(hash); };
  if (content.opening !== undefined) { view.replaceChildren(loading(content.opening ? `Opening the ${content.opening}` : 'Opening the device')); return true; }
  if (!content.recent.length && !content.pinned.length) return false;
  const card = (d) => {
    const b = el('button', 'dev-card', el('div', 'dev-maker', d.maker), el('div', 'dev-model', el('span', '', d.model)), el('div', 'dev-type', d.type));
    b.type = 'button';
    b.addEventListener('click', () => open(`#/d/${d.id}`, d.model));
    return el('div', 'dev-pin-wrap', b);
  };
  const box = (name, title, list, more) => (list.length ? el('div', '', el('div', 'card col',
    el('div', 'card-head-row', el('span', 'card-title', icon(name), el('h2', '', title))), more, el('div', 'dev-grid', ...list.map(card)))) : null);
  let next = null;
  if (content.go) {
    const b = el('button', 'btn primary continue', icon('arrow-right'), content.go.text);
    b.type = 'button';
    b.addEventListener('click', () => open(content.go.hash, content.recent[0].model));
    next = el('div', 'row', b);
  }
  view.replaceChildren(el('div', 'home',
    el('header', 'hero', el('h1', '', 'Devices'), el('div', 'sub', content.counts || ' ')),
    el('div', 'home-top', box('star', 'My devices', content.pinned), box('clock-rotate-left', 'Recent', content.recent, next)),
    loading('Loading the device list')));
  return true;
}

if (typeof document !== 'undefined' && typeof location !== 'undefined') {
  try {
    applyTheme(new Settings().value);
    const view = document.getElementById('view');
    if (view?.querySelector('.boot-line')) drawEarly(view, earlyContent(location.hash, { demo: new URLSearchParams(location.search).has('demo') }), (hash) => { location.hash = hash; });
  } catch (err) { console.error(err); } // (the page itself follows, whatever happens here)
}
