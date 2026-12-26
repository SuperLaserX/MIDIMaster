// Mutable Instruments Ambika program <-> the shared synth model (core/mainlib/common.js).
//
// Two oscillators, a sub oscillator, noise, a filter with envelope 2 and LFO 2, envelope 3 for the volume through the modulation
// matrix, one to six voices. A program comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';
import { LISTS, PATCH, PSIZE, SYNCED, range } from './mutable-instruments-ambika-data.js';

const FAMILY = 'mutable-instruments-ambika', ID = FAMILY;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const WAVES = { 1: 'saw', 2: 'square', 3: 'triangle', 4: 'sine', 15: 'supersaw' }, LFOS = ['triangle', 'square', 'sample-hold', 'saw', 'sine'], MODES = ['lpf', 'bpf', 'hpf'];
const SLOTS = 14, MATRIX = 50, EMPTY = 3, POLY = PATCH + 15, LEGATO = PATCH + 5, GLIDE = PATCH + 6, VOLUME = PATCH;
const S_LFO = [3, 4], S_BEND = 16, S_ENV = [0, 1, 2], S_VELOCITY = 14, S_NOTE = 20; // sources
const D_CUTOFF = 12, D_VCA = 18, D_PWM = [0, 1], D_PITCH = 4; // destinations
const s8 = (v) => (v << 24) >> 24;
const feats = (list, id) => LISTS[list].map((t, value) => ({ value, label: t.label, id: id(value) }));
const WAVE_FEATS = feats('wave', (v) => WAVES[v] ?? null), LFO_FEATS = feats('lfo', (v) => LFOS[v] ?? null);

export function ambikaTranslator({ initProgram, programName, putName }) {
  const depth = (d, from, to) => Math.max(-63, Math.min(63, range(SLOTS).reduce((x, i) => { const b = MATRIX + 3 * i; return d[b] === from && d[b + 1] === to ? x + s8(d[b + 2]) : x; }, 0)));

  function toCommon(d) {
    const env = (b) => ({ attack: unit(d[b]), decay: unit(d[b + 1]), sustain: unit(d[b + 2]), release: unit(d[b + 3]) });
    const mix = d[8] / 63, levels = [Math.min(1, 2 * (1 - mix)), Math.min(1, 2 * mix)];
    const osc = [0, 4].map((b, i) => {
      const w = d[b], wave = WAVES[w] ?? `rom:${LISTS.wave[w]?.label ?? 'None'}`;
      return { on: w > 0 && levels[i] > 0, wave, coarse: s8(d[b + 2]), fine: Math.round((s8(d[b + 3]) * 100) / 128), level: levels[i], control1: unit(d[b + 1]), ...(wave === 'square' ? { pulseWidth: 1 - unit(d[b + 1]), pwmDepth: Math.abs(depth(d, S_LFO[0], D_PWM[i])) / 63 } : {}), sync: i > 0 && d[9] === 1 };
    });
    if (d[12]) osc.push({ on: true, wave: d[11] === 1 || d[11] === 4 ? 'triangle' : 'square', coarse: d[11] > 2 && d[11] < 6 ? -24 : -12, fine: 0, level: unit(d[12], 63) });
    if (d[13]) osc.push({ on: true, wave: 'noise', level: unit(d[13], 63) });
    const lfo = (b) => ({ wave: LFOS[d[b]] ?? null, rate: d[b + 1] < SYNCED ? (SYNCED - d[b + 1]) / 32 : unit(d[b + 1] - SYNCED) });
    const program = d.slice(0, PSIZE), bend = Math.abs(depth(d, S_BEND, D_PITCH)) / 16, level = depth(d, S_VELOCITY, D_VCA) / 63, cut = depth(d, S_VELOCITY, D_CUTOFF) / 63;
    return {
      model: COMMON_MODEL, kind: 'patch', name: programName(d),
      voice: { mode: d[POLY] === 0 ? (d[LEGATO] ? 'legato' : 'mono') : d[POLY] === 2 ? 'unison' : 'poly', portamento: { on: d[GLIDE] > 0, time: unit(d[GLIDE], 63) }, bendUp: Math.round(bend), bendDown: Math.round(bend) },
      osc, mix: { balance: 2 * mix - 1, ring: d[9] === 2 },
      pitch: { lfo1: depth(d, S_LFO[0], D_PITCH) / 63, lfo2: depth(d, S_LFO[1], D_PITCH) / 63, envDepth: depth(d, S_ENV[0], D_PITCH) / 63, env: { attack: unit(d[24]), decay: unit(d[25]) } },
      filter: { type: MODES[d[18]] ?? 'lpf', slope: 24, cutoff: unit(d[16]), resonance: unit(d[17], 63), keyTrack: Math.max(0, depth(d, S_NOTE, D_CUTOFF)) / 63, envDepth: unit(d[22], 63), lfo1: depth(d, S_LFO[0], D_CUTOFF) / 63, lfo2: unit(d[23], 63), env: env(32) },
      amp: { level: unit(d[VOLUME]), env: env(40), pan: 'off' }, lfo: [lfo(28), lfo(36)],
      velocity: { on: level !== 0 || cut !== 0, depths: { level, cutoff: cut } },
      extra: { family: FAMILY, model: ID, program: toBase64(program), match: hashBytes(program) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) { r.mapped.push('the whole program (the same instrument)'); return { data: Uint8Array.from(fromBase64(c.extra.program).subarray(0, PSIZE)), report: r }; }
    const d = putName(initProgram(), c.name || (base && programName(base)) || 'Program'), choices = [];
    const put = (b, v, max, what) => { if (num(v)) { d[b] = fromUnit(v, max); if (what) r.mapped.push(what); } };
    const env = (b, e, what) => { if (!e) return; [e.attack, e.decay, e.sustain, e.release].forEach((x, i) => put(b + i, x, 127)); r.mapped.push(what); };
    let used = EMPTY;
    const route = (from, to, amount, what, scale = 63) => {
      const v = num(amount) ? clamp(amount * scale, -63, 63) : 0;
      if (!v) return;
      const same = range(used).find((i) => d[MATRIX + 3 * i] === from && d[MATRIX + 3 * i + 1] === to), at = same ?? used++;
      if (at >= SLOTS) { r.dropped.push(`${what}: no free slot in the modulation matrix`); return; }
      d.set([from, to, v & 255], MATRIX + 3 * at); r.mapped.push(`${what} (modulation matrix)`);
    };
    const clear = (from, to) => { for (const i of range(SLOTS)) if (d[MATRIX + 3 * i] === from && d[MATRIX + 3 * i + 1] === to) d[MATRIX + 3 * i + 2] = 0; };

    const all = (c.osc || []).filter((x) => x && x.on !== false), noise = all.find((x) => x.wave === 'noise'), tones = all.filter((x) => x.wave !== 'noise');
    if (all.length) {
      const semis = (x) => (x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : x.coarse ?? 0), top = tones.length > 2 ? Math.max(...tones.map(semis)) : 0;
      const sub = tones.length > 2 ? tones.find((x) => ['square', 'triangle', 'pulse'].includes(x.wave) && [12, 24].includes(top - semis(x))) : null;
      const pair = tones.filter((x) => x !== sub).slice(0, 2), more = tones.length - pair.length - (sub ? 1 : 0);
      const level = (x, i) => (num(x.level) ? x.level : num(c.mix?.balance) ? Math.min(1, i ? 1 + c.mix.balance : 1 - c.mix.balance) : 1);
      [0, 4].forEach((b, i) => {
        const x = pair[i], what = `Oscillator ${i + 1}`;
        if (!x) { d[b] = 0; return; }
        const own = String(x.wave ?? '').startsWith('rom:') ? LISTS.wave.findIndex((t) => t.label === x.wave.slice(4)) : -1, pulse = x.wave === 'square' || x.wave === 'pulse';
        if (own >= 0) { d[b] = own; r.mapped.push(`${what} wave`); }
        else d[b] = placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : x.wave || 'saw', WAVE_FEATS, 'saw', { param: `p${b}` });
        const cents = Math.round(semis(x) * 100 + (x.fine || 0)), want = Math.round(cents / 100), semi = clamp(want, -24, 24);
        d[b + 2] = semi & 255; r.mapped.push(`${what} pitch`);
        if (semi !== want) r.approximated.push(`${what} pitch → ${semi} semitones`);
        d[b + 3] = clamp(((cents - want * 100) * 128) / 100, -64, 64) & 255; if (cents !== want * 100) r.mapped.push(`${what} detune`);
        d[b + 1] = pulse && num(x.pulseWidth) ? fromUnit(1 - x.pulseWidth) : own >= 0 && num(x.control1) ? fromUnit(x.control1) : 0;
        if (pulse && x.pwmDepth) route(S_LFO[0], D_PWM[i], x.pwmDepth, `${what} PWM by LFO 1`);
        if (i && x.sync) { d[9] = 1; r.mapped.push('Sync'); }
      });
      const [a, b] = pair.map(level);
      d[8] = pair.length < 2 ? 0 : a >= b ? fromUnit((b / Math.max(a, 0.01)) / 2, 63) : fromUnit(1 - a / Math.max(b, 0.01) / 2, 63); r.mapped.push('Mix');
      if (sub) { d[12] = fromUnit(level(sub, 0), 63); d[11] = (sub.wave === 'triangle' ? 1 : 0) + (top - semis(sub) === 24 ? 3 : 0); r.mapped.push('Sub osc'); } else d[12] = 0;
      d[13] = noise ? fromUnit(noise.level ?? 1, 63) : 0; if (noise) r.mapped.push('Noise level');
      if (more > 0) r.dropped.push(`${more} oscillator(s) beyond two and the sub oscillator`);
      if (c.mix?.ring) { d[9] = 2; r.mapped.push('Ring modulation'); }
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }

    const v = c.voice || {};
    if (v.mode) { d[POLY] = { poly: 1, unison: 2 }[v.mode] ?? 0; d[LEGATO] = v.mode === 'legato' ? 1 : 0; r.mapped.push('Voice mode'); }
    if (v.portamento) { d[GLIDE] = v.portamento.on === false ? 0 : fromUnit(v.portamento.time, 63); r.mapped.push('Portamento'); }
    if (num(v.bendUp)) {
      clear(S_BEND, D_PITCH); route(S_BEND, D_PITCH, Math.min(63, Math.abs(v.bendUp) * 16) / 63, 'Pitch bend range');
      if (Math.abs(v.bendUp) > 4) r.approximated.push('Pitch bend range → 4 semitones');
      if (num(v.bendDown) && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.approximated.push('Pitch bend range: the same up and down');
    }
    const f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (f.type) { const m = MODES.indexOf(f.type); d[18] = Math.max(0, m); if (m >= 0) r.mapped.push(`Filter type${m ? ' (for voicecards with a filter of more than one mode)' : ''}`); else r.approximated.push(`Filter ${f.type} → low pass`); }
    if (num(f.slope) && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    put(16, f.cutoff, 127, 'Cutoff'); put(17, f.resonance, 63, 'Resonance');
    if (num(f.envDepth)) { if (f.envDepth >= 0) put(22, f.envDepth, 63, 'Cutoff by envelope 2'); else { d[22] = 0; route(S_ENV[1], D_CUTOFF, f.envDepth, 'Cutoff by envelope 2'); } }
    if (f.lfo2 < 0) { d[23] = 0; route(S_LFO[1], D_CUTOFF, f.lfo2, 'LFO 2 to cutoff'); } else put(23, f.lfo2, 63, 'LFO 2 to cutoff');
    route(S_NOTE, D_CUTOFF, f.keyTrack, 'Filter key track'); route(S_LFO[0], D_CUTOFF, f.lfo1, 'LFO 1 to cutoff');
    env(32, f.env, 'Filter envelope (envelope 2)'); env(40, a.env, 'Amp envelope (envelope 3)');
    route(S_LFO[0], D_PITCH, p.lfo1, 'LFO 1 to pitch'); route(S_LFO[1], D_PITCH, p.lfo2, 'LFO 2 to pitch'); route(S_ENV[0], D_PITCH, p.envDepth, 'Envelope 1 to pitch'); if (p.envDepth && p.env) { put(24, p.env.attack, 127); put(25, p.env.decay, 127); d[26] = 0; }
    put(VOLUME, a.level, 127, 'Volume');
    route(S_LFO[0], D_VCA, a.lfo1, 'LFO 1 to volume'); route(S_LFO[1], D_VCA, a.lfo2, 'LFO 2 to volume');
    if (a.pan && a.pan !== 'off') r.dropped.push('Pan (each voicecard has its own output)');
    (c.lfo || []).slice(0, 2).forEach((x, i) => {
      if (!x) return;
      const b = 28 + 8 * i;
      if (x.wave) d[b] = placeFeatureReported(r, choices, `LFO ${i + 1} wave`, 'lfo-wave', x.wave, LFO_FEATS, 'triangle', { param: `p${b}` });
      if (num(x.rate)) { d[b + 1] = SYNCED + fromUnit(x.rate); r.mapped.push(`LFO ${i + 1} rate`); }
      if (x.fade > 0) r.dropped.push(`LFO ${i + 1} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) {
      clear(S_VELOCITY, D_VCA);
      if (vel.on !== false) { route(S_VELOCITY, D_VCA, vel.depths.level, 'Volume by velocity'); route(S_VELOCITY, D_CUTOFF, vel.depths.cutoff, 'Cutoff by velocity'); }
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (num(c.tempo)) r.dropped.push('Tempo (it belongs to the multi)');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone control');
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
