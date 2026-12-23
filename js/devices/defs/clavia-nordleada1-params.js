// Nord Lead A1: the controls of a program and of a performance. Lists and texts are the unit's own: its display strings
// and lamps (docs/devices/clavia-nordleada1.md). Data layout: clavia-nordlead4-core.js.
import { range } from './clavia-nordlead4-core.js';
import { D } from './clavia-nordleada1-data.js';

export const SLOTS = ['A', 'B', 'C', 'D'];
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const spread = (list) => list.flatMap(([text, n]) => Array(n).fill(text));

// ---- display texts
export const ten = (v) => { const x = Math.floor(v * 100 / 127); return `${Math.floor(x / 10)}.${x % 10}`; };
const last = (word) => (v) => (v === 127 ? word : ten(v));
export const LFO_CLOCK = spread([['4b', 8], ['4bt', 8], ['2b', 7], ['2bt', 8], ['1', 7], ['1t', 8], ['2', 7], ['2t', 8], ['4', 7], ['4t', 8], ['8', 7], ['8t', 8], ['16', 7], ['16t', 8], ['32', 7], ['32t', 8], ['64', 7]]);
export const ARP_CLOCK = spread([['2', 15], ['2t', 14], ['4', 14], ['4t', 14], ['8', 15], ['8t', 14], ['16', 14], ['16t', 14], ['32', 14]]);
export const DELAY_CLOCK = spread([['2', 8], ['4d', 8], ['2t', 7], ['4s', 8], ['4', 7], ['8d', 8], ['4t', 7], ['8s', 8], ['8', 7], ['16d', 8], ['8t', 7], ['16s', 8], ['16', 7], ['16t', 8], ['32', 7], ['32t', 8], ['64', 7]]);
export const ARP_RATE = [16, 16, 18, 20, 24, 26, 28, 30, 34, 36, 38, 42, 44, 46, 48, 50, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 78, 80, 82, 84, 86, 86, 88, 90, 92, 94, 94, 96, 98, 100, 100, 102, 104, 106, 108, 108, 110, 112, 114, 116, 118, 120, 122, 124, 126, 128, 130, 132, 134, 138, 140, 142, 146, 148, 152, 154, 158, 162, 166, 170, 174, 178, 182, 186, 190, 196, 200, 204, 210, 216, 220, 226, 232, 238, 244, 252, 258, 266, 274, 282, 290, 298, 308, 318, 328, 338, 350, 362, 376, 392, 410, 428, 450, 472, 494, 520, 546, 574, 602, 632, 662, 696, 728, 762, 798, 834, 872, 910, 950, 990, 'f1', 'f2', 'f3', 'f4', 'f5'];
export const DELAY_MS = [1500, 1460, 1430, 1400, 1360, 1330, 1300, 1280, 1220, 1200, 1180, 1150, 1110, 1090, 1070, 1030, 1020, 984, 968, 937, 909, 896, 870, 845, 833, 811, 789, 769, 750, 732, 714, 698, 674, 659, 645, 625, 612, 594, 583, 566, 550, 536, 522, 508, 496, 484, 469, 458, 444, 435, 423, 411, 400, 390, 380, 368, 359, 351, 341, 331, 323, 312, 305, 296, 288, 280, 271, 264, 258, 249, 242, 235, 228, 222, 215, 209, 203, 197, 191, 185, 179, 174, 168, 163, 158, 153, 148, 143, 138, 134, 129, 125, 121, 117, 112, 108, 105, 101, 97, 93, 90, 86, 83, 80, 77, 73, 70, 67, 64, 62, 59, 56, 53, 51, 48, 46, 43, 41, 39, 36, 34, 32, 30, 28, 26, 24, 22, 20];
const SMALL = [0, 0.02, 0.03, 0.05, 0.06, 0.08, 0.09, 0.11, 0.12, 0.14, 0.16, 0.17, 0.25, 0.38, 0.5, 0.53];
/** Osc Control in Pitch and Detune, in semitones: fine at the bottom, half steps, whole ones at the top. */
export const semitones = (v) => (v < 16 ? SMALL[v] : v < 121 ? (v - 14) / 2 : v - 67);
export const panText = (v) => { const x = Math.floor(Math.abs(v - 60) * 10 / 6), s = v < 60 ? '-' : ''; return x >= 100 ? `${s}10` : `${s}${Math.floor(x / 10)}.${x % 10}`; };
/** A note length as the unit writes it, in words: b bars, t triplets, d dotted, s swing. */
export const lengthText = (t) => { const m = /^(\d+)(b?)([tds]?)$/.exec(t); return `${m[2] ? `${m[1]} bars` : `1/${m[1]}`}${{ t: ' triplets', d: ' dotted', s: ' swing', '': '' }[m[3]]}`; };

const WAVE_NAMES = [
  ['1', 'Sine'], ['2', 'Triangle'], ['3', 'Saw'], ['4', 'Pulse'], ['A1', 'Pulse'], ['A2', 'Narrow pulse'], ['A3', 'Rounded pulse'], ['A4', 'Triangle pulse'], ['A5', 'Rectified sine'], ['A6', 'Exponential saw'], ['A7', 'Exponential square'],
  ['P1', 'Fixed rounded pulse'], ['P2', 'Fixed triangle pulse'], ['P3', 'Fixed square pulse'],
  ['O1', 'Organ 808000000'], ['O2', 'Organ 880000000'], ['O3', 'Organ 888000000'], ['O4', 'Organ 888800000'], ['O5', 'Organ 888800008'], ['O6', 'Organ 808808008'], ['O7', 'Organ 800008888'], ['O8', 'Organ 888888888'], ['O9', 'Full organ plus'],
  ['b1', 'Metal bars, inharmonic'], ['b2', 'Metal bars, harmonic'], ['b3', 'Bar fixed at one end'], ['b4', 'Metal marimba bar'], ['b5', 'Tubular bells'],
  ['d1', 'Saw, random phase'], ['d2', 'Square, random phase'], ['d3', 'Even partials'], ['d4', 'Every 3rd partial'], ['d5', 'Every 4th partial'], ['d6', 'Every 5th partial'], ['d7', 'Triplets'], ['d8', 'Ice'],
  ['E1', 'Electric piano 1'], ['E2', 'Electric piano 2'], ['E3', 'Clavinet 1'], ['E4', 'Clavinet 2'], ['F1', 'Formant AAA'], ['F2', 'Formant EEE'], ['F3', 'Formant OOO'], ['F4', 'Formant YYY'], ['F5', 'Formant AO'], ['F6', 'Formant AE'], ['F7', 'Formant OE'],
];
export const WAVE_TEXT = WAVE_NAMES.map(([t]) => t);
const PARTIALS = ['~', 1, 2, 3, 4, 5, 6, 7, 8];
const GOOD = new Set([-14, -8, -7, -5, 0, 4, 5, 7, 12, 16, 17, 19, 24, 28, 29, 31, 36, 38, 40, 41, 43, 47, 48]);
const fmText = (n) => `F.${n < -9 ? `~${-10 - n}` : n < 0 ? n : String(n).padStart(2, '0')}${GOOD.has(n < -9 ? n - 2 : n) ? '.' : ''}`;
/** Each oscillator configuration: [display text, what it is]. */
export const CONFIGS = [
  ['Pit', 'Pitch'], ['SHP', 'Shape'], ['Snc', 'Sync'], ['noS', 'Noise'], ['Det', 'Detune'],
  ...[['Si.', 'Sine'], ['tr.', 'Triangle'], ['SA.', 'Saw'], ['Pu.', 'Pulse']].flatMap(([t, w]) => PARTIALS.map((p) => [`${t}${p}`, `Mix with ${w.toLowerCase()}, ${p === '~' ? 'an octave down' : `partial ${p}`}`])),
  ...range(61).map((i) => i - 12).map((n) => [fmText(n), `FM, modulator ${signed(n)} semitones`]),
  ['AnP', 'Amplitude modulation'],
];
const CONTROL = (c) => (c === 0 ? 'Pitch' : c === 1 ? 'Shape' : c === 2 ? 'Sync' : c === 3 ? 'Noise Mix' : c === 4 ? 'Detune' : c < 41 ? 'Mix' : c < 102 ? 'FM Amount' : 'Modulator Frequency');

export const BENDS = ['Off', '1', '2', '3', '4', '5', '7', '9', '12', '24', '48', 'Down 12, up 2', 'Down 24, up 2'];
export const LFO_WAVES = ['Triangle', 'Sawtooth', 'Inverted sawtooth', 'Square', 'Sample & hold'];
const LFO_SHAPES = ['Attack and decay', 'Decay', 'Attack', 'Gate', 'Sample & hold lag'];
export const FILTERS = ['LP12', 'LP24', 'LP M (ladder)', 'LP TB (diode ladder)', 'BP', 'HP'];
export const EFFECTS = ['Flanger', 'Phaser', 'RM', 'Chorus', 'Ensemble', 'Drive'];
export const REVERBS = ['Room', 'Stage 1', 'Stage 2', 'Hall 1', 'Hall 2'];

const fx = (id) => D.nS + id;
export const MORPH_SOURCES = [['Wheel', 'Wheel / Pedal'], ['Velocity', 'Velocity']];
const MORPHED = [
  [2, 'glide', 'Glide'], [5, 'lfoRate', 'LFO Rate'], [8, 'mAttack', 'Mod Env Attack'], [9, 'mDecay', 'Mod Env Decay'], [10, 'mRelease', 'Mod Env Release'], [16, 'oscLfo', 'Osc LFO Amount'], [17, 'oscEnv', 'Osc Mod Env Amount'], [18, 'control', 'Osc Control'],
  [22, 'aAttack', 'Amp Attack'], [23, 'aDecay', 'Amp Decay'], [24, 'aRelease', 'Amp Release'], [28, 'freq', 'Filter Freq'], [29, 'resonance', 'Resonance'], [30, 'drive', 'Drive'], [31, 'filterLfo', 'Filter LFO Amount'], [32, 'filterEnv', 'Filter Mod Env Amount'], [33, 'level', 'Output Level'],
  [39, 'arpRate', 'Arp Rate'], [fx(3), 'fxRate', 'Effect Rate / Amount'], [fx(6), 'delayTime', 'Delay Tempo'], [fx(12), 'delayMix', 'Delay Dry / Wet'], [fx(16), 'reverbMix', 'Reverb Dry / Wet'],
];
const G = { voice: 'Voice', vib: 'Vibrato and Bend', osc: 'Oscillator', filter: 'Filter', amp: 'Amp Envelope', lfo: 'LFO', mod: 'Mod Envelope', arp: 'Arpeggiator', fx: 'Effect', delay: 'Delay', reverb: 'Reverb' };
export const PROGRAM_LAYOUT = [
  { group: G.osc }, { group: G.filter }, { group: G.amp }, { group: G.voice }, { group: G.vib }, { group: G.lfo }, { group: G.mod }, { group: G.arp }, { group: G.fx }, { group: G.delay }, { group: G.reverb },
  ...MORPH_SOURCES.map(([, l]) => ({ group: `Morph: ${l}`, wide: true })),
];
export const PROGRAM_INFO = {
  'Morph: Wheel / Pedal': { note: 'How far each value moves with the wheel or pedal at the top. 0: not at all.' },
  'Morph: Velocity': { note: 'How far each value moves at the highest velocity. 0: not at all.' },
};

/** The controls of a program whose data starts at byte `at`. sections: the page tabs (sound, mod, fx, morph). */
export function programParams({ at = 0, suffix = '', sections = ['sound', 'mod', 'fx', 'morph'] } = {}) {
  const out = [];
  const add = (sec, i, key, label, group, { dyn, ...rest } = {}) => out.push({
    key: `${key}${suffix}`, field: i, offset: at + i, label, group, section: sections[sec], ...(rest.options ? {} : { min: 0, max: D.MAX[i], format: ten }), ...rest,
    ...(dyn ? { dynamic: (d) => dyn(d.subarray(at, at + D.BODY)) } : {}),
  });
  const when = (test) => (d) => (test(d) ? {} : { hidden: true });
  const lengths = (list) => { const first = list.map((t, i) => i).filter((i) => list[i] !== list[i - 1]); return { options: first.map((i) => [i, lengthText(list[i])]), at: (v) => first.findLast((i) => i <= v) }; };
  /** A rate that turns into a note length when locked to the Master Clock: two controls on one byte. */
  const clocked = (sec, i, key, label, group, lock, list, rest) => {
    const { options, at: step } = lengths(list), pos = at + i;
    add(sec, i, key, label, group, { ...rest, dyn: when((d) => !d[lock]) });
    add(sec, i, `${key}Clock`, 'Note Length', group, { options, get: (d) => step(d[pos]), set: (d, v) => { d[pos] = v; }, dyn: when((d) => d[lock]) });
  };

  add(0, 15, 'wave', 'Waveform', G.osc, { options: WAVE_NAMES.map(([t, n], i) => [i, i < 4 ? n : `${t}  ${n}`]) });
  add(0, 14, 'config', 'Configuration', G.osc, { options: CONFIGS.map(([t, n], i) => [i, `${t}  ${n}`]), relayout: true, help: 'What the second half of the oscillator does. A dot after an FM interval marks the most harmonic ones' });
  add(0, 18, 'control', 'Osc Control', G.osc, { dyn: (d) => (d[14] === 0 || d[14] === 4 ? { label: CONTROL(d[14]), format: (v) => `${semitones(v)} semitones` } : { label: CONTROL(d[14]) }) });
  add(0, 16, 'oscLfo', 'LFO Amount', G.osc);
  add(0, 17, 'oscEnv', 'Mod Env Amount', G.osc);

  add(0, 26, 'filterType', 'Type', G.filter, { options: named(FILTERS) });
  add(0, 28, 'freq', 'Freq', G.filter);
  add(0, 29, 'resonance', 'Resonance', G.filter);
  add(0, 30, 'drive', 'Drive', G.filter);
  add(0, 27, 'track', 'Keyboard Track', G.filter, { options: named(['Off', '1/3', '2/3', '1']) });
  add(0, 31, 'filterLfo', 'LFO Amount', G.filter);
  add(0, 32, 'filterEnv', 'Mod Env Amount', G.filter);

  add(0, 22, 'aAttack', 'Attack', G.amp);
  add(0, 23, 'aDecay', 'Decay', G.amp, { format: last('Sustain') });
  add(0, 24, 'aRelease', 'Release', G.amp);
  add(0, 25, 'aVelocity', 'Velocity', G.amp, { options: OFF_ON });
  add(0, 33, 'level', 'Output Level', G.amp);
  add(0, 44, 'pan', 'Pan', G.amp, { format: panText });

  add(0, 1, 'mode', 'Mode', G.voice, { options: named(['Poly', 'Legato', 'Mono']) });
  add(0, 34, 'unison', 'Unison', G.voice, { options: named(['Off', '1: two voices', '2: four voices', '3: four voices, stronger']) });
  add(0, 2, 'glide', 'Glide', G.voice);
  add(0, 0, 'octave', 'Octave Shift', G.voice, { options: range(5).map((v) => [v, signed(v - 2)]) });
  add(0, 42, 'holdOn', 'Hold Enable', G.voice, { options: OFF_ON, help: 'The slot follows the Hold button' });
  add(0, 3, 'vibrato', 'Vibrato', G.vib, { options: named(['Off', 'After 0.5 s', 'After 1 s', 'Mod wheel']) });
  add(0, 43, 'bend', 'Bend Range', G.vib, { options: BENDS.map((l, i) => [i, i && i < 11 ? `${l} semitone${i > 1 ? 's' : ''}` : l]) });

  add(1, 4, 'lfoWave', 'Waveform', G.lfo, { options: named(LFO_WAVES), dyn: (d) => (d[21] ? { label: 'Shape', options: named(LFO_SHAPES) } : {}) });
  add(1, 21, 'lfoEnv', 'Envelope Mode', G.lfo, { options: OFF_ON, relayout: true, help: 'The LFO runs once for each note' });
  add(1, 6, 'lfoSync', 'Master Clock', G.lfo, { options: OFF_ON, relayout: true });
  clocked(1, 5, 'lfoRate', 'Rate / Time', G.lfo, 6, LFO_CLOCK);

  add(1, 8, 'mAttack', 'Attack', G.mod);
  add(1, 9, 'mDecay', 'Decay', G.mod, { format: last('Sustain') });
  add(1, 10, 'mRelease', 'Release', G.mod, { format: last('Infinite') });
  add(1, 11, 'mVelocity', 'Velocity', G.mod, { options: OFF_ON });
  add(1, 12, 'mInvert', 'Invert', G.mod, { options: OFF_ON });

  add(1, 35, 'arpOn', 'Run', G.arp, { options: OFF_ON });
  add(1, 36, 'arpRange', 'Range', G.arp, { options: named(['1 octave', '2 octaves', '3 octaves', '4 octaves']) });
  add(1, 37, 'arpDir', 'Direction', G.arp, { options: named(['Up', 'Down', 'Up / Down', 'Random']) });
  add(1, 40, 'arpSync', 'Master Clock', G.arp, { options: OFF_ON, relayout: true });
  clocked(1, 39, 'arpRate', 'Rate', G.arp, 40, ARP_CLOCK, { format: (v) => (typeof ARP_RATE[v] === 'number' ? `${ARP_RATE[v]} BPM` : ARP_RATE[v]), help: 'f1 to f5: faster than the display can show' });

  add(2, fx(0), 'fxOn', 'On', G.fx, { options: OFF_ON });
  add(2, fx(1), 'fxType', 'Type', G.fx, { options: named(EFFECTS), relayout: true });
  add(2, fx(3), 'fxRate', 'Rate', G.fx, { dyn: (d) => ({ label: d[fx(1)] === 5 ? 'Amount' : d[fx(1)] === 2 ? 'Frequency' : 'Rate' }) });
  add(2, fx(4), 'delayOn', 'On', G.delay, { options: OFF_ON });
  add(2, fx(7), 'delaySync', 'Master Clock', G.delay, { options: OFF_ON, relayout: true });
  clocked(2, fx(6), 'delayTime', 'Tempo', G.delay, fx(7), DELAY_CLOCK, { format: (v) => (DELAY_MS[v] < 1000 ? `${DELAY_MS[v]} ms` : `${(DELAY_MS[v] / 1000).toFixed(2)} s`) });
  add(2, fx(9), 'feedback', 'Feedback', G.delay, { options: named(['1', '2', '3', '4']), help: '1: a single echo, 4: the most' });
  add(2, fx(10), 'pingPong', 'Ping Pong', G.delay, { options: OFF_ON });
  add(2, fx(12), 'delayMix', 'Dry / Wet', G.delay);
  add(2, fx(13), 'reverbOn', 'On', G.reverb, { options: OFF_ON });
  add(2, fx(14), 'reverbType', 'Type', G.reverb, { options: named(REVERBS) });
  add(2, fx(16), 'reverbMix', 'Dry / Wet', G.reverb);

  MORPH_SOURCES.forEach(([k, l], n) => MORPHED.forEach(([i, key, label]) => { const p = D.morphAt(i, n); if (p >= 0) out.push({ key: `${key}${k}${suffix}`, offset: at + p, label, group: `Morph: ${l}`, section: sections[3], signed: true, min: -127, max: 127, format: signed }); }));
  return out;
}

const PROGRAM_PLACES = range(400).map((n) => [n, `${Math.floor(n / 50) + 1}.${String(n % 50 + 1).padStart(2, ' ')}`]);
export function perfParams() {
  const out = [];
  const add = (id, key, label, group, more) => out.push({ key, perf: id, label, group, section: 'common', offset: 2 * id + 1, ...more });
  add(0, 'focus', 'Focused Slot', 'Slots', { options: named(SLOTS) });
  SLOTS.forEach((l, s) => out.push({ key: `on${l}`, perf: 1, label: 'On', group: 'Slot', section: `slot${l}`, offset: 3, shift: s, bits: 1, options: OFF_ON }));
  add(7, 'multi', 'Multi Focus', 'Slots', { options: OFF_ON, help: 'The panel changes all active slots together' });
  add(5, 'hold', 'Hold', 'Slots', { options: OFF_ON });
  add(3, 'split', 'Split', 'Keyboard', { options: OFF_ON, help: 'Slots A and B below the split point, C and D from it up' });
  add(4, 'splitPoint', 'Split Point', 'Keyboard', { options: range(128).map((n) => [n, `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`]) });
  add(8, 'kbOctave', 'Keyboard Octave Shift', 'Keyboard', { options: range(5).map((v) => [v, signed(v - 2)]) });
  add(9, 'octaveButtons', 'Octave Buttons', 'Keyboard', { options: named(['Slot octave', 'Keyboard octave']), help: 'What the panel\'s octave buttons change' });
  out.push({ key: 'tempo', perf: 2, label: 'Tempo', group: 'Master Clock', section: 'common', offset: 4, min: 30, max: 300, input: 'number', format: (v) => `${v} BPM`, get: (d) => 30 + D.wide(d, 4), set: (d, v) => { d[4] = (v - 30) >> 8; d[5] = (v - 30) & 255; } });
  SLOTS.forEach((l, s) => {
    const a = D.slotAt(s);
    out.push({ key: `source${l}`, label: 'Program', group: 'Slot', section: `slot${l}`, offset: a, options: PROGRAM_PLACES, get: (d) => D.wide(d, a), set: (d, v) => { d[a] = v >> 8; d[a + 1] = v & 255; }, help: 'Where the sound came from. In Program Mode the unit loads this program' });
    out.push(...programParams({ at: D.PERF_SOUND + s * D.BODY, suffix: l, sections: [`sound${l}`, `mod${l}`, `fx${l}`, `morph${l}`] }));
  });
  return out;
}
