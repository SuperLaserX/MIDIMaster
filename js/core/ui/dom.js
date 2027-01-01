// Tiny DOM helpers: element builder, toasts, dialogs, file I/O.

import { rich } from './inline-icons.js';

// Views build markup with conditional children (`cond ? el : null`). Native
// append() would insert the text "null"; make append/prepend skip empty values
// so every call site behaves like h().
if (typeof Element !== 'undefined' && !Element.prototype.append.__keditSafe) {
  const keep = (n) => n !== null && n !== undefined && n !== false;
  const nativeAppend = Element.prototype.append;
  const nativePrepend = Element.prototype.prepend;
  Element.prototype.append = function append(...nodes) { return nativeAppend.apply(this, nodes.flat().filter(keep)); };
  Element.prototype.prepend = function prepend(...nodes) { return nativePrepend.apply(this, nodes.flat().filter(keep)); };
  Element.prototype.append.__keditSafe = true;
}

/** h('div.card#id', {onclick, style:{}, ...attrs}, ...children) */
export function h(spec, props, ...children) {
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(spec) || [];
  const el = document.createElement(m[1] || 'div');
  for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) {
    if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1);
  }
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'class') el.className += ' ' + v;
      else if (k === 'dataset') Object.assign(el.dataset, v);
      else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/**
 * Re-render a list (render() rebuilds `box`) where it stands: the scroll areas inside it (.table-wrap, by order) and
 * the page keep their scroll positions. For selection changes (a ticked checkbox, a clicked row), which otherwise
 * jump a long list back to its top.
 */
export function keepScroll(box, render) {
  const areas = () => (box?.querySelectorAll ? [...box.querySelectorAll('.table-wrap')] : []);
  const tops = areas().map((el) => el.scrollTop);
  const page = box?.closest?.('main');
  const pageTop = page?.scrollTop;
  render();
  areas().forEach((el, i) => { if (tops[i]) el.scrollTop = tops[i]; });
  if (page && pageTop != null) page.scrollTop = pageTop;
}

export function svg(tag, attrs = {}, ...children) {
  // text or a node in place of the attributes (svg('title', 'text')), as h() takes it
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node) { children.unshift(attrs); attrs = {}; }
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) el.setAttribute(k, v);
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false && c !== '') el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

// ------------------------------------------------------------ badges
// the app's badge kinds (the classes span.badge takes: live, ram, rom, warn) as Web Awesome badges
const BADGE = { live: ['brand', 'accent'], ram: ['success', 'filled-outlined'], warn: ['warning', 'filled-outlined'], bad: ['danger', 'filled-outlined'], '': ['neutral', 'filled-outlined'] };

/** A small label (wa-badge). kind: '' (neutral), live (accent), ram (green), warn, bad. */
export function badge(text, kind = '', props = {}) {
  const [variant, appearance] = BADGE[kind] || BADGE[''];
  return h('wa-badge', { variant, appearance, pill: true, ...props }, text);
}

// ------------------------------------------------------------ context menu
/**
 * A menu at the pointer (Web Awesome's wa-dropdown), for a contextmenu event: items [{label, run(), title?, icon? (an
 * element), disabled?, after? (true: run once the menu has closed and the focus is back)}]; null: a rule between groups.
 * The page's own handler calls ev.preventDefault() first. Closed by a choice, Escape or a click elsewhere; the element
 * that had the focus has it again. Opened by keyboard (no place in the event) it stands under ev.target.
 */
export function contextMenu(ev, items) {
  if (typeof document === 'undefined' || !items.length) return null;
  document.querySelectorAll?.('wa-dropdown.ctx-menu').forEach((x) => x.remove());
  let x = ev.clientX ?? 0, y = ev.clientY ?? 0;
  if (!x && !y) { const r = ev.target?.getBoundingClientRect?.(); if (r) { x = r.left + Math.min(24, r.width / 2); y = r.bottom; } }
  const from = document.activeElement;
  const anchor = h('span.ctx-anchor', { slot: 'trigger', style: { position: 'fixed', left: `${x}px`, top: `${y}px`, width: '1px', height: '1px' } });
  const upgraded = !!globalThis.customElements?.get('wa-dropdown');
  let later = null;
  const choose = (i) => { const it = items[i]; if (!it || it.disabled) return; if (it.after && upgraded) later = it; else Promise.resolve().then(() => it.run?.()); };
  const dd = h('wa-dropdown.ctx-menu', { placement: 'bottom-start', distance: '2' }, anchor,
    items.map((it, i) => (it ? h('wa-dropdown-item', { value: String(i), title: it.title || null, disabled: !!it.disabled, onclick: upgraded ? null : () => { choose(i); dd.remove(); } },
      it.icon ? (it.icon.setAttribute('slot', 'icon'), it.icon) : null, it.label) : h('wa-divider'))));
  dd.addEventListener('wa-select', (e) => choose(Number(e.detail?.item?.value)));
  dd.addEventListener('wa-after-hide', (e) => {
    if (e.target !== dd) return;
    const now = document.activeElement;
    if (from?.isConnected && from !== document.body && (!now || now === document.body || dd.contains(now))) from.focus?.({ preventScroll: true });
    dd.remove();
    later?.run?.();
  });
  document.body.append(dd);
  if (upgraded) requestAnimationFrame(() => { dd.open = true; });
  return dd;
}

// ------------------------------------------------------------ menu button
let openMenu = null; // the one menu that is open
/**
 * A button that opens a menu under it (the page head's "Library" and "More"). The items are elements of the page:
 * buttons, and a rule between groups (menuRule()). They stay in the document while the menu is closed, so a key of
 * the page or a script can press one. label: the word on the button; opts: {icon (an element), title, cls,
 * onOpen(menu): called before it opens, to set what is disabled now}.
 * Returns {el, button, panel, set(items), open(), close()}. set() shows the button only while it has items.
 * Click, Enter, Space or Arrow Down on the button opens it. In the menu the arrow keys, Home and End move. Escape
 * closes it and gives the button the focus. A choice, a click elsewhere or the focus leaving closes it.
 */
export function menuButton(label, opts = {}) {
  const panel = h('div.menu-panel', { role: 'menu', hidden: true });
  const button = h(`button.btn.menu-btn${opts.cls ? `.${opts.cls}` : ''}`, { type: 'button', title: opts.title || null, 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    opts.icon || null, h('span.menu-word', label), h('span.menu-caret', { 'aria-hidden': 'true' }));
  const el = h('span.menu-wrap', button, panel);
  const items = () => [...panel.childNodes].filter((x) => x.tagName === 'BUTTON' && !x.disabled && !x.hidden);
  const outside = (ev) => { if (!el.contains(ev.target)) m.close(); };
  const esc = (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); m.close(el.contains(document.activeElement)); } };
  const m = {
    el, button, panel,
    set(list) {
      const isRule = (x) => !!x.classList?.contains('menu-rule');
      const out = [];
      for (const it of [].concat(list || []).flat()) { if (it && !(isRule(it) && (!out.length || isRule(out[out.length - 1])))) out.push(it); } // (no rule first or twice)
      while (out.length && isRule(out[out.length - 1])) out.pop(); // (and none last)
      for (const it of out) if (it.tagName === 'BUTTON') it.setAttribute('role', 'menuitem');
      clear(panel).append(...out);
      el.hidden = !panel.firstChild;
      if (el.hidden) m.close();
      return m;
    },
    open(focusFirst = false) {
      if (!panel.hidden || !panel.firstChild) return;
      opts.onOpen?.(m); // (the items' state as it is now)
      openMenu?.close();
      openMenu = m;
      // towards the side with more room; not higher than the room under the button
      const r = button.getBoundingClientRect?.();
      const vw = typeof innerWidth === 'number' ? innerWidth : 0, vh = typeof innerHeight === 'number' ? innerHeight : 0;
      if (r && vw) el.classList.toggle('end', r.left + r.width / 2 > vw / 2);
      if (r && vh) panel.style.maxHeight = `${Math.max(140, vh - r.bottom - 16)}px`;
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      document.addEventListener?.('pointerdown', outside, true);
      document.addEventListener?.('keydown', esc, true); // (Escape closes it from anywhere)
      if (focusFirst) items()[0]?.focus?.();
    },
    close(refocus = false) {
      if (panel.hidden) return;
      panel.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      document.removeEventListener?.('pointerdown', outside, true);
      document.removeEventListener?.('keydown', esc, true);
      if (openMenu === m) openMenu = null;
      if (refocus) button.focus?.();
    },
  };
  button.addEventListener('click', () => { if (panel.hidden) m.open(); else m.close(); });
  button.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); m.open(); items()[0]?.focus?.(); } else if (ev.key === 'Escape' && !panel.hidden) { ev.preventDefault(); ev.stopPropagation(); m.close(); }
  });
  // a choice closes the menu before the item's own handler runs: a handler that draws the page again finds it closed
  const itemOf = (t) => { for (let x = t; x && x !== panel; x = x.parentNode) if (x.tagName === 'BUTTON') return x; return null; };
  panel.addEventListener('click', (ev) => { if (itemOf(ev.target) && !panel.hidden) m.close(ev.detail === 0); }, true); // (by a key: the focus goes back)
  panel.addEventListener('keydown', (ev) => {
    const list = items(), at = list.indexOf(document.activeElement);
    const to = ev.key === 'ArrowDown' ? list[(at + 1) % list.length] : ev.key === 'ArrowUp' ? list[(at - 1 + list.length) % list.length] : ev.key === 'Home' ? list[0] : ev.key === 'End' ? list[list.length - 1] : null;
    if (to) { ev.preventDefault(); to.focus?.(); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); m.close(true); } else if (ev.key === 'Tab') m.close();
  });
  el.addEventListener('focusout', (ev) => { if (ev.relatedTarget && !el.contains(ev.relatedTarget)) m.close(); });
  el.hidden = true;
  return m;
}
/** A rule between two groups of a menu. */
export const menuRule = () => h('div.menu-rule', { role: 'separator' });

// ------------------------------------------------------------ toasts
/**
 * A note shown by its first sentence, with the rest behind "More": long explanations stay available
 * but out of the way. Short notes are shown whole. cls: the element's classes ('small.muted').
 * For texts of ours only: {up}, {down} ... become small icons beside their word (inline-icons.js).
 */
export function shortNote(text, cls = 'small.muted') {
  if (!text) return null;
  const t = String(text).trim();
  if (t.length <= 170) return h(`div.${cls}`, rich(t));
  const m = t.match(/^([\s\S]{20,170}?[.!?])\s+(?=[A-Z(0-9"{])/);
  if (m) return h(`details.note-more.${cls}`, h('summary', rich(m[1])), h('div', rich(t.slice(m[0].length))));
  // one long sentence: the start of it, and the whole text when opened
  const cut = t.lastIndexOf(' ', 140);
  return h(`details.note-more.cut.${cls}`, h('summary', h('span', rich(`${t.slice(0, cut > 60 ? cut : 140).replace(/[,;:(]+$/, '').replace(/\{[a-z]*$/, '')}…`))), h('div', rich(t)));
}

// kind -> Web Awesome variant and icon of a toast
const TOAST_KIND = {
  info: ['neutral', 'circle-info'], good: ['success', 'circle-check'], warn: ['warning', 'triangle-exclamation'], bad: ['danger', 'circle-exclamation'],
};

// Rules that add to a message before it is shown: the shell gives a message that names the Connect page the
// button "Open Connect" (shell/app.js), so that the many places that say it need no code of their own.
const toastRules = [];
/** Add a rule fn(text, kind) -> {actions: [...]} | null for every toast with a plain text. Returns its remover. */
export function toastRule(fn) {
  toastRules.push(fn);
  return () => { const i = toastRules.indexOf(fn); if (i >= 0) toastRules.splice(i, 1); };
}
const STICKY_MOST = 3; // messages that stay until closed: the oldest goes when a fourth comes
const STACK_MOST = 3; // messages in the corner at one time (the list behind the bell has them all)
const WARN_MS = 8000; // a warning stays at least this long

// Every message is also given to listeners: the shell keeps the session's messages behind the bell (shell/messages.js).
const toastSeen = [];
/** Call fn({text, kind, actions, sticky}) for every message shown. Returns its remover. */
export function onToast(fn) {
  toastSeen.push(fn);
  return () => { const i = toastSeen.indexOf(fn); if (i >= 0) toastSeen.splice(i, 1); };
}

/**
 * A short message in the corner (kind: info, good, warn, bad), gone after ms milliseconds. The time goes by the
 * kind: done and notes 4 s when none is given, a warning at least 8 s, an error stays until it is closed.
 * opts.actions: [{label, run(), title?}]: buttons under the text; a click closes the message, then runs.
 * opts.sticky: the message stays until it is closed (errors: the person may be looking at the unit); false: an
 * error that goes by itself. The same text shown again takes the place of the first. At most three messages
 * show at a time: the oldest goes, one that goes by itself first.
 */
export function toast(message, kind = 'info', ms = undefined, opts = {}) {
  const box = typeof document === 'undefined' ? null : document.getElementById('toasts');
  if (!box) return null;
  const real = box.tagName === 'WA-TOAST' && !!globalThis.customElements?.get('wa-toast-item');
  ms = real && kind === 'warn' ? Math.max(ms ?? 0, WARN_MS) : ms ?? 4000;
  const actions = [...(opts.actions || [])];
  if (typeof message === 'string') {
    for (const rule of [...toastRules]) {
      let more = null;
      try { more = rule(message, kind)?.actions; } catch { more = null; }
      for (const a of more || []) if (!actions.some((x) => x.label === a.label)) actions.push(a);
    }
  }
  const sticky = opts.sticky ?? (real && kind === 'bad');
  const text = typeof message === 'string' ? message : String(message?.textContent ?? message);
  for (const fn of [...toastSeen]) { try { fn({ text, kind, actions, sticky }); } catch (err) { console.error(err); } }
  let item = null;
  const close = () => { if (typeof item?.hide === 'function') item.hide(); else item?.remove(); };
  const row = actions.length ? h('div.toast-actions', actions.map((a) => h('button.btn.small', {
    type: 'button', title: a.title || null,
    onclick: () => { close(); Promise.resolve().then(() => a.run?.()).catch((err) => console.error(err)); },
  }, a.label))) : null;
  if (sticky) {
    const kept = [...(box.children || box.childNodes || [])].filter((x) => x.dataset?.sticky);
    for (const x of kept.filter((x) => x.dataset.sticky === text)) x.remove();
    const left = kept.filter((x) => x.parentNode);
    for (const x of left.slice(0, Math.max(0, left.length - (STICKY_MOST - 1)))) x.remove();
  }
  if (real) {
    const shown = [...(box.children || box.childNodes || [])].filter((x) => x.parentNode);
    while (shown.length >= STACK_MOST) shown.splice(Math.max(0, shown.findIndex((x) => !x.dataset?.sticky)), 1)[0].remove();
    const [variant, name] = TOAST_KIND[kind] || TOAST_KIND.info;
    // duration 0: no timer (the item's own close button stays)
    item = h('wa-toast-item', { variant, duration: sticky ? 0 : ms, class: `toast-${kind}` }, h('wa-icon', { slot: 'icon', name }), message, row);
  } else {
    item = h('div.toast.' + kind, message, row, sticky ? h('button.toast-close', { type: 'button', 'aria-label': 'Close', title: 'Close', onclick: () => close() }, '×') : null);
    if (!sticky) setTimeout(() => item.remove(), ms);
  }
  if (sticky) item.dataset.sticky = text;
  item.close = close;
  box.append(item);
  return item;
}

// ------------------------------------------------------------ dialogs
/**
 * A modal dialog (Web Awesome's wa-dialog) with buttons in its footer; resolves with the value of
 * the button pressed (a function is called for it), or null when closed with Escape or the close
 * button. opts.wide: a wider dialog (also chosen for bodies holding a table).
 * opts.cls: a class for the dialog ('confirm': the narrow one). A button with focus: true has the focus when the
 * dialog opens.
 */
export function dialog(title, body, buttons = [{ label: 'OK', value: true, primary: true }], opts = {}) {
  return new Promise((resolve) => {
    const dlg = h('wa-dialog.mm-dialog', { label: title }, body);
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const actions = h('div.actions', { slot: 'footer' });
    for (const b of buttons) {
      const btn = actions.appendChild(h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), {
        autofocus: b.focus ? '' : null, // (the dialog gives it the focus when it opens)
        onclick: () => { const v = typeof b.value === 'function' ? b.value() : b.value; finish(v); dlg.open = false; },
      }, b.label));
      if (b.focus) setTimeout(() => { if (!done) btn.focus?.(); }, 60);
    }
    if (opts.cls) dlg.classList.add(opts.cls);
    dlg.appendChild(actions);
    // Escape, the close button: like Cancel (events from controls inside bubble up too: only the dialog's own)
    dlg.addEventListener('wa-hide', (ev) => { if (ev.target === dlg) finish(null); });
    dlg.addEventListener('wa-after-hide', (ev) => { if (ev.target === dlg) dlg.remove(); });
    if (opts.wide || body?.querySelector?.('table, .ml-pick, .wide')) dlg.classList.add('wide');
    document.body.appendChild(dlg);
    dlg.open = true;
  });
}

/** A question with Cancel and one answer. danger: the answer removes or replaces data; Cancel has the focus then. */
export async function confirmDialog(title, message, okLabel = 'OK', danger = false) {
  return !!(await dialog(title, h('p', message), [
    { label: 'Cancel', value: false, focus: !!danger },
    { label: okLabel, value: true, primary: !danger, danger },
  ], { cls: 'confirm' }));
}

/** fields: [{key, label, type:'text'|'number'|'select', value, min, max, options: [[value, label]] or [{value, label}]}] -> object or null
 *  (a select's answer is a text) */
export async function formDialog(title, fields, okLabel = 'OK', note = null) {
  const inputs = {};
  // two columns: a number or a list takes one, a text (or the only field) both
  const both = (f) => fields.length === 1 || !(f.type === 'number' || f.type === 'select');
  const body = h('div.col',
    note ? h('p.muted.small', note) : null,
    h('div.form-grid', fields.map((f) => {
      const inp = f.type === 'select'
        ? h('select', f.options.map((x) => (Array.isArray(x) ? { value: x[0], label: x[1] } : x)).map((o) => h('option', { value: o.value, selected: String(o.value) === String(f.value) }, o.label)))
        : h('input', { type: f.type || 'text', value: f.value ?? '', min: f.min, max: f.max, maxlength: f.maxlength });
      inputs[f.key] = inp;
      return h('label.field' + (both(f) ? '.both' : ''), f.label, inp);
    })));
  Object.values(inputs)[0]?.setAttribute('autofocus', ''); // the dialog focuses it when it opens
  setTimeout(() => Object.values(inputs)[0]?.focus(), 60);
  return dialog(title, body, [
    { label: 'Cancel', value: null },
    {
      label: okLabel, primary: true,
      value: () => Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.type === 'number' ? Number(el.value) : el.value])),
    },
  ]);
}

// ------------------------------------------------------------ files
export function downloadBlob(data, filename, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** The files the person chooses; closed without a choice: an empty list, so a caller does nothing and says nothing. */
export function pickFiles(accept = '', multiple = false) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept, multiple });
    inp.addEventListener('change', () => resolve([...inp.files]));
    inp.addEventListener('cancel', () => resolve([]));
    inp.click();
  });
}

/** Split a .syx file into individual SysEx messages. */
export function splitSysex(buffer) {
  const b = new Uint8Array(buffer);
  const out = [];
  let start = -1;
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0xf0) start = i;
    else if (b[i] === 0xf7 && start >= 0) { out.push(b.slice(start, i + 1)); start = -1; }
  }
  return out;
}

export function concatBytes(chunks) {
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

export function safeFileName(s) { return String(s).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'object'; }

export function debounce(fn, ms) {
  let t = null;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
