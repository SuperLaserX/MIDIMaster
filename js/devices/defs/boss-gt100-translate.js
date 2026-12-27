// Patches of the Boss GT-100 family <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so
// another unit of the same model gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { byteName } from '../generic/namefield.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { writeParam } from '../../core/model/memmap.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), pc = (v) => (num(v) ? 100 * clamp01(v) : NaN);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);
const NAME = byteName({ at: 0, length: 16 });
export const nameOf = (d) => NAME.get(Uint8Array.from(d));
/** The unit has the characters 32 to 125. */
export const setName = (d, t) => NAME.set(d, [...String(t ?? '')].map((c) => (c >= ' ' && c <= '}' ? c : ' ')).join(''));
const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
// the types of FX1 and FX2 that change the sound in time: [type, common name, keys of rate, depth and level]
const MODS = [['FLANGER', 'Flanger', 'rate', 'depth', 'effect_level'], ['PHASER', 'Phaser', 'rate', 'depth', 'effect_level'], ['VIBRATO', 'Vibrato', 'rate', 'depth'], ['2X2 CHORUS', 'Chorus', 'low_rate', 'low_depth', 'low_level'], ['TREMOLO', 'Tremolo', 'rate', 'depth'], ['PAN', 'Auto pan', 'rate', 'depth'], ['UNI-V', 'Uni-V', 'rate', 'depth'], ['ROTARY 1', 'Rotary', 'rate_fast', 'depth'], ['ROTARY 2', 'Rotary', 'rate_fast', 'depth'], ['ROTARY', 'Rotary', 'rate_fast', 'depth'], ['2X2CHORUS', 'Chorus', 'low_rate', 'low_depth', 'low_level'], ['CHORUS', 'Chorus', 'rate', 'depth', 'effect_level'], ['AUTO WAH', 'Wah', 'rate', 'depth', 'effect_level']];

/** maxDelay: the longest time of the delay in ms. */
export function gt100Translator(P, D, { family, model, maxDelay = 2000 }) {
  const K = P.byKey, get = (d, key) => (K.has(key) ? P.read(d, key) : 0), text = (d, key) => (K.has(key) ? P.textOf(K.get(key), get(d, key)) : '');
  const slot = (f) => P.FX.find((x) => x.key === f), kindNo = (f, name) => slot(f).kinds.indexOf(name), all = P.FX.map((x) => x.key);
  /** The FX (fx1, fx2 ...) that is on with this type. */
  const fxWith = (d, name) => all.find((f) => get(d, `${f}_on`) && slot(f).kinds[get(d, `${f}_type`)] === name);
  /** The key of a setting of an FX; of several names the first that the unit has. */
  const inFx = (f, name, ...k) => k.map((x) => `${f}_${slug(name)}_${x}`).find((x) => K.has(x)) ?? `${f}_${slug(name)}_${k[0]}`;
  const ON = [['COMP', 'comp'], ['OD/DS', 'od'], ['BOOSTER', 'od'], ['PREAMP A', 'pre_a'], ['PREAMP B', 'pre_b'], ['EQ', 'eq'], ...P.FX.map((x) => [x.label ?? x.key.toUpperCase(), x.key]), ['DELAY', 'dly'], ['CHORUS', 'cho'], ['REVERB', 'rev'], ['PEDAL FX', 'pfx']];
  /** The effects that are on, in the order of the chain. */
  const summary = (d) => P.chainShown(d).map((e) => ON.find(([l]) => l === D.CHAIN[e])).filter((x) => x && get(d, `${x[1]}_on`)).map(([l, k]) => (all.includes(k) ? slot(k).kinds[get(d, `${k}_type`)] : l)).join(' > ') || 'No effect on';
  const SQUEEZE = ['ADV. COMP', 'COMPRESSOR'], DRIVES = ['SUB OD/DS', 'OD/DS', 'BASS OD/DS'];
  const eqOf = (d, k) => { const mid = (name, m) => ({ name, kind: 'peak', hz: hz(text(d, `${k}_${m}_freq`)), q: parseFloat(text(d, `${k}_${m}_q`)), gain: get(d, `${k}_${m}_gain`) - 20 }); return [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: get(d, `${k}_low_gain`) - 20 }, mid('Low mid', 'low_mid'), mid('High mid', 'high_mid'), { name: 'High', kind: 'highshelf', hz: 10000, gain: get(d, `${k}_high_gain`) - 20 }]; };
  /** A time in ms; a note length is worked out from the patch's tempo. */
  function ms(d, key) {
    const t = text(d, key), m = /^BPM (\d+)\/(\d+)([.T]?)$/.exec(t); if (!m) return parseFloat(t);
    return Math.round((60000 / get(d, 'mst_bpm')) * 4 * (m[1] / m[2]) * (m[3] === '.' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1));
  }

  function toCommon(d) {
    const effects = {}, pct = (k) => clamp01(get(d, k) / 100), on = (k) => !!get(d, `${k}_on`), stages = [];
    if (fxWith(d, 'LIMITER')) stages.push({ type: 'limiter' }); else if (on('comp') || SQUEEZE.some((n) => fxWith(d, n))) stages.push({ type: 'compressor' });
    if (on('ns1') || on('ns2')) stages.push({ type: 'gate' });
    if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    const drive = DRIVES.find((n) => fxWith(d, n)), sub = drive && fxWith(d, drive), amp = ['pre_a', 'pre_b'][get(d, 'div_mode') ? 0 : get(d, 'div_ch_select')];
    if (on('od')) effects.distortion = { type: text(d, 'od_type'), drive: clamp01(get(d, 'od_drive') / 120), level: 1 };
    else if (sub) effects.distortion = { type: text(d, inFx(sub, drive, 'type')), drive: clamp01(get(d, inFx(sub, drive, 'drive')) / 120), level: 1 };
    else if (on(amp) || (!K.has('pre_a_on') && K.has('pre_a_type') && !/CLEAN|FULL RANGE/.test(text(d, 'pre_a_type')))) effects.distortion = { type: text(d, `${amp}_type`), drive: clamp01(get(d, `${amp}_gain`) / 120), level: 1 };
    const peq = fxWith(d, 'PARAMETRIC EQ'); if (on('eq') && !get(d, 'eq_type')) effects.eq = { type: 'EQ', bands: eqOf(d, 'eq') }; else if (peq) effects.eq = { type: 'EQ', bands: eqOf(d, `${peq}_parametric_eq`) };
    if (on('cho')) effects.modulation = { type: 'Chorus', rate: pct('cho_rate'), depth: pct('cho_depth'), level: pct('cho_effect_level') };
    else for (const [name, type, rate, depth, level] of MODS) { const f = fxWith(d, name); if (f && !effects.modulation) effects.modulation = { type, rate: pct(inFx(f, name, rate)), depth: pct(inFx(f, name, depth)), level: level ? pct(inFx(f, name, level)) : 1 }; }
    const ps = fxWith(d, 'PITCH SHIFTER'), hr = fxWith(d, 'HARMONIST');
    if (ps) effects.pitch = { type: 'Pitch shifter', cents: 100 * (get(d, inFx(ps, 'PITCH SHIFTER', 'ps1_pitch', 'pitch')) - 24) + get(d, inFx(ps, 'PITCH SHIFTER', 'ps1_fine', 'fine')) - 50, level: pct(inFx(ps, 'PITCH SHIFTER', 'ps1_level', 'effect_level')) }; else if (hr) effects.pitch = { type: 'Harmonist', level: pct(inFx(hr, 'HARMONIST', 'hr1_level', 'effect_level')) };
    const sdd = fxWith(d, 'SUB DELAY'), two = K.has('dly_d1_time') && /^DUAL/.test(text(d, 'dly_type'));
    if (on('dly')) effects.delay = two ? { type: 'Delay', ms: ms(d, 'dly_d1_time'), feedback: pct('dly_d1_feedback'), level: pct('dly_d1_level') } : { type: 'Delay', ms: ms(d, 'dly_delay_time'), feedback: pct('dly_feedback'), level: pct('dly_effect_level') };
    else if (sdd) effects.delay = { type: 'Delay', ms: ms(d, inFx(sdd, 'SUB DELAY', 'delay_time')), feedback: pct(inFx(sdd, 'SUB DELAY', 'feedback')), level: pct(inFx(sdd, 'SUB DELAY', 'effect_level')) };
    if (on('rev')) { const seconds = (get(d, 'rev_reverb_time') + 1) / 10, pre = get(d, 'rev_pre_delay'); effects.reverb = { type: text(d, 'rev_type'), seconds, time: seconds / 10, preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct('rev_effect_level') }; }
    const data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family, model, type: summary(d), data, match: hashBytes(data) } };
  }

  const nearest = (options, want) => options.reduce((b, [v, t]) => { const x = Math.abs(Math.log(hz(t) / want)); return x < b[1] ? [v, x] : b; }, [options[0][0], Infinity])[0];
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === family && Array.isArray(x.data) && x.data.length === P.SIZE) { r.mapped.push('Patch (exact)'); const d = P.fit(x.data); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), free = [...all];
    const put = (key, v, what) => { if (!num(v)) return; const p = K.get(key); if (!p) return; writeParam(d, p, Math.max(p.min, Math.min(p.max, Math.round(v)))); if (what) r.approximated.push(what); };
    const use = (key, k, what) => { put(`${key}_on`, 1); done.add(k); r.mapped.push(what); };
    /** An FX for the first of some types that the unit has and that is free: the key of a setting by name(s), null when there is none. */
    const useFx = (names, k, what) => {
      done.add(k);
      for (const name of [].concat(names)) { const f = free.find((x) => kindNo(x, name) >= 0); if (!f) continue; free.splice(free.indexOf(f), 1); put(`${f}_on`, 1); put(`${f}_type`, kindNo(f, name)); r.mapped.push(`${what} as ${name}`); return Object.assign((...n) => inFx(f, name, ...n), { kind: name }); }
      r.dropped.push(`${what}: ${free.length === all.length ? 'the unit has no such effect' : 'no free FX for it'}`); return null;
    };
    put('pre_a_on', 0); put('pre_b_on', 0); put('ns1_on', 0); put('ns2_on', 0); // clean, without an amp, unless the sound has one
    if (c?.name) setName(d, c.name);
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
    if (squeeze) { if (/limit/i.test(squeeze.type) || squeeze.ratio > 10) useFx('LIMITER', 'dynamics', 'Dynamics'); else if (K.has('comp_on')) use('comp', 'dynamics', 'Dynamics as COMP'); else useFx(SQUEEZE, 'dynamics', 'Dynamics'); }
    if (gate) use('ns1', 'dynamics', 'Gate as NS1');
    const dist = live(fx.distortion);
    if (dist) {
      const t = String(dist.type ?? ''), ampNo = K.get('pre_a_type')?.options.find(([, n]) => n === t)?.[0], drive = num(dist.drive) ? 120 * clamp01(dist.drive) : NaN;
      const k = K.has('od_on') ? (n) => `od_${n}` : useFx('OD/DS', 'distortion', 'Distortion'), o = k ? K.get(k('type')).options : [], like = (re) => o.find(([, n]) => re.test(n))?.[0], named = like({ test: (n) => n === t });
      if (ampNo != null && named == null) { done.add('distortion'); r.mapped.push('Distortion as PREAMP A'); put('pre_a_on', 1); put('pre_a_type', ampNo); put('pre_a_gain', drive, 'Drive'); }
      else if (k) { if (K.has('od_on')) use('od', 'distortion', 'Distortion as OD/DS'); put(k('type'), named ?? (/metal/i.test(t) ? like(/METAL/) : /fuzz/i.test(t) ? like(/FUZZ/) : /over|\bod\b|tube|warm/i.test(t) ? like(/WARM OD/) ?? like(/NATURAL OD/) : like(/^DIST/))); put(k('drive'), drive, 'Drive'); }
    }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
    if (bands.length) {
      const own = K.has('eq_on') ? (n) => `eq_${n}` : useFx('PARAMETRIC EQ', 'eq', 'EQ') ?? (() => ''); if (K.has('eq_on')) use('eq', 'eq', 'EQ'); const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
      if (low) put(own('low_gain'), low.gain + 20, 'EQ low'); if (high) put(own('high_gain'), high.gain + 20, 'EQ high'); if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
      two.forEach((b, i) => { if (!b) return; const k = own(i ? 'high_mid_gain' : 'low_mid_gain').replace(/_gain$/, ''); if (!k) return; put(`${k}_gain`, b.gain + 20, 'EQ mid'); if (b.hz > 0) put(`${k}_freq`, nearest(K.get(`${k}_freq`).options, b.hz)); if (b.q > 0) put(`${k}_q`, Math.max(0, Math.min(5, Math.round(Math.log2(b.q)) + 1))); });
      const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null);
    if (mod) {
      done.add('chorus'); const t = String(mod.type ?? ''), name = /uni-?v/i.test(t) ? 'UNI-V' : /flang/i.test(t) ? 'FLANGER' : /phas/i.test(t) ? 'PHASER' : /vibr/i.test(t) ? 'VIBRATO' : /rotar|leslie/i.test(t) ? ['ROTARY 1', 'ROTARY 2', 'ROTARY'] : /pan/i.test(t) ? 'PAN' : /trem/i.test(t) ? 'TREMOLO' : /wah/i.test(t) ? 'AUTO WAH' : null;
      if (!name && K.has('cho_on')) { use('cho', 'modulation', 'Modulation as CHORUS'); put('cho_rate', pc(mod.rate), 'Modulation rate'); put('cho_depth', pc(mod.depth), 'Modulation depth'); put('cho_effect_level', pc(mod.level), 'Modulation level'); }
      else { const k = useFx(name ?? ['CHORUS', '2X2 CHORUS'], 'modulation', 'Modulation'), row = k && MODS.find(([n]) => n === k.kind); if (k) { put(k(row[2]), pc(mod.rate), 'Modulation rate'); put(k(row[3]), pc(mod.depth), 'Modulation depth'); if (row[4]) put(k(row[4]), pc(mod.level), 'Modulation level'); } }
    }
    const pitch = live(fx.pitch), shift = pitch && useFx('PITCH SHIFTER', 'pitch', 'Pitch');
    if (shift) { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); put(shift('ps1_pitch', 'pitch'), semis + 24); put(shift('ps1_fine', 'fine'), cents - 100 * semis + 50); put(shift('ps1_level', 'effect_level'), num(pitch.level) ? pc(pitch.level) : 50); }
    const delay = live(fx.delay);
    if (delay) { use('dly', 'delay', 'Delay'); const t = Math.round(delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN)); if (t > maxDelay) r.approximated.push(`Delay ${t} ms -> ${maxDelay} ms`); if (num(t)) put('dly_delay_time', Math.min(maxDelay, Math.max(1, t)), 'Delay time'); put('dly_feedback', pc(delay.feedback ?? 0), 'Feedback'); put('dly_effect_level', pc(delay.level), 'Delay level'); }
    const reverb = live(fx.reverb);
    if (reverb) {
      use('rev', 'reverb', 'Reverb'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN), o = K.get('rev_type').options, like = (re) => o.find(([, n]) => re.test(n))?.[0];
      put('rev_type', o.find(([, n]) => n === t)?.[0] ?? (/plate/i.test(t) ? like(/PLATE/) : /spring/i.test(t) ? like(/SPRING/) : /room|chamber/i.test(t) ? like(/ROOM/) : /ambien/i.test(t) ? like(/AMBIENCE/) : like(/HALL1/))); put('rev_reverb_time', 10 * sec - 1, 'Reverb time'); put('rev_pre_delay', reverb.preDelayMs, 'Pre delay'); put('rev_effect_level', pc(reverb.level), 'Reverb level');
    }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, nameOf, setName, summary };
}
