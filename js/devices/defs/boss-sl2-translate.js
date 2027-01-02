// Patterns of the Boss SL-2 <-> the shared model's effects (core/mainlib/common.js). The whole pattern travels in `extra`, so another SL-2 gets
// every byte. The steps of the slicer have no place in the shared model: they go to another unit as a tremolo.
import { tools } from './boss-500-translate.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), live = (e) => (e && (e.level ?? 1) > 0 ? e : null);
// Blocks by their place in a pattern (boss-sl2-data.js PATTERN_BLOCKS)
const SLICER = 1, COMP = 3, PHASER = 5, FLANGER = 7, TREMOLO = 9, NS = 14, PEQ = 15;
const MODS = [[PHASER, 'Phaser', 2, 3, 8], [FLANGER, 'Flanger', 1, 2, 9], [TREMOLO, 'Tremolo', 2, 4, 5]];

export function sl2Translator({ at, ...o }) {
  const T = tools({ family: 'boss-sl2', ...o }), { get, text, pct, put } = T, isOn = (d, b) => get(d, at(b, 0)) === 1, EQ = [1, 6, 4, 5, 9, 7, 8, 2].map((x) => at(PEQ, x)), slices = (d) => get(d, at(SLICER, 1)) === 1;
  function toCommon(d) {
    const effects = {}, stages = [...(isOn(d, COMP) ? [{ type: 'compressor' }] : []), ...(isOn(d, NS) ? [{ type: 'gate' }] : [])], mod = MODS.find(([b]) => isOn(d, b));
    if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    if (isOn(d, PEQ)) effects.eq = { type: 'EQ', bands: T.eqOf(d, EQ) };
    if (mod) { const [b, type, rate, depth, level] = mod; effects.modulation = { type, rate: pct(d, at(b, rate)), depth: pct(d, at(b, depth)), level: pct(d, at(b, level)) }; } else if (slices(d)) effects.modulation = { type: 'Tremolo (slicer)', rate: 0.5, depth: 1, level: 1 };
    return T.wrap(d, effects, slices(d) ? `Slicer, ${text(d, at(SLICER, 3))} steps` : mod?.[1] ?? 'Slicer off');
  }
  const fromCommon = (c) => T.from(c, (d, fx, r, use) => {
    const mod = live(fx.modulation), type = String(mod?.type ?? ''), stages = fx.dynamics?.stages ?? (fx.dynamics ? [fx.dynamics] : []);
    for (const s of stages) { const comp = /comp|limit/i.test(s.type ?? ''); if (comp || /gate|noise/i.test(s.type ?? '')) { use('dynamics', comp ? 'Compressor' : 'Noise suppressor'); put(d, at(comp ? COMP : NS, 0), 1); } }
    if (T.hasEq(fx.eq)) { use('eq', 'EQ'); put(d, at(PEQ, 0), 1); T.putEq(d, EQ, fx.eq, r); }
    const row = /phas|uni-?v|vibe/i.test(type) ? MODS[0] : /flang/i.test(type) ? MODS[1] : /trem|pan/i.test(type) ? MODS[2] : null;
    if (mod && row && !/slicer/i.test(type)) { const [b, name, rate, depth, level] = row; use('modulation', `${name} 1`); put(d, at(b, 0), 1); put(d, at(b, rate), num(mod.rate) ? 100 * clamp01(mod.rate) : 50); put(d, at(b, depth), num(mod.depth) ? 100 * clamp01(mod.depth) : 50); if (num(mod.level)) put(d, at(b, level), 100 * clamp01(mod.level)); } else if (/slicer/i.test(type)) use('modulation', 'Slicer with its starting steps');
    if (r.mapped.length && !/slicer/i.test(type)) { put(d, at(SLICER, 1), 0); put(d, at(SLICER + 1, 1), 0); } // the other unit does not cut the sound
  });
  return { toCommon, fromCommon };
}
