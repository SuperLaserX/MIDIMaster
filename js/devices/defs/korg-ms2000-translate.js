// Korg MS2000 program <-> the shared synth model (core/mainlib/common.js).
//
// A synth program has one or two timbres (Split / Dual); each timbre: OSC1 (Saw, Pulse, Tri, Sin, Vox Wave,
// 64 DWGS waves, Noise, Audio In) with two wave controls, OSC2 (Saw, Squ, Tri; Ring / Sync), noise, a
// multimode filter (24LPF, 12LPF, 12BPF, 12HPF) with EG1, an amp with EG2 (or Gate), two LFOs, four virtual
// patches (source -> destination with an intensity) and a motion sequencer. The shared model takes timbre 1:
// EG1 is the filter envelope, EG2 the amp envelope; virtual patches from an LFO or EG1 to Pitch, Cutoff or
// Amp give the model depths. Split / Dual: timbre 2 the same way in `layers[0]`, with `keyMode` ('split' |
// 'dual') and `splitPoint` (the lowest key of timbre 2). Vocoder: the carrier (OSC1, noise, the instrument
// input), voice, amp (EG2), LFOs and EG1 as the model has them, the vocoder itself in `vocoder` (formant shift,
// cutoff, resonance, E.F.Sense, levels, the 16 bands).
//
// `extra` carries the whole 254-byte program (family "korg-ms2000"), so another MS2000 takes it back exactly.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy } from './translate-helpers.js';

const FAMILY = 'korg-ms2000';
const MODEL_ID = 'korg-ms2000';

/** Write a name (12 characters, ASCII 32-126). */
export function setMs2000Name(d, name) {
  const s = String(name ?? '');
  for (let i = 0; i < 12; i++) {
    const c = s.charCodeAt(i);
    d[i] = Number.isNaN(c) ? 32 : Math.max(32, Math.min(126, c));
  }
  return d;
}

const OSC1_WAVES = ['saw', 'square', 'triangle', 'sine', 'rom:Vox Wave', 'dwgs', 'noise', 'audio-in'];
const OSC2_WAVES = ['saw', 'square', 'triangle'];
const LFO1_WAVES = ['saw', 'square', 'triangle', 'sample-hold'];
const LFO2_WAVES = ['saw', 'square', 'sine', 'sample-hold'];
const FILTERS = [{ type: 'lpf', slope: 24 }, { type: 'lpf', slope: 12 }, { type: 'bpf', slope: 12 }, { type: 'hpf', slope: 12 }];
const MODFX = ['chorus', 'ensemble', 'phaser'];
const DELAYS = ['stereo', 'cross', 'l/r'];
// virtual patch sources / destinations (the definition lists)
const SRC = { eg1: 0, eg2: 1, lfo1: 2, lfo2: 3 };
const DST = { pitch: 0, osc2: 1, cutoff: 4, amp: 5 };

// Options for the other models of the series (the microKorg, korg-microkorg.js): family / model (the `extra`
// tag: exact copies only within a family), split (the Voice Mode value of Split, null: none, Split goes as the
// layered mode), layerName, bands ([level key, pan key] per vocoder band: the microKorg has 8, each kept in two
// channel bytes) and vocEnd (the end of the vocoder data: 116 on the MS2000, 142 on the microKorg).
export function ms2000Translator({ params, initProgram, vocInit, family = FAMILY, model = MODEL_ID, split = 1, layerName = 'Dual', bands = null, vocEnd = 116 }) {
  // timbre parameter keys by their Table 10 offset (t: 0 timbre 1, 1 timbre 2), vocoder keys by Table 11
  const kt = (t) => (key) => `t${t + 1}_${key.toString(16)}`;
  const kv = (key) => `v${key.toString(16)}`;

  /** One timbre (0 or 1) as a shared-model patch. */
  function timbreToCommon(d, t) {
    const { get } = paramIO(params);
    const k = kt(t);
    const g = (off) => get(d, k(off));
    const eg = (o) => ({ attack: unit(g(o)), decay: unit(g(o + 1)), sustain: unit(g(o + 2)), release: unit(g(o + 3)) });
    const patches = [0, 1, 2, 3].map((n) => ({ src: g(0x32 + n * 3), dst: g(0x33 + n * 3), int: g(0x34 + n * 3) / 63 })).filter((p) => p.int);
    const depth = (src, dst) => patches.filter((p) => p.src === src && p.dst === dst).reduce((a, p) => a + p.int, 0);
    const w1 = g(0x09);
    const assign = g(0x00);
    const osc2mod = g(0x0e);
    const ampGate = g(0x1b) === 1;
    return {
      voice: {
        mode: ['mono', 'poly', 'unison'][assign] || 'poly',
        portamento: { on: g(0x07) > 0, time: unit(g(0x07)) },
        bendUp: Math.abs(g(0x08)), bendDown: Math.abs(g(0x08)),
        unisonDetune: g(0x02),
      },
      osc: [
        { wave: w1 === 5 ? `rom:DWGS ${g(0x0c) + 1}` : OSC1_WAVES[w1], coarse: g(0x04), fine: g(0x05), control1: unit(g(0x0a)), control2: unit(g(0x0b)), level: unit(g(0x11)) },
        { wave: OSC2_WAVES[g(0x0d)] || 'saw', coarse: g(0x04) + g(0x0f), fine: g(0x05) + Math.round((g(0x10) * 100) / 63), sync: osc2mod >= 2, level: unit(g(0x12)) },
      ],
      mix: { balance: Math.max(-1, Math.min(1, (g(0x12) - g(0x11)) / 127)), ring: osc2mod === 1 || osc2mod === 3, noise: unit(g(0x13)) },
      pitch: {
        lfo1: depth(SRC.lfo1, DST.pitch), lfo2: depth(SRC.lfo2, DST.pitch), envDepth: depth(SRC.eg1, DST.pitch),
        ...(depth(SRC.eg1, DST.pitch) ? { env: { attack: unit(g(0x1e)), decay: unit(g(0x1f)) } } : {}),
      },
      filter: {
        ...FILTERS[g(0x14)], cutoff: unit(g(0x15)), resonance: unit(g(0x16)), keyTrack: g(0x18) / 63, envDepth: g(0x17) / 63,
        lfo1: depth(SRC.lfo1, DST.cutoff), lfo2: depth(SRC.lfo2, DST.cutoff), env: eg(0x1e),
      },
      amp: {
        level: unit(g(0x19)), lfo1: depth(SRC.lfo1, DST.amp), lfo2: depth(SRC.lfo2, DST.amp),
        pan: g(0x1a) ? 'manual' : 'off', panValue: g(0x1a) / 63,
        env: ampGate ? { attack: 0, decay: 0, sustain: 1, release: 0 } : eg(0x23),
      },
      lfo: [{ wave: LFO1_WAVES[g(0x28)], rate: unit(g(0x29)) }, { wave: LFO2_WAVES[g(0x2d)], rate: unit(g(0x2e)) }],
    };
  }

  /** The vocoder program: carrier, voice, amp, LFOs as the model has them; the vocoder in `vocoder`. */
  function vocoderToCommon(d) {
    const { get } = paramIO(params);
    const g = (off) => get(d, kv(off));
    const eg = (o) => ({ attack: unit(g(o)), decay: unit(g(o + 1)), sustain: unit(g(o + 2)), release: unit(g(o + 3)) });
    const w = g(0x10);
    return {
      voice: { mode: ['mono', 'poly', 'unison'][g(0x00)] || 'poly', portamento: { on: g(0x0b) > 0, time: unit(g(0x0b)) }, bendUp: Math.abs(g(0x0c)), bendDown: Math.abs(g(0x0c)), unisonDetune: g(0x02) },
      osc: [{ wave: w === 5 ? `rom:DWGS ${g(0x13) + 1}` : OSC1_WAVES[w] === 'sine' ? 'sine' : OSC1_WAVES[w], coarse: g(0x08), fine: g(0x09), control1: unit(g(0x11)), control2: unit(g(0x12)), level: unit(g(0x18)) }],
      mix: { noise: unit(g(0x1a)) },
      amp: { level: unit(g(0x28)), env: eg(0x30) },
      lfo: [{ wave: LFO1_WAVES[g(0x38)], rate: unit(g(0x39)) }, { wave: LFO2_WAVES[g(0x40)], rate: unit(g(0x41)) }],
      vocoder: {
        formantShift: [0, 1, 2, -1, -2][g(0x20)] ?? 0, cutoff: g(0x21) / 63, resonance: unit(g(0x22)), efSense: unit(g(0x25)),
        modSource: g(0x23), modDepth: g(0x24) / 63, instLevel: unit(g(0x19)), directLevel: unit(g(0x29)), env: eg(0x34),
        bands: bands ? bands.map(([lk, pk]) => ({ level: unit(get(d, lk)), pan: get(d, pk) / 63 })) : Array.from({ length: 16 }, (_, i) => ({ level: unit(g(0x50 + i)), pan: g(0x60 + i) / 63 })),
      },
    };
  }

  function programToCommon(d) {
    const { get } = paramIO(params);
    const mode = (d[16] >> 4) & 3;
    const extra = { family, model, program: toBase64(d), match: toBase64(Uint8Array.from(d.subarray(12))) };
    const effects = {
      modulation: { type: MODFX[get(d, 'c18')] || 'chorus', level: unit(get(d, 'c1a')) },
      delay: { type: DELAYS[get(d, 'c15')] || 'stereo', time: unit(get(d, 'c16')), level: unit(get(d, 'c17')) },
    };
    if (mode === 3) return { model: COMMON_MODEL, kind: 'patch', ...vocoderToCommon(d), effects, extra };
    const out = { model: COMMON_MODEL, kind: 'patch', ...timbreToCommon(d, 0), effects, extra };
    if (mode === split || mode === 2) Object.assign(out, { keyMode: mode === split ? 'split' : 'dual', ...(mode === split ? { splitPoint: d[18] } : {}), layers: [timbreToCommon(d, 1)] });
    return out;
  }

  /** Shared-model patch fields into timbre t (0 or 1). */
  function timbreFromCommon(c, d, t, r) {
    const { set } = paramIO(params, r);
    const k = kt(t);
    const s = (off, v, what) => set(d, k(off), v, what && t ? `Timbre 2 ${what}` : what);
    const v = c.voice || {};
    if (v.mode) s(0x00, v.mode === 'mono' || v.mode === 'legato' ? 0 : v.mode === 'unison' ? 2 : 1, 'Assign');
    if (v.portamento) s(0x07, v.portamento.on ? Math.max(1, fromUnit(v.portamento.time)) : 0, 'Portamento');
    if (v.bendUp !== undefined) s(0x08, Math.min(12, Math.round(v.bendUp)), 'Bend Range');
    if (v.bendDown !== undefined && v.bendDown !== v.bendUp) r.approximated.push('Bend down = bend up (one Bend Range)');
    if (v.unisonDetune !== undefined) s(0x02, Math.min(99, Math.round(v.unisonDetune)), 'Unison Detune');
    const [o1 = { wave: 'saw' }, o2] = c.osc || [];
    const wave1 = String(o1.wave || 'saw');
    const dw = /^rom:DWGS (\d+)$/.exec(wave1);
    let w1 = dw ? 5 : OSC1_WAVES.indexOf(wave1);
    if (w1 < 0) { w1 = wave1 === 'supersaw' ? 0 : wave1 === 'triangle-mod' ? 2 : 0; r.approximated.push(`OSC1 wave ${wave1} -> ${['Saw', 'Pulse', 'Tri'][w1]}`); }
    s(0x09, w1, 'OSC1 Wave');
    if (dw) s(0x0c, Math.min(63, Number(dw[1]) - 1), 'DWGS Wave');
    if (o1.control1 !== undefined) s(0x0a, fromUnit(o1.control1), 'OSC1 Control 1');
    else if (o1.pulseWidth !== undefined && w1 === 1) s(0x0a, fromUnit(Math.abs(o1.pulseWidth - 0.5) * 2), 'OSC1 Control 1 (pulse width)');
    if (o1.control2 !== undefined) s(0x0b, fromUnit(o1.control2), 'OSC1 Control 2');
    if (o1.coarse !== undefined && typeof o1.coarse === 'number') s(0x04, Math.max(-24, Math.min(24, o1.coarse)), 'Transpose');
    if (o1.fine !== undefined) s(0x05, Math.max(-50, Math.min(50, Math.round(o1.fine))), 'Tune');
    if (o1.level !== undefined) s(0x11, fromUnit(o1.level), 'OSC1 Level');
    if (o2) {
      const w2 = OSC2_WAVES.indexOf(String(o2.wave));
      s(0x0d, w2 < 0 ? 0 : w2, 'OSC2 Wave');
      if (w2 < 0) r.approximated.push(`OSC2 wave ${o2.wave} -> Saw`);
      const rel = (typeof o2.coarse === 'number' ? o2.coarse : 0) - (typeof o1.coarse === 'number' ? o1.coarse : 0);
      s(0x0f, Math.max(-24, Math.min(24, rel)), 'OSC2 Semitone');
      if (o2.fine !== undefined) s(0x10, Math.max(-63, Math.min(63, Math.round(((o2.fine - (o1.fine || 0)) * 63) / 100))), 'OSC2 Tune');
      s(0x12, o2.level !== undefined ? fromUnit(o2.level) : o2.on === false ? 0 : 127, 'OSC2 Level');
      const ring = !!c.mix?.ring;
      s(0x0e, (ring ? 1 : 0) + (o2.sync ? 2 : 0), 'OSC2 Mod');
    } else s(0x12, 0, 'OSC2 Level');
    if (c.mix?.noise !== undefined) s(0x13, fromUnit(c.mix.noise), 'Noise Level');
    const f = c.filter || {};
    if (f.type) {
      const t = f.type === 'hpf' ? 3 : f.type === 'bpf' ? 2 : (f.slope ?? 24) >= 18 ? 0 : 1;
      s(0x14, t, 'Filter Type');
      if (!['lpf', 'hpf', 'bpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} -> 24LPF`);
    }
    if (f.cutoff !== undefined) s(0x15, fromUnit(f.cutoff), 'Cutoff');
    if (f.resonance !== undefined) s(0x16, fromUnit(f.resonance), 'Resonance');
    if (f.envDepth !== undefined) s(0x17, Math.round(f.envDepth * 63), 'EG1 Int');
    if (f.keyTrack !== undefined) s(0x18, Math.round(f.keyTrack * 63), 'Filter KBD Track');
    const env = (o, e, what) => { if (!e) return; s(o, fromUnit(e.attack), `${what} Attack`); s(o + 1, fromUnit(e.decay), `${what} Decay`); s(o + 2, fromUnit(e.sustain ?? 1), `${what} Sustain`); s(o + 3, fromUnit(e.release), `${what} Release`); };
    env(0x1e, f.env, 'EG1');
    const a = c.amp || {};
    if (a.level !== undefined) s(0x19, fromUnit(a.level), 'Amp Level');
    s(0x1b, 0, 'Amp EG2');
    env(0x23, a.env, 'EG2');
    if (a.pan === 'manual' && a.panValue !== undefined) s(0x1a, Math.round(a.panValue * 63), 'Panpot');
    const [l1, l2] = c.lfo || [];
    const lw = (list, w) => Math.max(0, list.indexOf(w === 'sine' && list === LFO1_WAVES ? 'triangle' : w === 'triangle' && list === LFO2_WAVES ? 'sine' : w));
    if (l1) { s(0x28, lw(LFO1_WAVES, l1.wave), 'LFO1 Wave'); if (l1.rate !== undefined) s(0x29, fromUnit(l1.rate), 'LFO1 Frequency'); }
    if (l2) { s(0x2d, lw(LFO2_WAVES, l2.wave), 'LFO2 Wave'); if (l2.rate !== undefined) s(0x2e, fromUnit(l2.rate), 'LFO2 Frequency'); }
    // modulation depths into the four virtual patches
    const want = [];
    const p = c.pitch || {};
    if (p.lfo1) want.push([SRC.lfo1, DST.pitch, p.lfo1, 'LFO1 -> Pitch']);
    if (p.lfo2) want.push([SRC.lfo2, DST.pitch, p.lfo2, 'LFO2 -> Pitch']);
    if (p.envDepth) want.push([SRC.eg1, DST.pitch, p.envDepth, 'EG1 -> Pitch']);
    if (f.lfo1) want.push([SRC.lfo1, DST.cutoff, f.lfo1, 'LFO1 -> Cutoff']);
    if (f.lfo2) want.push([SRC.lfo2, DST.cutoff, f.lfo2, 'LFO2 -> Cutoff']);
    if (a.lfo1) want.push([SRC.lfo1, DST.amp, a.lfo1, 'LFO1 -> Amp']);
    if (a.lfo2) want.push([SRC.lfo2, DST.amp, a.lfo2, 'LFO2 -> Amp']);
    want.slice(0, 4).forEach(([src, dst, depth, what], n) => {
      s(0x32 + n * 3, src); s(0x33 + n * 3, dst); s(0x34 + n * 3, Math.round(Math.max(-1, Math.min(1, depth)) * 63), `Virtual patch ${n + 1}: ${what}`);
    });
    for (let n = want.length; n < 4; n++) s(0x34 + n * 3, 0);
    for (const [, , , what] of want.slice(4)) r.dropped.push(`${what} (four virtual patches)`);
    if (c.osc?.length > 2) r.dropped.push(`oscillators 3-${c.osc.length}`);
  }

  /** Shared-model fields into a vocoder program (the vocoder layout at 38-115). */
  function vocoderFromCommon(c, d, r) {
    const { set } = paramIO(params, r);
    const s = (off, v, what) => set(d, kv(off), v, what && `Vocoder ${what}`);
    const v = c.voice || {};
    if (v.mode) s(0x00, v.mode === 'mono' || v.mode === 'legato' ? 0 : v.mode === 'unison' ? 2 : 1, 'Assign');
    if (v.portamento) s(0x0b, v.portamento.on ? Math.max(1, fromUnit(v.portamento.time)) : 0, 'Portamento');
    if (v.bendUp !== undefined) s(0x0c, Math.min(12, Math.round(v.bendUp)), 'Bend Range');
    if (v.unisonDetune !== undefined) s(0x02, Math.min(99, Math.round(v.unisonDetune)), 'Detune');
    const o = (c.osc || [])[0];
    if (o) {
      const w = String(o.wave || 'saw');
      const dw = /^rom:DWGS (\d+)$/.exec(w);
      let wi = dw ? 5 : w === 'sine' ? 3 : OSC1_WAVES.indexOf(w);
      if (wi < 0) { wi = 0; r.approximated.push(`carrier wave ${w} -> Saw`); }
      s(0x10, wi, 'Wave');
      if (dw) s(0x13, Math.min(63, Number(dw[1]) - 1), 'DWGS');
      if (o.control1 !== undefined) s(0x11, fromUnit(o.control1), 'Control 1');
      if (o.control2 !== undefined) s(0x12, fromUnit(o.control2), 'Control 2');
      if (typeof o.coarse === 'number') s(0x08, Math.max(-24, Math.min(24, o.coarse)), 'Transpose');
      if (o.fine !== undefined) s(0x09, Math.max(-50, Math.min(50, Math.round(o.fine))), 'Tune');
      if (o.level !== undefined) s(0x18, fromUnit(o.level), 'OSC 1 Level');
    }
    if ((c.osc || []).length > 1) r.dropped.push('the carrier has one oscillator');
    if (c.mix?.noise !== undefined) s(0x1a, fromUnit(c.mix.noise), 'Noise Level');
    const env = (off, e, what) => { if (!e) return; s(off, fromUnit(e.attack), `${what} Attack`); s(off + 1, fromUnit(e.decay), `${what} Decay`); s(off + 2, fromUnit(e.sustain ?? 1), `${what} Sustain`); s(off + 3, fromUnit(e.release), `${what} Release`); };
    if (c.amp?.level !== undefined) s(0x28, fromUnit(c.amp.level), 'Level');
    env(0x30, c.amp?.env, 'EG 2');
    const [l1, l2] = c.lfo || [];
    if (l1) { s(0x38, Math.max(0, LFO1_WAVES.indexOf(l1.wave === 'sine' ? 'triangle' : l1.wave)), 'LFO 1 Wave'); if (l1.rate !== undefined) s(0x39, fromUnit(l1.rate), 'LFO 1 Frequency'); }
    if (l2) { s(0x40, Math.max(0, LFO2_WAVES.indexOf(l2.wave === 'triangle' ? 'sine' : l2.wave)), 'LFO 2 Wave'); if (l2.rate !== undefined) s(0x41, fromUnit(l2.rate), 'LFO 2 Frequency'); }
    const vo = c.vocoder;
    if (vo) {
      if (vo.formantShift !== undefined) s(0x20, [0, 1, 2, -1, -2].indexOf(Math.max(-2, Math.min(2, Math.round(vo.formantShift)))), 'Formant Shift');
      if (vo.cutoff !== undefined) s(0x21, Math.round(Math.max(-1, Math.min(1, vo.cutoff)) * 63), 'Cutoff');
      if (vo.resonance !== undefined) s(0x22, fromUnit(vo.resonance), 'Resonance');
      if (vo.efSense !== undefined) s(0x25, fromUnit(vo.efSense), 'E.F.Sense');
      if (vo.modSource !== undefined) s(0x23, vo.modSource & 7, 'Mod Src');
      if (vo.modDepth !== undefined) s(0x24, Math.round(Math.max(-1, Math.min(1, vo.modDepth)) * 63), 'Mod Int');
      if (vo.instLevel !== undefined) s(0x19, fromUnit(vo.instLevel), 'Inst Level');
      if (vo.directLevel !== undefined) s(0x29, fromUnit(vo.directLevel), 'Direct Level');
      env(0x34, vo.env, 'EG 1');
      const list = vo.bands || [];
      // fewer bands here (the microKorg 8): neighbouring bands of a longer list are averaged
      const per = bands && list.length > bands.length ? list.length / bands.length : 1;
      const avg = (i, f) => { const xs = list.slice(Math.floor(i * per), Math.floor((i + 1) * per)).map((b) => b[f]).filter((x) => x !== undefined); return xs.length ? xs.reduce((a, x) => a + x, 0) / xs.length : undefined; };
      (bands || Array.from({ length: 16 }, (_, i) => [`v${(0x50 + i).toString(16)}`, `v${(0x60 + i).toString(16)}`])).forEach(([lk, pk], i) => {
        const level = avg(i, 'level');
        const pan = avg(i, 'pan');
        if (level !== undefined) set(d, lk, fromUnit(level), i ? undefined : 'band levels');
        if (pan !== undefined) set(d, pk, Math.round(Math.max(-1, Math.min(1, pan)) * 63), i ? undefined : 'band pans');
      });
    }
  }

  function programFromCommon(c, base) {
    const d = Uint8Array.from(base?.length === 254 ? base : initProgram());
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.program) {
      const src = fromBase64(c.extra.program);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} program bytes (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    const { set } = paramIO(params, r);
    const isVoc = (x) => ((x[16] >> 4) & 3) === 3;
    if (c.vocoder) {
      if (!isVoc(d)) { d.set(vocInit, 38); d.fill(0, vocEnd); }
      d[16] = (d[16] & 0xcf) | 0x30;
      r.mapped.push('Voice Mode Vocoder');
      vocoderFromCommon(c, d, r);
    } else {
      if (isVoc(d)) d.set(initProgram().subarray(38), 38);
      const layer = (c.layers || [])[0];
      const mode = layer ? (c.keyMode === 'split' && split !== null ? split : 2) : 0;
      d[16] = (d[16] & 0xcf) | (mode << 4);
      r.mapped.push(`Voice Mode ${mode === 0 ? 'Single (timbre 1)' : mode === split ? 'Split (timbres 1 and 2)' : `${layerName} (timbres 1 and 2)`}`);
      if (layer && (!['split', 'dual', undefined].includes(c.keyMode) || (c.keyMode === 'split' && split === null))) r.approximated.push(`key mode ${c.keyMode} -> ${layerName}`);
      timbreFromCommon(c, d, 0, r);
      if (layer) timbreFromCommon(layer, d, 1, r);
      if (mode === split && c.splitPoint !== undefined) set(d, 'c11', Math.max(0, Math.min(127, c.splitPoint)), 'Split Point');
      if ((c.layers || []).length > 1) r.dropped.push(`layers 2-${c.layers.length} (two timbres)`);
    }
    const fx = c.effects || {};
    if (fx.modulation?.type) { const t = MODFX.indexOf(fx.modulation.type); set(d, 'c18', t < 0 ? 0 : t, 'Mod FX Type'); if (fx.modulation.level !== undefined) set(d, 'c1a', fromUnit(fx.modulation.level), 'Mod FX Depth'); }
    if (fx.delay) { if (fx.delay.time !== undefined) set(d, 'c16', fromUnit(fx.delay.time), 'Delay Time'); if (fx.delay.level !== undefined) set(d, 'c17', fromUnit(fx.delay.level), 'Delay Depth'); }
    if (c.osc?.length > 2) r.dropped.push(`oscillators 3-${c.osc.length}`);
    return { data: d, report: tidy(r) };
  }

  return { programToCommon, programFromCommon };
}
