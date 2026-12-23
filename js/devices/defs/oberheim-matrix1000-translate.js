// Oberheim Matrix-1000 patch <-> the shared synth model (core/mainlib/common.js).
//
// A Matrix patch has two DCOs (pulse and/or a sawtooth-to-triangle "wave", DCO 2 also noise), one
// 24 dB low-pass VCF, two VCAs, three DADSR envelopes, two LFOs, two ramps, a tracking generator
// and a 10-slot modulation matrix. Every patch routes Env 1 to the VCF (VCF freq by Env 1) and Env
// 2 to VCA 2 (VCA 2 by Env 2, the output level), so Env 1 is the filter envelope and Env 2 the amp
// envelope. The fixed modulations (DCO freq by LFO 1, PW by LFO 2) give the pitch LFO and PWM; the
// matrix slots Env -> DCO frequency, LFO -> VCF frequency and LFO -> VCA level give the pitch
// envelope and the filter and amp LFO depths.
//
// The Matrix-6, 6R and 1000 share this 134-byte patch, so `extra` carries it whole (family
// "oberheim-matrix") and another Matrix takes it back exactly.
//
// Assumptions where neither the firmware notes nor the definition give the sense of a value
// (docs/devices/oberheim-matrix1000.md, "Translator"): Mix 0 is DCO 1 alone and 63 DCO 2 alone;
// Waveshape 0 is a sawtooth and 63 a triangle; DCO frequencies are kept as an interval (DCO 2 -
// DCO 1), since the shared model has no absolute pitch; Detune ±31 is read as ±50 cents.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { paramIO, tidy, optionFeatures, featureIds, placeFeature, placeFeatureReported, featureChoice } from './translate-helpers.js';

const FAMILY = 'oberheim-matrix';
const MODEL_ID = 'oberheim-matrix1000';
// LFO waveshapes (Triangle, Up saw, Down saw, Square, Random, Noise, Sampled) and the DCO waves by the
// Head Library alias table (core/mainlib/aliases.js), from the patch's own lists; a DCO wave is its
// Waveform (Pulse / Wave / Noise) with the Waveshape for Wave (0 sawtooth, 63 triangle).
const DEV = 'oberheim-matrix1000';
const DCO_CHOICES = [[1, 'Pulse', 1], [2, 'Wave (Waveshape 0)', 2, 0], [3, 'Wave (Waveshape 63)', 2, 63], [4, 'Noise', 4]]; // [value, name, Waveform, Waveshape]
// matrix sources / destinations used here (oberheim-matrix1000.js SOURCES, DESTINATIONS)
const SRC = { env1: 1, env2: 2, env3: 3, lfo1: 4, lfo2: 5 };
const DST = { dco1: 1, dco2: 4, vcf: 9, vca1: 11, vca2: 12 };
// VCF key tracking (1 = by the portamento)
const KEY_OFF = 0;
const KEY_ON = 2;
// Env n: delay at p, attack p+1, decay p+2, sustain p+3, release p+4, amplitude p+5 (p = 50, 60, 70)
const ENV = (n) => 40 + 10 * n;

/**
 * params: the patch parameters of oberheim-matrix1000.js (keys p<remote number>, m<slot>src/amt/dst).
 * The Matrix-6 and 6R give their own id and name (the same bytes).
 */
export function matrixTranslator(params, { modelId = MODEL_ID, unitName = 'Matrix-1000' } = {}) {
  const the1000 = modelId === MODEL_ID;
  const LFO_WAVES = () => featureIds('lfo-wave', params.find((q) => q.key === 'p82').options, DEV);
  function patchToCommon(d) {
    const { get } = paramIO(params);
    const g = (n) => get(d, `p${n}`);
    const u = (v, max = 63) => Math.max(0, Math.min(1, v / max));
    const env = (n) => ({ attack: u(g(ENV(n) + 1)), decay: u(g(ENV(n) + 2)), sustain: u(g(ENV(n) + 3)), release: u(g(ENV(n) + 4)) });
    const slots = Array.from({ length: 10 }, (_, s) => ({ src: get(d, `m${s}src`), amt: get(d, `m${s}amt`), dst: get(d, `m${s}dst`) }))
      .filter((m) => m.src && m.dst && m.dst !== 32 && m.amt);
    const route = (src, dsts) => slots.find((m) => m.src === src && dsts.includes(m.dst));
    const dcoWave = (form, shape) => {
      if (form === 4) return 'noise';
      if (form === 1) return 'square';
      return shape >= 32 ? 'triangle' : 'saw';
    };
    const w1 = g(6);
    const w2 = g(16);
    const osc = [
      { on: w1 !== 0, wave: dcoWave(w1, g(5)), coarse: 0, fine: 0, pulseWidth: u(g(3)), pwmDepth: Math.abs(g(4)) / 63, control1: u(g(5)) },
      { on: w2 !== 0, wave: dcoWave(w2, g(15)), coarse: g(10) - g(0), fine: Math.round((g(12) * 50) / 31), pulseWidth: u(g(13)), pwmDepth: Math.abs(g(14)) / 63, control1: u(g(15)), sync: g(2) !== 0 },
    ];
    // the pitch envelope: an envelope routed to a DCO's frequency through the matrix
    const penv = [SRC.env3, SRC.env1, SRC.env2].map((s) => route(s, [DST.dco1, DST.dco2])).find(Boolean);
    const lfoTo = (src, dsts) => (route(src, dsts)?.amt ?? 0) / 63;
    const pl1 = g(1) || g(11);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: g(48) === 2 ? 'unison' : 'poly', legato: !!g(47),
        portamento: { on: g(44) > 0, time: u(g(44)) },
      },
      osc,
      mix: { balance: Math.max(-1, Math.min(1, (g(20) - 31.5) / 31.5)) },
      pitch: {
        lfo1: pl1 / 63, lfo2: lfoTo(SRC.lfo2, [DST.dco1, DST.dco2]),
        envDepth: penv ? penv.amt / 63 : 0,
        ...(penv ? { env: { attack: env(penv.src).attack, decay: env(penv.src).decay } } : {}),
        target: g(1) && !g(11) ? 'osc1' : !g(1) && g(11) ? 'osc2' : 'osc1+2',
      },
      filter: {
        type: 'lpf', slope: 24, cutoff: u(g(21), 127), resonance: u(g(24)), keyTrack: g(26) === KEY_OFF ? 0 : 1,
        envDepth: g(22) / 63, lfo1: lfoTo(SRC.lfo1, [DST.vcf]), lfo2: lfoTo(SRC.lfo2, [DST.vcf]), env: env(1),
      },
      amp: { level: u(g(27)), lfo1: lfoTo(SRC.lfo1, [DST.vca1, DST.vca2]), lfo2: lfoTo(SRC.lfo2, [DST.vca1, DST.vca2]), env: env(2), pan: 'off' },
      lfo: [{ wave: LFO_WAVES()[g(82)] ?? 'sample-hold', rate: u(g(80)) }, { wave: LFO_WAVES()[g(92)] ?? 'sample-hold', rate: u(g(90)) }],
      extra: { family: FAMILY, model: modelId, patch: toBase64(d), match: toBase64(Uint8Array.from(d.subarray(8))) },
    };
  }

  function patchFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.patch) {
      const src = fromBase64(c.extra.patch);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} patch bytes (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    const { get, set } = paramIO(params, r);
    const choices = [];
    const p = (n, v, what) => set(d, `p${n}`, v, what);
    const s63 = (x) => Math.round((x ?? 0) * 63);

    // voice
    const v = c.voice || {};
    if (v.mode) {
      p(48, v.mode === 'unison' ? 2 : 0, 'Keyboard mode');
      if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`Mono → Reassign (the ${unitName} sets mono for the whole unit, in Master)`);
    }
    if (v.portamento) p(44, v.portamento.on ? Math.max(1, s63(v.portamento.time)) : 0, 'Portamento rate');
    if (v.legato !== undefined || v.mode === 'legato') p(47, v.legato || v.mode === 'legato' ? 1 : 0, 'Legato portamento');
    if (v.bendUp !== undefined || v.bendDown !== undefined) r.dropped.push(the1000 ? 'Bend range (a Master setting on the Matrix-1000)' : 'Bend range (not in the patch)');
    if (v.octave) r.dropped.push('Octave shift');

    // DCOs
    const [o1 = { wave: 'saw' }, o2] = c.osc || [];
    const form = (o, n) => {
      const w = String(o?.wave || 'saw');
      if (o?.on === false) return { form: 0 };
      // only DCO 2 has noise
      const list = DCO_CHOICES.filter((x) => n === 2 || x[2] !== 4);
      const feats = optionFeatures('osc-wave', list.map(([v, l]) => [v, l]), DEV);
      const fallback = w === 'noise' ? 'square' : ['sine', 'triangle-mod'].includes(w) ? 'triangle' : 'saw';
      const [fk, sk] = n === 2 ? ['p16', 'p15'] : ['p6', 'p5'];
      const v = placeFeatureReported(r, choices, `DCO ${n} wave`, 'osc-wave', w, feats, fallback, {
        apply: (x, val, init) => {
          const c0 = list.find((y) => y[0] === val);
          for (const [k, want] of [[fk, c0?.[2]], [sk, c0?.[3]]]) {
            const q = params.find((y) => y.key === k);
            if (!q) continue;
            if (val === null) writeParam(x, q, readParam(init, q)); else if (want !== undefined) writeParam(x, q, want);
          }
        },
      });
      const c0 = list.find((y) => y[0] === v);
      return { form: c0[2], shape: c0[3] };
    };
    const f1 = form(o1, 1);
    p(6, f1.form, 'DCO 1 waveform');
    if (f1.shape !== undefined) p(5, f1.shape, 'DCO 1 waveshape');
    if (o1.pulseWidth !== undefined) p(3, s63(o1.pulseWidth), 'DCO 1 pulse width');
    if (o1.pwmDepth) p(4, s63(o1.pwmDepth), 'DCO 1 PW by LFO 2');
    if (typeof o1.coarse === 'number' && o1.coarse) r.approximated.push('DCO 1 frequency kept (the shared model has no absolute pitch)');
    if (o2) {
      const f2 = form(o2, 2);
      p(16, f2.form, 'DCO 2 waveform');
      if (f2.shape !== undefined) p(15, f2.shape, 'DCO 2 waveshape');
      if (o2.pulseWidth !== undefined) p(13, s63(o2.pulseWidth), 'DCO 2 pulse width');
      if (o2.pwmDepth) p(14, s63(o2.pwmDepth), 'DCO 2 PW by LFO 2');
      const c1 = typeof o1.coarse === 'number' ? o1.coarse : 0;
      if (typeof o2.coarse === 'number') {
        const want = get(d, 'p0') + Math.round(o2.coarse - c1);
        p(10, want, 'DCO 2 frequency (interval to DCO 1)');
        if (want < 0 || want > 63) r.approximated.push('DCO 2 interval beyond the DCO range: clipped');
      } else if (typeof o2.coarse === 'string') {
        p(10, get(d, 'p0') + (o2.coarse === 'wide+' ? 24 : -24));
        r.approximated.push(`DCO 2 range ${o2.coarse} → two octaves`);
      }
      if (o2.fine !== undefined) { p(12, Math.round((o2.fine * 31) / 50), 'DCO 2 detune'); r.approximated.push('Detune ±50 cents → ±31 steps'); }
      if (o2.sync !== undefined) { p(2, o2.sync ? 3 : 0, 'Sync'); if (o2.sync) r.approximated.push('Sync → Hard'); }
    } else p(16, 0, 'DCO 2 off');
    const m = c.mix || {};
    if (m.balance !== undefined) p(20, Math.round(31.5 + m.balance * 31.5), 'Mix');
    if (m.ring) r.dropped.push('Ring modulator');
    if (m.crossMod) r.dropped.push('Cross modulation');

    // matrix slots: pitch envelope, LFOs to the VCF and VCA
    let slot = 0;
    for (let s = 0; s < 10; s++) { set(d, `m${s}src`, 0); set(d, `m${s}amt`, 0); set(d, `m${s}dst`, 0); }
    const route = (src, amt, dst, what) => {
      if (!amt) return;
      if (slot >= 10) { r.dropped.push(what); return; }
      set(d, `m${slot}src`, src); set(d, `m${slot}amt`, Math.round(amt * 63), what); set(d, `m${slot}dst`, dst);
      slot++;
    };
    const ph = c.pitch || {};
    const envAt = (n, e) => {
      if (!e) return;
      p(ENV(n), 0); p(ENV(n) + 1, s63(e.attack)); p(ENV(n) + 2, s63(e.decay)); p(ENV(n) + 3, s63(e.sustain ?? 0)); p(ENV(n) + 4, s63(e.release ?? e.decay)); p(ENV(n) + 5, 63);
    };
    if (ph.envDepth) {
      envAt(3, { ...ph.env, sustain: 0 });
      const tgt = ph.target || 'osc1+2';
      if (tgt !== 'osc2') route(SRC.env3, ph.envDepth, DST.dco1, 'Pitch envelope (Env 3 → DCO 1 frequency)');
      if (tgt !== 'osc1') route(SRC.env3, ph.envDepth, DST.dco2, 'Pitch envelope (Env 3 → DCO 2 frequency)');
      if (tgt === 'xmod') r.approximated.push('Pitch envelope to cross modulation → DCO frequencies');
    }
    if (ph.lfo1 !== undefined) {
      const t = ph.target || 'osc1+2';
      p(1, t === 'osc2' ? 0 : s63(ph.lfo1), 'DCO 1 freq by LFO 1');
      p(11, t === 'osc1' ? 0 : s63(ph.lfo1), 'DCO 2 freq by LFO 1');
    }
    if (ph.lfo2) { route(SRC.lfo2, ph.lfo2, DST.dco1, 'Pitch LFO 2 (LFO 2 → DCO 1 frequency)'); route(SRC.lfo2, ph.lfo2, DST.dco2, 'Pitch LFO 2 (LFO 2 → DCO 2 frequency)'); }

    // VCF
    const f = c.filter || {};
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass (the VCF)`);
    if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    if (f.cutoff !== undefined) p(21, Math.round(f.cutoff * 127), 'VCF frequency');
    if (f.resonance !== undefined) p(24, s63(f.resonance), 'VCF resonance');
    if (f.keyTrack !== undefined) { p(26, f.keyTrack > 0.25 ? KEY_ON : KEY_OFF, 'VCF key tracking'); if (f.keyTrack > 0.25 && f.keyTrack < 0.9) r.approximated.push('Filter key follow → full keyboard tracking'); }
    if (f.envDepth !== undefined) p(22, s63(f.envDepth), 'VCF freq by Env 1');
    if (f.env) { envAt(1, f.env); r.mapped.push('Filter envelope (Env 1)'); }
    if (f.lfo1) route(SRC.lfo1, f.lfo1, DST.vcf, 'Filter LFO 1 depth (matrix)');
    if (f.lfo2) route(SRC.lfo2, f.lfo2, DST.vcf, 'Filter LFO 2 depth (matrix)');

    // VCA
    const a = c.amp || {};
    if (a.level !== undefined) p(27, s63(a.level), 'VCA 1 level');
    if (a.env) { envAt(2, a.env); p(29, 63); r.mapped.push('Amp envelope (Env 2)'); }
    if (a.lfo1) route(SRC.lfo1, a.lfo1, DST.vca2, 'Amp LFO 1 depth (matrix)');
    if (a.lfo2) route(SRC.lfo2, a.lfo2, DST.vca2, 'Amp LFO 2 depth (matrix)');
    if (a.pan && a.pan !== 'off') r.dropped.push(the1000 ? 'Pan (the Matrix-1000 is mono)' : 'Pan (not in the patch)');

    // LFOs
    const [l1, l2] = c.lfo || [];
    const lw = (l, n, key) => {
      if (!l?.wave) return;
      const q = params.find((y) => y.key === `p${key}`);
      p(key, placeFeatureReported(r, choices, `LFO ${n} wave`, 'lfo-wave', l.wave, optionFeatures('lfo-wave', q.options, DEV), 'triangle', { param: q.key }));
    };
    if (l1) { lw(l1, 1, 82); if (l1.rate !== undefined) p(80, s63(l1.rate), 'LFO 1 speed'); if (l1.fade) r.dropped.push('LFO 1 fade'); }
    if (l2) { lw(l2, 2, 92); if (l2.rate !== undefined) p(90, s63(l2.rate), 'LFO 2 speed'); }

    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    const fx = c.effects || {};
    for (const [k, e] of Object.entries(fx)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the ${unitName})`);
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if ((c.osc || []).length > 2) r.dropped.push(`${c.osc.length - 2} oscillator(s) beyond DCO 1 and 2`);
    return { data: d, report: tidy(r), choices };
  }

  return { patchToCommon, patchFromCommon };
}

/**
 * The Matrix-6 / 6R split (18 bytes: name; per side limit, transpose, MIDI; balance; voices; the two patch numbers) as a
 * performance of two parts. Checked in the running OS: the left zone reaches up to its limit and the right one down to its
 * own (both sound where they overlap), 2/4 is two voices left and four right, a balance above 0 favours the right.
 */
export function splitTranslator({ modelId, unitName }) {
  const s8 = (v) => (v << 24) >> 24;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
  const VOICES = [[2, 4], [4, 2], [6, 0], [0, 6]];
  function splitToCommon(d) {
    const bal = s8(d[14]);
    const [left, right] = VOICES[d[15] & 3];
    const part = (o, prog, voices, low, high, level) => ({ on: voices > 0 && low <= high, program: prog, transpose: s8(d[o + 1]), low, high, level: Math.max(0, Math.min(1, level)) });
    const parts = [part(8, d[16], left, 0, d[8], 1 - bal / 31), part(11, d[17], right, d[11], 127, 1 + bal / 31)];
    const both = parts[0].on && parts[1].on;
    return {
      model: COMMON_MODEL, kind: 'performance',
      keyMode: !both ? 'single' : d[8] === 127 && d[11] === 0 ? 'layer' : 'split', splitPoint: d[11], parts,
      extra: { family: FAMILY, model: modelId, split: toBase64(d), match: toBase64(Uint8Array.from(d.subarray(8))) },
    };
  }
  function splitFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.split) {
      d.set(fromBase64(c.extra.split).subarray(0, d.length));
      r.mapped.push(`the whole split (${c.extra.model})`);
      return { data: d, report: r };
    }
    const all = (c.parts || []).filter((p) => p && p.on !== false);
    let parts = all.slice(0, 2);
    if (all.length > 2) r.dropped.push(`${all.length - 2} part(s) beyond the two zones`);
    const ranged = (p) => Number.isInteger(p?.low) || Number.isInteger(p?.high);
    const low = (p) => p.low ?? 0;
    const high = (p) => p.high ?? 127;
    if (parts.length === 2 && parts.some(ranged) && low(parts[1]) + high(parts[1]) < low(parts[0]) + high(parts[0])) parts = [parts[1], parts[0]]; // the lower one left
    const mode = c.keyMode || (parts.length < 2 ? 'single' : 'layer');
    if (mode === 'single' || parts.length < 2) {
      d[8] = 127; d[11] = 0; d[15] = 2;
      r.mapped.push('one zone with all six voices');
    } else {
      let [l, h] = [127, 0];
      if (parts.some(ranged)) {
        [l, h] = [high(parts[0]), low(parts[1])];
        if (low(parts[0]) > 0 || high(parts[1]) < 127) r.approximated.push('Key ranges: the left zone starts at the lowest key and the right one ends at the highest');
      } else if (mode === 'split' && Number.isInteger(c.splitPoint)) {
        [l, h] = [c.splitPoint - 1, c.splitPoint];
        r.approximated.push('Split: the first part goes left, the second right');
      }
      d[8] = clamp(l, 0, 127); d[11] = clamp(h, 0, 127); d[15] = 0;
      r.mapped.push(mode === 'split' ? 'Split point' : 'Both zones');
      r.approximated.push('Voices: 2 left, 4 right');
      if (mode === 'velocity-switch') r.dropped.push('Velocity switch (both zones sound)');
      const [a, b] = parts.map((p) => (typeof p.level === 'number' ? p.level : null));
      if (a !== null && b !== null) { d[14] = (a === b ? 0 : a > b ? clamp(-31 * (1 - b / a), -31, 31) : clamp(31 * (1 - a / b), -31, 31)) & 0xff; r.mapped.push('Balance (from the levels)'); }
      if (parts.every((p) => typeof p.channel === 'number') && parts[0].channel !== parts[1].channel) r.dropped.push(`MIDI channels (the ${unitName} plays both zones on one)`);
    }
    parts.forEach((p, i) => {
      const o = i ? 12 : 9;
      if (typeof p.transpose === 'number') {
        d[o] = clamp(p.transpose, -32, 24) & 0xff;
        r.mapped.push('Transpose');
        if (p.transpose < -32 || p.transpose > 24) r.approximated.push('Transpose limited to -32 to +24');
      }
      if (p.fine) r.dropped.push('Fine tuning');
      if (p.pan) r.dropped.push('Pan');
    });
    r.approximated.push('Patches left to choose (another instrument\'s program numbers do not name these sounds)');
    if (c.effects) r.dropped.push('Effects');
    return { data: d, report: tidy(r) };
  }
  return { splitToCommon, splitFromCommon };
}

/** Write a name: the Matrix-6 shows 6-bit ASCII (upper case, digits, punctuation). */
export function setMatrixName(d, name) {
  const s = String(name ?? '').toUpperCase();
  for (let i = 0; i < 8; i++) {
    const ch = s.charCodeAt(i) || 32;
    d[i] = ch >= 32 && ch < 96 ? ch : 32;
  }
}
