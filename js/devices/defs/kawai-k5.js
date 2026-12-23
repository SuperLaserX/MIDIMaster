// Kawai K5 (1987) and K5m (rack): additive synthesizers, one program (a NEC V40), one SysEx protocol. Everything here is
// read from their EPROMs (K5 1.0 and 1.3, K5m 1.2) and checked by running them in an emulator (tools/kawai/v40.mjs,
// k5_machine.mjs, check_k5.mjs). See docs/devices/kawai-k5.md.
//
// SysEx: F0 40 <channel> <function> 00 02 ... F7; the channel is the unit's own, for both ways.
//   00 k n        request a single (k = 0) or multi (1); n: 0-47 internal, 48-95 card
//   10 a b h l    one parameter of the single being played: number (a & 1) << 7 | b, source a >> 1 (0 S1, 1 S2, 2 both),
//                 its value as two half bytes, negative ones in two's complement
//   20 k n data   a sound, to the memory: bytes as half bytes, high first, the last two make the 16-bit sum 5A3Ch
//   30 1 n        a multi was, or is to be, chosen       60 / 61 machine ID request / answer
//   40 done, 41 error, 42 protected, 43 no card: the answers to 20
//
// Found running the program:
//   - every dump it sends wants the answer "done" (acknowledge). Without it the unit waits 1.2 s, cuts a new request's
//     answer short, and stays in its DUMP display for 2 s more
//   - while that display shows (2 s after the last answer) dumps and parameters are thrown away; a program change then
//     makes the unit deaf to both until another request has been answered and its display is over. So a last
//     acknowledge is given HOLD ms, and a program change always goes through the queue behind it (choose)
//   - parameters reach a single only, not a multi, and nothing reads the sound being played
//   - a multi with a zone whose low key is above its high key crashes the program (arrange)

import { toast } from '../../core/ui/dom.js';
import { harmonics, fromHarmonics } from '../../core/wavetable/fft.js';
import { SINGLE, MULTI, HARMONICS, SECTIONS, OFF, NAME_CHARS, singleParams, multiParams, nameOf, setName, slotName, sections, arrange, fixedNotes, levelOf, routeOf, setRoute, isFull } from './kawai-k5-params.js';
import { drawHarmonics, drawSegments } from './kawai-k5-draw.js';
import { k5Translator } from './kawai-k5-translate.js';

const SUM = 0x5a3c;
const COUNT = 48;
const SIZE = { single: SINGLE, multi: MULTI };
const KINDS = ['single', 'multi'];
const HOLD = 2200;
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;

// ------------------------------------------------------------------ messages
const head = (ctx, fn) => [0xf0, 0x40, dev(ctx), fn, 0x00, 0x02];
export function checksum(d) { let s = 0; for (let i = 0; i < d.length; i += 2) s += d[i] | d[i + 1] << 8; return (SUM - s) & 0xffff; }
const body = (d) => { const c = checksum(d); return [...d, c & 255, c >> 8].flatMap((b) => [b >> 4, b & 15]); };
export const request = (object, n, ctx) => [...head(ctx, 0x00), KINDS.indexOf(object), n, 0xf7];
export const dump = (object, n, d, ctx) => [...head(ctx, 0x20), KINDS.indexOf(object), n, ...body(object === 'multi' ? arrange(d) : d), 0xf7];
export const param = (code, src, v, ctx) => [...head(ctx, 0x10), src << 1 | code >> 7, code & 127, v >> 4 & 15, v & 15, 0xf7];
export const machineId = (ctx) => [...head(ctx, 0x60), 0xf7];
export const acknowledge = (ctx) => [...head(ctx, 0x40), 0xf7];
const pick = (object, n, ctx) => (object === 'multi' ? [...head(ctx, 0x30), 1, n, 0xf7] : [0xc0 | dev(ctx), n]);
/** Choose a sound. The acknowledge in front makes the program change wait its turn behind one with a HOLD. */
export const choose = (object, n, ctx) => [acknowledge(ctx), pick(object, n, ctx)];

const isK5 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x40 && raw[4] === 0x00 && raw[5] === 0x02 && raw[raw.length - 1] === 0xf7;
export const statusOf = (raw) => (isK5(raw) && raw.length === 7 && raw[3] >= 0x40 && raw[3] <= 0x43 ? raw[3] : null);
const STATUS_TEXT = {
  0x41: 'refused the data (for a card: it is not formatted).',
  0x42: 'did not store it: set the PROTECT switch on its back to OFF.',
  0x43: 'has no card in its slot.',
};
/** What a dump holds: {object, card, slot, data}, or null when it is no (whole) K5 dump. */
export function decode(raw) {
  if (!isK5(raw) || raw[3] !== 0x20) return null;
  const object = KINDS[raw[6]], n = raw[7];
  if (!object || n >= 2 * COUNT || raw.length !== 9 + (SIZE[object] + 2) * 2) return null;
  const d = new Uint8Array(SIZE[object] + 2);
  for (let i = 0; i < d.length; i++) { const h = raw[8 + i * 2], l = raw[9 + i * 2]; if ((h | l) > 15) return null; d[i] = h << 4 | l; }
  const data = d.slice(0, -2);
  if (checksum(data) !== (d[d.length - 2] | d[d.length - 1] << 8)) return null;
  return { object, card: n >= COUNT ? 1 : 0, slot: n % COUNT, data: object === 'multi' ? sections(data) : data };
}
const paramOf = (raw) => (isK5(raw) && raw[3] === 0x10 && raw.length === 11 ? { code: (raw[6] & 1) << 7 | raw[7], src: raw[6] >> 1, v: (raw[8] << 4 | raw[9]) << 24 >> 24 } : null);

// ------------------------------------------------------------------ the parameter messages
const PARAMS = singleParams();
const BY_CODE = new Map(); // code -> [S1's or the common parameter, S2's]
for (const p of PARAMS) if (!Array.isArray(p.code)) { const e = BY_CODE.get(p.code) || []; e[p.src] = p; if (p.alone || p.common) e[0] = p; BY_CODE.set(p.code, e); }
const mask = (p) => (1 << (p.bits || 8)) - 1;
const readOf = (d, p) => { if (p.get) return p.get(d); const v = d[p.offset] >> (p.shift || 0) & mask(p); return p.signed && v > 127 ? v - 256 : v; };
const writeOf = (d, p, v) => { if (p.set) p.set(d, v); else d[p.offset] = (d[p.offset] & ~(mask(p) << (p.shift || 0))) | (v & mask(p)) << (p.shift || 0); };
const range = (p) => (p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [p.min, p.max]);

/** The harmonics a group of the DHG 1 page means: ODD, EVN, OCT, 5TH, ALL. */
const GROUPS = [(h) => h % 2 === 1, (h) => h % 2 === 0, (h) => (h & (h - 1)) === 0, (h) => h % 3 === 0 && ((h / 3) & (h / 3 - 1)) === 0, () => true];
/** What the unit keeps beside the sound: the parts of a step that slanted moves leave behind, and the harmonics LIVE or DIE meant when SELECT was last turned. */
const besides = new WeakMap();
const besidesOf = (d) => { let x = besides.get(d); if (!x) besides.set(d, x = { fractions: new Uint8Array(2 * HARMONICS).fill(128), chosen: [null, null] }); return x; };
const choice = (d, s) => { const by = d[OFF.dhgOn + s] & 3; return Array.from({ length: HARMONICS }, (_, i) => by === 2 || (levelOf(d, s, i + 1) > 0) === (by === 0)); };
const inGroup = (d, s, g) => { const chosen = besidesOf(d).chosen[s] || choice(d, s); return (h) => GROUPS[g](h) && h >= d[0x10e + s] && h <= d[0x110 + s] && chosen[h - 1]; };
/** The DHG 1 page's group fields, turned on the unit: they move or route many harmonics at once. */
function applyGroup(d, s, code, v) {
  const none = s === 1 && isFull(d) && [0xb7, 0xb8, 0x23, 0x24, 0x25, 0x26].includes(code); // S2 of a FULL single has no OCT and 5TH
  if (code >= 0xb5 && code <= 0xb9) {
    if (none) return;
    const hit = inGroup(d, s, code - 0xb5), angle = d[0x118 + s] & 3;
    for (let h = 1; h <= HARMONICS; h++) if (hit(h)) {
      // ANGLE at 0: all by the same amount; else the more the further from the range's upper (-) or lower (+) end
      const step = angle === 1 ? v * 256 : (angle === 0 ? -1 : 1) * Math.sign(v) * (Math.abs(v) & 31) * 4 * (h - (angle === 0 ? d[0x110 + s] : d[0x10e + s]));
      const i = (h - 1) * 2 + s, x = levelOf(d, s, h) * 256 + (angle === 1 ? 128 : besidesOf(d).fractions[i]) + step, off = x < 0 || x >= 100 * 256;
      d[OFF.level + i] = off ? (x < 0 ? 0 : 99) : x >> 8;
      besidesOf(d).fractions[i] = off ? 128 : x & 255;
    }
    return;
  }
  const all = code >= 0xba, g = all ? 4 : (code - 0x1f) >> 1, mod = all ? code & 1 : (code - 0x1f) & 1;
  const [at, up] = [[0x112, 4], [0x112, 0], [0x114, 4], [0x114, 0], [0x116, 4]][g];
  const bits = mod ? 8 : 3, value = mod ? (v > 0 ? 8 : 0) : Math.max(0, Math.min(3, v));
  d[at + s] = (d[at + s] & ~(bits << up)) | value << up;
  if (none) return;
  const hit = inGroup(d, s, g);
  for (let h = 1; h <= HARMONICS; h++) if (hit(h)) setRoute(d, s, h, (routeOf(d, s, h) & ~bits) | value);
}
/** A parameter message on a single, as the K5 takes it. False: it has no such parameter. */
function applyParam(d, m) {
  if (!m) return false;
  const code = { 0xe2: 0xe6, 0xe3: 0xe7, 0xe4: 0xd5, 0xe5: 0xd8 }[m.code] ?? m.code; // four have a second number
  const srcs = m.src === 2 ? [0, 1] : m.src < 2 ? [m.src] : [];
  if ((code >= 0xb5 && code <= 0xbb) || (code >= 0x1f && code <= 0x26)) {
    for (const s of srcs) applyGroup(d, s, code, m.v);
    return srcs.length > 0;
  }
  if (code >= 0xc8 && code <= 0xcf) { // a character the unit has not becomes 0, * or a space
    const c = m.v < 0 ? 48 : m.v === 0 || (m.v > 8 && m.v < 16) || m.v === 127 ? 42 : m.v;
    d[code - 0xc8] = NAME_CHARS.includes(String.fromCharCode(c)) ? c : 32;
    return true;
  }
  if (code === 0x2a || code === 0x2b) { for (const s of srcs) { const h = d[OFF.harm + (m.src === 2 ? 0 : s)] || 1, r = routeOf(d, s, h); setRoute(d, s, h, code === 0x2a ? (r & 8) | Math.max(0, Math.min(3, m.v)) : (r & 3) | (m.v > 0 ? 8 : 0)); } return srcs.length > 0; }
  if (code === 0x29) { for (const s of srcs) { const i = ((d[OFF.harm + s] || 1) - 1) * 2 + s; d[OFF.level + i] = Math.max(0, Math.min(99, m.v)); besidesOf(d).fractions[i] = 128; } return srcs.length > 0; }
  if (code === 0xa0) { for (const s of srcs) d[0x1d2 + s] = Math.max(0, Math.min(31, m.v)); return srcs.length > 0; } // DDA level 7: the unit keeps it, shows 00 and plays none
  if (code >= 0xec && code <= 0xf5) { d[OFF.mode] = (d[OFF.mode] & ~3) | Math.max(0, Math.min(2, m.v)); return true; }
  const e = BY_CODE.get(code);
  if (!e) return false;
  const single = e[0] && (e[0].alone || e[0].common);
  for (const p of single ? [e[0]] : srcs.map((s) => e[s])) {
    const [lo, hi] = range(p), v = Math.max(lo, Math.min(hi, m.v));
    // SHADOW: an envelope's rates and levels go to the ones after it as well
    const copies = code >= 0x39 && code <= 0x68 && d[OFF.dhgEnv + (m.src === 1 ? 1 : 0)] & 0x80 ? 3 - p.env : 0;
    for (let k = 0; k <= copies; k++) { const q = BY_CODE.get(code + 12 * k)[p.src], flagged = !q.signed && q.label.startsWith('LEVEL') && d[q.offset] & 0x40; writeOf(d, q, flagged ? 0 : v); }
    // a RANGE never ends before it begins
    const from = 0x10e + p.src, to = 0x110 + p.src;
    if (code === 0x1c) besidesOf(d).chosen[p.src] = choice(d, p.src);
    if (code === 0x1d) d[to] = Math.max(d[to], v); else if (code === 0x1e) d[from] = Math.min(d[from], v);
  }
  return true;
}

/** The messages that set parameter p to what d holds. src: 2 sets both sources at once. */
function messagesFor(p, d, ctx, src = p.src) {
  if (p.page) return [];
  if (p.code === 0x29) return [param(0x28, src, p.harmonic, ctx), param(0x29, src, readOf(d, p), ctx)];
  if (p.code === 0x2a) { const r = readOf(d, p); return [param(0x28, src, p.harmonic, ctx), param(0x2a, src, r & 3, ctx), param(0x2b, src, r >> 3, ctx)]; }
  return [param(p.code, p.common ? 0 : src, readOf(d, p), ctx)];
}
const nameMessages = (d, ctx, before) => Array.from({ length: 8 }, (_, i) => i).filter((i) => !before || before[i] !== d[i]).map((i) => param(0xc8 + i, 0, d[i], ctx));
const PAIRS = (() => { // the live parameters, S1's with S2's
  const out = [], s2 = new Map(PARAMS.filter((p) => p.src === 1).map((p) => [`${p.code}/${p.harmonic || 0}`, p]));
  for (const p of PARAMS) if (!p.page && (p.src === 0 || p.alone)) out.push([p, p.common || p.alone ? null : s2.get(`${p.code}/${p.harmonic || 0}`)]);
  return out;
})();
/** A whole single as messages: everything heard; both sources at once where they agree. */
export function loadSingle(d, ctx) {
  const first = [], rest = [], last = [];
  for (const [p, q] of PAIRS) {
    if (p.harmonic) continue;
    const put = (list) => { if (q && readOf(d, p) === readOf(d, q)) list.push(...messagesFor(p, d, ctx, 2)); else for (const x of q ? [p, q] : [p]) list.push(...messagesFor(x, d, ctx)); };
    // SHADOW would copy the envelopes over each other, and the level of a MAX SEG cannot be set: off first, back at the end
    if (p.label === 'SHADOW' || p.label === 'MAX SEG') { first.push(param(p.code, 2, 0, ctx)); put(last); } else put(rest);
  }
  for (let h = 1; h <= HARMONICS; h++) {
    const [a, b] = [0, 1].map((s) => [levelOf(d, s, h), routeOf(d, s, h)]);
    for (const [src, [level, r]] of a[0] === b[0] && a[1] === b[1] ? [[2, a]] : [[0, a], [1, b]]) rest.push(param(0x28, src, h, ctx), param(0x29, src, level, ctx), param(0x2a, src, r & 3, ctx), param(0x2b, src, r >> 3, ctx));
  }
  return [...first, ...nameMessages(d, ctx), ...rest, ...last];
}

/** The K5's own INIT sounds, which it plays for a slot that holds nothing. */
export function initSingle() {
  const d = new Uint8Array(SINGLE);
  setName('single')(d, 'K5SINGLE');
  const both = (at, ...v) => v.forEach((x, i) => { d[at + i * 2] = x; d[at + i * 2 + 1] = x; });
  d[0x08] = 63;
  d[0x17] = 1; both(0x0c, 15, 20, 0x20); d[0x12] = 50; d[0x13] = 2;
  both(0x18, 0x40); both(0x1e, 3);
  both(0x26, 16, 16, 16, 16, 16, 16, 31, 0xe1, 31, 0, 0xe1, 0);
  for (let h = 1; h <= HARMONICS; h++) both(0x3e + (h - 1) * 2, [99, 97, 96, 94, 92, 91, 89, 88, 86, 84, 83, 81, 80, 78, 77, 75, 73, 72, 70, 69, 67, 65, 64, 62, 61, 59, 57, 56, 54, 53, 51, 49, 48, 46, 45, 43, 41, 40, 38, 37, 35, 33, 32, 30, 29, 27, 26, 24, 22, 21, 19, 18, 16, 14, 13, 11, 10, 8, 6, 5, 3, 2, 1][h - 1]);
  for (let i = 0; i < 32; i++) both(OFF.route + i * 2, i % 2 ? 0x32 : 0x10);
  both(0x104, 0x80, 0x80, 0x80, 0x80, 0x82, 1, 63, 0x81, 0x23, 0, 1, 1);
  for (let e = 0; e < 4; e++) both(0x11c + e * 24, e ? 0x59 : 0xd9, 31, 31, 31, 0, 0, 0, 16, 16, 16, 8, 0);
  both(0x17c, 50, 15, 31, 0, 31, 0, 0, 0, 15, 0, 0x40, 0, 18);
  both(0x19e, 0x59); both(0x1b0, 0x80); both(0x1ba, 16, 16, 16, 8, 0, 0, 0x59, 31, 31, 31);
  d.set([1, 50, 6, 10, 6, 6, 250, 250, 64, 64, 63, 63, 63, 63, 63, 63, 63, 63, 63, 58, 50], 0x1d4);
  return d;
}
export function initMulti() {
  const d = new Uint8Array(MULTI);
  for (let n = 0; n < SECTIONS; n++) d.set([0x81 + (n < 4 ? n : 0), 0, 127, n < 4 ? 4 : 0, n < 4 ? n << 4 : 0, 0x70, 0, 0, 63 | (n < 4 ? n : 1) << 6, 255, n << 4 | 2], n * 11);
  setName('multi')(d, 'K5*MULTI');
  d[0xad] = 63;
  return d;
}

// ------------------------------------------------------------------ harmonics <-> one drawn cycle (the Wavetables page)
// What the K5 hands its sound chip for each level: 16 steps double the amplitude.
const POWER = [0, 79, 95, 104, 111, 113, 115, 117, 119, 121, 122, 124, 125, 127, 128, 130, 132, 133, 135, 136, 138, 139, 140, 142, 143, 145, 146, 148, 149, 151, 152];
const powerOf = (l) => POWER[l] ?? l + (l > 56 ? 124 : 123);
export const amplitude = (l) => (l ? 2 ** ((powerOf(l) - 223) / 16) : 0);
export const levelFor = (a) => { if (!(a > 0)) return 0; const p = 223 + 16 * Math.log2(a); if (p < 71) return 0; let best = 1; for (let l = 1; l < 100; l++) if (Math.abs(powerOf(l) - p) <= Math.abs(powerOf(best) - p)) best = l; return best; };
/** The harmonics of source s as [number, amplitude]; s = 2: all of a FULL single, 1-63 and 65-127. */
const partials = (d, s) => (s === 2 ? [0, 1] : [s]).flatMap((x) => Array.from({ length: HARMONICS }, (_, i) => [i + 1 + (s === 2 && x ? 64 : 0), amplitude(levelOf(d, x, i + 1))]));
const CYCLE = 256;
export function toCycle(d, s) {
  const mag = new Float64Array(CYCLE / 2 + 1);
  for (const [h, a] of partials(d, s)) mag[h] = a;
  const x = fromHarmonics(mag, null, CYCLE);
  const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0) || 1;
  return Float32Array.from(x, (v) => v / peak);
}
/** Write a cycle's harmonics into source s, the loudest at 99; false when it is silent. */
export function fromCycle(d, s, x) {
  const { mag } = harmonics(x, CYCLE / 2 + 1);
  const top = Math.max(...Array.from(mag).slice(1, s === 2 ? 128 : 64));
  if (!(top > 1e-6)) return false;
  for (const k of s === 2 ? [0, 1] : [s]) for (let h = 1; h <= HARMONICS; h++) d[OFF.level + (h - 1) * 2 + k] = levelFor(mag[h + (s === 2 && k ? 64 : 0)] / top);
  return true;
}

// ------------------------------------------------------------------ demo mode: a unit in memory, answering as its program does
export function simulator() {
  const demo = [['ADDITIVE', 'saw', 1], ['HOLLOW', 'square', 0], ['PIPE ORG', 'organ', 0], ['GLASS', 'bell', 1], ['VOX PAD', 'vowel', 1]];
  const SHAPE = { saw: (h) => 1 / h, square: (h) => (h % 2 ? 1 / h : 0), organ: (h) => ([1, 2, 3, 4, 6, 8].includes(h) ? 0.8 : 0), bell: (h) => ([1, 4, 7, 11, 16, 23].includes(h) ? 1 / Math.sqrt(h) : 0), vowel: (h) => Math.exp(-((h - 6) ** 2) / 14) + 0.5 / h };
  const single = (i) => {
    const d = initSingle(), x = demo[i];
    if (x) { setName('single')(d, x[0]); for (const s of [0, 1]) { for (let h = 1; h <= HARMONICS; h++) d[OFF.level + (h - 1) * 2 + s] = levelFor(SHAPE[x[1]](h)); d[0x16 + s] = s ? 5 : 0; } d[0x190] |= x[2] << 7; d[0x191] |= x[2] << 7; }
    return d;
  };
  const st = { mem: { single: Array.from({ length: COUNT }, (_, i) => single(i)), multi: Array.from({ length: COUNT }, () => initMulti()) }, edit: { single: single(0), multi: initMulti() }, multi: false, slot: 0, channel: 0, protect: false };
  const reply = (fn, ...b) => [[0xf0, 0x40, st.channel, fn, 0x00, 0x02, ...b, 0xf7]];
  const take = (object, n) => { st.multi = object === 'multi'; st.slot = n; st.edit[object] = Uint8Array.from(st.mem[object][n]); return []; };
  return {
    state: st,
    handle(raw) {
      const b = Array.from(raw);
      if (b[0] === (0xc0 | st.channel)) return b[1] >= COUNT && b[1] < 2 * COUNT ? [] : take('single', b[1] < COUNT ? b[1] : 0);
      if (!isK5(b) || b[2] !== st.channel) return null;
      const [fn, k, n] = [b[3], b[6], b[7]], object = KINDS[k];
      if (fn === 0x60) return reply(0x61);
      if (fn === 0x30) return n < COUNT ? take('multi', n) : [];
      if (fn === 0x10) { if (!st.multi) applyParam(st.edit.single, paramOf(b)); return []; }
      if (!object || n >= 2 * COUNT) return [];
      if (fn === 0x00) return n < COUNT ? [dump(object, n, st.mem[object][n], { deviceId: st.channel })] : [];
      if (fn === 0x20) {
        const got = decode(b);
        if (n >= COUNT) return reply(0x43);
        if (st.protect) return reply(0x42);
        if (!got) return reply(0x41);
        st.mem[object][n] = got.data;
        return reply(0x40);
      }
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
const state = { slot: { single: 0, multi: 0 }, multiCard: 0, played: 0 };
/** Time the unit needs after a message before the next one (measured in the emulator, check_k5.mjs). */
export function gapAfter(b) {
  if ((b[0] & 0xf0) === 0xc0) { state.played = Date.now(); return 80; }
  if (!isK5(b)) return 0;
  if (b[3] === 0x10) {
    // a page that draws its curve anew at each change takes longer; a program change has just shown the play page
    const code = (b[6] & 1) << 7 | b[7];
    if (Date.now() - state.played < 20000) return 13;
    return code >= 0x28 && code <= 0x2b ? 24 : code >= 0xa2 && code <= 0xad ? 62 : code >= 0xb2 && code <= 0xb4 ? 48 : 13;
  }
  return { 0x20: 60, 0x30: 80, 0x40: 10 }[b[3]] || 0;
}
/** The acknowledge after the last dump: nothing but requests until the unit's DUMP display is over. */
const settle = (api) => { api.g.client.send(Uint8Array.from(acknowledge(api.ctx)), { gapAfter: HOLD })?.catch?.(() => {}); };

async function ask(api, object, card, i) {
  const n = (card ? COUNT : 0) + i;
  try {
    return await api.request(request(object, n, api.ctx), (raw) => { const d = decode(raw); return !!d && d.object === object && d.card * COUNT + d.slot === n; }, (raw) => decode(raw).data);
  } catch (err) {
    if (card && !err.cancelled) throw new Error('No reply for the card: look at the K5\'s display (NO CARD, ID ERROR).');
    throw err;
  }
}
const receive = (object) => (raw, data) => {
  const s = statusOf(raw);
  if (s && s !== 0x40 && object === 'single') toast(`The K5 ${STATUS_TEXT[s]}`, 'warn', 7000); // the answer to a Store that went wrong
  if (object !== 'single') return null;
  const d = Uint8Array.from(data); // the panel's changes
  const x = besidesOf(data);
  besides.set(d, { fractions: Uint8Array.from(x.fractions), chosen: [...x.chosen] });
  return applyParam(d, paramOf(raw)) ? d : null;
};
const slotText = (card, i) => `${card ? 'E' : 'I'}${slotName(i)}`;
const itemLabel = (x) => `${x.object === 'single' ? 'Single' : 'Multi'} ${slotText(x.card, x.slot)}`;

const P = { single: PARAMS, multi: multiParams(state) };
const INIT = { single: initSingle, multi: initMulti };
const TR = k5Translator({ P, INIT, slotText, amplitude, levelFor, partials });

const slots = (object, label) => ({
  label, banks: [[0, 'Internal'], [1, 'Card']], count: COUNT, slotLabel: slotText, autoNames: [0], name: nameOf(object),
  scanBank: async (api, card, onName) => {
    try {
      for (let i = 0; i < COUNT; i++) { onName(i, nameOf(object)(await ask(api, object, card, i))); if (i < COUNT - 1) api.send([acknowledge(api.ctx)]); }
    } finally { settle(api); }
  },
  fetch: async (api, card, i) => {
    const d = await ask(api, object, card, i);
    settle(api);
    state.slot[object] = (card ? COUNT : 0) + i;
    if (object === 'multi') state.multiCard = card ? 1 : 0;
    api.send(choose(object, state.slot[object], api.ctx));
    return d;
  },
  recall: (card, i, ctx) => { state.slot[object] = (card ? COUNT : 0) + i; return choose(object, state.slot[object], ctx); },
  store: (card, i, ctx, d) => { const n = (card ? COUNT : 0) + i; state.slot[object] = n; return [dump(object, n, d, ctx), pick(object, n, ctx)]; },
  note: object === 'single'
    ? 'Edit reads the single and chooses it on the K5. What is being edited there is lost unless stored. After reading, the K5 needs 2 seconds before it takes changes.'
    : 'Edit reads the multi and chooses it on the K5.',
});
const nameBox = (object) => ({
  length: 8, get: nameOf(object), set: setName(object), chars: NAME_CHARS, help: 'Eight characters: capitals, digits, space and !"#&()*+-./:=?',
  ...(object === 'single' ? { send: (d, ctx, before) => nameMessages(d, ctx, before) } : {}),
});
const common = (object) => ({
  size: SIZE[object], params: P[object], init: INIT[object], name: nameOf(object), cols: 3, receive: receive(object),
  match: (raw) => decode(raw)?.object === object,
  decode: (raw) => decode(raw).data,
  toSyx: (d, ctx) => dump(object, COUNT - 1, d, ctx), // a file always names a slot of the memory: the last one
  fromSyx: (msgs) => { for (const m of msgs) { const x = decode(m); if (x?.object === object) return x.data; } return null; },
  nameField: nameBox(object), setName: setName(object),
});
/** Play the single on the K5: the program change puts it in SINGLE mode, then every parameter. */
const playSingle = (d, ctx) => [...choose('single', state.slot.single, ctx), ...loadSingle(d, ctx)];

const steps = (object, card, extra) => Array.from({ length: COUNT }, (_, i) => ({
  label: `${object === 'single' ? 'Single' : 'Multi'} ${slotText(card, i)}`, entry: `${card ? 'Card' : 'Internal'} ${object}s`,
  bytes: (ctx) => [acknowledge(ctx), request(object, (card ? COUNT : 0) + i, ctx)], // the acknowledge is the previous dump's
  accept: (raw) => { const d = decode(raw); return !!d && d.object === object && d.card === card && d.slot === i; },
  expect: 1, timeout: 4000, retry: 1, seconds: object === 'single' ? 0.45 : 0.2, ...extra,
}));
const envelope = (n, rate, level, signed) => (d) => Array.from({ length: n }, (_, i) => { const v = level(i) < 0 ? 0 : d[level(i)]; return { rate: d[rate(i)] & 31, level: signed ? v << 24 >> 24 : v & 31, max: !signed && !!(v & 0x40) }; });
const wide = (draw) => ({ wide: true, envelope: false, ...(draw ? { draw } : {}) });
const envDraw = (n, rateAt, levelAt, signed) => (s) => drawSegments(envelope(n, (i) => rateAt + i * 2 + s, (i) => (i === 6 ? -1 : levelAt + i * 2 + s), signed), signed ? { low: -31 } : {});

const WT = { sources: ['S1', 'S2', 'S1+S2'] };
const wtSlot = (id) => ({ n: Math.floor(id / 3), s: id % 3 });
const wtTable = (d, s) => ({ name: nameOf('single')(d), frameLength: CYCLE, frames: [toCycle(d, s)] });
const wtInto = (d, s, x) => { const out = Uint8Array.from(d); if (!fromCycle(out, s, x)) throw new Error('This wave is silent.'); return out; };

export default {
  coverage: 'Edits the K5\'s and K5m\'s singles and multis: every value as the display writes it, internal and card memory. Changes to a single are heard at once, a multi after Store. System settings and links are set on the unit: it has no MIDI messages for them. Checked with the unit\'s own program in an emulator.',
  sysex: { manufacturer: [0x40], deviceIdDefault: 0 },
  unitSetup: [
    { name: 'EXCLUSIVE RCV and TRS', value: 'ON', where: 'MIDI, cursor to <EXCLUSIVE> RCV and TRS, dial', need: 'everything this editor reads and sends.', required: true, more: 'Both are off (--) on a K5 as it left the factory: it then ignores this editor.' },
    { name: 'RCV and TRS channel', value: 'the device ID set here, plus 1, for both', where: 'MIDI, cursor to <SYSTEM> TRS and RCV, dial', need: 'everything this editor reads and sends.', required: true, more: 'Needed with OMNI on too. Device ID 0 is channel 1.' },
    { name: 'PGM', value: 'SINGLE', where: 'MIDI, cursor to PGM, dial', need: 'choosing singles from here.', more: 'At MULTI a program change chooses a multi, and changes to a single are not heard.' },
    { name: 'PROTECT', value: 'OFF', where: 'Switch on the back panel', need: 'Store, and sending dumps to the memory.' },
  ],
  minGap: 5, // DIN MIDI only
  gapAfter,
  // nothing reads the sound being played, so no page has Get from device; the ID request leaves the display alone
  speedTest: { read: { probe: { label: 'ID request', bytes: machineId, match: (raw) => isK5(raw) && raw[3] === 0x61 } } },
  recognise: (raw) => decode(raw) !== null,
  isOwn: isK5,
  isRequest: (raw) => isK5(raw) && (raw[3] <= 0x01 || raw[3] === 0x60),
  simulate: () => simulator(),
  describe: (raw) => {
    if (!isK5(raw)) return null;
    const d = decode(raw), s = statusOf(raw), p = paramOf(raw);
    if (d) return `K5 ${itemLabel(d).replace(/^./, (c) => c.toLowerCase())} "${nameOf(d.object)(d.data)}"`;
    if (s) return `K5: ${{ 0x40: 'done', 0x41: 'error', 0x42: 'memory protected', 0x43: 'no card' }[s]}`;
    if (p) { const q = BY_CODE.get(p.code)?.find(Boolean); return `K5 parameter${q ? ` ${q.group.replace(/^S[12] (?=D)/, '')} ${q.label}` : ` ${p.code}`}${q && !q.common ? ` (${['S1', 'S2', 'both'][p.src] ?? '?'})` : ''}`; }
    return { 0x00: 'K5 request', 0x01: 'K5 block request', 0x20: 'K5 dump, damaged', 0x30: `K5 multi ${raw[7] < 96 ? slotText(raw[7] >= COUNT, raw[7] % COUNT) : ''} chosen`, 0x60: 'K5 ID request', 0x61: 'K5 ID' }[raw[3]] || `K5 message ${raw[3].toString(16)}`;
  },
  libraryItems: (msgs, ctx) => msgs.map((m, i) => {
    const x = decode(m);
    if (!x) return { key: String(i), label: `Message ${i + 1}`, name: '', msgs: [m] };
    return { key: String(i), label: itemLabel(x), name: nameOf(x.object)(x.data), object: x.object, data: x.data, msgs: [dump(x.object, x.card * COUNT + x.slot, x.data, ctx)] };
  }),
  sendQuestion: (msgs) => { // every dump goes to the memory
    const all = [...new Set(msgs.map(decode).filter(Boolean).map((x) => itemLabel(x).replace(/^./, (c) => c.toLowerCase())))];
    return all.length ? { title: 'Overwrite the K5\'s memory', text: `This replaces ${all.length > 6 ? `${all.slice(0, 5).join(', ')} and ${all.length - 5} more` : all.join(', ')} in the K5.`, ok: 'Replace' } : null;
  },
  fullDump: [...steps('single', 0), ...steps('multi', 0), ...steps('single', 1, { group: 'Card', optional: true, silentOk: true, retry: 0 }), ...steps('multi', 1, { group: 'Card', optional: true, silentOk: true, retry: 0 })],
  afterFullDump: ({ ctx, send }) => { send(acknowledge(ctx)); }, // the last dump's
  requests: [
    { label: 'Machine ID', bytes: machineId },
  ],
  wavetables: {
    page: 'Wavetables', frameLength: CYCLE, frames: 1, depth: 8, names: null,
    note: 'One cycle becomes the harmonic levels of a stored single. The K5 keeps no phases: the shape can look different and sound the same.',
    help: 'Draw, generate or import a wave here, then send it to a source of a single. Everything else in the single stays: it is read first. S1+S2 is for singles in FULL mode, 127 harmonics without the 64th.',
    slots: Array.from({ length: 2 * COUNT * 3 }, (_, id) => { const { n, s } = wtSlot(id); return { id, label: `${slotText(n >= COUNT, n % COUNT)} ${WT.sources[s]}` }; }),
    toDevice: (table, { slot = 0, ctx } = {}) => { const { n, s } = wtSlot(slot); return dump('single', n, wtInto(initSingle(), s, table.frames[0]), ctx); },
    fromDevice: (raw, { slot = 0 } = {}) => { const x = decode(raw); return x?.object === 'single' ? wtTable(x.data, wtSlot(slot).s) : null; },
    async read(g, slot = 0) {
      const { objectApi } = await import('../generic/objects.js');
      const api = objectApi(g, null), { n, s } = wtSlot(slot);
      const d = await ask(api, 'single', n >= COUNT ? 1 : 0, n % COUNT);
      settle(api);
      return wtTable(d, s);
    },
    async send(g, table, slot = 0) { // only this source's harmonics change: the single is read first, and nothing is sent when that fails
      const { objectApi, sendOut } = await import('../generic/objects.js');
      const api = objectApi(g, null), { n, s } = wtSlot(slot);
      const d = await ask(api, 'single', n >= COUNT ? 1 : 0, n % COUNT);
      settle(api);
      sendOut(g, [dump('single', n, wtInto(d, s, table.frames[0]), g.ctx), pick('single', n, g.ctx)]);
      state.slot.single = n;
    },
    files: [{
      ext: '.syx', label: 'K5 single (SysEx)',
      read(buf) {
        const b = new Uint8Array(buf), out = [];
        for (let i = b.indexOf(0xf0); i >= 0; i = b.indexOf(0xf0, i + 1)) { const e = b.indexOf(0xf7, i); if (e < 0) break; const x = decode(b.subarray(i, e + 1)); if (x?.object === 'single') for (const s of isFull(x.data) ? [2] : [0, 1]) out.push({ ...wtTable(x.data, s), name: `${nameOf('single')(x.data)} ${WT.sources[s]}` }); }
        if (!out.length) throw new Error('No K5 single in this file.');
        return out;
      },
      write: (table, { slot = 0 } = {}) => { const { n, s } = wtSlot(slot); return Uint8Array.from(dump('single', n, wtInto(initSingle(), s, table.frames[0]))); },
    }],
  },
  objects: [
    {
      key: 'single', page: 'Single', icon: '◆', label: 'Single', ...common('single'),
      sections: [{ key: 'common', label: 'Single' }, { key: 's1', label: 'S1' }, { key: 'h1', label: 'S1 harmonics' }, { key: 's2', label: 'S2' }, { key: 'h2', label: 'S2 harmonics' }],
      groupInfo: {
        DFT: wide(), Basic: { envelope: false }, DFG: { wide: true }, DDF: { wide: true }, DDA: { wide: true },
        ...Object.fromEntries([0, 1].flatMap((s) => [
          ['DFG ENV', envDraw(6, 0x26, 0x32, true)], ['DDF ENV', envDraw(6, 0x192, 0x19e)], ['DDA ENV', envDraw(7, 0x1b8, 0x1c6)],
          ...[0, 1, 2, 3].map((e) => [`DHG ENV ${e + 1}`, envDraw(6, OFF.dhgEnv + 12 + e * 24, OFF.dhgEnv + e * 24)]),
        ].flatMap(([name, make]) => [[`S${s + 1} ${name}`, wide(make(s))], [`S${s + 1} ${name} levels`, wide()]]))),
        ...Object.fromEntries([0, 1].flatMap((s) => [
          [`S${s + 1} harmonics`, wide(drawHarmonics(s, { level: (d, h) => levelOf(d, s, h), route: (d, h) => routeOf(d, s, h), first: (d) => (s && isFull(d) ? 65 : 1) }))],
          [`S${s + 1} ENV and MOD`, wide()],
        ])),
        'K5 page memory': wide(), 'S1 DDA ENV RTMOD': wide(), 'S2 DDA ENV RTMOD': wide(),
      },
      sendParam: (p, _v, d, ctx) => {
        const out = messagesFor(p, d, ctx);
        // the unit's SHADOW copies this value to the envelopes after it: they get their own back
        if (p.env !== undefined && p.env < 3 && d[OFF.dhgEnv + p.src] & 0x80) for (let c = p.code + 12; c <= 0x68; c += 12) out.push(...messagesFor(BY_CODE.get(c)[p.src], d, ctx));
        return out;
      },
      sendAll: { label: 'Send to K5', title: 'Play it on the K5 without storing it (about 14 seconds)', build: playSingle },
      note: 'Choose a single below to edit it: the K5 cannot send the sound being played. Changes are heard at once while it is in SINGLE mode; Store keeps them.',
      actions: [{ label: 'Init', title: 'The K5\'s own INIT single, into the editor and the sound being played', run: async (api) => { const d = initSingle(); api.setData(d); api.send(playSingle(d, api.ctx)); } }],
      slots: slots('single', 'Singles'),
      toCommon: TR.singleToCommon, fromCommon: TR.singleFromCommon,
    },
    {
      key: 'multi', page: 'Multi', icon: '▤', label: 'Multi', ...common('multi'), notLive: true, namesFrom: ['single'],
      sections: [{ key: 'common', label: 'Multi' }, ...Array.from({ length: SECTIONS }, (_, n) => ({ key: `p${n + 1}`, label: `Section ${n + 1}` }))],
      multi: {
        page: 'MIDI channels', label: 'Sections', count: SECTIONS, section: (n) => `p${n + 1}`, partLabel: (n) => `SC ${n + 1}`,
        on: (n, d) => d[n * 11 + 3] !== 0,
        columns: [
          { label: 'SINGLE', params: ['SINGLE'], role: 'patch' }, { label: 'CH', params: ['CH'], role: 'channel' }, { label: 'MODE', params: ['MODE'] }, { label: 'POLY', params: ['POLY'] },
          { label: 'ZONE', params: ['ZONE low', 'ZONE high'] }, { label: 'VELSW', params: ['VELSW low', 'VELSW high'] }, { label: 'TRNS', params: ['TRNS'] }, { label: 'TUNE', params: ['TUNE'] }, { label: 'LVL', params: ['LVL'] }, { label: 'OUT', params: ['OUT'] },
        ],
        note: 'Each section plays its single on its own channel; one with POLY 0 is silent. Changes are heard after Store on the Multi page.',
      },
      note: 'Changes are heard after Store: the K5 takes a multi only into its memory. Store also chooses it.',
      actions: [{ label: 'Init', title: 'The K5\'s own INIT multi, into the editor', run: async (api) => { api.setData(initMulti()); } }],
      slots: slots('multi', 'Multis'),
      toCommon: TR.multiToCommon, fromCommon: TR.multiFromCommon,
    },
  ],
};
export { SINGLE, MULTI, sections, arrange, fixedNotes };
