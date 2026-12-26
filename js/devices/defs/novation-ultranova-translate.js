// Novation UltraNova patch <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators, noise, ring modulation, filter 1 with envelope 2, envelope 1 on the level, LFO 1 and 2; what goes from
// an LFO, an envelope or velocity to a pitch, a width or the cutoff uses slots of the modulation matrix. An UltraNova patch
// comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';
import { WAVES, FX, SLOTS, ROOMS, PSIZE, range } from './novation-ultranova-data.js';

const FAMILY = 'novation-ultranova';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const PULSE = 12, SQUARE = 13;
const WAVE_ID = WAVES.map((x, i) => (i === 0 ? 'sine' : i === 1 ? 'triangle' : i < 8 ? 'saw' : i <= SQUARE ? 'square' : `rom:${x}`));
const LFO_ID = ['sine', 'triangle', 'saw', 'square', 'sample-hold', 'sample-hold'];
const FILTER = [['lpf', 6], ['lpf', 12], ['lpf', 18], ['lpf', 24], ['bpf', 6], ['bpf', 12], ['bpf', 6], ['bpf', 12], ['bpf', 6], ['bpf', 18], ['hpf', 6], ['hpf', 12], ['hpf', 18], ['hpf', 24]];
const ROOM = ROOMS.map((x) => x.toLowerCase());
const CATS = ['none', 'pulsating', 'synth-bass', 'bell', 'other-synth', 'drums', 'keyboards', 'hard-lead', 'beat-groove', 'soft-pad', 'techno-synth', 'sound-fx', 'strings', 'none', 'vox'];
const CAT_FROM = { ...Object.fromEntries(CATS.map((id, i) => [id, i]).reverse()), bass: 2, mallet: 3, 'ac-piano': 6, 'el-piano': 6, organ: 6, plucked: 10, 'soft-lead': 7, 'bright-pad': 9, orchestra: 12, 'synth-fx': 11, percussion: 5, 'synth-brass': 10, 'ac-brass': 10, 'hit-stab': 10 };
export const categoryOf = (d) => CATS[d[0x12]] ?? 'none';
export const setCategoryOf = (d, id) => { if (CAT_FROM[id] !== undefined) d[0x12] = CAT_FROM[id]; };

const MATRIX = 0x146, VELOCITY = 4, LFO = [7, 9], ENV2 = 13; // sources
const D_PITCH = 0, D_WIDTH = 7, D_CUTOFF = 21; // destinations
const envAt = (n) => range(4).map((i) => 0x67 + 14 * n + i);

export function ultranovaTranslator(params, { initPatch, patchName, putText }) {
  const features = (key, ids) => params.find((p) => p.key === key).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));
  /** The depth from one source to one destination, all slots together. */
  const depth = (d, from, to) => clamp(range(SLOTS).reduce((s, i) => { const b = MATRIX + 5 * i; return (d[b] === from && !d[b + 1]) || (d[b + 1] === from && !d[b]) ? s + (!d[b + 2] && d[b + 4] === to ? d[b + 3] - 64 : 0) : s; }, 0), -63, 63) / 63;

  function toCommon(d) {
    const env = (n) => { const [a, b, c, e] = envAt(n); return { attack: unit(d[a]), decay: unit(d[b]), sustain: unit(d[c]), release: unit(d[e]) }; };
    const osc = [0, 1, 2].map((i) => {
      const b = 0x21 + 10 * i, w = d[b], wave = WAVE_ID[w] ?? 'saw';
      return {
        on: d[0x3f + i] > 0, wave, coarse: d[b + 7] - 64, fine: d[b + 8] - 64, level: unit(d[0x3f + i]),
        ...(wave === 'square' ? { pulseWidth: w === SQUARE ? 1 : 1 - Math.min(1, Math.abs(bipolar(d[b + 2]))), pwmDepth: Math.abs(depth(d, LFO[1], D_WIDTH + i)) } : {}), sync: d[b + 3] > 0,
      };
    });
    if (d[0x44]) osc.push({ on: true, wave: 'noise', level: unit(d[0x44]) });
    const [l1, l2] = [unit(d[0x3f]), unit(d[0x40])], poly = d[0x15] === 2 || d[0x15] === 3, [type, slope] = FILTER[d[0x4e]] ?? FILTER[3];
    const lfo = (i) => { const b = 0xba + 9 * i; return { wave: LFO_ID[d[b]] ?? null, rate: unit(d[b + 6]), fade: unit(d[b + 4]) }; };
    const fx = {}, wet = unit(d[0x48]), level = (i) => unit(d[0xdc + i]) * wet;
    const modAt = range(5).find((i) => /^Chorus/.test(FX[d[0xd7 + i]] ?? '')), delayAt = range(5).find((i) => /^Delay/.test(FX[d[0xd7 + i]] ?? '')), verbAt = range(5).find((i) => /^Reverb/.test(FX[d[0xd7 + i]] ?? '')), distAt = range(5).find((i) => /^Distortion/.test(FX[d[0xd7 + i]] ?? ''));
    if (modAt !== undefined) { const b = 0x10b + 6 * (d[0xd7 + modAt] - 10); fx.modulation = { type: d[b] ? 'chorus' : 'phaser', level: level(modAt), rate: unit(d[b + 1]), depth: unit(d[b + 4]) }; }
    if (delayAt !== undefined) { const b = 0xf9 + 6 * (d[0xd7 + delayAt] - 6); fx.delay = { type: 'delay', time: unit(d[b]), feedback: unit(d[b + 2]), level: level(delayAt) }; }
    if (verbAt !== undefined) { const b = 0x105 + 3 * (d[0xd7 + verbAt] - 8); fx.reverb = { type: ROOM[d[b]] ?? 'large hall', time: unit(d[b + 1]), level: level(verbAt) }; }
    if (distAt !== undefined) fx.distortion = { type: 'distortion', level: level(distAt) };
    const program = d.slice(0, PSIZE), cut = depth(d, VELOCITY, D_CUTOFF);
    return {
      model: COMMON_MODEL, kind: 'patch', name: patchName(d), tempo: d[0x1b2] * 128 + d[0x1b3],
      voice: { mode: poly ? (d[0x1a] ? 'unison' : 'poly') : d[0x15] === 4 ? 'mono' : 'legato', portamento: { on: d[0x16] > 0, time: unit(d[0x16]) }, bendUp: Math.abs(d[0x2a] - 64), bendDown: Math.abs(d[0x2a] - 64), unisonDetune: Math.round(unit(d[0x1b]) * 50) },
      osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: d[0x42] > 0 || d[0x43] > 0, crossMod: 0 },
      pitch: { lfo1: depth(d, LFO[0], D_PITCH), lfo2: depth(d, LFO[1], D_PITCH), envDepth: depth(d, ENV2, D_PITCH), env: { attack: unit(d[0x75]), decay: unit(d[0x76]) } },
      filter: { type, slope, cutoff: unit(d[0x4f]), resonance: unit(d[0x51]), keyTrack: unit(d[0x50]), envDepth: bipolar(d[0x53]), lfo1: depth(d, LFO[0], D_CUTOFF), lfo2: depth(d, LFO[1], D_CUTOFF), env: env(1) },
      amp: { level: unit(Math.max(...osc.slice(0, 3).map((o) => o.level)), 1), env: env(0), pan: d[0x5f] ? 'auto' : d[0x5c] === 64 ? 'off' : 'manual' },
      lfo: [lfo(0), lfo(1)], effects: fx,
      velocity: { on: d[0x66] !== 64 || d[0x74] !== 64 || cut !== 0, depths: { level: bipolar(d[0x66]), modEnvelope: bipolar(d[0x74]), cutoff: cut } },
      extra: { family: FAMILY, model: FAMILY, program: toBase64(program), match: hashBytes(program) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.program).subarray(0, PSIZE));
      r.mapped.push('the whole patch (the same instrument)');
      return { data: d, report: r };
    }
    const d = putText(initPatch(), c.name || patchName(base) || 'Patch');
    const io = paramIO(params, r), choices = [];
    const put = (b, v, what) => { if (num(v)) { d[b] = clamp(v, 0, 127); if (what) r.mapped.push(what); } };
    const U = (b, v, what) => { if (num(v)) put(b, fromUnit(v), what); };
    const B = (b, v, what) => { if (num(v)) put(b, fromBipolar(v), what); };
    const env = (n, e, what) => { if (!e) return; const at = envAt(n); [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(at[i], x)); r.mapped.push(what); };
    let used = 0;
    const route = (from, to, amount, what) => {
      if (!amount || !num(amount)) return;
      if (used >= SLOTS) { r.dropped.push(`${what}: no free slot in the modulation matrix`); return; }
      d.set([from, 0, 0, clamp(64 + amount * 63, 0, 127), to], MATRIX + 5 * used++);
      r.mapped.push(`${what} (modulation matrix)`);
    };

    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0, level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
      for (let i = 0; i < 3; i++) {
        const o = oscs[i], b = 0x21 + 10 * i, what = `Oscillator ${i + 1}`, key = `p0${b.toString(16)}`;
        if (!o) { put(0x3f + i, 0); continue; }
        const pulse = o.wave === 'square' || o.wave === 'pulse';
        const wide = pulse && ((num(o.pulseWidth) && o.pulseWidth < 1) || o.pwmDepth);
        if (o.wave === 'supersaw') { io.set(d, key, 2, `${what} wave`); put(b + 5, 90); put(b + 6, 40); r.approximated.push(`${what} supersaw → sawtooth with Density`); }
        else io.set(d, key, wide ? PULSE : placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : o.wave || 'saw', features(key, WAVE_ID.map((x, k) => (x === 'square' && k !== SQUARE ? null : x === 'saw' && k !== 2 ? null : x))), o.wave === 'triangle-mod' ? 'triangle' : 'saw', { param: key }));
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, cents = Math.round(semi * 100 + (o.fine || 0)), st = Math.round(cents / 100);
        put(b + 7, 64 + st, `${what} pitch`); put(b + 8, 64 + cents - st * 100, `${what} detune`);
        U(0x3f + i, level(o, i), `${what} level`);
        if (wide) { put(b + 2, 64 + (num(o.pulseWidth) ? (1 - o.pulseWidth) * 63 : 0), `${what} pulse width`); route(LFO[1], D_WIDTH + i, o.pwmDepth, `${what} PWM from LFO 2`); }
        if (o.sync) { put(b + 3, 16); r.approximated.push(`${what} sync → Virtual sync`); }
      }
      if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
      put(0x44, noise ? fromUnit(noise.level ?? 1) : 0, noise ? 'Noise level' : null);
      if (c.mix?.ring) { put(0x42, 100, 'Ring modulator (1 and 3)'); if (!d[0x41]) r.approximated.push('Ring modulator: here it uses oscillators 1 and 3'); }
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }

    const v = c.voice || {};
    if (v.mode) { d[0x15] = v.mode === 'mono' ? 4 : v.mode === 'legato' ? 0 : 3; if (v.mode === 'unison') d[0x1a] = 3; r.mapped.push('Voice mode'); }
    if (num(v.unisonDetune)) put(0x1b, (v.unisonDetune / 50) * 127, 'Unison detune');
    if (v.portamento) put(0x16, v.portamento.on === false ? 0 : Math.max(1, fromUnit(v.portamento.time ?? 0)), 'Portamento');
    if (num(v.bendUp)) {
      for (const i of [0, 1, 2]) put(0x2a + 10 * i, 64 + clamp(Math.abs(v.bendUp), 0, 12), 'Pitchbend range');
      if (Math.abs(v.bendUp) > 12) r.approximated.push('Pitchbend range → 12 semitones');
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitchbend range: the same up and down');
    }

    const f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (f.type || num(f.slope)) {
      const type = ['lpf', 'bpf', 'hpf'].includes(f.type) ? f.type : 'lpf', want = num(f.slope) ? f.slope : 24;
      const at = FILTER.map(([t, s], i) => [t === type ? Math.abs(s - want) : 1000, i]).sort((x, y) => x[0] - y[0])[0];
      d[0x4e] = at[1]; r.mapped.push('Filter type and slope');
      if (at[0]) r.approximated.push(`${want} dB slope → ${FILTER[at[1]][1]} dB`);
      if (f.type && f.type !== type) r.approximated.push(`Filter ${f.type} → low pass`);
    }
    U(0x4f, f.cutoff, 'Cutoff'); U(0x51, f.resonance, 'Resonance'); B(0x53, f.envDepth, 'Cutoff by envelope 2'); if (num(f.keyTrack)) put(0x50, fromUnit(Math.max(0, f.keyTrack)), 'Filter key track');
    env(1, f.env, 'Filter envelope (envelope 2)'); env(0, a.env, 'Amp envelope');
    route(LFO[0], D_CUTOFF, f.lfo1, 'LFO 1 to cutoff'); route(LFO[1], D_CUTOFF, f.lfo2, 'LFO 2 to cutoff'); route(LFO[0], D_PITCH, p.lfo1, 'LFO 1 to pitch'); route(LFO[1], D_PITCH, p.lfo2, 'LFO 2 to pitch'); route(ENV2, D_PITCH, p.envDepth, 'Envelope 2 to pitch');
    if (p.envDepth && f.env) r.approximated.push('Pitch envelope → envelope 2 (shared with the filter)');
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to volume');
    if (a.pan === 'auto') { put(0x5f, 64); r.approximated.push('Auto pan depth'); } else if (a.pan === 'manual') r.dropped.push('Pan position (not in the shared model)');
    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const b = 0xba + 9 * i, key = `p0${b.toString(16)}`;
      if (x.wave) io.set(d, key, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, features(key, LFO_ID.map((y, k) => (k === 5 ? null : y))), 'triangle', { param: key }));
      if (num(x.rate)) { U(b + 6, x.rate, `LFO ${i + 1} rate`); d[b + 7] = 0; }
      U(b + 4, x.fade, `LFO ${i + 1} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) {
      const on = vel.on !== false;
      B(0x66, on ? vel.depths.level : 0, 'Volume by velocity'); B(0x74, on ? vel.depths.modEnvelope : 0, 'Envelope 2 by velocity');
      if (on) route(VELOCITY, D_CUTOFF, vel.depths.cutoff, 'Cutoff by velocity');
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (num(c.tempo) && c.tempo >= 40 && c.tempo <= 250) { d[0x1b2] = c.tempo >> 7; d[0x1b3] = Math.round(c.tempo) & 127; r.mapped.push('Tempo'); }

    // effects: a slot each, in the order of a pedal board
    let slot = 0;
    const place = (type, level) => { d[0xd7 + slot] = FX.indexOf(type); d[0xdc + slot++] = fromUnit(level); };
    const { modulation: m, delay: dl, reverb: rv, distortion: ds, ...others } = c.effects || {};
    if (ds?.level) { place('Distortion 1', ds.level); r.mapped.push('Distortion'); }
    if (c.tone && (c.tone.bass || c.tone.treble)) { place('EQ', 1); B(0xe2, c.tone.bass ?? 0, 'Bass'); B(0xe6, c.tone.treble ?? 0, 'Treble'); }
    if (m?.level) {
      const type = String(m.type || 'chorus').toLowerCase(), phaser = type.includes('phas');
      place('Chorus 1', m.level); d[0x10b] = phaser ? 0 : 1; U(0x10c, m.rate); U(0x10f, m.depth); r.mapped.push(`Effect ${phaser ? 'phaser' : 'chorus'}`);
      if (!/chorus|phas/.test(type)) r.approximated.push(`Effect ${m.type} → chorus`);
    }
    if (dl?.level) { place('Delay 1', dl.level); U(0xf9, dl.time, 'Delay'); d[0xfa] = 0; U(0xfb, dl.feedback); }
    if (rv?.level) {
      const type = String(rv.type || '').toLowerCase(), i = ROOM.indexOf(type), at = i >= 0 ? i : type.includes('room') ? 1 : 4;
      place('Reverb 1', rv.level); d[0x105] = at; U(0x106, rv.time); r.mapped.push('Reverb');
      if (i < 0 && rv.type) r.approximated.push(`Reverb ${rv.type} → ${ROOM[at]}`);
    }
    for (const [k, e] of Object.entries(others)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
