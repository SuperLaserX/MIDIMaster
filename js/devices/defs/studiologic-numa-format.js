// Studiologic Numa Compact 2x / 2 / SE: the program file, the sound list and the File Dump messages, as the units' own programs
// build and take them (docs/devices/studiologic-numa-compact-2.md). No editor code here.
//
// The unit moves whole files only: `<type><name>` names one, 40h data bytes go in a packet, and each packet is answered.

/** The three models. part / zone: the place of part 0 (UPPER) and zone 0 (B, right); the byte before each is its own number. */
export const MODELS = {
  '2x': { file: 'nc2x_usr', sounds: 'nc2x_snd', head: 33, count: 99, size: 315, parts: 4, part: 28, partStep: 39, partLen: 38, zone: 184, zoneStep: 65, zoneLen: 64, list: { rec: 0x43, count: 0x4300, size: 0x4302, lo: 0x13, hi: 0x12, family: 0x14, max: 256 } },
  2: { file: 'nc2_user', sounds: 'nc2__snd', head: 11, count: 99, size: 119, parts: 2, part: 24, partStep: 25, partLen: 24, zone: 74, zoneStep: 23, zoneLen: 22, list: { rec: 0x43, count: 0x4300, size: 0x4302, lo: 0x13, hi: 0x12, family: 0x14, max: 256 } },
  se: { file: 'ncse_usr', sounds: 'ncse_snd', head: 33, count: 120, size: 241, parts: 2, part: 28, partStep: 41, partLen: 40, zone: 110, zoneStep: 65, zoneLen: 64, list: { rec: 0x2f, count: 0x5e00, size: 0x5e08, lo: 0x15, hi: 0x16, family: 0x10, max: 512 } },
};
export const NAME = 10, NUMBER = 10, COMMON = 11;
export const LOW_KEY = 0x15, HIGH_KEY = 0x6c, SPLIT_MIN = 0x21, SPLIT_MAX = 0x6c;
/** Where a setting of a part is, by name; the 2 has its own order and lacks some. */
const PART_X = { on: 0, volume: 1, focus: 2, assign: 3, low: 4, keyLow: 5, keyHigh: 6, transpose: 7, octave: 8, pedal1: 9, pedal2: 10, stick1: 11, stick2: 12, touch: 13, fx1: 14, fx2: 15, amount1: 16, amount2: 17, fxPar1: 18, fxPar2: 19, reverb: 20, slider: 21, button: 30, expression: 33, high: 34, fine: 35 };
export const PART = {
  '2x': PART_X, se: { ...PART_X, tine: 36, glide: 37 },
  2: { on: 0, volume: 1, assign: 2, low: 3, keyLow: 4, keyHigh: 5, transpose: 6, octave: 7, pedal1: 8, pedal2: 9, stick1: 10, stick2: 11, touch: 12, fx1: 13, fx2: 14, amount1: 15, amount2: 16, fxPar1: 17, fxPar2: 18, reverb: 19, high: 20, focus: 21, expression: 22 },
};
const ZONE_X = { on: 0, volume: 1, assign: 2, keyLow: 3, keyHigh: 4, program: 5, lsb: 6, msb: 7, channel: 8, transpose: 9, octave: 10, pedal1: 11, pedal2: 12, stick1: 13, stick2: 14, touch: 15, programOn: 16 };
export const ZONE = { '2x': { ...ZONE_X, slider: 17, button: 26, min: 29, max: 38, value: 47, state: 56, volumeOff: 59 }, 2: { ...ZONE_X, volumeOff: 17 } };
ZONE.se = ZONE['2x'];
export const COM = { volume: 0, split: 1, point: 2, reverb: 3, reverbLevel: 4, organ: 8, overdrive: 9, micPosition: 10, micSetup: 11 };
export const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const partAt = (M, i) => M.part + M.partStep * i;
export const zoneAt = (M, i) => M.zone + M.zoneStep * i;

export const nameOf = (d) => String.fromCharCode(...d.subarray(0, NAME)).replace(/[^ -~]/g, ' ').trimEnd();
export function setName(d, text) { for (let i = 0; i < NAME; i++) { const c = text.charCodeAt(i); d[i] = c >= 32 && c < 127 ? c : 32; } return d; }

/** The key range that the unit gives a part or zone when its split settings change. */
export function range(split, point, assign) {
  if (!split || assign > 1) return [LOW_KEY, HIGH_KEY];
  return assign ? [point, HIGH_KEY] : [LOW_KEY, point - 1];
}

/** A plain program: one piano on both hands, everything else in its middle. */
export function initProgram(model) {
  const M = MODELS[model], P = PART[model], Z = ZONE[model], d = new Uint8Array(M.size);
  setName(d, 'New Prog');
  d.set([127, 0, 60, 1, 64], COMMON);
  for (let i = 0; i < M.parts; i++) {
    const a = partAt(M, i), s = (k, v) => { if (P[k] !== undefined) d[a + P[k]] = v; };
    d[a - 1] = i;
    s('on', i ? 0 : 1); s('volume', 100); s('focus', i ? 0 : 3); s('assign', 2); s('keyLow', LOW_KEY); s('keyHigh', HIGH_KEY); s('transpose', 12); s('octave', 3);
    for (const k of ['pedal1', 'pedal2', 'stick1', 'stick2', 'touch']) s(k, 1);
    for (const k of ['amount1', 'amount2', 'fxPar1', 'fxPar2', 'reverb', 'fine', 'tine', 'glide']) s(k, 64);
    if (P.slider) d.fill(64, a + P.slider, a + P.slider + 9);
    s('expression', 127);
  }
  for (let i = 0; i < 2; i++) {
    const a = zoneAt(M, i), s = (k, v) => { if (Z[k] !== undefined) d[a + Z[k]] = v; };
    d[a - 1] = i;
    s('volume', 100); s('assign', 2); s('keyLow', LOW_KEY); s('keyHigh', HIGH_KEY); s('channel', i); s('transpose', 11); s('octave', 3);
    for (const k of ['pedal1', 'pedal2', 'stick1', 'stick2', 'touch']) s(k, 1);
    if (Z.max) d.fill(127, a + Z.max, a + Z.max + 9);
  }
  return d;
}

// ------------------------------------------------------------------ the file with all programs
export const fileSize = (M) => M.head + M.count * M.size;
export const programOf = (M, file, i) => file.slice(M.head + i * M.size, M.head + (i + 1) * M.size);
/** The file with program d at place i; the unit keeps the number of the place in it. */
export function withProgram(M, file, i, d) {
  const f = Uint8Array.from(file);
  f.set(d, M.head + i * M.size); f[M.head + i * M.size + NUMBER] = i;
  return f;
}

/** The sound list as the unit sends it: [{number, name, family, bank, program, engine, sliders}], empty when it carries no names. */
export function parseSounds(M, bytes) {
  const L = M.list, out = [];
  for (let i = 0; i < L.max; i++) {
    const r = bytes.subarray(i * L.rec, (i + 1) * L.rec);
    if (!(r[0] > 31 && r[0] < 127)) break;
    out.push({ number: r[L.lo] | (r[L.hi] << 7), name: String.fromCharCode(...r.subarray(0, 16)).split('\0')[0].replace(/[^ -~]/g, ' ').trim(), family: r[L.family], bank: r[0x17], program: r[0x18], engine: r[0x1b] < 3 ? r[0x1b] : 0, sliders: Array.from(r.subarray(0x1f, 0x28)) });
  }
  return out;
}

// ------------------------------------------------------------------ File Dump messages
const chars = (s) => [...s].map((c) => c.charCodeAt(0));
const TYPES = { program: '.prf', sounds: '.dsc' };
const idOf = (M, kind) => (kind === 'sounds' ? M.sounds : M.file);
export const request = (M, kind = 'program') => [0xf0, 0x7e, 0, 7, 3, 0, ...chars(TYPES[kind]), ...chars(idOf(M, kind)), 0xf7];
export const header = (M) => { const n = fileSize(M); return [0xf0, 0x7e, 0, 7, 1, 0, ...chars('.prf'), n & 127, (n >> 7) & 127, (n >> 14) & 127, (n >> 21) & 127, ...chars(M.file), 0xf7]; };
export const PACKET = 0x40;
export function packet(num, data) { const b = [0x7e, 0, 7, 2, num & 127, data.length, ...Array.from(data, (x) => x & 127)]; return [0xf0, ...b, b.reduce((a, x) => a ^ x, 0), 0xf7]; }
export const hand = (what, num = 0) => [0xf0, 0x7e, 0, { ack: 0x7f, nak: 0x7e, cancel: 0x7d, wait: 0x7c, eof: 0x7b }[what], num & 127, 0xf7];
/** The messages that put the whole file into the unit. */
export function fileMessages(M, file) {
  const out = [header(M)];
  for (let i = 0, k = 0; i < file.length; i += PACKET, k++) out.push(packet(k, file.subarray(i, i + PACKET)));
  return [...out, hand('eof', out.length - 1)];
}
export const isNonRealTime = (b) => b[0] === 0xf0 && b[1] === 0x7e && b.at(-1) === 0xf7;
const isDump = (b, sub) => isNonRealTime(b) && b[3] === 7 && b[4] === sub;
export function parse(raw) {
  const b = Array.from(raw);
  if (isDump(b, 1) && b.length === 23) return { kind: 'header', type: String.fromCharCode(...b.slice(6, 10)), length: b[10] | (b[11] << 7) | (b[12] << 14) | (b[13] << 21), name: String.fromCharCode(...b.slice(14, 22)) };
  if (isDump(b, 3) && b.length === 19) return { kind: 'request', type: String.fromCharCode(...b.slice(6, 10)), name: String.fromCharCode(...b.slice(10, 18)) };
  if (isDump(b, 2) && b.length > 8) { const data = b.slice(7, -2); return { kind: 'packet', num: b[5], data, ok: data.length === b[6] && b.slice(1, -1).reduce((a, x) => a ^ x, 0) === 0 }; }
  if (isNonRealTime(b) && b.length === 6 && b[3] >= 0x7b) return { kind: ['eof', 'wait', 'cancel', 'nak', 'ack'][b[3] - 0x7b], num: b[4] };
  return null;
}
/** The whole files in a row of messages: [{model, file}]; a damaged or cut one is left out. */
export function filesIn(msgs) {
  const out = []; let now = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m) continue;
    if (m.kind === 'header') {
      const model = Object.keys(MODELS).find((k) => MODELS[k].file === m.name && m.type === '.prf' && fileSize(MODELS[k]) === m.length);
      now = model ? { model, length: m.length, bytes: [], num: 0 } : null;
    } else if (now && m.kind === 'packet') {
      if (!m.ok || m.num !== (now.num & 127)) { now = null; continue; }
      now.num++; now.bytes.push(...m.data);
      if (now.bytes.length >= now.length) { if (now.bytes.length === now.length) out.push({ model: now.model, file: Uint8Array.from(now.bytes) }); now = null; }
    }
  }
  return out;
}

// ------------------------------------------------------------------ one program as a file of the editor: the unit has no message for it
const TAG = chars('NUMA'), CODE = { '2x': 1, 2: 2, se: 3 };
/** Our own message (7Dh: no maker). The unit does not know it, so it never goes out. */
export const programSyx = (model, d) => { const h = []; for (let i = 0; i < d.length; i += 7) { const s = Array.from(d.subarray(i, i + 7)); h.push(s.reduce((a, x, k) => a | ((x >> 7) << k), 0), ...s.map((x) => x & 127)); } return [0xf0, 0x7d, ...TAG, CODE[model], ...h, 0xf7]; };
export function readProgramSyx(raw) {
  const b = Array.from(raw);
  if (b[0] !== 0xf0 || b[1] !== 0x7d || TAG.some((c, i) => b[2 + i] !== c)) return null;
  const model = Object.keys(CODE).find((k) => CODE[k] === b[6]); if (!model) return null;
  const out = [];
  for (let i = 7; i < b.length - 1; i += 8) for (let k = 0; k < 7 && i + 1 + k < b.length - 1; k++) out.push(b[i + 1 + k] | (((b[i] >> k) & 1) << 7));
  return out.length === MODELS[model].size ? { model, data: Uint8Array.from(out) } : null;
}
