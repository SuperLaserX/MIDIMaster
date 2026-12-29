// Kawai MP4 / MP5 / MP6 setups and MP5 / MP6 sounds <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each
// and come back whole; the MP5, MP8 and MP8II have the same; between these, the MP4 and the MP6 a setup is carried over with its sounds by name. For other instruments: the internal zones.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as F from './kawai-mp-data.js';
import { setupParams, soundAsSetup } from './kawai-mp-params.js';

const FAMILY = 'kawai-mp', num = (v) => typeof v === 'number' && Number.isFinite(v), { INT, BOTH } = F, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const PARAMS = Object.fromEntries(Object.keys(F.MODEL).map((k) => [k, setupParams(k)]));
const modulation = (t) => (t === undefined ? null : effectKind(F.EFFECTS[t]) === 'delay' ? 'delay' : 'modulation');
const FALLBACK = { chorus: 0, flanger: 1, ensemble: 3, delay: 4, tremolo: 10, phaser: 12, rotary: 14, wah: 16, overdrive: 19, distortion: 19 };
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The stored number on this unit of a sound named on the other. */
function toneBy(kind, name) { const list = F.PANEL[kind], exact = list.find((n) => plain(F.toneName(kind, n)) === plain(name)); if (exact !== undefined) return exact; const i = nearestName(name, list.map((n) => F.toneName(kind, n))); return i < 0 ? null : list[i]; }

export function setupToCommon(kind) {
  const { get } = paramIO(PARAMS[kind]);
  return (d) => {
    const on = upTo(4).filter((z) => d[INT(z, kind) + BOTH.int]), at = (z, k) => get(d, `z${z + 1}.${k}`);
    const parts = on.map((z) => ({ on: true, bank: 0, program: at(z, 'tone'), name: F.toneName(kind, at(z, 'tone')), low: at(z, 'low'), high: at(z, 'high'), level: at(z, 'volume') / 127, pan: clamp(at(z, 'pan') - 64, -63, 63) / 63, transpose: at(z, 'transpose') - 64, fine: Math.round(((at(z, 'fine') - 64) * 50) / 63) }));
    const fxZone = on.find((z) => at(z, 'effectOn')), type = fxZone === undefined ? undefined : F.isFive(kind) ? at(fxZone, 'effectType') : get(d, 'effectType'), revZones = on.filter((z) => at(z, 'reverbOn')), slot = modulation(type);
    return {
      model: COMMON_MODEL, kind: 'performance', name: F.nameOf(d), keyMode: on.length > 1 ? 'layer' : 'single', parts,
      effects: { ...(revZones.length ? { reverb: { type: F.REVERBS[get(d, 'reverbType')], time: get(d, 'reverbTime') / 127, level: Math.max(...revZones.map((z) => at(z, 'reverbDepth'))) / 127 } } : {}),
        ...(slot ? { [slot]: { type: F.EFFECTS[type], level: at(fxZone, 'effectDepth') / 127, [slot === 'delay' ? 'time' : 'rate']: (F.isFive(kind) ? at(fxZone, 'effectRate') : get(d, 'effectRate')) / 127 } } : {}) },
      extra: { family: FAMILY, model: kind, setup: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d.slice(16))) },
    };
  };
}

const SIX = 'mp6', toneAt = (d, a) => d[a] * 128 + d[a + 1];
/** The sound of the same name on another model; the 12 organ drawbar places are the same on all. true: another name. */
function moveTone(from, to, src, a, d, b) { const n = toneAt(src, a), was = F.toneName(from, n), v = toneBy(to, was) ?? (n >= 84 && n < 96 && F.isFive(to) ? n : F.PANEL[to][0]); d[b] = v >> 7; d[b + 1] = v & 127; return plain(F.toneName(to, v)) !== plain(was); }
/** The MP6 and the MP5: the same settings at other places; the MP6 has more. */
function from6(src, r) {
  const d = new Uint8Array(F.SETUP); d.set(src.slice(0, 78)); d.fill(127, 78, 84); let near = 0; const type = (t) => (t === 22 ? 11 : t);
  for (const z of upTo(4)) { const a = INT(z), b = INT(z, SIX); d.set(src.slice(b, b + 43), a); d.set(src.slice(F.EXT(z, SIX), F.EXT(z, SIX) + 44), F.EXT(z)); if (moveTone(SIX, 'mp5', src, b, d, a)) near++; d[a + 40] = type(d[a + 40]); }
  d[34] = type(d[34]); if (d[0] > 1) d.set([1, 127]); if (d[58] === 8) d.set([0, 0], 58); if (d[54] > 120) d[54] = 66; if (d[55] > 121) d[55] = 11; if (d[77] > 119) d[77] = 1;
  const [mid, freq] = [src[31], src[32]]; d[31] = freq < 64 ? mid : 64; d[32] = freq < 64 ? 64 : mid;
  if (src[INT(0) + 48]) r.dropped.push('Amp simulator'); if (upTo(4).some((z) => /^T.Wheel/.test(F.toneName(SIX, toneAt(src, INT(z, SIX)))))) r.dropped.push('Drawbars and percussion'); if (near) r.approximated.push(`Sounds: ${near} with the nearest name`); return d;
}
function to6(src, r) {
  const d = F.initSetup(SIX), low = src[31] - 64, high = src[32] - 64; let near = 0; d.set(src.slice(0, 78)); d.set([src[30], src[33]].map((v) => clamp(v, 55, 73)), 30); d[33] = d[31]; const mid = Math.abs(high) > Math.abs(low) ? [high, 69] : [low, 58]; d.set([clamp(64 + mid[0], 55, 73), mid[1]], 31); if (low && high) r.approximated.push('Equalizer: one middle band'); if (d[77] > 119) d[77] = 1;
  for (const z of upTo(4)) { const a = INT(z), b = INT(z, SIX); d.set(src.slice(a, a + 43), b); d.set(src.slice(F.EXT(z), F.EXT(z) + 44), F.EXT(z, SIX)); if (moveTone('mp5', SIX, src, a, d, b)) near++; } if (near) r.approximated.push(`Sounds: ${near} with the nearest name`); return d;
}
function carry(from, to, src, r) {
  if (from === SIX || to === SIX) r.mapped.push('zones, keys, levels, controllers and tuning');
  if (from === SIX) { const five = from6(src, r); return F.isFive(to) ? five : carryFour('mp5', to, five, r); }
  return to === SIX ? to6(F.isFive(from) ? src : carryFour(from, 'mp5', src, r), r) : carryFour(from, to, src, r);
}
/** A setup of the other model: the same bytes, the sounds by name, the effect where this unit keeps it. */
function carryFour(from, to, src, r) {
  const d = Uint8Array.from(src); let near = 0;
  for (const z of upTo(4)) { const a = INT(z), n = src[a] * 128 + src[a + 1], was = F.toneName(from, n), v = toneBy(to, was) ?? F.PANEL[to][0]; if (plain(F.toneName(to, v)) !== plain(was)) near++; d[a] = v >> 7; d[a + 1] = v & 127; }
  if (F.isFive(to)) for (const z of upTo(4)) { const a = INT(z), p = src[a + 3]; d.set([127, p * 5, p ? 5 : 0], a + 3); d.set([src[34], src[35], 5], a + 40); }
  else { const z = upTo(4).find((k) => src[INT(k) + BOTH.int] && src[INT(k) + BOTH.int + 9]) ?? 0, t = src[INT(z) + 40]; d[34] = t === 20 ? 8 : t === 21 ? 10 : t; d[35] = src[INT(z) + 41]; for (const k of upTo(4)) { const v = src[INT(k) + 4]; d.set([v === 0 ? 0 : v < 8 ? 1 : 2, 127, 127], INT(k) + 3); d.set([127, 127, 127], INT(k) + 40); } if (d[55] === 121) d[55] = 11; r.approximated.push('Effect: one type for all zones'); }
  if (F.isFive(to)) { d.set([0, 64], 56); d.set([127, 1], 76); if (src[56]) { for (const z of upTo(4)) for (const o of [INT(z) + BOTH.int + 8, F.EXT(z) + BOTH.ext + 8]) d[o] = clamp(d[o] + src[57] - 64, 28, 100); r.approximated.push('Transpose: put into each zone'); } } else d.set([0, 64], 56);
  r.mapped.push('zones, keys, levels, controllers and tuning'); if (near) r.approximated.push(`Sounds: ${near} with the nearest name`); return d;
}
export function setupFromCommon(kind) {
  return (c) => {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === FAMILY && x.setup) { const src = fromBase64(x.setup); if (src.length === F.setupSize(x.model)) { if (x.model === kind || (PARAMS[x.model] && F.isFive(x.model) && F.isFive(kind) && x.model !== SIX && kind !== SIX)) { r.mapped.push('every setting'); return { data: src, report: r }; } if (PARAMS[x.model]) return { data: carry(x.model, kind, src, r), report: tidy(r) }; } }
    const d = F.initSetup(kind), { set } = paramIO(PARAMS[kind], r); F.putName(d, c?.name);
    const parts = (c?.parts || []).filter((p) => p && p.on !== false), used = parts.filter((p) => !p.drum).slice(0, 4); if (parts.length > used.length) r.dropped.push(`${parts.length - used.length} part(s): a setup holds four zones, no drums`);
    if (!used.length) r.dropped.push('The sound itself: the unit plays only its own sounds'); let found = 0;
    used.forEach((p, z) => {
      const k = `z${z + 1}.`, n = p.name ? toneBy(kind, p.name) : null; set(d, `${k}on`, 1); if (n !== null) { set(d, `${k}tone`, n); found++; }
      if (num(p.level)) set(d, `${k}volume`, p.level * 127); if (num(p.pan)) set(d, `${k}pan`, 64 + p.pan * 63); if (num(p.transpose)) set(d, `${k}transpose`, clamp(64 + p.transpose, 28, 100)); if (num(p.fine)) set(d, `${k}fine`, clamp(64 + (p.fine * 63) / 50, 1, 127)); if (num(p.low)) set(d, `${k}low`, p.low); if (num(p.high)) set(d, `${k}high`, p.high);
    });
    if (used.length) { r.mapped.push('Parts: keys, volume, pan, tuning'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < used.length) r.dropped.push(`Sounds of ${used.length - found} part(s): no name to go by`); }
    const zones = Math.max(1, used.length), fx = c?.effects ?? {}, rev = fx.reverb;
    if (rev?.type) { const v = Math.max(0, nearestName(rev.type, F.REVERBS)); set(d, 'reverbType', v); if (num(rev.time)) set(d, 'reverbTime', clamp(rev.time * 127, 0, 127)); for (const z of upTo(zones)) { set(d, `z${z + 1}.reverbOn`, 1); if (num(rev.level)) set(d, `z${z + 1}.reverbDepth`, rev.level * 127); } r.approximated.push(`Reverb: ${F.REVERBS[v]}`); }
    else for (const z of upTo(zones)) set(d, `z${z + 1}.reverbOn`, 0);
    const e = [fx.modulation, fx.chorus, fx.delay].find((q) => q?.type);
    if (e) {
      const names = F.EFFECT_ORDER[kind].map((t) => F.EFFECTS[t]), i = nearestName(e.type, names), v = i >= 0 ? F.EFFECT_ORDER[kind][i] : FALLBACK[effectKind(e.type)] ?? (e === fx.delay ? 4 : 0), rate = e === fx.delay ? e.time : e.rate;
      for (const z of upTo(zones)) { set(d, `z${z + 1}.effectOn`, 1); if (num(e.level)) set(d, `z${z + 1}.effectDepth`, clamp(e.level * 127, 0, 127)); if (F.isFive(kind)) { set(d, `z${z + 1}.effectType`, v); if (num(rate)) set(d, `z${z + 1}.effectRate`, clamp(rate * 127, 0, 127)); } }
      if (kind === 'mp4') { set(d, 'effectType', v); if (num(rate)) set(d, 'effectRate', clamp(rate * 127, 0, 127)); } r.approximated.push(`${e.type} -> ${F.EFFECTS[v]}`);
    }
    return { data: d, report: tidy(r) };
  };
}

// ------------------------------------------------------------------ a sound of the MP5, or of the MP6
export const soundName = (d, kind = 'mp5') => F.toneName(kind, d[8] * 128 + d[9]);
export function soundTranslator(kind) {
  const toSetup = setupToCommon(kind), fromSetup = setupFromCommon(kind), family = `${FAMILY}-sound`, size = F.soundSize(kind);
  return {
    toCommon(d) { const c = toSetup(soundAsSetup(d, kind)); return { ...c, name: soundName(d, kind), extra: { family, model: kind, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) } }; },
    fromCommon(c) {
      const x = c?.extra?.family === family && c.extra.sound ? c.extra : null, bytes = x && fromBase64(x.sound);
      if (bytes?.length === size) { const r = emptyReport(); r.mapped.push('every setting'); return { data: bytes, report: r }; }
      const { data: s, report } = fromSetup(bytes?.length === F.soundSize(x?.model) ? setupToCommon(x.model)(soundAsSetup(bytes, x.model)) : c), d = F.initSound(kind); d.set(s.slice(36, 38), 1); d.set(s.slice(38, 42), 3); d.set(s.slice(INT(0), INT(1, kind)), 8); d[8 + BOTH.int] = 1;
      if ((c?.parts || []).filter((p) => p && p.on !== false && !p.drum).length > 1) report.dropped.push('All parts but the first: a sound has one'); return { data: d, report: tidy(report) };
    },
  };
}
