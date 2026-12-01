// Yamaha EX5: the value texts of the voice edit pages, read from the firmware by running its own value
// formatters in the FR30 emulator (tools/yamaha/fr30.mjs). Writes js/devices/defs/yamaha-ex-fw.js and a readable
// dump re/ex5/fw/texts.txt.
//
//   node tools/yamaha/ex5_texts.mjs
//
// The main ROM v1.11 (re/ex5/img/ex5_main_v111.bin) keeps one 16-byte descriptor per edit parameter:
//   +0 formatter (value -> text pointer), +4 initial value, +6 min, +8 max (s16 / u16), +10 display offset,
//   +12 flags. The formatter gets value + offset (2BAA36). Parameter numbers: area << 12 | index.
//   - area 1, the voice common: 28F6D8, index = the Table 3 address (40 00 00-01 11 = 00-91h), then Table 4
//     (50 00 00-62 = 92h-F4h);
//   - area 9, the AWM element: 28EC18, index = the Table 5 address (00-5Eh), then Table 6 (+5Fh);
//   - effect types: records {name, descriptor table, (label, parameter id)..., 0, FFFFFFFF}: reverb 24F304,
//     chorus 24E854, insertion S 24D9B4, insertion L 24AB94 (90h each), FDSP 2464E8 (B8h), static filter 245F38
//     (the element's 14 static filter parameters; types above 8 use type 8's);
//   - the DCF1 type of the screen is a composite (area F, F0DCh; getter 3644D0, setter 3642A0);
//   - VC destinations: names at 267910 (13 characters each) and FDSP names at 2673FC (82h per FDSP type), the
//     rules of the formatter 2C27F4; arpeggio types: the formatter 2D6FD2; wave banks: 2D7308;
//   - wave names: the TG ROM v1.14 (re/ex5/img/ex5_tg_v114.bin) pointer table 3636E4 (wave n = entry n:
//     name 8 characters, then the key bank count and the category), categories at 229B8C (main ROM).
// The RAM's initialised data (.data, 7543A4, 6A80h bytes from ROM 29F95C) is copied in first, as the CPU's start-up
// code does (2F0508).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { FR30 } from './fr30.mjs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const rom = readFileSync(`${ROOT}re/ex5/img/ex5_main_v111.bin`);
const tg = readFileSync(`${ROOT}re/ex5/img/ex5_tg_v114.bin`);
const B = 0x200000;
const cpu = new FR30(rom);
cpu.mem.set(rom.subarray(0x29f95c - B, 0x29f95c - B + 0x6a80), 0x7543a4);

const u32 = (a) => rom.readUInt32BE(a - B);
const u16 = (a) => rom.readUInt16BE(a - B);
const s16 = (a) => rom.readInt16BE(a - B);
const fixed = (a, n) => rom.subarray(a - B, a - B + n).toString('latin1');
const cstr = (a, n = 40) => { let s = ''; for (let k = 0; k < n; k++) { const c = rom[a - B + k]; if (!c) break; s += String.fromCharCode(c); } return s; };
const isStr = (a) => a >= B && a < B + rom.length && rom[a - B] >= 32 && rom[a - B] < 127;

/** The firmware's text for v (an LCD field): trailing / leading spaces dropped, "- 3" -> "-3", "+  0" -> "+0". */
// LCD glyphs: F8 "-2" and F9 "-1" (octaves, three-digit negatives), FC "+1" (three-digit positives), FA an arrow,
// F6-F0 the numbers 10-16 in one character (MIDI channels: formatter 2D609C)
export function clean(t) {
  const g = t.replace(/\xff/g, '').replace(/\xf8/g, '-2').replace(/\xf9/g, '-1').replace(/\xfc/g, '+1').replace(/\xfa/g, '>')
    .replace(/[\xf0-\xf6]/g, (c) => String(16 - (c.charCodeAt(0) - 0xf0)));
  return g.trim().replace(/^([+-])\s+/, '$1').replace(/\s{2,}/g, ' ').replace(/^([A-G]#?) (-[12])$/, '$1$2');
}

const cache = new Map();
function run(fn, v) {
  const k = `${fn}:${v}`;
  if (cache.has(k)) return cache.get(k);
  let t;
  try { t = cpu.str(cpu.call(fn, [v], { maxSteps: 400000 })); } catch (e) { t = null; }
  cache.set(k, t);
  return t;
}

function desc(a) {
  return { fn: u32(a), init: u16(a + 4), min: (u16(a + 6) & 0x8000) ? s16(a + 6) : u16(a + 6), max: u16(a + 8), off: s16(a + 10), fl: rom[a + 12 - B] };
}

// ---- text lists, shared: [kind, ...]: ['n', off, pad] number v + off (zero padded to pad), ['s', off] signed
//      "+n" / "-n" ("+0" at zero), ['l', listIndex] a list of texts for min..max
const LISTS = [];
const listIndex = new Map();
function textRef(d, lo = d.min, hi = d.max) {
  if (!d.fn) return null;
  const t = [];
  for (let v = lo; v <= hi; v++) {
    const x = run(d.fn, v + d.off);
    t.push(x === null ? null : clean(x));
  }
  if (t.some((x) => x === null)) return null;
  const vals = t.map((_, k) => lo + k + d.off);
  for (const pad of [0, 2, 3, 4]) if (t.every((x, k) => x === String(vals[k]).padStart(pad, '0') && vals[k] >= 0)) return ['n', d.off, pad];
  if (t.every((x, k) => x === String(vals[k]))) return ['n', d.off, 0];
  if (t.every((x, k) => x === (vals[k] > 0 ? `+${vals[k]}` : vals[k] < 0 ? String(vals[k]) : '+0'))) return ['s', d.off];
  // fixed point with a unit: "0.1 ms" ... "1486.0ms" -> ['f', offset, step, decimals, unit]
  const m = t.map((x) => /^(-?\d+\.(\d+)) ?([a-zA-Z%]*)$/.exec(x));
  if (t.length > 2 && m.every((x) => x && x[3] === m[0][3] && x[2].length === m[0][2].length)) {
    const dec = m[0][2].length, step = +(+m[1][1] - +m[0][1]).toFixed(dec);
    if (step && m.every((x, k) => (vals[k] * step).toFixed(dec) === x[1])) return ['f', d.off, step, dec, m[0][3]];
  }
  const key = JSON.stringify(t);
  if (!listIndex.has(key)) { listIndex.set(key, LISTS.length); LISTS.push(t); }
  return ['l', listIndex.get(key)];
}

/** [min, max, init, ref, flags] of the descriptor at a (min / max / init as stored values). */
function entry(a, noText) {
  const d = desc(a);
  return [d.min, d.max, d.init, noText ? null : textRef(d), d.fl];
}

// ---- the element (AWM) and common tables. Texts not taken from the plain descriptor: the wave number (the wave
// tables below), the effect parameters (their type's record), the VC destinations (their own rules)
const ELEMENT = Array.from({ length: 0xac }, (_, n) => entry(0x28ec18 + n * 16, n === 3));
const typed = (n) => (n >= 0x14 && n <= 0x22) || (n >= 0x28 && n <= 0x37) || (n >= 0x3e && n <= 0x4c) || (n >= 0x50 && n <= 0x6f) || (n >= 0x76 && n <= 0x89) || (n >= 0xbc && n <= 0xcb);
const COMMON = Array.from({ length: 0xf5 }, (_, n) => entry(0x28f6d8 + n * 16, typed(n) || n < 12)); // names: Rename

// ---- the element as the VL and AN engines show it: area 9 picks its descriptor table by the element type
// (2B9E5E: parameter 9001 = 1 VL 2863F4, 2 AN 286EB4, else AWM; a drum voice 287974). Parameter numbers as for
// AWM (Table 5 / 6 addresses). A parameter the engine does not use has no formatter (the screen shows "---").
const ELEMENT_VL = Array.from({ length: 0xac }, (_, n) => entry(0x2863f4 + n * 16, n === 3)); // 3: the VL wave (names on the VL board)
const ELEMENT_AN = Array.from({ length: 0xac }, (_, n) => entry(0x286eb4 + n * 16));
// screen labels: the edit pages hold items {.., parameter id << 16, label pointer, ..} (areas 9xxx here);
// [address of the page's first id word, item count] for the pages each engine shows; the first label wins
function pageLabels(pages) {
  const out = {};
  for (const [a0, count] of pages) {
    let k = 0;
    for (let a = a0; k < count; a += 4) {
      if (a > a0 + 0x400) throw new Error(`page ${a0.toString(16)}: ${k} of ${count} items`);
      const w = u32(a), l = u32(a + 4);
      if ((w & 0xffff) || (w >>> 28) !== 9 || !isStr(l)) continue;
      const id = (w >>> 16) & 0xfff;
      if (out[id] === undefined) out[id] = clean(cstr(l)).replace(/\s*=$/, '');
      k++;
    }
  }
  return out;
}
// VL: vibrato (21C6C4), pitch EG with coarse / detune (21D08C), amplitude EG + level key follow (21F864),
// DCF + EQ (21DB04)
const VL_LABELS = pageLabels([[0x21c6c4, 3], [0x21d08c, 6], [0x21f864, 6], [0x21db04, 21]]);
// AN: VCO1 / VCO2 modulation (2186EC, 218794), VCO (21883C), sync (218A64), FM (218ADC), LFO1 / LFO2 (21C344, 21C44C,
// 21C494, 21C56C), pitch EG (21CF4C), mixer and amplitude EG (21F46C), filter EG (21D794), HPF / filter type (21D83C),
// VCF (21D89C)
const AN_LABELS = pageLabels([[0x2186ec, 4], [0x218794, 4], [0x21883c, 17], [0x218a64, 3], [0x218adc, 4], [0x21c344, 2], [0x21c44c, 1],
  [0x21c494, 3], [0x21c56c, 2], [0x21cf4c, 5], [0x21f46c, 16], [0x21d794, 5], [0x21d83c, 2], [0x21d89c, 5]]);

// ---- drum voices (voice type 6): each element is a drum key with the drum descriptors (287974: area 9 for a drum
// voice, 2B9BA0 / 2B9E5E), the same parameter numbers; labels: the drum key pages (217FA4-21849C), first wins
const ELEMENT_DRUM = Array.from({ length: 0xac }, (_, n) => entry(0x287974 + n * 16, n === 3));
function rangeLabels(area, from, to) {
  const out = {};
  for (let a = from; a < to; a += 4) {
    const w = u32(a), l = u32(a + 4);
    if ((w & 0xffff) || (w >>> 28) !== area || !isStr(l)) continue;
    const id = (w >>> 16) & 0xfff;
    if (out[id] === undefined) out[id] = clean(cstr(l)).replace(/\s*=$/, '');
  }
  return out;
}
const DRUM_LABELS = rangeLabels(9, 0x217f80, 0x2184b0);
// drum key samples: the TG ROM's sample table (3594 76, 1Ch-byte records: name 8 characters, category at +8), shown
// as "%04d %-2.2s:%-8.8s" (formatter 2C1F1C: number, category, name) for the preset bank
const TGB = 0x200000;
const SAMPLES = [];
for (let n = 0; ; n++) {
  const a = 0x359476 - TGB + n * 28;
  const name = tg.subarray(a, a + 8).toString('latin1');
  if (!/^[ -~]{8}$/.test(name)) break;
  SAMPLES.push([name.trimEnd(), tg[a + 8]]);
}

// ---- performances: area 3 the performance common (2915E8, index = Table 1 address, 01 xx = 80h + xx), area B the
// performance part (290888, index = Table 2 address); reverb / chorus parameters follow their type's record (as in
// the voice); screen labels from the performance pages (page items of areas 3 and B; area B ids carry a bit number
// in bits 8-11 for the switch grids: Src Sw, Elem Sw)
const perfTyped = (n) => (n >= 0x10 && n <= 0x1f) || (n >= 0x24 && n <= 0x33);
const PERF_COMMON = Array.from({ length: 0x96 }, (_, n) => entry(0x2915e8 + n * 16, perfTyped(n) || n < 12));
const PERF_PART = Array.from({ length: 0x9b }, (_, n) => entry(0x290888 + n * 16));
function areaLabels(area) {
  const out = {};
  for (let a = B; a + 8 <= B + rom.length; a += 4) {
    const w = u32(a), l = u32(a + 4);
    if ((w & 0xffff) || (w >>> 28) !== area || !isStr(l)) continue;
    const id = (w >>> 16) & 0xfff;
    (out[id] ??= []).includes(clean(cstr(l)).replace(/\s*=$/, '')) || out[id].push(clean(cstr(l)).replace(/\s*=$/, ''));
  }
  return out;
}
const PERF_LABELS = areaLabels(3);
const PART_LABELS = areaLabels(0xb);

// ---- effect type records
function records(base, size, count, first) {
  const out = [];
  for (let t = 0; t < count; t++) {
    const a = base + t * size;
    const name = clean(cstr(u32(a)));
    const table = u32(a + 4);
    const params = [];
    for (let k = a + 8; k < a + size; k += 8) {
      const lab = u32(k), id = u32(k + 4);
      if (lab === 0 && id === 0xffffffff) break;
      if (!id) continue;
      const idx = (id & 0xff) - first;
      const pd = desc(table + idx * 16);
      params.push([idx, clean(cstr(lab)).replace(/\s*=$/, ''), pd.min, pd.max, pd.init, textRef(pd), pd.fl]);
    }
    out.push({ name, params });
  }
  return out;
}
const firstOf = { reverb: 0x10, chorus: 0x24, insS: 0x3e, insL: 0x50, fdsp: 0x76 };
const EFFECTS = {
  reverb: records(0x24f304, 0x90, 13, firstOf.reverb),
  chorus: records(0x24e854, 0x90, 18, firstOf.chorus),
  insS: records(0x24d9b4, 0x90, 25, firstOf.insS),
  insL: records(0x24ab94, 0x90, 80, firstOf.insL),
  fdsp: records(0x2464e8, 0xb8, 10, firstOf.fdsp),
};
// static filter: element parameters 9Ch-A9h (Table 6 al 3Dh-4Ah)
const STATIC_FILTER = records(0x245f38, 0x90, 9, 0x9c);
// pd for the FDSP pan (104Dh, the common byte 75) is not a type parameter: drop it from the FDSP lists
for (const r of EFFECTS.fdsp) r.params = r.params.filter(([idx]) => idx >= 0);

// ---- composite DCF1 type (F0DCh: 2D78B4 over 0-8)
const DCF1_TYPES = Array.from({ length: 9 }, (_, v) => clean(run(0x2d78b4, v)));
// static filter type names 0-11 (2D78A0)
const SF_TYPES = Array.from({ length: 12 }, (_, v) => clean(run(0x2d78a0, v)));
// wave banks (2D7308 with the short names)
const WAVE_BANKS = Array.from({ length: 4 }, (_, v) => clean(run(0x2d7308, v)));
// arpeggio types (2D6FD2: "001:PRE[UpOct1  ]")
const ARP_TYPES = Array.from({ length: 100 }, (_, v) => { const t = run(0x2d6fd2, v + 1); const m = /\[(.*)\]/.exec(t); return m ? m[1].trim() : clean(t); });
const ARP_RAW = run(0x2d6fd2, 1);
// categories (229B8C: short, long)
const CATEGORIES = Array.from({ length: 23 }, (_, k) => [clean(cstr(u32(0x229b8c + 12 * k))), clean(cstr(u32(0x229b8c + 12 * k + 4)))]);
// VC destinations: 13-character names 0-92h and the FDSP names per FDSP type
const VC_NAMES = Array.from({ length: 0x93 }, (_, d) => clean(fixed(0x267910 + 13 * d, 13)));
const FDSP_VC = Array.from({ length: 10 }, (_, t) => Array.from({ length: 8 }, (_, k) => clean(fixed(0x2673fc + t * 0x82 + k * 13, 13))));

// ---- waves (TG ROM)
const TB = 0x200000;
const tu32 = (a) => tg.readUInt32BE(a - TB);
const WAVES = [];
for (let n = 1; ; n++) {
  const p = tu32(0x3636e4 + 4 * n);
  if (p < TB || p >= TB + tg.length) break;
  const name = tg.subarray(p - TB, p - TB + 8).toString('latin1').trimEnd();
  const cat = tg.readUInt16BE(p - TB + 10);
  WAVES.push([name, cat]);
}
const WAVE_HEADER = tg.subarray(tu32(0x3636e4) - TB, tu32(0x3636e4) - TB + 8).toString('latin1').trim();

// ---- write the module
const J = (x) => JSON.stringify(x);
const out = `// Generated by tools/yamaha/ex5_texts.mjs from the Yamaha EX5 firmware: main ROM v1.11 (the value formatters
// of the edit pages run in an FR30 emulator) and the TG ROM v1.14 (wave names, table ${WAVE_HEADER}). Do not edit.
// Text references: ['n', offset, pad] the number value + offset (zero padded), ['s', offset] signed "+n" / "-n",
// ['f', offset, step, decimals, unit] (value + offset) x step, ['l', k] LISTS[k] for min..max. Entries: [min, max, init, ref, flags] in stored values.

export const LISTS = ${J(LISTS)};
// element parameters by number: Table 5 address (00-5E), then Table 6 address + 5F
export const ELEMENT = ${J(ELEMENT)};
// voice common parameters by number: Table 3 address (00-91), then Table 4 address + 92
export const COMMON = ${J(COMMON)};
// the element of a VL / AN voice (element type 1 / 2): the same parameter numbers, the engine's own descriptors
export const ELEMENT_VL = ${J(ELEMENT_VL)};
export const ELEMENT_AN = ${J(ELEMENT_AN)};
// the VL element's screen labels by parameter number (its edit pages)
export const VL_LABELS = ${J(VL_LABELS)};
// the AN element's screen labels by parameter number
export const AN_LABELS = ${J(AN_LABELS)};
// effect types: {name, params: [[index, label, min, max, init, ref, flags]]}; index = byte after the type byte
export const EFFECTS = ${J(EFFECTS)};
// static filter types 0-8 with their 14 parameters (index 0 = element parameter 9C, Freq1)
export const STATIC_FILTER = ${J(STATIC_FILTER)};
export const SF_TYPES = ${J(SF_TYPES)};
export const DCF1_TYPES = ${J(DCF1_TYPES)};
export const WAVE_BANKS = ${J(WAVE_BANKS)};
export const ARP_TYPES = ${J(ARP_TYPES)};
export const CATEGORIES = ${J(CATEGORIES)};
export const VC_NAMES = ${J(VC_NAMES)};
export const FDSP_VC = ${J(FDSP_VC)};
// the element of a drum voice (a drum key): the drum descriptors, parameter numbers as for AWM
export const ELEMENT_DRUM = ${J(ELEMENT_DRUM)};
// the drum key pages' labels by parameter number
export const DRUM_LABELS = ${J(DRUM_LABELS)};
// drum key samples 1-${SAMPLES.length} (TG ROM): [name, category]
export const SAMPLES = ${J(SAMPLES)};
// performance common by Table 1 index (01 xx = 80h + xx); performance part by Table 2 index
export const PERF_COMMON = ${J(PERF_COMMON)};
export const PERF_PART = ${J(PERF_PART)};
// screen labels of the performance pages: id (bits 8-11 a bit number for switch grids) -> [labels]
export const PERF_LABELS = ${J(PERF_LABELS)};
export const PART_LABELS = ${J(PART_LABELS)};
// preset waves 1-${WAVES.length}: [name, category]
export const WAVES = ${J(WAVES)};
`;
writeFileSync(`${ROOT}js/devices/defs/yamaha-ex-fw.js`, out);

// readable dump
const show = (ref, lo, hi) => {
  if (!ref) return '(no formatter)';
  if (ref[0] !== 'l') return `${ref[0]} ${ref[1]}${ref[2] ? ` pad ${ref[2]}` : ''}`;
  const l = LISTS[ref[1]];
  return l.length > 24 ? `${l.slice(0, 12).join(' | ')} ... ${l.slice(-4).join(' | ')} (${l.length})` : l.join(' | ');
};
const lines = [];
lines.push('# EX5 value texts from the firmware (tools/yamaha/ex5_texts.mjs)', '', '## Element (Table 5 / Table 6 + 5F)');
ELEMENT.forEach(([mn, mx, init, ref, fl], n) => lines.push(`${n.toString(16).padStart(2, '0')} ${mn}..${mx} init ${init} fl ${fl.toString(16)}: ${show(ref)}`));
lines.push('', '## Common (Table 3 / Table 4 + 92)');
COMMON.forEach(([mn, mx, init, ref, fl], n) => lines.push(`${n.toString(16).padStart(2, '0')} ${mn}..${mx} init ${init} fl ${fl.toString(16)}: ${show(ref)}`));
for (const [k, recs] of Object.entries({ ...EFFECTS, staticFilter: STATIC_FILTER })) {
  lines.push('', `## ${k}`);
  recs.forEach((r, t) => {
    lines.push(`${t} ${r.name}`);
    for (const [idx, lab, mn, mx, init, ref, fl] of r.params) lines.push(`    ${idx} ${lab} ${mn}..${mx} init ${init} fl ${fl.toString(16)}: ${show(ref)}`);
  });
}
lines.push('', '## Lists', `static filter types: ${SF_TYPES.join(' | ')}`, `DCF1 types: ${DCF1_TYPES.join(' | ')}`, `wave banks: ${WAVE_BANKS.join(' | ')}`,
  `arpeggio types (${ARP_RAW}): ${ARP_TYPES.join(' | ')}`, `categories: ${CATEGORIES.map((c) => c.join(' ')).join(' | ')}`,
  `VC destinations: ${VC_NAMES.map((x, d) => `${d}:${x}`).join(' | ')}`, `FDSP VC names: ${FDSP_VC.map((l, t) => `${t}: ${l.join(', ')}`).join(' / ')}`,
  `waves (${WAVES.length}): ${WAVES.map(([n, c], k) => `${k + 1}:${n}(${c})`).join(' ')}`);
mkdirSync(`${ROOT}re/ex5/fw`, { recursive: true });
writeFileSync(`${ROOT}re/ex5/fw/texts.txt`, lines.join('\n') + '\n');
console.log(`lists ${LISTS.length}, element ${ELEMENT.length}, common ${COMMON.length}, waves ${WAVES.length}, module ${out.length} bytes`);
