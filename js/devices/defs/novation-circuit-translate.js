// Novation Circuit / Circuit Tracks patch <-> the shared synth model (core/mainlib/common.js).
//
// Two oscillators, noise, ring modulation, one filter with envelope 2, envelope 1 on the level, two LFOs, a chorus or phaser and
// a distortion; what goes from an LFO, an envelope or velocity to a pitch, a width or the cutoff uses the modulation matrix.
// A patch of either model comes back exactly from `extra`: both have the same layout.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';
import { WAVES, PSIZE, range } from './novation-circuit-data.js';

const FAMILY = 'novation-circuit', PULSE = 12, SQUARE = 13, SLOTS = 20, MATRIX = 124;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVE_ID = WAVES.map((x, i) => (i === 0 ? 'sine' : i === 1 ? 'triangle' : i < PULSE ? 'saw' : i <= SQUARE ? 'square' : `rom:${x}`));
const LFO_ID = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-hold'];
const FILTER = [['lpf', 12], ['lpf', 24], ['bpf', 6], ['bpf', 12], ['hpf', 12], ['hpf', 24]];
const VELOCITY = 4, LFO = [7, 9], ENV2 = 11; // sources
const D_PITCH = 0, D_WIDTH = 5, D_CUTOFF = 12; // destinations
const ENV = [70, 75];

export function circuitTranslator({ id, initPatch, patchName, putText, params }) {
  const features = (key, ids) => params.find((p) => p.key === key).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));
  const depth = (d, from, to) => clamp(range(SLOTS).reduce((s, i) => { const b = MATRIX + 4 * i; return ((d[b] === from && !d[b + 1]) || (d[b + 1] === from && !d[b])) && d[b + 3] === to ? s + d[b + 2] - 64 : s; }, 0), -63, 63) / 63;

  function toCommon(d) {
    const env = (n) => { const [a, b, c, e] = range(4, ENV[n]).map((k) => unit(d[k])); return { attack: a, decay: b, sustain: c, release: e }; };
    const osc = [0, 1].map((i) => {
      const b = 36 + 9 * i, w = d[b], wave = WAVE_ID[w] ?? 'saw', level = unit(d[54 + i]);
      return { on: level > 0, wave, coarse: d[b + 6] - 64, fine: d[b + 7] - 64, level, sync: d[b + 3] > 0,
        ...(wave === 'square' ? { pulseWidth: w === SQUARE ? 1 : 1 - Math.min(1, Math.abs(bipolar(d[b + 2]))), pwmDepth: Math.abs(depth(d, LFO[1], D_WIDTH + i)) } : {}) };
    });
    if (d[57]) osc.push({ on: true, wave: 'noise', level: unit(d[57]) });
    const [l1, l2] = [unit(d[54]), unit(d[55])], [type, slope] = FILTER[d[63]] ?? FILTER[1], cut = depth(d, VELOCITY, D_CUTOFF), bend = Math.abs(d[44] - 64);
    const lfo = (i) => { const b = 84 + 8 * i; return { wave: LFO_ID[d[b]] ?? null, rate: unit(d[b + 5]), fade: 0 }; };
    const fx = {}, program = d.slice(0, PSIZE);
    if (d[102]) fx.modulation = { type: d[118] ? 'chorus' : 'phaser', level: unit(d[102]), rate: unit(d[119]), depth: unit(d[122]) };
    if (d[100]) fx.distortion = { type: 'distortion', level: unit(d[100]) };
    return {
      model: COMMON_MODEL, kind: 'patch', name: patchName(d),
      voice: { mode: d[32] === 2 ? 'poly' : d[32] === 1 ? 'legato' : 'mono', portamento: { on: d[33] > 0, time: unit(d[33]) }, bendUp: bend, bendDown: bend },
      osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: d[56] > 0, crossMod: 0 },
      pitch: { lfo1: depth(d, LFO[0], D_PITCH), lfo2: depth(d, LFO[1], D_PITCH), envDepth: depth(d, ENV2, D_PITCH), env: { attack: unit(d[75]), decay: unit(d[76]) } },
      filter: { type, slope, cutoff: unit(d[64]), resonance: unit(d[66]), keyTrack: unit(d[65]), envDepth: bipolar(d[68]), lfo1: depth(d, LFO[0], D_CUTOFF), lfo2: depth(d, LFO[1], D_CUTOFF), env: env(1) },
      amp: { level: unit(Math.max(d[54], d[55], d[57]), 1), env: env(0), pan: 'off' },
      lfo: [lfo(0), lfo(1)], effects: fx, tone: { bass: bipolar(d[106]), treble: bipolar(d[110]) },
      velocity: { on: d[69] !== 64 || d[74] !== 64 || cut !== 0, depths: { level: bipolar(d[69]), modEnvelope: bipolar(d[74]), cutoff: cut } },
      extra: { family: FAMILY, model: id, program: toBase64(program), match: hashBytes(program) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.program).subarray(0, PSIZE));
      r.mapped.push('the whole patch (the same synth)');
      return { data: d, report: r };
    }
    const d = putText(initPatch(), c.name || patchName(base) || 'Patch'), io = paramIO(params, r), choices = [];
    const put = (b, v, what) => { if (num(v)) { d[b] = clamp(v, 0, 127); if (what) r.mapped.push(what); } };
    const U = (b, v, what) => { if (num(v)) put(b, fromUnit(v), what); };
    const B = (b, v, what) => { if (num(v)) put(b, fromBipolar(v), what); };
    const env = (n, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(ENV[n] + i, x)); r.mapped.push(what); };
    let used = 0;
    const route = (from, to, amount, what) => {
      if (!amount || !num(amount)) return;
      if (used >= SLOTS) { r.dropped.push(`${what}: no free slot in the mod matrix`); return; }
      d.set([from, 0, clamp(64 + amount * 63, 0, 127), to], MATRIX + 4 * used++);
      r.mapped.push(`${what} (mod matrix)`);
    };

    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0, level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal));
      for (let i = 0; i < 2; i++) {
        const o = oscs[i], b = 36 + 9 * i, what = `Oscillator ${i + 1}`, key = `p${b}`;
        if (!o) { put(54 + i, 0); continue; }
        const pulse = o.wave === 'square' || o.wave === 'pulse', wide = pulse && ((num(o.pulseWidth) && o.pulseWidth < 1) || o.pwmDepth);
        if (o.wave === 'supersaw') { io.set(d, key, 2, `${what} wave`); put(b + 4, 90); put(b + 5, 40); r.approximated.push(`${what} supersaw → sawtooth with Density`); }
        else io.set(d, key, wide ? PULSE : placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : o.wave || 'saw', features(key, WAVE_ID.map((x, k) => (x === 'square' && k !== SQUARE ? null : x === 'saw' && k !== 2 ? null : x))), o.wave === 'triangle-mod' ? 'triangle' : 'saw', { param: key }));
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, cents = Math.round(semi * 100 + (o.fine || 0)), st = Math.round(cents / 100);
        put(b + 6, 64 + st, `${what} pitch`); put(b + 7, 64 + cents - st * 100, `${what} detune`);
        U(54 + i, level(o, i), `${what} level`);
        if (wide) { put(b + 2, 64 + (num(o.pulseWidth) ? (1 - o.pulseWidth) * 63 : 0), `${what} pulse width`); route(LFO[1], D_WIDTH + i, o.pwmDepth, `${what} PWM from LFO 2`); }
        if (o.sync) { put(b + 3, 16); r.approximated.push(`${what} sync → Virtual sync`); }
      }
      if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
      put(57, noise ? fromUnit(noise.level ?? 1) : 0, noise ? 'Noise level' : null);
      if (c.mix?.ring) put(56, 100, 'Ring modulation');
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }

    const v = c.voice || {};
    if (v.mode) { d[32] = v.mode === 'mono' ? 0 : v.mode === 'legato' ? 1 : 2; if (v.mode === 'unison') r.approximated.push('Unison → poly'); else r.mapped.push('Voice mode'); }
    if (v.portamento) put(33, v.portamento.on === false ? 0 : Math.max(1, fromUnit(v.portamento.time ?? 0)), 'Portamento');
    if (num(v.bendUp)) {
      for (const b of [44, 53]) put(b, 64 + clamp(Math.abs(v.bendUp), 0, 12), 'Pitchbend range');
      if (Math.abs(v.bendUp) > 12) r.approximated.push('Pitchbend range → 12 semitones');
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitchbend range: the same up and down');
    }
    const f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (f.type || num(f.slope)) {
      const type = ['lpf', 'bpf', 'hpf'].includes(f.type) ? f.type : 'lpf', want = num(f.slope) ? f.slope : 24;
      const [off, at] = FILTER.map(([t, s], i) => [t === type ? Math.abs(s - want) : 1000, i]).sort((x, y) => x[0] - y[0])[0];
      d[63] = at; r.mapped.push('Filter type and slope');
      if (off) r.approximated.push(`${want} dB slope → ${FILTER[at][1]} dB`);
      if (f.type && f.type !== type) r.approximated.push(`Filter ${f.type} → low pass`);
    }
    U(64, f.cutoff, 'Cutoff'); U(66, f.resonance, 'Resonance'); B(68, f.envDepth, 'Cutoff by envelope 2'); if (num(f.keyTrack)) put(65, fromUnit(Math.max(0, f.keyTrack)), 'Filter key track');
    env(1, f.env, 'Filter envelope (envelope 2)'); env(0, a.env, 'Amp envelope');
    route(LFO[0], D_CUTOFF, f.lfo1, 'LFO 1 to cutoff'); route(LFO[1], D_CUTOFF, f.lfo2, 'LFO 2 to cutoff'); route(LFO[0], D_PITCH, p.lfo1, 'LFO 1 to pitch'); route(LFO[1], D_PITCH, p.lfo2, 'LFO 2 to pitch'); route(ENV2, D_PITCH, p.envDepth, 'Envelope 2 to pitch');
    if (p.envDepth && f.env) r.approximated.push('Pitch envelope → envelope 2 (shared with the filter)');
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to volume');
    if (a.pan === 'auto' || a.pan === 'manual') r.dropped.push('Pan');
    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const b = 84 + 8 * i, key = `p${b}`;
      if (x.wave) io.set(d, key, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, features(key, LFO_ID.map((y, k) => (k === 5 ? null : y))), 'triangle', { param: key }));
      if (num(x.rate)) { U(b + 5, x.rate, `LFO ${i + 1} rate`); d[b + 6] = 0; }
      if (x.fade) r.dropped.push(`LFO ${i + 1} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) {
      const on = vel.on !== false;
      B(69, on ? vel.depths.level : 0, 'Volume by velocity'); B(74, on ? vel.depths.modEnvelope : 0, 'Envelope 2 by velocity');
      if (on) route(VELOCITY, D_CUTOFF, vel.depths.cutoff, 'Cutoff by velocity');
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.tone) { B(106, c.tone.bass, 'Bass'); B(110, c.tone.treble, 'Treble'); }
    const { modulation: m, distortion: ds, ...others } = c.effects || {};
    if (ds?.level) U(100, ds.level, 'Distortion');
    if (m?.level) {
      const type = String(m.type || 'chorus').toLowerCase(), phaser = type.includes('phas');
      d[118] = phaser ? 0 : 1; U(102, m.level, `Effect ${phaser ? 'phaser' : 'chorus'}`); U(119, m.rate); U(122, m.depth); d[120] = 0;
      if (!/chorus|phas/.test(type)) r.approximated.push(`Effect ${m.type} → chorus`);
    }
    for (const [k, e] of Object.entries(others)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}${/delay|reverb/i.test(k) ? ' (set it on the Effects and mixer page)' : ''}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
