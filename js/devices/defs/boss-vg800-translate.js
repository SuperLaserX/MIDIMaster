// Memories of the Boss VG-800 <-> the shared model's effects (core/mainlib/common.js). The whole memory travels in `extra`, so another
// VG-800 gets every byte; a memory of the other mode gives the parts that both modes have (effects, chain, pedals, MIDI messages).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { byteName } from '../generic/namefield.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { CHAIN_NAMES, FX_TYPES, MODES } from './boss-vg800-params.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), pc = (v) => (num(v) ? 100 * clamp01(v) : NaN);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1), FAMILY = 'boss-vg800', EQ_ZERO = 20, TIME_TOP = 2000;
// FX types that move the sound in time: type, name in the shared model, labels of rate, depth and level
const MODS = [['CHORUS', 'Chorus', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['FLANGER', 'Flanger', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['PHASER', 'Phaser', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['CLASSIC-VIBE', 'Uni-V', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['VIBRATO', 'Vibrato', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['TREMOLO', 'Tremolo', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['PAN', 'Auto pan', 'RATE', 'DEPTH', 'EFFECT LEVEL'], ['ROTARY', 'Rotary', 'RATE FAST', 'DEPTH', 'EFFECT LEVEL'], ['AUTO WAH', 'Wah', 'RATE', 'DEPTH', 'EFFECT LEVEL']];
const EQ_BANDS = [['Low', 'lowshelf', 'LOW'], ['Low mid', 'peak', 'LOW-MID'], ['High mid', 'peak', 'HIGH-MID'], ['High', 'highshelf', 'HIGH']];
/** Effects of the chain with a switch: name in the chain -> part and its switch. */
const ELEMENT = new Map([['COMPRESSOR', 'Compressor'], ['DISTORTION', 'Distortion'], ['CHORUS', 'Chorus'], ['REVERB', 'Reverb'], ...[1, 2].flatMap((n) => [[`AMPLIFIER ${n}`, `Amplifier ${n}`], [`EQUALIZER ${n}`, `Equalizer ${n}`], [`DELAY ${n}`, `Delay ${n}`], [`NOISE SUPPRESSOR ${n}`, `NoiseSuppressor ${n}`]]), ...[1, 2, 3].map((n) => [`FX${n}`, `FxCommon ${n}`])]);
export const SWITCHES = ELEMENT;

export function vg800Translator(P) {
  const NAME = byteName({ at: P.NAME_AT, length: 16 }), nameOf = (d) => NAME.get(Uint8Array.from(d)), setName = (d, t) => NAME.set(d, t), cache = new Map();
  /** A setting by its part and its label: 'Delay 1:FEEDBACK'. */
  const K = (id) => { if (!cache.has(id)) { const k = id.indexOf(':'); cache.set(id, P.setOf(id.slice(0, k), id.slice(k + 1))); } return cache.get(id); };
  const get = (d, id) => readParam(d, K(id)), text = (d, id) => { const p = K(id), v = get(d, id); return p.options ? p.options.find(([x]) => x === v)?.[1] ?? '' : p.format ? p.format(v) : String(v); }, pct = (d, id) => clamp01(get(d, id) / 100);
  const isOn = (d, part) => get(d, `${part}:ON/OFF`) === 1, first = (d, ...l) => l.find((x) => isOn(d, x)), typeNo = (name) => FX_TYPES.findIndex((x) => x.name === name), fxPart = (n, name) => `${FX_TYPES[typeNo(name)].part} ${n}`;
  const fxName = (d, n) => FX_TYPES[get(d, `FxCommon ${n}:FX TYPE`)]?.name, fxWith = (d, name) => { const n = [1, 2, 3].find((x) => isOn(d, `FxCommon ${x}`) && fxName(d, x) === name); return n && fxPart(n, name); };
  const summary = (d) => [...(get(d, 'InstCommon:ON/OFF') ? [P.instType(d)] : []), ...P.chainOf(d).map((e) => CHAIN_NAMES[e]).filter((n) => ELEMENT.has(n) && isOn(d, ELEMENT.get(n))).map((n) => (/^FX/.test(n) ? fxName(d, Number(n[2])) : n))].join(' > ') || 'No effect on';
  /** A time in ms; a note length is worked out from the memory's tempo. */
  function ms(d, id) {
    const t = text(d, id), m = /^BPM (\d+)\/(\d+)\s*([DT]?)/.exec(t); if (!m) return parseFloat(t);
    return Math.round((60000 / get(d, 'Master:BPM')) * 4 * (m[1] / m[2]) * (m[3] === 'D' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1));
  }

  function toCommon(d) {
    const effects = {}, stages = [];
    if (isOn(d, 'Compressor') || fxWith(d, 'COMPRESSOR')) stages.push({ type: 'compressor' });
    if (first(d, 'NoiseSuppressor 1', 'NoiseSuppressor 2')) stages.push({ type: 'gate' });
    if (stages.length) effects.dynamics = { type: stages[0].type, level: 1, stages };
    const amp = first(d, 'Amplifier 1', 'Amplifier 2');
    if (isOn(d, 'Distortion')) effects.distortion = { type: text(d, 'Distortion:TYPE'), drive: clamp01(get(d, 'Distortion:DRIVE') / 120), level: 1 };
    else if (amp && !/^(TRNSPRNT|JC-120)$/.test(text(d, `${amp}:TYPE`))) effects.distortion = { type: text(d, `${amp}:TYPE`), drive: clamp01(get(d, `${amp}:GAIN`) / 120), level: 1 };
    const eq = first(d, 'Equalizer 1', 'Equalizer 2');
    if (eq) effects.eq = { type: 'EQ', bands: EQ_BANDS.map(([name, kind, l]) => ({ name, kind, ...(kind === 'peak' ? { hz: hz(text(d, `${eq}:${l} FREQ`)), q: parseFloat(text(d, `${eq}:${l} Q`)) } : { hz: name === 'Low' ? 100 : 10000 }), gain: get(d, `${eq}:${l} GAIN`) - EQ_ZERO })) };
    const move = (part, type, [r, dep, lev]) => ({ type, rate: pct(d, `${part}:${r}`), depth: pct(d, `${part}:${dep}`), level: pct(d, `${part}:${lev}`) }), pair = (part) => (text(d, `${part}:MODE`) === 'DUAL' ? ['RATE1', 'DEPTH1', 'EFFECT LEVEL1'] : ['RATE', 'DEPTH', 'EFFECT LEVEL']);
    if (isOn(d, 'Chorus')) effects.modulation = move('Chorus', 'Chorus', pair('Chorus'));
    else for (const [name, type, ...ids] of MODS) { const part = !effects.modulation && fxWith(d, name); if (part) effects.modulation = move(part, type, name === 'CHORUS' ? pair(part) : ids); }
    const ps = fxWith(d, 'PITCH SHIFTER'), hr = fxWith(d, 'HARMONIST');
    if (ps) effects.pitch = { type: 'Pitch shifter', cents: 100 * (get(d, `${ps}:PS1:PITCH`) - 24) + get(d, `${ps}:PS1:FINE`) - 50, level: pct(d, `${ps}:PS1:LEVEL`) }; else if (hr) effects.pitch = { type: 'Harmonist', level: pct(d, `${hr}:HR1:LEVEL`) };
    const dly = first(d, 'Delay 1', 'Delay 2') ?? fxWith(d, 'DELAY'), kind = dly?.startsWith('Fx') ? text(d, `${dly}:TYPE`) : '';
    if (dly && !/^(WARP|TWIST)$/.test(kind)) { const x = kind.startsWith('DUAL') ? 'D1 ' : ''; effects.delay = { type: 'Delay', ms: ms(d, `${dly}:${x || 'DELAY '}TIME`), feedback: pct(d, `${dly}:${x}FEEDBACK`), level: pct(d, `${dly}:${x}EFFECT LEVEL`) }; }
    const rev = first(d, 'Reverb') ?? fxWith(d, 'REVERB');
    if (rev) { const seconds = get(d, `${rev}:TIME`) / 10, pre = get(d, `${rev}:PRE-DELAY`); effects.reverb = { type: text(d, `${rev}:TYPE`), seconds, time: clamp01(seconds / 10), preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct(d, `${rev}:EFFECT LEVEL`) }; }
    const data = Array.from(d);
    return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family: FAMILY, model: `VG-800 ${MODES[P.m].toLowerCase()}`, mode: P.m, type: summary(d), data, match: hashBytes(data) } };
  }

  /** The parts that both modes have, from a memory of the other mode. */
  function fromOther(data, other, r) {
    const d = P.blank(), from = new Map(other.MEMORY.parts.map((p) => [p.name, p]));
    for (const p of P.MEMORY.parts) { const q = from.get(p.name); if (q && q.block === p.block) d.set(data.slice(q.offset, q.offset + q.size), p.offset); }
    r.mapped.push('Effects, chain, pedals and MIDI messages'); r.dropped.push(`The instrument, tuning and assigns belong to the ${MODES[other.m].toLowerCase()} mode`);
    return d;
  }
  const nearest = (options, want) => options.reduce((b, [v, t]) => { const x = Math.abs(Math.log(hz(t) / want)); return x < b[1] ? [v, x] : b; }, [options[0][0], Infinity])[0], listOf = (id) => { const p = K(id); return p.options ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => [p.min + i, p.format(p.min + i)]); };
  function fromCommon(c, other) {
    const r = emptyReport(), x = c?.extra, named = (d) => { if (c.name && c.name !== nameOf(d)) setName(d, c.name); return { data: d, report: tidy(r) }; };
    if (x?.family === FAMILY && Array.isArray(x.data)) {
      if (x.mode === P.m && x.data.length === P.MEMORY.size) { r.mapped.push('Memory (exact)'); return named(Uint8Array.from(x.data, (b) => b & 127)); }
      if (other && x.mode === other.m && x.data.length === other.MEMORY.size) return named(fromOther(Uint8Array.from(x.data, (b) => b & 127), other, r));
    }
    const d = P.blank(), fx = c?.effects ?? {}, live = (e) => (e && (e.level ?? 1) > 0 ? e : null), done = new Set(), free = [1, 2, 3];
    const put = (id, v, what) => { const p = K(id); if (!num(v)) return; const l = p.options?.map(([o]) => o) ?? [p.min, p.max]; writeParam(d, p, Math.max(Math.min(...l), Math.min(Math.max(...l), Math.round(v)))); if (what) r.approximated.push(what); };
    const use = (part, k, what) => { put(`${part}:ON/OFF`, 1); done.add(k); r.mapped.push(what); }, no = (id, want) => K(id).options.find(([, n]) => n === want)?.[0];
    /** A free FX with this type: the part of its settings, or null. */
    const useFx = (name, k, what) => { done.add(k); const n = free.shift(); if (!n) { r.dropped.push(`${what}: no free FX for it`); return null; } put(`FxCommon ${n}:ON/OFF`, 1); put(`FxCommon ${n}:FX TYPE`, typeNo(name)); r.mapped.push(`${what} as ${name}`); return fxPart(n, name); };
    for (const part of ELEMENT.values()) put(`${part}:ON/OFF`, 0);
    if (c?.name) setName(d, c.name);
    const dyn = live(fx.dynamics), stages = dyn ? (Array.isArray(dyn.stages) ? dyn.stages : [dyn]) : [], squeeze = stages.find((s) => /comp|limit/i.test(s?.type ?? '')), gate = stages.find((s) => /gate|suppress/i.test(s?.type ?? ''));
    if (squeeze) { use('Compressor', 'dynamics', 'Dynamics as COMPRESSOR'); if (/limit/i.test(squeeze.type)) r.approximated.push('Limiter as a compressor'); }
    if (gate) use('NoiseSuppressor 1', 'dynamics', 'Gate as NOISE SUPPRESSOR 1');
    const dist = live(fx.distortion);
    if (dist) {
      const t = String(dist.type ?? ''), own = no('Distortion:TYPE', t), amp = no('Amplifier 1:TYPE', t), drive = num(dist.drive) ? 120 * clamp01(dist.drive) : NaN;
      if (own === undefined && amp !== undefined) { use('Amplifier 1', 'distortion', 'Distortion as AMPLIFIER 1'); put('Amplifier 1:TYPE', amp); put('Amplifier 1:GAIN', drive, 'Drive'); }
      else { use('Distortion', 'distortion', 'Distortion'); put('Distortion:TYPE', own ?? no('Distortion:TYPE', /metal/i.test(t) ? 'METAL DS' : /fuzz/i.test(t) ? 'MUFF FUZ' : /over|\bod\b|tube|warm/i.test(t) ? 'NATURAL' : 'DIST')); put('Distortion:DRIVE', drive, 'Drive'); }
    }
    const bands = (Array.isArray(fx.eq?.bands) ? fx.eq.bands : []).filter((b) => num(b?.gain) && b.gain), Q = 'Equalizer 1';
    if (bands.length) {
      use(Q, 'eq', 'EQ as EQUALIZER 1');
      const gain = (l, b, what) => { if (Math.abs(b.gain) > EQ_ZERO) r.approximated.push(`${what} limited to ${EQ_ZERO} dB`); put(`${Q}:${l} GAIN`, b.gain + EQ_ZERO, what); };
      const low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high), two = mids.slice(0, 2);
      if (low) gain('LOW', low, 'EQ low'); if (high) gain('HIGH', high, 'EQ high'); if (two.length === 1 && two[0].hz >= 1000) two.unshift(null);
      two.forEach((b, i) => { if (!b) return; const l = i ? 'HIGH-MID' : 'LOW-MID'; gain(l, b, 'EQ mid'); if (b.hz > 0) put(`${Q}:${l} FREQ`, nearest(listOf(`${Q}:${l} FREQ`), b.hz)); if (b.q > 0) put(`${Q}:${l} Q`, nearest(listOf(`${Q}:${l} Q`), b.q)); });
      const left = mids.length - two.filter(Boolean).length; if (left > 0) r.dropped.push(`${left} EQ band${left > 1 ? 's' : ''}`);
    }
    const mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null);
    if (mod) {
      done.add('chorus'); const t = String(mod.type ?? ''), name = /uni-?v|vibe/i.test(t) ? 'CLASSIC-VIBE' : /flang/i.test(t) ? 'FLANGER' : /phas/i.test(t) ? 'PHASER' : /vibr/i.test(t) ? 'VIBRATO' : /rotar|leslie/i.test(t) ? 'ROTARY' : /pan/i.test(t) ? 'PAN' : /trem/i.test(t) ? 'TREMOLO' : /wah/i.test(t) ? 'AUTO WAH' : null;
      const part = name ? useFx(name, 'modulation', 'Modulation') : (use('Chorus', 'modulation', 'Modulation as CHORUS'), 'Chorus'), row = MODS.find(([n]) => n === (name ?? 'CHORUS'));
      if (part) { put(`${part}:${row[2]}`, pc(mod.rate), 'Modulation rate'); put(`${part}:${row[3]}`, pc(mod.depth), 'Modulation depth'); put(`${part}:${row[4]}`, pc(mod.level), 'Modulation level'); if (name === 'ROTARY') put(`${part}:SPEED SELECT`, 1); }
    }
    const pitch = live(fx.pitch), shift = pitch && useFx('PITCH SHIFTER', 'pitch', 'Pitch');
    if (shift) { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : num(pitch.semitones) ? 100 * pitch.semitones : 0)), semis = Math.round(cents / 100); put(`${shift}:PS1:PITCH`, semis + 24); put(`${shift}:PS1:FINE`, cents - 100 * semis + 50); put(`${shift}:PS1:LEVEL`, num(pitch.level) ? pc(pitch.level) : 50); }
    const delay = live(fx.delay);
    if (delay) {
      const t = Math.round(delay.ms ?? (num(delay.time) && delay.time <= 1 ? 1000 * delay.time : NaN)); use('Delay 1', 'delay', 'Delay as DELAY 1'); if (t > TIME_TOP) r.approximated.push(`Delay ${t} ms -> ${TIME_TOP} ms`);
      if (num(t)) put('Delay 1:DELAY TIME', Math.min(TIME_TOP, Math.max(1, t)), 'Delay time'); put('Delay 1:FEEDBACK', pc(delay.feedback ?? 0), 'Feedback'); put('Delay 1:EFFECT LEVEL', pc(delay.level), 'Delay level');
    }
    const reverb = live(fx.reverb);
    if (reverb) {
      use('Reverb', 'reverb', 'Reverb'); const t = String(reverb.type ?? ''), sec = reverb.seconds ?? (num(reverb.time) && reverb.time <= 1 ? 10 * reverb.time : NaN);
      put('Reverb:TYPE', no('Reverb:TYPE', t) ?? no('Reverb:TYPE', /plate/i.test(t) ? 'PLATE' : /spring/i.test(t) ? 'SPRING' : /room|chamber/i.test(t) ? 'ROOM' : /ambien/i.test(t) ? 'AMBIENCE' : 'HALL1')); put('Reverb:TIME', 10 * sec, 'Reverb time'); put('Reverb:PRE-DELAY', reverb.preDelayMs, 'Pre delay'); put('Reverb:EFFECT LEVEL', pc(reverb.level), 'Reverb level');
    }
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!done.size) r.dropped.push('Nothing the unit has: all effects are off');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon, summary, nameOf, setName };
}
