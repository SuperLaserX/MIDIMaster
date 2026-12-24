// Boss GX-700 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another
// GX-700 gets every byte; other units get what they have of it.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { writeParam } from '../../core/model/memmap.js';
import * as P from './boss-gx700-params.js';

const FAMILY = 'boss-gx700';
const K = new Map(P.PARAMS.map((p) => [p.key, p]));
const at = (key) => { const p = K.get(key); return p.get ? (d) => p.get(d) : (d) => (p.nibbles ? d[p.offset] * 16 + d[p.offset + 1] : d[p.offset]); };
const get = (d, key) => at(key)(d);
const text = (d, key) => { const p = K.get(key), v = get(d, key); return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '' : p.format(v); };
const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
const on = (d, key) => get(d, `${key}_0`) === 1;
/** Hz of '1.60kHz', '500Hz'; NaN for FLAT. */
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);

export const nameOf = (d) => Array.from(d.slice(P.NAME, P.NAME + P.CHARS), (c) => P.SYMBOLS[c] ?? (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, name) {
  const back = new Map(Object.entries(P.SYMBOLS).map(([c, s]) => [s, Number(c)])), t = [...String(name ?? '')];
  for (let i = 0; i < P.CHARS; i++) { const c = i < t.length ? back.get(t[i]) ?? t[i].charCodeAt(0) : 32; d[P.NAME + i] = c >= 0x16 && c <= 0x7f ? c : 32; }
  return d;
}

const MODS = ['flanger', 'phaser', 'pitch', 'pitch', 'vibrato', 'ring', 'humanizer'];
export function toCommon(d) {
  const effects = {}, pct = (k) => get(d, k) / 100;
  if (on(d, 'comp')) effects.dynamics = { type: get(d, 'comp_1') ? 'limiter' : 'compressor', level: 1, stages: [{ type: get(d, 'comp_1') ? 'limiter' : 'compressor' }] };
  if (on(d, 'dist')) effects.distortion = { type: text(d, 'dist_1'), drive: pct('dist_2'), level: 1 };
  else if (on(d, 'pre')) effects.distortion = { type: text(d, 'pre_1'), drive: pct('pre_2'), level: 1 };
  if (on(d, 'eq')) effects.eq = { type: 'EQ', bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: get(d, 'eq_1') - 20 }, { name: 'Mid', kind: 'peak', hz: hz(text(d, 'eq_2')), gain: get(d, 'eq_3') - 20, q: parseFloat(text(d, 'eq_4')) }, { name: 'High', kind: 'highshelf', hz: 10000, gain: get(d, 'eq_5') - 20 }] };
  if (on(d, 'mod')) {
    const m = get(d, 'mod_1'), kind = MODS[m], level = 1;
    if (kind === 'pitch') effects.pitch = m === 2 ? { type: 'Pitch shifter', cents: 100 * (get(d, 'mod_23') - 24) + get(d, 'mod_26') - 50, level: get(d, 'mod_39') / 100 } : { type: 'Harmonist', level: get(d, 'mod_39') / 100 };
    else if (kind !== 'ring' && kind !== 'humanizer') effects.modulation = { type: kind[0].toUpperCase() + kind.slice(1), rate: pct('mod_8'), depth: pct('mod_9'), level };
  }
  if (on(d, 'cho') && !effects.modulation) effects.modulation = { type: 'Chorus', rate: pct('cho_2'), depth: pct('cho_3'), level: pct('cho_8') };
  if (on(d, 'trem') && !effects.modulation) effects.modulation = { type: get(d, 'trem_1') < 2 ? 'Tremolo' : 'Auto pan', rate: pct('trem_2'), depth: pct('trem_3'), level: 1 };
  if (on(d, 'wah') && !effects.modulation) effects.modulation = { type: 'Wah', rate: pct('wah_10'), depth: pct('wah_11'), level: pct('wah_12') };
  if (on(d, 'delay')) {
    const beats = [1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 1.5, 2, 3, 4][get(d, 'delay_11')];
    effects.delay = { type: 'Delay', ms: get(d, 'delay_1') ? Math.round((60000 / (get(d, 'delay_3') + 50)) * beats) : get(d, 'delay_5'), feedback: pct('delay_12'), level: pct('delay_19') };
  }
  if (on(d, 'rev')) { const seconds = get(d, 'rev_2') / 10; effects.reverb = { type: text(d, 'rev_1'), seconds, time: seconds / 10, preDelayMs: get(d, 'rev_3'), preDelay: clamp01(get(d, 'rev_3') / 500), level: pct('rev_7') }; }
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'GX-700', type: summary(d), data, match: hashBytes(data) } };
}
/** The effects that are on, in the order of the chain. */
export function summary(d) { return P.chainOf(d).map((n) => P.EFFECTS[n - 1]).filter((e) => P.isOn(d, e)).map((e) => e.name).join(' > ') || 'No effect on'; }

const nearest = (options, want) => { let best = options[0][0], gap = Infinity; for (const [v, t] of options) { const x = Math.abs(Math.log(hz(t) / want)); if (x < gap) { gap = x; best = v; } } return best; };
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
  const put = (key, v, what) => { if (num(v)) { writeParam(d, K.get(key), Math.max(K.get(key).min ?? 0, Math.min(K.get(key).max ?? 1e9, Math.round(v)))); if (what) r.approximated.push(what); } };
  const use = (key, k, what) => { d[K.get(`${key}_0`).offset] = 1; done.add(k); r.mapped.push(what); };
  const pick = (key, i) => writeParam(d, K.get(key), i);
  if (c?.name) setName(d, c.name);
  const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
  if (squeeze) { use('comp', 'dynamics', 'Dynamics as COMP'); pick('comp_1', /limit/i.test(squeeze.type) || squeeze.ratio > 10 ? 1 : 0); }
  if (gate) use('ns', 'dynamics', 'Gate as NS');
  const dist = live(fx.distortion);
  if (dist) { use('dist', 'distortion', 'Distortion as OD/DIST'); const t = String(dist.type ?? ''), names = K.get('dist_1').options, same = names.find(([, n]) => n === t); pick('dist_1', same ? same[0] : /metal/i.test(t) ? 5 : /fuzz/i.test(t) ? 6 : /over|\bod\b|tube|warm/i.test(t) ? 0 : 3); put('dist_2', num(dist.drive) ? 100 * clamp01(dist.drive) : NaN, 'Drive'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use('eq', 'eq', 'EQ as 3BAND EQ');
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mid = bands.find((b) => b !== low && b !== high);
    if (low) put('eq_1', low.gain + 20, 'EQ low'); if (high) put('eq_5', high.gain + 20, 'EQ high');
    if (mid) { put('eq_3', mid.gain + 20, 'EQ mid'); if (num(mid.hz) && mid.hz > 0) pick('eq_2', nearest(P.MID_FREQ, mid.hz)); if (num(mid.q) && mid.q > 0) pick('eq_4', Math.max(0, Math.min(5, Math.round(Math.log2(mid.q)) + 1))); }
    const left = bands.length - [low, mid, high].filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch);
  if (mod) {
    const t = String(mod.type ?? ''), rate = num(mod.rate) ? 100 * clamp01(mod.rate) : NaN, depth = num(mod.depth) ? 100 * clamp01(mod.depth) : NaN;
    const [key, first, to] = /flang/i.test(t) ? ['mod', 0, [8, 9]] : /phas/i.test(t) ? ['mod', 1, [8, 9]] : /vibr/i.test(t) ? ['mod', 4, [8, 9]] : /trem/i.test(t) ? ['trem', 0, [2, 3]] : /pan/i.test(t) ? ['trem', 2, [2, 3]] : /wah/i.test(t) ? ['wah', 2, [10, 11]] : ['cho', 1, [2, 3]];
    use(key, 'modulation', `Modulation as ${{ mod: 'MOD', trem: 'TREM/PAN', wah: 'WAH', cho: 'CHORUS' }[key]}`); done.add('chorus'); pick(`${key}_1`, first); put(`${key}_${to[0]}`, rate, 'Modulation rate'); put(`${key}_${to[1]}`, depth, 'Modulation depth');
    if (key === 'cho') put('cho_8', num(mod.level) ? 100 * clamp01(mod.level) : NaN, 'Modulation level');
  }
  if (pitch) {
    if (on(d, 'mod')) r.dropped.push('Pitch shift: MOD is in use');
    else { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); use('mod', 'pitch', 'Pitch as P.SHIFTER'); pick('mod_1', 2); put('mod_23', semis + 24); put('mod_26', cents - 100 * semis + 50); put('mod_39', num(pitch.level) ? 100 * clamp01(pitch.level) : 50); }
    done.add('pitch');
  }
  const delay = live(fx.delay);
  if (delay) { use('delay', 'delay', 'Delay as DELAY'); const ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN); if (ms > 2000) r.approximated.push(`Delay ${Math.round(ms)} ms -> 2000 ms`); put('delay_5', Math.max(1, ms), 'Delay time'); put('delay_12', 100 * clamp01(delay.feedback ?? 0), 'Feedback'); put('delay_19', num(delay.level) ? 100 * clamp01(delay.level) : NaN, 'Delay level'); }
  const reverb = live(fx.reverb);
  if (reverb) {
    use('rev', 'reverb', 'Reverb as REVERB'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN);
    const same = K.get('rev_1').options.find(([, n]) => n === t); pick('rev_1', same ? same[0] : /plate/i.test(t) ? 4 : /room|ambien|chamber/i.test(t) ? 0 : 2); put('rev_2', Math.max(1, 10 * sec), 'Reverb time'); put('rev_3', reverb.preDelayMs, 'Pre delay'); put('rev_7', num(reverb.level) ? 100 * clamp01(reverb.level) : NaN, 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: d, report: tidy(r) };
}
