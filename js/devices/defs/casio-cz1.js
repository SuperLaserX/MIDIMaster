// Casio CZ-1 (1986): the CZ-101's phase-distortion tone with names, velocity and line levels, 8 voices of two lines,
// 64 tones, 64 operation memories (one tone, two mixed, or a split, with the play settings) and a 16-channel mode.
//
// Everything here comes from the CZ-1 OS (main uPD7810, 32 KB, A154; sub uPD7810, 16 KB), read and run in an emulator with
// both processors (tools/casio/cz1_machine.mjs); docs/devices/casio-cz1.md. The tone's 128 bytes are in casio-cz-tone.js.
//
// - SysEx (receiver 0x2B6B, commands 0x2C2B): `F0 44 00 00 7n`, n the unit's receive channel, then
//     11 pp 7n 31 F7        asks for tone pp: `F0 44 00 00 7n 30 <144 bytes as 288 nibbles, low first> F7` (the last 16: name)
//     21 pp <288 nibbles> F7  stores tone pp (00-3F, or 60 the tone being edited), answered `F0 44 00 00 7n 30 F7`
//     10 / 20               the same with the CZ-101's 128 bytes
//     12 pp / 22 pp         the same with an operation memory (20 bytes)
//     40-59                 one play setting each
//   None of the tone and operation messages is answered unless TONE DATA = ENA; storing needs PROTECT off as well.
// - On its own the unit sends `21 60 <tone>` when a tone is chosen or a tone setting is changed on the panel, and
//   `22 pp <operation>` when an operation memory is chosen.
// - It takes 256 bytes ahead of its work. After a tone 20 ms is enough, 50 ms into a memory, 100 ms after an operation.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';
import * as T from './casio-cz-tone.js';

export const EDIT = 0x60;
export const SIZE = T.TONE_SIZE + 16;
export const OP_SIZE = 20;
const COUNT = 64;
/** A-1 ... H-8, as the display and the panel number the tones and the operation memories. */
export const placeLabel = (i) => `${'ABCDEFGH'[i >> 3]}-${(i & 7) + 1}`;
const toneLabel = (pp) => (pp === EDIT ? 'edit buffer' : `Tone ${placeLabel(pp & 63)}`);

// ------------------------------------------------------------------ messages
const head = (ch) => [0xf0, 0x44, 0x00, 0x00, 0x70 | (ch & 15)];
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const nibblesOf = (d) => Array.from(d).flatMap((x) => [x & 15, x >> 4]);
const request = (ch, cmd, pp) => [...head(ch), cmd, pp, 0x70 | (ch & 15), 0x31, 0xf7];
export const requestTone = (ch, pp) => request(ch, 0x11, pp);
/** The DCW key follow byte as the CZ-1's own messages (11 / 21) carry it; its CZ-101 messages (10 / 20) and the editor
 *  have the CZ-101's. The unit goes by the number (0-9) and works this byte out itself. */
const DCW_FOLLOW_CZ1 = [0x00, 0x19, 0x33, 0x4e, 0x6a, 0x86, 0xa3, 0xc1, 0xdf, 0xff];
const withFollow = (d, table) => { const x = d.slice(); for (const L of T.LINES) x[L.dcwKey + 1] = table[Math.min(9, x[L.dcwKey] & 15)]; return x; };
export const storeTone = (ch, pp, d) => [...head(ch), 0x21, pp, ...nibblesOf(withFollow(d.subarray(0, SIZE), DCW_FOLLOW_CZ1)), 0xf7];
export const requestOp = (ch, i) => request(ch, 0x12, i);
export const storeOp = (ch, i, d) => [...head(ch), 0x22, i, ...nibblesOf(d.subarray(0, OP_SIZE)), 0xf7];
/** Settings that change the mode, the page or the part: the next one counts on the unit having finished (40 ms was enough). */
const PAGE_SETTINGS = new Set([0x4d, 0x4e, 0x4f, 0x50, 0x52, 0x54]);
/** One play setting. */
export const setting = (ch, ...bytes) => [...head(ch), ...bytes.map((b) => b & 0x7f), 0xf7];
/** In Multi channel mode the unit answers no request, and acknowledges what is stored without keeping it. */
const leaveMulti = (ch) => setting(ch, 0x50, 0);
const pc = (ch, n) => [0xc0 | (ch & 15), n & 0x7f];
const cc = (ch, n, v) => [0xb0 | (ch & 15), n, v];

const isCz = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x44 && raw[2] === 0 && raw[3] === 0 && (raw[4] & 0xf0) === 0x70;
const holds = (raw, cmd, from, bytes) => { if (!isCz(raw) || raw[5] !== cmd || raw.length !== from + 2 * bytes + 1 || raw[raw.length - 1] !== 0xf7) return false; for (let k = from; k < raw.length - 1; k++) if (raw[k] > 15) return false; return true; };
/** The unit's answers do not say which tone or operation they hold. */
export const isToneReply = (raw) => holds(raw, 0x30, 6, SIZE);
export const isToneStore = (raw) => holds(raw, 0x21, 7, SIZE);
export const isOpReply = (raw) => holds(raw, 0x30, 6, OP_SIZE);
export const isOpStore = (raw) => holds(raw, 0x22, 7, OP_SIZE);
/** A CZ-101 / CZ-1000 tone: no name, level or velocity. */
const isPlain = (raw) => holds(raw, 0x30, 6, T.TONE_SIZE) || holds(raw, 0x20, 7, T.TONE_SIZE);
export const isAck = (raw) => isCz(raw) && raw.length === 7 && raw[5] === 0x30;
/** {pp, data}; pp null for an answer. */
export function decode(raw) {
  const from = raw[5] === 0x30 ? 6 : 7;
  const data = Uint8Array.from({ length: (raw.length - from - 1) >> 1 }, (_, k) => raw[from + 2 * k] | (raw[from + 1 + 2 * k] << 4));
  return { pp: from === 7 ? raw[6] : null, data: data.length === SIZE ? withFollow(data, T.DCW_FOLLOW) : data };
}
const isTone = (raw) => isToneReply(raw) || isToneStore(raw);
const isOp = (raw) => isOpReply(raw) || isOpStore(raw);
/** The 144 bytes of a tone message, a CZ-101 one too (then without a name, at velocity 0 and full level). */
function toneOf(raw) {
  const { pp, data } = decode(raw);
  if (data.length === SIZE) return { pp, data };
  const d = new Uint8Array(SIZE).fill(32); d.set(T.plainTone(data));
  return { pp: pp != null && (pp < 0x20 || pp > 0x2f) ? null : pp == null ? null : pp & 15, data: d };
}

// ------------------------------------------------------------------ the tone
const NAME = { ...byteName({ at: T.TONE_SIZE, length: 16, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00) };
export const toneName = (d) => NAME.get(d).trim();
export function initTone() { const d = new Uint8Array(SIZE); d.set(T.initTone()); NAME.set(d, 'INIT TONE'); return d; }
const levelGroup = (n) => `Line ${n} level and velocity`;
const high = (o) => ({ get: (d) => d[o] >> 4, set: (d, v) => { d[o] = (d[o] & 15) | (v << 4); } });
const sixteen = { offset: 0, size: 1, sendKey: 'tone', min: 0, max: 15 };
const VELOCITY_PARAMS = T.LINES.flatMap((L) => [
  { key: `level${L.n}`, label: 'Level', get: (d) => 15 - (d[L.dcaKey] >> 4), set: (d, v) => { d[L.dcaKey] = (d[L.dcaKey] & 15) | ((15 - v) << 4); }, help: 'LINE VOLUME: 15 is full.' },
  { key: `velAmp${L.n}`, label: 'Velocity to amp', ...high(L.dca), help: 'How much the key speed changes the loudness. 0: not at all.' },
  { key: `velWave${L.n}`, label: 'Velocity to wave', ...high(L.dcw), help: 'How much the key speed changes the brightness.' },
  { key: `velPitch${L.n}`, label: 'Velocity to pitch', ...high(L.dco), help: 'How much the key speed changes the depth of the pitch envelope.' },
].map((p) => ({ ...sixteen, section: `line${L.n}`, group: levelGroup(L.n), ...p })));
export const TONE_PARAMS = [...T.TONE_PARAMS, ...VELOCITY_PARAMS];
export const BY_KEY = new Map(TONE_PARAMS.map((p) => [p.key, p]));
const TONE_LAYOUT = T.TONE_LAYOUT.flatMap((g) => { const L = T.LINES.find((x) => T.GROUPS.line(x.n)[0] === g.group); return L ? [g, { group: levelGroup(L.n) }] : [g]; });
const TONE_GROUPINFO = { ...T.TONE_GROUPINFO, Vibrato: { note: 'Heard while the wheel or aftertouch is up, or MODULATION ON/OFF is on.' } };

function toneToCommon(d) {
  const c = T.toneToCommon(d);
  const main = (d[0] & 3) === 1 ? 2 : 1;
  const v = (k) => BY_KEY.get(`${k}${main}`).get(d) / 15;
  if (c.amp) c.amp.level = Math.round(c.amp.level * v('level') * 1000) / 1000;
  if (v('velAmp') || v('velWave')) c.velocity = { on: true, depths: { ...(v('velAmp') ? { 'amp.level': v('velAmp') } : {}), ...(v('velWave') ? { 'filter.cutoff': v('velWave') } : {}) } };
  c.name = toneName(d);
  c.extra = { family: T.FAMILY, model: 'casio-cz1', tone: toBase64(d), match: hashBytes(d) };
  return c;
}
function toneFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const named = () => { if (c.name) NAME.set(d, [...String(c.name)].map((ch) => (NAME.chars.includes(ch) ? ch : ' ')).join('').slice(0, 16)); };
  if (c.extra?.family === T.FAMILY && c.extra.tone) {
    const t = fromBase64(c.extra.tone);
    if (t.length >= SIZE) { d.set(t.subarray(0, SIZE)); const r = emptyReport(); r.mapped.push('the whole tone (same family)'); if (c.name && c.name !== toneName(d)) named(); return { data: d, report: r }; }
  }
  const r = T.toneFromCommon(c, d.slice(0, T.TONE_SIZE));
  d.set(r.data);
  for (const i of T.CZ1_BYTES) d[i] &= 15;
  named();
  const dep = c.velocity?.on === false ? {} : c.velocity?.depths || {};
  const to = (re) => Object.entries(dep).filter(([k]) => re.test(k)).reduce((m, [, x]) => Math.max(m, Math.abs(Number(x) || 0)), 0);
  const [a, w] = [to(/amp|level|volume/i), to(/cutoff|filter/i)].map((x) => Math.round(15 * Math.min(1, x)));
  for (const n of [1, 2]) { if (a) BY_KEY.get(`velAmp${n}`).set(d, a); if (w) BY_KEY.get(`velWave${n}`).set(d, w); }
  if (a || w) r.report.mapped.push('velocity');
  return { data: d, report: r.report };
}

// ------------------------------------------------------------------ operation memory
// 20 bytes: mode, portamento time and sweep, glide time and note, wheel depth, bend range, aftertouch depth and range,
// then by mode (tables 0x6A24):
//   Normal   9 switches, 10 = 1, 11 tone, 12 = 0F (never changed by the OS)
//   Mix      9 switches (bit 0 / 1: chorus off for tone 1 / 2), 10 = 2, 11-12 tones, 13-14 levels, 15-16 detune of tone 2
//   Split    9 and 11 switches of the lower and upper part, 10 = 12 = 4, 13 split point, 14-15 tones, 16-17 levels, 18-19 octave
// Switches: bit 0 chorus off, 2 solo (byte 9; the unit also sets bit 4 of byte 10), 3 sustain pedal off (split),
// 4 modulation, 5 portamento, 6 glide.
// A tone is 40-7F internal, 00-3F cartridge. Bytes a mode does not use hold leftovers.
const OP = { mode: 0, portTime: 1, sweep: 2, glideTime: 3, glideNote: 4, wheel: 5, bend: 6, touch: 7, ampTouch: 8, split: 13, detFine: 15, detNote: 16 };
const AT = [{ sw: [9], tone: [11], level: [] }, { sw: [9, 9], tone: [11, 12], level: [13, 14] }, { sw: [9, 11], tone: [14, 15], level: [16, 17], oct: [18, 19] }];
const modeOf = (d) => (d[0] < 3 ? d[0] : 0);
const partsOf = (d) => (modeOf(d) ? 2 : 1);
const atOf = (d, p) => { const a = AT[modeOf(d)]; return { sw: a.sw[p] ?? 9, tone: a.tone[p], level: a.level[p], oct: a.oct?.[p] }; };
export function initOp(mode = 0) {
  const d = new Uint8Array(OP_SIZE);
  d.set([mode, 30, 0, 30, 0x82, 50, 3, 50, 0]);
  if (mode === 0) d.set([0, 1, 0x40, 0x0f], 9);
  if (mode === 1) d.set([0, 2, 0x40, 0x41, 15, 15, 0, 0], 9);
  if (mode === 2) d.set([0, 4, 0, 4, 30, 0x40, 0x41, 15, 15, 0, 0], 9);
  return d;
}
/** Another mode: the tones, levels and common settings stay, the rest starts plain. */
function setMode(d, mode) {
  if (mode === modeOf(d)) return;
  const parts = [0, 1].map((p) => { const a = atOf(d, p); return { tone: a.tone ? d[a.tone] : null, level: a.level ? d[a.level] : null, chorusOff: chorusOf(d, p) === 0 }; });
  const [solo, mod] = [soloOf(d), d[9] & 0x10];
  const next = initOp(mode);
  next.set(d.subarray(1, 9), 1);
  d.set(next);
  setSolo(d, solo); setMod(d, mod);
  parts.slice(0, partsOf(d)).forEach((x, p) => { const a = atOf(d, p); if (x.tone != null) d[a.tone] = x.tone; if (x.level != null && a.level) d[a.level] = x.level; if (x.chorusOff) setChorus(d, p, 0); });
}
const chorusBit = (d, p) => (modeOf(d) === 1 ? 1 << p : 1);
const chorusOf = (d, p) => (d[atOf(d, p).sw] & chorusBit(d, p) ? 0 : 1);
function setChorus(d, p, on) { const o = atOf(d, p).sw; d[o] = on ? d[o] & ~chorusBit(d, p) : d[o] | chorusBit(d, p); }
const soloOf = (d) => (d[9] & 4 ? 1 : 0);
function setSolo(d, on) { d[9] = (d[9] & ~4) | (on ? 4 : 0); d[10] = (d[10] & ~0x10) | (on ? 0x10 : 0); }
function setMod(d, on) { for (const o of new Set(AT[modeOf(d)].sw)) d[o] = on ? d[o] | 0x10 : d[o] & ~0x10; }
const signed = (b) => (b & 0x80 ? -(b & 0x7f) : b);
const unsigned = (v) => (v < 0 ? 0x80 | -v : v);
const toneChoice = programList({ object: 'tone', values: [...Array.from({ length: COUNT }, (_, i) => 0x40 + i), ...Array.from({ length: COUNT }, (_, i) => i)], label: (v) => `${v < 0x40 ? 'Cartridge ' : ''}${placeLabel(v & 63)}`, slot: (v) => (v >= 0x40 ? [0, v & 63] : [0x40, v]) });
const num = (key, label, min, max, extra = {}) => ({ key, label, section: 'common', offset: OP[key], size: 1, min, max, ...extra });
const PEDAL = [[3, 'Both tones'], [2, 'Lower tone'], [1, 'Upper tone']];
const pedalOf = (d) => (d[9] & 8 ? 0 : 2) | (d[11] & 8 ? 0 : 1);
const PORT = [[0, 'Off'], [1, 'Portamento'], [2, 'Glide']];
const onOff = [[0, 'Off'], [1, 'On']];
const SPLIT_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const keyName = (n) => `${SPLIT_KEYS[n % 12]}${Math.floor(n / 12) - 1}`;
/** A parameter of part p, at a place that depends on the mode. */
const partParam = (p, name, place, { get = (d, o) => d[o], set = (d, o, v) => { d[o] = v; }, hidden = null, ...extra }) => ({
  key: `${name}${p + 1}`, section: `p${p + 1}`, group: `Part ${p + 1}`, offset: 0, size: 1, part: p, kind: name, ...extra,
  get: (d) => { const o = atOf(d, p)[place]; return o ? get(d, o) : extra.fallback ?? 0; },
  set: (d, v) => { const o = atOf(d, p)[place]; if (o) set(d, o, v); },
  dynamic: (d, ctx) => ({ ...(extra.dynamic?.(d, ctx) || {}), hidden: p >= partsOf(d) || !atOf(d, p)[place] || !!hidden?.(modeOf(d), p) }),
});
export const OP_PARAMS = [
  { key: 'mode', label: 'Mode', section: 'common', group: 'Mode', offset: 0, size: 1, options: [[0, 'Normal'], [1, 'Tone Mix'], [2, 'Key Split']], relayout: true, get: modeOf, set: setMode, help: 'Normal: one tone. Tone Mix: two tones together. Key Split: a tone on each side of a key.' },
  { key: 'solo', label: 'Solo', section: 'common', group: 'Mode', offset: 9, size: 1, options: onOff, control: 'switch', get: soloOf, set: setSolo, help: 'One note at a time, as the SOLO button.' },
  num('split', 'Split point', 1, 60, { group: 'Mode', format: (v) => `${v} (${keyName(v + 36)})`, get: (d) => (modeOf(d) === 2 ? d[OP.split] : 30), dynamic: (d) => ({ hidden: modeOf(d) !== 2 }), help: 'As the unit numbers the keys, from the second lowest up.' }),
  ...[
    { key: 'detSign', label: 'Direction', options: [[0, '+'], [1, '-']], get: (d) => d[16] >> 7, set: (d, v) => { d[16] = (d[16] & 0x7f) | (v << 7); } },
    { key: 'detOct', label: 'Octave', options: [0, 1, 2, 3].map((v) => [v, String(v)]), get: (d) => Math.min(3, Math.floor((d[16] & 0x7f) / 12)), set: (d, v) => { d[16] = (d[16] & 0x80) | (12 * v + ((d[16] & 0x7f) % 12)); } },
    { key: 'detNote', label: 'Note', options: Array.from({ length: 12 }, (_, i) => [i, String(i).padStart(2, '0')]), get: (d) => (d[16] & 0x7f) % 12, set: (d, v) => { d[16] = (d[16] & 0x80) | (12 * Math.floor((d[16] & 0x7f) / 12) + v); }, help: 'Semitones.' },
    { key: 'detFine', label: 'Fine', min: 0, max: 60, get: (d) => T.fineOf(d[15]), set: (d, v) => { d[15] = T.fineByte(v); }, help: 'Sixtieths of a semitone.' },
  ].map((p) => ({ section: 'common', group: 'Tone 2 pitch', offset: 0, size: 1, sendKey: 'det', ...p, dynamic: (d) => ({ hidden: modeOf(d) !== 1 }) })),
  num('portTime', 'Portamento Time', 0, 99, { group: 'Portamento and glide' }),
  { key: 'sweep', label: 'Portamento Sweep', section: 'common', group: 'Portamento and glide', offset: OP.sweep, size: 1, options: [[0, '0'], [1, '1']], help: 'SWEEP on the unit\'s PORTAMENTO page.' },
  { key: 'glideNote', label: 'Glide Note', section: 'common', group: 'Portamento and glide', offset: OP.glideNote, size: 1, min: -12, max: 12, get: (d) => signed(d[4]), set: (d, v) => { d[4] = unsigned(v); }, help: 'Semitones: each note starts this far away and slides to its pitch.' },
  num('glideTime', 'Glide Time', 0, 99, { group: 'Portamento and glide' }),
  num('bend', 'Bend Range', 0, 12, { group: 'Wheels and aftertouch', help: 'Semitones.' }),
  num('wheel', 'Mod Wheel Depth', 0, 99, { group: 'Wheels and aftertouch' }),
  num('touch', 'Aftertouch to modulation', 0, 99, { group: 'Wheels and aftertouch', help: 'MOD.AFTER TOUCH.' }),
  num('ampTouch', 'Aftertouch to amp', 0, 15, { group: 'Wheels and aftertouch', help: 'AMP.AFTER TOUCH.' }),
  { key: 'mod', label: 'Modulation', section: 'common', group: 'Wheels and aftertouch', offset: 9, size: 1, options: onOff, control: 'switch', get: (d) => (d[9] & 0x10 ? 1 : 0), help: 'The MODULATION ON/OFF button: vibrato as each tone sets it.',
    set: setMod },
  { key: 'pedal', label: 'Sustain pedal', section: 'common', group: 'Wheels and aftertouch', offset: 9, size: 1, get: (d) => (modeOf(d) === 2 ? pedalOf(d) : 3), set: (d, v) => { if (modeOf(d) !== 2) return; d[9] = v & 2 ? d[9] & ~8 : d[9] | 8; d[11] = v & 1 ? d[11] & ~8 : d[11] | 8; },
    options: PEDAL, dynamic: (d) => ({ hidden: modeOf(d) !== 2, options: pedalOf(d) ? PEDAL : [...PEDAL, [0, 'Neither (from a file)']] }), help: 'The tones the pedal holds.' },
  ...[0, 1].flatMap((p) => [
    partParam(p, 'tone', 'tone', { label: 'Tone', options: toneChoice.options, get: (d, o) => d[o] & 0x7f, dynamic: toneChoice.dynamic }),
    partParam(p, 'level', 'level', { label: 'Level', min: 1, max: 15, fallback: 15 }),
    partParam(p, 'chorus', 'sw', { label: 'Chorus', options: onOff, control: 'switch', get: (d) => chorusOf(d, p), set: (d, o, v) => setChorus(d, p, v) }),
    partParam(p, 'slide', 'sw', { label: 'Portamento / Glide', options: PORT, hidden: (m, q) => m === 1 && q === 1, get: (d, o) => (d[o] & 0x20 ? 1 : d[o] & 0x40 ? 2 : 0), set: (d, o, v) => { d[o] = (d[o] & 0x9f) | [0, 0x20, 0x40][v]; } }),
    partParam(p, 'oct', 'oct', { label: 'Octave shift', options: p ? [[-2, '-2'], [-1, '-1'], [0, '0']] : [[0, '0'], [1, '+1'], [2, '+2']], help: 'The lower tone goes up only, the upper one down only.', get: (d, o) => signed(d[o]), set: (d, o, v) => { d[o] = unsigned(v); } }),
  ]),
];
const refLabel = (v) => `${v & 0x40 ? 'I' : 'C'}.${placeLabel(v & 63)}`;
/** What the unit shows for an operation memory, with its mode: "Mix I.A-1 + I.A-6". */
export function opName(d) { const a = AT[modeOf(d)].tone.map((o) => refLabel(d[o])); return [a[0], `Mix ${a.join(' + ')}`, `Split ${a.join(' / ')}`][modeOf(d)]; }

/** Puts the panel on part p (the lower or upper tone), whatever page the unit shows. */
function pickPart(d, p, ch) {
  const m = modeOf(d);
  if (m === 1) return [detune(d, ch), setting(ch, 0x4f, 0), setting(ch, 0x4e, p)];
  if (m === 2) return [pedals(d, ch), setting(ch, 0x4e, p)];
  return [];
}
const detune = (d, ch) => setting(ch, 0x52, d[15] >> 2, (d[16] & 0x80 ? 0x40 : 0) | (Math.min(3, Math.floor((d[16] & 0x7f) / 12)) << 4) | ((d[16] & 0x7f) % 12));
// the unit refuses to turn the pedal off for both, here and on its panel
/** Choosing a part or its tone turns the pedal back on for it: the choice goes out once more. */
const pedalsAgain = (d, ch) => (modeOf(d) === 2 && pedalOf(d) !== 3 ? [pedals(d, ch)] : []);
const pedals = (d, ch) => setting(ch, 0x54, pedalOf(d) || 3);
const octaves = (d, ch) => { const three = (b) => (b & 3) | (b & 0x80 ? 4 : 0); return setting(ch, 0x55, three(d[19]) | (three(d[18]) << 3)); };
const toneMsgs = (v, ch) => [setting(ch, 0x4c, v & 0x40 ? 0 : 0x40), pc(ch, v & 63)];
const slideMsgs = (sw, ch) => [cc(ch, 65, 0), setting(ch, 0x47, ch), ...(sw & 0x20 ? [cc(ch, 65, 127)] : sw & 0x40 ? [setting(ch, 0x47, 0x40 | ch)] : [])];
const partMsgs = {
  tone: (d, p, ch) => toneMsgs(d[atOf(d, p).tone], ch),
  level: (d, p, ch) => [setting(ch, 0x46, d[atOf(d, p).level], ch)],
  chorus: (d, p, ch) => [setting(ch, 0x56, chorusOf(d, p) ? 0x40 : 0)],
  slide: (d, p, ch) => slideMsgs(d[atOf(d, p).sw], ch),
};
const commonMsgs = {
  mod: (d, ch) => setting(ch, 0x49, d[9] & 0x10 ? 0x40 : 0), pedal: (d, ch) => pedals(d, ch),
  solo: (d, ch) => (soloOf(d) ? cc(ch, 126, 1) : cc(ch, 127, 0)),
  portTime: (d, ch) => cc(ch, 5, d[1]), sweep: (d, ch) => setting(ch, 0x48, d[2] ? 0x40 : 0), glideTime: (d, ch) => setting(ch, 0x44, d[3]),
  glideNote: (d, ch) => setting(ch, 0x43, d[4] & 0x80 ? 0x40 | (d[4] & 15) : d[4]), wheel: (d, ch) => setting(ch, 0x45, d[5]), bend: (d, ch) => setting(ch, 0x40, d[6]),
  touch: (d, ch) => setting(ch, 0x4a, d[7]), ampTouch: (d, ch) => setting(ch, 0x4b, d[8] << 3), split: (d, ch) => setting(ch, 0x53, d[13] + 36),
};
/** The whole operation set on the unit without touching its memories: out of the other modes, then every setting. */
export function opMessages(d, ch) {
  const m = modeOf(d);
  const out = [setting(ch, 0x50, 0), setting(ch, 0x4d, 0)];
  if (m) out.push(setting(ch, 0x4d, m << 5));
  for (const k of ['solo', 'mod', 'portTime', 'sweep', 'glideTime', 'glideNote', 'wheel', 'bend', 'touch', 'ampTouch']) out.push(commonMsgs[k](d, ch));
  if (m === 2) out.push(commonMsgs.split(d, ch), octaves(d, ch));
  for (let p = partsOf(d) - 1; p >= 0; p--) {
    out.push(...pickPart(d, p, ch), ...partMsgs.tone(d, p, ch), ...(m ? partMsgs.level(d, p, ch) : []), ...partMsgs.chorus(d, p, ch));
    if (m !== 1 || p === 0) out.push(...partMsgs.slide(d, p, ch));
  }
  return [...out, ...pedalsAgain(d, ch)];
}
export function opMessage(p, d, ctx) {
  const ch = chOf(ctx);
  if (p.key === 'mode') return opMessages(d, ch);
  if (p.sendKey === 'det') return detune(d, ch);
  if (p.kind === 'oct') return octaves(d, ch);
  if (p.kind) return [...pickPart(d, p.part, ch), ...partMsgs[p.kind](d, p.part, ch), ...pedalsAgain(d, ch)];
  return commonMsgs[p.key]?.(d, ch) ?? null;
}

/** The operation settings the unit has now, as far as the editor knows; null once a tone, a memory or a mode was chosen. */
let onUnit = null;
const forget = (x) => { onUnit = null; return x; };
/** A change on the Operation page: one message while the unit has the rest, else all of it (a memory opened with Edit). */
function opEdit(p, v, d, ctx) {
  const was = onUnit;
  if (was && p.key !== 'mode') { if (p.set) p.set(was, v); else was[p.offset] = v; }
  onUnit = d.slice(0, OP_SIZE);
  return was && was.every((x, i) => x === d[i]) ? opMessage(p, d, ctx) : opMessages(d, chOf(ctx));
}

const OP_FAMILY = 'casio-cz1-op';
const TIMES = (v) => v / 99;
function opToCommon(d) {
  const m = modeOf(d);
  const parts = Array.from({ length: partsOf(d) }, (_, p) => { const a = atOf(d, p); return { on: true, program: d[a.tone] & 63, bank: d[a.tone] & 0x40 ? 'internal' : 'cartridge', level: a.level ? d[a.level] / 15 : 1, ...(m === 2 ? { transpose: 12 * signed(d[a.oct]) } : {}) }; });
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: ['single', 'dual', 'split'][m], ...(m === 2 ? { splitPoint: d[OP.split] + 36 } : {}), parts,
    voice: { mode: soloOf(d) ? 'mono' : 'poly', portamento: { on: !!(d[9] & 0x20), time: TIMES(d[1]) }, bendUp: d[6], bendDown: d[6] },
    extra: { family: OP_FAMILY, model: OP_FAMILY, op: toBase64(d), match: hashBytes(d) },
  };
}
function opFromCommon(c) {
  const r = emptyReport();
  if (c.extra?.family === OP_FAMILY && c.extra.op) { const d = new Uint8Array(OP_SIZE); d.set(fromBase64(c.extra.op).subarray(0, OP_SIZE)); r.mapped.push('the whole operation memory (same model)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false);
  const mode = /split/.test(c.keyMode || '') ? 2 : /dual|layer/.test(c.keyMode || '') || parts.length > 1 ? 1 : 0;
  const d = initOp(mode);
  r.mapped.push(['one tone', 'two tones together (Tone Mix)', 'a split (Key Split)'][mode]);
  const at = c.splitPoint ?? c.split;
  if (mode === 2 && Number.isFinite(at)) { d[OP.split] = Math.max(1, Math.min(60, at - 36)); r.mapped.push('split point'); }
  parts.slice(0, partsOf(d)).forEach((p, i) => {
    const a = atOf(d, i);
    if (a.level && Number.isFinite(p.level)) d[a.level] = Math.max(1, Math.min(15, Math.round(15 * p.level)));
    if (a.oct && Number.isFinite(p.transpose)) d[a.oct] = unsigned(Math.max(i ? -2 : 0, Math.min(i ? 0 : 2, Math.round(p.transpose / 12))));
  });
  if (/mono|legato/.test(c.voice?.mode || '')) { setSolo(d, 1); r.mapped.push('solo'); }
  const port = c.voice?.portamento;
  if (port) { d[1] = Math.round(99 * Math.max(0, Math.min(1, port.time ?? 0.3))); if (port.on) { d[9] |= 0x20; if (mode === 2) d[11] |= 0x20; } r.mapped.push('portamento'); }
  if (Number.isFinite(c.voice?.bendUp)) d[6] = Math.max(0, Math.min(12, c.voice.bendUp));
  if (parts.length > partsOf(d)) r.dropped.push(`parts 3-${parts.length} (two tones)`);
  if (parts.length) r.approximated.push('part tones: choose them (program numbers differ between instruments)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ play settings and the 16-channel mode
// The unit reports none of this, so the page is the editor's own copy. Eight voices are shared out between the channels.
export const PLAY_SIZE = 4 + 16 * 4;
const partAt = (i, k) => 4 + 4 * i + k; // k: 0 tone, 1 voices, 2 level, 3 slide
export function initPlay() { const d = new Uint8Array(PLAY_SIZE); d.set([0, 5, 1]); for (let i = 0; i < 16; i++) d.set([0x40 + i, i < 8 ? 1 : 0, 15, 0], partAt(i, 0)); return d; }
const TRANSPOSE = ['G', 'Ab', 'A', 'Bb', 'B', 'C', 'C#', 'D', 'Eb', 'E', 'F', 'F#'];
const usedBy = (d, but) => { let n = 0; for (let i = 0; i < 16; i++) if (i !== but) n += d[partAt(i, 1)]; return n; };
const internal = programList({ object: 'tone', values: Array.from({ length: COUNT }, (_, i) => 0x40 + i), label: (v) => placeLabel(v & 63), slot: (v) => [0, v & 63] });
export const PLAY_PARAMS = [
  { key: 'multi', label: 'Multi channel', section: 'common', group: 'Mode', offset: 0, size: 1, options: onOff, control: 'switch', help: 'Each MIDI channel plays its own tone. Off: the unit goes back to one tone, a mix or a split.' },
  { key: 'key', label: 'Key Transpose', section: 'common', group: 'Keyboard', offset: 1, size: 1, options: TRANSPOSE.map((n, i) => [i, i === 5 ? 'C (0)' : `${n} (${i > 5 ? '+' : ''}${i - 5})`]) },
  { key: 'local', label: 'Local control', section: 'common', group: 'Keyboard', offset: 2, size: 1, options: onOff, control: 'switch', help: 'CC 122. Off: the keyboard plays MIDI only.' },
  ...Array.from({ length: 16 }, (_, i) => [
    { key: `tone${i}`, label: 'Tone', ...internal, k: 0 },
    { key: `voices${i}`, label: 'Voices', min: 0, max: 8, k: 1, dynamic: (d) => ({ max: Math.max(d[partAt(i, 1)], 8 - usedBy(d, i)) }), help: 'POLY: the notes this channel can play at once. All channels together have 8.' },
    { key: `level${i}`, label: 'Level', min: 1, max: 15, k: 2 },
    { key: `slide${i}`, label: 'Portamento / Glide', options: PORT, k: 3 },
    { key: `ch${i}`, label: 'Channel', options: [[i, String(i + 1)]], readOnly: true, get: () => i, set: () => {}, k: 0, help: 'Each row is a MIDI channel of its own.' },
  ].map((p) => ({ section: `c${i + 1}`, group: `Channel ${i + 1}`, offset: partAt(i, p.k), size: 1, part: i, ...p }))).flat(),
];
export const transposeByte = (v) => (v >= 5 ? v - 5 : 0x40 + (5 - v));
const voices = (i, v) => setting(i, 0x51, v);
const channelMsgs = (d, i) => [pc(i, d[partAt(i, 0)] & 63), setting(0, 0x46, d[partAt(i, 2)], i)];
const slideOf = (d, i) => { const v = d[partAt(i, 3)]; return [cc(i, 65, 0), setting(0, 0x47, i), ...(v === 1 ? [cc(i, 65, 127)] : v === 2 ? [setting(0, 0x47, 0x40 | i)] : [])]; };
const lessThenMore = (d) => [...Array.from({ length: 16 }, (_, i) => voices(i, 0)), ...Array.from({ length: 16 }, (_, i) => i).filter((i) => d[partAt(i, 1)]).map((i) => voices(i, d[partAt(i, 1)]))];
export function multiMessages(d, ch) {
  forget();
  if (!d[0]) return [setting(ch, 0x50, 0)];
  return [setting(ch, 0x50, 0x40), ...lessThenMore(d), ...Array.from({ length: 16 }, (_, i) => [...channelMsgs(d, i), ...slideOf(d, i)]).flat()];
}
export function playMessage(p, d, ctx) {
  const ch = chOf(ctx);
  const i = p.part;
  if (p.key === 'multi') return multiMessages(d, ch);
  if (p.key === 'key') return setting(ch, 0x41, transposeByte(d[1]));
  if (p.key === 'local') return cc(ch, 122, d[2] ? 127 : 0);
  if (i == null || !d[0]) return null;
  if (p.k === 0) return pc(i, d[partAt(i, 0)] & 63);
  if (p.k === 1) return voices(i, d[partAt(i, 1)]);
  if (p.k === 2) return setting(ch, 0x46, d[partAt(i, 2)], i);
  return slideOf(d, i);
}
const allPlay = (d, ctx) => [playMessage({ key: 'key' }, d, ctx), playMessage({ key: 'local' }, d, ctx), ...multiMessages(d, chOf(ctx))];

const PLAY_FAMILY = 'casio-cz1-play';
const playToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
  parts: Array.from({ length: 16 }, (_, i) => ({ on: d[partAt(i, 1)] > 0, channel: i, program: d[partAt(i, 0)] & 63, level: d[partAt(i, 2)] / 15, voices: d[partAt(i, 1)] })),
  extra: { family: PLAY_FAMILY, model: PLAY_FAMILY, play: toBase64(d), match: hashBytes(d) },
});
function playFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === PLAY_FAMILY && c.extra.play) { d.set(fromBase64(c.extra.play).subarray(0, PLAY_SIZE)); r.mapped.push('the channels and settings (same model)'); return { data: d, report: r }; }
  const parts = (c.parts || []).filter((p) => p && p.on !== false).slice(0, 16);
  d[0] = 1;
  for (let i = 0; i < 16; i++) d[partAt(i, 1)] = 0;
  const share = parts.length ? Math.max(1, Math.floor(8 / parts.length)) : 0;
  const taken = new Set();
  parts.forEach((p, n) => {
    const want = Number.isFinite(p.channel) ? p.channel & 15 : n;
    const i = taken.has(want) ? Array.from({ length: 16 }, (_, x) => x).find((x) => !taken.has(x)) : want;
    taken.add(i);
    d[partAt(i, 1)] = Math.min(share, 8 - usedBy(d, i));
    if (Number.isFinite(p.level)) d[partAt(i, 2)] = Math.max(1, Math.min(15, Math.round(15 * p.level)));
  });
  r.mapped.push('a channel for each part');
  if (parts.length > 8) r.dropped.push('voices for more than 8 parts (8 voices in all)');
  if (parts.length) r.approximated.push('part tones: choose them (program numbers differ between instruments)', `${share} voice${share > 1 ? 's' : ''} for each part`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ following the panel
/** The unit sends the tone whenever one is chosen or edited on the panel, and an operation memory when one is chosen. */
function follow(api) {
  const g = api.g;
  if (g.cz1Follow) return;
  g.cz1Follow = (_m, raw) => {
    if (isToneStore(raw) && raw[6] === EDIT) { forget(); g.setObjectData('tone', decode(raw).data); }
    else if (isOpStore(raw)) { forget(); g.setObjectData('op', decode(raw).data); }
  };
  g.client.on('unsolicited', g.cz1Follow);
}

// ------------------------------------------------------------------ demo mode
/** The unit's side of the messages, as the OS answers them. `state.protect`: the PROTECT switch, `state.data`: TONE DATA. */
export function simulate() {
  const st = { ch: 0, protect: false, data: true, multi: false, mode: 0, prog: 0, tones: [], ops: [], settings: new Map() };
  const names = ['BRASS', 'STRINGS', 'PIANO', 'ORGAN', 'FLUTE', 'BASS', 'BELL', 'LEAD'];
  for (let i = 0; i < COUNT; i++) {
    const d = initTone(); const set = (k, v) => BY_KEY.get(k).set(d, v);
    set('wave1a', 1 + (i % 8)); set('dcw1R2', 30 + ((i * 7) % 60)); set('dca1R1', 99 - ((i * 5) % 50)); set('line', i % 4); set('detFine', (i * 3) % 20); set('velAmp1', i % 6); set('velWave1', i % 5);
    NAME.set(d, `${names[i >> 3]} ${(i & 7) + 1}`); st.tones.push(d);
    const o = initOp((i >> 3) % 3); o[AT[o[0]].tone[0]] = 0x40 + i; st.ops.push(o);
  }
  st.edit = st.tones[0].slice(); st.op = null;
  return {
    state: st,
    handle(b) {
      if (!b.length) return null;
      if ((b[0] & 0xf0) === 0xc0) { if ((b[0] & 15) === st.ch && b[1] < COUNT) { const i = b[1]; if (st.op != null) st.op = i; else { st.prog = i; st.edit = st.tones[i].slice(); } } return null; }
      if (!isCz(b) || b.length < 8) return null;
      const c = b[5];
      if (c === 0x46 || c === 0x47 || c === 0x51) { st.settings.set(`${c}:${c === 0x51 ? b[4] & 15 : c === 0x46 ? b[7] : b[6] & 15}`, b[6]); return null; }
      if ((b[4] & 15) !== st.ch) return null;
      const reply = (d) => [[...head(st.ch), 0x30, ...nibblesOf(d), 0xf7]];
      const ack = [[...head(st.ch), 0x30, 0xf7]];
      if (c >= 0x10 && c <= 0x12 && b.length === 10) {
        if (!st.data || st.multi || (b[6] >= COUNT && (b[6] !== EDIT || c === 0x12))) return null;
        if (c === 0x12) return reply(st.ops[b[6]]);
        const d = b[6] === EDIT ? st.edit : st.tones[b[6]];
        return reply(c === 0x11 ? withFollow(d, DCW_FOLLOW_CZ1) : T.plainTone(d));
      }
      if (c >= 0x20 && c <= 0x22) {
        if (!st.data || st.protect) return null;
        if (st.multi) return isOpStore(b) && b[6] < COUNT ? null : (isPlain(b) || isToneStore(b)) && (b[6] < COUNT || b[6] === EDIT) ? ack : null;
        if (isOpStore(b) && b[6] < COUNT) { st.ops[b[6]] = decode(b).data; st.op = b[6]; return ack; }
        const plain = isPlain(b);
        if ((!plain && !isToneStore(b)) || (b[6] >= COUNT && b[6] !== EDIT)) return null;
        const d = b[6] === EDIT ? st.edit.slice() : st.tones[b[6]].slice();
        d.set(decode(b).data);
        st.edit = d.slice();
        if (b[6] !== EDIT) { st.tones[b[6]] = d; st.prog = b[6]; st.op = null; }
        return ack;
      }
      if (c === 0x4d) { const m = b[6] >> 5; st.op = m === 3 ? st.op ?? 0 : null; if (m < 3) st.mode = m; }
      if (c === 0x50) st.multi = !!(b[6] & 0x40);
      if (c >= 0x40) st.settings.set(String(c), b[6]);
      return null;
    },
  };
}

// ------------------------------------------------------------------ the editor
/** One tone on the panel in Normal mode: v 40-7F internal, 00-3F cartridge. */
const selectTone = (v, ch) => forget([setting(ch, 0x50, 0), setting(ch, 0x4d, 0), ...toneMsgs(v, ch)]);
const readTone = (api, pp) => api.request(requestTone(chOf(api.ctx), pp), isToneReply, (raw) => decode(raw).data);
const range64 = Array.from({ length: COUNT }, (_, i) => i);

/** A bank's first request takes the unit out of Multi channel mode, where it would not answer. */
const ifFirst = (i, ctx, m) => (i ? m : [leaveMulti(chOf(ctx)), m]);

export default {
  simulate,
  coverage: 'Edits every setting of a tone as you play, with its name, velocity and level. Reads and stores the 64 tones and the 64 operation memories. Sets up mixes, splits and the 16-channel mode. Follows the panel. Checked with its own OS in an emulator, not on hardware.',
  sysex: { manufacturer: [0x44], deviceIdDefault: 0 },
  minGap: 20, // at 5 ms it can lose a tone chosen right after a part
  gapAfter: (b) => ((b[0] & 0xf0) === 0xc0 ? 60 : b[0] !== 0xf0 || b[1] !== 0x44 ? 0 : b[5] === 0x22 ? 150 : b[5] === 0x20 || b[5] === 0x21 ? (b[6] === EDIT ? 40 : 100) : PAGE_SETTINGS.has(b[5]) ? 60 : 0),
  deviceIds: ['casio-cz1'],
  unitSetup: [
    { name: 'PROTECT', value: 'Off', where: 'PROTECT switch on the back', need: 'sending and storing tones.', required: true, more: 'With it on the unit ignores every tone and operation memory sent to it, edits too, without a message.' },
    { name: 'MIDI ON/OFF', value: 'On (its light is lit)', where: 'MIDI ON/OFF button', need: 'everything this editor does.', required: true },
    { name: 'TONE DATA', value: 'ENA', where: 'MIDI button, PAGE {up} UP, then VALUE', need: 'reading and sending tones.', required: true, more: 'The SYSTEM EXCLUSIVE page. On DIS, as after a reset, the unit neither answers nor takes tones.' },
    { name: 'CH', value: 'The channel selected here', where: 'MIDI button, CURSOR to CH, then VALUE', need: 'everything this editor does.', required: true },
    { name: 'POLY / MULTI', value: 'POLY', where: 'MIDI button, then VALUE', need: 'reading tones and sending tone edits.', required: true, more: 'On MULTI the unit answers no request. Storing and complete dumps set POLY by themselves.' },
    { name: 'PRG', value: 'ENA', where: 'MIDI button, CURSOR to PRG, then VALUE', need: 'selecting tones from here.' },
  ],
  recognise: (raw) => isTone(raw) || isOp(raw),
  isOwn: (raw) => isCz(raw) && ((raw[5] >= 0x10 && raw[5] <= 0x12) || (raw[5] >= 0x20 && raw[5] <= 0x22) || raw[5] === 0x30 || (raw[5] >= 0x40 && raw[5] <= 0x59)),
  isRequest: (raw) => isCz(raw) && raw[5] >= 0x10 && raw[5] <= 0x12,
  describe: (raw) => {
    if (!isCz(raw)) return null;
    const ch = ` (channel ${(raw[4] & 15) + 1})`;
    if (isTone(raw) || isPlain(raw)) { const { pp, data } = decode(raw); const nm = data.length === SIZE ? ` ${toneName(data)}` : ''; return raw[5] === 0x30 ? `CZ-1 tone${nm}, the unit's answer${ch}` : `CZ-1 ${toneLabel(pp)}${nm}${ch}`; }
    if (isOp(raw)) { const { pp, data } = decode(raw); return `CZ-1 operation memory${pp == null ? '' : ` ${placeLabel(pp & 63)}`}: ${opName(data)}${ch}`; }
    if (raw[5] === 0x10 || raw[5] === 0x11) return `CZ-1 request: ${toneLabel(raw[6])}${ch}`;
    if (raw[5] === 0x12) return `CZ-1 request: operation memory ${placeLabel(raw[6] & 63)}${ch}`;
    if (isAck(raw)) return `CZ-1 acknowledge${ch}`;
    const v = raw[6];
    const text = {
      0x40: `bend range ${v}`, 0x41: 'key transpose', 0x43: `glide note ${v & 0x40 ? '-' : '+'}${v & 15}`, 0x44: `glide time ${v}`, 0x45: `mod wheel depth ${v}`, 0x46: `level ${v}, channel ${(raw[7] & 15) + 1}`,
      0x47: `glide ${v & 0x40 ? 'on' : 'off'}, channel ${(v & 15) + 1}`, 0x48: `portamento sweep ${v >> 6}`, 0x49: `modulation ${v & 0x40 ? 'on' : 'off'}`, 0x4a: `aftertouch modulation ${v}`, 0x4b: `aftertouch amp ${v >> 3}`,
      0x4c: v & 0x40 ? 'cartridge' : 'internal tones', 0x4d: `mode ${['Normal', 'Tone Mix', 'Key Split', 'Operation Memory'][v >> 5]}`, 0x4e: `cursor ${v}`, 0x4f: `page ${v}`, 0x50: `multi channel mode ${v & 0x40 ? 'on' : 'off'}`,
      0x51: `voices ${v & 15}`, 0x52: 'tone 2 pitch', 0x53: `split point ${v - 36}`, 0x54: 'sustain pedal of the split parts', 0x55: 'octave shift of the split parts', 0x56: `chorus ${v & 0x40 ? 'on' : 'off'}`,
    }[raw[5]];
    return text ? `CZ-1 ${text}${ch}` : null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isTone(m) || isPlain(m)) { const { pp, data } = toneOf(m); return [{ key: String(i), label: pp == null || pp === EDIT ? 'Tone' : toneLabel(pp), name: toneName(data), object: 'tone', data, msgs: [m] }]; }
    if (isOp(m)) { const { pp, data } = decode(m); return [{ key: String(i), label: pp == null ? 'Operation' : `Operation ${placeLabel(pp & 63)}`, name: opName(data), object: 'op', data, msgs: [m] }]; }
    return [];
  }),
  // an answer does not say what it holds: a complete dump keeps each as the message that stores it
  afterFullDump: async ({ g, results }) => {
    for (const r of results) {
      if (r.step?.pp == null || !r.messages?.length) continue;
      const { data } = decode(r.messages[0]);
      r.messages = [Uint8Array.from((r.step.op ? storeOp : storeTone)(chOf(g?.ctx), r.step.pp, data))];
    }
  },
  // sent back: on the channel in use now; a tone with no place goes to the edit buffer
  rewriteOnSend: (raw, ctx) => {
    forget();
    const ch = chOf(ctx);
    if (isTone(raw) || isPlain(raw)) { const { pp, data } = toneOf(raw); return [leaveMulti(ch), storeTone(ch, pp ?? EDIT, data)]; }
    if (isOpStore(raw)) return [leaveMulti(ch), storeOp(ch, raw[6], decode(raw).data)];
    return null;
  },
  skipOnSend: (raw) => (isOpReply(raw) ? 'operation memories without a place' : null),
  awaitOnSend: (raw) => (isToneStore(raw) || isOpStore(raw) ? { answer: isAck, ok: isAck, timeout: 1500 } : null),
  speedTest: { target: { object: 'tone', whole: true, label: 'Tone (edit buffer)' } },
  connectTasks: [{ label: 'Following the CZ-1', run: follow }],
  objects: [
    {
      key: 'tone', page: 'Tone', icon: '◆', label: 'Tone', size: SIZE, init: initTone, params: TONE_PARAMS, cols: 3,
      sections: T.TONE_SECTIONS, layout: TONE_LAYOUT, groupInfo: TONE_GROUPINFO, name: toneName, autoLoad: true,
      nameField: { ...NAME, help: 'Sixteen characters: letters, digits, space and the signs the CZ-1 display shows', send: (d, ctx) => storeTone(chOf(ctx), EDIT, d) },
      fetch: (api) => readTone(api, EDIT),
      // the unit has no message for one setting: each change sends the tone to the edit buffer
      sendParam: (p, v, data, ctx) => storeTone(chOf(ctx), EDIT, data),
      sendAll: { label: 'Send to edit buffer', build: (data, ctx) => storeTone(chOf(ctx), EDIT, data) },
      toSyx: (data, ctx) => storeTone(chOf(ctx), EDIT, data),
      fromSyx: (msgs) => { for (const m of msgs) if (isTone(m) || isPlain(m)) return toneOf(m).data; return null; },
      generator: { send: 'all', fix: (d) => { for (const L of T.LINES) for (const o of [L.dca, L.dcw, L.dco]) T.fixDirections(d, o); return d; } },
      slots: {
        label: 'Tones', banks: [[0, 'Internal'], [0x40, 'Cartridge']], count: COUNT, slotLabel: (b, i) => placeLabel(i),
        scannable: (b) => b === 0,
        fetch: async (api, b, i) => {
          if (b === 0) return readTone(api, i);
          await api.send(selectTone(i, chOf(api.ctx))); // a cartridge tone is only read once it is chosen
          return readTone(api, EDIT);
        },
        store: (b, i, ctx, data) => forget([leaveMulti(chOf(ctx)), storeTone(chOf(ctx), i, data)]),
        storeQuestion: (b, i) => `Store the tone into ${toneLabel(i)}? This replaces what is there, and the unit then plays it.`,
        recall: (b, i, ctx) => selectTone(b === 0 ? 0x40 | i : i, chOf(ctx)),
        writable: (b) => b === 0,
        note: (b) => (b === 0 ? 'Play selects the tone in Normal mode.' : 'Needs a cartridge in the slot: without one these are the internal tones. The unit does not write cartridges over MIDI.'),
      },
      note: 'Changes are heard at once and lost when another tone is selected: Store keeps them. In Operation Memory and Multi channel mode the unit takes no tone edits: select a tone with Play first.',
      toCommon: toneToCommon, fromCommon: toneFromCommon,
    },
    {
      key: 'op', page: 'Operation', icon: '◫', label: 'Operation memory', size: OP_SIZE, init: () => initOp(0), params: OP_PARAMS, cols: 3, name: opName, namesFrom: ['tone'],
      sections: [{ key: 'common', label: 'Common' }, { key: 'p1', label: 'Part 1' }, { key: 'p2', label: 'Part 2' }],
      layout: ['Mode', 'Tone 2 pitch', 'Portamento and glide', 'Wheels and aftertouch', 'Part 1', 'Part 2'].map((group) => ({ group })),
      groupInfo: { 'Part 1': { note: 'The only tone, the first of a mix, or the lower side of a split.' }, 'Part 2': { note: 'The second tone of a mix, or the upper side of a split.' } },
      sendParam: opEdit,
      actions: [{ label: 'Send all', title: 'Set the unit to everything on this page; its memories stay as they are', run: (api) => { onUnit = api.data.slice(0, OP_SIZE); return api.send(opMessages(api.data, chOf(api.ctx))); } }],
      toSyx: (data, ctx) => storeOp(chOf(ctx), 0, data),
      fromSyx: (msgs) => { for (const m of msgs) if (isOp(m)) return decode(m).data; return null; },
      slots: {
        label: 'Operation memories', banks: [[0, 'Operation']], count: COUNT, slotLabel: (b, i) => placeLabel(i),
        fetch: (api, b, i) => api.request(requestOp(chOf(api.ctx), i), isOpReply, (raw) => decode(raw).data),
        store: (b, i, ctx, data) => forget([leaveMulti(chOf(ctx)), storeOp(chOf(ctx), i, data)]),
        storeQuestion: (b, i) => `Store this operation into memory ${placeLabel(i)}? This replaces what is there, and the unit then plays it.`,
        recall: (b, i, ctx) => { const ch = chOf(ctx); return forget([setting(ch, 0x50, 0), setting(ch, 0x4d, 0x60), pc(ch, i)]); },
        note: () => 'Open one to edit it, then Store. Changes are heard at once, outside the memories.',
      },
      note: 'The unit cannot be asked for its current settings: open an operation memory, or select one on the panel.',
      toCommon: opToCommon, fromCommon: opFromCommon,
    },
    {
      key: 'play', page: 'Play settings', icon: '▦', label: 'Play settings', size: PLAY_SIZE, init: initPlay, params: PLAY_PARAMS, cols: 3, name: () => '', namesFrom: ['tone'],
      sections: [{ key: 'common', label: 'Common' }, ...Array.from({ length: 16 }, (_, i) => ({ key: `c${i + 1}`, label: `Ch ${i + 1}` }))],
      sendParam: (p, v, data, ctx) => playMessage(p, data, ctx),
      // an action, not sendAll: the unit cannot read these back, so Measure speed must not pick this object
      actions: [{ label: 'Send all', title: 'Send every value on this page to the unit', run: (api) => api.send(allPlay(api.data, api.ctx)) }],
      note: 'The unit does not report these: the values are the editor\'s until you change or send them. The channels go out while Multi channel is on.',
      toCommon: playToCommon, fromCommon: playFromCommon,
      multi: {
        page: 'MIDI channels', label: 'Channels', count: 16, section: (i) => `c${i + 1}`, partLabel: (i) => `Channel ${i + 1}`, on: (i, d) => d[partAt(i, 1)] > 0,
        columns: [{ label: 'Tone', params: ['Tone'], role: 'patch' }, { label: 'Voices', params: ['Voices'] }, { label: 'Level', params: ['Level'] }, { label: 'Portamento / Glide', params: ['Portamento / Glide'] }, { label: 'MIDI channel', params: ['Channel'] }],
        mode: { param: 'Multi channel', value: 1, note: 'The channels play their own tones only in Multi channel mode.', button: 'Multi channel on' },
        note: 'The unit has 8 voices: a channel with 0 voices is silent. To give one channel more, take some from another first.',
      },
    },
  ],
  requests: [{ label: 'Tone being edited', bytes: (ctx) => requestTone(chOf(ctx), EDIT) }, { label: 'Operation memory A-1', bytes: (ctx) => requestOp(chOf(ctx), 0) }],
  fullDump: [
    ...range64.map((i) => ({ label: toneLabel(i), pp: i, bytes: (ctx) => ifFirst(i, ctx, requestTone(chOf(ctx), i)), expect: 1, timeout: 3000, retry: 1, seconds: 0.15, accept: isToneReply, entry: 'Internal tones' })),
    ...range64.map((i) => ({ label: `Operation ${placeLabel(i)}`, pp: i, op: true, bytes: (ctx) => ifFirst(i, ctx, requestOp(chOf(ctx), i)), expect: 1, timeout: 2000, retry: 1, seconds: 0.05, accept: isOpReply, entry: 'Operation memories' })),
  ],
};
export const _test = { OP, AT, partAt, allPlay, selectTone, setMode, follow, toneOf, isPlain };
