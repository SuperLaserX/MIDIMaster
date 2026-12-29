// Moog One preset <-> the shared synth model (core/mainlib/common.js). One synth is one sound: synth 1 is read, and a sound from
// elsewhere goes into synth 1 of a fresh preset. Two filters: the ladder is the low pass, high and band pass use the other one.
// Fixed paths: LFO 1 to pitch, LFO 2 to cutoff, LFO 3 to pulse width, the third envelope to pitch.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';
import { ROW, LISTS, HEAD, clamp, placeOf, valueOf, lfoHz, RATES } from './moog-one-data.js';
import { read, write } from './moog-one-file.js';

const FAMILY = 'moog-one', num = (v) => typeof v === 'number' && Number.isFinite(v), OCTAVES = [-24, -12, 0, 12, 24], SLOW = 0.05, SPAN = 400; // the rate of the shared model: 0.05 to 20 Hz
const LFO_FEATS = [{ value: 0, label: 'Triangle', id: 'triangle' }, { value: 1, label: 'Sine', id: 'sine', w: 0, x: 1 }, { value: 2, label: 'Pulse', id: 'square', w: 1, x: 0.5 }, { value: 3, label: 'Sawtooth', id: 'saw', w: 2, x: 0 }, { value: 4, label: 'Ramp', id: 'ramp', w: 2, x: 1 }, { value: 5, label: 'Sample & hold', id: 'sample-hold', w: 3, x: 0 }];

export function oneTranslator({ initPreset, presetName, putName, putOn }) {
  function toCommon(d) {
    const g = (k) => read(d, ROW[k]), pl = (k) => placeOf(ROW[k].kind, g(k)), item = (k) => LISTS[ROW[k].list][g(k)]?.[0];
    const env = (k) => ({ attack: g(`${k}Attack`), decay: g(`${k}Decay`), sustain: g(`${k}Sustain`), release: g(`${k}Release`) });
    const osc = [1, 2, 3].map((n) => {
      const k = `osc${n}`, pulse = g(`${k}Mix`) >= 0.5, angle = g(`${k}Angle`), semis = OCTAVES[Math.max(0, g(`${k}Octave`))] + g(`${k}Pitch`), coarse = Math.round(semis), level = g(`mix_o${n}`);
      return { on: level > 0, wave: pulse ? 'square' : item(`${k}Wave`) === 'v' && angle > 0.15 && angle < 0.85 ? 'triangle' : 'saw', coarse, fine: Math.round(100 * (semis - coarse)), level, ...(pulse ? { pulseWidth: g(`${k}Width`), pwmDepth: g('widthLfo') } : {}), ...(n > 1 ? { sync: !!g(`${k}Sync`) } : {}) };
    });
    if (g('mix_n') > 0) osc.push({ on: true, wave: 'noise', level: g('mix_n') });
    const mode = item('svfMode'), use = g('filterMix'), svf = ['lp', 'hp', 'bp'].includes(mode) && (use < 0.35 || (mode !== 'lp' && use < 0.65)), f = svf ? 'svf' : 'ladder';
    const type = svf ? { lp: 'lpf', hp: 'hpf', bp: 'bpf' }[mode] : g('ladderMode') ? 'hpf' : 'lpf';
    const lfo = (n) => { const w = g(`lfo${n}Wave`), x = g(`lfo${n}Var`), hz = lfoHz(g(`lfo${n}Rate`)) * (RATES[item(`lfo${n}Range`)] ?? 1); return { wave: w < 0 ? null : LFO_FEATS.filter((q) => (q.w ?? 0) === w).reduce((a, q) => (Math.abs((q.x ?? 0) - x) < Math.abs((a.x ?? 0) - x) ? q : a)).id, rate: clamp(Math.log(hz / SLOW) / Math.log(SPAN), 0, 1) }; };
    const bytes = Uint8Array.from(d), glide = !!g('glide');
    return {
      model: COMMON_MODEL, kind: 'patch', name: presetName(d),
      voice: { mode: g('unison') ? 'unison' : g('mono') ? 'mono' : 'poly', portamento: { on: glide, time: glide ? pl('glideTime') : 0 }, bendUp: Math.round(Math.abs(g('bendUp'))), bendDown: Math.round(Math.abs(g('bendDown'))) },
      osc, mix: { ring: g('mix_rm') > 0.02 },
      pitch: { lfo1: g('pitchLfo'), lfo2: 0, envDepth: g('pitchEg'), env: { attack: g('modEgAttack'), decay: g('modEgDecay') } },
      filter: { type, slope: svf ? 12 : 6 * item('ladderSlope'), cutoff: pl(`${f}Cutoff`), resonance: g(`${f}Resonance`), keyTrack: clamp(g(`${f}Track`), 0, 1), envDepth: g(`${f}Eg`), lfo1: 0, lfo2: g(`${f}Lfo`), env: env('filterEg') },
      amp: { level: g('level'), env: env('ampEg'), lfo1: 0, lfo2: 0, pan: 'off' }, lfo: [lfo(1), lfo(2)],
      velocity: { on: !!(g('ampEgVelocity') || g('filterEgVelocity')), depths: { level: g('ampEgVelocity'), cutoff: g('filterEgVelocity') } },
      extra: { family: FAMILY, model: FAMILY, program: toBase64(bytes), match: hashBytes(bytes) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.program) { r.mapped.push('the whole preset (the same instrument)'); return { data: Uint8Array.from(fromBase64(c.extra.program)), report: r }; }
    const d = putName(initPreset(), c.name || (base?.length >= HEAD && presetName(base)) || 'PRESET'), choices = [];
    const put = (key, v, what) => { if (num(v)) { write(d, ROW[key], v); if (what) r.mapped.push(what); } };
    const pick = (key, value) => write(d, ROW[key], LISTS[ROW[key].list].findIndex(([x]) => x === value));
    putOn(d, 0, true);
    const all = (c.osc || []).filter((x) => x && x.on !== false), noise = all.find((x) => x.wave === 'noise'), tones = all.filter((x) => x.wave !== 'noise');
    if (all.length) {
      const level = (x, i) => (num(x.level) ? x.level : num(c.mix?.balance) ? Math.min(1, i ? 1 + c.mix.balance : 1 - c.mix.balance) : 0.8);
      [1, 2, 3].forEach((n, i) => {
        const x = tones[i], k = `osc${n}`, what = `Oscillator ${n}`;
        put(`mix_o${n}`, x ? clamp(level(x, i), 0, 1) : 0);
        if (!x) return;
        const pulse = x.wave === 'square' || x.wave === 'pulse', got = placeFeatureReported(r, choices, `${what} wave`, 'osc-wave', pulse ? 'square' : x.wave || 'saw', [{ value: 0, label: 'Triangle', id: 'triangle' }, { value: 1, label: 'Sawtooth', id: 'saw' }, { value: 2, label: 'Pulse', id: 'square' }], 'saw', { param: `${k}Mix` });
        put(`${k}Mix`, got === 2 ? 1 : 0); pick(`${k}Wave`, got === 0 ? 'v' : 'F');
        if (got === 2) { put(`${k}Width`, clamp(x.pulseWidth ?? 0.5, 0.005, 0.995), `${what} pulse width`); if (x.pwmDepth) put('widthLfo', clamp(Math.abs(x.pwmDepth), 0, 1), 'Pulse width modulation by LFO 3'); }
        const semis = (x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : x.coarse ?? 0) + (x.fine || 0) / 100, oct = OCTAVES.reduce((a, o, j) => (Math.abs(semis - o) < Math.abs(semis - OCTAVES[a]) ? j : a), 2), pitch = clamp(semis - OCTAVES[oct], -7, 7);
        write(d, ROW[`${k}Octave`], oct); put(`${k}Pitch`, pitch, `${what} pitch`);
        if (Math.abs(OCTAVES[oct] + pitch - semis) > 0.005) r.approximated.push(`${what} pitch → ${(OCTAVES[oct] + pitch).toFixed(2)} semitones`);
        if (i && x.sync) put(`${k}Sync`, 1, `${what} sync`);
      });
      r.mapped.push('Oscillator levels');
      put('mix_n', noise ? clamp(noise.level ?? 0.8, 0, 1) : 0, noise ? 'Noise level' : null);
      if (tones.length > 3) r.dropped.push(`${tones.length - 3} oscillator(s) beyond three`);
      if (c.mix?.ring) put('mix_rm', 0.8, 'Ring modulation');
      if (c.mix?.crossMod) r.dropped.push('Cross modulation');
    }
    const v = c.voice || {}, f = c.filter || {}, p = c.pitch || {}, a = c.amp || {};
    if (v.mode) { put('unison', v.mode === 'unison' ? 1 : 0); put('mono', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0); for (const k of ['filterEg', 'ampEg']) put(`${k}Multi`, v.mode === 'legato' ? 0 : 1); r.mapped.push('Voice mode'); }
    if (v.portamento) { const on = v.portamento.on !== false && (v.portamento.time ?? 0) > 0; put('glide', on ? 1 : 0, 'Portamento'); if (on) put('glideTime', valueOf('glide', v.portamento.time)); }
    if (num(v.bendUp)) put('bendUp', clamp(Math.abs(v.bendUp), 0, 24), 'Pitch bend up');
    if (num(v.bendDown) || num(v.bendUp)) put('bendDown', -clamp(Math.abs(v.bendDown ?? v.bendUp), 0, 24), 'Pitch bend down');
    const kind = ['lpf', 'hpf', 'bpf'].includes(f.type) ? f.type : 'lpf', svf = kind === 'bpf' || (kind === 'hpf' && num(f.slope) && f.slope <= 12), k = svf ? 'svf' : 'ladder';
    if (f.type) { if (kind === f.type) r.mapped.push('Filter type'); else r.approximated.push(`Filter ${f.type} → low pass`); }
    put('filterMix', svf ? 0 : 1);
    if (svf) { pick('svfMode', { hpf: 'hp', bpf: 'bp' }[kind]); if (num(f.slope) && f.slope !== 12) r.approximated.push(`${f.slope} dB slope → 12 dB`); } else {
      write(d, ROW.ladderMode, kind === 'hpf' ? 1 : 0);
      if (num(f.slope)) { const s = clamp(Math.round(f.slope / 6), 1, 4); pick('ladderSlope', s); if (6 * s === f.slope) r.mapped.push('Filter slope'); else r.approximated.push(`${f.slope} dB slope → ${6 * s} dB`); }
    }
    if (num(f.cutoff)) put(`${k}Cutoff`, valueOf('cutoff', f.cutoff), 'Cutoff');
    put(`${k}Resonance`, f.resonance, 'Resonance'); put(`${k}Eg`, num(f.envDepth) ? clamp(f.envDepth, -1, 1) : null, 'Filter envelope amount'); put(`${k}Track`, f.keyTrack, 'Key track');
    if (f.lfo2) { put(`${k}Lfo`, clamp(Math.abs(f.lfo2), 0, 1), 'LFO 2 to cutoff'); if (f.lfo2 < 0) r.approximated.push('LFO 2 to cutoff: not inverted'); }
    if (f.lfo1) r.dropped.push('LFO 1 to cutoff (LFO 2 has the fixed path)');
    for (const [key, e, what] of [['filterEg', f.env, 'Filter envelope'], ['ampEg', a.env, 'Amp envelope'], ['modEg', p.envDepth ? p.env : null, 'Pitch envelope']]) if (e) { for (const [x, y] of [['Attack', e.attack], ['Decay', e.decay], ['Sustain', e.sustain], ['Release', e.release]]) if (num(y)) put(key + x, clamp(y, x === 'Sustain' ? 0 : 0.00182406, 1)); r.mapped.push(what); }
    if (p.lfo1) put('pitchLfo', clamp(Math.abs(p.lfo1), 0, 1), 'LFO 1 to pitch');
    if (p.envDepth) put('pitchEg', clamp(p.envDepth, -1, 1), 'Pitch envelope amount');
    if (p.lfo2) r.dropped.push('LFO 2 to pitch (LFO 1 has the fixed path)');
    put('level', a.level, 'Volume');
    if (a.lfo1 || a.lfo2) r.dropped.push('LFO to volume (it needs the mod matrix)');
    if (a.pan && a.pan !== 'off') r.dropped.push(`Pan ${a.pan}`);
    [1, 2].forEach((n) => {
      const x = (c.lfo || [])[n - 1];
      if (!x) return;
      if (x.wave) { const w = LFO_FEATS[placeFeatureReported(r, choices, `LFO ${n} wave`, 'lfo-wave', x.wave, LFO_FEATS.map(({ value, label, id }) => ({ value, label, id })), 'triangle', { param: `lfo${n}Wave` })] ?? LFO_FEATS[0]; put(`lfo${n}Wave`, w.w ?? 0); put(`lfo${n}Var`, w.x ?? 0); }
      if (num(x.rate)) { const hz = SLOW * SPAN ** clamp(x.rate, 0, 1), fast = hz > 10; pick(`lfo${n}Range`, fast ? 'mid' : 'low'); put(`lfo${n}Rate`, clamp((hz / (fast ? 10 : 1) - 0.01) / 9.99, 0, 1), `LFO ${n} rate`); }
      if (x.fade > 0) put(`lfo${n}FadeIn`, clamp(10 * x.fade * x.fade, 0, 10), `LFO ${n} fade in`);
    });
    const vel = c.velocity;
    if (vel?.depths) for (const [key, x, what] of [['ampEg', vel.depths.level, 'Volume by velocity'], ['filterEg', vel.depths.cutoff, 'Cutoff by velocity']]) if (num(x)) put(`${key}Velocity`, vel.on === false ? 0 : clamp(x, -1, 1), what);
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (num(c.tempo)) put('tempo', clamp(c.tempo, 20, 280), 'Tempo');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone control');
    for (const [key, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || key}`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
