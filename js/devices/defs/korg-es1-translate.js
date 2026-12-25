// The ES-1 and the Head Library. Its sounds are the user's samples, so a pattern translates as a kit: level, pan, tune and
// filter of its parts; the steps, a song and the global settings travel only between ES-1s.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as D from './korg-es1-data.js';

const FAMILY = 'korg-es1', KIT = D.upTo(D.SLICE);
export function patternToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: `ES-1 pattern ${D.patternWord(d)}`,
    notes: KIT.filter((n) => D.sampleOf(d, n) >= 0).map((n) => { const p = D.part(n); return { note: D.NOTES[n], label: `Part ${D.PART_NAMES[n]}`, name: `Sample ${D.sampleName(D.sampleOf(d, n))}`, level: d[p.level] / 127, pan: clamp((d[p.pan] - 64) / 63 * 100, -100, 100) / 100 }; }),
    extra: { family: FAMILY, model: FAMILY, pattern: toBase64(d), match: hashBytes(d) },
  };
}
export function patternFromCommon(c, base) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null;
  if (own?.length === D.PATTERN) { r.mapped.push('the whole pattern'); return { data: own, report: r, choices: [] }; }
  const d = Uint8Array.from(base?.length === D.PATTERN ? base : D.initPattern()), free = [...KIT];
  // the factory's places: a drum goes to the part whose note number is the same kind of drum
  const kinds = { 36: 0, 35: 0, 38: 1, 40: 2, 37: 2, 39: 3, 41: 3, 43: 4, 45: 4, 42: 7, 44: 7, 46: 8 };
  let used = 0, lost = 0;
  for (const n of (c?.notes ?? []).filter((x) => typeof x?.note === 'number')) {
    const want = kinds[gmNoteOf([n.name, n.label].filter(Boolean).join(' ')) ?? n.note], at = free.includes(want) ? want : undefined;
    if (at === undefined) { lost++; continue; }
    free.splice(free.indexOf(at), 1); used++;
    const p = D.part(at);
    if (typeof n.level === 'number') d[p.level] = clamp(n.level * 127, 0, 127);
    if (typeof n.pan === 'number') d[p.pan] = clamp(64 + n.pan * 63, 0, 127);
  }
  if (used) r.approximated.push(`level and pan of ${used} drum${used === 1 ? '' : 's'}, on the part of the same kind`);
  if (lost) r.dropped.push(`${lost} more drum${lost === 1 ? '' : 's'}`);
  r.dropped.push('the sounds: the ES-1 plays its own samples');
  return { data: d, report: tidy(r), choices: [] };
}
/** Data that only an ES-1 takes: what: 'song'. */
export const native = (what, name, init, ok) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: FAMILY, data: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.data ? fromBase64(c.extra.data) : null;
    if (d && ok(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push('a song of another model: it does not translate');
    return { data: Uint8Array.from(base?.length ? base : init()), report: r };
  },
});
