// Behringer RD-8: patterns and songs as the groove pages show them (js/devices/generic/groove/model.js), and the editor's copy
// of what was read. A step is one tick; a voice is a note of one drum part (fixed notes here, whatever the unit's note map is);
// what a step does besides is a field of the note. Accent, filter cutoff and the random steps are lanes.
import { P, S, SHARED, STEPS, DEFAULT_NOTES, PATTERN, initPattern, initSong, same } from './behringer-rd8-codec.js';
import { VOICES, PER_QUARTER, REPEATS, HOLD, repeatOf, withRepeat, partsOf } from './behringer-rd8-params.js';

const PART = 'RD', at = SHARED.pattern;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const randomAt = (d, i) => (d[P.randomSteps + (i >> 3)] >> (i & 7)) & 1;

// ------------------------------------------------------------------ the editor's copy
const states = new WeakMap();
/** x: the device module, or its ctx. Entries: { read: the bytes the unit has (null: not read), data: as edited }. */
export function stateOf(x) {
  const key = x.loadedKeys ?? x.loaded ?? x;
  if (!states.has(key)) states.set(key, { patterns: new Map(), songs: new Map(), place: null, song: null, using: null, at: 0, version: null });
  return states.get(key);
}
export const placeKey = (song, pattern) => song * 16 + pattern;
export const took = (st, what, key, data) => { st[what].set(key, { read: Uint8Array.from(data), data: Uint8Array.from(data) }); st.at = Date.now(); };
export function keep(st, what, key, data) {
  const read = st[what].get(key)?.read ?? null;
  st[what].set(key, { read, data: Uint8Array.from(data) });
}
export const edited = (e) => !!e && !same(e.read, e.data);

// ------------------------------------------------------------------ patterns
export function patternModel(d) {
  const events = [], last = d[P.last];
  for (let i = 0; i < last; i++) {
    if (d[P.track(0) + i] & 1) events.push({ part: PART, tick: i, ctl: 'accent', value: 1 });
    if (randomAt(d, i)) events.push({ part: PART, tick: i, ctl: 'random', value: 1 });
    events.push({ part: PART, tick: i, ctl: 'cutoff', value: d[at.cutoff + i] });
    for (let v = 0; v < 11; v++) {
      const b = d[P.track(v + 1) + i];
      if (b & 1) events.push({ part: PART, tick: i, note: DEFAULT_NOTES[v], vel: 100, gate: 1, prob: (b >> 2) & 1, flam: (b >> 3) & 1, repeat: repeatOf(b) });
    }
  }
  return { name: '', ppq: PER_QUARTER[d[at.stepSize]] ?? 4, timeSig: [4, 4], tempo: d[at.tempo], swing: 0.5, length: last, parts: [{ key: PART, label: 'RD-8', kind: 'drum', channel: 9, kit: 'voices' }], events };
}
/** The pattern put into the bytes `base`: what the page does not show (steps after the last one, bits it has no word for) stays. */
export function patternBytes(p, base) {
  const d = Uint8Array.from(base?.length === PATTERN ? base : initPattern());
  const was = d[P.last], last = clamp(p.length ?? was, 1, STEPS), shown = Math.min(was, last);
  d[P.last] = last;
  if (p.tempo) d[at.tempo] = clamp(p.tempo, 20, 240);
  const notes = new Map(), lanes = { accent: new Map(), cutoff: new Map(), random: new Map() };
  for (const e of p.events) {
    const i = Math.round(e.tick);
    if (i < 0 || i >= last) continue;
    if (e.ctl !== undefined) lanes[e.ctl]?.set(i, e.value);
    else { const v = DEFAULT_NOTES.indexOf(e.note); if (v >= 0) notes.set(`${v}:${i}`, e); }
  }
  for (let i = 0; i < last; i++) {
    const hidden = i >= shown; // was after the last step: only what is new changes it
    const step = (o, e) => {
      let b = d[o];
      if (!e) { if (!hidden && b & 1) d[o] = b & HOLD; return; }
      b |= 1;
      if (e.prob !== undefined) b = e.prob ? b | 4 : b & ~4;
      if (e.flam !== undefined) b = e.flam ? b | 8 : b & ~8;
      if (e.repeat !== undefined && e.repeat !== repeatOf(b)) b = withRepeat(b, e.repeat);
      d[o] = b;
    };
    for (let v = 0; v < 11; v++) step(P.track(v + 1) + i, notes.get(`${v}:${i}`));
    step(P.track(0) + i, lanes.accent.get(i) ? {} : null);
    const r = lanes.random.get(i), o = P.randomSteps + (i >> 3);
    if (r) d[o] |= 1 << (i & 7); else if (!hidden) d[o] &= ~(1 << (i & 7));
    if (lanes.cutoff.has(i)) d[at.cutoff + i] = clamp(lanes.cutoff.get(i), 0, 255);
    else if (lanes.cutoff.size && !hidden) d[at.cutoff + i] = 127; // a step whose point was taken away; no points at all: a new or loaded pattern, the filter stays
  }
  return d;
}
export const NOTE_FIELDS = [
  { key: 'prob', label: 'Probability', options: [[0, 'off'], [1, 'on']], help: 'On: it plays as often as the pattern\'s Probability says' },
  { key: 'flam', label: 'Flam', options: [[0, 'off'], [1, 'on']], help: 'On: it is hit twice' },
  { key: 'repeat', label: 'Repeat', options: REPEATS, help: 'Note repeat: hits within the step' },
];
export const LANES = [
  { key: 'accent', label: 'Accent', min: 0, max: 1, format: (v) => (v ? 'on' : 'off') },
  { key: 'random', label: 'Random', min: 0, max: 1, format: (v) => (v ? 'on' : 'off') },
  { key: 'cutoff', label: 'Filter cutoff', min: 0, max: 255 },
];
export const KIT = { key: 'voices', label: 'Voices', note: 'A hit has no velocity on the RD-8: accents make a step louder.', map: VOICES.map((label, v) => ({ note: DEFAULT_NOTES[v], sound: label, label })) };

// ------------------------------------------------------------------ songs
export const songModel = (d) => ({ name: '', loop: 0, steps: Array.from({ length: partsOf(d) }, (_, i) => ({ pattern: d[S.parts + i], repeats: d[S.repeats + i] })) });
export function songBytes(song, base) {
  const d = Uint8Array.from(base ?? initSong()), steps = song.steps.slice(0, 16), was = partsOf(d);
  steps.forEach((x, i) => { d[S.parts + i] = clamp(x.pattern, 0, 15); d[S.repeats + i] = clamp(x.repeats ?? 1, 0, 255); });
  for (let i = steps.length; i < was; i++) d[S.parts + i] = S.END;
  if (steps.length < 16) d[S.parts + steps.length] = S.END;
  return d;
}
