// VG-88 patches <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`: another VG-88 gets every
// byte, other units what they have of the effects.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as M from './roland-vg88-model.js';

const FAMILY = 'roland-vg88', ON = { comp: 100, wah: 101, eq: 102, mod: 103, delay: 104, chorus: 105, reverb: 106, ns: 107, amp: 84, guitar: 82 };
const by = new Map(M.PARAMS.map((p) => [p.key, { ...p, dynamic: undefined }])), get = (d, k) => readParam(d, by.get(k));
const text = (d, k) => { const p = by.get(k); return p.options.find(([v]) => v === get(d, k))?.[1] ?? ''; };
const num = (v) => typeof v === 'number' && Number.isFinite(v), clamp01 = (v) => Math.max(0, Math.min(1, v)), hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);
const EQ = { low: 130, high: 131, mids: [[133, 134, 129], [135, 136, 132]] }, eqKey = (o) => `fx_${o}`;
export const summary = (d) => [d[82] ? M.GUITARS[d[M.GT]] : '', d[84] ? M.AMPS[d[M.AMP]] : ''].filter(Boolean).join(' > ') || 'No COSM guitar or amp';

const RATE = (d, o) => clamp01(d[o] / 100);
export function toCommon(d) {
  const fx = {}, on = (k) => d[ON[k]] === 1;
  if (on('comp')) { const type = d[M.COMP] ? 'limiter' : 'compressor'; fx.dynamics = { type, level: 1, stages: [{ type }] }; }
  if (on('ns')) fx.dynamics = { type: fx.dynamics?.type ?? 'gate', level: 1, stages: [...(fx.dynamics?.stages ?? []), { type: 'gate' }] };
  if (on('amp')) fx.distortion = { type: M.AMPS[d[M.AMP]], drive: d[88] / 100, level: 1 };
  if (on('eq')) fx.eq = { type: 'EQ', bands: [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: d[EQ.low] - 20 }, ...EQ.mids.map(([f, q, g], i) => ({ name: i ? 'High mid' : 'Low mid', kind: 'peak', hz: hz(text(d, eqKey(f))), q: parseFloat(text(d, eqKey(q))), gain: d[g] - 20 })), { name: 'High', kind: 'highshelf', hz: 10000, gain: d[EQ.high] - 20 }] };
  const m = on('mod') ? d[M.MOD] : -1, line = (type, rate, depth, level) => { fx.modulation ??= { type, rate: RATE(d, rate), depth: d[depth] / 100, level }; };
  if (m === 2) line('Flanger', 144, 145, d[148] / 100); if (m === 3) line('Phaser', 144, 145, d[148] / 100); if (m === 5) line('Chorus', 145, 146, d[148] / 100); if (m === 6) line('Tremolo', 145, 146, 1); if (m === 7) line('Auto pan', 145, 146, 1); if (m === 9) line('Vibrato', 145, 146, 1); if (m === 11) line('Uni-V', 144, 145, d[146] / 100);
  if (m === 0) fx.pitch = { type: 'Harmonist', level: d[147] / 100 }; if (m === 1) fx.pitch = { type: 'Pitch shifter', cents: 100 * (d[150] - 24) + d[151] - 50, level: d[154] / 100 };
  if (on('chorus')) line('Chorus', 189, 190, d[193] / 100);
  if (on('wah') && d[M.WAH]) line('Wah', 125, 126, d[127] / 100);
  if (on('delay')) { const t = get(d, 'delay_180'); fx.delay = { type: 'Delay', ms: t <= 1800 ? t : Math.round(60000 / Math.min(250, Math.max(40, get(d, 'bpm'))) * M.BEATS[t - 1801]), feedback: d[183] / 100, level: clamp01(d[185] / 120) }; }
  if (on('reverb')) fx.reverb = { type: text(d, 'delay_196'), seconds: d[197] / 10, time: d[197] / 100, preDelayMs: d[200], preDelay: d[200] / 500, level: d[201] / 100 };
  const data = Array.from(d);
  return { model: COMMON_MODEL, kind: 'effect', name: M.nameOf(d), effects: fx, extra: { family: FAMILY, model: 'VG-88', type: summary(d), data, match: hashBytes(data) } };
}

const nearest = (key, want) => { let best = 0, gap = Infinity; for (const [v, t] of by.get(key).options) { const x = Math.abs(Math.log(hz(t) / want)); if (x < gap) { gap = x; best = v; } } return best; };
const AMP_FOR = [[/fuzz/i, 11], [/metal|rect/i, 12], [/over|tube|warm|\bod\b/i, 15], [/clean/i, 1], [/dist|lead/i, 7]];
export function fromCommon(c) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === M.SIZE) { r.mapped.push('Patch (exact)'); const d = Uint8Array.from(x.data); if (c.name && c.name !== M.nameOf(d)) M.setName(d, c.name); return { data: d, report: tidy(r) }; }
  const d = M.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(); d[ON.guitar] = 0;
  const pick = (k, v) => writeParam(d, by.get(k), v), put = (k, v, what) => { if (num(v)) { pick(k, Math.round(v)); if (what) r.approximated.push(what); } };
  const use = (on, k, what) => { d[ON[on]] = 1; done.add(k); r.mapped.push(what); };
  if (c?.name) M.setName(d, c.name);
  const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.some((s) => /gate|suppress/i.test(s?.type ?? ''));
  if (squeeze) { use('comp', 'dynamics', 'Dynamics as compressor'); pick('fx_108', /limit/i.test(squeeze.type) ? 1 : 0); } if (gate) use('ns', 'dynamics', 'Gate as noise suppressor');
  const dist = live(fx.distortion);
  if (dist) { use('amp', 'distortion', 'Distortion as COSM amp'); const t = String(dist.type ?? ''), same = M.AMPS.indexOf(t); pick('amp_85', same >= 0 ? same : AMP_FOR.find(([re]) => re.test(t))?.[1] ?? 7); put('amp_88', num(dist.drive) ? 100 * clamp01(dist.drive) : NaN, 'Drive as volume'); }
  const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
  if (bands.length) {
    use('eq', 'eq', 'EQ'); const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
    if (low) put(eqKey(EQ.low), low.gain + 20, 'EQ low'); if (high) put(eqKey(EQ.high), high.gain + 20, 'EQ high'); if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
    two.forEach((b, i) => { if (!b) return; const [f, q, g] = EQ.mids[i].map(eqKey); put(g, b.gain + 20, 'EQ mid'); if (num(b.hz) && b.hz > 0) pick(f, nearest(f, b.hz)); if (num(b.q) && b.q > 0) pick(q, Math.max(0, Math.min(5, Math.round(Math.log2(b.q)) + 1))); });
    if (mids.length > 2) r.dropped.push(`${mids.length - 2} EQ band${mids.length > 3 ? 's' : ''}`);
  }
  const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch);
  if (mod) {
    const t = String(mod.type ?? ''), type = /flang/i.test(t) ? 2 : /phas/i.test(t) ? 3 : /trem/i.test(t) ? 6 : /pan/i.test(t) ? 7 : /vibr/i.test(t) ? 9 : /uni|rotary/i.test(t) ? 11 : null, a = num(mod.rate) ? 100 * clamp01(mod.rate) : NaN, b = num(mod.depth) ? 100 * clamp01(mod.depth) : NaN, l = num(mod.level) ? 100 * clamp01(mod.level) : NaN; done.add('chorus');
    if (type === null) { use('chorus', 'modulation', 'Modulation as chorus'); put('delay_189', a, 'Modulation rate'); put('delay_190', b, 'Modulation depth'); put('delay_193', l, 'Modulation level'); }
    else { use('mod', 'modulation', `Modulation as ${M.MODS[type]}`); pick('mod_140', type); const o = [2, 3, 11].includes(type) ? 144 : 145; put(`mod${type}_${o}`, a, 'Modulation rate'); put(`mod${type}_${o + 1}`, b, 'Modulation depth'); if (type === 9) pick('mod9_144', 1); }
  }
  if (pitch) {
    if (d[ON.mod]) r.dropped.push('Pitch shift: the modulation effect is in use');
    else { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), s = Math.round(cents / 100); use('mod', 'pitch', 'Pitch as pitch shifter'); pick('mod_140', 1); pick('mod1_148', 1); put('mod1_150', s + 24); put('mod1_151', cents - 100 * s + 50); put('mod1_154', num(pitch.level) ? 100 * clamp01(pitch.level) : 50); }
    done.add('pitch');
  }
  const delay = live(fx.delay);
  if (delay) { use('delay', 'delay', 'Delay'); const ms = delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN); if (ms > 1800) r.approximated.push(`Delay ${Math.round(ms)} ms -> 1800 ms`); put('delay_180', Math.min(1800, ms), 'Delay time'); put('delay_183', 100 * clamp01(delay.feedback ?? 0), 'Feedback'); put('delay_185', num(delay.level) ? 120 * clamp01(delay.level) : NaN, 'Delay level'); }
  const rev = live(fx.reverb);
  if (rev) { use('reverb', 'reverb', 'Reverb'); const t = String(rev.type ?? ''), same = by.get('delay_196').options.find(([, n]) => n === t); pick('delay_196', same ? same[0] : /plate/i.test(t) ? 4 : /room|ambien|chamber/i.test(t) ? 0 : 2); put('delay_197', 10 * (rev.seconds ?? (num(rev.time) && rev.time <= 1 ? 10 * rev.time : NaN)), 'Reverb time'); put('delay_200', rev.preDelayMs, 'Pre delay'); put('delay_201', num(rev.level) ? 100 * clamp01(rev.level) : NaN, 'Reverb level'); }
  for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
  if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
  return { data: d, report: tidy(r) };
}
