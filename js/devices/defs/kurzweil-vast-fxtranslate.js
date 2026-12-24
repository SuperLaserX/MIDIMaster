// PC3 effects chains and single effects <-> the shared model's effects section (intdocs/HEAD_LIBRARY.md). An effect's reverb, delay and
// modulation part are found by the unit's own parameter names, and their amounts are read from its own texts (seconds, ms, Hz, %).
// Seconds, ms and Hz go along beside the 0..1 amounts. The exact object is in `extra`; a single effect loads into a chain and back.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';

/** FX, FX_TEXTS: the unit's data; M, X: its model and its parameters. */
export function vastFxTranslators({ FX, FX_TEXTS, M, X, family = 'kurzweil-pc3-fx' }) {
const { HEAD, C, T, put16, s16, u16, boxesOf, boxAt, readObject, objectForm } = M;
const { startEffect, tempoWord, unitsOf, clearMod } = X;
const FAMILY = family, SECONDS = 25, DELAY_MS = 3300, PRE_MS = 500;
const u01 = (x) => Math.max(0, Math.min(1, x)), num = (x, d) => (Number.isFinite(x) ? x : d);
const rateToUnit = (hz) => u01(Math.log1p(hz * 4) / Math.log1p(40)), unitToRate = (u) => Math.expm1(u01(u) * Math.log1p(40)) / 4; // 0-10 Hz

// ------------------------------------------------------------------ one value of the effect in the box at a
const textsOf = (n) => { const [from, all] = FX_TEXTS[n]; return [from, all.split('|')]; };
const slotOf = (d, a, re) => { const f = FX[u16(d, a + 2)], i = f ? f[3].findIndex(([name]) => re.test(name)) : -1; return i < 0 ? null : { p: f[3][i], at: a + 6 + 2 * (3 + tempoWord(f) + i) }; };
const textAt = (d, s) => { const [from, all] = textsOf(s.p[1]); return all[s16(d, s.at) - from] ?? ''; };
/** The amount of a text in its base unit: ms, seconds for "s", beats for "bts" ("1 6/24bts" too), else the number itself. */
function amountOf(text) {
  const beats = /^(?:(\d+)(?=\s|b))?\s*(?:(\d+)\/(\d+))?\s*bts$/.exec(text.trim());
  if (beats) return { n: Number(beats[1] ?? 0) + (beats[2] ? beats[2] / beats[3] : 0), unit: 'bts' };
  const m = /^(-?\d*\.?\d+)\s*(.*)$/.exec(text.trim());
  if (!m) return text === 'Inf' ? { n: 60, unit: 's' } : null;
  return { n: Number(m[1]), unit: m[2] === 'sec' ? 's' : m[2] };
}
const read = (d, a, re) => { const s = slotOf(d, a, re); return s ? amountOf(textAt(d, s)) : null; };
/** Beats a minute of a box: its own tempo, or 120 when it follows the unit's. */
const tempoOf = (d, a) => { const x = read(d, a, /Tempo$/); return x?.n > 0 ? x.n : 120; };
/** Sets the value whose text is nearest to an amount (beats are given in ms, a rate in beats in Hz). True when there was one. */
function write(d, a, re, target, { rate = false } = {}) {
  const s = slotOf(d, a, re);
  if (!s || !Number.isFinite(target)) return false;
  const [from, all] = textsOf(s.p[1]), beat = 60000 / tempoOf(d, a);
  let best = null, err = Infinity;
  for (let v = s.p[2]; v <= s.p[3]; v++) {
    const x = amountOf(all[v - from] ?? '');
    if (!x) continue;
    const n = x.unit === 'bts' ? (rate ? (x.n ? 1000 / (x.n * beat) : 0) : x.n * beat) : x.n, e = Math.abs(n - target);
    if (e < err) { err = e; best = v; }
  }
  if (best === null) return false;
  put16(d, s.at, best & 0xffff);
  return true;
}
const setRaw = (d, a, re, v) => { const s = slotOf(d, a, re); if (s) put16(d, s.at, Math.max(s.p[2], Math.min(s.p[3], v)) & 0xffff); };

// ------------------------------------------------------------------ the parts of an effect
const WET = /^(Wet\/Dry|L Wet\/Dry|Reverb W\/D|Rvrs W\/D)$/;
const REVERB = { time: /^(Rvrb Time|L Rvb Time|Decay Time|Rv Time|LateRvbTim)$/, pre: /^(Pre Dly|L Pre Dly|L PreDlyL|Rv PreDlyL)$/, preR: /^(R Pre Dly|L PreDlyR|Rv PreDlyR)$/, room: /^(Room Type|L RoomType|Rv Type)$/, mix: /^(Mix Reverb|L Mix Rvb|Rv Wet\/Dry|Rvrb W\/D)$/, mixR: /^R Mix Rvb$/ };
const DELAY = { time: /^(Dly Time L|Loop Crs|LoopLength|L Fbk1 Dly|DelayLenA|Delay Crs|Delay|L Delay|L1 Delay)$/, timeR: /^(Dly Time R|Tap1 Crs|Tap1 Delay)$/, feedback: /^(Dly Fdbk L|Fdbk Level|Feedback|L Feedback|Delay Fdbk)$/, feedbackR: /^Dly Fdbk R$/, mix: /^(Mix Delay|Mix Dly|L Mix Dly|Mix 4Tap|Delay Mix)$/, mixR: /^R Mix Dly$/ };
const MOD = {
  chorus: { rate: /^(Ch Rate( +[L1])?|LFO1? Rate|L LFO1? ?Rate)$/, depth: /^(Ch Depth( [L1])?|LFO1? Depth|L LFO ?Depth|L LFO Dpth)$/, mix: /^(Mix Chorus|Mix Chor|L Mix Chor|Ch Wet\/Dry|Chorus W\/D)$/, mixR: /^R Mix Chor$/ },
  flanger: { rate: /^(Fl Rate( +1)?|Fl Period|LFO Period)$/, depth: /^(Fl Xcurs( [L1])?|Xcurs1 Crs)$/, mix: /^(Mix Flange|Mix Flan|L Mix Flan|Fl Wet\/Dry|Flange W\/D)$/, mixR: /^R Mix Flan$/ },
  phaser: { rate: /^(FLFO Rate|LFO Rate|Rate)$/, depth: /^(NLFO Depth|LFO Depth|Depth\/Res)$/ },
  tremolo: { rate: /^(LFO Rate|L LFO Rate|Soft Rate)$/, depth: /^(Depth|PanWidth)$/ },
  rotary: { rate: /^Speed$/ },
};
/** Reverbs without a time have one of these. */
const TIMELESS = /^(Absorption|Dly Coarse|Delay Crs|Dly Length)$/;
/** What an effect is: which of the parts it has. Its own name decides, its parameters say where they are. */
function partsOf(id) {
  const f = FX[id], name = f?.[0] ?? '', has = (re) => !!f?.[3].some(([n]) => re.test(n));
  const reverb = /verb|vrb|rvb|place|room|hall|plate/i.test(name) && (has(REVERB.time) || has(TIMELESS));
  const delay = /delay|dly|tap|echo|loops|regen/i.test(name) && has(DELAY.time);
  const mod = [['rotary', /rotor|rotary|roto|rotr|hilorot/i], ['chorus', /cho?r(?!eo)/i], ['flanger', /flan/i], ['phaser', /phas|barber/i], ['tremolo', /^(dual )?(tremolo|autopan)/i]].find(([, re]) => re.test(name))?.[0] ?? null;
  return { name, reverb, delay, mod: mod && has(MOD[mod].rate) ? mod : null };
}
const isOut = (d, a) => { const s = slotOf(d, a, /^In\/Out$/); return !!s && textAt(d, s) === 'Out'; };
const levelOf = (d, a, mix) => { const wet = read(d, a, WET), part = mix && read(d, a, mix); return isOut(d, a) ? 0 : u01((wet ? Math.abs(wet.n) / 100 : 1) * (part ? Math.abs(part.n) / 100 : 1)); };

function effectsOf(d, boxes) {
  const effects = {};
  for (const a of boxes) {
    const is = partsOf(u16(d, a + 2)), of = (x) => (x ? x.n : undefined);
    if (is.reverb && !effects.reverb) {
      const room = slotOf(d, a, REVERB.room), s = of(read(d, a, REVERB.time)), pre = of(read(d, a, REVERB.pre));
      effects.reverb = { type: room ? `${textAt(d, room).replace(/\d+$/, '')} (${is.name})` : is.name, level: levelOf(d, a, REVERB.mix), ...(Number.isFinite(s) ? { seconds: Math.abs(s), time: u01(Math.abs(s) / SECONDS) } : {}), ...(Number.isFinite(pre) ? { preDelayMs: pre, preDelay: u01(pre / PRE_MS) } : {}) };
    }
    if (is.delay && !effects.delay) {
      const t = read(d, a, DELAY.time), ms = t && Math.round(t.unit === 'bts' ? t.n * 60000 / tempoOf(d, a) : t.unit === 's' ? t.n * 1000 : t.n), fb = of(read(d, a, DELAY.feedback));
      effects.delay = { type: is.name, level: levelOf(d, a, DELAY.mix), ...(t ? { ms, time: u01(ms / DELAY_MS) } : {}), ...(Number.isFinite(fb) ? { feedback: u01(Math.abs(fb) / 100) } : {}) };
    }
    if (is.mod && !effects.modulation) {
      const m = MOD[is.mod], r = read(d, a, m.rate), hz = r && (r.unit === 'bts' ? (r.n ? tempoOf(d, a) / 60 / r.n : 0) : r.n), dep = m.depth && slotOf(d, a, m.depth);
      const speed = is.mod === 'rotary' ? { rate: /^Fast$/.test(textAt(d, slotOf(d, a, m.rate))) ? 1 : 0 } : hz === null ? {} : { hz, rate: rateToUnit(hz) };
      effects.modulation = { type: is.name, level: levelOf(d, a, m.mix), ...speed, ...(dep ? { depth: u01(Math.abs(s16(d, dep.at)) / dep.p[3]) } : {}) };
      if (is.mod === 'chorus') effects.chorus = { ...effects.modulation };
    }
  }
  return effects;
}

/** The effect for a set of wanted parts, in ms and Hz where the unit has both forms. */
const PICK = { 'reverb': 1, 'delay': 151, 'chorus': 200, 'flanger': 225, 'phaser': 250, 'tremolo': 271, 'rotary': 295, 'reverb+delay': 106, 'reverb+chorus': 404, 'reverb+flanger': 454, 'delay+chorus': 420, 'delay+flanger': 470, 'reverb+delay+chorus': 423, 'reverb+delay+flanger': 473 };
const modKind = (type) => { const t = String(type || ''); return /flan/i.test(t) ? 'flanger' : /phas/i.test(t) ? 'phaser' : /trem|pan/i.test(t) ? 'tremolo' : /rotar|rotor|lesl|lezl/i.test(t) ? 'rotary' : 'chorus'; };
const ROOMS = [[/hall|cathedral|church/i, /^Hall/], [/plate/i, /^Plate/], [/chamber/i, /^Chamber/], [/booth|small/i, /^Booth/], [/large/i, /^Large/], [/room|studio|ambien/i, /Room/]];

/** Fills the box at a with one effect that has the wanted parts: {reverb, delay, modulation}. */
function fill(d, a, want, r) {
  const kind = want.modulation && modKind(want.modulation.type), key = [want.reverb && 'reverb', want.delay && 'delay', kind].filter(Boolean).join('+'), id = PICK[key], one = !key.includes('+');
  startEffect(d, a, id);
  const name = FX[id][0], amount = (e) => Math.round(u01(num(e.level, 0.5)) * 100), wet = one ? amount(Object.values(want).find(Boolean)) : 100;
  if (one) write(d, a, WET, wet);
  const level = (e, m) => { if (!one) { write(d, a, m.mix, amount(e)); if (m.mixR) write(d, a, m.mixR, amount(e)); } };
  if (!one) write(d, a, WET, 50);
  if (want.reverb) {
    const e = want.reverb, s = num(e.seconds, num(e.time, NaN) * SECONDS), pre = num(e.preDelayMs, num(e.preDelay, NaN) * PRE_MS), room = slotOf(d, a, REVERB.room), find = ROOMS.find(([re]) => re.test(String(e.type || '')))?.[1];
    if (write(d, a, REVERB.time, Math.abs(s))) r.approximated.push('Reverb time');
    if (write(d, a, REVERB.pre, pre)) { write(d, a, REVERB.preR, pre); r.approximated.push('Reverb pre-delay'); }
    if (room && find) { const [from, all] = textsOf(room.p[1]); for (let v = room.p[2]; v <= room.p[3]; v++) if (find.test(all[v - from])) { put16(d, room.at, v); break; } }
    level(e, REVERB);
    r.approximated.push(`Reverb ${e.type || ''} → ${name}${room ? `, ${textAt(d, room)}` : ''}`);
  }
  if (want.delay) {
    const e = want.delay, ms = num(e.ms, num(e.time, NaN) * DELAY_MS);
    if (write(d, a, DELAY.time, ms)) { write(d, a, DELAY.timeR, ms); r.approximated.push('Delay time'); }
    if (id === PICK.delay) for (const n of [2, 3, 4]) setRaw(d, a, new RegExp(`^Tap${n} Level$`), 0);
    if (write(d, a, DELAY.feedback, num(e.feedback, NaN) * 100)) { write(d, a, DELAY.feedbackR, e.feedback * 100); r.approximated.push('Delay feedback'); }
    level(e, DELAY);
    r.approximated.push(`Delay ${e.type || ''} → ${name}`);
  }
  if (want.modulation) {
    const e = want.modulation, m = MOD[kind], hz = num(e.hz, Number.isFinite(e.rate) ? unitToRate(e.rate) : NaN), dep = m.depth && slotOf(d, a, m.depth);
    if (kind === 'rotary') { if (Number.isFinite(e.rate)) { const s = slotOf(d, a, m.rate), [from, all] = textsOf(s.p[1]); put16(d, s.at, from + all.indexOf(e.rate >= 0.5 ? 'Fast' : 'Slow')); r.approximated.push('Rotary speed'); } } else if (write(d, a, m.rate, hz, { rate: true })) r.approximated.push('Modulation rate');
    if (dep && Number.isFinite(e.depth)) { put16(d, dep.at, Math.round(u01(e.depth) * dep.p[3])); r.approximated.push('Modulation depth'); }
    if (kind === 'tremolo' || kind === 'rotary') { if (num(e.level, 1) <= 0) setRaw(d, a, /^In\/Out$/, 0); } else level(e, m);
    r.approximated.push(`${e.type || 'Modulation'} → ${name}`);
  }
}

function pc3FxTranslator({ newChain, newPreset }) {
  const boxesAt = (key, d) => (key === 'chain' ? Array.from({ length: boxesOf(d) }, (_, i) => boxAt(i)) : [HEAD]);
  const toCommon = (key) => (d) => {
    const boxes = boxesAt(key, d), form = objectForm(T[key.toUpperCase()], d, unitsOf);
    return { model: COMMON_MODEL, kind: 'effect', effects: effectsOf(d, boxes), extra: { family: FAMILY, object: key, algorithms: boxes.map((a) => FX[u16(d, a + 2)]?.[0] ?? String(u16(d, a + 2))), data: toBase64(form), match: hashBytes(form) } };
  };
  const fromCommon = (key) => (c, base = null) => {
    const r = emptyReport(), chain = key === 'chain', d = chain ? newChain() : newPreset(), x = c?.extra, done = (out) => { out.set((base ?? d).subarray(0, HEAD), 0); return { data: out, report: tidy(r), choices: [] }; };
    const own = x?.family === FAMILY && x.data && (x.object === 'chain' || x.object === 'preset') ? readObject(T[x.object.toUpperCase()], fromBase64(x.data)) : null;
    if (own && x.object === key) { r.mapped.push(chain ? 'the whole chain' : 'the whole effect'); return done(own); }
    if (own && (!chain && !boxesOf(own))) { r.dropped.push('The chain has no effects'); return done(base ? Uint8Array.from(base) : d); }
    if (own) {
      const from = chain ? HEAD : boxAt(0), to = chain ? boxAt(0) : HEAD;
      d.set(own.subarray(from + 2, from + C.BOX), to + 2); put16(d, to, 0);
      r.mapped.push(FX[u16(d, to + 2)]?.[0] ?? 'Effect');
      if (!chain && boxesOf(own) > 1) r.dropped.push(`The chain's other ${boxesOf(own) - 1} effect(s): one fits here`);
      return done(d);
    }
    const fx = c?.effects || {}, on = (e) => (e && num(e.level, 1) > 0 ? e : null), want = { reverb: on(fx.reverb), delay: on(fx.delay), modulation: on(fx.modulation) ?? on(fx.chorus) };
    const kinds = Object.keys(want).filter((k) => want[k]);
    for (const k of Object.keys(fx)) if (on(fx[k]) && !(k in want) && k !== 'chorus') r.dropped.push(`Effect ${k}`);
    if (!kinds.length) { r.dropped.push('No reverb, delay or modulation in the source: nothing changed'); return done(base ? Uint8Array.from(base) : d); }
    if (!chain) {
      // one effect holds two or three parts only with a chorus or a flanger; the others stand alone
      const kind = want.modulation && modKind(want.modulation.type);
      if (kinds.length > 1 && kind && !['chorus', 'flanger'].includes(kind)) { r.dropped.push(`${want.modulation.type || 'Modulation'}: no single effect has it beside the others`); want.modulation = null; }
      fill(d, HEAD, want, r);
      return done(d);
    }
    // modulation, then delay, then reverb, a box each
    const order = ['modulation', 'delay', 'reverb'].filter((k) => want[k]);
    put16(d, HEAD + C.COUNT, order.length); for (let k = 0; k < C.MOD_COUNT; k++) clearMod(d, k);
    order.forEach((k, i) => fill(d, boxAt(i), { [k]: want[k] }, r));
    return done(d);
  };
  return { chain: { toCommon: toCommon('chain'), fromCommon: fromCommon('chain') }, preset: { toCommon: toCommon('preset'), fromCommon: fromCommon('preset') } };
}
return Object.assign(pc3FxTranslator, { effectsOf, fill, modKind }); // the last three: for a unit with another layout (kurzweil-ksp8-translate.js)
}
