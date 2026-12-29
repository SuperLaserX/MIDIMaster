// The backup files of a Roland P-6: the settings of a sample pad (P6_A-1.PRM, beside its WAV file) and a pattern (P6_PTN1-01.PRM). Both are text and have
// no MIDI message. The names and the order of the lines are those of the unit's own files, the ranges those of Roland's manual. A line whose meaning no document
// gives stays in the file as it was read. docs/devices/roland-p6.md, "Backup files".
import { table, fileObject, filesOf, linesOf, line, put, get, limit, upTo, list, onOff, signed, lane, switchLane, windowField, nowOf } from './roland-air-control.js';

const UNIT = 'P-6', PADS = [...'ABCDEFGH'].flatMap((b) => upTo(6).map((i) => `${b}-${i + 1}`)), PARTS = [...PADS, 'GRANULAR'];
const number = { control: 'number' }, tiny = { ...number, min: -32768, hidden: true, generator: false }, long = { ...number, size: 4 }, FRAMES = 0x7ffffff;
const pan = (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), centre = (n) => ({ min: -n, format: signed }), LIFE = '0 to 255 is 0 to 10 seconds.';
/** A line of the file that is kept as it is. */
const kept = (key, first = 0) => [key, key, 'Kept as read', 32767, first, 'Kept as it is in the file.', tiny];
const FILTERS = list('OFF', 'LPF', 'BPF', 'HPF', 'PKG'), ENVS = list('ADSR', 'ADR', 'Cyclic'), PANS = list('OFF', 'Alternate', 'Swing', 'Random'), BUSES = list('BUS A', 'BUS B', 'BUS EFFECT');
const envelope = (k, t, group, name, end = 255) => [
  [`${k}_MODE`, `${name} Mode`, group, ENVS, 0, 'ADSR, ADR (it does not wait for the release of the key) or Cyclic (attack and decay again and again).'],
  [`${k}_ATTACK`, 'Attack', group, 255, 0, LIFE], [`${k}_DECAY`, 'Decay', group, 255, t, LIFE], [`${k}_SUSTAIN`, 'Sustain', group, 255, end, 'The level while the key is held.'], [`${k}_RELEASE`, 'Release', group, 255, 10, LIFE],
  [`${k}_TIME_KEYF`, 'Time Key Follow', group, 255, 0, 'Higher keys have shorter times.'],
];
const filter = (k, depth, group) => [
  [`${k}TVF_TYPE`, 'Filter Type', group, FILTERS, 0, 'The kind of filter.'], [`${k}TVF_CUTOFF`, 'Cutoff', group, 255, 255, 'The cutoff frequency.'], [`${k}TVF_RESO`, 'RESO', group, 255, 0, 'The peak at the cutoff frequency.'],
  [`${k}TVF_KEYF`, 'Key Follow', group, 255, 0, 'Higher keys are brighter.'], [`${k}TVF_VELO_SENS`, 'Velocity Sens', group, 255, 0, 'Harder notes are brighter. Set Cutoff lower with it.'], [`${k}${depth}`, 'Env Depth', group, 255, 0, 'How far the envelope moves the filter.'],
];
const mixer = (k, group, each) => [
  [`${k}LEVEL`, 'Level', group, 127, 100, '100 is 0 dB, 127 is +12 dB.'], [`${k}PAN_MODE`, 'Auto Pan', group, PANS, 0, `Another place between left and right for each ${each}.`], [`${k}PAN`, 'Pan', group, 127, 64, 'It works with Auto Pan off.', { format: pan }],
  [`${k}OUTPUT_SEL`, 'Output Bus', group, BUSES, 0, 'Where the sound goes.'], [`${k}SEND_DELAY`, 'Send Delay', group, 255, 0, 'How much goes to the delay.'], [`${k}SEND_REVERB`, 'Send Reverb', group, 255, 0, 'How much goes to the reverb.'],
];
const pitch = (k, group) => [
  [`${k[0]}`, 'Coarse Tune', group, 24, 0, 'Semitones.', centre(24)], [`${k[1]}`, 'Fine Tune', group, 100, 0, 'Cents.', centre(100)], [`${k[2]}`, 'Detune', group, 100, 0, 'Another pitch for each note or grain.'],
];
const lofi = (k, group) => [[`${k}_SW`, 'Lo-Fi', group, onOff, 0, 'A lower quality of the sample.'], [k, 'Intensity', group, 255, 70, 'How much the quality falls.']];

// ------------------------------------------------------------------ a pad
const G = { play: 'Playback', pitch: 'Pitch', lofi: 'Lo-Fi', penv: 'P.Env', tenv: 'T.Env', filter: 'FILTER', mix: 'MIXER', kept: 'Kept as read' };
const PAD_ROWS = [
  ['PHRASE', 'Pad', G.play, list(...PADS), 0, 'The pad the file belongs to.', { control: 'list', generator: false }], ['GATE', 'Gate', G.play, onOff, 0, 'ON: the sample plays while you hold the pad. OFF: to its end.'],
  ['LOOP', 'LOOP value', G.play, onOff, 0, 'The unit has Forward, Reverse and Alternate on its LOOP button. No document says how this value and the next one make them.'], ['REVERSE', 'REVERSE value', G.play, onOff, 0, 'See LOOP value.'],
  ['START_POS', 'Start Position', G.play, FRAMES, 0, 'Where the sample starts, in samples. The unit shows seconds.', long], ['SIZE', 'Size', G.play, FRAMES, 44100, 'How much of it plays, in samples. Not more than the WAV file has.', long], ['LOOP_SIZE', 'Loop Size', G.play, FRAMES, 44100, 'How much of it repeats, in samples.', long],
  ...pitch(['C.TUNE', 'F.TUNE', 'DETUNE'], G.pitch), ...lofi('LO-FI', G.lofi), kept('ENV_MODE', 4),
  ...envelope('PENV', 20, G.penv, 'P.Env').flatMap((r) => (r[0] === 'PENV_TIME_KEYF' ? [r, ['PENV_VELO_SENS', 'Velocity Sens', G.penv, 255, 0, 'Harder notes move the pitch more.']] : [r])),
  ['PENV_DEPTH', 'Env Depth', G.penv, 100, 0, 'How far the envelope moves the pitch.', centre(100)], ...envelope('TENV', 0, G.tenv, 'T.Env'), ...filter('', 'TVF_ENV_DEPTH', G.filter),
  ['TVA_SW', 'Amp Switch', G.tenv, onOff, 1, 'ON: the envelope moves the volume.'], ...mixer('', G.mix, 'note'),
  kept('TM_STR_MODE'), kept('TM_STR_WINDOW', 30), kept('TM_STR_SPEED', 100),
  ['MONO_POLY', 'Poly', G.play, onOff, 0, 'ON: notes of the pad can sound together.'], ['CHOP', 'Chop', G.play, { options: upTo(64).map((i) => [i + 1, i ? String(i + 1) : 'OFF']) }, 1, 'Divides the sample into parts, one for each key from C4 up.', { min: 1, control: 'list' }],
  ['MUTE_GROUP', 'Mute Group', G.play, { options: upTo(129).map((i) => [i, i ? String(i) : 'OFF']) }, 0, 'Samples of one group do not sound together.', { control: 'list' }], ...upTo(16).map((i) => kept(`PRM${i + 1}`)),
];
const PAD = table(PAD_ROWS);
/** The value lines of a file, in their order. */
const values = (t, d, rows) => rows.map(([k]) => line(k, get(t, d, k))).join('');
const readPad = (text) => { const d = PAD.init(); for (const [k, v] of linesOf(text)) put(PAD, d, k, v); return d; };
const env = (k) => ({ envelope: { keys: { attack: `${k}_ATTACK`, decay: `${k}_DECAY`, sustain: `${k}_SUSTAIN`, release: `${k}_RELEASE` } } });

// ------------------------------------------------------------------ a pattern
const P = { play: 'Pattern', parts: 'Pads', sample: 'Granular sample', grain: 'Grains', env: 'Granular T.Env', filter: 'Granular FILTER', mix: 'Granular MIXER', delay: 'DELAY', reverb: 'REVERB', steps: 'Steps', kept: 'Kept as read' };
const STEPS = 64, VIEW = 16, SMPL = upTo(8).map((v) => v + 1), GRNL = upTo(4).map((v) => v + 1), MOTION = [...upTo(8).map((v) => `M${v + 1}`), 'PB'];
const SCALES = ['1/8', '1/16', '1/32', '1/8 triplet', '1/16 triplet', '1/32 triplet'], SYNC = ['1/128', '1/64 triplet', '1/128 dotted', '1/64', '1/32 triplet', '1/64 dotted', '1/32', '1/16 triplet', '1/32 dotted', '1/16', '1/8 triplet', '1/16 dotted', '1/8', '1/4 triplet', '1/8 dotted', '1/4'];
/** 0-10 is 0 to 100 percent; then the choices in the order of the unit's display: 1st, n1, 1_2, 2_2, 1_3 ... 8_8. */
const PROB = [...upTo(11).map((v) => `${v * 10}%`), '1st', 'n1', ...upTo(7).flatMap((n) => upTo(n + 2).map((i) => `${i + 1}_${n + 2}`))];
const cut = (key, label, group, max, first, help) => [key, label, group, max, first, help, number];
const HEAD = [
  ['LENG', 'Last step', P.play, STEPS, 16, 'The step after which the pattern starts again.', { min: 1, control: 'number' }], ['SCALE', 'Pattern Scale', P.play, list(...SCALES), 1, 'The note value of one step.'], ['TRANSPOSE', 'Transpose', P.play, 60, 0, 'Semitones, for the whole pattern.', centre(60)],
  ['LEVEL', 'Volume', P.play, 200, 100, 'The volume of the pattern.'], ['TEMPO', 'TEMPO', P.play, 30000, 12000, 'Beats in a minute.', { min: 4000, format: (v) => (v / 100).toFixed(2), parse: (t) => { const v = Math.round(100 * parseFloat(t)); return Number.isFinite(v) ? v : null; } }], ['SHUFFLE', 'Shuffle', P.play, 100, 0, 'Moves every second step. 0 is even.', centre(100)],
  'PART_MUTE', 'RESERVED_PTN1', 'PART_QUANTIZE', kept('RESERVED_PTN2'), kept('RESERVED_PTN3'), ...upTo(8).flatMap((i) => [kept(`MOTION_PRM${i + 1}_PART`, -1), kept(`MOTION_PRM${i + 1}_PRM`, -1)]),
  ['GRANU_PHRASE', 'Sample', P.sample, list(...PADS), 0, 'The sample of the pad the grains come from.', { control: 'list' }], ['GRANU_HEAD_POS', 'Head Position', P.sample, FRAMES, 0, 'Where in the sample the grains start, in samples.', long],
  ['GRANU_HEAD_SPEED', 'Head Speed', P.sample, 400, 100, 'How fast the place moves on. Below 0 it moves back.', { min: -400, format: (v) => (v / 100).toFixed(2), parse: (t) => { const v = Math.round(100 * parseFloat(t)); return Number.isFinite(v) ? v : null; } }],
  ['GRANU_SIZE', 'Grain Size', P.grain, FRAMES, 4410, 'How long a grain is, in samples.', long], ['GRANU_GRAINS', 'Grains', P.grain, 255, 128, 'How many grains sound at a time. 0.5 to 8 on the unit.'], ['GRANU_SPREAD', 'Spread', P.grain, 100, 0, 'Another place in the sample for each grain.'],
  ['GRANU_START_MODE', 'Start Mode', P.sample, list('Cold', 'Hot'), 0, 'Cold: the grains start one after the other. Hot: all at once.'], ['GRANU_REVERSE_PROB', 'Reverse Probability', P.grain, 100, 0, 'How many grains play backwards.'], ['GRANU_TIME_KEYF', 'Grain Key Follow', P.grain, 255, 0, 'High: the grain size is the same for all keys. 0: the playback time is.'],
  ...pitch(['GRANU_COARSE_TUNE', 'GRANU_FINE_TUNE', 'GRANU_DETUNE'], P.sample), ...lofi('GRANU_LOFI', P.sample), kept('GRANU_RESERVED'),
  ['GRANU_GENV_SHAPE', 'Grain Shape', P.grain, 100, 50, '0 is OFF. Below 50 the grains fade out, above it they fade in.'], ...envelope('GRANU_TENV', 0, P.env, 'T.Env'), ...filter('GRANU_', 'TVF_DEPTH', P.filter),
  ['GRANU_TVA_SW', 'Amp Switch', P.env, onOff, 1, 'ON: the envelope moves the volume.'], ...mixer('GRANU_', P.mix, 'grain'), ['GRANU_RAND_TIMING', 'Timing Jitter', P.grain, 100, 0, 'Another time for each grain.'], ['GRANU_RAND_LEVEL', 'Level Jitter', P.mix, 100, 0, 'Another volume for each grain.'],
  kept('GRANU_ALIGN_PHASE'), kept('GRANU_ARP_SCALE'), kept('GRANU_ARP_TYPE'), kept('ASSIGN_MODE', 2), ...upTo(12).map((i) => kept(`RESERVED_${i + 1}`)), kept('TEMPO_SYNC', 1), ...[13, 14, 15].map((i) => kept(`RESERVED_${i}`)),
  ['DELAY_SW', 'DELAY_SW value', P.delay, onOff, 1, 'A switch of the delay. No document says which one.'], ['DELAY_LEVEL', 'Delay Level', P.delay, 255, 128, 'The volume of the delay.'], ['DELAY_TIME', 'Delay Time', P.delay, 740, 250, 'In ms, with Delay Sync off.', { min: 1, format: (v) => `${v} ms` }],
  ['DELAY_TEMPO', 'Delay Time, sync', P.delay, list(...SYNC), 12, 'As a note value, with Delay Sync on.', { control: 'list' }], ['DELAY_FEEDBACK', 'Feedback', P.delay, 255, 80, 'How often it repeats.'],
  cut('DELAY_LOW_CUT', 'Low Cut', P.delay, 17, 0, 'FLAT to 800 Hz on the unit, in steps from 0.'), cut('DELAY_HIGH_CUT', 'High Cut', P.delay, 14, 14, '630 Hz to FLAT on the unit, in steps from 0.'), ['DELAY_FDBK_MODE', 'Feedback Mode', P.delay, list('Normal', 'Cross L to R', 'Cross R to L'), 0, 'Where the repeats go.'],
  cut('REVERB_TYPE', 'Type number', P.reverb, 15, 2, 'The unit has Ambience, Room, Hall1, Hall2, Plate and Modulate. No document gives their numbers.'), ['REVERB_TIME', 'Reverb Time', P.reverb, 255, 100, 'How long it lasts.'], ['REVERB_LEVEL', 'Reverb Level', P.reverb, 255, 128, 'The volume of the reverb.'],
  ['REVERB_PRE_DELAY', 'Pre Delay', P.reverb, 100, 10, 'The time before it starts.', { format: (v) => `${v} ms` }], cut('REVERB_LOW_CUT', 'Low Cut', P.reverb, 17, 0, 'FLAT to 800 Hz on the unit, in steps from 0.'), cut('REVERB_HIGH_CUT', 'High Cut', P.reverb, 14, 14, '630 Hz to FLAT on the unit, in steps from 0.'),
  ['REVERB_DENSITY', 'Density', P.reverb, 10, 10, 'How dense it is.'], ['DELAY_TO_REVERB', 'Delay to Reverb', P.delay, 255, 0, 'How much of the delay goes to the reverb.'],
  kept('EFX_SW'), kept('EFX_SEL', 3), kept('MFX_TYPE'), ...upTo(6).map((i) => kept(`EFX_CTRL${i + 1}`)), ...upTo(3).map((i) => kept(`EFX_PRM${i + 1}`)), ...upTo(16).map((i) => kept(`PRM${i + 1}`)),
];
const EACH = { PART_MUTE: ['Mute', 'ON: the pad is silent in this pattern.'], PART_QUANTIZE: ['Play Quantize', 'ON: the notes of the pad play on the steps.'], RESERVED_PTN1: null };
const each = (key) => PARTS.map((name, i) => (EACH[key] ? [`${key}${i + 1}`, `${EACH[key][0]} ${name}`, P.parts, onOff, 0, EACH[key][1]] : kept(`${key}${i + 1}`)));
const NOTE = [['NOTE', 'Note', 127, -1, 'The note. 60 is C4 and plays the sample as it is. -1: no note.', { min: -1 }], ['VELO', 'Velocity', 127, 100, 'How hard the note plays.'], ['LENG', 'Gate', 255, 80, 'How long the note is. 100 is the whole step, 150 the most the unit sets.'],
  ['SUB', 'Sub step number', 127, 0, 'The parts of the step that play. The unit shows them as signs; no document gives their numbers.'], ['PROB', 'Probability', 47, 10, 'How often the note plays. 1st: only the first time. n1: all but the first time. 2_4: the second time of four.'], ['MT', 'Micro timing', 99, 0, 'Earlier or later, in percent of a step.', { min: -50 }]];
const voice = (n, tag, word, v) => NOTE.map(([k, label, max, first, help, more]) => [`${tag}${v}${k}${n}`, `Step ${n} ${word} ${v} ${label}`, P.steps, max, first, help, more]);
const stepRows = (n) => [
  ...SMPL.flatMap((v) => [[`s${v}PART${n}`, `Step ${n} Note ${v} Pad`, P.steps, 47, -1, 'The pad that plays. "-": none.', { min: -1 }], ...voice(n, 's', 'Note', v)]), ...GRNL.flatMap((v) => voice(n, 'g', 'Granular', v)),
  ...[1, 2, 3, 4].map((i) => kept(`RESERVED_STEP${i}_${n}`)),
];
const ROWS = HEAD.flatMap((r) => (typeof r === 'string' ? each(r) : [r])), T = table([windowField(P.steps, 'Step', STEPS, VIEW), ...ROWS, ...upTo(STEPS).flatMap((i) => stepRows(i + 1))]);
// The motion: 8 lines for each step ("STEP_MOTION 1" and "1" to "8"), 9 numbers each, of controls no document names. They stand after the values, two bytes each.
const LINES = upTo(8 * STEPS).map((i) => `${(i >> 3) + 1}${(i & 7) + 1}`), NONE = MOTION.map((m) => (m === 'PB' ? -32768 : -1)), SIZE = T.size + 2 * LINES.length * MOTION.length;
const motionAt = (i, m) => T.size + 2 * (i * MOTION.length + m), motionOf = (d, i, m) => ((d[motionAt(i, m)] << 8 | d[motionAt(i, m) + 1]) << 16) >> 16;
const setMotion = (d, i, m, v) => { d[motionAt(i, m)] = v >> 8 & 255; d[motionAt(i, m) + 1] = v & 255; };
const initPattern = () => { const d = new Uint8Array(SIZE); d.set(T.init()); LINES.forEach((_l, i) => NONE.forEach((v, m) => setMotion(d, i, m, v))); return d; };
const parts = (s) => [...s.matchAll(/([A-Z0-9_]+)=(-?\d+)/g)].map((m) => [m[1], m[2]]);
const KEY = { PART: 1, NOTE: 1, VELO: 1, LENG: 1, SUB: 1, PROB: 1, MT: 1 };
/** The field of one value in a step line; null: no such value. */
function stepKey(name, n, k) {
  const m = /^([A-Z]+)(\d+)$/.exec(k);
  if (/^RESERVED_STEP/.test(k)) return `${k}_${n}`;
  return m && KEY[m[1]] ? `${name === 'STEP_NOTE_GRNL' ? 'g' : 's'}${m[2]}${m[1]}${n}` : null;
}
function readPattern(text) {
  const d = initPattern();
  for (const [name, value] of linesOf(text)) {
    const [, kind, n] = /^(STEP_[A-Z_]+) (\d+)$/.exec(name) ?? [];
    if (kind === 'STEP_MOTION') { const i = LINES.indexOf(n); if (i >= 0) for (const [k, v] of parts(value)) { const m = MOTION.indexOf(k); if (m >= 0) setMotion(d, i, m, limit(Number(v), -32768, 32767)); } } else if (n) for (const [k, v] of parts(value)) put(T, d, stepKey(kind, n, k), v); else if (name in EACH) for (const [k, v] of parts(value)) put(T, d, `${name}${Number(k) + 1}`, v); else put(T, d, name, value);
  }
  return d;
}
function writePattern(d) {
  const g = (k) => get(T, d, k), step = (tag, keys, v, n) => keys.map((k) => `${k}${v}=${g(`${tag}${v}${k}${n}`)}`).join(' '), N = Object.keys(KEY), gap = ' '.repeat(7), all = upTo(STEPS).map((i) => i + 1);
  const notes = (tag, voices, keys, spare) => (n) => `${voices.map((v) => step(tag, keys, v, n)).join(gap)} ${spare.map((i) => `RESERVED_STEP${i}=${g(`RESERVED_STEP${i}_${n}`)}`).join(' ')}`;
  return HEAD.map((r) => (typeof r === 'string' ? line(r, PARTS.map((_x, i) => `${i}=${g(`${r}${i + 1}`)} `).join('')) : line(r[0], g(r[0])))).join('')
    + all.map((n) => line(`STEP_NOTE_SMPL ${n}`, notes('s', SMPL, N, [1, 2])(n))).join('') + all.map((n) => line(`STEP_NOTE_GRNL ${n}`, notes('g', GRNL, N.slice(1), [3, 4])(n))).join('')
    + LINES.map((l, i) => line(`STEP_MOTION ${l}`, MOTION.map((name, m) => `${name}=${motionOf(d, i, m)}`).join(' '))).join('');
}
const padGrid = () => ({ length: PARTS.length, stepLabel: (i) => PARTS[i], column: 'pad', lanes: Object.entries(EACH).filter(([, x]) => x).map(([key, [label]]) => lane(T, key, label, 0, PARTS.length, switchLane)) });
const LANES = { NOTE: { input: 'note' }, VELO: { height: 40 }, LENG: { height: 40 }, SUB: { height: 26 }, PROB: { height: 40, names: PROB }, MT: { height: 40, zero: 0 } };
const stepGrid = ({ data }) => {
  const now = nowOf(data), first = VIEW * get(T, now(), 'view'), no = (k) => (i) => get(T, now(), `${k}${first + i + 1}`) < 0;
  const lanes = (tag, v, blank) => NOTE.map(([k, label]) => lane(T, `${tag}${v}${k}`, label, first, VIEW, { ...LANES[k], group: `${tag}${v}`, ...(k === 'NOTE' ? {} : { blank }) }));
  return {
    length: VIEW, stepLabel: (i) => String(first + i + 1), end: () => limit(get(T, now(), 'LENG') - first, 0, VIEW),
    groups: [...SMPL.map((v) => ({ key: `s${v}`, label: `Note ${v}`, folded: v > 1 })), ...GRNL.map((v) => ({ key: `g${v}`, label: `Granular ${v}`, folded: v > 1 }))],
    lanes: [...SMPL.flatMap((v) => [lane(T, `s${v}PART`, 'Pad', first, VIEW, { group: `s${v}`, height: 40, names: ['-', ...PADS] }), ...lanes('s', v, no(`s${v}NOTE`))]), ...GRNL.flatMap((v) => lanes('g', v, no(`g${v}NOTE`)))],
  };
};

// ------------------------------------------------------------------ the pages
const PADS_KEY = 'padfile', PATTERN_KEY = 'patternfile', PAGE = { [PADS_KEY]: 'Pad file', [PATTERN_KEY]: 'Pattern file' };
export const KINDS = {
  [PADS_KEY]: { what: 'pad', is: (t) => /^\s*PHRASE\s*=/m.test(t) && /^\s*TVF_ENV_DEPTH\s*=/m.test(t), read: readPad, write: (d) => values(PAD, d, PAD_ROWS), numbers: [], file: () => 'P6_PAD.PRM' },
  [PATTERN_KEY]: { what: 'pattern', is: (t) => /^\s*LENG\s*=/m.test(t) && /^\s*STEP_NOTE_SMPL 1\s*=/m.test(t), read: readPattern, write: writePattern, numbers: [['Bank', 1, 4], ['Number', 1, 16]], file: (b, n) => `P6_PTN${b}-${String(n).padStart(2, '0')}.PRM` },
};
/** The file of a pad has the name of the pad in it. */
const padButtons = (o) => ({ ...o, actions: [o.actions[0], { label: 'Save .PRM', title: 'A file the unit can take, with the name of the pad', run: async (api) => (api.download ?? (await import('../../core/ui/dom.js')).downloadBlob)(KINDS[PADS_KEY].write(api.data), `P6_${PADS[get(PAD, api.data, 'PHRASE')]}.PRM`) }] });
export const filePages = [
  padButtons(fileObject(UNIT, KINDS[PADS_KEY], {
    key: PADS_KEY, page: PAGE[PADS_KEY], icon: '▤', label: 'Pad file', size: PAD.size, params: PAD.params, init: () => PAD.init(), layout: [G.play, G.pitch, G.lofi, G.penv, G.tenv, G.filter, G.mix].map((group) => ({ group })),
    groupInfo: { [G.penv]: env('PENV'), [G.tenv]: env('TENV') }, note: 'The settings of one sample pad, as a file only. The unit writes it beside the WAV file when it exports a pad.',
  })),
  fileObject(UNIT, KINDS[PATTERN_KEY], {
    key: PATTERN_KEY, page: PAGE[PATTERN_KEY], icon: '▦', label: 'Pattern file', size: SIZE, params: T.params, init: initPattern,
    layout: [P.play, P.sample, P.grain, P.env, P.filter, P.mix, P.delay, P.reverb].map((group) => ({ group })).concat([{ group: P.parts, wide: true }, { group: P.steps, wide: true }]),
    groupInfo: { [P.env]: env('GRANU_TENV'), [P.parts]: { pattern: padGrid, note: 'What each pad does in this pattern.' }, [P.steps]: { pattern: stepGrid, note: 'A step plays up to 8 notes of pads and 4 of the granular sound. Set a note first, then its pad.' } },
    note: 'A pattern with its granular sound, delay and reverb, as a backup file only. Take it from the folder BACKUP of the unit and put the changed file into RESTORE.',
  }),
];
export const files = filesOf(UNIT, KINDS, (k) => PAGE[k]);
export const _test = { PAD, T, PROB, KINDS };
