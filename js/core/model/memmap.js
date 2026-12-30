// Generic parameter model for device objects (patches, performances, system settings).
// A definition describes each parameter's place in the object's bytes; this module
// reads, writes and formats values the same way for every device.
//
// Parameter fields:
//   key, label, group           identity and layout
//   offset                      byte offset in the object data
//   size = 1 | 2 | 4            bytes (big-endian unless littleEndian), or
//   nibbles = n                 value spread over n bytes holding 4 bits each (Roland style), high first
//   shift, bits                 bit field inside the value
//   signed                      two's complement in `bits` (or the full size)
//   bias                        stored = value + bias (Roland "-64..63 stored as 0..127")
//   min, max                    allowed values
//   options: [[value, label]]   named values
//   format(v) / unit            display text
//   parse(text, now) -> value   typed text to the stored value (when the shown text is not enough: parseShown)
//   get(data) / set(data, v)    custom access for anything else
//   control: 'list' | 'knob' | 'fader' | 'switch' | 'number' | 'cc'   the control the editor shows (default: controlKind
//                                                          below; 'switch': a lit button for two options)
//            'drawbar'          a fader drawn as an organ's drawbar: 0 at the top, pulled down for more, for units
//                               with real drawbars (devices/generic/drawbar.js); bar: 'brown' | 'white' | 'black'
//                               sets the handle's colour where the footage in the label does not give it
//   knobScale: 'shown' | 'raw'  a knob turns by the shown number or by the stored value (default: shownScale)

import { ccName } from '../music.js';

export function paramBits(p) {
  if (p.bits) return p.bits;
  if (p.nibbles) return p.nibbles * 4;
  return (p.size || 1) * 8;
}

function rawRead(data, p) {
  const o = p.offset;
  if (p.nibbles) {
    let v = 0;
    for (let i = 0; i < p.nibbles; i++) v = (v << 4) | (data[o + i] & 15);
    return v;
  }
  const size = p.size || 1;
  let v = 0;
  for (let i = 0; i < size; i++) {
    const b = data[p.littleEndian ? o + size - 1 - i : o + i] ?? 0;
    v = v * 256 + b;
  }
  return v;
}

function rawWrite(data, p, v) {
  const o = p.offset;
  if (p.nibbles) {
    for (let i = p.nibbles - 1; i >= 0; i--) { data[o + i] = v & 15; v >>>= 4; }
    return;
  }
  const size = p.size || 1;
  for (let i = size - 1; i >= 0; i--) {
    data[p.littleEndian ? o + size - 1 - i : o + i] = v & 0xff;
    v = Math.floor(v / 256);
  }
}

/** Value of parameter p in data. */
export function readParam(data, p) {
  if (p.get) return p.get(data);
  let v = rawRead(data, p);
  if (p.shift || p.bits) v = (v >>> (p.shift || 0)) & ((2 ** paramBits(p)) - 1);
  const bits = paramBits(p);
  if (p.signed && v >= 2 ** (bits - 1)) v -= 2 ** bits;
  if (p.bias) v -= p.bias;
  return v;
}

/** Set parameter p to v. Returns {offset, length} of the changed bytes, or null when nothing changed. */
export function writeParam(data, p, v) {
  v = clampParam(p, v);
  // a parameter with its own get / set (bit-packed fields: the Sequential programs) may live anywhere in the data,
  // not at p.offset: changed when the value read back differs
  if (p.set && p.get) {
    const was = p.get(data);
    p.set(data, v);
    const now = p.get(data);
    if (now === was || (typeof now === 'object' && JSON.stringify(now) === JSON.stringify(was))) return null;
    return { offset: p.offset || 0, length: byteLength(p) };
  }
  const before = Array.from(data.slice(p.offset, p.offset + byteLength(p)));
  if (p.set) p.set(data, v);
  else {
    let stored = v + (p.bias || 0);
    const bits = paramBits(p);
    stored &= (2 ** bits) - 1;
    if (p.shift || p.bits) {
      const mask = ((2 ** bits) - 1) * (2 ** (p.shift || 0));
      const word = rawRead(data, { ...p, bits: undefined, shift: undefined, signed: false });
      stored = (word & ~mask) | ((stored * (2 ** (p.shift || 0))) & mask);
    }
    rawWrite(data, p, stored >>> 0);
  }
  const after = data.slice(p.offset, p.offset + byteLength(p));
  if (after.every((b, i) => b === before[i])) return null;
  return { offset: p.offset, length: byteLength(p) };
}

export function byteLength(p) { return p.nibbles || p.size || 1; }

export function paramRange(p) {
  if (p.options) {
    const vals = p.options.map(([v]) => v);
    return { min: Math.min(...vals), max: Math.max(...vals) };
  }
  const bits = paramBits(p);
  const min = p.min ?? (p.signed ? -(2 ** (bits - 1)) : 0) - (p.bias || 0);
  const max = p.max ?? (p.signed ? 2 ** (bits - 1) - 1 : 2 ** bits - 1) - (p.bias || 0);
  return { min, max };
}

export function clampParam(p, v) {
  const { min, max } = paramRange(p);
  return Math.max(min, Math.min(max, Math.round(v)));
}

/**
 * Set parameter p to v as a control shows it now: a dynamic parameter's range, list and bias follow other values
 * (p.dynamic(data, ctx)), so v is limited and stored by those, not by the definition's fixed ones. A value inside the
 * fixed range stays allowed too. Every page and mapping that writes a value the user chose goes through here.
 * Returns what writeParam returns.
 */
export function writeShown(data, p, v, ctx) {
  const view = shownView(data, p, ctx);
  if (!p.set || !ArrayBuffer.isView(data)) return writeParam(data, view, v);
  // A set() may move more than the value the control shows. When the shown value stays the same but the data does not:
  //   something that depends on the value moved (it was stored in another form: out of range, not in the list; or a partner
  //   value that follows it), or a mark was switched on (the value was not known or not stored before): a change like any
  //   other, so it is kept and sent;
  //   only something else moved (the number of a sample is cleared), and the value is the one it had: nothing is sent for
  //   that, so the data stays as it was, and as the unit has it.
  // p.anew: choosing the shown value counts as a change each time.
  const was = data.slice(), shown = readShown(was, view), done = writeParam(data, view, v);
  if (done || same(data, was)) return done;
  if (!p.anew && isShown(view, v, shown) && !isChange(was, data, view, v)) { data.set(was); return null; }
  return { offset: p.offset || 0, length: byteLength(p) };
}
/** The parameter as its control shows it now. */
function shownView(data, p, ctx) {
  if (!p.dynamic) return p;
  let view;
  try { view = { ...p, ...p.dynamic(data, ctx) }; } catch { return p; }
  let { min, max } = paramRange(view);
  if ((view.bias || 0) === (p.bias || 0)) { // the same scale: both ranges count
    const fixed = paramRange(p);
    min = Math.min(min, fixed.min);
    max = Math.max(max, fixed.max);
  }
  return { ...view, options: undefined, listed: view.options ?? p.options, min, max };
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const readShown = (data, p) => { try { return readParam(data, p); } catch { return undefined; } };
const isShown = (p, v, shown) => (typeof shown === 'object' ? JSON.stringify(v) === JSON.stringify(shown) : clampParam(p, v) === shown);
/** Did p.set(v) store the value anew, not only move something beside it? was, now: the data before and after it. */
function isChange(was, now, p, v) {
  const again = was.slice();
  p.set(again, v);
  const moved = [...was.keys()].filter((i) => now[i] !== was[i] && again[i] === now[i]); // (a stamp gets another number each time)
  if (!moved.length) return false;
  if (moved.every((i) => (was[i] & now[i]) === was[i] && now[i] !== 255)) return true; // only bits switched on: a mark
  const { min, max } = paramRange(p), list = (p.options ?? p.listed)?.map(([x]) => x);
  const values = [...new Set(list ? [list[0], list.at(-1), list[list.indexOf(v) - 1], list[list.indexOf(v) + 1]] : [min, max, v - 1, v + 1])].filter((x) => x !== undefined && x !== v && x >= min && x <= max);
  const follows = values.some((x) => {
    const other = was.slice();
    try { p.set(other, x); } catch { return false; }
    return moved.some((i) => (now[i] ^ was[i]) & (now[i] ^ other[i]));
  });
  p.set(was.slice(), v); // (a set() may also keep what a page shows: the chosen value is the last it hears)
  return follows;
}

export function formatParam(p, v) {
  if (p.format) return p.format(v);
  if (p.options) {
    const o = p.options.find(([x]) => x === v);
    if (o) return o[1];
  }
  return p.unit ? `${v}${p.unit}` : String(v);
}

/** Options list built from an array of names: [[0, names[0]], ...]. */
export const named = (names, first = 0) => names.map((n, i) => [i + first, n]);

/** Plain string stored one character per byte. */
export function readText(data, offset, length, decode = (b) => b) {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(decode(data[offset + i] ?? 32));
  return s.replace(/[\x00-\x1f]/g, ' ').trimEnd();
}

// ------------------------------------------------------------ values as shown
// Typed values are read in the parameter's own units ("90" on a -180..180 degree knob stored as 0-127 picks
// the stored value shown as +90), and wide ranges whose shown number is far from linear in the stored value
// (an IEEE float held as its 32-bit word) turn by the shown number. Pure functions; used by the knob and the
// editor (js/core/ui/controls.js, js/devices/generic/views/editor.js).

const SCAN = 16384; // ranges up to this many values are searched value by value; wider ones by bisection

// unit -> factor to the base unit, for comparing "8k" with "8000 Hz" or "0.5 s" with "500 ms"
const UNIT = { hz: 1, khz: 1000, k: 1000, mhz: 1e6, ms: 0.001, s: 1, sec: 1 };

/**
 * The number a shown text holds: "+12" -> {n: 12}, "-3.5 dB" -> {n: -3.5, unit: 'db'}, "8.0 kHz" -> {n: 8,
 * unit: 'khz'}, "-INF" -> {n: -Infinity}, "L50" -> {n: 50, pre: 'L', lead: false}. lead: the text starts with
 * the number (an amount, not a name with a number in it). null when the text holds no number or more than one
 * ("1/16", "A-11", "3:2").
 */
export function shownNumber(text) {
  const s = String(text ?? '').trim();
  const m = /([+\-−±]?)\s*(\d+(?:\.\d+)?|\.\d+|inf(?:inity)?\b)/i.exec(s);
  if (!m) return null;
  const pre = s.slice(0, m.index).trim();
  const post = s.slice(m.index + m[0].length).trim();
  if (/\d/.test(post) || /\d/.test(pre)) return null;
  const mag = /^inf/i.test(m[2]) ? Infinity : parseFloat(m[2]);
  const n = m[1] === '-' || m[1] === '−' ? -mag : mag;
  const unit = post.toLowerCase().replace(/[\s.]+/g, '');
  return { n, unit, pre, lead: !/[a-z]/i.test(pre) };
}

/** What a shown value says of its side of zero: -1 ("-12", "L64"), 0 ("0", "C", "Center") or 1 ("+12", "R63"), else NaN. */
export function sideOfZero(text) {
  const t = String(text ?? '').trim();
  const s = shownNumber(t);
  if (!s) return /^(c|ctr|center|centre|mid|middle)$/i.test(t) ? 0 : NaN;
  if (/^(l|left)$/i.test(s.pre) || s.unit === 'l') return s.n ? -1 : 0;
  if (/^(r|right)$/i.test(s.pre) || s.unit === 'r') return s.n ? 1 : 0;
  return s.pre && !/^[<>(]*$/.test(s.pre) ? NaN : Math.sign(s.n);
}

/**
 * The stored value the arc of a dial starts from, where the range is stored from 0 up but reads from below zero to above
 * it with zero near the middle ("-63" ... "+63", "L64" ... "R63"): the definition's own (p.center), else found from the
 * shown texts (fmt(v)). undefined: the lowest value, as for a level that reads "-INF" ... "+6 dB".
 */
export function zeroValue(p, min, max, fmt) {
  if (typeof p?.center === 'number') return p.center;
  if (!(min >= 0 && max - min >= 4)) return undefined;
  let a = Number.isNaN(sideOfZero(fmt(min))) ? min + 1 : min, b = max; // (the lowest may be a word: a pan's "RND")
  if (!(sideOfZero(fmt(a)) < 0 && sideOfZero(fmt(b)) > 0)) return undefined;
  // a reads below zero, b does not
  for (let i = 0; i < 48 && b - a > 1; i++) {
    const m = Math.floor((a + b) / 2), s = sideOfZero(fmt(m));
    if (Number.isNaN(s)) return undefined;
    if (s < 0) a = m; else b = m;
  }
  const at = (b - min) / (max - min);
  return sideOfZero(fmt(b)) === 0 && at >= 0.3 && at <= 0.7 ? b : undefined;
}

const close = (a, b) => a === b || (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

/**
 * A monotonic numeric reading of a range: num(v) is the number format(v) shows. Checked on 129 points spread
 * over the range; null when a point shows no amount or the numbers turn back.
 */
function monotonic(format, min, max) {
  const num = (v) => { const s = shownNumber(format(v)); return s && s.lead ? s.n : NaN; };
  const N = 128;
  let prev = num(min);
  if (Number.isNaN(prev)) return null;
  let dir = 0;
  for (let i = 1; i <= N; i++) {
    const x = num(Math.round(min + ((max - min) * i) / N));
    if (Number.isNaN(x)) return null;
    const d = Math.sign(x - prev);
    if (d && dir && d !== dir) return null;
    if (d) dir = d;
    prev = x;
  }
  return dir ? { num, dir } : null;
}

/** The value in a..b with the most trailing zero bits: 0, 0x3F000000 (0.5 as a float word), 128... */
function roundest(a, b) {
  for (let k = 52; k > 0; k--) { const s = 2 ** k; const x = Math.ceil(a / s) * s; if (x <= b) return x || 0; }
  return a;
}

/**
 * One of the run of values around v that show the same text (several stored values can read the same): the
 * current value when it is in the run, else the roundest (typing 0.5 on a float word gives exactly 0.5).
 */
function pickInRun(format, min, max, v, current = null) {
  const t = String(format(v));
  const same = (x) => x >= min && x <= max && String(format(x)) === t;
  const edge = (step) => { // gallop, then bisect, to the last value showing t in that direction
    let ok = v;
    let k = 1;
    while (same(v + step * k)) { ok = v + step * k; k *= 2; }
    let lo = ok;
    let hi = v + step * k; // lo shows t, hi does not (or is outside)
    while (Math.abs(hi - lo) > 1) { const mid = Math.trunc((lo + hi) / 2); if (same(mid)) lo = mid; else hi = mid; }
    return lo;
  };
  const a = edge(-1);
  const b = edge(1);
  if (current != null && current >= a && current <= b) return current;
  return roundest(a, b);
}

/**
 * The stored value in min..max whose fn(v) is nearest to target: by bisection when fn only rises (dir 1) or
 * only falls (dir -1), otherwise value by value (small ranges). Ties keep the first; NaN results are skipped.
 */
export function nearestValue(fn, min, max, target, dir = 0) {
  if (!dir) {
    let best = null;
    let bestD = Infinity;
    for (let v = min; v <= max; v++) {
      const d = Math.abs(fn(v) - target);
      if (d < bestD) { best = v; bestD = d; }
    }
    return best;
  }
  const key = (x) => (dir > 0 ? x : -x);
  let lo = min;
  let hi = max; // the first v with fn(v) at or past target
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (key(fn(mid)) >= key(target)) hi = mid; else lo = mid + 1;
  }
  const c = [lo - 1, lo].filter((v) => v >= min && v <= max);
  return c.reduce((b, v) => (Math.abs(fn(v) - target) < Math.abs(fn(b) - target) ? v : b), c[0]);
}

/**
 * Read a typed value in the units the parameter shows. opts: {min, max, format(v) -> text, current, parse}.
 * In order: parse(text, current) when the definition has one; the value showing exactly that text; the value showing
 * that number ("90" -> "+90", "0.5" -> "0.50000", "8k" -> "8.0 kHz"); the nearest shown amount; a plain whole
 * number as the stored value when the shown texts hold no amounts (names, notes). When several stored values
 * show the same text, the current one is kept, else the middle one. Returns the stored value or null.
 */
export function parseShown(text, { min, max, format = String, current = null, parse = null } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  const fit = (v) => Math.max(min, Math.min(max, Math.round(v)));
  if (parse) { const v = parse(raw, current); return v == null || Number.isNaN(Number(v)) ? null : fit(Number(v)); }
  const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');
  const tight = (s) => norm(s).replace(/\s+/g, '').replace(/^\+(?=\d)/, '');
  if (current != null && tight(format(current)) === tight(raw)) return current;
  const typed = shownNumber(raw);
  const plainInt = /^[+-]?\d+$/.test(raw) ? fit(Number(raw)) : null;
  const scaled = !!typed && UNIT[typed.unit] !== undefined;
  // the typed number in the units of a shown text s (both scaled to base units when both carry known units)
  const want = (s) => (scaled && UNIT[s.unit] !== undefined ? (typed.n * UNIT[typed.unit]) / UNIT[s.unit] : typed.n);

  if (max - min > SCAN) {
    if (!typed) return plainInt;
    const m = monotonic(format, min, max);
    if (!m) return plainInt;
    const v = nearestValue(m.num, min, max, want(shownNumber(format(min)) || { unit: '' }), m.dir);
    return v == null ? plainInt : pickInRun(format, min, max, v, current);
  }

  const shown = [];
  for (let v = min; v <= max; v++) shown.push(String(format(v)));
  const at = (i) => pickInRun(format, min, max, min + i, current);
  // 1. the text itself
  let i = shown.findIndex((s) => norm(s) === norm(raw));
  if (i < 0) i = shown.findIndex((s) => tight(s) === tight(raw));
  if (i >= 0) return at(i);
  if (!typed) return null;
  const nums = shown.map(shownNumber);
  // 2. the same number shown, an amount first ("90" -> "+90"), then a name with it ("5" -> "Ch 5")
  const same = (s) => s && close(s.n, want(s)) && (!typed.pre || norm(s.pre) === norm(typed.pre));
  i = nums.findIndex((s) => same(s) && s.lead);
  if (i < 0) i = nums.findIndex(same);
  if (i >= 0) return at(i);
  // 3. the nearest shown amount
  let best = -1;
  let bestD = Infinity;
  nums.forEach((s, k) => {
    if (!s || !s.lead || !Number.isFinite(s.n)) return;
    const d = Math.abs(s.n - want(s));
    if (d < bestD) { best = k; bestD = d; }
  });
  if (best >= 0) return at(best);
  // 4. texts without amounts (names, notes): a whole number is the stored value
  return plainInt;
}

/** parseShown for a parameter of a definition (its format, options, unit and range; its own parse first). */
export function parseParam(p, text, current = null) {
  return parseShown(text, { ...paramRange(p), format: (v) => formatParam(p, v), current, parse: p.parse || null });
}

/**
 * How a knob over min..max turns: null = by the stored value (the usual), or {pos(v) -> 0..1, value(t) -> v}
 * when it turns by the shown number. mode 'shown' always does that (for a monotonic shown number); mode 'raw'
 * never; otherwise only for a wide range (over 1024 values) whose shown number stays near one end for most
 * of the range (a float held as its 32-bit word: 0.0-1.0 is 0-1065353216, and 0.5 sits at 99%).
 */
export function shownScale({ min, max, format, mode }) {
  if (mode === 'raw' || max - min < 2 || (mode !== 'shown' && max - min <= 1024)) return null;
  const m = monotonic(format, min, max);
  if (!m) return null;
  const lo = m.num(min);
  const hi = m.num(max);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo === hi) return null;
  const at = (v) => (m.num(v) - lo) / (hi - lo);
  if (mode !== 'shown') {
    const N = 64;
    let ends = 0;
    for (let i = 0; i <= N; i++) { const x = at(Math.round(min + ((max - min) * i) / N)); if (x < 0.02 || x > 0.98) ends++; }
    if (ends / (N + 1) < 0.75) return null;
  }
  return {
    pos: (v) => Math.max(0, Math.min(1, at(v))),
    value: (t) => {
      const v = nearestValue(m.num, min, max, lo + Math.max(0, Math.min(1, t)) * (hi - lo), m.dir);
      return v == null ? min : pickInRun(format, min, max, v);
    },
  };
}

/** shownScale for a parameter (its knobScale: 'shown' | 'raw' chooses). */
export function paramScale(p) {
  if (p.options) return null;
  return shownScale({ ...paramRange(p), format: (v) => formatParam(p, v), mode: p.knobScale });
}

// ------------------------------------------------------------ which control a parameter gets
// Lists for picking one thing (IDs, banks, channels, types), knobs for amounts, typed numbers for raw bytes.

// words of labels that pick one item: their number lists stay lists ("exact values, not knobs")
const PICK = /\b(ch|chan|channel|program|prog|patch|perf|performance|bank|part|device|id|cable|number|no|type|mode|form|pattern|page|select|selection|source|src|dest|destination|slot|memory|tone|wave|kit|group|assign|algorithm|algo|preset|split|zone|key|note|structure)\b/i;
const CC_TEXT = /^\s*cc\s*#?\s*\d+\s*$/i;

/** An option list whose labels are amounts ("0".."255", "-12 dB".."+12 dB"), with at most two names among them. */
export function numericOptions(options) {
  if (!options?.length) return false;
  let names = 0;
  for (const [, l] of options) { const s = shownNumber(l); if (!s || !s.lead) names++; }
  return names <= 2 && names < options.length;
}

const contiguous = (options) => options.every(([v], i) => v === options[0][0] + i);

/** The value is a MIDI controller number: control: 'cc', or a CC label ("CC", "Control No.", "Ctrl #") on 0-127. */
export function isCcParam(p) {
  if (p.control) return p.control === 'cc';
  const { min, max } = paramRange(p);
  if (min < 0 || max > 127 || max - min < 7) return false;
  if (p.options && !numericOptions(p.options) && !p.options.every(([, l]) => CC_TEXT.test(l))) return false;
  const label = String(p.label || '');
  if (/\bcc\s*#?\s*\d/i.test(label)) return false; // "Bank Select MSB (CC# 0)": the controller is fixed, this is its value
  if (/\bcc\b|\bcontrol(?:ler)?\s*(?:no\b|number|num\b|#)|\bctrl\s*(?:no\b|number|num\b|#)/i.test(label)) return true;
  const cc = (v) => CC_TEXT.test(formatParam(p, v)); // shown as "CC 7" (the Matrix-1000's controller numbers)
  return cc(min + 1) && cc(max);
}

/**
 * The control a parameter gets in the object editor: 'select' (a list), 'cc' (a list of controller names),
 * 'knob', or 'number' (a typed stored value). control: 'list' | 'knob' | 'number' | 'cc' in the definition
 * decides; otherwise options give a list, except a long list (over 32) of plain amounts on a label that does
 * not pick an item (EFFECT DEPTH OFF, 1..255 -> a knob); input: 'number' and readOnly give a typed value.
 */
export function controlKind(p) {
  if (p.control === 'drawbar') return 'fader'; // (a fader in all but its drawing: views/editor.js draws it)
  if (p.control) return p.control === 'list' ? 'select' : p.control === 'switch' && listOptions(p).length !== 2 ? 'select' : p.control;
  if (p.options) {
    if (p.readOnly) return 'select';
    if (isCcParam(p)) return 'cc';
    if (p.options.length > 32 && numericOptions(p.options) && contiguous(p.options) && !PICK.test(String(p.label || ''))) return 'knob';
    return 'select';
  }
  if (p.input === 'number' || p.readOnly) return 'number';
  if (isCcParam(p)) return 'cc';
  return 'knob';
}

/** The options of a list control: the definition's, or one per value with its shown text (control: 'list'). */
export function listOptions(p) {
  if (p.options) return p.options;
  const { min, max } = paramRange(p);
  if (max - min > 4096) return [[min, formatParam(p, min)], [max, formatParam(p, max)]];
  const out = [];
  for (let v = min; v <= max; v++) out.push([v, formatParam(p, v)]);
  return out;
}

/**
 * A controller-number list: "Modulation (1)", "Volume (7)", "CC 3"; values shown with another text ("OFF",
 * "Aftertouch") keep it. The number is the one the value shows ("CC 7", "7"), so offset ranges stay right.
 */
export function ccOptions(p) {
  const { min, max } = paramRange(p);
  const out = [];
  for (let v = min; v <= max; v++) {
    const shown = String(formatParam(p, v));
    const m = /^\s*(?:cc\s*#?\s*)?(\d+)\s*$/i.exec(shown);
    if (!m) { out.push([v, shown]); continue; }
    const n = Number(m[1]);
    const name = ccName(n);
    out.push([v, name === `CC ${n}` ? `CC ${n}` : `${name} (${n})`]);
  }
  return out;
}
