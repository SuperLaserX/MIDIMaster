// Kawai MP7, MP7SE, MP11 and MP11SE setups <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel along
// and come back whole; between the four, a setup is carried over setting by setting, the sounds by name. For other instruments: the internal sections.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as D from './kawai-mp7-data.js';
import * as P from './kawai-mp7-params.js';

const FAMILY = 'kawai-mp7', num = (v) => typeof v === 'number' && Number.isFinite(v), upTo = (n) => Array.from({ length: n }, (_, i) => i), plain = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const ios = {}, io = (kind) => (ios[kind] ??= paramIO(P.setupParams(kind))), onOf = (kind, d, p) => d[P.INT(kind, p)] === 1;
const slotOf = (name) => (effectKind(name) === 'delay' ? 'delay' : 'modulation'), FALLBACK = { chorus: 0, flanger: 1, phaser: 2, wah: 3, tremolo: 4, pan: 5, delay: 6, pitch: 7, compressor: 8, distortion: 9, overdrive: 9, filter: 10, rotary: 11 };
/** The place of the sound most like a name, among those a section can play. */
function toneBy(kind, p, name) { const l = P.tonesOf(kind, p), exact = l.find((i) => plain(D.TONES[kind][i]) === plain(name)); if (exact !== undefined) return exact; const i = nearestName(name, l.map((x) => D.TONES[kind][x])); return i < 0 ? null : l[i]; }

export const setupToCommon = (kind) => (d) => {
  const { get } = io(kind), on = upTo(P.KINDS[kind].parts.length).filter((p) => onOf(kind, d, p)), at = (p, k) => get(d, `p${p + 1}.${k}`), bipolar = (v) => clamp(v - 64, -63, 63) / 63;
  const parts = on.map((p) => ({ on: true, bank: 0, program: P.toneOf(kind, d, p), name: D.TONES[kind][P.toneOf(kind, d, p)] ?? '', low: at(p, 'low'), high: at(p, 'high'), level: at(p, 'volume') / 127, pan: bipolar(at(p, 'pan')), transpose: at(p, 'transpose') - 64 + 12 * (at(p, 'octaveShift') - 64), fine: Math.round(((at(p, 'fine') - 64) * 50) / 64) }));
  const fx = on.find((p) => at(p, 'fx.on')), cat = fx === undefined ? null : D.EFFECTS[at(fx, 'fx.cat')], type = cat ? `${cat.name} ${cat.types[at(fx, 'fx.type')]?.name ?? ''}`.trim() : null, rev = on.filter((p) => at(p, 'reverbOn'));
  return {
    model: COMMON_MODEL, kind: 'performance', name: P.nameOf(d), keyMode: on.length > 1 ? 'layer' : 'single', parts,
    effects: { ...(rev.length ? { reverb: { type: P.REVERBS[get(d, 'reverbType')], time: get(d, 'reverbTime') / 127, level: Math.max(...rev.map((p) => at(p, 'reverb'))) / 127 } } : {}), ...(type ? { [slotOf(type)]: { type, level: 1 } } : {}) },
    extra: { family: FAMILY, model: kind, setup: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d.slice(P.NAME))) },
  };
};

/** A setup of another of the four: every setting both have; the sounds by name. */
function carry(from, to, src, r) {
  const d = P.initSetup(to), a = io(from), b = io(to), target = new Map(P.setupParams(to).map((p) => [p.key, p])), n = Math.min(P.KINDS[from].parts.length, P.KINDS[to].parts.length); let near = 0, left = 0; P.putName(d, P.nameOf(src));
  const order = P.setupParams(from).filter((p) => !/\.(tone|on|mode)$/.test(p.key) || p.section === 'all'); // the types come before their settings
  for (const p of upTo(P.KINDS[from].parts.length)) {
    const was = D.TONES[from][P.toneOf(from, src, p)] ?? ''; if (p >= n) { if (onOf(from, src, p)) r.dropped.push(`Section ${P.KINDS[from].parts[p]}: the ${P.KINDS[to].name} has ${n}`); continue; }
    const i = toneBy(to, p, was); if (i !== null) { const v = D.numberOf(to, i); d.set([v >> 7, v & 127], P.INT(to, p) + 2); if (plain(D.TONES[to][i]) !== plain(was)) near++; } else if (onOf(from, src, p)) left++;
    d[P.INT(to, p)] = onOf(from, src, p) ? 1 : 0;
  }
  for (const p of order) { if (!target.has(p.key)) continue; const v = a.get(src, p.key); if (num(v)) b.set(d, p.key, v); }
  for (const z of upTo(P.ZONES)) { d[P.EXT(to, z)] = src[P.EXT(from, z)]; if (P.KINDS[to].seven) { const int = d[P.INT(to, z)], ext = d[P.EXT(to, z)]; d[0x11 + z] = P.KINDS[from].seven ? src[0x11 + z] : int && ext ? 0 : ext ? 2 : 1; d[0x15 + z] = P.KINDS[from].seven ? src[0x15 + z] : int || ext ? 1 : 0; P.follow(to, d, z); } }
  r.mapped.push('sections, MIDI OUT zones, effects, keys, pedals and tuning'); if (near) r.approximated.push(`Sounds: ${near} with the nearest name`); if (left) r.dropped.push(`Sounds: ${left} not found`); return d;
}
export const setupFromCommon = (kind) => (c) => {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && x.setup && P.KINDS[x.model]) { const src = fromBase64(x.setup); if (src.length === P.KINDS[x.model].size) { if (x.model === kind) { r.mapped.push('every setting'); return { data: src, report: r }; } return { data: carry(x.model, kind, src, r), report: tidy(r) }; } }
  const d = P.initSetup(kind), { set } = paramIO(P.setupParams(kind), r), { parts: SECTIONS, seven } = P.KINDS[kind]; P.putName(d, c?.name);
  const parts = (c?.parts || []).filter((p) => p && p.on !== false), used = parts.filter((p) => !p.drum).slice(0, SECTIONS.length); if (parts.length > used.length) r.dropped.push(`${parts.length - used.length} part(s): a setup has ${SECTIONS.length} sections`);
  if (!used.length) r.dropped.push('The sound itself: the unit plays only its own sounds'); let found = 0; const free = upTo(SECTIONS.length), place = [];
  // the MP11 has a section for each sort of sound: the first part whose name fits goes there
  for (const part of used) { let best = free[0]; if (!seven && part.name) { const l = free.map((p) => [p, toneBy(kind, p, part.name)]).filter(([, i]) => i !== null).map(([p, i]) => [p, plain(D.TONES[kind][i]) === plain(part.name) ? 2 : 1]).sort((u, v) => v[1] - u[1]); if (l.length) best = l[0][0]; } free.splice(free.indexOf(best), 1); place.push(best); }
  if (used.length) d[P.INT(kind, 0)] = 0; if (seven && used.length) for (const z of upTo(4)) { d[0x15 + z] = 0; }
  used.forEach((part, k) => {
    const p = place[k], key = `p${p + 1}.`, i = part.name ? toneBy(kind, p, part.name) : null; if (seven) { d[0x11 + p] = 1; d[0x15 + p] = 1; P.follow(kind, d, p); } else d[P.INT(kind, p)] = 1; if (i !== null) { const v = D.numberOf(kind, i); d.set([v >> 7, v & 127], P.INT(kind, p) + 2); found++; }
    if (num(part.level)) set(d, `${key}volume`, Math.round(part.level * 127)); if (num(part.pan)) set(d, `${key}pan`, Math.round(64 + part.pan * 63)); if (num(part.fine)) set(d, `${key}fine`, clamp(Math.round(64 + (part.fine * 64) / 50), 0, 127)); if (num(part.low)) set(d, `${key}low`, clamp(part.low, 21, 108)); if (num(part.high)) set(d, `${key}high`, clamp(part.high, 21, 108));
    if (num(part.transpose)) { const t = clamp(part.transpose, -48, 48), o = clamp(Math.trunc(t / 12), -3, 3); set(d, `${key}octaveShift`, 64 + o); set(d, `${key}transpose`, clamp(64 + t - 12 * o, 52, 76)); }
  });
  if (used.length) { r.mapped.push('Parts: keys, volume, pan, tuning'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < used.length) r.dropped.push(`Sounds of ${used.length - found} part(s): no name to go by`); }
  const fx = c?.effects ?? {}, on = place.length ? place : [0]; if (fx.reverb?.type) { const v = Math.max(0, nearestName(fx.reverb.type, P.REVERBS)); set(d, 'reverbType', v); if (num(fx.reverb.time)) set(d, 'reverbTime', clamp(Math.round(fx.reverb.time * 127), 0, 127)); for (const p of on) { set(d, `p${p + 1}.reverbOn`, 1); if (num(fx.reverb.level)) set(d, `p${p + 1}.reverb`, Math.round(fx.reverb.level * 127)); } r.approximated.push(`Reverb: ${P.REVERBS[v]}`); } else for (const p of on) set(d, `p${p + 1}.reverbOn`, 0);
  const e = [fx.modulation, fx.chorus, fx.delay].find((q) => q?.type); if (e) { const flat = D.EFFECTS.flatMap((k, i) => k.types.map((t, j) => ({ c: i, t: j, name: `${k.name} ${t.name}` }))).filter((q) => !seven || on[0] === 0 || D.SUB_EFFECTS.has(`${q.c}.${q.t}`)), i = nearestName(e.type, flat.map((q) => q.name)), f = i >= 0 ? flat[i] : { c: FALLBACK[effectKind(e.type)] ?? (e === fx.delay ? 6 : 0), t: 0 }, p = on[0]; P.chooseEffect(d, P.INT(kind, p) + 0x30, f.c, seven && p ? Math.max(0, D.EFFECTS[f.c].types.findIndex((_q, j) => D.SUB_EFFECTS.has(`${f.c}.${j}`))) : f.t); if (i >= 0) P.chooseEffect(d, P.INT(kind, p) + 0x30, f.c, f.t); set(d, `p${p + 1}.fx.on`, 1); r.approximated.push(`${e.type} -> ${D.EFFECTS[f.c].name}`); }
  return { data: d, report: tidy(r) };
};
