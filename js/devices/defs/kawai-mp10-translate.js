// Kawai MP10 setups and sounds <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each and come
// back whole; for other instruments: the three sound sections with their keys, levels, envelopes, reverb and first effect.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as F from './kawai-mp10-data.js';
import { setupParams } from './kawai-mp10-params.js';

const FAMILY = 'kawai-mp10', num = (v) => typeof v === 'number' && Number.isFinite(v), PRE = ['p.', 'e.', 's.'], PARAMS = setupParams(), three = [0, 1, 2], names = F.EFFECTS.map((x) => x.name);
const FALLBACK = { chorus: 0, flanger: 2, ensemble: 5, delay: 9, tremolo: 13, phaser: 17, rotary: 19, wah: 21, overdrive: 24, distortion: 24 }, isDelay = (t) => t > 5 && t < 10;

function setupToCommon(d) {
  const { get } = paramIO(PARAMS), on = three.filter((s) => get(d, `${PRE[s]}on`)), split = get(d, 'splitKey'), keys = (s) => [[0, 127], [0, split - 1], [split, 127]][get(d, `${PRE[s]}split`)], at = (s, k) => get(d, PRE[s] + k);
  const parts = on.map((s) => ({ on: true, bank: s, program: at(s, 'tone') % F.PER, name: F.TONES[at(s, 'tone')], low: Math.max(0, keys(s)[0]), high: Math.max(0, keys(s)[1]), level: at(s, 'volume') / 127, pan: clamp(at(s, 'pan') - 64, -63, 63) / 63, transpose: 12 * (at(s, 'octave') - 64), fine: 0 }));
  const fx = on.find((s) => at(s, 'fxOn')), type = fx === undefined ? null : at(fx, 'fxType'), rev = on.filter((s) => at(s, 'reverbOn'));
  return {
    model: COMMON_MODEL, kind: 'performance', name: F.nameOf(d), keyMode: on.length < 2 ? 'single' : new Set(parts.map((p) => `${p.low} ${p.high}`)).size > 1 ? 'split' : 'layer', parts,
    effects: { ...(rev.length ? { reverb: { type: F.REVERBS[get(d, 'reverbType')], time: get(d, 'reverbTime') / 127, level: Math.max(...rev.map((s) => at(s, 'reverbDepth'))) / 127 } } : {}), ...(type === null ? {} : { [isDelay(type) ? 'delay' : 'modulation']: { type: names[type], level: at(fx, 'fxWet') / 127, [isDelay(type) ? 'time' : 'rate']: at(fx, 'fxOne') / 127 } }) },
    extra: { family: FAMILY, model: 'mp10', setup: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d.slice(14))) },
  };
}
function setupFromCommon(c) {
  const r = emptyReport(), x = c?.extra; if (x?.family === FAMILY && x.setup) { const src = fromBase64(x.setup); if (src.length === F.SETUP) { r.mapped.push('every setting'); return { data: src, report: r }; } }
  const d = F.initSetup(), { set } = paramIO(PARAMS, r), used = new Map(); F.putName(d, c?.name); const parts = (c?.parts || []).filter((p) => p && p.on !== false && !p.drum); let lost = (c?.parts || []).filter((p) => p?.drum && p.on !== false).length;
  // each part goes to the section that has a sound of its name, or to a free one
  const wish = (p) => (p.name ? nearestName(p.name, F.TONES) : -1); const left = [];
  for (const p of parts) { const t = wish(p), s = t < 0 ? -1 : F.sectionOfTone(t); if (s >= 0 && !used.has(s)) used.set(s, [p, t]); else left.push(p); }
  for (const p of left) { const s = three.find((k) => !used.has(k)); if (s === undefined) { lost++; continue; } const near = p.name ? nearestName(p.name, F.TONES.slice(s * F.PER, (s + 1) * F.PER)) : -1; used.set(s, [p, near < 0 ? null : s * F.PER + near]); }
  if (lost) r.dropped.push(`${lost} part(s): a setup has three sound sections, no drums`); if (!used.size) r.dropped.push('The sound itself: the unit plays only its own sounds'); else set(d, 'p.on', 0);
  const splits = [...used.values()].flatMap(([p]) => [p.low > 0 ? p.low : null, num(p.high) && p.high < 127 ? p.high + 1 : null]).filter((v) => v !== null), split = splits[0]; if (split !== undefined) { set(d, 'splitKey', split); if (splits.some((v) => v !== split)) r.approximated.push('Key ranges: one split point for all'); }
  let found = 0; for (const [s, [p, t]] of used) {
    const k = PRE[s]; set(d, `${k}on`, 1); if (t !== null) { set(d, `${k}tone`, t); found++; } if (num(p.level)) set(d, `${k}volume`, p.level * 127); if (num(p.pan)) set(d, `${k}pan`, 64 + p.pan * 63);
    if (num(p.transpose)) { const o = Math.round(p.transpose / 12); set(d, `${k}octave`, clamp(64 + o, 61, 67)); if (o * 12 !== p.transpose) r.approximated.push('Transpose: whole octaves only'); } set(d, `${k}split`, p.low > 0 ? 2 : num(p.high) && p.high < 127 ? 1 : 0);
  }
  if (used.size) { r.mapped.push('Parts: keys, volume, pan, octave'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < used.size) r.dropped.push(`Sounds of ${used.size - found} part(s): no name to go by`); set(d, 'selected', [...used.keys()].sort()[0]); }
  const on = used.size ? [...used.keys()] : [0], fx = c?.effects ?? {}, rev = fx.reverb;
  if (rev?.type) { const v = Math.max(0, nearestName(rev.type, F.REVERBS)); set(d, 'reverbType', v); if (num(rev.time)) set(d, 'reverbTime', clamp(rev.time * 127, 0, 127)); for (const s of on) if (num(rev.level)) set(d, `${PRE[s]}reverbDepth`, rev.level * 127); r.approximated.push(`Reverb: ${F.REVERBS[v]}`); } else for (const s of on) set(d, `${PRE[s]}reverbOn`, 0);
  const e = [fx.modulation, fx.chorus, fx.delay].find((q) => q?.type);
  if (e) { const i = nearestName(e.type, names), v = i >= 0 ? i : FALLBACK[effectKind(e.type)] ?? (e === fx.delay ? 9 : 0), rate = e === fx.delay ? e.time : e.rate; for (const s of on) { set(d, `${PRE[s]}fxType`, v); set(d, `${PRE[s]}fxOn`, 1); if (num(e.level)) set(d, `${PRE[s]}fxWet`, clamp(e.level * 127, 0, 127)); if (num(rate)) set(d, `${PRE[s]}fxOne`, clamp(rate * 127, 0, 127)); } r.approximated.push(`${e.type} -> ${names[v]}`); }
  return { data: d, report: tidy(r) };
}
export const setups = { toCommon: setupToCommon, fromCommon: setupFromCommon };
export const sounds = {
  toCommon(d) { const c = setupToCommon(F.soundAsSetup(d)); return { ...c, name: F.nameOf(d), extra: { family: `${FAMILY}-sound`, model: 'mp10', sound: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) } }; },
  fromCommon(c) {
    const x = c?.extra; if (x?.family === `${FAMILY}-sound` && x.sound) { const b = fromBase64(x.sound); if (b.length === F.SOUND) { const r = emptyReport(); r.mapped.push('every setting'); return { data: b, report: r }; } }
    const parts = (c?.parts || []).filter((p) => p && p.on !== false && !p.drum), { data, report } = setupFromCommon({ ...c, parts: parts.slice(0, 1), extra: undefined }); if (parts.length > 1) report.dropped.push('All parts but the first: a sound has one'); return { data: F.soundOf(data), report: tidy(report) };
  },
};
