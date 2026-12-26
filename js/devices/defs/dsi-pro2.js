// Dave Smith Instruments Pro 2 (2014): a mono / paraphonic synth with four oscillators, two filters, five
// envelopes, four LFOs, sixteen mod slots, four delays and a 16-track sequencer; programs of 1024 bytes in 8 banks of
// 99. Everything here comes from its own Main OS 1.4.0.1 (a readable PIC32 image: re/sequential/pro2) through the
// generated dsi-pro2-data.js (tools/sequential/pro2_extract.mjs): each byte's NRPN, range, default and the text the
// Pro 2 shows for every value (its display routine run in unicorn), the globals from its global menu; the Operation
// Manual 1.2 names the parameters. Where the manual and the OS differ (destinations 0-184 and Track 1's 0 / 185, the
// globals reply, the global NRPNs from 11 on, Track Reset, Param Send / Receive's order) the OS is followed. Checked
// by running the OS in an emulator against this editor (tools/sequential/check_pro2.mjs): docs/devices/dsi-pro2.md.
//
// SysEx (F0 01 2C ...): 05 bank program request, 06 edit buffer request, 0E globals request, 5D hotkeys request;
// 02 bank program <1171 packed> a program, 03 <1171> the edit buffer, 0F <172 bytes> the globals (sent only: one byte
// per global word, its low byte), 5C <128> the hotkeys (both ways). Parameter changes: NRPN, program 0-1023, globals
// 1024-1176. F0 7E .. 08 01: a user tuning (taken, never sent; not in the manual: dsi-mts-tuning.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { programList } from '../generic/program-list.js';
import { DSI, packMS, unpackMS, nrpn, dsiIdentity, isIdentityRequest, pitchOf } from './dsi-common.js';
import { LISTS, PROGRAM, STEP, NAME_DEFAULT, DESCRIPTOR, LIMITS, MUTE, GLOBALS as GLOBAL_ROWS, HOTKEYS } from './dsi-pro2-data.js';
import { dsiSysex, dsiCable, dsiParam, dsiControl } from './unit-setup-common.js';
import { dsiTunings } from './dsi-mts-tuning.js';

export const ID = 0x2c;
export const PROGRAM_SIZE = 1024;
const NAME_AT = 378;
const NAME_LENGTH = 20;
const FORMAT_AT = 280;
const FORMAT = 3;
const BPM_AT = 276;
const BANKS = Array.from({ length: 8 }, (_, b) => [b, `Bank ${b + 1}`]);
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ what the OS does to a program it takes
/** A received program's values: over the maximum -> the default, BPM under 30 -> 120 (0x9D02D9DC). */
export function clampProgram(d) {
  for (let p = 0; p < PROGRAM_SIZE; p++) if (d[p] > DESCRIPTOR.max[p]) d[p] = DESCRIPTOR.def[p];
  if (d[BPM_AT] < 30) d[BPM_AT] = 120;
  return d;
}
const setterClamp = (p, v) => (v < DESCRIPTOR.max[p] ? v : DESCRIPTOR.max[p]); // 0x9D02D954 (the cases the upgrade reaches)
const half = (v) => Math.trunc((v - 127) / 2) + 127;
const halved = (dest) => (dest >= 62 && dest <= 65) || dest === 45;
const stepValueAt = (t, s) => (s < 16 ? 512 + 16 * t + s : 624 + 16 * t + s); // 0x9D038A68 (its 32-step reach, tracks 9-16 included)
/** The format upgrade of the OS's program load (0x9D025FD4), by byte 280: destinations renumbered (formats 0-1: +1
 *  above 13, +4 above 25, +1 above 56; formats 0-2: +4 above 115, the amounts of destinations 45 and 62-65 halved
 *  around 127 and so the step values of tracks sent there), the amount of an Ext CV Trig destination 0, Track 1's
 *  destination Seq Note unless off; format 3. */
export function upgradeProgram(d) {
  const v = d[FORMAT_AT];
  const MOD_DEST = 258, TRACK_DEST = 398, LFO_DEST = 159, ENV_DEST = 214;
  const dests = [...Array.from({ length: 16 }, (_, k) => [MOD_DEST + k, 242 + k]), ...Array.from({ length: 4 }, (_, k) => [LFO_DEST + k, 155 + k]),
    [ENV_DEST, 182], [ENV_DEST + 1, 183]]; // [destination, its amount]
  if (v < 2) {
    for (const p of [...Array.from({ length: 16 }, (_, k) => MOD_DEST + k), ...Array.from({ length: 16 }, (_, k) => TRACK_DEST + k), ...Array.from({ length: 4 }, (_, k) => LFO_DEST + k), ENV_DEST, ENV_DEST + 1]) {
      if (d[p] > 13) d[p] += 1;
      if (d[p] > 25) d[p] += 4;
      if (d[p] > 56) d[p] += 1;
    }
  }
  if (v < 3) {
    for (const [p, amt] of dests.slice(0, 16)) { if (d[p] > 115) d[p] += 4; if (halved(d[p])) d[amt] = half(d[amt]); }
    for (let t = 0; t < 16; t++) if (d[TRACK_DEST + t] > 115) d[TRACK_DEST + t] += 4;
    const steps = d[414] ? 32 : 16;
    for (let t = 0; t < 16; t++) {
      if (!halved(d[TRACK_DEST + t])) continue;
      for (let s = 0; s < steps; s++) { const a = stepValueAt(t, s); d[a] = setterClamp(a, half(d[a])); }
    }
    for (const [p, amt] of dests.slice(16)) { if (d[p] > 115) d[p] += 4; if (halved(d[p])) d[amt] = half(d[amt]); }
  }
  for (const [p, amt] of dests) if (d[p] >= 117 && d[p] <= 120) d[amt] = 0;
  if (d[TRACK_DEST]) d[TRACK_DEST] = 185;
  d[FORMAT_AT] = FORMAT;
  return d;
}

// ------------------------------------------------------------------ parameters from the OS's tables
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const sectionOf = (group) => (/^(Oscillator|External|Character)/.test(group) ? 'osc'
  : /^(Filter|Amplifier|Feedback|Amp Env|Envelope)/.test(group) ? 'filter'
    : /^(LFO|Mod |Panel)/.test(group) ? 'mod' : /^Delay/.test(group) ? 'fx' : 'seq');
const NO_NRPN = 'The Pro 2 has no NRPN for it: a change here goes with the whole program (Send to the edit buffer).';
const HELP = {
  'Program/Format Version': 'The program format: the Pro 2 upgrades older ones (below 3) when it loads them; the editor does the same.',
  'Clock/BPM': '30-250: the Pro 2 makes a lower value 30.',
  'Sequencer Tracks/Track 1 Destination': 'Track 1 plays the notes (Seq Note) or nothing (Off): the Pro 2 turns any other value into Seq Note (Notes: On / Off on its track page).',
};
const EXCLUDES = { 283: 417, 417: 283 };
const RESET_HELP = 'The number of steps the track plays before it starts again (1-32): set on the Pro 2 by holding a step and pressing Reset. 0 would stop the Pro 2 (its sequencer divides by it). The manual\'s NRPN values 1-33 belong to an older OS.';
export const MAIN_PARAMS = PROGRAM.map(([byte, n, label, group, def, max, kind, a, b]) => {
  const spec = valueSpec(kind, a, b);
  const lim = LIMITS[byte];
  const p = { key: `p${byte}`, label, group, offset: byte, size: 1, number: byte, nrpn: n, section: sectionOf(group), ...spec };
  if (lim?.values) p.options = (p.options || []).filter(([v]) => lim.values.includes(v));
  if (!p.options) Object.assign(p, { min: lim?.min ?? 0, max, control: 'knob' });
  const help = HELP[`${group}/${label}`] || (byte >= 462 && byte < 478 ? RESET_HELP : n == null ? NO_NRPN : null);
  if (help) p.help = help;
  if (byte === FORMAT_AT) p.readOnly = true;
  // the arpeggiator and the sequencer exclude each other: a change of either turns the other off (0x9D02DD4C)
  if (EXCLUDES[byte] != null) Object.assign(p, { after: (d) => { d[EXCLUDES[byte]] = 0; }, help: 'Turning it on or off turns the ' + (byte === 283 ? 'sequencer' : 'arpeggiator') + ' off (the Pro 2 does the same).' });
  return { ...p, get: (d) => d[byte], set: (d, v) => { d[byte] = v; } };
});

// ------------------------------------------------------------------ the sequencer steps (OS 0x9D038A68 / 0x9D038990 / 0x9D038948 / 0x9D038860)
// Seen as 16 tracks x 16 steps (16x16); in 32x8 (Length) tracks 9-16 are steps 17-32 of tracks 1-8. Per step:
//   value          512 + 16 (track - 1) + step - 1 (track 1: the note; its bit 7 is kept by the Pro 2's own note
//                  setter 0x9D038B10 and ignored when it plays)
//   slew / velocity / tie  768 + the same: bits 0-6 the velocity on a note track (track 1, Seq Out note tracks,
//                  tracks 2-4 when paraphonic), the slew on the others; bit 7 a tie into the next step
//   track 1's slews 430 + step - 1 (steps 1-32: 17-32 in 32x8)
//   rest           bit (step - 1) mod 8 of 478 + (track - 1) + 16 (step > 8): 1 = a rest (the step's LED off)
const listOf = ([kind, a]) => (kind === 'L' ? LISTS[a] : null);
const NOTE_TEXTS = listOf(STEP.note).slice(0, 128), SLEW1_TEXTS = listOf(STEP.slew1);
const stepAt = (t, s) => ({ value: 512 + 16 * (t - 1) + (s - 1), sv: 768 + 16 * (t - 1) + (s - 1), rest: 478 + (t - 1) + (s > 8 ? 16 : 0), bit: (s - 1) % 8 });
/** Whether a track (0-15) plays notes, as the track page decides "Trk Note / Trk Vel" (0x9D03AF24, 0x9D03AA08). */
export const isNoteTrack = (d, t) => { const dest = d[398 + t]; return (dest >= 121 && dest <= 152) || dest === 185 || t === 0 || (d[422] === 1 && t >= 1 && t <= 3) || (d[414] === 1 && t >= 9 && t <= 11); };
export const STEP_PARAMS = [];
for (let t = 1; t <= 16; t++) {
  for (let s = 1; s <= 16; s++) {
    const { value, sv, rest, bit } = stepAt(t, s);
    const k = `t${t}s${s}`;
    STEP_PARAMS.push(t === 1
      ? { key: `${k}v`, label: `Track ${t} Step ${s} Note`, group: 'Step Values', offset: value, size: 1, number: value, nrpn: value, bitByte: value, section: 'steps',
        options: NOTE_TEXTS.map((x, v) => [v, x]), get: (d) => d[value] & 0x7f, set: (d, v) => { d[value] = (d[value] & 0x80) | (v & 0x7f); } }
      : { key: `${k}v`, label: `Track ${t} Step ${s}`, group: 'Step Values', offset: value, size: 1, number: value, nrpn: value, section: 'steps',
        min: 0, max: DESCRIPTOR.max[value], control: 'knob', format: (v) => (v > 127 ? `+${v - 127}` : String(v - 127)), get: (d) => d[value], set: (d, v) => { d[value] = v; } });
    STEP_PARAMS.push({ key: `${k}slew`, label: `Track ${t} Step ${s} Slew / Velocity`, group: 'Step Slews / Velocities', offset: sv, size: 1, number: sv, nrpn: sv, bitByte: sv, section: 'steps',
      min: 0, max: 127, control: 'knob', get: (d) => d[sv] & 0x7f, set: (d, v) => { d[sv] = (d[sv] & 0x80) | (v & 0x7f); } });
    STEP_PARAMS.push({ key: `${k}tie`, label: `Track ${t} Step ${s} Tie`, group: 'Step Ties', offset: sv, size: 1, number: sv, nrpn: sv, bitByte: sv, section: 'steps',
      options: [[0, 'Off'], [1, 'Tie']], get: (d) => (d[sv] >> 7) & 1, set: (d, v) => { d[sv] = (d[sv] & 0x7f) | (v ? 0x80 : 0); } });
    STEP_PARAMS.push({ key: `${k}on`, label: `Track ${t} Step ${s} Rest`, group: 'Step Rests', offset: rest, size: 1, number: rest, nrpn: rest - 74, bitByte: rest, section: 'steps',
      options: [[0, 'Play'], [1, 'Rest']], get: (d) => (d[rest] >> bit) & 1, set: (d, v) => { d[rest] = v ? d[rest] | (1 << bit) : d[rest] & ~(1 << bit); } });
  }
}
for (let s = 1; s <= 32; s++) {
  const b = 430 + s - 1;
  STEP_PARAMS.push({ key: `n${s}slew`, label: `Track 1 Step ${s} Slew`, group: 'Track 1 Slews', offset: b, size: 1, number: b, nrpn: 372 + s - 1, section: 'steps',
    min: 0, max: 127, control: 'knob', format: (v) => SLEW1_TEXTS[v] ?? String(v), get: (d) => d[b], set: (d, v) => { d[b] = v; } });
}
// the track mutes: bit (track - 1) mod 8 of 428 / 429, "Mute: On / Off" on the track page (no NRPN)
export const MUTE_PARAMS = Array.from({ length: 16 }, (_, k) => {
  const at = MUTE.bytes[k >> 3], bit = k & 7;
  return { key: `t${k + 1}mute`, label: `Track ${k + 1} Mute`, group: 'Sequencer Tracks', offset: at, size: 1, number: at, nrpn: null, bitByte: at, section: 'seq',
    options: MUTE.texts.map((t, v) => [v, t]), control: 'switch', help: NO_NRPN, get: (d) => (d[at] >> bit) & 1, set: (d, v) => { d[at] = v ? d[at] | (1 << bit) : d[at] & ~(1 << bit); } };
});
export const PARAMS = [...MAIN_PARAMS, ...MUTE_PARAMS, ...STEP_PARAMS];
// the Generator page (generic/generator.js): parts as the Program page's cards; values no NRPN carries (Wave Center)
// are generated as lists, so the morpher sends the whole program once, half way, not at every step
const GEN_MODS = Array.from({ length: 16 }, (_, i) => `Mod ${i + 1}`);
export const GENERATOR = {
  parts: [
    ['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators']], ['extIn', 'External Input', ['External Input']],
    ['character', 'Character', ['Character']], ['filters', 'Filters', ['Filters', 'Filter 1', 'Filter 2']], ['amp', 'Amplifier & Feedback', ['Amplifier', 'Feedback']],
    ['filterEnv', 'Filter Envelopes', ['Filter 1 Envelope', 'Filter 2 Envelope']], ['ampEnv', 'Amp Envelope', ['Amp Envelope']], ['env45', 'Envelopes 4 & 5', ['Envelope 4', 'Envelope 5']],
    ['lfo', 'LFOs', ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']], ['mod', 'Mod Matrix', [...GEN_MODS, 'Panel Modulation']], ['delays', 'Delays', ['Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'Delays']],
    ['keys', 'Keyboard & Clock', ['Keyboard', 'Clock']], ['arp', 'Arpeggiator', ['Arpeggiator']],
    ['seq', 'Sequencer', ['Sequencer', 'Sequencer Tracks', 'Step Values', 'Step Slews / Velocities', 'Step Ties', 'Step Rests', 'Track 1 Slews']],
  ].map(([key, label, groups]) => ({ key, label, groups })),
  discrete: (p) => !p.send && p.nrpn == null,
  shorter: true,
};
const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters & Envelopes' }, { key: 'mod', label: 'Modulation' }, { key: 'fx', label: 'Delays' },
  { key: 'seq', label: 'Keys, Arp & Sequencer' }, { key: 'steps', label: 'Steps' }];

// ------------------------------------------------------------------ globals: the 172 words; the global menu's, the calibration points, the hotkeys
const GLOBAL_COUNT = 172;
const gspec = (kind, a, b) => (kind === 'T' ? { options: a.map((t, v) => [v, t]) } : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const G_HELP = {
  'Scale (Alt Tuning)': 'Set on the Pro 2 (no NRPN). A tuning sent from the Alt Tunings page is selected too.', 'Arp Beat Sync': 'Set on the Pro 2 (no NRPN).',
  CV: 'Set on the Pro 2 (no NRPN).', Calibration: 'Written by Calibrate Sliders / Calibrate Wheels on the Pro 2; shown, not edited.',
};
export const GLOBALS = [
  ...GLOBAL_ROWS.map(([i, n, label, group, def, max, kind, a, b]) => {
    const spec = gspec(kind, a, b);
    const p = { key: `g${i}`, label, group, offset: i, size: 1, number: i, nrpn: n, ...spec };
    if (!spec.options) Object.assign(p, { min: 0, max, control: 'knob' });
    if (n == null) Object.assign(p, { readOnly: true, help: G_HELP[label] || G_HELP[group] });
    return { ...p, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
  }),
];
const { program: HK_PROG, bank: HK_BANK, sets: HK_SETS, keys: HK_KEYS, texts: HK_TEXT } = HOTKEYS;
for (let s = 0; s < HK_SETS; s++) {
  for (let k = 0; k < HK_KEYS; k++) {
    const i = 16 * s + k, pb = HK_PROG + i, bb = HK_BANK + i, group = `Hotkeys ${HK_TEXT.set} ${s + 1}`;
    GLOBALS.push({ key: `hk${s + 1}_${k + 1}b`, label: `${HK_TEXT.hotkey} ${k + 1} ${HK_TEXT.bank}`, group, offset: bb, size: 1, number: bb, nrpn: HOTKEYS.nrpn + 64 + i,
      options: BANKS.map(([b]) => [b, String(b + 1)]), get: (d) => d[bb], set: (d, v) => { d[bb] = v; } });
    GLOBALS.push({ key: `hk${s + 1}_${k + 1}p`, label: `${HK_TEXT.hotkey} ${k + 1} ${HK_TEXT.program}`, group, offset: pb, size: 1, number: pb, nrpn: HOTKEYS.nrpn + i,
      ...programList({ object: 'program', count: 99, label: (v) => String(v + 1).padStart(2, '0'), bankOf: (d) => d[bb] }), get: (d) => d[pb], set: (d, v) => { d[pb] = v; } });
  }
}
const G_LAYOUT = ['Tuning', 'MIDI', 'Arpeggiator', 'Panel', 'Pedals', 'Keyboard', 'CV', 'Calibration', ...Array.from({ length: HK_SETS }, (_, s) => `Hotkeys ${HK_TEXT.set} ${s + 1}`)].map((group) => ({ group }));

// ------------------------------------------------------------------ messages
const IDENT = dsiIdentity([ID], 'Pro 2');
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const requestHotkeys = () => [0xf0, DSI, ID, 0x5d, 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 0x7f, ...packMS(first(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(first(d)), 0xf7];
/** The hotkeys (5C): the 64 programs, then the 64 banks (globals 43-170). */
export const hotkeysFrame = (g) => [0xf0, DSI, ID, 0x5c, ...Array.from({ length: 128 }, (_, i) => g[HK_PROG + i] & 0x7f), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
// the reply holds each global word's low byte: a calibration point over 127 breaks it on the wire, so only globals
// 0-21 (before the first of them) are certain unless all 172 arrive
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + 22 + 1;
export const isHotkeys = (raw) => ours(raw) && raw[3] === 0x5c && raw.length === 4 + 128 + 1;
// The Pro 2's dump receiver (0x9D02D458) unpacks 1022 bytes and drops the last two (1022, 1023: track 16's steps 15-16
// slew / velocity / tie): its edit buffer keeps them. They go first by NRPN, so the dump and a stored program hold them.
const lastTwo = (data, ctx) => [...nrpn(ch(ctx), 1022, data[1022]), ...nrpn(ch(ctx), 1023, data[1023])];
/** The program as the Pro 2 takes it: clamped (0x9D02D9DC) and upgraded (0x9D025FD4) as its program load does. */
export const takeProgram = (d) => upgradeProgram(clampProgram(d));
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: takeProgram(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: takeProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Pro 2 program message.');
}
/** The globals reply into `base` (the editor's globals): all 172 when they all arrived, else globals 0-21. */
export function decodeGlobals(raw, base = initGlobals()) {
  const d = Uint8Array.from(base), n = raw.length - 5;
  d.set(raw.slice(4, 4 + (n >= GLOBAL_COUNT ? GLOBAL_COUNT : 22)));
  return d;
}
export const decodeHotkeys = (raw, base = initGlobals()) => { const d = Uint8Array.from(base); d.set(raw.slice(4, 4 + 128), HK_PROG); return d; };
export const nameOf = (d) => fullName(d);
export function setName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
const fullName = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();

/** The OS's Basic Program: every byte's default from its descriptor table (0x9D02D768). */
export function initProgram() {
  const d = Uint8Array.from(DESCRIPTOR.def.map((v) => v & 0xff));
  setName(d, NAME_DEFAULT);
  return d;
}
/** The globals' defaults; the hotkeys as the Pro 2 sets them up (0x9D02F154: set s holds bank s, programs 4s-4s+15). */
export function initGlobals() {
  const d = new Uint8Array(GLOBAL_COUNT);
  for (const [i, , , , def] of GLOBAL_ROWS) d[i] = def & 0xff;
  for (let s = 0; s < HK_SETS; s++) for (let k = 0; k < HK_KEYS; k++) { d[HK_BANK + 16 * s + k] = s; d[HK_PROG + 16 * s + k] = 4 * s + k; }
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-pro2")
const FAMILY = 'dsi-pro2';
const BY = (label, group) => MAIN_PARAMS.find((p) => p.label === label && p.group === group);
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const v = (label, group) => BY(label, group)?.get(d) ?? 0;
  const osc = [1, 2, 3, 4].map((n) => ({ n, shape: v('Shape', `Oscillator ${n}`), level: v('Level', `Oscillator ${n}`) })).filter((o) => o.shape && o.level)
    .map((o) => ({ wave: [null, 'saw', 'saw', 'pulse', 'triangle', 'sine'][o.shape] || (o.shape >= 30 ? 'noise' : 'wavetable'), level: u(o.level, 127),
      coarse: v('Pitch', `Oscillator ${o.n}`) - 24, fine: v('Fine Tune', `Oscillator ${o.n}`) - 50 }));
  const env = (g) => ({ attack: u(v('Attack', g), 127), decay: u(v('Decay', g), 127), sustain: u(v('Sustain', g), 127), release: u(v('Release', g), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: fullName(d),
    voice: { mode: v('Key Assign', 'Keyboard') === 3 ? 'poly' : 'mono' }, osc,
    filter: { type: 'lpf', cutoff: u(v('Frequency', 'Filter 1'), 164), resonance: u(v('Resonance', 'Filter 1'), 127), envDepth: (v('Amount', 'Filter 1 Envelope') - 127) / 127, env: env('Filter 1 Envelope') },
    amp: { level: u(v('Program Volume', 'Amplifier'), 127), env: env('Amp Envelope') },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (label, group, x, what) => { const p = BY(label, group); if (!p || !Number.isFinite(x)) return; const max = p.options ? p.options.length - 1 : p.max; p.set(d, Math.max(0, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 4);
  [1, 2, 3, 4].forEach((n, i) => {
    const o = oscs[i];
    if (!o) { set('Level', `Oscillator ${n}`, 0); return; }
    set('Shape', `Oscillator ${n}`, { saw: 1, pulse: 3, square: 3, triangle: 4, sine: 5 }[o.wave] ?? 1, `oscillator ${n}`);
    set('Level', `Oscillator ${n}`, (o.level ?? 1) * 127);
    const p = pitchOf(o);
    if (p.coarse != null) set('Pitch', `Oscillator ${n}`, 24 + p.coarse);
    if (p.fine != null) set('Fine Tune', `Oscillator ${n}`, 50 + p.fine);
  });
  const f = c.filter || {};
  set('Frequency', 'Filter 1', (f.cutoff ?? 1) * 164, 'cutoff'); set('Resonance', 'Filter 1', (f.resonance ?? 0) * 127, 'resonance');
  if (f.envDepth != null) set('Amount', 'Filter 1 Envelope', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [g, e, w] of [['Filter 1 Envelope', f.env, 'filter'], ['Amp Envelope', c.amp?.env, 'amp']]) if (e) for (const s of ['Attack', 'Decay', 'Sustain', 'Release']) if (e[s.toLowerCase()] != null) set(s, g, e[s.toLowerCase()] * 127, `${w} ${s.toLowerCase()}`);
  if (c.amp?.level != null) set('Program Volume', 'Amplifier', c.amp.level * 127, 'level');
  if (c.voice?.mode === 'poly') { set('Key Assign', 'Keyboard', 3); r.approximated.push('poly -> paraphonic'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (TUNINGS.isTuning(b)) { TUNINGS.take(st, b, (v) => { st.globals[42] = v; }); return null; }
      if (isIdentityRequest(b)) return [IDENT.reply(0x7f, ID, 1, 4, 1)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      // the OS sends each global's low byte: a calibration point over 127 cuts the message there on the wire
      if (b[3] === 0x0e) { const n = st.globals.findIndex((x) => x > 127); return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals.slice(0, n < 0 ? GLOBAL_COUNT : n)), 0xf7]]; }
      if (b[3] === 0x5d) return [hotkeysFrame(st.globals)];
      if (isHotkeys(b)) st.globals = decodeHotkeys(b, st.globals);
      if (isProgram(b)) { const { bank, prog, data } = decodeProgram(b); st.slots.set(`${bank}:${prog}`, data); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const LAYOUT = ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'External Input', 'Character', 'Filters', 'Filter 1', 'Filter 2',
  'Amplifier', 'Feedback', 'Filter 1 Envelope', 'Filter 2 Envelope', 'Amp Envelope', 'Envelope 4', 'Envelope 5', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4',
  ...Array.from({ length: 16 }, (_, k) => `Mod ${k + 1}`), 'Panel Modulation', 'Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'Delays', 'Keyboard', 'Arpeggiator', 'Clock',
  'Sequencer', 'Sequencer Tracks', 'Program'].map((group) => ({ group }))
  .concat(['Step Values', 'Step Rests', 'Step Ties', 'Step Slews / Velocities', 'Track 1 Slews'].map((group) => ({ group, wide: true })));
const lanes = (kind) => ({
  wide: true,
  pattern: ({ params, data }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: Array.from({ length: 16 }, (_, k) => {
      const t = k + 1, ps = Array.from({ length: 16 }, (__, s) => params.find((p) => p.key === `t${t}s${s + 1}${kind}`));
      const note = data && isNoteTrack(data, k);
      return kind === 'v' ? { label: `Track ${t}`, kind: 'bar', min: 0, max: t === 1 ? 127 : 254, zero: t === 1 ? 0 : 127, steps: ps }
        : kind === 'slew' ? { label: `Track ${t} ${note ? '(velocity)' : '(slew)'}`, kind: 'bar', min: 0, max: 127, zero: 0, steps: ps }
          : { label: `Track ${t}`, kind: 'bar', min: 0, max: 1, zero: 0, names: kind === 'on' ? { 0: 'Play', 1: 'Rest' } : { 0: '-', 1: 'Tie' }, steps: ps };
    }),
  }),
});
const track1Slews = {
  wide: true,
  pattern: ({ params }) => ({
    length: 16, stepLabel: (i) => String(i + 1),
    lanes: [0, 1].map((h) => ({ label: h ? 'Steps 17-32 (32x8)' : 'Steps 1-16', kind: 'bar', min: 0, max: 127, zero: 0,
      steps: Array.from({ length: 16 }, (_, s) => params.find((p) => p.key === `n${16 * h + s + 1}slew`)) })),
  }),
};

const TUNINGS = dsiTunings({ unit: 'Pro 2', family: 'dsi-pro2-tuning',
  select: 'To play in equal temperament again, set Scale (Alt Tuning) to 1 in the Global menu of the Pro 2.' });

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 9', 'MIDI Sysex Enable'), dsiCable('MIDI Sysex Cable', 'MIDI Port or USB, the port in use', 'GLOBAL, item 10'),
    dsiParam('MIDI Param Receive', 'NRPN', 'GLOBAL, item 7'), dsiControl('MIDI Control Enable', 'GLOBAL, item 8')],
  coverage: 'Edits the Pro 2 programs live: every parameter, the 16-track sequencer as step grids and the name. Reads and stores the 792 programs. Also the globals and the 64 hotkeys. Writes the 16 user tunings. Checked with its own OS 1.4 in an emulator, not on hardware.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity: IDENT.describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || TUNINGS.isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || TUNINGS.isTuning(raw),
  skipOnSend: (raw) => TUNINGS.skip(raw),
  sendQuestion: (msgs) => TUNINGS.sendQuestion(msgs),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e, 0x5d].includes(raw[3]),
  describe: (raw) => {
    if (TUNINGS.isTuning(raw)) return TUNINGS.describe(raw);
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Pro 2 program ${progLabel(raw[4], raw[5])} ${fullName(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Pro 2 edit buffer ${fullName(decodeProgram(raw).data)}`;
    return { 0x05: 'Pro 2 program request', 0x06: 'Pro 2 edit buffer request', 0x0e: 'Pro 2 globals request', 0x0f: 'Pro 2 globals', 0x5d: 'Pro 2 hotkeys request', 0x5c: 'Pro 2 hotkeys' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: fullName(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (TUNINGS.isTuning(m)) return [TUNINGS.item(msgs, i)];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, layout: LAYOUT, sections: SECTIONS,
      name: fullName,
      nameField: { length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: fullName, set: (d, t) => setName(Uint8Array.from(d), t),
        send: (d, ctx) => Array.from({ length: NAME_LENGTH }, (_, i) => nrpn(ch(ctx), 480 + i, d[NAME_AT + i])).flat() },
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null ? null : nrpn(ch(ctx), p.nrpn, p.bitByte != null ? data[p.bitByte] : v)),
      sendAll: { label: 'Send to the edit buffer', build: (data, ctx) => [...lastTwo(data, ctx), editFrame(data)] },
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: { 'Step Values': lanes('v'), 'Step Rests': lanes('on'), 'Step Ties': lanes('tie'), 'Step Slews / Velocities': lanes('slew'), 'Track 1 Slews': track1Slews,
        'Sequencer Tracks': { note: 'In 32x8 (Length), tracks 9-16 are steps 17-32 of tracks 1-8.' } },
      slots: {
        label: 'Programs', banks: BANKS, count: 99, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => fullName(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => [...lastTwo(data, ctx), programFrame(data, b, i)],
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change). Banks 1-4 are user, 5-8 factory on the unit.',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    TUNINGS.object,
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT, init: initGlobals, params: GLOBALS, cols: 2, layout: G_LAYOUT, namesFrom: 'program',
      name: () => '',
      fetch: async (api) => {
        const g = await api.request(requestGlobals(), isGlobals, (raw) => decodeGlobals(raw, api.data ?? initGlobals()));
        return api.request(requestHotkeys(), isHotkeys, (raw) => decodeHotkeys(raw, g));
      },
      request: () => requestGlobals(), match: isGlobals, decode: (raw) => decodeGlobals(raw),
      sendParam: (p, v, data, ctx) => (p.nrpn != null ? nrpn(ch(ctx), p.nrpn, v) : null),
      sendAll: { label: 'Send the hotkeys', build: (data) => hotkeysFrame(data) },
      warning: () => 'The Pro 2 sends its globals on request and takes them as NRPN changes: each change here is sent as one. Its globals reply carries the calibration points as they are, so a reply cut short gives only the settings before them; the hotkeys come in a message of their own.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
    { label: 'Hotkeys', bytes: () => requestHotkeys(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 99 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
    { label: 'Hotkeys', bytes: () => requestHotkeys(), expect: 1, timeout: 3000, seconds: 0.1, accept: isHotkeys },
  ],
};

export const _test = { PROGRAM, STEP, stepAt, simulate, toCommon, fromCommon, GLOBAL_ROWS, MUTE_PARAMS };
