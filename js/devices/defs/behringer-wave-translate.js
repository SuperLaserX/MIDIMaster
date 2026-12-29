// Behringer Wave programs <-> the shared synth model (core/mainlib/common.js). A program comes back exactly from `extra`.
//
// The last four waves of every wavetable are triangle, pulse, square and sawtooth: these stand for the plain waves. A sound
// from another synth goes into group A and group B alike, since the panel says which of the two plays.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { GROUP, GROUP_SIZE, PSIZE, waveOptions } from './behringer-wave-data.js';

const FAMILY = 'behringer-wave', num = (v) => typeof v === 'number' && Number.isFinite(v);
const PLAIN = { 60: 'triangle', 61: 'pulse', 62: 'square', 63: 'saw' }, PLACE = { triangle: 60, sine: 60, pulse: 61, square: 62, saw: 63 };
const DETU = [0, 0, 0, 0, 0, 5, 12, 24, -12, -24], CENTS = [0, 4, 8, 14, 22], BEND = [2, 4, 7, 12, 24, 12];
const LFO = ['triangle', 'saw', 'saw-down', 'square'], NAMES = waveOptions();
const nearest = (list, v) => list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);

export function waveTranslator({ id, initProgram, programName, putText }) {
  function toCommon(d) {
    const g = d.subarray(GROUP[0], GROUP[0] + GROUP_SIZE), env = (b) => ({ attack: unit(g[b]), decay: unit(g[b + 1]), sustain: unit(g[b + 2]), release: unit(g[b + 3]) });
    const wave = (v) => (d[16] !== 31 && !(d[16] > 31 && d[16] < 64) && g[35] === 0 && PLAIN[v >> 1]) || `rom:${NAMES[d[16] & 127][1].replace(/^\d+ /, '')}`;
    const sub = g[36], main = { on: true, wave: wave(g[22]), coarse: g[5], fine: 0, level: 1, sync: sub === 4 }, detu = g[0] % 10;
    const osc = [main];
    if (sub === 6) osc.push({ on: true, wave: 'noise', level: unit(g[23]) });
    else if (sub !== 3 && sub !== 4 && sub !== 5) osc.push({ on: true, wave: sub === 0 ? main.wave : wave(g[23]), coarse: g[5] + DETU[detu], fine: CENTS[detu] ?? 0, level: 1 });
    const bend = BEND[g[44]] ?? 2;
    return {
      model: COMMON_MODEL, kind: 'patch', name: programName(d),
      voice: { mode: d[18] === 3 ? 'unison' : 'poly', portamento: { on: g[3] > 1, time: g[3] > 1 ? (g[3] - 2) / 7 : 0 }, bendUp: bend, bendDown: bend },
      osc, mix: { balance: 0, ring: sub === 5, crossMod: 0 },
      filter: { type: 'lpf', slope: 24, cutoff: unit(g[20]), resonance: unit(g[21]), keyTrack: Math.min(1, g[38] / 3), envDepth: unit(g[32]), lfo1: g[41] > 3 ? (g[41] - 3) / 6 : 0, env: env(16) },
      amp: { level: unit(g[33]), env: env(27), pan: 'off' },
      lfo: [{ wave: LFO[g[14] >> 5], rate: unit(g[15]), fade: unit(g[13]) }], effects: {},
      velocity: { on: g[49] > 0 || g[50] > 0, depths: { cutoff: g[49] / 3, level: g[50] / 3 } },
      extra: { family: FAMILY, model: id, program: toBase64(d.slice(0, PSIZE)), match: hashBytes(d.slice(0, PSIZE)) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.program).subarray(0, PSIZE));
      r.mapped.push('the whole program (the same synth)');
      return { data: d, report: r };
    }
    const d = putText(initProgram(), c.name || programName(base) || 'Program'), g = d.subarray(GROUP[0], GROUP[0] + GROUP_SIZE);
    const U = (b, v, what) => { if (num(v)) { g[b] = fromUnit(Math.max(0, v)); if (what) r.mapped.push(what); } };
    const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => U(b + i, x)); r.mapped.push(what); };
    const all = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0), noise = all.find((o) => o.wave === 'noise'), [main, sub, ...more] = all.filter((o) => o.wave !== 'noise');
    const cents = (o) => (o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse ?? 0) * 100 + (o.fine || 0);
    const place = (b, o, what) => {
      const want = o.wave || 'saw', kind = want === 'square' && ((num(o.pulseWidth) && o.pulseWidth < 1) || o.pwmDepth) ? 'pulse' : want, n = PLACE[kind] ?? PLACE.saw;
      g[b] = 2 * n + 1;
      if (PLACE[kind] === undefined || kind === 'sine') r.approximated.push(`${what} ${want} → ${PLAIN[n]}, wave ${n} of the table`); else r.mapped.push(`${what} wave`);
      if (o.pwmDepth) r.dropped.push(`${what} pulse width modulation`);
    };
    if (main) {
      place(22, main, 'Oscillator 1');
      const st = Math.round(cents(main) / 100);
      if (st > 0) { g.fill(clamp(st, 0, 63), 5, 13); r.mapped.push('Oscillator 1 pitch (SEMIT)'); } else if (st < 0) r.dropped.push('Oscillator 1 below its pitch: SEMIT only goes up');
    }
    if (main?.sync || sub?.sync) { g[36] = 4; g[23] = 64; r.approximated.push('Sync → the sub oscillator is the hidden master'); }
    else if (c.mix?.ring) { g[36] = 5; if (sub) place(23, sub, 'Oscillator 2'); r.mapped.push('Ring modulation'); }
    else if (sub) {
      g[36] = 1; place(23, sub, 'Oscillator 2');
      const far = cents(sub) - cents(main), st = Math.round(far / 100), k = st ? 5 + nearest(DETU.slice(5), st) : nearest(CENTS, Math.abs(far));
      g[0] = k;
      if (st ? DETU[k] * 100 !== far : far) r.approximated.push('Oscillator 2 pitch → the nearest DETU step'); else r.mapped.push('Oscillator 2 pitch');
      if (noise) r.dropped.push('Noise: the sub oscillator plays oscillator 2');
    } else if (noise) { g[36] = 6; U(23, noise.level ?? 1, 'Noise level'); } else if (main) g[36] = 3;
    if (more.length) r.dropped.push(`${more.length} oscillator(s) beyond two`);
    if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    const v = c.voice || {}, f = c.filter || {}, a = c.amp || {}, l = c.lfo?.[0], vel = c.velocity;
    if (v.mode) { d[18] = v.mode === 'poly' ? 0 : 3; if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push('Mono → mono with all voices'); else r.mapped.push('Keyboard mode'); }
    if (v.portamento?.on) { g[3] = 2 + clamp((v.portamento.time ?? 0) * 7, 0, 7); r.approximated.push('Portamento → EO, eight times'); }
    if (num(v.bendUp)) { const k = nearest(BEND.slice(0, 5), Math.abs(v.bendUp)); g[44] = k; if (BEND[k] === Math.abs(v.bendUp)) r.mapped.push('Bend range'); else r.approximated.push(`Bend range → ${BEND[k]} semitones`); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (num(f.slope) && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    U(20, f.cutoff, 'Cutoff'); U(21, f.resonance, 'Resonance');
    if (num(f.keyTrack)) { g[38] = clamp(Math.max(0, f.keyTrack) * 3, 0, 3); r.mapped.push('Filter key track'); }
    if (num(f.envDepth)) { U(32, f.envDepth, 'Envelope 1 to cutoff'); if (f.envDepth < 0) r.dropped.push('Filter envelope downwards'); }
    env(16, f.env, 'Filter envelope (envelope 1)'); env(27, a.env, 'Loudness envelope (envelope 2)'); U(33, a.level, 'Level');
    if (f.lfo1) { g[41] = 4 + clamp(Math.abs(f.lfo1) * 6 - 1, 0, 5); r.approximated.push('LFO to cutoff → MF, six steps'); }
    if (l) {
      const w = l.wave === 'ramp' ? 1 : LFO.indexOf(l.wave);
      if (l.wave) { g[14] = 32 * Math.max(0, w) + 16; r.approximated.push(`LFO ${l.wave} → ${w < 0 ? 'triangle' : l.wave}, the place on the knob is a guess`); }
      U(15, l.rate, 'LFO rate'); U(13, l.fade);
    }
    if (c.lfo?.[1]?.rate && (f.lfo2 || c.pitch?.lfo2)) r.dropped.push('LFO 2');
    if (c.pitch?.lfo1) r.dropped.push('LFO to pitch: set MO and the mod wheel');
    if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
    if (vel?.depths) for (const [b, k, what] of [[49, 'cutoff', 'Cutoff by velocity'], [50, 'level', 'Loudness by velocity']]) { const x = vel.on === false ? 0 : vel.depths[k]; if (num(x)) { g[b] = clamp(Math.max(0, x) * 3, 0, 3); r.mapped.push(what); } }
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
    d.copyWithin(GROUP[1], GROUP[0], GROUP[0] + GROUP_SIZE);
    return { data: d, report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon };
}
