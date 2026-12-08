// Dreadbox Nymphes preset <-> the shared synth model (core/mainlib/common.js).
//
// One oscillator per voice whose wave morphs saw (0) - square (0.5) - triangle (1), with pulse width, a sub
// oscillator (a square an octave down) and white noise; a 24 dB low-pass with resonance, key tracking, its envelope
// and LFO 1; a 6 dB high-pass after it; an amplitude envelope; LFO 1 per voice (pitch and cutoff), LFO 2 global; a
// reverb. Every slider value is already 0..1, as the shared model's levels, times and rates are.
//
// The shared model reads: the oscillator (and the sub and noise as oscillators of their own: a square at -12, a
// noise), the filter and its envelope, the amplitude envelope, the pitch LFO and envelope depths, LFO 1 and LFO 2's
// rate, the voice mode and glide, the reverb. The modulation sources' depths and the chords stay in `extra`
// (family "dreadbox-nymphes"): a Nymphes preset comes back exactly.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as N from './dreadbox-nymphes-preset.js';

const FAMILY = 'dreadbox-nymphes';
const LFO_WAVES = ['triangle', 'saw-down', 'saw', 'square', 'sample-hold']; // LFO WAVE from the bottom, five steps
const LFO_FROM = { triangle: 0, sine: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, 'sample-hold': 4, random: 4, 'sample-glide': 4 };
const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
const r3 = (v) => Math.round(v * 1000) / 1000;

export function nymphesTranslator() {
  const f = (d, key) => r3(N.getF(d, key));
  const put = (d, key, v) => { const u = unit(v); if (u !== null) N.setF(d, key, Math.fround(u)); return u !== null; };

  function toCommon(d) {
    const m = (k) => f(d, `main.${k}`);
    const wave = m('wave');
    const mode = N.getI(d, 'voice_mode');
    const legato = !!N.getI(d, 'legato');
    const osc = [{ wave: wave < 0.25 ? 'saw' : wave < 0.75 ? 'square' : 'triangle', pulseWidth: m('pw'), level: m('lvl') }];
    if (m('sub') > 0) osc.push({ wave: 'square', coarse: -12, level: m('sub') });
    if (m('noise') > 0) osc.push({ wave: 'noise', level: m('noise') });
    const lfoWave = Math.min(4, Math.floor(m('lfo_wave') * 5));
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: mode === 0 ? 'poly' : mode === 5 ? (legato ? 'legato' : 'mono') : 'unison', portamento: { on: m('glide') > 0, time: m('glide') } },
      osc,
      pitch: { lfo1: m('osc_lfo'), envDepth: m('osc_eg') },
      filter: { type: 'lpf', slope: 24, cutoff: m('cut'), resonance: m('reson'), keyTrack: m('track'), envDepth: m('cut_eg'), lfo1: m('cut_lfo'),
        env: { attack: m('a1'), decay: m('d1'), sustain: m('s1'), release: m('r1') } },
      amp: { level: f(d, 'amp_level'), env: { attack: m('a2'), decay: m('d2'), sustain: m('s2'), release: m('r2') } },
      lfo: [{ wave: LFO_WAVES[lfoWave], rate: m('lfo_rate'), fade: m('lfo_fade') }, { rate: f(d, 'lfo_2.lfo_rate') }],
      effects: { reverb: { level: f(d, 'reverb.mix'), size: f(d, 'reverb.size'), decay: f(d, 'reverb.decay') } },
      extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.preset) {
      const src = fromBase64(c.extra.preset);
      d.set(src.subarray(0, d.length));
      r.mapped.push('the whole preset (same family)');
      return { data: d, report: r };
    }
    const M = (k, v, what) => { if (put(d, `main.${k}`, v)) r.mapped.push(what); };
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    const main = oscs.find((o) => o.wave !== 'noise' && !(o.coarse === -12 && o !== oscs[0])) || oscs[0];
    if (main) {
      const w = String(main.wave || 'saw');
      const at = { saw: 0, supersaw: 0, square: 0.5, pulse: 0.5, triangle: 1, sine: 1 }[w];
      if (at !== undefined) M('wave', at, `wave ${w}`);
      else { M('wave', 0, 'wave'); r.approximated.push(`wave ${w} → saw`); }
      if (w === 'sine') r.approximated.push('sine → triangle');
      M('pw', main.pulseWidth, 'pulse width');
      M('lvl', main.level ?? 1, 'oscillator level');
      if (main.coarse && main.coarse !== 0) r.dropped.push(`oscillator transpose ${main.coarse} (the Nymphes has none)`);
    }
    const sub = oscs.find((o) => o !== main && o.coarse === -12 && /square|pulse|saw/.test(String(o.wave)));
    M('sub', sub ? sub.level ?? 1 : 0, 'sub oscillator');
    const noise = oscs.find((o) => o.wave === 'noise');
    M('noise', noise ? noise.level ?? 1 : 0, 'noise');
    const rest = oscs.filter((o) => o !== main && o !== sub && o !== noise);
    if (rest.length) r.dropped.push(`${rest.length} oscillator(s) beyond one (with its sub and noise)`);
    if (c.mix?.balance != null && rest.length) r.dropped.push('oscillator balance');
    const flt = c.filter || {};
    if (flt.type && flt.type !== 'lpf') r.approximated.push(`${flt.type} filter → the low-pass`);
    M('cut', flt.cutoff, 'cutoff');
    M('reson', flt.resonance, 'resonance');
    M('track', flt.keyTrack, 'key tracking');
    M('cut_eg', flt.envDepth != null ? Math.abs(flt.envDepth) : null, 'filter envelope depth');
    if (flt.envDepth < 0) r.approximated.push('negative filter envelope depth (the Nymphes envelopes are unipolar)');
    M('cut_lfo', flt.lfo1 != null ? Math.abs(flt.lfo1) : null, 'filter LFO');
    const fe = flt.env || {};
    M('a1', fe.attack, 'filter attack'); M('d1', fe.decay, 'filter decay'); M('s1', fe.sustain, 'filter sustain'); M('r1', fe.release, 'filter release');
    const amp = c.amp || {};
    if (put(d, 'amp_level', amp.level)) r.mapped.push('level');
    const ae = amp.env || {};
    M('a2', ae.attack, 'amp attack'); M('d2', ae.decay, 'amp decay'); M('s2', ae.sustain, 'amp sustain'); M('r2', ae.release, 'amp release');
    const pitch = c.pitch || {};
    M('osc_lfo', pitch.lfo1 != null ? Math.abs(pitch.lfo1) : null, 'pitch LFO');
    M('osc_eg', pitch.envDepth != null ? Math.abs(pitch.envDepth) : null, 'pitch envelope depth');
    const v = c.voice || {};
    if (v.mode) {
      const mode = { poly: 0, mono: 5, legato: 5, unison: 1 }[v.mode];
      if (mode !== undefined) { N.setI(d, 'voice_mode', mode); N.setI(d, 'legato', v.mode === 'legato' ? 1 : 0); r.mapped.push(`voice mode ${v.mode}`); }
    }
    if (v.portamento) M('glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
    const [l1, l2] = c.lfo || [];
    if (l1) {
      M('lfo_rate', l1.rate, 'LFO 1 rate');
      if (l1.wave != null) {
        const k = LFO_FROM[l1.wave];
        if (k !== undefined) M('lfo_wave', (k + 0.5) / 5, `LFO 1 ${l1.wave}`);
        else r.dropped.push(`LFO wave ${l1.wave}`);
      }
      M('lfo_fade', l1.fade, 'LFO 1 fade');
    }
    if (l2?.rate != null && put(d, 'lfo_2.lfo_rate', l2.rate)) r.mapped.push('LFO 2 rate');
    const rev = c.effects?.reverb;
    if (rev) {
      if (put(d, 'reverb.mix', rev.level)) r.mapped.push('reverb level');
      put(d, 'reverb.size', rev.size);
      put(d, 'reverb.decay', rev.decay);
    }
    if (c.effects?.delay?.level) r.dropped.push('delay (the Nymphes has a reverb only)');
    if (c.effects?.modulation?.level) r.dropped.push('modulation effect');
    return { data: d, report: tidy(r) };
  }

  return { toCommon, fromCommon };
}
