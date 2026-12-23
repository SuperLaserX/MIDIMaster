// The Kurzweil K1000 family's objects: raw bytes as the unit holds them, and the edits its own operating system makes to
// them (compiled effects, envelopes, layers), done the same way here. See docs/devices/kurzweil-k1000.md; the check against the
// OS is tests/kurzweil-k1000-emu.test.js.
//
// The editor keeps an object in a buffer of fixed size: the object's bytes (length at +2, ID at +1), then zeros.

import { PARAMS, PARAMS2, GONE2, DEFAULTS, EFFX, FXMENU, PAGES, SOURCES, LEVELS } from './kurzweil-k1000-data.js';

export const T = { MASTER: 0x42, SHAPE: 0x44, SOUND: 0x46, INTONATION: 0x4b, VELOCITY: 0x4d, PRESSURE: 0x4e, PMAP: 0x47, PROGRAM: 0x50, SONG: 0x5b, SETUP: 0x5c, LIST: 0x5e, BINS: 0x5f };
export const MASTER_ID = 16;
export const SIZE = { [T.PROGRAM]: 1600, [T.MASTER]: 200, [T.INTONATION]: 48, [T.VELOCITY]: 32, [T.PRESSURE]: 32, [T.SETUP]: 72, [T.LIST]: 132, [T.BINS]: 92, [T.PMAP]: 160 };
/** Where a name starts, and how many characters the unit takes. */
export const NAMEAT = { [T.INTONATION]: 28, [T.VELOCITY]: 12, [T.PRESSURE]: 12, [T.PROGRAM]: 16, [T.SETUP]: 48, [T.LIST]: 10, [T.BINS]: 10, [T.PMAP]: 10 };
const LAYER = 34; // a layer's own bytes, its empty name among them
const FIXED = { 0x52: 8, 0x53: 8, 0x55: 16, 0x56: 8, 0x57: 8 };

export const hexBytes = (h) => Uint8Array.from(h.match(/../g) ?? [], (x) => parseInt(x, 16));
export const u16 = (d, a) => d[a] << 8 | d[a + 1];
export const s16 = (d, a) => u16(d, a) << 16 >> 16;
export const put16 = (d, a, v) => { d[a] = v >> 8 & 255; d[a + 1] = v & 255; };
const sizeAt = (d, a) => { const n = FIXED[d[a]] ?? u16(d, a + 2); return n + (n & 1); };

// ---------------------------------------------------------------- whole objects
export const lengthOf = (d) => u16(d, 2);
/** Lists: numbers of the first and the last entry at +4 and +6, the name, then the entries, at the distance +8 says. */
const hasTable = (d) => d[0] === T.LIST || d[0] === T.BINS || d[0] === T.PMAP;
export const dataAt = (d) => 8 + u16(d, 8);
export const entriesOf = (d) => u16(d, 6) - u16(d, 4) + 1;
/** The object's own bytes, as they are sent. */
export const objectBytes = (d) => { const n = lengthOf(d); return Uint8Array.from(d.subarray(0, n + (n & 1))); };
/** An object's bytes in the editor's buffer, or null when they are not laid out as this editor knows them. */
export function readObject(type, bytes) {
  const n = bytes.length >= 4 ? u16(bytes, 2) : 0, size = SIZE[type];
  if (!size || bytes[0] !== type || n < 6 || n > bytes.length || n + (n & 1) > size) return null;
  const d = new Uint8Array(size); d.set(bytes.subarray(0, Math.min(bytes.length, n + (n & 1))));
  if (type === T.PROGRAM && !parse(d)) return null;
  if (hasTable(d) && dataAt(d) + entriesOf(d) * (type === T.BINS ? 2 : 1) > n) return null;
  return d;
}
export function nameOf(d) { const a = NAMEAT[d[0]]; if (!a) return ''; let t = ''; for (let i = a; i < lengthOf(d) && d[i]; i++) t += String.fromCharCode(d[i]); return t; }
const nameSpace = (n) => n + 1 + (n + 1 & 1); // with its zero, on an even length
export const NAMES = { length: 16 };
export function setName(d, text) {
  const t = String(text ?? '').replace(/[^\x20-\x7e]/g, ' ').slice(0, NAMES.length), a = NAMEAT[d[0]], n = lengthOf(d);
  if (!a) return d;
  const table = hasTable(d), inside = table || d[0] === T.PROGRAM; // the name stands before the rest
  const from = table ? dataAt(d) : a + nameSpace(nameOf(d).length), to = a + nameSpace(t.length), rest = d.slice(from, Math.max(from, n));
  const end = inside ? to + rest.length : a + t.length + 1;
  d.fill(0, a); for (let i = 0; i < t.length; i++) d[a + i] = t.charCodeAt(i);
  if (inside) d.set(rest, to);
  if (table) put16(d, 8, to - 8);
  put16(d, 2, end);
  return d;
}
export const setId = (d, id) => { d[1] = id; return d; };

// ---------------------------------------------------------------- a program as a tree
/** {head, kids: [{type, id, b, kids?}]}: layers (type 51) have modules of their own, the others are the program's global ones. */
export function parse(d) {
  const start = 16 + nameSpace(nameOf(d).length), end = lengthOf(d);
  const walk = (a, to, deep) => {
    const out = [];
    while (a < to) {
      const type = d[a], n = sizeAt(d, a);
      if (type < 0x42 || type > 0x57 || n < 6 || a + n > to || (type === 0x51 && deep)) return null;
      const node = { type, id: d[a + 1], b: Uint8Array.from(d.subarray(a, type === 0x51 ? a + LAYER : a + n)) };
      if (type === 0x51) { node.kids = walk(a + LAYER, a + n, true); if (!node.kids) return null; }
      out.push(node); a += n;
    }
    return out;
  };
  const kids = walk(start, end, false);
  return kids && { head: Uint8Array.from(d.subarray(0, start)), kids };
}
const total = (kids) => kids.reduce((n, k) => n + k.b.length + (k.kids ? total(k.kids) : 0), 0);
/** The tree's bytes, into d. False when the program would not fit. */
export function write(d, tree) {
  const end = tree.head.length + total(tree.kids);
  if (end > d.length) return false;
  d.fill(0); d.set(tree.head); put16(d, 2, end);
  let a = tree.head.length;
  const put = (k) => { d.set(k.b, a); d[a] = k.type; d[a + 1] = k.id; const at = a; a += k.b.length; k.kids?.forEach(put); if (!FIXED[k.type]) put16(d, at + 2, a - at); };
  tree.kids.forEach(put);
  return true;
}
const fresh = (type, id) => { const b = hexBytes(DEFAULTS[type]); b[1] = id; return type === 0x51 ? { type, id, b, kids: [] } : { type, id, b }; };
const isLayer = (k) => k.type === 0x51;
export const layerNode = (t, l) => t.kids.find((k) => isLayer(k) && k.id === l);
const within = (list, type, id) => list.find((k) => k.type === type && k.id === id);
const without = (list, type, id) => list.filter((k) => k.type !== type || k.id !== id);

/** Their numbers alone, read without taking the program apart. */
export function layerIds(d) { const out = []; for (let l = 1; l <= 4;) { const a = layerAt(d, l); if (a < 0) { l++; continue; } out.push(l); l += 1 + d[a + 13]; } return out; }
/** The layers one edits: not those a compiled effect made. [{id, hidden}] */
export function layers(d) {
  const all = [], t = d.kids ? d : parse(d);
  if (!t) return [];
  for (let l = 1; l <= 4;) { const n = layerNode(t, l); if (!n) { l++; continue; } all.push({ id: l, fx: n.b[12], hidden: n.b[13] }); l += 1 + n.b[13]; }
  return all;
}

// ---------------------------------------------------------------- where a parameter is
const MODULES = { 0x1c: [0x53, 1], 0x1d: [0x53, 2], 0x26: [0x52, 1], 0x27: [0x52, 2], 0x30: [0x57, 1], 0x34: [0x56, 1], 0x38: [0x54, 1], 0x39: [0x54, 2], 0x3d: [0x55, 3], 0x3e: [0x55, 2], 0x3f: [0x55, 1] };
const GLOBALS = { 0x22: [0x53, 9], 0x23: [0x53, 10], 0x2c: [0x52, 9], 0x2d: [0x52, 10] };
/** Page: the module it edits, [type, ID, global]. */
export const moduleOf = (page) => (MODULES[page] ? [...MODULES[page], false] : GLOBALS[page] ? [...GLOBALS[page], true] : page > 0x60 ? [0x42, 18, false] : null);

function find(d, type, id, from, to) { for (let a = from; a < to;) { if (d[a] === type && d[a + 1] === id) return a; const n = sizeAt(d, a); if (n < 2) return -1; a += n; } return -1; }
const childrenAt = (d) => 16 + nameSpace(nameOf(d).length);
export const layerAt = (d, l) => find(d, 0x51, l, childrenAt(d), lengthOf(d));
/** Address of a page's module in a layer, or -1. */
export function moduleAt(d, page, layer) {
  const m = moduleOf(page); if (!m) return -1;
  if (m[2]) return find(d, m[0], m[1], childrenAt(d), lengthOf(d));
  const l = layerAt(d, layer); return l < 0 ? -1 : find(d, m[0], m[1], l + LAYER, l + u16(d, l + 2));
}

const ENVELOPE = new Set([0x38, 0x39]);
export const ATT = 4, REL = 5, SEGMENTS = 8; // of an envelope module: how many segments (the end counted), and where they are
/** Address of the end of an envelope's attack (0) or release (1). */
const endAt = (d, m, rel) => m + SEGMENTS + 2 * (rel ? d[m + ATT] + d[m + REL] : d[m + ATT]) - 2;
const SPECIAL = { 0x0e: 'attEnd', 0x10: 'attLoop', 0x20: 'relEnd', 0x22: 'relLoop' };

/** The address of parameter p, or -1 when this program does not have it now. */
export function addressOf(d, p, layer = 1, zone = 0, rows = PARAMS) {
  const page = p >> 8, n = p & 255, off = rows[p][0];
  switch (page) {
    case 0x05: return n === 5 || n === 6 ? off + 2 * zone : off + zone;
    case 0x0a: return n < 6 ? -1 : n >= 0x0d ? 8 + 8 * zone + off : off;
    case 0x10: { const l = layerAt(d, layer); return l < 0 ? -1 : l + (p === 0x1009 ? 16 : p === 0x101c ? 15 : off); }
    default: break;
  }
  if (!moduleOf(page)) return off;
  const m = moduleAt(d, page, layer);
  if (m < 0) return -1;
  if (page > 0x60) return off < u16(d, m + 2) ? m + off : -1;
  if (!ENVELOPE.has(page)) return m + off;
  if (n < 0x0e) return n >> 1 < d[m + ATT] - 1 ? m + SEGMENTS + off : -1;
  if (n < 0x12) return endAt(d, m, false) + (n & 1);
  if (n < 0x20) return (n - 0x12) >> 1 < d[m + REL] - 1 ? m + SEGMENTS + 2 * d[m + ATT] + off : -1;
  return endAt(d, m, true) + (n & 1);
}
const read = (d, a, [, kind, shift, width]) => { const k = kind & 7; let v = k === 1 ? d[a] << 24 >> 24 : k === 5 ? d[a] : k === 2 ? s16(d, a) : u16(d, a); if (kind & 8) v = v >> shift & (1 << width) - 1; return v; };
const store = (d, a, [, kind, shift, width], v) => { const k = kind & 7; if (kind & 8) { const m = (1 << width) - 1 << shift, now = k === 5 || k === 1 ? d[a] : u16(d, a); v = now & ~m | v << shift & m; } if (k === 1 || k === 5) d[a] = v & 255; else put16(d, a, v & 0xffff); };
const ZONEBIT = (row) => 1 << row[2];

/** A parameter's value: null when the program does not have it now. rows: the table of its operating system (tableOf). */
export function get(d, p, layer = 1, zone = 0, rows = PARAMS) {
  const row = rows[p], page = p >> 8, what = ENVELOPE.has(page) ? SPECIAL[p & 255] : null;
  if (page === 0x0a && (p & 255) < 6) { const z = 8 + 8 * zone, b = ZONEBIT(row); return (d[z + 2] & b ? 1 : 0) | (d[z + 3] & b ? 2 : 0); }
  const a = addressOf(d, p, layer, zone, rows);
  if (a < 0) return null;
  if (what) { const v = d[a] << 24 >> 24; if (/Loop/.test(what)) return Math.abs(v); return v > 0 ? 2 : v < 0 ? 3 : what === 'attEnd' && !d[a + 1] ? 1 : 0; }
  return read(d, a, row);
}
/** The plain store, without what else the unit changes. */
function put(d, p, v, layer, zone, rows) {
  const row = rows[p], page = p >> 8, what = ENVELOPE.has(page) ? SPECIAL[p & 255] : null;
  if (page === 0x0a && (p & 255) < 6) {
    const b = ZONEBIT(row), set = (z, x) => { const a = 8 + 8 * z; d[a + 2] = d[a + 2] & ~b | (x & 1 ? b : 0); d[a + 3] = d[a + 3] & ~b | (x & 2 ? b : 0); };
    set(zone, v);
    if (v && b & 0x0b) for (const z of [0, 1, 2]) if (z !== zone) set(z, 0); // pressure, wheel and pitch bend serve one zone
    return true;
  }
  const a = addressOf(d, p, layer, zone, rows);
  if (a < 0) return false;
  if (!what) { store(d, a, row, v); return true; }
  if (/Loop/.test(what)) { d[a] = (d[a] & 128 ? -v : v) & 255; return true; }
  if (v === get(d, p, layer, zone)) return true;
  [d[a], d[a + 1]] = v === 2 ? [1, 0] : v === 3 ? [255, 0] : [0, v === 0 && what === 'attEnd' ? 100 : 0];
  return true;
}
/** Set a parameter as the unit does: a compiled effect's own parts follow, and the layers it made. */
export function set(d, p, v, layer = 1, zone = 0, rows = PARAMS) {
  if (!put(d, p, v, layer, zone, rows)) return false;
  const page = p >> 8;
  if (page > 0x60) follow(d, layer, 0, p);
  else if (page === 0x10 || page === 0x38 || page === 0x3d) {
    const [main, after] = madeAfter(d, layer);
    if (after && !follow(d, main, layer - main, p)) { const now = get(d, p, layer); for (let i = 1; i <= after; i++) set(d, p, now, layer + i); }
  }
  return true;
}
/** The layer whose effect made this one (or itself), and how many of its layers come after this one. */
function madeAfter(d, layer) { for (let l = layer; l > 0; l--) { const a = layerAt(d, l); if (a >= 0 && d[a + 12]) return [l, Math.max(0, d[a + 13] - (layer - l))]; } return [layer, 0]; }

// ---------------------------------------------------------------- compiled effects
const FX = Object.fromEntries(Object.entries(EFFX).map(([id, h]) => { const b = hexBytes(h); return [id, { b, lfos: b[4], asrs: b[5], layers: b[6], assigns: Array.from({ length: b[7] }, (_, i) => 0x20 + s16(b, 0x20) + 14 * i) }]; }));
export const EFFECTS = Object.keys(FX).map(Number);
export const effectPage = (id) => PAGES[FXMENU[id]] ?? 0;
const LAYERMODULES = [[0x42, 17], [0x42, 18], [0x53, 1], [0x53, 2], [0x52, 1], [0x52, 2], [0x57, 1], [0x56, 1], [0x54, 2], [0x55, 1], [0x55, 2]];
const GLOBALMODULES = [[0x53, 9], [0x53, 10], [0x52, 9], [0x52, 10]];
const REFERENCES = { 0x53: [5], 0x52: [3], 0x57: [4, 5, 6, 7], 0x56: [4, 5, 6, 7], 0x55: [4, 5, 8, 9, 12, 13] };
const strip = (n) => { for (const [t, i] of LAYERMODULES) n.kids = without(n.kids, t, i); };
/** The unit's number of the effect's own global module: [type, 9 or 10] as the effect counts, by the layer's list 42:17. */
function actual(kids, type, id) { const m = within(kids, 0x42, 17)?.b; if (m) for (let i = 0; i < u16(m, 4); i++) { const a = 6 + 4 * i; if (m[a] === type && m[a + 1] === id) return m[a + 3]; } return id; }
const freeIds = (t, type) => [9, 10].filter((i) => !within(t.kids, type, i));
const countLayers = (t) => t.kids.filter(isLayer).length;
/** Room for an effect in the program? own: layers that go first. */
function fits(t, effect, own) { const f = FX[effect]; return !!f && 4 - countLayers(t) >= f.layers - own && freeIds(t, 0x53).length >= f.lfos && freeIds(t, 0x52).length >= f.asrs; }
const renumber = (t, from, by) => { for (const k of t.kids) if (isLayer(k) && k.id >= from) k.id += by; };

function removeEffect(t, l) {
  const L = layerNode(t, l), f = FX[L.b[12]], n = L.b[13];
  if (n) { L.b[11] = L.b[24]; L.b[24] = 0; }
  for (let i = 1; i <= n; i++) t.kids = without(t.kids, 0x51, l + i);
  renumber(t, l + 1, -n);
  for (let i = 1; i <= (f?.lfos ?? 0); i++) t.kids = without(t.kids, 0x53, actual(L.kids, 0x53, 8 + i));
  for (let i = 1; i <= (f?.asrs ?? 0); i++) t.kids = without(t.kids, 0x52, actual(L.kids, 0x52, 8 + i));
  strip(L); L.b[13] = 0;
}
const nodeOf = (b) => ({ type: b[0], id: b[1], b: Uint8Array.from(b) });
function applyEffect(d, t, l) {
  const L = layerNode(t, l), f = FX[L.b[12]], { b } = f, word = (a) => a + s16(b, a);
  L.b[13] = f.layers - 1;
  if (L.b[13]) L.b[24] = L.b[11];
  renumber(t, l + 1, L.b[13]);
  for (let i = 0; i < f.layers; i++) {
    let N = L;
    if (i) { N = { type: 0x51, id: l + i, b: Uint8Array.from(L.b), kids: L.kids.map((k) => ({ ...k, b: Uint8Array.from(k.b) })) }; t.kids.push(N); strip(N); N.b[12] = 0; N.b[13] = 0; }
    const size = u16(b, 0x10 + 4 * i), at = word(0x12 + 4 * i);
    for (let a = at; a < at + size; a += sizeAt(b, a)) N.kids.push(nodeOf(b.subarray(a, a + sizeAt(b, a))));
  }
  const own = (count, type, table, flag) => {
    for (let i = 0; i < count; i++) {
      const [id] = freeIds(t, type), a = word(table + 2 * i), g = nodeOf(b.subarray(a, a + 8)); g.id = id; g.b[flag] |= 128; t.kids.push(g);
      let m = within(L.kids, 0x42, 17); if (!m) { m = fresh(0x42, 17); L.kids.push(m); }
      const at = 6 + 4 * u16(m.b, 4), grown = new Uint8Array(m.b.length + 4); grown.set(m.b.subarray(0, at)); grown.set([type, 9 + i, 0, id], at); put16(grown, 4, u16(m.b, 4) + 1); put16(grown, 2, grown.length); m.b = grown;
    }
  };
  own(f.lfos, 0x53, 8, 3); own(f.asrs, 0x52, 0xc, 2);
  if (f.lfos || f.asrs) for (let i = 0; i < f.layers; i++) for (const k of layerNode(t, l + i).kids) if (LAYERMODULES.some(([y, id]) => y === k.type && id === k.id)) for (const o of REFERENCES[k.type] ?? []) { const s = SOURCES[k.b[o]]; if (s && s[1] >= 9) k.b[o] += actual(L.kids, s[0], s[1]) - s[1]; }
  if (!write(d, t)) return false;
  f.assigns.forEach((a) => assign(d, l, b, a));
  return true;
}
const counts = (p) => PARAMS[p][5].reduce((n, [, more]) => n + more + 1, 0);
function placeOf(p, v) { let n = 0; for (const [from, more] of PARAMS[p][5]) { if (v < from) return 0; if (v <= from + more) return n + v - from; n += more + 1; } return 0; }
const log = hexBytes(LEVELS);
/** Two amounts of the unit's scale of levels, one on top of the other (its routine 14A66). */
function both(a, b) { const at = (i) => s16(log, 2 * i), sum = at(a) + at(b); let low = 0, high = 256, was = 0; for (;;) { const mid = low + high >> 1; if (mid === was) return mid; if (at(mid) > sum) high = mid; else low = mid; was = mid; } }
/** One line of an effect: a parameter of the unit's modules made from the effect's own ones. */
function assign(d, l, b, a) {
  const kids = parse(d), own = layerNode(kids, l).kids, w = (o) => s16(b, a + o), page = (p) => { const m = moduleOf(p >> 8); return m?.[2] ? p + (actual(own, m[0], m[1]) - m[1] << 8) : p; };
  const op = w(4), from = (o) => get(d, page(w(o + 2) & 0xffff), l + w(o)) ?? 0; let v;
  switch (op) {
    case 0x0b: v = w(6); break;
    case 1: v = from(6); break;
    case 9: v = -from(6); break;
    case 5: { const p = page(w(8) & 0xffff), n = counts(p), scaled = Math.trunc(0xffff * placeOf(p, from(6)) / (n - 1)); v = w(10) + Math.trunc(scaled * (w(12) - w(10)) / 0xffff); break; }
    case 2: v = from(6) + from(10); break;
    case 3: v = from(6) - from(10); break;
    case 7: { const x = from(6); v = x + Math.trunc(x * from(10) / 100); break; }
    case 8: { const x = from(6); v = x - Math.trunc(x * from(10) / 100); break; }
    case 0x0c: v = both(from(6), from(10)); break;
    default: return; // 0A: only says which parameter it hangs on
  }
  const p = page(w(2) & 0xffff), to = w(0);
  if (to === -1) { for (let i = 1; i <= layerNode(kids, l).b[13]; i++) set(d, p, v, l + i); } else set(d, p, v, l + to);
}
/** The lines that hang on parameter p of layer l + n, done again. True when there was one. */
function follow(d, l, n, p) {
  const L = layerAt(d, l), f = FX[d[L + 12]]; let any = false;
  if (!f) return false;
  for (const a of f.assigns) {
    const op = s16(f.b, a + 4), is = (o) => s16(f.b, a + o) === n && u16(f.b, a + o + 2) === p;
    if (op === 0x0b || op === 3) continue; // the unit passes over a difference here: its rule 13902 has no case for it
    if (is(6) || ([2, 7, 8, 0x0c].includes(op) && is(10))) { any = true; assign(d, l, f.b, a); }
  }
  return any;
}

/** Another effect for a layer: 0 = modular, 1 = none. False when the program has no room for it. */
export function chooseEffect(d, l, effect) {
  const t = parse(d), L = layerNode(t, l), now = L.b[12];
  if (effect === now) return true;
  if (now) {
    if (effect === 0) { const back = toModular(t, L); return write(d, t) && back; }
    removeEffect(t, l);
  } else { strip(L); if (countLayers(t) === 1) for (const [type, id] of GLOBALMODULES) t.kids = without(t.kids, type, id); }
  if (!fits(t, effect, 1)) return false;
  L.b[12] = effect;
  const keep = Uint8Array.from(d);
  if (applyEffect(d, t, l)) return true;
  d.set(keep); return false;
}
/** The effect's parts become ordinary modules and layers. */
function toModular(t, L) {
  const f = FX[L.b[12]];
  for (let i = 1; i <= f.lfos; i++) { const g = within(t.kids, 0x53, actual(L.kids, 0x53, 8 + i)); if (g) g.b[3] &= 127; }
  for (let i = 1; i <= f.asrs; i++) { const g = within(t.kids, 0x52, actual(L.kids, 0x52, 8 + i)); if (g) g.b[2] &= 127; }
  L.b[12] = 0; L.b[13] = 0; L.kids = without(without(L.kids, 0x42, 17), 0x42, 18);
  return true;
}
/** Which effects a layer can take now. */
export function possibleEffects(d, l) {
  const t = parse(d), L = layerNode(t, l), now = L.b[12];
  if (now) removeEffect(t, l); else if (countLayers(t) === 1) for (const [type, id] of GLOBALMODULES) t.kids = without(t.kids, type, id);
  return [0, ...EFFECTS.filter((e) => e === now || fits(t, e, 1))];
}
/** The values of a compiled effect's own page, of layer `from` of program s, set in layer l of d. */
function copyValues(d, l, values, page) { if (values) for (let i = 0; i < values.length; i++) if (PARAMS[page << 8 | i]) set(d, page << 8 | i, values[i], l); } // the last may be a pad byte

// ---------------------------------------------------------------- layers
export const addressLayer = layerNode;
const freeLayer = (t) => [1, 2, 3, 4].find((i) => !layerNode(t, i)) ?? 0;
/** Each gives the number of the layer to show next, or a text that says why not. */
export function newLayer(d) { const t = parse(d), id = freeLayer(t); if (!id) return 'A program has four layers at most, those of the effects counted.'; t.kids.push(fresh(0x51, id)); return write(d, t) ? id : 'The program is full.'; }
export function deleteLayer(d, l) {
  const t = parse(d); if (layers(t).length < 2) return 'A program keeps at least one layer.';
  if (layerNode(t, l).b[12]) removeEffect(t, l);
  t.kids = without(t.kids, 0x51, l); renumber(t, l, -1); write(d, t);
  const left = layers(d); return (left.find((x) => x.id >= l) ?? left.at(-1)).id;
}
/** A layer of program s (d itself, or another) as a new one of d. */
export function copyLayer(d, l, s = d) {
  const source = parse(s), L = layerNode(source, l), t = parse(d), id = freeLayer(t), effect = L.b[12];
  if (!id || 4 - countLayers(t) < L.b[13] + 1) return 'A program has four layers at most, those of the effects counted.';
  if (effect && !fits(t, effect, 0)) return 'Its effect needs an LFO or an ASR of the program, and both are taken.';
  const values = within(L.kids, 0x42, 18)?.b.slice(4), page = effectPage(effect), keep = Uint8Array.from(d);
  const N = { type: 0x51, id, b: Uint8Array.from(L.b), kids: L.kids.map((k) => ({ ...k, b: Uint8Array.from(k.b) })) };
  t.kids.push(N);
  if (!effect) return write(d, t) ? id : 'The program is full.';
  strip(N);
  if (!applyEffect(d, t, id)) { d.set(keep); return 'The program is full.'; }
  copyValues(d, id, values, page);
  return id;
}
/** "Clean Layer": without its modules and effect. */
export function cleanLayer(d, l) {
  const t = parse(d), L = layerNode(t, l);
  if (L.b[12]) { removeEffect(t, l); L.b[12] = 1; write(d, t); applyEffect(d, parse(d), l); } else { strip(L); write(d, t); }
  const u = parse(d), M = layerNode(u, l);
  M.kids = without(without(M.kids, 0x54, 1), 0x55, 3);
  if (layers(u)[0]?.id === l && layers(u).length === 1) for (const [type, id] of GLOBALMODULES) u.kids = without(u.kids, type, id);
  write(d, u); return l;
}

// ---------------------------------------------------------------- modules and envelopes
const inHidden = (t, l, page) => { const L = layerNode(t, l), n = L?.b[12] && (page === 0x38 || page === 0x3d) ? L.b[13] : 0; return Array.from({ length: n }, (_, i) => l + 1 + i); };
export function addModule(d, page, l) {
  const [type, id, global] = moduleOf(page), t = parse(d);
  if (global) { if (!within(t.kids, type, id)) t.kids.push(fresh(type, id)); return write(d, t); }
  for (const n of [...inHidden(t, l, page), l]) { const L = layerNode(t, n); if (!within(L.kids, type, id)) L.kids.push(fresh(type, id)); }
  return write(d, t);
}
export function dropModule(d, page, l) {
  const [type, id, global] = moduleOf(page), t = parse(d);
  if (global) t.kids = without(t.kids, type, id); else for (const n of [l, ...inHidden(t, l, page)]) { const L = layerNode(t, n); L.kids = without(L.kids, type, id); }
  return write(d, t);
}
/** Segments of an envelope, the end not counted: {attack, release}, or null without an envelope. */
export function segments(d, page, l) { const m = moduleAt(d, page, l); return m < 0 ? null : { attack: d[m + ATT] - 1, release: d[m + REL] - 1 }; }
function eachEnvelope(d, page, l, edit) {
  const t = parse(d), [type, id] = moduleOf(page);
  for (const n of [l, ...inHidden(t, l, page)]) { const e = within(layerNode(t, n).kids, type, id); if (e) edit(e); }
  return write(d, t);
}
/** A new segment before number `at` (0 first), as the unit adds one. */
export function addSegment(d, page, l, release, at) {
  const s = segments(d, page, l); if (!s || (release ? s.release : s.attack) >= 7) return false;
  return eachEnvelope(d, page, l, (e) => {
    const { b } = e, count = b[release ? REL : ATT], start = SEGMENTS + (release ? 2 * b[ATT] : 0), a = start + 2 * at, out = new Uint8Array(SEGMENTS + 2 * (b[ATT] + b[REL] + 1));
    out.set(b.subarray(0, a)); out.set(b.subarray(a, SEGMENTS + 2 * (b[ATT] + b[REL])), a + 2);
    out[a] = at ? out[a - 2] : 100; out[a + 1] = at || release ? 1 : 0;
    if (!at && !release && count > 1 && !out[a + 3]) out[a + 3] = 1;
    out[release ? REL : ATT]++; put16(out, 2, out.length); e.b = out;
  });
}
export function deleteSegment(d, page, l, release, at) {
  const s = segments(d, page, l); if (!s || (release ? s.release < 1 : s.attack < 2)) return false;
  return eachEnvelope(d, page, l, (e) => {
    const { b } = e, start = SEGMENTS + (release ? 2 * b[ATT] : 0), a = start + 2 * at, all = SEGMENTS + 2 * (b[ATT] + b[REL]), out = new Uint8Array(all - 2);
    out.set(b.subarray(0, a)); out.set(b.subarray(a + 2, all), a);
    const n = --out[release ? REL : ATT], end = start + 2 * n - 2, loop = out[end] << 24 >> 24;
    if (loop) { if (n <= 2) { out[end] = 0; out[end + 1] = 0; } else if (Math.abs(loop) >= n) out[end] = (loop < 0 ? -(n - 1) : n - 1) & 255; }
    put16(out, 2, out.length); e.b = out;
  });
}

// ---------------------------------------------------------------- lists, OS 2.1
/** The parameter table of an operating system: 5 or 2. */
export function tableOf(os) { if (os !== 2) return PARAMS; const t = { ...PARAMS }; for (const p of GONE2) delete t[p]; return Object.assign(t, PARAMS2); }
