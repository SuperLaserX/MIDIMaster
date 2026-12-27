// Patches of the Boss GT-1000 and GT-1000CORE <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in
// `extra`, so another unit of the same model gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { byteName } from '../generic/namefield.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { FX_TYPES } from './boss-gt1000-params.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), pc = (v) => (num(v) ? 100 * clamp01(v) : NaN);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1), RATE_TOP = 100, NAME = byteName({ at: 0, length: 16 });
export const nameOf = (d) => NAME.get(Uint8Array.from(d));
export const setName = (d, t) => NAME.set(d, t);
// FX types that move the sound in time: [type, name in the shared model, labels of rate, depth and level]
const MODS = [['CHORUS', 'Chorus', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['FLANGER', 'Flanger', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['PHASER', 'Phaser', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['CLASSIC-VIBE', 'Uni-V', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['VIBRATO', 'Vibrato', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['TREMOLO', 'Tremolo', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['PAN', 'Auto pan', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['ROTARY', 'Rotary', 'FAST RATE', null, 'EFFECT LEVEL'], ['AUTO WAH', 'Wah', 'RATE', 'DEPTH', 'EFFECT LEVEL']];
const EQ_BANDS = [['Low', 'lowshelf', 'LOW'], ['Low mid', 'peak', 'LOW-MID'], ['High mid', 'peak', 'HIGH-MID'], ['High', 'highshelf', 'HIGH']], EQ_ZERO = 32, EQ_RANGE = 20;

export function gt1000Translator(P, model) {
  // settings by the start of their key and their label: 'dly1:TIME'
  const K = new Map(); for (const p of P.PATCH_PARAMS) { const id = `${p.key.replace(/_\d+$/, '')}:${p.label}`; if (!K.has(id)) K.set(id, p); }
  const get = (d, id) => readParam(d, K.get(id)), text = (d, id) => P.textOf(K.get(id), get(d, id)), pct = (d, id) => clamp01(get(d, id) / RATE_TOP);
  const typeNo = (name) => FX_TYPES.findIndex(([n]) => n === name), kindKey = (f, name) => `${f}_${FX_TYPES[typeNo(name)][1].toLowerCase()}`;
  const FX = P.FXS.map((n) => `fx${n}`), fxName = (d, f) => FX_TYPES[get(d, `${f}:TYPE`)]?.[0], fxWith = (d, name) => FX.find((f) => get(d, `${f}:ON/OFF`) && fxName(d, f) === name);
  /** Chain element -> key of its settings; elements without a switch are left out. */
  const ELEMENT = new Map([['COMPRESSOR', 'comp'], ['DISTORTION 1', 'dist1'], ['DISTORTION 2', 'dist2'], ['AIRD PREAMP 1', 'amp1'], ['AIRD PREAMP 2', 'amp2'], ['NOISE SUPPRESSOR 1', 'ns1'], ['NOISE SUPPRESSOR 2', 'ns2'], ...[1, 2, 3, 4].flatMap((n) => [[`FX ${n}`, `fx${n}`], [`EQUALIZER ${n}`, `eq${n}`], [`DELAY ${n}`, `dly${n}`]]), ['MASTER DELAY', 'mdly'], ['CHORUS', 'cho'], ['REVERB', 'rev'], ['PEDAL FX', 'pfx']]);
  const isOn = (d, k) => K.has(`${k}:ON/OFF`) && !!get(d, `${k}:ON/OFF`), first = (d, ...l) => l.find((k) => isOn(d, k));
  const summary = (d) => P.chainShown(d).map((e) => P.nameOfElement(e)).filter((n) => ELEMENT.has(n) && isOn(d, ELEMENT.get(n))).map((n) => (/^FX/.test(n) ? fxName(d, ELEMENT.get(n)) : n)).join(' > ') || 'No effect on';
  /** A time in ms; a note length is worked out from the patch's tempo. */
  function ms(d, id) {
    const t = text(d, id), m = /^BPM (\d+)\/(\d+)\s*([.T]?)/.exec(t); if (!m) return parseFloat(t);
    return Math.round((60000 / (get(d, 'efct:BPM') / 10)) * 4 * (m[1] / m[2]) * (m[3] === '.' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1));
  }
  const rateOf = (d, id) => clamp01(get(d, id) / RATE_TOP);

  function toCommon(d) {
    const effects = {}, stages = [];
    if (isOn(d, 'comp') || fxWith(d, 'COMPRESSOR')) stages.push({ type: 'compressor' });
    if (first(d, 'ns1', 'ns2')) stages.push({ type: 'gate' });
    if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    const dist = first(d, 'dist1', 'dist2'), fxDist = fxWith(d, 'DISTORTION'), amp = first(d, 'amp1', 'amp2'), k = dist ?? (fxDist && kindKey(fxDist, 'DISTORTION')) ?? null;
    if (k) effects.distortion = { type: text(d, `${k}:TYPE`), drive: clamp01(get(d, `${k}:DRIVE`) / 120), level: 1 };
    else if (amp && !/^(TRANSPARENT|JC-120)$/.test(text(d, `${amp}:TYPE`))) effects.distortion = { type: text(d, `${amp}:TYPE`), drive: clamp01(get(d, `${amp}:GAIN`) / 120), level: 1 };
    const eq = ['eq1', 'eq2', 'eq3', 'eq4'].find((e) => isOn(d, e) && !get(d, `${e}:TYPE`));
    if (eq) effects.eq = { type: 'EQ', bands: EQ_BANDS.map(([name, kind, l]) => ({ name, kind, ...(kind === 'peak' ? { hz: hz(text(d, `${eq}:${l} FREQ`)), q: parseFloat(text(d, `${eq}:${l} Q`)) } : { hz: name === 'Low' ? 100 : 10000 }), gain: get(d, `${eq}:${l} GAIN`) - EQ_ZERO })) };
    const move = (key, type, [r, dep, lev]) => ({ type, rate: rateOf(d, `${key}:${r}`), depth: dep ? pct(d, `${key}:${dep}`) : 1, level: pct(d, `${key}:${lev}`) }), pair = (key) => (text(d, `${key}:TYPE`) === 'DUAL' ? ['RATE 1', 'DEPTH 1', 'EFFECT LEVEL 1'] : ['RATE', 'DEPTH', 'EFFECT LEVEL']);
    if (isOn(d, 'cho')) effects.modulation = move('cho', 'Chorus', pair('cho'));
    else for (const [name, type, ...ids] of MODS) { const f = fxWith(d, name); if (f && !effects.modulation) { const key = kindKey(f, name); effects.modulation = move(key, type, name === 'CHORUS' ? pair(key) : ids); } }
    const ps = fxWith(d, 'PITCH SHIFTER'), hr = fxWith(d, 'HARMONIST');
    if (ps) { const x = kindKey(ps, 'PITCH SHIFTER'); effects.pitch = { type: 'Pitch shifter', cents: 100 * (get(d, `${x}:PS1:PITCH`) - 32) + get(d, `${x}:PS1:FINE`) - 64, level: pct(d, `${x}:PS1:LEVEL`) }; } else if (hr) effects.pitch = { type: 'Harmonist', level: pct(d, `${kindKey(hr, 'HARMONIST')}:HR1:LEVEL`) };
    const dly = first(d, 'mdly', 'dly1', 'dly2', 'dly3', 'dly4');
    if (dly) { const t = dly === 'mdly' ? text(d, 'mdly:TYPE') : '', D = t === 'DUAL' ? 'D1 ' : ''; if (t !== 'TWIST') effects.delay = { type: 'Delay', ms: ms(d, `${dly}:${D}TIME`), feedback: pct(d, `${dly}:${D}FEEDBACK`), level: pct(d, `${dly}:${D}EFFECT LEVEL`) }; }
    if (isOn(d, 'rev')) {
      const t = text(d, 'rev:TYPE'), n = t === 'DUAL' ? ' 1' : '';
      effects.reverb = t === 'TERA ECHO' ? { type: t, level: pct(d, 'rev:EFFECT LEVEL') } : (() => { const seconds = get(d, `rev:TIME${n}`) / 10, pre = get(d, `rev:PRE-DELAY${n}`); return { type: t, seconds, time: seconds / 10, preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct(d, `rev:EFFECT LEVEL${n}`) }; })();
    }
    const data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: P.family, model, type: summary(d), data, match: hashBytes(data) } };
  }

  const nearest = (options, want) => options.reduce((b, [v, t]) => { const x = Math.abs(Math.log(hz(t) / want)); return x < b[1] ? [v, x] : b; }, [options[0][0], Infinity])[0];
  function fromCommon(c) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === P.family && Array.isArray(x.data) && x.data.length === P.PATCH.size) { r.mapped.push('Patch (exact)'); const d = Uint8Array.from(x.data, (b) => b & 127); if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; }
    const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), free = [...FX];
    const put = (id, v, what) => { const p = K.get(id); if (!num(v) || !p) return; const l = p.options?.map(([o]) => o) ?? [p.min, p.max]; writeParam(d, p, Math.max(Math.min(...l), Math.min(Math.max(...l), Math.round(v)))); if (what) r.approximated.push(what); };
    const use = (key, k, what) => { put(`${key}:ON/OFF`, 1); done.add(k); r.mapped.push(what); };
    /** A free FX with this type: the start of the keys of its settings, or null. */
    const useFx = (name, k, what) => { done.add(k); const f = free.shift(); if (!f) { r.dropped.push(`${what}: no free FX for it`); return null; } put(`${f}:ON/OFF`, 1); put(`${f}:TYPE`, typeNo(name)); r.mapped.push(`${what} as ${name}`); return kindKey(f, name); };
    for (const k of ELEMENT.values()) put(`${k}:ON/OFF`, 0);
    if (c?.name) setName(d, c.name);
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
    if (squeeze) { use('comp', 'dynamics', 'Dynamics as COMPRESSOR'); if (/limit/i.test(squeeze.type)) { put('comp:RATIO', 17); r.approximated.push('Limiter as a compressor'); } }
    if (gate) use('ns1', 'dynamics', 'Gate as NOISE SUPPRESSOR 1');
    const dist = live(fx.distortion);
    if (dist) {
      const t = String(dist.type ?? ''), no = (id, re) => K.get(id).options.find(([, n]) => (typeof re === 'string' ? n === re : re.test(n)))?.[0], own = no('dist1:TYPE', t), amp = no('amp1:TYPE', t), drive = num(dist.drive) ? 120 * clamp01(dist.drive) : NaN;
      if (own === undefined && amp !== undefined) { use('amp1', 'distortion', 'Distortion as AIRD PREAMP 1'); put('amp1:TYPE', amp); put('amp1:GAIN', drive, 'Drive'); }
      else { use('dist1', 'distortion', 'Distortion as DISTORTION 1'); put('dist1:TYPE', own ?? no('dist1:TYPE', /metal/i.test(t) ? 'METAL DS' : /fuzz/i.test(t) ? 'MUFF FUZZ' : /over|\bod\b|tube|warm/i.test(t) ? 'NATURAL OD' : 'DIST')); put('dist1:DRIVE', drive, 'Drive'); }
    }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain);
    if (bands.length) {
      use('eq1', 'eq', 'EQ as EQUALIZER 1'); put('eq1:TYPE', 0);
      const gain = (l, b, what) => { if (Math.abs(b.gain) > EQ_RANGE) r.approximated.push(`${what} limited to ${EQ_RANGE} dB`); put(`eq1:${l} GAIN`, b.gain + EQ_ZERO, what); };
      const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
      if (low) gain('LOW', low, 'EQ low'); if (high) gain('HIGH', high, 'EQ high'); if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
      two.forEach((b, i) => { if (!b) return; const l = i ? 'HIGH-MID' : 'LOW-MID'; gain(l, b, 'EQ mid'); if (b.hz > 0) put(`eq1:${l} FREQ`, nearest(K.get(`eq1:${l} FREQ`).options, b.hz)); if (b.q > 0) put(`eq1:${l} Q`, nearest(K.get(`eq1:${l} Q`).options, b.q)); });
      const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null);
    if (mod) {
      done.add('chorus'); const t = String(mod.type ?? ''), name = /uni-?v|vibe/i.test(t) ? 'CLASSIC-VIBE' : /flang/i.test(t) ? 'FLANGER' : /phas/i.test(t) ? 'PHASER' : /vibr/i.test(t) ? 'VIBRATO' : /rotar|leslie/i.test(t) ? 'ROTARY' : /pan/i.test(t) ? 'PAN' : /trem/i.test(t) ? 'TREMOLO' : /wah/i.test(t) ? 'AUTO WAH' : null;
      const key = name ? useFx(name, 'modulation', 'Modulation') : (use('cho', 'modulation', 'Modulation as CHORUS'), 'cho'), row = MODS.find(([n]) => n === (name ?? 'CHORUS'));
      if (key) { put(`${key}:${row[2]}`, pc(mod.rate), 'Modulation rate'); if (row[3]) put(`${key}:${row[3]}`, pc(mod.depth), 'Modulation depth'); put(`${key}:${row[4]}`, pc(mod.level), 'Modulation level'); }
    }
    const pitch = live(fx.pitch), shift = pitch && useFx('PITCH SHIFTER', 'pitch', 'Pitch');
    if (shift) { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); put(`${shift}:PS1:PITCH`, semis + 32); put(`${shift}:PS1:FINE`, cents - 100 * semis + 64); put(`${shift}:PS1:LEVEL`, num(pitch.level) ? pc(pitch.level) : 50); }
    const delay = live(fx.delay);
    if (delay) {
      const t = Math.round(delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN)), key = t > 2000 ? 'mdly' : 'dly1', most = key === 'mdly' ? 4000 : 2000;
      use(key, 'delay', key === 'mdly' ? 'Delay as MASTER DELAY' : 'Delay as DELAY 1'); if (t > most) r.approximated.push(`Delay ${t} ms -> ${most} ms`); if (num(t)) put(`${key}:TIME`, Math.min(most, Math.max(1, t)), 'Delay time');
      put(`${key}:FEEDBACK`, pc(delay.feedback ?? 0), 'Feedback'); put(`${key}:EFFECT LEVEL`, pc(delay.level), 'Delay level');
    }
    const reverb = live(fx.reverb);
    if (reverb) {
      use('rev', 'reverb', 'Reverb'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN), no = (n) => K.get('rev:TYPE').options.find(([, y]) => y === n)?.[0];
      put('rev:TYPE', (t === 'DUAL' ? undefined : no(t)) ?? no(/plate/i.test(t) ? 'PLATE' : /spring/i.test(t) ? 'SPRING' : /room|chamber/i.test(t) ? 'ROOM1' : /ambien/i.test(t) ? 'AMBIENCE' : 'HALL1')); put('rev:TIME', 10 * sec, 'Reverb time'); put('rev:PRE-DELAY', reverb.preDelayMs, 'Pre delay'); put('rev:EFFECT LEVEL', pc(reverb.level), 'Reverb level');
    }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, summary };
}
