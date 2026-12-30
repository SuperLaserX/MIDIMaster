// Yamaha PSS-480 / PSS-580 / PSS-680: the Custom Drummer pattern as the groove page shows it, and back. No DOM.
import * as M from './yamaha-pss480-format.js';
import { sortEvents, isNote } from '../generic/groove/model.js';

export const PPQ = 24, FIRST_NOTE = 32, LAST_SOUND = 47;
export const NORMAL_VEL = 110, SOFT_VEL = 70, SPLIT_VEL = 90;
export const PARTS = [
  { key: 'r', label: 'Hits', kind: 'drum', kit: 'r', channel: 15 },
  { key: 's', label: 'Rolls', kind: 'drum', kit: 'r', channel: 15 },
];
/** The pattern's bytes as a groove pattern. */
export function toGroove(bytes) {
  const d = M.tidyDrums(bytes), beats = M.beatsOf(d), seen = new Set(), events = [];
  for (let row = 0; row < M.ROWS; row++) {
    const s = d[M.SOUND_AT + row];
    if (!(s & 63)) continue;
    for (const tick of M.hitsOf(d, row, beats)) {
      if (seen.has(`${s}/${tick}`)) continue;
      seen.add(`${s}/${tick}`);
      events.push({ part: s & M.ROLL ? 's' : 'r', tick, note: FIRST_NOTE + (s & 63), vel: s & M.SOFT ? SOFT_VEL : NORMAL_VEL, gate: M.isTriplet(d, row, Math.floor(tick / PPQ)) ? 4 : 3 });
    }
  }
  return sortEvents({ name: '', ppq: PPQ, timeSig: [beats === 8 ? 4 : beats, 4], tempo: 120, swing: 0.5, length: beats * PPQ, parts: PARTS.map((x) => ({ ...x })), events, pss: Array.from(d) });
}
const soundOf = (e) => e.note - FIRST_NOTE | (e.vel < SPLIT_VEL ? M.SOFT : 0) | (e.part === 's' ? M.ROLL : 0);
const print = (p, k = 1) => JSON.stringify([...new Set(p.events.filter(isNote).map((e) => `${soundOf(e)}/${Math.round(e.tick * k)}`))].sort());
/**
 * A groove pattern as the unit's bytes, over the pattern it was made from: { bytes, lines } (lines: what had to be changed).
 * A row's beat has 8 steps or 6 (triplets): the kind that its hits are nearest to.
 */
export function fromGroove(p) {
  const was = M.tidyDrums(p.pss ?? M.initDrums()), d = was.slice(), k = PPQ / p.ppq, beats = M.clamp((p.length * k) / PPQ, 1, M.BEATS), lines = [];
  d[0] = d[0] & 8 | beats - 1 || 8;
  if (beats === M.beatsOf(was) && print(p, k) === print(toGroove(was))) return { bytes: d, lines };
  const rows = new Map();
  let outside = 0;
  for (const e of p.events.filter(isNote)) {
    const n = e.note - FIRST_NOTE, tick = e.tick * k;
    if (n < 1 || n > 63 || tick >= beats * PPQ) { outside++; continue; }
    const s = soundOf(e);
    (rows.get(s) ?? rows.set(s, []).get(s)).push(tick);
  }
  if (rows.size > M.ROWS) throw new Error(`A pattern has ${M.ROWS} rows: one for each sound, its soft hits, its rolls. This one needs ${rows.size}. Take some out.`);
  // a sound stays in its row; a row that is not used is free
  const place = new Map();
  M.seq(M.ROWS).forEach((r) => { const s = was[M.SOUND_AT + r]; if (rows.has(s) && !place.has(s)) place.set(s, r); });
  const free = M.seq(M.ROWS).filter((r) => ![...place.values()].includes(r));
  for (const s of rows.keys()) if (!place.has(s)) place.set(s, free.shift());
  d.fill(0, M.SOUND_AT, M.LEVEL_AT); d.fill(0, M.MARK_AT);
  let moved = 0;
  for (const [s, ticks] of rows) {
    const r = place.get(s), old = was[M.SOUND_AT + r] === s ? r : -1;
    d[M.SOUND_AT + r] = s;
    if (old >= 0 && r < 16) d[M.MARK_AT + r] = was[M.MARK_AT + r];
    for (let b = 0; b < beats; b++) {
      const here = ticks.filter((t) => Math.floor(t / PPQ) === b).map((t) => t - b * PPQ);
      const off = (w) => here.reduce((a, t) => a + Math.abs(t - Math.min(24 / w - 1, Math.round(t / w)) * w), 0);
      const keep = old >= 0 && M.isTriplet(was, old, b), three = off(4), two = off(3), t = three === two ? keep : three < two, w = t ? 4 : 3;
      if (t) d[M.TRIPLET_AT + r] |= 1 << (7 - b);
      if (off(w)) moved++;
      for (const x of here) d[M.STEPS_AT + r * M.BEATS + b] |= 1 << M.stepBit(Math.min(24 / w - 1, Math.round(x / w)), t);
    }
    // beats after the end keep what they had
    for (let b = beats; old >= 0 && b < M.BEATS; b++) { d[M.STEPS_AT + r * M.BEATS + b] = was[M.STEPS_AT + old * M.BEATS + b]; if (M.isTriplet(was, old, b)) d[M.TRIPLET_AT + r] |= 1 << (7 - b); }
  }
  if (moved) lines.push(`Hits between the steps went to the nearest one in ${moved} beat${moved > 1 ? 's' : ''}. A sound has 8 steps in a beat, or 6.`);
  if (outside) lines.push(`${outside} hit${outside > 1 ? 's' : ''} outside the pattern or its sounds left out.`);
  return { bytes: d, lines };
}
