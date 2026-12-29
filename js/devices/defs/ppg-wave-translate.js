// Programs of the PPG Wave 2.2, 2.3 and EVU to and from the common sound format. The three hold the same 51 bytes, so between them a sound is exact.
// Group A is the sound; group B is told as two more oscillators where the keyboard mode plays both on one key.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { adsr, clamp, hashBytes, paramIO, tidy } from './translate-helpers.js';
import * as P from './ppg-wave-data.js';

export const FAMILY = 'ppg-wave';
const BENDS = [2, 4, 7, 12], DETUNES = [[0, 0], [0, 3], [0, 6], [0, 10], [0, 16], [7, 0], [12, 0], [24, 0]], SHAPES = ['triangle', 'saw', 'saw-down', 'square']; // (the cents are ours: the manual gives words)
const NAMED = { ...P.FIXED, sine: 60, supersaw: 63, 'triangle-mod': 60, feedback: 63 }, FIXED = Object.fromEntries(Object.entries(P.FIXED).map(([k, v]) => [v, k]));
const num = (v) => Number.isFinite(v), wrap = (v) => ((v % 64) + 64) % 64;

export function programToCommon(L, d) {
  const { get } = paramIO(P.programParams), table = `rom:PPG wavetable ${P.two(get(d, 'wavetable'))}`;
  const side = (s) => {
    const v = (k) => get(d, `${s}_${k}`), u = (k, m) => v(k) / m, on = u('loudness', 31), [up, cents] = DETUNES[v('detune')], still = !v('env1Waves') && !v('mw') && !v('tw') && !v('kw') && !v('uw');
    const osc = (pos, coarse, fine) => ({ wave: (still && FIXED[pos]) || table, coarse, fine, level: on, control1: pos / 63 });
    return { v, u, list: on ? [osc(v('wavesOsc'), v('semi1'), 0), ...(v('sw') === 3 ? [] : [osc(v('sw') === 0 ? wrap(v('wavesOsc') + v('wavesSub')) : v('wavesSub'), v('semi1') + up, cents)])] : [] };
  };
  const a = side('a'), { v, u } = a, both = [1, 2, 3].includes(get(d, 'keyboard')), eg = (n) => adsr(u(`attack${n}`, 15), u(`decay${n}`, 31), u(`sustain${n}`, 63), u(`release${n}`, 31)), wheel = u('wheel', 31), bend = [1, 5, 6].includes(v('bd')) ? BENDS[v('bi')] : 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: get(d, 'keyboard') === 3 ? 'mono' : 'poly', bendUp: bend, bendDown: bend }, osc: [...a.list, ...(both ? side('b').list : [])],
    pitch: { lfo1: v('mo') ? wheel : 0, ...(v('eo') ? { envDepth: (v('env3Att') - 16) / 16, env: { attack: u('attack3', 15), decay: u('decay3', 31) } } : {}) },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff', 63), resonance: u('emphasis', 15), keyTrack: Math.min(1, v('kf') / 3), envDepth: u('env1Vcf', 31), lfo1: v('mf') ? wheel : 0, env: eg(1) },
    amp: { level: u('loudness', 31), lfo1: v('ml') ? 0.5 : 0, env: eg(2) },
    lfo: [{ wave: SHAPES[v('shape')], rate: u('rate', 31), fade: u('delay', 15) }],
    velocity: { on: !!(v('vl') || v('vf')), depths: { ...(v('vl') ? { 'amp level': 1 } : {}), ...(v('vf') ? { 'filter cutoff': 1 } : {}) } },
    extra: { family: FAMILY, model: L.key, program: toBase64(d), match: hashBytes(d) },
  };
}

export function programFromCommon(L, c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === P.ONE) { r.mapped.push('the whole program (the same settings)'); return { data: Uint8Array.from(mine), report: r }; }
  const d = P.setLayers(Uint8Array.from(base), { kw: 0, mw: 0, tw: 0, uw: 0, env1Waves: 0, ms: 0, es: 0, eo: 0, wavesSub: 0, vl: 0, vf: 0, tf: 0, tl: 0, tm: 0, kl: 4 }), { set } = paramIO(P.programParams, r);
  const each = (k, v, what) => { set(d, `a_${k}`, v, what); set(d, `b_${k}`, v); }, u = (k, v, m, what) => { if (num(v)) each(k, clamp(m * v, 0, m), what); };
  const oscs = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), tuned = oscs.filter((o) => o.wave !== 'noise');
  if (tuned.length < oscs.length) r.dropped.push('noise (no noise oscillator)');
  if (tuned.length > 4) r.dropped.push(`${tuned.length - 4} more oscillator${tuned.length > 5 ? 's' : ''}`);
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  const list = tuned.slice(0, 4).sort((a, b) => pitchOf(a) - pitchOf(b)), four = list.length > 2 && c.voice?.mode !== 'unison';
  // the table: that of the first oscillator with a table of the PPG's; the fixed waves are in every table
  const own = list.map((o) => /^rom:PPG wavetable (\d+)/.exec(o.wave)?.[1]).find((x) => x !== undefined); if (own !== undefined) set(d, 'wavetable', clamp(own, 0, 31), 'the wavetable');
  const place = (o) => {
    if (/^rom:PPG wavetable/.test(o.wave)) return clamp(63 * (o.control1 ?? 0), 0, 63);
    const w = NAMED[o.wave] ?? (/square|pulse/.test(o.wave) ? P.FIXED.square : /sine|triangle/.test(o.wave) ? P.FIXED.triangle : P.FIXED.saw);
    if (P.FIXED[o.wave] === undefined) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${{ 60: 'triangle', 61: 'pulse', 62: 'square', 63: 'sawtooth' }[w]}`); else r.mapped.push('oscillator waveforms');
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
    return w;
  };
  const group = (s, [one, two], loud) => {
    const low = Math.round(pitchOf(one)), at = clamp(low, 0, 63);
    P.upTo(8).forEach((k) => set(d, `${s}_semi${k + 1}`, at, 'oscillator pitch')); if (low < 0) r.approximated.push('pitches below the key (the unit only tunes upwards)');
    set(d, `${s}_wavesOsc`, place(one));
    if (two) {
      const apart = pitchOf(two) - pitchOf(one), best = DETUNES.map(([a, b]) => a + b / 100).reduce((x, y, i, all) => (Math.abs(y - apart) < Math.abs(all[x] - apart) ? i : x), 0);
      set(d, `${s}_detune`, best, 'detune'); if (Math.abs(DETUNES[best][0] + DETUNES[best][1] / 100 - apart) > 0.1) r.approximated.push('the pitch of the sub oscillator: the nearest of 8');
      set(d, `${s}_sw`, 1); set(d, `${s}_wavesSub`, place(two));
    } else { set(d, `${s}_sw`, 3); set(d, `${s}_detune`, 0); }
    set(d, `${s}_loudness`, clamp(31 * loud, 0, 31), 'levels');
  };
  const level = (o) => (o.level ?? 1) * (c.amp?.level ?? 1);
  if (list.length) { group('a', list.slice(0, 2), Math.max(...list.slice(0, 2).map(level))); if (four) group('b', list.slice(2, 4), Math.max(...list.slice(2, 4).map(level))); else group('b', list.slice(0, 2), Math.max(...list.slice(0, 2).map(level))); }
  set(d, 'keyboard', c.voice?.mode && c.voice.mode !== 'poly' ? 3 : four ? 1 : 0, 'voices'); if (four) r.approximated.push('four oscillators: 4 voices');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation'); if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (num(c.voice?.bendUp)) { each('bi', BENDS.reduce((x, y, i) => (Math.abs(y - c.voice.bendUp) < Math.abs(BENDS[x] - c.voice.bendUp) ? i : x), 0), 'bend range'); each('bd', c.voice.bendUp ? 1 : 0); }
  const eg = (n, x, what) => { if (!x) return; u(`attack${n}`, x.attack, 15, what); u(`decay${n}`, x.decay, 31); u(`sustain${n}`, x.sustain, 63); u(`release${n}`, x.release, 31); };
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 63, 'filter cutoff'); u('emphasis', f.resonance, 15, 'resonance'); if (num(f.keyTrack)) each('kf', clamp(3 * f.keyTrack, 0, 7), 'filter key follow'); u('env1Vcf', Math.max(0, f.envDepth ?? 0), 31, 'filter envelope depth'); eg(1, f.env, 'filter envelope');
    if (f.envDepth < 0) r.dropped.push('the inverted filter envelope'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  eg(2, c.amp?.env, 'amplifier envelope');
  if (c.pitch?.envDepth) { each('env3Att', clamp(16 + 16 * c.pitch.envDepth, 0, 31), 'pitch envelope'); each('eo', 1); each('es', 1); u('attack3', c.pitch.env?.attack ?? 0, 15); u('decay3', c.pitch.env?.decay ?? 0.3, 31); }
  const sum = (k) => Math.abs(c.pitch?.[k] || 0) + Math.abs(f?.[k] || 0) + Math.abs(c.amp?.[k] || 0), second = sum('lfo2') > sum('lfo1'), k = second ? 'lfo2' : 'lfo1', l = c.lfo?.[second ? 1 : 0] || c.lfo?.[0];
  const pd = Math.abs(c.pitch?.[k] || 0), fd = Math.abs(f?.[k] || 0); each('mo', pd ? 1 : 0); each('ms', pd ? 1 : 0); each('mf', fd ? 1 : 0); each('ml', c.amp?.[k] ? 1 : 0); u('wheel', Math.max(pd, fd), 31, pd || fd ? 'LFO depth' : undefined);
  if (pd && fd && Math.abs(pd - fd) > 0.05) r.approximated.push('one LFO depth for pitch and filter');
  if (sum(second ? 'lfo1' : 'lfo2')) r.dropped.push('the second LFO (the unit has one)');
  if (l) { u('rate', l.rate, 31, 'LFO speed'); u('delay', l.fade ?? 0, 15); const w = SHAPES.indexOf(l.wave); if (l.wave) each('shape', w < 0 ? 0 : w, w < 0 ? undefined : 'LFO waveform'); if (l.wave && w < 0) r.approximated.push(`LFO waveform ${l.wave} as triangle`); }
  if (c.tone) r.dropped.push('bass and treble'); for (const [key, e] of Object.entries(c.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  if (c.velocity && c.velocity.on !== false && Object.values(c.velocity.depths || {}).some(Boolean)) { const on = Object.entries(c.velocity.depths).filter(([, v]) => v).map(([n]) => n); each('vl', on.some((n) => /amp|level|loud/.test(n)) ? 1 : 0); each('vf', on.some((n) => /filter|cutoff/.test(n)) ? 1 : 0, 'velocity'); r.approximated.push('velocity: on or off only'); }
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidy(r) };
}
