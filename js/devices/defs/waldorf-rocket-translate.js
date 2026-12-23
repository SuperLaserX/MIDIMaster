// Waldorf Rocket sound <-> the shared synth model (core/mainlib/common.js).
//
// One voice: a pulse pair, or one to eight saws in a chord or detuned; a filter; one envelope (decay, sustain, release) for filter
// and volume; one LFO to pitch or filter. The filter's type, on a switch MIDI does not reach, is taken as low-pass. A Rocket sound comes back
// exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { initSound, saws, chord, SIZE } from './waldorf-rocket.js';

const FAMILY = 'waldorf-rocket';
const LFO = ['saw-down', 'triangle', 'square'];
const LFO_AT = { 'saw-down': 0, saw: 0, 'saw-up': 0, triangle: 1, sine: 1, square: 2, pulse: 2 };
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (v) => Math.round(v * 100) / 100;

/** The oscillators as the shared model has them, without the common tuning. */
function oscillators(d) {
  const [wave, tune, pulse] = d;
  if (pulse) {
    const shape = wave < 64 ? { pulseWidth: pct((wave * wave) / 8192) } : { pulseWidth: 0.5, ...(wave > 67 ? { pwmDepth: pct(Math.min(1, (wave - 64) / 14)) } : {}) };
    const one = (coarse, fine) => ({ wave: 'square', coarse, fine, ...shape });
    if (!tune) return [one(0, 0)];
    return tune < 65 ? [one(0, 0), one(0, -Math.round((tune * 100) / 64))] : [one(0, 0), one(chord(2, tune)[1], 0)];
  }
  const n = saws(wave);
  if (n === 1) return [{ wave: 'saw', coarse: 0, fine: 0, ...(wave < 64 ? { sync: true } : {}) }];
  if (tune < 65) return [{ wave: 'supersaw', coarse: 0, fine: 0, control1: unit(tune, 64) }];
  return [...new Set(chord(n, tune))].sort((a, b) => a - b).map((coarse) => ({ wave: 'saw', coarse, fine: 0 }));
}

export function toCommon(d) {
  const semis = d[19] - 64, cents = Math.round((d[20] - 64) * 1.5625);
  const env = { attack: 0, decay: unit(d[11]), sustain: d[12] ? 1 : 0, release: d[13] ? unit(d[11]) : 0 };
  const depth = d[10] ? unit(d[8]) : 0;
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: 'mono', portamento: { on: d[14] > 0, time: unit(d[14]) }, bendUp: 12, bendDown: 12 },
    osc: oscillators(d).map((o) => ({ on: true, ...o, coarse: o.coarse + semis, fine: o.fine + cents, level: 1 })),
    pitch: { lfo1: d[10] === 2 ? depth : 0, lfo2: 0, envDepth: 0 },
    filter: { type: 'lpf', cutoff: unit(d[3]), resonance: unit(d[4]), keyTrack: d[6] / 2, envDepth: unit(d[5]), lfo1: d[10] === 1 ? depth : 0, lfo2: 0, env: { ...env } },
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env },
    lfo: [{ wave: LFO[d[9]], rate: unit(d[7]) }],
    extra: { family: FAMILY, program: toBase64(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) },
  };
}

/** Wave and Tune whose intervals come nearest to `want` (semitones above the lowest, ascending). */
function nearestChord(want) {
  let best = null;
  const far = (a, b) => a.reduce((s, x) => s + Math.min(...b.map((y) => Math.abs(x - y))), 0);
  for (let n = 2; n <= 8; n++) for (let tune = 65; tune < 128; tune += 1) {
    const list = chord(n, tune);
    const cost = far(want, list) + far([...new Set(list)], want) + n / 100;
    if (!best || cost < best.cost - 1e-9) best = { cost, wave: 56 + 8 * n, tune, list: [...new Set(list)].sort((a, b) => a - b) };
  }
  return best;
}

export function fromCommon(c, _base) {
  const d = initSound();
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) {
    d.set(fromBase64(c.extra.program).subarray(0, SIZE));
    r.mapped.push('the whole sound (the same instrument)');
    return { data: d, report: r };
  }
  const set = (i, v, what) => { d[i] = v; if (what) r.mapped.push(what); };
  const level = (i, v, what) => { if (num(v)) set(i, fromUnit(Math.min(1, Math.abs(v))), what); };
  const semisOf = (o) => (o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;

  const on = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0);
  if (on.some((o) => o.wave === 'noise')) r.dropped.push('Noise');
  const tones = on.filter((o) => o.wave !== 'noise');
  if (tones.length) {
    const w = String(tones[0].wave ?? 'saw');
    const pulse = w === 'square' || w === 'pulse';
    set(2, pulse ? 1 : 0, 'Oscillator wave');
    for (const o of tones) { const x = String(o.wave ?? 'saw').replace(/^(rom|sample):/, ''); if (!['saw', 'supersaw', 'square', 'pulse'].includes(x) || (['square', 'pulse'].includes(x) !== pulse)) r.approximated.push(`Oscillator ${x} → ${pulse ? 'pulse' : 'saw'}`); }
    const at = tones.map(semisOf);
    const low = Math.min(...at), high = Math.max(...at);
    const close = high - low <= 2;
    const root = !close ? low : tones.length === 2 ? high : (low + high) / 2;
    const st = Math.max(-64, Math.min(63, Math.round(root)));
    const cents = Math.round((root - st) * 100);
    set(19, st + 64, 'Tuning'); d[20] = Math.max(0, Math.min(127, 64 + Math.round(cents / 1.5625)));
    if (Math.abs(root - st) > 1) r.approximated.push('Tuning: beyond the Rocket\'s range');
    const want = [...new Set(at.map((x) => Math.round(x - low)))].sort((a, b) => a - b);
    if (pulse) {
      const o = tones[0];
      if (o.pwmDepth) set(0, Math.max(68, Math.min(78, 64 + Math.round(Math.abs(o.pwmDepth) * 14))), 'Pulse width modulation');
      else { const p = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5; set(0, p > 0.49 ? 64 : Math.max(8, Math.round(Math.sqrt(Math.max(0, p) * 8192))), 'Pulse width'); }
      if (close) d[1] = Math.min(64, Math.round((high - low) * 64));
      else {
        const list = Array.from({ length: 8 }, (_, i) => chord(2, 64 + 8 * i + (i ? 0 : 1))[1]);
        const k = list.reduce((a, x, i) => (Math.abs(x - want.at(-1)) < Math.abs(list[a] - want.at(-1)) ? i : a), 0);
        d[1] = 68 + 8 * k;
        if (list[k] !== want.at(-1) || want.length > 2) r.approximated.push(`Oscillator interval → +${list[k]} st`);
      }
    } else if (w === 'supersaw') {
      set(0, 124); d[1] = fromUnit(tones[0].control1 ?? 0.4, 64);
      if (tones.length > 1) r.dropped.push('Oscillators beyond the first');
    } else if (tones.length === 1 || high === low) {
      const sync = tones.some((o) => o.sync);
      set(0, sync ? 32 : 68); d[1] = sync ? 40 : 0;
      if (sync) r.approximated.push('Oscillator sync: the Rocket sweeps it by itself');
    } else if (close) {
      const n = Math.min(8, tones.length);
      set(0, 60 + 8 * n); d[1] = Math.min(64, Math.round((high - low) * (n === 2 ? 64 : 40)));
    } else {
      const b = nearestChord(want);
      set(0, Math.min(124, b.wave + 4)); d[1] = b.tune;
      if (b.list.join() !== want.join()) r.approximated.push(`Oscillator intervals ${want.join(' ')} → ${b.list.join(' ')} st`);
      if (tones.some((o) => o.sync)) r.dropped.push('Oscillator sync');
    }
  }
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');

  const f = c.filter || {};
  if (f.type && f.type !== 'lpf') r.approximated.push(`Filter type ${f.type}: set it on the Rocket's switch`);
  level(3, f.cutoff, 'Cutoff'); level(4, f.resonance, 'Resonance');
  if (num(f.keyTrack)) set(6, Math.max(0, Math.min(2, Math.round(f.keyTrack * 2))), 'Keytrack');
  if (num(f.envDepth)) { if (f.envDepth < 0) { d[5] = 0; r.dropped.push('Filter envelope: no negative amount'); } else level(5, f.envDepth, 'Env mod'); }

  const e = c.amp?.env;
  if (e) {
    const held = (e.sustain ?? 1) >= 0.5;
    set(12, held ? 1 : 0, 'Sustain');
    if (num(e.sustain) && e.sustain > 0.02 && e.sustain < 0.98) r.approximated.push(`Sustain level → ${held ? 'on' : 'off'}`);
    level(11, held ? e.release : e.decay, 'Decay');
    set(13, (e.release ?? 0) > 0.02 ? 1 : 0, 'Release');
    if (e.attack > 0.02) r.dropped.push('Attack (there is none)');
    const fe = f.env;
    if (f.envDepth && fe && ['attack', 'decay', 'sustain', 'release'].some((k) => num(fe[k]) && Math.abs(fe[k] - (e[k] ?? 0)) > 0.1)) r.approximated.push('Filter envelope → the volume\'s');
  }

  const l = c.lfo?.[0];
  const toPitch = Math.abs(c.pitch?.lfo1 || 0), toFilter = Math.abs(f.lfo1 || 0);
  if (l) {
    level(7, l.rate, 'LFO speed');
    if (l.wave) {
      if (['sample-hold', 'random'].includes(l.wave)) { d[7] = 0; r.approximated.push('Random LFO → a new value for each note'); }
      else { set(9, LFO_AT[l.wave] ?? 1, 'LFO shape'); if (['sine', 'saw', 'saw-up'].includes(l.wave) || LFO_AT[l.wave] === undefined) r.approximated.push(`LFO ${l.wave} → ${LFO[d[9]]}`); }
    }
  }
  if (toPitch || toFilter) {
    set(10, toPitch > toFilter ? 2 : 1, 'LFO target'); level(8, Math.max(toPitch, toFilter), 'LFO depth');
    if (toPitch && toFilter) r.dropped.push(`LFO to ${toPitch > toFilter ? 'filter' : 'pitch'} (one target only)`);
  }
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('LFO to volume');
  if (c.pitch?.lfo2 || f.lfo2) r.dropped.push('LFO 2');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  const v = c.voice || {};
  if (v.portamento) { if (v.portamento.on) level(14, Math.max(0.01, v.portamento.time ?? 0), 'Glide'); else set(14, 0); }
  if (v.mode === 'poly' || v.mode === 'unison') r.approximated.push('Played with one voice');
  if (c.effects && Object.values(c.effects).some((x) => x?.level)) r.dropped.push('Effects');
  if (c.velocity?.on !== false && Object.entries(c.velocity?.depths || {}).some(([k, x]) => x && k !== 'cutoff')) r.dropped.push('Velocity (it only opens the filter envelope)');
  if (Object.values(c.controller?.depths || {}).some(Boolean)) r.dropped.push('Controller depths');
  return { data: d, report: tidy(r) };
}
