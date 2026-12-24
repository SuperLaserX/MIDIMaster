// Nord Lead (OS 2.70), Nord Lead 2 (OS 1.04) and Nord Lead 2X: one family, one SysEx model (F0 33 <ID> 04 <type> <spec>
// <data as nibbles, low first> F7; the ID is the Global MIDI Channel). A program is 66 bytes, a percussion kit eight of
// them, a performance four plus the settings of its slots (354 bytes; 352 on the Nord Lead: no keyboard split).
//
// Everything here was read off the units' own OSes, run in tools/clavia/lab.mjs (MC68331 board emulator): value lists
// from the panel's lamps and display, ranges from the controllers' clamps, performance bytes from the Shift menus.
// What the OS does and its manual does not say (docs/devices/clavia-nordlead.md has the evidence):
//   - A program or kit dump of types 1-4 goes to the bank the active slot has now, whatever its type says. The 2X also
//     takes 33-36 (bank 0-3) and 3D (user performance), which name the place: used here. The Nord Lead and Nord Lead 2 have no such type:
//     the bank is chosen first through the performance edit buffer (its bytes 332-335), which needs no MIDI channel.
//   - On the 2X, types 5-0A are stores too: the manual's request 0A would overwrite a program. Never sent.
//   - The Nord Lead and Nord Lead 2 answer a request for a program of any bank with type 1: only the question tells the bank.
//   - An edit buffer request answers with a kit or a program by what the SELECTED slot (byte 322) holds, whichever slot it
//     asks for. A program is therefore read from the performance edit buffer, which always holds the four of them.
//   - A request for a stored kit sends rubbish on all three: kits are read by putting one in slot A, selected (performance
//     edit buffer, bytes 322, 328 and 332), and asking for the slot's edit buffer; what the slots held is put back.
//   - A performance edit buffer loads the kits of its slots from memory again: unsaved kit edits are read first and sent back.
//   - On the Nord Lead 2, performances F4-F6 and programs 1.1-1.11 share the same card memory: storing one spoils the other.
//   - Memory keeps the envelope times in steps of 2, and on the Nord Lead 2 and 2X the portamento time in steps of 16.
import { programChoices } from '../generic/program-list.js';
import { nordTranslator, convertPatch } from './clavia-nordlead-translate.js';

export const PATCH = 66;
export const KIT = 8 * PATCH;
const KIT_FIRST = 99; // program numbers 99-108 are the kits P0-P9
const SLOTS = ['A', 'B', 'C', 'D'];
const range = (n) => Array.from({ length: n }, (_, i) => i);
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);

/** What differs between the three. */
export const MODELS = {
  nl1: { id: 'clavia-nordlead1', name: 'Nord Lead', key: 'nl1', perf: 352, edit: 0x0a, bank: 0x0b, card: true, gen: 1 },
  nl2: { id: 'clavia-nordlead2', name: 'Nord Lead 2', key: 'nl2', perf: 354, edit: 0x0a, bank: 0x0b, card: true, gen: 2 },
  nl2x: { id: 'clavia-nordlead2x', name: 'Nord Lead 2X', key: 'nl2x', perf: 354, edit: 0x0e, bank: 0x0f, card: false, gen: 2 },
};

// ------------------------------------------------------------------ messages
export const nibbles = (d) => { const o = []; for (const v of d) o.push(v & 15, (v >> 4) & 15); return o; };
export const bytesOf = (m) => { const n = (m.length - 7) >> 1; const o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = (m[6 + 2 * i] & 15) | ((m[7 + 2 * i] & 15) << 4); return o; };
const idOf = (ctx) => (ctx?.deviceId ?? 15) & 15;
export const frame = (id, type, spec, data = []) => [0xf0, 0x33, id, 0x04, type, spec, ...nibbles(data), 0xf7];
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x33 && raw[2] < 16 && raw[3] === 0x04 && raw[raw.length - 1] === 0xf7;
const LEN = (n) => 7 + 2 * n;
export const isPatch = (raw) => isOurs(raw) && raw.length === LEN(PATCH);
export const isKit = (raw) => isOurs(raw) && raw.length === LEN(KIT);
export const isPerf = (raw) => isOurs(raw) && (raw.length === LEN(354) || raw.length === LEN(352));

// ------------------------------------------------------------------ the 66 bytes of a program
/** Controller -> byte, the same on all three (read off the OS: a controller to each number, then the edit buffer). */
export const CC_BYTE = {
  5: 16, 7: 17, 8: 2, 15: 58, 16: 60, 17: 64, 18: 59, 19: 21, 20: 56, 21: 57, 22: 22, 23: 23, 24: 65, 25: 24, 26: 18, 27: 19, 28: 61, 29: 20, 30: 50, 31: 51,
  33: 1, 34: 54, 35: 52, 36: 13, 37: 14, 38: 8, 39: 9, 40: 10, 41: 11, 42: 4, 43: 5, 44: 53, 45: 63, 46: 55, 65: 62, 70: 7, 72: 15, 73: 12, 74: 3, 78: 0, 79: 6,
};
const BYTE_CC = new Map(Object.entries(CC_BYTE).map(([cc, b]) => [b, Number(cc)]));
const CC_DIST = 80; // filter distortion (byte 52 bit 4), Nord Lead 2 and 2X

const ARP = [[0, 'Arpeggio Down'], [1, 'Arpeggio Up'], [2, 'Arpeggio Up/Down'], [3, 'LFO: Amp'], [4, 'LFO: Osc 1+2'], [5, 'Arpeggio Random'], [6, 'Echo']];
const isArp = (v) => v <= 2 || v === 5;
/** Octaves of the arpeggio by the range byte (the notes the OS sends: steps at 1, 32, 64, 102). */
export const arpOctaves = (v) => (v < 1 ? 0 : v < 32 ? 1 : v < 64 ? 2 : v < 102 ? 3 : 4);
const signed = (v) => (v > 0 ? `+${v}` : String(v));

const KNOBS = [ // byte, key, label, group, amount label
  [0, 'osc2Semi', 'Semitones', 'Oscillator 2', 'Osc 2 Semitones'], [1, 'osc2Fine', 'Fine Tune', 'Oscillator 2', 'Osc 2 Fine Tune'],
  [2, 'mix', 'Osc Mix', 'Oscillators', 'Osc Mix'], [3, 'cutoff', 'Frequency', 'Filter', 'Filter Frequency'], [4, 'resonance', 'Resonance', 'Filter', 'Resonance'],
  [5, 'filterEnv', 'Envelope Amount', 'Filter', 'Filter Envelope Amount'], [6, 'pw', 'Pulse Width', 'Oscillators', 'Pulse Width'], [7, 'fm', 'FM Amount', 'Oscillator 1', 'FM Amount'],
  [8, 'fAttack', 'Attack', 'Filter Envelope', 'Filter Attack'], [9, 'fDecay', 'Decay', 'Filter Envelope', 'Filter Decay'], [10, 'fSustain', 'Sustain', 'Filter Envelope', 'Filter Sustain'],
  [11, 'fRelease', 'Release', 'Filter Envelope', 'Filter Release'], [12, 'aAttack', 'Attack', 'Amplifier Envelope', 'Amp Attack'], [13, 'aDecay', 'Decay', 'Amplifier Envelope', 'Amp Decay'],
  [14, 'aSustain', 'Sustain', 'Amplifier Envelope', 'Amp Sustain'], [15, 'aRelease', 'Release', 'Amplifier Envelope', 'Amp Release'],
  [16, 'portamento', 'Portamento', 'Voice', 'Portamento'], [17, 'gain', 'Gain', 'Amplifier Envelope', 'Gain'],
  [18, 'mAttack', 'Attack', 'Modulation Envelope', 'Mod Env Attack'], [19, 'mDecay', 'Decay', 'Modulation Envelope', 'Mod Env Decay'], [20, 'mAmount', 'Amount', 'Modulation Envelope', 'Mod Env Amount'],
  [21, 'lfo1Rate', 'Rate', 'LFO 1', 'LFO 1 Rate'], [22, 'lfo1Amount', 'Amount', 'LFO 1', 'LFO 1 Amount'],
  [23, 'lfo2Rate', 'Rate', 'LFO 2 / Arpeggio', 'LFO 2 Rate'], [24, 'lfo2Amount', 'Amount / Range', 'LFO 2 / Arpeggio', 'LFO 2 Amount'],
];
const MORPH = 'Velocity / Mod Wheel Amounts';
export const PATCH_GROUPS = ['Oscillator 1', 'Oscillator 2', 'Oscillators', 'Filter', 'Filter Envelope', 'Amplifier Envelope', 'Modulation Envelope', 'LFO 1', 'LFO 2 / Arpeggio', 'Voice', MORPH];

/** The parameters of one program at byte `at` of an object. */
export function patchParams(M, { at = 0, suffix = '', section = 'sound', morph = 'morph', hidden = null } = {}) {
  const two = M.gen === 2;
  const sel = [
    [50, 'osc1Wave', 'Waveform', 'Oscillator 1', named(['Pulse', 'Sawtooth', 'Triangle', ...(two ? ['Sine'] : [])])],
    [51, 'osc2Wave', 'Waveform', 'Oscillator 2', named(['Pulse', 'Sawtooth', 'Triangle', 'Noise'])],
    [52, 'sync', 'Sync', 'Oscillator 2', OFF_ON, { shift: 0, bits: 1 }],
    ...(two ? [[52, 'ring', 'Ring Modulation', 'Oscillator 2', OFF_ON, { shift: 1, bits: 1 }], [52, 'distortion', 'Distortion', 'Filter', OFF_ON, { shift: 4, bits: 1 }]] : []),
    [53, 'filterType', 'Filter Type', 'Filter', named(['Low pass 12 dB', 'Low pass 24 dB', 'High pass 24 dB', 'Band pass', 'Notch + low pass'])],
    [54, 'osc2Track', 'Keyboard Track', 'Oscillator 2', OFF_ON],
    [55, 'filterTrack', 'Keyboard Track', 'Filter', two ? named(['Off', '1/3', '2/3', 'Full']) : OFF_ON],
    [56, 'lfo1Wave', 'Waveform', 'LFO 1', named(['Random', 'Sawtooth', 'Triangle', ...(two ? ['Square', 'Soft random'] : [])])],
    [57, 'lfo1Dest', 'Destination', 'LFO 1', named(['Pulse Width', 'Filter', 'Osc 2', 'Osc 1+2', ...(two ? ['FM'] : [])])],
    [58, 'playMode', 'Play Mode', 'Voice', named(['Mono', 'Legato', 'Poly'])],
    [59, 'wheelDest', 'Mod Wheel Destination', 'Voice', named(['Filter', 'FM', 'Osc 2', 'LFO 1', 'Morph'])],
    [60, 'unison', 'Unison', 'Voice', OFF_ON],
    [61, 'mDest', 'Destination', 'Modulation Envelope', two ? named(['Osc 2', 'FM', 'Pulse Width', 'Off']) : named(['Osc 2', 'FM', 'Off'])],
    [62, 'autoPorta', 'Portamento Auto', 'Voice', OFF_ON],
    [63, 'filterVel', 'Velocity', 'Filter', OFF_ON],
    [64, 'octave', 'Octave Shift', 'Voice', range(5).map((v) => [v, signed(v - 2)])],
    [65, 'lfo2Dest', 'Destination / Mode', 'LFO 2 / Arpeggio', two ? [...ARP, [7, 'LFO: Filter'], [8, 'Off']] : ARP],
  ];
  const extra = {
    0: { max: 120, format: (v) => signed(v - 60), help: 'Semitones, against oscillator 1' }, 1: { format: (v) => `${signed(Math.round((v - 64) * 50 / 64))} cents` },
    2: { help: '0: oscillator 1 only, 127: oscillator 2 only' }, 6: { help: 'For the pulse waves' }, 20: { format: (v) => signed(v - 64) },
    7: { help: 'Oscillator 2 modulates oscillator 1' },
  };
  const out = [];
  const put = (p, sec) => out.push({
    ...p, key: `${p.key}${suffix}`, at: p.offset, offset: at + p.offset, section: sec,
    ...(p.dynamic || hidden ? { dynamic: (d) => ({ ...p.dynamic?.(d.subarray(at, at + PATCH)), ...(hidden ? { hidden: hidden(d) } : {}) }) } : {}),
  });
  for (const [offset, key, label, group] of KNOBS) {
    const p = { key, label, group, offset, min: 0, max: 127, ...extra[offset] };
    if (offset === 24) {
      p.dynamic = (d) => (isArp(d[65]) ? { label: 'Range', format: (v) => { const n = arpOctaves(v); return n ? `${n} octave${n > 1 ? 's' : ''}` : 'As played'; } } : d[65] === 6 ? { label: 'Echo Repeats' } : { label: 'Amount' });
    }
    put(p, section);
  }
  for (const [offset, key, label, group, options, field] of sel) put({ key, label, group, offset, options, ...field }, section);
  for (const [offset, key, , , label] of KNOBS) put({ key: `${key}Vel`, label, group: MORPH, offset: offset + 25, signed: true, min: -127, max: 127, format: signed }, morph);
  return out;
}

const LIMITS = {};
/** The highest value of each byte, by model (the OS stores whatever an edit dump holds: the editor keeps to these). */
function limits(M) {
  if (LIMITS[M.key]) return LIMITS[M.key];
  const top = new Array(PATCH).fill(127);
  top[0] = 120;
  for (const p of patchParams(M)) if (p.options && !p.bits) top[p.at] = Math.max(...p.options.map(([v]) => v));
  return (LIMITS[M.key] = top);
}
/** A program with every byte in its range. */
export function cleanPatch(M, src) {
  const d = Uint8Array.from(src).slice(0, PATCH);
  limits(M).forEach((max, i) => {
    if (i >= 25 && i < 50) { if (d[i] === 128) d[i] = 129; } else if (i === 52) d[i] &= M.gen === 2 ? 0x13 : 0x01; else if (d[i] > max) d[i] = d[i] > 127 && i < 25 ? 0 : max;
  });
  return d;
}
const cleanAll = (M, src, n) => { const d = Uint8Array.from(src); for (let i = 0; i < n; i++) d.set(cleanPatch(M, d.subarray(i * PATCH, (i + 1) * PATCH)), i * PATCH); return d; };
const cleanKit = (M, d) => cleanAll(M, d, 8);
/** A performance in the model's own length with every sound in its range. */
export function cleanPerf(M, src) {
  const d = new Uint8Array(M.perf);
  d.set(Uint8Array.from(src).subarray(0, M.perf));
  if (M.perf === 354 && src.length < 354) d[353] = 60;
  if (![232, 244, 0, 12, 24].includes(d[321])) d[321] = 0; // stored performances of the card models hold rubbish here
  if (d[323] > 1) d[323] = 0;
  return cleanAll(M, d, 4);
}
/** What memory keeps of `d` (programs, kits, a performance's four sounds): the envelope times lose their lowest bit; the
 *  Nord Lead 2 and 2X keep 3 bits of the portamento time. */
export function storedForm(M, src, count = Math.floor(src.length / PATCH)) {
  const d = Uint8Array.from(src);
  for (let n = 0; n < count; n++) { for (let i = 8; i < 16; i++) d[n * PATCH + i] &= 0xfe; if (M.gen === 2) d[n * PATCH + 16] &= 0xf0; }
  return d;
}

export function initPatch(M) {
  const d = new Uint8Array(PATCH);
  const set = { 0: 60, 1: 64, 2: 0, 3: 127, 6: 64, 10: 127, 14: 127, 15: 20, 17: 100, 20: 64, 21: 70, 23: 70, 50: 1, 51: 1, 53: 1, 54: 1, 56: 2, 57: 3, 58: 2, 59: 3, 61: M.gen === 2 ? 3 : 2, 64: 2, 65: M.gen === 2 ? 8 : 3 };
  for (const [i, v] of Object.entries(set)) d[i] = v;
  return d;
}
const initKit = (M) => { const d = new Uint8Array(KIT); for (let i = 0; i < 8; i++) d.set(initPatch(M), i * PATCH); return d; };
export function initPerf(M) {
  const d = new Uint8Array(M.perf);
  for (let s = 0; s < 4; s++) { d.set(initPatch(M), s * PATCH); d[264 + s] = s; d[328 + s] = s; for (const a of [280, 292, 304]) d[a + s] = 8; for (const a of [284, 296, 308]) d[a + s] = 23; }
  d[312] = 1; d[313] = 4; d[315] = 15; d[316] = 1; d[317] = 1; d[320] = 1; d[324] = 1;
  if (M.perf === 354) d[353] = 60;
  return d;
}

// ------------------------------------------------------------------ performances
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
const TRIG_NOTES = [[23, 'Any note'], ...range(104).map((i) => [24 + i, noteName(24 + i)])];
const LFO_SYNC = named(['Off', 'Every 2 bars', 'Whole note', 'Half note', 'Quarter note', 'Eighth note', 'Eighth triplet', 'Sixteenth note']);
const CTRL_DEST = named(['LFO 1 Amount', 'LFO 2 Amount', 'Filter Frequency', 'FM Amount', 'Osc 2 Pitch']);
const CHANNELS = range(16).map((i) => [i, String(i + 1)]);
const programLabel = (v) => (v >= KIT_FIRST ? `Kit P${v - KIT_FIRST}` : String(v + 1));
/** Performance numbers as the display names them: A0-L9 without I and K. */
export const perfLabel = (i) => `${'ABCDEFGHJL'[Math.floor(i / 10)]}${i % 10}`;
const NOT_SENT = 'Set on the unit: it takes no change of this over MIDI';

function bankOptions(M) {
  return M.card ? [[0, 'Internal'], [1, 'Card bank 1'], [2, 'Card bank 2'], [3, 'Card bank 3']] : range(10).map((b) => [b, `Bank ${b}${b > 3 ? ' (ROM)' : ''}`]);
}

export function perfParams(M) {
  const two = M.gen === 2;
  const slot = (s) => {
    const row = (base, key, label, group, more) => ({ key: `${key}${SLOTS[s]}`, label, group, offset: base + s, section: `slot${SLOTS[s]}`, ...more });
    const trig = (base, key, group) => [row(base, `${key}On`, 'External Trigger', group, { options: OFF_ON }), row(base + 4, `${key}Ch`, 'Trigger Channel', group, { options: CHANNELS }), row(base + 8, `${key}Note`, 'Trigger Note', group, { options: TRIG_NOTES })];
    return [
      row(324, 'on', 'On', 'Slot', { options: OFF_ON }),
      row(264, 'channel', 'MIDI Channel', 'Slot', { options: [...CHANNELS, [255, 'Off']] }),
      row(328, 'number', 'Program', 'Slot', { options: programChoices(null, { count: 109, label: programLabel }), help: 'The number shown. The sound is the performance\'s own copy; a kit is only a reference' }),
      row(332, 'bank', 'Bank', 'Slot', { options: bankOptions(M) }),
      row(268, 'lfo1Sync', 'LFO 1 Restart', 'MIDI Clock', { options: LFO_SYNC }), row(272, 'lfo2Sync', 'LFO 2 / Arpeggio Restart', 'MIDI Clock', { options: LFO_SYNC }),
      ...trig(276, 'fTrig', 'Filter Envelope Trigger'), ...trig(288, 'aTrig', 'Amplifier Envelope Trigger'), ...trig(300, 'vTrig', 'Velocity / Morph Trigger'),
      row(336, 'touch', 'Aftertouch Amount', 'Aftertouch and Pedal', { options: named(['Off', '1', '2', '3', '4', '5', '6', '7']) }), row(340, 'touchDest', 'Aftertouch Destination', 'Aftertouch and Pedal', { options: CTRL_DEST }),
      row(344, 'pedal', 'Pedal Amount', 'Aftertouch and Pedal', { options: named(['As the mod wheel', '1', '2', '3', '4', '5', '6', '7']) }), row(348, 'pedalDest', 'Pedal Destination', 'Aftertouch and Pedal', { options: CTRL_DEST }),
    ];
  };
  const common = (offset, key, label, group, more) => ({ key, label, group, offset, section: 'common', ...more });
  const locked = (offset, key, label, options, more) => common(offset, key, label, 'Set on the unit', { options, readOnly: true, generator: false, help: NOT_SENT, ...more });
  const out = [
    common(312, 'bend', 'Pitch Bend Range', 'Common', { options: named([1, 2, 3, 4, 7, 10, 12, 24, 48].map((n) => `±${n} semitone${n > 1 ? 's' : ''}`)) }),
    common(313, 'unisonDetune', 'Unison Detune', 'Common', { options: named(range(9).map((i) => String(i + 1))) }),
    common(322, 'selected', 'Selected Slot', 'Common', { options: named(SLOTS) }),
    ...(two ? [common(352, 'split', 'Keyboard Split', 'Common', { options: OFF_ON }), common(353, 'splitPoint', 'Split Point', 'Common', { options: range(128).map((n) => [n, noteName(n)]) })] : []),
    ...(two ? [
      common(314, 'outAB', 'Slots A and B', 'Outputs', { shift: 0, bits: 4, options: named(['Mono, stereo with Unison', 'Mono', 'Stereo', 'A left, B right']) }),
      common(314, 'outCD', 'Slots C and D', 'Outputs', { shift: 4, bits: 4, options: named(['As slots A and B', 'Outputs C D: mono, stereo with Unison', 'Outputs C D: mono', 'Outputs C D: stereo', 'C to output C, D to output D']) }),
    ] : [common(314, 'outAB', 'Out Mode', 'Outputs', { options: named(['Mono, stereo with Unison', 'Mono', 'Stereo', 'A and C left, B and D right']) })]),
    locked(315, 'global', 'Global MIDI Channel', CHANNELS), locked(316, 'progChange', 'Program Change', OFF_ON), locked(317, 'controllers', 'Controllers', OFF_ON),
    { ...locked(318, 'tune', 'Master Tune', undefined, { signed: true, min: -99, max: 99, format: (v) => `${signed(v)} cents` }), options: undefined },
    locked(319, 'pedalType', 'Pedal Type', two ? named(['Sustain, closed when pressed', 'Sustain, open when pressed']) : named(['Expression pedal', 'P.1', 'P.2', 'P.3'])),
    locked(320, 'local', 'Local Control', OFF_ON), locked(321, 'kbdOctave', 'Keyboard Octave', [[232, '-2'], [244, '-1'], [0, '0'], [12, '+1'], [24, '+2']]), locked(323, 'arpOut', 'Arpeggio MIDI Out', OFF_ON),
  ];
  for (let s = 0; s < 4; s++) out.push(...slot(s));
  for (let s = 0; s < 4; s++) out.push(...patchParams(M, { at: s * PATCH, suffix: SLOTS[s], section: `sound${SLOTS[s]}`, morph: `morph${SLOTS[s]}`, hidden: (d) => d[328 + s] >= KIT_FIRST }));
  return out;
}

// ------------------------------------------------------------------ the unit's rules, for demo mode and the tests
/** A Nord Lead that follows its OS's rules for programs, kits, performances, banks, controllers and program changes. */
export function simulator(M, { card = true } = {}) {
  const X = !M.card;
  const banks = X ? 10 : 4;
  const store = { programs: new Map(), kits: new Map(), perfs: new Map() };
  const seed = (b, i) => { const d = initPatch(M); d[3] = 30 + ((i * 7 + b * 13) % 98); d[4] = (i * 11) % 100; d[50] = i % 3; d[51] = (i + b) % 3; d[2] = (i * 5) % 128; d[12] = (i * 2) % 60; return d; };
  const program = (b, i) => store.programs.get(`${b}:${i}`) || seed(b, i);
  const kit = (b, k) => store.kits.get(`${b}:${k}`) || (() => { const d = new Uint8Array(KIT); for (let z = 0; z < 8; z++) d.set(seed(b, k * 8 + z), z * PATCH); return d; })();
  const st = { perf: initPerf(M), kits: [null, null, null, null], store, performanceMode: false, card };
  for (let s = 0; s < 4; s++) st.perf.set(program(0, s), s * PATCH);
  const slotKit = (s) => st.perf[328 + s] >= KIT_FIRST;
  const loadKits = () => { for (let s = 0; s < 4; s++) st.kits[s] = slotKit(s) ? kit(st.perf[332 + s], st.perf[328 + s] - KIT_FIRST).slice() : null; };
  const select = (s, n) => { st.perf[328 + s] = n >= 109 ? 0 : n; if (!slotKit(s)) st.perf.set(program(st.perf[332 + s], st.perf[328 + s]), s * PATCH); loadKits(); };
  const absent = (b) => M.card && b > 0 && !st.card;
  const id = () => st.perf[315];
  const pending = [null, null, null, null];
  const putSound = (type, spec, m) => {
    const isK = isKit(m);
    const abs = X && type >= 0x33 && type <= 0x36;
    if (!abs && X && (type > 0x0a || st.performanceMode)) return;
    if (!abs && !X && type > 4) return;
    const bank = abs ? type - 0x33 : st.perf[332 + st.perf[322]];
    if (absent(bank) || (X && bank > 3)) return;
    if (!X && (type === 1 || bank === 0) && spec >= 40) return; // type 1: programs 1-40 only; internal 41-99 and kits are ROM
    if (isK && spec >= KIT_FIRST && spec < 109) store.kits.set(`${bank}:${spec - KIT_FIRST}`, storedForm(M, bytesOf(m)));
    else if (!isK && spec < KIT_FIRST) store.programs.set(`${bank}:${spec}`, storedForm(M, bytesOf(m)));
  };
  return {
    state: st,
    handle(b) {
      const ch = b[0] & 15;
      if ((b[0] & 0xf0) === 0xb0) {
        for (let s = 0; s < 4; s++) if (st.perf[264 + s] === ch) {
          if (b[1] === 32 && b[2] < banks) { pending[s] = b[2]; continue; }
          if (!st.perf[317] || slotKit(s)) continue;
          const at = s * PATCH;
          if (b[1] === CC_DIST && M.gen === 2) { st.perf[at + 52] = (st.perf[at + 52] & 0x0f) | (b[2] ? 0x10 : 0); continue; }
          const o = CC_BYTE[b[1]];
          if (o == null) continue;
          if (o === 52) st.perf[at + 52] = (st.perf[at + 52] & 0x10) | Math.min(b[2], M.gen === 2 ? 3 : 1);
          else st.perf[at + o] = Math.min(b[2], o === 65 && M.gen === 2 ? 7 : limits(M)[o]);
        }
        return [];
      }
      if ((b[0] & 0xf0) === 0xc0) {
        if (st.perf[316]) for (let s = 0; s < 4; s++) if (st.perf[264 + s] === ch) { if (pending[s] != null) { st.perf[332 + s] = pending[s]; pending[s] = null; } select(s, b[1]); }
        return [];
      }
      if (!isOurs(b) || b[2] !== id()) return b[0] === 0xf0 && b[1] === 0x33 ? [] : null;
      const [, , , , type, spec] = b;
      const reply = (t, s, d) => [frame(id(), t, s, d)];
      if (b.length === 7) {
        if (type === M.edit && spec < 4) return slotKit(st.perf[322]) ? reply(0, 0x10 + spec, st.kits[spec] || new Uint8Array(KIT)) : reply(0, spec, st.perf.slice(spec * PATCH, (spec + 1) * PATCH));
        if (type >= M.bank && type < M.bank + banks && spec < KIT_FIRST) return reply(X ? 1 + type - M.bank : 1, spec, absent(type - M.bank) ? new Uint8Array(PATCH) : program(type - M.bank, spec));
        if (type === 0x28) return reply(0x1e, 0, st.perf);
        if (type >= 0x29 && type < (X ? 0x2d : 0x2a) && spec < 100) return reply(0x1f + type - 0x29, spec, store.perfs.get(`${type - 0x29}:${spec}`) || initPerf(M));
        return [];
      }
      if (type === 0 && isPatch(b) && spec < 4) { if (!X || !slotKit(spec)) st.perf.set(bytesOf(b), spec * PATCH); return []; }
      if (type === 0 && isKit(b) && spec >= 0x10 && spec < 0x14) { if (slotKit(spec & 3)) st.kits[spec & 3] = bytesOf(b); return []; }
      if (type === 0x1e && b.length === LEN(M.perf)) {
        const keep = [315, 318, 320].map((o) => [o, st.perf[o]]);
        st.perf = bytesOf(b); for (const [o, v] of keep) st.perf[o] = v;
        loadKits();
        return [];
      }
      if (b.length === LEN(M.perf) && spec < 100 && (X ? type === 0x3d || (type === 0x1f && st.performanceMode) : type === 0x1f && st.card)) { store.perfs.set(`0:${spec}`, storedForm(M, bytesOf(b), 4)); return []; }
      if (isPatch(b) || isKit(b)) putSound(type, spec, b);
      return [];
    },
  };
}

// ------------------------------------------------------------------ the definition
export function nordLead(modelKey, extra) {
  const M = MODELS[modelKey];
  const X = !M.card;
  const unit = { slot: 0, zone: 0 };
  const live = new WeakMap(); // the open device (ctx.data) -> { api, tail: jobs one after another }
  const PATCH_PARAMS = patchParams(M);
  const KIT_PARAMS = range(8).flatMap((z) => patchParams(M, { at: z * PATCH, suffix: `K${z + 1}`, section: `zone${z}`, morph: `zone${z}m` }));
  const PERF_PARAMS = perfParams(M);
  const { patchToCommon, patchFromCommon, kitToCommon, kitFromCommon, perfToCommon, perfFromCommon } = nordTranslator(M, { cleanPatch, initPatch, initPerf, params: PATCH_PARAMS });

  // ---- messages of this model
  const editPatch = (ctx, slot, d) => frame(idOf(ctx), 0, slot, cleanPatch(M, d));
  const editKit = (ctx, slot, d) => frame(idOf(ctx), 0, 0x10 + slot, cleanKit(M, d));
  const editPerf = (ctx, d) => frame(idOf(ctx), 0x1e, 0, cleanPerf(M, d));
  const askEdit = (ctx, slot) => frame(idOf(ctx), M.edit, slot);
  const askPerf = (ctx) => frame(idOf(ctx), 0x28, 0);
  const askProgram = (ctx, bank, n) => frame(idOf(ctx), M.bank + bank, n);
  /** The answer to askProgram: the Nord Lead and Nord Lead 2 say type 1 for every bank. */
  const isAnswer = (raw, bank, n) => isPatch(raw) && raw[5] === n && raw[4] === (X ? bank + 1 : 1);
  const isEditPerf = (raw) => isPerf(raw) && raw[4] === 0x1e;
  const isBankPerf = (raw) => isPerf(raw) && (raw[4] === 0x3d || (raw[4] >= 0x1f && raw[4] <= 0x22));
  /** The bank and number a stored sound's message names (types 1-10; the 2X's 33-36), or null for an edit buffer. */
  const placeOf = (raw) => { const t = raw[4]; const bank = t >= 1 && t <= 10 ? t - 1 : t >= 0x33 && t <= 0x36 ? t - 0x33 : null; return bank == null ? null : { bank, number: raw[5] }; };

  // ---- slot memory: bank values as the slot lists use them
  const ROM = 10; // the Nord Lead's and Nord Lead 2's programs 41-99, a list of their own
  const PROGRAM_BANKS = X ? range(10).map((b) => [b, b < 4 ? `Bank ${b}` : `Bank ${b} (ROM)`]) : [[0, 'Internal 1-40'], [1, 'Card bank 1'], [2, 'Card bank 2'], [3, 'Card bank 3'], [ROM, 'Internal 41-99 (ROM)']];
  const KIT_BANKS = X ? range(4).map((b) => [b, `Bank ${b}`]) : [[0, 'Internal (ROM)'], [1, 'Card bank 1'], [2, 'Card bank 2'], [3, 'Card bank 3']];
  const PERF_BANKS = X ? [[0, 'User'], [1, 'ROM 1'], [2, 'ROM 2'], [3, 'ROM 3']] : [[0, 'Card']];
  const countOf = (b) => (X ? 99 : b === 0 ? 40 : b === ROM ? 59 : 99);
  const real = (b, i) => (!X && b === ROM ? [0, i + 40] : [b, i]);
  // Nord Lead 2: card program words 0x100-0x1FF were moved to 0x3B98, inside performances 54-56 (0x2100 + 124 words each)
  const SHARED = M.key === 'nl2';
  const spoils = (what, b, i) => (!SHARED ? '' : what === 'program' ? (b === 1 && i < 11 ? ' The card keeps programs 1.1-1.11 in the same memory as performances F4-F6: those will be spoiled.' : '')
    : i >= 54 && i <= 56 ? ' The card keeps performances F4-F6 in the same memory as programs 1.1-1.11: some of those will be spoiled.' : '');
  const show = (b, n) => `${b ? `${b}.` : ''}${n}`;
  const programName = (b, i) => { const [bank, n] = real(b, i); return show(bank, n + 1); };
  const kitName = (b, i) => show(b, `P${i}`);
  const perfName = (b, i) => `${b ? `${b}.` : ''}${perfLabel(i)}`;

  // ---- the unit's state as last read
  const perfOf = (ctx) => (ctx?.loaded?.has?.('performance') && ctx.data?.performance) || null;
  /** The MIDI channel that reaches slot s alone, when the settings read say so; else null. */
  function channelOf(ctx, s, what = 317) {
    const p = perfOf(ctx);
    if (!p || p[what] !== 1) return null;
    const ch = p[264 + s];
    return ch < 16 && range(4).every((o) => o === s || p[264 + o] !== ch) ? ch : null;
  }
  /** One change of a program's byte as a controller, or null when only the whole sound can carry it. */
  function asController(p, d, ch) {
    if (ch == null) return null;
    if (p.at === 52) return p.shift === 4 ? [0xb0 | ch, CC_DIST, d[52] & 0x10 ? 1 : 0] : [0xb0 | ch, 35, d[52] & 3];
    const cc = BYTE_CC.get(p.at);
    if (cc == null || (p.at === 65 && d[65] === 8)) return null;
    return [0xb0 | ch, cc, d[p.at]];
  }

  // ---- work that needs answers: one job after another
  function job(ctx, run) {
    const L = live.get(ctx.data);
    const p = L.tail.then(() => run(L.api));
    L.tail = p.catch(() => {});
    return p;
  }
  const same = (a, b) => a?.length === b.length && b.every((v, i) => v === a[i]);
  const kitSlots = (perf) => range(4).filter((s) => perf[328 + s] >= KIT_FIRST && perf[328 + s] < 109);
  const askKit = (api, s) => api.request(askEdit(api.ctx, s), (r) => isKit(r) && r[4] === 0 && r[5] === 0x10 + s, (r) => Uint8Array.from(r));
  /** Reads the performance edit buffer and the slots' kits, runs fn(perf), then puts both back. */
  async function borrow(api, fn) {
    const { ctx } = api;
    const perf = await api.request(askPerf(ctx), isEditPerf, bytesOf);
    const slots = kitSlots(perf);
    const kits = [];
    if (slots.includes(perf[322])) for (const s of slots) kits.push(await askKit(api, s));
    else if (slots.length) { // their kits cannot be read: they come back as stored
      const L = live.get(ctx.data);
      const what = `${perf.slice(328, 336)}`;
      if (L && L.agreed !== what && api.confirm) {
        if (!(await api.confirm('Percussion kits', `Slot ${slots.map((s) => SLOTS[s]).join(', ')} holds a kit: changes to it that are not stored will be lost. Continue?`, 'Continue'))) throw new Error('Stopped: nothing was changed.');
        L.agreed = what;
      }
    }
    try { return await fn(perf); } finally { api.send([frame(idOf(ctx), 0x1e, 0, perf), ...kits]); }
  }
  /** The kit in slot s as it is now, with its edits. */
  async function readSlotKit(api, s) {
    const perf = await api.request(askPerf(api.ctx), isEditPerf, bytesOf);
    const slots = kitSlots(perf);
    if (!slots.includes(s)) throw new Error(`Slot ${SLOTS[s]} holds no kit: press Play on one here first.`);
    if (!slots.includes(perf[322])) throw new Error(`Press the slot ${SLOTS[s]} button on the ${M.name}, then read again: it sends a kit only while its slot is selected.`);
    return cleanKit(M, bytesOf(await askKit(api, s)));
  }
  const readKit = (api, bank, k) => borrow(api, async (perf) => {
    const p = perf.slice(); p[322] = 0; p[328] = KIT_FIRST + k; p[332] = bank;
    api.send(frame(idOf(api.ctx), 0x1e, 0, p));
    return cleanKit(M, bytesOf(await askKit(api, 0)));
  });
  /** Nord Lead, Nord Lead 2: choose the bank in every slot, store, read back, put the slots back. */
  async function storeByBank(api, bank, spec, data) {
    const isK = data.length === KIT;
    const want = storedForm(M, isK ? cleanKit(M, data) : cleanPatch(M, data));
    await borrow(api, async (perf) => {
      const { ctx } = api;
      const p = perf.slice(); for (let s = 0; s < 4; s++) p[332 + s] = bank;
      api.send(frame(idOf(ctx), 0x1e, 0, p));
      const now = await api.request(askPerf(ctx), isEditPerf, bytesOf);
      if (range(4).some((s) => now[332 + s] !== bank)) throw new Error('Nothing stored: the unit did not take the bank.');
      api.send(frame(idOf(ctx), bank + 1, spec, want));
      let got;
      if (isK) { p[322] = 0; p[328] = spec; api.send(frame(idOf(ctx), 0x1e, 0, p)); got = bytesOf(await askKit(api, 0)); } else got = await api.request(askProgram(ctx, bank, spec), (r) => isAnswer(r, bank, spec), bytesOf);
      if (!same(got, want)) throw new Error(bank ? 'Not stored: is a card in the unit, and its write protection off?' : 'Not stored: the unit kept what it had.');
    });
  }
  /** slots.store for a program or kit: the 2X takes a message that names the place; the others need the bank chosen first. */
  function storeSound(bank, spec, ctx, data) {
    const clean = data.length === KIT ? cleanKit(M, data) : cleanPatch(M, data);
    if (X) return frame(idOf(ctx), 0x33 + bank, spec, clean);
    if (!live.has(ctx?.data)) { // the connect reads did not run: from the performance as last read (writable() asks for it)
      const now = perfOf(ctx);
      if (!now) return null;
      const p = now.slice(); for (let s = 0; s < 4; s++) p[332 + s] = bank;
      return [frame(idOf(ctx), 0x1e, 0, p), frame(idOf(ctx), bank + 1, spec, clean), frame(idOf(ctx), 0x1e, 0, now)];
    }
    job(ctx, (api) => storeByBank(api, bank, spec, clean).catch((err) => { api.g?.error ? api.g.error(err, 'Store') : api.toast(err.message, 'bad'); }));
    return askPerf(ctx); // the job above sends the rest and checks it
  }
  /** Can a store choose its bank? The Nord Lead and Nord Lead 2 need the unit's settings read first. */
  const canStore = (ctx) => X || !ctx?.loaded || live.has(ctx.data) || !!perfOf(ctx);
  /** Puts a stored program or kit into the chosen slot: by program change where it reaches the slot, else as an edit. */
  async function play(api, bank, n) {
    const { ctx } = api;
    const ch = channelOf(ctx, unit.slot, 316);
    if (ch != null) { api.send([[0xb0 | ch, 32, bank], [0xc0 | ch, n]]); return; }
    const perf = await api.request(askPerf(ctx), isEditPerf, bytesOf);
    if (n < KIT_FIRST) perf.set(await api.request(askProgram(ctx, bank, n), (r) => isAnswer(r, bank, n), bytesOf), unit.slot * PATCH);
    perf[328 + unit.slot] = n; perf[332 + unit.slot] = bank;
    api.send(frame(idOf(ctx), 0x1e, 0, perf));
  }
  const recall = (bank, n, ctx) => { const ch = channelOf(ctx, unit.slot, 316) ?? ((ctx?.channel ?? 0) & 15); return [[0xb0 | ch, 32, bank], [0xc0 | ch, n]]; };

  // ---- complete dump: kits through slot A, and messages that can be sent back
  const dump = { perf: null };
  const dumpKit = (b, k) => ({
    label: `Kit ${kitName(b, k)}`, entry: X ? `Kits bank ${b}` : b ? `Card kits bank ${b}` : 'Internal kits (ROM)', expect: 1, timeout: 3000, seconds: 1.1, kit: [b, k],
    bytes: (ctx) => { if (!dump.perf) return [askEdit(ctx, 0)]; const p = dump.perf.slice(); p[322] = 0; p[328] = KIT_FIRST + k; p[332] = b; return [frame(idOf(ctx), 0x1e, 0, p), askEdit(ctx, 0)]; },
    accept: (raw) => !!dump.perf && isKit(raw) && raw[4] === 0 && raw[5] === 0x10,
    ...(!X ? { group: b ? 'Memory card' : 'Internal ROM', optional: true } : {}),
  });
  const dumpProgram = (b, i) => {
    const [bank, n] = real(b, i);
    return {
      label: `Program ${programName(b, i)}`, entry: PROGRAM_BANKS.find(([v]) => v === b)[1], expect: 1, timeout: 3000, seconds: 0.1, bank,
      bytes: (ctx) => askProgram(ctx, bank, n), accept: (raw) => isAnswer(raw, bank, n),
      ...(X ? (b > 3 ? { group: 'ROM banks', optional: true } : {}) : b ? { group: b === ROM ? 'Internal ROM' : 'Memory card', optional: true } : {}),
    };
  };
  const dumpPerf = (b, i) => ({
    label: `Performance ${perfName(b, i)}`, entry: X ? `${PERF_BANKS[b][1]} performances` : 'Card performances', expect: 1, timeout: 3000, seconds: 0.35,
    bytes: (ctx) => frame(idOf(ctx), 0x29 + b, i), accept: (raw) => isPerf(raw) && raw[4] === 0x1f + b && raw[5] === i,
    ...(X ? (b ? { group: 'ROM banks', optional: true } : {}) : { group: 'Memory card', optional: true }),
  });
  const dumpPerfs = () => PERF_BANKS.flatMap(([b]) => range(100).map((i) => dumpPerf(b, i)));
  const fullDump = [
    { label: 'Edit buffers', expect: 5, timeout: 4000, seconds: 1.2, bytes: (ctx) => { dump.perf = null; return [askPerf(ctx), ...range(4).map((s) => askEdit(ctx, s))]; },
      accept: (raw) => { if (isEditPerf(raw)) { dump.perf = bytesOf(raw); return true; } return isOurs(raw) && raw[4] === 0 && (isPatch(raw) || isKit(raw)); } },
    ...(SHARED ? dumpPerfs() : []), // first, so that sending the file back ends with the programs that share their memory
    ...PROGRAM_BANKS.flatMap(([b]) => range(countOf(b)).map((i) => dumpProgram(b, i))),
    ...KIT_BANKS.flatMap(([b]) => range(10).map((k) => dumpKit(b, k))),
    ...(SHARED ? [] : dumpPerfs()),
  ];
  const stepOf = new Map(fullDump.map((s) => [s.label, s]));
  /** Puts the slots back, and turns what was recorded into messages that go back to their own place. */
  function afterFullDump({ ctx, results, send }) {
    if (!dump.perf) return;
    // of the edit buffers, the performance (it holds the slots' programs) and the kits that are kits
    const first = results.find((r) => r.label === 'Edit buffers');
    const kits = (first?.messages || []).filter((m) => isKit(m) && kitSlots(dump.perf).includes(m[5] & 3));
    if (first) { first.messages = [...first.messages.filter(isEditPerf), ...kits]; first.count = first.messages.length; }
    for (const m of [frame(idOf(ctx), 0x1e, 0, dump.perf), ...kits]) send(m);
    let chosen = null; // Nord Lead, Nord Lead 2: the bank the messages before chose
    for (const r of results) {
      const step = stepOf.get(r.label);
      if (!step || !r.messages?.length || step.label === 'Edit buffers') continue;
      const out = [];
      for (const raw of r.messages) {
        const id = raw[2];
        if (step.kit) {
          const [b, k] = step.kit;
          if (!X && chosen !== `k${b}`) { chosen = `k${b}`; if (b) out.push(chooser(id, b)); }
          out.push(Uint8Array.from(frame(id, X ? 0x33 + b : b + 1, KIT_FIRST + k, bytesOf(raw))));
        } else if (isPatch(raw)) {
          const b = step.bank;
          if (X) { const m = Uint8Array.from(raw); if (b < 4) m[4] = 0x33 + b; out.push(m); } else { if (chosen !== `p${step.entry}`) { chosen = `p${step.entry}`; if (!step.entry.includes('ROM')) out.push(chooser(id, b)); } const m = Uint8Array.from(raw); m[4] = b + 1; out.push(m); }
        } else { const m = Uint8Array.from(raw); if (X && m[4] === 0x1f) m[4] = 0x3d; out.push(m); }
      }
      r.messages = out; r.count = out.length;
    }
  }
  /** Before a bank's sounds: the slots with that bank chosen (a performance edit buffer). */
  function chooser(id, bank) { const p = dump.perf.slice(); for (let s = 0; s < 4; s++) p[332 + s] = bank; return Uint8Array.from(frame(id, 0x1e, 0, p)); }

  /** Why a message is left out when a file is sent to the unit. */
  function skipOnSend(raw) {
    if (!isOurs(raw)) return null;
    if (raw.length === 7) return 'requests';
    const place = (isPatch(raw) || isKit(raw)) && placeOf(raw);
    if (X) {
      if (place && raw[4] >= 5 && raw[4] <= 10) return 'ROM programs'; // would overwrite the same number in the bank chosen now
      if (isPerf(raw) && raw[4] >= 0x20 && raw[4] <= 0x22) return 'ROM performances';
      return null;
    }
    if (place && raw[4] > 4) return 'programs of banks this unit has not';
    if (place && place.bank === 0 && place.number >= 40) return place.number >= KIT_FIRST ? 'ROM kits' : 'ROM programs (41-99)';
    return null;
  }
  /** Stored sounds that name no place: say where they go. */
  function sendQuestion(msgs) {
    const loose = msgs.filter((m) => (isPatch(m) || isKit(m)) && m[4] >= 1 && m[4] <= 4);
    if (!loose.length || (!X && msgs.some(isEditPerf))) return null;
    const n = loose.length;
    return { title: 'Store', ok: 'Send', text: `${n === 1 ? 'A stored sound' : `${n} stored sounds`} will replace the same number${n === 1 ? '' : 's'} in the bank the ${M.name}'s selected slot shows now.`,
      more: `The unit ignores the bank in such messages.${X ? ' Do it in Program mode.' : ''} To select the place here, open the file's sounds one by one and use Store.` };
  }

  // ---- pages
  const layout = PATCH_GROUPS.map((group) => ({ group, ...(group === MORPH ? { wide: true } : {}) }));
  const patchInfo = {
    [MORPH]: { note: 'How far each knob moves at full velocity, or with the mod wheel at the top when its destination is Morph. 0: not at all.' },
  };
  const slotTarget = {
    label: 'Slot', title: 'The program slot this page reads and edits', options: () => SLOTS.map((l, i) => [i, l]), value: () => unit.slot, set: (v) => { unit.slot = Number(v); },
  };
  const STEPS = `Memory keeps envelope times in steps of 2${M.gen === 2 ? ' and the portamento time in steps of 16' : ''}.`;
  const perfMirror = (ctx, s, at, v) => { const p = perfOf(ctx); if (p) p[s * PATCH + at] = v; };

  const program = {
    key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PATCH, init: () => initPatch(M), params: PATCH_PARAMS, cols: 3, layout, groupInfo: patchInfo,
    sections: [{ key: 'sound', label: 'Sound' }, { key: 'morph', label: 'Velocity / Morph' }],
    name: () => '', target: slotTarget, generator: true,
    request: (ctx) => askPerf(ctx), match: isEditPerf,
    decode: (raw, ctx) => {
      const perf = cleanPerf(M, bytesOf(raw));
      if (perfOf(ctx)) ctx.data.performance = perf;
      if (kitSlots(perf).includes(unit.slot)) throw new Error(`Slot ${SLOTS[unit.slot]} holds a percussion kit: see the Percussion Kit page.`);
      return perf.slice(unit.slot * PATCH, (unit.slot + 1) * PATCH);
    },
    sendParam: (p, v, d, ctx) => { perfMirror(ctx, unit.slot, p.at, d[p.at]); return asController(p, d, channelOf(ctx, unit.slot)) || editPatch(ctx, unit.slot, d); },
    sendAll: { label: 'Send to the slot', build: (d, ctx) => editPatch(ctx, unit.slot, d) },
    receive: (raw, data, ctx) => {
      if (isPatch(raw) && raw[4] === 0 && raw[5] === unit.slot) return cleanPatch(M, bytesOf(raw));
      if ((raw[0] & 0xf0) !== 0xb0) return null;
      const ch = perfOf(ctx)?.[264 + unit.slot];
      if (ch !== (raw[0] & 15)) return null;
      const o = raw[1] === CC_DIST && M.gen === 2 ? 52 : CC_BYTE[raw[1]];
      if (o == null) return null;
      const d = Uint8Array.from(data);
      d[o] = raw[1] === CC_DIST ? (d[52] & 0x0f) | (raw[2] ? 0x10 : 0) : o === 52 ? (d[52] & 0x10) | raw[2] : raw[2];
      return cleanPatch(M, d);
    },
    toSyx: (d, ctx) => editPatch(ctx, unit.slot, d),
    fromSyx: (msgs) => { for (const m of msgs) if (isPatch(m)) return cleanPatch(M, bytesOf(m)); return null; },
    note: `Changes are heard at once in the selected slot. ${STEPS}`,
    slots: {
      label: 'Programs', banks: PROGRAM_BANKS, count: countOf, slotLabel: programName, needs: 'reply',
      fetch: (api, b, i) => { const [bank, n] = real(b, i); return api.request(askProgram(api.ctx, bank, n), (r) => isAnswer(r, bank, n), (r) => cleanPatch(M, bytesOf(r))); },
      store: (b, i, ctx, d) => storeSound(...real(b, i), ctx, d),
      storeQuestion: (b, i) => `Store this sound as program ${programName(b, i)}? This replaces what is there.${spoils('program', b, i)}`,
      recall: (b, i, ctx) => recall(...real(b, i), ctx),
      play: (api, b, i) => play(api, ...real(b, i)),
      writable: (b, ctx) => (X ? b < 4 : b !== ROM) && canStore(ctx),
      scannable: () => false, // programs have no names
      note: () => (X ? 'Programs have no names. Play loads one into the selected slot.' : 'Programs have no names. Play loads one into the selected slot. The card banks need a memory card in the unit.'),
    },
    toCommon: patchToCommon, fromCommon: patchFromCommon,
  };

  const kit = {
    key: 'kit', page: 'Percussion Kit', icon: '◎', label: 'Percussion kit', size: KIT, init: () => initKit(M), params: KIT_PARAMS, cols: 3, layout, groupInfo: patchInfo,
    sections: range(8).flatMap((z) => [{ key: `zone${z}`, label: `Sound ${z + 1}` }, { key: `zone${z}m`, label: `Sound ${z + 1} Morph` }]),
    name: () => '', target: slotTarget, fetchOnOpen: false,
    fetch: (api) => readSlotKit(api, unit.slot),
    sendParam: (p, v, d, ctx) => editKit(ctx, unit.slot, d),
    sendAll: { label: 'Send to the slot', build: (d, ctx) => editKit(ctx, unit.slot, d) },
    receive: (raw) => (isKit(raw) && raw[4] === 0 && raw[5] === 0x10 + unit.slot ? cleanKit(M, bytesOf(raw)) : null),
    warning: () => 'The slot takes changes only while it holds a kit (P0-P9): press Play on one first.',
    note: 'Eight sounds, one for each half octave of the keyboard. All share the LFO settings of the sound played last.',
    actions: [
      { label: 'Use the Program page\'s sound...', title: 'Copy the sound on the Program page into one of the eight', run: async (api) => {
        const r = await api.form('Copy the Program page\'s sound', [{ key: 'z', label: 'Into', type: 'select', value: '0', options: range(8).map((z) => ({ value: String(z), label: `Sound ${z + 1}` })) }], 'Copy');
        if (!r) return;
        const d = Uint8Array.from(api.data); d.set(cleanPatch(M, api.ctx.data?.program || initPatch(M)), Number(r.z) * PATCH);
        api.setData(d); api.send(editKit(api.ctx, unit.slot, d));
      } },
    ],
    toSyx: (d, ctx) => editKit(ctx, unit.slot, d),
    fromSyx: (msgs) => { for (const m of msgs) if (isKit(m)) return cleanKit(M, bytesOf(m)); return null; },
    slots: {
      label: 'Percussion kits', banks: KIT_BANKS, count: 10, slotLabel: kitName, needs: 'reply',
      fetch: (api, b, i) => (live.has(api.ctx.data) ? job(api.ctx, () => readKit(api, b, i)) : readKit(api, b, i)),
      store: (b, i, ctx, d) => storeSound(b, KIT_FIRST + i, ctx, d),
      storeQuestion: (b, i) => `Store this kit as ${kitName(b, i)}? This replaces what is there.`,
      recall: (b, i, ctx) => recall(b, KIT_FIRST + i, ctx),
      play: (api, b, i) => play(api, b, KIT_FIRST + i),
      writable: (b, ctx) => (X || b > 0) && canStore(ctx),
      scannable: () => false,
      note: () => `Edit reads a kit through slot A and puts the slot back.`,
    },
    toCommon: kitToCommon, fromCommon: kitFromCommon,
  };

  const performance = {
    key: 'performance', page: 'Performance', icon: '▦', label: 'Performance', size: M.perf, init: () => initPerf(M), params: PERF_PARAMS, cols: 3, autoLoad: true,
    layout: [...['Common', 'Outputs', 'Set on the unit', 'Slot', 'MIDI Clock', 'Filter Envelope Trigger', 'Amplifier Envelope Trigger', 'Velocity / Morph Trigger', 'Aftertouch and Pedal'].map((group) => ({ group })), ...layout],
    groupInfo: {
      ...patchInfo,
      'Set on the unit': { note: 'Shown as read. The unit takes these from its own panel only.' },
      'MIDI Clock': { note: 'Restarts the LFO or arpeggio on the clock; its rate stays the knob\'s.' },
      'Amplifier Envelope Trigger': { note: 'On: the slot is silent until the trigger notes play.' },
    },
    sections: [{ key: 'common', label: 'Common' }, ...SLOTS.map((l) => ({ key: `slot${l}`, label: `Slot ${l}` })), ...SLOTS.flatMap((l) => [{ key: `sound${l}`, label: `${l} Sound` }, { key: `morph${l}`, label: `${l} Morph` }])],
    emptySection: (key) => (/^(sound|morph)/.test(key) ? `Slot ${key.slice(-1)} plays a percussion kit, which is not part of the performance: edit it on the Percussion Kit page.` : null),
    name: () => '',
    request: (ctx) => askPerf(ctx), match: isEditPerf, decode: (raw) => cleanPerf(M, bytesOf(raw)),
    sendParam: (p, v, d, ctx) => {
      if (p.at != null) {
        const s = Math.floor(p.offset / PATCH), d1 = d.subarray(s * PATCH, (s + 1) * PATCH);
        if (s === unit.slot && ctx?.loaded?.has?.('program') && ctx.data?.program) ctx.data.program[p.at] = d1[p.at];
        return asController(p, d1, channelOf(ctx, s)) || editPatch(ctx, s, d1);
      }
      return editPerf(ctx, d);
    },
    sendAll: { label: 'Send to the edit buffer', build: (d, ctx) => editPerf(ctx, d) },
    receive: (raw) => (isEditPerf(raw) ? cleanPerf(M, bytesOf(raw)) : null),
    toSyx: (d, ctx) => editPerf(ctx, d),
    fromSyx: (msgs) => { for (const m of msgs) if (isPerf(m)) return cleanPerf(M, bytesOf(m)); return null; },
    actions: [
      { label: 'Load a program into a slot...', title: 'Copy a stored program (or point to a kit) into one of the four slots', run: async (api) => {
        const r = await api.form('Load into a slot', [
          { key: 's', label: 'Slot', type: 'select', value: '0', options: SLOTS.map((l, i) => ({ value: String(i), label: l })) },
          { key: 'b', label: 'Bank', type: 'select', value: '0', options: bankOptions(M).map(([v, l]) => ({ value: String(v), label: l })) },
          { key: 'n', label: 'Program', type: 'select', value: '0', options: range(109).map((n) => ({ value: String(n), label: programLabel(n) })) },
        ], 'Load');
        if (!r) return;
        const [s, b, n] = [Number(r.s), Number(r.b), Number(r.n)];
        const d = Uint8Array.from(api.data);
        if (n < KIT_FIRST) d.set(await api.request(askProgram(api.ctx, b, n), (m) => isAnswer(m, b, n), (m) => cleanPatch(M, bytesOf(m))), s * PATCH);
        d[328 + s] = n; d[332 + s] = b;
        api.setData(d); api.send(editPerf(api.ctx, d));
      } },
    ],
    multi: {
      page: 'MIDI channels', label: 'Slots', count: 4, section: (i) => `slot${SLOTS[i]}`, partLabel: (i) => `Slot ${SLOTS[i]}`,
      columns: [{ label: 'On', params: ['On'], role: 'on' }, { label: 'Channel', params: ['MIDI Channel'], role: 'channel' }, { label: 'Bank', params: ['Bank'] }, { label: 'Program', params: ['Program'], role: 'patch' }],
      note: 'Give each slot its own channel to edit it live: a channel shared by two slots changes both, so whole sounds are sent instead.',
    },
    slots: {
      label: 'Performances', banks: PERF_BANKS, count: 100, slotLabel: perfName, needs: 'reply',
      fetch: (api, b, i) => api.request(frame(idOf(api.ctx), 0x29 + b, i), (r) => isPerf(r) && r[4] === 0x1f + b && r[5] === i, (r) => cleanPerf(M, bytesOf(r))),
      store: (b, i, ctx, d) => frame(idOf(ctx), X ? 0x3d : 0x1f, i, cleanPerf(M, d)),
      storeQuestion: (b, i) => `Store this performance as ${perfName(b, i)}? This replaces what is there.${X ? '' : ' It goes to the memory card.'}${spoils('performance', b, i)}`,
      play: async (api, b, i) => { const d = await api.request(frame(idOf(api.ctx), 0x29 + b, i), (r) => isPerf(r) && r[4] === 0x1f + b && r[5] === i, bytesOf); api.send(editPerf(api.ctx, d)); },
      writable: (b) => b === 0,
      scannable: () => false,
      note: () => `Play loads a performance into the edit buffer.${X ? '' : ' Performances are kept on the memory card.'}${SHARED ? ' F4-F6 share card memory with programs 1.1-1.11: use one or the other.' : ''}`,
    },
    toCommon: perfToCommon, fromCommon: perfFromCommon,
  };

  const def = {
    simulate: () => simulator(M),
    sysex: { manufacturer: [0x33], model: 0x04, deviceIdDefault: 15 },
    minGap: 20,
    // the time each message keeps the OS busy (slower than it can receive them, its input buffer is 4096 bytes): the
    // stores of the 2X are the slowest; a performance edit buffer loads the kits of its slots. Enough for a CPU at half the
    // speed assumed (tools/clavia/check_pace.mjs): the input buffer never has to hold a second message
    gapAfter: (b) => {
      if (b[0] !== 0xf0 || !isOurs(b) || b.length < 60) return 0;
      const edit = b[4] === 0 || b[4] === 0x1e;
      if (isPerf(b)) return edit ? (b[4] === 0x1e && kitSlots(bytesOf(b)).length ? 600 : 120) : X ? 420 : 200;
      if (isKit(b)) return edit ? 60 : X ? 560 : 250;
      return edit ? 0 : X ? 250 : 110;
    },
    unitSetup: [
      { name: 'Global MIDI Channel', value: '16', where: 'SHIFT + MIDI CH, then MIDI CH again', need: 'everything this editor reads and sends.', required: true, more: 'It is the unit\'s SysEx ID. For another channel, set the Device ID on this page to the channel minus 1.' },
      { name: 'Controllers (C)', value: 'On', where: 'SHIFT + PROG/CTRL, then PROG/CTRL until C shows', need: 'smooth live edits.', more: 'Off, each change sends the whole sound.' },
      ...(X ? [] : [{ name: 'Memory card', value: 'in the slot, not write protected', need: 'the card banks, storing kits and performances.' }]),
    ],
    recognise: (raw) => isPatch(raw) || isKit(raw) || (isPerf(raw) && raw.length === LEN(M.perf)),
    isOwn: isOurs,
    isRequest: (raw) => isOurs(raw) && raw.length === 7,
    describe: (raw) => {
      if (!isOurs(raw)) return null;
      if (raw.length === 7) return `${M.name} request`;
      const place = placeOf(raw);
      if (isPatch(raw)) return place ? `${M.name} program ${show(place.bank, place.number + 1)}` : `${M.name} edit buffer, slot ${SLOTS[raw[5] & 3]}`;
      if (isKit(raw)) return place ? `${M.name} kit ${show(place.bank, `P${place.number - KIT_FIRST}`)}` : `${M.name} kit edit buffer, slot ${SLOTS[raw[5] & 3]}`;
      if (isPerf(raw)) return isBankPerf(raw) ? `${M.name} performance ${perfName(raw[4] === 0x3d ? 0 : raw[4] - 0x1f, Math.min(99, raw[5]))}` : `${M.name} performance edit buffer`;
      return null;
    },
    libraryItems: (msgs) => {
      const stored = msgs.some((m) => (isPatch(m) || isKit(m)) && placeOf(m));
      return msgs.flatMap((m, i) => {
        const item = (object, label, data) => [{ key: String(i), label, name: '', object, data, msgs: [m] }];
        if (isPatch(m)) { const p = placeOf(m); return item('program', p ? `Program ${show(p.bank, p.number + 1)}` : `Slot ${SLOTS[m[5] & 3]}`, cleanPatch(M, bytesOf(m))); }
        if (isKit(m)) { const p = placeOf(m); return item('kit', p ? `Kit ${show(p.bank, `P${p.number - KIT_FIRST}`)}` : `Kit, slot ${SLOTS[m[5] & 3]}`, cleanKit(M, bytesOf(m))); }
        if (isBankPerf(m)) return item('performance', `Performance ${perfName(m[4] === 0x3d ? 0 : m[4] - 0x1f, Math.min(99, m[5]))}`, cleanPerf(M, bytesOf(m)));
        if (isEditPerf(m) && !stored) return item('performance', 'Performance edit buffer', cleanPerf(M, bytesOf(m)));
        return [];
      });
    },
    skipOnSend, sendQuestion, fullDump, afterFullDump,
    // reads and stores that need answers keep the open device's api
    connectTasks: [{ label: 'Getting ready', run: async (api) => { live.set(api.ctx.data, { api, tail: Promise.resolve() }); } }],
    objects: [program, kit, performance],
    requests: [{ label: 'Performance edit buffer', bytes: (ctx) => askPerf(ctx), needs: 'reply' }],
    ...extra,
  };
  def._test = { M, unit, live, dump, channelOf, placeOf, storeByBank, readKit, convertPatch };
  return def;
}
