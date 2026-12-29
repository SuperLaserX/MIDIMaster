// Kawai MP9000 / MP9500 setups, multis and sounds <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each and
// come back whole on the same model; for others, and between the two, the internal sections with their sounds by name.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as F from './kawai-mp9-data.js';
import { setupAsSound, setupParams, soundAsSetup } from './kawai-mp9-params.js';

const FAMILY = 'kawai-mp9', num = (v) => typeof v === 'number' && Number.isFinite(v);
const PARAMS = Object.fromEntries(Object.keys(F.MODEL).map((k) => [k, setupParams(k)]));
const SLOTS = { mp9000: ['iu', 'il'], mp9500: ['z1', 'z2', 'z3', 'z4'] }, FALLBACK = { chorus: 0, flanger: 3, delay: 7, tremolo: 10, phaser: 11, rotary: 13, wah: 15, overdrive: 18, distortion: 19 };
const plays = (kind, get, d, s) => get(d, `${s}.on`) && (kind === 'mp9000' || get(d, `${s}.mode`) !== 2);

export function setupToCommon(kind) {
  const { get } = paramIO(PARAMS[kind]);
  return (d) => {
    const on = SLOTS[kind].filter((s) => plays(kind, get, d, s)), at = (s, k) => get(d, `${s}.${k}`), coarse = (s) => (kind === 'mp9000' ? at(s, 'coarse') - 64 : 0);
    const parts = on.map((s) => ({ on: true, bank: 0, program: at(s, 'tone'), name: F.MODEL[kind].tones[at(s, 'tone')] ?? '', low: at(s, 'low'), high: at(s, 'high'), level: at(s, 'level') / 127, pan: (at(s, 'pan') - 64) / 63, transpose: at(s, 'transpose') - 64 + coarse(s), fine: Math.round(((at(s, 'fine') - 64) * 50) / 63) }));
    const fxAt = on.find((s) => at(s, 'effectOn')), rev = on.filter((s) => at(s, 'reverbOn')), type = get(d, 'effectType'), slot = effectKind(F.EFFECTS[type]) === 'delay' ? 'delay' : 'modulation';
    return {
      model: COMMON_MODEL, kind: 'performance', name: F.nameOf(kind, d), keyMode: on.length > 1 ? 'layer' : 'single', parts,
      effects: { ...(rev.length ? { reverb: { type: F.REVERBS[get(d, 'reverbType')], time: get(d, 'reverbTime') / 127, level: Math.max(...rev.map((s) => at(s, 'reverbDepth'))) / 127 } } : {}), ...(fxAt ? { [slot]: { type: F.EFFECTS[type], level: at(fxAt, 'effectDepth') / 127, [slot === 'delay' ? 'time' : 'rate']: get(d, 'effectRate') / 127 } } : {}) },
      extra: { family: FAMILY, model: kind, setup: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d.slice(0, F.SOUNDS(kind)))) },
    };
  };
}
export function setupFromCommon(kind) {
  const names = F.MODEL[kind].tones, slots = SLOTS[kind];
  return (c) => {
    const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.model === kind && x.setup) { const d = fromBase64(x.setup); if (d.length === F.sizeOf(kind)) { r.mapped.push('every setting'); return { data: d, report: r }; } }
    const d = F.initSetup(kind), { set, param } = paramIO(PARAMS[kind], r), fit = (key, v) => { const p = param(key); set(d, key, clamp(v, p.min, p.max)); }; F.putName(kind, d, c?.name);
    const parts = (c?.parts || []).filter((p) => p && p.on !== false), used = parts.filter((p) => !p.drum).slice(0, slots.length); if (parts.length > used.length) r.dropped.push(`${parts.length - used.length} part(s): ${slots.length} internal sections, no drums`);
    if (!used.length) r.dropped.push('The sound itself: the unit plays only its own sounds'); let found = 0;
    used.forEach((p, i) => {
      const k = `${slots[i]}.`, n = p.name ? nearestName(p.name, names) : -1; set(d, `${k}on`, 1); if (n >= 0) { set(d, `${k}tone`, n); found++; }
      if (num(p.level)) fit(`${k}level`, p.level * 127); if (num(p.pan)) fit(`${k}pan`, 64 + p.pan * 63); if (num(p.transpose)) fit(`${k}transpose`, 64 + p.transpose); if (num(p.fine)) fit(`${k}fine`, 64 + (p.fine * 63) / 50); if (num(p.low)) fit(`${k}low`, p.low); if (num(p.high)) fit(`${k}high`, p.high);
    });
    if (used.length) { r.mapped.push('Parts: keys, volume, pan, tuning'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < used.length) r.dropped.push(`Sounds of ${used.length - found} part(s): no name to go by`); }
    const on = slots.slice(0, Math.max(1, used.length)), rev = c?.effects?.reverb, e = [c?.effects?.modulation, c?.effects?.chorus, c?.effects?.delay].find((q) => q?.type);
    for (const s of on) set(d, `${s}.reverbOn`, rev?.type ? 1 : 0);
    if (rev?.type) { const v = Math.max(0, nearestName(rev.type, F.REVERBS)); set(d, 'reverbType', v); if (num(rev.time)) fit('reverbTime', rev.time * 127); if (num(rev.level)) for (const s of on) fit(`${s}.reverbDepth`, rev.level * 127); r.approximated.push(`${rev.type} -> ${F.REVERBS[v]}`); }
    if (e) { const i = nearestName(e.type, F.EFFECTS), v = i >= 0 ? i : FALLBACK[effectKind(e.type)] ?? 0, rate = e.rate ?? e.time; set(d, 'effectType', v); if (num(rate)) fit('effectRate', rate * 127); for (const s of on) { set(d, `${s}.effectOn`, 1); if (num(e.level)) fit(`${s}.effectDepth`, e.level * 127); } r.approximated.push(`${e.type} -> ${F.EFFECTS[v]}`); }
    return { data: d, report: tidy(r) };
  };
}
export const soundName = (kind, s) => F.MODEL[kind].tones[s[s.length - 1]] ?? '?';
export function soundTranslator(kind) {
  const to = setupToCommon(kind), from = setupFromCommon(kind), family = `${FAMILY}-sound`;
  return {
    toCommon(s) { const c = to(soundAsSetup(kind, s)); return { ...c, name: soundName(kind, s), extra: { family, model: kind, sound: toBase64(Uint8Array.from(s)), match: hashBytes(Array.from(s)) } }; },
    fromCommon(c) {
      const x = c?.extra; if (x?.family === family && x.model === kind && x.sound) { const s = fromBase64(x.sound); if (s.length === F.soundSize(kind)) { const r = emptyReport(); r.mapped.push('every setting'); return { data: s, report: r }; } }
      const { data, report } = from(c); if ((c?.parts || []).filter((p) => p && p.on !== false && !p.drum).length > 1) report.dropped.push('All parts but the first: a sound has one'); return { data: setupAsSound(kind, data), report: tidy(report) };
    },
  };
}
