// KSP8 studios, chains and FX presets <-> the shared model's effects section (intdocs/HEAD_LIBRARY.md). The parts of an effect are
// found by the parameter names this family shares (kurzweil-vast-fxtranslate.js). A chain or a studio names FX presets by number, so
// what comes from another unit is played by one of the KSP8's own presets, its quick page holding the values that make it so.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { vastFxTranslators } from './kurzweil-vast-fxtranslate.js';
import { PRESETS } from './kurzweil-ksp8-data.js';
import { FX } from './kurzweil-ksp8-fx.js';
import * as M from './kurzweil-ksp8-model.js';

const { HEAD, range, u16, put16, s8 } = M;
const FAMILY = 'kurzweil-ksp8';
const num = (x, d) => (Number.isFinite(x) ? x : d);

// ------------------------------------------------------------------ an effect as that module knows it: a box with a word per value
const BOX = 200, ROOM = 6 * 2;
const boxAt = (i) => i * BOX;
const textKey = (r) => r.slice(2, 6).join('|'); // min, max, unit, list
const texts = (key) => { const [min, max, unit, list] = key.split('|'); return [Number(min), { split: () => range(Number(min), max - min + 1).map((v) => `${list ? String(M.textsOf(Number(list))[v - min] ?? v).trim() : v}${unit}`) }]; };
const face = (id) => (FX[id] ? [FX[id].n, 0, 0, M.recordsOf(Number(id)).map((r) => [r[1], textKey(r), r[2], r[3]])] : undefined);
const lazy = (make) => new Proxy({}, { get: (all, key) => (all[key] ??= make(key)) });
const wordAt = (d, a) => d[a] << 8 | d[a + 1], signedAt = (d, a) => wordAt(d, a) << 16 >> 16;
const parts = vastFxTranslators({
  FX: lazy(face), FX_TEXTS: lazy(texts), family: FAMILY, M: { HEAD, C: {}, T: {}, put16, s16: signedAt, u16: wordAt },
  X: { startEffect: (d, a, id) => loadBox(d, a, { alg: id, values: {} }), tempoWord: () => 0, unitsOf: () => 0, clearMod: () => {} },
});
/** Puts an effect {alg, values: {number: value}} into the box at a; a value that is not given is the algorithm's own. */
function loadBox(d, a, { alg, values }) { d.fill(0, a, a + BOX); put16(d, a + 2, alg); M.recordsOf(alg).forEach((r, i) => put16(d, a + ROOM + 2 * i, (values[r[0]] ?? asValue(r, r[6])) & 0xffff)); }
const asValue = (r, byte) => (r[3] > 127 ? byte & 255 : s8(byte));
const readBox = (d, a) => { const alg = wordAt(d, a + 2); return { alg, values: Object.fromEntries(M.recordsOf(alg).map((r, i) => [r[0], signedAt(d, a + ROOM + 2 * i)])) }; };

// ------------------------------------------------------------------ the effects an object plays, with their values
const valuesOf = (alg, at) => Object.fromEntries(M.recordsOf(alg).map((r) => [r[0], asValue(r, at(r))]));
/** An effect by its preset's number and a quick page over it; null when the preset is not known here. */
function played(id, d, quick) {
  const alg = id ? M.algorithmOf(id) : null, p = M.presetData(id);
  if (alg === null) return null;
  const over = new Map(range(0, 8).filter((k) => d[quick + 2 * k] !== M.NONE).map((k) => [d[quick + 2 * k], d[quick + 2 * k + 1]]));
  return { alg, values: valuesOf(alg, (r) => over.get(r[0]) ?? (p ? p[M.VALUE + r[0]] : r[6])) };
}
const effectsIn = {
  preset: (d) => [{ alg: M.algorithmAt(d), values: valuesOf(M.algorithmAt(d), (r) => d[M.VALUE + r[0]]) }],
  chain: (d) => range(0, M.boxesOf(d)).map((i) => played(u16(d, M.boxAt(i)), d, M.chainQuick(i))).filter(Boolean),
  studio: (d) => range(0, 8).filter((b) => M.isBusHead(d, b)).flatMap((b) => {
    const { preset, id } = M.playing(d, b), c = preset ? null : M.chainData(id);
    return preset ? [played(id, d, M.busQuick(b, 0))] : c ? range(0, M.boxesOf(c)).map((n) => played(u16(c, M.boxAt(n)), d, M.busQuick(b, n))) : [];
  }).filter(Boolean),
};
export const toCommon = (kind) => (d) => {
  const list = effectsIn[kind](d).filter((e) => FX[e.alg]), scratch = new Uint8Array(BOX * Math.max(1, list.length)), bytes = M.toBytes(d);
  list.forEach((e, i) => loadBox(scratch, boxAt(i), e));
  return { model: COMMON_MODEL, kind: 'effect', name: M.nameOf(d), effects: parts.effectsOf(scratch, list.map((_, i) => boxAt(i))), extra: { family: FAMILY, object: kind, algorithms: list.map((e) => FX[e.alg].n), played: list, data: toBase64(bytes), match: hashBytes(bytes) } };
};

// ------------------------------------------------------------------ and back
const stored = new Map(); // algorithm -> the first factory preset that has it
for (const [id, alg] of Object.entries(PRESETS)) if (!stored.has(alg)) stored.set(alg, Number(id));
/** A factory preset with a quick page that plays an effect as nearly as eight values can: {id, quick: [[number, value]]}, or null. */
function byPreset(e, wanted) {
  const id = stored.get(e.alg);
  if (!id) return null;
  const known = M.recordsOf(e.alg), first = wanted.filter((n) => known.some((r) => r[0] === n)), all = [...new Set([...first, ...FX[e.alg].q])].slice(0, 8);
  return { id, quick: all.map((n) => [n, e.values[n]]) };
}
const setQuick = (d, a, quick) => { M.clearQuick(d, a); quick.forEach(([n, v], k) => { d[a + 2 * k] = n; d[a + 2 * k + 1] = v & 255; }); };
/** One effect per wanted part: {alg, values, touched: the numbers that were set}. */
function made(want, r) {
  const d = new Uint8Array(BOX);
  parts.fill(d, 0, want, r);
  const e = readBox(d, 0), touched = M.recordsOf(e.alg).filter((x) => e.values[x[0]] !== asValue(x, x[6])).map((x) => x[0]);
  return { ...e, touched };
}
const ORDER = ['modulation', 'delay', 'reverb'];
export const fromCommon = (kind, start) => (c, base = null) => {
  const r = emptyReport(), x = c?.extra, d = start(), fresh = () => (base ? Uint8Array.from(base) : d);
  const done = (out) => { const n = c?.name ?? (base ? M.nameOf(base) : ''); if (n) M.setName(out, n); return { data: out, report: tidy(r), choices: [] }; };
  const word = { studio: 'studio', chain: 'chain', preset: 'effect' }[kind];
  if (x?.family === FAMILY && x.object === kind && x.data) { const own = M.toData(kind, fromBase64(x.data), c?.name ?? '', base ? M.idOf(base) : 0); if (own) { r.mapped.push(`The whole ${word}`); return done(own); } }
  let list;
  if (x?.family === FAMILY && x.played?.length) list = x.played.filter((e) => FX[e.alg]).map((e) => ({ ...e, touched: [] })); // another object of this unit: its effects
  else {
    const fx = c?.effects || {}, on = (e) => (e && num(e.level, 1) > 0 ? e : null), want = { reverb: on(fx.reverb), delay: on(fx.delay), modulation: on(fx.modulation) ?? on(fx.chorus) };
    for (const k of Object.keys(fx)) if (on(fx[k]) && !(k in want) && k !== 'chorus') r.dropped.push(`Effect ${k}`);
    const kinds = ORDER.filter((k) => want[k]);
    if (!kinds.length) { r.dropped.push('No reverb, delay or modulation in the source: nothing changed'); return done(fresh()); }
    if (kind === 'preset') {
      const m = want.modulation && parts.modKind(want.modulation.type);
      if (kinds.length > 1 && m && !['chorus', 'flanger'].includes(m)) { r.dropped.push(`${want.modulation.type || 'Modulation'}: no single effect has it beside the others`); want.modulation = null; }
      list = [made(want, r)];
    } else list = kinds.map((k) => made({ [k]: want[k] }, r));
  }
  if (!list.length) { r.dropped.push(`The ${x?.object ?? 'source'} has no effects`); return done(fresh()); }
  if (kind === 'preset') {
    M.setAlgorithm(d, list[0].alg);
    for (const y of M.recordsOf(list[0].alg)) d[M.VALUE + y[0]] = list[0].values[y[0]] & 255;
    if (list.length > 1) r.dropped.push(`The other ${list.length - 1} effect(s): one fits here`);
    r.mapped.push(FX[list[0].alg].n);
    return done(d);
  }
  const width = kind === 'chain' ? 2 : 0, room = kind === 'chain' ? 8 : 2, fits = list.filter((e) => FX[e.alg].w === 2);
  if (fits.length < list.length) r.dropped.push(`${list.length - fits.length} mono or 5.1 effect(s): this ${word} is stereo`);
  const use = fits.map((e) => [e, byPreset(e, e.touched)]).filter(([e, p]) => { if (!p) r.dropped.push(`${FX[e.alg].n}: no preset of the unit has it`); return p; });
  if (!use.length && x?.family === FAMILY && x.played?.length) return fromCommon(kind, start)({ ...c, extra: undefined }, base); // the nearest ones instead
  if (use.length > room) r.dropped.push(`${use.length - room} effect(s): no room`);
  use.slice(0, room).forEach(([e, p], i) => {
    if (width) { d[HEAD + 1] = i + 1; put16(d, M.boxAt(i), p.id); setQuick(d, M.chainQuick(i), p.quick); }
    else { const b = 2 * i; d[M.busAt(b) + 8] = 1; put16(d, M.busAt(b), p.id); setQuick(d, M.busQuick(b, 0), p.quick); if (i) M.setSend(d, M.sendAt.fx(0, 1), 2, 1, 1, 0); }
    r.approximated.push(`${FX[e.alg].n}: preset ${p.id} "${M.factoryName('preset', p.id)}" with ${p.quick.length} values on its quick page`);
  });
  return done(d);
};
