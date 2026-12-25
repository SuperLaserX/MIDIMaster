// The patches, performances and rhythm sets of the SH-32 in the shared sound model (core/mainlib/common.js). docs/devices/roland-sh32.md
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, placeFeatureReported } from './translate-helpers.js';

const FAMILY = 'roland-sh32', num = Number.isFinite;
const FILTERS = [null, 'lpf', 'bpf', 'hpf', 'peak'], FILTER_NAMES = ['Off', 'LPF', 'BPF', 'HPF', 'PKG'];
const LFOS = ['triangle', 'sine', 'saw', 'square', 'trapezoid', 'sample-hold', 'random'];
const LFO_NAMES = ['Triangle', 'Sine', 'Saw up', 'Square', 'Trapezoid', 'Sample and hold', 'Random'];
const FORMS = ['saw', 'square', 'pulse', null, 'triangle', 'spectrum', 'noise'];
const WAVE_ROW = ['Saw', 'Square', 'Pluse', null, 'Triangle', 'Spectrum', 'Noise']; // the OS's own spelling
const [PULSE, PWM, TRIANGLE, SPECTRUM, NOISE] = [2, 3, 4, 5, 6];
// form * 32 + variation for the plain waves; the fourth triangle is a sine
const PLAIN = [['saw', 0, 'Saw'], ['square', 32, 'Square'], ['triangle', TRIANGLE * 32, 'Triangle'], ['sine', TRIANGLE * 32 + 3, 'Sine'], ['noise', NOISE * 32, 'Noise']].map(([id, value, label]) => ({ id, value, label }));
const INS = { eq: 0, wah: 3, overdrive: 4, distortion: 5, compressor: 7, limiter: 8, phaser: 9, rotary: 10, chorus: 11, flanger: 14, ringmod: 17, lofi: 18, tremolo: 22, pan: 24, pitch: 26, delay: 28, reverb: 33 };
const [ROOM, STAGE, HALL, DELAY, , , , PAN_DELAY, , CHORUS] = Array.from({ length: 10 }, (_, i) => i);
const RHYTHM_BANK = 86 * 128;
// a drum by the word in its name, then by its usual note: [words, notes, wave]
const DRUM = [
  [/kick|\bbd\b|bass ?drum/i, [35, 36], 'TR909 Kick 4'], [/rim|side ?st/i, [37], 'TR909 Rim'], [/clap/i, [39], 'TR909 Clap 1'], [/sn(a)?r|\bsd\b/i, [38, 40], 'TR909 Snr 4'],
  [/chh|closed/i, [42], 'TR909 CHH 1'], [/phh|pedal/i, [44], 'TR909 PHH 1'], [/ohh|open/i, [46], 'TR909 OHH 1'], [/hat|\bhh\b/i, [], 'TR909 CHH 1'], [/ride/i, [51, 53, 59], 'TR909 Ride'], [/crash|cym/i, [49, 52, 55, 57], 'TR909 Crash'],
  [/tom/i, [41, 43, 45, 47, 48, 50], 'TR808 Tom'], [/cow/i, [56], 'TR808Cowbell'], [/tamb/i, [54], 'CR78 Tamb'], [/shak|marac|cabas/i, [69, 70, 82], 'TR626 Shaker'], [/hi ?bong/i, [60], 'HiBongo LoFi'], [/bong|cong/i, [61, 62, 63, 64], 'LoBongo LoFi'],
];

export function sh32Translator({ patch, performance, rhythm, defaults, byOs, PART, KEYS, waves, drums, ins, rev, fxFirst }) {
  const lists = Object.fromEntries(Object.entries(waves).map(([k, s]) => [k, s.split('|')]));
  const allWaves = FORMS.flatMap((f, form) => (f ? lists[f].map((name, i) => [name, form * 32 + i]) : []));
  const u = (v) => v / 127, s64 = (v) => (v - 64) / 63;
  /** Reading and writing by part and the OS's name; every lookup is done once. */
  const io = (built) => {
    const seen = new Map();
    const at = (part, os) => { const key = `${part.key}|${os}`; if (!seen.has(key)) seen.set(key, byOs(built, part, os)); return seen.get(key); };
    return (d, r) => ({
      at, g: (part, os) => readParam(d, at(part, os)),
      set: (part, os, v, what) => { if (!num(v)) return; const p = at(part, os); writeParam(d, p, clamp(v, p.min, p.max)); if (what) r.mapped.push(what); },
    });
  };
  const [ioP, ioF, ioR] = [patch, performance, rhythm].map(io);
  const keep = (kind, d) => ({ family: FAMILY, model: FAMILY, [kind]: toBase64(d), match: hashBytes(d) });
  function kept(c, kind, size) {
    const d = c?.extra?.family === FAMILY && c.extra[kind] ? fromBase64(c.extra[kind]) : null;
    if (d?.length !== size) return null;
    const r = emptyReport();
    r.mapped.push(`the whole ${{ patch: 'patch', performance: 'performance', rhythm: 'rhythm set' }[kind]}`);
    return { data: d, report: r };
  }
  const start = (built, base) => (base?.length === built.size ? Uint8Array.from(base) : defaults(built));
  const env = (g, part, k) => ({ attack: u(g(part, `${k} Env Attack Time`)), decay: u(g(part, `${k} Env Decay Time`)), sustain: u(g(part, `${k} Env Sustain Level`)), release: u(g(part, `${k} Env Release Time`)) });
  const envInto = (set, part, k, e, what) => {
    set(part, `${k} Env Attack Time`, 127 * (e.attack ?? 0), what); set(part, `${k} Env Decay Time`, 127 * (e.decay ?? 0)); set(part, `${k} Env Sustain Level`, 127 * (e.sustain ?? 1)); set(part, `${k} Env Release Time`, 127 * (e.release ?? 0));
  };
  const features = (ids, names) => names.map((label, value) => ({ value, label, id: ids[value] })).filter((x) => x.id);

  // ------------------------------------------------------------ effects
  const fxValue = (d, part, k) => ((d[part.offset + 2 + 4 * k] << 12) | (d[part.offset + 3 + 4 * k] << 8) | (d[part.offset + 4 + 4 * k] << 4) | d[part.offset + 5 + 4 * k]) - 32768;
  const fxPut = (d, part, k, v) => { const x = Math.round(v) + 32768; for (let i = 0; i < 4; i++) d[part.offset + 2 + 4 * k + i] = (x >> (12 - 4 * i)) & 15; };
  const setType = (d, part, kind, t) => { d[part.offset] = t; d.set(fxFirst(kind, t), part.offset + 2); };
  function effectsOf(d, built, insOn, revOn, send) {
    const [, i, x] = built.parts, out = {};
    if (insOn) out.modulation = { type: ins[d[i.offset]][0], level: u(d[i.offset + 1]) };
    if (!revOn) return out;
    const t = d[x.offset], [, params] = rev[t], v = (k) => fxValue(d, x, k) / params[k][2], level = u(d[x.offset + 1]) * send * v(0);
    if (t <= HALL) out.reverb = { type: ['ROOM', 'STAGE', 'HALL'][t], level, time: v(1) };
    else if (t === CHORUS) out.chorus = { type: 'Chorus', level, rate: v(4), depth: v(3) };
    else out.delay = { type: t === PAN_DELAY ? 'panning-lr' : 'stereo', level, time: v(1), feedback: Math.max(0, (fxValue(d, x, 2) - 49) / 49) };
    return out;
  }
  function effectsInto(d, built, fx, r, sw) {
    const [, i, x] = built.parts;
    let mod = fx?.modulation, chorus = fx?.chorus?.level > 0 ? fx.chorus : null, insOn = 0, revOn = 0;
    if (mod?.level > 0) {
      const kind = effectKind(mod.type), name = String(mod.type ?? '').toUpperCase(), exact = ins.findIndex(([s]) => s === name);
      const t = exact >= 0 ? exact : /OVERD/i.test(name) ? INS.overdrive : INS[kind];
      if (t !== undefined) { setType(d, i, 'ins', t); d[i.offset + 1] = clamp(127 * mod.level, 0, 127); insOn = 1; if (exact >= 0) r.mapped.push(`INS-FX ${name}`); else r.approximated.push(`Effect ${mod.type} → INS-FX ${ins[t][0]} (its settings at their first values)`); } else r.dropped.push(`Effect ${mod.type}`);
    }
    const [rv, dl] = [fx?.reverb?.level > 0 ? fx.reverb : null, fx?.delay?.level > 0 ? fx.delay : null];
    const use = rv && dl ? (dl.level > rv.level ? 'delay' : 'reverb') : dl ? 'delay' : rv ? 'reverb' : null;
    if (chorus && !insOn) { setType(d, i, 'ins', INS.chorus); d[i.offset + 1] = clamp(127 * chorus.level, 0, 127); insOn = 1; r.approximated.push(`Chorus → INS-FX ${ins[INS.chorus][0]}`); chorus = null; }
    const level = (v) => { fxPut(d, x, 0, 127 * clamp(100 * v, 0, 100) / 100); d[x.offset + 1] = 127; revOn = 1; };
    if (use === 'reverb') {
      const t = /ROOM/i.test(rv.type) ? ROOM : /STAGE|PLATE/i.test(rv.type) ? STAGE : HALL;
      setType(d, x, 'rev', t); level(rv.level); if (num(rv.time)) fxPut(d, x, 1, 127 * clamp(100 * rv.time, 0, 100) / 100); r.mapped.push('Reverb');
      if (dl) r.dropped.push('Delay (the reverb is in use)');
    } else if (use === 'delay') {
      const t = /pan|cross|ping/i.test(dl.type) ? PAN_DELAY : DELAY;
      setType(d, x, 'rev', t); level(dl.level); if (num(dl.time)) fxPut(d, x, 1, clamp(500 * dl.time, 0, 500)); if (num(dl.feedback)) fxPut(d, x, 2, 49 + clamp(49 * dl.feedback, 0, 49)); r.mapped.push('Delay');
      if (rv) r.dropped.push('Reverb (the delay is in use)');
    } else if (chorus) { setType(d, x, 'rev', CHORUS); level(chorus.level); r.mapped.push('Chorus'); chorus = null; }
    if (chorus) r.dropped.push('Chorus');
    sw(insOn, revOn);
  }

  // ------------------------------------------------------------ patch
  const [P, , , ...OSC] = patch.parts;
  function waveOf(g, o) {
    const f = g(o, 'Oscillator Form');
    if (f === PWM) return { wave: 'square', pulseWidth: 0.5, pwmDepth: u(g(o, 'PWM Depth')) };
    const n = g(o, `${WAVE_ROW[f]} Wave Number`);
    if (f === PULSE) return { wave: 'square', pulseWidth: 0.05 * (n + 1) };
    if (f === SPECTRUM) return { wave: `rom:${lists.spectrum[n]}` };
    if (f === TRIANGLE) return { wave: n > 2 ? 'sine' : 'triangle' };
    return { wave: FORMS[f] };
  }
  function patchToCommon(d) {
    const { g } = ioP(d), c = (os) => g(P, os), on = OSC.filter((_, i) => [i === 0, i === 1, true][c('Oscillator Select')]), mode = c('Oscillator Mode'), osc = [];
    for (const o of on) {
      const at = { coarse: g(o, 'Oscillator Coarse Tune') - 64 + 12 * (g(o, 'Oscillator Octave Shift') - 64), fine: g(o, 'Oscillator Fine Tune') - 64 };
      osc.push({ ...waveOf(g, o), ...at, ...(mode === 2 && o === OSC[0] ? { sync: true } : {}) });
    }
    if (!mode) for (const o of on) { const sub = g(o, 'Sub Oscillator'); if (sub) osc.push({ wave: 'square', coarse: osc[on.indexOf(o)].coarse - 12 * sub, fine: osc[on.indexOf(o)].fine, level: 0.5 }); }
    const depth = (os) => on.map((o) => s64(typeof os === 'string' ? g(o, os) : c(os(OSC.indexOf(o) + 1)))), most = (l) => l.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);
    const pe = depth('Pitch Env Depth'), lfo = (n) => (c(`LFO${n} Switch`) ? 1 : 0), ft = FILTERS[c('Filter Type')], bend = c('Pitch Bend Range Up');
    const l = (n) => ({ wave: LFOS[c(`LFO${n} Wave Form`)], rate: u(c(`LFO${n} Rate`)), fade: u(c(`LFO${n} Fade Time`)) });
    return {
      model: COMMON_MODEL, kind: 'patch', name: '', osc,
      voice: { mode: c('Mono/Poly') ? (c('Unison Switch') ? 'unison' : 'poly') : c('Legato Switch') ? 'legato' : 'mono', portamento: { on: c('Portamento Switch') > 0, time: u(c('Portamento Time')) }, bendUp: bend, bendDown: bend },
      mix: { balance: on.length > 1 ? s64(c('Oscillator Balance')) : -1, ...(mode === 1 ? { ring: 1 } : {}) },
      pitch: { lfo1: lfo(1) * most(depth((n) => `LFO1 Oscillator${n} Depth`)), lfo2: lfo(2) * most(depth((n) => `LFO2 Oscillator${n} Depth`)), envDepth: most(pe), env: { attack: u(c('Pitch Env Attack Time')), decay: u(c('Pitch Env Decay Time')) }, target: pe.length > 1 && !pe[0] && pe[1] ? 'osc2' : 'osc1+2' },
      filter: {
        type: ft ?? 'lpf', slope: c('Filter Slope') ? 24 : 12, cutoff: ft ? u(c('Filter Cutoff Frequency')) : 1, resonance: ft ? u(c('Filter Resonance')) : 0, keyTrack: (c('Filter Cutoff Keyfollow') - 64) / 10,
        envDepth: s64(c('Filter Env Depth')), lfo1: lfo(1) * s64(c('LFO1 Filter Depth')), lfo2: lfo(2) * s64(c('LFO2 Filter Depth')), env: env(g, P, 'Filter'),
      },
      amp: { level: u(c('Patch Level')), lfo1: lfo(1) * s64(c('LFO1 Amp Depth')), lfo2: lfo(2) * s64(c('LFO2 Amp Depth')), env: env(g, P, 'Amp') },
      lfo: [l(1), l(2)],
      effects: effectsOf(d, patch, c('Patch INS-FX Switch'), c('Patch REV/DELAY Switch'), u(c('Patch REV/DELAY Send Level'))),
      extra: keep('patch', d),
    };
  }
  function setWave(set, part, o, n, r, choices, at) {
    const w = String(o.wave || 'saw'), named = /^rom:(.*)$/.exec(w), narrow = num(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5;
    const place = (d, v) => { const p = (os, x) => writeParam(d, at(part, os), x), f = v >> 5; p('Oscillator Form', f); if (WAVE_ROW[f]) p(`${WAVE_ROW[f]} Wave Number`, v & 31); };
    let v = null;
    if (named) { const i = nearestName(named[1], allWaves.map(([s]) => s)); if (i >= 0) { v = allWaves[i][1]; if (allWaves[i][0] !== named[1]) r.approximated.push(`Wave ${named[1]} → ${allWaves[i][0]}`); } }
    if (v === null && /^(square|pulse)/.test(w) && (o.pwmDepth || narrow < 0.475)) {
      v = o.pwmDepth ? PWM * 32 : PULSE * 32 + clamp(narrow * 20 - 1, 0, 8);
      if (o.pwmDepth) set(part, 'PWM Depth', 127 * Math.abs(o.pwmDepth), 'Pulse width modulation'); else r.mapped.push(`OSC ${n} pulse width`);
    }
    v ??= placeFeatureReported(r, choices, `OSC ${n} wave`, 'osc-wave', w, PLAIN, 'saw', { apply: (d, x, init) => { if (x !== null) place(d, x); else for (const os of ['Oscillator Form', ...WAVE_ROW.filter(Boolean).map((s) => `${s} Wave Number`)]) { const p = at(part, os); writeParam(d, p, readParam(init, p)); } } });
    set(part, 'Oscillator Form', v >> 5); if (WAVE_ROW[v >> 5]) set(part, `${WAVE_ROW[v >> 5]} Wave Number`, v & 31);
  }
  const wide = (o) => ({ 'wide-': -24, 'wide+': 24 }[o?.coarse] ?? (Number(o?.coarse) || 0));
  function patchFromCommon(c, base) {
    const same = kept(c, 'patch', patch.size);
    if (same) return same;
    const r = emptyReport(), choices = [], d = start(patch, base), { set: write, at } = ioP(d, r), set = (os, v, what) => write(P, os, v, what), by = (os, v, what) => { if (num(v)) set(os, 64 + 63 * v, v ? what : undefined); };
    const list = (c?.osc ?? []).filter((o) => o && o.on !== false && o.level !== 0), pair = list.slice(0, 2), v = c?.voice ?? {}, f = c?.filter ?? {}, a = c?.amp ?? {}, p = c?.pitch ?? {};
    if (!pair.length) pair.push({ wave: 'saw' });
    if (c?.mix?.noise && pair.length < 2) pair.push({ wave: 'noise', level: c.mix.noise }); else if (c?.mix?.noise) r.dropped.push('Noise (both oscillators are in use)');
    set('Oscillator Select', pair.length > 1 ? 2 : 0);
    const ring = c?.mix?.ring, sync = pair.some((o) => o.sync);
    set('Oscillator Mode', ring && pair.length > 1 ? 1 : sync && pair.length > 1 ? 2 : 0, ring ? 'Ring modulation' : sync ? 'Oscillator sync' : undefined);
    if (pair.length > 1) { const [x, y] = pair.map((o) => o.level ?? 1); set('Oscillator Balance', 64 + 63 * Math.max(-1, Math.min(1, (c?.mix?.balance ?? 0) + (y - x) / Math.max(x, y))), 'Oscillator balance'); }
    if (c?.mix?.crossMod) r.dropped.push('Cross modulation');
    const target = p.target ?? 'osc1+2';
    pair.forEach((o, i) => {
      const part = OSC[i], t = wide(o) + 12 * (v.octave ?? 0), oct = Math.abs(t) > 24 ? Math.sign(t) : 0, here = target === 'osc1+2' || target === `osc${i + 1}`;
      setWave(write, part, o, i + 1, r, choices, at);
      write(part, 'Oscillator Octave Shift', 64 + oct); write(part, 'Oscillator Coarse Tune', 64 + clamp(t - 12 * oct, -24, 24), 'Oscillator tuning'); if (Math.abs(t) > 36) r.approximated.push(`OSC ${i + 1} pitch to three octaves`);
      write(part, 'Oscillator Fine Tune', 64 + clamp(o.fine ?? 0, -50, 50)); write(part, 'Sub Oscillator', 0);
      write(part, 'Pitch Env Depth', 64 + 63 * (here ? p.envDepth ?? 0 : 0), p.envDepth && 'Pitch envelope');
      for (const n of [1, 2]) if (num(p[`lfo${n}`])) set(`LFO${n} Oscillator${i + 1} Depth`, 64 + (here ? 63 * p[`lfo${n}`] : 0), p[`lfo${n}`] && `LFO ${n} to the pitch`);
    });
    for (const o of list.slice(2)) {
      const i = pair.findIndex((x) => /^square/.test(o.wave) && [12, 24].includes(wide(x) - wide(o)));
      if (i < 0 || ring || sync) r.dropped.push('An oscillator beyond the two'); else write(OSC[i], 'Sub Oscillator', (wide(pair[i]) - wide(o)) / 12, 'Sub oscillator');
    }
    if (p.env) { set('Pitch Env Attack Time', 127 * (p.env.attack ?? 0)); set('Pitch Env Decay Time', 127 * (p.env.decay ?? 0)); }
    if (f.type || num(f.cutoff)) set('Filter Type', placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type || 'lpf', features(FILTERS, FILTER_NAMES), 'lpf', { apply: (x, y, init) => { const q = at(P, 'Filter Type'); writeParam(x, q, y ?? readParam(init, q)); } }));
    if (num(f.slope)) { set('Filter Slope', f.slope > 17 ? 1 : 0, 'Filter slope'); if (![12, 24].includes(f.slope)) r.approximated.push(`Filter slope ${f.slope} dB`); }
    if (num(f.cutoff)) set('Filter Cutoff Frequency', 127 * f.cutoff, 'Cutoff');
    if (num(f.resonance)) set('Filter Resonance', 127 * f.resonance, 'Resonance');
    if (num(f.keyTrack)) set('Filter Cutoff Keyfollow', 64 + clamp(10 * f.keyTrack, -20, 20), 'Cutoff key follow');
    by('Filter Env Depth', f.envDepth, 'Filter envelope depth'); if (f.env) envInto(write, P, 'Filter', f.env, 'Filter envelope'); if (a.env) envInto(write, P, 'Amp', a.env, 'Amp envelope');
    if (num(a.level)) set('Patch Level', 127 * a.level, 'Patch level');
    if (f.lowCut) r.dropped.push('The high-pass filter');
    for (const n of [1, 2]) {
      const l = c?.lfo?.[n - 1];
      by(`LFO${n} Filter Depth`, f[`lfo${n}`], `LFO ${n} to the filter`); by(`LFO${n} Amp Depth`, a[`lfo${n}`], `LFO ${n} to the volume`);
      if (!l) continue;
      set(`LFO${n} Switch`, 1); set(`LFO${n} B.P.M. Sync`, 0); if (num(l.rate)) set(`LFO${n} Rate`, 127 * l.rate, `LFO ${n} rate`); if (num(l.fade)) set(`LFO${n} Fade Time`, 127 * l.fade);
      if (l.wave) set(`LFO${n} Wave Form`, placeFeatureReported(r, choices, `LFO ${n} wave`, 'lfo-wave', l.wave, features(LFOS, LFO_NAMES), 'triangle', { apply: (x, y, init) => { const q = at(P, `LFO${n} Wave Form`); writeParam(x, q, y ?? readParam(init, q)); } }));
    }
    if (v.mode) { set('Mono/Poly', /poly|unison/.test(v.mode) ? 1 : 0, 'Voice mode'); set('Unison Switch', v.mode === 'unison' ? 1 : 0); set('Legato Switch', v.mode === 'legato' ? 1 : 0); }
    if (v.portamento) { set('Portamento Switch', v.portamento.on ? 2 : 0, 'Portamento'); if (num(v.portamento.time)) set('Portamento Time', 127 * v.portamento.time); }
    if (num(v.bendUp)) { set('Pitch Bend Range Up', clamp(v.bendUp, 0, 24), 'Bend range'); if (num(v.bendDown) && v.bendDown !== v.bendUp) r.approximated.push('One bend range for up and down'); }
    effectsInto(d, patch, c?.effects, r, (x, y) => { set('Patch INS-FX Switch', x); set('Patch REV/DELAY Switch', y); if (y) set('Patch REV/DELAY Send Level', 127); });
    if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass and treble)');
    if (Object.values(c?.velocity?.on === false ? {} : c?.velocity?.depths ?? {}).some(Boolean)) r.dropped.push('Velocity depths');
    if (Object.values(c?.controller?.depths ?? {}).some(Boolean)) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ performance
  const [F] = performance.parts, bankOf = (d, part) => d[part.offset + 4] * 128 + d[part.offset + 5], isKit = (b) => b >> 7 === 86;
  function perfToCommon(d) {
    const { g } = ioF(d);
    const parts = PART.map((p) => ({
      on: !!g(p, 'Receive Switch') && !g(p, 'Mute Switch'), channel: g(p, 'Receive Channel'), program: { bank: bankOf(d, p), number: d[p.offset + 6] }, level: u(g(p, 'Part Level (CC# 7)')), pan: s64(g(p, 'Part Pan (CC# 10)')),
      transpose: g(p, 'Part Coarse Tune (RPN# 2)') - 64, fine: g(p, 'Part Fine Tune (RPN# 1)') - 64, rhythm: isKit(bankOf(d, p)),
    }));
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: g(F, 'Performance Tempo') / 10, parts, extra: keep('performance', d) };
  }
  function perfFromCommon(c, base) {
    const same = kept(c, 'performance', performance.size);
    if (same) return same;
    const r = emptyReport(), d = start(performance, base), { set } = ioF(d, r), all = (c?.parts ?? []).filter(Boolean), layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c?.keyMode);
    // the rhythm part goes to part 4, the only one that plays rhythm sets
    const drums4 = all.find((p) => p.rhythm), rest = all.filter((p) => p !== drums4), slots = [...rest.slice(0, drums4 ? 3 : 4)];
    if (drums4) slots[3] = drums4;
    if (rest.length > (drums4 ? 3 : 4)) r.dropped.push(`${rest.length - (drums4 ? 3 : 4)} part(s) beyond the four`);
    if (layered && new Set(all.map((p) => p.channel)).size > 1) r.approximated.push('The parts are on one channel, so that they play together');
    PART.forEach((part, i) => {
      const p = slots[i], k = `Part ${i + 1}`;
      if (!p) { set(part, 'Receive Switch', 0); return; }
      set(part, 'Receive Switch', p.on === false ? 0 : 1, `${k} receive switch`); set(part, 'Mute Switch', 0);
      const channel = layered ? all[0].channel : p.channel;
      if (num(channel)) set(part, 'Receive Channel', channel & 15, `${k} channel`);
      if (!!p.rhythm !== isKit(bankOf(d, part)) && (p.rhythm ? i === 3 : true)) d.set(p.rhythm ? [RHYTHM_BANK >> 7, 64, 0] : [87, 64, 0], part.offset + 4);
      if (p.rhythm && i !== 3) r.dropped.push(`${k}: only part 4 plays rhythm sets`);
      if (num(p.level)) set(part, 'Part Level (CC# 7)', 127 * p.level, `${k} level`);
      if (num(p.pan)) set(part, 'Part Pan (CC# 10)', 64 + 63 * p.pan);
      if (num(p.transpose)) { set(part, 'Part Coarse Tune (RPN# 2)', 64 + clamp(p.transpose, -48, 48), `${k} transpose`); if (Math.abs(p.transpose) > 48) r.approximated.push(`${k} transpose to four octaves`); }
      if (num(p.fine)) set(part, 'Part Fine Tune (RPN# 1)', 64 + clamp(p.fine, -50, 50));
      if ((num(p.low) && p.low > 0) || (num(p.high) && p.high < 127)) r.dropped.push(`${k} key range`);
      if ((num(p.velLow) && p.velLow > 1) || (num(p.velHigh) && p.velHigh < 127)) r.dropped.push(`${k} velocity range`);
    });
    if (num(c?.tempo)) set(F, 'Performance Tempo', 10 * clamp(c.tempo, 20, 250), 'Tempo');
    if (all.length) r.approximated.push('Choose the patches of the parts: another unit\'s program numbers do not apply here');
    if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
    if (Object.values(c?.effects ?? {}).some((x) => x?.level > 0)) r.dropped.push('Effects (they belong to the patch of a part)');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ rhythm set
  const TONE = new Map(KEYS.map((k, i) => [k, rhythm.parts[3 + i]]));
  function rhythmToCommon(d) {
    const { g } = ioR(d), notes = [];
    for (const [note, t] of TONE) {
      const w = g(t, 'Wave Number'), ft = FILTERS[g(t, 'Filter Type')];
      if (!w) continue;
      notes.push({
        note, wave: `rom:${drums[w - 1]}`, coarse: g(t, 'Wave Coarse Tune') - 64, fine: g(t, 'Wave Fine Tune') - 64, level: u(g(t, 'Wave Level')), pan: s64(g(t, 'Wave Pan')), muteGroup: g(t, 'Mute Group'),
        filter: { type: ft ?? 'lpf', cutoff: ft ? u(g(t, 'Filter Cutoff Frequency')) : 1, resonance: ft ? u(g(t, 'Filter Resonance')) : 0 }, env: env(g, t, 'Amp'),
      });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: keep('rhythm', d) };
  }
  function drumFor(n, r) {
    const name = /^rom:(.*)$/.exec(n.wave ?? '')?.[1] ?? n.name ?? '', exact = drums.indexOf(name);
    if (exact >= 0) return exact + 1;
    const near = DRUM.find(([re]) => re.test(name)) ?? DRUM.find(([, notes]) => notes.includes(n.note)), i = near ? drums.indexOf(near[2]) : nearestName(name, drums);
    if (i < 0) { r.dropped.push(`Key ${n.note}: ${name || 'its sound'}`); return 0; }
    r.approximated.push(`${name || `Key ${n.note}`} → ${drums[i]}`);
    return i + 1;
  }
  function rhythmFromCommon(c, base) {
    const same = kept(c, 'rhythm', rhythm.size);
    if (same) return same;
    const r = emptyReport(), quiet = emptyReport(), d = start(rhythm, base), { set } = ioR(d, r);
    let count = 0;
    for (const t of TONE.values()) set(t, 'Wave Number', 0);
    for (const n of (c?.notes ?? []).filter((x) => num(x?.note))) {
      const t = TONE.get(n.note);
      if (!t) { r.dropped.push(`Key ${n.note} (the rhythm set has keys 21-108)`); continue; }
      const w = drumFor(n, r);
      set(t, 'Wave Number', w);
      if (!w) continue;
      set(t, 'Wave Coarse Tune', 64 + clamp(n.coarse ?? 0, -24, 24)); set(t, 'Wave Fine Tune', 64 + clamp(n.fine ?? 0, -50, 50)); set(t, 'Wave Level', 127 * (n.level ?? 1)); set(t, 'Wave Pan', 64 + 63 * (num(n.pan) ? n.pan : 0)); set(t, 'Mute Group', n.muteGroup ?? 0);
      if (n.filter) {
        set(t, 'Filter Type', placeFeatureReported(quiet, [], 'Filter type', 'filter-type', n.filter.type || 'lpf', features(FILTERS, FILTER_NAMES), 'lpf', {}));
        if (num(n.filter.cutoff)) set(t, 'Filter Cutoff Frequency', 127 * n.filter.cutoff); if (num(n.filter.resonance)) set(t, 'Filter Resonance', 127 * n.filter.resonance);
      }
      if (n.env) envInto(set, t, 'Amp', n.env); else if (num(n.decay)) set(t, 'Amp Env Decay Time', 127 * n.decay);
      count++;
    }
    r.mapped.push(`${count} drum key(s): wave, tuning, level, pan`);
    return { data: d, report: tidy(r) };
  }
  return { patchToCommon, patchFromCommon, perfToCommon, perfFromCommon, rhythmToCommon, rhythmFromCommon };
}
