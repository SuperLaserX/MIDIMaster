// Korg MS2000 / MS2000R / MS2000B / MS2000BR: MIDI implementation from Korg's MS2000(R) MIDI
// Implementation (rev 1.1, re/ms2000/docs/MS2000_MIDIimp.TXT), checked on an MS2000R (OS 1.05) over
// MIDI. Value texts as the OS 1.05 image spells them (H8/300H, re/ms2000/fw). See docs/devices/korg-ms2000.md.
//
// SysEx F0 42 3g 58 ff ... F7 (g = global channel):
//   12 mode request -> 42 mode data (m 00 00 04: 0 Program Play, 1 LCD Edit, 2 Global)
//   10 current program request -> 40 (254 bytes)     1C all programs -> 4C (128 x 254)
//   0E global request -> 51 (200 bytes)               0F all data -> 50 (programs + global)
//   40 / 4C / 51 / 50 dumps are taken (reply 23, or 24 when protected); 11 00 pp writes the edit buffer
//   into program pp (21 / 22); 4E m 00 changes the mode (23); 41 pl ph vl vh changes one parameter
//   (14-bit signed value): taken in LCD Edit mode only (24 in Program Play, checked on the unit).
// Dump data is 7-in-8 packed: each group of 8 starts with the high bits of the next 7 bytes.
//
// Program (254 bytes): common 0-37, timbre 1 at 38, timbre 2 at 146 (Split / Dual), or the vocoder
// at 38-115 (Vocoder mode). Parameter IDs: common 000-02A, timbre 1 040 + n, timbre 2 0D0 + n,
// vocoder 160 + n (Tables 8, 10, 11).

import { korgRefusal } from './korg-refusal.js';
import { named, readText, readParam, writeParam } from '../../core/model/memmap.js';
import { ms2000Translator, setMs2000Name } from './korg-ms2000-translate.js';
import { LCD_A00, byteName, charRange } from '../generic/namefield.js';

const MODEL = 0x58;
export const PROGRAM_SIZE = 254;
export const GLOBAL_SIZE = 200;

// ------------------------------------------------------------------ 7-in-8 packing
export function unpack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 8) {
    const hi = b[k];
    for (let i = 1; i < 8 && k + i < b.length; i++) out.push(b[k + i] | (((hi >> (i - 1)) & 1) << 7));
  }
  return Uint8Array.from(out);
}
export function pack(b) {
  const out = [];
  for (let k = 0; k < b.length; k += 7) {
    const g = Array.from(b.slice(k, k + 7));
    out.push(g.reduce((a, x, i) => a | (((x >> 7) & 1) << i), 0), ...g.map((x) => x & 0x7f));
  }
  return out;
}

// ------------------------------------------------------------------ messages
const hdr = (ctx, f) => [0xf0, 0x42, 0x30 | ((ctx?.deviceId ?? 0) & 15), MODEL, f];
export const msg = {
  modeRequest: (ctx) => [...hdr(ctx, 0x12), 0xf7],
  mode: (ctx, mode) => [...hdr(ctx, 0x4e), mode, 0, 0xf7],
  programRequest: (ctx) => [...hdr(ctx, 0x10), 0xf7],
  allProgramsRequest: (ctx) => [...hdr(ctx, 0x1c), 0xf7],
  globalRequest: (ctx) => [...hdr(ctx, 0x0e), 0xf7],
  allDataRequest: (ctx) => [...hdr(ctx, 0x0f), 0xf7],
  program: (ctx, data) => [...hdr(ctx, 0x40), ...pack(data), 0xf7],
  allPrograms: (ctx, data) => [...hdr(ctx, 0x4c), ...pack(data), 0xf7],
  global: (ctx, data) => [...hdr(ctx, 0x51), ...pack(data), 0xf7],
  writeProgram: (ctx, n) => [...hdr(ctx, 0x11), 0, n & 0x7f, 0xf7],
  param: (ctx, id, v) => { const x = v & 0x3fff; return [...hdr(ctx, 0x41), id & 0x7f, (id >> 7) & 0x7f, x & 0x7f, x >> 7, 0xf7]; },
};

const isMs2000 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x42 && (raw[2] & 0xf0) === 0x30 && raw[3] === MODEL;
const fn = (raw) => (isMs2000(raw) ? raw[4] : -1);
const DUMPS = { 0x40: PROGRAM_SIZE, 0x4c: PROGRAM_SIZE * 128, 0x51: GLOBAL_SIZE, 0x50: PROGRAM_SIZE * 128 + GLOBAL_SIZE };
const dumpData = (raw) => unpack(raw.slice(5, -1));

const NAMES = {
  0x12: 'mode request', 0x10: 'current program request', 0x1c: 'all programs request', 0x0e: 'global request',
  0x0f: 'all data request', 0x11: 'program write request', 0x40: 'current program dump', 0x4c: 'all programs dump',
  0x51: 'global dump', 0x50: 'all data dump', 0x41: 'parameter change', 0x42: 'mode data', 0x4e: 'mode change',
  0x21: 'write completed', 0x22: 'write error', 0x23: 'data load completed', 0x24: 'data load error', 0x26: 'data format error',
};
function describe(raw) {
  if (!isMs2000(raw)) return null;
  const n = NAMES[raw[4]];
  return n ? `MS2000 ${n}` : null;
}

// ------------------------------------------------------------------ value texts
// As the OS 1.05 shows them: tools/korg/ms2000_texts.mjs runs the OS (tools/korg/ms2000_machine.mjs) as the
// receiver of every parameter change and reads its screen (re/ms2000/work/texts.json). The editor writes numbers
// without the leading zeros of the 3-digit LCD fields ("+05" -> "+5", "[%]" -> "%", "[cent]" -> " cent").
const NOTE = (v) => `${['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12]}${Math.floor(v / 12) - 1}`;
const plus = (v) => `${v >= 0 ? '+' : ''}${v}`;
const pan = (v) => (v < 0 ? `L${-v}` : v > 0 ? `R${v}` : 'CNT');
const L = {
  voiceMode: named(['Single', 'Split', 'Dual', 'Vocoder']),
  timbreVoice: named(['1+3', '2+2', '3+1']),
  scaleType: named(['Equal Temp', 'Pure Major', 'Pure Minor', 'Arabic', 'Pythagorea', 'Werckmeist', 'Kirnberger', 'Slendoro', 'Pelog', 'User Scale']),
  scaleKey: named(['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']),
  delayType: named(['StereoDelay', 'CrossDelay', 'L/R Delay']),
  modType: named(['Cho/Flg', 'Ensemble', 'Phaser']),
  // delay Time Base (T-2), LFO Sync Note (T-6), motion sequence resolution (T-7, OS string block 34324)
  delayNote: named(['1/32', '1/24', '1/16', '1/12', '3/32', '1/8', '1/6', '3/16', '1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1/1']),
  lfoNote: named(['1/1', '3/4', '2/3', '1/2', '3/8', '1/3', '1/4', '3/16', '1/6', '1/8', '3/32', '1/12', '1/16', '1/24', '1/32']),
  seqRes: named(['1/48', '1/32', '1/24', '1/16', '1/12', '3/32', '1/8', '1/6', '3/16', '1/4', '1/3', '3/8', '1/2', '2/3', '3/4', '1/1']),
  arpRes: named(['1/24', '1/16', '1/12', '1/8', '1/6', '1/4']),
  // EQ frequencies: the OS string at 34374 (4 characters a value)
  hiFreq: named(['1.00', '1.25', '1.50', '1.75', '2.00', '2.25', '2.50', '2.75', '3.00', '3.25', '3.50', '3.75', '4.00', '4.25', '4.50', '4.75', '5.00', '5.25', '5.50', '5.75', '6.00', '7.00', '8.00', '9.00', '10.0', '11.0', '12.0', '14.0', '16.0', '18.0'].map((s) => `${s}kHz`)),
  lowFreq: named([40, 50, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 480, 500, 600, 700, 800, 900, 1000].map((s) => `${s} Hz`)),
  arpType: named(['Up', 'Down', 'Alt 1', 'Alt 2', 'Random', 'Trigger']),
  arpRange: named(['1 Octave', '2 Octave', '3 Octave', '4 Octave']),
  arpTarget: named(['Both', 'Timbre 1', 'Timbre 2']),
  offOn: named(['OFF', 'ON']),
  disEna: named(['DIS', 'ENA']),
  assign: named(['Mono', 'Poly', 'Unison']),
  trigger: named(['Single', 'Multi']),
  priority: named(['Last', 'Low', 'High']),
  osc1Wave: named(['Saw', 'Pulse', 'Tri', 'Sin(Cross)', 'Vox Wave', 'DWGS', 'Noise', 'Audio In']),
  vocWave: named(['Saw', 'Pulse', 'Tri', 'Sin', 'Vox Wave', 'DWGS', 'Noise', 'Audio In']), // the carrier has no OSC 2 to cross
  osc2Wave: named(['Saw', 'Squ', 'Tri']),
  osc2Mod: named(['OFF', 'Ring', 'Sync', 'RingSync']),
  filterType: named(['24LPF', '12LPF', '12BPF', '12HPF']),
  ampSw: named(['EG 2', 'Gate']),
  lfo1Wave: named(['Saw', 'Squ', 'Tri', 'S/H']),
  lfo2Wave: named(['Saw', 'Squ(+)', 'Sin', 'S/H']),
  keySync: named(['OFF', 'Timbre', 'Voice']),
  source: named(['EG 1', 'EG 2', 'LFO 1', 'LFO 2', 'Velocty', 'KBD Trk', 'MIDI 1', 'MIDI 2']),
  dest: named(['Pitch', 'OSC2Ptch', 'OSC1Ctr1', 'NoiseLvl', 'Cutoff', 'Amp', 'Pan', 'LFO2Freq']),
  seqType: named(['Forward', 'Reverse', 'Alt 1', 'Alt 2']),
  runMode: named(['1 Shot', 'Loop']),
  motion: named(['Smooth', 'Step']),
  knob: named(['None', 'Pitch', 'Step Length', 'Portamento', 'OSC1 Ctrl1', 'OSC1 Ctrl2', 'OSC2 Semi', 'OSC2 Tune', 'OSC1 Level', 'OSC2 Level',
    'Noise Level', 'CutOff', 'Resonance', 'EG1 Int', 'KBD Trk', 'Amp Level', 'Panpot', 'EG1 Attack', 'EG1 Decay', 'EG1 Sustain', 'EG1 Release',
    'EG2 Attack', 'EG2 Decay', 'EG2 Sustain', 'EG2 Release', 'LFO1 Freq', 'LFO2 Freq', 'Patch1 Int', 'Patch2 Int', 'Patch3 Int', 'Patch4 Int']),
  formant: [[0, '0'], [1, '+1'], [2, '+2'], [3, '-1'], [4, '-2']],
  channel: [[-1, 'GLB'], ...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)])],
  // the 64 DWGS names the OS builds from its word list (2EED8: stems at 2F11F) with a number
  dwgs: named(['SynSine1', 'SynSine2', 'SynSine3', 'SynSine4', 'SynSine5', 'SynSine6', 'SynSine7', 'SynBass1', 'SynBass2', 'SynBass3', 'SynBass4',
    'SynBass5', 'SynBass6', 'SynBass7', 'SynWave1', 'SynWave2', 'SynWave3', 'SynWave4', 'SynWave5', 'SynWave6', 'SynWave7', 'SynWave8', 'SynWave9',
    '5thWave1', '5thWave2', '5thWave3', 'Digi1', 'Digi2', 'Digi3', 'Digi4', 'Digi5', 'Digi6', 'Digi7', 'Digi8', 'Endless', 'E.Piano1', 'E.Piano2',
    'E.Piano3', 'E.Piano4', 'Organ1', 'Organ2', 'Organ3', 'Organ4', 'Organ5', 'Organ6', 'Organ7', 'Clav1', 'Clav2', 'Guitar1', 'Guitar2', 'Guitar3',
    'Bass1', 'Bass2', 'Bass3', 'Bass4', 'Bass5', 'Bell1', 'Bell2', 'Bell3', 'Bell4', 'Voice1', 'Voice2', 'Voice3', 'Voice4'].map((n, i) => `${i + 1} ${n}`)),
};
export const LISTS = L;

// ------------------------------------------------------------------ OSC 1 Control 1 / 2
// What OSC 1 Control 1 and 2 do with each wave (the user, 2026-12-07: the knobs should say what they change). The
// MS2000's pages say only "Control 1" / "Control 2"; the meanings are Korg's (microKORG owner's manual, the same
// engine, pp. 18-21). With DWGS the OS 1.05 has no Control 1 / 2 page (the DWGS page takes Control 1's place:
// found running it), so they are shown without being changeable, and the DWGS list only with DWGS.
const OSC1_CONTROLS = [
  [['Waveform', 'Control 1: the waveform, from a sawtooth (0) to a sawtooth an octave up (127).'],
    ['LFO 1 Mod', 'Control 2: how deeply LFO 1 modulates the waveform set by Control 1.']],
  [['Pulse Width', 'Control 1: the pulse width, from 50 % (a square wave, 0) to 0 % (silent, 127).'],
    ['LFO 1 PWM', 'Control 2: how deeply LFO 1 modulates the pulse width (PWM).']],
  [['Waveform', 'Control 1: the waveform, from a triangle (0) to a wave an octave and a fifth up (127).'],
    ['LFO 1 Mod', 'Control 2: how deeply LFO 1 modulates the waveform set by Control 1.']],
  [['Cross Mod', 'Control 1: the depth of the cross modulation by OSC 2.'],
    ['LFO 1 X-Mod', 'Control 2: how deeply LFO 1 modulates the cross modulation depth.']],
  [['Waveform', 'Control 1: the waveform.'],
    ['LFO 1 Mod', 'Control 2: how deeply LFO 1 modulates the waveform set by Control 1.']],
  [['Control 1', 'No effect with DWGS: the DWGS list selects the wave.'],
    ['Control 2', 'No effect with DWGS: the DWGS list selects the wave.']],
  [['LPF Cutoff', 'Control 1: the cutoff of the noise\'s own low-pass filter (24 tunes the resonance to the played pitch).'],
    ['Resonance', 'Control 2: the resonance of the noise\'s low-pass filter.']],
  [['In 1/2 Balance', 'Control 1: the balance of AUDIO IN 1 and 2 (127 only IN 1, 0 only IN 2).'],
    ['LFO 1 Mod', 'Control 2: how deeply LFO 1 modulates the balance set by Control 1.']],
];
// the vocoder carrier's Sin has no OSC 2 to cross: Control 1 shapes the wave
const VOC_SIN = [['Waveform', 'Control 1: the waveform.'], ['LFO 1 Mod', 'Control 2: how deeply LFO 1 modulates the waveform set by Control 1.']];
export const DWGS_WAVE = 5;

/** The dynamic view of OSC 1 Control `n` (1 or 2) for OSC 1 wave `wave`: {label, help, readOnly}. */
export function osc1Control(n, wave, { vocoder = false } = {}) {
  const [label, help] = (vocoder && wave === 3 ? VOC_SIN : OSC1_CONTROLS[wave] || OSC1_CONTROLS[0])[n - 1];
  return { label, help, readOnly: wave === DWGS_WAVE };
}

/** The dynamic view of the DWGS wave list: changeable with Wave DWGS only. */
export const osc1Dwgs = (wave) => (wave === DWGS_WAVE ? { readOnly: false } : { readOnly: true, help: 'Used with Wave DWGS only.' });

// ------------------------------------------------------------------ program parameters
// P(offset, label, extra): extra.id = the 41 parameter ID; values are the shown ones (bias 64 for the
// "64 +/- n" bytes, signed for the -1 / +/-100 bytes), so a 41 message carries readParam's value.
const P = (offset, label, extra = {}) => ({ offset, label, ...extra });
const U7 = { min: 0, max: 127 };
const C63 = { bias: 64, min: -63, max: 63, format: plus };
const bit = (shift, extra = {}) => ({ shift, bits: 1, options: L.offOn, ...extra });
const VMODE = (d) => (d[16] >> 4) & 3;

// Voice Mode across Vocoder: the bytes from 38 on change meaning. The MS2000 keeps the last synth timbres and the
// last vocoder data of its edit buffer (saved whenever the edit buffer leaves that kind, by a mode change or a 40
// load) and brings them back on the next Voice Mode change (checked on the unit: the timbres of the program before,
// the vocoder data with its last edit). The editor does the same with its own memory (else the factory INIT
// Program timbres or the factory H09 Vocoder Ens data) and sends such a change as the whole program (40), so
// the edit buffer holds exactly what the editor shows.
const VOC_INIT = [255, 112, 10, 64, 66, 64, 69, 0, 0, 119, 0, 0, 1, 0, 0, 127, 0, 40, 64, 100, 30, 0, 64, 20, 2, 64, 50, 127, 0, 0, 64, 64,
  0, 64, 127, 0, 0, 64, 127, 45, 2, 38, 11, 2, 70, 2, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 127, 64,
  49, 79, 1, 127, 43, 92, 49, 77, 38, 89, 1, 125, 55, 74, 64];
const keep = { synth: null, voc: null, crossed: false };
function setVoiceMode(d, v) {
  const old = VMODE(d);
  keep.crossed = (old === 3) !== (v === 3);
  if (keep.crossed && old === 3) {
    keep.voc = d.slice(38, 116);
    d.set(keep.synth || initProgram().slice(38, 254), 38);
  } else if (keep.crossed) {
    keep.synth = d.slice(38, 254);
    d.set(keep.voc || VOC_INIT, 38);
    d.fill(0, 116, 254);
  }
  d[16] = (d[16] & 0xcf) | ((v & 3) << 4);
}

const COMMON = [
  P(16, 'Voice Mode', {
    shift: 4, bits: 2, options: L.voiceMode, id: 0x010, group: 'Voice', relayout: true, get: VMODE, set: setVoiceMode,
    // from: the program sent before (the Generator page): across Vocoder there is no change message, the whole program
    send: (v, ctx, d, from) => (from ? ((VMODE(from) === 3) !== (v === 3) ? null : listMessages(ctx, 0x010, v, from))
      : keep.crossed ? msg.program(ctx, d) : editMessages(ctx, 0x010, v)),
    help: 'Changing to or from Vocoder replaces the sound settings (as on the MS2000): the editor sends the whole program.',
  }),
  P(16, 'Timbre Voice', { shift: 6, bits: 2, options: L.timbreVoice, id: 0x012, group: 'Voice', help: 'How the four voices are shared between the timbres in the Split and Dual modes.' }),
  P(18, 'Split Point', { ...U7, format: NOTE, id: 0x011, group: 'Voice', help: 'The lowest key of timbre 2 in Split mode.' }),
  P(17, 'Scale', { shift: 0, bits: 4, options: L.scaleType, id: 0x013, group: 'Voice' }),
  P(17, 'Scale Key', { shift: 4, bits: 4, options: L.scaleKey, id: 0x014, group: 'Voice' }),
  // bytes 12-13 ("not use" in the MIDI implementation; factory programs hold Korg data there, byte 13 a sound
  // category), 14, 15, 37 and byte 11 of each timbre: the OS 1.05 never shows or uses them, it only copies and sends
  // them with the program (traced in the OS, docs/devices/korg-ms2000.md); not parameters, kept as they are
  P(22, 'Type', { options: L.delayType, id: 0x015, group: 'Delay FX' }),
  P(19, 'Tempo Sync', bit(7, { id: 0x029, group: 'Delay FX' })),
  P(19, 'Sync Note', { shift: 0, bits: 4, options: L.delayNote, id: 0x02a, group: 'Delay FX', help: 'The delay time as a note length when Tempo Sync is on (the MS2000 shows this page then).' }),
  P(20, 'Delay Time', { ...U7, id: 0x016, group: 'Delay FX' }),
  P(21, 'Depth', { ...U7, id: 0x017, group: 'Delay FX' }),
  P(25, 'Type', { options: L.modType, id: 0x018, group: 'Mod FX' }),
  P(23, 'LFO Speed', { ...U7, id: 0x019, group: 'Mod FX' }),
  P(24, 'Depth', { ...U7, id: 0x01a, group: 'Mod FX' }),
  P(26, 'HiEQFreq', { options: L.hiFreq, id: 0x025, group: 'EQ' }),
  P(27, 'HiEQGain', { bias: 64, min: -12, max: 12, format: plus, id: 0x026, group: 'EQ' }),
  P(28, 'LowEQFreq', { options: L.lowFreq, id: 0x027, group: 'EQ' }),
  P(29, 'LowEQGain', { bias: 64, min: -12, max: 12, format: plus, id: 0x028, group: 'EQ' }),
  P(32, 'Arpeggio', bit(7, { id: 0x01b, group: 'Arpeggio', help: 'The ARPEGGIATOR ON/OFF key (no page on the display).' })),
  P(33, 'Type', { shift: 0, bits: 4, options: L.arpType, id: 0x01c, group: 'Arpeggio' }),
  P(33, 'Range', { shift: 4, bits: 4, options: L.arpRange, id: 0x01d, group: 'Arpeggio' }),
  P(32, 'Latch', bit(6, { id: 0x01e, group: 'Arpeggio', help: 'The LATCH key (no page on the display).' })),
  P(30, 'Tempo', { size: 2, min: 20, max: 300, id: 0x01f, group: 'Arpeggio', help: 'Also the tempo of the motion sequences and the synced LFOs and delay.' }),
  P(34, 'Gate Time', { min: 0, max: 100, format: (v) => `${v}%`, id: 0x020, group: 'Arpeggio' }),
  P(32, 'Target', { shift: 4, bits: 2, options: L.arpTarget, id: 0x021, group: 'Arpeggio' }),
  P(32, 'Key Sync', bit(0, { id: 0x022, group: 'Arpeggio' })),
  P(35, 'Resolution', { options: L.arpRes, id: 0x023, group: 'Arpeggio' }),
  P(36, 'Swing', { signed: true, bits: 8, min: -100, max: 100, format: (v) => `${plus(v)}%`, id: 0x024, group: 'Arpeggio' }),
].map((p) => ({ ...p, section: 'common' }));

/** One synth timbre (Table 2) at `base` with parameter IDs from `idb` (Table 10). */
function timbre(t) {
  const base = t ? 146 : 38;
  const idb = t ? 0xd0 : 0x40;
  const sec = `t${t + 1}`;
  const seq = `t${t + 1}seq`;
  const T = (o, label, id, extra = {}) => P(base + o, label, { id: idb + id, section: sec, ...extra });
  const steps = (s) => Array.from({ length: 16 }, (_, i) => T(54 + s * 18 + 2 + i, `Step ${i + 1}`, 0x48 + s * 0x12 + i, {
    ...C63, group: `Motion SEQ (Timbre ${t + 1})`, section: seq, seqLane: s, seqStep: i,
  }));
  const seqLane = (s) => [
    T(54 + s * 18, 'Knob', 0x46 + s * 0x12, { options: L.knob, group: `Motion SEQ (Timbre ${t + 1})`, section: seq, seqLane: s, laneKnob: true }),
    T(55 + s * 18, 'Motion', 0x47 + s * 0x12, { shift: 0, bits: 1, options: L.motion, group: `Motion SEQ (Timbre ${t + 1})`, section: seq, seqLane: s, motionType: true }),
    ...steps(s),
  ];
  // PATCH 1-4 pages: "SOURCE >DEST" on one line, then Intensity (source / destination 8-15 crash the OS 1.05:
  // its routing jump tables have 8 entries and no range check; found running the OS)
  const patch = (n) => [
    T(44 + n * 2, 'Source', 0x32 + n * 3, { shift: 0, bits: 4, options: L.source, group: `Patch ${n + 1}`, patchSlot: n }),
    T(44 + n * 2, 'Dest', 0x33 + n * 3, { shift: 4, bits: 4, options: L.dest, group: `Patch ${n + 1}`, patchSlot: n }),
    T(45 + n * 2, 'Intensity', 0x34 + n * 3, { ...C63, group: `Patch ${n + 1}`, patchSlot: n }),
  ];
  const list = [
    T(1, 'Assign', 0x00, { shift: 6, bits: 2, options: L.assign, group: 'Voice' }),
    T(1, 'Trigger', 0x01, { shift: 3, bits: 1, options: L.trigger, group: 'Voice', help: 'Mono and Unison only (the MS2000 shows the page then).' }),
    T(1, 'Priority', 0x3e, { shift: 0, bits: 2, options: L.priority, group: 'Voice' }),
    T(2, 'Detune', 0x02, { min: 0, max: 99, format: (v) => `${v} cent`, group: 'Voice', unisonOnly: true }),
    T(0, 'MIDI Ch', 0x03, { signed: true, bits: 8, min: -1, max: 15, options: L.channel, group: 'Voice', help: 'GLB: the global MIDI channel. The MS2000 marks a channel equal to the global one with G.' }),
    T(5, 'Transpose', 0x04, { bias: 64, min: -24, max: 24, format: plus, group: 'Pitch' }),
    T(3, 'Tune', 0x05, { bias: 64, min: -50, max: 50, format: (v) => `${plus(v)} cent`, group: 'Pitch' }),
    T(4, 'Bend Range', 0x08, { bias: 64, min: -12, max: 12, format: plus, group: 'Pitch' }),
    T(6, 'Vibrato Int', 0x06, { ...C63, group: 'Pitch' }),
    T(15, 'Portamento', 0x07, { shift: 0, bits: 7, ...U7, group: 'Pitch' }),
    T(7, 'Wave', 0x09, { options: L.osc1Wave, group: 'OSC 1', relayout: true }),
    T(8, 'Control 1', 0x0a, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(1, d[base + 7]) }),
    T(9, 'Control 2', 0x0b, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(2, d[base + 7]) }),
    T(10, 'DWGS', 0x0c, { options: L.dwgs, group: 'OSC 1', dynamic: (d) => osc1Dwgs(d[base + 7]) }),
    T(12, 'Wave', 0x0d, { shift: 0, bits: 2, options: L.osc2Wave, group: 'OSC 2' }),
    T(12, 'OSC Mod', 0x0e, { shift: 4, bits: 2, options: L.osc2Mod, group: 'OSC 2' }),
    T(13, 'Semitone', 0x0f, { bias: 64, min: -24, max: 24, format: plus, group: 'OSC 2' }),
    T(14, 'Tune', 0x10, { ...C63, group: 'OSC 2' }),
    T(16, 'OSC 1 Level', 0x11, { ...U7, group: 'Mixer' }),
    T(17, 'OSC 2 Level', 0x12, { ...U7, group: 'Mixer' }),
    T(18, 'Noise Level', 0x13, { ...U7, group: 'Mixer' }),
    T(19, 'Type', 0x14, { options: L.filterType, group: 'Filter' }),
    T(20, 'Cutoff', 0x15, { ...U7, group: 'Filter' }),
    T(21, 'Resonance', 0x16, { ...U7, group: 'Filter' }),
    T(22, 'EG 1 Int', 0x17, { ...C63, group: 'Filter' }),
    T(24, 'KBD Track', 0x18, { ...C63, group: 'Filter' }),
    T(23, 'Vel Sense', 0x22, { ...C63, group: 'Filter', help: 'How velocity changes the EG1 intensity.' }),
    T(25, 'Level', 0x19, { ...U7, group: 'Amp' }),
    T(26, 'Panpot', 0x1a, { bias: 64, min: -63, max: 63, format: pan, group: 'Amp' }),
    T(27, 'Amp Sw', 0x1b, { shift: 6, bits: 1, options: L.ampSw, group: 'Amp', help: 'The amp level follows EG 2, or opens fully while a key is held (Gate).' }),
    T(27, 'Distortion', 0x1c, bit(0, { group: 'Amp' })),
    T(28, 'Vel Sense', 0x27, { ...C63, group: 'Amp' }),
    T(29, 'KBD Track', 0x1d, { ...C63, group: 'Amp' }),
    T(30, 'Attack', 0x1e, { ...U7, group: 'EG 1' }),
    T(31, 'Decay', 0x1f, { ...U7, group: 'EG 1' }),
    T(32, 'Sustain', 0x20, { ...U7, group: 'EG 1' }),
    T(33, 'Release', 0x21, { ...U7, group: 'EG 1' }),
    T(1, 'EG Reset', 0x7c, bit(4, { group: 'EG 1' })),
    T(34, 'Attack', 0x23, { ...U7, group: 'EG 2' }),
    T(35, 'Decay', 0x24, { ...U7, group: 'EG 2' }),
    T(36, 'Sustain', 0x25, { ...U7, group: 'EG 2' }),
    T(37, 'Release', 0x26, { ...U7, group: 'EG 2' }),
    T(1, 'EG Reset', 0x7d, bit(5, { group: 'EG 2' })),
    T(38, 'Wave', 0x28, { shift: 0, bits: 2, options: L.lfo1Wave, group: 'LFO 1' }),
    T(38, 'Key Sync', 0x2c, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 1' }),
    T(40, 'Tempo Sync', 0x2b, bit(7, { group: 'LFO 1' })),
    T(39, 'Frequency', 0x29, { ...U7, group: 'LFO 1' }),
    T(40, 'Sync Note', 0x2a, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 1', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    T(41, 'Wave', 0x2d, { shift: 0, bits: 2, options: L.lfo2Wave, group: 'LFO 2' }),
    T(41, 'Key Sync', 0x31, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 2' }),
    T(43, 'Tempo Sync', 0x30, bit(7, { group: 'LFO 2' })),
    T(42, 'Frequency', 0x2e, { ...U7, group: 'LFO 2' }),
    T(43, 'Sync Note', 0x2f, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 2', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    ...[0, 1, 2, 3].flatMap(patch),
    T(52, 'SEQ', 0x40, bit(7, { group: 'SEQ Common', section: seq, help: 'The SEQ ON/OFF key (no page on the display).' })),
    T(53, 'Last Step', 0x41, { shift: 4, bits: 4, options: named(Array.from({ length: 16 }, (_, i) => String(i + 1))), group: 'SEQ Common', section: seq }),
    T(53, 'Seq Type', 0x42, { shift: 2, bits: 2, options: L.seqType, group: 'SEQ Common', section: seq }),
    T(52, 'Run Mode', 0x43, { shift: 6, bits: 1, options: L.runMode, group: 'SEQ Common', section: seq, help: 'With Key Sync OFF the sequence always loops.' }),
    T(53, 'Key Sync', 0x44, { shift: 0, bits: 2, options: L.keySync, group: 'SEQ Common', section: seq }),
    T(52, 'Resolution', 0x45, { shift: 0, bits: 5, options: L.seqRes, group: 'SEQ Common', section: seq }),
    ...[0, 1, 2].flatMap(seqLane),
  ];
  return list.map((p) => ({ ...p, timbre: t }));
}

/** The vocoder (Table 4 at 38, Table 11 IDs 160 + n). */
function vocoder() {
  const V = (o, label, id, extra = {}) => P(38 + o, label, { id: 0x160 + id, section: 'voc', vocoder: true, ...extra });
  return [
    V(1, 'Assign', 0x00, { shift: 6, bits: 2, options: L.assign, group: 'Voice' }),
    V(1, 'Trigger', 0x01, { shift: 3, bits: 1, options: L.trigger, group: 'Voice', help: 'Mono and Unison only (the MS2000 shows the page then).' }),
    // Priority and the EG resets: IDs 164, 166, 167 are "none" in Table 11, yet the OS 1.05 has their pages (VOICE,
    // EG 1, EG 2) and stores them in byte +1 as a timbre does (found running the OS; factory vocoders hold resets on)
    V(1, 'Priority', 0x04, { shift: 0, bits: 2, options: L.priority, group: 'Voice' }),
    V(2, 'Detune', 0x02, { min: 0, max: 99, format: (v) => `${v} cent`, group: 'Voice', help: 'Unison only (the MS2000 shows the page then).' }), // taken in any Assign mode (checked)
    V(0, 'MIDI Ch', 0x03, { signed: true, bits: 8, min: -1, max: 15, options: L.channel, group: 'Voice', help: 'GLB: the global MIDI channel. The MS2000 marks a channel equal to the global one with G.' }),
    V(5, 'Transpose', 0x08, { bias: 64, min: -24, max: 24, format: plus, group: 'Pitch' }),
    V(3, 'Tune', 0x09, { bias: 64, min: -50, max: 50, format: (v) => `${plus(v)} cent`, group: 'Pitch' }),
    V(6, 'Vibrato Int', 0x0a, { ...C63, group: 'Pitch' }),
    V(14, 'Portamento', 0x0b, { shift: 0, bits: 7, ...U7, group: 'Pitch' }),
    V(4, 'Bend Range', 0x0c, { bias: 64, min: -12, max: 12, format: plus, group: 'Pitch' }),
    V(7, 'Wave', 0x10, { options: L.vocWave, group: 'OSC 1', relayout: true }),
    V(8, 'Control 1', 0x11, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(1, d[38 + 7], { vocoder: true }) }),
    V(9, 'Control 2', 0x12, { ...U7, group: 'OSC 1', dynamic: (d) => osc1Control(2, d[38 + 7], { vocoder: true }) }),
    V(10, 'DWGS', 0x13, { options: L.dwgs, group: 'OSC 1', dynamic: (d) => osc1Dwgs(d[38 + 7]) }),
    V(15, 'OSC 1 Level', 0x18, { ...U7, group: 'Mixer' }),
    V(16, 'Inst Level', 0x19, { ...U7, group: 'Mixer', help: 'The level of AUDIO IN 2 (the instrument input) as a carrier.' }),
    V(17, 'Noise Level', 0x1a, { ...U7, group: 'Mixer' }),
    V(19, 'Gate Sense', 0x1c, { ...U7, group: 'Audio In 2' }),
    V(20, 'Threshold', 0x1d, { ...U7, group: 'Audio In 2' }),
    V(18, 'HPF Level', 0x1b, { ...U7, group: 'Audio In 2' }),
    V(12, 'HPF Gate', 0x1e, { shift: 0, bits: 1, options: L.disEna, group: 'Audio In 2' }),
    V(21, 'Formant Shift', 0x20, { options: L.formant, group: 'Filter' }),
    V(22, 'Cutoff', 0x21, { ...C63, group: 'Filter' }),
    V(23, 'Resonance', 0x22, { ...U7, group: 'Filter' }),
    V(24, 'Mod Src', 0x23, { options: L.source, group: 'Filter' }),
    V(25, 'Mod Int', 0x24, { ...C63, group: 'Filter' }),
    V(26, 'E.F.Sense', 0x25, { ...U7, group: 'Filter' }),
    V(27, 'Level', 0x28, { ...U7, group: 'Amp' }),
    V(28, 'Direct Level', 0x29, { ...U7, group: 'Amp' }),
    V(29, 'Distortion', 0x2a, bit(0, { group: 'Amp' })),
    V(30, 'Vel Sense', 0x2b, { ...C63, group: 'Amp' }),
    V(31, 'KBD Track', 0x2c, { ...C63, group: 'Amp' }),
    V(32, 'Attack', 0x34, { ...U7, group: 'EG 1' }),
    V(33, 'Decay', 0x35, { ...U7, group: 'EG 1' }),
    V(34, 'Sustain', 0x36, { ...U7, group: 'EG 1' }),
    V(35, 'Release', 0x37, { ...U7, group: 'EG 1' }),
    V(1, 'EG Reset', 0x06, bit(4, { group: 'EG 1' })),
    V(36, 'Attack', 0x30, { ...U7, group: 'EG 2' }),
    V(37, 'Decay', 0x31, { ...U7, group: 'EG 2' }),
    V(38, 'Sustain', 0x32, { ...U7, group: 'EG 2' }),
    V(39, 'Release', 0x33, { ...U7, group: 'EG 2' }),
    V(1, 'EG Reset', 0x07, bit(5, { group: 'EG 2' })),
    V(40, 'Wave', 0x38, { shift: 0, bits: 2, options: L.lfo1Wave, group: 'LFO 1' }),
    V(40, 'Key Sync', 0x3c, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 1' }),
    V(42, 'Tempo Sync', 0x3b, bit(7, { group: 'LFO 1' })),
    V(41, 'Frequency', 0x39, { ...U7, group: 'LFO 1' }),
    V(42, 'Sync Note', 0x3a, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 1', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    V(43, 'Wave', 0x40, { shift: 0, bits: 2, options: L.lfo2Wave, group: 'LFO 2' }),
    V(43, 'Key Sync', 0x44, { shift: 4, bits: 2, options: L.keySync, group: 'LFO 2' }),
    V(45, 'Tempo Sync', 0x43, bit(7, { group: 'LFO 2' })),
    V(44, 'Frequency', 0x41, { ...U7, group: 'LFO 2' }),
    V(45, 'Sync Note', 0x42, { shift: 0, bits: 5, options: L.lfoNote, group: 'LFO 2', help: 'The LFO speed as a note length when Tempo Sync is on.' }),
    // CH LEVEL / CH PAN pages ("CH[01]" ... "CH[16]"): the 16 bands of the vocoder, shown as one band view
    ...Array.from({ length: 16 }, (_, i) => V(46 + i, `CH ${i + 1} Level`, 0x50 + i, { ...U7, group: 'Channels', vocCh: i, band: 'level' })),
    ...Array.from({ length: 16 }, (_, i) => V(62 + i, `CH ${i + 1} Pan`, 0x60 + i, { bias: 64, min: -63, max: 63, format: pan, group: 'Channels', vocCh: i, band: 'pan' })),
  ];
}

// Which parameters a voice mode uses: timbre 1 in Single / Split / Dual, timbre 2 in Split / Dual,
// the vocoder in Vocoder mode (its bytes are timbre 1 bytes then).
const usedIn = (p, mode) => (p.vocoder ? mode === 3 : p.timbre === 1 ? mode === 1 || mode === 2 : p.timbre === 0 ? mode !== 3 : true);
// motion sequence steps follow their lane Knob (NOTE 9): Pitch -24..+24, Step Length -6..+6
function stepRange(p, d) {
  const base = p.timbre ? 146 : 38;
  const knob = d[base + 54 + p.seqLane * 18];
  return knob === 1 ? { min: -24, max: 24 } : knob === 2 ? { min: -6, max: 6 } : { min: -63, max: 63 };
}

function finish(list) {
  return list.map((p) => {
    const q = { key: p.key ?? (p.vocoder ? `v${(p.id - 0x160).toString(16)}` : p.timbre !== undefined ? `t${p.timbre + 1}_${(p.id - (p.timbre ? 0xd0 : 0x40)).toString(16)}` : `c${p.id.toString(16)}`), group: 'Other', ...p };
    const extra = q.seqStep !== undefined;
    if (q.section !== 'common') {
      const own = p.dynamic; // a parameter's own view (OSC 1 Control 1 / 2 and DWGS by wave)
      q.dynamic = (d, ctx) => {
        const r = { ...(own ? own(d, ctx) : {}), hidden: !usedIn(q, VMODE(d)) };
        if (extra) Object.assign(r, stepRange(q, d));
        // the MS2000 takes a Unison Detune change only while Assign is Unison (checked on the unit: 23, value kept)
        if (q.unisonOnly && (d[q.offset - 1] >> 6) !== 2) Object.assign(r, { readOnly: true, help: 'Set Assign to Unison to change it.' });
        // a Step Length lane always moves in steps: the MS2000 shows Step whatever the byte holds
        if (q.motionType && d[q.offset - 1] === 2) Object.assign(r, { readOnly: true, options: [[0, 'Step'], [1, 'Step']], help: 'With the knob on Step Length the motion is always Step.' });
        return r;
      };
    }
    return q;
  });
}

export const PROGRAM = finish([...COMMON, ...timbre(0), ...timbre(1), ...vocoder()]);
const BY_ID = new Map(PROGRAM.filter((p) => p.id !== undefined).map((p) => [p.id, p]));

// ------------------------------------------------------------------ unit state and sending
// Parameter changes (41) are taken in LCD Edit mode only; dumps in any mode. The definition remembers
// the mode it last set or saw (42 / 4E from the unit) and switches to LCD Edit before an edit. The user can
// leave LCD Edit on the panel (EXIT, PROGRAM) without the unit saying so: its next answer to a change is then
// 24 DATA LOAD ERROR, and the changes of the last moments are sent again after a switch to LCD Edit (once).
const unit = { mode: null, recent: new Map(), api: null };
const RECENT_MS = 2000;
function needEdit(ctx) {
  if (unit.mode === 1) return [];
  unit.mode = 1;
  return [msg.mode(ctx, 1)];
}
function noteMode(raw) {
  const f = fn(raw);
  if (f === 0x42 || f === 0x4e) unit.mode = raw[5];
}
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/** A parameter change on its way: remembered for a resend after a 24. */
function editMessages(ctx, id, v) {
  const m = msg.param(ctx, id, v);
  unit.recent.set(id, { m, at: now() });
  return [...needEdit(ctx), m];
}
/** A parameter change of the Generator page's change list (from: the program sent before, one list per from): LCD Edit
 *  first in each list unless the editor knows the unit is in it; the unit's mode is not taken as set, since the page
 *  may send the whole program instead of the list. */
let listFrom = null;
function listMessages(ctx, id, v, from) {
  const m = msg.param(ctx, id, v);
  unit.recent.set(id, { m, at: now() });
  if (unit.mode === 1 || listFrom === from) return [m];
  listFrom = from;
  return [msg.mode(ctx, 1), m];
}
/** The changes to send again when the unit refused one (24): LCD Edit first. */
function refused(ctx) {
  const t = now();
  const again = [...unit.recent.values()].filter((r) => t - r.at < RECENT_MS).map((r) => r.m);
  unit.recent.clear();
  if (!again.length) return null;
  unit.mode = 1;
  return [msg.mode(ctx, 1), ...again];
}

const REPLY_BYTES = { 0x40: 300, 0x51: 240, 0x4c: 37200, 0x50: 37400, 0x42: 10 };
async function ask(api, bytes, want) {
  const c = api.g.client;
  const timeout = (c.s?.timeout ?? 2500) + ((REPLY_BYTES[want] ?? 200) / (c.s?.replyBps || c.s?.bytesPerSecond || 2900)) * 1000 + 1000;
  const reply = await c.request(Uint8Array.from(bytes), { match: (_m, r) => [want, 0x24, 0x26].includes(fn(r)), timeout });
  const r = reply.raw ?? reply;
  if (fn(r) !== want) throw new Error(fn(r) === 0x24 ? 'The MS2000 refused the request.' : 'The MS2000 did not understand the request.');
  return r;
}

let busy = Promise.resolve();
const serial = (f) => (...args) => { const run = busy.then(() => f(...args)); busy = run.catch(() => {}); return run; };

const fetchProgram = serial(async (api) => { unit.api = api; return dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, PROGRAM_SIZE); });
const fetchMode = serial(async (api) => { const r = await ask(api, msg.modeRequest(api.ctx), 0x42); unit.mode = r[5]; return r[5]; });

const nameOf = (d) => readText(d, 0, 12, (b) => (b < 32 || b > 126 ? 32 : b));
const pc = (ctx, n) => [0xc0 | ((ctx?.deviceId ?? 0) & 15), n & 0x7f];
export const slotLabel = (_bank, i) => `${'ABCDEFGH'[i >> 4]}${String((i & 15) + 1).padStart(2, '0')}`;

// all 128 names from one 4C dump (about 12 s at MIDI speed)
const scanPrograms = serial(async (api, _bank, onName) => {
  const d = dumpData(await ask(api, msg.allProgramsRequest(api.ctx), 0x4c));
  for (let i = 0; i < 128 && (i + 1) * PROGRAM_SIZE <= d.length; i++) onName(i, nameOf(d.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE)));
});
// a program: selected by a program change in Program Play (the unit program change map is
// identity from the factory), then the edit buffer read
const fetchSlot = serial(async (api, _bank, i) => {
  unit.mode = 0;
  api.send([msg.mode(api.ctx, 0), pc(api.ctx, i)]);
  await new Promise((r) => setTimeout(r, 200));
  return dumpData(await ask(api, msg.programRequest(api.ctx), 0x40)).slice(0, PROGRAM_SIZE);
});

// ------------------------------------------------------------------ Branch Library
function libraryItems(msgs, ctx) {
  const items = [];
  // edit buffer items last: the program items write through the edit buffer, so a selection sent back ends with
  // the edit buffer the dump holds
  const edits = [];
  const slotItems = (d, from) => {
    for (let i = 0; i < 128 && (i + 1) * PROGRAM_SIZE <= d.length; i++) {
      const one = d.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
      items.push({
        key: `${from}p:${i}`, label: `Program ${slotLabel(0, i)}`, name: nameOf(one), object: 'program', single: one,
        msgs: [msg.program(ctx, one), msg.writeProgram(ctx, i)].map((x) => Uint8Array.from(x)),
      });
    }
  };
  for (const m of msgs) {
    const f = fn(m);
    if (f === 0x4c) slotItems(dumpData(m), '');
    else if (f === 0x50 && m.length > 10) {
      const d = dumpData(m);
      slotItems(d.slice(0, 128 * PROGRAM_SIZE), 'a');
      const glob = d.slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE);
      if (glob.length === GLOBAL_SIZE) items.push({ key: 'ag', label: 'Global (from all data)', name: '', object: 'global', single: glob, msgs: [Uint8Array.from(msg.global(ctx, glob))] });
      // no item for the whole message: its programs and global are the items above (sent back the same way,
      // rewriteOnSend), so a selection never sends a program twice
    } else if (f === 0x40) {
      edits.push({ key: `e${edits.length}`, label: 'Program (edit buffer)', name: nameOf(dumpData(m)), object: 'program', msgs: [m] });
    } else {
      const glob = f === 0x51 ? dumpData(m).slice(0, GLOBAL_SIZE) : null;
      items.push({ key: `x${items.length}`, label: isMs2000(m) ? `MS2000 ${NAMES[m[4]] || 'message'}` : 'Other message', name: '', object: glob ? 'global' : null, ...(glob ? { single: glob } : {}), msgs: [m] });
    }
  }
  return [...items, ...edits];
}

// Sending a dump back (Branch Library, generic/views/librarian.js). This MS2000R refuses the 37 KB all data (50)
// and all programs (4C) messages through its MIDI interface (24 after 4 s, nothing written; the OS 1.05 in the
// emulator takes them), so each goes as the program items do: every program into the edit buffer (40), then its
// write request (11 00 pp), then the global (51) of an all data dump. A whole 50 / 4C ends with the current
// program reloaded into the edit buffer (found running the OS); the writes leave the last program there instead,
// so the edit buffer of a complete dump (its 40 before the 50) goes again at the end. Each 40 / 51 waits for
// 23 / 24 and each write for 21 / 22 (awaitOnSend): a write keeps the MS2000 busy about a second (its flash
// sector is erased and written again), and a message sent meanwhile is lost (checked on the unit).
const sendBack = { cand: null, edit: null, armed: false };
const sized = (m) => DUMPS[fn(m)] !== undefined && m.length > 6 && m[m.length - 1] === 0xf7 && dumpData(m).length >= DUMPS[fn(m)];
const channelled = (m, ctx) => { const x = Uint8Array.from(m); x[2] = 0x30 | ((ctx?.deviceId ?? 0) & 15); return x; };
function rewriteOnSend(m, ctx) {
  if (!isMs2000(m)) return null;
  // the state lives for one send: the generic page rewrites all its messages in one synchronous pass
  if (!sendBack.armed) { sendBack.armed = true; queueMicrotask(() => Object.assign(sendBack, { cand: null, edit: null, armed: false })); }
  const f = fn(m);
  const own = (m[2] & 15) === ((ctx?.deviceId ?? 0) & 15);
  // the MS2000 takes SysEx on its global channel only: a dump taken on another channel goes on the unit's
  const mine = own ? m : channelled(m, ctx);
  if (f === 0x40) { if (sendBack.cand) sendBack.edit = sendBack.cand; sendBack.cand = mine; }
  else if (f === 0x11) sendBack.cand = null; // a program item: its 40 was for the write
  else if ((f === 0x4c || f === 0x50) && sized(m)) {
    const d = dumpData(m);
    const out = [];
    for (let i = 0; i < 128; i++) out.push(msg.program(ctx, d.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE)), msg.writeProgram(ctx, i));
    if (f === 0x50) out.push(msg.global(ctx, d.slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE)));
    const edit = sendBack.cand || sendBack.edit;
    if (edit) out.push(edit);
    sendBack.cand = null;
    sendBack.edit = null;
    return out;
  } else if (f === 0x41) return [msg.mode(ctx, 1), mine]; // taken in LCD Edit mode only
  return own ? null : [mine];
}
const ANSWERS = [0x21, 0x22, 0x23, 0x24, 0x26, 0x42];
const REQUESTS = [0x0e, 0x0f, 0x10, 0x12, 0x1c];
function skipOnSend(m) {
  const f = fn(m);
  if (ANSWERS.includes(f)) return 'answers of the MS2000 (not data it takes)';
  if (REQUESTS.includes(f)) return 'requests (they ask the MS2000 for data)';
  if (DUMPS[f] !== undefined && !sized(m)) return 'incomplete dumps';
  return null;
}
function awaitOnSend(m) {
  const f = fn(m);
  const is = (...list) => (raw) => list.includes(fn(raw));
  if (f === 0x11) return { answer: is(0x21, 0x22, 0x24, 0x26), ok: is(0x21), timeout: 5000 };
  // a whole 4C / 50 (not sent by the Branch Library: rewritten above) is answered after its 12 s on the wire
  if (DUMPS[f] !== undefined || f === 0x41 || f === 0x4e) return { answer: is(0x23, 0x24, 0x26), ok: is(0x23), timeout: 5000 + Math.round((m.length / 2900) * 1000) };
  return null;
}

function fromSyx(msgs) {
  const m = msgs.find((r) => fn(r) === 0x40) || msgs.find((r) => fn(r) === 0x4c || fn(r) === 0x50);
  if (!m) return null;
  const d = dumpData(m);
  return d.length >= PROGRAM_SIZE ? d.slice(0, PROGRAM_SIZE) : null;
}

// ------------------------------------------------------------------ init program
// INIT Program: factory program H16 as the preload block of the flash holds it (re/ms2000/fw/full/flash.bin
// A8202h; the same bytes in the unit H16), so an editor without a unit starts from the MS2000 own INIT.
const INIT = [
  73, 78, 73, 84, 32, 80, 114, 111, 103, 114, 97, 109, 0, 11, 0, 0, 64, 0, 60, 0, 40, 0, 0, 30, 0, 0, 20, 64, 15,
  64, 0, 120, 0, 0, 80, 1, 0, 0, 255, 112, 10, 64, 66, 64, 69, 0, 0, 0, 0, 0, 0, 64, 64, 0, 127, 0, 0, 1, 127, 10,
  64, 64, 64, 127, 64, 0, 64, 64, 0, 64, 127, 0, 0, 64, 127, 0, 2, 10, 3, 2, 70, 12, 2, 64, 3, 64, 66, 64, 67, 64,
  67, 241, 1, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64,
  64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 255,
  112, 10, 64, 66, 64, 69, 0, 0, 0, 0, 0, 0, 64, 64, 0, 127, 0, 0, 1, 127, 10, 64, 64, 64, 127, 64, 0, 64, 64, 0,
  64, 127, 0, 0, 64, 127, 0, 2, 10, 3, 2, 70, 12, 2, 64, 3, 64, 66, 64, 67, 64, 67, 241, 1, 1, 64, 64, 64, 64, 64,
  64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64,
  0, 1, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64, 64];
export function initProgram() {
  const d = new Uint8Array(PROGRAM_SIZE);
  d.set(INIT);
  return d;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate() {
  const named12 = (d, s) => { for (let i = 0; i < 12; i++) d[i] = s.charCodeAt(i) || 32; return d; };
  const programs = Array.from({ length: 128 }, (_, i) => named12(initProgram(), `Program ${slotLabel(0, i)}`));
  const glob = initGlobal();
  const s = { mode: 0, current: 0, edit: Uint8Array.from(programs[0]), protect: false, keep: { synth: null, voc: null } };
  // Memory Protect (global byte 5 bit 0): programs and the global are refused (11: 22, 4C / 51 / 50: 24)
  const locked = () => s.protect || (glob[5] & 1) === 1;
  // the unit saves the edit buffer block of the kind it leaves (synth timbres 38-253 or vocoder 38-115)
  const leave = (d, toVoc) => { const isVoc = VMODE(d) === 3; if (isVoc === toVoc) return; if (isVoc) s.keep.voc = d.slice(38, 116); else s.keep.synth = d.slice(38, 254); };
  const load = (nd) => { leave(s.edit, VMODE(nd) === 3); s.edit = nd; };
  const reply = (f, data, extra = []) => [[0xf0, 0x42, 0x30, MODEL, f, ...extra, ...(data ? pack(data) : []), 0xf7]];
  const cat = (list) => { const out = new Uint8Array(list.length * PROGRAM_SIZE); list.forEach((x, i) => out.set(x, i * PROGRAM_SIZE)); return out; };
  return {
    state: s, programs, glob,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) { if (s.mode === 0) { s.current = d[1] & 127; load(Uint8Array.from(programs[s.current])); } return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x58, 0x00, 0x08, 0x00, 0x05, 0x01, 0x01, 0x00, 0xf7]];
      if (!isMs2000(d)) return null;
      switch (d[4]) {
        case 0x12: return reply(0x42, null, [s.mode, 0, 0, 4]);
        case 0x4e: s.mode = d[5]; return reply(0x23);
        case 0x10: return reply(0x40, s.edit);
        case 0x1c: return reply(0x4c, cat(programs));
        case 0x0e: return reply(0x51, glob);
        case 0x0f: return reply(0x50, Uint8Array.from([...cat(programs), ...glob]));
        case 0x40: load(dumpData(d).slice(0, PROGRAM_SIZE)); return reply(0x23);
        // a whole 4C / 50 ends with the current program reloaded into the edit buffer (OS 1.05, either mode)
        case 0x4c: case 0x50: {
          const all = dumpData(d);
          if (locked()) return reply(0x24);
          for (let i = 0; i < 128; i++) programs[i] = all.slice(i * PROGRAM_SIZE, (i + 1) * PROGRAM_SIZE);
          if (d[4] === 0x50) glob.set(all.slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE));
          load(Uint8Array.from(programs[s.current]));
          return reply(0x23);
        }
        case 0x51: if (locked()) return reply(0x24); glob.set(dumpData(d).slice(0, GLOBAL_SIZE)); return reply(0x23);
        case 0x11: if (locked()) return reply(0x22); programs[d[6] & 127] = Uint8Array.from(s.edit); return reply(0x21);
        case 0x41: {
          if (s.mode !== 1) return reply(0x24);
          const id = d[5] | (d[6] << 7);
          let v = d[7] | (d[8] << 7);
          if (v & 0x2000) v -= 0x4000;
          const p = BY_ID.get(id);
          if (!p) return reply(0x24);
          const m = VMODE(s.edit);
          if ((p.vocoder && m !== 3) || (p.timbre !== undefined && m === 3)) return reply(0x26); // checked on the unit
          if (p.unisonOnly && (s.edit[p.offset - 1] >> 6) !== 2) return reply(0x23); // taken, value kept
          if (id === 0x010) {
            const toVoc = (v & 3) === 3;
            if ((m === 3) !== toVoc) {
              leave(s.edit, toVoc);
              if (toVoc) { s.edit.set(s.keep.voc || VOC_INIT, 38); s.edit.fill(0, 116, 254); } else s.edit.set(s.keep.synth || initProgram().slice(38, 254), 38);
            }
            s.edit[16] = (s.edit[16] & 0xcf) | ((v & 3) << 4);
            return reply(0x23);
          }
          writeParam(s.edit, p, v);
          return reply(0x23);
        }
        default: return reply(0x26);
      }
    },
  };
}

// ------------------------------------------------------------------ objects
const TR = ms2000Translator({ params: PROGRAM, LISTS: L, initProgram, vocInit: VOC_INIT });

// The name as one text box (generic/namefield.js): 12 characters 20h-7Fh (the name page offers A-Z, a-z, 0-9 and the
// OS's symbol list at 02FE4A: space to /, : to @, [ to ` and { to 7Fh), as the LCD (HD44780, A00 character ROM in the
// full firmware dump) shows them: 5Ch the yen sign, 7Eh / 7Fh arrows. Sent with the whole program, as Rename sent it
// (the name has no parameter ID).
const nameField = {
  ...byteName({ at: 0, length: 12, map: LCD_A00 }), chars: charRange(32, 127, LCD_A00),
  help: 'ASCII as the LCD shows it (¥ for \\, → and ← for ~ and DEL); sent with the whole program',
  send: (d, ctx) => msg.program(ctx, d),
};

// ------------------------------------------------------------------ global (200 bytes, Table 6)
// No parameter IDs: read with 0E (-> 51), written whole with 51. The OS stores a 51 at once in its user flash
// sector (global and the 128 programs together: an erase and rewrite of about a second, found running the OS),
// so the editor sends the global with Send, not on every change. Texts and the bits each page shows: the OS GLOBAL
// pages drawn by the OS for every value (tools/korg/ms2000_global.mjs, re/ms2000/work/global_texts.json). Not
// shown by any page and so not parameters: bytes 12-13 and 59 (the 42nd CC map byte), byte 2 bits 1-7, byte 5
// bits 4-7, byte 6 bits 4-5, byte 7 bits 3-7, byte 8 bits 2-7, byte 16 bits 2-6, byte 17 bits 1, 3-5 and 7.
// Audio In Thru (GLOBAL page 1E on the rack) lives outside the global data and is not in the dump.
const ccOpts = [[-1, 'OFF'], ...Array.from({ length: 96 }, (_, i) => [i, `CC#${i}`])];
const midiSrc = [[0, 'P.Bend'], [1, 'A.Touch'], ...Array.from({ length: 96 }, (_, i) => [i + 2, `CC#${i}`])];
const CC_MAP = ['Portament', 'OSC1 Wave', 'OSC1 Crtl1', 'OSC1 Crtl2', 'OSC2 Wave', 'OSC2 Mod', 'OSC2 Semi', 'OSC2 Tune', 'OSC1 Level', 'OSC2 Level',
  'NoiseLevel', 'FilterType', 'Cutoff', 'Resonance', 'Fc EG1 Int', 'Fc KBDTrk', 'Amp Level', 'Panpot', 'EG2/GATE', 'Distortion', 'EG1 Att', 'EG1 Dct',
  'EG1 Stl', 'EG1 Rlt', 'EG2 Att', 'EG2 Dct', 'EG2 Stl', 'EG2 Rlt', 'LFO1 Wave', 'LFO1 Freq', 'LFO2 Wave', 'LFO2 Freq', 'Patch1 Int', 'Patch2 Int',
  'Patch3 Int', 'Patch4 Int', 'SEQ ON/OFF', 'Mod Speed', 'Mod Depth', 'Delay Time', 'DelayDepth'];
const G = (offset, label, extra) => ({ offset, label, key: `g${offset}${extra.shift !== undefined && extra.bits < 8 ? `_${extra.shift}` : ''}`, ...extra });
export const GLOBAL = [
  G(0, 'Mst.Tune', { signed: true, bits: 8, min: -100, max: 100, format: (v) => `${((4400 + v) / 10).toFixed(1)} Hz`, group: 'GLOBAL', section: 'global' }),
  G(1, 'Transpose', { signed: true, bits: 8, min: -12, max: 12, format: plus, group: 'GLOBAL', section: 'global' }),
  G(2, 'Position', { shift: 0, bits: 1, options: named(['PostKBD', 'Pre TG']), group: 'GLOBAL', section: 'global', help: 'Where Transpose acts: after the keyboard (notes sent over MIDI change too) or before the tone generator.' }),
  G(4, 'Vel.Curve', { options: named(['1', '2', '3', '4', '5', '6', '7', '8', 'CONST']), group: 'GLOBAL', section: 'global' }),
  G(3, 'Vel.Value', { min: 1, max: 127, group: 'GLOBAL', section: 'global', help: 'The velocity of every note with Vel.Curve CONST.' }),
  G(5, 'Protect', { shift: 0, bits: 1, options: L.offOn, group: 'MEMORY', section: 'global', help: 'Memory Protect: with ON the MS2000 refuses to write programs and the global settings.' }),
  G(5, 'PageMemory', { shift: 1, bits: 1, options: L.offOn, group: 'MEMORY', section: 'global' }),
  G(5, 'PageJump', { shift: 3, bits: 1, options: L.offOn, group: 'MEMORY', section: 'global' }),
  G(9, 'MIDI Ch', { min: 0, max: 15, format: (v) => String(v + 1), group: 'MIDI', section: 'global', help: 'The global MIDI channel, also the channel of the SysEx messages.' }),
  G(5, 'Local', { shift: 2, bits: 1, options: L.offOn, group: 'MIDI', section: 'global' }),
  G(8, 'Clock', { shift: 0, bits: 2, options: named(['Internal', 'External', 'Auto']), group: 'MIDI', section: 'global' }),
  G(14, 'MIDI1', { options: midiSrc, group: 'MIDI', section: 'global', help: 'The source of MIDI1 in the virtual patches.' }),
  G(15, 'MIDI2', { options: midiSrc, group: 'MIDI', section: 'global', help: 'The source of MIDI2 in the virtual patches.' }),
  G(17, 'ProgChg', { shift: 0, bits: 1, options: L.disEna, group: 'MIDI FILTER', section: 'global' }),
  G(17, 'CtrlChg', { shift: 2, bits: 1, options: L.disEna, group: 'MIDI FILTER', section: 'global' }),
  G(17, 'P.Bend', { shift: 6, bits: 1, options: L.disEna, group: 'MIDI FILTER', section: 'global' }),
  G(16, 'SystemEx', { shift: 7, bits: 1, options: L.disEna, group: 'MIDI FILTER', section: 'global', help: 'With DIS the MS2000 ignores SysEx: the editor cannot read or write it then.' }),
  G(16, 'NoteRcv', { shift: 0, bits: 2, options: named(['ALL', 'EVN', 'ODD']), group: 'MIDI FILTER', section: 'global' }),
  G(10, 'SyncCtrl', { signed: true, bits: 8, options: ccOpts, group: 'MIDI FILTER', section: 'global', help: 'The control change number of the motion sequence SYNC.' }),
  G(11, 'TimbSelect', { signed: true, bits: 8, options: ccOpts, group: 'MIDI FILTER', section: 'global', help: 'The control change number of TIMBRE SELECT.' }),
  G(7, 'A.Pedal', { shift: 0, bits: 3, options: named(['Volume', 'Exp Pdl', 'Panpot', 'A.Touch', 'BreathC', 'FootPdl']), group: 'PEDAL&SW', section: 'global' }),
  G(6, 'A.SwFunc', { shift: 0, bits: 4, options: named(['Damper', 'Prog +', 'Prog -', 'Oct +', 'Oct -', 'Portmnt', 'Arpegio']), group: 'PEDAL&SW', section: 'global' }),
  G(6, 'A.Switch', { shift: 7, bits: 1, options: named(['-', '+']), group: 'PEDAL&SW', section: 'global', help: 'The polarity of the switch pedal.' }),
  G(6, 'A.SwMode', { shift: 6, bits: 1, options: named(['UnLatch', 'Latch']), group: 'PEDAL&SW', section: 'global' }),
  ...CC_MAP.map((name, i) => G(18 + i, name, { signed: true, bits: 8, options: ccOpts, group: 'CTRL CHANGE', section: 'cc' })),
  ...['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'].map((n, i) => G(60 + i, `KEY[${n}]`, { signed: true, bits: 8, min: -100, max: 100, format: plus, group: 'USER SCALE', section: 'scale', help: 'Cents from equal temperament (Scale: User Scale).' })),
  ...Array.from({ length: 128 }, (_, i) => G(72 + i, `P.Chg[${String(i).padStart(3, '0')}]`, {
    signed: true, bits: 8, options: [[-1, 'OFF'], ...Array.from({ length: 128 }, (_x, k) => [k, slotLabel(0, k)])], group: `P.Chg[${String(i & 0x70).padStart(3, '0')}-${String((i & 0x70) + 15).padStart(3, '0')}]`, section: 'pchg',
  })),
];

const fetchGlobal = serial(async (api) => dumpData(await ask(api, msg.globalRequest(api.ctx), 0x51)).slice(0, GLOBAL_SIZE));
const globalFromSyx = (msgs) => {
  const g = msgs.find((r) => fn(r) === 0x51);
  if (g) return dumpData(g).slice(0, GLOBAL_SIZE);
  const a = msgs.find((r) => fn(r) === 0x50);
  return a ? dumpData(a).slice(128 * PROGRAM_SIZE, 128 * PROGRAM_SIZE + GLOBAL_SIZE) : null;
};
// the global of the simulator and an editor without a unit: the user global of the MS2000R this was checked on
// (re/ms2000/backup/2026-12-01/global.syx)
export function initGlobal() {
  const g = new Uint8Array(GLOBAL_SIZE);
  g.set([0, 0, 1, 64, 3, 14, 0, 1, 1, 0, 90, 95, 0, 0, 0, 3, 128, 65, 5, 77, 14, 15, 78, 82, 18, 19, 20, 21, 22, 83, 74, 71, 79, 85, 7, 10, 86,
    92, 23, 24, 25, 26, 73, 75, 70, 72, 87, 27, 88, 76, 28, 29, 30, 31, 89, 12, 93, 13, 94, 0]);
  for (let i = 0; i < 128; i++) g[72 + i] = i;
  return g;
}

/** The motion sequencer of timbre t as a step grid: three lanes, each with its Knob and Motion in the header. */
function motionGrid(t) {
  const base = t ? 146 : 38;
  const lane = (s, kind) => PROGRAM.filter((p) => p.timbre === t && p.seqLane === s && kind(p));
  return {
    wide: true,
    note: 'Three lanes of 16 steps, each moving the knob selected in its header (Pitch: -24 to +24 semitones, Step Length: -6 to +6, other knobs -63 to +63 around the knob position). Steps after Last Step are not played.',
    pattern: ({ data }) => ({
      length: 16, end: ((data[base + 53] >> 4) & 15) + 1, stepLabel: (i) => String(i + 1),
      lanes: [0, 1, 2].map((s) => {
        const knob = data[base + 54 + s * 18];
        const r = knob === 1 ? 24 : knob === 2 ? 6 : 63;
        return {
          label: `SEQ ${s + 1}: ${L.knob[knob]?.[1] ?? knob}`, kind: 'bar', steps: lane(s, (p) => p.seqStep !== undefined), min: -r, max: r, zero: 0, muted: knob === 0,
          header: lane(s, (p) => p.laneKnob || p.motionType),
        };
      }),
    }),
  };
}

// ------------------------------------------------------------------ the Generator page (queue row 60)
// Parts as the Program page's cards: Common (voice, effects and EQ, arpeggio), each timbre's cards (T1 / T2) with its
// motion sequence, the vocoder's. Left alone: each timbre's and the vocoder's MIDI channel (the MIDI channels page)
// and the LATCH key. Voice Mode goes first; a child across Vocoder takes the other kind's settings from INIT Program
// or the factory vocoder data and then its genes from the parent of that kind (not the editor's memory of the
// other kind, which Voice Mode's own set keeps). Sent as the editor sends: the whole program once, then each change
// as its parameter change (41) when that is quicker, else the whole program (40); across Vocoder always whole.
const takes = (p, d) => !((p.vocoder && VMODE(d) !== 3) || (p.timbre !== undefined && VMODE(d) === 3));
const part = (key, label, sections, groups) => ({ key, label, test: (p) => sections.includes(p.section) && (!groups || groups.includes(p.group)) });
const timbreParts = (t) => [
  [`t${t}voice`, 'Voice & Pitch', ['Voice', 'Pitch']], [`t${t}osc`, 'Oscillators', ['OSC 1', 'OSC 2']], [`t${t}mix`, 'Mixer', ['Mixer']],
  [`t${t}filter`, 'Filter', ['Filter']], [`t${t}amp`, 'Amp', ['Amp']], [`t${t}eg`, 'EGs', ['EG 1', 'EG 2']], [`t${t}lfo`, 'LFOs', ['LFO 1', 'LFO 2']],
  [`t${t}patch`, 'Virtual Patch', ['Patch 1', 'Patch 2', 'Patch 3', 'Patch 4']],
].map(([key, label, groups]) => part(key, `T${t} ${label}`, [`t${t}`], groups));
export const GENERATOR = {
  parts: [
    part('voice', 'Voice', ['common'], ['Voice']), part('fx', 'Effects & EQ', ['common'], ['Delay FX', 'Mod FX', 'EQ']), part('arp', 'Arpeggio', ['common'], ['Arpeggio']),
    ...timbreParts(1), part('t1seq', 'T1 Motion SEQ', ['t1seq']),
    ...timbreParts(2), part('t2seq', 'T2 Motion SEQ', ['t2seq']),
    ...[['vvoice', 'Voice & Pitch', ['Voice', 'Pitch']], ['vcarrier', 'Carrier', ['OSC 1', 'Mixer', 'Audio In 2']], ['vfilter', 'Filter', ['Filter']],
      ['vamp', 'Amp & EGs', ['Amp', 'EG 1', 'EG 2']], ['vlfo', 'LFOs', ['LFO 1', 'LFO 2']], ['vch', 'Channels', ['Channels']]]
      .map(([key, label, groups]) => part(key, `Vocoder ${label}`, ['voc'], groups)),
  ],
  exclude: (p) => p.label === 'MIDI Ch' || p.key === 'c1e',
  first: ['c10'],
  // across Vocoder: the other kind's bytes from INIT Program (synth) or the factory vocoder data, without the editor's memory
  write: (p, d, v) => {
    if (p.key !== 'c10') return undefined;
    if ((VMODE(d) === 3) !== (v === 3)) {
      if (v === 3) { d.set(VOC_INIT, 38); d.fill(0, 116, PROGRAM_SIZE); } else d.set(initProgram().slice(38, PROGRAM_SIZE), 38);
    }
    d[16] = (d[16] & 0xcf) | ((v & 3) << 4);
    return true;
  },
  // the pad: the timbres' and the vocoder's knobs too (hidden in the other voice modes), not OSC 1's controls (their
  // meaning follows the wave) or the motion steps
  pad: (p) => ['t1', 't2', 'voc'].includes(p.section) && !/^Control [12]$/.test(p.label),
  shorter: 'time',
};

const SECTIONS = [
  { key: 'common', label: 'Common' },
  { key: 't1', label: 'Timbre 1' }, { key: 't1seq', label: 'Timbre 1 SEQ' },
  { key: 't2', label: 'Timbre 2' }, { key: 't2seq', label: 'Timbre 2 SEQ' },
  { key: 'voc', label: 'Vocoder' },
];

export default {
  unitSetup: [
    { name: 'SystemEx', value: 'ENA', where: 'GLOBAL, MIDI FILTER page', need: 'everything this editor reads and sends.', required: true },
    { name: 'Protect', value: 'OFF', where: 'GLOBAL, MEMORY page', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits the MS2000 programs: both timbres with their motion sequences, vocoder, effects, EQ, arpeggio. Each change is sent at once. Stores into the 128 program memories; names come from one bank dump. Checked on an MS2000R.',
  sysex: { manufacturer: [0x42], model: MODEL, deviceIdDefault: 0 },
  minGap: 20,
  describe,
  refusal: korgRefusal(fn),
  // identity reply: family 58 00, member 01 MS2000 (keyboard), 08 MS2000R (rack; the MIDI implementation table;
  // the OS 1.05 strings "KeyBoard:MS-2000" / "Rack : MS-2000R"); the B / BR are the black editions
  // (member 11h is the microKorg, korg-microkorg.js: the same family code)
  identity: (raw) => raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x58 && raw[7] === 0x00 && raw[8] !== 0x11,
  describeIdentity: (raw) => (raw?.[1] === 0x7e && raw[5] === 0x42 && raw[6] === 0x58 && raw[7] === 0x00 && raw[8] !== 0x11 ? ({ 1: 'Korg MS2000', 8: 'Korg MS2000R' })[raw[8]] ?? 'Korg MS2000 series' : null),
  recognise: (raw) => isMs2000(raw),
  isOwn: (raw) => isMs2000(raw),
  isRequest: (raw) => [0x10, 0x1c, 0x0e, 0x0f, 0x12].includes(fn(raw)),
  deviceIds: ['korg-ms2000'],
  simulate,
  libraryItems,
  rewriteOnSend,
  skipOnSend,
  awaitOnSend,
  objects: [
    {
      key: 'program', page: 'Program', icon: '◆', label: 'Program', size: PROGRAM_SIZE, autoLoad: true,
      init: initProgram, fetch: fetchProgram, params: PROGRAM, name: nameOf, cols: 3,
      sections: SECTIONS,
      groupInfo: {
        'Motion SEQ (Timbre 1)': motionGrid(0),
        'Motion SEQ (Timbre 2)': motionGrid(1),
        Channels: {
          wide: true,
          note: 'The 16 bands of the vocoder (CH LEVEL and CH PAN pages): the level and the pan of each band.',
          pattern: () => ({
            length: 16, stepLabel: (i) => String(i + 1),
            lanes: [
              { label: 'Level', kind: 'bar', steps: PROGRAM.filter((p) => p.band === 'level'), min: 0, max: 127, zero: 0 },
              { label: 'Pan', kind: 'bar', steps: PROGRAM.filter((p) => p.band === 'pan'), min: -63, max: 63, zero: 0 },
            ],
          }),
        },
      },
      // Split / Dual: each timbre has its own MIDI channel (GLB = the global channel); Vocoder: the vocoder's own
      multi: {
        page: 'MIDI channels', label: 'Timbres', count: 3, section: (i) => ['t1', 't2', 'voc'][i], partLabel: (i) => ['Timbre 1', 'Timbre 2', 'Vocoder'][i],
        columns: [
          { label: 'MIDI channel', params: ['MIDI Ch'], role: 'channel' },
          { label: 'Assign', params: ['Assign'] },
          { label: 'Level', params: ['Level'] },
          { label: 'Transpose', params: ['Transpose'] },
        ],
        on: (i, d) => (i === 0 ? VMODE(d) !== 3 : i === 1 ? VMODE(d) === 1 || VMODE(d) === 2 : VMODE(d) === 3),
        note: 'Timbre 1 plays in Single, Split and Dual, timbre 2 in Split and Dual (Voice Mode, Common), the vocoder in Vocoder mode. GLB: the global MIDI channel. Store the program to keep the channels.',
      },
      emptySection: (section, d) => {
        const m = VMODE(d);
        if (section.startsWith('t2')) return `Timbre 2 plays in the Split and Dual voice modes; this program is ${L.voiceMode[m][1]}.`;
        if (section === 'voc') return `The vocoder is used in Vocoder mode; this program is ${L.voiceMode[m][1]}.`;
        return 'In Vocoder mode the vocoder settings replace timbre 1 (see the Vocoder tab).';
      },
      receive: (raw, _data, ctx) => {
        noteMode(raw);
        if (fn(raw) === 0x24 && unit.recent.size) { const again = refused(ctx); if (again && unit.api) unit.api.send(again); }
        return null;
      },
      // from (the Generator page's changes): nothing for a parameter of the other kind (a vocoder one in a synth program,
      // a timbre one in a vocoder program: the MS2000 refuses it, 26), whose bytes the parameters of this kind send
      sendParam: (p, v, data, ctx, from) => (p.id === undefined ? null : !from ? editMessages(ctx, p.id, v) : takes(p, data) ? listMessages(ctx, p.id, v, from) : []),
      note: 'Each change is sent to the MS2000 at once (the MS2000 shows its EDIT pages while the editor changes it). Store writes the program into a memory.',
      sendAll: { label: 'Send to MS2000', title: 'Send the whole program to the edit buffer to hear it', build: (data, ctx) => msg.program(ctx, data) },
      toSyx: (data, ctx) => msg.program(ctx, data),
      fromSyx,
      toCommon: (d) => TR.programToCommon(d),
      fromCommon: (c, base) => TR.programFromCommon(c, base),
      setName: setMs2000Name,
      nameField,
      generator: GENERATOR,
      actions: [
        { label: 'Init', title: 'Load INIT Program (the MS2000 factory H16) into the editor and the edit buffer', run: async (api) => { const d = initProgram(); api.send(msg.program(api.ctx, d)); api.setData(d); } },
      ],
      slots: {
        label: 'Programs', banks: [[0, 'A01-H16']], count: 128, slotLabel, name: nameOf,
        recall: (_bank, i, ctx) => { unit.mode = 0; return [msg.mode(ctx, 0), pc(ctx, i)]; },
        fetch: fetchSlot,
        scanBank: scanPrograms,
        store: (_bank, i, ctx, data) => [msg.program(ctx, data), msg.writeProgram(ctx, i)],
        writable: () => true,
        autoNames: [0],
        note: (_bank, ctx) => `Play sends a program change on the global channel (${(ctx.deviceId & 15) + 1}). The names come from one dump of all programs (about 12 seconds). Store needs Memory Protect off on the MS2000 (GLOBAL).`,
      },
    },
    {
      key: 'global', page: 'Global', icon: '⚙', label: 'Global', size: GLOBAL_SIZE, autoLoad: true,
      init: initGlobal, fetch: fetchGlobal, params: GLOBAL, cols: 3, notLive: true,
      sections: [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'Ctrl Change' }, { key: 'scale', label: 'User Scale' }, { key: 'pchg', label: 'Program Change Map' }],
      note: 'Changes stay in the editor until Send: the MS2000 writes the global settings into its memory (about a second) and needs Memory Protect off for it.',
      sendAll: { label: 'Send to MS2000', title: 'Write the global settings into the MS2000 (needs Memory Protect off)', build: (data, ctx) => msg.global(ctx, data) },
      toSyx: (data, ctx) => msg.global(ctx, data),
      fromSyx: globalFromSyx,
    },
  ],
  fullDump: [
    { request: 'Current program', expect: 1, accept: (raw) => fn(raw) === 0x40 },
    { request: 'All data (programs and global)', timeout: 30000, expect: 1, seconds: 12, accept: (raw) => fn(raw) === 0x50 },
  ],
  requests: [
    { label: 'Current program', bytes: (ctx) => msg.programRequest(ctx) },
    { label: 'All programs', bytes: (ctx) => msg.allProgramsRequest(ctx) },
    { label: 'Global', bytes: (ctx) => msg.globalRequest(ctx) },
    { label: 'All data (programs and global)', bytes: (ctx) => msg.allDataRequest(ctx) },
  ],
  templates: [
    { label: 'Mode: Program Play', bytes: (ctx) => msg.mode(ctx, 0) },
    { label: 'Mode: LCD Edit', bytes: (ctx) => msg.mode(ctx, 1) },
    { label: 'Mode request', bytes: (ctx) => msg.modeRequest(ctx) },
  ],
};

export const _test = { unit, keep, VOC_INIT, PROGRAM, GLOBAL, BY_ID, nameOf, needEdit, refused, usedIn, VMODE, fetchMode, readParam, DUMPS, sendBack };
