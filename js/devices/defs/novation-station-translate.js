// Novation A-Station / K-Station program <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators (sine, triangle, sawtooth, pulse with width and PWM), noise, ring modulation, a 12 / 24 dB low-pass,
// the Mod envelope on the cutoff and pitch, LFO 1 on the pitch, LFO 2 on the cutoff and pulse widths, effects. A program
// of the same family (either model) comes back exactly from `extra`; what the shared model asks for and the engine lacks
// is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'novation-station';
const SIZE = 128;
const WAVE = ['sine', 'triangle', 'saw', 'square'];
const LFO_WAVE = ['triangle', 'saw', 'square', 'sample-hold'];
const AMP = [0x3e, 0x3f, 0x40, 0x41];
const MOD = [0x43, 0x44, 0x45, 0x46];
const REVERB = ['chamber', 'small room', 'large room', 'small hall', 'large hall', 'great hall'];
const LEVEL0 = 100 / 127; // the shared model's usual full level = program level 0
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** The parts that differ in the KS series, which has the same engine with more waves (novation-ks-translate.js). */
const STATION = {
  family: FAMILY, size: SIZE, shared: 'A-Station and K-Station share it', waves: WAVE, lfoWaves: LFO_WAVE,
  waveKey: (i) => `b05.${2 * i}`, lfoKey: (i) => `b4e.${2 + 2 * i}`, level: [64, 52, 76], // program level: middle, lowest, highest
};
export function stationTranslator(params, { modelId, unitName }, engine = STATION) {
  const { family, size, waves, lfoWaves, waveKey, lfoKey, filterKey, filterTypes, pitchLfo2, cutoffVelocity } = engine;
  const { get } = paramIO(params);
  const features = (key, ids) => params.find((p) => p.key === key).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));

  function toCommon(d) {
    const env = (b) => ({ attack: unit(d[b[0]]), decay: unit(d[b[1]]), sustain: unit(d[b[2]]), release: unit(d[b[3]]) });
    const osc = [0, 1, 2].map((i) => {
      const b = 7 + 8 * i;
      const wave = waves[get(d, waveKey(i))];
      return {
        on: d[0x25 + i] > 0, wave, coarse: (get(d, `b06.${2 * i}`) - 1) * 12 + d[b] - 64, fine: d[b + 1] - 64, level: unit(d[0x25 + i]),
        ...(wave === 'square' ? { pulseWidth: 1 - Math.min(1, Math.abs(bipolar(d[b + 5]))), pwmDepth: Math.abs(bipolar(d[b + 6])) } : {}),
        ...(i === 1 ? { sync: get(d, 'b06.6') === 1 } : {}),
      };
    });
    const [l1, l2] = [unit(d[0x25]), unit(d[0x26])];
    if (d[0x28]) osc.push({ on: true, wave: 'noise', level: unit(d[0x28]) });
    const mode = get(d, 'b00.3');
    const lfo = (i) => ({ wave: lfoWaves[get(d, lfoKey(i))], rate: unit(d[0x48 + 3 * i]), fade: unit(d[0x4a + 3 * i]) });
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: mode < 2 ? 'mono' : get(d, 'b00.0') ? 'unison' : 'poly', portamento: { on: d[3] > 0, time: unit(d[3]) },
        bendUp: Math.abs(d[9] - 64), bendDown: Math.abs(d[9] - 64), unisonDetune: Math.round(unit(d[1]) * 50),
      },
      osc,
      mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: d[0x29] > 0, crossMod: unit(d[0x38]) },
      pitch: { lfo1: bipolar(d[0x0a]), lfo2: pitchLfo2 ? bipolar(d[pitchLfo2]) : 0, envDepth: bipolar(d[0x0b]), env: { attack: unit(d[MOD[0]]), decay: unit(d[MOD[1]]) } },
      filter: {
        type: filterKey ? filterTypes[get(d, filterKey)] : 'lpf', slope: get(d, 'b00.5') ? 24 : 12, cutoff: unit(d[0x2e]), resonance: unit(d[0x2c]), keyTrack: unit(d[0x2f]), envDepth: bipolar(d[0x34]),
        lfo1: 0, lfo2: bipolar(d[0x33]), env: env(MOD),
      },
      amp: { level: Math.max(0, Math.min(1, LEVEL0 + (d[0x7d] - engine.level[0]) / 57)), env: env(AMP), pan: d[0x78] ? 'auto' : d[0x75] === 64 ? 'off' : 'manual' },
      lfo: [lfo(0), lfo(1)],
      effects: {
        ...(d[0x6e] ? { modulation: { type: get(d, 'b79.3') ? 'phaser' : 'chorus', level: unit(d[0x6e]), rate: unit(d[0x70]), depth: unit(d[0x73]) } } : {}),
        ...(d[0x64] ? { delay: { type: 'delay', time: unit(d[0x66]), feedback: unit(d[0x68]), level: unit(d[0x64]) } } : {}),
        ...(d[0x6b] ? { reverb: { type: REVERB[get(d, 'b79.0')] ?? 'large hall', level: unit(d[0x6b]), time: unit(d[0x6d]) } } : {}),
        ...(d[0x61] ? { distortion: { type: 'distortion', level: unit(d[0x61]) } } : {}),
      },
      velocity: { on: d[0x3d] !== 64 || d[0x42] !== 64 || (!!cutoffVelocity && d[cutoffVelocity] !== 64), depths: { level: bipolar(d[0x3d]), modEnvelope: bipolar(d[0x42]), ...(cutoffVelocity ? { cutoff: bipolar(d[cutoffVelocity]) } : {}) } },
      extra: { family, model: modelId, program: toBase64(d.slice(0, size)), match: hashBytes(d.slice(0, size)) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.program) {
      d.set(fromBase64(c.extra.program).subarray(0, size));
      r.mapped.push(`the whole program (${c.extra.model === modelId ? 'the same instrument' : engine.shared})`);
      return { data: d, report: r };
    }
    if (c.extra?.program && engine.convert?.[c.extra.family]) return { data: engine.convert[c.extra.family](fromBase64(c.extra.program), d, r), report: r };
    const io = paramIO(params, r);
    const choices = [];
    const put = (b, v, what) => { if (num(v)) { d[b] = clamp(v, 0, 127); if (what) r.mapped.push(what); } };
    const U = (b, v, what) => { if (num(v)) put(b, fromUnit(v), what); };
    const B = (b, v, what) => { if (num(v)) put(b, fromBipolar(v), what); };
    const bits = (key, v, what) => io.set(d, key, v, what);
    const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b[i], x)); r.mapped.push(what); };

    // oscillators: noise has its own level; the first three others take the three oscillators
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    const noise = all.find((o) => o.wave === 'noise');
    const oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0;
      const level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
      for (let i = 0; i < 3; i++) {
        const o = oscs[i];
        const b = 7 + 8 * i;
        const what = `Oscillator ${i + 1}`;
        if (!o) { put(0x25 + i, 0); continue; }
        const pulse = o.wave === 'square' || o.wave === 'pulse';
        bits(waveKey(i), placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : o.wave || 'saw', features(waveKey(i), waves), o.wave === 'triangle-mod' ? 'triangle' : 'saw', { param: waveKey(i) }));
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0;
        const cents = Math.round(semi * 100 + (o.fine || 0));
        const st = Math.round(cents / 100);
        const oct = clamp(Math.trunc(st / 12), -1, 2);
        const rest = st - oct * 12;
        if (Math.abs(rest) > 12) r.approximated.push(`${what} pitch → from -24 to +36 semitones`);
        bits(`b06.${2 * i}`, oct + 1); put(b, 64 + clamp(rest, -12, 12), `${what} pitch`); put(b + 1, 64 + cents - st * 100, `${what} detune`);
        U(0x25 + i, level(o, i), `${what} level`);
        if (pulse) { put(b + 5, 64 + (num(o.pulseWidth) && o.pulseWidth < 1 ? (1 - o.pulseWidth) * 63 : 0), `${what} pulse width`); B(b + 6, o.pwmDepth ?? 0, o.pwmDepth ? `${what} PWM from LFO 2` : null); }
      }
      if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
      put(0x28, noise ? fromUnit(noise.level ?? 1) : 0, noise ? 'Noise level' : null);
      const synced = oscs.findIndex((o) => o.sync);
      bits('b06.6', synced >= 0 ? 1 : 0, synced >= 0 ? 'Sync' : null);
      if (synced >= 0 && synced !== 1) r.approximated.push('Sync: here oscillator 2 follows oscillator 1');
      put(0x29, c.mix?.ring ? 100 : 0, c.mix?.ring ? 'Ring modulator' : null);
      put(0x38, c.mix?.crossMod ? fromUnit(Number(c.mix.crossMod)) : 0);
      if (c.mix?.crossMod) r.approximated.push('Cross modulation → FM of oscillator 2 by oscillator 3');
    }

    const v = c.voice || {};
    if (v.mode) {
      const mono = v.mode === 'mono' || v.mode === 'legato';
      bits('b00.3', mono ? 0 : 2, 'Voice mode');
      bits('b00.0', v.mode === 'unison' ? 1 : 0);
      if (mono) { const t = v.legato || v.mode === 'legato' ? 0 : 1; bits('b50.0', t); bits('b50.1', t, 'Envelope triggers'); }
    }
    if (num(v.unisonDetune)) put(1, (v.unisonDetune / 50) * 127, 'Unison detune');
    if (v.portamento) put(3, v.portamento.on === false ? 0 : Math.max(1, fromUnit(v.portamento.time ?? 0)), 'Portamento');
    if (num(v.bendUp)) {
      for (const b of [9, 0x11, 0x19]) put(b, 64 + clamp(Math.abs(v.bendUp), 0, 12), 'Pitchbend range');
      if (Math.abs(v.bendUp) > 12) r.approximated.push('Pitchbend range → 12 semitones');
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitchbend range: the same up and down');
    }

    const f = c.filter || {};
    if (filterKey && f.type) {
      const at = filterTypes.indexOf(f.type);
      bits(filterKey, Math.max(0, at), at >= 0 ? 'Filter type' : null);
      if (at < 0) r.approximated.push(`Filter ${f.type} → low pass`);
    } else if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (num(f.slope)) { bits('b00.5', f.slope > 12 ? 1 : 0, 'Filter slope'); if (f.slope !== 12 && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`); }
    U(0x2e, f.cutoff, 'Cutoff'); U(0x2c, f.resonance, 'Resonance'); B(0x34, f.envDepth, 'Cutoff by the Mod envelope'); B(0x33, f.lfo2, 'LFO 2 to cutoff');
    if (num(f.keyTrack)) put(0x2f, fromUnit(Math.max(0, f.keyTrack)), 'Filter key track');
    if (f.lfo1) r.dropped.push('LFO 1 to cutoff (LFO 2 only)');
    env(MOD, f.env, 'Filter envelope (Mod envelope)');
    const a = c.amp || {};
    env(AMP, a.env, 'Amp envelope');
    if (num(a.level)) put(0x7d, clamp(engine.level[0] + (a.level - LEVEL0) * 57, engine.level[1], engine.level[2]), 'Program level');
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to volume');
    if (a.pan === 'auto') { put(0x78, 64); r.approximated.push('Auto pan depth'); } else if (a.pan === 'manual') r.dropped.push('Pan position (not in the shared model)');
    const p = c.pitch || {};
    for (const i of [0, 1, 2]) { B(0x0a + 8 * i, p.lfo1, 'LFO 1 to pitch'); B(0x0b + 8 * i, p.envDepth, p.envDepth ? 'Mod envelope to pitch' : null); }
    if (pitchLfo2) B(pitchLfo2, p.lfo2, p.lfo2 ? 'LFO 2 to pitch (oscillator 1)' : null);
    else if (p.lfo2) r.dropped.push('LFO 2 to pitch (LFO 1 only)');
    if (p.envDepth && f.env) r.approximated.push('Pitch envelope → Mod envelope (shared with the filter)');

    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const key = lfoKey(i);
      if (x.wave) bits(key, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, features(key, lfoWaves), 'triangle', { param: key }));
      if (num(x.rate)) { U(0x48 + 3 * i, x.rate, `LFO ${i + 1} speed`); put(0x49 + 3 * i, 0); }
      U(0x4a + 3 * i, x.fade, `LFO ${i + 1} delay`);
    });
    if (c.velocity?.depths) {
      const on = c.velocity.on !== false;
      B(0x3d, on ? c.velocity.depths.level : 0, 'Volume by velocity'); B(0x42, on ? c.velocity.depths.modEnvelope : 0, 'Mod envelope by velocity');
      if (cutoffVelocity) B(cutoffVelocity, on ? c.velocity.depths.cutoff : 0, 'Cutoff by velocity');
      else if (on && c.velocity.depths.cutoff && !num(c.velocity.depths.modEnvelope)) { B(0x42, c.velocity.depths.cutoff); r.approximated.push('Cutoff by velocity → Mod envelope by velocity'); }
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');

    // effects
    if (c.effects) {
      const { modulation: m, delay: dl, reverb: rv, distortion: ds, ...others } = c.effects;
      U(0x6e, m?.level ?? 0); U(0x64, dl?.level ?? 0); U(0x6b, rv?.level ?? 0); U(0x61, ds?.level ?? 0);
      if (m?.level) {
        const type = String(m.type || 'chorus').toLowerCase();
        bits('b79.3', type.includes('phas') ? 1 : 0, `Effect ${type.includes('phas') ? 'phaser' : 'chorus'}`);
        if (!/chorus|phas/.test(type)) r.approximated.push(`Effect ${m.type} → chorus`);
        U(0x70, m.rate); U(0x73, m.depth);
      }
      if (dl?.level) { U(0x66, dl.time, 'Delay'); put(0x67, 0); U(0x68, dl.feedback); }
      if (rv?.level) {
        const type = String(rv.type || '').toLowerCase();
        const i = REVERB.indexOf(type);
        bits('b79.0', i >= 0 ? i : type.includes('room') ? 1 : 4, 'Reverb');
        if (i < 0 && rv.type) r.approximated.push(`Reverb ${rv.type} → ${REVERB[type.includes('room') ? 1 : 4]}`);
        U(0x6d, rv.time);
      }
      if (ds?.level) r.mapped.push('Distortion');
      for (const [k, e] of Object.entries(others)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (not on the ${unitName})`);
    }
    return { data: d, report: tidy(r), choices };
  }

  return { toCommon, fromCommon };
}
