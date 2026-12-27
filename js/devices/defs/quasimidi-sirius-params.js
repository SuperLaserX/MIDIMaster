// Quasimidi Sirius, OS 2.05a: every value and the text the unit shows for it, read from its display in an emulator
// (tools/quasimidi/sweep.mjs). Addresses: the manual's System Exclusive format.
import { protocol } from './quasimidi-common.js';
import * as L from './quasimidi-sirius-data.js';
import { byteName } from '../generic/namefield.js';

export const S = protocol(0x27, (h) => h >= 0x54 && h <= 0x6c); // the vocoder presets and arpeggio motions go as half bytes
export const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const TYPES = ['Kick', 'Snare', 'Hihat', 'Perc', 'Synth'];
export const PARTS = ['Kick', 'Snare', 'Hihat', 'Perc', 'Synth 1', 'Synth 2', 'Synth 3'];
export const typeOf = (part) => Math.min(part, 4);
/** Bytes of a sound on the unit: the synth's holds its arpeggiator too. */
export const soundSize = (type) => (type === 4 ? 60 : 56);
export const SOUND = 61; // in the editor: 60 bytes and the part type
export const KIND = 60;

const OFF_ON = [[0, 'OFF'], [1, 'ON']];
const two = (n) => String(n).padStart(2, '0');
const list = (names, from = 0) => names.map((x, i) => [i, `${i + from} ${x}`]);
const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
export const panText = (v) => (v < 2 ? '---' : v === 2 ? 'RND' : v < 64 ? `L${64 - v}` : v === 64 ? 'Centre' : v < 126 ? `R${v - 64}` : '---');
const pan = { min: 2, max: 125, format: panText };
export const detuneText = (v) => (v < 104 ? (v < 2 ? '0.00' : ((v - 1) / 100).toFixed(2)) : `${v - 103}.00`);

// ------------------------------------------------------------------ sounds
const ROM = [L.ROM_KICK, L.ROM_SNARE, L.ROM_HIHAT, L.ROM_PERC];
/** The name of a ROM sound: bank 1-3 (A-C). The drum parts have the same 96 in each. */
export const romName = (type, bank, n) => (type < 4 ? ROM[type][n] : L.ROM_SYNTH[96 * (bank - 1) + n]) ?? '';
export const soundLabel = (bank, n) => `${'UABC'[bank & 3]}${two(n + 1)}`;
const WAVES = [L.WAVES_KICK, L.WAVES_SNARE, L.WAVES_HIHAT, null, L.WAVES_SYNTH];
const setText = (ctx) => range(20, (i) => { const n = ctx?.names?.set?.get?.(`0:${i}`); return [i, `Set ${i + 1}${n ? ` ${n}` : ''}`]; });
const synth = (d) => d[KIND] === 4;
const onlySynth = (d) => ({ hidden: !synth(d) });

/** Controllers that move a sound's value, as the unit takes and sends them. */
export const CC = { 5: 0x12, 7: 0x0b, 10: 0x0c, 11: 0x13, 12: 0x0f, 13: 0x10, 14: 0x11, 15: 0x14, 16: 0x16, 17: 0x17, 18: 0x1c, 19: 0x1d, 20: 0x1e, 21: 0x1f, 22: 0x22, 23: 0x20, 24: 0x21, 25: 0x2d, 26: 0x28, 27: 0x26, 28: 0x27, 29: 0x29, 30: 0x2a, 31: 0x2b, 33: 0x18, 34: 0x19, 35: 0x1a, 36: 0x1b, 37: 0x23, 38: 0x24, 39: 0x25, 40: 0x2c, 41: 0x15, 91: 0x0d, 93: 0x0e };
export const LFO_WAVES = ['Sine', 'Saw up', 'Saw down', 'Square', 'Triangle', 'Random'];
export const RATES = { 121: '1/16', 122: '1/8', 123: '1/4', 124: '1/2', 125: '1/1', 126: '2/1', 127: '4/1' };

export const ARP = (at, group, more = () => ({})) => [
  { key: 'arpOn', label: 'Arpeggiator', offset: at, shift: 2, bits: 1, options: OFF_ON },
  { key: 'arpMode', label: 'Mode', offset: at, shift: 5, bits: 2, max: 2, options: [[0, 'ARPEG'], [1, 'GATER'], [2, 'CHORD']], relayout: true, help: 'ARPEG plays the held keys one by one, GATER chops them, CHORD plays a chord' },
  { key: 'arpTrack', label: 'Gated by', offset: at + 2, shift: 3, bits: 4, options: [...PARTS.map((x, i) => [i, x]), [7, 'Free']], dynamic: (d) => ({ hidden: (d[at] >> 5 & 3) !== 1, ...more(d) }) },
  { key: 'arpRes', label: 'Resolution', offset: at, bits: 2, options: [[0, '1/4'], [1, '1/8'], [2, '1/16'], [3, '1/32']] },
  { key: 'arpGate', label: 'Gate time', offset: at + 3 },
  { key: 'arpMotion', label: 'Motion', offset: at + 1, bits: 4, relayout: true, options: ['UP', 'DOWN', 'UP and DOWN', 'Random', 'As played', 'As played, reversed', 'As played 2', ...range(9, (i) => `Motion ${i + 1}`)].map((x, i) => [i, x]) },
  { key: 'arpOct', label: 'Octaves', offset: at, shift: 3, bits: 2, options: [[0, '1'], [1, '2'], [2, '3'], [3, '4']] },
  { key: 'arpDouble', label: 'Double notes', offset: at + 1, shift: 6, bits: 1, options: OFF_ON, dynamic: (d) => ({ hidden: (d[at + 1] & 15) > 6, ...more(d) }) },
  { key: 'arpFit', label: 'Length fit', offset: at + 1, shift: 5, bits: 1, options: OFF_ON, dynamic: (d) => ({ hidden: (d[at + 1] & 15) > 6, ...more(d) }) },
  { key: 'arpHold', label: 'Hold', offset: at + 1, shift: 4, bits: 1, options: OFF_ON },
  { key: 'arpDyn', label: 'Dynamic', offset: at + 2, bits: 1, options: OFF_ON, help: 'ON: the notes keep the velocity they were played with' },
].map((p) => ({ group, ...p, ...(p.dynamic ? {} : { dynamic: more }) }));

const TARGETS = [[0, 'OFF'], [0x0b, 'Mix level'], [0x0c, 'Pan'], [0x0d, 'FX1 send'], [0x0e, 'FX2 send'], [0x0f, 'Wave'], [0x10, 'Octave'], [0x11, 'Detune'], [0x12, 'Glide'], [0x13, 'VCA level'], [0x14, 'Filter drive'], [0x15, 'Filter type'], [0x16, 'Cutoff'], [0x17, 'Resonance'],
  [0x18, 'Amp attack'], [0x19, 'Amp decay'], [0x1a, 'Amp sustain'], [0x1b, 'Amp release'], [0x1c, 'Filter attack'], [0x1d, 'Filter decay'], [0x1e, 'Filter sustain'], [0x1f, 'Filter release'], [0x20, 'Filter envelope amount'], [0x21, 'Velocity to filter'], [0x22, 'Key tracking'],
  [0x23, 'Pitch attack'], [0x24, 'Pitch decay'], [0x25, 'Pitch envelope amount'], [0x26, 'LFO wave'], [0x27, 'LFO rate'], [0x28, 'LFO depth'], [0x29, 'LFO to pitch'], [0x2a, 'LFO to filter'], [0x2b, 'LFO to level'], [0x2c, 'Pitch bend range'], [0x2d, 'Velocity to level'], [0x39, 'Hold pedal'], [0x3a, 'Controller 96']];
const wheel = range(5).flatMap((k) => {
  const a = 0x2e + 2 * k;
  return [
    { key: `mw${k + 1}`, label: `Destination ${k + 1}`, offset: a, bits: 6, options: TARGETS, group: 'Modulation wheel', keepNext: true, relayout: true, ...(k ? { dynamic: (d) => ({ hidden: range(k).some((j) => !(d[0x2e + 2 * j] & 63)) }) } : {}), ...(k ? {} : { help: 'The unit reads the destinations in order and stops at the first OFF' }) },
    { key: `mwd${k + 1}`, label: `Depth ${k + 1}`, offset: a + 1, min: -128, max: 127, bytes: [a, a + 1], group: 'Modulation wheel', get: (d) => { const v = (d[a] & 0x40) << 1 | d[a + 1]; return v > 127 ? v - 256 : v; }, set: (d, v) => { d[a] = (d[a] & 0x3f) | (v < 0 ? 0x40 : 0); d[a + 1] = v & 127; }, format: (v) => (v > 0 ? `+${v}` : String(v)), dynamic: (d) => ({ hidden: range(k + 1).some((j) => !(d[0x2e + 2 * j] & 63)) }) },
  ];
});
const g = (group, ps) => ps.map((p) => ({ group, ...p }));
export const SOUND_PARAMS = [
  ...g('Oscillator', [
    { key: 'wave', label: 'Wave', offset: 0x0f, options: list(L.WAVES_SYNTH), dynamic: (d, ctx) => (d[KIND] === 3 ? { label: 'Percussion set', options: setText(ctx) } : { options: list(WAVES[d[KIND]] ?? L.WAVES_SYNTH) }) },
    { key: 'octave', label: 'Octave', offset: 0x10, options: [[0, "32'"], [1, "16'"], [2, "8'"], [3, "4'"]], dynamic: onlySynth },
    { key: 'detune', label: 'Detune', offset: 0x11, dynamic: (d) => (synth(d) ? { label: 'Detune', format: (v) => `${detuneText(v)} semitones` } : { label: 'Tune', format: signed, hidden: d[KIND] === 3 }) },
    { key: 'glide', label: 'Glide', offset: 0x12, dynamic: onlySynth },
    { key: 'mono', label: 'Monophonic', offset: 0x08, shift: 2, bits: 1, options: OFF_ON, dynamic: (d) => ({ hidden: d[KIND] < 2 }) },
    { key: 'bend', label: 'Pitch bend range', offset: 0x2c, max: 24, unit: ' semitones' },
  ]),
  ...g('Pitch envelope', [{ key: 'pAmt', label: 'Amount', offset: 0x25, format: signed }, { key: 'pA', label: 'Attack', offset: 0x23 }, { key: 'pD', label: 'Decay', offset: 0x24 }]),
  ...g('Filter', [
    { key: 'fType', label: 'Type', offset: 0x15, options: [[0, 'LP24'], [1, 'LP12'], [2, 'HP12']] }, { key: 'drive', label: 'Drive', offset: 0x14 }, { key: 'cutoff', label: 'Cutoff', offset: 0x16 }, { key: 'q', label: 'Resonance', offset: 0x17, help: 'QFactor on the unit' },
    { key: 'fKey', label: 'Key tracking', offset: 0x22, format: signed, dynamic: onlySynth }, { key: 'fVel', label: 'Velocity', offset: 0x21, format: signed, help: 'VCF-Dyn on the unit' }, { key: 'fEnv', label: 'Envelope amount', offset: 0x20, format: signed },
  ]),
  ...g('Filter envelope', [{ key: 'fA', label: 'Attack', offset: 0x1c }, { key: 'fD', label: 'Decay', offset: 0x1d }, { key: 'fS', label: 'Sustain', offset: 0x1e }, { key: 'fR', label: 'Release', offset: 0x1f }]),
  ...g('Amplifier', [{ key: 'aLev', label: 'Level', offset: 0x13 }, { key: 'aVel', label: 'Velocity', offset: 0x2d, options: OFF_ON, help: 'VCA-Dyn on the unit' }, { key: 'pedal', label: 'Hold pedal', offset: 0x08, shift: 4, bits: 1, options: OFF_ON }]),
  ...g('Amplifier envelope', [{ key: 'aA', label: 'Attack', offset: 0x18 }, { key: 'aD', label: 'Decay', offset: 0x19 }, { key: 'aS', label: 'Sustain', offset: 0x1a }, { key: 'aR', label: 'Release', offset: 0x1b }]),
  ...g('LFO', [
    { key: 'lWave', label: 'Wave', offset: 0x26, options: LFO_WAVES.map((x, i) => [i, x]) }, { key: 'lRate', label: 'Rate', offset: 0x27, format: (v) => RATES[v] ?? String(v), help: 'The seven highest values follow the tempo: 1/16 to 4/1' }, { key: 'lDepth', label: 'Depth', offset: 0x28 },
    { key: 'lPitch', label: 'To pitch', offset: 0x29 }, { key: 'lCut', label: 'To filter', offset: 0x2a }, { key: 'lAmp', label: 'To level', offset: 0x2b },
  ]),
  ...wheel,
  ...ARP(0x38, 'Arpeggiator', onlySynth),
  ...g('Mix', [{ key: 'level', label: 'Level', offset: 0x0b }, { key: 'pan', label: 'Pan', offset: 0x0c, ...pan }, { key: 'fx1', label: 'FX1 send', offset: 0x0d }, { key: 'fx2', label: 'FX2 send', offset: 0x0e },
    { key: 'seq', label: 'Sequencer plays', offset: 0x08, bits: 2, options: [[1, 'INTERN'], [2, 'MIDI'], [3, 'BOTH']], help: 'What the sequencer of the unit plays with this part: its own sound, MIDI OUT or both' },
    { key: 'analyse', label: 'Vocoder analyses it', offset: 0x08, shift: 5, bits: 1, options: OFF_ON }, { key: 'carrier', label: 'Vocoder carrier', offset: 0x08, shift: 6, bits: 1, options: OFF_ON }]),
];
/** A plain sound of a part type, ours: an open filter, no modulation. */
export function initSound(type = 4) {
  const d = new Uint8Array(SOUND);
  d.set(Array.from('INIT    ', (c) => c.charCodeAt(0)));
  d.set([1, 0, 0, 100, 64, 0, 0, 0, 2, type === 4 ? 0 : 64, 0, 127, 0, 0, 127, 0, 0, 90, 100, 20, 0, 90, 0, 40, 64, 64, 64, 0, 0, 64, 0, 60, 0, 0, 0, 0, 2, 0], 8);
  d[0x38] = 2; d[0x3b] = 64; d[0x3a] = 0x38;
  d[KIND] = type;
  return d;
}
/** Keeps every value where the unit can show it. */
export function cleanSound(d) {
  const o = Uint8Array.from(d);
  o[KIND] = Math.min(4, o[KIND] ?? 4);
  if (!(o[8] & 3)) o[8] |= 1;
  o[0x0f] = Math.min(o[0x0f], o[KIND] === 3 ? 19 : WAVES[o[KIND]].length - 1);
  for (const [at, max] of [[0x0a, 95], [0x10, 3], [0x15, 2], [0x26, 5], [0x2c, 24], [0x2d, 1]]) o[at] = Math.min(o[at], max);
  o[0x0c] = Math.max(2, Math.min(125, o[0x0c]));
  return o;
}
export const soundName = { ...byteName({ length: 8 }), help: 'Up to 8 characters: letters, digits and signs without accents' };

// ------------------------------------------------------------------ parts: what the unit plays now
export const ROW = 15, MUTE = 7 * ROW, MULTI = MUTE + 7; // per part the bytes 00-0E of its sound; then the mutes
export const partAt = (i) => ROW * i;
/** now: the sound chosen now, { value, name } as the unit gave it. */
export function soundChoices(type, ctx, now = null) {
  const mine = ctx?.names?.sound;
  return [0, 1, 2, 3].filter((b) => b < 2 || type === 4).flatMap((b) => range(96, (n) => [b << 7 | n, `${soundLabel(b, n)} ${b ? romName(type, b, n) : mine?.get?.(`${type}:${n}`) ?? (now?.value === n ? now.name : '')}`.trim()]));
}
export const MULTI_PARAMS = PARTS.flatMap((label, i) => {
  const at = partAt(i), type = typeOf(i), section = `p${i}`, group = label;
  return [
    { key: `s${i}`, label: 'Sound', offset: at + 9, bytes: [at + 9, at + 10], get: (d) => (d[at + 9] & 3) << 7 | d[at + 10], set: (d, v) => { d[at + 9] = v >> 7; d[at + 10] = v & 127; }, options: soundChoices(type), dynamic: (d, ctx) => ({ options: soundChoices(type, ctx, { value: d[at + 9] ? -1 : d[at + 10], name: byteName({ at, length: 8 }).get(d) }) }), role: 'patch' },
    { key: `l${i}`, label: 'Level', offset: at + 11 }, { key: `a${i}`, label: 'Pan', offset: at + 12, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 13 }, { key: `y${i}`, label: 'FX2 send', offset: at + 14 },
    { key: `m${i}`, label: 'Mute', offset: MUTE + i, options: [[0, 'PLAY'], [1, 'MUTE']] },
    { key: `q${i}`, label: 'Sequencer plays', offset: at + 8, bits: 2, options: [[1, 'INTERN'], [2, 'MIDI'], [3, 'BOTH']] },
    { key: `n${i}`, label: 'Vocoder analyses it', offset: at + 8, shift: 5, bits: 1, options: OFF_ON }, { key: `c${i}`, label: 'Vocoder carrier', offset: at + 8, shift: 6, bits: 1, options: OFF_ON },
  ].map((p) => ({ section, group, ...p }));
});
export function initMulti() { const d = new Uint8Array(MULTI); for (let i = 0; i < 7; i++) d.set([73, 78, 73, 84, 32, 32, 32, 32, 1, 1, 0, 100, 64, 0, 0], partAt(i)); return d; }

// ------------------------------------------------------------------ patterns: 7 tracks of 8 bytes
export const PATTERN = 56, T = 8;
export const MOTIF_BANKS = [[0, 'User'], [1, 'ROM'], [2, 'ROM1']];
export const GROOVES = ['0%', '25%', '37%', '50%', '62%', '75%', '87%', '100%'];
const motifText = (b, n) => `${['USR', 'ROM', 'ROM1'][b]} ${two(n)}`;
const motifChoices = (ctx) => [0, 1, 2].flatMap((b) => range(100, (n) => [b << 7 | n, b || ctx?.names?.motif?.get?.(`0:${n}`) !== '-' ? motifText(b, n) : `${motifText(b, n)} (empty)`]));
export const PATTERN_PARAMS = PARTS.flatMap((label, i) => {
  const at = T * i, type = typeOf(i);
  return [
    { key: `o${i}`, label: 'Motif', offset: at, bytes: [at, at + 2], get: (d) => (d[at] & 3) << 7 | d[at + 2], set: (d, v) => { d[at] = (d[at] & 0x7c) | v >> 7; d[at + 2] = v & 127; }, options: motifChoices(null), dynamic: (_d, ctx) => ({ options: motifChoices(ctx) }) },
    { key: `s${i}`, label: 'Sound', offset: at + 1, bytes: [at, at + 1], get: (d) => (d[at] >> 2 & 3) << 7 | d[at + 1], set: (d, v) => { d[at] = (d[at] & 0x73) | (v >> 7) << 2; d[at + 1] = v & 127; }, options: soundChoices(type), dynamic: (_d, ctx) => ({ options: soundChoices(type, ctx) }) },
    { key: `l${i}`, label: 'Level', offset: at + 3 }, { key: `a${i}`, label: 'Pan', offset: at + 4, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 5 }, { key: `y${i}`, label: 'FX2 send', offset: at + 6 },
    { key: `g${i}`, label: 'Groove', offset: at + 7, shift: 4, bits: 3, options: GROOVES.map((x, v) => [v, x]) },
    { key: `n${i}`, label: 'Vocoder analyses it', offset: at, shift: 5, bits: 1, options: OFF_ON }, { key: `c${i}`, label: 'Vocoder carrier', offset: at, shift: 6, bits: 1, options: OFF_ON },
  ].map((p) => ({ section: `p${i}`, group: label, ...p }));
});
export function initPattern() { const d = new Uint8Array(PATTERN); for (let i = 0; i < 7; i++) d.set([5, 0, 0, 100, 64, 0, 0, 0], T * i); return d; }

// ------------------------------------------------------------------ percussion sets: 12 instruments of 8 bytes
export const SET = 96, KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SET_PARAMS = KEYS.flatMap((label, i) => {
  const at = 8 * i;
  return [
    { key: `i${i}`, label: 'Instrument', offset: at, bytes: [at, at + 1], get: (d) => (d[at] & 1) << 7 | d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; }, options: list(L.PERC) },
    { key: `t${i}`, label: 'Tune', offset: at + 6, format: signed }, { key: `l${i}`, label: 'Level', offset: at + 2 }, { key: `a${i}`, label: 'Pan', offset: at + 3, ...pan }, { key: `x${i}`, label: 'FX1 send', offset: at + 4 }, { key: `y${i}`, label: 'FX2 send', offset: at + 5 },
  ].map((p) => ({ section: 'set', group: 'Percussion set', ...p }));
});
export function initSet() { const d = new Uint8Array(SET); [[0, 33], [0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], [0, 7], [0, 8], [0, 9], [0, 10]].forEach(([b, n], i) => d.set([b, n, 100, 64, 0, 0, 64, 0], 8 * i)); return d; }

// ------------------------------------------------------------------ song settings: tempo, pads, effects, vocoder, arpeggiator
export const COMMON = 92, SONG = 100; // a stored song: 8 characters of name, then the common bytes
export const FX1 = ['Room', 'Metallic', 'Chamber', 'Hall', 'Cathedral', 'Plate', 'Delay', 'Pan delay'];
export const FX2 = ['Chorus', 'Slow chorus', 'Fast chorus', 'Super chorus', 'Feedback chorus', 'Flanger', 'Short delay', 'Pan delay'];
const N = 8; // the common bytes start here
const pattern = range(100, (i) => [i, `P${two(i)}`]);
const eqGain = (v) => `${(((v - 64) * 12) / 64).toFixed(1)} dB`;
const hz = (top) => (v) => `${((v * top) / 127).toFixed(1)} kHz`;
const pads = [
  ...g('Pads 1 to 8: pattern', range(8, (i) => ({ key: `pad${i + 1}`, label: `Pad ${i + 1}`, offset: N + 9 + i, options: pattern }))),
  ...g('Pads 9 to 12: break', range(4, (i) => [{ key: `pad${i + 9}`, label: `Pad ${i + 9} pattern`, offset: N + 0x11 + i, options: pattern, keepNext: true, lineStart: true }, { key: `len${i + 9}`, label: `Pad ${i + 9} length`, offset: N + 0x15 + i, options: range(8, (k) => [k + 1, `${k + 1}`]) }]).flat()),
  ...g('Pads 13 to 16: loop track', range(4, (i) => {
    const trk = N + 0x21 + i, bank = N + 0x19 + i, mot = N + 0x1d + i;
    return [
      { key: `trk${i + 13}`, label: `Pad ${i + 13} track`, offset: trk, options: PARTS.map((x, v) => [v, x]), lineStart: true, relayout: true },
      { key: `mot${i + 13}`, label: `Pad ${i + 13} motif`, offset: mot, bytes: [bank, mot], get: (d) => (d[bank] & 3) << 7 | d[mot], set: (d, v) => { d[bank] = v >> 7; d[mot] = v & 127; }, options: motifChoices(null), dynamic: (_d, ctx) => ({ options: motifChoices(ctx) }) },
      { key: `snd${i + 13}`, label: `Pad ${i + 13} sound`, offset: N + 0x25 + i, options: range(96, (n) => [n, `U${two(n + 1)}`]), dynamic: (d, ctx) => ({ options: soundChoices(typeOf(d[trk]), ctx).slice(0, 96) }) },
    ];
  }).flat()),
  ...g('Velocity buttons', range(4, (i) => ({ key: `vel${i + 1}`, label: `Pad ${i + 9} velocity`, offset: N + 5 + i }))),
];
const bands = range(9, (i) => [{ key: `vl${i + 1}`, label: `Band ${i + 1} level`, offset: N + 0x46 + i, control: 'fader' }]).flat();
const pans = range(9, (i) => ({ key: `vp${i + 1}`, label: `Band ${i + 1} pan`, offset: N + 0x4f + i, ...pan }));
export const vocoderChoices = (ctx) => range(16, (i) => [i, `${i + 1} ${ctx?.names?.vocoder?.get?.(`0:${i}`) ?? L.VOCODERS[i]}`]);
const S1 = (section, ps) => ps.map((p) => ({ section, ...p }));
export const SONG_PARAMS = [
  ...S1('main', [
    { key: 'tempo', label: 'Tempo (BPM)', group: 'Song', offset: N, bytes: [N, N + 1], min: 0, max: 255, control: 'number', get: (d) => d[N] << 1 | (d[N + 1] & 1), set: (d, v) => { d[N] = v >> 1; d[N + 1] = (d[N + 1] & 0x7e) | (v & 1); } },
    { key: 'groove', label: 'Groove', group: 'Song', offset: N + 1, shift: 4, bits: 3, options: GROOVES.map((x, v) => [v, x]) },
    { key: 'octave', label: 'Keyboard octave', group: 'Song', offset: N + 2, options: [[0, '0'], [12, '+1']] },
    { key: 'gate', label: 'Gate button', group: 'Song', offset: N + 3, options: range(4, (i) => [i, `Pad ${i + 13}`]), help: 'The length the step recorder writes' },
    { key: 'velo', label: 'Velocity button', group: 'Song', offset: N + 4, options: range(4, (i) => [i, `Pad ${i + 9}`]), help: 'The velocity the step recorder writes' },
  ]),
  ...S1('pads', pads),
  ...S1('fx', [
    ...g('FX1: room and delay', [{ key: 'f1', label: 'Type', offset: N + 0x29, options: FX1.map((x, i) => [i, x]), relayout: true }, { key: 'f1l', label: 'Level', offset: N + 0x2a }, { key: 'f1t', label: 'Time', offset: N + 0x2b }, { key: 'f1f', label: 'Feedback', offset: N + 0x2c, dynamic: (d) => ({ hidden: d[N + 0x29] < 6 }) }]),
    ...g('FX2: modulation and delay', [{ key: 'f2', label: 'Type', offset: N + 0x2d, options: FX2.map((x, i) => [i, x]), relayout: true }, { key: 'f2l', label: 'Level', offset: N + 0x2e }, { key: 'f2t', label: 'Time', offset: N + 0x30 }, { key: 'f2f', label: 'Feedback', offset: N + 0x2f },
      ...[['f2r', 'Rate', 0x31], ['f2d', 'Depth', 0x32]].map(([key, label, at]) => ({ key, label, offset: N + at, dynamic: (d) => ({ hidden: d[N + 0x2d] > 5 }) }))]),
    ...g('Overblast EQ', [{ key: 'e1g', label: 'Low gain', offset: N + 0x33, format: eqGain }, { key: 'e1f', label: 'Low frequency', offset: N + 0x34, format: hz(4.7) }, { key: 'e2g', label: 'High gain', offset: N + 0x35, format: eqGain }, { key: 'e2f', label: 'High frequency', offset: N + 0x36, format: hz(18.7) }]),
  ]),
  ...S1('voc', [
    ...g('Vocoder', [
      { key: 'vOn', label: 'Vocoder', offset: N + 0x43, options: OFF_ON }, { key: 'vType', label: 'Preset', offset: N + 0x37, options: vocoderChoices(null), dynamic: (_d, ctx) => ({ options: vocoderChoices(ctx) }) }, { key: 'vLev', label: 'Level', offset: N + 0x38 }, { key: 'vPan', label: 'Pan', offset: N + 0x39, ...pan },
      { key: 'vF1', label: 'FX1 send', offset: N + 0x3a }, { key: 'vF2', label: 'FX2 send', offset: N + 0x3b }, { key: 'vHp', label: 'High pass', offset: N + 0x44 }, { key: 'vLp', label: 'Low pass', offset: N + 0x45 },
    ]),
    ...g('Bypass and inputs', [{ key: 'vMic', label: 'Mic bypass', offset: N + 0x3c }, { key: 'vExt', label: 'External bypass', offset: N + 0x3d }, { key: 'vAna', label: 'Analysis bypass', offset: N + 0x3e }, { key: 'vCar', label: 'Carrier bypass', offset: N + 0x3f }, { key: 'vMicA', label: 'Mic to analysis', offset: N + 0x40 }, { key: 'vExtC', label: 'External to carrier', offset: N + 0x41 }]),
    ...g('Bands: level', bands), ...g('Bands: pan', pans),
  ]),
  ...S1('arp', ARP(N + 0x58, 'Arpeggiator now')),
];
export function initSong() {
  const d = new Uint8Array(SONG);
  d.set(Array.from('INIT    ', (c) => c.charCodeAt(0)));
  d.set([60, 0, 0, 2, 2, 32, 64, 96, 127, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 1, 1, 1, 1, 1, 1, 1, 1, 0, 1, 2, 3, 0, 1, 2, 3, 0, 0, 0, 0, 3, 100, 60, 40, 0, 100, 20, 40, 20, 40, 64, 30, 64, 80, 0, 100, 64, 0, 0, 0, 0, 0, 0, 100, 100, 0, 0, 0, 127, ...Array(9).fill(80), ...Array(9).fill(64), 2, 0, 0x38, 64], N);
  return d;
}
export const songName = { ...byteName({ length: 8 }), help: 'Up to 8 characters: letters, digits and signs without accents' };

// ------------------------------------------------------------------ system
export const SYSTEM = 18;
export const SYSTEM_PARAMS = [
  ...g('Tuning', [{ key: 'tune', label: 'Master tune', offset: 9, format: signed }, { key: 'trans', label: 'Master transpose', offset: 10, options: range(13, (i) => [i + 58, i > 6 ? `+${i - 6}` : String(i - 6)]) }]),
  ...g('MIDI', [
    { key: 'chan', label: 'System channel', offset: 0, options: range(16, (i) => [i, String(i + 1)]), help: 'The Kick part receives here, the other parts on the six channels after it. It is also the device number of SysEx messages' },
    { key: 'local', label: 'Local', offset: 1, options: OFF_ON }, { key: 'sync', label: 'Sync', offset: 2, options: [[0, 'Internal'], [1, 'External (MIDI)'], [2, 'Audio']] },
    { key: 'rxPc', label: 'Receive program change', offset: 3, options: OFF_ON }, { key: 'rxCc', label: 'Receive controllers', offset: 4, options: OFF_ON }, { key: 'rxStart', label: 'Receive start', offset: 14, options: OFF_ON },
    { key: 'txPc', label: 'Send program change', offset: 5, options: OFF_ON }, { key: 'txCc', label: 'Send controllers', offset: 6, options: OFF_ON }, { key: 'txClk', label: 'Send clock', offset: 7, options: OFF_ON },
    { key: 'speed', label: 'SysEx speed', offset: 11, options: [[0, 'FAST'], [1, 'NORM'], [2, 'SLOW']] },
  ]),
  ...g('Panel', [{ key: 'metro', label: 'Metronome', offset: 8, options: OFF_ON }, { key: 'snap', label: 'Knob snap', offset: 12, options: OFF_ON, help: 'ON: a knob takes over once it has passed the stored value' }, { key: 'info', label: 'Knob info', offset: 13, options: OFF_ON, help: 'ON: the display shows the value a knob sets' }, { key: 'mutes', label: 'Track mutes', offset: 16, options: OFF_ON, help: 'ON: the sequencer plays the mutes of the song' }]),
  ...g('Beat recognition', [{ key: 'beatIn', label: 'Input', offset: 15, options: [[0, 'External (carrier in)'], [1, 'Mic (analyse in)']] }, { key: 'beatOff', label: 'Offset', offset: 17, max: 32, format: (v) => (v > 16 ? `+${v - 16}` : String(v - 16)) }]),
];
export const initSystem = () => Uint8Array.from([0, 1, 0, 1, 1, 1, 1, 1, 1, 64, 64, 1, 0, 1, 1, 1, 0, 16]);

// ------------------------------------------------------------------ arpeggio motions: a length and 32 steps
export const MOTION = 129;
export const MOTION_PARAMS = [
  { key: 'loop', label: 'Steps in use', offset: 0, min: 2, max: 32, control: 'number' },
  ...range(8).flatMap((i) => range(32, (s) => ({ key: `n${i}.${s}`, label: `Step ${s + 1} key ${i + 1}`, offset: 1 + s, shift: i, bits: 1, options: OFF_ON }))),
  ...range(32, (s) => ({ key: `v${s}`, label: `Step ${s + 1} velocity`, offset: 33 + s })),
  ...range(32, (s) => ({ key: `g${s}`, label: `Step ${s + 1} gate`, offset: 65 + s })),
  ...range(32, (s) => ({ key: `t${s}`, label: `Step ${s + 1} shift`, offset: 97 + s, format: (v) => `${v > 64 ? '+' : ''}${Math.round(((v - 64) * 50) / 64)}%` })),
].map((p) => ({ group: 'Steps', ...p }));
export function initMotion() { const d = new Uint8Array(MOTION); d[0] = 16; for (let s = 0; s < 32; s++) { d[1 + s] = 1 << (s & 3); d[33 + s] = 100; d[65 + s] = 64; d[97 + s] = 64; } return d; }
