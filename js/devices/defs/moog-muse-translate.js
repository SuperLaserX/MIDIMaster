// Moog Muse patch <-> the shared synth model (core/mainlib/common.js).
//
// One timbre is one sound: timbre A is read, and a sound from elsewhere goes into timbre A of a fresh patch. Two oscillators,
// noise and ring modulation, the two filters in series (the second is the low pass), two envelopes, two LFOs through the mod map.
// A patch of the Muse comes back exactly from `extra`, both timbres.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';
import { ROW, LISTS, range, knobPlace, knobValue } from './moog-muse-data.js';

const ID = 'moog-muse', FAMILY = ID;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v)), num = (v) => typeof v === 'number' && Number.isFinite(v), two = (i) => String(i).padStart(2, '0');
const LFO_IDS = ['triangle', 'saw', 'square', 'sample-hold', null], USER = LISTS.lfo.findIndex((x) => x.file === 'user'), SINE = LISTS.user.findIndex((x) => x.file === 'sine');
// the waves of an LFO as one list: the five positions, then the sine among the user waves
const LFO_FEATS = [...LISTS.lfo.map((x, value) => ({ value, label: x.label, id: LFO_IDS[value] })), { value: 5, label: 'User wave Sine', id: 'sine' }];
const OCTAVES = [-12, 0, 12, 24], TRACK = [0, 0.5, 1];
const at = (list, file) => LISTS[list].findIndex((x) => x.file === file);

export function museTranslator({ initPatch, patchName, putName, get, put }) {
  const place = (d, key, v) => put(d, key, knobValue(ROW[key].kind, clamp(v, 0, 1))), placeOf = (d, key) => knobPlace(ROW[key].kind, get(d, key));

  function toCommon(d) {
    const g = (k) => get(d, k), p = (k) => placeOf(d, k);
    const route = (from, to) => clamp(range(16, 1).reduce((x, i) => (g(`modMapMute${two(i)}`) || g(`modMapDest${two(i)}`) !== at('dest', to) || !from.includes(LISTS.source[g(`modMapSource${two(i)}`)]?.file) || g(`modMapController${two(i)}`) ? x : x + g(`modMapFunctionDepth${two(i)}`)), 0), -1, 1);
    const env = (k) => ({ attack: p(`${k}Attack`), decay: p(`${k}Decay`), sustain: g(`${k}Sustain`), release: p(`${k}Release`) });
    const LFO = (n) => [`lfo${n}Bi`, `lfo${n}Uni`];
    const osc = [1, 2].map((n) => {
      const k = `oscillator${n}`, pulse = g(`${k}WaveshapeMix`) >= 0.5, level = g(`mixerOsc${n}`), cents = OCTAVES[g(`${k}Octave`)] * 100 + Math.round(g(`${k}Pitch`) * 100), coarse = Math.round(cents / 100), pwm = route(LFO(1), `osc${n}Pw`);
      return { on: level > 0, wave: pulse ? 'square' : g(`${k}TriRampAngle`) >= 0.5 ? 'saw' : 'triangle', coarse, fine: cents - 100 * coarse, level, ...(pulse ? { pulseWidth: g(`${k}PulseWidth`), pwmDepth: Math.abs(pwm) } : {}), ...(n === 2 ? { sync: !!g('oscillatorsSync') } : {}) };
    });
    if (g('mixerNoise') > 0) osc.push({ on: true, wave: 'noise', level: g('mixerNoise') });
    // the low pass is filter 2; it counts unless only filter 1 does something
    const high = g('filter1HighPass'), only1 = high && g('filter1Cutoff') > 0.02 && g('filter2Cutoff') > 0.98, both = high && g('filter1Cutoff') > 0.02 && !only1, f = only1 ? 1 : 2, cut = `filter${f}Cutoff`;
    const lfo = (n) => ({ wave: g(`lfo${n}Waveshape`) === USER ? (g(`lfo${n}UserWaveform`) === SINE ? 'sine' : null) : LFO_IDS[g(`lfo${n}Waveshape`)], rate: g(`lfo${n}Rate`) });
    const bytes = Uint8Array.from(d), bend = g('pitchWheelRange');
    return {
      model: COMMON_MODEL, kind: 'patch', name: patchName(d),
      voice: { mode: g('voiceControlUnison') ? 'unison' : g('voiceControlMono') ? 'mono' : 'poly', portamento: { on: g('glide') > 0, time: g('glide') }, bendUp: bend, bendDown: bend },
      osc, mix: { ring: g('mixerRingMod') > 0.02 },
      pitch: { lfo1: route(LFO(1), 'osc1Freq'), lfo2: route(LFO(2), 'osc1Freq'), envDepth: route(['filterEnv'], 'osc1Freq'), env: { attack: p('filterEnvelopeAttack'), decay: p('filterEnvelopeDecay') } },
      filter: { type: only1 ? 'hpf' : both ? 'bpf' : 'lpf', slope: 24, cutoff: g(cut), resonance: g(`filter${f}Resonance`), keyTrack: TRACK[g(`filter${f}KbTrack`)], envDepth: g(`filter${f}EnvelopeAmount`), lfo1: route(LFO(1), cut), lfo2: route(LFO(2), cut), env: env('filterEnvelope') },
      amp: { level: g('timbreVolume'), env: env('vcaEnvelope'), lfo1: route(LFO(1), 'timbreVol'), lfo2: route(LFO(2), 'timbreVol'), pan: 'off' }, lfo: [lfo(1), lfo(2)],
      velocity: { on: !!(g('vcaEnvelopeVelocity') || g('filterEnvelopeVelocity')), depths: { level: g('vcaEnvelopeVelocity') ? g('vcaEnvelopeVelocityAmount') : 0, cutoff: g('filterEnvelopeVelocity') ? g('filterEnvelopeVelocityAmount') : 0 } },
      extra: { family: FAMILY, model: ID, program: toBase64(bytes), match: hashBytes(bytes) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) { r.mapped.push('the whole patch (the same instrument)'); return { data: Uint8Array.from(fromBase64(c.extra.program)), report: r }; }
    const d = putName(initPatch(), c.name || (base && patchName(base)) || 'patch'), choices = [];
    const knob = (key, v, what) => { if (num(v)) { place(d, key, v); if (what) r.mapped.push(what); } };
    const value = (key, v, what) => { if (num(v)) { put(d, key, v); if (what) r.mapped.push(what); } };
    let used = 1;
    const route = (from, to, amount, what) => {
      const v = num(amount) ? clamp(Math.round(amount * 100) / 100, -1, 1) : 0;
      if (!v) return;
      if (used > 16) { r.dropped.push(`${what}: no free slot in the mod map`); return; }
      const i = two(used++);
      put(d, `modMapSource${i}`, at('source', from)); put(d, `modMapDest${i}`, at('dest', to)); put(d, `modMapFunctionDepth${i}`, v); r.mapped.push(`${what} (mod map)`);
    };
    const all = (c.osc || []).filter((x) => x && x.on !== false), noise = all.find((x) => x.wave === 'noise'), tones = all.filter((x) => x.wave !== 'noise');
    if (all.length) {
      const level = (x, i) => (num(x.level) ? x.level : num(c.mix?.balance) ? Math.min(1, i ? 1 + c.mix.balance : 1 - c.mix.balance) : 0.9);
      [1, 2].forEach((n, i) => {
        const x = tones[i], k = `oscillator${n}`, what = `Oscillator ${n}`;
        put(d, `mixerOsc${n}`, x ? clamp(level(x, i), 0, 1) : 0);
        if (!x) return;
        const pulse = x.wave === 'square' || x.wave === 'pulse', wave = pulse ? 'square' : x.wave || 'saw';
        const got = placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', wave, [{ value: 0, label: 'Triangle', id: 'triangle' }, { value: 1, label: 'Sawtooth', id: 'saw' }, { value: 2, label: 'Pulse', id: 'square' }], 'saw', { param: `${k}WaveshapeMix` });
        put(d, `${k}WaveshapeMix`, got === 2 ? 1 : 0); put(d, `${k}TriRampAngle`, got === 0 ? 0 : 1);
        if (pulse) { value(`${k}PulseWidth`, clamp(x.pulseWidth ?? 0.5, 0, 1), `${what} pulse width`); if (x.pwmDepth) route('lfo1Bi', `osc${n}Pw`, x.pwmDepth, `${what} PWM by LFO 1`); }
        const semis = (x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : x.coarse ?? 0) + (x.fine || 0) / 100, oct = OCTAVES.reduce((a, o, j) => (Math.abs(semis - o) < Math.abs(semis - OCTAVES[a]) ? j : a), 1), pitch = clamp(semis - OCTAVES[oct], -7, 7);
        put(d, `${k}Octave`, oct); put(d, `${k}Pitch`, pitch); r.mapped.push(`${what} pitch`);
        if (Math.abs(OCTAVES[oct] + pitch - semis) > 0.005) r.approximated.push(`${what} pitch → ${(OCTAVES[oct] + pitch).toFixed(2)} semitones`);
        if (i && x.sync) { put(d, 'oscillatorsSync', 1); r.mapped.push('Sync'); }
      });
      r.mapped.push('Oscillator levels');
      value('mixerNoise', noise ? clamp(noise.level ?? 0.8, 0, 1) : 0, noise ? 'Noise level' : null);
      if (tones.length > 2) r.dropped.push(`${tones.length - 2} oscillator(s) beyond two`);
      if (c.mix?.ring) { put(d, 'mixerRingMod', 0.8); r.mapped.push('Ring modulation'); }
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }
    const v = c.voice || {}, f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (v.mode) { put(d, 'voiceControlUnison', v.mode === 'unison' ? 1 : 0); put(d, 'voiceControlMono', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0); for (const k of ['filterEnvelopeMultiTrig', 'vcaEnvelopeMultiTrig']) put(d, k, v.mode === 'legato' ? 0 : 1); r.mapped.push('Voice mode'); }
    if (v.portamento) value('glide', v.portamento.on === false ? 0 : clamp(v.portamento.time ?? 0, 0, 1), 'Portamento');
    if (num(v.bendUp)) {
      const b = clamp(Math.round(Math.abs(v.bendUp)), 0, 12); put(d, 'pitchWheelRange', b); r.mapped.push('Pitch bend range');
      if (b !== Math.abs(v.bendUp)) r.approximated.push(`Pitch bend range → ${b} semitones`);
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitch bend range: the same up and down');
    }
    const kind = ['lpf', 'hpf', 'bpf'].includes(f.type) ? f.type : 'lpf', list = kind === 'hpf' ? [1] : kind === 'bpf' ? [1, 2] : [2];
    if (f.type) { if (kind === f.type) r.mapped.push('Filter type'); else r.approximated.push(`Filter ${f.type} → low pass`); }
    if (num(f.slope) && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    for (const n of list) {
      const what = list.length > 1 ? `Filter ${n} ` : '';
      value(`filter${n}Cutoff`, f.cutoff, `${what}Cutoff`); value(`filter${n}Resonance`, f.resonance, `${what}Resonance`); value(`filter${n}EnvelopeAmount`, f.envDepth, `${what}Envelope amount`);
      if (num(f.keyTrack)) { const t = f.keyTrack > 0.75 ? 2 : f.keyTrack > 0.25 ? 1 : 0; put(d, `filter${n}KbTrack`, t); r.mapped.push(`${what}Key track`); if (Math.abs(TRACK[t] - f.keyTrack) > 0.01) r.approximated.push(`${what}Key track → ${LISTS.track[t].label}`); }
      route('lfo1Bi', `filter${n}Cutoff`, f.lfo1, `${what}LFO 1 to cutoff`); route('lfo2Bi', `filter${n}Cutoff`, f.lfo2, `${what}LFO 2 to cutoff`);
    }
    for (const [k, e, what] of [['filterEnvelope', f.env, 'Filter envelope'], ['vcaEnvelope', a.env, 'Amp envelope']]) if (e) { knob(`${k}Attack`, e.attack); knob(`${k}Decay`, e.decay); value(`${k}Sustain`, e.sustain); knob(`${k}Release`, e.release); r.mapped.push(what); }
    for (const [from, x, what] of [['lfo1Bi', p.lfo1, 'LFO 1 to pitch'], ['lfo2Bi', p.lfo2, 'LFO 2 to pitch'], ['filterEnv', p.envDepth, 'Filter envelope to pitch']]) for (const n of [1, 2]) if (get(d, `mixerOsc${n}`) > 0) route(from, `osc${n}Freq`, x, `${what}, osc ${n}`);
    if (p.envDepth && p.env) r.approximated.push('Pitch envelope → the filter envelope moves the pitch');
    value('timbreVolume', a.level, 'Volume'); route('lfo1Bi', 'timbreVol', a.lfo1, 'LFO 1 to volume'); route('lfo2Bi', 'timbreVol', a.lfo2, 'LFO 2 to volume');
    if (a.pan && a.pan !== 'off') r.dropped.push(`Pan ${a.pan}`);
    [1, 2].forEach((n) => {
      const x = (c.lfo || [])[n - 1];
      if (!x) return;
      if (x.wave) { const w = placeFeatureReported(r, choices, `LFO ${n} wave`, 'lfo-wave', x.wave, LFO_FEATS, 'triangle', { param: `lfo${n}Waveshape` }); put(d, `lfo${n}Waveshape`, w === 5 ? USER : w); if (w === 5) put(d, `lfo${n}UserWaveform`, SINE); }
      value(`lfo${n}Rate`, x.rate, `LFO ${n} rate`);
      if (x.fade > 0) r.dropped.push(`LFO ${n} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) for (const [k, x, what] of [['vcaEnvelope', vel.depths.level, 'Volume by velocity'], ['filterEnvelope', vel.depths.cutoff, 'Cutoff by velocity']]) { const on = vel.on !== false && num(x) && x !== 0; put(d, `${k}Velocity`, on ? 1 : 0); if (on) value(`${k}VelocityAmount`, Math.min(1, Math.abs(x)), what); }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (num(c.tempo)) r.dropped.push('Tempo (it belongs to the sequences of the unit)');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone control');
    for (const [k, e] of Object.entries(c.effects || {})) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      if (k === 'delay' && !get(d, 'delayTimbreAlpha')) { put(d, 'delayTimbreAlpha', 1); value('delayMix', clamp(e.level / 2, 0, 1), 'Delay level'); if (num(e.feedback)) knob('delayFeedback', e.feedback * 0.7, 'Delay feedback'); } else r.dropped.push(`Effect ${e.type || k}`);
    }
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
