// Polyend Tracker, Tracker Mini, Tracker+: the Pattern page. A pattern is 12 or 16 tracks of up to 128 steps; a step has a note, an instrument and two effects. The page
// shows one track in the shared step grid, 64 steps at a time, and one of its steps with lists. The file: polyend-tracker-protocol.js.
import { parseNote, noteName } from '../../core/ui/stepgrid.js';
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import { byte, listed, number } from './polyend-tracker-instrument.js';

const { STEPS, stepAt } = X, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), HALF = 64;
const two = (n) => String(n).padStart(2, '0');

// ------------------------------------------------------------------ names of the project that is open: number (from 1) -> name
let instruments = new Map();
export const setInstruments = (m) => { instruments = m ?? new Map(); };
export const instrumentText = (v) => (v < 48 ? `${two(v + 1)}${instruments.has(v + 1) ? ` ${instruments.get(v + 1)}` : ''}` : v < 64 ? `MIDI ${v - 47}` : v < 67 ? `Synth ${v - 63}` : `Instrument ${v + 1}`);

// ------------------------------------------------------------------ the values
const SPECIAL = [[X.OFF, 'OFF', 'Note off'], [X.CUT, 'CUT', 'Cut'], [X.FADE, 'FAD', 'Fade']];
/** Notes on this page: -1 none, 0 to 127 C0 to G10, then off, cut, fade. */
const noteOf = (b) => { const k = SPECIAL.findIndex(([x]) => x === b); return k >= 0 ? 128 + k : b > 127 ? -1 : b; }, byteOf = (v) => (v < 0 ? X.EMPTY : v > 127 ? SPECIAL[v - 128][0] : v);
export const noteText = (v) => (v < 0 ? '' : v > 127 ? SPECIAL[v - 128]?.[1] ?? '' : noteName(v, { octave: 0 }));
const readNote = (t) => { const x = String(t).trim(); if (!x || /^[-.]+$/.test(x)) return -1; const k = SPECIAL.findIndex(([, a, b]) => a.toLowerCase() === x.toLowerCase() || b.toLowerCase() === x.toLowerCase() || (x === '=' && a === 'OFF')); return k >= 0 ? 128 + k : parseNote(x, { octave: 0, max: 127 }); };
const kindAt = (type) => Math.max(0, T.FX.findIndex((f) => f[0] === type)), LFOS = new Set([24, 33, 35, 36]);
/** The value of an effect as the unit writes it in the step. */
export function fxText(type, v) {
  switch (type) {
    case 1: return 'OFF'; case 13: return 'BRK'; case 26: return v ? '<<<' : '>>>'; case 15: return v < 5 ? 'STP' : String(2 * v); case 25: return String(v + 1); case 31: return String(v - 50); case 34: return String(v - 99); case 40: return String(v - 24);
    case 3: return T.ROLLS[v] ?? ''; case 21: return T.ARPS[v] ?? ''; case 14: return T.CHORDS[v] ?? ''; case 23: return T.VOLUME_LFO_RATES[v] ?? ''; default: return LFOS.has(type) ? T.LFO_RATES[v] ?? '' : String(v);
  }
}
const ROLL_CURVES = ['', 'volume down', 'volume up', 'note down', 'note up', 'random notes'], CHORD_LIST = new Set([14]);
const longText = (type, v) => { const t = fxText(type, v); if (type === 3) return v % 9 ? `${t.replace(/^\D+/, '')} hits${v > 8 ? `, ${ROLL_CURVES[Math.floor(v / 9)]}` : ''}` : v ? `Off, ${ROLL_CURVES[v / 9]}` : 'Off'; if (type === 26) return v ? 'Backward' : 'Forward'; return CHORD_LIST.has(type) && v ? `0${t}` : t; };
const HAS_LIST = new Set([3, 21, 14, 23, 24, 33, 35, 36, 26, 25, 13, 1]);
const rangeOf = (type) => { const f = T.FX[kindAt(type)]; return f[0] ? [f[3], f[4]] : [0, 0]; };
const readFx = (type, text) => {
  const [a, b] = rangeOf(type), x = String(text).trim().toLowerCase(), all = Array.from({ length: b - a + 1 }, (_, i) => a + i), hit = all.find((v) => fxText(type, v).toLowerCase() === x); if (hit != null) return hit;
  const n = number(text); if (n == null) return null; const to = type === 15 ? n / 2 : type === 25 ? n - 1 : type === 31 ? n + 50 : type === 34 ? n + 99 : type === 40 ? n + 24 : HAS_LIST.has(type) ? NaN : n; return Number.isFinite(to) ? clamp(Math.round(to), a, b) : null;
};
/** A new effect starts where it changes nothing, as far as it has such a value. */
const START = { 18: 100, 31: 50, 34: 99, 40: 24, 15: 65, 17: 50, 4: 100, 20: 100, 39: 16, 27: 100, 29: 100, 22: 0 };
export function setFx(d, at, type) { if (d[at] === type) return; d[at] = type; const [a, b] = rangeOf(type); d[at + 1] = clamp(START[type] ?? a, a, b); }
const shownTrack = (d) => Math.min(X.tracksOf(d) - 1, X.shown(d, 0)), shownStep = (d) => Math.min(STEPS - 1, X.shown(d, 1)), from = (d) => (X.shown(d, 2) ? HALF : 0);
const at = (d, s) => stepAt(shownTrack(d), from(d) + s), COLUMNS = [['left', 4], ['right', 2]];

// ------------------------------------------------------------------ the page
/** tracks: 12, or 16 with the three synthesizers as instruments 65 to 67. */
export function patternPage({ tracks: TRACKS = X.TRACKS, FX = T.FX } = {}) {
  const synths = TRACKS > X.TRACKS, LAST = synths ? 66 : 63, SHOWN = X.shownAt(TRACKS);
  const bar = (label, steps, min, max, more) => ({ label, kind: 'bar', steps, min, max, zero: min, ...more });
  const GRID = {
    wide: true, note: 'A step without a note plays its effects only. OFF, CUT and FAD end the note before.',
    pattern: ({ data: d, params }) => {
      const by = new Map(params.map((p) => [p.key, p])), steps = (k) => Array.from({ length: HALF }, (_, s) => by.get(`s${s}${k}`)), step = (i) => at(d, i);
      return {
        length: HALF, end: clamp(d[X.trackAt(shownTrack(d))] + 1 - from(d), 0, HALF), stepLabel: (i) => String(from(d) + i + 1),
        lanes: [
          bar('Note', steps('note'), -1, 130, { height: 48, width: 6, show: noteText, parse: readNote, hint: 'C4, F#3; OFF, CUT or FAD; - for none' }),
          bar('Instrument', steps('ins'), 0, LAST, { height: 30, width: 14, show: instrumentText, blank: (i) => d[step(i)] > 127, parse: (t) => { const m = /^\s*m(?:idi)?\s*(\d+)/i.exec(t), y = /^\s*s(?:ynth)?\s*(\d+)/i.exec(t), n = m ? 47 + Number(m[1]) : y ? 63 + Number(y[1]) : number(t.trim().split(' ')[0]) - 1; return Number.isInteger(n) && n >= 0 && n <= LAST ? n : null; }, hint: `Its number, M1 to M16 for MIDI${synths ? ', S1 to S3 for the synths' : ''}` }),
          ...COLUMNS.flatMap(([side, o]) => [
            bar(`Effect, ${side}`, steps(`${side}fx`), 0, FX.length - 1, { height: 30, width: 14, show: (v) => (v ? `${FX[v][2]} ${FX[v][1]}` : ''), shortNames: FX.map((f) => f[2]), parse: (t) => { const x = t.trim(), l = x.toLowerCase(); if (!x || x === '-' || x === '.') return 0; let k = FX.findIndex((f) => f[2] && f[2] === x); if (k < 0) k = FX.findIndex((f) => `${f[2]} ${f[1]}`.toLowerCase() === l || f[1].toLowerCase().startsWith(l)); return k < 0 ? null : k; }, hint: 'Its letter as on the unit, or its name' }),
            bar(`Value, ${side}`, steps(`${side}v`), 0, 255, { height: 36, width: 6, blank: (i) => !d[step(i) + o], show: (v, i) => (d[step(i) + o] ? fxText(d[step(i) + o], v) : ''), parse: (t, _v, i) => (d[step(i) + o] ? readFx(d[step(i) + o], t) : null) }),
          ]),
        ],
      };
    },
  };
  const cells = Array.from({ length: HALF }, (_, s) => [
    { key: `s${s}note`, label: 'Note', min: -1, max: 130, format: (v) => noteText(v) || 'None', get: (d) => noteOf(d[at(d, s)]), set: (d, v) => { d[at(d, s)] = byteOf(v); } },
    { key: `s${s}ins`, label: 'Instrument', min: 0, max: LAST, format: instrumentText, get: (d) => d[at(d, s) + 1], set: (d, v) => { d[at(d, s) + 1] = v; } },
    ...COLUMNS.flatMap(([side, o]) => [
      { key: `s${s}${side}fx`, label: `Effect, ${side}`, min: 0, max: FX.length - 1, format: (v) => FX[v]?.[1] ?? '', get: (d) => kindAt(d[at(d, s) + o]), set: (d, v) => setFx(d, at(d, s) + o, FX[v][0]) },
      { key: `s${s}${side}v`, label: `Value, ${side}`, min: 0, max: 255, get: (d) => d[at(d, s) + o + 1], set: (d, v) => { const ty = d[at(d, s) + o], [a, b] = rangeOf(ty); if (ty) d[at(d, s) + o + 1] = clamp(v, a, b); }, ranged: o },
    ]),
  ].map((p) => ({ ...p, group: 'Steps', offset: X.trackAt(0) + 1 + 6 * s, size: 1, dynamic: (d) => { const ty = p.ranged && d[at(d, s) + p.ranged], [min, max] = p.ranged ? rangeOf(ty) : [p.min, p.max]; return { label: `${p.label}, step ${from(d) + s + 1}`, min, max, ...(p.ranged ? { format: (v) => (ty ? fxText(ty, v) : 'None') } : {}) }; } }))).flat();

  // ------------------------------------------------------------------ one step, with lists
  const one = (d) => stepAt(shownTrack(d), shownStep(d)), inStep = (o) => ({ group: 'Step', offset: X.trackAt(0) + 1 + o, size: 1 });
  const single = [
    { key: 'step', label: 'Step', group: 'Step', offset: SHOWN + 1, size: 1, relayout: true, control: 'list', options: Array.from({ length: STEPS }, (_, s) => [s, `Step ${s + 1}`]), get: shownStep, set: (d, v) => X.show(d, 1, v), dynamic: (d) => ({ options: Array.from({ length: STEPS }, (_, s) => [s, `Step ${s + 1}${X.stepUsed(d, shownTrack(d), s) ? ' (used)' : ''}`]) }), help: 'The step shown in this card' },
    { key: 'oneNote', label: 'Note', ...inStep(0), control: 'list', relayout: true, options: [[-1, 'None'], ...SPECIAL.map(([, , n], k) => [128 + k, n]), ...Array.from({ length: 128 }, (_, n) => [n, noteText(n)])], get: (d) => noteOf(d[one(d)]), set: (d, v) => { d[one(d)] = byteOf(v); } },
    { key: 'oneIns', label: 'Instrument', ...inStep(1), control: 'list', options: Array.from({ length: LAST + 1 }, (_, i) => [i, instrumentText(i)]), get: (d) => d[one(d) + 1], set: (d, v) => { d[one(d) + 1] = v; }, dynamic: (d) => { const now = d[one(d) + 1]; return d[one(d)] > 127 ? { hidden: true } : { options: Array.from({ length: Math.max(LAST + 1, now + 1) }, (_, i) => [i, instrumentText(i)]) }; } },
    ...COLUMNS.flatMap(([side, o]) => [
      { key: `${side}Fx`, label: `Effect, ${side}`, ...inStep(o), control: 'list', relayout: true, lineStart: true, keepNext: true, options: FX.map((f) => [f[0], f[2] ? `${f[2]} - ${f[1]}` : f[1]]), get: (d) => FX[kindAt(d[one(d) + o])][0], set: (d, v) => setFx(d, one(d) + o, v), help: `The ${side} one of the two effects on the unit` },
      { key: `${side}Value`, label: 'Value', ...inStep(o + 1), min: 0, max: 255, control: 'knob', get: (d) => d[one(d) + o + 1], set: (d, v) => { const [a, b] = rangeOf(d[one(d) + o]); d[one(d) + o + 1] = clamp(v, a, b); },
        dynamic: (d) => { const ty = d[one(d) + o], [a, b] = rangeOf(ty); if (!ty || a === b) return { hidden: true }; return HAS_LIST.has(ty) ? { control: 'list', options: Array.from({ length: b - a + 1 }, (_, k) => [a + k, longText(ty, a + k)]) } : { min: a, max: b, format: (v) => fxText(ty, v), parse: (t) => readFx(ty, t) }; } },
    ]),
  ];

  // ------------------------------------------------------------------ the track, the pattern
  const trackText = (d, t) => { const n = X.usedSteps(d, t); return `Track ${t + 1}${t > 7 ? synths ? ' (MIDI, synth)' : ' (MIDI)' : ''}${n ? `: ${n} step${n > 1 ? 's' : ''}` : ''}`; };
  const PARAMS = [
    { key: 'track', label: 'Track', group: 'Track', offset: SHOWN, size: 1, relayout: true, control: 'list', options: Array.from({ length: TRACKS }, (_, t) => [t, `Track ${t + 1}`]), get: shownTrack, set: (d, v) => X.show(d, 0, v), dynamic: (d) => ({ options: Array.from({ length: TRACKS }, (_, t) => [t, trackText(d, t)]) }), help: 'The track shown on this page' },
    { key: 'length', label: 'Track length', group: 'Track', offset: X.trackAt(0), size: 1, min: 1, max: STEPS, control: 'knob', relayout: true, get: (d) => Math.min(STEPS, d[X.trackAt(shownTrack(d))] + 1), set: (d, v) => { d[X.trackAt(shownTrack(d))] = v - 1; }, format: (v) => `${v} steps` },
    { key: 'part', label: 'Steps shown', group: 'Track', ...byte(SHOWN + 2), relayout: true, ...listed(['1 to 64', '65 to 128']) },
    ...cells, ...single,
  ];
  const LAYOUT = [{ group: 'Track' }, { group: 'Steps' }, { group: 'Step' }];
  const INFO = { Steps: GRID, Step: { wide: true, note: 'One step, with lists.' } };
  return { GRID, PARAMS, LAYOUT, INFO };
}
export const { GRID, PARAMS, LAYOUT, INFO } = patternPage();
