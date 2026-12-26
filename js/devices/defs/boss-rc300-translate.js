// Boss RC-300 memories <-> the shared model's effects (core/mainlib/common.js): its Loop FX and its reverb. All values of the memory travel in `extra`; loops do not.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as F from './boss-rc300-files.js';
import * as P from './boss-rc300-params.js';

const FAMILY = 'boss-rc300', { ID, get, put } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), pct = (v) => 100 * Math.max(0, Math.min(1, v));
const T = { TRANSPOSE: 0, FLANGER: 1, PHASER: 2, PAN: 3, TREMOLO: 4, CHORUS: 7, DELAY: 13, DISTORTION: 15 }, REVERB = 39;
// type: [name, pattern, rate, depth, level]
const MODS = [[T.CHORUS, 'Chorus', /chorus|ensemble/i, 97, 98, 99], [T.PHASER, 'Phaser', /phas/i, 80, 81], [T.FLANGER, 'Flanger', /flang/i, 75, 76], [T.TREMOLO, 'Tremolo', /trem/i, 89, 90], [T.PAN, 'Auto pan', /pan/i, 86, 87]];
const NOTE = [1 / 8, 1 / 6, 3 / 16, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 2, 4]; // the delay times from 601 on, in beats
const DRIVES = [/^$/, /blues/i, /od-?1/i, /warm|over/i, /dist/i, /modern/i, /stack|amp/i, /loud/i, /metal/i, /fuzz/i];

export function toCommon(d) {
  const effects = {}, type = get(d, ID.FX_TYPE), v = (p) => get(d, p), mod = MODS.find(([t]) => t === type), rev = v(REVERB);
  if (v(ID.FX_ON)) {
    if (mod) effects.modulation = { type: mod[1], ...(v(mod[3]) <= 100 ? { rate: v(mod[3]) / 100 } : {}), depth: v(mod[4]) / 100, level: mod[5] ? v(mod[5]) / 100 : 1 };
    else if (type === T.DELAY) { const t = v(110); effects.delay = { type: v(109) ? 'Panning delay' : 'Delay', ms: t > 600 ? Math.round((600000 / v(ID.TEMPO)) * NOTE[t - 601]) : t, feedback: v(111) / 100, level: Math.min(1, v(112) / 100) }; }
    else if (type === T.DISTORTION) effects.distortion = { type: 'Distortion', drive: v(115) / 120, level: v(118) / 100 };
    else if (type === T.TRANSPOSE) effects.pitch = { type: 'Pitch shifter', cents: 100 * (v(74) - 12), level: 1 };
  }
  if (rev) effects.reverb = { type: 'Reverb', level: rev / 100 };
  const data = [...bare(d)];
  return { model: COMMON_MODEL, kind: 'effect', name: F.nameOf(d), effects, extra: { family: FAMILY, model: FAMILY, type: v(ID.FX_ON) ? P.EFFECT_NAMES[type] : 'Loop FX off', data, match: hashBytes(data) } };
}
/** The settings without the facts about recorded loops. */
export function bare(d) { const x = Uint8Array.from(d); for (let t = 0; t < F.TRACKS; t++) F.withoutLoop(x, t); return x; }

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra, d = F.makeMemory(String(c?.name ?? 'Memory').slice(0, F.NAME));
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === F.SIZE) { r.mapped.push('Memory (exact, without its loops)'); const e = Uint8Array.from(x.data); if (c.name) F.setName(e, c.name); return { data: e, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), want = [], add = (what, type, values) => want.push({ what, type, values });
  const dly = live(fx.delay), mod = live(fx.modulation), dist = live(fx.distortion), pitch = live(fx.pitch), rev = live(fx.reverb), at = (e, k) => (num(e[k]) ? pct(e[k]) : NaN);
  if (dly) add('Delay', T.DELAY, [[109, /pan|ping/i.test(dly.type ?? '') ? 1 : 0], [110, num(dly.ms) ? Math.max(1, Math.min(600, dly.ms)) : num(dly.time) ? 1 + 5.99 * pct(dly.time) : NaN], [111, at(dly, 'feedback')], [112, at(dly, 'level')]]);
  if (mod) { const hit = MODS.find(([, , re]) => re.test(mod.type ?? '')) ?? MODS[0]; if (!hit[2].test(mod.type ?? '')) r.approximated.push(`${mod.type ?? 'Modulation'} as Chorus`); add(hit[1], hit[0], [[hit[3], at(mod, 'rate')], [hit[4], at(mod, 'depth')], ...(hit[5] ? [[hit[5], at(mod, 'level')]] : [])]); }
  if (dist) add('Distortion', T.DISTORTION, [[114, Math.max(0, DRIVES.findIndex((re) => re.test(dist.type ?? '')))], [115, 1.2 * at(dist, 'drive')], [118, at(dist, 'level')]]);
  if (pitch && num(pitch.cents) && Math.abs(pitch.cents) >= 50) add('Pitch as Transpose', T.TRANSPOSE, [[74, Math.max(0, Math.min(24, 12 + pitch.cents / 100))]]);
  const [first, ...rest] = want;
  if (first) { P.setEffect(d, first.type); put(d, ID.FX_ON, 1); put(d, ID.FX_TARGET, 0); r.mapped.push(`${first.what} as Loop FX`); for (const [p, v] of first.values) if (num(v)) { put(d, p, v); r.approximated.push(`${first.what}: its settings`); } }
  for (const w of rest) r.dropped.push(`${w.what}: the RC-300 has one Loop FX`);
  if (rev && num(rev.level)) { put(d, REVERB, pct(rev.level)); r.approximated.push('Reverb: its level only'); }
  for (const k of Object.keys(fx)) if (live(fx[k]) && !['delay', 'modulation', 'distortion', 'pitch', 'reverb'].includes(k)) r.dropped.push(k === 'eq' ? 'EQ' : k);
  if (c?.kind !== 'effect') r.dropped.push('the sound itself: the RC-300 has effects only');
  return { data: d, report: tidy(r) };
}
