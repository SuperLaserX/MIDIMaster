// Polyend Synth: the pages of a scene (Scene, Sequences, Chords, Effects) and of the unit's settings, as the editor's controls. The files
// themselves: polyend-synth-scene-protocol.js; opening and saving them: polyend-synth-scenes.js. Names, ranges and steps are the unit's.
import { parseNote } from '../../core/ui/stepgrid.js';
import * as X from './polyend-synth-protocol.js';
import * as Q from './polyend-synth-scene-protocol.js';
import { effectParams, engineLabel } from './polyend-synth-sound.js';

const { valueAt, setAt } = Q, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), list = (names, from = 0) => names.map((n, i) => [i + from, n]), three = [0, 1, 2];
const number = (t) => { const n = Number(String(t).replace(',', '.').replace(/[^0-9.+-]/g, '')); return String(t).trim() && Number.isFinite(n) ? n : null; };
const into = (a, b, by = 1) => (t) => { const n = number(t); return n == null ? null : clamp(Math.round(n * by), a, b); };
const pct = (min, max) => ({ control: 'knob', min, max, format: (v) => `${v} %`, parse: into(min, max) });
/** A control for a whole number of a record. */
const whole = (R, key, label, group, path, more) => { const r = R.at(...path); return { key, label, group, offset: r.at, size: 4, get: (d) => valueAt(d, r), set: (d, v) => setAt(d, r, v), ...more }; };
/** A level in dB, in tenths, as the unit shows it: its lowest, -90 dB, is silent. */
const level = (R, key, label, group, path, top, more) => {
  const r = R.at(...path), get = (d) => { const v = valueAt(d, r); return clamp(Math.round(v * 10), -900, top * 10); };
  return { key, label, group, offset: r.at, size: 4, control: 'knob', min: -900, max: top * 10, get, set: (d, v) => { if (get(d) !== v) setAt(d, r, v <= -900 ? Q.OFF : v / 10); }, format: (v) => `${v / 10} dB`, parse: (t) => (/off|inf/i.test(t) ? -900 : into(-900, top * 10, 10)(t)), help: '-90 dB is off', ...more };
};
const noteParse = (t) => parseNote(t, { octave: -1, max: 127 }), NONE = -1;

// ------------------------------------------------------------------ scales and chords
const NOTES = list(Q.NOTE), SCALE_LIST = list(Q.SCALES.map(([n]) => n)), OWN = 100;
const scaleOf = (m) => { const k = Q.SCALES.findIndex(([, x]) => x === m); return k < 0 ? OWN : k; };
/** A scale as a list; get and set work with its 12 bits. */
const scale = (key, label, group, at, get, set, more) => ({
  key, label, group, offset: at, size: 1, control: 'list', options: SCALE_LIST, get: (d) => scaleOf(get(d)), set: (d, v) => { if (v !== OWN) set(d, Q.SCALES[v][1]); },
  dynamic: (d) => ({ options: scaleOf(get(d)) === OWN ? [...SCALE_LIST, [OWN, 'Own notes']] : SCALE_LIST }), ...more,
});
const maskAt = (r) => [(d) => { const m = valueAt(d, r); return m[0] | (m[1] & 15) << 8; }, (d, v) => setAt(d, r, Uint8Array.of(v & 255, v >> 8 & 15, 0, 0, 0, 0, 0, 0))];
const CHORD_LIST = list(Q.CHORDS.map(([n]) => (n === 'None' ? 'Single note' : n)));
const spread = (l, base) => [Math.min(0, ...l.map((n) => n - base)), Math.max(0, ...l.map((n) => n - base))];
/** The base note of a chord: moving it moves the whole chord, as far as all its notes stay between C-1 and G9. */
export const moveChord = (c, base) => { const l = Q.notesOf(c.bits, c.base), [lo, hi] = spread(l, c.base); return { base: clamp(base, -lo, 127 - hi), bits: c.bits }; };
export const setChord = (c, k) => { const base = c.base || 60, l = Q.CHORDS[k][1], up = Math.max(0, ...l); return { base: Math.min(base, 127 - up), bits: Q.bitsOf(l, 0) }; };
export function setNote(c, k, n) { // note k of the chord, from the lowest; -1 takes it out
  const l = Q.notesOf(c.bits, c.base); if (k < l.length) l.splice(k, 1); if (n >= 0) l.push(n);
  const base = l.length && !Q.notesOf(c.bits, c.base).length ? n : c.base, keep = l.filter((x) => x - base >= -64 && x - base < 64); return { base, bits: Q.bitsOf(keep, base) };
}
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Controls of one chord. get(d) -> { bits, base }; put(d, chord). */
function chord(key, group, at, get, put, { notes = 8, base = true, hide = () => false, empty = true } = {}) {
  const size = 1, put2 = (d, c) => { const o = get(d); if (o.base !== c.base || !same(o.bits, c.bits)) put(d, c); }, types = empty ? CHORD_LIST : CHORD_LIST.slice(1), hidden = (d) => hide(d);
  return [
    ...(base ? [{ key: `${key}Base`, label: 'Base note', group, offset: at, size, min: 0, max: 127, control: 'number', get: (d) => clamp(get(d).base, 0, 127), set: (d, v) => put2(d, moveChord(get(d), v)), format: Q.noteName, parse: noteParse, dynamic: (d) => { const c = get(d), l = Q.notesOf(c.bits, c.base), [lo, hi] = spread(l, c.base); return { hidden: hidden(d) || !l.length, min: -lo, max: 127 - hi }; }, help: 'Moves the whole chord' }] : []),
    { key: `${key}Chord`, label: 'Chord', group, offset: at, size, control: 'list', relayout: true, options: types, get: (d) => { const c = get(d), k = Q.chordOf(c.bits, c.base); return k < 0 ? OWN : k; }, set: (d, v) => { const c = get(d); if (v !== OWN && v !== Q.chordOf(c.bits, c.base)) put(d, setChord(c, v)); },
      dynamic: (d) => { const c = get(d), k = Q.chordOf(c.bits, c.base); return { hidden: hidden(d), options: k < 0 ? [...types, [OWN, 'Own notes']] : k === 0 && !empty ? CHORD_LIST : types }; } },
    ...Array.from({ length: notes }, (_, k) => ({
      key: `${key}Note${k}`, label: `Note ${k + 1}`, group, offset: at, size, min: NONE, max: 127, control: 'number', relayout: true, lineStart: k === 0, get: (d) => { const c = get(d); return Q.notesOf(c.bits, c.base)[k] ?? NONE; }, set: (d, v) => { const c = get(d); if ((Q.notesOf(c.bits, c.base)[k] ?? NONE) !== v) put(d, setNote(c, k, v)); },
      format: (v) => (v < 0 ? 'None' : Q.noteName(v)), parse: (t) => (/^(none|-)?$/i.test(String(t).trim()) ? NONE : noteParse(t)), dynamic: (d) => { const c = get(d); return { hidden: hidden(d) || k > Q.notesOf(c.bits, c.base).length }; },
    })),
  ];
}

// ------------------------------------------------------------------ the scene
const S = Q.SETTINGS, SYNTH = three.map((k) => `Synth ${k + 1}`), SENDS = ['Modulation FX send', 'Delay send', 'Reverb send'];
let patches = []; // the patches of the card that is open: [engine number, name]
export function setPatches(items) { patches = (items ?? []).map((k) => [X.ENGINES.find((e) => e.name === k.folder.toUpperCase())?.id, k.name]).filter(([e, n]) => e && n.length < 32); }
const LAYOUTS = ['1 bottom left, 2 top left, 3 right', '1 left, 2 middle, 3 right', '1 top row, 2 rows 2 and 3, 3 rows 4 and 5', '1 two columns, 2 five, 3 five', '1 one column, 2 seven, 3 four', '1 top row, 2 left, 3 right',
  '1 left, 2 its top row, 3 right', '1 bottom row, 2 left, 3 right', '1 rows 1 to 3, 2 row 4, 3 row 5', 'Synth 1 only', 'Synth 2 only', 'Synth 3 only', '1 and 2 together left, 3 right', 'All three together'];
const MODES = ['Note', 'Chord scale', 'Chord', 'Chord pack', 'Follower'];
const engineAt = (d, k) => valueAt(d, S.at('slot', k, 'engine')), voices = (d, k) => valueAt(d, S.at('slot', k, 'voices'));
const layoutOf = (d) => valueAt(d, S.at('layout')), hasPads = (d, k) => Q.GRIDS[layoutOf(d)]?.some(([, , , , m]) => m >> k & 1), fullGrid = (d) => { const l = layoutOf(d); return (l >= 9 && l <= 11) || l === 13; };
const zone = (k) => { const at = (f) => S.at('zones', 'zone', k, f), hide = (d) => !hasPads(d, k) || fullGrid(d), group = `Pads of synth ${k + 1}`; return [
  whole(S, `zone${k}mode`, 'Pads play', group, ['zones', 'zone', k, 'mode'], { options: list(MODES), relayout: true, dynamic: (d) => ({ hidden: hide(d) }), help: 'The unit writes Ch Scale and Ch Pack for the chord scale and the chord pack' }),
  whole(S, `zone${k}step`, 'Next row', group, ['zones', 'zone', k, 'step'], { options: [[0, 'Wrap'], ...Array.from({ length: 11 }, (_, i) => [i + 1, `Row+${i + 1}`])], control: 'list', dynamic: (d) => ({ hidden: hide(d) }), help: 'How much higher each row starts. Wrap: where the row below ends' }),
  ...chord(`zone${k}`, group, at('base').at, (d) => ({ bits: Uint8Array.from(valueAt(d, at('notes'))), base: valueAt(d, at('base')) }), (d, c) => { setAt(d, at('notes'), c.bits); setAt(d, at('base'), c.base); }, { notes: 6, empty: false, hide: (d) => hide(d) })
    .map((p) => (p.key.endsWith('Base') ? { ...p, label: 'Lowest note', help: undefined } : { ...p, dynamic: (d) => { const v = p.dynamic(d); return { ...v, hidden: v.hidden || ![1, 2].includes(valueAt(d, at('mode'))) }; } })),
]; };
const program = (k) => {
  const n = S.at('program', k, 'name'), e = S.at('program', k, 'engine'), now = (d) => { const name = valueAt(d, n), id = Q.isThere(d, e) ? valueAt(d, e) : 0; return name ? [id, name] : null; };
  const at = (d) => { const x = now(d); if (!x) return 0; const i = patches.findIndex(([a, b]) => a === x[0] && b === x[1]); return i < 0 ? patches.length + 1 : i + 1; }, text = ([a, b]) => `${b}${Q.engineName(a) ? ` [${Q.engineName(a)}]` : ''}`;
  return { key: `program${k}`, label: `Program ${k}`, group: 'Program changes', section: 'programs', offset: n.at, size: 1, control: 'list', options: [[0, 'None']], get: at,
    set: (d, v) => { if (v === at(d) || v > patches.length) return; const x = patches[v - 1]; setAt(d, n, x?.[1] ?? ''); if (x) setAt(d, e, x[0]); else { setAt(d, e, 0); d[e.flags[0]] = 0; } },
    dynamic: (d) => { const x = now(d); return { options: [[0, 'None'], ...patches.map((p, i) => [i + 1, text(p)]), ...(x && at(d) > patches.length ? [[patches.length + 1, text(x)]] : [])] }; } };
};
const tempo = S.at('tempo');
export const SCENE_PARAMS = [
  { key: 'tempo', label: 'Tempo', group: 'Scene', offset: tempo.at, size: 4, control: 'knob', min: 100, max: 4000, get: (d) => Math.round(valueAt(d, tempo) * 10), set: (d, v) => { if (Math.round(valueAt(d, tempo) * 10) !== v) setAt(d, tempo, v / 10); }, format: (v) => `${v / 10} BPM`, parse: into(100, 4000, 10) },
  whole(S, 'swing', 'Swing', 'Scene', ['swing'], pct(25, 75)),
  ...three.flatMap((k) => [
    { key: `patch${k}`, label: 'Patch', group: SYNTH[k], offset: S.at('slot', k, 'name').at, size: 1, control: 'list', options: [[0, '']], get: () => 0, set: () => {}, dynamic: (d) => ({ options: [[0, `${valueAt(d, S.at('slot', k, 'name')) || 'Unnamed'} [${Q.engineName(engineAt(d, k))}]`]] }), help: 'Put another patch here with Use in the scene, on the Patch page' },
    whole(S, `voices${k}`, 'Voices', SYNTH[k], ['slot', k, 'voices'], { control: 'number', min: 1, max: 8, relayout: true, set: (d, v) => setAt(d, S.at('slot', k, 'voices'), clamp(v, 1, mostVoices(d, k))), dynamic: (d) => ({ max: Math.max(voices(d, k), mostVoices(d, k)) }), help: 'The three synths share 8 voices. PMD takes 2 at most' }),
    whole(S, `ownSwing${k}`, 'Swing', SYNTH[k], ['ownSwing', k], { control: 'knob', min: 24, max: 75, format: (v) => (v === 24 ? 'As the scene' : `${v} %`), parse: (t) => (/scene|global/i.test(t) ? 24 : into(25, 75)(t)) }),
    whole(S, `mapping${k}`, 'Pad mapping', SYNTH[k], ['slot', k, 'pads', 'mapping'], { options: list(['Off', 'White keys', 'All']), help: 'Lets the keys of a MIDI keyboard play the pads' }),
    whole(S, `mapBase${k}`, 'Mapping base note', SYNTH[k], ['slot', k, 'pads', 'base'], { control: 'number', min: 0, max: 119, format: Q.noteName, parse: (t) => parseNote(t, { octave: -1, max: 119 }) }),
  ]).map((p) => ({ section: 'scene', ...p })),
  ...three.flatMap((k) => { const pan = S.at('mixer', k, 'pan'), of = (d) => Math.round(valueAt(d, pan) * 100); return [
    level(S, `volume${k}`, 'Volume', SYNTH[k], ['mixer', k, 'volume'], 12),
    { key: `pan${k}`, label: 'Pan', group: SYNTH[k], offset: pan.at, size: 4, control: 'knob', bipolar: true, min: -100, max: 100, get: of, set: (d, v) => { if (of(d) !== v) setAt(d, pan, v / 100); }, format: (v) => (v ? `${v < 0 ? 'L' : 'R'}${Math.abs(v)}` : 'C'), parse: (t) => { const n = number(t); return n == null ? (/^c/i.test(t) ? 0 : null) : clamp(Math.round(/^\s*l/i.test(t) ? -Math.abs(n) : n), -100, 100); } },
    ...SENDS.map((n, j) => level(S, `send${k}${j}`, n, SYNTH[k], ['mixer', k, 'send', j], 0)),
  ]; }).map((p) => ({ section: 'mixer', ...p })),
  ...[[0, 1, 'Modulation FX to delay'], [0, 2, 'Modulation FX to reverb'], [1, 2, 'Delay to reverb']].map(([a, b, n], i) => ({ section: 'mixer', ...level(S, `fx${i}`, n, 'Between the effects', ['fx', a, 'send', b], 0) })),
  ...[whole(S, 'layout', 'Layout', 'Grid', ['layout'], { control: 'list', options: list(LAYOUTS), relayout: true, help: 'Which of the 60 pads play which synth. Row 1 is the top row' }), whole(S, 'root', 'Root', 'Grid', ['root'], { options: NOTES }), scale('scale', 'Scale', 'Grid', S.at('scale').at, (d) => valueAt(d, S.at('scale')), (d, v) => setAt(d, S.at('scale'), v)), ...three.flatMap(zone)].map((p) => ({ section: 'pads', ...p })),
  ...Array.from({ length: 8 }, (_, k) => program(k)),
].map((p) => ({ section: 'scene', ...p }));
/** The voices a synth can have beside the others. */
export function mostVoices(d, k) { const rest = three.filter((j) => j !== k).reduce((n, j) => n + voices(d, j), 0); return clamp(8 - rest, 1, engineAt(d, k) === 6 ? 2 : 8); }
export const SCENE_SECTIONS = [{ key: 'scene', label: 'Synths' }, { key: 'mixer', label: 'Mixer' }, { key: 'pads', label: 'Pads' }, { key: 'programs', label: 'Program changes' }];
export const SCENE_LAYOUT = ['Scene', ...SYNTH, 'Between the effects', 'Grid', ...three.map((k) => `Pads of synth ${k + 1}`), 'Program changes'].map((group) => ({ group }));
export const SCENE_INFO = { 'Program changes': { wide: true, note: 'The patch that each program change loads. The list shows the patches of the open card.' }, Grid: { note: 'In a layout with one synth on all pads, or all three together, the unit has no choices for single synths.' } };
export const sceneName = (d) => valueAt(d, S.at('name'));

// ------------------------------------------------------------------ the three sequences
const R = Q.SEQ, ONE = R.size, SEQ_SHOWN = 3 * ONE, STEP_SHOWN = SEQ_SHOWN + 1;
export const SEQ_BYTES = 3 * ONE + 2, seqPart = (d, k) => d.subarray(k * ONE, (k + 1) * ONE);
export const initSequences = () => { const d = new Uint8Array(SEQ_BYTES); for (const k of three) d.set(Q.initSeq(), k * ONE); return d; };
const now = (d) => d.subarray(d[SEQ_SHOWN] * ONE, (d[SEQ_SHOWN] + 1) * ONE), g = (d, ...p) => valueAt(now(d), R.at(...p)), s = (d, v, ...p) => setAt(now(d), R.at(...p), v);
const inSeq = (key, label, group, path, more) => ({ ...whole(R, key, label, group, path, more), get: (d) => g(d, ...path), set: (d, v) => s(d, v, ...path), ...(more.get ? { get: more.get } : {}), ...(more.set ? { set: more.set } : {}) });
const ORDERS = ['Up', 'Down', 'Play order', 'Random', 'Chord', 'Dyad', 'Triad', 'Inside out', 'Outside in', 'Up down', 'Down up', 'Weave', 'Return', 'Double return'];
const stepChord = (d, i) => ({ bits: Uint8Array.from(g(d, 'seq', 'step', i, 'notes')), base: g(d, 'seq', 'step', i, 'base') }), hasNotes = (d, i) => g(d, 'seq', 'step', i, 'notes').some(Boolean);
/** Put a chord into a step. A step that was empty starts with the unit's start values; the sequence grows up to it. */
export function putStep(d, i, c) {
  const was = hasNotes(d, i), on = c.bits.some(Boolean); s(d, c.bits, 'seq', 'step', i, 'notes'); s(d, on ? c.base : 0, 'seq', 'step', i, 'base');
  if (on && !was) for (const [k, v] of Object.entries(Q.NEW_STEP)) s(d, v, 'seq', 'step', i, k); if (!on) for (const k of ['length', 'velocity', 'shift']) s(d, 0, 'seq', 'step', i, k);
  if (on && g(d, 'seq', 'count') <= i) s(d, i + 1, 'seq', 'count');
}
const rateList = Q.RATES, steps24 = (v) => `${Math.round((v / 24) * 100) / 100}`, STEP_VALUES = {
  velocity: ['Velocity', 0, 127, String, into(0, 127)], length: ['Length', 1, 255, steps24, into(1, 255, 24), 'In steps; 0.96 is a new step'], shift: ['Timing', -11, 11, (v) => (v > 0 ? `+${v}` : String(v)), into(-11, 11), 'Earlier or later, in 24ths of a step. Empty: on time'],
};
/** The lowest cell value: one below the range stands for an empty step; the timing has none, its middle is on time. */
const none = (k) => STEP_VALUES[k][1] - (k === 'shift' ? 0 : 1);
const at = R.at('seq', 'step', 0), cells = Array.from({ length: Q.STEPS }, (_, i) => {
  const c = (key, label, min, max, get, set) => ({ key: `s${i}${key}`, label: `${label}, step ${i + 1}`, group: 'Steps', offset: at.at + i * at.size, size: 1, min, max, get, set: (d, v) => { if (get(d) !== v) set(d, v); }, format: (v) => (v < min + 1 && key !== 'shift' ? '-' : String(v)) });
  return [
    c('base', 'Note', -1, 127, (d) => (hasNotes(d, i) ? clamp(g(d, 'seq', 'step', i, 'base'), 0, 127) : -1), (d, v) => putStep(d, i, v < 0 ? { base: 0, bits: new Uint8Array(16) } : hasNotes(d, i) ? moveChord(stepChord(d, i), v) : { base: v, bits: Q.bitsOf([v], v) })),
    c('chord', 'Chord', 0, Q.CHORDS.length, (d) => { const x = stepChord(d, i), k = Q.chordOf(x.bits, x.base); return k < 0 ? Q.CHORDS.length : k; }, (d, v) => { if (v < Q.CHORDS.length) putStep(d, i, v ? setChord(stepChord(d, i), v) : { base: 0, bits: new Uint8Array(16) }); }),
    ...Object.entries(STEP_VALUES).map(([k, [label, a, b]]) => c(k, label, none(k), b, (d) => (hasNotes(d, i) ? clamp(g(d, 'seq', 'step', i, k), a, b) : k === 'shift' ? 0 : a - 1), (d, v) => { if (hasNotes(d, i) && v >= a) s(d, v, 'seq', 'step', i, k); })),
  ];
}).flat();
const names = [...Q.CHORDS.map(([n], i) => (i === 0 ? '' : n === 'None' ? 'Single note' : n)), 'Own notes'], nameParse = (t) => { const x = String(t).trim().toLowerCase(), k = names.findIndex((n) => n.toLowerCase() === x), j = k < 0 && x ? names.findIndex((n) => n.toLowerCase().startsWith(x)) : k; return j < 0 || j === names.length - 1 ? null : j; };
const GRID = {
  wide: true, note: 'Up to 64 steps. Note: the base note, an empty step is a rest. The chord stands on it.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), row = (k) => Array.from({ length: Q.STEPS }, (_, i) => by.get(`s${i}${k}`)), base = { kind: 'bar', width: 14 };
    return { length: Q.STEPS, end: g(data, 'seq', 'count'), lanes: [
      { ...base, label: 'Note', steps: row('base'), min: -1, max: 127, zero: -1, height: 44, show: (v) => (v < 0 ? '' : Q.noteName(v)), parse: (t) => (/^-?$/.test(String(t).trim()) ? -1 : noteParse(t)) },
      { ...base, label: 'Chord', steps: row('chord'), min: 0, max: Q.CHORDS.length, zero: 0, height: 30, show: (v) => names[v], parse: nameParse, hint: 'Type a name, or choose it below' },
      ...Object.entries(STEP_VALUES).map(([k, [label, a, b, show, parse, hint]]) => ({ ...base, label, steps: row(k), min: none(k), max: b, zero: k === 'shift' ? 0 : a - 1, height: 36, show: (v) => (v < a || (k === 'shift' && !v) ? '' : show(v)), parse, hint })),
    ] };
  },
};
const rowCount = (d) => g(d, 'groove', 'count'), ROW = { velocity: ['Velocity', 0, 100], shift: ['Timing', -11, 11], rest: ['Rest', 0, 1] };
const rowCells = Array.from({ length: Q.ROWS }, (_, i) => Object.entries(ROW).map(([k, [label, min, max]]) => inSeq(`row${i}${k}`, `${label}, row ${i + 1}`, 'Groove', ['groove', 'row', i, k], { ...(k === 'rest' ? { options: list(['', 'Rest']) } : { min, max }), dynamic: (d) => ({ disabled: i >= rowCount(d) }) }))).flat();
const ROWS_GRID = {
  wide: true, note: 'The arpeggio goes through these rows again and again.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), row = (k) => Array.from({ length: Q.ROWS }, (_, i) => by.get(`row${i}${k}`));
    return { length: Q.ROWS, end: rowCount(data), lanes: [{ label: 'Velocity', kind: 'bar', steps: row('velocity'), min: 0, max: 100, zero: 0, height: 40, show: (v) => `${v}%`, parse: into(0, 100) }, { label: 'Timing', kind: 'bar', steps: row('shift'), min: -11, max: 11, zero: 0, height: 36, hint: 'Earlier or later' }, { label: 'Rest', kind: 'bar', steps: row('rest'), min: 0, max: 1, zero: 0, height: 24, names: ['', 'Rest'], hint: 'Click: on or off' }] };
  },
};
const grooveText = (rows) => rows.map(([v, t, r]) => (r ? 'rest' : `${v}${t ? (t > 0 ? `+${t}` : t) : ''}`)).join(', '), GROOVE_LIST = list(Q.GROOVES.map((r, i) => `${i + 1}: ${grooveText(r)}`));
export const SEQ_PARAMS = [
  { key: 'synth', label: 'Synth', group: 'Play', offset: SEQ_SHOWN, size: 1, relayout: true, options: list(SYNTH), get: (d) => d[SEQ_SHOWN], set: (d, v) => { d[SEQ_SHOWN] = v; } },
  inSeq('mode', 'Mode', 'Play', ['head', 'mode'], { options: list(['Off', 'Arpeggiator', 'Sequence']) }),
  inSeq('rate', 'Rate', 'Play', ['head', 'rate'], { control: 'list', options: list(rateList.map(([, n]) => n)), get: (d) => { const v = g(d, 'head', 'rate'), k = rateList.findIndex(([t]) => t === v); return k < 0 ? 12 : k; }, set: (d, v) => s(d, rateList[v][0], 'head', 'rate') }),
  inSeq('gate', 'Gate length', 'Play', ['head', 'gate'], pct(1, 200)), inSeq('human', 'Humanize', 'Play', ['head', 'human'], pct(0, 100)),
  inSeq('order', 'Play order', 'Arpeggiator', ['head', 'arp', 'order'], { control: 'list', options: list(ORDERS) }), inSeq('range', 'Octaves', 'Arpeggiator', ['head', 'arp', 'range'], { control: 'number', min: 1, max: 8 }),
  { key: 'groove', label: 'Groove', group: 'Arpeggiator', offset: R.at('groove', 'count').at, size: 1, control: 'list', relayout: true, options: GROOVE_LIST, get: (d) => { const k = Q.grooveOf(now(d)); return k < 0 ? OWN : k; }, set: (d, v) => { if (v !== OWN) Q.setGroove(now(d), v); }, dynamic: (d) => ({ options: Q.grooveOf(now(d)) < 0 ? [...GROOVE_LIST, [OWN, 'Own rows']] : GROOVE_LIST }), help: 'Velocities of the rows in %' },
  inSeq('rows', 'Rows', 'Arpeggiator', ['groove', 'count'], { control: 'number', min: 1, max: Q.ROWS, relayout: true }),
  ...rowCells,
  inSeq('count', 'Steps', 'Sequence', ['seq', 'count'], { control: 'number', min: 0, max: Q.STEPS, relayout: true }),
  inSeq('seqRoot', 'Root', 'Sequence', ['seq', 'root'], { control: 'number', min: 0, max: 127, format: Q.noteName, parse: noteParse, help: 'Kept with the sequence' }),
  scale('seqScale', 'Scale', 'Sequence', R.at('seq', 'scale').at, (d) => g(d, 'seq', 'scale') & 0xfff, (d, v) => s(d, v, 'seq', 'scale'), { help: 'Kept with the sequence' }),
  ...cells,
  { key: 'step', label: 'Step', group: 'Step', offset: STEP_SHOWN, size: 1, relayout: true, control: 'list', options: Array.from({ length: Q.STEPS }, (_, i) => [i, `Step ${i + 1}`]), get: (d) => d[STEP_SHOWN], set: (d, v) => { d[STEP_SHOWN] = v; } },
  ...chord('one', 'Step', at.at, (d) => stepChord(d, d[STEP_SHOWN]), (d, c) => putStep(d, d[STEP_SHOWN], c)),
];
export const SEQ_LAYOUT = ['Play', 'Arpeggiator', 'Sequence', 'Groove', 'Steps', 'Step'].map((group) => ({ group }));
export const SEQ_INFO = { Steps: GRID, Groove: ROWS_GRID, Step: { wide: true, note: 'The notes of one step.' } };

// ------------------------------------------------------------------ the chord pack
const K = Q.PACK, CHORD_SHOWN = K.size; export const PACK_BYTES = K.size + 1, packPart = (d) => d.subarray(0, K.size);
export const initChords = () => { const d = new Uint8Array(PACK_BYTES); d.set(Q.initPack()); return d; };
export const packName = (d) => valueAt(d, K.at('name')), setPackName = (d, t) => { setAt(d, K.at('name'), t); return d; }, PACK_NAME = 31;
const chordAt = (d, i) => ({ bits: Uint8Array.from(valueAt(d, K.at('chord', i, 'notes'))), base: valueAt(d, K.at('chord', i, 'base')) }), count = (d) => valueAt(d, K.at('count'));
/** Put a chord into the pack; one that had no scale takes the notes of the first chord's. */
export function putChord(d, i, c) {
  setAt(d, K.at('chord', i, 'notes'), c.bits); setAt(d, K.at('chord', i, 'base'), c.base);
  if (!valueAt(d, K.at('chord', i, 'scale', 'mask')).some(Boolean)) { const [get, set] = maskAt(K.at('chord', i, 'scale', 'mask')), from = i ? maskAt(K.at('chord', 0, 'scale', 'mask'))[0](d) : maskAt(K.at('base', 'mask'))[0](d); set(d, from || get(d)); setAt(d, K.at('chord', i, 'scale', 'root'), ((c.base % 12) + 12) % 12); }
}
const shown = (d) => d[CHORD_SHOWN], nowMask = (d) => maskAt(K.at('chord', shown(d), 'scale', 'mask')), rootOf = (d) => valueAt(d, K.at('chord', shown(d), 'scale', 'root'));
const packCells = Array.from({ length: Q.PADS }, (_, i) => [
  { key: `c${i}base`, label: `Note, chord ${i + 1}`, group: 'Chords', offset: K.at('chord', i, 'base').at, size: 1, min: 0, max: 127, get: (d) => clamp(chordAt(d, i).base, 0, 127), set: (d, v) => { const c = chordAt(d, i); if (c.base !== v) putChord(d, i, moveChord(c, v)); }, format: Q.noteName },
  { key: `c${i}chord`, label: `Chord ${i + 1}`, group: 'Chords', offset: K.at('chord', i, 'notes').at, size: 1, min: 0, max: Q.CHORDS.length, get: (d) => { const c = chordAt(d, i), k = Q.chordOf(c.bits, c.base); return k < 0 ? Q.CHORDS.length : k; }, set: (d, v) => { const c = chordAt(d, i); if (v && v < Q.CHORDS.length && v !== Q.chordOf(c.bits, c.base)) putChord(d, i, setChord(c, v)); }, format: (v) => names[v] || 'Empty' },
]).flat();
export const PACK_PARAMS = [
  { ...whole(K, 'count', 'Chords', 'Chord pack', ['count'], { control: 'number', min: 1, max: Q.PADS, relayout: true }), set: (d, v) => { setAt(d, K.at('count'), v); for (let i = 0; i < v; i++) if (!chordAt(d, i).bits.some(Boolean)) putChord(d, i, setChord({ base: 60, bits: new Uint8Array(16) }, 5)); } },
  whole(K, 'baseRoot', 'Root', 'Chord pack', ['base', 'root'], { options: NOTES }), scale('baseScale', 'Scale', 'Chord pack', K.at('base', 'mask').at, ...maskAt(K.at('base', 'mask'))),
  ...packCells,
  { key: 'chord', label: 'Chord number', group: 'One chord', offset: CHORD_SHOWN, size: 1, relayout: true, options: Array.from({ length: Q.PADS }, (_, i) => [i, `Chord ${i + 1}`]), control: 'list', get: shown, set: (d, v) => { d[CHORD_SHOWN] = v; } },
  ...chord('one', 'One chord', K.at('chord', 0, 'notes').at, (d) => chordAt(d, shown(d)), (d, c) => putChord(d, shown(d), c), { empty: false }),
  { key: 'chordRoot', label: 'Root', group: 'Scale of the chord', offset: K.at('chord', 0, 'scale', 'root').at, size: 1, options: NOTES, relayout: true, get: rootOf, set: (d, v) => setAt(d, K.at('chord', shown(d), 'scale', 'root'), v) },
  scale('chordScale', 'Scale', 'Scale of the chord', K.at('chord', 0, 'scale', 'mask').at, (d) => nowMask(d)[0](d), (d, v) => nowMask(d)[1](d, v), { relayout: true }),
  ...Array.from({ length: 12 }, (_, i) => ({ key: `bit${i}`, label: Q.NOTE[i], group: 'Scale of the chord', offset: K.at('chord', 0, 'scale', 'mask').at, size: 1, relayout: true, options: list(['Off', 'On']), lineStart: i === 0, get: (d) => nowMask(d)[0](d) >> i & 1, set: (d, v) => { const [get, set] = nowMask(d); set(d, v ? get(d) | 1 << i : get(d) & ~(1 << i)); }, dynamic: (d) => ({ label: Q.NOTE[(rootOf(d) + i) % 12] }) })),
];
const PACK_GRID = {
  wide: true, note: 'The chords that pads set to Chord pack play.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), row = (k) => Array.from({ length: Q.PADS }, (_, i) => by.get(`c${i}${k}`));
    return { length: Q.PADS, end: count(data), lanes: [{ label: 'Note', kind: 'bar', width: 14, steps: row('base'), min: 0, max: 127, zero: 0, height: 44, show: (v) => Q.noteName(v), parse: noteParse }, { label: 'Chord', kind: 'bar', width: 14, steps: row('chord'), min: 0, max: Q.CHORDS.length, zero: 0, height: 30, show: (v) => names[v], parse: nameParse, hint: 'Type a name, or choose it below' }] };
  },
};
export const PACK_LAYOUT = ['Chord pack', 'Chords', 'One chord', 'Scale of the chord'].map((group) => ({ group }));
export const PACK_INFO = { Chords: PACK_GRID, 'One chord': { wide: true }, 'Scale of the chord': { wide: true, note: 'For pads set to Chord scale or Follower. The scales of all chords must have the same number of notes.' } };

// ------------------------------------------------------------------ the three effects: patches of the unit's effect engines
export const EFFECT_NAMES = ['Modulation FX', 'Delay', 'Reverb'], EFFECT_BYTES = 3 * X.PATCH_BYTES, effectPart = (d, k) => d.subarray(k * X.PATCH_BYTES, (k + 1) * X.PATCH_BYTES);
export const initEffects = () => { const d = new Uint8Array(EFFECT_BYTES); Q.EFFECT_IDS.forEach((id, k) => d.set(X.initPatch(id), k * X.PATCH_BYTES)); return d; };
export const EFFECT_PARAMS = Q.EFFECT_IDS.flatMap((id, k) => effectParams(X.EFFECTS.find((e) => e.id === id)).map((p) => ({ ...p, key: `${['mod', 'delay', 'reverb'][k]}${p.spec.index}`, group: EFFECT_NAMES[k], offset: p.offset + k * X.PATCH_BYTES, get: (d) => p.get(effectPart(d, k)), set: (d, v) => p.set(effectPart(d, k), v), dynamic: (d) => p.dynamic(effectPart(d, k)) })));
export const EFFECT_LAYOUT = EFFECT_NAMES.map((group) => ({ group }));

// ------------------------------------------------------------------ the settings of the unit
const G = Q.GLOBALS, SENS = ['Delicate', 'Gentle', 'Normal', 'Tough', 'Tough as hell', ...Array.from({ length: 12 }, (_, i) => `Fixed velocity ${10 * (i + 1)}`), 'Fixed velocity 127'], COLOURS = ['Blue', 'Yellow', 'Purple', 'Orange', 'Cobalt', 'Lime', 'Green', 'Cyan'], ON = list(['Off', 'On']);
let onCard = []; // the names of the scenes on the card that is open
export function setScenes(names) { onCard = [...new Set(names ?? [])].filter((n) => n.length <= 32); }
/** A place in the order of the scenes. A scene that stands elsewhere changes places with the one here. */
const place = (k) => {
  const r = (i) => G.at('order', i), now = (d) => valueAt(d, r(k)), get = (d) => { const n = now(d), i = onCard.indexOf(n); return n ? (i < 0 ? onCard.length : i) + 1 : 0; };
  return { key: `order${k}`, label: `${k + 1}`, group: 'Order of the scenes', offset: r(k).at, size: 33, control: 'list', relayout: true, options: [[0, 'None']], get,
    set: (d, v) => { if (v === get(d) || v > onCard.length) return; const n = v ? onCard[v - 1] : '', was = now(d); if (n) for (let i = 0; i < Q.ORDER; i++) if (i !== k && valueAt(d, r(i)) === n) setAt(d, r(i), was); setAt(d, r(k), n); },
    dynamic: (d) => ({ options: [[0, 'None'], ...onCard.map((n, i) => [i + 1, n]), ...(get(d) > onCard.length ? [[onCard.length + 1, `${now(d)} (not on this card)`]] : [])] }) };
};
export const UNIT_PARAMS = [
  whole(G, 'sensitivity', 'Grid sensitivity', 'Pads', ['sensitivity'], { control: 'list', options: list(SENS) }), whole(G, 'touch', 'Aftertouch mode', 'Pads', ['touch'], { options: list(['Off', 'Immediate', 'Delayed']) }), whole(G, 'touchType', 'Aftertouch type', 'Pads', ['touchType'], { options: list(['Channel', 'Polyphonic']) }),
  whole(G, 'bend', 'Pitchbend range', 'Pads', ['bend'], { control: 'number', min: 1, max: 24, format: (v) => `${v} st`, parse: into(1, 24) }), whole(G, 'bendSpeed', 'Pitchbend speed', 'Pads', ['bendSpeed'], { control: 'knob', min: 0, max: 10 }),
  whole(G, 'clockIn', 'Clock in', 'MIDI', ['midi', 'clockIn'], { options: list(['Internal', 'MIDI in jack', 'USB']) }), whole(G, 'transport', 'Transport in', 'MIDI', ['midi', 'transport'], { options: list(['Off', 'MIDI in jack', 'USB']) }), whole(G, 'clockOut', 'Clock out', 'MIDI', ['midi', 'clockOut'], { options: list(['Off', 'MIDI out jack', 'USB']) }),
  whole(G, 'wait', 'Wait for start', 'MIDI', ['midi', 'wait'], { options: ON, help: 'Starts when a start message comes in' }),
  ...three.flatMap((k) => [whole(G, `port${k}`, 'MIDI input and output', SYNTH[k], ['midi', 'synth', k, 'port'], { control: 'list', options: Array.from({ length: 32 }, (_, i) => [i, `${i < 16 ? 'Jack' : 'USB'}, channel ${(i % 16) + 1}`]) }), whole(G, `local${k}`, 'Local mode', SYNTH[k], ['midi', 'synth', k, 'local'], { options: ON, help: 'Off: the pads send MIDI only' }), { ...whole(G, `colour${k}`, 'Colour', SYNTH[k], ['colour', k], { options: list(COLOURS) }), set: (d, v) => { setAt(d, G.at('colour', k), v); setAt(d, G.at('coloured'), 1); } }]),
  whole(G, 'idle', 'Save workspace when idle', 'Other', ['idle'], { options: ON }), whole(G, 'dim', 'Dim mode', 'Other', ['dim'], { options: ON }),
  { ...whole(G, 'volume', 'Main volume', 'Other', ['volume'], { control: 'knob', min: -96, max: 12, format: (v) => `${v} dB`, parse: into(-96, 12) }), get: (d) => clamp(Math.round(valueAt(d, G.at('volume'))), -96, 12), set: (d, v) => { const r = G.at('volume'); if (clamp(Math.round(valueAt(d, r)), -96, 12) !== v) setAt(d, r, v); } },
  whole(G, 'layout', 'Chord editor grid layout', 'Other', ['layout'], { options: list(['Scale', 'Scale Filtered', 'Piano']), help: 'Grid Layout on the screen where the unit edits a chord pack' }),
  ...Array.from({ length: Q.ORDER }, (_, k) => place(k)),
];
export const UNIT_LAYOUT = ['Pads', 'MIDI', ...SYNTH, 'Other', 'Order of the scenes'].map((group) => ({ group }));
export const UNIT_INFO = { 'Order of the scenes': { wide: true, note: 'The places on the Scenes screen of the unit. It takes out scenes that are not on the card and adds new ones.' } };
export { engineLabel };
