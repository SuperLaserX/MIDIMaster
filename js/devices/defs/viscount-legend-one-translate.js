// Viscount Legend One programs <-> the shared synth model of the Head Library (core/mainlib/common.js). The organ is nine sine partials at the
// pitches of Set A, Sound 1 and 2 are sampled waves by name. Between two Legend One a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import * as F from './viscount-legend-one-data.js';

const FAMILY = 'viscount-legend-one', SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], num = (v) => typeof v === 'number' && Number.isFinite(v), NAMES = F.SOUNDS.map((s) => s.name), BAR = 617;
/** The pitches of the nine drawbars (null: a mixture or a filter) of the tone wheels and pipes, Farf and Vx. */
const PITCH = (m) => (m < 6 ? SEMIS : m < 9 ? [-12, 0, 0, 0, 12, 12, 24, null, 0] : m === 9 ? [-12, -12, 0, 0, 0, 0, 12, 12, 19] : [-12, 0, 12, 24, null, null, null, null, null]);
const KINDS = ['tremolo', 'chorus', 'flanger', 'phaser', 'wah', 'overdrive', 'delay', 'ring modulator', 'equalizer', 'equalizer', 'equalizer', 'compressor', 'rotary'];
const BACK = { tremolo: 0, pan: 0, chorus: 1, ensemble: 1, flanger: 2, phaser: 3, wah: 4, overdrive: 5, distortion: 5, delay: 6, ring: 7, compressor: 11 };
/** Sounds by the words in their names, for names that the unit does not have. */
const WORDS = [[/harpsi|cembalo/, 'Harpsichord'], [/clav/, 'Clavinet AC'], [/wur/, 'Wurl 140B'], [/fm.*(p|k)|dx/, 'DX Tines'], [/rho|tine|e\.? ?p(iano|no|f)?\b|electric piano|suitcase/, 'Rhod MK I'], [/piano|pno|grand/, 'American Grd'], [/choir|vo(x|ice)|aah/, 'Choir Aahs'], [/string|ensemble/, 'Str Ensemble'], [/brass|horn|trumpet/, 'Brass Section'], [/guitar|gtr/, 'Ac. Guitar'], [/vib/, 'Vibes'], [/marimba/, 'Marimba'], [/bell|glock/, 'Glockenspiel'], [/accord/, 'Accordion'], [/pad/, 'Warm Pad'], [/lead|saw/, 'Saw Lead']];
const soundFor = (word) => { const i = nearestName(word, NAMES); if (i >= 0) return i; const w = WORDS.find(([re]) => re.test(word.toLowerCase())); return w ? NAMES.indexOf(w[1]) : -1; };
const playing = (d) => [0, 1].filter((s) => d[F.SOUND_AT[s] + 2]);
export const category = (d) => { if (d[90]) return 'organ'; const [s] = playing(d); return s === undefined ? 'none' : ['ac-piano', 'el-piano', 'none', 'strings', 'pad', 'none'][d[F.SOUND_AT[s]]] ?? 'none'; };

export function toCommon(d) {
  const effects = {};
  if (d[138]) effects.vibrato = { type: [1, 3, 5].includes(d[140]) ? 'chorus' : 'vibrato', rate: 0.5, level: [0.66, 0.66, 1, 1, 0.33, 0.33][d[140]] ?? 0.66 };
  if (d[141]) effects.rotary = { type: 'rotary', level: 1, rate: d[143] ? 1 : 0.2 };
  for (const [k, b] of Object.entries(F.FX)) if (d[b] && d[b + 1]) { const v = F.effectOf(d, b); effects[k] = { type: KINDS[v], level: unit(d[b + 5]), ...(v === 6 ? { time: Math.min(1, F.TIMES[d[b + 6]] / 1500) } : { rate: unit(d[b + 6]) }) }; }
  if (d[124]) effects.reverb = { type: F.REVERBS[d[125]] ?? F.REVERBS[3], level: unit(d[126]), time: unit(d[127]) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d), voice: { mode: 'poly', octave: 0 },
    osc: [...PITCH(Math.min(10, d[89])).flatMap((s, i) => (s === null ? [] : [{ on: !!d[90] && d[BAR + i] > 0, wave: 'sine', coarse: s, fine: 0, level: unit(d[BAR + i]) }])),
      ...playing(d).map((s) => { const b = F.SOUND_AT[s]; return { on: true, wave: `rom:${F.TIMBRES[Math.min(5, d[b])][1][d[b + 1]] ?? NAMES[0]}`, coarse: 12 * (d[b + 5] - 64), fine: clamp(d[b + 6] - 64, -50, 50), level: unit(d[b + 4]) }; })],
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } }, effects,
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d.slice(F.NAME)), program: toBase64(d) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(); if (c?.extra?.family === FAMILY && c.extra.program) { const d = fromBase64(c.extra.program); if (d.length === F.PROGRAM) { r.mapped.push('the whole program (the same instrument)'); return { data: d, report: tidy(r) }; } }
  const d = F.putName(F.initProgram(), c?.name || 'Program'), all = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), sampled = (o) => /^(rom|sample):/.test(o.wave || ''), bars = Array(9).fill(0); r.mapped.push('Name');
  let far = false, organ = false, s = 0; for (const b of [90, 109, F.SOUND_AT[0] + 2, F.SOUND_AT[1] + 2, 138, 139, 141, 124, ...Object.values(F.FX), ...F.ZONE_AT]) d[b] = 0;
  for (const o of all) {
    const word = String(o.wave || '').replace(/^\w+:/, ''), i = sampled(o) ? soundFor(word) : -1;
    if (sampled(o) && /organ|drawb|b-?3/i.test(word)) { [127, 127, 127].forEach((v, n) => { bars[n] = v; }); organ = far = true; continue; }
    if (i >= 0 && s < 2) { const b = F.SOUND_AT[s++], x = F.SOUNDS[i], oct = Math.round((o.coarse || 0) / 12); F.putTimbre(d, b, x.c, x.i); d[b + 2] = 1; d[b + 4] = clamp(127 * Math.min(1, o.level ?? 1), 0, 127); d[b + 5] = clamp(64 + oct, 60, 68); if (num(o.fine)) d[b + 6] = clamp(64 + o.fine, 14, 114); if (word !== x.name) r.approximated.push(`${word} → ${x.name}`); else r.mapped.push(`Sound ${s}: ${word}`); if (oct * 12 !== (o.coarse || 0)) r.approximated.push('Transpose: whole octaves only'); continue; }
    if (sampled(o) || o.wave === 'noise') { r.dropped.push(o.wave === 'noise' ? 'Noise' : `${word} (${i < 0 ? 'no such sound here' : 'two sounds at most'})`); continue; }
    const semi = num(o.coarse) ? o.coarse : 0, [off, n] = SEMIS.map((p, k) => [Math.abs(p - semi), k]).sort((a, b) => a[0] - b[0])[0]; if (off || o.wave !== 'sine') far = true; bars[n] = Math.max(bars[n], clamp(127 * Math.min(1, o.level ?? 1), 1, 127)); organ = true;
  }
  if (organ) { d[90] = 1; d.set(bars, BAR); (far ? r.approximated : r.mapped).push(far ? 'Oscillators → drawbars (sine tones at fixed pitches)' : 'Drawbars'); }
  const free = ['ifx1', 'ifx2', 'mfx'], source = organ ? 1 : 2;
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const word = e.type || k, t = `${k} ${word}`.toLowerCase(), level = clamp(127 * Math.min(1, e.level), 0, 127), i = /rotary|leslie/.test(t) && !organ ? 12 : BACK[effectKind(word)] ?? BACK[Object.keys(BACK).find((x) => t.includes(x))];
    if (/rotary|leslie/.test(t) && organ) { d[141] = 1; d[143] = num(e.rate) && e.rate > 0.5 ? 1 : 0; r.mapped.push('Rotary'); }
    else if (/vibr/.test(t) && organ && !d[138]) { const deep = clamp(e.level * 3 - 1, 0, 2); d[138] = 1; d[140] = (/chor/.test(word) ? [5, 1, 3] : [4, 0, 2])[deep]; r.mapped.push('Vibrato and chorus'); }
    else if (/reverb|hall|room|plate|spring|church|cathed|shimmer/.test(t) && i !== 6) { const n = nearestName(word, F.REVERBS); d[124] = 1; d[125] = n >= 0 ? n : /room/.test(t) ? 0 : /plate/.test(t) ? 7 : /spring/.test(t) ? 9 : 3; d[126] = level; if (num(e.time)) d[127] = clamp(127 * e.time, 0, 127); (n >= 0 ? r.mapped : r.approximated).push(`Reverb: ${F.REVERBS[d[125]]}`); }
    else if (i !== undefined && free.length) { const b = F.FX[free.shift()]; F.putEffect(d, b, i); d[b] = 1; d[b + 1] = source; if (i !== 11 && i !== 12) { d[b + 5] = level; if (i === 6 && num(e.time)) d[b + 6] = F.TIMES.reduce((best, ms, n) => (Math.abs(ms - e.time * 1500) < Math.abs(F.TIMES[best] - e.time * 1500) ? n : best), 0); else if (num(e.rate) && i < 5) d[b + 6] = clamp(127 * e.rate, 0, 127); } r.approximated.push(`${word} → ${F.EFFECTS[i][0]}`); }
    else r.dropped.push(`Effect ${word}`);
  }
  if (c?.filter) r.dropped.push('Filter'); if (c?.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes'); if (c?.lfo?.length) r.dropped.push('LFOs');
  return { data: d, report: tidy(r) };
}
