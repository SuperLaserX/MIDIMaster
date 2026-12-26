// Novation Bass Station II patch <-> the shared synth model (core/mainlib/common.js).
//
// Oscillators 1 and 2, the sub oscillator (or, with Own oscillator on, a third oscillator), noise, ring modulation, one filter
// with the modulation envelope and LFO 2, LFO 1 on the pitches, LFO 2 on the pulse widths. A Bass Station II patch comes back
// exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';
import { COARSE, WIDTH_BY, PSIZE, THIRD_BIT, range } from './novation-bass-station-2-data.js';

const FAMILY = 'novation-bass-station-2';
const lim = (x) => Math.max(-1, Math.min(1, x)); // clamp() rounds
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVE_ID = ['sine', 'triangle', 'saw', 'square'], LFO_ID = ['triangle', 'saw', 'square', 'sample-hold'];
const near = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
// signed bytes of the unit: 0-63 is -63..0, 64-127 is 0..63; the wide ones -127..0..127
const depth = (b) => (b < 64 ? b - 63 : b - 64) / 63, toDepth = (x) => { const v = Math.round(lim(x) * 63); return v < 0 ? v + 63 : v + 64; };
const wide = (b) => (b < 128 ? b - 127 : b - 128) / 127, toWide = (x) => { const v = Math.round(lim(x) * 127); return v < 0 ? v + 127 : v + 128; };
const cents = (b) => (b < 128 ? b - 127 : b - 128), toCents = (v) => (v < 0 ? v + 127 : v + 128);
// per oscillator: wave, pulse width, range, coarse, fine, level, LFO 1 to pitch, LFO 2 to width, envelope to pitch
const OSC = [[0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x19, 0x47, 0x4a, 0x4e], [0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x1a, 0x48, 0x4b, 0x4f], [0x12, 0x13, 0x14, 0x15, 0x16, 0x1b, 0x49, 0x4c, 0x50]];

export function bassStationTranslator(params, { initPatch, patchName, putText }) {
  const features = (key, ids) => params.find((p) => p.key === key).options.map(([value, label]) => ({ value, label, id: ids[value] ?? null }));

  function toCommon(d) {
    const env = (b) => ({ attack: unit(d[b]), decay: unit(d[b + 1]), sustain: unit(d[b + 2]), release: unit(d[b + 3]) });
    const level = (b) => d[b] / 255;
    const own = (n) => {
      const [w, pw, r, co, fi, lv,, lfo] = OSC[n], wave = WAVE_ID[d[w] & 3], c = Math.round(12 * (d[r] - 64) * 100 + COARSE[d[co]] * 10 + cents(d[fi])), semi = Math.round(c / 100) || 0;
      return { on: d[lv] > 0, wave, coarse: semi, fine: c - semi * 100, level: level(lv), sync: n === 1 && d[7] === 1, ...(wave === 'square' ? { pulseWidth: 1 - Math.abs(5 + ((d[pw] * 182) >> 8) - 50) / 50, pwmDepth: Math.abs(WIDTH_BY[d[lfo]] / 90) } : {}) };
    };
    const osc = [own(0), own(1)], third = (d[0x12] & THIRD_BIT) !== 0;
    if (third) osc.push(own(2));
    else osc.push({ on: d[0x1b] > 0, wave: ['sine', 'square', 'square'][d[0x17] & 3] ?? 'square', coarse: osc[0].coarse + 12 * (d[0x18] - 64), fine: osc[0].fine, level: level(0x1b), sync: false, ...((d[0x17] & 3) === 1 ? { pulseWidth: 0.5 } : {}) });
    if (d[0x1c]) osc.push({ on: true, wave: 'noise', level: level(0x1c) });
    const [l1, l2] = [level(0x19), level(0x1a)], acid = d[0x22] & 4, bend = d[6] - 64;
    const lfo = (b) => ({ wave: LFO_ID[d[b]] ?? 'triangle', rate: d[b + 3] / 255, fade: unit(d[b + 1]) });
    const program = d.slice(0, PSIZE), vel = [(d[0x23] - 64) / 63, (d[0x29] - 64) / 63].map((x) => lim(x));
    return {
      model: COMMON_MODEL, kind: 'patch', name: patchName(d),
      voice: { mode: d[0x28] || d[0x2e] ? 'legato' : 'mono', portamento: { on: d[4] > 0, time: unit(d[4]) }, bendUp: Math.abs(bend), bendDown: Math.abs(bend) },
      osc, mix: { balance: l1 + l2 ? (l2 - l1) / (l1 + l2) : 0, ring: d[0x1d] > 0, crossMod: 0 },
      pitch: { lfo1: wide(d[0x47]), lfo2: 0, envDepth: depth(d[0x4e]), env: { attack: unit(d[0x2a]), decay: unit(d[0x2b]) } },
      filter: { type: acid ? 'lpf' : ['lpf', 'bpf', 'hpf'][d[0x22] & 3] ?? 'lpf', slope: acid || d[0x22] & 8 ? 24 : 12, cutoff: d[0x1f] / 255, resonance: unit(d[0x20]), keyTrack: 1 - (d[0x5a] & 7) / 7, envDepth: depth(d[0x54]), lfo1: 0, lfo2: wide(d[0x4d]), env: env(0x2a) },
      amp: { level: unit(d[0x58]), env: env(0x24), pan: 'off' },
      lfo: [lfo(0x2f), lfo(0x35)], effects: d[0x56] ? { distortion: { type: 'distortion', level: unit(d[0x56]) } } : {},
      velocity: { on: vel.some((x) => x), depths: { level: vel[0], modEnvelope: vel[1] } },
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
    const d = putText(initPatch(), c.name || patchName(base) || 'Patch'), io = paramIO(params, r), choices = [];
    const U = (b, v, what) => { if (num(v)) { d[b] = clamp(fromUnit(v), 0, 127); if (what) r.mapped.push(what); } };
    const B = (b, v, what) => { if (num(v)) { d[b] = clamp(Math.round(v * 255), 0, 255); if (what) r.mapped.push(what); } };
    const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b + i, x)); r.mapped.push(what); };

    const all = (c.osc || []).filter((o) => o && o.on !== false), noise = all.find((o) => o.wave === 'noise'), oscs = all.filter((o) => o.wave !== 'noise');
    if (all.length) {
      const bal = num(c.mix?.balance) ? c.mix.balance : 0, level = (o, i) => (num(o.level) ? o.level : i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
      range(3).forEach((i) => {
        const o = oscs[i], [w, pw, rg, co, fi, lv, , lfo] = OSC[i], what = `Oscillator ${i + 1}`;
        if (!o) { d[lv] = 0; return; }
        const key = params.find((p) => p.offset === w && p.label === 'Wave').key, pulse = o.wave === 'square' || o.wave === 'pulse';
        if (i === 2) { d[0x12] |= THIRD_BIT; r.approximated.push('Oscillator 3 → the sub oscillator as an own oscillator (not in the manual)'); }
        if (o.wave === 'supersaw') { io.set(d, key, 2, `${what} wave`); r.approximated.push(`${what} supersaw → sawtooth`); }
        else io.set(d, key, placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : o.wave || 'saw', features(key, WAVE_ID), o.wave === 'triangle-mod' ? 'triangle' : 'saw', { param: key }));
        const semi = o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0, total = Math.round(semi * 100 + (o.fine || 0));
        const lo = i === 2 ? -2 : -1, oct = clamp(Math.round(total / 1200), lo, i === 2 ? 3 : 2), left = total - oct * 1200, st = clamp(Math.round(left / 100), -12, 12);
        d[rg] = 64 + oct; d[co] = near(COARSE, st * 10); d[fi] = toCents(clamp(left - st * 100, -100, 100));
        if (Math.abs(left) > 1300) r.approximated.push(`${what} pitch → the nearest one in range`); else r.mapped.push(`${what} pitch`);
        B(lv, level(o, i), `${what} level`);
        if (pulse) {
          const width = num(o.pulseWidth) ? o.pulseWidth : 1;
          d[pw] = clamp(Math.round(((50 - (1 - width) * 50) - 5) * 256 / 182), 0, 127);
          if (o.pwmDepth) { d[lfo] = near(WIDTH_BY, Math.abs(o.pwmDepth) * 90); r.mapped.push(`${what} PWM from LFO 2`); }
        }
        if (o.sync) { if (i === 1) { d[7] = 1; r.mapped.push('Oscillator sync'); } else r.dropped.push(`${what} sync`); }
      });
      if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s) beyond three`);
      B(0x1c, noise ? noise.level ?? 1 : 0, noise ? 'Noise level' : null);
      if (c.mix?.ring) { d[0x1d] = 200; r.mapped.push('Ring modulator'); }
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }

    const v = c.voice || {};
    if (v.mode) { d[0x28] = d[0x2e] = v.mode === 'legato' ? 1 : 0; if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push(`Voice mode ${v.mode} → one voice`); else r.mapped.push('Voice mode'); }
    if (v.portamento) U(4, v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
    if (num(v.bendUp)) { d[6] = 64 + clamp(Math.abs(v.bendUp), 0, 24); r.mapped.push('Pitch bend range'); if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitch bend range: the same up and down'); }

    const f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (f.type || num(f.slope)) {
      const at = Math.max(0, ['lpf', 'bpf', 'hpf'].indexOf(f.type)), four = !num(f.slope) || f.slope > 12;
      d[0x22] = at | (four ? 8 : 0); r.mapped.push('Filter type and slope');
      if (num(f.slope) && f.slope !== (four ? 24 : 12)) r.approximated.push(`${f.slope} dB slope → ${four ? 24 : 12} dB`);
      if (f.type && !['lpf', 'bpf', 'hpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`);
    }
    B(0x1f, f.cutoff, 'Cutoff'); U(0x20, f.resonance, 'Resonance');
    if (num(f.keyTrack)) { d[0x5a] = clamp(Math.round(7 * (1 - Math.max(0, f.keyTrack))), 0, 7); r.mapped.push('Filter tracking'); }
    if (num(f.envDepth)) { d[0x54] = toDepth(f.envDepth); r.mapped.push('Filter envelope depth'); }
    if (num(f.lfo2)) { d[0x4d] = toWide(f.lfo2); if (f.lfo2) r.mapped.push('LFO 2 to cutoff'); }
    if (f.lfo1) r.dropped.push('LFO 1 to cutoff (here only LFO 2 goes there)');
    env(0x2a, f.env, 'Filter envelope (modulation envelope)'); env(0x24, a.env, 'Amp envelope'); U(0x58, a.level, 'Volume');
    if (num(p.lfo1)) { for (const o of OSC) d[o[6]] = toWide(p.lfo1); if (p.lfo1) r.mapped.push('LFO 1 to pitch'); }
    if (p.lfo2) r.dropped.push('LFO 2 to pitch (here only LFO 1 goes there)');
    if (p.envDepth) { for (const o of OSC) d[o[8]] = toDepth(p.envDepth); r.mapped.push('Envelope to pitch'); if (f.env) r.approximated.push('Pitch envelope → the modulation envelope (shared with the filter)'); }
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to volume');
    if (a.pan === 'auto' || a.pan === 'manual') r.dropped.push('Pan (the unit is mono)');
    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const b = i ? 0x35 : 0x2f, key = params.find((q) => q.offset === b).key;
      if (x.wave) io.set(d, key, placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, features(key, LFO_ID), 'triangle', { param: key }));
      if (num(x.rate)) { B(b + 3, x.rate, `LFO ${i + 1} rate`); d[b + 5] &= ~1; }
      U(b + 1, x.fade, `LFO ${i + 1} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) {
      const on = vel.on !== false, s = (x) => 64 + Math.round(lim(on ? x || 0 : 0) * 63);
      d[0x23] = s(vel.depths.level); d[0x29] = s(vel.depths.modEnvelope); r.mapped.push('Velocity');
      if (on && vel.depths.cutoff) r.dropped.push('Cutoff by velocity');
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    const { distortion: ds, ...others } = c.effects || {};
    if (ds?.level) U(0x56, ds.level, 'Distortion');
    for (const [k, e] of Object.entries(others)) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
