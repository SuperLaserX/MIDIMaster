// The electribe 2 and electribe sampler and the Head Library. A pattern translates as a kit (level and pan of its parts).
// Between the two units it keeps everything but the oscillators: the electribe 2 has its own, the sampler plays samples.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { gmNoteOf } from '../generic/groove/model.js';
import * as N from './korg-e2-names.js';
import * as B from './korg-e2-data.js';

const FAMILY = 'korg-e2', { upTo, PARTS, partAt, u16, put16 } = B;
const cache = {}, dataFor = (which) => cache[which] ??= B.unitData(which);
/** Our note for a part: its place in a drum kit, by the name of its sound where that says one. */
const NOTES = [36, 38, 39, 42, 46, 45, 48, 49, 37, 50, 51, 56, 70, 75, 54, 40];

/** A pattern for the other unit. base: whose oscillators stay. */
export function convertPattern(F, T, d, base) {
  const out = Uint8Array.from(d), own = base?.length === B.PATTERN ? base : B.initPattern(); let kept = 0, lost = 0;
  for (const n of upTo(PARTS)) {
    const o = partAt(n) + 8, name = F.oscText(u16(d, o)).toUpperCase().replace(/^AUDIO IN.*/, 'AUDIO IN'), list = T.S ? N.OSC_SAMPLER : N.OSC_SYNTH;
    const at = F.isSample(u16(d, o)) ? -1 : list.findIndex((x) => x.toUpperCase().replace(/^AUDIO IN.*/, 'AUDIO IN') === name);
    if (at >= 0) { put16(out, o, at); kept++; } else { put16(out, o, u16(own, o)); out[o + 3] = own[o + 3]; lost++; } // (Osc Edit belongs to the oscillator)
  }
  return { data: T.taken(out), kept, lost };
}

export function translator(D) {
  const part = (d, n, key) => D.valueAt(d, n, key), put = (d, n, key, v) => { d[partAt(n) + D.settings[key][2]] = v & 255; };
  function patternToCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'rhythm', name: `${D.name} pattern ${B.patternWord(d)}`,
      notes: upTo(PARTS).map((n) => ({ note: NOTES[n], label: `Part ${n + 1}`, name: D.soundOf(d, n), level: part(d, n, 'level') / 127, pan: clamp(part(d, n, 'pan') / 63 * 100, -100, 100) / 100 })),
      extra: { family: FAMILY, model: D.which, pattern: toBase64(d), match: hashBytes(d) },
    };
  }
  function patternFromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null, F = own?.length === B.PATTERN && B.goodBytes(own) && ['synth', 'sampler'].includes(c.extra.model) ? dataFor(c.extra.model) : null;
    if (F) {
      if (F.which === D.which) { r.mapped.push('the whole pattern'); return { data: own, report: r, choices: [] }; }
      const { data, kept, lost } = convertPattern(F, D, own, base);
      r.mapped.push('steps, notes, motion, effects and every setting of the parts');
      if (kept) r.mapped.push(`the oscillator of ${kept} part${kept === 1 ? '' : 's'}`);
      if (lost) r.dropped.push(`the sound of ${lost} part${lost === 1 ? '' : 's'}: ${D.S ? 'choose samples of the electribe sampler' : 'choose oscillators of the electribe 2'}`);
      return { data, report: r, choices: [] };
    }
    const d = Uint8Array.from(base?.length === B.PATTERN ? base : B.initPattern()), free = upTo(PARTS); let used = 0, lost = 0;
    const list = (c?.notes ?? []).filter((x) => typeof x?.note === 'number');
    // each to the part of the same kind of drum; the others to the free parts, in order
    const wish = list.map((n) => { const g = gmNoteOf([n.name, n.label].filter(Boolean).join(' ')) ?? n.note, at = NOTES.indexOf(g); if (at < 0 || !free.includes(at)) return -1; free.splice(free.indexOf(at), 1); return at; });
    list.forEach((n, i) => {
      const at = wish[i] >= 0 ? wish[i] : free.shift(); if (at === undefined) { lost++; return; } used++;
      if (typeof n.level === 'number') put(d, at, 'level', clamp(n.level * 127, 0, 127)); if (typeof n.pan === 'number') put(d, at, 'pan', clamp(n.pan * 63, -63, 63));
    });
    if (used) r.approximated.push(`level and pan of ${used} drum${used === 1 ? '' : 's'}, one part each`);
    if (lost) r.dropped.push(`${lost} more drum${lost === 1 ? '' : 's'}`);
    r.dropped.push(D.S ? 'the sounds: choose samples of the electribe sampler' : 'the sounds: choose oscillators of the electribe 2');
    return { data: d, report: tidy(r), choices: [] };
  }
  return { patternToCommon, patternFromCommon };
}
