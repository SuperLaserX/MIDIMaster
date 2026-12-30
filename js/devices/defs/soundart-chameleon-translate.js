// Soundart Chameleon: to and from the common form of a sound. Australis is a synthesizer sound, Amp-O-Matic an effect setup.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { AUSTRALIS, AMP, EFX, PREAMPS, PEDALS, POST } from './soundart-chameleon-data.js';

export const FAMILY = 'soundart-chameleon';
const A = Object.fromEntries(AUSTRALIS.map((r) => [r.key, r.at])), M = Object.fromEntries(AMP.map((r) => [r.key, r.at])), num = Number.isFinite, round3 = (v) => Math.round(v * 1000) / 1000;
const exact = (c, program, size, what) => { const x = c?.extra; if (x?.family !== FAMILY || x.program !== program || !x.data) return null; const b = fromBase64(x.data); return b.length === size ? { data: Uint8Array.from(b), report: { ...emptyReport(), mapped: [`${what} (exact)`] } } : null; };

// ------------------------------------------------------------------ Australis
const WAVE = ['sine', 'triangle', 'saw', 'square'], LFO = ['sine', 'triangle', 'saw', 'square', 'sample-hold'], FILTER = ['lpf', 'hpf', 'bpf', 'notch'];
const WAVE_TO = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 2, supersaw: 2, square: 3, pulse: 3 }, LFO_TO = { sine: 0, triangle: 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 };
/** Detune 0-127: the manual gives no unit. Taken as up to half a semitone. */
const CENTS = 50;
export function soundToCommon(d) {
  const g = (k) => d[A[k]], u = (k) => round3(unit(g(k))), b = (k) => round3(bipolar(g(k))), semi = (k) => g(k) - 64, env = (n) => ({ attack: u(`a${n}`), decay: u(`d${n}`), sustain: u(`s${n}`), release: u(`r${n}`) });
  const wave = (k) => WAVE[g(k)] ?? `own:Wave${String(g(k) - 3).padStart(2, '0')}`, osc = [1, 2].map((n) => ({ wave: wave(`wave${n}`), coarse: semi(`pitch${n}`) + semi('transpose'), fine: n === 2 ? Math.round(g('detune2') * CENTS / 127) : 0, level: u(`mix${n}`), ...(g(`wave${n}`) === 3 ? { pulseWidth: u(`pw${n}`) } : {}), ...(n === 2 && g('sync2') ? { sync: true } : {}) }));
  if (g('sub')) osc.push({ wave: 'triangle', coarse: osc[0].coarse - 12, fine: 0, level: u('sub') }); if (g('noise')) osc.push({ wave: 'noise', level: u('noise') });
  const total = g('mix1') + g('mix2'), phaser = g('ctype') === 1, mix = g(phaser ? 'pmix' : 'cmix'), effects = {};
  if (mix) effects.modulation = phaser ? { type: 'PHASER', depth: u('pdepth'), feedback: u('pfeed'), level: u('pmix') } : { type: 'CHORUS', depth: u('cdepth'), feedback: u('cfeed'), level: u('cmix') };
  if (g('send')) effects.delay = { type: 'stereo', time: Math.round(g('etime') * 1354 / 127), feedback: u('efeed'), level: u('send') }; if (g('dcurve')) effects.distortion = { type: `Curve ${g('dcurve')}`, drive: u('dgain'), level: u('dvol') };
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: g('mode') ? (g('trigger') ? 'legato' : 'mono') : g('unison') ? 'unison' : 'poly', portamento: { on: g('porta') > 0, time: u('porta') }, bendUp: Math.abs(semi('bend')), bendDown: Math.abs(semi('bend')) }, osc,
    mix: { balance: total ? round3((g('mix2') - g('mix1')) / total) : 0, crossMod: u('fm'), ring: g('ring') > 0 }, pitch: { lfo1: b('l1.pitch1'), lfo2: b('l2.pitch1'), envDepth: b('fe.pitch1') },
    filter: { type: FILTER[g('ftype1')] ?? 'lpf', cutoff: u('cutoff1'), resonance: u('reso1'), keyTrack: b('ftrack1'), envDepth: round3(u('fenv1') * (g('finv1') ? -1 : 1)), lfo1: b('l1.freq1'), lfo2: b('l2.freq1'), env: env(1) },
    amp: { level: u('volume'), lfo1: b('l1.vol'), lfo2: b('l2.vol'), env: env(2) }, lfo: [1, 2].map((n) => ({ wave: LFO[g(`lwave${n}`)] ?? 'triangle', fade: u(`lfade${n}`) })), effects,
    extra: { family: FAMILY, model: FAMILY, program: 'australis', data: toBase64(d), match: hashBytes(d) },
  };
}
export function soundFromCommon(c, init) {
  const own = exact(c, 'australis', init().length, 'Sound'); if (own) return own;
  const r = emptyReport(), d = init(), put = (k, v) => { d[A[k]] = Math.max(0, Math.min(127, Math.round(v))); }, U = (k, v, what) => { if (num(v)) { put(k, fromUnit(v)); if (what) r.mapped.push(what); } }, B = (k, v, what) => { if (num(v)) { put(k, fromBipolar(v)); if (what && v) r.mapped.push(what); } }, both = (k, v, what) => { B(`${k}1`, v, what); B(`${k}2`, v); };
  const all = (c?.osc ?? []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), osc = all.filter((o) => o.wave !== 'noise');
  put('mix1', 0); put('mix2', 0);
  osc.slice(0, 2).forEach((o, i) => {
    const n = i + 1, w = String(o.wave ?? 'saw'), hit = /^own:Wave(\d+)$/.exec(w), to = hit && c?.extra?.family === FAMILY ? Number(hit[1]) + 3 : WAVE_TO[w]; put(`wave${n}`, to ?? 2); (to === undefined || w === 'supersaw' ? r.approximated : r.mapped).push(`Osc${n}: ${w}${to === undefined || w === 'supersaw' ? ' as Sawtooth' : ''}`);
    const pitch = Number(o.coarse) || 0; put(`pitch${n}`, 64 + Math.max(-64, Math.min(63, pitch))); U(`mix${n}`, o.level ?? 0.8); if (/square|pulse/.test(w)) U(`pw${n}`, o.pulseWidth); if (n === 2) { if (o.sync) put('sync2', 1); if (o.fine) { put('detune2', Math.min(CENTS, Math.abs(o.fine)) * 127 / CENTS); r.approximated.push('Osc2 detune'); } } else if (o.fine) r.dropped.push('Fine tune of Osc1');
  });
  if (!osc.length && !noise) put('mix1', 100); const sub = osc[2]; if (sub) { if (sub.coarse === (osc[0].coarse || 0) - 12) { U('sub', sub.level ?? 0.5); (sub.wave === 'triangle' ? r.mapped : r.approximated).push('Third oscillator as SubOsc'); } else r.dropped.push('Third oscillator'); } if (osc.length > 3) r.dropped.push(`${osc.length - 3} oscillators beyond three`); if (noise) U('noise', noise.level ?? 0.5, 'Noise');
  U('fm', c?.mix?.crossMod, 'FM'); if (c?.mix?.ring) { put('ring', 90); r.approximated.push('Ring modulation'); }
  const p = c?.pitch ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, v = c?.voice ?? {}, fx = c?.effects ?? {};
  both('l1.pitch', p.lfo1, 'Pitch by Lfo1'); both('l2.pitch', p.lfo2, 'Pitch by Lfo2'); both('fe.pitch', p.envDepth, 'Pitch by the filter envelope');
  if (f.type) { const t = FILTER.indexOf(f.type); put('ftype1', Math.max(0, t)); (t < 0 ? r.approximated : r.mapped).push(`Filter ${f.type}${t < 0 ? ' as LowPass' : ''}`); }
  U('cutoff1', f.cutoff, 'Cutoff'); U('reso1', f.resonance, 'Resonance'); B('ftrack1', f.keyTrack, 'Filter key tracking'); if (num(f.envDepth)) { U('fenv1', Math.abs(f.envDepth), 'Filter envelope amount'); put('finv1', f.envDepth < 0 ? 1 : 0); } B('l1.freq1', f.lfo1, 'Filter by Lfo1'); B('l2.freq1', f.lfo2, 'Filter by Lfo2');
  for (const [e, n, what] of [[f.env, 1, 'Filter'], [a.env, 2, 'Amp']]) if (e) for (const [k, t] of [['a', 'attack'], ['d', 'decay'], ['s', 'sustain'], ['r', 'release']]) U(k + n, e[t], `${what} ${t}`);
  U('volume', a.level, 'Volume'); B('l1.vol', a.lfo1, 'Volume by Lfo1'); B('l2.vol', a.lfo2, 'Volume by Lfo2');
  (c?.lfo ?? []).slice(0, 2).forEach((l, i) => { if (!l) return; const n = i + 1, t = LFO_TO[l.wave]; if (l.wave) { put(`lwave${n}`, t ?? 1); (t === undefined ? r.approximated : r.mapped).push(`Lfo${n}: ${l.wave}`); } U(`lfade${n}`, l.fade); if (num(l.rate)) r.dropped.push(`Speed of Lfo${n}: the manual does not give the numbers`); });
  if (v.mode) { put('mode', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0); put('trigger', v.mode === 'legato' ? 1 : 0); put('unison', v.mode === 'unison' ? 1 : 0); r.mapped.push(`Voices: ${v.mode}`); } if (v.portamento) U('porta', v.portamento.on === false ? 0 : v.portamento.time, 'Portamento'); if (num(v.bendUp)) put('bend', 64 + Math.min(63, Math.abs(v.bendUp)));
  const live = (e) => e && (e.level ?? 1) > 0, m = live(fx.modulation) ? fx.modulation : live(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null, used = new Set();
  if (m) { const ph = /phas|vibe/i.test(m.type), k = ph ? 'p' : 'c'; put('ctype', ph ? 1 : 0); U(`${k}mix`, m.level ?? 0.5); U(`${k}depth`, m.depth); U(`${k}feed`, m.feedback); (ph || /chorus/i.test(m.type) ? r.mapped : r.approximated).push(`${m.type} as ${ph ? 'Phaser' : 'Chorus'}`); used.add('modulation').add('chorus'); }
  if (live(fx.delay)) { U('send', Math.max(1 / 127, fx.delay.level ?? 0.4)); if (num(fx.delay.time)) put('etime', (fx.delay.time <= 1 ? fx.delay.time * 1000 : fx.delay.time) * 127 / 1354); U('efeed', fx.delay.feedback); r.mapped.push('Delay'); used.add('delay'); }
  if (live(fx.distortion)) { put('dcurve', 1 + Math.round(9 * (fx.distortion.drive ?? 0.4))); U('dgain', fx.distortion.drive); U('dvol', fx.distortion.level); r.approximated.push('Distortion'); used.add('distortion'); }
  for (const k of Object.keys(fx)) if (live(fx[k]) && !used.has(k)) r.dropped.push(`Effect ${k}`);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ Amp-O-Matic
const slots = [['pa', PEDALS], ['pb', PEDALS], ['f1', POST], ['f2', POST], ['f3', POST]], bytes = (d) => d.slice(0, 2 * EFX);
export function ampToCommon(d) {
  const e = {}, u = (k) => round3(unit(d[M[k]]));
  if (d[M.pre]) e.distortion = { type: PREAMPS[d[M.premodel]] ?? 'JazzClean', drive: u('pre1'), level: u('pre0') };
  for (const [k, types] of slots) {
    if (!d[M[`${k}.on`]]) continue; const t = types[d[M[`${k}.type`]]], level = u(`${k}.wet`), p = (i) => u(`${k}.p${i}`), put = (key, v) => { e[key] ??= { type: t, ...v }; };
    if (t === 'Compressor') put('compressor', { threshold: Math.round(-60 + 60 * p(0)), level }); if (t === 'WahWah') put('wah', { position: p(1), level }); if (t === 'Reverb') put('reverb', { time: p(0), level }); if (t === 'Delay') put('delay', { level });
    if (['Chorus', 'Flanger', 'Phaser', 'Tremolo', 'AutoPan'].includes(t)) put('modulation', { type: t === 'AutoPan' ? 'AUTO PAN' : t.toUpperCase(), rate: p(t === 'Chorus' ? 0 : 1), depth: p(t === 'Chorus' ? 1 : t === 'AutoPan' ? 4 : 3), ...(/Flanger|Phaser/.test(t) ? { feedback: p(4) } : {}), level });
  }
  return { model: COMMON_MODEL, kind: 'effect', effects: e, extra: { family: FAMILY, model: FAMILY, program: 'amp', data: toBase64(bytes(d)), match: hashBytes(bytes(d)) } };
}
export function ampFromCommon(c, init) {
  const own = exact(c, 'amp', 2 * EFX, 'Preset'); if (own) { const d = init(); d.set(own.data); return { data: d, report: own.report }; }
  const r = emptyReport(), d = init(), fx = c?.effects ?? {}, live = (e) => e && (e.level ?? 1) > 0, U = (k, v) => { if (num(v)) d[M[k]] = fromUnit(Math.max(0, Math.min(1, v))); }, used = new Set();
  const load = (k, types, t, e, sets) => { d[M[`${k}.on`]] = 1; d[M[`${k}.type`]] = types.indexOf(t); U(`${k}.wet`, e.level ?? 0.5); sets.forEach(([i, v]) => U(`${k}.p${i}`, v)); };
  if (live(fx.distortion)) { const e = fx.distortion, w = e.drive ?? 0.4, at = PREAMPS.findIndex((t) => t.toLowerCase() === String(e.type).toLowerCase()); d[M.pre] = 1; d[M.premodel] = at >= 0 ? at : w > 0.8 ? 15 : w > 0.55 ? 13 : w > 0.3 ? 11 : 3; U('pre0', e.level ?? 0.6); U('pre1', w); r.approximated.push(`Distortion as ${PREAMPS[d[M.premodel]]}`); used.add('distortion'); }
  if (live(fx.compressor)) { load('pa', PEDALS, 'Compressor', { level: 1 }, [[0, num(fx.compressor.threshold) ? (fx.compressor.threshold + 60) / 60 : undefined]]); r.approximated.push('Compressor in Pedal A'); used.add('compressor'); }
  if (live(fx.wah)) { load('pb', PEDALS, 'WahWah', { level: 1 }, [[1, fx.wah.position]]); r.approximated.push('WahWah in Pedal B'); used.add('wah'); }
  const m = live(fx.modulation) ? fx.modulation : live(fx.chorus) ? { type: 'CHORUS', ...fx.chorus } : null;
  if (m) { const t = String(m.type || ''), to = /flang/i.test(t) ? 'Flanger' : /phas|vibe/i.test(t) ? 'Phaser' : /pan/i.test(t) ? 'AutoPan' : /trem/i.test(t) ? 'Tremolo' : 'Chorus'; load('f1', POST, to, m, to === 'Chorus' ? [[0, m.rate], [1, m.depth]] : [[1, m.rate], [to === 'AutoPan' ? 4 : 3, m.depth], ...(/Flanger|Phaser/.test(to) ? [[4, m.feedback]] : [])]); r.approximated.push(`${t || 'Modulation'} as ${to} in FX 1`); used.add('modulation').add('chorus'); }
  if (live(fx.reverb)) { load('f3', POST, 'Reverb', fx.reverb, [[0, fx.reverb.time]]); r.approximated.push('Reverb in FX 3'); used.add('reverb'); }
  for (const k of Object.keys(fx)) if (live(fx[k]) && !used.has(k)) r.dropped.push(k === 'delay' ? 'Delay: the manual does not give the numbers of its settings' : `Effect ${k}`);
  return { data: d, report: tidy(r) };
}
