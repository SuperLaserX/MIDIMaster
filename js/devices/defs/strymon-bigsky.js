// Strymon BigSky, a reverb pedal: 300 presets, 12 reverb machines. Messages and bytes: strymon-common.js, docs/devices/strymon.md.
import { makeStrymon, pick, bars, orBars, middle, seconds, onOff, BOOST } from './strymon-common.js';
import { effectKind } from './translate-helpers.js';

const LOW = (cc) => ['low', 'Low end', cc, middle];
const DOWN = ['-Octave', '-Major 7th', '-Minor 7th', '-Major 6th', '-Minor 6th', '-Perfect 5th', '-Tritone', '-Perfect 4th', '-Major 3rd', '-Minor 3rd', '-Major 2nd', '-Minor 2nd'], UP = ['+Minor 2nd', '+Major 2nd', '+Minor 3rd', '+Major 3rd', '+Perfect 4th', '+Tritone', '+Perfect 5th', '+Minor 6th', '+Major 6th', '+Minor 7th', '+Major 7th', '+Octave', '+Octave and 5th', '+2 octaves'];
const SHIFTS = [...DOWN, '-10 cents', '+10 cents', ...UP], RISES = ['0.08', '0.10', '0.12', '0.14', '0.17', '0.20', '0.25', '0.30', '0.35', '0.40', '0.50', '0.60', '0.70', '0.80', '0.90', '1.00', '1.20', '1.40', '1.70', '2.00', '2.50', '3.00', '4.00'];
const across = (a, b) => pick(`${a}`, `${a} 2`, `${a} 1`, 'Middle', `${b} 1`, `${b} 2`, `${b}`);
const m = (key, name, ...rows) => ({ key, name, rows });
/** In the order of the numbers that a preset keeps. */
export const MACHINES = [
  m('bloom', 'Bloom', LOW(31), ['length', 'Length', 32, bars()], ['feedback', 'Feedback', 30, bars()]),
  m('cloud', 'Cloud', LOW(38), ['diffusion', 'Diffusion', 37, middle]),
  m('chorale', 'Chorale', ['vowel', 'Vowel', 33, pick('Aah, hoo', 'Aah', 'Aah, hoh', 'Oh', 'Ooh, hoh', 'Ooo', 'Random')], ['reso', 'Resonance', 34, { ...pick('Mild', 'Medium', 'High'), start: 1 }]),
  m('shimmer', 'Shimmer', ['shift1', 'Shift 1', 25, { ...pick(...SHIFTS), start: 25 }], ['shift2', 'Shift 2', 26, pick('Off', ...SHIFTS)], ['amount', 'Amount', 27, { ...orBars(), start: 9 }], ['mode', 'Mode', 28, { ...pick('Input', 'Regenerate', 'Input and regenerate'), help: 'Where the shifted voices go in: before the reverb, in its loop, or both' }], LOW(24)),
  m('magneto', 'Magneto', LOW(55), ['diffusion', 'Diffusion', 56, middle], ['heads', 'Heads', 57, pick('3', '4', '6')], ['spacing', 'Spacing', 54, pick('Even', 'Uneven')]),
  m('nonlinear', 'Nonlinear', LOW(44), ['shape', 'Shape', 46, pick('Swoosh', 'Reverse', 'Ramp', 'Gate', 'Gauss', 'Bounce')], ['diffusion', 'Diffusion', 45, middle], ['late_decay', 'Late decay', 47, bars()], ['late_level', 'Late level', 48, orBars()], ['mod_speed', 'Modulation speed', 43, bars()]),
  m('reflections', 'Reflections', LOW(52), ['front', 'Front to back', 50, { ...across('Front', 'Back'), start: 3, help: 'Where the amp stands in the room' }], ['side', 'Left to right', 49, { ...across('Left', 'Right'), start: 3, help: 'Where the amp stands in the room' }], ['shape', 'Room shape', 51, pick('Square', 'Rectangle', 'Oblong')]),
  m('room', 'Room', LOW(61), ['size', 'Size', 59, pick('Studio', 'Club')], ['diffusion', 'Diffusion', 58, middle]),
  m('hall', 'Hall', LOW(39), ['mid', 'Mid', 42, middle], ['size', 'Size', 40, pick('Concert', 'Arena')]),
  m('plate', 'Plate', LOW(69), ['size', 'Size', 68, pick('Small', 'Large')]),
  m('spring', 'Spring', LOW(64), ['dwell', 'Dwell', 63, pick('Clean', 'Combo', 'Tube', 'Overdrive')], ['springs', 'Springs', 62, pick('1', '2', '3')]),
  m('swell', 'Swell', LOW(65), ['rise', 'Rise time', 66, { ...seconds(RISES), start: 9 }], ['mode', 'Mode', 67, { ...pick('Swell the reverb', 'Swell the dry signal'), help: 'SWLWET and SWLDRY on the display' }]),
];
const WORDS = [[10, /spring/i], [9, /plate/i], [3, /shimm|pitch|octave/i], [1, /cloud|space|infin/i], [2, /choir|chorale|vocal/i], [4, /magneto|echo|delay|tape/i], [5, /gate|reverse|nonlin|non-lin/i], [6, /early|reflec|\be\.?r\b/i], [0, /bloom/i], [11, /swell/i], [7, /room|studio|chamber|ambien|stage/i], [8, /./]];

export const MODEL = {
  name: 'BigSky', member: 3, count: 300, family: 'strymon-bigsky', machineWord: 'Reverb', machines: MACHINES, panel: [7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6], first: 7, fill: { 15: [44], 18: [86, 41], 45: [1], 46: [0, 127], 631: [3] },
  knobs: [
    { key: 'decay', label: 'Decay knob', at: 10, cc: 17, again: 'time', names: { Magneto: 'Delay time knob', Nonlinear: 'Time knob' }, help: 'The place of the knob. The pedal works out the time, and the page reads it' },
    { key: 'pre_delay', label: 'Pre-delay', at: 12, cc: 18, start: 0, names: { Magneto: 'Feedback', Nonlinear: 'Feedback' }, help: 'Up to 1.5 seconds. Magneto and Nonlinear: feedback' }, { key: 'mix', label: 'Mix', at: 11, cc: 15 }, { key: 'tone', label: 'Tone', at: 13, cc: 3 },
    { key: 'param1', label: 'Param 1', at: 14, cc: 9, again: 71, help: 'Changes the setting chosen under Param 1 moves' }, { key: 'param2', label: 'Param 2', at: 16, cc: 16, again: 72, help: 'Changes the setting chosen under Param 2 moves' }, { key: 'mod', label: 'Mod', at: 17, cc: 14, start: 0, help: 'Modulation' },
  ],
  knobNote: 'Places of the knobs, 0 to 127.', assign: true,
  common: [BOOST, ['persist'], ['infinite', 'Hold', 70, { ...pick('Freeze', 'Infinite'), start: 1, help: 'What holding the footswitch does. Freeze: the reverb stays and new notes are not added. Infinite: new notes are added' }]].map((r) => (r[0] === 'persist' ? ['persist', null, undefined, onOff] : r)),
  time: { at: 75, label: 'Decay time', start: 2500, names: { Magneto: 'Delay time', Nonlinear: 'Time' }, range: (_d, mc) => ([4, 5].includes(mc) ? [50, 2000] : mc === 6 ? [100, 1000] : [100, 100000]), help: 'As the pedal shows it', view: { control: 'number', unit: 'ms' } },
  hold: 'Freeze / infinite', persist: true, clock: 71, clockHelp: 'The preset takes its pre-delay from the MIDI clock, Magneto and Nonlinear their time', switches: [['A', 80], ['B', 82], ['C', 81]],
  toEffects: (d, B) => { const mc = B.machine(d), level = d[2] / 127; return mc === 4 ? { delay: { type: 'MULTI-HEAD ECHO', level, ms: B.time(d), feedback: d[3] / 127 } } : { reverb: { type: MACHINES[mc].name.toUpperCase(), level, seconds: B.time(d) / 1000 } }; },
  fromEffects: (d, fx, B, r) => {
    const f = fx.reverb ?? fx.delay; if (!f) return []; const mc = fx.reverb ? WORDS.find(([, w]) => w.test(f.type ?? ''))[0] : 4, ms = f.seconds ? f.seconds * 1000 : f.ms; B.setMachine(d, mc);
    d[2] = Math.round(127 * Math.min(1, f.level ?? 0.4)); if (Number.isFinite(ms)) { const [lo, hi] = MODEL.time.range(d, mc); B.setTime(d, Math.max(lo, Math.min(hi, ms))); } if (mc === 4 && Number.isFinite(f.feedback)) d[3] = Math.round(127 * Math.min(1, f.feedback));
    r[effectKind(f.type) === effectKind(MACHINES[mc].name) ? 'mapped' : 'approximated'].push(`${MACHINES[mc].name}: type, mix and time`); return [fx.reverb ? 'reverb' : 'delay'];
  },
};
export default makeStrymon(MODEL).def;
