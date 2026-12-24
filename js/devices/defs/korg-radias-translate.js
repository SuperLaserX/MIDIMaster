// Korg RADIAS sounds <-> the shared model (core/mainlib/common.js). A program is its timbres that are on: the first in
// the model itself, the others in `layers`; a drum kit is a rhythm set of its 16 instruments; the effect templates carry
// their type. `extra` keeps the RADIAS's own bytes, so another RADIAS takes the sound back exactly; a program, a drum
// instrument and a timbre template can take each other's sound that way too (the same 104 bytes).

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, nearestName, tidy } from './translate-helpers.js';
import * as P from './korg-radias-params.js';
import { motionImage, stepsOf } from './korg-radias-codec.js';

export const FAMILY = 'korg-radias';
const { AT, SIZE } = P;
const WAVE1 = ['saw', 'square', 'triangle', 'sine', 'rom:Formant', 'noise', 'rom', 'rom', 'audio-in'];
const WAVE2 = ['saw', 'square', 'triangle', 'sine'];
const LFO = [['saw', 'square', 'triangle', 'sample-hold'], ['saw', 'square', 'sine', 'sample-hold']];
const FILTER2 = ['lpf', 'hpf', 'bpf', 'comb'];
const SRC = { eg1: 0, lfo1: 3, lfo2: 4 }, DST = { pitch: 0, cutoff: 7, amp: 11 };
const EG = [68, 76, 84];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
const sound = P.timbreParams('p', 0, undefined);
const optionsOf = (sub) => sound.find((p) => p.id === 0x15 && p.sub === sub).options.map(([, l]) => l.slice(4));
const SYNTH = optionsOf(0x1b), DRUM = optionsOf(0x1c);

/** Filter 1 runs from LPF24 (0) over LPF12 (32), HPF (64) and BPF (96) to no filter (127). */
const filterOf = (b) => (b < 16 ? { type: 'lpf', slope: 24 } : b < 48 ? { type: 'lpf', slope: 12 } : b < 80 ? { type: 'hpf', slope: 12 } : b < 112 ? { type: 'bpf', slope: 12 } : { type: 'off' });

/** One timbre (its bytes from its own start; an instrument's from 16 before it). */
function timbreTo(t, { head = true } = {}) {
  const eg = (o) => ({ attack: unit(t[o]), decay: unit(t[o + 1]), sustain: unit(t[o + 2]), release: unit(t[o + 3]) });
  const depth = (src, dst) => { let s = 0; for (let i = 0; i < 6; i++) { const o = 102 + 3 * i; if (t[o] === src && t[o + 1] === dst) s += (t[o + 2] - 64) / 63; } return Math.max(-1, Math.min(1, s)); };
  const w = t[38] & 15, sync = (t[43] >> 4) & 3, pan = (t[65] - 64) / 63;
  const wave = w === 6 ? `rom:${SYNTH[t[41] & 63]}` : w === 7 ? `rom:${DRUM[t[42] & 127]}` : WAVE1[w] || 'saw';
  const coarse = t[35] - 64, fine = t[36] - 64;
  return {
    voice: {
      mode: !(t[32] & 0x80) ? (t[32] & 0x40 ? 'mono' : 'legato') : head && t[8] & 0x80 ? 'unison' : 'poly',
      ...(head ? { portamento: { on: t[12] > 0, time: unit(t[12]) }, bendUp: t[11] - 64, bendDown: t[11] - 64, unisonDetune: t[9] } : {}),
    },
    osc: [
      { wave, coarse, fine, control1: unit(t[39]), control2: unit(t[40]), level: unit(t[46]) },
      { wave: WAVE2[t[43] & 3], coarse: coarse + t[44] - 64, fine: fine + t[45] - 64, sync: sync >= 2, level: unit(t[47]) },
    ],
    mix: { balance: (t[47] - t[46]) / 127, ring: !!(sync & 1), noise: unit(t[48]) },
    pitch: { lfo1: depth(SRC.lfo1, DST.pitch), lfo2: depth(SRC.lfo2, DST.pitch), envDepth: depth(SRC.eg1, DST.pitch) },
    filter: { ...filterOf(t[50]), cutoff: unit(t[51]), resonance: unit(t[52]), envDepth: (t[53] - 64) / 63, keyTrack: (t[54] - 64) / 63, lfo1: depth(SRC.lfo1, DST.cutoff), lfo2: depth(SRC.lfo2, DST.cutoff), env: eg(EG[0]) },
    ...((t[49] & 3) ? { filter2: { type: FILTER2[(t[49] >> 4) & 3], cutoff: unit(t[56]), resonance: unit(t[57]) } } : {}),
    amp: { level: unit(t[61]), pan: t[65] === 64 ? 'off' : 'manual', panValue: Math.max(-1, pan), lfo1: depth(SRC.lfo1, DST.amp), lfo2: depth(SRC.lfo2, DST.amp), env: eg(EG[1]) },
    lfo: [0, 1].map((l) => ({ wave: LFO[l][t[92 + 5 * l] & 3], rate: unit(t[94 + 5 * l]) })),
  };
}
function timbreFrom(c, t, r, who = '', { head = true } = {}) {
  const say = (what) => r.mapped.push(who + what);
  const put = (o, v, what) => { if (Number.isFinite(v)) { t[o] = v; if (what) say(what); } };
  const v = c.voice || {};
  if (v.mode) { t[32] = (t[32] & 0x3f) | (v.mode === 'mono' ? 0x40 : v.mode === 'legato' ? 0 : 0x80); say('Assign'); }
  if (head) {
    if (v.mode) t[8] = (t[8] & 0x7f) | (v.mode === 'unison' ? 0x80 : 0);
    if (v.portamento) put(12, v.portamento.on === false ? 0 : fromUnit(v.portamento.time ?? 0), 'Portamento');
    if (Number.isFinite(v.bendUp)) put(11, 64 + clamp(v.bendUp, -12, 12), 'Bend Range');
    if (Number.isFinite(v.unisonDetune)) put(9, clamp(v.unisonDetune, 0, 99), 'Unison Detune');
  }
  const [o1, o2] = c.osc || [], num = (x) => (typeof x === 'number' ? x : 0);
  if (o1) {
    const name = String(o1.wave || 'saw'), rom = /^rom:(.*)$/.exec(name)?.[1];
    let w = WAVE1.indexOf(name), exact = w >= 0;
    if (!exact && rom !== undefined) {
      const drum = DRUM.indexOf(rom) >= 0 ? DRUM.indexOf(rom) : -1, syn = SYNTH.indexOf(rom) >= 0 ? SYNTH.indexOf(rom) : nearestName(rom, SYNTH);
      exact = DRUM[drum] === rom || SYNTH[syn] === rom;
      if (drum >= 0) { w = 7; t[42] = drum; } else if (syn >= 0) { w = 6; t[41] = syn; } else { const k = nearestName(rom, DRUM); if (k >= 0) { w = 7; t[42] = k; } }
    }
    if (w < 0) w = { supersaw: 0, 'triangle-mod': 2, feedback: 3 }[name] ?? 0;
    if (exact) say('OSC1 Wave'); else r.approximated.push(`${who}OSC1 Wave ${name}`);
    P.setWave(t, 0, w, name === 'supersaw' ? 2 : 0);
    const cs = P.controls(t[38]);
    [o1.control1, o1.control2].forEach((x, i) => { if (Number.isFinite(x) && cs[i]) t[39 + i] = fromUnit(x); });
    put(35, 64 + clamp(num(o1.coarse), -48, 48), 'Transpose'); put(36, 64 + clamp(num(o1.fine), -50, 50), 'Tune');
  }
  if (o2) {
    let w = WAVE2.indexOf(o2.wave); if (w < 0) { w = 0; if (o2.wave) r.approximated.push(`${who}OSC2 Wave ${o2.wave}`); } else say('OSC2 Wave');
    t[43] = w | ((c.mix?.ring ? 1 : 0) + (o2.sync ? 2 : 0)) << 4;
    if (typeof o2.coarse === 'number') put(44, 64 + clamp(o2.coarse - num(o1?.coarse), -24, 24), 'OSC2 Semitone');
    put(45, 64 + clamp(num(o2.fine) - num(o1?.fine), -63, 63), 'OSC2 Tune');
  }
  const bal = c.mix?.balance;
  const l1 = o1?.level ?? (Number.isFinite(bal) ? Math.min(1, 1 - bal) : undefined), l2 = o2 ? o2.level ?? (Number.isFinite(bal) ? Math.min(1, 1 + bal) : 1) : 0;
  if (l1 !== undefined) put(46, fromUnit(l1), 'OSC1 Level'); if (c.osc) put(47, fromUnit(l2), 'OSC2 Level');
  if (Number.isFinite(c.mix?.noise)) put(48, fromUnit(c.mix.noise), 'Noise Level');
  if ((c.osc || []).length > 2) r.dropped.push(`${who}oscillators 3-${c.osc.length}`);
  const env = (o, e, what) => { if (e) { put(o, fromUnit(e.attack ?? 0)); put(o + 1, fromUnit(e.decay ?? 0)); put(o + 2, fromUnit(e.sustain ?? 1)); put(o + 3, fromUnit(e.release ?? 0), what); } };
  const f = c.filter;
  if (f) {
    if (f.type) { t[50] = f.type === 'off' ? 127 : f.type === 'hpf' ? 64 : f.type === 'bpf' ? 96 : (f.slope ?? 24) < 18 ? 32 : 0; if (/^(lpf|hpf|bpf|off)$/.test(f.type)) say('Filter Balance'); else r.approximated.push(`${who}filter type ${f.type}`); }
    if (Number.isFinite(f.cutoff)) put(51, fromUnit(f.cutoff), 'Cutoff'); if (Number.isFinite(f.resonance)) put(52, fromUnit(f.resonance), 'Resonance');
    if (Number.isFinite(f.envDepth)) put(53, 64 + clamp(f.envDepth * 63, -63, 63), 'EG1 Int'); if (Number.isFinite(f.keyTrack)) put(54, 64 + clamp(f.keyTrack * 63, -63, 63), 'Key Track');
    env(EG[0], f.env, 'EG1');
  }
  if (c.filter2 && FILTER2.includes(c.filter2.type)) { t[49] = 1 | FILTER2.indexOf(c.filter2.type) << 4; put(56, fromUnit(c.filter2.cutoff ?? 1)); put(57, fromUnit(c.filter2.resonance ?? 0), 'Filter 2'); }
  const a = c.amp;
  if (a) { if (Number.isFinite(a.level)) put(61, fromUnit(a.level), 'Level'); if (Number.isFinite(a.panValue)) put(65, 64 + clamp(a.panValue * 63, -63, 63), 'Pan'); env(EG[1], a.env, 'EG2'); }
  (c.lfo || []).slice(0, 2).forEach((l, i) => {
    let w = LFO[i].indexOf(l.wave); if (w < 0) { w = l.wave === 'random' ? 3 : 2; if (l.wave) r.approximated.push(`${who}LFO${i + 1} Wave ${l.wave}`); }
    t[92 + 5 * i] = w; if (Number.isFinite(l.rate)) put(94 + 5 * i, fromUnit(l.rate), `LFO${i + 1} Frequency`);
  });
  // the depths of the model go into virtual patches of their own
  const want = [['lfo1', 'pitch', c.pitch?.lfo1], ['lfo2', 'pitch', c.pitch?.lfo2], ['eg1', 'pitch', c.pitch?.envDepth], ['lfo1', 'cutoff', f?.lfo1], ['lfo2', 'cutoff', f?.lfo2], ['lfo1', 'amp', a?.lfo1], ['lfo2', 'amp', a?.lfo2]].filter(([, , x]) => Number.isFinite(x) && Math.abs(x) >= 0.008);
  if (c.pitch || f || a) for (let i = 0; i < 6; i++) { const o = 102 + 3 * i, q = want[i]; if (q) { t[o] = SRC[q[0]]; t[o + 1] = DST[q[1]]; t[o + 2] = 64 + clamp(q[2] * 63, -63, 63); say(`Virtual Patch ${i + 1}`); } else t[o + 2] = 64; }
  if (want.length > 6) r.dropped.push(`${who}a modulation depth (six virtual patches)`);
}

const timbreOf = (d, i) => d.subarray(AT.timbre[i], AT.timbre[i] + 228);
export function programToCommon(d) {
  let on = [0, 1, 2, 3].filter((i) => timbreOf(d, i)[0] & 0x80); if (!on.length) on = [0];
  const parts = on.map((i) => { const t = timbreOf(d, i); return { name: P.nameAt(t, 16), keyLow: t[6], keyHigh: t[7], ...timbreTo(t) }; });
  const [first, ...layers] = parts;
  const split = layers.length === 1 && (first.keyHigh < layers[0].keyLow || layers[0].keyHigh < first.keyLow);
  return {
    model: COMMON_MODEL, kind: 'patch', ...first, name: P.nameAt(d, 0),
    ...(layers.length ? { layers, keyMode: split ? 'split' : 'dual', ...(split ? { splitPoint: Math.max(first.keyLow, layers[0].keyLow) } : {}) } : {}),
    ...(d[AT.vocoder] & 0x80 ? { vocoder: { level: unit(d[AT.vocoder + 7]), directLevel: unit(d[AT.vocoder + 4]), resonance: unit(d[AT.vocoder + 42]), cutoff: (d[AT.vocoder + 41] - 64) / 63, formantShift: [0, 1, 2, -1, -2][(d[AT.vocoder + 40] >> 4) & 7] ?? 0 } } : {}),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d) },
  };
}
/** The RADIAS's own bytes in a sound: { program | sound | kit | fx } or null. */
const own = (c, key, size) => { if (c?.extra?.family !== FAMILY || !c.extra[key]) return null; const b = fromBase64(c.extra[key]); return b.length === size ? b : null; };
export function programFromCommon(c, base) {
  const r = emptyReport(), whole = own(c, 'program', SIZE.program);
  if (whole) { r.mapped.push('the whole program'); return { data: whole, report: r }; }
  const d = base?.length === SIZE.program ? Uint8Array.from(base) : P.initProgram();
  P.setNameAt(d, 0, c?.name || 'Init Program');
  const one = own(c, 'sound', 104);
  const list = [c || {}, ...(c?.layers || [])];
  if (list.length > 4) r.dropped.push(`layers 5-${list.length} (four timbres)`);
  for (let i = 0; i < 4; i++) {
    const t = timbreOf(d, i), x = list[i];
    t[0] = (t[0] & 0x7f) | (x ? 0x80 : 0); if (!x) continue;
    t.set(timbreOf(P.initProgram(), 0).subarray(16, 120), 16); // from a plain sound, not from what was there
    P.setNameAt(t, 16, x.name || c.name || `Timbre ${i + 1}`);
    if (!i && one) { t.set(one, 16); r.mapped.push('the whole sound'); continue; }
    timbreFrom(x, t, r, list.length > 1 ? `Timbre ${i + 1} ` : '');
    if (list.length > 1 && c.keyMode === 'split' && c.splitPoint !== undefined && x.keyLow === undefined) { t[6] = i ? c.splitPoint : 0; t[7] = i ? 127 : Math.max(0, c.splitPoint - 1); } else { t[6] = x.keyLow ?? 0; t[7] = x.keyHigh ?? 127; }
  }
  if (c?.vocoder) {
    const v = AT.vocoder, x = c.vocoder; d[v] |= 0x80;
    if (Number.isFinite(x.level)) d[v + 7] = fromUnit(x.level); if (Number.isFinite(x.directLevel)) d[v + 4] = fromUnit(x.directLevel);
    if (Number.isFinite(x.resonance)) d[v + 42] = fromUnit(x.resonance); if (Number.isFinite(x.cutoff)) d[v + 41] = 64 + clamp(x.cutoff * 63, -63, 63);
    if (x.formantShift !== undefined) d[v + 40] = (d[v + 40] & 15) | Math.max(0, [0, 1, 2, -1, -2].indexOf(clamp(x.formantShift, -2, 2))) << 4;
    r.mapped.push('Vocoder');
  } else d[AT.vocoder] &= 0x7f;
  if (c?.effects) r.dropped.push('effects (chosen in the timbre and master effects)');
  return { data: d, report: tidy(r) };
}

// ---- timbre templates: a timbre without its effects
export const templateToCommon = (d) => ({ model: COMMON_MODEL, kind: 'patch', ...timbreTo(d), name: P.nameAt(d, 16), extra: { family: FAMILY, model: FAMILY, template: toBase64(d), sound: toBase64(d.slice(16, 120)) } });
export function templateFromCommon(c, base) {
  const r = emptyReport(), whole = own(c, 'template', SIZE.timbreTemplate);
  if (whole) { r.mapped.push('the whole template'); return { data: whole, report: r }; }
  const d = P.initTimbreTemplate(); void base;
  const prog = own(c, 'program', SIZE.program);
  if (prog) { const t = timbreOf(prog, Math.max(0, [0, 1, 2, 3].find((i) => timbreOf(prog, i)[0] & 0x80) ?? 0)); d.set(t.subarray(8, 120), 8); r.mapped.push('the first timbre'); if (c.layers?.length) r.dropped.push('the other timbres'); return { data: d, report: r }; }
  P.setNameAt(d, 16, c?.name || 'Init Timbre'); timbreFrom(c || {}, d, r);
  if (c?.layers?.length) r.dropped.push('layers (one timbre)');
  return { data: d, report: tidy(r) };
}

// ---- drum kits
const instOf = (d, i) => { const t = new Uint8Array(120); t.set(d.subarray(P.instAt(i), P.instAt(i) + 104), 16); return t; };
export const kitToCommon = (d) => ({
  model: COMMON_MODEL, kind: 'rhythm', name: P.nameAt(d, 0),
  notes: Array.from({ length: 16 }, (_, i) => {
    const t = instOf(d, i), x = timbreTo(t, { head: false }), name = P.nameAt(t, 16);
    return { note: d[36 + i], label: name, name, wave: x.osc[0].wave, coarse: x.osc[0].coarse, fine: x.osc[0].fine, level: x.amp.level, pan: x.amp.panValue, filter: { type: x.filter.type, cutoff: x.filter.cutoff, resonance: x.filter.resonance }, env: x.amp.env, muteGroup: d[18 + i] };
  }),
  extra: { family: FAMILY, model: FAMILY, kit: toBase64(d) },
});
export function kitFromCommon(c, base) {
  const r = emptyReport(), whole = own(c, 'kit', SIZE.kit);
  if (whole) { r.mapped.push('the whole kit'); return { data: whole, report: r }; }
  const d = base?.length === SIZE.kit ? Uint8Array.from(base) : P.initKit(), notes = (c?.notes || []).filter((n) => n && Number.isFinite(n.note));
  P.setNameAt(d, 0, c?.name || 'Init Kit');
  notes.slice(0, 16).forEach((n, i) => {
    const t = new Uint8Array(120); t.set(P.initKit().subarray(P.instAt(i), P.instAt(i) + 104), 16);
    const wave = String(n.wave || n.name || n.label || '');
    timbreFrom({ osc: [{ wave: /^rom:|^(saw|square|triangle|sine|noise)$/.test(wave) ? wave : `rom:${wave}`, coarse: n.coarse, fine: n.fine, level: 1 }], amp: { level: n.level, panValue: typeof n.pan === 'number' ? n.pan : undefined, env: n.env && { attack: 0, sustain: 0, release: n.env.decay ?? 0.3, decay: 0.3, ...n.env } }, filter: { type: n.filter?.type, cutoff: n.filter?.cutoff ?? n.cutoff, resonance: n.filter?.resonance ?? n.resonance } }, t, r, '', { head: false });
    P.setNameAt(t, 16, n.name || n.label || P.instLabel(i)); d.set(t.subarray(16), P.instAt(i));
    d[36 + i] = clamp(n.note, 0, 127); d[18 + i] = clamp(n.muteGroup || 0, 0, 2);
  });
  if (notes.length > 16) r.dropped.push(`${notes.length - 16} notes (16 instruments)`);
  return { data: d, report: tidy(r) };
}

// ---- effect templates
const KIND = [[/reverb|early/i, 'reverb'], [/delay|echo/i, 'delay'], [/chorus|ensemble|flanger|phaser|tremolo|vibrato|rotary/i, 'modulation']];
export function fxTranslator(master) {
  const types = master ? P.MASTER_FX : P.INSERT_FX, size = master ? SIZE.masterTemplate : SIZE.insertTemplate, key = master ? 'masterFx' : 'insertFx';
  const io = paramIO(master ? P.MASTER_TEMPLATE : P.INSERT_TEMPLATE);
  return {
    toCommon: (d) => { const type = types[d[12] & 127]?.[0] ?? 'No Effect', at = master ? 14 : 16; return { model: COMMON_MODEL, kind: 'patch', name: P.nameAt(d, 0), effects: { [KIND.find(([re]) => re.test(type))?.[1] ?? 'modulation']: { type, level: d[at] / 100 } }, extra: { family: FAMILY, model: FAMILY, [key]: toBase64(d) } }; },
    fromCommon: (c, base) => {
      const r = emptyReport(), whole = own(c, key, size); void base;
      if (whole) { r.mapped.push('the whole template'); return { data: whole, report: r }; }
      const d = master ? P.initMasterTemplate() : P.initInsertTemplate(); P.setNameAt(d, 0, c?.name || 'Init');
      const [part, fx] = Object.entries(c?.effects || {}).find(([, e]) => e?.type) || [];
      if (!fx) { r.dropped.push('no effect in this sound'); return { data: d, report: r }; }
      const names = types.map((t) => t[0]); let t = names.indexOf(fx.type); if (t < 0) t = nearestName(fx.type, names); if (t < 0) t = { reverb: 11, delay: 14, modulation: 20 }[part] ?? 0;
      d[12] = 128; io.set(d, 'fx_type', t); if (Number.isFinite(fx.level)) io.set(d, 'fx_p1', fx.level * 100);
      (names[t] === fx.type ? r.mapped : r.approximated).push(`effect ${fx.type} as ${names[t]}`);
      return { data: d, report: r };
    },
  };
}

// ---- formant motions: recorded band levels, which no other instrument here has
export const motionToCommon = (d) => ({ model: COMMON_MODEL, kind: 'formant-motion', extra: { family: FAMILY, model: FAMILY, motion: toBase64(d.slice(2, 2 + 16 * stepsOf(d))) } });
export function motionFromCommon(c) {
  const r = emptyReport(), src = c?.extra?.family === FAMILY && c.extra.motion !== undefined ? fromBase64(c.extra.motion) : null;
  if (src) { r.mapped.push('the whole motion'); return { data: motionImage(src), report: r }; }
  r.dropped.push('This sound: a formant motion holds recorded band levels only');
  return { data: motionImage(new Uint8Array(256)), report: r };
}
