// Sonicware Liven XFM: the steps of a pattern. Seen on its own system 3.0.46 in an emulator by pressing its keys and reading the pattern
// (docs/devices/sonicware-liven-xfm.md). A step of a track is 52 bytes: six notes of 4 bytes (note or FF, velocity, tie in the low four
// bits, 0), then 28 parameter locks (FF: none). The four tracks lie side by side: step 1 of tracks 1 to 4, then step 2.
import * as D from './sonicware-liven-xfm-data.js';
import * as M from './sonicware-liven-xfm-control.js';
import { engineKnob, knobText, knobParse } from './sonicware-liven-xfm-params.js';
import { noteName, parseNote } from '../../core/ui/stepgrid.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), { AT } = D;
export const STEPS = 64, PAGE = 16, NOTES = 6, SIZE = 52, LOCKS = 24;
const NONE = 0, START = 3, MIDDLE = 4, END = 5, EMPTY = [255, 0, 16, 0];
export const stepAt = (t, s) => AT.steps + SIZE * (D.TRACKS * s + t), noteAt = (t, s, n) => stepAt(t, s) + 4 * n;
const kind = (d, at) => d[at + 2] & 15, setKind = (d, at, k) => { d[at + 2] = (d[at + 2] & 240) | k; }, clear = (d, at) => { d.set(EMPTY, at); };
const back = (d, at) => kind(d, at) === MIDDLE || kind(d, at) === END, on = (d, at) => kind(d, at) === START || kind(d, at) === MIDDLE;
const find = (d, t, s, note) => { for (let n = 0; n < NOTES; n++) if (d[noteAt(t, s, n)] === note) return noteAt(t, s, n); return -1; };

/** -1: no note. */
export const noteOf = (d, t, s, n) => { const v = d[noteAt(t, s, n)]; return v === 255 ? -1 : v; };
export const isTied = (d, t, s, n) => noteOf(d, t, s, n) >= 0 && back(d, noteAt(t, s, n));
/** The places that a note takes from step s on: its own, then its ties. */
function chain(d, t, s, n) {
  const at = noteAt(t, s, n), l = [at]; if (d[at] === 255) return [];
  for (let k = s + 1, x = at; k < STEPS && on(d, x); k++) { x = find(d, t, k, d[at]); if (x < 0 || !back(d, x)) break; l.push(x); }
  return l;
}
/** Steps that a note lasts. */
export const lengthOf = (d, t, s, n) => chain(d, t, s, n).length;
/** Takes a place out of its ties: what was before ends there, what comes after starts anew. */
function cut(d, t, s, n) {
  const at = noteAt(t, s, n), note = d[at]; if (note === 255) return; const was = kind(d, at);
  if (back(d, at) && s) { const p = find(d, t, s - 1, note); if (p >= 0 && on(d, p)) setKind(d, p, kind(d, p) === START ? NONE : END); }
  if (on(d, at) && s + 1 < STEPS) { const q = find(d, t, s + 1, note); if (q >= 0 && back(d, q)) setKind(d, q, kind(d, q) === MIDDLE ? START : NONE); }
  if (was >= START && was <= END) setKind(d, at, NONE);
}
function lengthTo(d, t, s, n, len) {
  const at = noteAt(t, s, n), note = d[at], velocity = d[at + 1]; if (note === 255 || back(d, at)) return;
  chain(d, t, s, n).slice(1).forEach((x) => clear(d, x)); setKind(d, at, NONE); const l = [at];
  for (let k = s + 1; k < Math.min(STEPS, s + len); k++) {
    let x = find(d, t, k, note); if (x >= 0) cut(d, t, k, (x - stepAt(t, k)) / 4); else x = find(d, t, k, 255); if (x < 0) break; // (all six places taken)
    d[x] = note; d[x + 1] = velocity; l.push(x);
  }
  if (l.length > 1) l.forEach((x, i) => setKind(d, x, !i ? START : i === l.length - 1 ? END : MIDDLE));
}
/** Notes without an empty place between them: the unit plays a step up to its first empty place. */
function pack(d, t) { for (let s = 0; s < STEPS; s++) for (let n = 0, to = 0; n < NOTES; n++) { const at = noteAt(t, s, n), x = noteAt(t, s, to); if (d[at] === 255) continue; if (at !== x) { d.copyWithin(x, at, at + 4); clear(d, at); } to++; } }
/** A new note keeps the length of the one that was there. A note that the step has already is left alone. */
function noteTo(d, t, s, n, v) {
  const at = noteAt(t, s, n); if (d[at] === (v < 0 ? 255 : v) || (v >= 0 && find(d, t, s, v) >= 0)) return;
  if (d[at] === 255) { d.set([v, 100, 16, 0], at); return; }
  const len = back(d, at) ? 1 : lengthOf(d, t, s, n); if (back(d, at)) cut(d, t, s, n); else lengthTo(d, t, s, n, 1);
  if (v < 0) clear(d, at); else { d[at] = v; lengthTo(d, t, s, n, len); }
}
export const setLength = (d, t, s, n, len) => { lengthTo(d, t, s, n, len); pack(d, t); };
/** The note takes the first empty place of the step. */
export const setNote = (d, t, s, n, v) => { noteTo(d, t, s, n, v); pack(d, t); };
export function setVelocity(d, t, s, n, v) { chain(d, t, s, n).forEach((x) => { d[x + 1] = v; }); }

/** The parameter locks: the place of each, and the controller row that names and writes its value (the value of the knob, 0 to 127). */
export const LOCK = [[0, 'p1'], [1, 'p2'], [2, 'p3'], [3, 'p4'], [14, 'p5'], [15, 'p6'], [16, 'p7'], [17, 'p8'], [4, 'cutoff'], [18, 'reso'], [5, 'fdepth'], [6, 'ftime'], [7, 'rate'], [8, 'lpitch'], [9, 'lfilter'], [10, 'gate'], [19, 'pan'], [20, 'level'], [21, 'dice'], [22, 'swing'], [23, 'speed'], [24, 'send'], [25, 'velocity']];
const rowOf = (key) => M.live.rows.find((r) => r.key === (key === 'velocity' ? 'velocity' : `t1.${key}`));
/** A lock on track t: { label, text(value), parse(text) }, or null where its engine has no such knob. */
export function lockOf(d, t, key) {
  const m = /^p(\d)$/.exec(key), r = rowOf(key), k = m ? engineKnob(d[AT.tracks + AT.trackSize * t], m[1] - 1) : null; if (m && !k) return null;
  const label = m ? k.label : ['Filter', 'LFO', 'Sweep'].includes(r.group) ? `${r.group} ${r.label.toLowerCase()}` : r.label, own = m ? knobParse(k) : r.parse;
  return { label, text: (v) => (v < 0 ? '' : m ? knobText(k, v) : String((OWN[key] ?? r.format ?? String)(v))),
    parse: (x) => { const s = String(x).trim(); if (!s || s === '-' || s === '.') return -1; const v = own?.(s) ?? (/^\d+$/.test(s) ? Number(s) : null); return v === null || Number.isNaN(v) ? null : Math.max(0, Math.min(127, v)); } };
}
const OWN = { dice: (v) => `${25 + ((v * 76) >> 7)}%`, swing: (v) => `${(v * 76) >> 7}%`, speed: (v) => String(v >> 2) }; // (as the unit reads the knob)
const noteText = (text) => { const t = String(text).trim(); return !t || t === '-' || t === '.' ? -1 : parseNote(t); };

// ---------------------------------------------------------------- the page: one track and 16 steps of it
export const shownTrack = (d) => Math.min(D.TRACKS - 1, d[D.SHOWN]), shownPage = (d) => Math.min(3, d[D.SHOWN + 1]);
const here = (d, i) => [shownTrack(d), shownPage(d) * PAGE + i], g = { section: 'steps', group: 'Steps' };
export const trackLength = (d, t) => d[AT.play + AT.playSize * t + 2];
const STEP_PARAMS = upTo(PAGE).flatMap((i) => {
  const base = { ...g, offset: AT.steps, size: 1 }, of = `of step ${i + 1}`, lockAt = (d, at) => stepAt(...here(d, i)) + LOCKS + at;
  return [
    ...upTo(NOTES).flatMap((n) => [
      { ...base, key: `s${i}n${n}`, label: `Note ${n + 1} ${of}`, min: -1, max: 127, format: (v) => (v < 0 ? '-' : noteName(v)), parse: noteText, get: (d) => noteOf(d, ...here(d, i), n), set: (d, v) => setNote(d, ...here(d, i), n, v) },
      { ...base, key: `s${i}v${n}`, label: `Velocity ${n + 1} ${of}`, min: 0, max: 127, get: (d) => (noteOf(d, ...here(d, i), n) < 0 ? 0 : d[noteAt(...here(d, i), n) + 1]), set: (d, v) => setVelocity(d, ...here(d, i), n, v) },
      { ...base, key: `s${i}l${n}`, label: `Length ${n + 1} ${of}`, min: 0, max: STEPS, get: (d) => lengthOf(d, ...here(d, i), n), set: (d, v) => setLength(d, ...here(d, i), n, Math.max(1, v)) },
    ]),
    ...LOCK.map(([at, key]) => ({ ...base, key: `s${i}x${at}`, label: `Lock ${at + 1} ${of}`, min: -1, max: 127, format: (v) => (v < 0 ? '-' : String(v)), dynamic: (d) => { const l = lockOf(d, shownTrack(d), key); return l ? { label: `${l.label} ${of}`, format: (v) => l.text(v) || '-', parse: l.parse } : {}; }, get: (d) => { const v = d[lockAt(d, at)]; return v > 127 ? -1 : v; }, set: (d, v) => { d[lockAt(d, at)] = v < 0 ? 255 : v; } })),
  ];
});
const used = (d, t) => { for (let s = 0; s < STEPS; s++) if (upTo(NOTES).some((n) => d[noteAt(t, s, n)] !== 255)) return true; return false; };
const trackNames = (d) => upTo(D.TRACKS).map((t) => [t, `Track ${t + 1}${!d || used(d, t) ? '' : ' (no notes)'}`]);
export const PARAMS = [
  { key: 'showtrack', label: 'Track', section: 'steps', group: 'Shown', offset: D.SHOWN, min: 0, max: D.TRACKS - 1, control: 'list', relayout: true, options: trackNames(), dynamic: (d) => ({ options: trackNames(d) }) },
  { key: 'showpage', label: 'Steps', section: 'steps', group: 'Shown', offset: D.SHOWN + 1, min: 0, max: 3, control: 'list', relayout: true, options: upTo(4).map((p) => [p, `${p * PAGE + 1} to ${(p + 1) * PAGE}`]) },
  ...STEP_PARAMS,
];
export const GRID = {
  wide: true, note: 'A step sets up to six notes, with velocity and length, and values of the track that hold for this step only (parameter locks). A length above 1 ties the note over the next steps.',
  pattern: ({ data, params }) => {
    const by = new Map(params.map((p) => [p.key, p])), [t, first] = here(data, 0), lane = (key, more) => ({ kind: 'bar', height: 36, steps: upTo(PAGE).map((i) => by.get(`s${i}${key}`)), ...more }), at = (i, n) => [data, t, first + i, n];
    const locks = LOCK.map(([x, key]) => [x, lockOf(data, t, key)]).filter(([, l]) => l), some = locks.some(([x]) => upTo(PAGE).some((i) => data[stepAt(t, first + i) + LOCKS + x] !== 255));
    return {
      length: PAGE, stepLabel: (i) => String(first + i + 1), end: Math.max(0, Math.min(PAGE, trackLength(data, t) - first)),
      groups: [{ key: 'notes', label: 'Notes' }, { key: 'length', label: 'Length', title: 'in steps', folded: true }, { key: 'velocity', label: 'Velocity', folded: true }, { key: 'locks', label: 'Parameter locks', folded: !some }],
      lanes: [
        ...upTo(NOTES).map((n) => lane(`n${n}`, { group: 'notes', label: `Note ${n + 1}`, min: -1, max: 127, zero: -1, input: 'note', octave: -1, parse: noteText, shortNames: ['', ...upTo(128).map((v) => noteName(v))], show: (v) => (v < 0 ? '' : noteName(v)), hint: 'A note name (C4 is 60) or number; empty: none' })),
        ...upTo(NOTES).map((n) => lane(`l${n}`, { group: 'length', label: `Length ${n + 1}`, min: 1, max: STEPS, zero: 0, blank: (i) => noteOf(...at(i, n)) < 0 || isTied(...at(i, n)), hint: 'In steps; empty: no note starts here' })),
        ...upTo(NOTES).map((n) => lane(`v${n}`, { group: 'velocity', label: `Velocity ${n + 1}`, min: 0, max: 127, zero: 0, blank: (i) => noteOf(...at(i, n)) < 0 })),
        ...locks.map(([x, l]) => lane(`x${x}`, { group: 'locks', label: l.label, min: -1, max: 127, zero: -1, show: l.text, parse: l.parse, hint: 'Holds for this step only; empty: the setting of the track' })),
      ],
    };
  },
};
