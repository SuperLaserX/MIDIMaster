// Novation Peak and Summit patch <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators, noise, ring modulation, filter with mod envelope 1, LFO 1 and 2; what has no control of its own uses slots
// of the modulation matrix. A patch comes back exactly from `extra`, also converted between the Peak and the Summit.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';
import { MORE, PSIZE, range } from './novation-peak-data.js';

const FAMILY = 'novation-peak';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVE_ID = ['sine', 'triangle', 'saw', 'square'], MORE_WAVE = 4;
const LFO_ID = ['triangle', 'saw', 'square', 'sample-hold'];
const FILTER = ['lpf', 'bpf', 'hpf'], DUAL = [0, 0, 2, 0, 0, 2, 0, 1, 2];
const FX_MODE = ['chorus', 'flanger', 'phaser'];
const CATS = ['none', 'pulsating', 'synth-bass', 'bell', 'other-synth', 'drums', 'keyboards', 'hard-lead', 'beat-groove', 'soft-pad', 'techno-synth', 'sound-fx', 'strings', 'none', 'none'];
const CAT_FROM = { ...Object.fromEntries(CATS.map((id, i) => [id, i]).reverse()), bass: 2, mallet: 3, 'ac-piano': 6, 'el-piano': 6, organ: 6, plucked: 10, 'soft-lead': 7, 'bright-pad': 9, orchestra: 12, 'synth-fx': 11, percussion: 5, 'synth-brass': 10, 'ac-brass': 10, 'hit-stab': 10 };
export const categoryOf = (d) => CATS[d[0x12]] ?? 'none';
export const setCategoryOf = (d, id) => { if (CAT_FROM[id] !== undefined) d[0x12] = CAT_FROM[id]; };

const SLOTS = 16, MATRIX = 0xfc, VELOCITY = 5, LFO = [8, 10]; // sources
const D_PITCH = 0, D_CUTOFF = 18, D_FM12 = 31; // destinations
const OSC = [0x30, 0x45, 0x5a], ENV = [0x92, 0x9b, 0xa3];
const wide = (d, b) => (d[b] << 1) | ((d[b + 1] >> 6) & 1);
const putWide = (d, b, v) => { const x = clamp(v, 0, 255); d[b] = x >> 1; d[b + 1] = (x & 1) << 6; };

export function peakTranslator(params, { id, summit, initPatch, patchName, putName, convertPatch }) {
  const features = (key, ids) => params.find((p) => p.key === key).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));
  /** The depth from one source to one destination, all slots together. */
  const depth = (d, from, to) => { const s = range(SLOTS).reduce((x, i) => { const b = MATRIX + 4 * i; return (d[b] === from && !d[b + 1]) || (d[b + 1] === from && !d[b]) ? x + (d[b + 3] === to ? d[b + 2] - 64 : 0) : x; }, 0); return Math.max(-63, Math.min(63, s)) / 63; };

  function toCommon(d) {
    const env = (n) => { const b = ENV[n]; return { attack: unit(d[b]), decay: unit(d[b + 1]), sustain: unit(d[b + 2]), release: unit(d[b + 3]) }; };
    const osc = [0, 1, 2].map((i) => {
      const b = OSC[i], level = wide(d, 0x6f + 2 * i) / 255, w = d[b + 8], wave = w === MORE_WAVE ? `rom:${MORE[d[b + 9] - 4] ?? MORE[0]}` : WAVE_ID[w] ?? 'saw';
      return {
        on: level > 0, wave: wave === 'saw' && d[b + 15] > 40 ? 'supersaw' : wave, coarse: Math.round(((wide(d, b + 1) - 128) * 12) / 127.5) + (d[b] - 64) * 12, fine: Math.max(-100, Math.min(100, wide(d, b + 3) - 128)), level,
        ...(wave === 'square' ? { pulseWidth: 1 - Math.min(1, Math.abs(bipolar(d[b + 11]))), pwmDepth: Math.abs(bipolar(d[b + 13])) } : {}), sync: d[b + 14] > 0,
      };
    });
    const noise = wide(d, 0x77) / 255;
    if (noise) osc.push({ on: true, wave: 'noise', level: noise });
    const [l1, l2] = [osc[0].level, osc[1].level], mode = d[0x22], shape = d[0x80] === 3 ? DUAL[d[0x165]] ?? 0 : d[0x80];
    const lfo = (i) => { const b = 0xab + 14 * i; return { wave: LFO_ID[d[b + 4]] ?? null, rate: wide(d, b + 1) / 255, fade: unit(d[b + 7]) }; };
    const fx = {}, wet = d[0xc9] ? 0 : unit(d[0x7c]);
    if (d[0xe5]) fx.modulation = { type: FX_MODE[d[0xec]] ?? 'chorus', level: unit(d[0xe5]) * wet, rate: unit(d[0xe7]), depth: unit(d[0xe8]) };
    if (d[0xcc]) fx.delay = { type: 'delay', time: unit(d[0xcd]), feedback: unit(d[0xd2]), level: unit(d[0xcc]) * wet };
    if (d[0xd9]) fx.reverb = { type: ['small room', 'medium hall', 'large hall'][d[0xda]] ?? 'large hall', time: unit(d[0xdb]), level: unit(d[0xd9]) * wet };
    if (d[0xc7]) fx.distortion = { type: 'distortion', level: unit(d[0xc7]) };
    const program = d.slice(0, PSIZE), cut = depth(d, VELOCITY, D_CUTOFF), bend = Math.abs(d[0x42] - 64);
    return {
      model: COMMON_MODEL, kind: 'patch', name: patchName(d), tempo: wide(d, 0xed),
      voice: { mode: mode > 2 ? (d[0x23] ? 'unison' : 'poly') : mode === 1 ? 'legato' : 'mono', portamento: { on: d[0x29] > 0, time: unit(d[0x27]) }, bendUp: bend, bendDown: bend, unisonDetune: Math.round(unit(d[0x24]) * 50) },
      osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: wide(d, 0x75) > 0, crossMod: depth(d, 0, D_FM12) },
      pitch: { lfo1: depth(d, LFO[0], D_PITCH), lfo2: (wide(d, 0x36) - 128) / 127.5, envDepth: bipolar(d[0x35]), env: { attack: unit(d[ENV[2]]), decay: unit(d[ENV[2] + 1]) } },
      filter: { type: FILTER[shape] ?? 'lpf', slope: d[0x7f] ? 24 : 12, cutoff: wide(d, 0x83) / 255, resonance: unit(d[0x82]), keyTrack: unit(d[0x81]), envDepth: bipolar(d[0x8a]), lfo1: (wide(d, 0x85) - 128) / 127.5, lfo2: depth(d, LFO[1], D_CUTOFF), env: env(1) },
      amp: { level: unit(d[0x7a]), env: env(0), pan: d[0x8e] === 64 ? 'off' : 'manual' },
      lfo: [lfo(0), lfo(1)], effects: fx,
      velocity: { on: d[0x96] !== 64 || d[0x9f] !== 64 || cut !== 0, depths: { level: bipolar(d[0x96]), modEnvelope: bipolar(d[0x9f]), cutoff: cut } },
      extra: { family: FAMILY, model: id, program: toBase64(program), match: hashBytes(program) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const from = fromBase64(c.extra.program).subarray(0, PSIZE);
      if (c.extra.model === id || !['novation-peak', 'novation-summit'].includes(c.extra.model)) { r.mapped.push('the whole patch (the same instrument)'); return { data: Uint8Array.from(from), report: r }; }
      const { data, lost } = convertPatch(from, summit);
      r.mapped.push('the whole patch'); r.approximated.push(...lost);
      return { data, report: r };
    }
    const d = putName(initPatch(), c.name || patchName(base) || 'Patch');
    const io = paramIO(params, r), choices = [];
    const put = (b, v, what) => { if (num(v)) { d[b] = clamp(v, 0, 127); if (what) r.mapped.push(what); } };
    const U = (b, v, what) => { if (num(v)) put(b, fromUnit(v), what); };
    const B = (b, v, what) => { if (num(v)) put(b, fromBipolar(v), what); };
    const W = (b, v, what) => { if (num(v)) { putWide(d, b, v); if (what) r.mapped.push(what); } };
    const env = (n, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(ENV[n] + i, x)); r.mapped.push(what); };
    let used = 0;
    const route = (from, to, amount, what) => {
      if (!amount || !num(amount)) return;
      if (used >= SLOTS) { r.dropped.push(`${what}: no free slot in the modulation matrix`); return; }
      d.set([from, 0, clamp(64 + amount * 63, 0, 127), to], MATRIX + 4 * used++);
      r.mapped.push(`${what} (modulation matrix)`);
    };

    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0, level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
      for (let i = 0; i < 3; i++) {
        const o = oscs[i], b = OSC[i], what = `Oscillator ${i + 1}`, key = `p0${(b + 8).toString(16)}`;
        if (!o) { putWide(d, 0x6f + 2 * i, 0); continue; }
        const pulse = o.wave === 'square' || o.wave === 'pulse', own = String(o.wave ?? '').startsWith('rom:') ? MORE.indexOf(o.wave.slice(4)) : -1;
        if (own >= 0) { d[b + 8] = MORE_WAVE; d[b + 9] = own + 4; r.mapped.push(`${what} wave`); }
        else if (o.wave === 'supersaw') { d[b + 8] = 2; put(b + 15, 90); put(b + 16, 40); r.mapped.push(`${what} supersaw (saw density)`); }
        else io.set(d, key, placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : o.wave || 'saw', features(key, WAVE_ID), o.wave === 'triangle-mod' ? 'triangle' : 'saw', { param: key }));
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, cents = Math.round(semi * 100 + (o.fine || 0)), st = Math.round(cents / 100);
        const oct = Math.max(-1, Math.min(2, Math.abs(st) <= 12 && st % 12 ? 0 : Math.round(st / 12))), rest = Math.max(-12, Math.min(12, st - 12 * oct));
        d[b] = 64 + oct; putWide(d, b + 1, 128 + Math.round((rest * 127.5) / 12)); r.mapped.push(`${what} pitch`);
        if (st - 12 * oct !== rest) r.approximated.push(`${what} pitch → ${12 * oct + rest} semitones`);
        putWide(d, b + 3, 128 + cents - st * 100); r.mapped.push(`${what} detune`);
        W(0x6f + 2 * i, level(o, i) * 255, `${what} level`);
        if (pulse) { if (num(o.pulseWidth)) put(b + 11, 64 + (1 - o.pulseWidth) * 63, `${what} pulse width`); if (o.pwmDepth) B(b + 13, o.pwmDepth, `${what} PWM by LFO 1`); }
        if (o.sync) { put(b + 14, 16); r.approximated.push(`${what} sync → Virtual sync`); }
      }
      if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
      W(0x77, noise ? (noise.level ?? 1) * 255 : 0, noise ? 'Noise level' : null);
      if (c.mix?.ring) { putWide(d, 0x75, 200); r.mapped.push('Ring modulator (oscillators 1 and 2)'); }
      if (c.mix?.crossMod) { route(0, D_FM12, c.mix.crossMod, 'Cross modulation'); r.approximated.push('Cross modulation → FM of oscillator 2 by oscillator 1'); }
    }

    const v = c.voice || {};
    if (v.mode) { d[0x22] = v.mode === 'mono' ? 0 : v.mode === 'legato' ? 1 : 3; if (v.mode === 'unison') d[0x23] = 2; r.mapped.push('Voice mode'); }
    if (num(v.unisonDetune)) put(0x24, (v.unisonDetune / 50) * 127, 'Unison detune');
    if (v.portamento) { d[0x29] = v.portamento.on ? 1 : 0; U(0x27, v.portamento.time, 'Portamento'); }
    if (num(v.bendUp)) {
      for (const b of OSC) put(b + 18, 64 + clamp(Math.abs(v.bendUp), 0, 24));
      r.mapped.push('Pitchbend range');
      if (Math.abs(v.bendUp) > 24) r.approximated.push('Pitchbend range → 24 semitones');
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitchbend range: the same up and down');
    }

    const f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (f.type) { const at = FILTER.indexOf(f.type); d[0x80] = Math.max(0, at); r.mapped.push('Filter type'); if (at < 0) r.approximated.push(`Filter ${f.type} → low pass`); }
    if (num(f.slope)) { d[0x7f] = f.slope > 15 ? 1 : 0; if (f.slope !== 12 && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → ${d[0x7f] ? 24 : 12} dB`); else r.mapped.push('Filter slope'); }
    if (num(f.cutoff)) W(0x83, f.cutoff * 255, 'Cutoff');
    U(0x82, f.resonance, 'Resonance'); B(0x8a, f.envDepth, 'Cutoff by mod envelope 1'); if (num(f.keyTrack)) put(0x81, fromUnit(Math.max(0, f.keyTrack)), 'Filter key track');
    env(1, f.env, 'Filter envelope (mod envelope 1)'); env(0, a.env, 'Amp envelope');
    if (f.lfo1) W(0x85, 128 + f.lfo1 * 127.5, 'LFO 1 to cutoff');
    route(LFO[1], D_CUTOFF, f.lfo2, 'LFO 2 to cutoff'); route(LFO[0], D_PITCH, p.lfo1, 'LFO 1 to pitch');
    for (const b of OSC) { if (p.lfo2) W(b + 6, 128 + p.lfo2 * 127.5); if (p.envDepth) B(b + 5, p.envDepth); }
    if (p.lfo2) r.mapped.push('LFO 2 to pitch');
    if (p.envDepth) { r.mapped.push('Mod envelope 2 to pitch'); if (p.env) { U(ENV[2], p.env.attack); U(ENV[2] + 1, p.env.decay); d[ENV[2] + 2] = 0; } }
    if (num(a.level)) U(0x7a, Math.max(0.05, a.level), 'Level');
    if (a.lfo1 || a.lfo2) { route(LFO[0], 15, a.lfo1, 'LFO 1 to volume'); route(LFO[1], 15, a.lfo2, 'LFO 2 to volume'); }
    if (a.pan === 'auto') { route(LFO[0], 38, 0.5, 'Auto pan'); r.approximated.push('Auto pan depth'); } else if (a.pan === 'manual') r.dropped.push('Pan position (not in the shared model)');
    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const b = 0xab + 14 * i, key = `p0${(b + 4).toString(16)}`;
      if (x.wave) io.set(d, key, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, features(key, LFO_ID), 'triangle', { param: key }));
      if (num(x.rate)) { d[b] = 0; W(b + 1, x.rate * 255, `LFO ${i + 1} rate`); }
      U(b + 7, x.fade, `LFO ${i + 1} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) {
      const on = vel.on !== false;
      B(0x96, on ? vel.depths.level : 0, 'Volume by velocity'); B(0x9f, on ? vel.depths.modEnvelope : 0, 'Mod envelope 1 by velocity');
      if (on) route(VELOCITY, D_CUTOFF, vel.depths.cutoff, 'Cutoff by velocity');
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (num(c.tempo) && c.tempo >= 40 && c.tempo <= 240) W(0xed, c.tempo, 'Tempo');

    const { modulation: m, delay: dl, reverb: rv, distortion: ds, ...others } = c.effects || {};
    if (ds?.level) U(0xc7, ds.level, 'Distortion');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone control');
    if (m?.level) {
      const type = String(m.type || 'chorus').toLowerCase(), at = type.includes('phas') ? 2 : type.includes('flang') ? 1 : 0;
      d[0xec] = at; U(0xe5, m.level); U(0xe7, m.rate); U(0xe8, m.depth); r.mapped.push(`Effect ${FX_MODE[at]}`);
      if (!/chorus|phas|flang/.test(type)) r.approximated.push(`Effect ${m.type} → chorus`);
    }
    if (dl?.level) { U(0xcc, dl.level, 'Delay'); U(0xcd, dl.time); d[0xd0] = 0; U(0xd2, dl.feedback); }
    if (rv?.level) {
      const type = String(rv.type || '').toLowerCase(), at = /small|room/.test(type) ? 0 : /medium|plate|chamber|stage/.test(type) ? 1 : 2;
      U(0xd9, rv.level, 'Reverb'); d[0xda] = at; d[0xde] = [0, 64, 127][at]; U(0xdb, rv.time);
      if (rv.type) r.approximated.push(`Reverb ${rv.type} → ${['small', 'medium', 'large'][at]}`);
    }
    for (const [k, e] of Object.entries(others)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
