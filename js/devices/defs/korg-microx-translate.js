// Korg microX program, combination, multi, drum kit and arpeggio pattern <-> the shared synth model
// (core/mainlib/common.js).
//
// A program is one or two oscillators (Single / Double), each a ROM multisample with its own pitch, filter, amp and
// two LFOs, plus the pitch EG, the insert effect and the two master effects; a Drums program plays a drum kit. The
// shared model reads each oscillator in use (`rom:<multisample>`, the plain synth waves as the model's own: Saw,
// Square, Sine...), OSC1's filter, amp and LFOs as the voice's; the 5-stage EGs (start, attack, decay, break / slope,
// sustain, release) read as ADSR: attack time, decay + slope, sustain level, release time. A combination is 8 timbres,
// a multi 16 tracks (program, status, channel, volume, pan, transpose, detune, key and velocity zones). A drum kit is
// 128 keys with a high and a low drum sample each (the high one is read). Arpeggio patterns are kept as they are.
//
// Everything is kept in `extra` (family "korg-microx"), so another microX restores it exactly.

import * as X from './korg-microx-data.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { copyCombiIntoMulti, copyMultiIntoCombi } from './korg-microx-commands.js';
import { MICROX, ALL_MODELS } from './korg-microx-model.js';
import { sampleNames, sampleBankName } from './korg-microx-params.js';
import { convertModel } from './korg-microx-files.js';

// one family for the microX and the X50 (one OS): extra.model says which; the other model's sounds are converted as
// Korg's editor converts the other model's files (multisample and drum sample numbers: convertModel)
const FAMILY = 'korg-microx';
const modelOfId = (id) => ALL_MODELS.find((m) => m.id === id) || MICROX;

// the ROM multisamples that are plain synth waves, by name (the microX's numbers 388 Saw, 397 Square, 403 Sine, 400
// Triangle-MG3, 385 Noise White, 394 Pulse-16%, 303 Fat Saws, 242 Sync Wave 1; the X50's lists name some differently)
const WAVE_NAMED = {
  Saw: 'saw', 'Saw-MG3': 'saw', 'Saw-Chroma': 'saw', Square: 'square', 'Square-mMG': 'square', 'Square-JP': 'square', Sine: 'sine', 'Sine-JP': 'sine',
  'Triangle-MG3': 'triangle', 'Noise White': 'noise', 'Noise-White': 'noise', 'Pulse-02%': 'pulse', 'Pulse-05%': 'pulse', 'Pulse-08%': 'pulse',
  'Pulse-16%': 'pulse', 'Pulse-33%': 'pulse', 'Pulse-40%': 'pulse', 'Fat Saws': 'supersaw',
};
// each shared-model wave as the first name the model has
const SYNTH_NAMES = {
  saw: ['Saw'], square: ['Square'], sine: ['Sine'], triangle: ['Triangle-MG3'], noise: ['Noise White', 'Noise-White'], pulse: ['Pulse-16%'],
  supersaw: ['Fat Saws', 'Saw'], 'double-saw': ['Fat Saws', 'Saw'], 'triangle-mod': ['Triangle-MG3'], feedback: ['Saw'], xmod: ['Sync Wave 1', 'Sync'],
  ramp: ['Saw'], juno: ['Saw'], 'hq-saw': ['Saw'], 'hq-square': ['Square'], 'la-saw': ['Saw'], 'la-square': ['Square'],
};
const synthWaves = (model) => Object.fromEntries(Object.entries(SYNTH_NAMES).map(([w, names]) => [w, Math.max(0, ...names.map((n) => model.multisamples.indexOf(n)).filter((i) => i >= 0).slice(0, 1))]));
// LFO waveforms (Triangle 0 ... Random6 (Vect.)) as the shared model's
const LFO_OF = ['triangle', 'triangle', 'triangle', 'saw', 'saw', 'square', 'sine', 'triangle', 'triangle', 'saw-down', 'saw', 'triangle', 'triangle', 'saw', 'saw', 'sample-hold', 'sample-hold', 'sample-hold', 'random', 'random', 'random'];
const LFO_TO = { triangle: 0, saw: 3, 'saw-down': 9, square: 5, sine: 6, 'sample-hold': 15, 'sample-glide': 18, random: 18, trapezoid: 0, chaos: 18 };
// effect types for the shared model's effect kinds
const FX_FOR = { chorus: 16, flanger: 20, phaser: 23, tremolo: 32, rotary: 40, distortion: 6, eq: 7, delay: 44, reverb: 52, other: 16 };
const KIT_STR = /^korg-microx-kit:(\d+)$/;

/** P: { program, combination, multi, drumkit } parameter lists of korg-microx.js (params with group, section, label);
 *  model: MICROX or X50 (korg-microx-model.js). */
export function microxTranslator(P, model = MICROX) {
  const MODEL_ID = model.id;
  const MS = model.multisamples;
  const DS = model.drumsamples;
  const SYNTH_WAVE = synthWaves(model);
  /** A sound of the same family: its bytes, converted when it comes from the other model (as Korg's editor loads the
   *  other model's file). */
  const own = (object, c, src, r) => {
    const from = modelOfId(c.extra?.model);
    if (from.key === model.key) return src;
    // the TRITON Le and the TR: one data format (Korg: either loads the other's), the samples each has are not the same
    if (from.song && model.song) {
      const gone = missingSamples(object, src, from);
      r.approximated.push(`a ${from.name} ${object}: its bytes as they are${gone.length ? ` (samples the ${model.name} has not: ${gone.join(', ')})` : ''}`);
      return src;
    }
    // the TRITON Le and the microX / X50 (another family byte): the bytes as they are (its sample and program numbers
    // are its own; Korg's editors convert only between the microX and X50)
    if ((from.family ?? 0x7a) !== (model.family ?? 0x7a)) {
      r.approximated.push(`a ${from.name} ${object}: its bytes kept (multisample, drum sample and program numbers are the ${from.name}'s)`);
      return src;
    }
    r.approximated.push(`a ${from.name} ${object}: ${object === 'program' || object === 'drumkit' ? 'its samples mapped as Korg\'s editor maps them' : 'kept as it is (its timbres\' programs are numbers)'}`);
    return convertModel(object, src, from.key, model.key);
  };
  /** The samples of another model's program or drum kit that this model does not have under the same bank and number. */
  function missingSamples(object, d, from) {
    const at = object === 'program' ? ((d[0x6c] & 3) === 2 ? [] : [['ms', 0x88, 0x86], ['ms', 0x8c, 0x8a], ...((d[0x6c] & 3) === 1 ? [['ms', 0x122, 0x120], ['ms', 0x126, 0x124]] : [])])
      : object === 'drumkit' ? Array.from({ length: 128 }, (_, k) => 0x10 + 0x20 * k).filter((o) => d[o + 0x1d] & 1).flatMap((o) => [['ds', o, o + 2], ['ds', o + 12, o + 14]]) : [];
    const out = new Set();
    for (const [which, b, n] of at) {
      const bank = d[b];
      const v = ((d[n] << 8) | d[n + 1]) & 0xfff;
      const theirs = sampleNames(from, which, bank);
      if (theirs && v >= theirs.length) continue; // a number that never sounded
      const same = bank !== 1 && sampleBankName(from, bank) === sampleBankName(model, bank) && v < (sampleNames(model, which, bank)?.length ?? 0);
      if (!same) out.add(theirs?.[v] ?? `${sampleBankName(from, bank)} ${v}`);
    }
    return [...out];
  }
  const finder = (params, keyOf, what) => {
    const map = new Map();
    for (const p of params) if (!p.spare && p.perf === undefined && p.test === undefined) { const k = keyOf(p); if (!map.has(k)) map.set(k, p); }
    return (a, b) => {
      const p = map.get(`${a}|${b}`);
      if (!p) throw new Error(`microX ${what}: no parameter ${a} ${b}`);
      return p;
    };
  };
  const PG = finder(P.program, (p) => `${p.group}|${p.fwLabel ?? p.label}`, 'program');
  const io = (F, d, r) => ({
    g: (a, b) => readParam(d, F(a, b)),
    set: (a, b, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, F(a, b), Math.round(v)); if (what && r) r.mapped.push(what); },
  });

  // ------------------------------------------------------------ program
  const eg5 = (g, card) => ({
    attack: g(card, 'Attack Time') / 99, decay: (g(card, 'Decay Time') + g(card, 'Slope Time')) / 198,
    sustain: Math.max(0, g(card, 'Sustain Level')) / 99, release: g(card, 'Release Time') / 99,
  });
  const waveOf = (n, bank = 0) => {
    const names = sampleNames(model, 'ms', bank);
    return names ? WAVE_NAMED[names[n]] || `rom:${names[n] ?? n}` : `sample:${sampleBankName(model, bank)} ${n}`;
  };
  const oscOf = (g, o) => {
    const c = o === 1 ? 'OSC1' : 'OSC2';
    const tune = g(c, 'Tune');
    return {
      wave: waveOf(g(c, 'High Multisample'), g(c, 'High MS Bank')),
      coarse: 12 * g(c, 'Octave') + g(c, 'Transpose') + Math.trunc(tune / 100), fine: tune % 100,
      level: g(c, 'High Level') / 127,
      ...(g(c, 'Low Multisample') !== g(c, 'High Multisample') ? { velocityLayer: waveOf(g(c, 'Low Multisample'), g(c, 'Low MS Bank')) } : {}),
    };
  };
  function effectsOf(g, groupOf) {
    const out = {};
    const name = (t) => X.EFFECT_TYPES[t] || '';
    const ifx = g(groupOf.ifx, 'Insert Effect');
    if (ifx && g(groupOf.ifx, 'IFX On/Off')) out.modulation = { type: name(ifx), level: 1 };
    for (const [n, k] of [[1, 'Master Effect 1'], [2, 'Master Effect 2']]) {
      const t = g(groupOf.mfx, k);
      if (!t || !g(groupOf.mfx, `MFX${n} On/Off`)) continue;
      const level = g(groupOf.mfx, `Return${n}`) / 127;
      const kind = effectKind(name(t));
      if (kind === 'reverb' && !out.reverb) out.reverb = { type: name(t), level };
      else if (kind === 'delay' && !out.delay) out.delay = { type: name(t), level };
      else if (!out.modulation) out.modulation = { type: name(t), level };
      else if (!out.chorus) out.chorus = { type: name(t), level };
    }
    return out;
  }
  function programToCommon(d) {
    const { g } = io(PG, d);
    const mode = g('Program Basic', 'Oscillator Mode');
    const osc = mode === 2 ? [{ wave: `korg-microx-kit:${g('OSC1', 'High Multisample')}`, coarse: 0, fine: 0, level: g('OSC1', 'High Level') / 127 }]
      : [oscOf(g, 1), ...(mode === 1 ? [oscOf(g, 2)] : [])];
    const lfo = (n) => ({ wave: LFO_OF[g(`OSC1 LFO${n}`, 'Waveform')] || 'triangle', rate: g(`OSC1 LFO${n}`, 'Frequency') / 99, fade: g(`OSC1 LFO${n}`, 'Fade') / 99 });
    const a1 = g('Amp1 Level/Pan', 'Amp1 Level') / 127;
    const a2 = mode === 1 ? g('Amp2 Level/Pan', 'Amp2 Level') / 127 : 0;
    const voiceMode = g('Program Basic', 'Voice Assign Mode') ? (g('Program Basic', 'Legato') ? 'legato' : 'mono') : 'poly';
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: voiceMode, portamento: { on: !!g('OSC1 Pitch', 'Porta. Enable'), time: g('OSC1 Pitch', 'Porta. Time') / 127 },
        bendUp: g('OSC1 Pitch', 'Pitch Bend +'), bendDown: -g('OSC1 Pitch', 'Pitch Bend -'),
      },
      osc,
      mix: { balance: mode === 1 && (a1 || a2) ? (a2 - a1) / Math.max(a1, a2) : -1 },
      pitch: {
        lfo1: g('OSC1 Pitch LFO', 'LFO1 Intensity') / 115, lfo2: g('OSC1 Pitch LFO', 'LFO2 Intensity') / 115,
        envDepth: g('OSC1 Pitch', 'Pitch EG Intensity') / 115,
        env: { attack: g('Pitch EG', 'Attack Time') / 99, decay: g('Pitch EG', 'Decay Time') / 99 }, target: 'osc1+2',
      },
      filter: {
        type: 'lpf', slope: g('Filter1 Basic', 'Filter1 Type') ? 12 : 24, cutoff: g('Filter1 Basic', 'A Frequency') / 99,
        resonance: g('Filter1 Basic', 'A Resonance') / 99, keyTrack: g('Filter1 Mod.1', 'KBDTrk Int. to A') / 99,
        envDepth: g('Filter1 Mod.1', 'Intensity to A') / 99, lfo1: g('Filter1 LFO Mod.', 'LFO1 Int. to A') / 99,
        lfo2: g('Filter1 LFO Mod.', 'LFO2 Int. to A') / 99, env: eg5(g, 'Filter1 EG'),
      },
      amp: {
        level: Math.max(a1, a2), lfo1: g('Amp1 Mod.', 'LFO1 Intensity') / 99, lfo2: g('Amp1 Mod.', 'LFO2 Intensity') / 99,
        pan: g('Amp1 Level/Pan', 'Amp1 Pan') === 0 ? 'auto' : 'off', env: eg5(g, 'Amp1 EG'),
      },
      lfo: [lfo(1), lfo(2)],
      effects: effectsOf(g, { ifx: 'IFX Setup', mfx: 'MFX Setup' }),
      extra: { family: FAMILY, model: MODEL_ID, program: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }

  /** A sample name in the banks after the ROM the model has names of (the TR's EX): [bank, number], or null. */
  const inBanks = (which, name) => {
    for (const b of Object.keys(model.sampleBanks || {}).map(Number)) { const n = sampleNames(model, which, b)?.indexOf(name) ?? -1; if (n >= 0) return [b, n]; }
    return null;
  };
  /** The wave of a shared-model oscillator as a multisample number (exact, or the nearest name / synth wave). */
  function multisampleFor(w, r, what) {
    const s = String(w || 'saw');
    const rom = /^rom:(.*)$/.exec(s);
    if (rom) {
      const exact = MS.indexOf(rom[1]);
      if (exact >= 0) return exact;
      const i = nearestName(rom[1], MS);
      if (i >= 0) { r.approximated.push(`${what} ${rom[1]} → ${MS[i]}`); return i; }
      r.approximated.push(`${what} ${rom[1]} → Saw (no similar multisample)`);
      return SYNTH_WAVE.saw;
    }
    const n = SYNTH_WAVE[s];
    if (n === undefined) { r.approximated.push(`${what} ${s} → Saw`); return SYNTH_WAVE.saw; }
    if (!['saw', 'square', 'sine', 'triangle', 'noise'].includes(s)) r.approximated.push(`${what} ${s} → ${MS[n]}`);
    return n;
  }
  const egInto = (set, card, e, levels = true) => {
    if (!e) return;
    set(card, 'Attack Time', (e.attack ?? 0) * 99);
    set(card, 'Decay Time', (e.decay ?? 0) * 99);
    set(card, 'Slope Time', 0);
    set(card, 'Sustain Level', (e.sustain ?? 1) * 99);
    set(card, 'Release Time', (e.release ?? 0) * 99);
    if (levels) { set(card, 'Start Level', 0); set(card, 'Attack Level', 99); set(card, 'Break Level', (e.sustain ?? 1) * 99); }
  };
  function effectsInto(set, g, fx, r, groupOf, sends) {
    const kindOf = (e) => effectKind(e?.type || '');
    const pick = (e, want) => {
      const exact = X.EFFECT_TYPES.indexOf(String(e?.type || ''));
      if (exact > 0) return exact;
      const t = FX_FOR[want] ?? FX_FOR.other;
      r.approximated.push(`${e?.type || want} → ${X.EFFECT_TYPES[t]} (its settings at the type's defaults)`);
      return t;
    };
    const mod = fx?.modulation?.level > 0 ? fx.modulation : fx?.chorus?.level > 0 ? fx.chorus : null;
    const rv = fx?.reverb?.level > 0 ? fx.reverb : null;
    const dl = fx?.delay?.level > 0 ? fx.delay : null;
    if (mod) {
      set(groupOf.ifx, 'Insert Effect', pick(mod, kindOf(mod)), `Insert effect ${mod.type || ''}`.trim());
      set(groupOf.ifx, 'IFX On/Off', 1);
      sends.ifx = true;
    } else set(groupOf.ifx, 'IFX On/Off', 0);
    set(groupOf.mfx, 'MFX1 On/Off', dl ? 1 : 0);
    set(groupOf.mfx, 'MFX2 On/Off', rv ? 1 : 0);
    if (dl) { set(groupOf.mfx, 'Master Effect 1', pick(dl, 'delay'), 'Delay (master effect 1)'); set(groupOf.mfx, 'Return1', 127); }
    if (rv) { set(groupOf.mfx, 'Master Effect 2', pick(rv, 'reverb'), 'Reverb (master effect 2)'); set(groupOf.mfx, 'Return2', 127); }
    sends.mfx1 = dl ? dl.level : 0;
    sends.mfx2 = rv ? rv.level : 0;
  }
  function programFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const src = own('program', c, fromBase64(c.extra.program), r);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} program bytes (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    const { g, set } = io(PG, d, r);
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    const kit = KIT_STR.exec(String(oscs[0].wave || ''));
    const double = !kit && oscs.length > 1;
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond OSC1 / OSC2`);
    set('Program Basic', 'Oscillator Mode', kit ? 2 : double ? 1 : 0, kit ? 'Drums mode' : double ? 'Double mode' : 'Single mode');
    const bal = double ? (c.mix?.balance ?? 0) : -1;
    (kit ? [] : oscs.slice(0, double ? 2 : 1)).forEach((o, k) => {
      const card = k ? 'OSC2' : 'OSC1';
      const name = /^rom:(.*)$/.exec(String(o.wave || ''))?.[1];
      const later = name && !MS.includes(name) ? inBanks('ms', name) : null;
      const [msBank, ms] = later || [0, multisampleFor(o.wave, r, `OSC ${k + 1} wave`)];
      set(card, 'High MS Bank', msBank); set(card, 'Low MS Bank', msBank);
      set(card, 'High Multisample', ms, `OSC ${k + 1} multisample`); set(card, 'Low Multisample', ms);
      set(card, 'High Level', 127 * (o.level ?? 1)); set(card, 'Low Level', 127 * (o.level ?? 1));
      if (typeof o.coarse === 'number') {
        const oct = clamp(Math.round(o.coarse / 12), -2, 1);
        const tr = clamp(o.coarse - 12 * oct, -12, 12);
        set(card, 'Octave', oct); set(card, 'Transpose', tr, `OSC ${k + 1} tuning`);
        if (o.coarse !== 12 * oct + tr) r.approximated.push(`OSC ${k + 1} coarse ${o.coarse} → ${12 * oct + tr}`);
      } else if (typeof o.coarse === 'string') { set(card, 'Octave', o.coarse === 'wide+' ? 1 : -2); r.approximated.push(`OSC ${k + 1} range ${o.coarse} → an octave`); }
      if (typeof o.fine === 'number') set(card, 'Tune', o.fine);
      if (o.sync) r.dropped.push('Oscillator sync');
      const amp = k ? 'Amp2 Level/Pan' : 'Amp1 Level/Pan';
      const bf = k === 0 ? (bal > 0 ? 1 - bal : 1) : (bal < 0 ? 1 + bal : 1);
      set(amp, k ? 'Amp2 Level' : 'Amp1 Level', 127 * (c.amp?.level ?? 1) * bf, `OSC ${k + 1} level`);
    });
    if (kit) { set('OSC1', 'High Multisample', Number(kit[1]), 'Drum kit'); }
    // the voice's filter, amp, pitch and LFOs: OSC1's, and OSC2's alike in Double mode
    const f = c.filter || {};
    const a = c.amp || {};
    const p = c.pitch || {};
    const [l1, l2] = c.lfo || [];
    for (const n of double ? [1, 2] : [1]) {
      const F = `Filter${n}`;
      if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass (the ${model.name} filters are low pass, or low pass and high pass)`);
      set(`${F} Basic`, `${F} Type`, f.slope === 12 ? 1 : 0);
      if (f.cutoff !== undefined) set(`${F} Basic`, 'A Frequency', f.cutoff * 99, 'Cutoff');
      if (f.resonance !== undefined) set(`${F} Basic`, 'A Resonance', f.resonance * 99, 'Resonance');
      if (f.keyTrack !== undefined) set(`${F} Mod.1`, 'KBDTrk Int. to A', f.keyTrack * 99, 'Filter key track');
      if (f.envDepth !== undefined) set(`${F} Mod.1`, 'Intensity to A', f.envDepth * 99, 'Filter EG intensity');
      if (f.lfo1 !== undefined) set(`${F} LFO Mod.`, 'LFO1 Int. to A', f.lfo1 * 99);
      if (f.lfo2 !== undefined) set(`${F} LFO Mod.`, 'LFO2 Int. to A', f.lfo2 * 99);
      if (f.env) { egInto(set, `${F} EG`, f.env); r.mapped.push('Filter EG'); }
      if (a.env) { egInto(set, `Amp${n} EG`, a.env); r.mapped.push('Amp EG'); }
      if (a.lfo1 !== undefined) set(`Amp${n} Mod.`, 'LFO1 Intensity', a.lfo1 * 99);
      if (a.lfo2 !== undefined) set(`Amp${n} Mod.`, 'LFO2 Intensity', a.lfo2 * 99);
      const O = `OSC${n}`;
      if (p.lfo1 !== undefined) set(`${O} Pitch LFO`, 'LFO1 Intensity', p.lfo1 * 115, 'Pitch LFO 1');
      if (p.lfo2 !== undefined) set(`${O} Pitch LFO`, 'LFO2 Intensity', p.lfo2 * 115, 'Pitch LFO 2');
      if (p.envDepth !== undefined) set(`${O} Pitch`, 'Pitch EG Intensity', p.envDepth * 115, 'Pitch EG intensity');
      for (const [k, l] of [[1, l1], [2, l2]]) {
        if (!l) continue;
        if (l.wave) { const w = LFO_TO[l.wave]; set(`${O} LFO${k}`, 'Waveform', w ?? 0, `LFO ${k} wave`); if (w === undefined) r.approximated.push(`LFO ${k} ${l.wave} → Triangle 0`); }
        if (l.rate !== undefined) set(`${O} LFO${k}`, 'Frequency', l.rate * 99, `LFO ${k} frequency`);
        if (l.fade !== undefined) set(`${O} LFO${k}`, 'Fade', l.fade * 99);
      }
      const v = c.voice || {};
      if (v.portamento) { set(`${O} Pitch`, 'Porta. Enable', v.portamento.on ? 1 : 0, 'Portamento'); set(`${O} Pitch`, 'Porta. Time', (v.portamento.time ?? 0) * 127); }
      if (v.bendUp !== undefined) set(`${O} Pitch`, 'Pitch Bend +', clamp(v.bendUp, -60, 12), 'Bend range up');
      if (v.bendDown !== undefined) set(`${O} Pitch`, 'Pitch Bend -', clamp(-v.bendDown, -60, 12), 'Bend range down');
    }
    if (p.env) { set('Pitch EG', 'Attack Time', (p.env.attack ?? 0) * 99); set('Pitch EG', 'Decay Time', (p.env.decay ?? 0) * 99); set('Pitch EG', 'Start Level', 0); set('Pitch EG', 'Attack Level', 99); set('Pitch EG', 'Release Level', 0); r.mapped.push('Pitch EG'); }
    const v = c.voice || {};
    if (v.mode) {
      set('Program Basic', 'Voice Assign Mode', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Voice assign mode');
      set('Program Basic', 'Legato', v.mode === 'legato' || v.legato ? 1 : 0);
      if (v.mode === 'unison') r.approximated.push('Unison → Poly');
    }
    if (typeof v.octave === 'number' && v.octave) r.approximated.push('Octave shift → the oscillators\' Octave only when it fits -2..+1');
    if (a.pan === 'auto') set('Amp1 Level/Pan', 'Amp1 Pan', 0, 'Random pan');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    const sends = {};
    effectsInto(set, g, c.effects, r, { ifx: 'IFX Setup', mfx: 'MFX Setup' }, sends);
    set('BUS', 'BUS Select', sends.ifx ? 1 : 0);
    if (sends.ifx) { set('IFX Setup', 'Send1(MFX1)', sends.mfx1 * 127); set('IFX Setup', 'Send2(MFX2)', sends.mfx2 * 127); }
    else { set('BUS', 'OSC1 Send1', sends.mfx1 * 127); set('BUS', 'OSC1 Send2', sends.mfx2 * 127); }
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ combination and multi
  const PART_OF = { combination: { count: 8, kind: 'combination', key: 'combination' }, multi: { count: 16, kind: 'performance', key: 'multi' } };
  const partFinders = {
    combination: finder(P.combination, (p) => `${p.section}|${p.label}`, 'combination'),
    multi: finder(P.multi, (p) => `${p.section}|${p.label}`, 'multi'),
  };
  const commonFinders = {
    combination: finder(P.combination.filter((p) => !/^t\d/.test(p.section || '')), (p) => `${p.group}|${p.label}`, 'combination'),
    multi: finder(P.multi.filter((p) => !/^t\d/.test(p.section || '')), (p) => `${p.group}|${p.label}`, 'multi'),
  };
  function soundToCommon(object, d) {
    const F = partFinders[object];
    const g = (s, l) => readParam(d, F(s, l));
    const parts = Array.from({ length: PART_OF[object].count }, (_, i) => {
      const s = `t${i}`;
      const ch = g(s, 'MIDI Channel');
      return {
        on: g(s, 'Status') === 0 || (object === 'multi' && g(s, 'Status') === 2), channel: ch === 16 ? null : ch, global: ch === 16, program: g(s, 'Program Select'),
        level: g(s, 'Volume') / 127, pan: g(s, 'Pan') === 0 ? 0 : (g(s, 'Pan') - 64) / 63, transpose: g(s, 'Transpose'), fine: g(s, 'Detune (BPM Adj.)'),
        low: g(s, 'Bottom Key'), high: g(s, 'Top Key'), velLow: g(s, 'Bottom Velocity'), velHigh: g(s, 'Top Velocity'),
      };
    });
    const on = parts.filter((p) => p.on);
    const oneChannel = on.length && on.every((p) => p.global || p.channel === on[0].channel);
    const keyed = on.some((p) => p.low > 0 || p.high < 127);
    const vel = on.some((p) => p.velLow > 1 || p.velHigh < 127);
    const keyMode = object === 'multi' || !oneChannel ? 'multi' : on.length <= 1 ? 'single' : keyed ? 'split' : vel ? 'velocity-switch' : 'layer';
    const C = commonFinders[object];
    const gc = (a, b) => readParam(d, C(a, b));
    return {
      model: COMMON_MODEL, kind: PART_OF[object].kind, keyMode, tempo: gc('Arp Setup', 'Tempo'),
      parts: parts.map(({ global, ...p }) => (global ? { ...p, channel: 0 } : p)),
      effects: effectsOf(gc, { ifx: 'IFX Setup', mfx: 'MFX Setup' }),
      extra: { family: FAMILY, model: MODEL_ID, [object]: toBase64(d), match: hashBytes(d.subarray(16)), globalChannel: parts.map((p) => p.global) },
    };
  }
  function soundFromCommon(object, c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const mine = c.extra?.family === FAMILY ? (c.extra[object] || c.extra[object === 'multi' ? 'combination' : 'multi']) : null;
    if (mine) {
      const src = own(object, c, fromBase64(mine), r);
      if (c.extra[object]) {
        d.set(src.subarray(0, d.length));
        r.mapped.push(`all ${Math.min(src.length, d.length)} ${object} bytes (same family: ${c.extra.model})`);
        return { data: d, report: r };
      }
      // a combination into a multi or the reverse: the common settings and the 8 timbres / first 8 tracks with their
      // Tone Adjust, as the multi's "Copy From Combi" (with Effects, To Track 1-8) does (korg-microx-commands.js)
      const out = object === 'multi' ? copyCombiIntoMulti(P, d, src, { keepName: false }) : copyMultiIntoCombi(P, d, src, { keepName: false });
      d.set(out);
      r.mapped.push('the effects, arpeggiators and controls, and 8 timbres / tracks (same family)');
      if (object === 'combination') r.dropped.push('Tracks 9-16 of the multi');
      return { data: d, report: tidy(r) };
    }
    const F = partFinders[object];
    const set = (s, l, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, F(s, l), Math.round(v)); if (what) r.mapped.push(what); };
    const parts = (c.parts || []).filter(Boolean);
    const n = PART_OF[object].count;
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode);
    for (let i = 0; i < n; i++) {
      const s = `t${i}`;
      const p = parts[i];
      if (!p) { set(s, 'Status', 1); continue; }
      const k = i + 1;
      set(s, 'Status', p.on === false ? 1 : 0, `Part ${k} on / off`);
      set(s, 'MIDI Channel', layered && object === 'combination' ? 16 : typeof p.channel === 'number' ? p.channel & 15 : i & 15, `Part ${k} channel`);
      if (p.level !== undefined) set(s, 'Volume', p.level * 127, `Part ${k} volume`);
      if (typeof p.pan === 'number') set(s, 'Pan', clamp(64 + p.pan * 63, 1, 127));
      if (typeof p.transpose === 'number') {
        set(s, 'Transpose', clamp(p.transpose, -24, 24), `Part ${k} transpose`);
        if (Math.abs(p.transpose) > 24) r.approximated.push(`Part ${k} transpose ${p.transpose} → ±24`);
      }
      if (typeof p.fine === 'number') set(s, 'Detune (BPM Adj.)', p.fine);
      if (typeof p.low === 'number') set(s, 'Bottom Key', p.low, `Part ${k} key zone`);
      if (typeof p.high === 'number') set(s, 'Top Key', p.high);
      if (typeof p.velLow === 'number') set(s, 'Bottom Velocity', Math.max(1, p.velLow), `Part ${k} velocity zone`);
      if (typeof p.velHigh === 'number') set(s, 'Top Velocity', Math.max(1, p.velHigh));
    }
    if (parts.length > n) r.dropped.push(`${parts.length - n} part(s) beyond the ${n} ${object === 'multi' ? 'tracks' : 'timbres'}`);
    if (c.keyMode === 'split' && typeof c.splitPoint === 'number' && parts.length >= 2) {
      set('t0', 'Bottom Key', c.splitPoint, 'Split point'); set('t1', 'Top Key', c.splitPoint - 1);
    }
    if (parts.length) r.approximated.push(`Part programs left to choose (another model's program numbers do not apply to the ${model.name})`);
    const C = commonFinders[object];
    const setc = (a, b, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, C(a, b), Math.round(v)); if (what) r.mapped.push(what); };
    if (typeof c.tempo === 'number') setc('Arp Setup', 'Tempo', clamp(c.tempo, 40, 240), 'Tempo');
    const sends = {};
    effectsInto(setc, null, c.effects, r, { ifx: 'IFX Setup', mfx: 'MFX Setup' }, sends);
    for (let i = 0; i < Math.min(n, parts.length); i++) {
      set(`t${i}`, 'BUS Select', sends.ifx ? 2 : 1);
      set(`t${i}`, 'Send1(MFX1)', (sends.mfx1 || 0) * 127);
      set(`t${i}`, 'Send2(MFX2)', (sends.mfx2 || 0) * 127);
    }
    if (c.arpeggio?.on) r.dropped.push('Arpeggio settings of another model');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ drum kit
  const KG = finder(P.drumkit, (p) => `${p.note}|${p.column}`, 'drum kit');
  function kitToCommon(d) {
    const g = (k, l) => readParam(d, KG(k, l));
    const notes = [];
    for (let k = 0; k < 128; k++) {
      if (!g(k, 'Assign')) continue; // a key without its own drum sample (factory kits: Assign off, sample 0)
      const ds = g(k, 'High Drumsample');
      const bank = model.bankIds ? g(k, 'High Drumsample Bank') : 0;
      const names = sampleNames(model, 'ds', bank);
      const pan = g(k, 'Pan');
      notes.push({
        note: k, wave: names ? `rom:${names[ds] ?? ds}` : `sample:${sampleBankName(model, bank)} ${ds}`, coarse: g(k, 'High Transpose'), fine: g(k, 'High Tune'),
        level: (g(k, 'Level High') + 99) / 198, pan: pan === 0 ? 0 : (pan - 64) / 63, muteGroup: g(k, 'Exclusive Group'),
        filter: { type: 'lpf', cutoff: (g(k, 'High Cutoff') + 64) / 127, resonance: (g(k, 'High Resonance') + 64) / 127 },
        env: { attack: (g(k, 'High Attack') + 64) / 127, decay: (g(k, 'High Decay') + 64) / 127 },
      });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: MODEL_ID, drumkit: toBase64(d), match: hashBytes(d.subarray(16)) } };
  }
  function kitFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.drumkit) {
      const src = own('drumkit', c, fromBase64(c.extra.drumkit), r);
      d.set(src.subarray(0, d.length));
      r.mapped.push(`all ${Math.min(src.length, d.length)} drum kit bytes (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    const set = (k, l, v) => { if (v === undefined || v === null || Number.isNaN(v)) return; writeParam(d, KG(k, l), Math.round(v)); };
    let mapped = 0;
    for (const nt of (c.notes || []).filter((x) => x && typeof x.note === 'number' && x.note >= 0 && x.note < 128)) {
      const k = nt.note;
      const w = /^rom:(.*)$/.exec(String(nt.wave || ''));
      let ds = w ? DS.indexOf(w[1]) : -1;
      let bank = 0;
      if (ds < 0 && w) { const later = inBanks('ds', w[1]); if (later) [bank, ds] = later; }
      if (ds < 0 && w) { ds = nearestName(w[1], DS); if (ds >= 0) r.approximated.push(`Key ${k}: ${w[1]} → ${DS[ds]}`); }
      if (ds < 0) { r.dropped.push(`Key ${k}: ${nt.wave || 'its sound'} (no similar drum sample)`); continue; }
      for (const side of ['High', 'Low']) {
        set(k, `${side} Drumsample Bank`, bank); set(k, `${side} Drumsample`, ds);
        if (typeof nt.coarse === 'number') set(k, `${side} Transpose`, clamp(nt.coarse, -64, 63));
        if (typeof nt.fine === 'number') set(k, `${side} Tune`, clamp(nt.fine, -99, 99));
        if (nt.level !== undefined) set(k, `Level ${side}`, nt.level * 198 - 99);
        if (nt.filter?.cutoff !== undefined) set(k, `${side} Cutoff`, nt.filter.cutoff * 127 - 64);
        if (nt.filter?.resonance !== undefined) set(k, `${side} Resonance`, nt.filter.resonance * 127 - 64);
        if (nt.env?.attack !== undefined) set(k, `${side} Attack`, nt.env.attack * 127 - 64);
        if (nt.env?.decay !== undefined) set(k, `${side} Decay`, nt.env.decay * 127 - 64);
      }
      set(k, 'Assign', 1); set(k, 'Note On Receive', 1);
      if (typeof nt.pan === 'number') set(k, 'Pan', clamp(64 + nt.pan * 63, 1, 127));
      if (typeof nt.muteGroup === 'number') set(k, 'Exclusive Group', clamp(nt.muteGroup, 0, 127));
      mapped++;
    }
    r.mapped.push(`${mapped} drum key(s): drum sample, tuning, level, pan, exclusive group`);
    return { data: d, report: tidy(r) };
  }

  return {
    programToCommon, programFromCommon,
    combiToCommon: (d) => soundToCommon('combination', d), combiFromCommon: (c, base) => soundFromCommon('combination', c, base),
    multiToCommon: (d) => soundToCommon('multi', d), multiFromCommon: (c, base) => soundFromCommon('multi', c, base),
    kitToCommon, kitFromCommon,
  };
}

// ------------------------------------------------------------------ arpeggio patterns
/** A user arpeggio pattern: no shared-model sections; another microX or X50 takes it exactly. */
export function patternToCommon(d, model = MICROX) {
  return { model: COMMON_MODEL, kind: 'arp-pattern', extra: { family: FAMILY, model: model.id, pattern: toBase64(d), match: hashBytes(d.subarray(16)) } };
}
export function patternFromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.pattern) {
    const src = fromBase64(c.extra.pattern);
    d.set(src.subarray(0, d.length));
    r.mapped.push('the whole pattern (same family)');
  } else r.dropped.push('an arpeggio pattern of another model (no shared pattern format)');
  return { data: d, report: r };
}

// a TRITON Le cue list (songs in order, repeats, Load FX): kept whole between units of the same model only, as its
// steps name that unit's song numbers
export function cueListToCommon(d, model) {
  return { model: COMMON_MODEL, kind: 'cue-list', extra: { family: FAMILY, model: model.id, cuelist: toBase64(d), match: hashBytes(d.subarray(16)) } };
}
export function cueListFromCommon(c, base, model) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.model === model.id && c.extra.cuelist) {
    d.set(fromBase64(c.extra.cuelist).subarray(0, d.length));
    r.mapped.push('the whole cue list (same model)');
  } else r.dropped.push('a cue list from another model (its steps name that unit\'s songs)');
  return { data: d, report: r };
}
