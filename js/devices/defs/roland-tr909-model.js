// The patterns and tracks of the Roland TR-909 in the shared groove model (def.groove). No DOM; the bytes are in
// roland-tr909-memory.js. A step is one tick, so a pattern's ppq is the steps its scale has in a quarter note.
import * as M from './roland-tr909-memory.js';

const { clamp, upTo } = M;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** The two parts: the unit's voices, the 16 external instruments. */
export const PART = 'R', EXT = 'E';
/** Key numbers: the voices by VOICES, the external instruments. */
export const NOTES = [36, 38, 41, 45, 48, 37, 39, 42, 46, 49, 51], EXT_NOTE = 36;
/** What a hit shows and plays as: normal, normal in a step with total accent, accent. From STRONG on a hit is an accent. */
export const VEL = { normal: 80, total: 100, accent: 127 }, STRONG = 104;
const EXT_VEL = [64, 100]; // (the unit sends 64, and more with the accent)
export const parts = () => [
  { key: PART, label: 'TR-909 voices', kind: 'drum', channel: 9, kit: PART, vel: VEL.normal, mute: false },
  { key: EXT, label: 'External instrument', kind: 'drum', channel: 10, kit: EXT, vel: EXT_VEL[0], mute: false },
];
export const kitOf = (key) => (key === EXT
  ? { key: EXT, label: 'Main Keys 1-16', note: 'The unit sends these hits to its MIDI OUT and does not play them itself.', map: upTo(16).map((n) => ({ note: EXT_NOTE + n, pad: String(n + 1), sound: `Ext ${n + 1}`, label: `Ext ${n + 1}` })) }
  : { key: PART, label: 'Main Keys', note: `A drum, a tom and the closed hi-hat have two levels: normal, and accent (velocity ${STRONG} or more, Shift+click in TR-REC). The other voices have one.`, map: M.VOICES.map(([name, keys], v) => ({ note: NOTES[v], pad: keys, sound: name, label: `${name} (${keys})` })) });

export function patternWord(rec) {
  const p = M.decodePattern(rec), steps = p.steps.slice(0, p.last), n = steps.reduce((a, s) => a + s.hits.length, 0), x = steps.reduce((a, s) => a + s.ext.length, 0);
  return `${n || x ? `${many(p.last, 'step')} ${M.SCALES[p.scale][0]}, ${many(n, 'hit')}${x ? `, ${x} external` : ''}` : '--'}${p.chain ? ', chained to the next' : ''}`;
}
export function patternModel(rec, tempo = 120) {
  const p = M.decodePattern(rec), events = [];
  p.steps.slice(0, p.last).forEach((st, tick) => {
    for (const h of st.hits) events.push({ part: PART, tick, note: NOTES[h.v], vel: h.accent ? VEL.accent : st.accent ? VEL.total : VEL.normal, gate: 1, flam: h.flam ? 1 : 0 });
    for (const n of st.ext) events.push({ part: EXT, tick, note: EXT_NOTE + n, vel: EXT_VEL[st.extAccent ? 1 : 0], gate: 1, flam: 0 });
    if (st.accent) events.push({ part: PART, tick, ctl: 'accent', value: 1 });
    if (st.extAccent) events.push({ part: EXT, tick, ctl: 'accent', value: 1 });
  });
  return { name: '', ppq: M.SCALES[p.scale][1], length: p.last, timeSig: [4, 4], tempo, swing: 0.5, parts: parts(), events };
}
/**
 * The page's pattern over the record it was (its settings, and the steps behind the last one, which the unit keeps)
 * -> { data, foreign (notes no key has), shared (a hi-hat that gave way to the other one) }
 */
export function patternBytes(model, base) {
  const was = M.decodePattern(base), last = clamp(model.length, 1, M.STEPS), steps = [];
  let foreign = 0, shared = 0;
  for (let s = 0; s < M.STEPS; s++) {
    const ev = model.events.filter((e) => Math.round(e.tick) === s), old = was.steps[s];
    if (s >= last || (s >= was.last && !ev.length)) { steps.push(old); continue; }
    const accentOf = (key) => !!ev.filter((e) => (e.part ?? PART) === key && e.ctl === 'accent').at(-1)?.value;
    const hits = new Map(), ext = new Set();
    for (const e of ev) {
      if (e.note === undefined || e.ctl !== undefined) continue;
      if (e.part === EXT) { const n = e.note - EXT_NOTE; if (n >= 0 && n < 16) ext.add(n); else foreign++; continue; }
      const v = NOTES.indexOf(e.note), kind = M.VOICES[v]?.[4];
      if (v < 0) { foreign++; continue; }
      const h = hits.get(v) ?? { v, accent: false, flam: false };
      if (kind === 'flam' && e.flam) h.flam = true;
      if ((kind === 'flam' || kind === 'level') && e.vel >= STRONG) h.accent = true;
      hits.set(v, h);
    }
    if (hits.has(M.CLOSED) && hits.has(M.OPEN)) { // two bits for both: the new one stays
      hits.delete(old.hits.some((x) => x.v === M.OPEN) ? M.OPEN : M.CLOSED);
      shared++;
    }
    steps.push({ accent: accentOf(PART), extAccent: accentOf(EXT), hits: [...hits.values()], ext: [...ext] });
  }
  const data = M.encodePattern({ ...was, last, steps });
  // nothing the page shows has changed: the record stays as it is
  return { data: M.same(data, M.encodePattern(was)) ? base : data, foreign, shared };
}
export const lengthsOf = () => upTo(M.STEPS).map((i) => [i + 1, many(i + 1, 'step')]);
export const NOTE_FIELDS = [{ key: 'flam', label: 'Flam', min: 0, max: 1, default: 0, options: [[0, '-'], [1, 'Flam']], help: 'A flam: two hits close together. For the bass drum, the snare drum and the toms. The time between them: Pattern details.' }];

// ------------------------------------------------------------------ tracks
/** Bars with the same pattern one after the other are one step with repeats. */
export function trackModel(t, rec) {
  const steps = [];
  for (const b of rec.subarray(1)) { const pattern = M.patternAt(t, b), l = steps.at(-1); if (l?.pattern === pattern) l.repeats++; else steps.push({ pattern, repeats: 1 }); }
  return { name: '', loop: 0, steps };
}
/** The song of track t over the record it was (its tempo). Only patterns of its own bank. */
export function trackBytes(t, song, was, room = M.BARS) {
  const from = (t >> 2) * M.PER_BANK, bars = song.steps.flatMap((s) => Array(clamp(s.repeats ?? 1, 1, M.BARS)).fill(M.barOf(clamp(s.pattern, from, from + M.PER_BANK - 1)))).slice(0, room);
  return Uint8Array.from([was[0], ...bars]);
}
export const trackLength = (song) => song.steps.reduce((n, s) => n + clamp(s.repeats ?? 1, 1, M.BARS), 0);
export const trackWord = (rec) => `${M.barsOf(rec) ? many(M.barsOf(rec), 'bar') : '--'}${rec[0] ? `, tempo ${M.tempoOfTrack(rec)}` : ''}`;
/** What one bar plays: the pattern's whole chain, with its shuffle, 48 ticks in a quarter note. */
export function barPattern(i, recOf, tempo = 120) {
  const events = [];
  let at = 0;
  for (const n of M.chainOf(i, recOf)) {
    const d = M.decodePattern(recOf(n)), p = patternModel(recOf(n), tempo), t = 48 / p.ppq, late = M.lateOf(d.scale, d.shuffle);
    for (const e of p.events) events.push({ ...e, tick: at + e.tick * t + (e.tick & 1 ? late : 0), ...(e.gate ? { gate: 2 } : {}) });
    at += p.length * t;
  }
  return { name: '', ppq: 48, length: at, timeSig: [4, 4], tempo, swing: 0.5, parts: parts(), events };
}

// ------------------------------------------------------------------ what waits to be sent
export function pendingItems(st) {
  const order = (m) => [...m].sort((a, c) => a[0] - c[0]), items = [];
  for (const [i, rec] of order(st.patterns)) items.push({ key: `patterns:${i}`, label: M.placeName('patterns', i), detail: patternWord(rec), undo: () => st.patterns.delete(i) });
  for (const [i, rec] of order(st.tracks)) items.push({ key: `tracks:${i}`, label: M.placeName('tracks', i), detail: trackWord(rec), undo: () => st.tracks.delete(i) });
  return items;
}
