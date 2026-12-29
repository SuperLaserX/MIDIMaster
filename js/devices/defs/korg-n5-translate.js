// Korg N1, N1R, N5 and N5EX sounds <-> the shared model (core/mainlib/common.js): their records are laid over the NS5R's, whose translators do the
// work (korg-ns5r-translate.js). What only this family keeps in a program is added: mono or poly, portamento, pitch bend range.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as NX from './korg-ns5r-codec.js';
import { translators as nsTranslators } from './korg-ns5r-translate.js';
import { SIZE, PERF } from './korg-n5-codec.js';
import * as P from './korg-n5-params.js';
import * as I from './korg-n5-init.js';
import { soundsOf, drumsOf } from './korg-n5-data.js';
import { MULTISOUNDS } from './korg-ns5r-data.js';

const FAMILY = 'korg-n5';
const NS = nsTranslators();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const word = (d, a) => (d[a] << 8) | d[a + 1];
const s8 = P.s8;

// ------------------------------------------------------------------ this family's records as the NS5R's, and back
const SOURCES = [0, 1, 0, 0, 3, 6, 6]; // MOD.1 as the joystick, AFTR.T, VDA-EG
function fxToNs(d) {
  const x = Uint8Array.from(d);
  for (const e of [0, 1]) { if (x[P.FX + e] > 47) x[P.FX + e] = 0; x[P.FX + 17 + 10 * e] = SOURCES[x[P.FX + 17 + 10 * e]] ?? 0; }
  const place = x[P.FX + 8] >> 4;
  x[P.FX + 8] = (x[P.FX + 8] & 15) | ((place === 4 ? 0 : place === 5 ? 1 : place) << 4);
  return x;
}
function fxFromNs(ns) { const x = Uint8Array.from(ns); for (const e of [0, 1]) x[P.FX + 17 + 10 * e] = { 1: 1, 3: 4, 6: 5 }[x[P.FX + 17 + 10 * e]] ?? 0; return x; }
/** Pan OFF (128): the NS5R has none. */
const centre = (x, a) => { if (x[a] > 127) x[a] = 64; };
function programToNs(d) {
  const x = new Uint8Array(NX.SIZE.program);
  x.set(d.subarray(0, 11)); x.set(d.subarray(P.OSC, P.OSC + 72), 14); x.set(d.subarray(P.OSC + P.OSC2, P.OSC + P.OSC2 + 72), 86);
  if (P.octaveForm(d) === 'number') for (const a of [16, 88]) x[a] = (12 * (x[a] & 3) - 24) & 255;
  for (const a of [83, 155]) centre(x, a);
  for (const a of [14, 86]) if (word(x, a) >= MULTISOUNDS.length) x[a] = x[a + 1] = 0;
  return x;
}
const combiToNs = (d) => { const x = new Uint8Array(NX.SIZE.combi); x.set(d.subarray(0, 10)); x[10] = 80; x.set(d.subarray(12), 14); for (let t = 0; t < P.TIMBRES; t++) centre(x, 18 + 14 * t); return x; };
const combiFromNs = (x, base) => { const d = Uint8Array.from(base); d.set(x.subarray(0, 10)); d.set(x.subarray(14), 12); return d; };
function performanceToNs(d) {
  const x = new Uint8Array(NX.SIZE.multi);
  x.set(d.subarray(0, PERF.common));
  for (let n = 0; n < PERF.parts; n++) centre(x, P.partAt(n) + 14);
  for (let n = PERF.parts; n < 32; n++) x[NX.SIZE.part * n + 3] = 32;
  x.set(fxToNs(d.subarray(PERF.effect)), NX.MULTI.effect);
  return x;
}
const performanceFromNs = (x, base, effects) => { const d = Uint8Array.from(base); d.set(x.subarray(0, PERF.common)); if (effects) d.set(fxFromNs(x.subarray(NX.MULTI.effect, NX.MULTI.effect + SIZE.effect)), PERF.effect); return d; };

export function translators(model) {
  const sounds = soundsOf(model.sounds);
  const drums = drumsOf(model.drums);
  const extra = (kind, d, from) => ({ family: FAMILY, model: model.name, [kind]: toBase64(d), match: hashBytes(d.subarray(from)) });
  /** A record of this family as it is, when this model has all its sounds. */
  function whole(c, kind, what) {
    if (c?.extra?.family !== FAMILY || !c.extra[kind]) return null;
    const d = fromBase64(c.extra[kind]);
    if (d.length !== SIZE[kind]) return null;
    if (kind === 'program' && d[10] !== 2 && [P.OSC, ...(d[10] === 1 ? [P.OSC + P.OSC2] : [])].some((a) => word(d, a) >= sounds.length)) return null;
    if (kind === 'kit' && P.list(97, (i) => word(d, 14 * i)).some((n) => n >= drums.length)) return null;
    const r = emptyReport();
    r.mapped.push(`The whole ${what}`);
    return { data: Uint8Array.from(d), report: r };
  }
  const start = (base, kind, init) => Uint8Array.from(base?.length === SIZE[kind] ? base : init());

  function programToCommon(d) {
    const c = NS.programToCommon(programToNs(d));
    c.osc.forEach((o, i) => { const n = word(d, P.OSC + P.OSC2 * i); if (d[10] !== 2 && n >= MULTISOUNDS.length) { o.wave = `rom:${sounds[n] ?? ''}`; delete o.pulseWidth; } });
    const bend = s8(d[P.OSC + 72]);
    c.voice = { mode: d[13] ? 'poly' : 'mono', bendUp: Math.abs(bend), bendDown: Math.abs(bend), ...(d[14] ? { portamento: { on: true, time: d[15] / 127 } } : {}) };
    c.extra = extra('program', d, 10);
    return c;
  }
  const ELSEWHERE = /^(Voices |Portamento|Pitch bend range)/; // settings of a part on the NS5R, of the program here
  function programFromCommon(c, base) {
    const same = whole(c, 'program', 'program');
    if (same) return same;
    const from = start(base, 'program', I.initProgram);
    const x = NS.programFromCommon(c, programToNs(from));
    const d = I.fromNsProgram(x.data, from);
    const r = x.report;
    // the later multisounds, by their own names
    (c?.osc || []).filter((o) => o && o.on !== false).slice(0, 2).forEach((o, i) => {
      const n = sounds.indexOf(/^rom:(.*)$/.exec(String(o.wave || ''))?.[1]);
      if (n < MULTISOUNDS.length) return;
      const a = P.OSC + P.OSC2 * i;
      d[a] = n >> 8; d[a + 1] = n & 255;
      r.approximated = r.approximated.filter((t) => !t.startsWith(`OSC ${i + 1} ${sounds[n]}`)); r.mapped.push(`OSC ${i + 1} ${sounds[n]}`);
    });
    r.dropped = r.dropped.filter((t) => !ELSEWHERE.test(t));
    const v = c?.voice || {};
    if (v.mode) { d[13] = v.mode === 'poly' ? 1 : 0; r.mapped.push('Mono or poly'); }
    if (v.portamento) { d[14] = v.portamento.on ? 1 : 0; if (num(v.portamento.time)) d[15] = clamp(127 * v.portamento.time, 1, 127); r.mapped.push('Portamento'); }
    const bend = v.bendUp ?? v.bendDown;
    if (num(bend)) { for (const o of [0, 1]) d[P.OSC + P.OSC2 * o + 72] = clamp(bend, 0, 24); r.mapped.push('Pitch bend range'); }
    return { ...x, data: d, report: tidy(r) };
  }
  const names = (c, d, at) => { c.parts.forEach((p, i) => { const a = at(i); p.name = P.BANKS[P.bankOf(d[a], d[a + 1])].names?.[d[a + 2]] ?? ''; }); return c; };
  const combiToCommon = (d) => ({ ...names(NS.combiToCommon(combiToNs(d)), d, P.timbreAt), extra: extra('combi', d, 10) });
  function combiFromCommon(c, base) {
    const same = whole(c, 'combi', 'combination');
    if (same) return same;
    const from = start(base, 'combi', I.initCombi);
    const x = NS.combiFromCommon(c, combiToNs(from));
    return { ...x, data: combiFromNs(x.data, from) };
  }
  function performanceToCommon(d) {
    const c = names(NS.multiToCommon(performanceToNs(d)), d, P.partAt);
    c.parts = c.parts.slice(0, PERF.parts);
    c.extra = extra('performance', d, 0);
    return c;
  }
  function performanceFromCommon(c, base) {
    const same = whole(c, 'performance', 'performance');
    if (same) return same;
    const from = start(base, 'performance', I.initPerformance);
    const parts = (c?.parts || []).filter((p) => p && p.on !== false);
    const x = NS.multiFromCommon({ ...c, extra: c?.extra?.family === FAMILY ? undefined : c?.extra, parts: parts.slice(0, PERF.parts) }, performanceToNs(from));
    if (parts.length > PERF.parts) x.report.dropped.push(`${parts.length - PERF.parts} part(s) beyond ${PERF.parts}`);
    const d = performanceFromNs(x.data, from, !!(c?.effects && Object.keys(c.effects).length) || c?.extra?.family === 'korg-ns5r');
    for (let n = 0; n < PERF.parts; n++) if (d[P.partAt(n) + 7] > 1) d[P.partAt(n) + 7] = 1; // the modify kits do not come along
    return { ...x, data: d };
  }
  const effectToCommon = (d) => ({ ...NS.effectToCommon(fxToNs(d)), model: COMMON_MODEL, extra: extra('effect', d, 8) });
  function effectFromCommon(c, base) {
    const same = whole(c, 'effect', 'effect');
    if (same) return same;
    const from = start(base, 'effect', I.initEffect);
    if (!(c?.effects && Object.keys(c.effects).length) && c?.extra?.family !== 'korg-ns5r') { const r = emptyReport(); r.dropped.push('No effects in this sound'); return { data: from, report: tidy(r) }; }
    const x = NS.effectFromCommon(c, fxToNs(from));
    return { ...x, data: fxFromNs(x.data) };
  }
  function kitToCommon(d) {
    const c = NS.kitToCommon(d);
    for (const x of c.notes) x.wave = `rom:${drums[word(d, P.drumAt(x.note))] ?? ''}`;
    for (const x of c.notes) if (d[P.drumAt(x.note) + 11] > 127) x.pan = 0;
    c.extra = extra('kit', d, 0);
    return c;
  }
  function kitFromCommon(c, base) {
    const same = whole(c, 'kit', 'drum kit');
    if (same) return same;
    const x = NS.kitFromCommon(c, start(base, 'kit', I.initKit));
    for (const k of c?.notes || []) { const name = /^rom:(.*)$/.exec(String(k?.wave || ''))?.[1]; const n = name ? drums.indexOf(name) : -1; if (n > 285 && k.note >= 12 && k.note <= 108) { const a = P.drumAt(k.note); if (nearestName(name, drums) === n && x.data[a + 4]) { x.data[a] = n >> 8; x.data[a + 1] = n & 255; } } }
    return x;
  }
  return { programToCommon, programFromCommon, combiToCommon, combiFromCommon, performanceToCommon, performanceFromCommon, effectToCommon, effectFromCommon, kitToCommon, kitFromCommon };
}
