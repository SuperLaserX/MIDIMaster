// Waldorf Pulse / Pulse Plus program <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators (1 and 2 pulse with width, sawtooth, triangle; 3 without width; 2 synced or cross modulated),
// noise, a 24 dB low-pass, Envelope 1 on the cutoff and Envelope 2 on the volume, two LFOs reached through the fixed
// pitch, cutoff and volume modulations and four free ones. Monophonic. A program of the same family (either model)
// comes back exactly from `extra`; elsewhere what the shared model has no word for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, featureIds, optionFeatures, placeFeatureReported, hashBytes } from './translate-helpers.js';

const FAMILY = 'waldorf-pulse';
const DATA = 69;
const TUNE_CENTS = 100 / 64; // a tune step is 1/64 semitone
const LFO = [1, 4]; // modulation sources LFO 1, LFO 2
const [ENV1, ENV2] = [6, 7];
// destinations: 0 all pitches, 1-3 one oscillator, 4-5 pulse widths, 10 cutoff, 12 volume
const DEST = { pitch: 0, pw1: 4, pw2: 5, cutoff: 10, volume: 12 };
const ADSR = { 1: [27, 28, 29, 30], 2: [33, 34, 35, 36] };

export function pulseTranslator(params, { modelId, unitName }) {
  const opts = (key) => params.find((p) => p.key === key).options;
  const waves = () => featureIds('osc-wave', opts('b18').slice(0, 3), modelId);
  const lfoWaves = () => featureIds('lfo-wave', opts('b24').map(([v, l]) => [v, l.replace(', clocked', '').replace('Sample & hold', 'S&H').replace('Pulse', 'Square')]), modelId);
  const { get } = paramIO(params);
  const g = (d, b) => get(d, `b${b}`);

  /** Every modulation that is on: the two fixed ones (pitch, cutoff) and the four free slots. */
  const routes = (d) => [
    { src: g(d, 40), amt: g(d, 39), dst: DEST.pitch }, { src: g(d, 66), amt: g(d, 65), dst: DEST.cutoff },
    ...[44, 47, 50, 53].map((b) => ({ src: g(d, b), amt: g(d, b + 1), dst: g(d, b + 2) })),
  ].filter((m) => m.src && m.amt !== 64);

  function toCommon(d) {
    const mods = routes(d);
    const depth = (src, dst) => { const m = mods.find((x) => x.src === src && x.dst === dst); return m ? bipolar(m.amt) : 0; };
    const env = (n) => { const [a, dc, s, r] = ADSR[n].map((b) => unit(g(d, b))); return { attack: a, decay: dc, sustain: s, release: r }; };
    const W = waves();
    const osc = [[6, 7, 8, 19, 9, DEST.pw1], [10, 11, 12, 20, 13, DEST.pw2], [16, 17, 18, 21]].map(([semi, tune, shape, level, pw, pwDest]) => ({
      on: g(d, level) > 0 && !(shape === 18 && g(d, shape) === 3), wave: W[g(d, shape)] ?? (shape === 12 ? 'xmod' : 'triangle'),
      coarse: g(d, semi) - 64, fine: Math.round((g(d, tune) - 32) * TUNE_CENTS), level: unit(g(d, level)),
      ...(pw ? { pulseWidth: unit(g(d, pw)), pwmDepth: Math.max(...LFO.map((s) => Math.abs(depth(s, pwDest)))) } : {}),
      ...(shape === 12 ? { sync: g(d, 14) === 1 } : {}),
    }));
    if (g(d, 22) > 0) osc.push({ on: true, wave: 'noise', level: unit(g(d, 22)) });
    const [l1, l2] = [unit(g(d, 19)), unit(g(d, 20))];
    const LW = lfoWaves();
    const penv = [ENV1, ENV2].find((s) => depth(s, DEST.pitch));
    const pan = g(d, 70);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: 'mono', legato: g(d, 32) === 0 && g(d, 38) === 0, portamento: { on: g(d, 41) > 0, time: unit(g(d, 41)) }, bendUp: g(d, 43), bendDown: g(d, 43) },
      osc,
      mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, crossMod: g(d, 12) === 3 ? 1 : 0 },
      pitch: { lfo1: depth(LFO[0], DEST.pitch), lfo2: depth(LFO[1], DEST.pitch), envDepth: penv ? depth(penv, DEST.pitch) : 0, ...(penv ? { env: { attack: env(penv === ENV1 ? 1 : 2).attack, decay: env(penv === ENV1 ? 1 : 2).decay } } : {}) },
      filter: {
        type: 'lpf', slope: 24, cutoff: unit(g(d, 61)), resonance: unit(g(d, 67)), keyTrack: (g(d, 62) - 64) / 32, envDepth: bipolar(g(d, 63)),
        lfo1: depth(LFO[0], DEST.cutoff), lfo2: depth(LFO[1], DEST.cutoff), env: env(1),
      },
      amp: { level: unit(g(d, 68)), lfo1: depth(LFO[0], DEST.volume), lfo2: depth(LFO[1], DEST.volume), env: env(2), pan: pan === 64 ? 'off' : 'manual' },
      lfo: [{ wave: LW[g(d, 24)] ?? 'triangle', rate: unit(g(d, 23)) }, { wave: 'triangle', rate: unit(g(d, 25)), fade: unit(g(d, 26)) }],
      velocity: { on: g(d, 64) !== 64 || g(d, 69) !== 64, depths: { cutoff: bipolar(g(d, 64)), level: bipolar(g(d, 69)) } },
      extra: { family: FAMILY, model: modelId, program: toBase64(d.slice(0, DATA)), match: hashBytes(d.slice(0, DATA)) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      d.set(fromBase64(c.extra.program).subarray(0, DATA));
      r.mapped.push(`the whole program (${c.extra.model === modelId ? 'the same instrument' : 'Pulse and Pulse Plus share it'})`);
      return { data: d, report: r };
    }
    const io = paramIO(params, r);
    const choices = [];
    const set = (b, v, what) => io.set(d, `b${b}`, v, what);
    const num = (v) => typeof v === 'number' && Number.isFinite(v);
    const U = (b, v, what) => { if (num(v)) set(b, fromUnit(v), what); };
    const B = (b, v, what) => { if (num(v)) set(b, fromBipolar(v), what); };
    const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);

    // oscillators: noise has its own level; the first three others take the three oscillators
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    const noise = all.find((o) => o.wave === 'noise');
    const oscs = all.filter((o) => o.wave !== 'noise');
    const bal = num(c.mix?.balance) ? c.mix.balance : 0;
    const level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
    if (all.length) {
      [[6, 7, 8, 19, 9, 'b8'], [10, 11, 12, 20, 13, 'b12'], [16, 17, 18, 21, null, 'b18']].forEach(([sb, tb, wb, lb, pb, key], i) => {
        const o = oscs[i];
        const name = `Oscillator ${i + 1}`;
        if (!o) { set(lb, 0); return; }
        const list = opts(key).slice(0, i === 1 ? 4 : 3);
        const feats = optionFeatures('osc-wave', list, modelId).map((f) => (f.value === 3 ? { ...f, id: 'xmod' } : f));
        const back = o.wave === 'sine' || o.wave === 'triangle-mod' ? 'triangle' : 'saw';
        const square = o.wave === 'square' || o.wave === 'pulse';
        const wave = square ? 'pulse' : o.wave || 'saw';
        set(wb, placeFeatureReported(r, choices, `${name} shape`, 'osc-wave', wave, feats, back, { param: key }));
        const cents = Math.round(semi(o.coarse) * 100 + (o.fine || 0));
        const st = Math.round(cents / 100);
        set(sb, 64 + st, `${name} pitch`);
        if (st < -48 || st > 48) r.approximated.push(`${name} pitch → ±48 semitones`);
        set(tb, 32 + Math.round((cents - st * 100) / TUNE_CENTS), `${name} tune`);
        set(lb, fromUnit(level(o, i)), `${name} level`);
        if (pb) U(pb, o.wave === 'square' && !num(o.pulseWidth) ? 1 : o.pulseWidth, `${name} pulse width`);
        else if (num(o.pulseWidth) && square) r.dropped.push('Oscillator 3 pulse width (fixed)');
      });
      if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
      set(22, noise ? fromUnit(noise.level ?? 1) : 0, noise ? 'Noise level' : null);
      const synced = oscs.findIndex((o) => o.sync);
      set(14, synced >= 0 ? 1 : 0, 'Sync');
      if (synced >= 0) r.approximated.push('Sync: on the Pulse oscillator 2 follows oscillator 3');
      if (c.mix?.crossMod && g(d, 12) !== 3) r.dropped.push('Cross modulation (a shape of oscillator 2)');
      if (c.mix?.ring) r.dropped.push('Ring modulator');
    }

    // voice
    const v = c.voice || {};
    if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push(`${v.mode === 'poly' ? 'Polyphonic' : 'Unison'} → mono (one voice)`);
    if (v.portamento) set(41, v.portamento.on === false ? 0 : Math.max(1, fromUnit(v.portamento.time)), 'Portamento time');
    if (num(v.bendUp)) { set(43, Math.abs(v.bendUp), 'Pitchbend range'); if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitchbend range: the same up and down'); }
    if (v.legato !== undefined || v.mode === 'legato') { const t = v.legato || v.mode === 'legato' ? 0 : 2; set(32, t); set(38, t, 'Envelope triggers'); }

    // modulations: cleared, then the pitch and cutoff slots, then the four free ones
    const clearing = c.pitch || c.filter || c.amp || c.osc;
    if (clearing) { set(40, 0); set(39, 64); set(66, 0); set(65, 64); for (const b of [44, 47, 50, 53]) { set(b, 0); set(b + 1, 64); set(b + 2, 0); } }
    const free = [44, 47, 50, 53];
    const route = (src, dst, amt, what) => {
      if (!num(amt) || !amt) return;
      if (dst === DEST.pitch && !g(d, 40)) { set(40, src); set(39, fromBipolar(amt), what); return; }
      if (dst === DEST.cutoff && !g(d, 66)) { set(66, src); set(65, fromBipolar(amt), what); return; }
      const b = free.shift();
      if (b === undefined) { r.dropped.push(`${what} (all modulations in use)`); return; }
      set(b, src); set(b + 1, fromBipolar(amt), what); set(b + 2, dst);
    };
    const env = (n, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(ADSR[n][i], x)); r.mapped.push(what); };

    const f = c.filter || {};
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    U(61, f.cutoff, 'Cutoff'); U(67, f.resonance, 'Resonance'); B(63, f.envDepth, 'Cutoff by Envelope 1');
    if (num(f.keyTrack)) set(62, 64 + Math.round(f.keyTrack * 32), 'Cutoff keytrack');
    env(1, f.env, 'Filter envelope (Envelope 1)');
    const a = c.amp || {};
    U(68, a.level, 'Volume'); env(2, a.env, 'Volume envelope (Envelope 2)');
    if (a.pan && a.pan !== 'off') r.dropped.push('Pan position (not in the shared model)');
    const p = c.pitch || {};
    route(LFO[0], DEST.pitch, p.lfo1, 'LFO 1 to pitch'); route(LFO[1], DEST.pitch, p.lfo2, 'LFO 2 to pitch');
    route(LFO[0], DEST.cutoff, f.lfo1, 'LFO 1 to cutoff'); route(LFO[1], DEST.cutoff, f.lfo2, 'LFO 2 to cutoff');
    route(LFO[0], DEST.volume, a.lfo1, 'LFO 1 to volume'); route(LFO[1], DEST.volume, a.lfo2, 'LFO 2 to volume');
    if (p.envDepth) { route(ENV1, DEST.pitch, p.envDepth, 'Envelope 1 to pitch'); r.approximated.push('Pitch envelope → Envelope 1 (shared with the filter)'); }
    oscs.slice(0, 2).forEach((o, i) => route(LFO[1], i ? DEST.pw2 : DEST.pw1, o.pwmDepth, `LFO 2 to pulse width ${i + 1}`));

    const [x1, x2] = c.lfo || [];
    if (x1) {
      U(23, x1.rate, 'LFO 1 speed');
      if (x1.wave) {
        const ids = lfoWaves();
        const feats = opts('b24').slice(0, 5).map(([value, label], i) => ({ value, label, id: ids[i] }));
        set(24, placeFeatureReported(r, choices, 'LFO 1 shape', 'lfo-wave', x1.wave, feats, 'triangle', { param: 'b24' }));
      }
      if (x1.fade) r.dropped.push('LFO 1 fade');
    }
    if (x2) { U(25, x2.rate, 'LFO 2 speed'); U(26, x2.fade, 'LFO 2 delay'); if (x2.wave && x2.wave !== 'triangle') r.approximated.push(`LFO 2 ${x2.wave} → its fixed triangle`); }
    const vel = c.velocity;
    if (vel?.depths) { const on = vel.on !== false; B(64, on ? vel.depths.cutoff : 0, 'Cutoff by velocity'); B(69, on ? vel.depths.level : 0, 'Volume by velocity'); }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the ${unitName})`);
    return { data: d, report: tidy(r), choices };
  }

  return { toCommon, fromCommon };
}
