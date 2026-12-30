// Kawai CA97 and CA67 registrations <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each and
// come back whole; for other instruments: one or two parts with their keys, balance and octave, reverb and effect.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './kawai-ca97-data.js';

const { S, R } = F, FAMILY = 'kawai-ca97', num = (v) => typeof v === 'number' && Number.isFinite(v), names = F.EFFECTS.map((e) => e.name), minus = (v) => v << 24 >> 24;
const FALLBACK = { chorus: 3, flanger: 3, ensemble: 5, delay: 0, tremolo: 6, phaser: 14, rotary: 18 }, isDelay = (t) => t < 3;
/** The two sides of a balance byte, 1 at the louder one. */
const sides = (v) => { const n = clamp(Math.round((v - 64) / 8), -8, 8); return n > 0 ? [(9 - n) / 9, 1] : [1, (9 + n) / 9]; }, balanceOf = (a, b) => { const top = Math.max(a, b, 0.001), n = a >= b ? Math.round(9 * b / top) - 9 : 9 - Math.round(9 * a / top); return clamp(64 + 8 * clamp(n, -8, 8), 0, 127); };

export function translator(m) {
  function toCommon(raw) {
    const d = m.filled(raw), at = (i) => d[S + i], mode = at(0) & 3, b = sides(at(mode === 3 ? 9 : 5)), part = (i, low, high, level, octave = 0) => ({ on: true, bank: 0, program: at(i), name: m.sounds[at(i)] ?? '', low, high, level, pan: 0, transpose: 12 * octave });
    const parts = [() => [part(1, 0, 127, 1)], () => [part(1, 0, 127, b[0]), part(2, 0, 127, b[1], minus(at(0x0e)))], () => [part(1, at(4), 127, b[0]), part(3, 0, Math.max(0, at(4) - 1), b[1], at(0x0a))], () => [part(6, at(8), 127, b[0], minus(at(0x0c))), part(7, 0, Math.max(0, at(8) - 1), b[1], at(0x0b))]][mode](), e = F.EFFECTS[d[R + 1]];
    return {
      model: COMMON_MODEL, kind: 'performance', name: F.nameOf(d), keyMode: ['single', 'layer', 'split', 'split'][mode], parts,
      effects: { ...(d[R + 4] ? { reverb: { type: F.REVERBS[d[R + 5]] ?? 'Room', time: d[R + 7] / 10, level: d[R + 6] / 10 } } : {}), ...(d[R] && e ? { [isDelay(d[R + 1]) ? 'delay' : 'modulation']: { type: e.name, level: d[R + 2] / 10, rate: d[R + 3] / 10 } } : {}) },
      extra: { family: FAMILY, model: m.id, registration: toBase64(d), match: hashBytes(Array.from(d)) },
    };
  }
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.registration) {
      const src = fromBase64(x.registration), from = Object.values(F.MODELS).find((y) => y.id === x.model);
      if (src.length === F.SIZE && from) { r.mapped.push('every setting'); const own = from.id === m.id; if (!own) r.approximated.push(`Sounds: as the ${m.name} loads a file of the ${from.name}`); return { data: own ? src : F.convert(src, from, F.MODELS[m.key]), report: r }; }
    }
    const d = F.init(F.MODELS[m.key]), all = (c?.parts || []).filter((p) => p && p.on !== false), parts = all.filter((p) => !p.drum).slice(0, 2), level = (p) => (num(p.level) ? p.level : 1); F.setName(d, c?.name ?? 'New');
    if (all.length > parts.length) r.dropped.push(`${all.length - parts.length} part(s): a registration plays two sounds, no drums`);
    const sound = (p, i) => { const n = p.name ? nearestName(p.name, m.sounds) : -1; if (n >= 0) d[S + i] = n; return n >= 0; }; let found = 0;
    if (parts.length === 2) {
      const [a, b] = parts, split = (num(a.low) && num(b.high) && a.low > b.high) || (num(b.low) && num(a.high) && b.low > a.high), upper = split && b.low > a.high ? b : a, other = upper === a ? b : a, octave = num(other.transpose) ? Math.round(other.transpose / 12) : 0; d[S] = split ? 2 : 1;
      found = sound(upper, 1) + sound(other, split ? 3 : 2); d[S + 5] = balanceOf(level(upper), level(other)); if (split) { d[S + 0x0a] = clamp(octave, 0, 3); d[S + 4] = clamp(upper.low, 21, 108); } else d[S + 0x0e] = clamp(octave, -2, 2) & 255; r.mapped.push(split ? 'Two parts: split point, balance and octave' : 'Two parts: balance and octave');
    } else if (parts.length) { found = +sound(parts[0], 1); r.mapped.push('One part'); }
    if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < parts.length || !parts.length) r.dropped.push('The sound itself: the unit plays only its own sounds');
    const fx = c?.effects ?? {}, rev = fx.reverb, ten = (v) => clamp(Math.round(v * 10), 1, 10);
    if (rev?.type) { const n = Math.max(0, nearestName(rev.type, F.REVERBS)); d.set([1, n, ...F.REVERB_START[n]], R + 4); if (num(rev.level)) d[R + 6] = ten(rev.level); if (num(rev.time)) d[R + 7] = ten(rev.time); r.approximated.push('Reverb'); } else d[R + 4] = 0;
    const e = [fx.modulation, fx.chorus, fx.delay].find((q) => q?.type);
    if (e) { const n = nearestName(e.type, names), v = n >= 0 ? n : FALLBACK[effectKind(e.type)] ?? (e === fx.delay ? 0 : 3); d.set([1, v, ...F.EFFECTS[v].start], R); if (num(e.level)) d[R + 2] = ten(e.level); const rate = e.rate ?? e.time; if (num(rate)) d[R + 3] = ten(rate); r.approximated.push('Effect: the nearest type'); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
