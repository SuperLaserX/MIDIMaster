// Patches of the Boss DD-500 and VE-500 <-> the shared model's effects (core/mainlib/common.js). The whole patch travels in `extra`, so
// another unit of the same model gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { nameOf, setName } from './boss-500-kit.js';

const clamp01 = (v) => Math.max(0, Math.min(1, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), live = (e) => (e && (e.level ?? 1) > 0 ? e : null);
const hz = (t) => parseFloat(t) * (/kHz/.test(t) ? 1000 : 1);
/** Milliseconds of a time text; "BPM 1/4." is a note at the tempo. */
const ms = (t, bpm) => { const m = /^BPM (\d+)\/(\d+)([.T]?)$/.exec(t); return m ? Math.round((60000 / bpm) * 4 * (m[1] / m[2]) * (m[3] === '.' ? 1.5 : m[3] === 'T' ? 2 / 3 : 1)) : parseFloat(t); };
const msOf = (e) => (num(e.ms) ? e.ms : num(e.time) && e.time <= 1 ? 1000 * e.time : NaN);

/** What both have: settings by their offset, the exact patch of the same unit, the parts nobody took. */
export function tools({ family, params, init, size, textOf }) {
  const at = new Map(); for (const p of params) if (!at.has(p.offset)) at.set(p.offset, p);
  const get = (d, o) => readParam(d, at.get(o)), text = (d, o) => textOf(at.get(o), get(d, o)), pct = (d, o, full = 100) => clamp01(get(d, o) / full);
  const put = (d, o, v) => { const p = at.get(o); if (num(v)) writeParam(d, p, Math.max(p.min, Math.min(p.max, Math.round(v)))); };
  const pick = (d, o, test) => { const p = at.get(o); for (let v = p.min; v <= p.max; v++) if (test(textOf(p, v), v)) { put(d, o, v); return true; } return false; };
  /** The nearest value by its text as a frequency or number. */
  const near = (d, o, want) => { const p = at.get(o); let best = p.min, far = Infinity; for (let v = p.min; v <= p.max; v++) { const x = hz(textOf(p, v)), n = Math.abs(Math.log(x / want)); if (n < far) { far = n; best = v; } } put(d, o, best); };
  const wrap = (d, effects, type) => { const data = Array.from(d); return { model: COMMON_MODEL, kind: 'effect', name: nameOf(d), effects, extra: { family, model: family, type, data, match: hashBytes(data) } }; };
  function from(c, make) {
    const r = emptyReport(), x = c?.extra;
    if (x?.family === family && Array.isArray(x.data) && x.data.length === size) { const d = Uint8Array.from(x.data, (b) => b & 127); if (c.name && c.name !== nameOf(d)) setName(d, c.name); r.mapped.push('Patch (exact)'); return { data: d, report: tidy(r) }; }
    const d = init(), fx = c?.effects ?? {}, done = new Set(); if (c?.name) setName(d, c.name);
    make(d, fx, r, (k, what) => { done.add(k); r.mapped.push(what); });
    for (const k of Object.keys(fx)) if (!done.has(k) && fx[k]) r.dropped.push(`Effect ${k}`);
    if (!done.size) r.dropped.push('Nothing the unit has: the patch keeps its starting values');
    return { data: d, report: tidy(r) };
  }
  /** Four bands: o = offsets of low gain, low-mid gain, frequency, Q, high-mid gain, frequency, Q, high gain. */
  const eqOf = (d, o) => { const mid = (name, k) => ({ name, kind: 'peak', hz: hz(text(d, o[k + 1])), q: parseFloat(text(d, o[k + 2])), gain: get(d, o[k]) - 20 }); return [{ name: 'Low', kind: 'lowshelf', hz: 100, gain: get(d, o[0]) - 20 }, mid('Low-mid', 1), mid('High-mid', 4), { name: 'High', kind: 'highshelf', hz: 10000, gain: get(d, o[7]) - 20 }]; };
  function putEq(d, o, e, r) {
    const bands = e.bands.filter((b) => num(b?.gain) && b.gain), low = bands.find((b) => /low/.test(b.kind ?? '')), high = bands.find((b) => /high/.test(b.kind ?? '')), mids = bands.filter((b) => b !== low && b !== high).sort((a, b) => a.hz - b.hz);
    if (low) put(d, o[0], low.gain + 20); if (high) put(d, o[7], high.gain + 20); const two = mids.length === 1 && mids[0].hz >= 1000 ? [null, mids[0]] : mids.slice(0, 2);
    two.forEach((b, i) => { if (!b) return; const k = i ? 4 : 1; put(d, o[k], b.gain + 20); if (b.hz > 0) near(d, o[k + 1], b.hz); if (b.q > 0) near(d, o[k + 2], b.q); }); if (mids.length > 2) r.dropped.push(`${mids.length - 2} EQ band${mids.length > 3 ? 's' : ''}`);
  }
  const hasEq = (e) => Array.isArray(e?.bands) && e.bands.some((b) => num(b?.gain) && b.gain);
  return { get, text, pct, put, pick, near, wrap, from, eqOf, putEq, hasEq, at };
}

/** DD-500: offsets of js/devices/defs/boss-dd500-data.js PATCH. */
export function dd500Translator(o) {
  const T = tools({ family: 'boss-dd500', ...o }), { get, text, pct, put, pick } = T, MODE = 16, EQ = [38, 39, 40, 41, 42, 43, 44, 45], M = { TERA: 1, SHIMMER: 4, SFX: 5, TAPE: 10 };
  function toCommon(d) {
    const mode = get(d, MODE), effects = { delay: { type: text(d, MODE) === 'STANDARD' ? 'Delay' : `Delay, ${text(d, MODE).toLowerCase()}`, ms: get(d, 17), feedback: pct(d, 28), level: pct(d, 30, 120) } };
    if (get(d, mode === M.TERA ? 458 : 35)) effects.eq = { type: 'EQ', bands: T.eqOf(d, EQ) };
    if (mode === M.SFX) effects.modulation = get(d, 393) ? { type: 'Phaser', rate: pct(d, 394), depth: pct(d, 395), level: 1 } : { type: 'Tremolo', rate: pct(d, 283), depth: pct(d, 284), level: 1 };
    else if (get(d, 32)) effects.modulation = { type: 'Chorus', rate: pct(d, mode === M.TAPE ? 450 : 33), depth: pct(d, 32), level: 1 };
    if (mode === M.SHIMMER && !get(d, 383)) effects.pitch = { type: 'Pitch shifter', cents: 100 * (get(d, 275) - 24) + get(d, 276) - 50, level: pct(d, 277) };
    return T.wrap(d, effects, text(d, MODE));
  }
  const fromCommon = (c) => T.from(c, (d, fx, r, use) => {
    const delay = live(fx.delay), mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), pitch = live(fx.pitch), k = fx.modulation ? 'modulation' : 'chorus';
    if (!delay) put(d, 30, 0); // nothing to repeat: the direct sound alone
    else { use('delay', 'Delay'); const t = msOf(delay), type = String(delay.type ?? ''); if (/revers/i.test(type)) pick(d, MODE, (x) => x === 'REVERSE'); else if (/tape|echo/i.test(type)) pick(d, MODE, (x) => x === 'TAPE'); else if (/analog/i.test(type)) pick(d, MODE, (x) => x === 'ANALOG'); if (t > 10000) r.approximated.push(`Delay ${Math.round(t)} ms -> 10000 ms`); put(d, 17, t); put(d, 28, 100 * clamp01(delay.feedback)); put(d, 30, 120 * clamp01(delay.level ?? 0.5)); }
    if (T.hasEq(fx.eq)) { use('eq', 'EQ'); put(d, get(d, MODE) === M.TERA ? 458 : 35, 1); T.putEq(d, EQ, fx.eq, r); }
    if (mod && delay) {
      const type = String(mod.type ?? ''), trem = /trem|pan/i.test(type), phase = /phas/i.test(type), rate = 100 * clamp01(mod.rate), depth = 100 * clamp01(mod.depth);
      if ((trem || phase) && get(d, MODE) === 0) { use(k, `Modulation as SFX ${phase ? 'phaser' : 'tremolo'} of the repeats`); put(d, MODE, M.SFX); put(d, 393, phase ? 1 : 0); put(d, phase ? 394 : 283, rate); put(d, phase ? 395 : 284, depth); }
      else { use(k, 'Modulation of the repeats'); put(d, 32, depth); put(d, get(d, MODE) === M.TAPE ? 450 : 33, rate); } r.approximated.push('Modulation: only the repeats have it');
    }
    if (pitch && delay && get(d, MODE) === 0) { const cents = Math.max(-2400, Math.min(2400, num(pitch.cents) ? pitch.cents : 100 * (pitch.semitones ?? 0))), semis = Math.round(cents / 100); use('pitch', 'Pitch as SHIMMER'); put(d, MODE, M.SHIMMER); put(d, 383, 0); put(d, 275, semis + 24); put(d, 276, Math.round(cents - 100 * semis) + 50); put(d, 277, 100 * clamp01(pitch.level ?? 1)); }
  });
  return { toCommon, fromCommon };
}

const SEMIS = { UNISON: 0, 'OCT-': -12, '-6TH': -9, '-5TH': -7, '-4TH': -5, '-3RD': -4, '+3RD': 4, '+4TH': 5, '+5TH': 7, '+6TH': 9, 'OCT+': 12 };
/** VE-500: at(block, offset) -> place in the patch; blocks and offsets of js/devices/defs/boss-ve500-data.js. */
export function ve500Translator({ at, detected, ...o }) {
  const T = tools({ family: 'boss-ve500', ...o }), { get, text, pct, put, pick } = T, ENH = 2, eq = [4, 7, 8, 9, 10, 11, 12, 5].map((x) => at(ENH, x)), fxs = [18, 19, 20, 21], voices = [7, 9, 11], REV = [22, 23];
  // type of FX1-FX4 -> name, offsets of rate, depth and level
  const MODS = [['CHORUS', 'Chorus', 30, 31, 32], ['FLANGER', 'Flanger', 37, 38, 43], ['PHASER', 'Phaser', 51, 52, 56], ['ROTARY', 'Rotary', 60, 61, 64], ['TREMOLO', 'Tremolo', 47, 48], ['VIBRATO', 'Vibrato', 76, 77], ['PAN', 'Auto pan', 85, 86]];
  const typeOf = (d, b) => (get(d, at(b, 0)) ? text(d, at(b, 1)) : ''), fxWith = (d, name) => fxs.find((b) => typeOf(d, b) === name), bpm = (d) => get(d, at(31, 0)) / 10;
  function summary(d) {
    const names = []; if (get(d, at(ENH, 0))) names.push('Enhance'); if (get(d, at(3, 0))) names.push('Pitch correct'); if (get(d, at(6, 0)) && !get(d, at(5, 0))) names.push('Harmony'); if (get(d, at(13, 0)) && get(d, at(5, 0))) names.push('Vocoder');
    for (const b of fxs) if (typeOf(d, b)) names.push(typeOf(d, b)); for (const b of REV) if (get(d, at(b, 0))) names.push(text(d, at(b, 1))); return names.join(' > ') || 'No effect on';
  }
  function toCommon(d) {
    const effects = {}, dist = fxWith(d, 'DIST');
    if (get(d, at(ENH, 0))) { if (get(d, at(ENH, 2))) effects.dynamics = { type: 'compressor', level: 1, stages: [{ type: 'compressor' }] }; effects.eq = { type: 'EQ', bands: T.eqOf(d, eq) }; }
    if (dist) effects.distortion = { type: 'Distortion', drive: pct(d, at(dist, 2)), level: pct(d, at(dist, 4)) };
    for (const [name, type, rate, depth, level] of MODS) { const b = fxWith(d, name); if (b && !effects.modulation) effects.modulation = { type, rate: pct(d, at(b, rate)), depth: pct(d, at(b, depth)), level: level ? pct(d, at(b, level)) : 1 }; }
    const dly = fxWith(d, 'DELAY'), asDelay = REV.find((b) => get(d, at(b, 0)) && text(d, at(b, 1)) === 'DELAY'), rev = REV.find((b) => get(d, at(b, 0)) && text(d, at(b, 1)) !== 'DELAY');
    if (dly && text(d, at(dly, 105)) !== 'WARP') effects.delay = { type: 'Delay', ms: ms(text(d, at(dly, 106)), bpm(d)), feedback: pct(d, at(dly, 110)), level: pct(d, at(dly, 109), 120) };
    else if (asDelay) effects.delay = { type: 'Delay', ms: ms(text(d, at(asDelay, 12)), bpm(d)), feedback: pct(d, at(asDelay, 16)), level: pct(d, at(asDelay, 15), 120) };
    if (rev) { const seconds = parseFloat(text(d, at(rev, 2))), pre = get(d, at(rev, 4)); effects.reverb = { type: text(d, at(rev, 1)), seconds, time: seconds / 10, preDelayMs: pre, preDelay: clamp01(pre / 500), level: pct(d, at(rev, 3)) }; }
    if (get(d, at(6, 0)) && !get(d, at(5, 0))) { const list = voices.map((b) => ({ semitones: SEMIS[text(d, at(b, 1))], level: pct(d, at(b, 3)), pan: get(d, at(b, 2)) / 50 - 1 })).filter((v) => v.semitones !== undefined); if (list.length) effects.harmonizer = { type: 'Harmony', level: pct(d, at(5, 1)), voices: list }; }
    return T.wrap(d, effects, summary(d));
  }
  const fromCommon = (c) => T.from(c, (d, fx, r, use) => {
    const free = [...fxs]; for (const b of [ENH, 3, 6, 13, ...fxs, ...REV]) put(d, at(b, 0), 0); // the voice alone, unless the sound has an effect
    const fxFor = (name) => { const b = free.shift(); put(d, at(b, 0), 1); pick(d, at(b, 1), (t) => t === name); return (x) => at(b, x); };
    const stages = live(fx.dynamics) ? (Array.isArray(fx.dynamics.stages) ? fx.dynamics.stages : [fx.dynamics]) : [], squeeze = stages.some((s) => /comp|limit/i.test(s?.type ?? ''));
    if (squeeze || T.hasEq(fx.eq)) for (const x of [1, 2, 3]) put(d, at(ENH, x), 0);
    if (squeeze) { use('dynamics', 'Dynamics as ENHANCE compress'); put(d, at(ENH, 0), 1); put(d, at(ENH, 2), 40); r.approximated.push('Compress: one amount'); }
    if (stages.some((s) => /gate|suppress/i.test(s?.type ?? ''))) { use('dynamics', 'Gate as noise suppressor'); put(d, at(27, 0), 40); }
    if (T.hasEq(fx.eq)) { use('eq', 'EQ as ENHANCE EQ'); put(d, at(ENH, 0), 1); T.putEq(d, eq, fx.eq, r); }
    const dist = live(fx.distortion), mod = live(fx.modulation) ?? (live(fx.chorus) ? { type: 'chorus', ...fx.chorus } : null), delay = live(fx.delay), rev = live(fx.reverb), harm = live(fx.harmonizer);
    if (dist) { const k = fxFor('DIST'); use('distortion', 'Distortion as DIST'); put(d, k(2), 100 * clamp01(dist.drive ?? 0.3)); put(d, k(4), 100 * clamp01(dist.level ?? 0.4)); r.approximated.push('Distortion: one type'); }
    if (mod) {
      const t = String(mod.type ?? ''), row = MODS[[/flang/i, /phas|uni-?v/i, /rotar|leslie/i, /trem/i, /vibr/i, /pan/i].findIndex((x) => x.test(t)) + 1], k = fxFor(row[0]); use(fx.modulation ? 'modulation' : 'chorus', `Modulation as ${row[0]}`);
      if (num(mod.rate)) put(d, k(row[2]), 100 * clamp01(mod.rate)); if (num(mod.depth)) put(d, k(row[3]), 100 * clamp01(mod.depth)); if (row[4] && num(mod.level)) put(d, k(row[4]), 100 * clamp01(mod.level));
    }
    if (delay) { const k = fxFor('DELAY'), t = msOf(delay); use('delay', 'Delay'); if (t > 2000) r.approximated.push(`Delay ${Math.round(t)} ms -> 2000 ms`); if (num(t)) put(d, k(106), Math.min(2000, t)); put(d, k(110), 100 * clamp01(delay.feedback)); put(d, k(109), 120 * clamp01(delay.level ?? 0.5)); }
    if (rev) {
      const t = String(rev.type ?? ''), sec = rev.seconds ?? (num(rev.time) && rev.time <= 1 ? 10 * rev.time : NaN), want = /plate/i.test(t) ? 'PLATE' : /room|chamber/i.test(t) ? 'ROOM' : /ambien/i.test(t) ? 'AMBIENCE' : /mod/i.test(t) ? 'MOD' : 'HALL';
      use('reverb', 'Reverb'); put(d, at(22, 0), 1); pick(d, at(22, 1), (x) => x === want); if (sec > 0) T.near(d, at(22, 2), sec); if (num(rev.preDelayMs)) put(d, at(22, 4), rev.preDelayMs); if (num(rev.level)) put(d, at(22, 3), 100 * clamp01(rev.level));
    }
    const parts = harm && Array.isArray(harm.voices) ? harm.voices.filter((v) => num(v?.semitones) && v.level !== 0) : [];
    if (parts.length) {
      use('harmonizer', 'Harmony'); put(d, at(5, 0), 0); put(d, at(6, 0), 1); if (parts.length > 3) r.dropped.push(`${parts.length - 3} harmony voices`); put(d, at(25, 0), 2); // the key as it is set, so that the intervals are these
      voices.forEach((b, i) => { const v = parts[i]; if (!v) { put(d, at(b, 0), 0); put(d, at(b, 1), 0); return; } const [name, n] = Object.entries(SEMIS).reduce((a, x) => (Math.abs(x[1] - v.semitones) < Math.abs(a[1] - v.semitones) ? x : a)); pick(d, at(b, 1), (t) => t === name); d[at(b, 0)] = detected[d[at(b, 1)]]; if (n !== v.semitones) r.approximated.push(`Harmony ${v.semitones} semitones as ${name}`); if (num(v.level)) put(d, at(b, 3), 100 * clamp01(v.level)); if (num(v.pan)) put(d, at(b, 2), 50 + 50 * v.pan); });
    }
  });
  return { toCommon, fromCommon, summary };
}
