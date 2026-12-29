// PPG Wave 2.2, Wave 2.3 and EVU: how their programs and combinations are packed, and the messages of the two kinds of software that take SysEx.
// From the OS code (V6 of the Wave 2.3, V8 of the Wave 2.2, run in tools/ppg/emu.mjs); names and lists from the Wave 2.2 owner's manual and the
// panel. docs/devices/ppg-wave.md.
//   V8 (a kit by Hermann Seib)   F0 29 01 0C F7                      -> the dump
//                                F0 29 01 0D <5100 bytes, high nibble first> F7     all programs, both ways. The unit restarts after either.
//                                F0 and anything else restarts it; 0E clears its RAM (never sent)
//   V6, EVU V3 (PPG)             F0 29 2n 03 pp vv F7                one knob of the group selected on the unit, n = channel. Nothing is ever sent back.
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), opts = (...t) => t.map((x, i) => [i, x]);
export const SIZE = 5100, ONE = 51, COMBI_AT = 0x1180, COMBI = 32, COMBIS = 19, DUMP_LENGTH = 2 * SIZE + 5, VALID = 0x55;
export const two = (i) => String(i).padStart(2, '0');

/** count: programs; combis: the Wave 2.3 and the EVU; restart: ms until it listens again after a dump (8 sounds to load on the 2.3). */
export const MODELS = {
  w22: { key: 'w22', id: 'ppg-wave22', name: 'Wave 2.2', count: 100, combis: false, restart: 3500 },
  w23: { key: 'w23', id: 'ppg-wave23', name: 'Wave 2.3', count: 87, combis: true, restart: 9000 },
  evu: { key: 'evu', id: 'ppg-evu', name: 'EVU', count: 87, combis: true, restart: 9000 },
};

// ------------------------------------------------------------------ a program: 408 bits, the lowest first
const bitsAt = (d, at, n) => { let v = 0; for (let k = 0; k < n; k++) v |= ((d[(at + k) >> 3] >> ((at + k) & 7)) & 1) << k; return v; };
const putBits = (d, at, n, v) => { for (let k = 0; k < n; k++) { const o = (at + k) >> 3, m = 1 << ((at + k) & 7); d[o] = (v >> k) & 1 ? d[o] | m : d[o] & ~m; } };
const bits = (at, n) => ({ offset: at >> 3, size: ((at + n - 1) >> 3) - (at >> 3) + 1, get: (d) => bitsAt(d, at, n), set: (d, v) => putBits(d, at, n, v) });

export const WAVETABLES = ['harmonics 1-8, like a resonant filter', 'as 00, with higher harmonics', 'bells, vibraphone', 'sine to square: clarinet, flute', 'very high harmonics: echoes, bells', 'very high harmonics', 'sine to sawtooth: woodwinds',
  'filter without resonance: woodwinds', 'filter without resonance: strings, basses', 'middle harmonics: voices, ring modulation', 'like 09', 'low formants', 'high formants', 'strings', 'organ registers', 'metal reeds: harmonium, accordion', 'wild, several peaks',
  'one harmonic after the other', 'formants at both ends', 'strong high harmonics', 'high and low in turn: sample and hold', 'high formants from a sine', 'echoes', 'strong high harmonics', 'rising high harmonics, organ', 'bright to sine, with echoes',
  'sawtooth with high formants: brass', 'moving harmonics: choir', 'phasing sawtooth: strings', 'pulse width', 'only the upper waves; the lower ones stay', 'piano and saxophone recordings'];
export const KEYBOARD = ['8 voices', '4 voices, A and B on each key', '2 voices, A and B on each key', '1 voice, all oscillators on one key', 'split: 4 voices each', 'split: right mono (4), left 4 voices', 'split: right mono (2), left 6 voices',
  'split: right 6 voices, left mono (2)', 'split: both mono', 'PRK keyboard plays A, this one B'];
const DETUNE = opts('0 none', '1 slight', '2 small beat', '3 medium beat', '4 strongest beat', '5 +1 fifth', '6 +1 octave', '7 +2 octaves');
const SUB = opts('0 follows the oscillator', '1 only WAVES-SUB', '2 envelope 3', '3 off'), BENDER = opts('0 off', '1 pitch', '2 filter', '3 waves', '4 sub oscillator pitch', '5 pitch and filter', '6 pitch and waves', '7 filter and waves');
const INTERVAL = opts('0 major second', '1 major third', '2 fifth', '3 octave'), SHAPES = opts('0 Triangle', '1 Sawtooth, rising', '2 Sawtooth, falling', '3 Square');
export const G = { main: 'Program', waves: 'Waves', filter: 'Filter', amp: 'Loudness', env1: 'Envelope 1', env2: 'Envelope 2', env3: 'Envelope 3', lfo: 'LFO', tuning: 'Tuning', semi: 'Pitch per voice', bend: 'Bender', touch: 'Touch' };

// the packed order of a group: [key, bits, factor of the knob's value (the unit works with 0-127 and shows half), name, group, extra]
const K = (key, n, factor, name, group, help) => ({ key, n, factor, name, group, help });
const S = (key, n, name, group, code, extra) => ({ key, n, name, group, code, extra });
const flag = (key, name, group, code, help) => S(key, 1, name, group, code, { options: opts('Off', 'On'), control: 'switch', help });
const GAP = (n) => ({ n });
const PACKED = [
  K('rate', 5, 4, 'Rate', G.lfo), K('wavesOsc', 6, 2, 'Waves Osc', G.waves, 'The place in the wavetable. 60 triangle, 61 pulse, 62 square, 63 sawtooth in every one.'), K('cutoff', 6, 2, 'Cutoff', G.filter),
  K('env1Vcf', 5, 4, 'Envelope 1 > VCF', G.filter, 'How far envelope 1 opens the filter.'), K('env1Waves', 5, 4, 'Envelope 1 > Waves', G.waves, 'How many waves envelope 1 goes through.'), K('emphasis', 4, 8, 'Emphasis', G.filter, 'Resonance.'),
  K('loudness', 5, 4, 'Envelope 2 > Loudness', G.amp, 'At 0 the group is silent.'),
  K('attack1', 4, 8, 'Attack', G.env1), K('attack2', 4, 8, 'Attack', G.env2, 'Above 52 the sound swells by itself after a short key press.'), K('decay1', 5, 4, 'Decay', G.env1), K('decay2', 5, 4, 'Decay', G.env2),
  K('sustain1', 6, 2, 'Sustain', G.env1), K('sustain2', 6, 2, 'Sustain', G.env2), K('release1', 5, 4, 'Release', G.env1), K('release2', 5, 4, 'Release', G.env2),
  K('delay', 4, 8, 'Delay', G.lfo, 'The time before it starts.'), K('attack3', 4, 8, 'Attack', G.env3),
  K('shape', 2, 32, 'Waveshape', G.lfo), K('decay3', 5, 4, 'Decay', G.env3), K('wheel', 5, 4, 'Modulation Wheel', G.lfo, 'The depth stored with the program.'),
  K('env3Att', 5, 4, 'Envelope 3 Att.', G.env3, 'For pitch: 32 is none, below it lowers, above it raises. For the waves of the sub oscillator: 0 is none.'), K('wavesSub', 6, 2, 'Waves Sub', G.waves, 'With SW 0 the distance to the wave of the oscillator, with SW 1 the wave itself.'),
  flag('vl', 'Velocity > Loudness', G.touch, 'VL'), flag('vf', 'Velocity > Filter', G.touch, 'VF'), flag('tf', 'Touch > Filter', G.touch, 'TF'), flag('mw', 'LFO > Waves', G.waves, 'MW'), flag('tw', 'Touch > Waves', G.touch, 'TW'),
  flag('uw', 'Upper Waves', G.waves, 'UW', 'Uses the upper set of waves, which is always loaded.'), GAP(1), flag('ms', 'LFO > Sub Pitch', G.tuning, 'MS'),
  flag('mo', 'LFO > Osc Pitch', G.tuning, 'MO'), flag('mf', 'LFO > Filter', G.filter, 'MF'), flag('ml', 'LFO > Loudness', G.amp, 'ML', 'The modulation wheel does not change it.'), GAP(1), flag('tl', 'Touch > Loudness', G.touch, 'TL'),
  flag('tm', 'Touch > LFO', G.touch, 'TM', 'Pressing the key brings the LFO in.'), flag('eo', 'Envelope 3 > Osc Pitch', G.tuning, 'EO'), flag('es', 'Envelope 3 > Sub Pitch', G.tuning, 'ES'),
  S('kf', 3, 'Keyboard > Filter', G.filter, 'KF', { max: 7, help: '0 none, 3 follows the pitch 1:1, 7 twice as far.' }), S('kl', 3, 'Keyboard > Loudness', G.amp, 'KL', { max: 7, help: '4 none. Lower: low keys are softer. Higher: high keys are softer.' }),
  S('kw', 3, 'Keyboard > Waves', G.waves, 'KW', { max: 7, help: '0 none, 4 spreads the waves evenly over the keyboard.' }), S('detune', 3, 'Detune', G.tuning, 'DETU', { options: DETUNE, help: 'The sub oscillator against the oscillator.' }),
  S('sw', 2, 'Sub Waves', G.waves, 'SW', { options: SUB, control: 'list', help: 'What moves the wave of the sub oscillator.' }), S('bd', 3, 'Bender To', G.bend, 'BD', { options: BENDER }), S('bi', 2, 'Bender Interval', G.bend, 'BI', { options: INTERVAL }),
  ...upTo(8).map((k) => S(`semi${k + 1}`, 6, `Voice ${k + 1}`, G.semi, `SEMIT ${k + 1}`, { max: 63, help: 'Semitones up. Voices 1, 3, 5, 7 belong to group A, the others to B; one group alone plays all 8.' })),
];
export const LAYER_AT = { a: 15, b: 211 }, LAYER_BITS = 190;
/** The number of a knob in PPG's message (its place among the unit's 24 knobs; 0 goes out as 1). */
const KNOB = { rate: 0, wavesOsc: 2, cutoff: 3, env1Vcf: 4, env1Waves: 5, emphasis: 6, loudness: 7, attack1: 8, attack2: 9, decay1: 10, decay2: 11, sustain1: 12, sustain2: 13, release1: 14, release2: 15, delay: 16, attack3: 17, shape: 18, decay3: 19, wheel: 20, env3Att: 21, wavesSub: 22 };
export const shown = (p, v) => String((v * p.factor) >> 1);

function layerParams(side) {
  const list = []; let at = LAYER_AT[side];
  for (const x of PACKED) {
    if (x.key) {
      const base = { key: `${side}_${x.key}`, name: x.key, side, group: x.group, section: side, label: x.name, min: 0, ...bits(at, x.n) };
      const help = [x.code ? `${x.code} on the unit.` : '', x.help ?? x.extra?.help ?? ''].filter(Boolean).join(' ');
      if (x.factor) list.push({ ...base, knob: KNOB[x.key], factor: x.factor, ...(x.key === 'shape' ? { options: SHAPES } : { max: (1 << x.n) - 1, format: (v) => String((v * x.factor) >> 1) }), help: help || undefined });
      else list.push({ ...base, ...x.extra, help });
    }
    at += x.n;
  }
  return list;
}
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** A key as the unit counts it: 0 is the lowest C of its keyboard, MIDI note 36. */
export const keyText = (k) => `${k} (${NOTE[k % 12]}${Math.floor(k / 12) + 2})`;
export const programParams = [
  { key: 'wavetable', group: G.main, label: 'Wavetable', min: 0, ...bits(0, 5), options: WAVETABLES.map((t, i) => [i, `${two(i)} ${t}`]), control: 'list', help: 'Both groups use the same one.' },
  { key: 'keyboard', group: G.main, label: 'Keyboard Mode', min: 0, ...bits(5, 4), options: KEYBOARD.map((t, i) => [i, `${i} ${t}`]), control: 'list', help: 'KEYB on the unit. In a split the right side plays group A, the left side B.' },
  { key: 'split', group: G.main, label: 'Split', min: 0, ...bits(9, 6), options: upTo(64).map((k) => [k, keyText(k)]), control: 'list', help: 'The first key of the right side.' },
  ...layerParams('a'), ...layerParams('b'),
];
export const byKey = new Map(programParams.map((p) => [p.key, p]));
export const setAll = (d, v) => { for (const [k, x] of Object.entries(v)) byKey.get(k).set(d, x); return d; };
export const setLayers = (d, v, sides = ['a', 'b']) => { for (const s of sides) setAll(d, Object.fromEntries(Object.entries(v).map(([k, x]) => [`${s}_${k}`, x]))); return d; };
/** Waves 60-63 of every wavetable. */
export const FIXED = { triangle: 60, pulse: 61, square: 62, saw: 63 };
/** Our own start sound: the sawtooth wave, open filter, plays while the key is down. */
export const initProgram = () => setLayers(setAll(new Uint8Array(ONE), { wavetable: 6, split: 24 }), { wavesOsc: FIXED.saw, cutoff: 63, loudness: 31, sustain2: 63, sustain1: 63, release2: 4, release1: 4, env3Att: 16, kl: 4, kf: 3, sw: 0, bd: 1, mo: 1, ms: 1, rate: 20, detune: 1 });

// ------------------------------------------------------------------ a combination (Wave 2.3, EVU): 32 bytes
const byte = (offset, get, set) => ({ offset, size: 1, get: (d) => get(d[offset]), set: (d, v) => { d[offset] = set(d[offset], v); } });
const plain = (o, m = 127) => byte(o, (x) => x & m, (_x, v) => v), part = (o, s, n) => byte(o, (x) => (x >> s) & ((1 << n) - 1), (x, v) => (x & ~(((1 << n) - 1) << s) & 255) | (v << s));
const SPLITS = { a: 9, b: 17 };
const splitAt = (o) => byte(o, (x) => Math.max(0, (x & 127) - 7), (_x, v) => (v ? v + 7 : 0));
const DET = opts('0 as in the programs', '1 sub oscillators off', '2 sub oscillators off', '3 sub oscillators off');
export const CG = { main: 'Combination', programs: 'Programs', a: 'Group A', b: 'Group B' };
export const combiParams = [
  { key: 'seq', group: CG.main, label: 'Sequence', min: 0, max: 99, ...plain(0), help: 'SEQ on the unit, selected with the combination.' },
  { key: 'kbm', group: CG.main, label: 'Keyboard Mode', min: 0, ...plain(0x18, 15), options: KEYBOARD.map((t, i) => [i, `${i} ${t}`]), control: 'list', help: 'KBM on the unit.' },
  ...upTo(8).map((k) => ({ key: `prog${k}`, group: CG.programs, label: `BK ${k}`, min: 0, ...plain(1 + k), options: upTo(87).map((i) => [i, two(i)]), control: 'list', help: 'A program of the unit, 00-86.' })),
  ...['a', 'b'].flatMap((s, n) => [
    { key: `${s}_bank`, group: CG[s], label: 'First BK', min: 0, max: 7, ...part(0x19, n ? 0 : 3, 3), help: 'GR = BK on the unit: the program this group plays. With split keys each further part of the keyboard plays the next one.' },
    { key: `${s}_det`, group: CG[s], label: 'DET', min: 0, ...part(0x1a, n ? 0 : 2, 2), options: DET },
    ...upTo(7).map((k) => ({ key: `${s}_split${k}`, group: CG[s], label: `Split ${k + 1}`, min: 0, ...splitAt(SPLITS[s] + k), options: [[0, 'Off'], ...upTo(60).map((i) => [i + 1, keyText(i + 1)])], control: 'list', help: 'SPL# and KEY on the unit: the first key of the next part. Rising; the first one that is off ends the list.' })),
  ]),
];
/** As the unit itself would leave it: splits rise, "split in use" is told, the mark of a stored combination is there. */
export function tidyCombi(d) {
  const o = Uint8Array.from(d); let used = 0;
  for (const p of combiParams) { const top = p.options ? p.options.at(-1)[0] : p.max; if (p.get(o) > top) p.set(o, top); }
  for (const s of ['a', 'b']) {
    const at = SPLITS[s]; let last = 0;
    for (let k = 0; k < 7; k++) { const v = o[at + k]; if (!v) { o.fill(0, at + k, at + 7); break; } last = Math.max(last, v); o[at + k] = last; }
    if (o[at]) used |= s === 'a' ? 1 : 2;
  }
  o[0x1b] = (o[0x1b] & 0xfc) | used; o[0x1f] = VALID;
  return o;
}
export const initCombi = () => { const d = new Uint8Array(COMBI); d.set([99, 0, 1, 2, 3, 4, 5, 6, 7]); return tidyCombi(d); };

// ------------------------------------------------------------------ the memory of a dump
export const programAt = (m, i) => m.slice(i * ONE, i * ONE + ONE), combiAt = (m, i) => m.slice(COMBI_AT + i * COMBI, COMBI_AT + (i + 1) * COMBI);
const put = (m, at, d) => { const o = Uint8Array.from(m); o.set(d, at); return o; };
export const withProgram = (m, i, d) => put(m, i * ONE, d), withCombi = (m, i, d) => put(m, COMBI_AT + i * COMBI, tidyCombi(d)), usedCombi = (m, i) => m[COMBI_AT + i * COMBI + 31] === VALID;
export function initMemory(L) { const m = new Uint8Array(SIZE); for (let i = 0; i < L.count; i++) m.set(initProgram(), i * ONE); if (L.combis) for (let i = 0; i < COMBIS; i++) m.set(initCombi(), COMBI_AT + i * COMBI); return m; }

export const REQUEST = [0xf0, 0x29, 0x01, 0x0c, 0xf7];
export function dump(m) { const o = new Uint8Array(DUMP_LENGTH); o.set([0xf0, 0x29, 0x01, 0x0d]); for (let k = 0; k < SIZE; k++) { o[4 + 2 * k] = m[k] >> 4; o[5 + 2 * k] = m[k] & 15; } o[DUMP_LENGTH - 1] = 0xf7; return o; }
/** 'dump', 'part' (damaged or cut off), 'request', 'knob', 'clear', 'ram' (all of its RAM, or the question for it), null. */
export function kindOf(b) {
  if (b?.[0] !== 0xf0 || b[1] !== 0x29) return null;
  if ((b[2] & 0xf0) === 0x20 && b[3] === 3 && b.length === 7) return 'knob';
  if (b[2] !== 1) return null;
  return { 0x0c: 'request', 0x0e: 'clear', 0x0a: 'ram', 0x0b: 'ram' }[b[3]] ?? (b[3] !== 0x0d ? null : b.length === DUMP_LENGTH && b[DUMP_LENGTH - 1] === 0xf7 && !b.slice(4, -1).some((v) => v > 15) ? 'dump' : 'part');
}
export function memoryOf(b) { if (kindOf(b) !== 'dump') return null; const m = new Uint8Array(SIZE); for (let k = 0; k < SIZE; k++) m[k] = (b[4 + 2 * k] << 4) | b[5 + 2 * k]; return m; }
/** PPG's own message: one knob, value 0-127. */
export const knobMsg = (channel, knob, value) => [0xf0, 0x29, 0x20 | (channel & 15), 0x03, knob || 1, value & 127, 0xf7];
export const BANK_KNOB = 30;
/** Programs 1-99 by program change: the unit adds 1 to the number, so 00 cannot be selected. */
export const select = (channel, i) => (i > 0 ? [[0xc0 | (channel & 15), i - 1]] : []);
