// Kawai XD-5 singles and kits <-> the shared model of the Head Library (core/mainlib/common.js). A single: two sources (NORMAL) or four (DOUBLE) as
// oscillators, the envelope of the first one heard, filter 1. A kit: 88 keys with a single of the unit's memory each, which means nothing on other units.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as X from './kawai-xd5-data.js';

const FAMILY = 'kawai-xd5', P = X.singleParams(), half = (v) => (v - 50) / 50, num = (v) => typeof v === 'number' && Number.isFinite(v);
const SYNTH = { sine: 'SINE', saw: 'SAWTOOTH', square: 'SQUARE 1', pulse: 'PULSE', noise: 'WHITE NOISE' }, FEATURE = Object.fromEntries(Object.entries(SYNTH).map(([f, n]) => [n, f])), NEAR = { triangle: 'sine', 'triangle-mod': 'sine' };
const DRUMS = [[/kick|\bbd\b|bass ?dr/i, 'DRY KICK'], [/rim|stick/i, 'X STICK'], [/snare|\bsd\b|\bsn\b/i, 'JAZZ SN'], [/clap/i, 'BOB CLAPS'], [/pedal|foot/i, 'HH FOOT'], [/open|\boh\b/i, 'HH OPEN'], [/hat|\bhh\b|\bch\b/i, 'HH CLOSED'], [/ride|crash|cym/i, 'SIDE CYMBAL'], [/tom/i, 'POWER TOM 12'], [/cow/i, 'COWBELL'], [/conga/i, 'CONGA OPEN'], [/tamb/i, 'TAMBOURINE'], [/shak|marac/i, 'SHAKER 1 SHOT']];
const own = (c, key, size, r) => { if (c?.extra?.family !== FAMILY || !c.extra[key]) return null; const d = fromBase64(c.extra[key]); if (d.length !== size) return null; r.mapped.push('every setting'); return { data: Uint8Array.from(d), report: r }; };
const extra = (key, d) => ({ family: FAMILY, [key]: toBase64(d), match: hashBytes(d.subarray(10)) });

export function singleToCommon(d) {
  const { get } = paramIO(P), osc = (get(d, 'mode') ? [1, 2, 3, 4] : [1, 2]).map((s) => { const n = X.WAVES[get(d, `s${s}.wave`)]; return { wave: FEATURE[n] ?? `rom:${n}`, on: get(d, `on${s}`) === 1, coarse: get(d, `s${s}.coarse`) - 24, fine: get(d, `s${s}.fine`) - 50, level: get(d, `s${s}.level`) / 100 }; });
  const first = osc.findIndex((o) => o.on && o.level > 0) + 1 || 1, S = (k) => get(d, `s${first}.${k}`), F = (k) => get(d, `f1.${k}`);
  return {
    model: COMMON_MODEL, kind: 'patch', name: X.nameOf(d), voice: { mode: get(d, 'poly') === 2 ? 'mono' : 'poly' }, osc, mix: { ring: get(d, 'am12') },
    filter: { type: 'lpf', cutoff: F('cutoff') / 100, resonance: F('resonance') / 7, envDepth: half(F('envDepth')), env: { attack: F('attack') / 100, decay: F('decay') / 100, sustain: Math.max(0, half(F('sustain'))), release: F('release') / 100 } },
    amp: { level: get(d, 'volume') / 100, env: { attack: S('attack') / 100, decay: S('decay') / 100, sustain: S('sustain') / 100, release: S('release') / 100 } },
    velocity: { on: S('velLevel') !== 50 || F('velCutoff') !== 50, depths: { amp: half(S('velLevel')), cutoff: half(F('velCutoff')) } }, extra: extra('single', d),
  };
}
function waveFor(id, what, r) {
  const w = String(id || 'saw'), rom = /^(rom|sample):(.*)$/.exec(w)?.[2];
  if (!rom) { const n = SYNTH[w] ?? SYNTH[NEAR[w] ?? 'saw']; r[SYNTH[w] ? 'mapped' : 'approximated'].push(SYNTH[w] ? `${what} wave` : `${what} wave ${w} -> ${n}`); return X.WAVES.indexOf(n); }
  const same = X.WAVES.indexOf(rom), drum = DRUMS.find(([re]) => re.test(rom))?.[1], i = same >= 0 ? same : drum ? X.WAVES.indexOf(drum) : nearestName(rom, X.WAVES), v = i >= 0 ? i : X.WAVES.indexOf('SAWTOOTH');
  if (same >= 0) r.mapped.push(`${what} wave`); else r.approximated.push(`${what} wave ${rom} -> ${X.WAVES[v]}`); return v;
}
export function singleFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'single', X.SIZES.single, r); if (whole) return whole;
  const d = X.initSingle(), { set } = paramIO(P, r), put = (k, v) => set(d, k, clamp(v, 0, 100)), around = (k, v) => set(d, k, clamp(v * 50, -50, 50) + 50);
  if (c?.name) X.putName(d, [...String(c.name)].filter((x) => x >= ' ' && x <= '~').join('').slice(0, 10));
  const all = (c?.osc || []).filter((o) => o && o.on !== false); if (!all.length) all.push({ wave: 'saw' }); if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s) beyond the four sources`);
  set(d, 'mode', all.length > 2 ? 2 : 0); const a = c?.amp || {}, vel = c?.velocity?.depths || {};
  for (let s = 1; s <= 4; s++) {
    const o = all[s - 1]; set(d, `on${s}`, o ? 1 : 0); if (!o) continue;
    const k = (n) => `s${s}.${n}`, balance = all.length === 2 ? c?.mix?.balance ?? 0 : 0;
    set(d, k('wave'), waveFor(o.wave, `Source ${s}`, r)); if (num(o.coarse)) { set(d, k('coarse'), clamp(o.coarse, -24, 24) + 24); if (Math.abs(o.coarse) > 24) r.approximated.push(`Source ${s}: ${o.coarse} semitones -> 24`); } if (num(o.fine)) set(d, k('fine'), clamp(o.fine, -50, 50) + 50);
    put(k('level'), 100 * (o.level ?? 1) * (s === 1 ? Math.min(1, 1 - balance) : Math.min(1, 1 + balance)));
    if (a.env) for (const n of ['attack', 'decay', 'sustain', 'release']) if (num(a.env[n])) put(k(n), a.env[n] * 100);
    if (num(vel.amp)) around(k('velLevel'), vel.amp);
  }
  r.mapped.push(all.length > 2 ? 'Source mode DOUBLE' : 'Source mode NORMAL'); if (a.env) r.mapped.push('Envelope'); if (num(a.level)) { put('volume', a.level * 100); r.mapped.push('Volume'); }
  const f = c?.filter;
  if (f) {
    const lp = !f.type || /^lp/.test(f.type); if (!lp) r.approximated.push(`Filter ${f.type} -> low pass, open`);
    put('f1.cutoff', lp ? (f.cutoff ?? 1) * 100 : 100); set(d, 'f1.resonance', clamp((f.resonance ?? 0) * 7, 0, 7)); around('f1.envDepth', f.envDepth ?? 0); if (num(vel.cutoff)) around('f1.velCutoff', vel.cutoff);
    if (f.env) { for (const n of ['attack', 'decay', 'release']) if (num(f.env[n])) put(`f1.${n}`, f.env[n] * 100); around('f1.sustain', f.env.sustain ?? 1); } r.mapped.push('Filter 1'); if (f.lfo1 || f.lfo2) r.dropped.push('LFO to filter');
  }
  set(d, 'am12', c?.mix?.ring ? 1 : 0); if (c?.pitch?.lfo1 || c?.pitch?.lfo2) r.dropped.push('Vibrato'); if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope'); if (c?.voice?.portamento?.on) r.dropped.push('Portamento');
  if (c?.voice?.mode) set(d, 'poly', c.voice.mode === 'poly' ? 0 : 2); if (Object.values(c?.effects || {}).some((e) => e?.type && (e.level ?? 1) > 0)) r.dropped.push('Effects (the XD-5 has none)');
  return { data: d, report: tidy(r) };
}

export function kitToCommon(d) {
  const notes = Array.from({ length: X.KEYS }, (_, k) => { const [single, , level, , tune] = d.subarray(X.keyAt(k), X.keyAt(k) + 5); return { note: X.FIRST_KEY + k, name: `Single ${X.slotText(0, single)}`, level: level / 100, fine: tune - 50 }; });
  return { model: COMMON_MODEL, kind: 'rhythm', name: X.nameOf(d), notes, extra: extra('kit', d) };
}
export function kitFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'kit', X.SIZES.kit, r); if (whole) return whole;
  const d = X.initKit(); if (c?.name) X.putName(d, [...String(c.name)].filter((x) => x >= ' ' && x <= '~').join('').slice(0, 10)); let n = 0;
  for (const x of c?.notes || []) { const k = x?.note - X.FIRST_KEY; if (!(k >= 0 && k < X.KEYS)) continue; if (num(x.level)) d[X.keyAt(k) + 2] = clamp(x.level * 100, 0, 100); if (num(x.fine)) d[X.keyAt(k) + 4] = clamp(x.fine, -50, 50) + 50; n++; }
  if (n) r.mapped.push(`${n} key(s): level, tune`); r.dropped.push('The sounds: a kit plays singles of the memory; choose one for each key'); return { data: d, report: tidy(r) };
}
