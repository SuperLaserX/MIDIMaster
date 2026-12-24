// Yamaha TG77 voices, drum sets and multis <-> the shared model (core/mainlib/common.js). The TG77 is the older unit of the SY99's family: its
// voices go through the SY99's form (yamaha-sy99-translate.js), which takes them whole but for the effects. An SY99 voice comes back the same
// way: waves the TG77 doesn't have, and the effects, become like ones.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind } from './translate-helpers.js';
import { SY77_WAVES, WAVES as WAVES99, WAVES2 as WAVES99B } from './yamaha-sy99-data.js';
import * as F9 from './yamaha-sy99-format.js';
import * as TR from './yamaha-sy99-translate.js';
import * as D from './yamaha-tg77-data.js';
import * as F from './yamaha-tg77-format.js';

const FAMILY = 'yamaha-sy99', DEV = 'yamaha-tg77';
const u = (v, max) => Math.max(0, Math.min(1, v / max)), norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// ------------------------------------------------------------------ effects
const kindsOf = (n, name) => (n < 2 ? (TR.kindOf(name)[0] === 'other' ? ['tremolo'] : TR.kindOf(name)) : /tone/i.test(name) && !/dly|delay/i.test(name) ? ['eq'] : /doubler/i.test(name) ? ['delay'] : /reflection|feedback (er|gate|rev)/i.test(name) ? ['reverb'] : TR.kindOf(name));
export function effectOf(d, base) {
  const out = {};
  if (!d[base]) return out;
  F.BLOCKS.forEach(([, at, types], n) => {
    const name = types[d[base + at]]?.[0], level = u(d[base + at + 1], 100) * u(d[base + at + 2], 100);
    if (d[base + at] && level > 0) for (const k of kindsOf(n, name)) out[TR.slotOf(k)] ??= { type: name, level };
  });
  return out;
}
/** The effects of another sound put into the block at `base`: Modulation 1 > Reverb 1 > Reverb 2. */
export function putEffect(fx, d, base, r) {
  const want = Object.entries(fx || {}).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0).map(([slot, e]) => ({ name: String(e.type || slot), level: e.level ?? 0.5, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type || '') || 'chorus' }));
  const free = [0, 2, 3];
  d.fill(0, base, base + F.FX_SIZE);
  for (const w of want.sort((a, b) => (a.kind === 'reverb') - (b.kind === 'reverb'))) {
    const n = w.name.toUpperCase(), own = [0, 2].map((b) => F.BLOCKS[b][2].findIndex(([t], i) => i && norm(t) === norm(w.name)));
    const find = (b, t) => [b, F.BLOCKS[b][2].findIndex(([x]) => x === t)];
    const [b, type] = own[0] > 0 ? [0, own[0]] : own[1] > 0 ? [2, own[1]] : {
      reverb: find(2, /ROOM/.test(n) ? 'Rev. Room' : /PLATE/.test(n) ? 'Rev. Plate' : /REVERSE/.test(n) ? 'Reverse Gate' : /GATE/.test(n) ? 'Gate Reverb' : /EARLY/.test(n) ? 'Early Reflection' : /STAGE/.test(n) ? 'Rev. Stage' : /CHURCH/.test(n) ? 'Rev. Church' : 'Rev. Hall'),
      delay: find(2, 'Delay L,R'), distortion: find(2, 'Distortion'), overdrive: find(2, 'Distortion'), eq: find(2, 'Tone Control 1'), chorus: find(0, 'St.Chorus'), flanger: find(0, 'St.Flange'), phaser: find(0, 'St.Flange'), rotary: find(0, 'Tremolo'), tremolo: find(0, 'Tremolo'),
    }[w.kind] ?? [-1, -1];
    const at = free.findIndex((x) => (x < 2) === (b < 2));
    if (type < 1 || at < 0) { r.dropped.push(`Effect ${w.name}`); continue; }
    const [block] = free.splice(at, 1), place = base + F.BLOCKS[block][1], text = F.BLOCKS[block][2][type][0];
    d[place] = type; d[place + 1] = clamp(w.level * 100, 1, 100); d[place + 2] = 100; F.effectStart(d, base, block); d[base] = 2;
    if (norm(text) === norm(w.name)) r.mapped.push(`Effect ${text}`); else r.approximated.push(`Effect ${w.name} → ${text}`);
  }
  return d[base] ? 1 : 0;
}

// ------------------------------------------------------------------ to and from the SY99's form
const wavesAt = (d) => (d[F.MODE] === F.DRUM_MODE ? [] : [...F.kinds(d)].flatMap((k, e) => (k === 'W' ? [F.awmAt(e)] : [])));
/** A TG77 wave as [source, number] of an SY99, and back; with waves it doesn't have, the nearest by name. */
function wave99(d, at) { const w = d[at] ? null : SY77_WAVES[d[at + 1]] ?? 0; if (w !== null) { d[at] = w > 255 ? 4 : 0; d[at + 1] = w & 255; } }
function wave77(d, at, what, r, other = 0) {
  if (d[at] !== 0 && d[at] !== 4) { if (d[at] === 3) { d[at] = 1; r.approximated.push(`${what}: a wave of the unit's memory → Card ${d[at + 1] + 1}`); } return true; }
  const own = SY77_WAVES.indexOf(d[at + 1] + (d[at] ? 256 : 0)), name = (d[at] ? WAVES99B : WAVES99)[d[at + 1]] ?? '', near = own >= 0 ? own : nearestName(name, D.WAVES);
  if (own < 0) r.approximated.push(`${what} ${name} → ${D.WAVES[near >= 0 ? near : other]}`);
  d[at] = 0; d[at + 1] = near >= 0 ? near : other;
  return near >= 0;
}
const clearNew = (d) => { for (let e = 0; e < 4; e++) d.fill(0, F.mixAt(e) + 9, F.mixAt(e) + 13); d.set([0, 0, 0, 0], 0x61); };
function to99(d, notes) {
  const o = F9.voiceInit(), r = emptyReport(), fx = effectOf(d, F.EFFECT);
  o.set(d.subarray(0, F.EFFECT)); o.set(d.subarray(0x49, 0x61), 0x49); o[F.PORT] = 0;
  for (let at = F.mixAt(0); at < F.VOICE_SIZE; at++) if (at >= F.afmAt(0) || (at - F.mixAt(0)) % 13 < 9) o[at] = d[at];
  for (const at of wavesAt(o)) wave99(o, at);
  TR.putEffect(fx, o, F9.EFFECT, r);
  notes.push(...r.approximated, ...r.dropped.map((x) => `${x} left out`), ...(d[F.PORT] ? ['Individual output left out'] : []));
  return o;
}
function from99(v, d, r) {
  d.set(v.subarray(0, F.EFFECT)); d.set(v.subarray(0x49, 0x61), 0x49); d[F.PORT] = 0;
  d.set(v.subarray(F.mixAt(0)), F.mixAt(0));
  clearNew(d);
  for (const at of wavesAt(d)) wave77(d, at, 'Wave', r, D.WAVES.indexOf('AnlgSaw1'));
  putEffect(TR.effectOf(v, F9.EFFECT), d, F.EFFECT, r);
  if (v[0x63]) r.dropped.push('Aftertouch zones');
}
const exact = (d, unnamed, more = {}) => ({ family: FAMILY, model: DEV, tg77: toBase64(d), match: hashBytes(unnamed), ...more });
function keep(c, d, r) {
  if (c.extra?.model !== DEV || !c.extra.tg77) return false;
  d.set(fromBase64(c.extra.tg77).subarray(0, d.length));
  r.mapped.push(`all ${d.length} bytes`);
  return true;
}

// ------------------------------------------------------------------ voices
const UNIT = TR.voiceUnit(DEV, D.WAVES.map((w, i) => [i, w]), (d, at, w) => { d[at] = 0; d[at + 1] = w; }, D.WAVES.indexOf('AnlgSaw1'), putEffect);
export function voiceToCommon(d) {
  const notes = [], v = to99(d, notes), c = TR.voiceToCommon(v);
  [...F.kinds(d)].forEach((k, e) => { if (k === 'W' && c.osc[e].wave.startsWith('rom:')) c.osc[e].wave = `rom:${F.waveText(d[F.awmAt(e)], d[F.awmAt(e) + 1]).replace(/^\d+ /, '')}`; });
  return { ...c, effects: effectOf(d, F.EFFECT), extra: exact(d, Uint8Array.from([d[0], ...d.subarray(F.EFFECT)]), { voice: toBase64(v), notes }) };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, d, r)) return { data: d, report: r, choices: [] };
  if (c.extra?.family === FAMILY && c.extra.voice) {
    from99(fromBase64(c.extra.voice), d, r);
    r.mapped.push('All elements (the same family)');
    return { data: d, report: tidy(r), choices: [] };
  }
  const x = TR.voiceFromOutside(c, base, UNIT);
  clearNew(x.data);
  return x;
}

// ------------------------------------------------------------------ drum sets
const key99 = (n) => F9.KEY_AT + F9.KEY_SIZE * F9.noteKey(n), key77 = (n) => F.KEY_AT + F.KEY_SIZE * (n - F.FIRST_KEY);
const NOTES = Array.from({ length: F.KEYS }, (_, i) => F.FIRST_KEY + i);
export function drumToCommon(d) {
  const o = F9.drumInit(), notes = [], r = emptyReport();
  o.set(d.subarray(0, F.EFFECT)); o.set(d.subarray(0x49, 0x61), 0x49); o[F.PORT] = 0;
  for (let i = 0; i < F9.KEYS; i++) o[F9.KEY_AT + F9.KEY_SIZE * i] = 0;
  for (const n of NOTES) { const at = key99(n); o.set(d.subarray(key77(n), key77(n) + F.KEY_SIZE), at); if (o[at] & 0x3c && !(o[at] & 3)) o[at] |= 3; o[at] &= 0x43; wave99(o, at + 1); }
  TR.putEffect(effectOf(d, F.EFFECT), o, F9.EFFECT, r);
  notes.push(...r.approximated, ...r.dropped.map((x) => `${x} left out`), ...(NOTES.some((n) => d[key77(n)] & 0x3c) ? ['Individual outputs left out'] : []));
  const c = TR.drumToCommon(o);
  for (const n of c.notes) { const at = key77(n.note); n.name = F.waveText(d[at + 1], d[at + 2]).replace(/^\d+ /, ''); n.wave = `rom:${n.name}`; }
  return { ...c, effects: effectOf(d, F.EFFECT), extra: exact(d, d.subarray(F.EFFECT), { drum: toBase64(o), notes }) };
}
const LIKE = [[/tom|timb|timp/i, 'Tom 1'], [/cga|conga|bongo|tabla/i, 'Tom 2'], [/clave|rim|side/i, 'Rim'], [/marac|cabasa/i, 'Shaker'], [/hh|hat/i, 'HHclosed'], [/crash|cym/i, 'Crash'], [/snap/i, 'Claps'], [/agogo/i, 'Cowbell']];
export function drumFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, d, r)) return { data: d, report: r };
  const x = TR.drumFromCommon(c, F9.drumInit()), v = x.data;
  r.mapped.push(...x.report.mapped.filter((t) => !/^Effect/.test(t))); r.approximated.push(...x.report.approximated.filter((t) => !/^Effect/.test(t))); r.dropped.push(...x.report.dropped.filter((t) => !/^Effect|outside/.test(t)));
  d.set(v.subarray(0, F.EFFECT)); d.set(v.subarray(0x49, 0x61), 0x49); d[F.PORT] = 0;
  for (const n of NOTES) {
    const at = key77(n), from = key99(n);
    d.set(v.subarray(from, from + F.KEY_SIZE), at);
    if (d[at] & 3) { const name = (d[at + 1] ? WAVES99B : WAVES99)[d[at + 2]] ?? ''; if (!wave77(d, at + 1, F.noteName(n), r, D.WAVES.indexOf(LIKE.find(([re]) => re.test(name))?.[1] ?? 'AnlgPerc'))) continue; } else { d[at + 1] = 0; d[at + 2] = 0; }
  }
  const out = c.extra?.family === FAMILY && c.extra.drum ? Array.from({ length: F9.KEYS }, (_, i) => F9.keyNote(i)).filter((n) => !NOTES.includes(n) && v[key99(n)] & 3).length : (c.notes || []).filter((n) => !NOTES.includes(n.note)).length;
  if (out) r.dropped.push(`${out} note(s) outside C1 - C6`);
  putEffect(c.effects, d, F.EFFECT, r);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ multis
export function multiToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: F.nameOf(d, 0, F.MULTI_NAME),
    parts: Array.from({ length: 16 }, (_, n) => {
      const p = d.subarray(F.PART_AT + F.PART_SIZE * n, F.PART_AT + F.PART_SIZE * (n + 1));
      return { on: !!(p[0] & F.PART_ON), channel: n, program: p[2], bank: p[1] ? 'preset' : 'internal', level: u(p[3], 127), transpose: p[5] - 64, fine: 0, ...(p[6] ? { pan: (p[6] - 32) / 31 } : {}) };
    }),
    effects: effectOf(d, F.MULTI_FX), extra: { ...exact(d, d.subarray(F.MULTI_FX)), family: DEV },
  };
}
export function multiFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter((p) => p && p.on !== false), at = new Array(16).fill(null);
  let moved = 0;
  for (const p of parts) {
    const own = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16, n = own && !at[p.channel] ? p.channel : at.indexOf(null);
    if (n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (own && n !== p.channel) moved++;
    at[n] = p;
  }
  putEffect(c.effects, d, F.MULTI_FX, r);
  at.forEach((p, n) => {
    const to = F.PART_AT + F.PART_SIZE * n;
    if (p) d.set([0x43, 0, p.rhythm ? F.LARGE_FROM : 0, clamp((p.level ?? 1) * 127, 0, 127), 64, 64 + clamp(p.transpose ?? 0, -64, 63), typeof p.pan === 'number' ? 32 + clamp(p.pan * 31, -31, 31) : 0], to); else d[to] &= ~F.PART_ON;
  });
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) { r.mapped.push('Parts: on, volume, note shift, pan'); r.approximated.push(`${parts.length} part voice(s) left to choose`); }
  if (parts.some((p) => Math.round(p.fine ?? 0))) r.dropped.push('Part fine tune');
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (c.tempo) r.dropped.push('Tempo and arpeggio');
  if (c.name) F.setName(d, c.name, 0, F.MULTI_NAME);
  return { data: d, report: tidy(r) };
}
