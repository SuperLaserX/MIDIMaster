// The Generator page's settings (obj.generator, js/devices/generic/generator.js) for an effects program, algorithm-aware
// (queue row 62). An effects program is an algorithm (or configuration) and settings whose meaning depends on it:
//   - the algorithm is made first and is its own part ("Algorithm" / "Configuration"): Keep holds the mother's, the
//     Patch Maker takes it (and the result's other settings, unless a part names another sound) from one sound;
//   - an option, "Same algorithm only" (on): a setting whose meaning depends on the algorithm comes only from a sound
//     with the result's algorithm in which it reads the same (its label, range and list): in children from the parent
//     whose algorithm the child took, in the morpher A's up to half way and then B's, in the Patch Maker a part from a
//     sound of another algorithm stays as the first part's sound (the page says which). Off: from either sound where
//     the setting reads the same (the generator's own rule for dynamic parameters). Random children take any
//     algorithm and every setting within the ranges that algorithm gives it (dynamic());
//   - the other parts are the page's cards (groups, in layout order).
//
//   fxGenerator({params, layout, alg, label, algOf, depends, algPart, ...settings}) -> generator settings
//     params    the program's parameters (for the cards' order)
//     layout    the page's layout ([{group}]), if any
//     alg       the algorithm parameter's key (or keys, made first in this order)
//     label     the algorithm's name on the page (default the first algorithm parameter's label)
//     algOf(d, p)  the algorithm parameter p depends on in program d (default: the algorithm parameters' values); e.g.
//               the type of the block p belongs to
//     depends(p)  does p's meaning depend on the algorithm? (default: a dynamic parameter other than the algorithm)
//     algPart   false: no part of its own (the algorithm parameters stay in their cards' parts, e.g. a block's type with
//               the block)
//     settings  any other generator settings (exclude, send, note, morph, shorter, ...)
import { readParam } from '../../core/model/memmap.js';

const viewOf = (p, d, ctx) => { if (!p.dynamic) return p; try { return { ...p, ...p.dynamic(d, ctx) }; } catch { return p; } };
const sig = (v) => JSON.stringify([v.label, v.min, v.max, v.options?.map((o) => o[0]), !!v.hidden, !!v.readOnly]);

export function fxGenerator({ params, layout, alg, label, algOf, depends, algPart = true, ...settings }) {
  const algKeys = [].concat(alg);
  const algParams = algKeys.map((k) => params.find((p) => p.key === k));
  if (algParams.some((p) => !p)) throw new Error(`fxGenerator: no parameter ${algKeys.join(', ')}`);
  const name = label || algParams[0].label;
  const algorithm = algOf || ((d) => algParams.map((p) => readParam(d, p)).join(','));
  const dep = depends || ((p) => !!p.dynamic && !algKeys.includes(p.key));
  const groups = [...(layout || []).map((l) => l.group), ...params.map((p) => p.group)].filter((g, i, a) => g != null && a.indexOf(g) === i);
  return {
    parts: [...(algPart ? [{ key: 'algorithm', label: name, keys: algKeys }] : []), ...groups.map((g) => ({ key: `g:${g}`, label: String(g), groups: [g] }))],
    first: algKeys,
    options: [{
      key: 'same', label: `Same ${name.toLowerCase()} only`, on: true,
      help: `A setting that depends on the ${name.toLowerCase()} comes only from a sound with the result's ${name.toLowerCase()}: in children, the morpher and the Patch Maker. Off: from any sound in which it has the same name and range.${algPart ? ` Tick ${name} under "Keep the mother's" to keep hers.` : ''}`,
    }],
    allow: (p, src, d, { options, ctx }) => !options.same || !dep(p) || (algorithm(src, p) === algorithm(d, p) && sig(viewOf(p, src, ctx)) === sig(viewOf(p, d, ctx))),
    ...settings,
  };
}
