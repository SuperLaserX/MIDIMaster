// Polyend Play and Play+: the pages of a project's settings and of the unit's global settings. Names, lists, ranges and texts are the
// units' (polyend-play-data.js); the structure is in polyend-play-protocol.js.
import * as T from './polyend-play-data.js';
import * as X from './polyend-play-protocol.js';

const { P, G, EFFECTS } = X, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const number = (t) => { const n = Number(String(t).replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };
const FULL = 32767, float = (v) => Math.fround(v);
/** The texts of the unit's own menus. */
export const FORMATS = {
  pct: (v) => String(Math.round((v * 100) / FULL)), eq: (v) => `${X.fixed(Math.floor((v + 32768) / 689) * 0.25 - 11.75, 2)} dB`, ratio: (v) => float(0.5 + v * float(1.5259254723787308e-5)).toFixed(3), hz: (v) => `${v} Hz`,
  attack: (v) => `${X.fixed(float(v * float(0.001)), 2)} ms`, ms: (v) => `${v} ms`, side: (v) => (v < 0 ? 'Not selected' : `Track ${v + 1}`), poly: (v) => (v > 0 ? String(v) : 'Synth Off'),
  gain: (v) => (v <= -96 ? 'Off' : `${Math.round(v)} dB`), pan: (v) => (v === 0 ? 'Center' : `${Math.abs(Math.trunc(v))}${v > 0 ? 'R' : 'L'}`),
};
const range = (a, b, s = 1) => Array.from({ length: Math.floor((b - a) / s) + 1 }, (_, i) => a + i * s);
export const FORMAT_CHECKS = { pct: range(0, FULL, 41), eq: range(-32768, FULL, 83), ratio: range(0, FULL, 97), hz: range(0, 22000, 1000), attack: range(50, 10000, 7), ms: range(5, 5000, 555), side: range(-1, 7), poly: range(0, 8), gain: range(-96, 12), pan: range(-100, 100) };
export const folderAsStep = (v) => (v < 0 ? String(v) : v ? `+${v}` : '~');

// ------------------------------------------------------------------ controls over the structure
const at4 = (at) => ({ offset: at, size: 4, get: (d) => X.int(d, at), set: (d, v) => X.setInt(d, at, v) }), at1 = (at) => ({ offset: at, size: 1, get: (d) => d[at], set: (d, v) => { d[at] = v; } });
const listed = (names) => ({ options: names.map((n, i) => [i, n]) });
const real = (at, more) => ({ offset: at, size: 4, get: (d) => Math.round(X.float(d, at)), set: (d, v) => { if (Math.round(X.float(d, at)) !== v) X.setFloat(d, at, v); }, ...more });
const knob = (min, max, format, scale = 1) => ({ min, max, control: 'knob', bipolar: min < 0 && max > 0, format, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * scale), min, max); } });
const onOff = listed(['Off', 'On']);

// ------------------------------------------------------------------ the project
const FROM_PRESETS = 'The four presets bring their values. Turn on Own values to change them one by one.';
/** Start values of our own for own effect values: a room, an echo, everything flat, a light limiter. */
const OWN_START = { reverb: [12000, 12000, 16000, 3000], delay: [6, 11000, 0, 0, 1000], sound: [0, 0, 0, 0, 0, 0, 0], limiter: [5000, 50, 0, -1] };
export function setOwn(d, on) { d[P.own] = on ? 1 : 0; d[P.own + 1] = on ? 1 : 0; if (on) for (const [k, [at]] of Object.entries(EFFECTS)) OWN_START[k].forEach((v, i) => X.setInt(d, at + 4 * i, v)); }
/** Another preset: the unit takes the values of all four from its presets when it loads the project. */
const preset = (key, label, at, names) => ({ key, label, group: 'Effects', ...at4(at), ...listed(names), relayout: true, set: (d, v) => { if (X.int(d, at) === v) return; X.setInt(d, at, v); d[P.own] = 0; }, help: 'A new preset takes the place of own values, for all four effects' });
const own = (group, key, i, label, how, help) => ({ key: `${key}${i}`, label, group, ...at4(EFFECTS[key][0] + 4 * i), ...how, help, dynamic: (d) => ({ hidden: !X.hasOwn(d) }) });
const pct = () => knob(0, FULL, (v) => `${FORMATS.pct(v)} %`, FULL / 100), eq = () => ({ ...knob(-32768, FULL, FORMATS.eq), parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round((n + 11.75) * 4) * 689 - 32768, -32768, FULL); } });
export const MODELS = ['ACD', 'FAT', 'VAP', 'WTFM', 'PERC', 'DIRT'];
const SYNTHS = 3, synthAt = (k) => P.synths + 48 * k;
export const SYNTH_AT = synthAt;
const { isPlusProject } = X;
const synth = (k) => {
  const o = synthAt(k), group = `Synth ${k + 1}`, plus = { section: 'midi', dynamic: (d) => ({ hidden: !isPlusProject(d) }) };
  return [
    { key: `syn${k}model`, label: 'Model', group, ...at4(o + 8), ...listed(MODELS), ...plus, help: 'The kind of synthesizer. It belongs to the patch: change both with Use in a project on the Patch page' },
    { key: `syn${k}poly`, label: 'Polyphony', group, ...at4(o + 4), ...knob(0, 8, FORMATS.poly), ...plus, help: 'How many notes at once. The unit gives fewer when its power is used up' },
    { key: `syn${k}gain`, label: 'Gain', group, ...real(o, knob(-96, 12, FORMATS.gain)), ...plus }, { key: `syn${k}pan`, label: 'Panning', group, ...real(o + 12, knob(-100, 100, FORMATS.pan)), ...plus },
  ];
};
const CC_DEVICES = X.DEVICES.slice(0, 32);
export const PROJECT_PARAMS = [
  { key: 'tempo', label: 'Tempo', group: 'Project', ...real(P.tempo, {}), get: (d) => Math.round(10 * X.float(d, P.tempo)), set: (d, v) => { if (Math.round(10 * X.float(d, P.tempo)) !== v) X.setFloat(d, P.tempo, v / 10); }, ...knob(100, 4000, (v) => `${v / 10} BPM`, 10), help: 'A pattern has a tempo of its own as well' },
  { key: 'pattern', label: 'Pattern', group: 'Project', ...at4(P.pattern), options: Array.from({ length: 128 }, (_, i) => [i, `Pattern ${i + 1}`]), control: 'list', help: 'The pattern shown when the project opens' },
  { key: 'scaleFilter', label: 'Scale filter', group: 'Scale', ...at1(P.scaleFilter), ...onOff, help: 'On: only notes and chords of the scale' }, { key: 'scale', label: 'Scale type', group: 'Scale', ...at4(P.scale), ...listed(T.SCALES), control: 'list' }, { key: 'root', label: 'Root note', group: 'Scale', ...at4(P.root), ...listed(X.ROOTS) },
  preset('reverb', 'Reverb', P.reverb, T.REVERB), preset('delay', 'Delay', P.delay, T.DELAY), preset('sound', 'Sound', P.sound, T.SOUND), preset('limiter', 'Limiter', P.limiter, T.LIMITER),
  { key: 'saturation', label: 'Saturation', group: 'Effects', ...at4(P.saturation), ...listed(T.SATURATION), dynamic: (d) => (isPlusProject(d) ? {} : { options: T.SATURATION.map((n, i) => [i, i === 5 ? 'PolyendPlay' : n]) }) },
  { key: 'threshold', label: 'Limiter threshold', group: 'Effects', ...at4(P.threshold), ...knob(-92, 0, (v) => `${v} dB`) },
  { key: 'own', label: 'Own values', group: 'Effects', offset: P.own, size: 1, ...onOff, relayout: true, get: (d) => (X.hasOwn(d) ? 1 : 0), set: (d, v) => { if (v !== (X.hasOwn(d) ? 1 : 0)) setOwn(d, v); }, help: 'On: every value of the four effects, from start values of this editor. Off: the values of the presets' },
  own('Reverb', 'reverb', 0, 'Damping', pct()), own('Reverb', 'reverb', 1, 'Size', pct()), own('Reverb', 'reverb', 2, 'Diffusion', pct()), own('Reverb', 'reverb', 3, 'Predelay', pct()),
  own('Delay', 'delay', 0, 'Sync rate', listed(T.RATES), 'Beats'), own('Delay', 'delay', 1, 'Feedback', pct()), own('Delay', 'delay', 2, 'Ping pong', onOff), own('Delay', 'delay', 3, 'Ping pong ratio', { ...knob(0, FULL, FORMATS.ratio), parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round((n - 0.5) * 2 * FULL), 0, FULL); } }), own('Delay', 'delay', 4, 'Filter frequency', knob(0, 22000, FORMATS.hz)),
  ...['EQ 115 Hz', 'EQ 330 Hz', 'EQ 990 Hz', 'EQ 3000 Hz', 'EQ 9900 Hz'].map((n, i) => own('Sound', 'sound', i, n, eq())), own('Sound', 'sound', 5, 'Bass boost', pct()), own('Sound', 'sound', 6, 'Space', knob(0, 8, String)),
  own('Limiter', 'limiter', 0, 'Attack', knob(50, 10000, FORMATS.attack, 1000)), own('Limiter', 'limiter', 1, 'Release', knob(5, 5000, FORMATS.ms)), own('Limiter', 'limiter', 2, 'Sidechain', onOff), own('Limiter', 'limiter', 3, 'Sidechain track', { options: [[-1, 'Not selected'], ...Array.from({ length: 8 }, (_, i) => [i, `Track ${i + 1}`])] }),
  { key: 'clockIn', label: 'Clock in', group: 'MIDI', section: 'midi', ...at1(P.clockIn), ...listed(T.CLOCK_IN) }, { key: 'transportIn', label: 'Transport in', group: 'MIDI', section: 'midi', ...at1(P.transportIn), ...listed(T.MIDI_IN) },
  { key: 'clockOut', label: 'Clock out', group: 'MIDI', section: 'midi', ...at1(P.clockOut), ...listed(T.MIDI_OUT) }, { key: 'transportOut', label: 'Transport out', group: 'MIDI', section: 'midi', ...at1(P.transportOut), ...listed(T.MIDI_OUT) },
  { key: 'notesIn', label: 'Notes in', group: 'MIDI', section: 'midi', ...at1(P.notesIn), ...listed(T.MIDI_IN) }, { key: 'notesInChannel', label: 'Notes in channel', group: 'MIDI', section: 'midi', ...at4(P.notesInChannel), ...listed(T.IN_CHANNEL) },
  ...Array.from({ length: SYNTHS }, (_, k) => synth(k)).flat(),
  ...CC_DEVICES.flatMap((name, c) => T.CCS.map((n, i) => ({ key: `cc${c}.${i}`, label: n.replace('CC ', ''), group: name, section: c < 16 ? 'jack' : 'usb', ...at1(P.ccs + 8 * c + i), min: 0, max: 127, control: 'number', help: `The controller number that ${n} sends` }))),
].map((p) => ({ section: 'project', ...p }));
export const PROJECT_SECTIONS = [{ key: 'project', label: 'Project' }, { key: 'midi', label: 'MIDI, synths' }, { key: 'jack', label: 'Controllers, jack' }, { key: 'usb', label: 'Controllers, USB' }];
export const PROJECT_LAYOUT = ['Project', 'Scale', 'Effects', 'Reverb', 'Delay', 'Sound', 'Limiter', 'MIDI', 'Synth 1', 'Synth 2', 'Synth 3', ...CC_DEVICES].map((group) => ({ group }));
export const PROJECT_INFO = { Effects: { note: FROM_PRESETS } };
/** The names of the page: the project, and on a Play+ the patches of its synths (the patches are files of their own: polyend-play-patches.js). */
export const projectName = (d) => X.textAt(d, P.name, 32);

// ------------------------------------------------------------------ global settings
const TEMPLATE_CHANNELS = X.DEVICES, TEMPLATE_NOTES = ['From Template', ...X.ROOTS.map((n) => `${n}4`)];
const template = (label, i, names) => ({ key: `tpl${i}`, label, group: 'Fill for the Tracker', ...at4(G.template + 4 * i), ...listed(names), control: 'list' });
export const GLOBAL_PARAMS = [
  { key: 'volume', label: 'Master volume', group: 'Unit', ...at4(G.volume), ...knob(0, 128, X.masterText), parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round((n + 51.5) * 2) + 1, 0, 128); } },
  { key: 'view', label: 'View layout', group: 'Unit', ...at4(G.view), ...listed(T.VIEWS), help: 'How the pads show notes' }, { key: 'brightness', label: 'Grid brightness', group: 'Unit', ...at4(G.brightness), ...listed(T.BRIGHTNESS) },
  { key: 'doubleTap', label: 'Knob double tap', group: 'Unit', ...at1(G.doubleTap), ...onOff }, { key: 'preview', label: 'Knob preview', group: 'Unit', ...at1(G.preview), ...listed(T.PREVIEW), help: 'When a turned knob plays the step' },
  { key: 'variations', label: 'Variation page', group: 'Unit', ...at4(G.variations), ...listed(T.VARIATIONS) },
  { key: 'quantize', label: 'Quantize recording', group: 'Recording', ...at1(G.quantize), ...onOff }, { key: 'overdub', label: 'Overdub recording', group: 'Recording', ...at1(G.overdub), ...onOff },
  ...['Kick', 'Snare', 'HiHat', 'Synth', 'Bass'].map((n, i) => template(`${n} channel`, i, TEMPLATE_CHANNELS)), ...['Kick', 'Snare', 'HiHat'].map((n, i) => template(`${n} note`, 5 + i, TEMPLATE_NOTES)),
];
export const GLOBAL_LAYOUT = ['Unit', 'Recording', 'Fill for the Tracker'].map((group) => ({ group }));
