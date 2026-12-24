// Boss GT-5 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so another
// GT-5 gets every byte; other units get what they have of it.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import * as P from './boss-gt5-params.js';

const FAMILY = 'boss-gt5';
const K = new Map(P.PARAMS.map((p) => [p.key, p]));
const get = (d, key) => readParam(d, K.get(key)), text = (d, key) => { const p = K.get(key), v = get(d, key); return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '' : p.format(v); };
const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);

export const nameOf = (d, at = P.NAME) => Array.from(d.slice(at, at + P.CHARS), (c) => P.SYMBOLS[c] ?? (c >= 32 && c < 126 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, name, at = P.NAME) {
  const back = new Map(Object.entries(P.SYMBOLS).map(([c, s]) => [s, Number(c)])), t = [...String(name ?? '')];
  for (let i = 0; i < P.CHARS; i++) { const c = i < t.length ? back.get(t[i]) ?? t[i].charCodeAt(0) : 32; d[at + i] = c >= 0x10 && c <= 0x7f ? c : 32; }
  return d;
}
const sub = (d, e) => (e.kind ? text(d, e.kind).replace(/:.*/, '') : '');
/** The effects that are on, in the order of the chain. */
export const summary = (d) => P.chainOf(d).map((n) => P.EFFECTS[n]).filter((e) => e.n < 14 && P.isOn(d, e)).map((e) => ([0, 1, 2, 8].includes(e.n) ? sub(d, e) : e.name)).join(' > ') || 'No effect on';

const EQ = (d, key) => { const base = key === 'eq' ? 0x130 : 0x15b, f = (i) => `${key}_${(base + i).toString(16)}`, dB = (i) => get(d, f(i)) - 20; return [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: dB(0) }, { name: 'Low mid', kind: 'peak', hz: hz(text(d, f(1))), q: parseFloat(text(d, f(2))), gain: dB(3) }, { name: 'High mid', kind: 'peak', hz: hz(text(d, f(4))), q: parseFloat(text(d, f(5))), gain: dB(6) }, { name: 'High', kind: 'highshelf', hz: 10000, gain: dB(7) }]; };
const BEATS = [1 / 4, 1 / 3, 3 / 8, 1 / 2, 2 / 3, 3 / 4, 1, 1.5, 2, 3, 4];
export function toCommon(d) {
  const effects = {}, on = (key) => get(d, `${key}_on`) === 1, pct = (k) => get(d, k) / 100, m = on('mod') ? P.MODS[get(d, 'mod_139')] : null;
  if (on('cs')) { const type = get(d, 'cs_109') ? 'limiter' : 'compressor'; effects.dynamics = { type, level: 1, stages: [{ type }] }; }
  if (on('ns')) effects.dynamics = { type: effects.dynamics?.type ?? 'gate', level: 1, stages: [...(effects.dynamics?.stages ?? []), { type: 'gate' }] };
  if (on('od')) effects.distortion = { type: text(d, 'od_11e'), drive: pct('od_11f'), level: 1 };
  else if (on('pre')) effects.distortion = { type: text(d, 'pre_123'), drive: pct('pre_124'), level: 1 };
  if (on('eq')) effects.eq = { type: 'EQ', bands: EQ(d, 'eq') }; else if (m === 'SEQ') effects.eq = { type: 'EQ', bands: EQ(d, 'mod') };
  const line = (type, rate, depth, level) => { effects.modulation ??= { type, rate: pct(rate), depth: pct(depth), level }; };
  if (m === 'FL') line('Flanger', 'mod_14f', 'mod_150', 1); if (m === 'PH') line('Phaser', 'mod_155', 'mod_156', 1); if (m === 'VB') line('Vibrato', 'mod_174', 'mod_175', 1);
  if (m === 'HR') effects.pitch = get(d, 'mod_13b') === 4 ? { type: 'Harmonist', level: pct('mod_143') } : { type: 'Pitch shifter', cents: 100 * (get(d, 'mod_13c') - 24) + get(d, 'mod_13d') - 50, level: pct('mod_143') };
  if (on('ce')) line('Chorus', 'ce_21a', 'ce_21b', pct('ce_21e'));
  if (on('pn')) line(get(d, 'pn_21f') ? 'Auto pan' : 'Tremolo', 'pn_221', 'pn_222', 1);
  if (on('wah') && get(d, 'wah_112')) line('Wah', 'wah_11a', 'wah_11b', pct('wah_11c'));
  if (on('dd')) effects.delay = { type: 'Delay', ms: get(d, 'dd_20c') ? Math.round(500 * BEATS[get(d, 'dd_210')]) : get(d, 'dd_20e'), feedback: pct('dd_212'), level: clamp01(pct('dd_217')) };
  else if (m === 'SDD') effects.delay = { type: 'Delay', ms: get(d, 'mod_164'), feedback: pct('mod_166'), level: clamp01(pct('mod_167')) };
  if (on('rv')) { const seconds = (get(d, 'rv_225') + 1) / 10; effects.reverb = { type: text(d, 'rv_224'), seconds, time: seconds / 10, preDelayMs: get(d, 'rv_226'), preDelay: clamp01(get(d, 'rv_226') / 500), level: pct('rv_22a') }; }
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: 'GT-5', type: summary(d), data, match: hashBytes(data) } };
}

const nearest = (options, want) => { let best = options[0][0], gap = Infinity; for (const [v, t] of options) { const x = Math.abs(Math.log(hz(t) / want)); if (x < gap) { gap = x; best = v; } } return best; };
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set();
  const put = (key, v, what) => { if (num(v)) { writeParam(d, K.get(key), Math.round(v)); if (what) r.approximated.push(what); } }, pick = (key, i) => writeParam(d, K.get(key), i);
  const use = (key, k, what) => { pick(`${key}_on`, 1); done.add(k); r.mapped.push(what); };
  if (c?.name) setName(d, c.name);
  const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
  if (squeeze) { use('cs', 'dynamics', 'Dynamics as CS'); pick('cs_109', /limit/i.test(squeeze.type) || squeeze.ratio > 10 ? 1 : 0); }
  if (gate) use('ns', 'dynamics', 'Gate as NS');
  const dist = live(fx.distortion);
  if (dist) { use('od', 'distortion', 'Distortion as OD'); const t = String(dist.type ?? ''), same = K.get('od_11e').options.find(([, n]) => n === t); pick('od_11e', same ? same[0] : /metal/i.test(t) ? 8 : /fuzz/i.test(t) ? 10 : /over|\bod\b|tube|warm/i.test(t) ? 1 : 5); put('od_11f', num(dist.drive) ? 100 * clamp01(dist.drive) : NaN, 'Drive'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use('eq', 'eq', 'EQ as EQ');
    const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
    if (low) put('eq_130', low.gain + 20, 'EQ low'); if (high) put('eq_137', high.gain + 20, 'EQ high');
    if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
    two.forEach((b, i) => { if (!b) return; const f = 0x131 + 3 * i; put(`eq_${(f + 2).toString(16)}`, b.gain + 20, 'EQ mid'); if (num(b.hz) && b.hz > 0) pick(`eq_${f.toString(16)}`, nearest(P.FREQ, b.hz)); if (num(b.q) && b.q > 0) pick(`eq_${(f + 1).toString(16)}`, Math.max(0, Math.min(5, Math.round(Math.log2(b.q)) + 1))); });
    const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
  }
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch);
  if (mod) {
    const t = String(mod.type ?? ''), rate = num(mod.rate) ? 100 * clamp01(mod.rate) : NaN, depth = num(mod.depth) ? 100 * clamp01(mod.depth) : NaN;
    const [key, kind, value, a, b, what] = /flang/i.test(t) ? ['mod', 'mod_139', 1, 'mod_14f', 'mod_150', 'MOD (FL)'] : /phas/i.test(t) ? ['mod', 'mod_139', 2, 'mod_155', 'mod_156', 'MOD (PH)'] : /vibr/i.test(t) ? ['mod', 'mod_139', 7, 'mod_174', 'mod_175', 'MOD (VB)'] : /trem/i.test(t) ? ['pn', 'pn_21f', 0, 'pn_221', 'pn_222', 'PN'] : /pan/i.test(t) ? ['pn', 'pn_21f', 1, 'pn_221', 'pn_222', 'PN'] : /wah/i.test(t) ? ['wah', 'wah_112', 1, 'wah_11a', 'wah_11b', 'WAH'] : ['ce', 'ce_219', 1, 'ce_21a', 'ce_21b', 'CE'];
    use(key, 'modulation', `Modulation as ${what}`); done.add('chorus'); pick(kind, value); if (value === 7) pick('mod_176', 1); put(a, rate, 'Modulation rate'); put(b, depth, 'Modulation depth');
    if (key === 'ce') put('ce_21e', num(mod.level) ? 100 * clamp01(mod.level) : NaN, 'Modulation level');
  }
  if (pitch) {
    if (get(d, 'mod_on')) r.dropped.push('Pitch shift: MOD is in use');
    else { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); use('mod', 'pitch', 'Pitch as MOD (HR)'); pick('mod_139', 0); pick('mod_13b', 1); put('mod_13c', semis + 24); put('mod_13d', cents - 100 * semis + 50); put('mod_143', num(pitch.level) ? 100 * clamp01(pitch.level) : 50); }
    done.add('pitch');
  }
  const delay = live(fx.delay);
  if (delay) { use('dd', 'delay', 'Delay as DD'); const ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN); if (ms > 1800) r.approximated.push(`Delay ${Math.round(ms)} ms -> 1800 ms`); put('dd_20e', ms, 'Delay time'); put('dd_212', 100 * clamp01(delay.feedback ?? 0), 'Feedback'); put('dd_217', num(delay.level) ? 100 * clamp01(delay.level) : NaN, 'Delay level'); }
  const reverb = live(fx.reverb);
  if (reverb) {
    use('rv', 'reverb', 'Reverb as RV'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN), same = K.get('rv_224').options.find(([, n]) => n === t);
    pick('rv_224', same ? same[0] : /plate/i.test(t) ? 4 : /room|ambien|chamber/i.test(t) ? 0 : 2); put('rv_225', 10 * sec - 1, 'Reverb time'); put('rv_226', reverb.preDelayMs, 'Pre delay'); put('rv_22a', num(reverb.level) ? 100 * clamp01(reverb.level) : NaN, 'Reverb level');
  }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: d, report: tidy(r) };
}
