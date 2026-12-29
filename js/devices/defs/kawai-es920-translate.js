// Kawai ES920 registrations <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each and come
// back whole; for other instruments: one or two parts with their keys, balance and octave, reverb and effect.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './kawai-es920-data.js';
import { PARAMS } from './kawai-es920-params.js';

const FAMILY = 'kawai-es920', num = (v) => typeof v === 'number' && Number.isFinite(v), names = F.EFFECTS.map((e) => e.name), signed = (v) => v << 24 >> 24, set = (d, key, v) => { const p = PARAMS.find((x) => x.key === key); if (p.set) p.set(d, v); else d[p.offset] = v; };
const FALLBACK = { chorus: 3, flanger: 3, ensemble: 5, delay: 0, tremolo: 6, phaser: 11, rotary: 14, compressor: 13 }, isDelay = (t) => t < 3;
/** The two sides of a balance byte, 1 at the louder one. */
const sides = (v) => { const n = clamp(Math.round((v - 64) / 8), -8, 8); return n > 0 ? [(9 - n) / 9, 1] : [1, (9 + n) / 9]; }, balanceOf = (a, b) => { const top = Math.max(a, b, 0.001), n = a >= b ? Math.round(9 * b / top) - 9 : 9 - Math.round(9 * a / top); return clamp(64 + 8 * clamp(n, -8, 8), 0, 127); };

function toCommon(d) {
  const mode = d[1] & 3, part = (o, low, high, level, octave = 0) => ({ on: true, bank: F.SOUNDS[d[o]]?.[1] ?? 0, program: F.SOUNDS[d[o]]?.[3] ?? 0, name: F.NAMES[d[o]] ?? '', low, high, level, pan: 0, transpose: 12 * octave }), b = sides(d[[9, 9, 13, 15][mode]]);
  const parts = [() => [part(2, 0, 127, 1)], () => [part(2, 0, 127, b[0]), part(3, 0, 127, b[1], signed(d[7]))], () => [part(2, d[10], 127, b[0]), part(4, 0, Math.max(0, d[10] - 1), b[1], signed(d[11]))], () => [part(5, d[14], 127, b[0], signed(d[16])), part(6, 0, Math.max(0, d[14] - 1), b[1], signed(d[17]))]][mode]();
  const e = F.EFFECTS[d[0x19]];
  return {
    model: COMMON_MODEL, kind: 'performance', name: F.nameOf(d), keyMode: ['single', 'layer', 'split', 'split'][mode], parts,
    effects: { ...(d[0x14] ? { reverb: { type: F.REVERBS[d[0x15]] ?? 'Room', ...(d[0x17] <= 10 ? { time: d[0x17] / 10 } : {}), ...(d[0x16] <= 10 ? { level: d[0x16] / 10 } : {}) } } : {}), ...(d[0x18] === 1 && e ? { [isDelay(d[0x19]) ? 'delay' : 'modulation']: { type: e.name, level: d[0x19] === F.COMPRESSOR ? 1 : d[0x1a] / 10, ...(d[0x19] === F.COMPRESSOR ? {} : { [isDelay(d[0x19]) ? 'time' : 'rate']: d[0x1b] / 10 }) } } : {}) },
    extra: { family: FAMILY, model: 'es920', registration: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) },
  };
}
function fromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.registration) { const src = fromBase64(x.registration); if (src.length === F.SIZE) { r.mapped.push('every setting'); return { data: src, report: r }; } }
  const d = F.init(), all = (c?.parts || []).filter((p) => p && p.on !== false), parts = all.filter((p) => !p.drum).slice(0, 2), near = (p) => (p.name ? nearestName(p.name, F.NAMES) : -1), level = (p) => (num(p.level) ? p.level : 1);
  if (all.length > parts.length) r.dropped.push(`${all.length - parts.length} part(s): a registration plays two sounds, no drums`);
  const sound = (p, o) => { const n = near(p); if (n >= 0) d[o] = n; return n >= 0; }; let found = 0;
  if (parts.length === 2) {
    const [a, b] = parts, split = (num(a.low) && num(b.high) && a.low > b.high) || (num(b.low) && num(a.high) && b.low > a.high), upper = split && b.low > a.high ? b : a, other = upper === a ? b : a, octave = num(other.transpose) ? Math.round(other.transpose / 12) : 0; d[1] = split ? 2 : 1;
    found = sound(upper, 2) + sound(other, split ? 4 : 3); d[split ? 13 : 9] = balanceOf(level(upper), level(other)); set(d, split ? 'lowerOctave' : 'layerOctave', split ? clamp(octave, 0, 3) : clamp(octave, -2, 2)); if (split) set(d, 'splitPoint', clamp(upper.low, 0, 127)); r.mapped.push(split ? 'Two parts: split point, balance, octave' : 'Two parts: balance, octave');
  } else if (parts.length) { found = +sound(parts[0], 2); r.mapped.push('One part'); }
  if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < parts.length || !parts.length) r.dropped.push('The sound itself: the unit plays only its own sounds');
  const fx = c?.effects ?? {}, rev = fx.reverb, ten = (v) => clamp(Math.round(v * 10), 1, 10);
  if (rev?.type) { d[0x14] = 1; d[0x15] = Math.max(0, nearestName(rev.type, F.REVERBS)); if (num(rev.level)) d[0x16] = ten(rev.level); if (num(rev.time)) d[0x17] = ten(rev.time); r.approximated.push('Reverb'); } else d[0x14] = 0;
  const e = [fx.modulation, fx.chorus, fx.delay].find((q) => q?.type);
  if (e) { const n = nearestName(e.type, names), v = n >= 0 ? n : FALLBACK[effectKind(e.type)] ?? (e === fx.delay ? 0 : 3); set(d, 'fxType', v); d[0x18] = 1; if (v !== F.COMPRESSOR) { if (num(e.level)) d[0x1a] = ten(e.level); const rate = e.rate ?? e.time; if (num(rate)) d[0x1b] = ten(rate); } r.approximated.push('Effect: the nearest type'); }
  return { data: d, report: tidy(r) };
}
export const sounds = { toCommon, fromCommon };
