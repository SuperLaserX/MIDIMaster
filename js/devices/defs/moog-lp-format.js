// Moog Little Phatty: the bytes of a preset, the settings, the performance sets and a tuning scale, and its SysEx.
// Read from its operating systems 3.12 (build 680; Stage, Tribute, Slim) and 3.21 (691 Stage, 690 Slim) run in an emulator
// (tools/moog/lp/check_lp.mjs).
// Every byte and where it comes from: docs/devices/moog-little-phatty.md.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';

export const PSIZE = 0x71;   // a preset
export const GSIZE = 0x39;   // the global settings here: the 52 bytes of OS 3.12 in their order, then the five of EXTRA
export const FSIZE = 0x20;   // the performance sets: 4 x 8 preset numbers
export const TSIZE = 0x29;   // a tuning scale: name 15, root note, 12 words, (checksum, never sent from here)
export const PRESETS = 100;
// OS 3.21 has 53 settings: a new one at 0F, and bits of 0E and 2F moved. The unit copies a settings message as it comes, so
// one in the other OS's layout would shift them all: every message is written for the OS it goes to (settingsFor).
const OLD = 0x34, NEW = 0x35, ADDED = 0x0f;
const EXTRA = { added: 0x34, build: 0x35, count: 0x37, member: 0x38 }; // byte 0F of 3.21, build (2 bytes, 7 bits each), bytes in the message, 0 Tribute 1 Stage 2 Slim
/** Settings of OS 3.21 (53 bytes on the wire). */
export const isNew = (d) => d[EXTRA.count] === NEW;
export const isSlim = (d) => d[EXTRA.member] === 2;
export const buildOf = (d) => d[EXTRA.build] | (d[EXTRA.build + 1] << 7);
const OS_OF = { 680: '3.12', 690: '3.21', 691: '3.21' };
export const versionText = (b) => (b ? `${OS_OF[b] ? `OS ${OS_OF[b]}, ` : ''}build ${b}` : 'not read');
const range = (n) => Array.from({ length: n }, (_, i) => i);
export const two = (v) => String(v).padStart(2, '0');

// ------------------------------------------------------------------ names
export const CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz!#$%&()*?@-';
export const NAME_LEN = 13;
export const presetName = (d) => range(NAME_LEN).map((i) => CHARS[d[1 + i]] ?? ' ').join('').trimEnd();
export function putName(d, text) {
  const o = Uint8Array.from(d);
  const t = String(text ?? '');
  for (let i = 0; i < NAME_LEN; i++) o[1 + i] = Math.max(0, CHARS.indexOf(t[i] ?? ' '));
  return o;
}

// ------------------------------------------------------------------ SysEx
export const TYPE = { all: 1, current: 2, bulk: 3, panel: 4, preset: 5, request: 6, global: 7, sets: 8 };
const HEAD = [0xf0, 0x04, 0x05];
const SUB = { 1: 3, 2: 3, 3: 1, 4: 3, 5: 3, 7: 0, 8: 0 };
const REQ = { all: 0, current: 1, bulk: 2, panel: 3, preset: 4, global: 5, sets: 6 };

/** 16-bit words as three bytes each (4 + 6 + 6 bits); an odd last byte as two. */
export function pack(bytes) {
  const o = [];
  for (let i = 0; i < bytes.length; i += 2) {
    const a = bytes[i];
    if (i + 1 >= bytes.length) { o.push(a >> 4, (a & 15) << 2); break; }
    const b = bytes[i + 1];
    o.push(a >> 4, ((a & 15) << 2) | (b >> 6), b & 0x3f);
  }
  return o;
}
function unpack(raw, from, count) {
  const o = new Uint8Array(count);
  for (let i = 0, at = from; i < count; i += 2, at += 3) {
    o[i] = ((raw[at] << 4) | (raw[at + 1] >> 2)) & 0xff;
    if (i + 1 < count) o[i + 1] = ((raw[at + 1] << 6) | raw[at + 2]) & 0xff;
  }
  return o;
}
/** A data message as the unit's own: header, build number 680 (28 05; the settings' own), zeros, 01, then the data. */
function message(type, n, zeros, bytes, build = [0x28, 0x05], member = type === TYPE.all ? 0 : 1) {
  return [...HEAD, type, SUB[type], n, 0, 0, 0, 0, 0, 0, member, ...build, ...new Array(zeros).fill(0), 1, ...pack(bytes), 0xf7];
}
const counted = (d) => [0, d.length, ...d];
/** The settings as their OS writes them: 52 or 53 bytes. */
const wire = (d) => (isNew(d) ? [...d.slice(0, ADDED), d[EXTRA.added], ...d.slice(ADDED, OLD)] : [...d.slice(0, OLD)]);
const buildBytes = (d) => (buildOf(d) ? [d[EXTRA.build], d[EXTRA.build + 1]] : [0x28, 0x05]);
/** 52 or 53 settings bytes as they are here. */
export function fromBytes(bytes, build, member) {
  const d = new Uint8Array(GSIZE), wide = bytes.length === NEW;
  d.set(wide ? [...bytes.slice(0, ADDED), ...bytes.slice(ADDED + 1)] : bytes);
  d[EXTRA.added] = wide ? bytes[ADDED] : 1;
  d[EXTRA.build] = build & 127; d[EXTRA.build + 1] = build >> 7; d[EXTRA.count] = bytes.length; d[EXTRA.member] = member;
  return d;
}
/** Settings d written for the OS and the model of `unit` (the unit's own settings, or null: d as it is). */
export function settingsFor(d, unit) {
  if (!unit) return d;
  const o = Uint8Array.from(d);
  if (isNew(d) !== isNew(unit)) {
    const lock = local.get(d), source = arpSource.get(d);
    o[EXTRA.count] = unit[EXTRA.count];
    if (isNew(unit)) { o[0x0e] &= 0x8f; o[0x2f] = (o[0x2f] & 0xf8) | 1; o[EXTRA.added] = 1; } else { o[0x0e] = (o[0x0e] & 0x8f) | 0x40; o[0x2f] &= 0xf8; }
    local.set(o, isNew(unit) || lock !== 2 ? lock : 0); arpSource.set(o, source);
  }
  for (const i of [EXTRA.build, EXTRA.build + 1, EXTRA.member]) o[i] = unit[i];
  if (local.get(o) === 2 && isSlim(o)) local.set(o, 0);
  return o;
}
export const M = {
  request: (what, n = 0) => [...HEAD, TYPE.request, REQ[what], n, ...new Array(11).fill(0), 0xf7],
  current: (d) => message(TYPE.current, 1, 6, d),
  panel: (d) => message(TYPE.panel, 1, 6, d),
  preset: (n, d) => message(TYPE.preset, n, 6, d),
  global: (d) => message(TYPE.global, d[EXTRA.member], 7, counted(wire(d)), buildBytes(d), d[EXTRA.member]),
  sets: (d) => message(TYPE.sets, 1, 7, counted(d)),
  all: (list) => message(TYPE.all, 1, 7, list.flatMap((d) => [...d])),
  bulk: (g, f, list) => message(TYPE.bulk, 1, 7, [...counted(wire(g)), ...counted(f), ...list.flatMap((d) => [...d])], buildBytes(g), g[EXTRA.member]),
};
/** Where the data starts: behind the zeros and the 01 that follow the build number. */
function dataAt(raw) {
  let i = 15;
  while (i < raw.length && raw[i] === 0) i++;
  return raw[i] === 1 ? i + 1 : -1;
}
const chars = (n) => (n >> 1) * 3 + (n & 1) * 2;
const NEED = { 1: 101 * PSIZE, 2: PSIZE, 3: OLD + FSIZE + 4 + 101 * PSIZE, 4: PSIZE, 5: PSIZE, 7: OLD + 2, 8: FSIZE + 2 };
const sized = (raw) => (raw[3] === TYPE.global || raw[3] === TYPE.bulk ? unpack(raw, dataAt(raw), 2)[1] : 0);
/** The type of a whole Little Phatty message (TYPE), or null. A request counts; its other messages (firmware, test) do not. */
export function kindOf(raw) {
  if (!raw || raw.length < 16 || HEAD.some((b, i) => raw[i] !== b) || raw[raw.length - 1] !== 0xf7) return null;
  const t = raw[3];
  if (t === TYPE.request) return raw[4] <= 6 && raw.length <= 20 ? t : null;
  if (!NEED[t] || raw[4] !== SUB[t]) return null;
  const at = dataAt(raw), count = at > 0 ? sized(raw) : 0;
  if (count && count !== OLD && count !== NEW) return null;
  return at > 0 && raw.length - 1 - at === chars(NEED[t] + (count === NEW ? 1 : 0)) ? t : null;
}
export const decodePreset = (raw) => unpack(raw, dataAt(raw), PSIZE);
const versionIn = (raw) => raw[13] | (raw[14] << 7);
export const decodeGlobal = (raw) => fromBytes(unpack(raw, dataAt(raw), sized(raw) + 2).slice(2), versionIn(raw), raw[12]);
export const decodeSets = (raw) => unpack(raw, dataAt(raw), FSIZE + 2).slice(2);
/** All presets, or a bulk dump: {global, sets, presets}. The 101st stored preset is the unit's own spare: left out. */
export function decodeMany(raw) {
  const bulk = raw[3] === TYPE.bulk;
  const count = sized(raw), d = unpack(raw, dataAt(raw), NEED[raw[3]] + (count === NEW ? 1 : 0));
  const from = bulk ? count + FSIZE + 4 : 0;
  return {
    global: bulk ? fromBytes(d.slice(2, 2 + count), versionIn(raw), raw[12]) : null, sets: bulk ? d.slice(count + 4, from) : null,
    presets: range(PRESETS).map((i) => d.slice(from + i * PSIZE, from + (i + 1) * PSIZE)),
  };
}

// ------------------------------------------------------------------ tuning scales (MIDI Tuning Standard, 2-byte octave tuning)
export const TUNINGS = 32;
export const TNAME_LEN = 13;
export const tuningName = (d) => String.fromCharCode(...d.slice(0, TNAME_LEN)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export function putTuningName(d, text) {
  const o = Uint8Array.from(d);
  const t = String(text ?? '');
  for (let i = 0; i < 15; i++) o[i] = i < TNAME_LEN && t[i] && CHARS.includes(t[i]) ? t.charCodeAt(i) : 32;
  return o;
}
/** The offset of the i-th note above the root, in 1/512 of a semitone. */
export const tuningAt = (d, i) => { const v = (d[16 + 2 * i] << 8) | d[17 + 2 * i]; return v & 0x8000 ? v - 0x10000 : v; };
export const putTuning = (d, i, v) => { d[16 + 2 * i] = (v >> 8) & 0xff; d[17 + 2 * i] = v & 0xff; };
export function tuningMessage(slot, d) {
  const body = [0x7e, 0x7f, 0x08, 0x06, 0, slot, ...Array.from(d.slice(0, 15), (x) => x & 0x7f), d[15] & 0x7f];
  for (const i of range(12)) { const v = Math.max(0, Math.min(0x3fff, 0x2000 + tuningAt(d, i) * 16)); body.push(v >> 7, v & 0x7f); }
  return [0xf0, ...body, body.reduce((a, b) => a ^ b, 0) & 0x7f, 0xf7];
}
export const isTuning = (raw) => !!raw && raw.length === 49 && raw[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 8 && raw[4] === 6 && raw[48] === 0xf7;
export function decodeTuning(raw) {
  const d = new Uint8Array(TSIZE);
  d.set(raw.slice(7, 23));
  for (const i of range(12)) putTuning(d, i, (((raw[23 + 2 * i] << 7) | raw[24 + 2 * i]) >> 4) - 512);
  return d;
}
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export function initTuning() { const d = new Uint8Array(TSIZE); return putTuningName(d, 'New Scale'); }

// ------------------------------------------------------------------ preset parameters
/** A knob's value as PRECISION MODE shows it, 0-4095. It is stored upside down, in 16 bits. */
const word = (at) => ({
  offset: at, size: 2, min: 0, max: 4095,
  get: (d) => (0xffff - ((d[at] << 8) | d[at + 1])) >> 4,
  set: (d, v) => { const w = v >= 4095 ? 0 : 0xffff - (v << 4); d[at] = w >> 8; d[at + 1] = w & 0xff; },
});
const u16 = (d, at) => (d[at] << 8) | d[at + 1];
/** The arpeggiator rate in tenths of a BPM: two straight lines that meet at 120. */
export const bpmOf = (w) => { const x = 0xffff - w; return x < 0x8000 ? Math.min(1199, 200 + (x >> 5)) : Math.min(MAX_BPM, 1200 + ((x - 0x8000) >> 4)); };
export const wordOfBpm = (t) => 0xffff - (t < 1200 ? (t - 200) * 32 : 0x8000 + (t - 1200) * 16);
export const MAX_BPM = 3200;

export const DIVS = ['1/32 T', '1/32', '1/16 T', '1/16', '1/8 T', '1/16 DOT', '1/8', '1/4 T', '1/8 DOT', '1/4', '1/2 T', '1/4 DOT', '1/2', 'WH T', '1/2 DOT', 'WH', 'WH+1/4', 'WH+1/2', 'WH+1/2DT', '2 WHOLE', '3 WHOLE', '4 WHOLE'];
const NEW_DIVS = DIVS.map((x) => x.replace('WHOLE', 'WH')); // as OS 3.21 writes them
const ONOFF = [[0, 'OFF'], [1, 'ON']];
const FEET = ["16'", "8'", "4'", "2'"];
const BEND = ['0', '2', '3', '4', '5', '7', '12'];
const bend = (sign) => BEND.map((x, i) => [i, i ? sign + x : x]);
export const G = {
  lfo: 'LFO', dest: 'Modulation', osc1: 'Oscillator 1', osc2: 'Oscillator 2', glide: 'Glide and pitch', filter: 'Filter', fenv: 'Filter envelope', venv: 'Volume envelope', trig: 'Triggering', keys: 'Keyboard',
  arp: 'Arpeggiator', knobs: 'Panel knobs', map: 'Pot map', rest: 'Reserved',
};
/** Names of the controllers the unit writes on its POT MAPPING page; the others show EXT and their number only. */
export const CC_NAMES = { 1: 'MOD WHEEL', 3: 'LFO RATE', 5: 'GLIDE RATE', 6: 'MOD AMOUNT', 7: 'VOL', 9: 'OSC1 WAVE', 10: 'OSC2 FREQ', 11: 'OSC2 WAVE', 15: 'OSC1 LEVEL', 16: 'OSC2 LEVEL', 18: 'FLT OVRLOAD', 19: 'FLT CUTOFF', 21: 'FLT RESON', 22: 'FLT KB AMT', 23: 'ATTACK FLT', 24: 'DECAY FLT', 25: 'SUST FLT', 26: 'REL FLT', 27: 'FLT EGR AMT', 28: 'ATTACK VOL', 29: 'DECAY VOL', 30: 'SUSTAIN VOL', 31: 'RELEASE VOL', 64: 'PEDAL', 123: 'ALL NOTES OFF' };
const POT_CCS = [[0, 'OFF'], ...range(128).map((n) => [n + 1, CC_NAMES[n] ? `${n} ${CC_NAMES[n]}` : `${n}`])];
const KNOBS = { mod: 'Modulation', osc: 'Oscillators', filter: 'Filter', env: 'Envelopes' };
const NOT_TRIBUTE = 'Not on the Tribute Edition';

// cc: the controller; step: controller value = value x step (or ccOf / ccVal both ways)
const list = (options) => ({ options: Array.isArray(options[0]) ? options : named(options), control: 'list' });
const knob = (at, cc, group, label, help) => [`p${at.toString(16)}`, group, label, { ...word(at), cc, wide14: true, ...(help ? { help } : {}) }];
const bits = (at, shift, n, cc, group, label, options, step, more = {}) => [`p${at.toString(16)}_${shift}`, group, label, { offset: at, shift, bits: n, ...list(options), cc, step, ...more }];
const OCT_ARP = [[3, '-3'], [4, '-2'], [5, '-1'], [6, '0'], [0, '1'], [1, '2'], [2, '3']];
const OCT_CC = { 3: 0, 4: 19, 5: 38, 6: 57, 0: 71, 1: 90, 2: 109 };
const nearest = (table, v) => Number(Object.entries(table).reduce((a, b) => (b[1] <= v && b[1] >= a[1] ? b : a), ['3', -1])[0]);

const PRESET_ROWS = [
  bits(0x10, 0, 3, 68, G.lfo, 'Source', ['Tri', 'Sqr', 'Saw', 'Ramp', 'Filt Env', 'Osc 2'], 16, { bits: 8, dynamic: (d) => ({ options: named(['Tri', 'Sqr', 'Saw', 'Ramp', d[0x0e] & 0x80 ? 'S-H' : 'Filt Env', d[0x0e] & 0x40 ? 'Noise' : 'Osc 2']) }) }),
  knob(0x19, 3, G.lfo, 'LFO rate'), bits(0x6f, 1, 2, 93, G.lfo, 'LFO KB trig', ['OFF', 'ON', 'AUTO'], 43, { help: 'Restarts the LFO with a note. AUTO: not with overlapping notes' }),
  bits(0x0e, 7, 1, 104, G.lfo, 'Mod src 5', ['FILT', 'S-H'], 64, { help: 'What the fifth source is: the filter envelope or sample and hold' }),
  bits(0x0e, 6, 1, 105, G.lfo, 'Mod src 6', ['OSC2', 'NOISE'], 64, { help: 'What the sixth source is: oscillator 2 or noise' }),
  bits(0x11, 0, 2, 69, G.dest, 'Destination', ['Pitch', 'Filter', 'Wave', 'Osc 2'], 16, { bits: 8 }), knob(0x5b, 6, G.dest, 'Mod amount'),
  bits(0x25, 3, 3, 106, G.dest, 'Mod dest2', ['OFF', 'PITCH', 'FILT', 'WAVE', 'OSC2'], 25, { help: NOT_TRIBUTE }),
  bits(0x12, 0, 2, 74, G.osc1, 'Octave', FEET, 16, { bits: 8, ccOf: (v) => 16 * (v + 1), ccVal: (c) => Math.max(0, (c >> 4) - 1) }), knob(0x3d, 9, G.osc1, 'Wave'), knob(0x3f, 15, G.osc1, 'Level'),
  bits(0x13, 0, 2, 75, G.osc2, 'Octave', FEET, 16, { bits: 8, ccOf: (v) => 16 * (v + 1), ccVal: (c) => Math.max(0, (c >> 4) - 1) }), knob(0x45, 11, G.osc2, 'Wave'), knob(0x47, 16, G.osc2, 'Level'), knob(0x49, 10, G.osc2, 'Frequency', '2048 is the middle'),
  bits(0x0f, 1, 1, 77, G.osc2, '1-2 sync', ONOFF, 64),
  bits(0x0f, 0, 1, 65, G.glide, 'Glide', ONOFF, 64), knob(0x41, 5, G.glide, 'Glide rate'), bits(0x6f, 0, 1, 94, G.glide, 'Glide mode', ['ON', 'LEGATO'], 64, { help: 'LEGATO: only between overlapping notes' }),
  bits(0x24, 5, 3, 107, G.glide, 'PW up', bend('+'), 16), bits(0x25, 0, 3, 108, G.glide, 'PW down', bend('-'), 16),
  ['p70', G.glide, 'Tuning scale', { offset: 0x70, ...list([...range(32).map((i) => [i, String(i)]), [32, 'GL (global)']]), cc: 113, step: 1 }],
  knob(0x4b, 19, G.filter, 'Cutoff'), knob(0x4d, 21, G.filter, 'Resonance'), knob(0x4f, 22, G.filter, 'KB amount'), knob(0x51, 27, G.filter, 'EGR amount', '2048 is the middle'), knob(0x53, 18, G.filter, 'Overload'),
  bits(0x0f, 3, 2, 109, G.filter, 'Filter poles', ['1', '2', '3', '4'], 32), 
  ['p0e_1', G.filter, 'Filter sens', { offset: 0x0e, shift: 1, bits: 5, min: 0, max: 16, control: 'knob', format: (v) => (v > 8 ? `+${v - 8}` : String(v - 8)), cc: 110, ccOf: (v) => (v ? 5 + 7 * v : 0), ccVal: (c) => Math.floor(Math.max(0, Math.min(118, c) - 5) / 7), help: 'Velocity to the cutoff' }],
  ...[[0x33, 23, 'Attack'], [0x35, 24, 'Decay'], [0x37, 25, 'Sustain'], [0x39, 26, 'Release']].map(([a, c, l]) => knob(a, c, G.fenv, l)),
  ...[[0x2b, 28, 'Attack'], [0x2d, 29, 'Decay'], [0x2f, 30, 'Sustain'], [0x31, 31, 'Release']].map(([a, c, l]) => knob(a, c, G.venv, l)),
  bits(0x24, 0, 1, 88, G.trig, 'EGR release', ONOFF, 64), bits(0x0f, 5, 2, 112, G.trig, 'Gate', ['LEG ON', 'LEG OFF', 'LEG RESET'], 43),
  ['p24_1', G.trig, 'Volume sens', { offset: 0x24, shift: 1, bits: 4, min: 0, max: 15, control: 'knob', cc: 92, step: 8, help: `Velocity to the volume. ${NOT_TRIBUTE}` }],
  bits(0x14, 0, 3, 89, G.keys, 'KB octave', ['-2', '-1', '0', '+1', '+2'], 16, { bits: 8 }), bits(0x25, 6, 2, 111, G.keys, 'KB priority', ['GLOB', 'LOW', 'HIGH', 'LAST'], 32),
  ['p61', G.arp, 'Rate', { offset: 0x61, size: 2, min: 200, max: MAX_BPM, control: 'number', format: (v) => `${(v / 10).toFixed(1)} BPM`, parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round(x * 10) : null; }, get: (d) => bpmOf(u16(d, 0x61)), set: (d, v) => { const w = wordOfBpm(v); d[0x61] = w >> 8; d[0x62] = w & 0xff; }, cc: 4, help: 'With the internal clock' }],
  bits(0x27, 1, 2, 114, G.arp, 'Clock source', ['INT', 'MIDI', 'GLOBAL'], 43), ['p6d', G.arp, 'Clock division', { offset: 0x6d, ...list([...DIVS, 'GLOBAL']), dynamic: (_d, ctx) => (ctx?.data?.global && isNew(ctx.data.global) ? { options: named([...NEW_DIVS, 'GLOBAL']) } : {}), cc: 115, ccOf: (v) => (v === 22 ? 127 : v * 6), ccVal: (c) => (c === 127 ? 22 : Math.floor(c / 6)) }],
  bits(0x28, 0, 3, 116, G.arp, 'Octaves', OCT_ARP, 0, { ccOf: (v) => OCT_CC[v] ?? 71, ccVal: (c) => nearest(OCT_CC, c) }),
  bits(0x28, 3, 2, 117, G.arp, 'Pattern', ['UP', 'DN', 'ORDER'], 43), bits(0x28, 5, 2, 118, G.arp, 'Mode', ['LOOP', 'BACK/FORTH', 'ONCE'], 43),
  ['p6e', G.arp, 'Gate length', { offset: 0x6e, ...list(['50%', '100%', '>100%', 'GLOBAL']), cc: 95, step: 32 }],
  // which parameter each section's one knob points at
  ...[[0x15, KNOBS.mod, [[0, 'None'], [8, 'LFO rate'], [9, 'Amount']]],
    [0x16, KNOBS.osc, [[0, 'None'], [7, 'Glide rate'], [0x0a, 'Osc 1 wave'], [0x0b, 'Osc 1 level'], [0x0c, 'Osc 2 wave'], [0x0d, 'Osc 2 level'], [0x0e, 'Osc 2 frequency']]],
    [0x17, KNOBS.filter, [[0, 'None'], [0x18, 'Cutoff'], [0x19, 'Resonance'], [0x1a, 'KB amount'], [0x1b, 'EGR amount'], [0x1c, 'Overload']]],
    [0x18, KNOBS.env, [[0, 'None'], [0x20, 'Volume attack'], [0x21, 'Volume decay'], [0x22, 'Volume sustain'], [0x23, 'Volume release'], [0x24, 'Filter attack'], [0x25, 'Filter decay'], [0x26, 'Filter sustain'], [0x27, 'Filter release']]],
  ].map(([at, label, options]) => [`p${at.toString(16)}`, G.knobs, label, { offset: at, ...list(options) }]),
  ...Object.values(KNOBS).flatMap((label, k) => [
    [`map${k}`, G.map, `${label}: controller`, { offset: 0x1b + 2 * k, ...list(POT_CCS) }],
    [`mapm${k}`, G.map, `${label}: goes to`, { offset: 0x23, shift: 2 * k, bits: 2, ...list(['EXT', 'INT', 'BOTH']), stored: true, help: 'EXT: MIDI. INT: the unit itself. OS 3.12: works after Store and Play' }],
    [`mapv${k}`, G.map, `${label}: knob value`, { offset: 0x1c + 2 * k, min: 0, max: 255, get: (d) => 255 - d[0x1c + 2 * k], set: (d, v) => { d[0x1c + 2 * k] = 255 - v; }, control: 'knob', stored: true, help: 'Where the mapped knob stood. OS 3.12: works after Store and Play' }],
  ]),
  // no code of the OS reads these
  ...[[0x00, 0, 8], [0x0e, 0, 1], [0x0f, 2, 1], [0x0f, 7, 1], [0x26, 0, 8], [0x27, 0, 1], [0x27, 3, 5], [0x28, 7, 1], [0x29, 0, 8], [0x2a, 0, 8], [0x3b, 0, 8], [0x3c, 0, 8], [0x43, 0, 8], [0x44, 0, 8],
    ...range(6).map((i) => [0x55 + i, 0, 8]), ...range(4).map((i) => [0x5d + i, 0, 8]), ...range(10).map((i) => [0x63 + i, 0, 8]), [0x6f, 3, 5]]
    .map(([at, shift, n]) => [`r${at.toString(16)}_${shift}`, G.rest, `Byte ${at.toString(16).padStart(2, '0').toUpperCase()}`, { offset: at, shift, bits: n, readOnly: true, hidden: true }]),
];
const SECTION = { [G.lfo]: 'sound', [G.dest]: 'sound', [G.osc1]: 'sound', [G.osc2]: 'sound', [G.glide]: 'sound', [G.filter]: 'filter', [G.fenv]: 'filter', [G.venv]: 'filter', [G.trig]: 'filter', [G.keys]: 'arp', [G.arp]: 'arp', [G.knobs]: 'panel', [G.map]: 'panel', [G.rest]: 'panel' };
const build = (rows) => rows.map(([key, group, label, spec]) => ({ key, group, label, ...spec }));
export const presetParams = build(PRESET_ROWS).map((p) => ({ ...p, section: SECTION[p.group] }));
const byCc = new Map(presetParams.filter((p) => p.cc).map((p) => [p.cc, p]));

const clamp7 = (v) => Math.max(0, Math.min(127, v));
/** The controllers for a changed preset value, or null when it has none. */
export function controlOf(p, d, ch) {
  if (!p.cc) return null;
  const s = 0xb0 | ch;
  if (p.wide14) { const v = (0xffff - u16(d, p.offset)) >> 2; return [[s, p.cc, v >> 7], [s, p.cc + 32, v & 0x7f]]; }
  // the rate: 3 BPM a step, then tenths. The unit's edit buffer follows one message behind its sound: the last one twice
  if (p.cc === 4) { const t = bpmOf(u16(d, 0x61)); return [[s, 4, Math.floor(t / 30)], [s, 36, t % 30], [s, 36, t % 30]]; }
  const v = p.get ? p.get(d) : (d[p.offset] >> (p.shift || 0)) & ((1 << (p.bits || 8)) - 1);
  return [[s, p.cc, clamp7(p.ccOf ? p.ccOf(v) : v * p.step)]];
}
/** A preset after a controller from the unit, or null. */
export function withControl(d, cc, v) {
  let p = byCc.get(cc);
  const o = Uint8Array.from(d);
  if (cc === 4 || cc === 36) {
    const t = cc === 4 ? 30 * v : 30 * Math.floor(bpmOf(u16(d, 0x61)) / 30) + v;
    const w = wordOfBpm(Math.max(200, Math.min(MAX_BPM, t)));
    o[0x61] = w >> 8; o[0x62] = w & 0xff;
    return o;
  }
  const low = !p && cc >= 33 && cc < 64 && byCc.get(cc - 32)?.wide14;
  if (low) p = byCc.get(cc - 32);
  if (!p) return null;
  if (p.wide14) {
    const was = (0xffff - u16(d, p.offset)) >> 2;
    const w = 0xffff - ((low ? (was & 0x3f80) | v : v << 7) << 2);
    o[p.offset] = w >> 8; o[p.offset + 1] = w & 0xff;
    return o;
  }
  const max = p.options ? Math.max(...p.options.map(([x]) => x)) : p.max;
  const x = Math.min(max, p.ccVal ? p.ccVal(v) : Math.floor(v / p.step));
  const mask = ((1 << (p.bits || 8)) - 1) << (p.shift || 0);
  o[p.offset] = (o[p.offset] & ~mask) | ((x << (p.shift || 0)) & mask);
  return o;
}

/** A plain sound: both oscillators, the filter open, nothing modulated. */
export function initPreset() {
  let d = new Uint8Array(PSIZE);
  d[0x0e] = 1 | (8 << 1); d[0x0f] = 0x80 | (3 << 3) | 1 << 5;
  const set = (at, v) => { const w = 0xffff - (v << 4); d[at] = w >> 8; d[at + 1] = w & 0xff; };
  for (const p of presetParams) if (p.wide14 && p.cc !== 4) set(p.offset, 0);
  set(0x19, 1024); set(0x3d, 2048); set(0x3f, 4095); set(0x45, 2048); set(0x49, 2048); set(0x4b, 4095); set(0x51, 2048); set(0x2f, 4095); set(0x37, 4095);
  const w = wordOfBpm(1200); d[0x61] = w >> 8; d[0x62] = w & 0xff;
  d[0x12] = 1; d[0x13] = 1; d[0x14] = 2; d[0x15] = 8; d[0x16] = 0x0a; d[0x17] = 0x18; d[0x18] = 0x20;
  d[0x1c] = d[0x1e] = d[0x20] = d[0x22] = 0xff;
  d[0x24] = 1 << 5; d[0x25] = 1; d[0x27] = 2 << 1; d[0x6d] = 22; d[0x6e] = 3; d[0x70] = 32;
  d = putName(d, 'INIT');
  return d;
}

// ------------------------------------------------------------------ settings
const CH = range(16).map((i) => [i + 1, String(i + 1)]);
const PORTS = ['NONE', 'DIN', 'USB', 'DIN/USB'];
const OUTS = ['NONE', 'DIN OUT', 'USB OUT', 'BOTH OUT'];
/** The Tribute Edition has no headphone volume in its settings; the Stage's is never 0. */
export const isTribute = (d) => d[0x1d] === 0;
const USB_ONLY = 'Used with the USB board';
// 0E: local control off is bit 4 in 3.12; 3.21 has a value in bits 4-5. 2F: 3.21 put SYNC LOCK in bit 0 and moved the clock source up.
const local = {
  get: (d) => (isNew(d) ? (d[0x0e] >> 4) & 3 : (d[0x0e] >> 4) & 1 ? 0 : 1),
  set: (d, v) => { d[0x0e] = isNew(d) ? (d[0x0e] & 0xcf) | (v << 4) : (d[0x0e] & 0xef) | (v ? 0 : 0x10); },
};
const arpSource = {
  get: (d) => (isNew(d) ? (d[0x2f] >> 1) & 3 : d[0x2f] & 7),
  set: (d, v) => { d[0x2f] = isNew(d) ? (d[0x2f] & 0xf9) | (v << 1) : (d[0x2f] & 0xf8) | v; },
};
const divs = (d) => (isNew(d) ? { options: named(NEW_DIVS) } : {});
const only = (test) => (d) => ({ hidden: !test(d) });
const SEND_CCS = ['ALL CCs', 'ALL-Vol', 'WHEELS', 'NONE'];
const GLOBAL_ROWS = [
  ['g4', 'MIDI', 'MIDI channel in', { offset: 4, ...list([[0, 'OFF'], ...CH, [17, 'OMNI']]), dynamic: (d) => ({ options: [[0, 'OFF'], ...CH, ...(isSlim(d) ? [[17, 'OMNI']] : [])] }) }], ['g5', 'MIDI', 'MIDI channel out', { offset: 5, ...list([[0, 'OFF'], ...CH]) }],
  ['g0e_4', 'MIDI', 'Local control', { offset: 0x0e, shift: 4, bits: 2, ...list([[1, 'ON'], [0, 'OFF'], [2, 'noKB']]), ...local, dynamic: (d) => ({ options: [[1, 'ON'], [0, 'OFF'], ...(isNew(d) && !isSlim(d) ? [[2, 'noKB']] : [])] }) }],
  ['g0e_1', 'MIDI', 'Program change send', { offset: 0x0e, shift: 1, bits: 1, ...list(ONOFF) }], ['g0e_2', 'MIDI', 'Program change receive', { offset: 0x0e, shift: 2, bits: 1, ...list(ONOFF) }],
  ['g26_6', 'MIDI', 'Send CCs', { offset: 0x26, shift: 6, bits: 2, ...list(SEND_CCS), dynamic: (d) => ({ options: named(SEND_CCS.filter((x) => x !== (isTribute(d) ? 'ALL-Vol' : isSlim(d) ? 'WHEELS' : ''))) }) }],
  ['g2f_3', 'MIDI', 'Send 14bit', { offset: 0x2f, shift: 3, bits: 1, ...list(ONOFF) }], ['g23_1', 'MIDI', 'MIDI merge', { offset: 0x23, shift: 1, bits: 1, ...list(ONOFF), help: 'Passes MIDI IN on to MIDI OUT. ON: it also mixes the editor\'s requests into the answers, so reading fails' }],
  ['g24_0', 'USB', 'MIDI in', { offset: 0x24, shift: 0, bits: 2, ...list(PORTS), help: USB_ONLY }], ['g24_2', 'USB', 'MIDI out', { offset: 0x24, shift: 2, bits: 2, ...list(PORTS), help: USB_ONLY }],
  ['g24_4', 'USB', 'From USB to', { offset: 0x24, shift: 4, bits: 2, ...list(OUTS), help: USB_ONLY }], ['g24_6', 'USB', 'From DIN to', { offset: 0x24, shift: 6, bits: 2, ...list(OUTS), help: USB_ONLY }],
  ['poly', 'Keyboard', 'Poly', { offset: 0x0c, size: 2, options: [[0, 'OFF'], ...range(15).flatMap((k) => range(k + 2).map((i) => [(k + 2) * 256 + i + 1, `${i + 1} of ${k + 2}`]))], control: 'list', get: (d) => (d[0x0d] ? d[0x0c] * 256 + d[0x0d] : 0), set: (d, v) => { if (v) d[0x0c] = v >> 8; d[0x0d] = v & 0xff; }, help: 'Several units in a chain, a note each' }],
  ['g6', 'Keyboard', 'Keyboard priority', { offset: 6, ...list(['LOW NOTE', 'HIGH NOTE', 'LAST NOTE']) }], ['g32_4', 'Keyboard', 'Gate in', { offset: 0x32, shift: 4, bits: 2, ...list(['GATE', 'GATE/SUS', 'SUST.PED']) }],
  ['g0f', 'Tuning', 'Fine tune knob', { offset: 0x0f, ...list(['OFF', 'ON', 'AUTO']) }],
  ['g10', 'Tuning', 'Fine tune', { offset: 0x10, size: 2, min: -1024, max: 1023, get: (d) => u16(d, 0x10) - 1024, set: (d, v) => { const w = v + 1024; d[0x10] = w >> 8; d[0x11] = w & 0xff; }, control: 'knob', format: (v) => (v > 0 ? `+${v}` : String(v)) }],
  ['g28', 'Tuning', 'Tuning scale', { offset: 0x28, ...list([[0, '0 Equal Temp'], ...range(31).map((i) => [i + 1, String(i + 1)])]) }],
  ['g26_0', 'LFO clock', 'Clock source', { offset: 0x26, shift: 0, bits: 2, ...list(['INTERNAL', 'MIDI']), cc: 102, step: 64 }], ['g30', 'LFO clock', 'Clock division', { offset: 0x30, ...list(DIVS), cc: 103, step: 6, help: 'With the MIDI clock', dynamic: divs }],
  ['g2f_0', 'Arpeggiator', 'Clock source', { offset: 0x2f, shift: 0, bits: 3, ...list(['INTERNAL', 'MIDI']), ...arpSource }], ['g31', 'Arpeggiator', 'Clock division', { offset: 0x31, ...list(DIVS), dynamic: divs }], ['g27', 'Arpeggiator', 'Gate length', { offset: 0x27, ...list(['50%', '100%', '>100%']) }],
  ['g2f_5', 'Arpeggiator', 'Send MIDI', { offset: 0x2f, shift: 5, bits: 2, ...list(['OFF', 'ARP', 'KEYS']) }], ['g2f_4', 'Arpeggiator', 'Send clock', { offset: 0x2f, shift: 4, bits: 1, ...list(ONOFF) }],
  ['lock', 'Arpeggiator', 'Sync lock', { offset: 0x2f, shift: 0, bits: 1, ...list(ONOFF), get: (d) => (isNew(d) ? d[0x2f] & 1 : 0), set: (d, v) => { if (isNew(d)) d[0x2f] = (d[0x2f] & 0xfe) | v; }, cc: 87, step: 64, help: 'The arpeggiator keeps its beat; OFF: a new note restarts it. Also CC 87', dynamic: only(isNew) }],
  ['g2', 'Panel', 'Analogue mode', { offset: 2, ...list(['PASS-THRU', 'SNAP', 'TRACK']), help: 'What a knob does when it stands elsewhere than the stored value' }], ['g23_0', 'Panel', 'Menu wrap', { offset: 0x23, shift: 0, bits: 1, ...list([[0, 'ON'], [1, 'OFF']]) }],
  ['g0e_7', 'Panel', 'Output', { offset: 0x0e, shift: 7, bits: 1, ...list(ONOFF), help: 'The output button on the panel' }],
  ['g1d', 'Panel', 'Headphone volume', { offset: 0x1d, min: 1, max: 255, control: 'knob', dynamic: (d) => ({ hidden: isTribute(d) }) }],
  ['g13_2', 'Panel', 'EGR matrix', { offset: 0x13, shift: 2, bits: 2, ...list(['OFF', 'ON', 'AUTO']), help: 'Tribute Edition', dynamic: (d) => ({ hidden: !isTribute(d) }) }],
  ['g29', 'Panel', 'ENTER plays note', { offset: 0x29, ...list(range(95).map((i) => [i, String(i + 4)])), dynamic: only(isSlim) }],
  ['g0', 'Panel', 'Current preset', { offset: 0, ...programList({ object: 'preset', count: PRESETS }), control: 'list' }],
  // the unit's own notes, and bytes no code of the OS reads
  ...[[1, 0, 8], [3, 0, 8], ...[7, 8, 9, 0x0a, 0x0b].map((i) => [i, 0, 8]), [0x0e, 0, 1], [0x0e, 3, 1], [0x0e, 6, 1], [0x12, 0, 8], [0x13, 0, 2], [0x13, 4, 4], ...range(9).map((i) => [0x14 + i, 0, 8]), ...range(5).map((i) => [0x1e + i, 0, 8]), [0x23, 2, 6], [0x25, 0, 8],
    [0x26, 2, 4], ...range(5).map((i) => [0x2a + i, 0, 8]), [0x2f, 7, 1], [0x32, 0, 4], [0x32, 6, 2], [0x33, 0, 8], [EXTRA.added, 0, 8], [EXTRA.count, 0, 8], [EXTRA.member, 0, 8]]
    .map(([at, shift, n]) => [`h${at.toString(16)}_${shift}`, G.rest, `Byte ${at.toString(16).padStart(2, '0').toUpperCase()}`, { offset: at, shift, bits: n, readOnly: true, hidden: true }]),
  ['build', 'Panel', 'Firmware', { offset: EXTRA.build, size: 2, min: 0, max: 0x3fff, readOnly: true, get: buildOf, set: () => {}, control: 'number', format: versionText }],
];
export const globalParams = build(GLOBAL_ROWS);
/** The settings the unit starts with (its own defaults: 77D2h in 3.12). build: 680 (OS 3.12), 690 or 691 (3.21). */
export function initGlobal(build = 691, member = 1) {
  const d = new Uint8Array(GSIZE);
  for (const [i, v] of [[2, 2], [3, 1], [4, 1], [5, 1], [6, 2], [8, 8], [0x0a, 5], [0x0b, 10], [0x0c, 3], [0x0e, 0xc6], [0x0f, 1], [0x10, 4], [0x12, 3], [0x1c, 1], [0x1d, 0xff], [0x1e, 0x3c], [0x24, 0x0f], [0x27, 1], [0x2b, 2], [0x31, 3]]) d[i] = v;
  if (build >= 690) { d[0x0e] = 0x96; d[0x2f] = 1; }
  d[EXTRA.added] = 1; d[EXTRA.build] = build & 127; d[EXTRA.build + 1] = build >> 7; d[EXTRA.count] = build >= 690 ? NEW : OLD; d[EXTRA.member] = member;
  return d;
}

// ------------------------------------------------------------------ performance sets
export const setParams = range(4).flatMap((s) => range(8).map((i) => ({
  key: `s${s}${i}`, group: `Set ${s + 1}`, label: `Button ${i + 1}`, offset: s * 8 + i, ...programList({ object: 'preset', count: PRESETS }), control: 'list',
})));
export const initSets = () => Uint8Array.from(range(FSIZE));

// ------------------------------------------------------------------ tuning parameters
export const tuningParams = [
  { key: 'root', group: 'Scale', label: 'Root note', offset: 15, ...list(NOTES) },
  ...range(12).map((i) => ({
    key: `t${i}`, group: 'Notes', label: `Note ${i + 1}`, offset: 16 + 2 * i, size: 2, min: -512, max: 511, control: 'knob', format: (v) => `${v > 0 ? '+' : ''}${((v * 100) / 512).toFixed(1)} ct`,
    parse: (t) => { const x = parseFloat(t); return Number.isFinite(x) ? Math.round((x * 512) / 100) : null; },
    get: (d) => tuningAt(d, i), set: (d, v) => putTuning(d, i, v), dynamic: (d) => ({ label: NOTES[(i + d[15]) % 12] }),
  })),
  { key: 'tr', group: G.rest, label: 'Checksum', offset: 0x28, readOnly: true, hidden: true },
  { key: 'tn', group: G.rest, label: 'Name characters 14, 15', offset: 13, size: 2, readOnly: true, hidden: true },
];
