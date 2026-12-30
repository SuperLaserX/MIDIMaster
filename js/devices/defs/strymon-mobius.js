// Strymon Mobius, a modulation pedal: 200 presets, 12 modulation machines. Messages and bytes: strymon-common.js, docs/devices/strymon.md.
import { makeStrymon, pick, bars, orBars, middle, blend, seconds, SAMPLE_RATES, BIT_DEPTHS, LOFI_FILTERS } from './strymon-common.js';
import { effectKind } from './translate-helpers.js';

const SPREAD = (cc) => ['spread', 'Spread', cc, { ...pick('Off', '1/4', '1/2', '3/4', 'Full'), help: 'The LFO of the right side against the left. In stereo only' }], VOWELS = pick('Aa', 'Ee', 'Eye', 'Oh', 'Ooh', 'Random');
const RISES = ['0.08', '0.10', '0.12', '0.14', '0.17', '0.20', '0.25', '0.30', '0.35', '0.40', '0.50', '0.60', '0.70', '0.80', '0.90', '1.00', '1.20', '1.40', '1.70', '2.00', '2.50', '3.00', '4.00'];
const PULSES = [...Array.from({ length: 16 }, (_, i) => String(i + 1)), 'Full', 'Silent'], BEAT = 'Tremolo pulses in this beat. Full: no tremolo. Silent: no sound', BEATS = [['beat1', 'Beat 1', 105, { ...pick(...PULSES), help: BEAT }], ...[2, 3, 4, 5, 6, 7, 8].map((n) => [`beat${n}`, `Beat ${n}`, 104 + n, { ...pick('End', ...PULSES), help: `${BEAT}. End: the pattern stops before this beat` }])];
const m = (key, name, ...rows) => ({ key, name, rows });
/** In the order of the numbers that a preset keeps. */
export const MACHINES = [
  m('filter', 'Filter', ['mode', 'Mode', 48, pick('Low pass', 'Wah', 'High pass')], ['wave', 'LFO wave', 49, { ...pick('Sine', 'Triangle', 'Square', 'Saw', 'Ramp', 'Random', 'Envelope +', 'Envelope -'), help: 'Envelope: the filter follows how loud you play' }], ['mid', 'Middle frequency', 52, middle], ['resonance', 'Resonance', 50, { ...orBars(), start: 8 }], ['dry', 'Dry level', 51, orBars()], SPREAD(69)),
  m('formant', 'Formant', ['vowel1', 'Vowel 1', 65, VOWELS], ['vowel2', 'Vowel 2', 66, { ...VOWELS, start: 3 }], ['wave', 'LFO wave', 67, { ...pick('Sine', 'Square', 'Ramp', 'Saw', 'Random', 'Envelope', 'Expression pedal'), help: 'Envelope: follows how loud you play' }], SPREAD(115)),
  m('vintage', 'Vintage Trem', ['mode', 'Mode', 31, pick('Tube', 'Harmonic', 'Photoresistor')], ['pan', 'Pan', 32, pick('Off', 'Half', 'Full')]),
  m('pattern', 'Pattern Trem', ['wave', 'Wave', 113, pick('Sine', 'Triangle', 'Square', 'Rectangle', 'Pulse', 'Ramp', 'Saw')], ...BEATS, ['pan', 'Pan', 114, { ...pick('Off', 'On'), control: 'switch' }]),
  m('autoswell', 'Autoswell', ['rise', 'Rise time', 57, { ...seconds(RISES), start: 9 }], ['shape', 'Shape', 58, pick('Exponential', 'Quadratic', 'Ramp', 'Logarithmic')]),
  m('destroyer', 'Destroyer', ['bits', 'Bit depth', 59, { ...BIT_DEPTHS, start: 10 }], ['rate', 'Sample rate', 61, { ...SAMPLE_RATES, start: 9 }], ['shape', 'Filter shape', 62, LOFI_FILTERS], ['vinyl', 'Vinyl', 63, { ...orBars(), help: 'Noise and scratches of a record' }], ['mix', 'Lo-fi mix', 64, { ...blend, start: 20, help: 'The lo-fi signal against the full one' }]),
  m('quadrature', 'Quadrature', ['mode', 'Mode', 53, pick('Amplitude modulation', 'Frequency modulation', 'Frequency shift up', 'Frequency shift down')], ['shift', 'Shift', 54, { max: 29, start: 10, format: (v) => String(v + 1), parse: (t) => { const v = Number(/\d+/.exec(t)?.[0] ?? NaN); return Number.isFinite(v) ? Math.max(0, Math.min(29, v - 1)) : null; } }], ['wave', 'LFO wave', 56, pick('Sine', 'Triangle', 'Square', 'Saw', 'Ramp', 'Random', 'Envelope')], ['mix', 'Dry / effect', 55, { ...blend, start: 20 }]),
  m('chorus', 'Chorus', ['mode', 'Mode', 28, pick('dBucket', 'Multi', 'Vibrato', 'Detune', 'Digital')], ['mix', 'Chorus mix', 29, { ...bars(), start: 8 }], ['tone', 'Tone', 30, middle]),
  m('flanger', 'Flanger', ['mode', 'Mode', 24, pick('Silver', 'Grey', 'Black +', 'Black -', 'Zero +', 'Zero -')], ['regen', 'Regen', 25, { ...bars(), start: 7 }], ['manual', 'Manual', 26, { ...bars(), start: 8 }]),
  m('rotary', 'Rotary', ['horn', 'Horn level', 34, { ...bars(), start: 8 }], ['drive', 'Preamp drive', 35, bars()], ['slow', 'Slow rotor speed', 36, { ...bars(), start: 8 }], ['accel', 'Acceleration', 37, { ...bars(), start: 8 }], ['tap', 'TAP switch', 39, { ...pick('Tap tempo', 'Slow / fast'), start: 1 }]),
  m('vibe', 'Vibe', ['wave', 'Wave shape', 40, { ...bars(), start: 8 }], ['low', 'Low end cut', 41, { max: 20, start: 10, help: '0: full low end. 20: the most cut' }], ['headroom', 'Headroom', 42, { ...bars(), start: 13, help: 'The most is the cleanest' }], ['mode', 'Mode', 43, { ...pick('Vibrato', 'Chorus'), start: 1 }]),
  m('phaser', 'Phaser', ['mode', 'Mode', 44, { ...pick('2 stages', '4 stages', '6 stages', '8 stages', '12 stages', '16 stages', 'Barber pole'), start: 1 }], ['regen', 'Regen', 45, { ...bars(), start: 8 }], ['wave', 'LFO wave', 46, pick('Sine', 'Square', 'Ramp', 'Saw', 'Triangle')], ['headroom', 'Headroom', 68, { ...bars(), start: 17, help: 'The most is the cleanest' }], SPREAD(47)),
];
const WORDS = [[9, /rotar|leslie/i], [10, /vibe|vibra/i], [11, /phas/i], [8, /flang|jet/i], [3, /pattern/i], [2, /trem|pan/i], [1, /formant|talk|vowel/i], [0, /filter|wah/i], [6, /ring|shift|quadra/i], [5, /lo-?fi|crush|bit|destroy/i], [4, /swell|slow/i], [7, /./]];
const hz = (v) => `${(v / 100).toFixed(2)} Hz`;

export const MODEL = {
  name: 'Mobius', member: 2, count: 200, family: 'strymon-mobius', machineWord: 'Effect', machines: MACHINES, panel: [7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6], first: 7, fill: { 15: [44], 18: [86, 41], 45: [1], 46: [0, 127], 631: [2] },
  knobs: [
    { key: 'speed_knob', label: 'Speed knob', at: 10, cc: 17, again: 'time', help: 'The place of the knob. The pedal works out the speed, and the page reads it' }, { key: 'depth', label: 'Depth', at: 12, cc: 18, names: { Rotary: 'Mic distance' } }, { key: 'level', label: 'Level', at: 11, cc: 15 },
    { key: 'param1', label: 'Param 1', at: 14, cc: 9, again: 71, help: 'Changes the setting chosen under Param 1 moves' }, { key: 'param2', label: 'Param 2', at: 16, cc: 16, again: 72, help: 'Changes the setting chosen under Param 2 moves' },
  ],
  knobNote: 'Places of the knobs, 0 to 127.', assign: true, assignCommon: ['Tap division'],
  common: [['tap_division', 'Tap division', 21, { ...pick('Whole', '1/2', '1/4', '1/8 dotted', '1/8', '1/8 triplet', '1/16'), start: 2, help: 'The LFO against the tapped beat' }], ['place', 'Pre / post', 22, { ...pick('Pre', 'Post', 'Bypass'), help: 'With the PRE/POST switch on the back: before or behind what is in the loop. Bypass: from OS 1.39' }]],
  ccMost: { place: 1, vintage_pan: 1, phaser_wave: 3, quadrature_shift: 17 },
  time: { at: 42, twice: true, label: 'Speed', start: 1000, range: () => [100, 10000], help: 'As the pedal shows it', view: { size: 2, min: 10, max: 1000, dynamic: null, format: hz, parse: (t) => { const v = Number(/\d+(\.\d+)?/.exec(String(t).replace(',', '.'))?.[0] ?? NaN); return v > 0 ? Math.max(10, Math.min(1000, Math.round(/ms/i.test(t) ? 1e5 / v : v * 100))) : null; } } },
  clock: 70, clockHelp: 'The preset takes its speed from the MIDI clock', switches: [['A', 80], ['B', 82]], resetsPhase: true,
  toEffects: (d, B) => ({ modulation: { type: MACHINES[B.machine(d)].name.toUpperCase(), level: 1, depth: d[3] / 127, hz: 1000 / Math.max(1, B.time(d)) } }),
  fromEffects: (d, fx, B, r) => {
    const k = ['modulation', 'chorus', 'filter'].find((x) => fx[x]); if (!k) return []; const f = fx[k], mc = WORDS.find(([, w]) => w.test(f.type ?? ''))[0]; B.setMachine(d, mc); if (Number.isFinite(f.depth)) d[3] = Math.round(127 * Math.min(1, f.depth)); if (f.hz > 0) B.setTime(d, Math.max(100, Math.min(10000, 1000 / f.hz)));
    r[mc !== 7 || effectKind(f.type) === 'chorus' ? 'mapped' : 'approximated'].push(`${MACHINES[mc].name}: type, depth and speed`); return [k];
  },
};
export default makeStrymon(MODEL).def;
