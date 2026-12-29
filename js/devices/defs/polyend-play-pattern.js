// Polyend Play and Play+: the Pattern page. A pattern is 16 tracks of 64 steps (1-8 samples, 9-16 MIDI); the page shows one track in the
// shared step grid, and one of its steps with lists and knobs. A step holds 22 values and which of them it sets (polyend-play-protocol.js).
import { parseNote } from '../../core/ui/stepgrid.js';
import * as T from './polyend-play-data.js';
import * as X from './polyend-play-protocol.js';

const { STEPS, TRACKS, VALUES } = X, NONE = -40000, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const number = (t) => { const n = Number(String(t).replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };

// ------------------------------------------------------------------ the samples of the project that is open: number -> name
let samples = new Map();
export const setSamples = (m) => { samples = m ?? new Map(); };
const three = (n) => String(n).padStart(3, '0'), sampleText = (v) => (samples.has(v) ? `${three(v)} ${samples.get(v)}` : `${three(v)}${samples.size ? ' Empty' : ''}`);

// ------------------------------------------------------------------ the values, as lanes and as controls
const MIDI_NAMES = { 1: 'Note length', 2: 'Cutoff CC', 3: 'Resonance CC', 4: 'Bit Depth CC', 5: 'Overdrive CC', 7: 'Delay Send CC', 8: 'Reverb Send CC', 13: 'Sample Attack CC', 14: 'Sample Decay CC' };
const SHORT = { 13: 'Attack (fade in)', 14: 'Decay (fade out)' };
export const labelOf = (t, i) => (X.isMidi(t) ? MIDI_NAMES[i] ?? T.MIDI[i][0] : SHORT[i] ?? T.AUDIO[i][0]);
const FOLDER = 15, MOVE = 21, NOTE = 6, SAMPLE = 9, CHORD = 10, DEVICE = 9;
const HELP = {
  0: 'From -inf dB to 12 dB', 2: 'Below the middle a low-pass filter, above it a high-pass', 16: 'What the repeats of the step do', 17: 'How many hits, over how many steps', 18: 'How often the step plays', 19: 'What the step does each time it plays: as it is, or with something random',
  20: 'Plays the step earlier or later, in 24ths of a step', [FOLDER]: 'The sample folder that the knob goes through on the unit', [MOVE]: 'The place of the Move knob. The unit keeps it with the step and does not use it when it plays',
};
const MIDI_HELP = { 0: '0-127', 1: 'In steps', [DEVICE]: 'Where the notes go', [CHORD]: 'With its layout: up or down an octave, without the fifth, or an inversion', 12: '-100 to 100', 15: 'Program change' };
const helpOf = (t, i) => (X.isMidi(t) ? MIDI_HELP[i] ?? (MIDI_NAMES[i] ? 'The controller number is on the Project page, for each output and channel' : i > 15 && i < MOVE ? HELP[i] : undefined) : HELP[i]);
const textOf = (t, i, v) => (!X.isMidi(t) && i === SAMPLE ? sampleText(v) : X.valueText(t, i, v));
/** The values with a list of names: [value, name]. */
function choices(d, t, i) {
  const [a, b] = X.rangeOf(d, t, i), all = () => Array.from({ length: b - a + 1 }, (_, k) => [a + k, textOf(t, i, a + k)]);
  if (X.isMidi(t)) return i === CHORD ? X.CHORDS : i === DEVICE || (i >= 16 && i <= 19) ? all() : null;
  return i === SAMPLE || (i >= 16 && i <= 19) || (i === FOLDER) ? (i === FOLDER ? [[-1, 'All'], ...Array.from({ length: 32 }, (_, k) => [k, String(k + 1)])] : all()) : null;
}
/** What the user types, in the unit's own terms. */
function read(d, t, i, text) {
  const x = String(text).trim(), [a, b] = X.rangeOf(d, t, i), n = number(i === 20 ? x.replace(/\s*\/.*$/, '') : x); if (!x || x === '-' || x === '.') return NONE;
  if (i === NOTE) { const v = parseNote(x, { octave: -1, max: b }); return v == null ? null : v; }
  const list = choices(d, t, i), low = x.toLowerCase(), hit = list?.find(([, name]) => name.toLowerCase() === low) ?? list?.find(([, name]) => name.toLowerCase().startsWith(low)); if (hit) return hit[0];
  if (list && !(!X.isMidi(t) && i === SAMPLE)) return n != null && list.some(([v]) => v === n) ? n : null;
  if (n == null) return X.isMidi(t) || i !== 1 || !/^c/i.test(x) ? null : 0;
  const to = (v) => clamp(Math.round(v), a, b);
  if (X.isMidi(t)) return i === 1 ? to(n * 60) : to(n);
  if (i === 0) { const k = clamp(Math.round(n), -89, 12), from = T.VOLUME_FROM; return k < -88 ? 0 : k < 0 ? from[k + 88] : k === 0 ? 7600 : k === 12 ? 10000 : Math.floor((from[k + 89] + from[k + 90]) / 2); }
  if (i === 1) return to((/l$/i.test(x) ? -Math.abs(n) : n) * 100);
  if (i === 2) return to((/^l/i.test(x) ? -Math.abs(n) : n) * 100);
  if (i === 10 || i === 11) return to(n * 327.67);
  return [4, 15, 16, 17, 18, 19, 20, MOVE, SAMPLE].includes(i) ? to(n) : to(n * 100);
}
const off = (t) => (X.isMidi(t) ? ORDER_MIDI : ORDER_AUDIO), group = (key, label, more) => ({ key, label, ...more });
const ORDER_AUDIO = [['notes', [6, 9, 0, 1]], ['sound', [2, 3, 5, 4, 7, 8, 10, 11, 13, 14, 12]], ['play', [16, 17, 18, 19, 20]], ['more', [15, 21]]];
const ORDER_MIDI = [['notes', [6, 0, 1, 10, 9]], ['sound', [2, 3, 13, 14, 8, 7, 5, 4, 12, 15]], ['play', [16, 17, 18, 19, 20]], ['more', [21]]];
const GROUPS = [group('notes', 'Notes'), group('sound', 'Sound'), group('play', 'Repeats, chance'), group('more', 'More', { folded: true })];
const RACK = [...new Set([...ORDER_AUDIO, ...ORDER_MIDI].flatMap(([, l]) => l))];

const lane = (d, t, i, steps, g) => {
  const [a, b] = X.rangeOf(d, t, i), none = a - 1, list = choices(d, t, i), index = list && i !== CHORD ? null : list;
  const toCell = (v) => (index ? index.findIndex(([x]) => x === v) : v - none - 1), fromCell = (v) => (index ? index[v][0] : v + none + 1);
  return {
    group: g, label: labelOf(t, i), kind: 'bar', steps, min: -1, max: index ? index.length - 1 : b - a, zero: -1, height: i === NOTE ? 44 : list ? 30 : 36, hint: helpOf(t, i), width: list ? 14 : 9,
    show: (v) => (v < 0 ? '' : textOf(t, i, fromCell(v))), parse: (x) => { const v = read(d, t, i, x); return v == null ? null : v === NONE ? -1 : toCell(v); },
  };
};
export const GRID = {
  wide: true, note: 'An empty cell: the step does not set the value. A value in an empty step turns the step on.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), t = X.shownTrack(data), steps = (k) => Array.from({ length: STEPS }, (_, s) => by.get(`s${s}${k}`));
    return {
      length: STEPS, end: X.head(data, t, 'length'), groups: GROUPS,
      lanes: [{ group: 'notes', label: 'Step', kind: 'bar', steps: steps('on'), min: 0, max: 1, zero: 0, height: 24, names: ['', 'On'], hint: 'Click: on or off. A new step starts with start values; one turned off loses its values' },
        ...off(t).flatMap(([g, list]) => list.map((i) => lane(data, t, i, steps(`v${i}`), g)))],
    };
  },
};
/** The number of a lane's cell: -1 where the step does not set the value, else from 0 (a chord: its place in the list). */
const cellOf = (d, t, s, i) => { const v = X.valueOf(d, t, s, i); return v == null ? -1 : X.isMidi(t) && i === CHORD ? X.CHORDS.findIndex(([x]) => x === v) : v - X.rangeOf(d, t, i)[0]; };
const valueAt = (d, t, i, c) => (X.isMidi(t) && i === CHORD ? X.CHORDS[c]?.[0] ?? 0 : c + X.rangeOf(d, t, i)[0]), lastCell = (d, t, i) => { const [a, b] = X.rangeOf(d, t, i); return X.isMidi(t) && i === CHORD ? X.CHORDS.length - 1 : b - a; };
const setCell = (d, t, s, i, c) => X.setValue(d, t, s, i, c < 0 ? null : valueAt(d, t, i, c));
const cells = Array.from({ length: STEPS }, (_, s) => [
  { key: `s${s}on`, label: `Step ${s + 1}`, group: 'Steps', offset: s * 49, size: 1, options: [[0, 'Off'], [1, 'On']], get: (d) => (X.stepOn(d, X.shownTrack(d), s) ? 1 : 0), set: (d, v) => (v ? X.turnOn : X.turnOff)(d, X.shownTrack(d), s) },
  ...RACK.map((i) => ({ key: `s${s}v${i}`, label: `Value ${i + 1} of step ${s + 1}`, group: 'Steps', offset: s * 49 + 2 * i, size: 2, min: -1, max: 255, get: (d) => cellOf(d, X.shownTrack(d), s, i), set: (d, v) => setCell(d, X.shownTrack(d), s, i, v),
    format: (v) => (v < 0 ? 'Not set' : String(v)), dynamic: (d) => { const t = X.shownTrack(d); return { label: `${labelOf(t, i)}, step ${s + 1}`, max: lastCell(d, t, i), format: (v) => (v < 0 ? 'Not set' : textOf(t, i, valueAt(d, t, i, v))) }; } })),
]).flat();

// ------------------------------------------------------------------ one step, with lists and knobs
const one = RACK.map((i) => ({
  key: `one${i}`, label: T.AUDIO[i][0], group: 'Step', offset: 0, size: 2, options: [[NONE, 'Not set']], control: 'list',
  get: (d) => X.valueOf(d, X.shownTrack(d), X.shownStep(d), i) ?? NONE, set: (d, v) => X.setValue(d, X.shownTrack(d), X.shownStep(d), i, v <= NONE ? null : v),
  dynamic: (d) => {
    const t = X.shownTrack(d), s = X.shownStep(d); if (!off(t).some(([, l]) => l.includes(i)) || !X.stepOn(d, t, s)) return { hidden: true };
    const list = choices(d, t, i), [a, b] = X.rangeOf(d, t, i), base = { label: labelOf(t, i), help: helpOf(t, i) };
    if (list) return { ...base, options: [[NONE, 'Not set'], ...list], control: 'list' };
    return { ...base, options: undefined, control: 'number', min: a - 1, max: b, format: (v) => (v < a ? 'Not set' : textOf(t, i, v)), parse: (x) => { const v = /^not/i.test(String(x).trim()) ? NONE : read(d, t, i, x); return v === NONE ? a - 1 : v; },
      get: (o) => X.valueOf(o, t, s, i) ?? a - 1, set: (o, v) => X.setValue(o, t, s, i, v < a ? null : v) };
  },
}));

// ------------------------------------------------------------------ the track, the pattern
const SPEEDS = [[0, 1], [1, 16], [1, 8], [1, 6], [1, 4], [1, 3], [1, 2], [2, 3], [1, 1], [3, 2], [2, 1], [3, 1], [4, 1], [6, 1], [8, 1]];
const speedText = ([n, m]) => (n ? `${n}/${m}` : 'Pads');
const speedOf = (d) => { const t = X.shownTrack(d), n = X.head(d, t, 'num'), m = X.head(d, t, 'den'); return SPEEDS.findIndex(([a, b]) => a === n && (b === m || !a)); };
const trackName = (d, t) => { const n = X.usedSteps(d, t); return `Track ${t + 1} (${X.isMidi(t) ? 'MIDI' : 'samples'}${n ? `, ${n} step${n > 1 ? 's' : ''}` : ''})`; };
const header = (key, label, k, more) => ({ key, label, group: 'Track', offset: 3136 + X.HEADER[k], size: 1, get: (d) => X.head(d, X.shownTrack(d), k), set: (d, v) => X.setHead(d, X.shownTrack(d), k, v), ...more });
export const PARAMS = [
  { key: 'track', label: 'Track', group: 'Track', offset: X.PATTERN_SIZE - 3, size: 1, relayout: true, control: 'list', options: Array.from({ length: TRACKS }, (_, t) => [t, `Track ${t + 1}`]), get: X.shownTrack, set: X.showTrack, dynamic: (d) => ({ options: Array.from({ length: TRACKS }, (_, t) => [t, trackName(d, t)]) }), help: 'The track shown on this page' },
  header('length', 'Track length', 'length', { min: 1, max: STEPS, control: 'knob', relayout: true, get: (d) => Math.max(1, X.head(d, X.shownTrack(d), 'length')) }),
  { key: 'speed', label: 'Track speed', group: 'Track', offset: 3138, size: 1, options: SPEEDS.map((x, i) => [i, speedText(x)]), get: speedOf, set: (d, v) => { const t = X.shownTrack(d), x = SPEEDS[v]; if (x) { X.setHead(d, t, 'num', x[0]); X.setHead(d, t, 'den', x[1]); } },
    dynamic: (d) => (speedOf(d) < 0 ? { options: [[-1, `${X.head(d, X.shownTrack(d), 'num')}/${X.head(d, X.shownTrack(d), 'den')}`], ...SPEEDS.map((x, i) => [i, speedText(x)])] } : {}), help: 'Pads: the pads play the steps' },
  header('mode', 'Play mode', 'mode', { control: 'list', options: T.MODES.map((n, i) => [i, n]) }),
  header('swing', 'Track swing', 'swing', { min: 25, max: 75, control: 'knob', format: (v) => `${v} %`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n), 25, 75); } }),
  { key: 'tempo', label: 'Tempo', group: 'Track', offset: 50544, size: 4, min: 100, max: 4000, control: 'knob', get: (d) => Math.round(X.tempoOf(d) * 10), set: (d, v) => { if (Math.round(X.tempoOf(d) * 10) !== v) X.setTempo(d, v / 10); }, format: (v) => `${v / 10} BPM`, parse: (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * 10), 100, 4000); }, help: 'The tempo of the pattern, for all its tracks' },
  ...cells,
  { key: 'step', label: 'Step', group: 'Step', offset: X.PATTERN_SIZE - 1, size: 1, relayout: true, control: 'list', options: Array.from({ length: STEPS }, (_, s) => [s, `Step ${s + 1}`]), get: X.shownStep, set: X.showStep, dynamic: (d) => ({ options: Array.from({ length: STEPS }, (_, s) => [s, `Step ${s + 1}${X.stepOn(d, X.shownTrack(d), s) ? ' (on)' : ''}`]) }), help: 'The step shown in this card' },
  { key: 'oneOn', label: 'On', group: 'Step', offset: 44, size: 1, relayout: true, options: [[0, 'Off'], [1, 'On']], get: (d) => (X.stepOn(d, X.shownTrack(d), X.shownStep(d)) ? 1 : 0), set: (d, v) => (v ? X.turnOn : X.turnOff)(d, X.shownTrack(d), X.shownStep(d)) },
  ...one,
];
export const LAYOUT = [{ group: 'Track' }, { group: 'Steps' }, { group: 'Step' }];
export const INFO = { Steps: GRID, Step: { wide: true, note: 'The same values for one step, with lists. Not set: the step leaves the value as it is.' } };
export { VALUES };
