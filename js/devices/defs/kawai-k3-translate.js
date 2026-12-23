// Kawai K3 tones and user waves <-> the shared model of the Head Library (core/mainlib/common.js).
//
// Tone: two digital waves, one low-pass filter and one amplifier, each with its ADSR, one LFO, a chorus or delay. MONO
// stacks the voices, so it is the shared model's unison. User wave: its harmonics only mean something on a K3; from
// another sound the first oscillator's plain wave is written as harmonics.
// Both carry their bytes (family "kawai-k3") and come back whole.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, nearestName, tidy, effectKind } from './translate-helpers.js';

const FAMILY = 'kawai-k3';
const SYNTH = { saw: 'Sawtooth', square: 'Square', sine: 'Sine', noise: 'White noise' };
const FEATURE = new Map(Object.entries(SYNTH).map(([f, n]) => [n, f]));
const NEAR = { supersaw: 'saw', 'double-saw': 'saw', ramp: 'saw', juno: 'saw', 'hq-saw': 'saw', 'la-saw': 'saw', feedback: 'saw', xmod: 'saw', pulse: 'square', 'hq-square': 'square', 'la-square': 'square', triangle: 'sine', 'triangle-mod': 'sine' };
const SHAPES = ['triangle', 'saw', 'saw-down', 'square', 'square', 'sample-hold', 'sample-hold'];
const SHAPE_FROM = { triangle: 0, sine: 0, saw: 1, 'saw-up': 1, 'saw-down': 2, square: 3, pulse: 3, random: 5, 'sample-hold': 5, 'sample-glide': 5, noise: 5 };

export function k3Translator({ params, waves, initTone, initWave, waveOf, pairsOf, describe }) {
  const by = new Map(params.map((p) => [p.key, p]));
  const own = (c, key, size, r) => {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const d = fromBase64(c.extra[key]);
    if (d.length !== size) return null;
    r.mapped.push(`all ${size} bytes (K3)`);
    return { data: Uint8Array.from(d), report: r };
  };
  const extra = (key, d) => ({ family: FAMILY, model: 'kawai-k3', [key]: toBase64(d), match: hashBytes(d) });

  function toneToCommon(d) {
    const g = (n) => readParam(d, by.get(typeof n === 'number' ? `p${n}` : n));
    const foot = (g(2) - 1) * 12;
    const osc = (n, coarse, fine) => { const w = g(n); return { wave: FEATURE.get(waves[w]) || (w ? `rom:${waves[w] ?? w}` : 'sine'), on: w !== 0, coarse: foot + coarse, fine }; };
    const fx = g(39);
    return {
      model: COMMON_MODEL, kind: 'patch', name: describe(d),
      voice: { mode: g('mono') ? 'unison' : 'poly', portamento: { on: g('porta') === 1, time: g(3) / 99 }, bendUp: g(5), bendDown: g(5) },
      osc: [osc(1, 0, 0), osc(7, g(8), g(9) * 3)],
      mix: { balance: g(4) / 15 },
      pitch: { lfo1: g(28) / 31, envDepth: g(6) / 31, env: { attack: 0, decay: g(27) / 31 }, target: 'osc1+2' },
      filter: { type: 'lpf', slope: 24, cutoff: g(10) / 99, resonance: g(11) / 31, keyTrack: g(37) / 15, envDepth: g(13) / 31, lfo1: g(29) / 31, env: { attack: g(14) / 31, decay: g(15) / 31, sustain: g(17) / 31, release: g(18) / 31 } },
      amp: { level: g(19) / 31, lfo1: g(30) / 31, env: { attack: g(20) / 31, decay: g(21) / 31, sustain: g(23) / 31, release: g(24) / 31 } },
      lfo: [{ wave: SHAPES[g(25)] ?? 'triangle', rate: g(26) / 99, fade: g(27) / 31 }],
      effects: fx === 7 ? { delay: { type: 'Delay', level: 1 } } : fx ? { modulation: { type: fx === 4 ? 'Tremolo' : 'Chorus', level: 1 } } : {},
      velocity: { on: g(31) > 0 || g(32) > 0, depths: { cutoff: g(31) / 15, amp: g(32) / 15 } },
      extra: extra('tone', d),
    };
  }

  function waveFor(id, what, r) {
    const w = String(id || 'saw');
    const rom = /^(rom|sample):(.*)$/.exec(w);
    if (rom) {
      const i = nearestName(rom[2], waves);
      if (i > 0) { if (waves[i] !== rom[2]) r.approximated.push(`${what} wave ${rom[2]} → ${waves[i]}`); else r.mapped.push(`${what} wave`); return i; }
      r.approximated.push(`${what} wave ${rom[2]} → Sawtooth (no wave of that name)`);
      return waves.indexOf('Sawtooth');
    }
    const f = SYNTH[w] ? w : NEAR[w] || 'saw';
    if (f !== w) r.approximated.push(`${what} wave ${w} → ${SYNTH[f]}`); else r.mapped.push(`${what} wave`);
    return waves.indexOf(SYNTH[f]);
  }

  function toneFromCommon(c, base) {
    const r = emptyReport();
    const same = own(c, 'tone', 34, r);
    if (same) return same;
    const d = Uint8Array.from(base?.length === 34 ? base : initTone());
    const set = (n, v) => writeParam(d, by.get(typeof n === 'number' ? `p${n}` : n), Math.round(v));
    const put = (n, x, top) => { if (typeof x === 'number') set(n, x * top); };
    const env = (e, a, dc, s, rl) => { if (!e) return; put(a, e.attack, 31); put(dc, e.decay, 31); put(s, e.sustain, 31); put(rl, e.release, 31); };
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (!all.length) all.push({ wave: 'saw' });
    if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s) beyond the two`);
    const [a, b] = all;
    set(1, waveFor(a.wave, 'Oscillator 1', r));
    set(7, b ? waveFor(b.wave, 'Oscillator 2', r) : 0);
    // RANGE moves both oscillators by octaves, COARSE the second from the first
    const pitch = (o) => { if (typeof o?.coarse === 'number') return Math.round(o.coarse); if (o?.coarse) r.approximated.push(`Range ${o.coarse} → 0`); return 0; };
    const range = clamp(Math.round(pitch(a) / 12), -1, 1);
    set(2, range + 1);
    if (pitch(a) !== range * 12) r.approximated.push(`Oscillator 1 at ${pitch(a)} semitones → ${range * 12}`);
    const apart = b ? pitch(b) - pitch(a) : 0;
    if (Math.abs(apart) > 24) r.approximated.push(`Oscillator 2 ${apart} semitones away → ${Math.sign(apart) * 24}`);
    set(8, clamp(apart, -24, 24));
    set(9, b ? clamp(((b.fine ?? 0) - (a.fine ?? 0)) / 3, -10, 10) : 0);
    const la = a.level ?? 1, lb = b?.level ?? 1;
    set(4, b ? clamp((c.mix?.balance ?? (lb - la) / Math.max(la, lb, 0.01)) * 15, -15, 15) : -15);
    if (all.some((o) => o.sync)) r.dropped.push('Oscillator sync');
    if (all.some((o) => o.pwmDepth)) r.dropped.push('Pulse width modulation');
    if (c.mix?.ring) r.dropped.push('Ring modulation');
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const p = c.pitch || {};
    set(28, (p.lfo1 ?? 0) * 31);
    set(6, (p.envDepth ?? 0) * 31);
    if (p.envDepth) r.approximated.push('Pitch envelope → AUTO BEND (its time is the LFO delay)');
    const f = c.filter;
    if (f && (!f.type || f.type === 'lpf')) {
      put(10, f.cutoff, 99); put(11, f.resonance, 31); put(37, f.keyTrack, 15); set(29, Math.abs(f.lfo1 ?? 0) * 31); set(13, Math.max(0, f.envDepth ?? 0) * 31);
      if (f.envDepth < 0) r.dropped.push('Negative filter envelope');
      env(f.env, 14, 15, 17, 18); r.mapped.push('Filter');
    } else if (f?.type === 'hpf') { set(10, 99); set(13, 0); put(12, f.cutoff, 31); r.approximated.push('High-pass filter → LOW CUT'); }
    else if (f) { put(10, f.cutoff, 99); r.approximated.push(`Filter ${f.type} → low pass`); }
    const m = c.amp || {};
    put(19, m.level, 31); set(30, Math.abs(m.lfo1 ?? 0) * 31); env(m.env, 20, 21, 23, 24);
    if (m.env) r.mapped.push('Amplifier envelope');
    const l = c.lfo?.[0];
    if (l) {
      if (l.wave && SHAPE_FROM[l.wave] === undefined) r.approximated.push(`LFO 1 ${l.wave} → Triangle`);
      set(25, SHAPE_FROM[l.wave] ?? 0); put(26, l.rate, 99); put(27, l.fade, 31);
      r.mapped.push('LFO 1');
    }
    if (p.envDepth && p.env?.decay !== undefined) put(27, p.env.decay, 31);
    if (p.lfo2 || f?.lfo2 || m.lfo2) r.dropped.push('LFO 2');
    const v = c.velocity;
    if (v) { const on = v.on !== false; set(31, on ? Math.max(0, v.depths?.cutoff ?? v.depths?.filter ?? 0) * 15 : 0); set(32, on ? Math.max(0, v.depths?.amp ?? 0) * 15 : 0); r.mapped.push('Velocity'); }
    const o = c.voice || {};
    if (o.bendUp !== undefined || o.bendDown !== undefined) { set(5, clamp(Math.max(o.bendUp ?? 0, o.bendDown ?? 0), 0, 12)); r.mapped.push('Pitch bend range'); if ((o.bendUp ?? 0) !== (o.bendDown ?? 0)) r.approximated.push('Bend up and down → one range'); }
    if (o.mode) { set('mono', o.mode === 'poly' ? 0 : 1); if (o.mode !== 'poly' && o.mode !== 'unison') r.approximated.push(`${o.mode === 'legato' ? 'Legato' : 'Mono'} → MONO (all voices on one note)`); }
    if (o.portamento) { set('porta', o.portamento.on ? 1 : 0); put(3, o.portamento.time, 99); r.mapped.push('Portamento'); }
    set(39, 0);
    for (const e of Object.values(c.effects || {}).filter((x) => x && typeof x === 'object' && x.type && (x.level ?? 1) > 0)) {
      const to = { chorus: 1, flanger: 2, phaser: 2, rotary: 3, tremolo: 4, delay: 7 }[effectKind(e.type)];
      if (!to) r.dropped.push(`Effect ${e.type}`);
      else if (readParam(d, by.get('p39'))) r.dropped.push(`Effect ${e.type} (the K3 has one at a time)`);
      else { set(39, to); r.approximated.push(`Effect ${e.type} → ${by.get('p39').options[to][1].slice(2)}`); }
    }
    return { data: d, report: tidy(r) };
  }

  // the wave: 32 harmonics
  const SERIES = { sine: (h) => (h === 1 ? 1 : 0), saw: (h) => 1 / h, square: (h) => (h % 2 ? 1 / h : 0), triangle: (h) => (h % 2 ? 1 / (h * h) : 0) };
  const waveToCommon = (d) => ({ model: COMMON_MODEL, kind: 'wave', name: 'User wave', osc: [{ wave: 'rom:User wave', harmonics: pairsOf(d) }], extra: extra('wave', d) });
  function waveFromCommon(c) {
    const r = emptyReport();
    const same = own(c, 'wave', 64, r);
    if (same) return same;
    const w = c?.osc?.find((o) => o && o.on !== false)?.wave;
    const id = SERIES[w] ? w : NEAR[w] && SERIES[NEAR[w]] ? NEAR[w] : null;
    if (!id) { r.dropped.push(`Wave ${w ?? 'none'} (only plain waves can be written as harmonics)`); return { data: initWave(), report: tidy(r) }; }
    const pairs = [];
    for (let h = 1; h <= 128 && pairs.length < 32; h++) { const l = Math.round(SERIES[id](h) * 31); if (l) pairs.push([h, l]); }
    (id === w ? r.mapped : r.approximated).push(id === w ? 'Wave as harmonics' : `Wave ${w} → ${id} harmonics`);
    r.dropped.push('Everything but the first oscillator\'s wave');
    return { data: waveOf(pairs), report: tidy(r) };
  }
  return { toneToCommon, toneFromCommon, waveToCommon, waveFromCommon };
}
