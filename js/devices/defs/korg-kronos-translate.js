// Korg KRONOS <-> the shared synth model (core/mainlib/common.js). HD-1: one or two oscillators of samples, OSC1's filter A, amplifier and LFOs
// as the voice's. EXi: an AL-1 is read and written in full (two oscillators, filter A, its EG1 and amplifier EG, LFO1 and 2); of the other
// instruments the name and the effects are read. Combinations: 16 timbres. Everything is also kept in `extra`, for an exact way back.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { BLOCKS, EFFECT_LIST, SIZE, NAME, TIMBRES, ENGINES, engineOf, loadEngine, loadEffect, modeOf, programLabel, sampleNames, uuidBytes } from './korg-kronos-params.js';

const FAMILY = 'korg-kronos', num = (v) => typeof v === 'number' && !Number.isNaN(v), signedOf = (v, a) => (num(v) ? v * a : undefined);
const LFO_OF = ['triangle', 'saw', 'square', 'sine', 'sine', 'triangle', 'saw-down', 'saw', 'triangle', 'triangle', 'saw', 'saw', 'sample-hold', 'sample-hold', 'sample-hold', 'random', 'random', 'random'];
const LFO_TO = { triangle: 0, saw: 1, 'saw-down': 6, square: 2, sine: 3, 'sample-hold': 12, 'sample-glide': 15, random: 15, trapezoid: 0, chaos: 15 };
const FX_FOR = { chorus: 40, flanger: 48, phaser: 51, tremolo: 61, rotary: 74, distortion: 27, eq: 11, delay: 79, reverb: 101, other: 40 };
const FILTERS = ['lpf', 'hpf', 'bpf', 'notch', 'lpf'], AL1_WAVES = ['saw', 'pulse', 'saw', 'double-saw', 'supersaw', 'supersaw', 'triangle', 'square'], AL1_TO = { saw: 0, ramp: 0, 'saw-down': 0, pulse: 1, square: 1, 'double-saw': 3, supersaw: 4, triangle: 6, sine: 6 };
const fxName = (i) => EFFECT_LIST[i][1].slice(4);

export function kronosTranslator(params, init) {
  const whole = (c, kind) => (c?.extra?.family === FAMILY && c.extra[kind] ? fromBase64(c.extra[kind]) : null), kept = (kind, d) => ({ family: FAMILY, model: FAMILY, [kind]: toBase64(d), match: hashBytes(d.subarray(NAME)) });
  const exact = (src, word) => ({ data: Uint8Array.from(src), report: { ...emptyReport(), mapped: [`the whole ${word} (another KRONOS)`] } });
  const finder = (l) => { const m = new Map(); for (const p of l) if (!p.fx && !m.has(`${p.group}|${p.label}`)) m.set(`${p.group}|${p.label}`, p); return (k) => { const p = m.get(k); if (!p) throw new Error(`KRONOS: no parameter ${k}`); return p; }; };
  const F = { program: finder(params.program), exi: finder(params.exi.filter((p) => !/^EXi2 /.test(p.section))), combi: finder(params.combi.filter((p) => p.part === undefined)) };
  const Part = new Map(params.combi.filter((p) => p.part !== undefined).map((p) => [`${p.part}|${p.label}`, p]));
  const io = (find, d, r) => ({ g: (a, b) => readParam(d, find(`${a}|${b}`)), set: (a, b, v, what) => { if (!num(v)) return; const p = find(`${a}|${b}`); writeParam(d, { ...p, dynamic: null, options: null }, clamp(v, p.min, p.max)); if (what && r) r.mapped.push(what); } });
  // --- effects
  function effectsOf(kind, d) {
    const { g } = io(F[kind], d), out = {};
    for (const b of BLOCKS) {
      if (/^T/.test(b.key) || !d[b.type] || !g(b.key, 'On')) continue;
      const type = fxName(d[b.type]), k = effectKind(type), level = b.chain ? 1 : g('Master effects', `Return ${b.key.at(-1)}`) / 127, at = k === 'reverb' || k === 'delay' ? k : out.modulation ? 'chorus' : 'modulation';
      if (!out[at]) out[at] = { type, level };
    }
    return out;
  }
  function effectsInto(kind, d, fx, r) {
    const { set } = io(F[kind], d, r), names = EFFECT_LIST.map((x) => x[1].slice(4)), sends = [0, 0], on = (e) => (e?.level > 0 ? e : null), mod = on(fx?.modulation) ?? on(fx?.chorus), dl = on(fx?.delay), rv = on(fx?.reverb);
    const put = (key, e, want) => { const b = BLOCKS.find((x) => x.key === key); let i = names.indexOf(e.type); if (i <= 0) { i = FX_FOR[want] ?? FX_FOR.other; r.approximated.push(`${e.type || want} → ${names[i]} (plain settings)`); } loadEffect(d, b, i); set(key, 'On', 1, `Effect ${key}`); };
    if (mod) put('IFX1', mod, effectKind(mod.type || ''));
    if (dl) { put('MFX1', dl, 'delay'); set('Master effects', 'Return 1', 127); sends[0] = dl.level; }
    if (rv) { put('MFX2', rv, 'reverb'); set('Master effects', 'Return 2', 127); sends[1] = rv.level; }
    if (mod) { set('IFX1', 'Send1', sends[0] * 127); set('IFX1', 'Send2', sends[1] * 127); }
    return { insert: !!mod, sends };
  }
  // --- voices
  const eg = (g, card) => ({ attack: g(card, 'Attack Time') / 99, decay: Math.min(99, g(card, 'Decay Time') + g(card, 'Slope Time')) / 99, sustain: Math.max(0, g(card, 'Sustain Level')) / 99, release: g(card, 'Release Time') / 99 });
  const egInto = (set, card, e, r, what) => { if (!e) return; const s = (e.sustain ?? 1) * 99; for (const [l, v] of [['Start Level', 0], ['Attack Time', (e.attack ?? 0) * 99], ['Attack Level', 99], ['Decay Time', (e.decay ?? 0) * 99], ['Break Level', s], ['Slope Time', 0], ['Sustain Level', s], ['Release Time', (e.release ?? 0) * 99]]) set(card, l, v); r.mapped.push(what); };
  const voiceOf = (g) => ({ mode: g('Voice', 'Assign Mode') ? (g('Voice', 'Legato') ? 'legato' : 'mono') : g('Unison', 'Unison') ? 'unison' : 'poly' });
  const voiceInto = (set, v, r) => { if (!v?.mode) return; set('Voice', 'Assign Mode', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Voice mode'); set('Voice', 'Legato', v.mode === 'legato' ? 1 : 0); set('Unison', 'Unison', v.mode === 'unison' ? 1 : 0); if (v.mode === 'unison') r.mapped.push('Unison'); };
  const lfoOf = (g, card) => ({ wave: LFO_OF[g(card, 'Waveform')] ?? 'triangle', rate: g(card, 'Frequency') / 99, fade: g(card, 'Fade In') / 99 });
  const lfoInto = (set, card, l, r, n) => { if (!l) return; if (l.wave) { set(card, 'Waveform', LFO_TO[l.wave] ?? 0, `LFO${n}`); if (LFO_TO[l.wave] === undefined) r.approximated.push(`LFO${n} ${l.wave} → Triangle`); } set(card, 'Frequency', signedOf(l.rate, 99)); set(card, 'Fade In', signedOf(l.fade, 99)); };
  const tuneInto = (set, card, o, lo, hi, r, k) => { if (num(o.coarse)) { const oct = clamp(Math.floor((o.coarse + 6) / 12), lo, hi), t = clamp(o.coarse - 12 * oct, -12, 12); set(card, 'Octave', oct); set(card, 'Transpose', t, `OSC${k} tuning`); if (oct * 12 + t !== o.coarse) r.approximated.push(`OSC${k} pitch ${o.coarse} → ${oct * 12 + t}`); } if (num(o.fine)) set(card, 'Tune', o.fine); };
  const bankHex = (i) => uuidBytes(i).map((b) => b.toString(16).padStart(2, '0')).join('');

  function programToCommon(d) {
    const { g } = io(F.program, d), mode = modeOf(d), drums = mode === 2 || mode === 5, extra = kept('program', d);
    const osc = (mode === 1 || mode === 5 ? [1, 2] : [1]).map((o) => {
      const zones = drums ? [1] : [1, 2, 3, 4, 5, 6, 7, 8].filter((z) => g(`OSC${o} zone ${z}`, 'Type')), wave = (z) => { const n = g(`OSC${o} zone ${z}`, 'Multisample'), bank = bankHex(g(`OSC${o} zone ${z}`, 'Bank')), name = !drums && g(`OSC${o} zone ${z}`, 'Type') === 1 ? sampleNames(bank)?.get(n) : null; return name ? `rom:${name}` : `${FAMILY}-${drums ? 'kit' : g(`OSC${o} zone ${z}`, 'Type') === 2 ? 'waveseq' : `ms-${bank.slice(-2)}`}:${n}`; };
      return { on: zones.length > 0, wave: zones.length ? wave(zones[0]) : 'saw', coarse: 12 * g(`OSC${o} Pitch`, 'Octave') + g(`OSC${o} Pitch`, 'Transpose'), fine: g(`OSC${o} Pitch`, 'Tune'), level: g(`OSC${o} Amplifier`, 'Level') / 127, ...(zones.length > 1 ? { velocityLayer: wave(zones[1]) } : {}) };
    });
    const A = 'OSC1 Filter A', X = 'OSC1 Pitch';
    return {
      model: COMMON_MODEL, kind: 'patch', voice: { ...voiceOf(g), portamento: { on: !!g(X, 'Portamento Switch'), time: g(X, 'Portamento Time') / 127 }, bendUp: g(X, 'Pitch Bend JS(+X)'), bendDown: Math.abs(g(X, 'Pitch Bend JS(-X)')) }, osc, mix: { balance: osc.length > 1 ? (osc[1].level - osc[0].level) / Math.max(osc[0].level, osc[1].level, 0.01) : -1 },
      pitch: { lfo1: g(X, 'LFO1 Intensity') / 115, lfo2: g(X, 'LFO2 Intensity') / 115, envDepth: g(X, 'Pitch EG Intensity') / 115, env: { attack: g('Pitch EG', 'Attack Time') / 99, decay: g('Pitch EG', 'Decay Time') / 99 }, target: 'osc1+2' },
      filter: { type: FILTERS[g(A, 'Filter Type')], slope: g('OSC1 Filter', 'Routing') === 3 ? 24 : 12, cutoff: g(A, 'Bypass') ? 1 : g(A, 'Cutoff') / 99, resonance: g(A, 'Resonance') / 99, keyTrack: g(A, 'Keyboard Track') / 99, envDepth: g(A, 'EG Intensity') / 99, lfo1: g(A, 'LFO1 Intensity') / 99, lfo2: g(A, 'LFO2 Intensity') / 99, env: eg(g, 'OSC1 Filter EG') },
      amp: { level: g('OSC1 Amplifier', 'Level') / 127, lfo1: g('OSC1 Amplifier', 'LFO1 Intensity') / 99, lfo2: g('OSC1 Amplifier', 'LFO2 Intensity') / 99, pan: g('OSC1 Output', 'Panpot') === 0 ? 'auto' : 'off', env: eg(g, 'OSC1 Amplifier EG') }, lfo: [lfoOf(g, 'OSC1 LFO1'), lfoOf(g, 'OSC1 LFO2')], effects: effectsOf('program', d), extra,
    };
  }
  function programFromCommon(c, base) {
    const mine = whole(c, 'program'); if (mine) return exact(mine, 'program');
    const d = Uint8Array.from(base?.length === SIZE.program ? base : init.program()), r = emptyReport(), { set } = io(F.program, d, r);
    const osc = (c.osc || []).filter((o) => o && o.on !== false); if (!osc.length) osc.push({ wave: 'saw' });
    const two = osc.length > 1, bal = two ? c.mix?.balance ?? 0 : 0, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, v = c.voice || {};
    if (osc.length > 2) r.dropped.push(`${osc.length - 2} oscillator(s) beyond two`);
    set('Voice', 'Oscillator Mode', two ? 1 : 0, two ? 'Double mode' : 'Single mode');
    osc.slice(0, 2).forEach((o, i) => {
      const k = i + 1, O = `OSC${k}`, z = `${O} zone 1`, rom = /^rom:(.*)$/.exec(String(o.wave ?? ''))?.[1], own = sampleNames(bankHex(0)), names = own ? [...own] : [];
      set(z, 'Type', 1); set(z, 'Level', 127);
      const want = rom ?? String(o.wave ?? 'saw'), hit = names.length ? names[nearestName(want, names.map((x) => x[1]))] : null;
      if (hit) { set(z, 'Bank', 0); set(z, 'Multisample', hit[0], `${O} multisample`); if (hit[1] !== want) r.approximated.push(`${O}: ${want} → ${hit[1]}`); } else r.approximated.push(`${O}: ${want}: choose the multisample (its names were not read from the unit)`);
      set(`${O} Amplifier`, 'Level', 127 * (o.level ?? 1) * (i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)), `${O} level`); tuneInto(set, `${O} Pitch`, o, -2, 1, r, k); if (o.sync) r.dropped.push('Oscillator sync');
      const A = `${O} Filter A`; if (f.type) set(A, 'Filter Type', { lpf: 0, hpf: 1, bpf: 2, notch: 3, brf: 3 }[f.type] ?? 0); if (f.slope) set(`${O} Filter`, 'Routing', f.slope === 12 ? 0 : 3); set(A, 'Bypass', 0);
      for (const [card, l, x, s, what] of [[A, 'Cutoff', f.cutoff, 99, 'Cutoff'], [A, 'Resonance', f.resonance, 99, 'Resonance'], [A, 'Keyboard Track', f.keyTrack, 99], [A, 'EG Intensity', f.envDepth, 99, 'Filter EG intensity'], [A, 'LFO1 Intensity', f.lfo1, 99], [A, 'LFO2 Intensity', f.lfo2, 99], [`${O} Amplifier`, 'LFO1 Intensity', a.lfo1, 99], [`${O} Amplifier`, 'LFO2 Intensity', a.lfo2, 99], [`${O} Pitch`, 'LFO1 Intensity', p.lfo1, 115, 'Pitch LFO'], [`${O} Pitch`, 'LFO2 Intensity', p.lfo2, 115], [`${O} Pitch`, 'Pitch EG Intensity', p.envDepth, 115], [`${O} Pitch`, 'Pitch Bend JS(+X)', v.bendUp, 1, 'Bend range'], [`${O} Pitch`, 'Pitch Bend JS(-X)', num(v.bendDown) ? -Math.abs(v.bendDown) : undefined, 1]]) if (num(x)) set(card, l, x * s, what);
      egInto(set, `${O} Filter EG`, f.env, r, 'Filter EG'); egInto(set, `${O} Amplifier EG`, a.env, r, 'Amplifier EG'); if (a.pan === 'auto') set(`${O} Output`, 'Panpot', 0, 'Random pan');
      if (v.portamento) { set(`${O} Pitch`, 'Portamento Switch', v.portamento.on ? 1 : 0, 'Portamento'); set(`${O} Pitch`, 'Portamento Time', (v.portamento.time ?? 0) * 127); }
      (c.lfo || []).slice(0, 2).forEach((l, n) => lfoInto(set, `${O} LFO${n + 1}`, l, r, n + 1));
    });
    voiceInto(set, v, r); if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    const fx = effectsInto('program', d, c.effects, r); set('Bus', 'Bus Select', fx.insert ? 1 : 0); for (const k of two ? [1, 2] : [1]) for (const n of [1, 2]) set(`OSC${k} Output`, `Send${n}`, fx.insert ? 0 : fx.sends[n - 1] * 127);
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths'); if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r) };
  }
  function exiToCommon(d) {
    const extra = kept('exi', d), effects = effectsOf('exi', d), { g } = io(F.exi, d), names = [0, 1].map((k) => ENGINES[engineOf(d, k)]).filter((n) => n && n !== 'Off');
    if (engineOf(d, 0) !== 2) return { model: COMMON_MODEL, kind: 'patch', voice: voiceOf(g), osc: names.map((n) => ({ on: true, wave: `${FAMILY}-engine:${n}`, coarse: 0, fine: 0, level: 1 })), effects, extra };
    const X = (c) => `AL-1: ${c}`, A = X('Filter A'), C = X('Common Pitch');
    const osc = [1, 2].map((o) => ({ on: g(X(`OSC${o}`), 'Level') > 0, wave: AL1_WAVES[g(X(`OSC${o}`), 'Waveform')] ?? 'saw', coarse: 12 * g(X(`OSC${o} Pitch`), 'Octave') + g(X(`OSC${o} Pitch`), 'Transpose'), fine: g(X(`OSC${o} Pitch`), 'Tune'), level: g(X(`OSC${o}`), 'Level') / 99, ...(o === 2 && g(X('OSC2'), 'Sync') ? { sync: true } : {}) }));
    return {
      model: COMMON_MODEL, kind: 'patch', voice: { ...voiceOf(g), portamento: { on: !!g(C, 'Portamento Switch'), time: 0 }, bendUp: g(C, 'Pitch Bend JS(+X)'), bendDown: Math.abs(g(C, 'Pitch Bend JS(-X)')) }, osc, mix: { balance: (osc[1].level - osc[0].level) / Math.max(osc[0].level, osc[1].level, 0.01) },
      pitch: { lfo1: g(C, 'LFO Intensity') / 151, envDepth: g(X('OSC1 Pitch'), 'EG Intensity') / 151, env: { attack: g(X('EG2 (Pitch)'), 'Attack Time') / 99, decay: g(X('EG2 (Pitch)'), 'Decay Time') / 99 }, target: 'osc1+2' },
      filter: { type: FILTERS[g(A, 'Filter Type')] ?? 'lpf', slope: g(X('Filter'), 'Routing') === 3 ? 24 : 12, cutoff: g(A, 'Bypass') ? 1 : g(A, 'Cutoff') / 99, resonance: g(A, 'Resonance') / 99, envDepth: g(A, 'EG Intensity') / 99, lfo1: g(A, 'LFO Intensity') / 99, env: eg(g, X('EG1 (Filter)')) },
      amp: { level: g(X('Amplifier'), 'Level') / 127, env: eg(g, X('Amplifier EG')) }, lfo: [lfoOf(g, X('LFO1')), lfoOf(g, X('LFO2'))], effects, extra,
    };
  }
  function exiFromCommon(c, base) {
    const mine = whole(c, 'exi'); if (mine) return exact(mine, 'program');
    const d = Uint8Array.from(base?.length === SIZE.exi ? base : init.exi()), r = emptyReport(), { set } = io(F.exi, d, r), X = (x) => `AL-1: ${x}`, A = X('Filter A'), C = X('Common Pitch');
    if (engineOf(d, 0) !== 2) loadEngine(d, 0, 2); if (engineOf(d, 1) !== 0) loadEngine(d, 1, 0);
    const osc = (c.osc || []).filter((o) => o && o.on !== false); if (!osc.length) osc.push({ wave: 'saw' }); const bal = osc.length > 1 ? c.mix?.balance ?? 0 : 0, f = c.filter || {}, a = c.amp || {}, p = c.pitch || {}, v = c.voice || {};
    if (osc.length > 2) r.dropped.push(`${osc.length - 2} oscillator(s) beyond two`);
    [0, 1].forEach((i) => {
      const o = osc[i], k = i + 1, O = X(`OSC${k}`); if (!o) { set(O, 'Level', 0); return; }
      let w = AL1_TO[o.wave]; if (w === undefined || (i && w === 6)) { r.approximated.push(`OSC${k}: ${String(o.wave ?? 'its wave').replace(/^rom:/, '')} → ${w === 6 ? 'Pulse' : 'Saw'}`); w = w === 6 ? 1 : 0; }
      set(O, 'Waveform', w, `OSC${k} waveform`); if (o.wave === 'square') set(O, 'Pulse Width', 50); set(O, 'Level', 99 * (o.level ?? 1) * (i ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal)), `OSC${k} level`); tuneInto(set, X(`OSC${k} Pitch`), o, -2, 2, r, k); if (i) set(O, 'Sync', o.sync ? 1 : 0);
    });
    if (f.type) set(A, 'Filter Type', { lpf: 0, hpf: 1, bpf: 2, notch: 3, brf: 3 }[f.type] ?? 0); if (f.slope) set(X('Filter'), 'Routing', f.slope === 12 ? 0 : 3); set(A, 'Bypass', 0); set(A, 'Output', 99); set(A, 'Trim', 99); set(A, 'Panpot', 64);
    for (const [card, l, x, s, what] of [[A, 'Cutoff', f.cutoff, 99, 'Cutoff'], [A, 'Resonance', f.resonance, 99, 'Resonance'], [A, 'EG Intensity', f.envDepth, 99, 'Filter EG intensity'], [A, 'LFO Intensity', f.lfo1, 99], [X('Amplifier'), 'Level', a.level ?? 1, 127, 'Amplifier level'], [C, 'LFO Intensity', p.lfo1, 151, 'Pitch LFO'], [C, 'Pitch Bend JS(+X)', v.bendUp, 1, 'Bend range'], [C, 'Pitch Bend JS(-X)', num(v.bendDown) ? -Math.abs(v.bendDown) : undefined, 1]]) if (num(x)) set(card, l, x * s, what);
    egInto(set, X('EG1 (Filter)'), f.env, r, 'Filter EG'); egInto(set, X('Amplifier EG'), a.env, r, 'Amplifier EG'); (c.lfo || []).slice(0, 2).forEach((l, n) => lfoInto(set, X(`LFO${n + 1}`), l, r, n + 1));
    if (v.portamento) set(C, 'Portamento Switch', v.portamento.on ? 1 : 0, 'Portamento'); voiceInto(set, v, r); if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    const fx = effectsInto('exi', d, c.effects, r); set('Bus', 'Bus Select', fx.insert ? 1 : 0); for (const n of [1, 2]) set('EXi1 Output', `Send${n}`, fx.insert ? 0 : fx.sends[n - 1] * 127);
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths'); if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r) };
  }
  function combiToCommon(d) {
    const parts = Array.from({ length: TIMBRES }, (_, t) => {
      const g = (l) => readParam(d, Part.get(`${t}|${l}`)), ch = g('MIDI Channel'), pan = g('Pan'), v = g('Program'), s = g('Status');
      return { on: (s === 1 || s === 2) && !g('Mute'), global: ch === 16, channel: ch === 16 ? 0 : ch, bank: programLabel(v).replace(/\d+$/, ''), program: v & 127, level: g('Volume') / 127, pan: pan === 0 ? 0 : (pan - 64) / 63, transpose: g('Transpose'), fine: g('Detune'), low: g('Key Window Bottom'), high: g('Key Window Top'), velLow: g('Vel.Window Low'), velHigh: g('Vel.Window High') };
    });
    const on = parts.filter((p) => p.on), one = on.every((p) => p.channel === on[0].channel && p.global === on[0].global), keyMode = !one ? 'multi' : on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    return { model: COMMON_MODEL, kind: 'combination', keyMode, tempo: readParam(d, F.combi('KARMA|Tempo')) / 100, parts: parts.map(({ global: _g, ...p }) => p), effects: effectsOf('combi', d), extra: kept('combi', d) };
  }
  function combiFromCommon(c, base) {
    const mine = whole(c, 'combi'); if (mine) return exact(mine, 'combination');
    const d = Uint8Array.from(base?.length === SIZE.combi ? base : init.combi()), r = emptyReport(), set = (t, l, v) => { if (!num(v)) return; const p = Part.get(`${t}|${l}`); writeParam(d, { ...p, dynamic: null, options: null }, clamp(v, p.min, p.max)); };
    const parts = (c.parts || []).filter((p) => p && p.on !== false), layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode), fx = effectsInto('combi', d, c.effects, r);
    if (parts.length > TIMBRES) r.dropped.push(`${parts.length - TIMBRES} part(s) beyond ${TIMBRES}`);
    for (let t = 0; t < TIMBRES; t++) {
      const p = parts[t]; set(t, 'Status', p ? 1 : 0); if (!p) continue;
      for (const [l, v] of [['Key Window Bottom', p.low ?? 0], ['Key Window Top', p.high ?? 127], ['Vel.Window Low', Math.max(1, p.velLow ?? 1)], ['Vel.Window High', Math.max(1, p.velHigh ?? 127)], ['MIDI Channel', layered ? 16 : num(p.channel) ? p.channel & 15 : t], ['Mute', 0], ['Volume', signedOf(p.level, 127)], ['Pan', num(p.pan) ? clamp(64 + p.pan * 63, 1, 127) : undefined], ['Transpose', p.transpose], ['Detune', p.fine], ['Bus Select', fx.insert ? 1 : 0], ['Send1', fx.insert ? 0 : fx.sends[0] * 127], ['Send2', fx.insert ? 0 : fx.sends[1] * 127]]) set(t, l, v);
    }
    if (c.keyMode === 'split' && num(c.splitPoint) && parts.length > 1) { set(0, 'Key Window Bottom', c.splitPoint); set(1, 'Key Window Top', c.splitPoint - 1); r.mapped.push('Split point'); }
    if (parts.length) { r.mapped.push('Parts: channel, level, pan, transpose, tuning, key and velocity zones'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not fit)'); }
    if (num(c.tempo)) io(F.combi, d).set('KARMA', 'Tempo', clamp(c.tempo, 40, 300) * 100);
    return { data: d, report: tidy(r) };
  }
  return { program: { toCommon: programToCommon, fromCommon: programFromCommon }, exi: { toCommon: exiToCommon, fromCommon: exiFromCommon }, combi: { toCommon: combiToCommon, fromCommon: combiFromCommon } };
}
