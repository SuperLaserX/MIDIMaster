// A program memory of a Kaossilator <-> the shared model. It holds no sound settings: which program plays, and how the pad plays notes.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categorize } from '../../core/mainlib/categories.js';
import { nearestName } from './translate-helpers.js';
import { MEMORY_SIZE, initMemory, isMemory } from './korg-kaossilator-data.js';

const FAMILY = 'korg-kaossilator', LETTER = { L: 'hard-lead', A: 'other-synth', B: 'synth-bass', C: 'techno-synth', S: 'synth-fx', D: 'drums', P: 'beat-groove', V: 'vox' };
const KINDS = [[/bass/, 'B'], [/lead|synth$|pulsating/, 'L'], [/drums|percussion/, 'D'], [/beat/, 'P'], [/fx/, 'S'], [/vox/, 'V'], [/pad|hit|strings|orchestra|brass/, 'C']];
export const categoryOf = (p) => { const named = p && categorize(p.name); return !p ? 'none' : ['L', 'A'].includes(p.letter) && named && named !== 'none' ? named : LETTER[p.letter]; };

export function translators({ id, programs, scales }) {
  const at = (d) => programs[d[0]] ?? programs[0];
  return {
    category: (d) => categoryOf(at(d)),
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'patch', name: at(d).name, category: categoryOf(at(d)), extra: { family: FAMILY, model: id, memory: toBase64(d), program: at(d).name, scale: scales[d[7]] } }),
    fromCommon(c, base) {
      const r = emptyReport(), x = c?.extra?.family === FAMILY && c.extra.memory ? c.extra : null, was = x ? fromBase64(x.memory) : null;
      const d = Uint8Array.from(was?.length === MEMORY_SIZE ? was : isMemory(base, programs, scales) ? base : initMemory());
      if (x && x.model === id && isMemory(d, programs, scales)) { r.mapped.push('the whole program memory'); return { data: d, report: r, choices: [] }; }
      if (x) { // the other Kaossilator
        const p = programs.findIndex((y) => y.name === x.program), s = scales.indexOf(x.scale), near = p < 0 ? nearestName(x.program, programs.map((y) => y.name)) : p;
        d[0] = Math.max(0, near); (p >= 0 ? r.mapped : r.approximated).push(p >= 0 ? `Program ${programs[p].name}` : `Program ${x.program}: ${programs[d[0]].name}`);
        d[7] = Math.max(0, s); if (s >= 0) r.mapped.push(`Scale ${x.scale}`); else r.dropped.push(`Scale ${x.scale}: not on this unit`); r.mapped.push('Key', 'Note Range'); return { data: d, report: r, choices: [] };
      }
      const cat = c?.category && c.category !== 'none' ? c.category : categorize(c?.name ?? ''), letter = KINDS.find(([re]) => re.test(cat))?.[1], own = programs.filter((p) => !letter || p.letter === letter), n = nearestName(c?.name ?? '', own.map((p) => p.name));
      const p = own[Math.max(0, n)]; d[0] = programs.indexOf(p); d[7] = 0;
      r.approximated.push(`The sound as the program ${p.name}`); r.dropped.push('All sound settings: the programs of this unit are fixed'); return { data: d, report: r, choices: [] };
    },
  };
}
