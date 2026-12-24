// Deckard's Dream: the controls of a program, laid out as the panel. The sliders are shown as controller steps (0-127, a program
// holds 0-255: a value left alone keeps its last bit). Texts: the unit's own pages and its manual; times and speeds from its tables.

import * as X from './black-corporation-dd-codec.js';

const { SETTINGS_AT, MK1 } = X;
const seconds = (ms) => (ms < 100 ? `${ms.toFixed(1)} ms` : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
const hertz = (x) => `${x.toFixed(x < 10 ? 2 : 1)} Hz`;
const signed = (x, n, unit) => `${x > 0 ? '+' : ''}${x.toFixed(n)}${unit}`;
const setting = (d, n) => { const s = SETTINGS[n]; const v = d[SETTINGS_AT + n]; return v >= s.min && v <= s.max ? v : s.normal; };

// ------------------------------------------------------------------ the 17 settings: [key, label, card, options or [min, max, text], normal value, help]
const list = (names) => names.map((n, i) => [i, n]);
const hz = (v) => `${v}.0 Hz`, tenths = (v) => `${(v / 10).toFixed(1)} Hz`, s1 = (v) => `${v}.0 s`;
export const WHEEL = ['LFO speed', 'LFO depth, VCO', 'LFO depth, VCF', 'LFO depth, VCA', 'Brilliance', 'Portamento speed', 'PWM speed I', 'PWM speed II', 'PWM speed I+II', 'Detune', 'Feet I', 'Feet II', 'Feet I+II', 'Noise I', 'Noise II'];
const SETTINGS = [
  ['mode', 'Voice mode', 'Voices', list(['Mono', 'Poly', 'Unison']), 1, 'Mono and Poly are heard at once, Unison after Store and Play'],
  ['detune', 'Voice detune', 'Voices', [0, 30, tenths], 0, 'How far the voices are apart'],
  ['bendRange', 'Pitch bend range', 'Controllers', [1, 99, (v) => `${v} semitone${v === 1 ? '' : 's'}`], 3, ''],
  ['pwmMax', 'PWM speed at the top', 'Slider ranges', [10, 100, hz], 25, 'The speed with the PWM SPEED slider at the top'],
  ['pwmMin', 'PWM speed at the bottom', 'Slider ranges', [1, 50, tenths], 3, 'The speed with the PWM SPEED slider at the bottom'],
  ['lfoMax', 'LFO speed, fastest', 'Slider ranges', [10, 45, hz], 40, 'The speed with the sub oscillator\'s SPEED slider at the bottom'],
  ['lfoMin', 'LFO speed, slowest', 'Slider ranges', [1, 50, tenths], 7, 'The speed with the sub oscillator\'s SPEED slider at the top'],
  ['attackMax', 'Longest attack', 'Slider ranges', [1, 100, s1], 20, 'The time with an attack slider at the top'],
  ['decayMax', 'Longest decay and release', 'Slider ranges', [15, 150, s1], 15, 'The time with a decay or release slider at the top'],
  ['monoMode', 'Mono mode', 'Voices', list(['Legato', 'Staccato']), 0, ''],
  ['retrigger', 'Envelope retrigger', 'Voices', list(['On', 'Off']), 0, ''],
  ['priority', 'Note priority', 'Voices', list(['None', 'Low', 'High']), 0, ''],
  ['playback', 'Sustain mode', 'Voices', list(['Sustain I', 'Sustain II']), 0, 'I: every note rings out by itself. II: new notes cut the ones ringing'],
  ['volume', 'Preset volume', 'Voices', [0, 12, (v) => signed(v - 6, 0, ' dB')], 6, ''],
  ['lfoDepth', 'LFO depth', 'Slider ranges', list(['Classic', 'Extended']), 0, ''],
  ['wheel', 'Mod wheel moves', 'Controllers', list(WHEEL), 1, ''],
  ['wheelPolarity', 'Mod wheel direction', 'Controllers', list(['Positive', 'Negative']), 0, ''],
].map(([key, label, group, range, normal, help], n) => {
  const options = Array.isArray(range[0]) ? range : null;
  const [min, max, format] = options ? [0, options.length - 1] : range;
  return { n, key, label, group, options, min, max, format, normal, help };
});
const settingParams = SETTINGS.map((s) => ({
  key: s.key, label: s.label, group: s.group, section: 'settings', offset: SETTINGS_AT + s.n, size: 1, place: SETTINGS_AT + s.n,
  ...(s.options ? { options: s.options } : { min: s.min, max: s.max, format: s.format }), ...(s.help ? { help: s.help } : {}),
  get: (d) => setting(d, s.n), set: (d, v) => { d[SETTINGS_AT + s.n] = v; },
  ...(s.key === 'wheel' ? { dynamic: (_d) => (X.unit.model === MK1 ? { options: s.options.slice(0, 12) } : { options: s.options }) } : {}),
  ...(s.key === 'lfoDepth' ? { help: 'Extended: the sub oscillator reaches further' } : {}),
}));

// ------------------------------------------------------------------ sliders
const TEXT = {
  attack: (d) => (v) => seconds(X.attackMs(2 * v, setting(d, 7))),
  decay: (d) => (v) => seconds(X.decayMs(2 * v, setting(d, 8))),
  pwm: (d) => (v) => hertz(X.rateHz(2 * v, setting(d, 4), setting(d, 3))),
  lfo: (d) => (v) => hertz(X.rateHz(255 - 2 * v, setting(d, 6), setting(d, 5))),
  glide: () => (v) => seconds(X.glideMs(2 * v)),
  less: () => (v) => String(127 - v), // the slider's top is none
  centre: () => (v) => signed(64 - v, 0, ''), // up is less
  coarse: () => (v) => signed(X.coarse(2 * v), 2, ' st'),
  cents: (f) => () => (v) => signed(100 * f(2 * v), 1, ' cents'),
  mix: () => (v) => (v >= 59 && v <= 68 ? 'I + II' : v === 127 ? 'I only' : v === 0 ? 'II only' : v > 64 ? `II ${Math.round((127 - v) / 0.59)}%` : `I ${Math.round(v / 0.59)}%`),
};
const slider = (place, key, label, group, section, help, text) => ({
  key, label, group, section, place, offset: place, size: 1, min: 0, max: 127, control: 'fader', help,
  get: (d) => d[place] >> 1, set: (d, v) => { if (d[place] >> 1 !== v) d[place] = 2 * v; },
  ...(text ? { dynamic: (d) => ({ format: text(d) }) } : {}),
});
const wave = (place, key, label, group, section) => ({
  key, label, group, section, place, offset: place, size: 1, options: [[0, 'Off'], [1, 'On']], control: 'switch', help: 'On is the switch\'s lower position',
  get: (d) => (d[place] < 0x7f ? 1 : 0), set: (d, v) => { if ((d[place] < 0x7f ? 1 : 0) !== v) d[place] = v ? 0 : 255; },
});
/** A stepped slider: values are the controller values in the middle of the unit's ranges. */
const steps = (place, key, label, group, section, options, help, from) => {
  const near = from ? (raw) => options[from.findIndex((x) => raw >= x)][0] : (raw) => options.reduce((a, [v]) => (Math.abs(2 * v - raw) < Math.abs(2 * a - raw) ? v : a), options[0][0]);
  return { key, label, group, section, place, offset: place, size: 1, options, help, get: (d) => near(d[place]), set: (d, v) => { if (near(d[place]) !== v) d[place] = 2 * v; } };
};
const FEET_FROM = [229, 178, 127, 76, 25, 0]; // where each foot's range begins
const FEET = [[127, '16\''], [101, '8\''], [76, '5 1/3\''], [50, '4\''], [25, '2 2/3\''], [0, '2\'']];
export const LFO_WAVES = [[127, 'Sine'], [102, 'Saw'], [76, 'Reverse saw'], [51, 'Square'], [25, 'Random'], [0, 'Sample & hold']];

function layer(L) {
  const n = L === 1 ? 'I' : 'II'; const s = `layer${L}`; const k = (x) => `l${L}.${x}`;
  const osc = L === 1 ? 0 : 30; const touch = L === 1 ? 20 : 44;
  const at = L === 1 ? { a: 10, d: 11, r: 12, level: 13, sine: 14, va: 15, vd: 16, vs: 17, vr: 18, vl: 19, sq: 73, saw: 74 } : { a: 24, d: 25, r: 26, level: 27, sine: 28, va: 29, vd: 40, vs: 41, vr: 42, vl: 43, sq: 76, saw: 75 };
  const f = (place, key, label, group, help, text) => slider(place, k(key), label, group, s, help, text);
  return [
    steps(48 + L - 1, k('feet'), `Feet ${n}`, 'VCO', s, FEET, 'The layer\'s pitch: 8\' is the key played', FEET_FROM),
    f(osc, 'pwmSpeed', 'PWM speed', 'VCO', 'Speed of the pulse width modulation', TEXT.pwm),
    f(osc + 1, 'pwm', 'PWM', 'VCO', 'Depth of the pulse width modulation'),
    f(osc + 2, 'pw', 'PW', 'VCO', 'Pulse width: 50% at the bottom, 90% at the top'),
    wave(at.sq, k('square'), 'Square', 'VCO', s), wave(at.saw, k('saw'), 'Saw', 'VCO', s),
    f(osc + 3, 'noise', 'Noise', 'VCO', 'Noise level'),
    f(osc + 4, 'hpf', 'HPF', 'VCF', 'High-pass filter: open at the bottom'), f(osc + 5, 'resH', 'RES H', 'VCF', 'Resonance of the high-pass filter'),
    f(osc + 6, 'lpf', 'LPF', 'VCF', 'Low-pass filter: open at the top'), f(osc + 7, 'resL', 'RES L', 'VCF', 'Resonance of the low-pass filter'),
    f(osc + 8, 'il', 'IL', 'VCF', 'Initial level: how far below the cutoff the filter envelope starts'), f(osc + 9, 'al', 'AL', 'VCF', 'Attack level: how far above the cutoff the filter envelope rises'),
    f(at.a, 'fa', 'A', 'VCF', 'Filter envelope attack', TEXT.attack), f(at.d, 'fd', 'D', 'VCF', 'Filter envelope decay', TEXT.decay), f(at.r, 'fr', 'R', 'VCF', 'Filter envelope release', TEXT.decay),
    f(at.level, 'vcf', 'VCF level', 'VCA', 'Level of the filtered sound'), f(at.sine, 'sine', 'Sine', 'VCA', 'Level of a sine wave that passes the filters by'),
    f(at.va, 'a', 'A', 'VCA', 'Volume envelope attack', TEXT.attack), f(at.vd, 'd', 'D', 'VCA', 'Volume envelope decay', TEXT.decay), f(at.vs, 's', 'S', 'VCA', 'Volume envelope sustain'), f(at.vr, 'r', 'R', 'VCA', 'Volume envelope release', TEXT.decay),
    f(at.vl, 'level', 'Level', 'VCA', 'The layer\'s volume'),
    f(touch, 'velBril', 'Initial brilliance', 'Touch response', 'Velocity opens the filters'), f(touch + 1, 'velLevel', 'Initial level', 'Touch response', 'Velocity raises the volume'),
    f(touch + 2, 'atBril', 'After brilliance', 'Touch response', 'Aftertouch opens the filters'), f(touch + 3, 'atLevel', 'After level', 'Touch response', 'Aftertouch raises the volume'),
  ];
}
const c = (place, key, label, group, help, text) => slider(place, key, label, group, 'common', help, text);
const DOWN = 'Down is more, as on the panel';
const common = [
  c(77, 'coarse', 'Coarse', 'Pitch', 'Pitch of both layers. Down is higher; the middle is in tune', TEXT.coarse), c(78, 'fine', 'Fine', 'Pitch', 'Fine pitch of both layers. Down is higher', TEXT.cents(X.fine)), c(79, 'detune2', 'Detune II', 'Pitch', 'Pitch of layer II against layer I. Down is higher', TEXT.cents(X.detune)),
  { ...steps(50, 'lfo.wave', 'Waveform', 'Sub oscillator', 'common', LFO_WAVES, 'The sub oscillator (LFO) moves both layers'),
    dynamic: () => (X.unit.model === MK1 ? { options: [...LFO_WAVES.slice(0, 5), [0, 'External']], help: 'External: the socket on the back, or sample & hold when the unit is set so' } : { options: LFO_WAVES }) },
  c(51, 'lfo.speed', 'Speed', 'Sub oscillator', 'Down is faster, as on the panel', TEXT.lfo), c(52, 'lfo.vco', 'VCO', 'Sub oscillator', `Vibrato. ${DOWN}`, TEXT.less), c(53, 'lfo.vcf', 'VCF', 'Sub oscillator', `The filters move. ${DOWN}`, TEXT.less), c(54, 'lfo.vca', 'VCA', 'Sub oscillator', `Tremolo. ${DOWN}`, TEXT.less),
  c(55, 'mix', 'Mix', 'Tone', 'Layer I alone at the top, layer II alone at the bottom. Off the middle, the value is how much is left of the other layer', TEXT.mix), c(56, 'bril', 'Brilliance', 'Tone', 'Cutoff of all filters. Down is brighter; the middle changes nothing', TEXT.centre), c(57, 'reso', 'Reso.', 'Tone', `Resonance of all filters. ${DOWN}`, TEXT.less),
  c(58, 'touch.bend', 'Initial pitch bend', 'Touch response', `Notes start lower and rise, more with velocity. ${DOWN}`, TEXT.less), c(59, 'touch.speed', 'After speed', 'Touch response', `Aftertouch speeds the sub oscillator up. ${DOWN}`, TEXT.less), c(60, 'touch.vco', 'After VCO', 'Touch response', `Aftertouch adds vibrato. ${DOWN}`, TEXT.less), c(61, 'touch.vcf', 'After VCF', 'Touch response', `Aftertouch adds filter movement. ${DOWN}`, TEXT.less),
  c(62, 'kbd.brilLow', 'Brilliance low', 'Keyboard control', 'Low notes. Down is brighter; the middle changes nothing', TEXT.centre), c(63, 'kbd.brilHigh', 'Brilliance high', 'Keyboard control', 'High notes. Down is brighter; the middle changes nothing', TEXT.centre), c(64, 'kbd.levelLow', 'Level low', 'Keyboard control', 'Low notes. Down is louder; the middle changes nothing', TEXT.centre), c(65, 'kbd.levelHigh', 'Level high', 'Keyboard control', 'High notes. Down is louder; the middle changes nothing', TEXT.centre),
  { key: 'glide', label: 'Glide between notes', group: 'Portamento / glissando', section: 'common', place: X.GLIDE, offset: X.GLIDE, size: 1, options: [[0, 'Portamento'], [1, 'Off'], [2, 'Glissando']], help: 'Glissando moves in semitone steps', get: X.glideOf, set: (d, v) => { if (X.glideOf(d) !== v) X.setGlide(d, v); } },
  c(66, 'glideTime', 'Time', 'Portamento / glissando', 'Time for an octave; notes further apart take longer', TEXT.glide),
];
export const PARAMS = [...layer(1), ...layer(2), ...common, ...settingParams];
const inLayers = (keys) => [1, 2].flatMap((L) => keys.map((k) => `l${L}.${k}`));
export const SECTIONS = [{ key: 'layer1', label: 'Layer I' }, { key: 'layer2', label: 'Layer II' }, { key: 'common', label: 'Both layers' }, { key: 'settings', label: 'Program settings' }];
export const LAYOUT = [
  { group: 'VCO', rows: [{ label: '', keys: inLayers(['feet', 'square', 'saw']) }, { label: 'Pulse width and noise', keys: inLayers(['pwmSpeed', 'pwm', 'pw', 'noise']) }] },
  { group: 'VCF', rows: [{ label: 'Filters', keys: inLayers(['hpf', 'resH', 'lpf', 'resL']) }, { label: 'Envelope', keys: inLayers(['il', 'al', 'fa', 'fd', 'fr']) }] },
  { group: 'VCA', rows: [{ label: 'Sources', keys: inLayers(['vcf', 'sine']) }, { label: 'Envelope', keys: inLayers(['a', 'd', 's', 'r', 'level']) }] },
  { group: 'Pitch' }, { group: 'Sub oscillator', rows: [{ label: '', keys: ['lfo.wave'] }, { label: 'Speed and depths', keys: ['lfo.speed', 'lfo.vco', 'lfo.vcf', 'lfo.vca'] }] }, { group: 'Tone' }, { group: 'Touch response' }, { group: 'Keyboard control' }, { group: 'Portamento / glissando' },
  { group: 'Voices' }, { group: 'Controllers' }, { group: 'Slider ranges' },
];
const layerOf = (ps) => (ps[0]?.section === 'layer2' ? 'l2' : 'l1');
const LATER = 'Heard after Store and Play: the unit has no controller for these.';
export const GROUPS = {
  VCF: { envelope: (ps) => ({ keys: { attack: `${layerOf(ps)}.fa`, decay: `${layerOf(ps)}.fd`, release: `${layerOf(ps)}.fr` }, label: 'Filter envelope' }) },
  VCA: { envelope: (ps) => ({ keys: { attack: `${layerOf(ps)}.a`, decay: `${layerOf(ps)}.d`, sustain: `${layerOf(ps)}.s`, release: `${layerOf(ps)}.r` }, label: 'Volume envelope' }) },
  Voices: { note: 'Mono, Poly and Sustain mode change at once. The others are heard after Store and Play.' }, Controllers: { note: LATER }, 'Slider ranges': { note: LATER },
};
export const settingValue = setting;

// ------------------------------------------------------------------ the unit's own controls that no program holds
export const UNIT = { panel: 0, volume: 1, sustain: 2, tuning: 3 };
export function initUnit() { return Uint8Array.of(0, 127, 0, 0); }
