// Korg M50 family: a change message (41, 53, 54) in the bytes of the object it changes, for the pages and the demo unit.
import { writeParam } from '../../core/model/memmap.js';
import { MODE, FN } from './korg-m50-midi.js';
import { layoutOf } from './korg-m50-layout.js';

const PARAM_KIND = { [MODE.program]: 'program', [MODE.programEdit]: 'program', [MODE.combi]: 'combi', [MODE.combiEdit]: 'combi', [MODE.song]: 'song', [MODE.global]: 'global' };
/** The kind of object a parsed message changes. */
export const changeKind = (m) => (m.fn === FN.param ? PARAM_KIND[m.mode] ?? null : m.fn === FN.kitParam ? 'kit' : m.fn === FN.patternParam ? 'pattern' : null);

/** T: the model; params: { program, combi, ... } -> (kind, bytes, message) -> new bytes, or null for a setting no page has. */
export function changer(T, params) {
  const maps = {}, G = layoutOf(T).groups;
  const addressOf = (p) => `${p.g}:${p.i}:${p.note ?? p.step ?? ''}:${p.tone ?? ''}`;
  const mapOf = (kind) => maps[kind] ??= (() => { const x = new Map(); for (const p of params[kind]) if (p.g !== undefined && !p.fx && !x.has(addressOf(p))) x.set(addressOf(p), p); return x; })();
  return (kind, d, m) => {
    const map = mapOf(kind);
    let p;
    if (kind === 'kit') p = map.get(`${G.kit}:${m.index}:${m.key}:`);
    else if (kind === 'pattern') p = map.get(`${0x74}:${m.index}:${m.index > 5 ? m.step : ''}:${m.index === 5 ? m.tone : ''}`);
    else {
      const g = m.group + { program: m.mode === MODE.program ? G.program : G.programEdit, combi: 0, song: G.song, global: T.globalGroup }[kind];
      p = map.get(`${g}:${m.index}::`) ?? params[kind].find((q) => q.fx && q.g === g && q.index(d) === m.index);
    }
    if (!p) return null;
    const out = Uint8Array.from(d);
    writeParam(out, { ...p, ...(p.dynamic?.(d, {}) ?? {}), options: null, format: null }, p.wire ? m.value - p.wire(0) : m.value);
    return out;
  };
}
