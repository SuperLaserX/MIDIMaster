// Dreadbox Typhon preset <-> the shared synth model (core/mainlib/common.js).
//
// Two analog VCOs whose waveform, level and routing are one WAVE knob, VCO 2 tuned by TUNE 2; a 24 dB low-pass with
// resonance, key tracking, FFM and its envelope; an amp envelope (both scaled by a TIME knob); glide; three
// modulators (envelope / LFO / random / step sequencer, 13 destination levels each); FX1 distortion, FX2 chorus /
// ensemble / flanger / phaser / pitch shifter, FX3 delay / ping pong / reverbs; a note sequencer. Every knob and
// slider value is 0..1, as the shared model's levels, times and rates are.
//
// The shared model reads: the oscillators (VCO 1 and VCO 2, VCO 2's offset), the filter and its envelope, the amp
// envelope, glide and legato, the first modulator in LFO mode as LFO 1 (with its pitch and cutoff depths), the
// effects (distortion, chorus / flanger / phaser, delay, reverb). Everything else stays in `extra` (family
// "dreadbox-typhon"): a Typhon preset comes back exactly.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as T from './dreadbox-typhon-preset.js';

const FAMILY = 'dreadbox-typhon';
const unit = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
const r3 = (v) => Math.round(v * 1000) / 1000;
const LFO_WAVES = ['triangle', 'square', 'pulse', 'trapezoid', 'saw-down']; // WAVE from the bottom (the manual's order)
const LFO_FROM = { triangle: 0, sine: 0, square: 1, pulse: 2, 'saw-down': 4, saw: 4, 'saw-up': 4, random: 4, 'sample-hold': 4 };

export function typhonTranslator() {
  const g = (d, key) => r3(T.get(d, key));
  const put = (d, key, v) => { const u = unit(v); if (u !== null) T.set(d, key, Math.fround(u)); return u !== null; };

  function toCommon(d) {
    const env = (m) => ({ attack: g(d, `${m}.input_attack`), decay: g(d, `${m}.input_decay`), sustain: g(d, `${m}.input_sustain`), release: g(d, `${m}.input_release`) });
    const lfoMod = [1, 2, 3].find((m) => T.get(d, `modulator${m}.mode`) === 1);
    const lfo = [];
    const pitch = {};
    let filterLfo = null;
    if (lfoMod) {
      const M = `modulator${lfoMod}`;
      lfo.push({ wave: LFO_WAVES[Math.min(4, Math.floor(g(d, `${M}.input_lfo_wave`) * 5))], rate: g(d, `${M}.input_lfo_rate`), fade: g(d, `${M}.input_lfo_fade`) });
      pitch.lfo1 = g(d, `${M}.destination_inputs.vco_pitch`);
      filterLfo = g(d, `${M}.destination_inputs.vcf_lp_cut`);
    }
    const effects = {};
    const fx1 = T.get(d, 'fx1.type');
    if (g(d, 'fx1.input_mix') > 0) effects.distortion = { level: g(d, 'fx1.input_mix'), drive: g(d, fx1 === 1 ? 'fx1.input_decimator_rate' : 'fx1.input_distortions_gain'), type: fx1 === 1 ? 'bitcrush' : 'distortion' };
    const fx2 = T.get(d, 'fx2.type');
    if (g(d, 'fx2.input_mix') > 0 && fx2 <= 3) effects.modulation = { type: ['chorus', 'ensemble', 'flanger', 'phaser'][fx2], level: g(d, 'fx2.input_mix') };
    const fx3 = T.get(d, 'fx3.type');
    if (g(d, 'fx3.input_mix') > 0) {
      if (fx3 <= 1) effects.delay = { level: g(d, 'fx3.input_mix'), time: g(d, fx3 ? 'fx3.input_ping_pong_time' : 'fx3.input_delay_left_time'), feedback: g(d, fx3 ? 'fx3.input_ping_pong_feed' : 'fx3.input_delay_feed') };
      else {
        const pre = ['', '', 'heavy_reverb', 'light_reverb', 'cloud_reverb'][fx3];
        effects.reverb = { level: g(d, 'fx3.input_mix'), size: g(d, `fx3.input_${pre}_size`), decay: g(d, `fx3.input_${pre}_feed`) };
      }
    }
    return {
      model: COMMON_MODEL, kind: 'patch',
      name: T.getName(d),
      voice: { mode: T.get(d, 'legato') ? 'legato' : 'mono', portamento: { on: g(d, 'settings.input_glide') > 0, time: g(d, 'settings.input_glide') } },
      osc: [{ wave: 'saw', level: g(d, 'settings.input_vco_levels'), morph: g(d, 'vcos.input_waveform') }, { wave: 'saw', level: g(d, 'settings.input_vco_levels'), fine: g(d, 'vcos.input_offset') }],
      pitch,
      filter: {
        type: 'lpf', slope: 24, cutoff: g(d, 'vcf.input_cutoff'), resonance: g(d, 'vcos.input_resonance'), keyTrack: g(d, 'settings.input_filter_key_track'),
        envDepth: g(d, 'vcf.input_envelope_level'), ...(filterLfo != null ? { lfo1: filterLfo } : {}), env: env('vcf_eg'),
      },
      amp: { level: g(d, 'settings.input_vca_level'), env: env('vca_eg') },
      lfo,
      effects,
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
    const P = (key, v, what) => { if (put(d, key, v)) r.mapped.push(what); };
    if (c.name) { T.setName(d, String(c.name).toUpperCase().split('').filter((ch) => (T.NAME_CHARS + '0').includes(ch)).join('').slice(0, 7)); r.mapped.push('name'); }
    const oscs = (c.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise');
    if (oscs.length) {
      P('settings.input_vco_levels', oscs[0].level ?? 1, 'oscillator level');
      if (oscs[0].morph != null) P('vcos.input_waveform', oscs[0].morph, 'wave');
      else r.approximated.push('oscillator waves (the Typhon\'s WAVE knob morphs through its own combinations)');
      if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    }
    if ((c.osc || []).some((o) => o?.wave === 'noise')) r.dropped.push('noise (the Typhon has none)');
    const flt = c.filter || {};
    if (flt.type && flt.type !== 'lpf') r.approximated.push(`${flt.type} filter → the low-pass`);
    P('vcf.input_cutoff', flt.cutoff, 'cutoff');
    P('vcos.input_resonance', flt.resonance, 'resonance');
    P('settings.input_filter_key_track', flt.keyTrack, 'key tracking');
    P('vcf.input_envelope_level', flt.envDepth != null ? Math.abs(flt.envDepth) : null, 'filter envelope depth');
    const fe = flt.env || {};
    P('vcf_eg.input_attack', fe.attack, 'filter attack'); P('vcf_eg.input_decay', fe.decay, 'filter decay');
    P('vcf_eg.input_sustain', fe.sustain, 'filter sustain'); P('vcf_eg.input_release', fe.release, 'filter release');
    const amp = c.amp || {};
    P('settings.input_vca_level', amp.level, 'level');
    const ae = amp.env || {};
    P('vca_eg.input_attack', ae.attack, 'amp attack'); P('vca_eg.input_decay', ae.decay, 'amp decay');
    P('vca_eg.input_sustain', ae.sustain, 'amp sustain'); P('vca_eg.input_release', ae.release, 'amp release');
    const v = c.voice || {};
    if (v.mode) {
      T.set(d, 'legato', v.mode === 'legato' ? 1 : 0);
      if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push(`${v.mode} → mono (the Typhon is monophonic)`);
      r.mapped.push('voice mode');
    }
    if (v.portamento) P('settings.input_glide', v.portamento.on === false ? 0 : v.portamento.time, 'glide');
    const [l1] = c.lfo || [];
    if (l1) {
      T.set(d, 'modulator1.mode', 1);
      P('modulator1.input_lfo_rate', l1.rate, 'LFO 1 rate');
      if (l1.wave != null) {
        const k = LFO_FROM[l1.wave];
        if (k !== undefined) P('modulator1.input_lfo_wave', (k + 0.5) / 5, `LFO 1 ${l1.wave}`);
        else r.dropped.push(`LFO wave ${l1.wave}`);
      }
      P('modulator1.input_lfo_fade', l1.fade, 'LFO 1 fade');
      if (c.pitch?.lfo1 != null) P('modulator1.destination_inputs.vco_pitch', Math.abs(c.pitch.lfo1), 'pitch LFO');
      if (flt.lfo1 != null) P('modulator1.destination_inputs.vcf_lp_cut', Math.abs(flt.lfo1), 'filter LFO');
    }
    const fx = c.effects || {};
    if (fx.distortion?.level) { T.set(d, 'fx1.type', fx.distortion.type === 'bitcrush' ? 1 : 0); P('fx1.input_mix', fx.distortion.level, 'distortion'); }
    if (fx.modulation?.level) {
      const t = { chorus: 0, ensemble: 1, flanger: 2, phaser: 3 }[fx.modulation.type] ?? 0;
      T.set(d, 'fx2.type', t); P('fx2.input_mix', fx.modulation.level, `${fx.modulation.type || 'chorus'}`);
    }
    if (fx.reverb?.level) {
      T.set(d, 'fx3.type', 2); P('fx3.input_mix', fx.reverb.level, 'reverb');
      P('fx3.input_heavy_reverb_size', fx.reverb.size, 'reverb size'); P('fx3.input_heavy_reverb_feed', fx.reverb.decay, 'reverb decay');
      if (fx.delay?.level) r.dropped.push('delay (FX3 holds a delay or a reverb, not both)');
    } else if (fx.delay?.level) {
      T.set(d, 'fx3.type', 0); P('fx3.input_mix', fx.delay.level, 'delay');
      P('fx3.input_delay_left_time', fx.delay.time, 'delay time'); P('fx3.input_delay_right_time', fx.delay.time, 'delay time');
      P('fx3.input_delay_feed', fx.delay.feedback, 'delay feedback');
    }
    return { data: d, report: tidy(r) };
  }

  return { toCommon, fromCommon };
}
