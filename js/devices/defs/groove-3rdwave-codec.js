// Groove Synthesis 3rd Wave (24K, 24M) and 3rd Wave 8M: messages and the data the editor keeps. From the maker's MIDI specification 2.0;
// docs/devices/groove-3rdwave.md.
//
// F0 00 02 4A <1: 24 voices | 2: 8M> <command> ... F7. A program is the list of its settings as the unit sends them, four 7-bit bytes
// each: number (NRPN) high, low, value high, low. Number 0 says which parts the settings of a part after it are for. The editor's data
// is that list as it came, so what is not edited goes back byte for byte, whatever it holds.

export const FAMILY = [0x00, 0x02, 0x4a];
export const C = Object.freeze({
  program: 0x02, edit: 0x03, countsIs: 0x04, programReq: 0x05, editReq: 0x06, counts: 0x07, programShortReq: 0x08, waveNameReq: 0x09, waveName: 0x0a, waveReq: 0x0b, wave: 0x0c,
  programDone: 0x0d, editDone: 0x0e, waveDone: 0x0f, nameReq: 0x10, name: 0x11, hashReq: 0x12, hash: 0x13, hashOf: 0x14, hashOfIs: 0x15, findHash: 0x16, foundHash: 0x17,
  screenReq: [0x18, 0x19, 0x1a], freeReq: 0x1c, free: 0x1d, sample: 0x1e, sampleDone: 0x1f, clearSamples: 0x20, cleared: 0x21, sampleForHash: 0x22, deleteSlot: 0x23, deleted: 0x24,
  paramsReq: 0x25, params: 0x26, sampleParams: 0x27, screen: [0x28, 0x29, 0x2a], paramsReady: 0x2c, sampleParamsDone: 0x2d, globalReq: 0x2e, global: 0x2f,
});
export const BANKS = 5, SLOTS = 100, NAME = 32;
export const [P, U, A, WM, S] = [0, 1, 2, 3, 4];
/** The slots of a kind of wave the unit has. */
export const LIMITS = Object.freeze({ [P]: 48, [U]: 64, [A]: 7, [S]: 128 });

// ------------------------------------------------------------------ which number is what
export const LAST = 468;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Settings a program holds once for each part. */
export const PART_NUMBERS = [...range(70, 73), ...range(102, 353), 395, 396, ...range(413, 415), ...range(420, 423), ...range(439, 443), ...range(454, 457), 466];
export const GLOBAL_NUMBERS = [...range(445, 453), ...range(461, 465), 467];
/** An event of a sequence is eleven of them in a row. */
export const EVENT = range(354, 364);
export const INTERNAL = 444;
const KIND = new Uint8Array(1024); // 1 once a program, 2 once a part, 3 global, 4 kept as it is
for (let n = 1; n <= LAST; n++) KIND[n] = 1;
for (const n of PART_NUMBERS) KIND[n] = 2;
for (const n of GLOBAL_NUMBERS) KIND[n] = 3;
for (const n of [...EVENT, INTERNAL]) KIND[n] = 4;
export const PROGRAM_NUMBERS = range(1, LAST).filter((n) => KIND[n] === 1);
export const isPart = (n) => KIND[n] === 2;
export const isGlobal = (n) => KIND[n] === 3;
export const PARTS = 4;

// ------------------------------------------------------------------ the list of settings
const pair = (n, v) => [(n >> 7) & 127, n & 127, (v >> 7) & 127, v & 127];
/** Calls back with (number, value, the parts it is for as bits, place of the pair). */
export function walk(d, fn) {
  let mask = 1;
  for (let o = 0; o + 4 <= d.length; o += 4) {
    let n = (d[o] << 7) | d[o + 1];
    const v = (d[o + 2] << 7) | d[o + 3];
    if (n === 0) { mask = v & 15; continue; }
    let parts = mask;
    if (n >= 1000 && n < 1000 * PARTS + 1000) { parts = 1 << Math.floor(n / 1000); n %= 1000; } // "Include Part in NRPN" on
    fn(n, v, parts, o);
  }
}
const at = (n, part) => (isPart(n) ? (part + 1) * 512 : 0) + n;
const indexes = new WeakMap();
function indexOf(d) {
  let ix = indexes.get(d);
  if (!ix) {
    ix = new Int32Array(512 * (PARTS + 1)).fill(-1);
    walk(d, (n, _v, parts, o) => {
      if (n >= 512) return;
      if (!isPart(n)) ix[n] = o; else for (let p = 0; p < PARTS; p++) if (parts & (1 << p)) ix[at(n, p)] = o;
    });
    indexes.set(d, ix);
  }
  return ix;
}
/** The value of setting n (of a part), or null when the list has none. */
export function find(d, n, part = 0) {
  const o = indexOf(d)[at(n, part)];
  return o < 0 ? null : (d[o + 2] << 7) | d[o + 3];
}
export const get = (d, n, part = 0) => find(d, n, part) ?? initial(n, part);
export function put(d, n, v, part = 0) {
  const o = indexOf(d)[at(n, part)];
  if (o < 0) return;
  d[o + 2] = (v >> 7) & 127; d[o + 3] = v & 127;
}

// starting values: every setting at rest, one sawtooth, filters open
const START = new Map([
  [33, 120], [35, 4], [36, 2], [37, 2], [38, 2], [39, 1], [40, 1], [41, 50], [42, 4], [43, 4], [52, 8], [58, 60], [59, 72], [60, 84], [61, 1], [65, 1], [73, 10], [75, 4], [76, 50], [160, 0], [227, 1], [231, 11], [229, 7], [233, 7],
  [111, 0], [112, 0], [118, 0], [122, 40], [126, 10], [121, 40], [125, 10], [123, 40], [124, 40], [127, 10], [128, 10], [130, 254], [158, 1], [241, 1], [242, 0], [248, 127], [255, 127], [283, 127], [289, 0], [286, 127], [332, 127], [331, 127], [342, 127], [344, 33],
  [352, 64], [353, 50], [396, 63], [421, 48], [422, 12], [460, 4], [468, 1200], [365, 15], [434, 0], [324, 127], [325, 100], [326, 128], [328, 127], [329, 200], [330, 128],
]);
const fill = (a, b, v) => { for (let n = a; n <= b; n++) if (!START.has(n)) START.set(n, v); };
fill(1, 32, 32); fill(78, 101, 4); fill(102, 104, A << 7); fill(129, 133, 127); fill(152, 154, 6); fill(155, 157, 1); fill(161, 164, 64); fill(165, 168, 8); fill(213, 225, 0);
fill(244, 246, 1); fill(249, 251, 64); fill(252, 254, 50); fill(258, 260, 64); fill(296, 322, 127); fill(371, 394, 0); fill(401, 404, 8); fill(409, 412, 10); fill(454, 457, 127);
[..."Init"].forEach((c, i) => START.set(1 + i, c.charCodeAt(0)));
export const initial = (n) => START.get(n) ?? 0;
/** The whole list in order: the parts' settings, then the program's, then `rest` (pairs as they are). value(n, part) */
export function build(value = initial, rest = []) {
  const out = [];
  for (let p = 0; p < PARTS; p++) { out.push(...pair(0, 1 << p)); for (const n of PART_NUMBERS) out.push(...pair(n, value(n, p))); }
  for (const n of PROGRAM_NUMBERS) out.push(...pair(n, value(n, 0)));
  const d = new Uint8Array(out.length + rest.length);
  d.set(out); d.set(rest, out.length);
  return d;
}
export const initProgram = () => build();
/** A list the unit sent, with a place of its own for every setting: an older OS leaves some out, and one pair may be for several parts. */
export function complete(body) {
  const d = Uint8Array.from(body.slice(0, body.length & ~3));
  let shared = false;
  walk(d, (n, _v, parts) => { if (isPart(n) && parts & (parts - 1)) shared = true; });
  if (shared) { const rest = []; walk(d, (n, _v, _p, o) => { if (KIND[n] === 4 || !KIND[n]) rest.push(...d.subarray(o, o + 4)); }); return build((n, p) => get(d, n, p), rest); }
  const add = [];
  for (let p = 0; p < PARTS; p++) { const miss = PART_NUMBERS.filter((n) => find(d, n, p) === null); if (miss.length) add.push(...pair(0, 1 << p), ...miss.flatMap((n) => pair(n, initial(n)))); }
  for (const n of PROGRAM_NUMBERS) if (find(d, n) === null) add.push(...pair(n, initial(n)));
  if (!add.length) return d;
  const out = new Uint8Array(d.length + add.length);
  out.set(d); out.set(add, d.length);
  return out;
}
export const isProgram = (body) => body.length >= 8 && body.length % 4 === 0 && find(body, 1) !== null;

const text = (bytes) => Array.from(bytes, (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export const nameOf = (d) => text(range(1, NAME).map((n) => get(d, n)));
export const setName = (d, s) => { for (let i = 0; i < NAME; i++) put(d, 1 + i, i < s.length ? s.charCodeAt(i) & 127 : 32); return d; };

// ------------------------------------------------------------------ the settings of the unit itself
const GLOBAL_START = new Map([[445, 1], [446, 2], [447, 2], [448, 0], [451, 1], [452, 2], [453, 3]]);
export const initGlobal = () => Uint8Array.from(GLOBAL_NUMBERS.flatMap((n) => pair(n, GLOBAL_START.get(n) ?? 0)));
export function completeGlobal(body) {
  const d = initGlobal();
  walk(body, (n, v) => { if (isGlobal(n)) put(d, n, v); });
  return d;
}

// ------------------------------------------------------------------ events of the sequences
/** [{c: the four command bytes, seg: [2], param: [2], type, part, sequence}], in the order they came. */
export function events(d) {
  const out = [];
  let e = null;
  walk(d, (n, v) => {
    if (n < 354 || n > 364) return;
    if (n === 354) out.push(e = new Array(11).fill(0));
    if (e) e[n - 354] = v & 255;
  });
  return out.map((x) => ({ c: x.slice(0, 4), seg: x.slice(4, 6), param: x.slice(6, 8), type: x[8], part: x[9], sequence: x[10] }));
}
export const NOTE_EVENT = 2;
/** Ticks: 512 a quarter, as in the unit's program files. */
export const BEAT = 512;
/**
 * The notes of a program's sequences: [{sequence, part (bits), note, velocity, at, length}] in ticks. The specification does not say
 * which of a value's bytes comes first; a note command (its number and velocity in the low bytes, nothing in the high ones) does.
 */
export function notes(d) {
  const list = events(d).filter((e) => e.type === NOTE_EVENT);
  const low = list.filter((e) => !e.c[2] && !e.c[3]).length, high = list.filter((e) => !e.c[0] && !e.c[1]).length;
  if (!list.length || low === high) return [];
  const little = low > high;
  const num = (b) => (little ? b[0] | (b[1] << 8) : (b[0] << 8) | b[1]);
  return list.map((e) => { const c = little ? e.c : [...e.c].reverse(); return { sequence: e.sequence, part: e.part, note: c[0] & 127, velocity: c[1] & 127, at: num(e.seg), length: Math.max(1, num(e.param)) }; });
}

// ------------------------------------------------------------------ packed data
export function pack(bytes) {
  const out = new Uint8Array(bytes.length + Math.ceil(bytes.length / 7));
  let o = 0;
  for (let i = 0; i < bytes.length; i += 7) {
    const head = o++;
    for (let k = 0; k < 7 && i + k < bytes.length; k++) { out[head] |= (bytes[i + k] >> 7) << k; out[o++] = bytes[i + k] & 127; }
  }
  return out;
}
export function unpack(data) {
  const out = new Uint8Array(data.length - Math.ceil(data.length / 8));
  let o = 0;
  for (let i = 0; i < data.length; i += 8) for (let k = 0; k < 7 && i + 1 + k < data.length; k++) out[o++] = data[i + 1 + k] | (((data[i] >> k) & 1) << 7);
  return out;
}
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
export const u32 = (b, little = true) => (b.length >= 4 ? dv(b).getUint32(0, little) : 0);

// ------------------------------------------------------------------ samples of a multisample slot
export const MAX_SAMPLES = 8;
const FIELDS = [['start', 'u32'], ['end', 'u32'], ['loopStart', 'u32'], ['loopEnd', 'u32'], ['crossfade', 'u32'], ['volume', 'f32'], ['pitch', 'f32'], ['root', 'u8'], ['low', 'u8'], ['high', 'u8'], ['loop', 'u8'], ['crossfadeType', 'u8'], ['depth', 'u8']];
const HEAD = [['rate', 'f32'], ['length', 'u32']];
const SIZE = { u32: 4, f32: 4, u8: 1 };
const sizeOf = (fields) => fields.reduce((n, [, t]) => n + SIZE[t], 0);
const PARAMS = sizeOf(FIELDS), WHOLE = PARAMS + sizeOf(HEAD);
function readFields(b, fields, little) {
  const v = dv(b), out = {};
  let o = 0;
  for (const [k, t] of fields) { out[k] = t === 'u8' ? b[o] : t === 'u32' ? v.getUint32(o, little) : v.getFloat32(o, little); o += SIZE[t]; }
  return out;
}
function writeFields(b, fields, s, little) {
  const v = dv(b);
  let o = 0;
  for (const [k, t] of fields) { if (t === 'u8') b[o] = s[k]; else if (t === 'u32') v.setUint32(o, s[k] >>> 0, little); else v.setFloat32(o, s[k], little); o += SIZE[t]; }
}
/** Which byte of a number comes first is not written down; a sample's own numbers tell: its volume is 0 to 2. */
const sane = (s) => s.volume >= 0 && s.volume <= 2.001 && Math.abs(s.pitch) <= 1.001 && s.end < 1 << 26;
function eitherWay(b, fields) { const s = readFields(b, fields, true); if (sane(s)) return { ...s, little: true }; const r = readFields(b, fields, false); return sane(r) ? { ...r, little: false } : { ...s, little: true }; }
export function sampleParamsBytes(s, little = true) { const b = new Uint8Array(PARAMS); writeFields(b, FIELDS, s, little); return b; }
export function sampleBytes(s, little = true) {
  const b = new Uint8Array(WHOLE + 2 * s.data.length);
  writeFields(b, [...HEAD, ...FIELDS], { ...s, length: s.data.length }, little);
  const v = dv(b);
  s.data.forEach((x, i) => v.setInt16(WHOLE + 2 * i, x, little));
  return b;
}
function readSample(b) {
  const s = eitherWay(b, [...HEAD, ...FIELDS]);
  const v = dv(b);
  s.data = Int16Array.from({ length: Math.min(s.length, (b.length - WHOLE) >> 1) }, (_, i) => v.getInt16(WHOLE + 2 * i, s.little));
  return s;
}

// ------------------------------------------------------------------ wavetables: 64 frames of 128 (P) or 1024 (U) floats
export const FRAMES = 64;
export const frameLength = (type) => (type === P ? 128 : 1024);
const plausible = (x) => Number.isFinite(x) && Math.abs(x) <= 16 && (x === 0 || Math.abs(x) > 1e-20);
/** True when the 32-bit floats of `b` read better low byte first. */
export function littleFloats(b) {
  const v = dv(b);
  let [l, r] = [0, 0];
  for (let o = 0; o + 4 <= b.length; o += 4 * 7) { if (plausible(v.getFloat32(o, true))) l++; if (plausible(v.getFloat32(o, false))) r++; }
  return l >= r;
}
export function framesFrom(bytes, type) {
  const len = frameLength(type), v = dv(bytes), little = littleFloats(bytes);
  if (bytes.length < 4 * FRAMES * len) throw new Error('The wavetable came cut short.');
  return { little, frames: Array.from({ length: FRAMES }, (_, f) => Float32Array.from({ length: len }, (_x, i) => v.getFloat32(4 * (f * len + i), little))) };
}
export function framesTo(frames, little = true) {
  const len = frames[0].length, b = new Uint8Array(4 * frames.length * len), v = dv(b);
  frames.forEach((f, k) => f.forEach((x, i) => v.setFloat32(4 * (k * len + i), x, little)));
  return b;
}

// ------------------------------------------------------------------ messages
const chars = (s) => Array.from({ length: NAME }, (_, i) => (i < s.length ? s.charCodeAt(i) & 127 : 32));
function msg(model, command, ...parts) {
  const n = parts.reduce((k, p) => k + (typeof p === 'number' ? 1 : p.length), 0);
  const out = new Uint8Array(7 + n);
  out.set([0xf0, ...FAMILY, model, command]);
  let o = 6;
  for (const p of parts) { if (typeof p === 'number') out[o++] = p; else { out.set(p, o); o += p.length; } }
  out[o] = 0xf7;
  return out;
}
/** The messages for a model: 1 the 24-voice units, 2 the 8M. */
export const messages = (model) => ({
  model,
  programReq: (b, n) => msg(model, C.programReq, b, n), editReq: () => msg(model, C.editReq), program: (b, n, d) => msg(model, C.program, b, n, d), edit: (d) => msg(model, C.edit, d),
  nameReq: (b, n) => msg(model, C.nameReq, b, n), counts: () => msg(model, C.counts), waveNameReq: (t, i) => msg(model, C.waveNameReq, t, i), waveName: (t, i, s) => msg(model, C.waveName, t, i, chars(s)),
  waveReq: (t, i) => msg(model, C.waveReq, t, i), wave: (t, i, name, bytes) => msg(model, C.wave, t, i, chars(name), pack(bytes)),
  multisample: (i, name, count) => msg(model, C.wave, S, i, chars(name), count), sample: (i, s, little) => msg(model, C.sample, i, chars(s.name), pack(sampleBytes(s, little))),
  freeReq: () => msg(model, C.freeReq), paramsReq: (i) => msg(model, C.paramsReq, i), params: (i, count) => msg(model, C.params, i, count), sampleParams: (s, little) => msg(model, C.sampleParams, chars(s.name), pack(sampleParamsBytes(s, little))),
  globalReq: () => msg(model, C.globalReq), screenReq: (k) => msg(model, C.screenReq[k]), of: (command, ...rest) => msg(model, command, ...rest),
});
export const cc = (ch, n, v) => [[99, n >> 7], [98, n & 127], [6, (v >> 7) & 127], [38, v & 127]].map(([c, x]) => [0xb0 | ch, c, x]);

export const isOwn = (raw) => raw?.[0] === 0xf0 && raw.length >= 7 && FAMILY.every((x, i) => raw[1 + i] === x) && raw[raw.length - 1] === 0xf7;
/** A message taken apart: {id, model, ...} or null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const id = raw[5], b = raw.subarray ? raw.subarray(6, raw.length - 1) : Uint8Array.from(raw.slice(6, -1));
  const m = { id, model: raw[4], size: raw.length };
  switch (id) {
    case C.program: return b.length >= 2 && isProgram(b.subarray(2)) ? { ...m, bank: b[0], n: b[1], body: b.subarray(2) } : null;
    case C.edit: return isProgram(b) ? { ...m, body: b } : null;
    case C.programReq: case C.programShortReq: case C.programDone: case C.nameReq: return { ...m, bank: b[0], n: b[1] };
    case C.name: return { ...m, bank: b[0], n: b[1], text: text(b.subarray(2)) };
    case C.countsIs: return { ...m, counts: { [P]: b[0], [U]: b[1], [A]: b[2], [S]: b[3] } };
    case C.waveName: return { ...m, type: b[0], n: b[1], text: text(b.subarray(2)) };
    case C.waveNameReq: case C.waveReq: case C.waveDone: case C.hashReq: return { ...m, type: b[0], n: b[1] };
    case C.wave: return { ...m, type: b[0], n: b[1], text: text(b.subarray(2, 2 + NAME)), ...(b[0] === S ? { count: b[2 + NAME] ?? 0 } : { bytes: unpack(b.subarray(2 + NAME)) }) };
    case C.sample: return { ...m, n: b[0], sample: { name: text(b.subarray(1, 1 + NAME)), ...readSample(unpack(b.subarray(1 + NAME))) } };
    case C.sampleParams: return { ...m, sample: { name: text(b.subarray(0, NAME)), ...eitherWay(unpack(b.subarray(NAME)), FIELDS) } };
    case C.params: return { ...m, n: b[0], count: b[1] };
    case C.paramsReq: case C.deleteSlot: return { ...m, n: b[0] };
    case C.free: { const x = unpack(b); const [l, r] = [u32(x), u32(x, false)]; return { ...m, samples: Math.min(l, r) }; }
    case C.global: return b.length % 4 ? null : { ...m, body: b };
    case C.screen[0]: case C.screen[1]: case C.screen[2]: return { ...m, text: Array.from(b, (c) => String.fromCharCode(c)).join('') };
    default: return m;
  }
}
/** The kind of a message without unpacking its data. */
export const idOf = (raw) => (isOwn(raw) ? raw[5] : null);
export const slotLabel = (b, n) => `B${b + 1}-P${String(n + 1).padStart(3, '0')}`;
export const waveLabel = (type, i) => (type === WM ? 'WM' : `${'PUA?S'[type] ?? '?'}${String(i).padStart(2, '0')}`);
