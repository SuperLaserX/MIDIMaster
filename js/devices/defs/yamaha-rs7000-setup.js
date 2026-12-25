// Yamaha RS7000: the fields of a song's setup (700h bytes), a style's (D00h), the mixer behind it (600h: effects and parts, the bytes of the
// live pages) and the Utility settings of a .R2A file. Offsets, ranges and texts from its operating system 1.22: its screens and its disk
// files, run in the project's SH-3 emulator. What is not listed is kept as it is. Fields as in yamaha-qy700-setup.js; the settings of a track
// lie 92 bytes apart, those of a section 66.

import * as Q from './yamaha-qy700-setup.js';
import { MIXER, SONG_SETUP, STYLE_SETUP } from './yamaha-rs7000-files.js';
import { EFFECTS_SIZE, PARTS, PART_SIZE, PARAMS } from './yamaha-rs7000-tg.js';
import { deliveredSettings } from './yamaha-rs7000-empty.js';
import { VARIATION_VALUES } from './yamaha-rs7000-data.js';

const f = (at, { size = 1, n = 1, step = size, min = 0, max = 127, zero = 0, text = false, signed = false, per = 0, group = 0 } = {}) => ({ at, size, n, step, min, max, zero, text, signed, per, group });
/** per: so many entries in a row, then the next `group` bytes further. */
const one = (d, i) => (d.per ? { ...d, at: d.at + Math.floor(i / d.per) * d.group + (i % d.per) * d.step } : d);
export const getField = (b, d, i = 0) => (d.per ? Q.getField(b, one(d, i), 0) : Q.getField(b, d, i));
export const setField = (b, d, i, v) => (d.per ? Q.setField(b, one(d, i), 0, v) : Q.setField(b, d, i, v));

const TRACK = 92, SECTION = 66, S = { signed: true };
/** Settings of the 16 tracks from `at`, the rest from `tail`. */
const shared = (at, tail) => {
  const track = (o, m = {}) => f(at + o, { n: 16, step: TRACK, ...m }), grid = (o, m) => f(at + 0x1c + o, { n: 256, step: 4, per: 16, group: TRACK, ...S, ...m });
  const tenth = (v) => ({ min: -v, max: v, ...S });
  return {
    noteOffset: track(1, tenth(99)), gateTime: track(2, { max: 200 }), velocity: track(3, tenth(127)), beatStretch: track(4, { max: 10 }), clockShift: track(5, tenth(96)), swing: track(6, tenth(120)),
    unison: track(8, { max: 7 }), octaver: track(9, tenth(10)), harmonize1: track(0x0a, tenth(99)), harmonize2: track(0x0b, tenth(99)),
    delayTime: track(0x0c, { size: 2, max: 1920 }), delayLevel: track(0x0e), delayRepeats: track(0x0f, { max: 64 }), delayVelocity: track(0x10, tenth(127)), delayNote: track(0x11, { min: -24, max: 127, ...S }),
    delayGate: track(0x12, tenth(100)), delayClock: track(0x13, tenth(100)),
    // 16 steps of a measure: entry step + 16 x track
    grooveNote: grid(0, tenth(99)), grooveClock: grid(1, tenth(120)), grooveGate: grid(2, tenth(120)), grooveVelocity: grid(3, tenth(127)),
    midiOut: f(tail, { n: 16, step: 3, max: 15 }), midiOutB: f(tail + 1, { n: 16, step: 3, max: 15 }), toTg: f(tail + 2, { n: 16, step: 3, max: 15 }),
    arpType: f(tail + 0x30, { max: 5 }), arpSort: f(tail + 0x31, { max: 1 }), arpHold: f(tail + 0x32, { max: 1 }), arpOctave: f(tail + 0x33, { min: 1, max: 4 }),
    knobParam: f(tail + 0x38, { n: 31, step: 2, max: 255 }), knobTrack: f(tail + 0x39, { n: 31, step: 2, max: 16 }),
  };
};
/** The A/D input: gain, input, then volume, pan, reverb, delay, variation, dry of input 1 and 2. */
const input = (at) => ({ adSource: f(at, { max: 1 }), adStereo: f(at + 1, { max: 1 }), adVolume: f(at + 2, { n: 2, step: 6 }), adPan: f(at + 3, { n: 2, step: 6, min: 1 }), adReverb: f(at + 4, { n: 2, step: 6 }), adDelay: f(at + 5, { n: 2, step: 6 }), adVariation: f(at + 6, { n: 2, step: 6 }), adDry: f(at + 7, { n: 2, step: 6 }) });
const TOP = { name: f(0x10, { size: 16, text: true }), tempo: f(0x30, { size: 2, min: 250, max: 3000 }) };
export const SONG_FIELDS = { ...TOP, transpose: f(0x38, { min: 52, max: 77 }), mutes: f(0x3a, { size: 2, n: 5, max: 0xffff }), ...input(0x4e), ...shared(0x5e, 0x61e) };
export const STYLE_FIELDS = {
  ...TOP, ...input(0x248), mutes: f(0x234, { size: 2, n: 5, max: 0xffff }), userTable: f(0x34, { size: 2, n: 256, max: 0xffff }), meter: f(0x258, { n: 16, step: SECTION }), measures: f(0x259, { n: 16, step: SECTION, max: 255 }),
  // entry track + 16 x section; none: FE
  category: f(0x25a, { n: 256, max: 255, per: 16, group: SECTION }), phrase: f(0x26a, { n: 256, max: 255, per: 16, group: SECTION }), noteShift: f(0x27a, { n: 256, min: -99, max: 99, per: 16, group: SECTION, ...S }),
  ownVoice: f(0x678, { n: 16, step: TRACK, max: 1 }), ...shared(0x678, 0xc38),
};
/** Transpose, 64 = none: the unit's keys give -12 to +13. */
export const TRANSPOSE = Array.from({ length: 26 }, (_, i) => [52 + i, i > 12 ? `+${i - 12}` : String(i - 12)]);
/** What a scene memory holds: tempo, transpose, muted tracks, then the 16 tracks' play effects, MIDI delay and grid groove; one of a style also its 16 sections. */
export const SCENE = { tempo: f(0, { size: 2, min: 250, max: 3000 }), transpose: f(3, { min: 52, max: 77 }), mutes: f(4, { size: 2, max: 0xffff }) };
const sceneParts = (isStyle) => [[6, isStyle ? 0x678 : 0x5e, 16 * TRACK], ...(isStyle ? [[6 + 16 * TRACK, 0x258, 16 * SECTION]] : [])];
/** A scene of a song or style as its setup is now; and a scene put back into it. */
export function makeScene(setup, isStyle, { transpose = 64, mutes = 0 } = {}) {
  const b = new Uint8Array(isStyle ? 0x9e6 : 0x5c6), D = isStyle ? STYLE_FIELDS : SONG_FIELDS;
  setField(b, SCENE.tempo, 0, getField(setup, D.tempo)); setField(b, SCENE.transpose, 0, D.transpose ? getField(setup, D.transpose) : transpose); setField(b, SCENE.mutes, 0, mutes);
  for (const [to, from, n] of sceneParts(isStyle)) b.set(setup.subarray(from, from + n), to);
  return b;
}
export function useScene(setup, isStyle, b) {
  const D = isStyle ? STYLE_FIELDS : SONG_FIELDS;
  setField(setup, D.tempo, 0, getField(b, SCENE.tempo)); if (D.transpose) setField(setup, D.transpose, 0, getField(b, SCENE.transpose));
  const s = isStyle ? b : Uint8Array.from(b);
  if (!isStyle) for (let t = 0; t < 16; t++) s[6 + t * TRACK + 26] = setup[0x5e + t * TRACK + 26]; // the unit leaves this byte of a song's track as it is
  for (const [at, to, n] of sceneParts(isStyle)) setup.set(s.subarray(at, at + n), to);
}
export const USER = 0xf8, NONE = 0xfe;

/** Where a song's or style's mixer holds the bytes of the live pages. */
const mixerAt = (isStyle) => (isStyle ? STYLE_SETUP : SONG_SETUP);
export const VOLUME_AT = 0x83;
export const EFFECTS_AT = 0x84, PARTS_AT = EFFECTS_AT + EFFECTS_SIZE;
export const effectsOf = (setup, isStyle) => setup.subarray(mixerAt(isStyle) + EFFECTS_AT, mixerAt(isStyle) + PARTS_AT);
export const partsOf = (setup, isStyle) => setup.subarray(mixerAt(isStyle) + PARTS_AT, mixerAt(isStyle) + PARTS_AT + PARTS * PART_SIZE);
export const volumeAt = (isStyle) => mixerAt(isStyle) + VOLUME_AT;
if (PARTS_AT + PARTS * PART_SIZE + 4 !== MIXER) throw new Error('mixer');

// ---- Texts, as on the unit's screens ------------------------------------------------------------------------------
const list = (texts, from = 0) => texts.map((t, i) => [i + from, t]);
export const LISTS = {
  beatStretch: list([25, 33, 50, 66, 75, 100, 125, 150, 200, 300, 400].map((v) => `${v}%`)), unison: list(['OFF', ...Array.from({ length: 7 }, (_, i) => `x${i + 2}`)]),
  delayTime: [[30, '64th'], [40, '32nd triplet'], [60, '32nd'], [80, '16th triplet'], [120, '16th'], [160, '8th triplet'], [240, '8th'], [320, 'Quarter triplet'], [360, 'Dotted 8th'], [480, 'Quarter'], [720, 'Dotted quarter'], [960, 'Half'], [1920, 'Whole']],
  delayNote: [[127, 'RND'], ...Array.from({ length: 49 }, (_, i) => [i - 24, i > 24 ? `+${i - 24}` : String(i - 24)])],
  arpType: list(['OFF', 'UP', 'DOWN', 'ALTER1', 'ALTER2', 'RANDOM']), offOn: list(['OFF', 'ON']), adSource: list(['MIC', 'LINE']), adStereo: list(['MONOx2', 'STEREO']),
};
/** The 31 functions of the knobs, and what a MIDI controller or knob can be given (its id, the unit's name). */
export const KNOBS = ['BeatStrtch', 'ClockShift', 'Swing', 'GateTime', 'MidiDelay', 'VeloOffset', 'LFO Speed', 'LFO AMod', 'LFO FMod', 'LFO PMod', 'PitchBend', 'Porta.Time', 'Vari.Send', 'DelaySend', 'ReverbSend', 'Tr Volume', 'AegAttack', 'AegDecay', 'AegSustain', 'AegRelease', 'FegAttack', 'FegDecay', 'FegSustain', 'FegRelease', 'PegAttack', 'PegDecay', 'PegSustain', 'PegRelease', 'Cutoff', 'Resonance', 'FegDepth'];
const OWN = ['GrooveNote', 'GrooveClck', 'GrooveGate', 'GrooveVelo', 'Unison', 'Octave', 'Harmonize1', 'Harmonize2', 'NoteOffset', 'GateTime', 'VeloOffset', 'BeatStrtch', 'ClockShift', 'Swing', 'DlyTime', 'DlyLevel', 'DlyRepeat', 'DlyFB Velo', 'DlyFB Note', 'DlyFB Gate', 'DlyFB Clck', 'BPM', 'PEG Attack', 'PEG Decay', 'PEG Sustain', 'PEG Release'];
const CC = { 1: 'Modulation', 5: 'Porta.Time', 7: 'Volume', 10: 'Pan', 11: 'Expression', 16: 'LFO AMod', 17: 'LFO FMod', 18: 'AEG Sustain', 19: 'FEG Depth', 71: 'Resonance', 72: 'AEG Release', 73: 'AEG Attack', 74: 'Cutoff', 75: 'AEG Decay', 76: 'LFO Speed', 77: 'LFO PMod', 80: 'FEG Attack', 81: 'FEG Decay', 82: 'FEG Sustain', 83: 'FEG Release', 91: 'ReverbSend', 93: 'DelaySend', 94: 'Vari.Send' };
export const KNOB_PARAMS = [[0, 'Pitch Bend'], ...Array.from({ length: 0x77 }, (_, i) => [i + 1, `CC ${i + 1}${CC[i + 1] ? ` ${CC[i + 1]}` : ''}`]), ...OWN.map((t, i) => [0x78 + i, t]).filter(([, t]) => t)];
export const KNOB_TRACKS = [[0, 'Selected track'], ...Array.from({ length: 16 }, (_, i) => [i + 1, `Track ${i + 1}`])];

const FILTER = ['Note', 'Pitch Bend', 'Program Change', 'Control Change', 'Ch. After Touch', 'Poly After Touch', 'Exclusive'], OFF_ON = ['OFF', 'ON'], LEVEL = ['+0 dB', '+6 dB', '+12 dB', '+18 dB'];
/** The Utility settings: [key, name, offset, values: texts | [min, max] | 'tune' | 'pass']. */
export const UTILITY = [
  { page: 'System', items: [['tune', 'Master Tune', 0x60, 'tune'], ['foot', 'Foot Switch', 0x62, ['SEQ START', 'SECTION', 'SUSTAIN', 'TAP', 'SAMPLING']], ['patternQuantize', 'Pattern Quantize', 0x63, ['1', '1/2', '1/4', '1/8', '1/16']], ['bpmHold', 'Pattern BPM Hold', 0x6e, OFF_ON], ['chase', 'Event Chase', 0x69, ['OFF', 'PC', 'PC+PB', 'PC+PB+CTRL', 'ALL']],
    ['stereoOut', 'Stereo Out Level', 0x6d, LEVEL], ['asOut', 'AS Out Level', 0x87, LEVEL], ['tgMute', 'TG Mute', 0x6c, ['AUDIO', 'MIDI']], ['led', 'LED Display', 0x68, ['BPM', 'MEAS', 'PATT']], ['lcd', 'LCD Mode', 0x6b, ['POSI', 'NEGA']]] },
  { page: 'Click', items: [['recCount', 'Rec Count', 0x67, ['OFF', '1', '2', '3', '4', '5', '6', '7', '8'].map((t) => (t === 'OFF' ? t : `${t} MEAS`))], ['clickMode', 'Click Mode', 0x65, ['OFF', 'REC', 'REC/PLAY', 'ALL']], ['clickBeat', 'Click Beat', 0x66, ['16', '08', '04', '02', '01']]] },
  { page: 'MIDI', items: [['sync', 'MIDI Sync', 0x6f, ['INTERNAL', 'MIDI', 'MTC']], ['clockOut', 'Clock Out', 0x70, ['OFF', 'MIDI A', 'MIDI B', 'MIDI A+B']], ['control', 'MIDI Control', 0x71, ['OFF', 'IN', 'OUT A', 'OUT B', 'OUT A+B', 'IN/OUT A', 'IN/OUT B', 'IN/OUT A+B']], ['echo', 'Echo Back', 0x72, ['OFF', 'THRU A', 'THRU B', 'THRU A+B', 'MONITOR(REC)']], ['tgOut', 'TG Param Out', 0x73, ['OFF', 'OUT A', 'OUT B']], ['voiceTg', 'Voice Setup To TG', 0x74, OFF_ON], ['interval', 'Sys.Ex. Interval Time', 0x6a, Array.from({ length: 10 }, (_, i) => `${i * 100} ms`)],
    ['mtcHour', 'MTC Start Offset: hours', 0x75, [0, 23]], ['mtcMinute', 'MTC Start Offset: minutes', 0x76, [0, 59]], ['mtcSecond', 'MTC Start Offset: seconds', 0x77, [0, 59]], ['mtcFrame', 'MTC Start Offset: frames', 0x78, [0, 29]]] },
  { page: 'MIDI filter', items: [0x79, 0x80].flatMap((at, i) => FILTER.map((n, k) => [`filter${i}${k}`, `${n} ${i ? 'OUT' : 'IN'}`, at + k, 'pass'])) },
];
export const FILTER_NAMES = FILTER;
/** The master EQ of the settings: [name, gain, frequency (2 bytes), Q, its frequencies]. */
export const MASTER_EQ = [['Low', 21], ['Mid 1', 33], ['Mid 2', 33], ['High', 23]].map(([name, id], i) => ({ name, gain: 0xa0 + i, freq: 0xa4 + i * 2, q: 0xac + i, freqs: VARIATION_VALUES[id][2].split('|').map((t, k) => [k + VARIATION_VALUES[id][0], t]) }))
  .map((b, i) => { const p = PARAMS.system.find((x) => x.key === `eq${i}_freq`); return { ...b, freqs: b.freqs.filter(([v]) => v >= p.min && v <= p.max) }; });
/** The eight master effects as set, with their knobs: 36 bytes each. */
export const MASTER_AT = 0xb0;
export const newSettings = deliveredSettings;
