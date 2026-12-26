// Kijimi programs <-> the shared synth model (core/mainlib/common.js): two oscillators with a morphing waveform, one filter with ADSR2, the volume with ADSR1,
// two LFOs that reach their destinations through buttons. A program comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { PARAMS, initProgram, semitones, detune, stamped } from './black-corporation-kijimi-params.js';
import { PROGRAM } from './black-corporation-kx.js';

export const FAMILY = 'black-corporation-kijimi';
const P = new Map(PARAMS.map((p) => [p.key, p]));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const LFO = ['sine', 'triangle', 'saw', 'saw-down', 'square', 'random'];
const LFO_FROM = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 3, square: 4, pulse: 4, random: 5, 'sample-hold': 5, 'sample-glide': 5 };
const two = (v) => (v - 63.5) / 63.5;
const SIGN = { 1: 0, 2: 1, 0: -1, 3: 1 };
/** The knob value whose text comes nearest. */
const best = (f, want) => { let k = 64; for (let v = 0; v <= 127; v++) if (Math.abs(f(v) - want) < Math.abs(f(k) - want)) k = v; return k; };

export function toCommon(d) {
  const get = (k) => { const p = P.get(k); return p.get ? p.get(d) : d[p.place]; };
  const u = (k) => get(k) / 127;
  const wave = (k) => { const x = u(k); return x < 0.2 ? { wave: 'triangle' } : x < 0.55 ? { wave: 'saw' } : { wave: 'pulse', pulseWidth: 0.5 + 0.4 * Math.max(0, (x - 0.7) / 0.3) }; };
  const third = (a, b) => (get(a) + 2 * get(b)) / 3;
  const fine = detune(get('vco2.detune')) * 100, whole = Math.round(fine / 100);
  const lfo = (n) => ({ wave: LFO[get(`lfo${n}.wave`)] || 'sine', rate: u(`lfo${n}.rate`), fade: get('lfoEnv') & n ? u(`lfo${n}.attack`) : 0 });
  const to = (n, i) => u(`lfo${n}.amount`) * SIGN[get(`lfo${n}.to${i}`)];
  const env = (k) => ({ attack: u(`${k}.a`), decay: u(`${k}.d`), sustain: u(`${k}.s`), release: u(`${k}.r`) });
  const noise = third('noise.third', 'noise.thirds'), sub = u('vco1.sub'), mode = get('mode'), bend = get('bend');
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: mode === 1 ? 'poly' : mode === 2 ? 'unison' : get('monoMode') ? 'mono' : 'legato', portamento: { on: get('glide') > 0, time: u('glideRate') }, bendUp: bend, bendDown: bend, octave: 0 },
    osc: [
      { on: third('vco1.third', 'vco1.thirds') > 0, ...wave('vco1.wave'), coarse: semitones(get('vco1.freq')), fine: 0, level: third('vco1.third', 'vco1.thirds'), sync: get('sync') === 1 },
      { on: get('vco2.level') > 0, ...wave('vco2.wave'), coarse: semitones(get('vco2.freq')) + whole, fine: Math.round(fine - 100 * whole), level: u('vco2.level'), sync: get('sync') === 2 },
      ...(noise > 0 ? [{ on: true, wave: 'noise', level: noise }] : []), ...(sub > 0 ? [{ on: true, wave: 'square', coarse: semitones(get('vco1.freq')) - 12, fine: 0, level: sub }] : []),
    ],
    mix: { crossMod: u('fm.vco') },
    pitch: { lfo1: to(1, 0), lfo2: to(2, 0), envDepth: u('adsr2.amount') * SIGN[get('adsr2.to0')] },
    filter: { type: 'lpf', slope: 24, cutoff: u('vcf.freq'), resonance: u('vcf.reso'), envDepth: two(get('vcf.env')), keyTrack: Math.min(1, get('vcf.key') / 64), lfo1: to(1, 5), lfo2: to(2, 5), env: env('adsr2') },
    amp: { level: 1, lfo1: to(1, 7), lfo2: to(2, 7), env: env('adsr1') },
    lfo: [lfo(1), lfo(2)],
    velocity: { on: get('vel.vca') !== 63 || get('vcf.vel') !== 63, depths: { level: two(get('vel.vca')), cutoff: two(get('vcf.vel')) } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(Uint8Array.from(d)), match: hashBytes(d) },
  };
}

export function fromCommon(cm, base) {
  const r = emptyReport();
  const own = cm?.extra?.family === FAMILY && cm.extra.program ? fromBase64(cm.extra.program) : null;
  if (own?.length === PROGRAM) { r.mapped.push('the whole program (the same instrument)'); return { data: own, report: r }; }
  const d = Uint8Array.from(base?.length === PROGRAM ? base : initProgram());
  const set = (k, v) => { const p = P.get(k); d[p.place] = p.options ? v : clamp(v, p.min, p.max); };
  const part = (k, x, what) => { if (num(x)) { set(k, x * 127); if (what) r.mapped.push(what); } };
  const both = (k, x, what) => { if (num(x)) { set(k, x ? 63.5 + 63.5 * x : 63); if (x && what) r.mapped.push(what); } };

  const all = (cm?.osc || []).filter((o) => o && o.on !== false); const noise = all.find((o) => o.wave === 'noise'); const tones = all.filter((o) => o !== noise);
  const pitch = (o) => (num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0) + (num(o.fine) ? o.fine : 0) / 100 + 12 * (cm.voice?.octave || 0);
  tones.slice(0, 2).forEach((o, i) => {
    const n = i + 1, w = String(o.wave || 'saw'), saw = /saw/.test(w), pulse = /square|pulse/.test(w), tri = /triangle|sine/.test(w);
    set(`vco${n}.wave`, tri ? 0 : pulse ? 88 + (num(o.pulseWidth) ? Math.min(1, Math.abs(o.pulseWidth - 0.5) / 0.4) * 36 : 0) : 42);
    (w === 'saw' || w === 'triangle' || pulse ? r.mapped : r.approximated).push(w === 'saw' || w === 'triangle' || pulse ? `oscillator ${n} wave` : `oscillator ${n} ${w.replace(/^rom:/, '')} → ${tri ? 'triangle' : saw ? 'saw' : 'saw'}`);
    const want = pitch(o), whole = Math.round(want); set(`vco${n}.freq`, best(semitones, whole)); if (n === 2) set('vco2.detune', Math.abs(want - whole) < 0.005 ? 64 : best(detune, want - whole));
    (Math.abs(whole) > 24 || (n === 1 && Math.abs(want - whole) > 0.05) ? r.approximated : r.mapped).push(`oscillator ${n} pitch`);
    if (num(o.level)) { if (n === 2) set('vco2.level', o.level * 127); else { const x = Math.round(3 * clamp(o.level * 100, 0, 100) / 100); set('vco1.third', x & 1); set('vco1.thirds', x >> 1); } (n === 2 ? r.mapped : r.approximated).push(n === 2 ? 'oscillator 2 level' : 'oscillator 1 level: the nearest third'); }
  });
  if (tones.length === 1) set('vco2.level', 0);
  if (tones.length > 2) r.dropped.push(`oscillators 3-${tones.length}`);
  if (noise) { const x = Math.max(1, Math.round(3 * (num(noise.level) ? noise.level : 0.5))); set('noise.third', x & 1); set('noise.thirds', Math.min(1, x >> 1)); r.approximated.push('noise level: the nearest third'); } else if (all.length) { set('noise.third', 0); set('noise.thirds', 0); }
  if (all.length) { const s = tones.slice(0, 2).findIndex((o) => o.sync); set('sync', s + 1); if (s >= 0) r.mapped.push('oscillator sync'); }
  if (cm?.mix) { part('fm.vco', cm.mix.crossMod, cm.mix.crossMod ? 'cross modulation' : ''); if (cm.mix.ring) r.dropped.push('ring modulation'); }

  const f = cm?.filter;
  if (f) {
    part('vcf.freq', f.cutoff, 'cutoff'); part('vcf.reso', f.resonance, 'resonance'); both('vcf.env', f.envDepth, 'filter envelope depth'); if (num(f.keyTrack)) { set('vcf.key', Math.max(0, f.keyTrack) * 64); r.mapped.push('filter key tracking'); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter → low-pass`);
    if (num(f.slope) && f.slope !== 24) r.approximated.push(`${f.slope} dB filter → 24 dB`);
  }
  const env = (k, e, what) => { if (e) { part(`${k}.a`, e.attack); part(`${k}.d`, e.decay); part(`${k}.s`, e.sustain); part(`${k}.r`, e.release); r.mapped.push(what); } };
  env('adsr2', f?.env, 'filter envelope'); env('adsr1', cm?.amp?.env, 'volume envelope');

  // the LFOs: one amount for all destinations
  for (const n of [1, 2]) {
    const l = cm?.lfo?.[n - 1]; const depths = [[0, cm?.pitch?.[`lfo${n}`], 'pitch'], [5, f?.[`lfo${n}`], 'filter'], [7, cm?.amp?.[`lfo${n}`], 'volume']].map(([i, x, what]) => [i, num(x) ? x : 0, what]);
    if (l) { part(`lfo${n}.rate`, l.rate); if (l.wave in LFO_FROM) set(`lfo${n}.wave`, LFO_FROM[l.wave]); r.mapped.push(`LFO ${n}`); if (l.fade) { set('lfoEnv', d[P.get('lfoEnv').place] | n); part(`lfo${n}.attack`, l.fade, `LFO ${n} delay`); } }
    if (!l && !depths.some(([, x]) => x)) continue;
    const top = Math.max(...depths.map(([, x]) => Math.abs(x)));
    for (const [i, x] of depths) set(`lfo${n}.to${i}`, !x ? 1 : x > 0 ? 2 : 0);
    if (depths.some(([i]) => i === 0)) set(`lfo${n}.to1`, d[P.get(`lfo${n}.to0`).place]);
    part(`lfo${n}.amount`, top, top ? `LFO ${n} depth` : ''); if (depths.filter(([, x]) => x && Math.abs(Math.abs(x) - top) > 0.05).length) r.approximated.push(`LFO ${n}: one depth for all destinations`);
  }
  const pe = cm?.pitch?.envDepth;
  if (num(pe)) { for (const i of [0, 1]) set(`adsr2.to${i}`, !pe ? 1 : pe > 0 ? 2 : 0); part('adsr2.amount', Math.abs(pe), pe ? 'pitch envelope depth' : ''); }

  const v = cm?.voice;
  if (v) {
    if (v.mode) { set('mode', v.mode === 'poly' ? 1 : v.mode === 'unison' ? 2 : 0); set('monoMode', v.mode === 'mono' ? 1 : 0); r.mapped.push('voice mode'); }
    if (v.portamento) { set('glide', v.portamento.on ? 1 : 0); part('glideRate', v.portamento.time); r.mapped.push('portamento'); }
    if (v.bendUp >= 1) { set('bend', v.bendUp); r.mapped.push('pitch bend range'); }
  }
  if (cm?.velocity) { const x = cm.velocity.depths || {}; const on = cm.velocity.on !== false; both('vel.vca', on ? x.level ?? undefined : 0, 'velocity to volume'); both('vcf.vel', on ? x.cutoff ?? undefined : 0, 'velocity to filter'); }
  for (const k of Object.keys(cm?.effects || {})) if (cm.effects[k]) r.dropped.push(`${k} effect (the unit has none)`);
  return { data: stamped(d), report: tidy(r) };
}
