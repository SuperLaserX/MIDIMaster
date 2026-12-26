// The search over everything (Ctrl+K): one box, and under it what fits the words typed, in groups. The shell gives the
// items (js/shell/search.js); this file has the matching and the box.
//
// A setting has its place in parts, and goes by them (settingCost): `parts: {card, tab, page}`, `also`: other words for
// what it does ("VDF" is a filter), `extra`: how far it is from what most people look for, `aside`: the same,
// for a setting of an effect or a controller (left out when a word typed names its card), `series`: the same setting
// again (of another tone, operator, step): the first of them goes before other settings, the rest after.
//
// An item: {group, label, where, icon, names: [other names], words: 'more text to find it by', near: true, run()}
//   where: said beside the label ("Program > Filter 1"); near: it belongs to what the person looks at (goes first)
//   off: it cannot be used now: shown dimmed, `where` says why, a choice does nothing
//
// searchText(item)              the item with its text prepared once (item.q)
// score(item, query)            0: it does not fit; else 1 to 5, the better the higher
// findItems(items, query, opts) -> [{group, items, more}], the best group first
// openPalette({now, later, order, ...}) -> {close()}

import { h, clear } from './dom.js';
import { icon } from './icons.js';

/** Lower case, no accents, one space between words. */
export const plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}+#%]+/gu, ' ').trim();
const tight = (s) => s.replace(/ /g, '');

export function searchText(item) {
  if (item.q) return item.q;
  const label = plain(item.label);
  const names = [label, ...(item.names || []).map(plain)];
  // ("mc303" finds "MC-303", "cut off" finds "Cutoff": the names also without their spaces)
  const text = [...names, plain(item.where), plain(item.words), ...names.map(tight)].filter(Boolean).join(' ');
  item.q = { label: ` ${label}`, tight: names.map(tight), text: ` ${text}` };
  return item.q;
}

/** The words of a query, prepared for score(). */
export const queryOf = (text) => { const p = plain(text); return { words: p ? p.split(' ') : [], tight: tight(p) }; };

/**
 * How well an item fits: 0 when a word is not found, else 5 the label or another name itself, 4 the start of one,
 * 3 every word starts a word of the label, 2 every word is in the label, 1 the words are in the rest.
 */
export function score(item, query) {
  const { words, tight: whole } = query;
  if (!words.length) return 0;
  const q = searchText(item);
  // a word of one character is the start of a word ("1" is not in "Chorus 21")
  if (!words.every((w) => q.text.includes(w.length < 2 ? ` ${w}` : w))) {
    return q.tight.some((t) => whole.length > 2 && t.includes(whole)) ? 2 : 0;
  }
  if (q.tight.includes(whole)) return 5;
  if (q.tight.some((t) => t.startsWith(whole))) return 4;
  if (words.every((w) => q.label.includes(` ${w}`))) return 3;
  if (words.every((w) => q.label.includes(w))) return 2;
  return 1;
}

// Words of the makers for the same thing: a word typed finds the plain word too, and the other way round.
const SAME = { vcf: 'filter', vdf: 'filter', tvf: 'filter', dcf: 'filter', flt: 'filter', vca: 'amplifier', vda: 'amplifier', tva: 'amplifier', dca: 'amplifier', amp: 'amplifier', vco: 'oscillator', dco: 'oscillator', osc: 'oscillator', eg: 'envelope', env: 'envelope', mg: 'lfo', reso: 'resonance', vol: 'volume', rev: 'reverb', ch: 'channel', vel: 'velocity' };
/** The plain word for a maker's word ("VDF1" -> "filter"), or null. */
export const plainWord = (w) => SAME[w.replace(/\d+$/, '')] || null;
const NUMBER = /^\d+$/;

function settingText(item) {
  if (item.t) return item.t;
  const f = (s) => { const p = plain(s); return p ? ` ${p} ` : ''; };
  const { card, tab, page } = item.parts;
  const t = { label: f(item.label), card: f(card), tab: f(tab), page: f(page), key: f(item.words), also: f(item.also) };
  t.tight = tight(t.label);
  const words = t.label.trim().split(' ').filter(Boolean);
  t.count = words.filter((w) => !NUMBER.test(w)).length;
  t.numbers = words.length - t.count;
  t.all = `${t.label}${t.card}${t.tab}${t.page}${t.key}${t.also} ${t.tight}`;
  item.t = t;
  return t;
}
const inside = (text, w, whole, start, any) => {
  if (!text) return Infinity;
  if (text.includes(` ${w} `)) return whole;
  if (text.includes(` ${w}`)) return start;
  return w.length > 2 && text.includes(w) ? any : Infinity;
};

/**
 * How far a setting is from the words typed (0: its name is just that), or null when a word is in none of its parts.
 * A word in the name costs nothing, in the card, the tab, the page or the key more and more; what the name has beside
 * the words costs too, so short and exact names are first.
 */
export function settingCost(item, query) {
  const t = settingText(item);
  if (query.tight.length > 2 && t.tight === query.tight) return item.extra || 0;
  let cost = item.extra || 0, used = 0, numbers = 0, named = !item.aside;
  for (const w of query.words) {
    const other = plainWord(w);
    if (w.length > 1 && !other && !t.all.includes(w)) return null;
    const name = inside(t.label, w, 0, 0.2, 1);
    const place = Math.min(inside(t.card, w, 0.3, 0.5, 1.4), inside(t.tab, w, 0.5, 0.7, 1.6), inside(t.page, w, 0.9, 1.1, 2), inside(t.key, w, 2, 2.4, 3));
    const also = Math.min(inside(t.also, w, 0.4, 0.6, Infinity), other ? 0.2 + Math.min(inside(t.also, other, 0.2, 0.2, Infinity), inside(t.label, other, 0, 0.2, 1), inside(t.card, other, 0.3, 0.5, 1.4)) : Infinity);
    const best = Math.min(name, place, also);
    if (best === Infinity) return null;
    cost += best;
    named ||= t.card.includes(w);
    if (best === name || best === also) { if (NUMBER.test(w)) numbers += 1; else used += 1; }
  }
  return cost + (named ? 0 : item.aside) + Math.min(3, Math.max(0, t.count - used) * 0.5 + Math.max(0, t.numbers - numbers) * 0.1);
}
/** The words typed that the unit's own name does not show ("cutoff" for "Fc"), to be said beside it. */
export function foundAs(item, query) {
  const t = item.t;
  return t?.also ? query.words.filter((w) => w.length > 2 && t.also.includes(` ${w}`) && !`${t.label}${t.card}${t.tab}`.includes(w)).join(' ') : '';
}
/** The class of a group (score()) by the cost of its best setting. */
const classOf = (cost) => (cost < 0.3 ? 5 : cost < 1 ? 4 : cost < 2 ? 3 : cost < 3 ? 2 : 1);
/** Settings in order: by cost; of a series the nearest first, each one more a little further on. */
function orderSettings(list) {
  const byCost = (a, b) => a.c - b.c || (b.item.near ? 1 : 0) - (a.item.near ? 1 : 0) || a.i - b.i;
  const seen = new Map();
  for (const x of [...list].sort((a, b) => (b.item.near ? 1 : 0) - (a.item.near ? 1 : 0) || byCost(a, b))) {
    const n = x.item.series ? seen.get(x.item.series) || 0 : 0;
    if (x.item.series) seen.set(x.item.series, n + 1);
    if (n) x.c += 1.2 + Math.min(n, 100) * 0.02;
  }
  return list.sort(byCost);
}

/**
 * The items that fit, in groups: the group with the best item first, groups that are equal in the order given.
 * limits: how many of a group are shown ({group: n}, else 8); more: how many are not shown.
 */
export function findItems(items, text, { order = [], limits = {} } = {}) {
  const query = queryOf(text);
  const groups = new Map();
  items.forEach((item, i) => {
    const c = item.parts ? settingCost(item, query) : null;
    const s = item.parts ? (c === null ? 0 : classOf(c)) : score(item, query);
    if (!s) return;
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push({ item, i, s, c });
  });
  const place = (g) => { const at = order.indexOf(g); return at < 0 ? order.length : at; };
  return [...groups].map(([group, list]) => {
    if (list.every((x) => x.c !== null)) orderSettings(list);
    else list.sort((a, b) => b.s - a.s || (b.item.near ? 1 : 0) - (a.item.near ? 1 : 0) || a.i - b.i);
    const n = limits[group] ?? 8;
    return { group, best: list[0].s, items: list.slice(0, n).map((x) => x.item), more: Math.max(0, list.length - n) };
  }).sort((a, b) => b.best - a.best || place(a.group) - place(b.group));
}

/** The items in their groups as they come (nothing typed yet). */
function allOf(items, order) {
  const groups = new Map();
  for (const x of items) { if (x.typed) continue; if (!groups.has(x.group)) groups.set(x.group, []); groups.get(x.group).push(x); }
  return [...groups].map(([group, list]) => ({ group, items: list, more: 0 })).sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
}

let open = null;
/** The box that is open, or null. */
export const paletteOpen = () => open;

/**
 * Open the box. now: the items shown before anything is typed (one with typed: true only once words are typed);
 * later(): more items, asked for with the first word typed. The chosen item's run() starts after the box is closed.
 */
export function openPalette({ now = [], later = null, order = [], limits = {}, placeholder = 'Search', onClose = null } = {}) {
  if (open) { open.input.focus?.(); return open; }
  let all = null, shown = [], at = -1;
  const input = h('input.omni-input', { type: 'text', placeholder, 'aria-label': placeholder, role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'omni-list', 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', oninput: () => draw() });
  const list = h('div.omni-list', { id: 'omni-list', role: 'listbox', 'aria-label': 'Results' });
  const said = h('div.omni-said', { role: 'status' });
  const dlg = h('dialog.omni', { 'aria-label': 'Search' },
    h('div.omni-box', h('div.omni-top', icon('magnifying-glass'), input, h('kbd', 'Esc')), list, said));

  function pick(i, scroll = true) {
    shown[at]?.el.setAttribute('aria-selected', 'false');
    at = shown.length ? (i + shown.length) % shown.length : -1;
    const x = shown[at];
    if (!x) { input.removeAttribute('aria-activedescendant'); return; }
    x.el.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', x.el.id);
    if (scroll) x.el.scrollIntoView?.({ block: 'nearest' });
  }
  function draw() {
    const text = input.value;
    const query = queryOf(text), typed = query.words.length > 0;
    if (typed && !all) all = [...now, ...(later?.() || [])];
    const groups = typed ? findItems(all, text, { order, limits }) : allOf(now, order);
    shown = [];
    clear(list);
    for (const g of groups) {
      const id = `omni-g${list.childNodes.length}`;
      list.append(h('div.omni-group', { role: 'group', 'aria-labelledby': id },
        h('div.omni-head', { id, role: 'presentation' }, g.group),
        g.items.map((item) => {
          const n = shown.length;
          const el = h('div.omni-item', { role: 'option', id: `omni-${n}`, 'aria-selected': 'false', 'aria-disabled': item.off ? 'true' : null, onclick: () => run(item), onpointermove: () => { if (at !== n) pick(n, false); } },
            h('span.omni-ico', icon(item.icon || 'circle')), h('span.omni-label', item.label, typed && foundAs(item, query) ? h('span.omni-as', ` (${foundAs(item, query)})`) : null), item.where ? h('span.omni-where', { title: item.hint || item.where }, item.where) : null);
          shown.push({ item, el });
          return el;
        }),
        g.more ? h('div.omni-more', { role: 'presentation' }, `${g.more} more. Type another word to see them.`) : null));
    }
    if (typed && !shown.length) list.append(h('div.omni-none', 'Nothing found. Use fewer words, or a part of the name.'));
    said.textContent = !typed ? '' : shown.length ? `${shown.length} result${shown.length === 1 ? '' : 's'}` : 'Nothing found';
    list.scrollTop = 0;
    pick(0, false);
  }
  function close() {
    if (open !== me) return;
    open = null;
    dlg.close?.();
    dlg.remove();
    onClose?.();
  }
  function run(item) { if (item?.off) return; close(); item?.run?.(); }
  dlg.addEventListener('cancel', (ev) => { ev.preventDefault(); close(); });
  dlg.addEventListener('pointerdown', (ev) => { if (ev.target === dlg) close(); }); // (beside the box)
  dlg.addEventListener('keydown', (ev) => {
    ev.stopPropagation(); // (no key of the page while the box is open)
    const to = ev.key === 'ArrowDown' ? at + 1 : ev.key === 'ArrowUp' ? at - 1 : ev.key === 'PageDown' ? Math.min(shown.length - 1, at + 8) : ev.key === 'PageUp' ? Math.max(0, at - 8) : null;
    if (to !== null) { ev.preventDefault(); pick(to); } else if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); if (shown[at]) run(shown[at].item); } else if (ev.key === 'Escape') { ev.preventDefault(); close(); } else if (ev.key === 'Tab') ev.preventDefault(); // (the box has one field)
    else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); close(); }
  });
  const me = { input, dialog: dlg, list, close, results: () => shown.map((x) => x.item) };
  open = me;
  document.body.append(dlg);
  if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  draw();
  input.focus?.();
  // the settings are made ready while the person starts to type
  if (later) { const t = setTimeout(() => { if (open === me && !all) all = [...now, ...(later() || [])]; }, 40); t.unref?.(); }
  return me;
}
