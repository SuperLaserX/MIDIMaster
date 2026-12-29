// Nord Modular G2: a patch and a performance as bytes. The unit's USB messages and the editor's files (.pch2, .prf2) hold
// the same sections: a type byte, a 16-bit length, then fields of odd widths, first bit first. Learnt from the OS's own
// parsers and checked against what it writes (docs/devices/clavia-nord-modular-g2.md). No screen, no unit.
import { MODULES, SETTINGS } from './clavia-g2-modules.js';

export const FX = 0, VOICE = 1, SET = 2; // the places a value can live: the two areas and the patch's own settings
export const VARS = 8, KNOBS = 120, MORPHS = 8;
export const NAME_LEN = 16, LABEL = 7, FIXED = [7, 17]; // FIXED: controllers no command takes away (volume, octave shift)

export class Bits {
  constructor(data = []) { this.d = data; this.at = 0; }
  get(n) { let v = 0; while (n--) { v = v * 2 + ((this.d[this.at >> 3] >> (7 - (this.at & 7))) & 1); this.at++; } return v; }
  signed(n) { const v = this.get(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; }
  put(n, v) { for (let i = n - 1; i >= 0; i--) { const b = this.at >> 3; if (b >= this.d.length) this.d.push(0); if (Math.floor(v / 2 ** i) & 1) this.d[b] |= 0x80 >> (this.at & 7); this.at++; } return this; }
  get left() { return this.d.length * 8 - this.at; }
  align() { this.at = (this.at + 7) & ~7; return this; }
}
export const crc16 = (d, from = 0, to = d.length) => { let c = 0; for (let k = from; k < to; k++) { c ^= d[k] << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; } return c; };
const text = (b, max = NAME_LEN) => { let s = ''; for (let i = 0; i < max; i++) { const c = b.get(8); if (!c) break; s += String.fromCharCode(c); } return s; };
const putText = (b, s, max = NAME_LEN) => { s = [...s].slice(0, max); for (const c of s) b.put(8, c.charCodeAt(0) & 255); if (s.length < max) b.put(8, 0); };
export const cleanName = (t, max = NAME_LEN) => String(t ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, max);

// ---- modules: the values of a module are those of the variation in view, followed by its modes (the settings all variations share)
export const paramCount = (type) => MODULES[type]?.params.length ?? 0;
const starts = (type) => MODULES[type].params.map((p) => p[2]);
export function newModule(type, index, x = 0, y = 0, name = '') {
  const d = MODULES[type], v = starts(type); return { type, index, x, y, color: 0, uprate: 0, leds: 0, name, labels: type === 121 ? [{ raw: [0, 0, 0, 0, 0, 0] }] : structuredClone(d.labels || []), vars: Array.from({ length: VARS + 2 }, () => [...v]), values: [...v, ...d.modes.map((m) => m[2] ?? 0)] };
}
/** What stands in `values` goes back into the variation it belongs to. */
export function settle(p) { for (const a of p.areas) for (const m of a.modules) m.vars[p.head.variation] = m.values.slice(0, m.vars[0].length); return p; }
/** Another variation comes into view. */
export function focus(p, v) { settle(p); p.head.variation = v; for (const a of p.areas) for (const m of a.modules) { const n = m.vars[0].length; m.values = [...m.vars[v], ...m.values.slice(n)]; } return p; }

// texts on the switches of a module: { param, texts }, 7 characters each; anything else a module keeps here stays as bytes: { raw }
const labelBytes = (l) => (l.raw ? l.raw : [1, 1 + l.texts.length * LABEL, l.param, ...l.texts.flatMap((t) => Array.from({ length: LABEL }, (_, i) => t.charCodeAt(i) & 255 || 0))]);
export const labelData = (list) => list.flatMap(labelBytes);
function labelsOf(d) {
  const out = []; for (let i = 0; i < d.length;) {
    const len = d[i + 1], k = (len - 1) / LABEL; if (d[i] !== 1 || k < 1 || k % 1 || i + 2 + len > d.length) return [{ raw: d }];
    out.push({ param: d[i + 2], texts: Array.from({ length: k }, (_, j) => String.fromCharCode(...d.slice(i + 3 + j * LABEL, i + 3 + (j + 1) * LABEL)).replace(/\0.*$/s, '')) }); i += 2 + len;
  } return out;
}
const HEAD = [['pre', [7, 7, 7, 7, 5, 5, 2, 7, 2, 7, 2, 1]]];
const emptySettings = () => SETTINGS.map((s) => Array.from({ length: VARS + 2 }, () => s.params.map((x) => x[2])));
export function emptyPatch(name = '') {
  return {
    name, head: { pre: Array(12).fill(0), voices: 1, bar: 400, barMode: 2, cables: 0x7f, mono: 1, variation: 0, category: 0 },
    areas: [{ modules: [], cables: [] }, { modules: [], cables: [] }], settings: emptySettings(),
    morphs: Array.from({ length: VARS + 2 }, () => []), morphVals: [], morphPre: Array(MORPHS).fill(0), knobs: Array(KNOBS).fill(null), controls: [{ cc: 7, area: SET, module: 2, param: 0 }, { cc: 17, area: SET, module: 7, param: 0 }],
    labels: Array.from({ length: MORPHS }, (_, i) => ({ param: 8 + i, texts: [`Src Gr${i + 1}`] })), notes: [[64, 0, 0], [64, 0, 0]], text: '', vars: VARS + 2, from: null,
  };
}

const byIndex = (A) => [...A.modules].sort((a, b) => a.index - b.index);
const section = (type, b) => { b.align(); const d = b.d; while (d.length < b.at >> 3) d.push(0); return [type, d.length >> 8, d.length & 255, ...d]; };
const target = (b) => ({ area: b.get(2), module: b.get(8), param: b.get(7) });
/** The sections of a patch in the order of the unit and the editor's files: [[type, key, bytes], ...]. */
export function sectionsOf(p) {
  settle(p); const out = [], add = (type, key, b) => out.push([type, `${type}:${key}`, section(type, b)]), H = p.head, pair = [VOICE, FX];
  let b = new Bits(); HEAD[0][1].forEach((n, i) => b.put(n, H.pre[i])); b.put(7, H.voices - 1).put(14, H.bar).put(3, H.barMode).put(7, H.cables).put(2, H.mono).put(8, H.variation).put(8, H.category); while (b.at < 120) b.put(4, 0); add(0x21, 0, b);
  for (const a of pair) {
    b = new Bits().put(2, a).put(8, p.areas[a].modules.length);
    for (const m of p.areas[a].modules) { const modes = m.values.slice(m.vars[0].length); b.put(8, m.type).put(8, m.index).put(7, m.x).put(7, m.y).put(8, m.color).put(1, m.uprate).put(1, m.leds).put(6, m.spare || 0).put(4, modes.length); for (const x of modes) b.put(6, x); }
    add(0x4a, a, b);
  }
  b = new Bits(); p.notes[0].forEach((x) => b.put(7, x)); b.put(5, Math.max(0, p.notes.length - 2)); p.notes.slice(1).forEach((n) => n.forEach((x) => b.put(7, x))); add(0x69, 0, b);
  for (const a of pair) {
    b = new Bits().put(2, a).put(12, 0).put(10, p.areas[a].cables.length);
    for (const c of p.areas[a].cables) b.put(3, c.color).put(8, c.from).put(6, c.fromPin).put(1, c.fromOut).put(8, c.to).put(6, c.toPin); add(0x52, a, b);
  }
  b = new Bits().put(2, SET).put(8, p.settings.length).put(8, p.vars); p.settings.forEach((g, i) => { b.put(8, i + 1).put(7, g[0].length); for (let v = 0; v < p.vars; v++) { b.put(8, v); for (const x of g[v]) b.put(7, x); } }); add(0x4d, SET, b);
  for (const a of pair) {
    const list = byIndex(p.areas[a]).filter((m) => m.vars[0].length); b = new Bits().put(2, a).put(8, list.length).put(8, list.length ? p.vars : 0);
    for (const m of list) { b.put(8, m.index).put(7, m.vars[0].length); for (let v = 0; v < p.vars; v++) { b.put(8, v); for (const x of m.vars[v]) b.put(7, x); } } add(0x4d, a, b);
  }
  b = new Bits().put(8, p.vars).put(4, MORPHS); p.morphPre.forEach((x) => b.put(2, x));
  for (let v = 0; v < p.vars; v++) {
    b.put(8, v); (p.morphVals[v] || Array(MORPHS).fill(0)).forEach((x) => b.put(7, x)); const l = p.morphs[v] || []; b.put(8, l.length);
    for (const m of l) b.put(2, m.area).put(8, m.module).put(7, m.param).put(4, m.morph).put(8, m.range & 255);
  } add(0x65, 0, b);
  b = new Bits().put(16, KNOBS); for (const k of p.knobs) if (!k) b.put(1, 0); else b.put(1, 1).put(2, k.area).put(8, k.module).put(2, k.led ? 1 : 0).put(7, k.param); add(0x62, 0, b);
  b = new Bits().put(7, p.controls.length); for (const c of p.controls) b.put(7, c.cc).put(2, c.area).put(8, c.module).put(7, c.param); add(0x60, 0, b);
  for (const a of [SET, VOICE, FX]) {
    const mods = (a === SET ? [{ index: 1, labels: p.labels }] : byIndex(p.areas[a])).filter((m) => m.labels.length); b = new Bits().put(2, a).put(8, mods.length);
    for (const m of mods) { const d = labelData(m.labels); b.put(8, m.index).put(8, d.length); for (const x of d) b.put(8, x); } add(0x5b, a, b);
  }
  for (const a of pair) { b = new Bits().put(2, a).put(6, p.areas[a].mark || 0).put(8, p.areas[a].modules.length); for (const m of byIndex(p.areas[a])) { b.put(8, m.index); putText(b, m.name); } add(0x5a, a, b); }
  b = new Bits(); for (const c of p.text) b.put(8, c.charCodeAt(0) & 255); add(0x6f, 0, b);
  return out;
}

/** Sections one after the other: [[type, data], ...]; throws when a length runs past the end. The unit puts a two-byte mark (2D) between some. */
export function split(d, at = 0, end = d.length) {
  const out = []; while (at < end) { if (d[at] === 0x2d) { at += 2; continue; } const n = d[at + 1] << 8 | d[at + 2]; if (at + 3 + n > end) throw new Error('The patch data is cut short.'); out.push([d[at], d.slice(at + 3, at + 3 + n)]); at += 3 + n; } return out;
}
const READ = {
  0x21(p, b) { const H = p.head; H.pre = HEAD[0][1].map((n) => b.get(n)); H.voices = b.get(7) + 1; H.bar = b.get(14); H.barMode = b.get(3); H.cables = b.get(7); H.mono = b.get(2); H.variation = b.get(8); H.category = b.get(8); },
  0x4a(p, b) {
    const a = b.get(2), n = b.get(8), A = p.areas[a]; if (!A) throw new Error('This patch has an area the G2 does not know.'); A.modules = [];
    for (let i = 0; i < n; i++) {
      const type = b.get(8), m = { type, index: b.get(8), x: b.get(7), y: b.get(7), color: b.get(8), uprate: b.get(1), leds: b.get(1), name: '', labels: [], vars: [], values: [], spare: b.get(6) };
      const modes = Array.from({ length: b.get(4) }, () => b.get(6)); if (!MODULES[type]) throw new Error(`This patch has a module of an unknown type (${type}).`); m.modes = modes; A.modules.push(m);
    }
  },
  0x69(p, b) { const one = () => [b.get(7), b.get(7), b.get(7)]; p.notes = [one()]; const n = b.get(5) + 1; for (let i = 0; i < n; i++) p.notes.push(one()); },
  0x52(p, b) { const a = b.get(2); b.get(12); const n = b.get(10); p.areas[a].cables = Array.from({ length: n }, () => ({ color: b.get(3), from: b.get(8), fromPin: b.get(6), fromOut: b.get(1), to: b.get(8), toPin: b.get(6) })); },
  0x4d(p, b) {
    const a = b.get(2), n = b.get(8), vars = b.get(8); if (a === SET || n) p.vars = vars;
    for (let i = 0; i < n; i++) {
      const index = b.get(8), k = b.get(7), list = Array.from({ length: vars }, () => { b.get(8); return Array.from({ length: k }, () => b.get(7)); });
      if (a === SET) p.settings[index - 1] = list; else { const m = p.areas[a].modules.find((x) => x.index === index); if (m) m.vars = list; }
    }
  },
  0x65(p, b) {
    const n = b.get(8), k = b.get(4); p.morphPre = Array.from({ length: k }, () => b.get(2)); p.morphs = []; p.morphVals = [];
    for (let i = 0; i < n; i++) { const v = b.get(8); p.morphVals[v] = Array.from({ length: k }, () => b.get(7)); const c = b.get(8); p.morphs[v] = Array.from({ length: c }, () => ({ ...target(b), morph: b.get(4), range: b.signed(8) })); }
  },
  0x62(p, b) { const n = b.get(16); p.knobs = Array.from({ length: n }, () => { if (!b.get(1)) return null; const area = b.get(2), module = b.get(8), led = b.get(2); return { area, module, param: b.get(7), led }; }); },
  0x60(p, b) { const n = b.get(7); p.controls = Array.from({ length: n }, () => ({ cc: b.get(7), ...target(b) })); },
  0x5b(p, b) {
    const a = b.get(2), n = b.get(8);
    for (let i = 0; i < n; i++) { const index = b.get(8), d = Array.from({ length: b.get(8) }, () => b.get(8)), list = labelsOf(d); if (a === SET) { if (index === 1) p.labels = list; } else { const m = p.areas[a].modules.find((x) => x.index === index); if (m) m.labels = list; } }
  },
  0x5a(p, b) { const a = b.get(2); p.areas[a].mark = b.get(6); const n = b.get(8); for (let i = 0; i < n; i++) { const index = b.get(8), t = text(b), m = p.areas[a].modules.find((x) => x.index === index); if (m) m.name = t; } },
  0x6f(p, b) { let s = ''; while (b.left >= 8) s += String.fromCharCode(b.get(8)); p.text = s; },
};
/** A patch from its sections. What was read is kept: a part nobody changes goes back byte for byte. */
export function patchOf(list, name = '') {
  const p = emptyPatch(name); p.from = [];
  for (const [type, d] of list) READ[type]?.(p, new Bits(d));
  for (const a of p.areas) for (const m of a.modules) {
    const v = starts(m.type); while (m.vars.length < p.vars) m.vars.push([...v]); m.vars = m.vars.map((x) => v.map((s, i) => x[i] ?? s)); const mo = MODULES[m.type].modes; m.values = [...m.vars[Math.min(p.head.variation, p.vars - 1)], ...(m.modes.length ? m.modes : mo.map((x) => x[2] ?? 0))]; delete m.modes;
  }
  const now = new Map(sectionsOf(p).map(([, key, raw]) => [key, raw])), hex = (x) => x.join();
  for (const [type, d] of list) { const key = keyOf(type, d); p.from.push({ type, key, raw: [type, d.length >> 8, d.length & 255, ...d], made: now.has(key) ? hex(now.get(key)) : null }); }
  return p;
}
const keyOf = (type, d) => `${type}:${[0x4a, 0x52, 0x4d, 0x5b, 0x5a].includes(type) ? d[0] >> 6 : 0}`;
/** The bytes of a patch: the parts it was read with where nothing changed, new ones for the rest. `whole`: every part is there and
 * in order, as the unit demands of a performance (a slot is read without the keyboard notes and the text). */
export function bytesOf(p, skip = [], whole = true) {
  const made = sectionsOf(p).filter(([t]) => !skip.includes(t)); if (!p.from) return made.flatMap((s) => s[2]);
  const now = new Map(made.map(([, k, raw]) => [k, raw])), out = [];
  if (whole && made.some(([, k]) => !p.from.some((f) => f.key === k))) {
    for (const [, k, raw] of made) { const f = p.from.find((x) => x.key === k); out.push(...(f && raw.join() === f.made ? f.raw : raw)); }
    for (const f of p.from) if (!now.has(f.key) && !skip.includes(f.type)) out.push(...f.raw); return out;
  }
  for (const f of p.from) { if (skip.includes(f.type)) continue; const n = now.get(f.key); out.push(...(n && n.join() !== f.made ? n : f.raw)); now.delete(f.key); }
  const base = p.from.length ? new Map(sectionsOf(emptyPatch()).map(([, k, raw]) => [k, raw.join()])) : new Map(); // a part the file had not: only when it holds something
  for (const [k, raw] of now) if (raw.join() !== base.get(k)) out.push(...raw); return out;
}

// ---- a performance: four patches, what each slot does, the clock, and the global knobs
const SLOT = ['on', 'keyboard', 'hold', 'bank', 'place', 'low', 'high'];
export const SLOTS = ['A', 'B', 'C', 'D'];
export const emptyPerf = (name = '') => ({ name, pre: 0, spare: 0, focus: 0, global: 0, zones: 0, tempo: 120, trig: 0, run: 0, tail: [0, 0], slots: SLOTS.map((_, i) => ({ name: '', on: +(i === 0), keyboard: +(i === 0), hold: 0, bank: 0, place: 0, low: 0, high: 127, rest: [0, 0, 0] })), knobs: Array(KNOBS).fill(null), from: null });
/** Section 11: everything of a performance but its patches and global knobs. */
export function perfSection(q) {
  const b = new Bits().put(8, q.pre).put(4, q.spare).put(2, q.focus).put(2, q.global).put(8, q.zones).put(8, q.tempo).put(8, q.trig).put(8, q.run); q.tail.forEach((x) => b.put(8, x));
  for (const s of q.slots) { putText(b, s.name); for (const k of SLOT) b.put(8, s[k]); s.rest.forEach((x) => b.put(8, x)); } return section(0x11, b);
}
export function perfFrom(d, q = emptyPerf()) {
  const b = new Bits(d); Object.assign(q, { pre: b.get(8), spare: b.get(4), focus: b.get(2), global: b.get(2), zones: b.get(8), tempo: b.get(8), trig: b.get(8), run: b.get(8), tail: [b.get(8), b.get(8)] });
  for (const s of q.slots) { s.name = text(b); for (const k of SLOT) s[k] = b.get(8); s.rest = [b.get(8), b.get(8), b.get(8)]; } return q;
}
export function globalSection(q) { const b = new Bits().put(16, q.knobs.length); for (const k of q.knobs) if (!k) b.put(1, 0); else b.put(1, 1).put(2, k.area).put(8, k.module).put(2, k.led ? 1 : 0).put(7, k.param).put(2, k.slot); return section(0x5f, b); }
export function globalFrom(d) { const b = new Bits(d); return Array.from({ length: b.get(16) }, () => { if (!b.get(1)) return null; const area = b.get(2), module = b.get(8), led = b.get(2), param = b.get(7); return { area, module, param, led, slot: b.get(2) }; }); }

// ---- the editor's files: a text head, two bytes, the sections, a checksum. Files hold 9 variations, the unit 10.
const FILE_VARS = 9, isRead = (x) => [...x].map((c) => c.charCodeAt(0));
const fileHead = (perf) => isRead(`Version=Nord Modular G2 File Format 1\r\nType=${perf ? 'Performance' : 'Patch'}\r\nVersion=23\r\nInfo=BUILD 266\r\n\0`);
const inFile = (p) => { const vars = p.vars; p.vars = FILE_VARS; try { return bytesOf(p, [], !p.file); } finally { p.vars = vars; } };
/** { patch } or { perf, patches } from the bytes of a .pch2 or .prf2 file. */
export function fromFile(data, name = '') {
  const d = Array.from(data), nul = d.indexOf(0), head = nul > 0 && nul < 400 ? String.fromCharCode(...d.slice(0, nul)) : ''; if (!/Nord Modular G2/.test(head)) throw new Error('This is not a Nord Modular G2 file.');
  const at = nul + 1, end = d.length - 2, version = d[at], type = d[at + 1]; if ((d[end] << 8 | d[end + 1]) !== crc16(d, at, end)) throw new Error('The file is damaged: its checksum is wrong.');
  const list = split(d, at + 2, end), keep = { head: d.slice(0, at), version }; name = cleanName(name);
  if (type === 0) { const patch = patchOf(list, name); patch.file = keep; return { patch }; }
  if (type !== 1) throw new Error('This G2 file holds neither a patch nor a performance.');
  const perf = emptyPerf(name), groups = []; perf.from = []; perf.file = keep;
  for (const [t, x] of list) if (t === 0x11) { perfFrom(x, perf); perf.from.push([t, x, perfSection(perf).join()]); } else if (t === 0x5f) { perf.knobs = globalFrom(x); perf.from.push([t, x, globalSection(perf).join()]); } else { if (t === 0x21) groups.push([]); groups.at(-1)?.push([t, x]); }
  const patches = groups.slice(0, 4).map((g, i) => patchOf(g, perf.slots[i].name)); while (patches.length < 4) patches.push(emptyPatch()); return { perf, patches };
}
const closed = (head, body) => { const c = crc16(body); return Uint8Array.from([...head, ...body, c >> 8, c & 255]); };
export const toFile = (p) => closed(p.file?.head || fileHead(false), [p.file?.version ?? 0x17, 0, ...inFile(p)]);
/** The sections of a performance, also what an upload carries. `make` turns a patch into its bytes. */
export function perfBytes(q, patches, make = bytesOf) {
  q.slots.forEach((s, i) => { s.name = cleanName(patches[i].name); }); const raw = (t, made) => { const f = q.from?.find((x) => x[0] === t); return f && f[2] === made.join() ? [t, f[1].length >> 8, f[1].length & 255, ...f[1]] : made; };
  return [...raw(0x11, perfSection(q)), ...patches.flatMap((p) => make(p)), ...raw(0x5f, globalSection(q))];
}
export const perfToFile = (q, patches) => closed(q.file?.head || fileHead(true), [q.file?.version ?? 0x17, 1, ...perfBytes(q, patches, inFile)]);
