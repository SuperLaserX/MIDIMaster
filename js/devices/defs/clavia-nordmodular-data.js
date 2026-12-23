// Nord Modular, Nord Modular Rack, Micro Modular (OS 3.03): the messages of the PC port and a patch as sections of bits.
//
//   F0 33 <0 | command, 5 bits | slot, 2 bits> 06 ... <sum of every byte before it, 7 bits> F7   (command 0, the greeting, has no sum)
//
// A patch is a row of sections, each a type byte and packed fields, filled up to a whole byte. Uploaded, the sections run on
// and are cut into packets; read, every section is asked for and comes by itself. docs/devices/clavia-nordmodular.md.
import { MODULES } from './clavia-nordmodular-modules.js';

export const POLY = 1, COMMON = 0;
const T = { HEADER: 33, TITLE: 39, NAME: 55, MODULES: 74, PARAMS: 77, CABLES: 82, NAMES: 90, CUSTOM: 91, CONTROLS: 96, KNOBS: 98, MORPHS: 101, NOTES: 105 };
export const SECTION = T;
const bitsFor = (max) => 32 - Math.clz32(max);
const PARAMS = {}, PINS = {}, NONE = [];
/** [name, highest value, bits, starting value] of each parameter: the OS packs a value in as few bits as its highest value needs. */
export const paramsOf = (type) => PARAMS[type] ||= (() => { const p = MODULES[type]?.[5] || NONE, o = []; for (let i = 0; i < p.length; i += 3) o.push([p[i], p[i + 1], bitsFor(p[i + 1]), p[i + 2]]); return o; })();
const KIND = { A: 'audio', C: 'control', L: 'logic', S: 'slave' };
const pins = (s) => (s ? s.split(',').map((x) => ({ kind: KIND[x[0]], name: x.slice(1) })) : []);
/** { ins, outs }: the connectors of a module type, each { kind, name }, in the numbers the unit uses. */
export const connectorsOf = (type) => PINS[type] ||= { ins: pins(MODULES[type]?.[3]), outs: pins(MODULES[type]?.[4]) };
export const rowsOf = (type) => MODULES[type]?.[2] || 2;
export const typeName = (type) => MODULES[type]?.[0] || `Module ${type}`;
export const newModule = (type, index, x = 0, y = 0, name) => ({ type, index, x, y, name: name ?? typeName(type).slice(0, 16), values: paramsOf(type).map((p) => p[3]) });

class Writer {
  constructor() { this.out = []; this.acc = 0; this.n = 0; }
  put(v, bits) { for (let i = bits - 1; i >= 0; i--) { this.acc = (this.acc << 1) | ((v >> i) & 1); if (++this.n === 8) { this.out.push(this.acc); this.acc = 0; this.n = 0; } } return this; }
  text(s) { let i = 0; for (; i < Math.min(16, s.length); i++) this.put(s.charCodeAt(i) & 255, 8); if (i < 16) this.put(0, 8); return this; }
  align() { if (this.n) this.put(0, 8 - this.n); return this; }
}
class Reader {
  constructor(bytes) { this.d = bytes; this.at = 0; }
  get(bits) { let v = 0; for (let i = 0; i < bits; i++, this.at++) v = (v << 1) | (((this.d[this.at >> 3] ?? 0) >> (7 - (this.at & 7))) & 1); return v; }
  text() { let s = ''; for (let i = 0; i < 16; i++) { const c = this.get(8); if (!c) break; s += String.fromCharCode(c); } return s; }
  align() { this.at = (this.at + 7) & ~7; }
  get left() { return this.d.length * 8 - this.at; }
}

// ---- the patch header: [key, bits], in order. `_` = kept as it came. Voices, 1-32, travel as one less
// split: where the bar between the two areas stood in the window of the maker's program; no setting of the unit, kept as it is
export const HEADER = [
  ['keyLow', 7], ['keyHigh', 7], ['velLow', 7], ['velHigh', 7], ['bend', 5], ['portamento', 7], ['portaAuto', 1], ['pedal', 1], ['voices', 5], ['split', 14], ['octave', 3],
  ['red', 1], ['blue', 1], ['yellow', 1], ['gray', 1], ['green', 1], ['purple', 1], ['white', 1], ['retrigCommon', 1], ['retrigPoly', 1], ['flags', 4], ['_c', 3],
];
const area = () => ({ modules: [], cables: [] });
export const emptyPatch = (name = 'Init') => ({
  name, head: { keyLow: 0, keyHigh: 127, velLow: 0, velHigh: 127, bend: 2, portamento: 0, portaAuto: 0, pedal: 1, voices: 1, split: 600, octave: 2, red: 1, blue: 1, yellow: 1, gray: 1, green: 1, purple: 1, white: 1, retrigCommon: 1, retrigPoly: 1, flags: 15, _c: 0 },
  areas: [area(), area()], morphs: [0, 0, 0, 0], morphKeys: [0, 0, 0, 0], morphMap: [], knobs: new Array(23).fill(null), controls: [], notes: [[64, 0, 0], [64, 0, 0]], text: '',
});

const putTarget = (w, t) => w.put(t.area, 2).put(t.module, 7).put(t.param, 7);
const getTarget = (r) => ({ area: r.get(2), module: r.get(7), param: r.get(7) });

const WRITE = {
  [T.NAME]: (w, p) => w.put(0, 24).text(p.name),
  [T.HEADER]: (w, p) => { for (const [k, n] of HEADER) w.put(k === 'voices' ? p.head[k] - 1 : p.head[k], n); },
  [T.MODULES]: (w, p, a) => { const m = p.areas[a].modules; w.put(a, 1).put(m.length, 7); for (const x of m) w.put(x.type, 7).put(x.index, 7).put(x.x, 7).put(x.y, 7); },
  [T.NOTES]: (w, p) => { const n = p.notes, one = (x) => { for (const v of x) w.put(v, 7); }; one(n[0]); w.put(n.length - 2, 5); n.slice(1).forEach(one); },
  // a cable: colour, the end it was drawn from (module, connector, 1 = output), the input it goes to
  [T.CABLES]: (w, p, a) => { const c = p.areas[a].cables; w.put(a, 1).put(c.length, 15); for (const x of c) w.put(x.color, 3).put(x.from, 7).put(x.fromPin, 6).put(x.fromOut, 1).put(x.to, 7).put(x.toPin, 6); },
  [T.PARAMS]: (w, p, a) => { const m = p.areas[a].modules.filter((x) => paramsOf(x.type).length); w.put(a, 1).put(m.length, 7); for (const x of m) { w.put(x.index, 7).put(x.type, 7); paramsOf(x.type).forEach(([, , n], i) => w.put(x.values[i], n)); } },
  [T.MORPHS]: (w, p) => { p.morphs.forEach((v) => w.put(v, 7)); p.morphKeys.forEach((v) => w.put(v, 2)); w.put(p.morphMap.length, 5); for (const m of p.morphMap) w.put(m.area, 1).put(m.module, 7).put(m.param, 7).put(m.group, 2).put(m.range & 255, 8); },
  [T.KNOBS]: (w, p) => { for (const k of p.knobs) if (k) putTarget(w.put(1, 1), k); else w.put(0, 1); },
  [T.CONTROLS]: (w, p) => { w.put(p.controls.length, 7); for (const c of p.controls) putTarget(w.put(c.cc, 7), c); },
  [T.CUSTOM]: (w, p, a) => { w.put(a, 1).put(0, 7); },
  [T.NAMES]: (w, p, a) => { const m = p.areas[a].modules; w.put(a, 1).put(m.length, 7); for (const x of m) w.put(x.index, 8).text(x.name); },
};
const find = (p, a, i) => p.areas[a].modules.find((x) => x.index === i);
const READ = {
  [T.NAME]: (r, p) => { r.get(24); p.name = r.text(); },
  [T.TITLE]: (r, p) => { p.name = r.text(); },
  [T.HEADER]: (r, p) => { for (const [k, n] of HEADER) p.head[k] = r.get(n) + (k === 'voices' ? 1 : 0); },
  [T.MODULES]: (r, p) => { const a = r.get(1), n = r.get(7); p.areas[a].modules = Array.from({ length: n }, () => { const type = r.get(7); return { type, index: r.get(7), x: r.get(7), y: r.get(7), name: '', values: [] }; }); },
  [T.NOTES]: (r, p) => { const one = () => [r.get(7), r.get(7), r.get(7)], a = one(), n = r.get(5); p.notes = [a, ...Array.from({ length: n + 1 }, one)]; },
  [T.CABLES]: (r, p) => { const a = r.get(1), n = r.get(15); p.areas[a].cables = Array.from({ length: n }, () => ({ color: r.get(3), from: r.get(7), fromPin: r.get(6), fromOut: r.get(1), to: r.get(7), toPin: r.get(6) })); },
  [T.PARAMS]: (r, p) => {
    const a = r.get(1), n = r.get(7);
    for (let i = 0; i < n; i++) { const index = r.get(7), type = r.get(7), list = paramsOf(type); if (!list.length) throw new Error(`Unknown module type ${type}.`); const values = list.map(([, , b]) => r.get(b)), m = find(p, a, index); if (m) m.values = values; }
  },
  [T.MORPHS]: (r, p) => { p.morphs = [0, 1, 2, 3].map(() => r.get(7)); p.morphKeys = [0, 1, 2, 3].map(() => r.get(2)); p.morphMap = Array.from({ length: r.get(5) }, () => { const area = r.get(1), module = r.get(7), param = r.get(7), group = r.get(2), v = r.get(8); return { area, module, param, group, range: v > 127 ? v - 256 : v }; }); },
  [T.KNOBS]: (r, p) => { p.knobs = Array.from({ length: 23 }, () => (r.get(1) ? getTarget(r) : null)); },
  [T.CONTROLS]: (r, p) => { p.controls = Array.from({ length: r.get(7) }, () => ({ cc: r.get(7), ...getTarget(r) })); },
  [T.CUSTOM]: (r) => { r.get(1); for (let n = r.get(7); n; n--) { r.get(7); for (let k = r.get(8); k; k--) r.get(8); } },
  [T.NAMES]: (r, p) => { const a = r.get(1); for (let n = r.get(7); n; n--) { const i = r.get(8), s = r.text(), m = find(p, a, i); if (m) m.name = s; } },
};
export function section(type, p, a) { const w = new Writer().put(type, 8); WRITE[type](w, p, a); return w.align().out; }
/** Reads the sections of one or more replies into p. The OS can leave one filler byte at the end. */
export function readSections(bytes, p) {
  const r = new Reader(bytes);
  while (r.left >= 8 && !(r.at && r.left === 8)) { const type = r.get(8); if (!READ[type]) throw new Error(`Unknown part ${type} in the patch.`); READ[type](r, p); r.align(); }
  return p;
}
/** Every section of an upload, in the order they are sent. */
export const sections = (p) => [
  section(T.NAME, p), section(T.HEADER, p), section(T.MODULES, p, POLY), section(T.MODULES, p, COMMON), section(T.NOTES, p), section(T.CABLES, p, POLY), section(T.CABLES, p, COMMON),
  section(T.PARAMS, p, POLY), section(T.PARAMS, p, COMMON), section(T.MORPHS, p), section(T.KNOBS, p), section(T.CONTROLS, p), section(T.CUSTOM, p, POLY), section(T.CUSTOM, p, COMMON), section(T.NAMES, p, POLY), section(T.NAMES, p, COMMON),
];

// ---- messages
export const pack7 = (bytes) => { const w = []; let acc = 0, n = 0; for (const b of bytes) { acc = (acc << 8) | b; n += 8; while (n >= 7) { n -= 7; w.push((acc >> n) & 127); } acc &= (1 << n) - 1; } if (n) w.push((acc << (7 - n)) & 127); return w; };
const unpack7 = (s) => { const o = []; let acc = 0, n = 0; for (const b of s) { acc = (acc << 7) | b; n += 7; if (n >= 8) { n -= 8; o.push((acc >> n) & 255); acc &= (1 << n) - 1; } } return o; };
export const message = (command, slot, body) => { const m = [0xf0, 0x33, (command << 2) | slot, 6, ...body]; return [...m, m.reduce((a, b) => a + b, 0) & 127, 0xf7]; };
export const isOurs = (m) => m?.[0] === 0xf0 && m[1] === 0x33 && m[3] === 6 && m[m.length - 1] === 0xf7;
export const commandOf = (m) => (m[2] >> 2) & 31;
export const slotOf = (m) => m[2] & 3;
export const HELLO = [0xf0, 0x33, 0x00, 6, 0, 3, 3, 0xf7];
export const askPatch = (slot) => message(0x17, slot, [0x41, 0x35]);
/** The questions that bring a whole patch, each answered by its own packet. */
export const PARTS = [[0x20, 0x28], [0x4b, 1], [0x4b, 0], [0x53, 1], [0x53, 0], [0x4c, 1], [0x4c, 0], [0x66], [0x63], [0x61], [0x4e, 1], [0x4e, 0], [0x68]];
export const askPart = (slot, id, part) => message(0x17, slot, [id, ...part]);
export const isPacket = (m) => isOurs(m) && commandOf(m) >= 0x1c;
/** An answer of the unit carries the patch's number where an upload counts its parts; sent back it does harm (modules alone stop the OS). */
export const isReply = (m) => isPacket(m) && m[4] < 0x40;
export const packetData = (m) => unpack7(m.slice(5, -2));
const CHUNK = 166; // more in one packet is refused
/** An upload: packets, first and last marked, each with the number of sections that end in it. */
export function upload(slot, p) {
  const parts = sections(p), all = parts.flat(), ends = []; let at = 0; for (const s of parts) ends.push(at += s.length);
  const out = []; for (let i = 0; i < all.length; i += CHUNK) out.push(message(0x1c | (i === 0 ? 1 : 0) | (i + CHUNK >= all.length ? 2 : 0), slot, [0x40 | ends.filter((e) => e > i && e <= i + CHUNK).length, ...pack7(all.slice(i, i + CHUNK))]));
  return out;
}

// ---- the sound engine. Every voice, and the common area, must fit in one engine whole; the unit gives fewer voices when they don't.
const LIMIT = { cycles: 787, outs: 115, x: 1472, y: 1472, p: 3668 };
const EXTRA = { 1: 3, 63: 4 }; // the keyboard modules' values travel as outputs of the area that has them
/** What an area takes of one engine: { cycles, outs, x, y, p, percent }. */
export function needsOf(modules) {
  const n = { audio: 0, control: 0, cycles: 0, outs: 1, x: 0, y: 0, p: 0 };
  for (const { type } of modules) { const [a, c, outs, xa, ya, pa, xc, yc, pc] = MODULES[type]?.[6] || [0, 0, 0, 0, 0, 0, 0, 0, 0]; n.audio += a; n.control += c; n.outs += outs + (EXTRA[type] || 0); n.x += xa + xc; n.y += ya + yc; n.p += Math.max(0, pa - 1) + Math.max(0, pc - 1); }
  n.cycles = n.audio + (n.control >> 2); n.percent = ((n.audio + n.control / 4) / LIMIT.cycles) * 100; return n;
}
/** Do these fit in one engine: [[needs, how many times], ...]. */
const fits = (...list) => { const sum = (k) => list.reduce((t, [n, c]) => t + n[k] * c, 0); return sum('audio') + (sum('control') >> 2) <= LIMIT.cycles && ['outs', 'x', 'y', 'p'].every((k) => sum(k) <= LIMIT[k]); };
/** The voices the unit can give a patch with this many engines; 0: it does not run. The engine of the common area has 3 control cycles less. */
export function voicesFor(p, engines = 4) {
  const poly = needsOf(p.areas[POLY].modules), common = needsOf(p.areas[COMMON].modules); common.control += 3; if (!p.areas[COMMON].modules.length) common.outs = 0;
  if (!p.areas[POLY].modules.length) return fits([common, 1]) ? p.head.voices : 0;
  let each = 0, beside = 0; while (each < 32 && fits([poly, each + 1])) each++;
  if (!fits([common, 1])) return 0; while (beside < each && fits([poly, beside + 1], [common, 1])) beside++;
  return Math.min(p.head.voices, (engines - 1) * each + beside);
}

// ---- patch files (.pch): the same things as text, a block for each section
const FILE_HEADER = ['keyLow', 'keyHigh', 'velLow', 'velHigh', 'bend', 'portamento', 'portaAuto', 'voices', 'split', 'octave', 'retrigPoly', 'retrigCommon', 'f3', 'f2', 'f1', 'f0', 'red', 'blue', 'yellow', 'gray', 'green', 'purple', 'white'];
export function fromFile(text) {
  const p = emptyPatch(''), t = text.replace(/\r\n?/g, '\n'); let area2 = 0;
  const seen = {}; const nums = (l) => l.trim().split(/\s+/).map(Number);
  if (!/\[ModuleDump\]/.test(t)) throw new Error('This is not a Nord Modular patch file.');
  for (const [, block, body] of t.matchAll(/\[(\w+)\]\n([\s\S]*?)\[\/\1\]/g)) {
    const lines = body.split('\n').filter((l) => l.trim());
    if (/Dump$/.test(block) && /^\s*[01]\s*$/.test(lines[0] || '')) { area2 = Number(lines.shift()); }
    seen[block] = 1; const A = p.areas[area2];
    if (block === 'Header') { const v = nums(lines[lines.length - 1]); p.head.flags = 0; FILE_HEADER.forEach((k, i) => { if (v[i] == null) return; if (k[0] === 'f') p.head.flags |= (v[i] & 1) << k[1]; else p.head[k] = v[i]; }); }
    if (block === 'ModuleDump') A.modules = lines.map(nums).map(([index, type, x, y]) => ({ type, index, x, y, name: '', values: [] }));
    if (block === 'CableDump') A.cables = lines.map(nums).map(([color, to, toPin, toOut, from, fromPin, fromOut]) => (toOut ? { color, from: to, fromPin: toPin, fromOut: 1, to: from, toPin: fromPin } : { color, from, fromPin, fromOut, to, toPin }));
    if (block === 'ParameterDump') for (const [index, , , ...v] of lines.map(nums)) { const m = find(p, area2, index); if (m) m.values = v; }
    if (block === 'NameDump') for (const l of lines) { const [, i, s] = /^(\d+) ?(.*)$/.exec(l) || []; const m = i && find(p, area2, Number(i)); if (m) m.name = s.slice(0, 16); }
    if (block === 'CurrentNoteDump') { const v = nums(lines.join(' ')); p.notes = []; for (let i = 0; i + 2 < v.length; i += 3) p.notes.push(v.slice(i, i + 3)); }
    if (block === 'KnobMapDump') for (const [area, module, param, knob] of lines.map(nums)) if (knob < 23) p.knobs[knob] = { area, module, param };
    if (block === 'CtrlMapDump') p.controls = lines.map(nums).map(([area, module, param, cc]) => ({ cc, area, module, param }));
    if (block === 'MorphMapDump') { const v = nums(lines.join(' ')); p.morphs = v.slice(0, 4); p.morphMap = []; for (let i = 4; i + 4 < v.length; i += 5) p.morphMap.push({ area: v[i], module: v[i + 1], param: v[i + 2], group: v[i + 3], range: v[i + 4] }); }
    if (block === 'Notes') p.text = body.replace(/\n$/, '');
    if (block === 'CustomDump') for (const [index, , ...v] of lines.map(nums)) { const m = find(p, area2, index); if (m) m.custom = v; }
    if (block === 'KeyboardAssignment') p.morphKeys = nums(lines.join(' ')).slice(0, 4);
  }
  return p;
}
/** The patch as a .pch file. Connectors, held notes and values are written as the unit has them. */
/**
 * The list of a saved bank (.pchList): file names line by line, in the order of the memories; a line with a number says where
 * the next one goes. Returns [[place 0-98, file name], ...].
 */
export function bankList(text) {
  const out = []; let at = 1;
  for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    if (/\.pch/i.test(line)) { if (at > 99) break; out.push([at++ - 1, line.split(/[\\/]/).pop()]); continue; }
    const n = /^\d+$/.test(line) ? Number(line) : 0; if (n < at || n > 99) throw new Error('This is not a list of a saved bank.'); at = n;
  }
  return out;
}
export function toFile(p) {
  const o = [], line = (v) => `${v.join(' ')} `, block = (name, lines) => o.push(`[${name}]`, ...lines, `[/${name}]`), h = p.head;
  const each = (name, f) => { for (const a of [POLY, COMMON]) block(name, [`${a} `, ...f(p.areas[a])]); };
  block('Header', ['Version=Nord Modular patch 3.0', line(FILE_HEADER.map((k) => (k === 'f0' || k === 'f1' || k === 'f2' || k === 'f3' ? (h.flags >> k[1]) & 1 : h[k])))]);
  each('ModuleDump', (A) => A.modules.map((m) => line([m.index, m.type, m.x, m.y])));
  block('CurrentNoteDump', [line(p.notes.flat())]);
  each('CableDump', (A) => A.cables.map((c) => line([c.color, c.to, c.toPin, 0, c.from, c.fromPin, c.fromOut])));
  each('ParameterDump', (A) => A.modules.filter((m) => m.values.length).map((m) => line([m.index, m.type, m.values.length, ...m.values])));
  block('MorphMapDump', [line(p.morphs), ...(p.morphMap.length ? [line(p.morphMap.flatMap((m) => [m.area, m.module, m.param, m.group, m.range]))] : [])]);
  block('KeyboardAssignment', [line(p.morphKeys)]);
  block('KnobMapDump', p.knobs.flatMap((k, i) => (k ? [line([k.area, k.module, k.param, i])] : [])));
  block('CtrlMapDump', p.controls.map((c) => line([c.area, c.module, c.param, c.cc])));
  each('CustomDump', (A) => A.modules.filter((m) => m.custom?.length).map((m) => line([m.index, m.custom.length, ...m.custom])));
  each('NameDump', (A) => A.modules.map((m) => `${m.index} ${m.name}`));
  block('Notes', p.text ? p.text.split('\n') : []);
  return o.join('\r\n') + '\r\n';
}

// ---- a patch as plain bytes, for the app's libraries: 40 set places, then the sections, then the texts only a file has
export const COLORS = ['red', 'blue', 'yellow', 'gray', 'green', 'purple', 'white'];
/** Where the patch settings are: [key of the header, place]. The split point has two bytes. */
export const PLACES = { voices: 16, keyLow: 17, keyHigh: 18, velLow: 19, velHigh: 20, bend: 21, portamento: 22, portaAuto: 23, pedal: 24, octave: 27, retrigCommon: 28, retrigPoly: 29 };
const BODY = 40;
export function pack(p) {
  const d = new Uint8Array(BODY), h = p.head;
  for (let i = 0; i < 16; i++) d[i] = p.name.charCodeAt(i) || 0;
  for (const [k, at] of Object.entries(PLACES)) d[at] = h[k];
  d[25] = h.split >> 7; d[26] = h.split & 127; d.set(p.morphs, 30); d.set(p.morphKeys, 34); d[38] = COLORS.reduce((a, k, i) => a | (h[k] << i), 0); d[39] = h.flags;
  const body = sections(p).slice(2).flat(), more = {}; if (p.text) more.text = p.text;
  const custom = p.areas.map((A) => A.modules.filter((m) => m.custom?.some(Boolean)).map((m) => [m.index, ...m.custom])); if (custom.some((c) => c.length)) more.custom = custom;
  const extra = Object.keys(more).length ? new TextEncoder().encode(JSON.stringify(more)) : [], out = new Uint8Array(BODY + 2 + body.length + extra.length);
  out.set(d); out[BODY] = body.length >> 8; out[BODY + 1] = body.length & 255; out.set(body, BODY + 2); out.set(extra, BODY + 2 + body.length); return out;
}
export function unpack(d) {
  const p = emptyPatch(''), h = p.head; let n = 0; while (n < 16 && d[n]) p.name += String.fromCharCode(d[n++]);
  const len = (d[BODY] << 8) | d[BODY + 1]; if (len) readSections([...d.subarray(BODY + 2, BODY + 2 + len), 0], p);
  for (const [k, at] of Object.entries(PLACES)) h[k] = d[at];
  h.split = (d[25] << 7) | d[26]; p.morphs = [...d.subarray(30, 34)]; p.morphKeys = [...d.subarray(34, 38)]; COLORS.forEach((k, i) => { h[k] = (d[38] >> i) & 1; }); h.flags = d[39];
  if (d.length > BODY + 2 + len) { const more = JSON.parse(new TextDecoder().decode(d.subarray(BODY + 2 + len))); p.text = more.text || ''; more.custom?.forEach((list, a) => { for (const [i, ...v] of list) { const m = find(p, a, i); if (m) m.custom = v; } }); }
  return p;
}
/** The patches in a row of messages (uploads, or replies to the questions of a read): each begins with its name or its settings. */
export function patchesIn(msgs) {
  const out = []; let cur = null, data = [], start = true;
  for (const m of msgs) {
    if (!isPacket(m)) continue;
    const c = commandOf(m), bytes = packetData(m); if (c & 1 || start) { data = []; if ([T.NAME, T.TITLE, T.HEADER].includes(bytes[0])) { cur = { patch: emptyPatch(''), msgs: [] }; out.push(cur); } }
    start = !!(c & 2); if (!cur) continue; cur.msgs.push(m); data.push(...bytes);
    if (c & 2) { try { readSections(data, cur.patch); } catch { out.splice(out.indexOf(cur), 1); cur = null; } data = []; }
  }
  return out;
}
/** Everything that points at a module that is not there goes: the unit keeps such leftovers. Returns how many went. */
export function sweep(p) {
  let n = 0; const there = p.areas.map((A) => new Map(A.modules.map((m) => [m.index, m])));
  const keep = (list, ok) => list.filter((x) => ok(x) || (n++, false)), ok = (t) => t.area === 2 ? t.param < 4 : t.param < (there[t.area]?.get(t.module)?.values.length ?? 0);
  p.areas.forEach((A, a) => { const seen = new Set(); A.cables = keep(A.cables, (c) => {
    const f = there[a].get(c.from), t = there[a].get(c.to), k = [c.from, c.fromPin, c.fromOut, c.to, c.toPin].join(); if (!f || !t || seen.has(k)) return false; seen.add(k);
    const F = connectorsOf(f.type), O = connectorsOf(t.type); return c.fromPin < (c.fromOut ? F.outs : F.ins).length && c.toPin < O.ins.length;
  }); });
  p.knobs = p.knobs.map((k) => (k && !ok(k) ? (n++, null) : k)); p.controls = keep(p.controls, ok); p.morphMap = keep(p.morphMap, ok); return n;
}

// ---- edits of the patch in a slot; id: the number the unit gave the patch. Answered: all but param and range
const str = (s) => { const c = [...s.slice(0, 16)].map((x) => x.charCodeAt(0) & 127); return c.length < 16 ? [...c, 0] : c; };
const pin = (out, n) => (out << 6) | n;
const wire = (c) => [c.to, pin(0, c.toPin), c.from, pin(c.fromOut, c.fromPin)];
export const edit = {
  param: (s, id, area, module, param, value) => message(0x13, s, [id, 0x40, area, module, param, value]),
  range: (s, id, area, module, param, range) => message(0x13, s, [id, 0x43, area, module, param, Math.abs(range), range < 0 ? 1 : 0]),
  assign: (s, id, area, module, param, group) => message(0x17, s, [id, 0x64, 2 | area, module, param, group, 0, 0]),
  morphKey: (s, id, group, source) => message(0x17, s, [id, 0x67, group, source]),
  knob: (s, id, t, knob) => message(0x17, s, [id, 0x25, t.module, t.param, (t.area << 5) | knob]),
  knobOff: (s, id, knob) => message(0x17, s, [id, 0x26, knob]),
  control: (s, id, t, cc) => message(0x17, s, [id, 0x22, t.area, t.module, t.param, cc]),
  controlOff: (s, id, cc) => message(0x17, s, [id, 0x23, cc]),
  cable: (s, id, area, c) => message(0x17, s, [id, 0x50, 0x10 | (area << 3) | c.color, ...wire(c)]),
  cableOff: (s, id, area, c) => message(0x17, s, [id, 0x51, 2 | area, ...wire(c)]),
  remove: (s, id, area, module) => message(0x17, s, [id, 0x32, area, module]),
  move: (s, id, area, m) => message(0x17, s, [id, 0x34, area, m.index, m.x, m.y]),
  title: (s, id, area, m) => message(0x17, s, [id, 0x33, area, m.index, ...str(m.name)]),
  name: (s, id, name) => message(0x17, s, [id, 0x27, ...str(name)]),
  note: (s, id, on, note) => message(0x17, s, [id, 0x56, on ? 0 : 1, note]),
  /** The patch settings (voices, ranges, bend ...) alone. */
  header: (s, p) => { const b = section(T.HEADER, p); return message(0x1f, s, [0x41, ...pack7(b)]); },
  /** A new module with its values and name; its cables follow one by one. */
  insert: (s, p, area, m) => {
    const one = { areas: [] }; one.areas[area] = { modules: [m], cables: [] };
    const w = new Writer().put(48, 8).put(m.type, 8).put(area, 8).put(m.index, 8).put(m.x, 8).put(m.y, 8).text(m.name).align().out;
    const parts = [w, section(T.CABLES, one, area), section(T.PARAMS, one, area), section(T.CUSTOM, one, area), section(T.NAMES, { areas: [{ modules: [] }, { modules: [] }] }, area)];
    return message(0x1f, s, [0x40 | parts.length, ...pack7(parts.flat())]);
  },
};
/** Messages about the whole unit: banks, slots, settings. */
export const ask = {
  store: (slot, bank, place) => message(0x17, slot, [0x41, 0x0b, slot, bank, place]),
  load: (slot, bank, place) => message(0x17, slot, [0x41, 0x0a, slot, bank, place]),
  erase: (bank, place) => message(0x17, 0, [0x41, 0x0c, bank, place, 0]),
  names: (bank, place) => message(0x17, 0, [0x41, 0x14, bank, place]),
  slotsOn: (bits) => message(0x17, 0, [0x41, 0x07, bits]),
  active: (slot) => message(0x17, 0, [0x41, 0x09, slot]),
  settings: () => message(0x17, 0, [0x44, 2, 6, 8, 4]),
};
export const isAck = (m) => isOurs(m) && commandOf(m) === 0x16;
export const isError = (m) => isOurs(m) && commandOf(m) === 0x14 && m[5] === 0x7e;
/** What the unit says by itself: { voices: [4] }, { active }, { loaded: slot }, { param: {area, module, param, value} } ... or null. */
export function news(m) {
  if (!isOurs(m)) return null; const c = commandOf(m), b = m.slice(5, -2), slot = slotOf(m);
  if (c === 0x14) return b[0] === 5 ? { voices: b.slice(1, 5) } : b[0] === 9 ? { active: b[1] } : b[0] === 7 ? { on: b[1] } : b[0] === 0x38 ? { loaded: b[1] ?? slot }
    : b[0] === 0x39 ? { slot, id: m[4], lights: { list: 'lamps', from: b[1], values: [...b.slice(2)].flatMap((x) => [x & 3, (x >> 2) & 3, (x >> 4) & 3]).slice(0, 20) } }
    : b[0] === 0x3a ? { slot, id: m[4], lights: { list: 'meters', from: b[1], values: Array.from({ length: 5 }, (_, i) => b[2 + 2 * i] | (b[3 + 2 * i] << 7)) } } : null;
  if (c === 0x13 && b[0] === 0x40) return { slot, id: m[4], param: { area: b[1], module: b[2], param: b[3], value: b[4] } };
  return null;
}
/** The lights of the modules, as the OS keeps them: lamps (messages 39) and meters (3A). A lamp: 0 off, 1 on, 3 flickering; an output lamp: 1 normal, 2 near the limit, 3 too loud. */
export const LAMPS = { gate: [20, 23, 46, 52, 58, 84], rate: [24, 25, 26, 27, 28, 29, 30, 34, 35, 80, 110], level: [40, 102, 103, 104] };
export const METERS = { pair: [2, 127], step: [15, 17, 90, 91], gain: [21, 105] };
const LIGHTS = { lamps: Object.values(LAMPS).flat(), meters: Object.values(METERS).flat() };
/** Whose light is where in a message: voices first, then the common area, each by module number; the OS has room for 40. */
export const lightOrder = (p, list) => [POLY, COMMON].flatMap((area) => p.areas[area].modules.filter((m) => LIGHTS[list].includes(m.type)).map((m) => [area, m.index]).sort((a, b) => a[1] - b[1])).slice(0, 40);
/** Names in the answer to ask.names: [[bank, place, name], ...] and whether the list goes on (end: false). */
export function namesIn(m) {
  const b = m.slice(5, -2), out = []; let i = 5, bank = 0, place = -1;
  while (i < b.length) {
    const c = b[i]; if (c === 4 || c === 5) return { list: out, end: c === 4 };
    if (c === 3) { bank = b[i + 1]; place = b[i + 2]; i += 3; } else if (c === 1) { place = b[i + 1]; i += 2; } else if (c === 2) { place++; i++; continue; } else place++;
    let s = ''; while (s.length < 16 && i < b.length && b[i]) s += String.fromCharCode(b[i++]); if (s.length < 16) i++;
    out.push([bank, place, s]);
  }
  return { list: out, end: !out.length };
}
/** Does the answer to ask.names(bank, place) begin with that very place? */
export const firstName = (m, bank, place) => { const f = namesIn(m).list[0]; return !!f && f[0] === bank && f[1] === place; };

// ---- the unit's settings: [key, bits], then the name and the MIDI channel of each slot (16: off)
export const SETTINGS = [['clock', 1], ['velLow', 7], ['leds', 1], ['velHigh', 7], ['bpm', 8], ['local', 1], ['keyboard', 1], ['pedal', 1], ['sync', 5], ['tune', 8], ['pcReceive', 1], ['pcSend', 1], ['knobs', 1], ['_', 5]];
export const SETTINGS_SIZE = SETTINGS.length + 16 + 4;
export const isSettings = (m) => isPacket(m) && packetData(m)[0] === 3;
/** The answer to ask.settings as plain bytes: one a setting, 16 of name, 4 channels. */
export function readSettings(m) {
  const r = new Reader(packetData(m)), d = new Uint8Array(SETTINGS_SIZE); r.get(8); SETTINGS.forEach(([, n], i) => { d[i] = r.get(n); });
  const name = r.text(); for (let i = 0; i < name.length; i++) d[SETTINGS.length + i] = name.charCodeAt(i);
  const at = SETTINGS.length + 16; d.fill(16, at); for (let i = 0; i < 4; i++) { const c = r.get(8); if (r.get(8) !== 27) break; d[at + i] = c & 31; } return d;
}
export function writeSettings(d, slots = 4) {
  const w = new Writer().put(3, 8); SETTINGS.forEach(([, n], i) => w.put(d[i], n)); let s = ''; for (let i = 0; i < 16 && d[SETTINGS.length + i]; i++) s += String.fromCharCode(d[SETTINGS.length + i]);
  w.text(s); for (let i = 0; i < 4; i++) w.put(d[SETTINGS.length + 16 + i], 8).put(i < slots ? 27 : 0, 8); return message(0x1f, 0, [0x41, ...pack7(w.align().out)]);
}
