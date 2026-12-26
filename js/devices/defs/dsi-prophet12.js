// Dave Smith Instruments Prophet 12 (2013; keyboard and desktop module): a 12-voice hybrid polysynth with two layers
// (A / B: Stack or Split), four oscillators per voice with wave morphing, a lowpass and a highpass filter, four
// envelopes, four LFOs, sixteen mod slots, four delays, unison, an arpeggiator with locked notes; programs of 1024
// bytes (layer A's 512 then layer B's) in 8 banks of 99. Everything comes from its own Main OS 1.4.2.3 (a readable
// PIC32 image: re/sequential/prophet12) through the generated dsi-prophet12-data.js (tools/sequential/p12_extract.mjs):
// each byte's NRPN, range, default and the text the Prophet 12 shows for each value; the Operation Manual 1.0 names
// the parameters (where it differs, e.g. the name's NRPNs, BPM, the destinations 0-104, the OS is followed). What the
// OS does with what it receives (the format upgrade, the receive clamp, the setter's limits, the layer loads behind
// NRPN 500 / 501) was run in an emulator of the OS (tools/sequential/p12_emu.py, check_p12.mjs).
// docs/devices/dsi-prophet12.md.
//
// SysEx (F0 01 2A ...): 05 bank program request, 06 edit buffer request, 0E globals request, 5D playlist request; 02
// bank program <1171 packed>, 03 <1171> the edit buffer, 0F <26 bytes> the globals (OS 1.4: globals 0-20 and 30-34 one
// byte each), 5C <320> the playlist (both ways). F0 7E .. 08 01: a user tuning (taken, never sent; not in the manual: dsi-mts-tuning.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { DSI, packMS, unpackMS, nrpn, dsiIdentity, isIdentityRequest, named, pitchOf } from './dsi-common.js';
import { programList } from '../generic/program-list.js';
import { dsiLayers } from './dsi-layers.js';
import { LISTS, PROGRAM, NAME_DEFAULT, DESCRIPTOR, LIMITS, LAYER_LOAD_NRPNS } from './dsi-prophet12-data.js';
import { dsiSysex, dsiCable, dsiParam, dsiControl } from './unit-setup-common.js';
import { dsiTunings } from './dsi-mts-tuning.js';

export const ID = 0x2a;
export const PROGRAM_SIZE = 1024;
const NAME_AT = 402;
const NAME_LENGTH = 20;
const NAME_NRPN = 483;
/** Split Point and A / B Mode: one setting for the program; the OS's setter writes both layers' copies (0x9D0067C8). */
const A_ONLY = [424, 425];
const FORMAT_AT = 293, FORMAT = 3, BPM_AT = 256, LOCK_AT = 301, NOTE_AT = 306, VEL_AT = 338, STEPS = 32;
const LOADED = 435; // the program store keeps words 0-434 of each layer (zeros after them), the load reads them, the clamp checks them
const BANKS = Array.from({ length: 8 }, (_, b) => [b, `Bank ${b + 1}`]);
const progLabel = (b, i) => `${b + 1}-${String(i + 1).padStart(2, '0')}`;
const ch = (ctx) => ctx?.channel ?? 0;

// ------------------------------------------------------------------ what the OS does to a program it takes
/** The number of locked notes the arpeggiator plays: up to the last step with a note (0x9D033348). */
export const lockLength = (d, layer) => { let n = 0; for (let k = 0; k < STEPS; k++) if (!(d[512 * layer + NOTE_AT + k] & 0x80)) n = k + 1; return n; };
/** The format upgrade of the program load (0x9D002FDC, by word 293 of the layer; run on every load and received edit
 *  buffer, formats 0-2 -> 3), on 16-bit words as the OS keeps them. */
function upgradeLayer(w, layer) {
  const o = 512 * layer, v = w[o + FORMAT_AT];
  if (v < 2) {
    if (v === 0) {
      // a destination 41 (Pan): its amount turned around 255; for envelopes 3 and 4 the OS writes 174 / 175 (its loop
      // counter, 4, is still in the index), not their amounts 170 / 171
      for (let k = 0; k < 16; k++) if (w[o + 238 + k] === 41) w[o + 222 + k] = 255 - w[o + 222 + k];
      for (let k = 0; k < 4; k++) if (w[o + 144 + k] === 41) w[o + 140 + k] = 255 - w[o + 140 + k];
      if (w[o + 196] === 41) w[o + 174] = 255 - w[o + 174];
      if (w[o + 197] === 41) w[o + 175] = 255 - w[o + 175];
    }
    w[o + 167] = 64; w[o + 119] = 127; w[o + 116] = w[o + 117] = w[o + 118] = 127;
    for (let p = 120; p < 128; p++) w[o + p] = 0;
    w[o + 164] = w[o + 165] = w[o + 166] = 64;
    for (const p of [...Array.from({ length: 16 }, (_, k) => 238 + k), 144, 145, 146, 147, 196, 197]) if (w[o + p] > 24) w[o + p] += 1;
    for (let k = 0; k < STEPS; k++) { w[o + 370 + k] = 0; w[o + NOTE_AT + k] = 255; w[o + VEL_AT + k] = 0; }
    w[o + LOCK_AT] = 1; w[o + NOTE_AT] = 60; w[o + VEL_AT] = 100; w[o + 300] = 0;
  } else {
    // one delay filter: Lowpass mode keeps the highpass at 0, Highpass mode the lowpass at 127
    for (let k = 0; k < 4; k++) { if (w[o + 124 + k]) w[o + 116 + k] = 127; else w[o + 120 + k] = 0; }
    if (w[o + NOTE_AT] & 0x80) { w[o + NOTE_AT] = 60; w[o + VEL_AT] = 100; }
    if (w[o + LOCK_AT] === 0) w[o + LOCK_AT] = 1;
  }
  if (v < 3) {
    if (w[o + 259] === 1) w[o + 259] = 11;
    for (const p of [...Array.from({ length: 16 }, (_, k) => 238 + k), 144, 145, 146, 147, 196, 197]) {
      let x = w[o + p];
      if (x > 13) x += 1;
      if (x > 25) x += 4;
      if (x > 52) x += 1;
      w[o + p] = x;
    }
  }
  for (const l of [0, 1]) w[512 * l + LOCK_AT] = lockLength(w, l); // 0x9D0334AC for both layers
  w[o + FORMAT_AT] = FORMAT;
}
/** The receive clamp (0x9D00631C): words 0-434 of each layer over the maximum -> the default, BPM under 30 -> 120. */
function clampWords(w) {
  for (const o of [0, 512]) {
    for (let p = 0; p < LOADED; p++) if (w[o + p] > DESCRIPTOR.max[p]) w[o + p] = DESCRIPTOR.def[p];
    if (w[o + BPM_AT] < 30) w[o + BPM_AT] = 120;
  }
  return w;
}
const viaWords = (fn) => (d) => { const w = Uint16Array.from(d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE)); fn(w); for (let i = 0; i < PROGRAM_SIZE; i++) d[i] = w[i] & 0xff; return d; };
export const clampProgram = viaWords(clampWords);
/** Both layers upgraded, A then B (as the OS takes an edit buffer, 0x9D032C94). */
export const upgradeProgram = viaWords((w) => { upgradeLayer(w, 0); upgradeLayer(w, 1); });
/** An edit buffer as the Prophet 12 takes it (03, 0x9D032C94): upgraded, then clamped. */
export const takeProgram = viaWords((w) => { upgradeLayer(w, 0); upgradeLayer(w, 1); clampWords(w); });
/** A program as the Prophet 12 stores and loads it (02: clamped, stored, loaded 0x9D0034D4: upgraded, clamped again). */
export const takeStored = viaWords((w) => { clampWords(w); upgradeLayer(w, 0); upgradeLayer(w, 1); clampWords(w); });

// ------------------------------------------------------------------ parameters from the OS's tables
const valueSpec = (kind, a, b) => (kind === 'L' ? { options: LISTS[a].map((t, v) => [v, t.trim() || String(v)]) }
  : kind === 'o' ? { format: (v) => (v - a > 0 && b ? `+${v - a}` : String(v - a)) } : {});
const sectionOf = (group) => (/^(Oscillator|Character)/.test(group) ? 'osc'
  : /^(Lowpass|Highpass|Amplifier|Feedback|Filter Env|Amp Env|Envelope)/.test(group) ? 'filter'
    : /^(LFO|Mod |Panel)/.test(group) ? 'mod' : /^Delay/.test(group) ? 'fx' : group === 'Program' ? undefined : 'arp');
const HELP = {
  [FORMAT_AT]: 'The program format. The Prophet 12 brings older programs (below 3) up to date when it loads them; the editor does the same.',
  [LOCK_AT]: 'How many locked notes the arpeggiator plays: up to the last step that has a note. The Prophet 12 counts it from the notes; the editor does the same.',
  [BPM_AT]: '30-250: the Prophet 12 makes a lower value 30.',
  424: 'One split point for the whole program (both layers).',
  425: 'One setting for the whole program (both layers).',
  440: 'The Master Volume knob. The Prophet 12 does not store it with a program (a stored program has 0 here) and has no NRPN for it: shown, not sent.',
  441: 'The Prophet 12 does not store it with a program (a stored program has 0 here) and has no NRPN for it: shown, not sent.',
  442: 'The Prophet 12 does not store it with a program (a stored program has 0 here) and has no NRPN for it: shown, not sent.',
};
const NOTE_TEXTS = LISTS[PROGRAM.find(([b]) => b === NOTE_AT)[7]].slice(0, 128);
function layerParams(layer) {
  const o = 512 * layer;
  const out = [];
  for (const [byte, n, label, group, , max, kind, a, b] of PROGRAM) {
    if (layer && A_ONLY.includes(byte)) continue;
    const offset = o + byte, sec = sectionOf(group);
    const g = group === 'Arp Lock Notes' && layer ? 'Arp Lock Notes (B)' : group;
    const base = { group: g, offset, size: 1, number: offset, nrpn: n == null ? null : n + 512 * layer, ...(sec ? { section: `${layer ? 'b' : 'a'}${sec}` } : {}) };
    if (byte >= NOTE_AT && byte < NOTE_AT + STEPS) {
      // a locked note: bits 0-6 the note, bit 7 a rest ("*" on the Prophet 12, Insert / Delete Rest); NRPN sends the byte
      const step = byte - NOTE_AT + 1;
      out.push({ ...base, key: `${layer ? 'b' : 'a'}${byte}`, label: `Note ${step}`, bitByte: offset, options: NOTE_TEXTS.map((t, v) => [v, t]),
        get: (d) => d[offset] & 0x7f, set: (d, v) => { d[offset] = (d[offset] & 0x80) | (v & 0x7f); }, after: (d) => { d[o + LOCK_AT] = lockLength(d, layer); } });
      out.push({ ...base, key: `${layer ? 'b' : 'a'}${byte}r`, label: `Rest ${step}`, bitByte: offset, options: [[0, 'Note'], [1, 'Rest']], control: 'switch',
        get: (d) => (d[offset] >> 7) & 1, set: (d, v) => { d[offset] = (d[offset] & 0x7f) | (v ? 0x80 : 0); }, after: (d) => { d[o + LOCK_AT] = lockLength(d, layer); } });
      continue;
    }
    const spec = valueSpec(kind, a, b);
    const p = { ...base, key: `${layer ? 'b' : 'a'}${byte}`, label, ...spec };
    if (!spec.options) Object.assign(p, { min: LIMITS[byte]?.min ?? 0, max, control: 'knob' });
    if (HELP[byte]) p.help = HELP[byte];
    if (byte === FORMAT_AT || byte === LOCK_AT || byte === 440 || byte === 441 || byte === 442) p.readOnly = true;
    if (A_ONLY.includes(byte)) Object.assign(p, { get: (d) => d[byte], set: (d, v) => { d[byte] = v; d[512 + byte] = v; } });
    else Object.assign(p, { get: (d) => d[offset], set: (d, v) => { d[offset] = v; } });
    out.push(p);
  }
  return out;
}
export const PARAMS = [...layerParams(0), ...layerParams(1)];
// the Generator page (generic/generator.js): parts as the Program page's cards, for each layer (a parameter's section
// starts with its layer's letter), and Split Point / A / B Mode; values no NRPN carries (Wave Center, the sub octave
// of oscillators 2-4) are generated as lists, so the morpher sends the whole program once, half way, not at every step
const GEN_MODS = Array.from({ length: 16 }, (_, i) => `Mod ${i + 1}`);
const genLayerParts = (rows) => ['a', 'b'].flatMap((l) => rows.map(([key, label, groups]) => {
  const set = new Set(groups);
  return { key: `${l}${key}`, label: `${l.toUpperCase()} ${label}`, test: (p) => p.section?.[0] === l && set.has(p.group) };
}));
export const GENERATOR = {
  parts: [
    ...genLayerParts([
      ['osc', 'Oscillators', ['Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators']], ['character', 'Character', ['Character']],
      ['filters', 'Filters & Feedback', ['Lowpass Filter', 'Highpass Filter', 'Feedback']], ['amp', 'Amplifier', ['Amplifier']],
      ['env', 'Envelopes', ['Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Envelope 4']], ['lfo', 'LFOs', ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4']],
      ['mod', 'Mod Matrix', GEN_MODS], ['delays', 'Delays', ['Delay 1', 'Delay 2', 'Delay 3', 'Delay 4']], ['unison', 'Unison', ['Unison']],
      ['arp', 'Arpeggiator', ['Arpeggiator', 'Arp Lock Notes', 'Arp Lock Notes (B)']],
    ]),
    { key: 'layers', label: 'A / B Mode & Split', groups: ['Program'] },
  ],
  discrete: (p) => !p.send && p.nrpn == null,
  shorter: true,
};
const SECTIONS = ['a', 'b'].flatMap((l) => [['osc', 'Oscillators'], ['filter', 'Filters & Envelopes'], ['mod', 'Modulation'], ['fx', 'Delays'], ['arp', 'Unison & Arp']]
  .map(([k, label]) => ({ key: `${l}${k}`, label: `${l.toUpperCase()} ${label}` })));

// ------------------------------------------------------------------ globals: the reply holds 0-20 and 30-34
const G = (t) => named(t);
const PEDAL = G(['Breath Control; MIDI CC#2', 'Foot Controller; MIDI CC#4', 'Expression; MIDI CC#11', 'Master Volume', 'Lowpass Filter: Full Range', 'Lowpass Filter: Half Range']);
const GLOBAL_ROWS = [
  [0, 'transpose', 'Master Transpose', 'Tuning', [0, 24, (v) => (v === 12 ? '0' : v > 12 ? `+${v - 12}` : String(v - 12))]],
  [1, 'fine', 'Master Fine Tune', 'Tuning', [0, 100, (v) => (v === 50 ? '0' : v > 50 ? `+${v - 50}` : String(v - 50))]],
  [2, 'channel', 'MIDI Channel', 'MIDI', [[0, 'All'], ...Array.from({ length: 16 }, (_, c) => [c + 1, String(c + 1)])]],
  [3, 'clock', 'MIDI Clock', 'MIDI', G(['Off', 'Master', 'Slave', 'Slave Thru'])], [4, 'clockCable', 'MIDI Clock Cable', 'MIDI', G(['MIDI Port', 'USB'])],
  [5, 'paramSend', 'MIDI Param Send', 'MIDI', G(['Off', 'CC', 'NRPN'])], [6, 'paramRecv', 'MIDI Param Receive', 'MIDI', G(['Off', 'CC', 'NRPN'])],
  [7, 'ctrl', 'MIDI Control Enable', 'MIDI', G(['Off', 'On'])], [8, 'sysex', 'MIDI SysEx Enable', 'MIDI', G(['Off', 'On'])],
  [9, 'sysexCable', 'MIDI SysEx Cable', 'MIDI', G(['None', 'MIDI Port', 'USB'])], [10, 'midiOut', 'MIDI Out Select', 'MIDI', G(['Off', 'MIDI', 'USB', 'MIDI+USB'])],
  [11, 'local', 'Local Control', 'Global', G(['Off', 'On'])], [12, 'mono', 'Mono / Stereo', 'Global', G(['Stereo', 'Mono'])],
  [13, 'potMode', 'Pot Mode', 'Global', G(['Relative', 'Passthru', 'Jump'])], [14, 'sustainPol', 'Sustain Footswitch', 'Pedals', G(['Normally Open', 'Normally Closed'])],
  [15, 'sustainFn', 'Sustain Function', 'Pedals', G(['Sustain', 'Arp Hold On/Off'])], [16, 'pedal1', 'Pedal 1 Function', 'Pedals', PEDAL], [17, 'pedal2', 'Pedal 2 Function', 'Pedals', PEDAL],
  [18, 'at', 'Aftertouch Enable', 'Keyboard', G(['Off', 'On'])], [19, 'atCurve', 'Aftertouch Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])],
  [20, 'velCurve', 'Velocity Curve', 'Keyboard', G(['Curve 1', 'Curve 2', 'Curve 3', 'Curve 4'])],
  [21, 'multi', 'MIDI Multi Mode', 'MIDI', G(['Off', 'On'])], [22, 'screenSaver', 'Screen Saver', 'Global', G(['Off', 'On'])],
  [23, 'arpNotes', 'MIDI Arp Notes', 'MIDI', G(['Off', 'On'])], [24, 'progSend', 'MIDI Program Send', 'MIDI', G(['Off', 'On'])],
  [25, 'scale', 'Alt. Tuning Scale', 'Tuning', Array.from({ length: 17 }, (_, v) => [v, `${v + 1}.`])],
];
/** Reply position -> the OS's global: 0-20, then 30-34 (NRPN 1024-1044, 1045-1049). */
export const GLOBALS = GLOBAL_ROWS.map(([i, key, label, group, spec]) => {
  const p = { key, label, group, section: 'settings', offset: i, size: 1, number: i, nrpn: 1024 + i };
  const q = Array.isArray(spec[0]) ? { ...p, options: spec } : { ...p, min: spec[0], max: spec[1], control: 'knob', format: spec[2] };
  return { ...q, get: (d) => d[i], set: (d, v) => { d[i] = v; } };
});
const GLOBAL_COUNT = 26;

// ------------------------------------------------------------------ the playlist: 4 playlists x 10 sets x 4 programs
// "Hit bank select button to select Playlist", "Hit program select button 1-0 to assign to playlist set 1-10": entry
// 40 playlist + 4 set + program holds a bank (0-7) and a program (0-98) at 0xA0001674 (two bytes each), saved to the
// flash at 0xC7000 (0x9D0044A0); 5D asks for them, 5C <320> carries them both ways (0x9D030144 takes a bank over 8 or a
// program over 98 as 0). Kept on the Global page (device settings, as the Pro 2's hotkeys): its data after the 26 globals.
export const PLAYLIST_SIZE = 320;
const PL_AT = GLOBAL_COUNT;
const PL = { lists: 4, sets: 10, programs: 4 };
const plAt = (l, s, e) => 2 * (40 * l + 4 * s + e);
export const PLAYLIST = [];
for (let l = 0; l < PL.lists; l++) {
  for (let s = 0; s < PL.sets; s++) {
    for (let e = 0; e < PL.programs; e++) {
      const at = PL_AT + plAt(l, s, e), group = `Playlist ${l + 1} Set ${s + 1}`, section = `pl${l + 1}`;
      PLAYLIST.push({ key: `pl${l + 1}_${s + 1}_${e + 1}b`, label: `Program ${e + 1} Bank`, group, section, offset: at, size: 1, number: at, nrpn: null,
        options: BANKS.map(([b]) => [b, String(b + 1)]), get: (d) => d[at], set: (d, v) => { d[at] = v; } });
      PLAYLIST.push({ key: `pl${l + 1}_${s + 1}_${e + 1}p`, label: `Program ${e + 1}`, group, section, offset: at + 1, size: 1, number: at + 1, nrpn: null,
        ...programList({ object: 'program', count: 99, label: (v) => String(v + 1).padStart(2, '0'), bankOf: (d) => d[at] }), get: (d) => d[at + 1], set: (d, v) => { d[at + 1] = v; } });
    }
  }
}
/** The playlist as the Prophet 12 sets it up on an empty flash (0x9D002E94: playlist n's banks n - 1, programs counting 1-41). */
export function initPlaylist() {
  const d = new Uint8Array(PLAYLIST_SIZE);
  for (let i = 0; i < 160; i++) { d[2 * i] = Math.floor(i / 40); d[2 * i + 1] = i % 41; }
  return d;
}
/** The Global page's data: the 26 globals of the 0E reply (their defaults), then the playlist. */
export function initGlobals() {
  const d = new Uint8Array(GLOBAL_COUNT + PLAYLIST_SIZE);
  GLOBAL_ROWS.forEach(([i, , , , spec]) => { d[i] = Array.isArray(spec[0]) ? spec[0][0] : Math.round((spec[0] + spec[1]) / 2); });
  d.set(initPlaylist(), PL_AT);
  return d;
}

// ------------------------------------------------------------------ messages
const IDENT = dsiIdentity([ID], 'Prophet 12');
/** The identity reply of OS 1.4.2.3 (0x9D032C94): F0 7E ch 06 02 01 2A 01 00 00 01 04 02 F7, the version 1.4.2 as three bytes. */
const identityReply = (chn) => [0xf0, 0x7e, chn & 0x7f, 0x06, 0x02, DSI, ID, 0x01, 0x00, 0x00, 0x01, 0x04, 0x02, 0xf7];
const describeIdentity = (raw) => (IDENT.identity(raw) ? `Prophet 12 (main OS ${raw[10]}.${raw[11]}.${raw[12]})` : null);
const first = (d) => (d.subarray ? d.subarray(0, PROGRAM_SIZE) : d.slice(0, PROGRAM_SIZE));
export const requestProgram = (bank, prog) => [0xf0, DSI, ID, 0x05, bank & 7, prog & 0x7f, 0xf7];
export const requestEdit = () => [0xf0, DSI, ID, 0x06, 0xf7];
export const requestGlobals = () => [0xf0, DSI, ID, 0x0e, 0xf7];
export const requestPlaylist = () => [0xf0, DSI, ID, 0x5d, 0xf7];
export const playlistFrame = (d) => [0xf0, DSI, ID, 0x5c, ...Array.from(d.subarray ? d.subarray(0, PLAYLIST_SIZE) : d.slice(0, PLAYLIST_SIZE), (x) => x & 0x7f), 0xf7];
export const programFrame = (d, bank, prog) => [0xf0, DSI, ID, 0x02, bank & 7, prog & 0x7f, ...packMS(first(d)), 0xf7];
export const editFrame = (d) => [0xf0, DSI, ID, 0x03, ...packMS(first(d)), 0xf7];
const ours = (raw) => raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID && raw[raw.length - 1] === 0xf7;
export const isProgram = (raw) => ours(raw) && raw[3] === 0x02 && raw.length === 6 + 1171 + 1;
export const isEdit = (raw) => ours(raw) && raw[3] === 0x03 && raw.length === 4 + 1171 + 1;
export const isGlobals = (raw) => ours(raw) && raw[3] === 0x0f && raw.length >= 4 + GLOBAL_COUNT + 1;
export const isPlaylist = (raw) => ours(raw) && raw[3] === 0x5c && raw.length === 4 + PLAYLIST_SIZE + 1;
/** A playlist message as the Prophet 12 takes it: a bank over 8 or a program over 98 becomes 0 (0x9D030144). */
export const decodePlaylist = (raw) => Uint8Array.from(raw.slice(4, 4 + PLAYLIST_SIZE), (x, i) => ((i & 1 ? x > 98 : x > 8) ? 0 : x));
/** A program message as the Prophet 12 plays it: a stored program as its load takes it, an edit buffer as its receiver does. */
export function decodeProgram(raw) {
  if (isProgram(raw)) return { bank: raw[4], prog: raw[5], data: takeStored(unpackMS(raw.slice(6, -1), PROGRAM_SIZE)) };
  if (isEdit(raw)) return { data: takeProgram(unpackMS(raw.slice(4, -1), PROGRAM_SIZE)) };
  throw new Error('Not a Prophet 12 program message.');
}
/** A globals reply into the Global page's data (the playlist kept from `base`). */
export const decodeGlobals = (raw, base = initGlobals()) => { const d = Uint8Array.from(base); d.set(raw.slice(4, 4 + GLOBAL_COUNT), 0); return d; };
/** A playlist message into the Global page's data (the globals kept from `base`). */
export const decodePlaylistInto = (raw, base = initGlobals()) => { const d = Uint8Array.from(base); d.set(decodePlaylist(raw), PL_AT); return d; };
const nameIn = (d, layer) => String.fromCharCode(...Array.from(d.subarray(512 * layer + NAME_AT, 512 * layer + NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setName(d, text, layer = 0) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[512 * layer + NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
export const nameOf = (d) => nameIn(d, 0);

/** The OS's Basic Program: each byte's default from its descriptor table, in both layers (0x9D005F7C writes 0-434). */
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (const layer of [0, 1]) for (let p = 0; p < LOADED; p++) d[512 * layer + p] = DESCRIPTOR.def[p];
  setName(d, NAME_DEFAULT, 0); setName(d, NAME_DEFAULT, 1);
  return d;
}

// ------------------------------------------------------------------ translator (family "dsi-prophet12"): layer A
const FAMILY = 'dsi-prophet12';
const BY = (label, group) => PARAMS.find((p) => p.label === label && p.group === group && p.offset < 512);
const u = (n, max) => Math.round((n / max) * 1000) / 1000;
function toCommon(d) {
  const v = (label, group) => BY(label, group)?.get(d) ?? 0;
  const osc = [1, 2, 3, 4].map((n) => ({ n, shape: v('Shape', `Oscillator ${n}`), level: v('Level', `Oscillator ${n}`) })).filter((o) => o.shape && o.level)
    .map((o) => ({ wave: [null, 'saw', 'pulse', 'triangle', 'sine'][o.shape] || (o.shape >= 17 ? 'noise' : 'wavetable'), level: u(o.level, 127),
      coarse: v('Pitch', `Oscillator ${o.n}`) - 24, fine: v('Fine Tune', `Oscillator ${o.n}`) - 50 }));
  const env = (g) => ({ attack: u(v('Attack', g), 127), decay: u(v('Decay', g), 127), sustain: u(v('Sustain', g), 127), release: u(v('Release', g), 127) });
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: v('Unison', 'Unison') ? 'mono' : 'poly' }, osc,
    filter: { type: 'lpf', slope: v('Poles', 'Lowpass Filter') ? 24 : 12, cutoff: u(v('Frequency', 'Lowpass Filter'), 164), resonance: u(v('Resonance', 'Lowpass Filter'), 127),
      envDepth: (v('Amount', 'Filter Envelope') - 127) / 127, env: env('Filter Envelope') },
    amp: { level: u(v('Program Volume', 'Amplifier'), 127), env: env('Amp Envelope') },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}
function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) { d.set(fromBase64(c.extra.program).subarray(0, PROGRAM_SIZE)); r.mapped.push('the whole program (same family)'); return { data: d, report: r }; }
  const set = (label, group, x, what) => { const p = BY(label, group); if (!p || !Number.isFinite(x)) return; const lo = p.options ? 0 : p.min, max = p.options ? p.options.length - 1 : p.max; p.set(d, Math.max(lo, Math.min(max, Math.round(x)))); if (what) r.mapped.push(what); };
  if (c.name) setName(d, c.name);
  const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 4);
  [1, 2, 3, 4].forEach((n, i) => {
    const o = oscs[i];
    if (!o) { set('Level', `Oscillator ${n}`, 0); return; }
    set('Shape', `Oscillator ${n}`, { saw: 1, pulse: 2, square: 2, triangle: 3, sine: 4 }[o.wave] ?? 1, `oscillator ${n}`);
    set('Level', `Oscillator ${n}`, (o.level ?? 1) * 127);
    const p = pitchOf(o);
    if (p.coarse != null) set('Pitch', `Oscillator ${n}`, 24 + p.coarse);
    if (p.fine != null) set('Fine Tune', `Oscillator ${n}`, 50 + p.fine);
  });
  const f = c.filter || {};
  set('Frequency', 'Lowpass Filter', (f.cutoff ?? 1) * 164, 'cutoff'); set('Resonance', 'Lowpass Filter', (f.resonance ?? 0) * 127, 'resonance');
  if (f.slope) set('Poles', 'Lowpass Filter', f.slope >= 24 ? 1 : 0);
  if (f.envDepth != null) set('Amount', 'Filter Envelope', 127 + f.envDepth * 127, 'filter envelope depth');
  for (const [g, e, w] of [['Filter Envelope', f.env, 'filter'], ['Amp Envelope', c.amp?.env, 'amp']]) if (e) for (const s of ['Attack', 'Decay', 'Sustain', 'Release']) if (e[s.toLowerCase()] != null) set(s, g, e[s.toLowerCase()] * 127, `${w} ${s.toLowerCase()}`);
  if (c.amp?.level != null) set('Program Volume', 'Amplifier', c.amp.level * 127, 'level');
  if (c.voice?.mode === 'mono') { set('Unison', 'Unison', 1); r.mapped.push('mono (unison)'); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ demo mode
function simulate() {
  const st = { edit: initProgram(), slots: new Map(), globals: initGlobals() };
  const slot = (b, p) => st.slots.get(`${b}:${p}`) || (() => { const d = initProgram(); setName(d, `Program ${progLabel(b, p)}`); return d; })();
  return {
    state: st,
    handle(b) {
      if (TUNINGS.isTuning(b)) { TUNINGS.take(st, b, (v) => { st.globals[25] = v; }); return null; }
      if (isIdentityRequest(b)) return [identityReply(0x7f)];
      if (!ours(b)) return null;
      if (b[3] === 0x05) return [programFrame(slot(b[4], b[5]), b[4], b[5])];
      if (b[3] === 0x06) return [editFrame(st.edit)];
      if (b[3] === 0x0e) return [[0xf0, DSI, ID, 0x0f, ...Array.from(st.globals.subarray(0, GLOBAL_COUNT), (x) => x & 0x7f), 0xf7]];
      if (b[3] === 0x5d) return [playlistFrame(st.globals.subarray(PL_AT))];
      if (isPlaylist(b)) st.globals = decodePlaylistInto(b, st.globals);
      if (isProgram(b)) { const d = clampProgram(unpackMS(b.slice(6, -1), PROGRAM_SIZE)); for (const o of [0, 512]) d.fill(0, o + LOADED, o + 512); st.slots.set(`${b[4]}:${b[5]}`, d); }
      if (isEdit(b)) st.edit = decodeProgram(b).data;
      return null;
    },
  };
}

const GROUPS = ['Program', 'Oscillator 1', 'Oscillator 2', 'Oscillator 3', 'Oscillator 4', 'Oscillators', 'Character', 'Lowpass Filter', 'Highpass Filter', 'Amplifier', 'Feedback',
  'Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Envelope 4', 'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', ...Array.from({ length: 16 }, (_, k) => `Mod ${k + 1}`), 'Panel Modulation',
  'Delay 1', 'Delay 2', 'Delay 3', 'Delay 4', 'Unison', 'Arpeggiator'];
const lockNotes = (suffix, layer) => ({
  wide: true,
  note: 'A rest is shown as * on the Prophet 12 (Insert / Delete Rest). The arpeggiator plays the steps up to the last note; the velocity is 1-127.',
  pattern: ({ params, data }) => {
    const at = (kind, s) => params.find((p) => p.group === `Arp Lock Notes${suffix}` && p.label === `${kind} ${s + 1}`);
    return {
      length: STEPS, end: data ? Math.max(1, lockLength(data, layer)) : STEPS, stepLabel: (i) => String(i + 1),
      lanes: [
        { label: 'Note', kind: 'bar', min: 0, max: 127, zero: 0, names: NOTE_TEXTS, steps: Array.from({ length: STEPS }, (_, s) => at('Note', s)) },
        { label: 'Rest', kind: 'bar', min: 0, max: 1, zero: 0, names: { 0: '-', 1: 'Rest' }, steps: Array.from({ length: STEPS }, (_, s) => at('Rest', s)) },
        { label: 'Velocity', kind: 'bar', min: 1, max: 127, zero: 0, steps: Array.from({ length: STEPS }, (_, s) => at('Velocity', s)) },
      ],
    };
  },
});
const DELAY_NOTE = 'One filter per delay: when the Prophet 12 loads the program, Lowpass mode sets its highpass to 0 and Highpass mode its lowpass to 127.';
/** NRPNs the Prophet 12 takes as "load a layer" (500 / 501 for A, 1012 / 1013 for B) before its parameter table: the
 *  name's characters 18-19 have them, so a change there goes with the whole edit buffer. */
const LAYER_LOADS = [0, 1].flatMap((l) => LAYER_LOAD_NRPNS.map((n) => n + 512 * l));
const nameBox = (label, layer) => ({
  label, length: NAME_LENGTH, help: '20 characters, ASCII 32-126', get: (d) => nameIn(d, layer), set: (d, t) => setName(Uint8Array.from(d), t, layer),
  send: (d, ctx, before) => {
    const at = (i) => 512 * layer + NAME_AT + i;
    const changed = Array.from({ length: NAME_LENGTH }, (_, i) => i).filter((i) => !before || before[at(i)] !== d[at(i)]);
    if (changed.some((i) => LAYER_LOADS.includes(NAME_NRPN + 512 * layer + i))) return [editFrame(d)];
    return changed.flatMap((i) => nrpn(ch(ctx), NAME_NRPN + 512 * layer + i, d[at(i)]));
  },
});

const TUNINGS = dsiTunings({ unit: 'Prophet 12', family: 'dsi-prophet12-tuning',
  select: 'To play in equal temperament again, set Alt. Tuning Scale to 1 on the Global page.' });

/** The layers' words 0-421, as the OS copies (0x9D006220), swaps (0x9D006264) and loads them (0x9D0034D4). */
export const LAYERS = dsiLayers({ size: 512, keep: (w) => w >= 422, unit: 'Prophet 12', banks: BANKS, count: 99, place: progLabel });

export default {
  simulate,
  unitSetup: [dsiSysex('GLOBAL, item 8', 'MIDI SysEx Enable'), dsiCable('MIDI SysEx Cable', 'MIDI Port or USB, the port in use', 'GLOBAL, item 9'),
    dsiParam('MIDI Param Receive', 'NRPN', 'GLOBAL, item 6'), dsiControl('MIDI Control Enable', 'GLOBAL, item 7')],
  coverage: 'Edits the Prophet 12 programs live: both layers, every named byte. Reads and stores the 792 programs, the globals and the playlist. Writes the 16 user tunings. Checked with its own OS 1.4.2.3 in an emulator, not on hardware.',
  sysex: { manufacturer: [DSI], deviceIdDefault: 0 },
  identity: IDENT.identity,
  describeIdentity,
  minGap: 15,
  recognise: (raw) => isProgram(raw) || isEdit(raw) || TUNINGS.isTuning(raw),
  isOwn: (raw) => (raw?.[0] === 0xf0 && raw[1] === DSI && raw[2] === ID) || TUNINGS.isTuning(raw),
  skipOnSend: (raw) => TUNINGS.skip(raw),
  sendQuestion: (msgs) => TUNINGS.sendQuestion(msgs),
  isRequest: (raw) => ours(raw) && [0x05, 0x06, 0x0e, 0x5d].includes(raw[3]),
  describe: (raw) => {
    if (TUNINGS.isTuning(raw)) return TUNINGS.describe(raw);
    if (!ours(raw)) return null;
    if (isProgram(raw)) return `Prophet 12 program ${progLabel(raw[4], raw[5])} ${nameOf(decodeProgram(raw).data)}`;
    if (isEdit(raw)) return `Prophet 12 edit buffer ${nameOf(decodeProgram(raw).data)}`;
    return { 0x05: 'Prophet 12 program request', 0x06: 'Prophet 12 edit buffer request', 0x0e: 'Prophet 12 globals request', 0x0f: 'Prophet 12 globals',
      0x5d: 'Prophet 12 playlist request', 0x5c: 'Prophet 12 playlist' }[raw[3]] ?? null;
  },
  libraryItems: (msgs) => msgs.flatMap((m, i) => {
    if (isProgram(m) || isEdit(m)) { const r = decodeProgram(m); return [{ key: String(i), label: r.bank != null ? `Program ${progLabel(r.bank, r.prog)}` : 'Edit buffer', name: nameOf(r.data), object: 'program', data: r.data, msgs: [m] }]; }
    if (TUNINGS.isTuning(m)) return [TUNINGS.item(msgs, i)];
    return [];
  }),
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, init: initProgram, params: PARAMS, cols: 3, sections: SECTIONS,
      layout: GROUPS.map((group) => ({ group })).concat(['Arp Lock Notes', 'Arp Lock Notes (B)'].map((group) => ({ group, wide: true }))),
      name: nameOf,
      nameField: [nameBox('Name', 0), nameBox('Layer B name', 1)],
      request: () => requestEdit(), match: isEdit, decode: (raw) => decodeProgram(raw).data,
      sendParam: (p, v, data, ctx) => (p.nrpn == null || p.readOnly ? null : nrpn(ch(ctx), p.nrpn, p.bitByte != null ? data[p.bitByte] : v)),
      sendAll: { label: 'Send to the edit buffer', build: (data) => editFrame(data) },
      actions: LAYERS.actions,
      toSyx: (data) => editFrame(data),
      fromSyx: (msgs) => { for (const m of msgs) if (isProgram(m) || isEdit(m)) return decodeProgram(m).data; return null; },
      groupInfo: {
        'Arp Lock Notes': lockNotes('', 0), 'Arp Lock Notes (B)': lockNotes(' (B)', 1),
        Program: { note: 'Layer B plays in Stack and Split (A / B Mode).' },
        ...Object.fromEntries([1, 2, 3, 4].map((k) => [`Delay ${k}`, { note: DELAY_NOTE }])),
      },
      slots: {
        label: 'Programs', banks: BANKS, count: 99, slotLabel: progLabel, needs: 'reply',
        fetch: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => decodeProgram(raw).data),
        fetchName: (api, b, i) => api.request(requestProgram(b, i), (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, (raw) => nameOf(decodeProgram(raw).data)),
        store: (b, i, ctx, data) => programFrame(data, b, i),
        recall: (b, i, ctx) => [[0xb0 | (ch(ctx) & 15), 0x20, b], [0xc0 | (ch(ctx) & 15), i]],
        writable: () => true,
        note: () => 'Edit reads a program; Store writes the editor\'s program into the slot; Play selects it (bank select CC 32, then the program change).',
      },
      toCommon, fromCommon,
      generator: GENERATOR,
    },
    TUNINGS.object,
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_COUNT + PLAYLIST_SIZE, init: initGlobals, params: [...GLOBALS, ...PLAYLIST], cols: 2, namesFrom: 'program',
      sections: [{ key: 'settings', label: 'Settings' }, ...Array.from({ length: PL.lists }, (_, l) => ({ key: `pl${l + 1}`, label: `Playlist ${l + 1}` }))],
      layout: [...['Tuning', 'MIDI', 'Global', 'Pedals', 'Keyboard'].map((group) => ({ group })),
        ...Array.from({ length: PL.lists * PL.sets }, (_, i) => ({ group: `Playlist ${Math.floor(i / PL.sets) + 1} Set ${(i % PL.sets) + 1}` }))],
      name: () => '',
      fetch: async (api) => {
        const g = await api.request(requestGlobals(), isGlobals, (raw) => decodeGlobals(raw, api.data ?? initGlobals()));
        return api.request(requestPlaylist(), isPlaylist, (raw) => decodePlaylistInto(raw, g));
      },
      request: () => requestGlobals(), match: isGlobals, decode: (raw) => decodeGlobals(raw),
      // the MIDI channel: value LSB (CC 38) before MSB (CC 6). The Prophet 12 takes a value at CC 6 with the last LSB it
      // had (0x9D02B90C); a stale channel there would make it ignore the CC 38 that follows on the old channel
      sendParam: (p, v, data, ctx) => { if (p.nrpn == null) return null; const m = nrpn(ch(ctx), p.nrpn, v); return p.number === 2 ? [m[0], m[1], m[3], m[2]] : m; },
      sendAll: { label: 'Send the playlist', build: (data) => playlistFrame(data.subarray(PL_AT)) },
      warning: () => 'The Prophet 12 sends its globals on request and takes them as NRPN changes: each change here is sent as one. The playlist goes as a whole: Send the playlist writes all four, and the Prophet 12 saves them at once.',
    },
  ],
  requests: [
    { label: 'Edit buffer', bytes: () => requestEdit(), needs: 'reply' },
    { label: 'Globals', bytes: () => requestGlobals(), needs: 'reply' },
    { label: 'Playlist', bytes: () => requestPlaylist(), needs: 'reply' },
  ],
  fullDump: [
    ...BANKS.flatMap(([b, label]) => Array.from({ length: 99 }, (_, i) => ({ label: `Program ${progLabel(b, i)}`, bytes: () => requestProgram(b, i), expect: 1, timeout: 3000, seconds: 0.2,
      accept: (raw) => isProgram(raw) && raw[4] === b && raw[5] === i, entry: label }))),
    { label: 'Globals', bytes: () => requestGlobals(), expect: 1, timeout: 3000, seconds: 0.1, accept: isGlobals },
    { label: 'Playlist', bytes: () => requestPlaylist(), expect: 1, timeout: 3000, seconds: 0.2, accept: isPlaylist },
  ],
};

export const _test = { A_ONLY, GLOBAL_ROWS, simulate, toCommon, fromCommon, identityReply, LAYER_LOADS };
