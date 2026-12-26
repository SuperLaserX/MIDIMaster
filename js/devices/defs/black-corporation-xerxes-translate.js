// Xerxes programs <-> the shared synth model (core/mainlib/common.js): two oscillators with noise and ring modulation, one filter of four types, two envelopes,
// two LFOs that reach their destinations through buttons, portamento and a chorus. A program comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { PARAMS, initProgram, semis, SEMIS, centre, stored } from './black-corporation-xerxes-params.js';
import { PROGRAM } from './black-corporation-kx.js';

export const FAMILY = 'black-corporation-xerxes';
const P = new Map(PARAMS.map((p) => [p.key, p]));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const LFO = ['sine', 'triangle', 'saw-down', 'saw', 'square', 'random'];
const LFO_FROM = { sine: 0, triangle: 1, 'saw-down': 2, saw: 3, 'saw-up': 3, square: 4, pulse: 4, random: 5, 'sample-hold': 5, 'sample-glide': 5 };
const WAVE = ['triangle', 'saw', 'square', 'pulse'];
const FILTERS = [['lpf', 24], ['bpf', 6], ['bpf', 12], ['hpf', 12]];
const best = (f, want) => { let k = 64; for (let v = 0; v <= 127; v++) if (Math.abs(f(v) - want) < Math.abs(f(k) - want)) k = v; return k; };
const has = (v, bit) => (v & bit ? 1 : 0);

export function toCommon(d) {
  const get = (k) => { const p = P.get(k); return p.get ? p.get(d) : d[p.place]; };
  const u = (k) => get(k) / 127; const two = (k) => centre(get(k));
  const osc = (n) => { const w = WAVE[get(`osc${n}.wave`)] || 'saw'; return { on: get(`osc${n}.level`) > 0, wave: w, ...(w === 'pulse' ? { pulseWidth: u(`osc${n}.pw`), pwmDepth: Math.max(to(1, 'toPw', n), to(2, 'toPw', n)) } : {}), coarse: 12 * (get(`osc${n}.octave`) - 1) + semis(SEMIS)(get(`osc${n}.transpose`)), fine: n === 2 ? Math.round(100 * two('detune')) : 0, level: u(`osc${n}.level`), sync: n === 2 && get('sync') > 0 }; };
  const [type, slope] = FILTERS[get('vcf.type')] || FILTERS[0];
  const lfo = (n) => ({ wave: LFO[get(`lfo${n}.wave`)] || 'sine', rate: u(`lfo${n}.rate`), fade: u(`lfo${n}.delay`) });
  const to = (n, key, bit) => u(`lfo${n}.depth`) * has(get(`lfo${n}.${key}`), bit);
  const env = (k) => ({ attack: u(`${k}.a`), decay: u(`${k}.d`), sustain: u(`${k}.s`), release: get('release') ? u(`${k}.r`) : 0 });
  const mode = get('mode'), bend = get('bend'), noise = get('noise');
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: mode === 1 ? 'poly' : mode === 2 ? 'unison' : get('monoMode') === 1 ? 'mono' : 'legato', portamento: { on: get('glide.mode') > 0, time: u('glide.speed') }, bendUp: bend, bendDown: bend, octave: 0 },
    osc: [osc(1), osc(2), ...(noise < 2 && get('noiseLevel') ? [{ on: true, wave: 'noise', level: u('noiseLevel') }] : [])],
    mix: { ring: get('osc1.ring') || get('osc2.ring') ? 1 : 0, crossMod: 0 },
    pitch: { lfo1: Math.max(to(1, 'toOsc', 1), to(1, 'toOsc', 2)), lfo2: Math.max(to(2, 'toOsc', 1), to(2, 'toOsc', 2)) },
    filter: { type, slope, cutoff: u('vcf.freq'), resonance: u('vcf.reso'), envDepth: two('vcf.env'), keyTrack: Math.max(0, two('vcf.key')), lfo1: to(1, 'toVc', 1), lfo2: to(2, 'toVc', 1), env: env('env1') },
    amp: { level: 1, lfo1: to(1, 'toVc', 2), lfo2: to(2, 'toVc', 2), env: env('env2') },
    lfo: [lfo(1), lfo(2)],
    velocity: { on: two('vel.vca') !== 0 || two('vel.vcf') !== 0, depths: { level: two('vel.vca'), cutoff: two('vel.vcf') } },
    ...(get('chorus') ? { effects: { chorus: { type: 'chorus', level: 0.5, rate: [0.2, 0.3, 0.7][get('chorus') - 1] } } } : {}),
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
  const both = (k, x, what) => { if (num(x)) { set(k, best(centre, clamp(x * 100, -100, 100) / 100)); if (x && what) r.mapped.push(what); } };

  const all = (cm?.osc || []).filter((o) => o && o.on !== false); const noise = all.find((o) => o.wave === 'noise'); const tones = all.filter((o) => o !== noise);
  const pitch = (o) => (num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0) + (num(o.fine) ? o.fine : 0) / 100 + 12 * (cm.voice?.octave || 0);
  tones.slice(0, 2).forEach((o, i) => {
    const n = i + 1, w = String(o.wave || 'saw'); const exact = WAVE.indexOf(w); const near = exact >= 0 ? exact : /sine/.test(w) ? 0 : /square|pulse/.test(w) ? 2 : 1;
    const width = num(o.pulseWidth) ? o.pulseWidth : 0.5; const wave = near === 3 || (near === 2 && Math.abs(width - 0.5) > 0.02) ? 3 : near; set(`osc${n}.wave`, wave); if (wave === 3) set(`osc${n}.pw`, width * 127);
    (exact >= 0 ? r.mapped : r.approximated).push(exact >= 0 ? `oscillator ${n} wave` : `oscillator ${n} ${w.replace(/^rom:/, '')} → ${WAVE[near]}`);
    const want = pitch(o); let whole = Math.round(want); const octave = clamp(Math.round(whole / 12) + 1, 0, 4), rest = whole - 12 * (octave - 1); set(`osc${n}.octave`, octave);
    const step = clamp(rest, -7, 7); whole = 12 * (octave - 1) + step; set(`osc${n}.transpose`, step ? best(semis(SEMIS), step) : 64);
    const fine = want - whole; if (n === 2) set('detune', Math.abs(fine) < 0.005 ? 64 : best(centre, fine));
    ((n === 1 && Math.abs(fine) > 0.05) || Math.abs(fine) > 1 ? r.approximated : r.mapped).push(`oscillator ${n} pitch`);
    part(`osc${n}.level`, o.level, `oscillator ${n} level`);
  });
  if (tones.length === 1) set('osc2.level', 0);
  if (tones.length > 2) r.dropped.push(`oscillators 3-${tones.length}`);
  if (noise) { set('noise', 1); part('noiseLevel', num(noise.level) ? noise.level : 0.5, 'noise'); } else if (all.length) set('noise', 2);
  if (all.length) { const s = tones.slice(0, 2).findIndex((o) => o.sync); set('sync', s >= 0 ? 1 : 0); if (s >= 0) (s === 1 ? r.mapped : r.approximated).push(s === 1 ? 'oscillator sync' : 'oscillator sync: oscillator 2 follows oscillator 1'); }
  if (cm?.mix) { set('osc1.ring', 0); set('osc2.ring', cm.mix.ring ? 1 : 0); if (cm.mix.ring) r.approximated.push('ring modulation: on or off'); if (cm.mix.crossMod) r.dropped.push('cross modulation'); }

  const f = cm?.filter;
  if (f) {
    const same = FILTERS.map((x, i) => [i, x]).filter(([, x]) => x[0] === f.type); const slope = num(f.slope) ? f.slope : same[0]?.[1][1] ?? 24;
    const i = same.length ? same.reduce((a, b) => (Math.abs(b[1][1] - slope) < Math.abs(a[1][1] - slope) ? b : a))[0] : 0; set('vcf.type', i);
    if (f.type) (same.length ? r.mapped : r.approximated).push(same.length ? 'filter type' : `${f.type} filter → low-pass`);
    if (num(f.slope) && f.slope !== FILTERS[i][1]) r.approximated.push(`${f.slope} dB filter → ${FILTERS[i][1]} dB`);
    part('vcf.freq', f.cutoff, 'cutoff'); part('vcf.reso', f.resonance, 'resonance'); both('vcf.env', f.envDepth, 'filter envelope depth'); both('vcf.key', f.keyTrack, 'filter key tracking');
  }
  const env = (k, e, what) => { if (e) { part(`${k}.a`, e.attack); part(`${k}.d`, e.decay); part(`${k}.s`, e.sustain); part(`${k}.r`, e.release); set('release', 1); r.mapped.push(what); } };
  env('env1', f?.env, 'filter envelope'); env('env2', cm?.amp?.env, 'volume envelope');

  // the LFOs: one depth for all destinations, upwards only
  for (const n of [1, 2]) {
    const l = cm?.lfo?.[n - 1]; const at = (x) => (num(x) ? x : 0); const p = at(cm?.pitch?.[`lfo${n}`]), c = at(f?.[`lfo${n}`]), a = at(cm?.amp?.[`lfo${n}`]), w = n === 1 ? Math.max(0, ...tones.slice(0, 2).map((o) => at(o.pwmDepth))) : 0; const depths = [p, c, a, w];
    if (l) { part(`lfo${n}.rate`, l.rate); if (l.wave in LFO_FROM) set(`lfo${n}.wave`, LFO_FROM[l.wave]); part(`lfo${n}.delay`, l.fade || 0); r.mapped.push(`LFO ${n}`); }
    if (!l && !depths.some(Boolean)) continue;
    const top = Math.max(...depths.map(Math.abs)); set(`lfo${n}.toOsc`, p ? 3 : 0); set(`lfo${n}.toVc`, (c ? 1 : 0) | (a ? 2 : 0)); set(`lfo${n}.toPw`, w ? (tones[0]?.pwmDepth ? 1 : 0) | (tones[1]?.pwmDepth ? 2 : 0) : 0); part(`lfo${n}.depth`, top, top ? `LFO ${n} depth` : '');
    if (depths.some((x) => x && Math.abs(Math.abs(x) - top) > 0.05)) r.approximated.push(`LFO ${n}: one depth for all destinations`);
  }
  if (cm?.pitch?.envDepth) r.dropped.push('pitch envelope');

  const v = cm?.voice;
  if (v) {
    if (v.mode) { set('mode', v.mode === 'poly' ? 1 : v.mode === 'unison' ? 2 : 0); set('monoMode', v.mode === 'mono' ? 1 : 0); r.mapped.push('voice mode'); }
    if (v.portamento) { set('glide.mode', v.portamento.on ? 1 : 0); set('glide.on', 0); set('glide.osc', 3); part('glide.speed', v.portamento.time); r.mapped.push('portamento'); }
    if (v.bendUp >= 1) { set('bend', v.bendUp); r.mapped.push('pitch bend range'); }
  }
  if (cm?.velocity) { const x = cm.velocity.depths || {}; const on = cm.velocity.on !== false; both('vel.vca', on ? x.level ?? undefined : 0, 'velocity to volume'); both('vel.vcf', on ? x.cutoff ?? undefined : 0, 'velocity to filter'); if (on && x.level) set('vcaLevel', 7); }
  const fx = cm?.effects || {}; if ('effects' in (cm || {})) { set('chorus', fx.chorus ? 1 : 0); if (fx.chorus) r.approximated.push('chorus: the unit has three fixed ones'); }
  for (const k of Object.keys(fx)) if (fx[k] && k !== 'chorus') r.dropped.push(`${k} effect (the unit has only a chorus)`);
  return { data: stored(d), report: tidy(r) };
}
