// Ensoniq ESQ-1 family program <-> the shared synth model (core/mainlib/common.js).
//
// Three digital oscillators, each through its own DCA (level, on / off), one 24 dB low-pass filter, the final DCA shaped
// by envelope 4, four envelopes with three levels and four times, three LFOs, and two modulation slots per oscillator, DCA
// and filter. A modulation is found by its source: an envelope or an LFO in a pitch or filter slot gives that depth.
// The four models share the program, so `extra` carries it whole (family "ensoniq-esq"); between an SQ-80 and an ESQ-1
// only the waves from 32 up and two switches per envelope differ.
//
// Assumptions: times and rates are taken as fractions of their range; a depth of 63 is full depth.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, hashBytes, clamp } from './translate-helpers.js';

const FAMILY = 'ensoniq-esq';
const SRC = { lfo: [0, 1, 2], env: [3, 4, 5, 6], vel: 7, kbd: 9, off: 15 };
// waves that are a plain synth wave under another name
const PLAIN = { SAW: 'saw', SINE: 'sine', SQUARE: 'square', PULSE: 'pulse', TRIANG: 'triangle', NOISE1: 'noise', NOISE2: 'noise', NOISE3: 'noise' };
const LFO_WAVE = ['triangle', 'saw', 'square', 'sample-hold'];

export function esqTranslator(M, params) {
  const waves = params.find((p) => p.key === 'p67').options;
  const waveFeatures = () => optionFeatures('osc-wave', waves, M.id).map((f) => ({ ...f, id: PLAIN[f.label] ?? f.id }));
  const u = (v, max = 63) => Math.max(0, Math.min(1, v / max));

  function toCommon(d) {
    const { get } = paramIO(params);
    const g = (n) => get(d, `p${n}`);
    const env = (n) => {
      const c = 10 * n, peak = Math.max(1, Math.abs(g(c))), l2 = Math.abs(g(c + 1)), l3 = Math.abs(g(c + 2));
      return { attack: u(g(c + 5)), decay: u(l2 === l3 ? g(c + 6) : Math.min(63, g(c + 6) + g(c + 7))), sustain: u(l3, Math.max(peak, l3)), release: u(g(c + 8)) };
    };
    /** Depth (-1..1) of the modulation from one of `sources` in slots [[source, depth]]. */
    const mod = (slots, sources) => { for (const [s, a] of slots) if (sources.includes(g(s)) && g(a)) return { depth: g(a) / 63, src: g(s) }; return null; };
    const pitch = (n) => [[68 + 8 * n, 69 + 8 * n], [70 + 8 * n, 71 + 8 * n]];
    const filter = [[113, 114], [115, 116]];
    const osc = [0, 1, 2].map((n) => {
      const c = 64 + 8 * n, name = waves[g(c + 3)]?.[1] ?? `WAV${g(c + 3)}`;
      return { on: g(89 + 6 * n) === 1 && g(88 + 6 * n) > 0, wave: PLAIN[name] || `rom:${name}`, coarse: (g(c) - 3) * 12 + g(c + 1), fine: Math.round((g(c + 2) * 100) / 64), level: u(g(88 + 6 * n)), ...(n === 1 && g(120) ? { sync: true } : {}) };
    });
    const on = [0, 1, 2].filter((n) => osc[n].on);
    const first = on[0] ?? 0;
    const lfoP = [0, 1, 2].map((k) => mod(pitch(first), [SRC.lfo[k]])?.depth ?? 0);
    const envP = mod(pitch(first), SRC.env), envF = mod(filter, SRC.env);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: g(119) ? 'mono' : 'poly', portamento: { on: g(118) > 0, time: u(g(118)) } },
      osc,
      mix: { ...(osc[0].on && osc[1].on ? { balance: Math.max(-1, Math.min(1, osc[1].level - osc[0].level)) } : {}), ...(g(117) ? { ring: 1 } : {}) },
      pitch: { lfo1: lfoP[0], lfo2: lfoP[1], envDepth: envP?.depth ?? 0, ...(envP ? { env: { attack: env(envP.src - 3).attack, decay: env(envP.src - 3).decay } } : {}), target: 'osc1+2' },
      filter: { type: 'lpf', slope: 24, cutoff: u(g(110), 127), resonance: u(g(111), 31), keyTrack: u(g(112)), envDepth: envF?.depth ?? 0,
        lfo1: mod(filter, [SRC.lfo[0]])?.depth ?? 0, lfo2: mod(filter, [SRC.lfo[1]])?.depth ?? 0, env: env(envF ? envF.src - 3 : 2) },
      amp: { level: u(g(106)), pan: g(109) && SRC.lfo.includes(g(108)) ? 'auto' : g(107) === 8 ? 'off' : 'manual', env: env(3) },
      lfo: [0, 1, 2].map((n) => ({ wave: LFO_WAVE[g(43 + 8 * n)], rate: u(g(40 + 8 * n)), fade: u(g(45 + 8 * n)) })),
      extra: { family: FAMILY, model: M.id, sq: !!M.sq, program: toBase64(d), match: hashBytes(d.subarray(6)) },
    };
  }

  function sameFamily(c, d, r, choices) {
    const from = fromBase64(c.extra.program).subarray(0, d.length);
    d.set(from);
    r.mapped.push(`all ${from.length} program bytes (same family: ${c.extra.model})`);
    if (!!c.extra.sq === !!M.sq) return;
    if (M.sq) {
      // bits the ESQ-1 never shows are switches here
      for (let n = 0; n < 4; n++) { d[0x0d + 10 * n] &= 0xfe; d[0x0c + 10 * n] &= 0x3f; }
      return;
    }
    for (let n = 0; n < 4; n++) {
      if (d[0x0d + 10 * n] & 1) r.approximated.push(`ENV ${n + 1} velocity curve X → linear`);
      if (d[0x0c + 10 * n] & 0x80) r.dropped.push(`ENV ${n + 1} second release`);
      d[0x0d + 10 * n] &= 0xfc; d[0x0c + 10 * n] &= 0x3f;
    }
    for (let n = 0; n < 3; n++) if (d[0x3f + 10 * n] >= 32) {
      const name = c.osc?.[n]?.wave ?? 'saw';
      const { set } = paramIO(params, r);
      set(d, `p${67 + 8 * n}`, wave(name, n, r, choices));
    }
  }

  function wave(id, n, r, choices) {
    const feats = waveFeatures(), key = `p${67 + 8 * n}`;
    const own = String(id).startsWith('rom:') ? feats.find((f) => f.label === id.slice(4)) : null;
    if (own) { r.mapped.push(`OSC ${n + 1} wave`); return own.value; }
    // a wave of the SQ-80 with a relative among the ESQ-1's: the same name without its number (SAW 2, BELL 2, REED 3)
    const stem = String(id).replace(/^rom:/, '').replace(/[\s\d]+$/, '');
    const near = stem.length > 2 ? feats.find((f) => f.label.replace(/[\s\d]+$/, '') === stem) : null;
    return placeFeatureReported(r, choices, `OSC ${n + 1} wave`, 'osc-wave', id, near ? feats.map((f) => (f === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats, near ? near.id ?? 'relative' : (id === 'triangle' || id === 'triangle-mod' ? 'sine' : 'saw'), { param: key });
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport(), choices = [];
    if (c.extra?.family === FAMILY && c.extra.program) { sameFamily(c, d, r, choices); return { data: d, report: tidy(r), choices }; }
    const { get, set } = paramIO(params, r);
    const p = (n, v, what) => set(d, `p${n}`, v, what);
    const s = (x, max = 63) => clamp((x ?? 0) * max, -max, max);

    const v = c.voice || {};
    if (v.mode) { p(119, v.mode === 'poly' ? 0 : 1, 'Voice mode'); if (v.mode === 'unison' || v.mode === 'legato') r.approximated.push(`${v.mode === 'unison' ? 'Unison' : 'Legato'} → Mono`); }
    if (v.portamento) p(118, v.portamento.on === false ? 0 : Math.max(1, s(v.portamento.time)), 'Glide');
    if (v.bendUp !== undefined || v.bendDown !== undefined) r.dropped.push('Bend range (a Master setting)');

    const list = (c.osc || []).slice(0, 3);
    if ((c.osc || []).length > 3) r.dropped.push(`${c.osc.length - 3} oscillator(s) beyond three`);
    const bal = c.mix?.balance ?? 0;
    for (let n = 0; n < 3; n++) {
      const o = list[n], k = 64 + 8 * n, a = 88 + 6 * n;
      if (!o || o.on === false) { p(a + 1, 0); continue; }
      p(k + 3, wave(o.wave || 'saw', n, r, choices));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      let cents = o.fine ?? 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`OSC ${n + 1} range ${o.coarse} → two octaves`); }
      if (cents < 0) { coarse -= 1; cents += 100; }
      const note = clamp(coarse + 36, 0, 107);
      if (note !== coarse + 36) r.approximated.push(`OSC ${n + 1} pitch beyond the range: clipped`);
      p(k, Math.floor(note / 12), 'Pitch'); p(k + 1, note % 12); p(k + 2, clamp((cents * 64) / 100, 0, 63));
      const level = o.level ?? (n === 0 ? Math.min(1, 1 - bal) : n === 1 ? Math.min(1, 1 + bal) : 1);
      p(a, s(level), 'Levels'); p(a + 1, 1);
      if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('Pulse width (the waves are fixed)');
      for (const x of [k + 4, k + 6, a + 2, a + 4]) p(x, SRC.off);
      for (const x of [k + 5, k + 7, a + 3, a + 5]) p(x, 0);
    }
    if (c.osc) { p(120, list[1]?.sync ? 1 : 0); p(117, c.mix?.ring || c.mix?.crossMod ? 1 : 0); if (c.mix?.ring || c.mix?.crossMod) r.approximated.push('Ring / cross modulation → AM'); }

    const env = (n, e, peak = 63) => {
      if (!e) return;
      const k = 10 * n, sus = s(e.sustain ?? 0, peak);
      p(k, peak); p(k + 1, sus); p(k + 2, sus);
      p(k + 5, s(e.attack)); p(k + 6, s(e.decay)); p(k + 7, 0); p(k + 8, s(e.release ?? e.decay));
    };
    const slots = (pairs, wanted) => {
      let i = 0;
      for (const [source, depth, what] of wanted.filter((x) => x[1])) {
        if (i >= pairs.length) { r.dropped.push(what); continue; }
        p(pairs[i][0], source); p(pairs[i][1], s(depth), what); i++;
      }
      for (; i < pairs.length; i++) { p(pairs[i][0], SRC.off); p(pairs[i][1], 0); }
    };
    const ph = c.pitch || {};
    if (ph.envDepth) env(1, { ...ph.env, sustain: 0 });
    if (c.pitch) for (let n = 0; n < 3; n++) {
      if (get(d, `p${89 + 6 * n}`) !== 1) continue;
      const mine = ph.target === 'osc2' ? n === 1 : ph.target === 'osc1' ? n === 0 : true;
      slots([[68 + 8 * n, 69 + 8 * n], [70 + 8 * n, 71 + 8 * n]], mine ? [[SRC.env[1], ph.envDepth, 'Pitch envelope (ENV 2)'], [SRC.lfo[0], ph.lfo1, 'Pitch LFO 1'], [SRC.lfo[1], ph.lfo2, 'Pitch LFO 2']] : []);
    }
    const f = c.filter || {};
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.slope && f.slope !== 24) r.approximated.push(`${f.slope} dB slope → 24 dB`);
    if (f.cutoff !== undefined) p(110, s(f.cutoff, 127), 'Filter frequency');
    if (f.resonance !== undefined) p(111, s(f.resonance, 31), 'Resonance');
    if (f.keyTrack !== undefined) p(112, s(f.keyTrack), 'Filter keyboard tracking');
    if (c.filter) slots([[113, 114], [115, 116]], [[SRC.env[2], f.envDepth, 'Filter envelope (ENV 3)'], [SRC.lfo[0], f.lfo1, 'Filter LFO 1'], [SRC.lfo[1], f.lfo2, 'Filter LFO 2']]);
    if (f.env) { env(2, f.env); r.mapped.push('Filter envelope (ENV 3)'); }

    const a = c.amp || {};
    if (a.level !== undefined) p(106, s(a.level), 'Final level');
    if (a.env) { env(3, a.env); r.mapped.push('Amp envelope (ENV 4)'); }
    if (a.lfo1 || a.lfo2) {
      for (let n = 0; n < 3; n++) if (get(d, `p${89 + 6 * n}`) === 1) slots([[90 + 6 * n, 91 + 6 * n], [92 + 6 * n, 93 + 6 * n]], [[SRC.lfo[0], a.lfo1, 'Amp LFO 1 (each DCA)'], [SRC.lfo[1], a.lfo2, 'Amp LFO 2 (each DCA)']]);
    }
    if (a.pan) { p(107, 8); p(108, a.pan === 'auto' ? SRC.lfo[1] : SRC.off); p(109, a.pan === 'auto' ? 40 : 0, 'Pan'); }

    (c.lfo || []).slice(0, 3).forEach((l, n) => {
      if (!l) return;
      const k = 40 + 8 * n;
      if (l.wave) p(k + 3, placeFeatureReported(r, choices, `LFO ${n + 1} wave`, 'lfo-wave', l.wave, params.find((x) => x.key === `p${k + 3}`).options.map(([value, label]) => ({ value, label, id: LFO_WAVE[value] })), 'triangle', { param: `p${k + 3}` }));
      if (l.rate !== undefined) p(k, s(l.rate), `LFO ${n + 1} frequency`);
      const fade = s(l.fade);
      p(k + 4, fade ? 0 : 63); p(k + 5, fade, fade ? `LFO ${n + 1} delay` : undefined); p(k + 6, 63);
    });
    if ((c.lfo || []).length > 3) r.dropped.push('LFOs beyond three');

    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the ${M.name})`);
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}
