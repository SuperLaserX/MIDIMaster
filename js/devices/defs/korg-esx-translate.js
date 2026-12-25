// The ESX-1 and EMX-1 and the Head Library. A pattern translates as a drum kit (level and pan of its drum parts). Between the
// two units it keeps more: name, tempo, steps, notes, effects, motion, and every setting that both have. The sounds stay: the
// ESX-1 plays its user's samples, the EMX-1 its own waveforms.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as B from './korg-esx-data.js';

const FAMILY = 'korg-electribe-x', { upTo, STEPS, MOTIONS, FREE, u16, put16 } = B;
const cache = {}, dataFor = (which) => cache[which] ??= B.unitData(which);

/** A pattern of unit F for unit T. base: whose sounds stay. -> { data, lines } */
export function convertPattern(F, T, d, base) {
  const out = Uint8Array.from(base?.length === T.PATTERN ? base : T.initPattern());
  out.set(d.subarray(0, 16)); out.set(d.subarray(F.fx, F.fx + 12), T.fx);
  const from = (n) => F.parts[n], pair = new Map(); // part of F -> part of T
  F.drumRows.slice(0, 9).forEach((n, i) => pair.set(n, T.drumRows[i])); F.keyParts.forEach((n, i) => { if (T.keyParts[i] !== undefined) pair.set(n, T.keyParts[i]); });
  for (const [a, b] of pair) {
    const p = from(a), q = T.parts[b];
    for (const key of Object.keys(p.k.at)) {
      const f = F.field(a, key), t = T.field(b, key); if (!t) continue;
      if (key === 'dest') { const at = q.k.dest.indexOf(p.k.dest[F.get(d, f)]); if (at >= 0) T.put(out, t, at); } else T.put(out, t, F.get(d, f));
    }
    for (const w of [0x10, 0x12, 0x14, 0x16]) put16(out, w, u16(out, w) & ~(1 << q.bit) | (u16(d, w) >> p.bit & 1) << q.bit);
    for (const s of upTo(STEPS)) if (p.k.notes) { out[q.at + q.k.notes + s] = d[p.at + p.k.notes + s]; out[q.at + q.k.gates + s] = d[p.at + p.k.gates + s]; } else B.setBit(out, q.at + q.k.steps, s, B.bit(d, p.at + p.k.steps, s));
  }
  // parts that only the other unit has stay without notes
  upTo(T.PARTS).filter((n) => ![...pair.values()].includes(n)).forEach((n) => { const q = T.parts[n]; if (q.k.notes) for (const s of upTo(STEPS)) out[q.at + q.k.notes + s] |= 0x80; else out.fill(0, q.at + q.k.steps, q.at + q.k.steps + 16); });
  T.accents.forEach((a, i) => { const x = F.accents[Math.min(i, F.accents.length - 1)]; out.set(d.subarray(x.at, x.at + 18), a.at); });
  const back = new Map(T.DESTS.map((x) => [x.fx !== undefined ? `fx${x.fx}` : x.accent !== undefined ? `ac${x.accent}` : `${x.n}/${x.k}`, x.id])); let moved = 0, lost = 0;
  for (const i of upTo(MOTIONS)) {
    const x = F.DESTS.find((y) => y.id === F.destAt(d, i)), at = T.motionAt(moved), used = F.destAt(d, i) !== FREE;
    const id = x && back.get(x.fx !== undefined ? `fx${x.fx}` : x.accent !== undefined ? `ac${x.accent}` : `${pair.get(x.n)}/${x.k}`);
    if (id === undefined) { if (used) lost++; continue; }
    put16(out, at, id); out.set(d.subarray(F.motionAt(i) + 2, F.motionAt(i) + 130), at + 2); moved++;
  }
  for (let i = moved; i < MOTIONS; i++) { put16(out, T.motionAt(i), FREE); out.fill(0x80, T.motionAt(i) + 2, T.motionAt(i) + 130); }
  const silent = upTo(F.PARTS).filter((n) => !pair.has(n) && upTo(STEPS).some((s) => F.onAt(d, n, s))).map((n) => from(n).name);
  return { data: out, dropped: [...(silent.length ? [`the steps of ${silent.join(', ')}: the ${T.name} has no such part`] : []), ...(lost ? [`${lost} motion sequence${lost === 1 ? '' : 's'} of settings that the ${T.name} does not have`] : [])] };
}

export function translator(D) {
  function patternToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'rhythm', name: `${D.name} pattern ${D.patternWord(d)}`,
      notes: D.drumRows.slice(0, 9).map((n, i) => { const lev = D.field(n, 'level'), pan = D.field(n, 'pan'); return { note: D.rowNotes(null)[i], label: D.parts[n].name, name: D.soundOf(d, n), level: d[lev.at] / 127, pan: clamp((d[pan.at] - 64) / 63 * 100, -100, 100) / 100 }; }),
      extra: { family: FAMILY, model: D.which, pattern: toBase64(d), match: hashBytes(d) },
    };
  }
  function patternFromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null, F = own && ['esx1', 'emx1'].includes(c.extra.model) ? dataFor(c.extra.model) : null;
    if (F && own.length === F.PATTERN) {
      if (F.which === D.which) { r.mapped.push('the whole pattern'); return { data: own, report: r, choices: [] }; }
      const { data, dropped } = convertPattern(F, D, own, base);
      r.mapped.push('name, tempo, steps, notes, accents, effects and the settings that both units have');
      r.dropped.push(...dropped, D.X ? 'the sounds: the ESX-1 plays its own samples' : 'the samples: the EMX-1 plays its own waveforms');
      return { data, report: r, choices: [] };
    }
    const d = Uint8Array.from(base?.length === D.PATTERN ? base : D.initPattern()), free = upTo(9);
    // a drum goes to the part whose note number is the same kind of drum
    const kinds = { 36: 0, 35: 0, 38: 1, 40: 2, 37: 2, 39: 3, 41: 3, 45: 4, 43: 4, 42: 7, 44: 7, 46: 8, 49: 5, 51: 6 }; let used = 0, lost = 0;
    for (const n of (c?.notes ?? []).filter((x) => typeof x?.note === 'number')) {
      const at = kinds[gmNoteOf([n.name, n.label].filter(Boolean).join(' ')) ?? n.note];
      if (!free.includes(at)) { lost++; continue; }
      free.splice(free.indexOf(at), 1); used++;
      if (typeof n.level === 'number') D.put(d, D.field(D.drumRows[at], 'level'), clamp(n.level * 127, 0, 127));
      if (typeof n.pan === 'number') D.put(d, D.field(D.drumRows[at], 'pan'), clamp(64 + n.pan * 63, 0, 127));
    }
    if (used) r.approximated.push(`level and pan of ${used} drum${used === 1 ? '' : 's'}, on the part of the same kind`);
    if (lost) r.dropped.push(`${lost} more drum${lost === 1 ? '' : 's'}`);
    r.dropped.push(D.X ? 'the sounds: the ESX-1 plays its own samples' : 'the sounds: choose waveforms of the EMX-1');
    return { data: d, report: tidy(r), choices: [] };
  }
  /** Data that only this unit takes. what: 'song'. */
  const native = (what, name, init, ok) => ({
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-${what}`, model: D.which, data: toBase64(d), match: hashBytes(d) } }),
    fromCommon: (c, base) => {
      const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-${what}` && c.extra.model === D.which && c.extra.data ? fromBase64(c.extra.data) : null;
      if (d && ok(d)) { r.mapped.push('all of it'); return { data: d, report: r }; }
      r.dropped.push('a song of another model: it does not translate');
      return { data: Uint8Array.from(base?.length ? base : init()), report: r };
    },
  });
  return { patternToCommon, patternFromCommon, native };
}
