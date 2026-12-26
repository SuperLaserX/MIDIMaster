// A long drop-down list with a search line. The browser's own list of 128 programs or 1 000 waves is slow to go
// through, so a list of more than UX.listSearch choices opens as a panel: a search line at its top, and under it every
// choice, numbers and names in columns. It is the same <select>: the choice is set in it and it says so with its own
// 'input' and 'change', so every page works as before, and lists that fill themselves late (selectField lazy,
// views/lazyselect.js) are filled first by their own handlers.
//
// The mouse button, Space, F4 and Alt + Down open the panel; a letter or a digit typed on the list opens it with that
// character in the search line. The arrow keys on the closed list step through the choices as the browser does it.
// A touch opens the list of the phone or tablet, which is made for fingers. A list with data-plain keeps the browser's.
//
// longLists(limit)      once per page: lists over `limit` choices open so (0: none)
// fits(label, text)     true when the choice fits the text typed; bestOf(): the index of the one that fits best

import { h } from './dom.js';
import { icon } from './icons.js';
import { plain, queryOf, score } from './palette.js';

const NUMBERED = /^([A-Za-z]{0,3}[-:.]?\d[\w.:-]*?)[:.]?\s+(\S.*)$/;
const PAGE = 10; // choices per Page key

/** "012: Strings" as [number, name], or null when the text does not start with a number. */
export function numberAndName(label) {
  const m = NUMBERED.exec(String(label));
  return m ? [m[1], m[2]] : null;
}

/** What is searched, prepared once per choice. */
const entryOf = (label) => ({ label: String(label), number: plain(numberAndName(label)?.[0] ?? '') });
const bare = (s) => s.replace(/^0+(?=\d)/, '');

/** How well a choice fits: 0 not at all, 6 its number is the number typed, else as the search of the page (score). */
function rank(entry, query) {
  if (query.words.length === 1 && /^\d+$/.test(query.words[0]) && bare(entry.number) === bare(query.words[0])) return 6;
  return score(entry, query);
}
export const fits = (label, text) => { const q = queryOf(text); return !q.words.length || rank(entryOf(label), q) > 0; };
export function bestOf(labels, text) {
  const q = queryOf(text);
  let best = -1, top = 0;
  labels.forEach((l, i) => { const r = rank(entryOf(l), q); if (r > top) { top = r; best = i; } });
  return best;
}

let open = null;
/** The panel that is open, or null. */
export const openList = () => open;

const nameOf = (sel) => sel.getAttribute('aria-label') || [...(sel.labels || [])].map((l) => l.textContent.trim()).find(Boolean)
  || sel.closest?.('.pfield')?.querySelector?.('.p-label')?.textContent.trim() || sel.title || 'List';

/** Open the panel of `sel`. text: what the search line starts with. */
export function openLongList(sel, text = '') {
  open?.close(false);
  const name = nameOf(sel);
  const rows = []; // {o, entry, el, on}
  const list = h('div.ll-list', { id: 'll-list', role: 'listbox', 'aria-label': name });
  const all = [...sel.options];
  const numbered = all.filter((o) => numberAndName(o.label || o.textContent)).length > all.length * 0.8;
  let group = null;
  const heads = []; // the headings of a grouped list, each with its rows
  for (const o of all) {
    const label = o.label || o.textContent;
    const parent = o.parentNode?.tagName === 'OPTGROUP' ? o.parentNode : null;
    if (parent && parent !== group) { heads.push({ el: h('div.ll-head', { role: 'presentation' }, parent.label), rows: [] }); list.append(heads.at(-1).el); }
    group = parent;
    const parts = numbered ? numberAndName(label) : null;
    const off = o.disabled || !!parent?.disabled;
    const row = { o, off, entry: entryOf(label), on: true };
    row.el = h('div.ll-row', { role: 'option', id: `ll-${rows.length}`, 'aria-selected': 'false', 'aria-disabled': off ? 'true' : null, dataset: { i: String(rows.length) } },
      parts ? [h('span.ll-no', parts[0]), h('span.ll-name', parts[1])] : h('span.ll-name', label));
    if (parent) heads.at(-1).rows.push(row);
    if (o.selected) row.el.classList.add('now');
    rows.push(row);
    list.append(row.el);
  }
  const input = h('input.ll-input', { type: 'text', value: text, placeholder: `Search ${rows.length} choices`, 'aria-label': `${name}: search`, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'll-list', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false' });
  const said = h('div.ll-said', { role: 'status' });
  const none = h('div.ll-none', { hidden: true }, 'Nothing found. Use fewer words, or a part of the name.');
  const panel = h('div.longlist' + (numbered ? '.numbered' : ''), { popover: 'manual' }, h('div.ll-top', icon('magnifying-glass'), input), list, none, said);

  let at = -1;
  function pick(i, scroll = 'nearest') {
    rows[at]?.el.setAttribute('aria-selected', 'false');
    at = i;
    const row = rows[at];
    if (!row) { input.removeAttribute('aria-activedescendant'); return; }
    row.el.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.el.id);
    if (scroll) row.el.scrollIntoView?.({ block: scroll });
  }
  /** n choices further among those shown; at the ends it stays. */
  function step(n) {
    const shown = rows.map((r, i) => (r.on ? i : -1)).filter((i) => i >= 0);
    if (!shown.length) return;
    const k = shown.indexOf(at);
    pick(shown[Math.max(0, Math.min(shown.length - 1, (k < 0 ? 0 : k) + n))]);
  }
  function filter() {
    const q = queryOf(input.value), typed = q.words.length > 0;
    let n = 0, best = -1, top = 0;
    rows.forEach((r, i) => {
      const fit = typed ? rank(r.entry, q) : 1;
      const on = fit > 0;
      if (on) { n += 1; if (typed && !r.off && fit > top) { top = fit; best = i; } }
      if (on !== r.on) { r.on = on; r.el.hidden = !on; }
    });
    for (const g of heads) g.el.hidden = !g.rows.some((r) => r.on);
    none.hidden = n > 0;
    said.textContent = typed ? (n ? `${n} of ${rows.length}` : 'Nothing found') : '';
    pick(typed ? best : rows.findIndex((r) => r.o.selected), typed ? 'nearest' : 'center');
  }
  function place() {
    const b = sel.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight;
    const below = vh - b.bottom - 12, above = b.top - 12;
    const up = below < 260 && above > below;
    const w = Math.min(vw - 16, Math.max(b.width, 280));
    Object.assign(panel.style, { width: `${w}px`, left: `${Math.max(8, Math.min(b.left, vw - w - 8))}px`, maxHeight: `${Math.min(460, Math.max(160, up ? above : below))}px`, top: up ? 'auto' : `${b.bottom + 4}px`, bottom: up ? `${vh - b.top + 4}px` : 'auto' });
  }
  function close(focus = true) {
    if (open !== me) return;
    open = null;
    clearInterval(watch);
    window.removeEventListener('resize', leave);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('scroll', moved, true);
    panel.remove();
    sel.removeAttribute('aria-expanded');
    if (focus && sel.isConnected !== false) sel.focus?.({ preventScroll: true });
  }
  function choose(i) {
    const row = rows[i];
    if (!row || row.off) return;
    close();
    if (row.o.selected) return; // the choice it had: nothing changed
    sel.value = row.o.value;
    row.o.selected = true; // (two choices can have the same value)
    for (const type of ['input', 'change']) sel.dispatchEvent(new Event(type, { bubbles: true }));
  }
  const leave = () => close(false);
  const outside = (ev) => { if (!panel.contains(ev.target)) close(false); };
  const moved = (ev) => { if (!panel.contains(ev.target)) close(false); }; // the page scrolls: the list is no longer under its control
  list.addEventListener('pointermove', (ev) => { const i = Number(ev.target.closest?.('.ll-row')?.dataset.i ?? -1); if (i >= 0 && i !== at) pick(i, null); });
  list.addEventListener('mousedown', (ev) => ev.preventDefault()); // the search line keeps the focus
  list.addEventListener('click', (ev) => { const i = Number(ev.target.closest?.('.ll-row')?.dataset.i ?? -1); if (i >= 0) choose(i); });
  input.addEventListener('input', filter);
  panel.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // (no key of the page while the list is open)
    if (ev.isComposing) return;
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: PAGE, PageUp: -PAGE }[ev.key];
    if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) { ev.preventDefault(); close(); }
    else if (by) { ev.preventDefault(); step(by); }
    else if ((ev.key === 'Home' || ev.key === 'End') && (ev.ctrlKey || !input.value)) { ev.preventDefault(); step(ev.key === 'Home' ? -rows.length : rows.length); }
    else if (ev.key === 'Enter') { ev.preventDefault(); choose(at); }
    else if (ev.key === 'Escape' || ev.key === 'F4') { ev.preventDefault(); close(); }
    else if (ev.key === 'Tab') close(); // (the focus goes on from the list itself)
  });
  // a page that is drawn again (a sound arrived) takes the list away: the panel goes with it
  const watch = setInterval(() => { if (sel.isConnected === false) close(false); }, 300);
  watch.unref?.();
  const me = { sel, panel, input, close, choose, shown: () => rows.filter((r) => r.on).map((r) => r.entry.label), at: () => rows[at]?.entry.label ?? null };
  open = me;
  (sel.closest?.('wa-dialog, dialog') || document.body).append(panel); // (over a dialog only what is in it can be used)
  place();
  panel.showPopover?.();
  sel.setAttribute('aria-expanded', 'true');
  window.addEventListener('resize', leave);
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('scroll', moved, true);
  input.focus?.({ preventScroll: true });
  input.setSelectionRange?.(text.length, text.length);
  filter();
  return me;
}

/** Lists of more than `limit` choices open with a search line, on every page and in every dialog. Returns off(). */
export function longLists(limit) {
  if (!(limit > 0)) return () => {};
  const isLong = (sel) => sel?.tagName === 'SELECT' && !sel.disabled && !sel.multiple && !(sel.size > 1) && sel.dataset?.plain === undefined && sel.options.length > limit;
  let touch = false;
  const pointer = (ev) => { touch = ev.pointerType === 'touch'; };
  const press = (ev) => {
    if (ev.defaultPrevented || ev.button || touch || !isLong(ev.target)) return;
    ev.preventDefault(); // (not the browser's list)
    openLongList(ev.target);
  };
  // the panel closes with a press outside it, which can be the press on its own list: that one only closes it
  let closing = null;
  const before = (ev) => { closing = open?.sel === ev.target ? ev.target : null; };
  const down = (ev) => { if (closing && ev.target === closing) { closing = null; ev.preventDefault(); ev.target.focus?.(); return; } press(ev); };
  const key = (ev) => {
    if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || !isLong(ev.target)) return;
    const letter = !ev.altKey && ev.key.length === 1 && ev.key !== ' ';
    if (!letter && ev.key !== ' ' && ev.key !== 'F4' && !(ev.altKey && ev.key === 'ArrowDown')) return;
    ev.preventDefault();
    openLongList(ev.target, letter ? ev.key : '');
  };
  // on the window, after the handlers of the list itself (a late list fills itself) and of its page
  window.addEventListener('pointerdown', before, true);
  window.addEventListener('pointerdown', pointer);
  window.addEventListener('mousedown', down);
  window.addEventListener('keydown', key);
  return () => {
    window.removeEventListener('pointerdown', before, true);
    window.removeEventListener('pointerdown', pointer);
    window.removeEventListener('mousedown', down);
    window.removeEventListener('keydown', key);
  };
}
