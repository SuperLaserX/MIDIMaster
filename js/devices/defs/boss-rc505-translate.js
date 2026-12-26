// Boss RC-505 memories <-> the shared model's effects (core/mainlib/common.js): the Input FX that are on. All values of the memory travel in `extra`; loops do not.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as F from './boss-rc505-files.js';
import * as P from './boss-rc505-params.js';

const FAMILY = 'boss-rc505', FX = 'INPUT_FX', { get, put } = F, num = (v) => typeof v === 'number' && Number.isFinite(v), unit = (v) => Math.max(0, Math.min(1, v)), PARTS = [1, 2, 3];
const at = (n, effect, tag) => `${FX}${n}.${P.fxTag(effect, tag)}`;
const NOTE = [1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 4 / 3, 3 / 2, 2]; // the note values of a time, in beats
const MODS = [['CHORUS', 'Chorus', /chorus|ensemble/i], ['PHASER', 'Phaser', /phas/i], ['FLANGER', 'Flanger', /flang/i], ['TREMOLO', 'Tremolo', /trem/i], ['PAN', 'Auto pan', /pan/i]];

export function toCommon(d) {
  const effects = {}, on = PARTS.filter((n) => P.isOn(d, FX, n)).map((n) => [n, P.effectOf(d, FX, n)]);
  for (const [n, e] of on) {
    const v = (tag) => get(d, at(n, e, tag)), pct = (tag) => v(tag) / 100, mod = MODS.find(([x]) => x === e);
    if (mod) effects.modulation ??= { type: mod[1], ...(v('Rat') <= 100 ? { rate: pct('Rat') } : {}), depth: pct('Dep'), level: e === 'PAN' ? 1 : pct('Lvl') };
    else if (e === 'DELAY' || e === 'PANNING DELAY') { const t = v('Tim'); effects.delay ??= { type: e === 'DELAY' ? 'Delay' : 'Panning delay', ms: t > 1000 ? Math.round((600000 / get(d, 'MASTER.Tmp')) * NOTE[t - 1001]) : t, feedback: pct('Fb'), level: pct('Lvl') }; }
    else if (e === 'REVERB') { const s = v('Tim') / 10; effects.reverb ??= { type: 'Reverb', seconds: s, time: s / 10, level: pct('Lvl') }; }
    else if (e === 'VOCAL DIST') effects.distortion ??= { type: 'Vocal distortion', drive: pct('Dist'), level: pct('Lvl') };
    else if (e === 'DYNAMICS') effects.dynamics ??= { type: 'compressor', level: 1 };
    else if (e === 'TRANSPOSE') effects.pitch ??= { type: 'Pitch shifter', cents: 100 * (v('') - 12), level: 1 };
  }
  const data = [...bare(d)], type = on.map(([, e]) => P.nice(e)).join(' + ') || 'No Input FX on';
  return { model: COMMON_MODEL, kind: 'effect', name: F.nameOf(d), effects, extra: { family: FAMILY, model: FAMILY, type, data, match: hashBytes(data) } };
}
/** The settings without the facts about recorded loops. */
export function bare(d) { const x = Uint8Array.from(d); for (let t = 0; t < F.TRACKS; t++) F.withoutLoop(x, t); return x; }

export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra, d = F.makeMemory(String(c?.name ?? 'Memory').slice(0, F.NAME));
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === F.MEM.size) { r.mapped.push('Memory (exact, without its loops)'); const e = Uint8Array.from(x.data); if (c.name) F.setName(e, c.name); return { data: e, report: tidy(r) }; }
  const fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), want = [], p100 = (v) => (num(v) ? 100 * unit(v) : NaN);
  const add = (k, what, effects, values) => want.push({ k, what, effects, values });
  const rev = live(fx.reverb), dly = live(fx.delay), mod = live(fx.modulation), dist = live(fx.distortion), dyn = live(fx.dynamics), pitch = live(fx.pitch);
  if (rev) add('reverb', 'Reverb', ['REVERB'], () => ({ Tim: num(rev.seconds) ? 10 * rev.seconds : num(rev.time) ? 100 * rev.time : NaN, Lvl: p100(rev.level) }));
  if (dly) add('delay', 'Delay', /pan|ping/i.test(dly.type ?? '') ? ['PANNING DELAY', 'DELAY'] : ['DELAY'], () => ({ Tim: num(dly.ms) ? Math.max(1, Math.min(1000, dly.ms)) : num(dly.time) ? 1000 * unit(dly.time) : NaN, Fb: p100(dly.feedback), Lvl: p100(dly.level) }));
  if (mod) { const hit = MODS.find(([, , re]) => re.test(mod.type ?? '')) ?? MODS[0]; if (!hit[2].test(mod.type ?? '')) r.approximated.push(`${mod.type ?? 'Modulation'} as Chorus`); add('modulation', hit[1], [hit[0]], () => ({ Rat: p100(mod.rate), Dep: p100(mod.depth), Lvl: p100(mod.level) })); }
  if (dist) add('distortion', 'Distortion as Vocal dist', ['VOCAL DIST'], () => ({ Dist: p100(dist.drive), Lvl: p100(dist.level) }));
  if (dyn) add('dynamics', 'Dynamics', ['DYNAMICS'], () => ({ Typ: /limit/i.test(dyn.type ?? '') ? 3 : 0 }));
  if (pitch && num(pitch.cents) && Math.abs(pitch.cents) >= 50) add('pitch', 'Pitch as Transpose', ['TRANSPOSE'], () => ({ '': Math.max(0, Math.min(24, 12 + pitch.cents / 100)) }));
  put(d, `${FX}.Mod`, 0); put(d, `${FX}.Sw`, 0);
  // three parts with a list of effects each: the choice that keeps the most, the first of them first
  let best = []; const search = (i, taken) => { if (i === want.length) { if (taken.length > best.length) best = taken; return; } for (const e of want[i].effects) for (const n of PARTS) if (!taken.some((y) => y.n === n) && P.typesOf(FX, false, n).includes(e)) search(i + 1, [...taken, { n, e, w: want[i] }]); search(i + 1, taken); }; search(0, []);
  for (const { n, e, w } of best) {
    put(d, `${FX}.MltTyp${n}`, P.typesOf(FX, false, n).indexOf(e)); put(d, `${FX}.MltSw`, get(d, `${FX}.MltSw`) | (1 << (n - 1))); r.mapped.push(`${w.what} as Input FX ${'ABC'[n - 1]}`);
    for (const [tag, v] of Object.entries(w.values())) if (num(v) && F.MEM.by.has(at(n, e, tag))) { put(d, at(n, e, tag), v); r.approximated.push(`${w.what}: its settings`); }
  }
  for (const w of want) if (!best.some((y) => y.w === w)) r.dropped.push(`${w.what}: no free part of the Input FX takes it`);
  for (const k of Object.keys(fx)) if (live(fx[k]) && !want.some((w) => w.k === k)) r.dropped.push(k === 'eq' ? 'EQ' : k);
  if (c?.kind !== 'effect') r.dropped.push('the sound itself: the RC-505 has effects only');
  return { data: d, report: tidy(r) };
}
