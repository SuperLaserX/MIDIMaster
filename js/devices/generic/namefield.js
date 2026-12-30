// A patch name as one text box (the user, 2026-12-02: "change the NAME input to just a text box, and if any special
// rules apply (characters that can't be used, name length), apply those constraints on the textbox ... the norm for
// devices that allow you to name patches"). An object declares
//
//   nameField: {
//     length,                      the most characters the device keeps
//     get(data) -> text,           the name as the device shows it
//     set(data, text) -> data,     the data with that name (padded as the device pads it)
//     send(data, ctx, before) -> messages   what tells the device (e.g. one parameter change per character);
//                                  left out on a notLive object, or when the name travels only with the whole object
//     chars: 'ABC...' | allow(code) -> bool   the characters the device can show (default: printable ASCII 32-126)
//     fit(text) -> text            (opt-in) a rule over the whole text, e.g. four places with dots between them; it runs
//                                  as the name is typed, so it must keep a part of a name (a space at the end)
//     upper: true                  a device without lower case: typed letters become capitals
//     keys: [...] | group: '...'   the per-character parameters the box replaces in the cards
//     help                         the rule in words, for the tooltip
//     label                        the box's label (default "Name")
//     section, card                drawn in that section of the page (obj.sections) in a card of that title, a row per
//                                  name with the labels aligned (the microX's 32 category names: Global > Category),
//                                  instead of the page head
//     part                         drawn in the Name column (role 'name') of the parts table on the page (obj.multi.tab,
//                                  views/multi.js) for part `part`, instead of the page head
//   }
//
// An array of them gives an object holding several names a box for each (the first is the object's own name; e.g.
// the VC-1's patch name and its two tone names). The helpers below build the usual cases: byteName (one byte per
// character, with the device's own symbols at some codes, e.g. LCD_A00), changedAt / paramChanges (send only what
// changed).
//
// views/editor.js draws it in the page head: characters the device cannot use are left out as they are typed, and
// the length is the box's limit; Enter or leaving the box sets the name (set, then send).

import { readParam } from '../../core/model/memmap.js';
import { h } from '../../core/ui/dom.js';
import { typedIn, putTyped } from '../../core/ui/controls.js';

/**
 * The text box of one name: characters the device cannot use are left out as they are typed, the length is its limit;
 * Enter or leaving it calls onSet(text) when the text changed (Escape puts the name back). value: the name now.
 */
export function nameInput(field, value, onSet, { label = '' } = {}) {
  const inp = h('input.name-input', {
    type: 'text', value, maxLength: field.length, spellcheck: false, autocomplete: 'off',
    'aria-label': label || field.label || 'Name', title: nameHint(field), style: { width: `${field.length + 3}ch` },
  });
  inp.addEventListener('input', () => {
    const clean = cleanName(inp.value, field);
    if (clean === inp.value) return;
    const at = Math.max(0, (inp.selectionStart ?? clean.length) - (inp.value.length - clean.length));
    inp.value = clean;
    try { inp.setSelectionRange(at, at); } catch { /* not focused */ }
  });
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') inp.blur();
    else if (ev.key === 'Escape') { inp.value = value; inp.blur(); }
  });
  let dropped = false; // typed(): the page head is drawn again and the new box goes on with the text; this one sets nothing
  inp.addEventListener('change', () => {
    if (dropped) return;
    const text = cleanName(inp.value, field);
    if (text !== value) onSet(text);
  });
  // The head is drawn again while the person types (a read arrived, another value changed): typed() gives the text
  // and the caret, retype(state) puts them into the new box. Else the browser tells the removed box that it lost the
  // focus, and half a name would be set and sent. (Not `type`: on an <input> that is the kind of box.)
  inp.typed = () => { if (typeof document === 'undefined' || document.activeElement !== inp) return null; dropped = true; return typedIn(inp); };
  inp.retype = (state) => putTyped(inp, state);
  return inp;
}

/** Printable ASCII: the default character set. */
export const ASCII = (c) => c >= 32 && c <= 126;

/** True when the device can show character `ch` (a one-character string). */
export function nameCharOk(field, ch) {
  if (typeof field.chars === 'string') return field.chars.includes(ch);
  return (field.allow || ASCII)(ch.charCodeAt(0));
}

/** `text` as the device can take it: its case rule, only characters it can show, at most `length` of them. */
export function cleanName(text, field) {
  let s = String(text ?? '');
  if (field.upper) s = s.toUpperCase();
  s = [...s].filter((ch) => nameCharOk(field, ch)).join('');
  return (field.fit ? field.fit(s) : s).slice(0, field.length);
}

/** The tooltip of the box: the length and the character rule. */
export function nameHint(field) {
  const rule = field.help || (typeof field.chars === 'string'
    ? `Characters: ${field.chars.trim().length > 40 ? 'the ones the unit shows' : field.chars}`
    : field.allow ? 'Only the characters the unit shows' : 'Letters, digits, spaces and the usual punctuation (printable ASCII)');
  return `Up to ${field.length} characters. ${rule}${field.upper ? ' (capitals only)' : ''}. Press Enter or leave the box to set the name.`;
}

// ------------------------------------------------------------------ helpers for the definitions

/**
 * The HD44780 LCD controller's A00 character ROM (Hitachi data sheet; the LCD of most 1980s-90s units): 20h-7Dh are
 * ASCII except 5Ch, shown as the yen sign; 7Eh and 7Fh are arrows. A map of code -> the character shown.
 */
export const LCD_A00 = Object.freeze({ 0x5c: '¥', 0x7e: '→', 0x7f: '←' });

/** The characters of codes lo..hi as the device shows them (map: code -> character; others as ASCII). */
export function charRange(lo, hi, map = {}) {
  let s = '';
  for (let c = lo; c <= hi; c++) s += map[c] ?? String.fromCharCode(c);
  return s;
}

/** ASCII letters, digits and space (with `extra`): a short list for a device with a reduced character set. */
export const ALNUM = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/**
 * A name of `length` one-byte characters from byte `at`: the get / set of a nameField. map (code -> the character the
 * device shows) is applied both ways; other characters are their ASCII codes; set pads with `pad`; get leaves out the
 * trailing padding (codes below 20h show as spaces).
 */
export function byteName({ at = 0, length, map = {}, pad = 32 }) {
  const back = new Map(Object.entries(map).map(([c, ch]) => [ch, Number(c)]));
  return {
    length,
    get: (d) => Array.from(d.subarray(at, at + length), (c) => map[c] ?? (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').replace(/\s+$/, ''),
    set: (d, text) => {
      const t = [...String(text ?? '')];
      for (let i = 0; i < length; i++) d[at + i] = i < t.length ? (back.get(t[i]) ?? t[i].charCodeAt(0) & 0x7f) : pad;
      return d;
    },
  };
}

/** The positions 0..length-1 of the characters from `at` that differ from `before` (all of them without before). */
export const changedAt = (d, before, at, length) => Array.from({ length }, (_, i) => i).filter((i) => !before || d[at + i] !== before[at + i]);

/**
 * A name kept in parameters of the object (`keys`, in order): each one whose value changed is sent as a change of it is
 * (its own send, else the object's sendParam). The messages of all of them, as one list.
 */
export function paramChanges(obj, keys, d, ctx, before) {
  const out = [];
  for (const k of keys) {
    const p = obj.params.find((q) => q.key === k);
    if (!p) continue;
    const v = readParam(d, p);
    if (before && readParam(before, p) === v) continue;
    const m = p.send ? p.send(v, ctx, d) : obj.sendParam?.(p, v, d, ctx);
    if (!m) continue;
    if (Array.isArray(m[0]) || m[0] instanceof Uint8Array) out.push(...m); else out.push(m);
  }
  return out;
}
