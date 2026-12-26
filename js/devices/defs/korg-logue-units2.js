// User units of the logue SDK 2 (drumlogue, NTS-1 mkII, NTS-3): an ELF file for ARM with a section .unit_header, read, described and checked.
// From the published SDK (platform/*/common/runtime.h, unit_genericfx.h) and checked against units made with it. A unit is the file as it is.
// These units run the code of what is loaded: a faulty one stops them, so the editor checks everything it can before one goes in.

const upTo = (n) => Array.from({ length: n }, (_, i) => i), u16 = (d, o) => d[o] | d[o + 1] << 8, s16 = (d, o) => (u16(d, o) << 16) >> 16, u32 = (d, o) => (d[o] | d[o + 1] << 8 | d[o + 2] << 16 | d[o + 3] << 24) >>> 0;
const text = (d, o, n = 256) => { const l = [...d.subarray(o, o + n)], end = l.indexOf(0); return String.fromCharCode(...(end < 0 ? l : l.slice(0, end)).filter((c) => c > 31 && c < 127)).trim(); };
export const MODULES = { 1: 'mod effect', 2: 'delay', 3: 'reverb', 4: 'oscillator', 5: 'synth', 6: 'master effect', 7: 'generic effect' };
const KB = 1024, aWord = (t) => `${t[0] === 'o' ? 'an' : 'a'} ${t}`;
/** The heads: where the name, the number of settings and the settings lie, and how long a setting is. room: bytes a module's unit may take in memory. */
export const PLATFORMS = {
  drumlogue: { id: 4, name: 'drumlogue', file: '.drmlgunit', head: 596, target: 2, at: [6, 10, 14, 18, 22], nameLen: 14, count: 40, params: 44, each: 23, most: 24, modules: [2, 3, 5, 6] },
  nts1mkii: { id: 5, name: 'NTS-1 mkII', file: '.nts1mkiiunit', head: 408, target: 4, at: [8, 12, 16, 20, 24], nameLen: 20, count: 52, params: 56, each: 32, most: 11, modules: [1, 2, 3, 4], room: { 1: 16 * KB, 2: 24 * KB, 3: 24 * KB, 4: 48 * KB } },
  nts3: { id: 6, name: 'NTS-3', file: '.nts3unit', head: 376, target: 4, at: [8, 12, 16, 20, 24], nameLen: 20, count: 52, params: 56, each: 32, most: 8, modules: [7], room: { 7: 32 * KB } },
};
const OTHERS = { 1: 'the prologue', 2: 'the minilogue xd', 3: 'the NTS-1', 4: 'the drumlogue', 5: 'the NTS-1 mkII', 6: 'the NTS-3', 7: 'the microKORG2' };
export const TYPES = ['', '%', 'dB', 'ct', 'semitones', 'oct', 'Hz', 'kHz', 'BPM', 'ms', 's', '', '', '', '', '', '', '', 'note'], TYPE = { list: [11, 12, 13], dryWet: 14, pan: 15, onOff: 17, note: 18 };
const NEEDED = ['unit_init', 'unit_render', 'unit_reset', 'unit_resume', 'unit_suspend', 'unit_set_param_value', 'unit_get_param_value'];

/** The sections and segments of a file; null when it is not whole. */
function elf(b) {
  if (!b || b.length < 52 || u32(b, 0) !== 0x464c457f || b[4] !== 1 || b[5] !== 1) return null;
  const at = u32(b, 32), each = u16(b, 46), n = u16(b, 48), si = u16(b, 50), pat = u32(b, 28), pe = u16(b, 42), pn = u16(b, 44);
  if (each < 40 || !n || si >= n || at + each * n > b.length || (pn && (pe < 32 || pat + pe * pn > b.length))) return null;
  const secs = upTo(n).map((i) => { const o = at + each * i; return { nameAt: u32(b, o), type: u32(b, o + 4), flags: u32(b, o + 8), addr: u32(b, o + 12), at: u32(b, o + 16), size: u32(b, o + 20), link: u32(b, o + 24) }; });
  const segs = upTo(pn).map((i) => { const o = pat + pe * i; return { type: u32(b, o), at: u32(b, o + 4), addr: u32(b, o + 8), size: u32(b, o + 16), mem: u32(b, o + 20), flags: u32(b, o + 24) }; });
  if (secs.some((s) => s.type !== 8 && s.type !== 0 && s.at + s.size > b.length) || segs.some((s) => s.at + s.size > b.length || s.size > s.mem)) return null;
  for (const s of secs) s.name = secs[si].at + s.nameAt < b.length ? text(b, secs[si].at + s.nameAt, 64) : '';
  return { type: u16(b, 16), machine: u16(b, 18), secs, segs };
}
/** The functions and data a file gives to the unit: name -> { value, size, kind }. */
function exportsOf(b, e) {
  const out = new Map(), t = e.secs.find((s) => s.type === 11), names = t && e.secs[t.link]; if (!names) return out;
  for (let o = t.at; o + 16 <= t.at + t.size; o += 16) if (u16(b, o + 14) && u32(b, o) < names.size) out.set(text(b, names.at + u32(b, o), 80), { value: u32(b, o + 4), size: u32(b, o + 8), kind: b[o + 12] & 15 });
  return out;
}
/** What the head of a unit says: { platform, module, api, name, version, params }; h: its bytes. null: not one of platform P. */
export function headOf2(h, P) {
  if (!h || h.length < P.params) return null;
  const [api, dev, unit, version, name] = P.at, target = u16(h, 4 + 0), v = u32(h, version), three = (x) => `${x >> 16 & 127}.${x >> 8 & 127}.${x & 127}`, count = u32(h, P.count);
  return {
    size: u32(h, 0), platform: target >> 8 & 127, module: target & 127, api: u32(h, api), apiText: three(u32(h, api)), dev: u32(h, dev), unit: u32(h, unit), name: text(h, name, P.nameLen) || '(no name)', version: three(v), count,
    params: upTo(Math.min(count, P.most)).filter((i) => P.params + P.each * (i + 1) <= h.length).map((i) => { const o = P.params + P.each * i; return { min: s16(h, o), max: s16(h, o + 2), center: s16(h, o + 4), init: s16(h, o + 6), type: h[o + 8], frac: h[o + 9] & 15, decimal: h[o + 9] >> 4 & 1, name: text(h, o + 10, P.each - 10) }; }),
  };
}
/** A unit file taken apart: { elf, head, exports, memory } or null. */
export function readUnit2(b, P) {
  const e = elf(b), s = e?.secs.find((x) => x.name === '.unit_header'); if (!s) return null;
  const head = headOf2(b.subarray(s.at, s.at + s.size), P); if (!head) return null;
  const load = e.segs.filter((x) => x.type === 1); return { elf: e, section: s, head, exports: exportsOf(b, e), memory: load.reduce((n, x) => Math.max(n, x.addr + x.mem), 0) };
}
/** A value of a setting as the unit would show it. A list has its texts in the code of the unit: its number stays. */
export function shown2(p, v) {
  if (p.type === TYPE.onOff) return v ? 'On' : 'Off'; if (p.type === TYPE.list[0] || p.type === TYPE.list[1] || p.type === TYPE.list[2]) return String(v);
  if (p.type === TYPE.note) return `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][((v % 12) + 12) % 12]}${Math.floor(v / 12) - 1}`;
  const n = p.frac ? (p.decimal ? v / 10 ** p.frac : v / 2 ** p.frac) : v, t = p.frac ? n.toFixed(Math.min(2, p.frac)) : String(n), unit = TYPES[p.type] ?? ''; return `${p.min < 0 && n > 0 ? '+' : ''}${t}${unit === '%' ? '%' : unit ? ` ${unit}` : ''}`;
}

/** Why this file must not go into a place for `module` of platform P: a text, or null. */
export function refused2(b, P, module) {
  if (b?.[0] === 0x50 && b[1] === 0x4b) return `This is a unit of the older kind. The ${P.name} takes ${P.file} files.`;
  const e = elf(b); if (!e) return u32(b ?? [], 0) === 0x464c457f ? 'The file is damaged.' : 'Not a user unit file.';
  if (e.machine !== 40 || e.type !== 3) return 'Not a user unit file.';
  const s = e.secs.find((x) => x.name === '.unit_header'); if (!s) return 'Not a user unit file: it has no head.';
  const target = s.size >= 8 ? u16(b, s.at + 4) : 0, platform = target >> 8 & 127, is = target & 127;
  if (platform !== P.id) return OTHERS[platform] ? `This file is for ${OTHERS[platform]}, not for the ${P.name}.` : `It is not made for the ${P.name}.`;
  const r = readUnit2(b, P), h = r?.head; if (!h || s.size < P.head || h.size !== P.head) return 'The file is damaged: its head is not whole.';
  if (!P.modules.includes(is)) return `Not a unit for the ${P.name}.`; if (is !== module) return `This is ${aWord(MODULES[is])}, not ${aWord(MODULES[module])}.`;
  if (h.api >> 16 !== 2 || (h.api >> 8 & 127) > 0) return `It needs a newer system in the ${P.name}.`;
  if (h.count > P.most) return 'The file is damaged: too many settings.';
  if (h.params.some((p) => p.min > p.max || p.type > 18)) return 'The file is damaged: a setting has no valid range.';
  const code = r.elf.segs.filter((x) => x.type === 1 && x.flags & 1); if (!code.length || !r.elf.segs.some((x) => x.type === 2)) return 'The file is damaged: its code is missing.';
  const missing = NEEDED.filter((n) => !r.exports.has(n)); if (missing.length) return `Its code is not whole: ${missing[0]} is missing.`;
  if (NEEDED.some((n) => { const x = r.exports.get(n), v = x.value & ~1; return x.kind !== 2 || !code.some((c) => v >= c.addr && v < c.addr + c.size); })) return `Its code cannot run in the ${P.name}.`;
  if (r.exports.get('unit_header')?.value !== s.addr) return 'The file is damaged: its head is not where it says.';
  if (P.room && (r.memory > P.room[module] || b.length > 2 * P.room[module])) return 'It is too big for this slot.';
  return null;
}

/** A unit of our own for the demo mode and the tests: its functions return at once. params: [name, min, max, type, init, frac]. */
export function makeUnit2(P, module, name, params = [], { version = [1, 0, 0], platform = P.id, api = 0x20000 } = {}) {
  const chars = (t, n) => upTo(n).map((i) => t.charCodeAt(i) || 0), le = (v, n = 4) => upTo(n).map((i) => v >> 8 * i & 255), head = new Uint8Array(P.head);
  head.set(le(P.head)); head.set(le(platform << 8 | module, P.target), 4); const [a, d, u, v, nm] = P.at; head.set(le(api), a); head.set(chars('DEMO', 4), d); head.set(le(1), u); head.set(le(version[0] << 16 | version[1] << 8 | version[2]), v); head.set(chars(name, P.nameLen - 1), nm); head.set(le(params.length), P.count);
  params.forEach(([n, lo, hi, type = 0, init = lo, frac = 0], i) => { head.set([...le(lo, 2), ...le(hi, 2), ...le(0, 2), ...le(init, 2), type, frac, ...chars(n, P.each - 11)], P.params + P.each * i); });
  // file: ELF head, two segments, then symbols, their names, the code (bx lr), the head, the dynamic part, names of the sections, table of the sections
  const names = ['', ...NEEDED, 'unit_teardown', 'unit_set_tempo', 'unit_header'], at = [], str = []; for (const n of names) { at.push(str.length); str.push(...chars(n, n.length), 0); }
  const parts = [], base = 52 + 64; let pos = base; const put = (bytes) => { const o = pos; parts.push([o, bytes]); pos = (o + bytes.length + 3) & ~3; return o; };
  const code = Uint8Array.from(upTo(16).flatMap(() => [0x70, 0x47])), sizes = { sym: 16 * names.length }, symAt = pos; pos += sizes.sym; const strAt = put(str), codeAt = put(code), headAt = put(head);
  parts.push([symAt, names.flatMap((n, i) => (i ? [...le(at[i]), ...le(n === 'unit_header' ? headAt : codeAt + 1), ...le(n === 'unit_header' ? P.head : 2), n === 'unit_header' ? 0x11 : 0x12, 0, ...le(n === 'unit_header' ? 4 : 3, 2)] : le(0, 1).concat(Array(15).fill(0))))]);
  const dynAt = put([[5, strAt], [6, symAt], [10, str.length], [11, 16], [0, 0]].flatMap(([k, x]) => [...le(k), ...le(x)])), endLoad = pos, snames = ['', '.dynsym', '.dynstr', '.text', '.unit_header', '.dynamic', '.shstrtab'], sat = [], sstr = []; for (const n of snames) { sat.push(sstr.length); sstr.push(...chars(n, n.length), 0); }
  const sstrAt = put(sstr), secs = [[0, 0, 0, 0, 0], [11, 2, symAt, sizes.sym, 2], [3, 2, strAt, str.length, 0], [1, 6, codeAt, code.length, 0], [1, 2, headAt, P.head, 0], [6, 3, dynAt, 40, 2], [3, 0, sstrAt, sstr.length, 0]];
  const table = put(secs.flatMap(([type, flags, o, size, link], i) => [...le(sat[i]), ...le(type), ...le(flags), ...le(type && flags ? o : 0), ...le(o), ...le(size), ...le(link), ...le(0), ...le(4), ...le(type === 11 ? 16 : type === 6 ? 8 : 0)])), b = new Uint8Array(pos);
  b.set([0x7f, 0x45, 0x4c, 0x46, 1, 1, 1]); b.set([...le(3, 2), ...le(40, 2), ...le(1), ...le(0), ...le(52), ...le(table), ...le(0x5000400), ...le(52, 2), ...le(32, 2), ...le(2, 2), ...le(40, 2), ...le(secs.length, 2), ...le(6, 2)], 16);
  b.set([[1, 0, 0, endLoad, 5], [2, dynAt, dynAt, 40, 6]].flatMap(([t, o, ad, size, fl]) => [...le(t), ...le(o), ...le(ad), ...le(ad), ...le(size), ...le(size), ...le(fl), ...le(4)]), 52);
  for (const [o, x] of parts) b.set(x, o); return b;
}
