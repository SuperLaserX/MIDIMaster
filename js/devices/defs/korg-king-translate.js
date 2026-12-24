// KingKORG family programs <-> the shared model (core/mainlib/common.js). A program is its timbre A in the model itself
// and, with Layer or Split, its timbre B in `layers`. `extra` keeps the unit's own bytes, so another unit of the same
// model takes the program back exactly. Between the KingKORG and the KingKORG NEO the program itself is carried over
// (across): only the digital waves and four categories differ (korg-king-models.js).

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { nearestName, tidy, featureChoice } from './translate-helpers.js';
import { AT, OSC, TYPES_AT, controlsOf, startOf } from './korg-king-params.js';
import { MODELS, counterpart, categoryIn } from './korg-king-models.js';

export const FAMILY = 'korg-kingkorg';
const LFO = [['saw', 'square', 'triangle', 'sample-hold', 'random'], ['saw', 'square', 'sine', 'sample-hold', 'random']];
const FILTERS = { lpf: 0, hpf: 7, bpf: 12 };
const SRC = { eg1: 0, lfo1: 2, lfo2: 3 }, DST = { pitch: 1, cutoff: 15, amp: 29 };
const FX = { pre: ['Distortion', 'Decimator', 'Ring Mod', 'EP.Amp', 'GT.Amp', 'Tone'], modulation: ['Flanger', 'Chorus', 'U-Vibe', 'Tremolo', 'Phaser', 'Rotary'], space: ['Hall', 'Room', 'Plate', 'Tape Echo', 'Mod Delay', 'BPM Delay'] };
const s8 = (b) => (b > 127 ? b - 256 : b);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const plain = (t) => t.replace(/^\[\w+\] /, '');
const WAVES = [[/noise/i, 'noise'], [/saw/i, 'saw'], [/pulse|squ/i, 'square'], [/tri/i, 'triangle'], [/sine/i, 'sine']];

export function kingTranslate(T, P) {
  const names = T.oscTypes.map(plain), key = (d, k, v) => P.writeValue(d, P.BY_KEY.get(k), v);
  /** An oscillator type as a wave and what is done with it: 'Sync Saw' -> { wave: 'saw', variant: 'sync' }. */
  const waveOf = (type) => {
    if (type === T.mic) return { wave: 'audio-in' };
    if (type >= T.dwgs) return { wave: `rom:${names[type]}` };
    const variant = /^(Dual|Unison|Sync|Ring|XMod|VPM) /.exec(names[type])?.[1].toLowerCase(), wave = WAVES.find(([re]) => re.test(names[type]))[1];
    return variant === 'unison' && wave === 'saw' ? { wave: 'supersaw', variant } : { wave, ...(variant ? { variant } : {}) };
  };
  function typeFor(o, ring, r, who) {
    const wave = String(o.wave || 'saw'), variant = o.variant || (o.sync ? 'sync' : ring ? 'ring' : wave === 'supersaw' ? 'unison' : undefined);
    if (wave === 'audio-in') return T.mic;
    const rom = /^rom:(.*)$/.exec(wave)?.[1];
    if (rom !== undefined) {
      const same = names.indexOf(rom, T.dwgs), near = same >= 0 ? same : nearestName(rom, names.map((n, i) => (i < T.dwgs || i === T.mic ? '' : n)));
      if (same < 0) r.approximated.push(`${who} ${rom}${near >= 0 ? ` as ${names[near]}` : ' as Saw'}`);
      return near >= 0 ? near : 1;
    }
    const base = { supersaw: 'saw', pulse: 'square', 'triangle-mod': 'triangle', 'white-noise': 'noise' }[wave] || wave;
    for (let i = 1; i < T.dwgs; i++) { const w = waveOf(i); if ((w.wave === base || (w.wave === 'supersaw' && base === 'saw')) && w.variant === variant) return i; }
    for (let i = 1; i < T.dwgs; i++) if (waveOf(i).wave === base) return i;
    r.approximated.push(`${who} Wave ${wave}`); return 1;
  }

  function timbreTo(d, t) {
    const b = AT.timbre[t], g = (o) => d[b + o], s = (o) => s8(d[b + o]), pt = AT.patch[t];
    const depth = (src, dst) => { let x = 0; for (let i = 0; i < 6; i++) if (d[pt + 4 * i] === src && d[pt + 4 * i + 1] === dst) x += s8(d[pt + 4 * i + 2]) / 63; return clamp(x * 63, -63, 63) / 63; };
    const eg = (o) => ({ attack: unit(g(o)), decay: unit(g(o + 1)), sustain: unit(g(o + 2)), release: unit(g(o + 3)) });
    const coarse = s(4), fine = s(5), ft = g(39);
    return {
      voice: { mode: g(1) ? 'unison' : ['legato', 'mono', 'poly'][g(0)] || 'poly', portamento: { on: !!g(9), time: unit(g(10)) }, bendUp: s(8), bendDown: s(8), unisonDetune: g(2) },
      osc: OSC.map((o, i) => (g(o) ? { ...waveOf(g(o)), coarse: coarse + s(o + 1), fine: fine + s(o + 2), control1: g(o + 3), control2: g(o + 4), level: unit(g(36 + i)) } : null)).filter(Boolean),
      pitch: { lfo1: depth(SRC.lfo1, DST.pitch), lfo2: clamp(s(6) + 63 * depth(SRC.lfo2, DST.pitch), -63, 63) / 63, envDepth: depth(SRC.eg1, DST.pitch) },
      filter: { type: ft < 7 ? 'lpf' : ft < 12 ? 'hpf' : 'bpf', cutoff: unit(g(40)), resonance: unit(g(41)), envDepth: s(42) / 63, lfo1: s(43) / 63, lfo2: depth(SRC.lfo2, DST.cutoff), keyTrack: s(45) / 63, velocity: s(46) / 63, env: eg(52) },
      amp: { level: unit(g(47)), pan: g(48) === 64 ? 'off' : 'manual', panValue: Math.max(-1, (g(48) - 64) / 63), lfo1: depth(SRC.lfo1, DST.amp), lfo2: depth(SRC.lfo2, DST.amp), env: eg(60) },
      lfo: [0, 1].map((l) => ({ wave: LFO[l][g(68 + 8 * l)], rate: unit(g(69 + 8 * l)) })),
    };
  }
  function timbreFrom(c, d, t, r, who) {
    const b = AT.timbre[t], pt = AT.patch[t], put = (o, v, what) => { if (Number.isFinite(v)) { d[b + o] = Math.round(v) & 255; if (what) r.mapped.push(who + what); } };
    const v = c.voice || {}, list = (c.osc || []).filter(Boolean), num = (x) => (typeof x === 'number' ? x : 0);
    if (v.mode) { put(0, v.mode === 'mono' ? 1 : v.mode === 'legato' ? 0 : 2, 'Voice Assign'); put(1, v.mode === 'unison' ? 3 : 0); }
    if (v.portamento) { put(9, v.portamento.on === false ? 0 : 1); put(10, fromUnit(v.portamento.time ?? 0), 'Portamento'); }
    if (Number.isFinite(v.bendUp)) put(8, clamp(v.bendUp, -12, 12), 'Bend Range');
    if (Number.isFinite(v.unisonDetune)) put(2, clamp(v.unisonDetune, 0, 99), 'Unison Detune');
    if (list.length) {
      // an oscillator reaches +/-24 semitones: what they have in common goes into Transpose
      const all = list.slice(0, 3).map((o) => num(o.coarse)), mid = Math.min(...all) < -24 || Math.max(...all) > 24 ? clamp((Math.min(...all) + Math.max(...all)) / 2, -48, 48) : 0;
      put(4, mid); put(5, 0);
      OSC.forEach((o, i) => {
        const x = list[i], k = `t${t + 1}_${12 + 5 * i}`; if (!x) { key(d, k, 0); return; }
        const type = typeFor(x, c.mix?.ring && i === 0, r, `${who}Osc ${i + 1}`); key(d, k, type); r.mapped.push(`${who}Osc ${i + 1} Type`);
        put(o + 1, clamp(num(x.coarse) - mid, -24, 24)); put(o + 2, clamp(num(x.fine), -63, 63), `Osc ${i + 1} Tune`);
        const w = waveOf(type); if (w.wave === x.wave && w.variant === x.variant) P.controls(type).forEach((q, j) => { const y = x[`control${j + 1}`]; if (q && Number.isFinite(y)) put(o + 3 + j, clamp(q[1] < 0 ? s8(y) : y, q[1], q[2])); });
        const bal = c.mix?.balance; put(36 + i, fromUnit(x.level ?? (Number.isFinite(bal) && i < 2 ? Math.min(1, i ? 1 + bal : 1 - bal) : 1)), `Osc ${i + 1} Level`);
      });
      if (list.length > 3) r.dropped.push(`${who}oscillators 4-${list.length}`);
      if (c.mix?.noise > 0.01 && list.length < 3) { key(d, `t${t + 1}_${12 + 5 * list.length}`, 5); put(36 + list.length, fromUnit(c.mix.noise), 'Noise'); }
    }
    const env = (o, e, what) => { if (e) { put(o, fromUnit(e.attack ?? 0)); put(o + 1, fromUnit(e.decay ?? 0)); put(o + 2, fromUnit(e.sustain ?? 1)); put(o + 3, fromUnit(e.release ?? 0), what); } };
    const half = (o, x, what) => { if (Number.isFinite(x)) put(o, clamp(x * 63, -63, 63), what); }, full = (o, x, what) => { if (Number.isFinite(x)) put(o, fromUnit(x), what); };
    const f = c.filter;
    if (f) {
      if (f.type === 'off') { put(39, 0); put(40, 127, 'Cutoff'); put(41, 0); } else {
        if (f.type) { put(39, FILTERS[f.type] ?? 0, 'Filter Type'); if (!(f.type in FILTERS)) r.approximated.push(`${who}filter type ${f.type}`); }
        full(40, f.cutoff, 'Cutoff'); full(41, f.resonance, 'Resonance'); half(42, f.envDepth, 'EG1 Int');
      }
      half(43, f.lfo1, 'LFO1 Mod Int'); half(45, f.keyTrack, 'Key Track'); half(46, f.velocity, 'Velocity Sens'); env(52, f.env, 'Filter EG');
    }
    if (c.filter2?.type && c.filter2.type !== 'off') r.dropped.push(`${who}filter 2`);
    const a = c.amp;
    if (a) { full(47, a.level, 'Level'); if (Number.isFinite(a.panValue)) put(48, clamp(64 + a.panValue * 63, 1, 127), 'Pan'); env(60, a.env, 'Amp EG'); }
    (c.lfo || []).slice(0, 2).forEach((l, i) => { if (!l) return; let w = LFO[i].indexOf(l.wave); if (w < 0) { w = 2; if (l.wave) r.approximated.push(`${who}LFO${i + 1} Wave ${l.wave}`); } put(68 + 8 * i, w); full(69 + 8 * i, l.rate, `LFO${i + 1} Frequency`); });
    half(6, c.pitch?.lfo2, 'LFO2 Mod Int');
    const want = [['lfo1', 'pitch', c.pitch?.lfo1], ['eg1', 'pitch', c.pitch?.envDepth], ['lfo2', 'cutoff', f?.lfo2], ['lfo1', 'amp', a?.lfo1], ['lfo2', 'amp', a?.lfo2]].filter(([, , x]) => Number.isFinite(x) && Math.abs(x) >= 0.008);
    want.forEach(([src, dst, x], i) => { d.set([SRC[src], DST[dst], clamp(x * 63, -63, 63) & 255], pt + 4 * i); r.mapped.push(`${who}Patch ${i + 1}`); });
  }

  /** A whole program of the other model `from`: every setting stays, its waves become this model's. A wave without its like is an open choice. */
  function across(src, from) {
    const A = MODELS[from], d = Uint8Array.from(src), r = emptyReport(), choices = [], both = d[AT.voiceMode] > 0;
    r.mapped.push(`every setting but the digital waves, as on the ${A.name}`);
    const cat = categoryIn(from, T.id, d[12]); if (!cat.same) r.approximated.push(`Category ${A.categories[d[12]]} as ${MODELS[T.id].categories[cat.n]}`); d[12] = cat.n;
    AT.timbre.forEach((b, t) => OSC.forEach((o, i) => {
      const at = b + o, was = src[at], { type, how } = counterpart(from, T.id, was), old = controlsOf(A, was), now = controlsOf(T, type);
      d[at] = type; now.forEach((c, j) => { if (c && String(c) !== String(old[j])) d[at + 3 + j] = startOf(c); });
      if (!was || (t && !both)) return; // not heard
      const what = `${both ? `Timbre ${'AB'[t]} ` : ''}Osc ${i + 1} Wave`, wanted = plain(A.oscTypes[was]);
      if (how === 'same') { r.mapped.push(what); return; }
      if (how === 'name') { r.approximated.push(`${what} ${wanted} as ${names[type]} (the same name; the sound was not compared)`); return; }
      if (how === 'near') r.approximated.push(`${what} ${wanted} as ${names[type]}`); else r.dropped.push(`${what} ${wanted}: the ${T.name} has nothing like it, so a plain ${names[type]} is set`);
      choices.push(featureChoice(what, 'osc-wave', `rom:${wanted}`, T.oscTypes.map((x, v) => [v, x]).slice(1), type, { param: `t${t + 1}_${12 + 5 * i}` }));
    }));
    return { data: d, report: tidy(r), choices };
  }

  function toCommon(d) {
    const mode = d[AT.voiceMode], b = AT.fx, fx = (list, type, sw, level) => (d[b + sw] ? { type: list[d[b + type]], level: unit(d[b + level]) } : null);
    const space = fx(FX.space, 7, 8, 9), rest = { distortion: fx(FX.pre, 0, 1, 2), modulation: fx(FX.modulation, 3, 4, 5), ...(d[b + 7] < 3 ? { reverb: space } : { delay: space }) };
    const effects = Object.fromEntries(Object.entries(rest).filter(([, x]) => x)), split = d[AT.split], v = AT.vocoder;
    return {
      model: COMMON_MODEL, kind: 'patch', ...timbreTo(d, 0), name: P.nameAt(d),
      ...(mode ? { layers: [{ name: `${P.nameAt(d)} B`, ...(mode === 2 ? { keyLow: split, keyHigh: 127 } : {}), ...timbreTo(d, 1) }], keyMode: mode === 2 ? 'split' : 'dual', ...(mode === 2 ? { splitPoint: split, keyLow: 0, keyHigh: Math.max(0, split - 1) } : {}) } : {}),
      ...(Object.keys(effects).length ? { effects } : {}),
      ...(d[v] ? { vocoder: { level: unit(d[v + 48]), directLevel: unit(d[v + 49]), resonance: unit(d[v + 10]), cutoff: s8(d[v + 9]) / 63, formantShift: d[v + 8] - 2 } } : {}),
      extra: { family: FAMILY, model: T.id, program: toBase64(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport(); void base;
    if (c?.extra?.family === FAMILY && c.extra.model === T.id && c.extra.program) { const b = fromBase64(c.extra.program); if (b.length === T.size.program) { r.mapped.push('the whole program'); return { data: b, report: r }; } }
    if (c?.extra?.family === FAMILY && c.extra.program && MODELS[T.id] && MODELS[c.extra.model]) {
      const b = fromBase64(c.extra.program), M = MODELS[c.extra.model];
      if (b.length === T.size.program && TYPES_AT.every((at) => b[at] < M.oscTypes.length)) return across(b, c.extra.model);
    }
    const d = P.initProgram(c?.name || 'Init Program'), layers = (c?.layers || []).filter(Boolean);
    timbreFrom(c || {}, d, 0, r, layers.length ? 'Timbre A ' : '');
    if (layers.length) {
      timbreFrom(layers[0], d, 1, r, 'Timbre B '); const split = c.keyMode === 'split' || (Number.isFinite(c.keyHigh) && Number.isFinite(layers[0].keyLow) && c.keyHigh < layers[0].keyLow);
      d[AT.voiceMode] = split ? 2 : 1; if (split) d[AT.split] = clamp(c.splitPoint ?? layers[0].keyLow ?? 60, 0, 127);
      r.mapped.push('Voice Mode'); if (layers.length > 1) r.dropped.push(`layers 3-${layers.length + 1} (two timbres)`);
    }
    const b = AT.fx, on = layers.length ? 3 : 1;
    const effect = (e, list, k, sw, level) => { if (!e?.type) return false; const i = list.indexOf(e.type) >= 0 ? list.indexOf(e.type) : nearestName(e.type, list); if (i < 0) return false; key(d, k, i); d[b + sw] = on; if (Number.isFinite(e.level)) d[b + level] = fromUnit(e.level); (list[i] === e.type ? r.mapped : r.approximated).push(`effect ${e.type} as ${list[i]}`); return true; };
    const x = c?.effects || {};
    if (x.distortion && !effect(x.distortion, FX.pre, 'fx_0', 1, 2)) r.dropped.push(`effect ${x.distortion.type || 'distortion'}`);
    const mod = x.modulation || x.chorus; if (mod && !effect(mod, FX.modulation, 'fx_3', 4, 5)) r.dropped.push(`effect ${mod.type || 'modulation'}`);
    const space = x.reverb || x.delay;
    if (space && !effect(space, FX.space, 'fx_7', 8, 9)) effect({ ...space, type: x.reverb ? 'Hall' : 'Tape Echo' }, FX.space, 'fx_7', 8, 9);
    if (x.reverb && x.delay) r.dropped.push('the delay (one place for reverb and delay)');
    if (c?.vocoder) {
      const v = AT.vocoder, q = c.vocoder; d[v] = 1;
      if (Number.isFinite(q.level)) d[v + 48] = fromUnit(q.level); if (Number.isFinite(q.directLevel)) d[v + 49] = fromUnit(q.directLevel); if (Number.isFinite(q.resonance)) d[v + 10] = fromUnit(q.resonance);
      if (Number.isFinite(q.cutoff)) d[v + 9] = clamp(q.cutoff * 63, -63, 63) & 255; if (Number.isFinite(q.formantShift)) d[v + 8] = clamp(q.formantShift, -2, 2) + 2; r.mapped.push('Vocoder');
    }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
