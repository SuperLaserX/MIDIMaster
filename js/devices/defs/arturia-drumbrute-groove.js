// Arturia DrumBrute: a pattern as the groove page shows it (js/devices/generic/groove/model.js) and the editor's copy of what was
// read. A step is one tick, a drum is a note of one part (the notes of a new unit, whatever its drum map is now).
import { P, STEPS, TRACKS, PATTERN, COUNT, trackAt, stepAt, initPattern, same } from './arturia-drumbrute-codec.js';
import { DRUMS, DEFAULT_NOTES, PER_QUARTER, lastOf, lengthOf, tempoOf } from './arturia-drumbrute-params.js';

const PART = 'DB', clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

const states = new WeakMap();
/** x: the device module, or its ctx. Entries: { read: the bytes the unit has (null: not read), data: as edited }. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { patterns: new Map(), place: null, shown: 0, at: 0 });
  return states.get(key);
}
export const placeKey = (bank, i) => bank * COUNT + i;
export const took = (st, key, data) => { st.patterns.set(key, { read: Uint8Array.from(data), data: Uint8Array.from(data) }); st.at = Date.now(); };
export const keep = (st, key, data) => { st.patterns.set(key, { read: st.patterns.get(key)?.read ?? null, data: Uint8Array.from(data) }); };
export const edited = (e) => !!e && !same(e.read, e.data);

export function patternModel(d) {
  const events = [], length = lengthOf(d);
  for (let i = 0; i < length; i++) for (let t = 0; t < TRACKS; t++) {
    if (d[stepAt('on', t, i)]) events.push({ part: PART, tick: i, note: DEFAULT_NOTES[t], vel: d[stepAt('velocity', t, i)], gate: 1, repeat: d[stepAt('repeat', t, i)], shift: d[stepAt('shift', t, i)] - 50 });
  }
  return { name: '', ppq: PER_QUARTER[d[P.division]] ?? 4, timeSig: [4, 4], tempo: tempoOf(d), swing: 0.5, length, parts: [{ key: PART, label: 'DrumBrute', kind: 'drum', channel: 9, kit: 'drums' }], events };
}
/** The pattern put into the bytes `base`: steps after the last one stay as they are. */
export function patternBytes(p, base) {
  const d = Uint8Array.from(base?.length === PATTERN ? base : initPattern()), was = lengthOf(d), length = clamp(p.length ?? was, 1, STEPS);
  if (length !== was) for (let t = 0; t < TRACKS; t++) { const n = lastOf(d, t); d[trackAt('last', t)] = !d[P.poly] || n === was ? length : Math.min(n, length); }
  if (p.tempo) { const v = clamp(p.tempo * 100, 3000, 30000); d[0] = v >> 8; d[1] = v & 255; }
  const notes = new Map();
  for (const e of p.events) { const i = Math.round(e.tick), t = DEFAULT_NOTES.indexOf(e.note); if (e.ctl === undefined && t >= 0 && i >= 0 && i < length) notes.set(t * STEPS + i, e); }
  for (let t = 0; t < TRACKS; t++) for (let i = 0; i < length; i++) {
    const e = notes.get(t * STEPS + i), put = (plane, v) => { d[stepAt(plane, t, i)] = v; };
    if (e) { put('on', 1); put('velocity', clamp(e.vel ?? 100, 1, 127)); put('repeat', clamp(e.repeat ?? 1, 1, 4)); put('shift', clamp((e.shift ?? 0) + 50, 0, 100)); }
    else if (i < was && d[stepAt('on', t, i)]) { put('on', 0); put('velocity', 100); put('repeat', 1); put('shift', 50); }
  }
  return d;
}
export const NOTE_FIELDS = [
  { key: 'repeat', label: 'Repeat', options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']], default: 1, help: 'Hits within the step' },
  { key: 'shift', label: 'Shift %', min: -50, max: 50, default: 0, help: 'Earlier (-) or later (+), in % of a step' },
];
export const KIT = { key: 'drums', label: 'Drums', note: 'Hits of the velocity "Accent from" (Settings page) and more are accents.', map: DRUMS.map((label, t) => ({ note: DEFAULT_NOTES[t], sound: label, label })) };
