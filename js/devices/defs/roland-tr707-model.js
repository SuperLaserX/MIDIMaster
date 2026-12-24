// The patterns and tracks of the TR-707 and TR-727 in the shared groove model (def.groove). No DOM; the bytes are in
// roland-tr707-memory.js. A step is one tick, so a pattern's ppq is the steps its scale has in a quarter note.
import * as M from './roland-tr707-memory.js';
import { padLabel } from './drum-pads.js';

const { clamp, upTo } = M;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
export const PART = 'R';
/** What a hit is sent as when the editor plays: a step without accent, a weaker and a stronger one (the unit knows no more). */
export const VEL = [80, 104, 127];
export const part = () => ({ key: PART, label: 'Voices', kind: 'drum', channel: 0, kit: PART, vel: VEL[0], mute: false });
/** T: { names: 16 voices as the panel prints them, notes: 16 key numbers }. Keys 12 and 13 play the same voice. */
export const padOf = (T, k) => (k === 11 ? `12-13 ${T.names[k]}` : padLabel(String(k + 1), T.names[k]).label);
export const kitOf = (T) => ({ key: PART, label: 'Main Keys', note: 'A hit has no level of its own: an accent makes the whole step louder.', map: M.KEYS.map((k) => ({ note: T.notes[k], pad: String(k + 1), sound: T.names[k], label: padOf(T, k) })) });

export function patternWord(rec) {
  const p = M.decodePattern(rec), n = p.steps.slice(0, p.last).reduce((a, s) => a + s.hits.length, 0);
  return `${n ? `${many(p.last, 'step')} ${M.SCALES[p.scale][0]}, ${many(n, 'hit')}` : '--'}${p.chain ? ', chained to the next' : ''}`;
}
export function patternModel(T, rec, tempo = 120) {
  const p = M.decodePattern(rec), events = [];
  p.steps.slice(0, p.last).forEach((st, tick) => {
    for (const h of st.hits) events.push({ part: PART, tick, note: T.notes[h.key], vel: VEL[st.accent], gate: 1, flam: h.flam ? 1 : 0 });
    if (st.accent) events.push({ part: PART, tick, ctl: 'accent', value: st.accent });
  });
  return { name: '', ppq: M.SCALES[p.scale][1], length: p.last, timeSig: [4, 4], tempo, swing: 0.5, parts: [part()], events };
}
/** Two keys that share a voice: only one of them can be in a step. */
const rival = (a, b) => a !== b && M.VOICES[a][1] === M.VOICES[b][1] && M.VOICES[a][0] < 2 && M.VOICES[b][0] < 2;
/**
 * The page's pattern over the record it was (its settings, and the steps behind the last one, which the unit keeps)
 * -> { data, foreign (notes no key has), shared (hits that gave way to a new one on the same voice) }
 */
export function patternBytes(T, model, base) {
  const was = M.decodePattern(base), last = clamp(model.length, 1, M.STEPS), steps = [];
  let foreign = 0, shared = 0, flam = was.flam;
  for (let s = 0; s < M.STEPS; s++) {
    const ev = model.events.filter((e) => Math.round(e.tick) === s), old = was.steps[s];
    if (s >= last || (s >= was.last && !ev.length)) { steps.push(old); continue; }
    const accent = clamp(ev.filter((e) => e.ctl === 'accent').at(-1)?.value ?? 0, 0, 2), hits = [];
    for (const e of ev) {
      if (e.note === undefined || e.ctl !== undefined) continue;
      let key = T.notes.indexOf(e.note);
      if (key < 0) { foreign++; continue; }
      if (key === 2 && e.flam) key = 3; // a flam of the two snare voices is one bit pattern: the unit shows and sends it as the second
      const h = { key, flam: !!e.flam && M.FLAMS.includes(key), old: old.hits.some((x) => x.key === key) };
      const twin = hits.find((x) => x.key === key);
      if (twin) twin.flam ||= h.flam; else hits.push(h);
      if (h.flam && !flam && !old.hits.some((x) => x.key === key && x.flam)) flam = 1; // as the unit does: the first flam in a pattern switches the shortest interval on
    }
    const stays = hits.filter((h, i) => !hits.some((x, j) => rival(h.key, x.key) && (h.old !== x.old ? h.old : !h.old && j > i)));
    shared += hits.length - stays.length;
    steps.push({ accent, hits: stays });
  }
  const next = { ...was, last, flam, steps }, data = M.encodePattern(next);
  // nothing the page shows has changed: the record stays as it is, with bits no panel makes
  return { data: M.same(data, M.encodePattern(was)) ? base : data, foreign, shared };
}
export const lengthsOf = () => upTo(M.STEPS).map((i) => [i + 1, many(i + 1, 'step')]);
export const NOTE_FIELDS = [{ key: 'flam', label: 'Flam', min: 0, max: 1, default: 0, options: [[0, '-'], [1, 'Flam']] }];
export const ACCENTS = [[1, 'Weaker'], [2, 'Stronger']];

// ------------------------------------------------------------------ tracks
/** Bars with the same pattern one after the other are one step with repeats. */
export function trackModel(bytes) {
  const steps = [];
  for (const b of bytes) { const pattern = b & 63, l = steps.at(-1); if (l?.pattern === pattern) l.repeats++; else steps.push({ pattern, repeats: 1 }); }
  return { name: '', loop: 0, steps };
}
export const trackBytes = (song, room = M.BARS) => Uint8Array.from(song.steps.flatMap((s) => Array(clamp(s.repeats ?? 1, 1, M.BARS)).fill(clamp(s.pattern, 0, 63))).slice(0, room));
export const trackLength = (song) => song.steps.reduce((n, s) => n + clamp(s.repeats ?? 1, 1, M.BARS), 0);
export const trackWord = (bytes) => (bytes.length ? many(bytes.length, 'bar') : '--');
/** What one bar plays: the pattern's whole chain, with its shuffle, 24 ticks in a quarter note. */
export function barPattern(T, i, recOf, tempo = 120) {
  const events = [];
  let at = 0;
  for (const n of M.chainOf(i, recOf)) {
    const rec = recOf(n), d = M.decodePattern(rec), p = patternModel(T, rec, tempo), t = 24 / p.ppq, late = M.canShuffle(d.scale) ? M.SHUFFLE_TICKS[d.scale][d.shuffle] : 0;
    for (const e of p.events) events.push({ ...e, tick: at + e.tick * t + (e.tick & 1 ? late : 0), ...(e.gate ? { gate: 2 } : {}) });
    at += p.length * t + (p.length & 1 ? late : 0); // the unit makes the first step of a pair longer: an odd one has no second to make up for it
  }
  return { name: '', ppq: 24, length: at, timeSig: [4, 4], tempo, swing: 0.5, parts: [part()], events };
}

// ------------------------------------------------------------------ what waits to be sent
export function pendingItems(st) {
  const order = (m) => [...m].sort((a, c) => a[0] - c[0]), items = [];
  for (const [i, rec] of order(st.patterns)) items.push({ key: `patterns:${i}`, label: M.placeName('patterns', i), detail: patternWord(rec), undo: () => st.patterns.delete(i) });
  for (const [i, rec] of order(st.tracks)) items.push({ key: `tracks:${i}`, label: M.placeName('tracks', i), detail: trackWord(rec), undo: () => st.tracks.delete(i) });
  return items;
}
