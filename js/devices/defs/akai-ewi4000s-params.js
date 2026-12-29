// Akai EWI4000s: the controls of its sound and its settings. The bytes: akai-ewi4000s-data.js; ranges and scales as its OS 2.4 reads
// them, names after EWItool (GPL, S. Merrony), used as a reference only; units after
// Akai's UniQuest text. docs/devices/akai-ewi4000s.md.

import { place, S, VERSION_AT } from './akai-ewi4000s-data.js';

const list = (names, from = 0) => names.map((n, i) => [i + from, n]);
const numbers = (a, b, f = String) => Array.from({ length: b - a + 1 }, (_, i) => [a + i, f(a + i)]);
const OFF_ON = list(['Off', 'On']);
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const num = (t) => { const n = parseFloat(String(t).replace(',', '.').replace('−', '-')); return Number.isFinite(n) ? n : null; };
/** A value of the sound: NRPN group, its number there. */
const val = (key, label, group, n, more = {}) => ({ key, label, offset: place(group, n), min: 0, max: 127, nrpn: [group, n], control: 'knob', ...more });
/** 64 is nothing; less is the other way. */
const both = (key, label, group, n, more = {}) => val(key, label, group, n, { center: 64, format: (v) => plus(v - 64), parse: (t) => { const x = num(t); return x === null ? null : Math.max(more.min ?? 0, Math.min(more.max ?? 127, Math.round(x) + 64)); }, ...more });
const pick = (key, label, group, n, names, more = {}) => val(key, label, group, n, { max: names.length - 1, options: list(names), control: names.length === 2 && names[0] === 'Off' ? 'switch' : 'list', ...more });

/** A cutoff is a note number: 69 is 440 Hz. */
export const hz = (v) => { const f = 440 * 2 ** ((v - 69) / 12); return f < 100 ? `${f.toFixed(1)} Hz` : f < 1000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(f < 10000 ? 2 : 1)} kHz`; };
const parseHz = (lo, hi) => (t) => { const x = num(t); if (x === null) return null; const f = /k/i.test(t) ? x * 1000 : /hz/i.test(t) || x > 127 ? x : null; return Math.max(lo, Math.min(hi, Math.round(f === null ? x : 69 + 12 * Math.log2(Math.max(8, f) / 440)))); };
const cutoff = (key, group, n, lo, hi) => val(key, 'Cutoff', group, n, { min: lo, max: hi, format: hz, parse: parseHz(lo, hi) });
/** A value times `step`, with its unit. */
const scaled = (step, digits, unit, lo = 0, hi = 127) => ({ format: (v) => `${(v * step).toFixed(digits)}${unit}`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(lo, Math.min(hi, Math.round(x / step))); } });
/** The chorus LFO turns by half the value (cut off) / 32768 radians a sample. The maker's text says 0 to 12.7 Hz; the OS goes to 13.5. */
const CHORUS_HZ = 44100 / (2 * Math.PI * 32768);
const chorusHz = { format: (v) => `${((v >> 1) * CHORUS_HZ).toFixed(1)} Hz`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(127, 2 * Math.round(x / CHORUS_HZ))); } };
/** The part of a period that the square is high: 0 is a square, 127 silence (seen in the OS; the maker's text has it another way). */
const duty = { format: (v) => `${(50 - (v * 50) / 127).toFixed(1)}%`, parse: (t) => { const x = num(t); return x === null ? null : Math.max(0, Math.min(127, Math.round(((50 - x) * 127) / 50))); } };
/** How far a cutoff follows the keys: 12 steps are 100 %. */
const percent = (zero) => ({ format: (v) => `${plus(Math.round(((v - zero) * 100) / 12))}%` });
const parsePercent = (zero, lo, hi) => (t) => { const x = num(t); return x === null ? null : Math.max(lo, Math.min(hi, Math.round((x * 12) / 100) + zero)); };

export const FILTER_TYPES = ['Low pass', 'High pass', 'Band pass', 'Notch', 'Off'];
const oscillator = (o) => {
  const g = 0x3f + o, k = (x) => `osc${o}${x}`, at = (group) => ({ section: 'osc', group: `Osc ${o} ${group}` });
  return [
    val(k('Octave'), 'Octave', g, 0, { ...at('pitch'), min: 62, max: 66, control: 'list', options: numbers(62, 66, (v) => plus(v - 64)) }),
    val(k('Semi'), 'Semitones', g, 1, { ...at('pitch'), min: 52, max: 76, control: 'list', options: numbers(52, 76, (v) => plus(v - 64)) }),
    both(k('Fine'), 'Fine (cents)', g, 2, { ...at('pitch'), min: 14, max: 114 }),
    both(k('Beat'), 'Beat', g, 3, { ...at('pitch') }),
    val(k('Saw'), 'Sawtooth', g, 5, { ...at('waves'), control: 'fader' }), val(k('Triangle'), 'Triangle', g, 6, { ...at('waves'), control: 'fader' }), val(k('Square'), 'Square', g, 7, { ...at('waves'), control: 'fader' }), val(k('Level'), 'Level', g, 17, { ...at('waves'), control: 'fader' }),
    val(k('Width'), 'Pulse width', g, 8, { ...at('pulse width'), ...duty, help: '50% is a square wave.' }), val(k('PwmRate'), 'Mod rate', g, 9, at('pulse width')), val(k('PwmDepth'), 'Mod depth', g, 10, at('pulse width')),
    both(k('SweepDepth'), 'Depth', g, 11, { ...at('pitch sweep'), help: 'The pitch starts away from the note and moves to it.' }), val(k('SweepTime'), 'Time', g, 12, at('pitch sweep')),
    both(k('Breath'), 'Depth', g, 13, at('breath')), val(k('Attain'), 'Attain', g, 14, at('breath')), both(k('Curve'), 'Curve', g, 15, at('breath')), val(k('Threshold'), 'Threshold', g, 16, at('breath')),
  ];
};
const FILTERS = [['f1', 0x48, 'Osc filter 1'], ['f2', 0x49, 'Osc filter 2'], ['n1', 0x4a, 'Noise filter 1'], ['n2', 0x4b, 'Noise filter 2']];
const filter = ([id, g, name]) => {
  const k = (x) => `${id}${x}`, at = (group) => ({ section: 'filter', group: group ? `${name} ${group}` : name });
  return [
    pick(k('Type'), 'Type', g, 0, FILTER_TYPES, at('')), { ...cutoff(k('Cutoff'), g, 1, 36, 124), ...at('') },
    val(k('Q'), 'Q', g, 2, { ...at(''), min: 5, ...scaled(0.1, 1, '', 5) }), val(k('Key'), 'Key follow', g, 3, { ...at(''), min: 52, max: 88, center: 64, ...percent(64), parse: parsePercent(64, 52, 88) }),
    val(k('Breath'), 'Depth', g, 4, at('breath')), both(k('Curve'), 'Curve', g, 11, at('breath')),
    val(k('LfoRate'), 'Rate', g, 5, at('LFO')), val(k('LfoDepth'), 'Depth', g, 6, at('LFO')), both(k('LfoBreath'), 'Breath', g, 7, { ...at('LFO'), help: 'How the breath changes the LFO.' }), val(k('LfoThreshold'), 'Threshold', g, 8, at('LFO')),
    both(k('SweepDepth'), 'Depth', g, 9, at('sweep')), val(k('SweepTime'), 'Time', g, 10, at('sweep')),
  ];
};
const LINKS = ['Filter 1 only', 'Linked: filter 2 as filter 1', 'Both, each its own'];
const lone = (section, group) => ({ section, group });

export const SOUND = [
  ...oscillator(1), ...oscillator(2),
  pick('crossfade', 'Cross-fade', 0x51, 6, ['Off', 'On'], lone('osc', 'Oscillators together')),
  pick('oscLink', 'Osc filters', 0x51, 3, LINKS, lone('filter', 'Filter routing')), pick('noiseLink', 'Noise filters', 0x51, 4, LINKS, lone('filter', 'Filter routing')), pick('formant', 'Formant filter', 0x51, 5, ['Off', 'Woodwind', 'String'], lone('filter', 'Filter routing')),
  ...FILTERS.flatMap(filter),
  pick('aaOn', 'Low pass', 0x4f, 0, ['Off', 'On'], { ...lone('filter', 'Anti-alias'), help: 'One more low pass, against the sharp overtones of high notes.' }), { ...cutoff('aaCutoff', 0x4f, 1, 0, 127), ...lone('filter', 'Anti-alias') }, val('aaKey', 'Key follow', 0x4f, 2, { ...lone('filter', 'Anti-alias'), ...percent(0), parse: parsePercent(0, 0, 127) }),
  val('noiseTime', 'Time', 0x50, 0, lone('play', 'Noise')), both('noiseBreath', 'Breath', 0x50, 1, lone('play', 'Noise')), val('noiseLevel', 'Level', 0x50, 2, lone('play', 'Noise')),
  val('ampLevel', 'Amplifier', 0x58, 1, lone('play', 'Levels')), val('octaveLevel', 'Octave note', 0x58, 2, { ...lone('play', 'Levels'), help: 'The second note of the OCT button.' }),
  val('soundLevel', 'Sound level', 0x51, 8, { ...lone('play', 'Levels'), help: 'The level of this sound in the LEVEL menu of the unit, there 0 to 30.' }),
  val('biteVibrato', 'Vibrato', 0x51, 2, lone('play', 'Bite')), val('biteTremolo', 'Tremolo', 0x58, 0, lone('play', 'Bite')),
  val('bendRange', 'Bend range', 0x51, 0, { ...lone('play', 'Pitch bend and keys'), max: 12, control: 'list', options: numbers(0, 12, (v) => `${v} semitone${v === 1 ? '' : 's'}`) }), pick('bendStep', 'Bend in steps', 0x51, 1, ['Off', 'On'], lone('play', 'Pitch bend and keys')),
  pick('trigger', 'Key trigger', 0x51, 7, ['Single', 'Multi'], lone('play', 'Pitch bend and keys')),
  pick('chorusOn', 'Chorus', 0x51, 9, ['Off', 'On'], lone('fx', 'Chorus')), val('chorusRate', 'LFO rate', 0x70, 7, { ...lone('fx', 'Chorus'), ...chorusHz }), both('chorusFeedback', 'Feedback', 0x70, 6, lone('fx', 'Chorus')), val('chorusDry', 'Dry', 0x70, 8, lone('fx', 'Chorus')),
  ...[1, 2].flatMap((n) => { const at = lone('fx', `Chorus line ${n}`), b = 3 * (n - 1); return [val(`chorusDelay${n}`, 'Delay', 0x70, b, { ...at, ...scaled(1, 0, ' ms') }), both(`chorusMod${n}`, 'Mod depth', 0x70, b + 1, at), both(`chorusWet${n}`, 'Wet', 0x70, b + 2, { ...at, help: 'Below 0 the line is turned upside down.' })]; }),
  val('delayTime', 'Time', 0x71, 0, { ...lone('fx', 'Delay'), ...scaled(10, 0, ' ms') }), val('delayFeedback', 'Feedback', 0x71, 1, lone('fx', 'Delay')), val('delayDamp', 'Damping', 0x71, 2, lone('fx', 'Delay')), val('delayLevel', 'Level', 0x71, 3, lone('fx', 'Delay')), val('delayDry', 'Dry', 0x71, 4, lone('fx', 'Delay')),
  val('reverbTime', 'Time', 0x72, 3, { ...lone('fx', 'Reverb'), min: 10, max: 50, ...scaled(0.1, 1, ' s', 10, 50) }), val('reverbDensity', 'Density', 0x72, 2, { ...lone('fx', 'Reverb'), min: 14, max: 114 }), both('reverbDamp', 'Damping', 0x72, 4, { ...lone('fx', 'Reverb'), min: 54, max: 74 }), val('reverbLevel', 'Level', 0x72, 1, lone('fx', 'Reverb')), val('reverbDry', 'Dry', 0x72, 0, lone('fx', 'Reverb')),
];
export const SECTIONS = [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Filters' }, { key: 'play', label: 'Noise, levels, playing' }, { key: 'fx', label: 'Effects' }];
export const LAYOUT = [...new Set(SOUND.map((p) => p.group))].map((group) => ({ group }));

// ------------------------------------------------------------------ settings
const set = (key, label, n, group, more = {}) => ({ key, label, offset: n, min: 0, max: 127, setting: n, group, control: 'number', ...more });
const choice = (key, label, n, group, names, more = {}) => set(key, label, n, group, { max: names.length - 1, options: list(names), control: 'list', ...more });
const flag = (key, label, n, bit, group, more = {}) => set(key, label, n, group, { max: 1, options: OFF_ON, control: 'switch', get: (d) => (d[n] >> bit) & 1, set: (d, v) => { d[n] = (d[n] & ~(1 << bit)) | (v << bit); }, ...more });
const cc = (key, label, n, group, more = {}) => set(key, label, n, group, { max: 99, format: (v) => `CC ${v}`, parse: (t) => { const x = /\d+/.exec(t); return x ? Math.min(99, Number(x[0])) : null; }, ...more });
const button = (key, label, group, n) => [cc(`${key}CC`, 'Controller', n, group), set(`${key}Data`, 'Value', n + 1, group), set(`${key}Latch`, 'Latching', n + 2, group, { max: 1, options: OFF_ON, control: 'switch', help: 'On: press for the value, press again for 0. Off: the value while the button is held.' })];
const FINGERINGS = ['EWI (EI)', 'Saxophone (SA)', 'Flute (FL)', 'Oboe (Ob)', 'EVI (Eu)', 'EVI, rollers reversed (Er)'];
const is3 = (d) => d[VERSION_AT] === 3;
const only24 = 'OS 2.4 only.';
export const SETTINGS_PARAMS = [
  set('masterLevel', 'Level', S.level, 'Master', { max: 30, control: 'knob' }), set('masterReverb', 'Reverb', S.reverb, 'Master', { max: 30, control: 'knob' }),
  set('tuning', 'Tuning (tu)', S.tuning, 'Master', { min: 16, max: 65, help: '40 is the factory value.' }),
  flag('transposeOn', 'Transpose', S.transposeOn, 0, 'Master'), set('transpose', 'Semitones', S.transpose, 'Master', { min: 56, max: 67, options: numbers(56, 67, (v) => plus(v - 64)), control: 'list' }),
  choice('fingering', 'Fingering (Fn)', S.fingering, 'Keys and glide', FINGERINGS, { dynamic: (d) => (is3(d) ? { options: list(FINGERINGS).filter(([v]) => v !== 2 && v !== 3), help: 'Flute and Oboe need OS 2.4.' } : {}) }),
  set('keyDelay', 'Key delay (dL)', S.keyDelay, 'Keys and glide', { max: 15, help: 'Longer hides false notes between two fingerings.' }),
  choice('glideMode', 'Glide (GL)', S.glide, 'Keys and glide', ['Same time (t)', 'Same rate (r)']),
  set('channel', 'MIDI channel (CH)', S.channel, 'MIDI', { min: 1, max: 16, options: numbers(1, 16), control: 'list', help: 'Select the same channel in the editor afterwards.' }),
  set('velocity', 'Fixed velocity (uE)', S.velocity, 'MIDI', { min: 1, help: 'For notes while the breath does not send the velocity.' }),
  flag('receive', 'Alternate receive (CP)', S.receive, 0, 'MIDI', { help: `${only24} On is the way for interfaces that lose messages.` }),
  flag('breathVelocity', 'Velocity (uE)', S.breath, 2, 'Breath sends (bS)'), flag('breathTouch', 'Aftertouch (AF)', S.breath, 3, 'Breath sends (bS)'), flag('breathCC2', 'Breath, CC 2 (br)', S.breath, 5, 'Breath sends (bS)'), flag('breathExpression', 'Expression, CC 11 (EP)', S.breath, 4, 'Breath sends (bS)'), flag('breathVolume', 'Volume, CC 7 (uo)', S.breath, 6, 'Breath sends (bS)'),
  flag('biteBend', 'Pitch bend (Pb)', S.bite, 6, 'Bite sends (uS)'), flag('biteBreath', 'Breath, CC 2 (br)', S.bite, 5, 'Bite sends (uS)'),
  flag('upBend', 'Up: pitch bend (Pb)', S.bends, 0, 'Bend plates (Pu, Pd)'), flag('upCCOn', 'Up: controller (CC)', S.bends, 1, 'Bend plates (Pu, Pd)'), cc('upCC', 'Up: number', S.upCC, 'Bend plates (Pu, Pd)'),
  flag('downBend', 'Down: pitch bend (Pb)', S.bends, 2, 'Bend plates (Pu, Pd)'), flag('downCCOn', 'Down: controller (CC)', S.bends, 3, 'Bend plates (Pu, Pd)'), cc('downCC', 'Down: number', S.downCC, 'Bend plates (Pu, Pd)'),
  flag('stripSwitch', 'Switch (PS)', S.bends, 4, 'Glide strip (Po)'), cc('switchCC', 'Switch: number', S.switchCC, 'Glide strip (Po)'), flag('stripCC', 'Controller (CC)', S.bends, 5, 'Glide strip (Po)'), cc('glideCC', 'Controller: number', S.glideCC, 'Glide strip (Po)', { help: 'Another number than 5 stops the glide of the internal sound.' }),
  choice('octMode', 'Function (oc)', S.octMode, 'OCT button', ['Off (OF)', 'Octave (oc)', 'Interval (in)', 'Program down (dn)', 'Controller (CC)']), ...button('oct', 'OCT', 'OCT button', S.octCC),
  choice('holdMode', 'Function (Ho)', S.holdMode, 'HOLD button', ['Off (OF)', 'Legato (LE)', 'Non-legato (nL)', 'Sustain (Su)', 'Program up (UP)', 'Controller (CC)']), ...button('hold', 'HOLD', 'HOLD button', S.holdCC),
  flag('keyProgram', 'Programs by key (dP)', S.keyProgram, 0, 'Programs (PC)', { help: 'Finger a note, press PROGRAM and blow.' }), flag('keyAll', 'Each octave its own (AL)', S.keyProgram, 1, 'Programs (PC)', { help: 'Off: the same note of every octave has one program.' }),
  flag('sendProgram', 'Send program change (Et)', S.keyProgram, 2, 'Programs (PC)', { help: only24 }),
];
export const SETTINGS_LAYOUT = [...new Set(SETTINGS_PARAMS.map((p) => p.group))].map((group) => ({ group }));
