// Oberheim OB-8 with its factory MIDI board: what its memories hold and how its messages look (programs B3 and B5).
// The bit map is the maker's own ("OB-8 MIDI Implementation Version B-5", August 15, 1984); the unit's program was run in
// an emulator to compare each setting with its knob, its button and its light (docs/devices/oberheim-ob8.md).
//   F0 10 01 00 nn F7            asks for program nn (0-119)
//   F0 10 01 01 nn 54 nibbles F7 a program: 27 bytes, low nibble first
//   nn 120 to 125 are not in the document: there the program reaches the memory of the 12 doubles and 12 splits.
import { noteName } from '../../core/music.js';

export const COUNT = 120, SIZE = 27, FIRST_LAYER = 120, LAYER_PARTS = 6, LAYERS = LAYER_PARTS * SIZE, SLOT = 6, SLOTS = 12;
const HEAD = [0xf0, 0x10, 0x01], KIT = [0xf0, 0x00, 0x00, 0x2f, 0x04]; // KIT: the later MIDI kit takes both and answers with its own
const starts = (raw, h) => h.every((b, i) => raw[i] === b), headOf = (raw) => (raw ? [HEAD, KIT].find((h) => starts(raw, h)) : null);
export const isOwn = (raw) => !!headOf(raw);
export const request = (n) => [...HEAD, 0, n, 0xf7];
export const message = (n, d) => [...HEAD, 1, n, ...Array.from(d).flatMap((b) => [b & 15, b >> 4]), 0xf7];
export const isRequest = (raw) => { const h = headOf(raw); return !!h && raw[h.length] === 0 && raw.length === h.length + 3 && raw.at(-1) === 0xf7; };
/** {n, data} of a program message, or null. */
export function parse(raw) {
  const h = headOf(raw), a = h?.length; if (!h || raw[a] !== 1 || raw.length !== a + 3 + 2 * SIZE || raw[raw.length - 1] !== 0xf7) return null;
  const n = raw[a + 1], l = raw.slice(a + 2, -1); if (n >= FIRST_LAYER + LAYER_PARTS || l.some((v) => v > 15)) return null;
  return { n, data: Uint8Array.from({ length: SIZE }, (_, i) => l[2 * i] | (l[2 * i + 1] << 4)) };
}
export const programsIn = (msgs) => msgs.map(parse).filter((x) => x && x.n < COUNT);
/** The doubles and splits when all six parts are there. */
export function layersIn(msgs) { const got = new Map(msgs.map(parse).filter((x) => x && x.n >= COUNT).map((x) => [x.n - COUNT, x.data])); if (got.size < LAYER_PARTS) return null; const d = new Uint8Array(LAYERS); for (const [i, x] of got) d.set(x, i * SIZE); return d; }
export const layerMessages = (d) => Array.from({ length: LAYER_PARTS }, (_, i) => message(FIRST_LAYER + i, d.slice(i * SIZE, (i + 1) * SIZE)));

/** The lights of the unit: the groups A, B, C and D count in binary (AB is the third group), then the button 1 to 8. */
export const groupName = (i) => ['A', 'B', 'C', 'D'].filter((_, b) => ((i + 1) >> b) & 1).join('');
export const programName = (n) => `${groupName(n >> 3)}${(n & 7) + 1}`;
export const PROGRAMS = Array.from({ length: COUNT }, (_, n) => [n, programName(n)]);
const SLOT_NAMES = ['A', 'B', 'C', 'D', 1, 2, 3, 4, 5, 6, 7, 8];

// ------------------------------------------------------------------ texts from the tables of the program
/** Steps of the LFO phase in 5 ms, of 65536 (table 18E2). */
const RATE = [44, 62, 74, 88, 102, 116, 132, 148, 168, 172, 192, 214, 242, 276, 312, 356, 410, 462, 520, 586, 656, 720, 780, 830, 886, 936, 992, 1058, 1130, 1192, 1262, 1338, 1424, 1490, 1560, 1638, 1724, 1820, 1928, 2048, 2184, 2340, 2520, 2730, 2978, 3276, 3450, 3640, 3856, 4096, 4370, 4682, 5042, 5462, 5958, 6554, 7282, 8192, 9364, 10924, 13108, 16386, 21846, 32770];
/** One cycle of the wave takes two rounds of the counter (S/H takes a new value in each round). */
export const lfoHz = (v) => (RATE[v] * 100) / 65536;
/** Detune in 1/256 of a semitone (table 19E4). */
const DETUNE = [-127, -110, -100, -95, -90, -85, -80, -75, -70, -65, -60, -55, -50, -45, -40, -35, -30, -25, -20, -17, -14, -12, -10, -8, -6, -5, -4, -3, -2, -1, 0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 17, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 110, 127];
export const detuneCents = (v) => (DETUNE[v] * 100) / 256;
export const nearest = (f, want) => { let best = 0; for (let v = 1; v < 64; v++) if (Math.abs(f(v) - want) < Math.abs(f(best) - want)) best = v; return best; };
const signed = (v) => (v > 0 ? `+${v}` : `${v}`), cents = (v) => signed(Math.round(detuneCents(v) * 10) / 10), hz = (v) => { const x = lfoHz(v); return `${x < 10 ? x.toFixed(2) : x.toFixed(1)} Hz`; };
const semis = (v) => signed(v);

// ------------------------------------------------------------------ a program
const POT = { min: 0, max: 63 };
/** Knob: the upper six bits of byte n. */
const pot = (n, group, section, label, more) => ({ key: `k${n}`, offset: n, shift: 2, bits: 6, group, section, label, ...POT, ...more });
/** Two knobs lie in the lower bits of three bytes. */
const spread = (key, n, group, label, more) => ({ key, offset: n, group, section: 'panel', label, ...POT, ...more, get: (d) => ((d[n] & 3) << 4) | ((d[n + 1] & 3) << 2) | (d[n + 2] & 3), set: (d, v) => { [4, 2, 0].forEach((s, i) => { d[n + i] = (d[n + i] & 0xfc) | ((v >> s) & 3); }); } });
const flag = (n, b, group, section, label, help) => ({ key: `s${n}${b}`, offset: n, shift: b, bits: 1, group, section, label, options: [[0, 'Off'], [1, 'On']], control: 'switch', ...(help ? { help } : {}) });
/** A choice whose bits lie apart: places from the highest bit down. */
const choice = (key, places, group, section, label, texts, help) => ({ key, offset: places[0][0], group, section, label, options: texts.map((t, i) => [i, t]), help, get: (d) => places.reduce((v, [n, b]) => (v << 1) | ((d[n] >> b) & 1), 0), set: (d, v) => places.forEach(([n, b], i) => { const on = (v >> (places.length - 1 - i)) & 1; d[n] = (d[n] & ~(1 << b)) | (on << b); }) });
const WAVES = ['Triangle', 'Sawtooth', 'Pulse', 'Sawtooth + pulse'];
const LFO_WAVES = ['No light: triangle', 'Sine: triangle', 'Square', 'Sine + square: ramp up', 'S/H: random steps', 'Sine + S/H: starts with the key', 'Square + S/H: ramp down', 'All three: steps of the lever\'s LFO'];
const RETRIG_WAVES = ['No light: triangle', 'Sine: triangle', 'Square', 'Sine + square: ramp up', 'S/H: random steps', 'Sine + S/H: triangle', 'Square + S/H: ramp down', 'All three: steps of the lever\'s LFO'];
const GLIDES = ['Linear', 'Bend', 'Equal time', 'Equal time + bend', 'Exponential', 'Exponential + bend', 'Exponential + equal time', 'All three'];
const A = 'panel', B = 'page2';
export const PARAMS = [
  pot(11, 'LFO', A, 'Rate', { format: hz }), choice('lfoWave', [[0, 1], [0, 0], [1, 1]], 'LFO', A, 'Wave', LFO_WAVES, 'The lights of SINE, SQUARE and S/H, and what the unit plays'),
  pot(12, 'Modulation', A, 'FM amount', { help: 'The LFO on pitch, filter and level: choose them with the switches here' }), flag(11, 0, 'Modulation', A, 'Oscillator 1 FM'), flag(2, 0, 'Modulation', A, 'Oscillator 2 FM'), flag(2, 1, 'Modulation', A, 'Filter FM'), flag(10, 1, 'Modulation', A, 'VCA', 'The LFO moves the level'),
  pot(13, 'Modulation', A, 'PWM amount', { help: 'The LFO on the pulse width' }), flag(5, 0, 'Modulation', A, 'Oscillator 1 PWM'), flag(5, 1, 'Modulation', A, 'Oscillator 2 PWM'),
  pot(18, 'Oscillator 1', A, 'Frequency', { format: semis, unit: 'semitones' }), choice('wave1', [[4, 1], [4, 0]], 'Oscillator 1', A, 'Wave', WAVES), pot(10, 'Oscillator 1', A, 'Pulse width'),
  pot(17, 'Oscillator 2', A, 'Frequency', { format: semis, unit: 'semitones' }), pot(15, 'Oscillator 2', A, 'Detune', { format: cents, unit: 'cents' }), choice('wave2', [[3, 1], [3, 0]], 'Oscillator 2', A, 'Wave', WAVES), spread('pw2', 15, 'Oscillator 2', 'Pulse width'),
  flag(11, 1, 'Oscillator 2', A, 'Sync'), flag(10, 0, 'Oscillator 2', A, 'Filter envelope', 'F-ENV: the filter envelope moves the pitch of oscillator 2'),
  pot(16, 'Filter', A, 'Frequency'), pot(9, 'Filter', A, 'Resonance'), pot(8, 'Filter', A, 'Modulation', { help: 'How far the filter envelope opens the filter' }), flag(6, 0, 'Filter', A, '4 pole', 'On: 24 dB an octave. Off: 12 dB'), flag(8, 0, 'Filter', A, 'Track', 'The filter follows the key'),
  flag(8, 1, 'Mixer', A, 'Oscillator 1'), flag(7, 1, 'Mixer', A, 'Oscillator 2 full'), flag(7, 0, 'Mixer', A, 'Oscillator 2 half'), flag(6, 1, 'Mixer', A, 'Noise'), spread('volume', 12, 'Mixer', 'Program volume', { help: 'Not used in a split or a double: there the balance takes its place' }),
  pot(4, 'Filter envelope', A, 'Attack'), pot(2, 'Filter envelope', A, 'Decay'), pot(6, 'Filter envelope', A, 'Sustain'), pot(0, 'Filter envelope', A, 'Release'),
  pot(5, 'Loudness envelope', A, 'Attack'), pot(3, 'Loudness envelope', A, 'Decay'), pot(7, 'Loudness envelope', A, 'Sustain'), pot(1, 'Loudness envelope', A, 'Release'),
  pot(14, 'Portamento', A, 'Portamento'), flag(1, 0, 'Portamento', A, 'Unison', 'All voices play one key'),
  // page 2 of the panel
  choice('glide', [[25, 1], [25, 0], [20, 0]], 'Portamento 2', B, 'Type', GLIDES, 'Bend: each note starts at the bend amount and glides to its pitch. The panel sets one type at a time.'), pot(26, 'Portamento 2', B, 'Bend amount', { format: (v) => signed((v - 24) / 2), unit: 'semitones' }),
  flag(18, 0, 'Portamento 2', B, 'Legato', 'Only with Unison: only keys played legato glide'), flag(22, 1, 'Portamento 2', B, 'Quantize', 'The pitch glides in semitones'), flag(22, 0, 'Portamento 2', B, 'Match', 'All voices glide at the same speed'),
  pot(23, 'FM delay', B, 'Delay'), pot(21, 'FM delay', B, 'Rise'), flag(21, 0, 'FM delay', B, 'Invert', 'The FM fades out, not in. With Delay at 0 there is no FM.'), flag(26, 1, 'FM delay', B, 'LFO rate', 'The LFO gets faster as the FM fades in'), flag(26, 0, 'FM delay', B, 'Quantize', 'The LFO moves the pitch in semitones'),
  pot(24, 'PWM delay', B, 'Delay'), pot(22, 'PWM delay', B, 'Rise'), flag(24, 1, 'PWM delay', B, 'Invert', 'The PWM fades out, not in'), flag(24, 0, 'PWM delay', B, 'Quantize', 'The LFO moves the pulse width in steps'),
  choice('phase', [[23, 1], [23, 0]], 'LFO 2nd page', B, 'Voices 5 to 8', ['Same phase', '90 degrees', '180 degrees', '90 degrees (both lights)'], 'The LFO of voices 5 to 8 against that of voices 1 to 4'), flag(9, 0, 'LFO 2nd page', B, 'Oscillator 1 FM inverted'), flag(9, 1, 'LFO 2nd page', B, 'Oscillator 1 PWM inverted'), flag(21, 1, 'LFO 2nd page', B, 'Track', 'The LFO is faster on higher keys'),
  choice('retrig', [[19, 1], [19, 0], [20, 1]], 'LFO retrigger', B, 'Wave', RETRIG_WAVES, 'Used when the LFO wave on the panel is Sine + S/H'), pot(19, 'LFO retrigger', B, 'Start point', { format: (v) => `${v === 63 ? 360 : Math.round((v * 360) / 64)}°`, help: 'Where the wave starts when a key is played' }),
  pot(20, 'Voices', B, 'Pedal release', { help: 'The release of both envelopes while the sustain pedal is down' }), pot(25, 'Voices', B, 'Voice detune'),
];
export const SECTIONS = [{ key: A, label: 'Panel' }, { key: B, label: 'Page 2' }];
/** Bit 1 of byte 18: "spare" in the document, used by nothing. */
export const SPARE = [18, 1];

/** A plain sound of our own: two sawtooths, the filter half open. */
export function initProgram() {
  const d = new Uint8Array(SIZE), k = (n, v) => { d[n] = (d[n] & 3) | (v << 2); };
  for (const [n, v] of [[11, 36], [10, 32], [15, 40], [16, 40], [8, 16], [2, 30], [6, 40], [0, 16], [3, 30], [7, 63], [1, 16], [20, 58], [26, 24]]) k(n, v);
  for (const [n, b] of [[1, 1], [4, 0], [3, 0], [8, 1], [7, 1], [6, 0], [8, 0], [20, 1]]) d[n] |= 1 << b;
  for (const [p, v] of [['volume', 63], ['pw2', 32]]) PARAMS.find((x) => x.key === p).set(d, v);
  return d;
}

// ------------------------------------------------------------------ the doubles (first in memory) and the splits
export const slotAt = (kind, i) => (kind === 'split' ? SLOTS * SLOT : 0) + i * SLOT;
const layer = (kind, i) => {
  const o = slotAt(kind, i), Name = kind === 'split' ? 'Split' : 'Double', q = (k, n, label, more) => ({ key: `${kind}${i}${k}`, offset: o + n, group: `${Name} ${SLOT_NAMES[i]}`, section: kind, label, ...more }), six = { shift: 2, bits: 6, ...POT };
  return [
    q('lo', 0, 'Lower', { options: PROGRAMS, control: 'list' }), q('up', 1, 'Upper', { options: PROGRAMS, control: 'list' }), q('key', 2, 'Split key', { ...six, format: (v) => noteName(v + 36), help: 'The lowest key of the upper sound. With Omni off, it also parts the keys between two MIDI channels.' }),
    q('lt', 3, 'Lower transpose', { ...six, format: semis, unit: 'semitones' }), q('ut', 4, 'Upper transpose', { ...six, format: (v) => signed(v - 24), unit: 'semitones' }),
    { ...q('bal', 2, 'Balance', { ...POT, format: (v) => (v === 0 ? 'Lower only' : v === 63 ? 'Upper only' : v === 31 || v === 32 ? 'Even' : v < 32 ? `Lower +${31 - v}` : `Upper +${v - 32}`) }), get: (d) => [2, 3, 4].reduce((v, n) => (v << 2) | ((d[o + n] & 1) << 1) | ((d[o + n] >> 1) & 1), 0), set: (d, v) => { [4, 2, 0].forEach((s, n) => { const x = (v >> s) & 3; d[o + 2 + n] = (d[o + 2 + n] & 0xfc) | (x >> 1) | ((x & 1) << 1); }); } },
    q('det', 5, 'Detune', { bits: 6, ...POT, format: cents, unit: 'cents', help: 'Moves the lower sound' }),
  ];
};
export const LAYER_PARAMS = ['split', 'double'].flatMap((kind) => Array.from({ length: SLOTS }, (_, i) => layer(kind, i)).flat());
export const LAYER_SECTIONS = [{ key: 'split', label: 'Splits', rows: { match: /^Split \w$/, title: 'Splits', head: 'Split' } }, { key: 'double', label: 'Doubles', rows: { match: /^Double \w$/, title: 'Doubles', head: 'Double' } }];
export const initLayers = () => { const d = new Uint8Array(LAYERS); for (let i = 0; i < 2 * SLOTS; i++) d.set([0, 1, (24 << 2) | 2, 3, (24 << 2) | 3, 32], i * SLOT); return d; };
