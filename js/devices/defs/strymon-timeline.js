// Strymon TimeLine, a delay pedal: 200 presets, 12 delay machines, a looper. Messages and bytes: strymon-common.js, docs/devices/strymon.md.
import { makeStrymon, pick, bars, orBars, middle, blend, seconds, onOff, SAMPLE_RATES, BIT_DEPTHS, LOFI_FILTERS, BOOST } from './strymon-common.js';

const HIGH = ['high_pass', 'High pass', 47, pick('Off', ...[20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 230, 260, 300, 350, 400, 500, 600, 700, 800, 900].map((n) => `${n} Hz`))], SMEAR = ['smear', 'Smear', 38, { ...orBars(), help: 'Softens the start of the repeats' }];
const LFO_SPEEDS = ['1/32', '1/24', '1/18', '1/16', '1/12', '1/10', '1/9', '1/8', '1/7', '1/6', '1/5', '1/4', '1/3', '1/2', '2/3', '3/4', '1/1', '4/3', '3/2', '2/1', '5/2', '3/1', '7/2', '4/1', '5/1', '6/1', '7/1', '8/1', '9/1', '10/1', '12/1', '16/1', '18/1', '24/1', '32/1'], SPEED = { ...pick(...LFO_SPEEDS), start: 16, help: 'Turns of the LFO in one delay time' };
const INTERVALS = ['-Octave', '-Major 7th', '-Minor 7th', '-Major 6th', '-Minor 6th', '-Perfect 5th', '-Tritone', '-Perfect 4th', '-Major 3rd', '-Minor 3rd', '-Major 2nd', '-Minor 2nd', '-50 cents', '-25 cents', '+25 cents', '+50 cents', '+Minor 2nd', '+Major 2nd', '+Minor 3rd', '+Major 3rd', '+Perfect 4th', '+Tritone', '+Perfect 5th', '+Minor 6th', '+Major 6th', '+Minor 7th', '+Major 7th', '+Octave', '+Octave and 5th', '+2 octaves'];
const RISES = ['0.10', '0.15', '0.20', '0.25', '0.30', '0.40', '0.50', '0.60', '0.70', '0.80', '0.90', '1.00', '1.10', '1.20', '1.30', '1.40', '1.50', '1.60', '1.70', '1.80', '1.90', '2.00', '2.20', '2.40', '2.60', '2.80', '3.00', '4.00'], RELEASES = ['0.01', ...Array.from({ length: 20 }, (_, i) => ((i + 1) * 0.05).toFixed(2))];
const VINYL = { ...pick('Off', ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `With the repeats ${n}`), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Always ${n}`)), help: 'Noise and scratches of a record' };
const m = (key, name, ...rows) => ({ key, name, rows });
/** In the order of the numbers that a preset keeps. */
export const MACHINES = [
  m('reverse', 'Reverse', SMEAR, HIGH),
  m('ice', 'Ice', ['interval', 'Interval', 30, { ...pick(...INTERVALS), start: 27 }], ['slice', 'Slice', 46, { ...pick('Short', 'Medium', 'Long'), start: 1 }], ['blend', 'Blend', 25, { ...blend, start: 10, help: '0 %: plain delay. 100 %: slices only' }], SMEAR, HIGH),
  m('duck', 'Duck', ['sens', 'Sensitivity', 37, { ...bars(), start: 9 }], ['release', 'Release time', 55, { ...seconds(RELEASES), start: 6 }], ['feedback', 'Feedback ducking', 54, { ...pick('Normal', 'Gate'), help: 'Gate: few repeats while you play, all of them when you stop' }], HIGH),
  m('swell', 'Swell', ['rise', 'Rise time', 44, { ...seconds(RISES), start: 5 }], SMEAR, HIGH),
  m('trem', 'Trem', ['lfo', 'LFO wave', 29, { ...pick('Triangle', 'Square', 'Sine', 'Ramp', 'Saw'), start: 2 }], ['speed', 'LFO speed', 61, SPEED], ['depth', 'LFO depth', 57, { ...orBars(), start: 14 }], HIGH),
  m('filter', 'Filter', ['lfo', 'LFO wave', 28, { ...pick('+Triangle', '-Triangle', '-Square', '+Square', '+Sine', '-Sine', 'Ramp', 'Saw', 'Random', 'Down', 'Up'), help: '+ starts at the highest frequency, - at the lowest' }], ['speed', 'LFO speed', 42, SPEED], ['depth', 'LFO depth', 41, { ...orBars(), start: 10 }], ['q', 'Filter Q', 40, { ...pick('0.5', '0.7', '1.0', '1.2', '1.5', '2.0', '2.5', '3.0', '4.0', '5.0', '7.0', '10.0'), start: 5 }], ['place', 'Place', 43, { ...pick('Before the delay', 'After the delay'), start: 1 }], HIGH),
  m('lofi', 'Lo-Fi', ['rate', 'Sample rate', 49, { ...SAMPLE_RATES, start: 9 }], ['bits', 'Bit depth', 50, { ...BIT_DEPTHS, start: 11 }], ['mix', 'Lo-fi mix', 51, { ...blend, start: 20, help: 'The lo-fi signal against the full one' }], ['vinyl', 'Vinyl', 52, VINYL], ['shape', 'Filter shape', 53, LOFI_FILTERS]),
  m('dtape', 'dTape', ['speed', 'Tape speed', 58, pick('Fast', 'Normal')], ['low', 'Low end cut', 59, { max: 20, help: '0: full low end. 20: the most cut' }]),
  m('dbucket', 'dBucket', ['range', 'Range', 45, { ...pick('Single', 'Double'), start: 1, help: 'Single: up to 400 ms. Double: up to 800 ms' }]),
  m('digital', 'Digital', SMEAR, HIGH, ['dynamics', 'Repeat dynamics', 56, { ...onOff, help: 'The repeats die away sooner' }]),
  m('dual', 'Dual', ['time2', 'Time 2', 32, { ...pick('1/8', '1/7', '1/6', '1/5', '1/4', '1/3', '2/5', '1/2', '2/3', '3/4', '4/5', '5/6', '7/8', '1/1', '5/4', '4/3', '3/2', '5/3', '2/1', '5/2', '3/1', '7/2', '4/1', '5/1', '6/1', '7/1', '8/1'), start: 13, help: 'Time of delay 2 against delay 1' }], ['repeats2', 'Repeats 2', 34, { ...orBars('Track'), help: 'Track: as the knob Repeats' }], ['mix2', 'Mix 2', 33, { ...orBars('Track'), help: 'Track: as the knob Mix' }], HIGH, ['config', 'Configuration', 36, pick('Series', 'Parallel')]),
  m('pattern', 'Pattern', ['pattern', 'Pattern', 39, pick(...Array.from({ length: 16 }, (_, i) => String(i + 1)))], SMEAR, HIGH),
];
const WORDS = [[7, /tape|echoplex|space/i], [8, /analog|bucket|bbd/i], [0, /revers/i], [1, /pitch|ice|crystal|shift/i], [2, /duck/i], [11, /pattern|multi|tap/i], [10, /dual|ping|stereo/i], [6, /lo-?fi/i], [3, /swell/i], [4, /trem/i], [5, /filter/i], [9, /./]];
/** As the manual gives them. The tape is twice as fast, one bucket chip has half the time. */
const range = (d, mc) => { const first = d[26 - 9]; return mc === 6 ? [2, 2500] : mc === 7 ? (first ? [60, 2500] : [30, 1250]) : mc === 8 ? (first ? [80, 800] : [40, 400]) : [60, 2500]; };

export const MODEL = {
  name: 'TimeLine', member: 1, count: 200, family: 'strymon-timeline', machineWord: 'Delay', machines: MACHINES, panel: [7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6], first: 9, fill: { 15: [0], 45: [1] },
  knobs: [
    { key: 'time_knob', label: 'Time knob', at: 10, cc: 3, again: 'time', help: 'The place of the knob. The pedal works out the time, and the page reads it' }, { key: 'repeats', label: 'Repeats', at: 12, cc: 9 }, { key: 'mix', label: 'Mix', at: 11, cc: 14 },
    { key: 'filter', label: 'Filter', at: 13, cc: 15, start: 0, names: { dTape: 'Tape age' } }, { key: 'grit', label: 'Grit', at: 14, cc: 16, start: 0, names: { dTape: 'Tape bias', dBucket: 'Bucket loss' } },
    { key: 'speed', label: 'Mod speed', at: 16, cc: 17, start: 30, names: { dTape: 'Tape crinkle' } }, { key: 'depth', label: 'Mod depth', at: 17, cc: 18, start: 0, names: { dTape: 'Wow and flutter' } },
  ],
  knobNote: 'Places of the knobs, 0 to 127.',
  common: [['tap_division', 'Tap division', 21, { ...pick('1/4', '1/8 dotted', '1/8', '1/8 triplet', '1/16'), help: 'The delay time against the tapped beat' }], BOOST],
  time: { at: 42, label: 'Delay time', start: 500, range, help: 'As the pedal shows it', view: { control: 'number', unit: 'ms' } },
  persist: true, clock: 63, clockHelp: 'The preset takes its delay time from the MIDI clock', switches: [['A', 80], ['B', 82]], resetsPhase: true,
  looper: [['Record', 'Looper: record, or play over the loop', 87], ['Play', 'Looper: play the loop from its start', 86], ['Stop', 'Looper: stop', 85], ['Reverse', 'Looper: backwards or forwards', 94], ['Half speed', 'Looper: half or full speed', 95], ['Pre / post', 'Looper: before or behind the delay', 96], ['Undo', 'Looper: back to the first recording', 89], ['Redo', 'Looper: takes the undo back', 90]],
  toEffects: (d, B) => ({ delay: { type: `${MACHINES[B.machine(d)].name.toUpperCase()} DELAY`, level: d[2] / 127, ms: B.time(d), feedback: d[3] / 127 } }),
  fromEffects: (d, fx, B, r) => {
    const f = fx.delay; if (!f) return []; const mc = WORDS.find(([, w]) => w.test(f.type ?? ''))[0]; B.setMachine(d, mc); d[2] = Math.round(127 * Math.min(1, f.level ?? 0.4)); if (Number.isFinite(f.feedback)) d[3] = Math.round(127 * Math.min(1, f.feedback));
    const ms = f.ms ?? (f.seconds ? f.seconds * 1000 : null); if (ms) { const [lo, hi] = range(d, mc); B.setTime(d, Math.max(lo, Math.min(hi, ms))); if (ms > hi || ms < lo) r.approximated.push(`Delay time (${lo} to ${hi} ms)`); } r.mapped.push(`${MACHINES[mc].name}: mix, time and repeats`); return ['delay'];
  },
};
export default makeStrymon(MODEL).def;
