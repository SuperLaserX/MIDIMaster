// Korg NS5R programs, combinations, effects, drum kits and multis <-> the shared model (core/mainlib/common.js).
//
// A program plays one or two oscillators, each a multisound with a low-pass filter (VDF, an 8-stage EG), a level (VDA, a 7-stage EG),
// a pitch EG and three LFOs of its own. The shared model takes oscillator 1's: the pitch LFO as LFO 1, the VDF LFO as LFO 2. An
// 8-stage EG reads as ADSR: decay and slope as decay. Effects are the X5 family's (korg-ai2-translate.js finds the types).

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, featureChoice } from './translate-helpers.js';
import { SIZE, MULTI } from './korg-ns5r-codec.js';
import { translators as x5 } from './korg-ai2-translate.js';
import * as P from './korg-ns5r-params.js';
import * as I from './korg-ns5r-init.js';
import { MULTISOUNDS, DRUM_SOUNDS, KITS } from './korg-ns5r-data.js';

const FAMILY = 'korg-ns5r';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const SYNTH = [['Saw', 'saw'], ['Square', 'square', 0.5], ['Pulse 25%', 'pulse', 0.25], ['Pulse 8%', 'pulse', 0.08], ['Pulse 4%', 'pulse', 0.04], ['Sine', 'sine'], ['WhiteNoise', 'noise'], ['Ramp', 'ramp']];
const NEAR = { triangle: 'Sine', 'triangle-mod': 'Sine', 'hq-square': 'Square', 'la-square': 'Square' };
const LFO = ['triangle', 'saw', 'saw-down', 'square', 'square', 'random'];
const LFO_TO = { triangle: 0, sine: 0, saw: 1, 'saw-up': 1, 'saw-down': 2, square: 3, 'sample-hold': 5, random: 5 };
const s8 = P.s8;
const word = (d, a) => (d[a] << 8) | d[a + 1];
const u = (v) => v / 127;
const to = (v) => clamp(127 * v, 0, 127);
const both = (v) => clamp(127 * v, -127, 127) & 255;
const panOf = (v) => (v ? clamp((100 * (v - 64)) / 63, -100, 100) / 100 : 0);
const panTo = (v) => clamp(64 + 63 * v, 1, 127);

export function translators() {
  const X5 = x5();
  const X5_FX = 11; // where an X5 combination keeps the same block
  const own = (kind, d, from) => ({ family: FAMILY, model: 'NS5R', [kind]: toBase64(d), match: hashBytes(d.subarray(from)) });
  /** The unit's own record, taken whole. */
  function whole(c, kind, what) {
    if (c?.extra?.family !== FAMILY || !c.extra[kind]) return null;
    const src = fromBase64(c.extra[kind]);
    if (src.length !== SIZE[kind]) return null;
    const r = emptyReport();
    r.mapped.push(`The whole ${what}`);
    return { data: Uint8Array.from(src), report: r };
  }
  const start = (base, kind, init) => Uint8Array.from(base?.length === SIZE[kind] ? base : init());

  // ------------------------------------------------------------------ effects
  const effectsOf = (d, at) => { const c = new Uint8Array(136); c.set(d.subarray(at, at + 29), X5_FX); return X5.combiToCommon(c).effects; };
  function effectsInto(d, at, effects, r) {
    const x = X5.combiFromCommon({ model: COMMON_MODEL, kind: 'combination', parts: [], effects });
    d.set(x.data.slice(X5_FX, X5_FX + 29), at);
    for (const k of ['mapped', 'approximated', 'dropped']) r[k].push(...(x.report[k] ?? []).filter((t) => /^Effect/.test(t)));
  }
  const effectToCommon = (d) => ({ model: COMMON_MODEL, kind: 'effect', effects: effectsOf(d, P.FX), extra: own('effect', d, 8) });
  function effectFromCommon(c, base) {
    const same = whole(c, 'effect', 'effect');
    if (same) return same;
    const r = emptyReport();
    const d = start(base, 'effect', I.initEffect);
    if (c?.effects && Object.keys(c.effects).length) effectsInto(d, P.FX, c.effects, r); else r.dropped.push('No effects in this sound');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ programs
  function programToCommon(d) {
    const mode = d[10];
    const osc = (o) => {
      const a = P.OSC + P.OSC2 * o;
      const name = MULTISOUNDS[word(d, a)] ?? '';
      const synth = SYNTH.find(([n]) => n === name);
      return { wave: mode === 2 ? `drum-kit:${d[a + 1] + 1}` : synth ? synth[1] : `rom:${name}`, ...(synth?.[2] ? { pulseWidth: synth[2] } : {}), coarse: s8(d[a + 2]) + s8(d[a + 4]), fine: s8(d[a + 5]), level: u(d[a + 3]) };
    };
    const a = P.OSC;
    const eg = (n) => ({ attack: u(d[a + n]), decay: Math.min(1, (d[a + n + 2] + d[a + n + 4]) / 254), sustain: Math.max(0, s8(d[a + n + 5])) / 127, release: u(d[a + n + 6]) });
    const lfo = (n) => ({ wave: LFO[d[a + n]] ?? 'triangle', rate: u(d[a + n + 1]), fade: u(d[a + n + 2]) });
    const [l1, l2] = [d[a + 3], d[a + P.OSC2 + 3]];
    return {
      model: COMMON_MODEL, kind: 'program', voice: { mode: 'poly' }, osc: mode === 1 ? [osc(0), osc(1)] : [osc(0)], mix: { balance: mode === 1 && (l1 || l2) ? (l2 - l1) / Math.max(l1, l2) : -1 },
      pitch: { lfo1: u(d[a + 14]), target: 'osc1+2', envDepth: s8(d[a + 15]) / 128, env: { attack: u(d[a + 19]), decay: u(d[a + 21]) } },
      filter: { type: 'lpf', cutoff: u(d[a + 29]), resonance: u(d[a + 35]), keyTrack: s8(d[a + 32]) / 128, envDepth: s8(d[a + 37]) / 128, lfo2: u(d[a + 28]), env: eg(41) },
      amp: { level: u(Math.max(l1, mode === 1 ? l2 : 0)), env: eg(62), pan: panOf(d[a + 69]), ...(d[a + 53] ? { tremolo: { depth: u(d[a + 53]), rate: u(d[a + 50]) } } : {}) },
      lfo: [lfo(10), { ...lfo(24), target: 'filter' }], velocity: { on: true, depths: { level: s8(d[a + 59]) / 128 } }, ...(mode === 2 ? { drums: true } : {}), extra: own('program', d, 10),
    };
  }
  function soundFor(o, i, r, choices) {
    const id = String(o.wave || 'saw');
    const rom = /^rom:(.*)$/.exec(id)?.[1];
    if (rom) { const n = nearestName(rom, MULTISOUNDS); if (n >= 0) { const same = MULTISOUNDS[n] === rom; r[same ? 'mapped' : 'approximated'].push(`OSC ${i} ${rom}${same ? '' : ` → ${MULTISOUNDS[n]}`}`); return n; } }
    const pw = o.pulseWidth ?? 0.25;
    const name = id === 'pulse' ? (pw < 0.06 ? 'Pulse 4%' : pw < 0.17 ? 'Pulse 8%' : pw > 0.4 && pw < 0.6 ? 'Square' : 'Pulse 25%') : SYNTH.find(([, w]) => w === id)?.[0];
    if (name) { r.mapped.push(`OSC ${i} ${name}`); return MULTISOUNDS.indexOf(name); }
    const near = MULTISOUNDS.indexOf(NEAR[id] ?? 'Saw');
    r.approximated.push(`OSC ${i} ${rom ?? id} → ${MULTISOUNDS[near]}`);
    choices.push(featureChoice(`OSC ${i} wave`, 'osc-wave', id, SYNTH.map(([n]) => [MULTISOUNDS.indexOf(n), n]), near, { param: `o${i}p0` }));
    return near;
  }
  function programFromCommon(c, base) {
    const same = whole(c, 'program', 'program');
    if (same) return same;
    const r = emptyReport();
    const choices = [];
    const d = start(base, 'program', I.initProgram);
    let oscs = (c?.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs = [{ wave: 'saw' }];
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    const use = oscs.slice(0, 2);
    const kit = /^drum-kit:(\d+)$/.exec(use[0].wave || '');
    d[10] = kit ? 2 : use.length > 1 ? 1 : 0;
    const a = c?.amp || {};
    const f = c?.filter || {};
    const p = c?.pitch || {};
    const balance = use.length > 1 ? c?.mix?.balance ?? 0 : -1;
    const [l1, l2] = c?.lfo || [];
    const lfoInto = (at, l, depth) => { if (!l) return; if (l.wave) d[at] = LFO_TO[l.wave] ?? 0; if (num(l.rate)) d[at + 1] = to(l.rate); if (num(l.fade)) d[at + 2] = to(l.fade); if (num(depth)) d[at + 4] = to(Math.min(1, Math.abs(depth))); };
    const egInto = (at, e, sign, filter) => {
      const s = e.sustain ?? 1;
      const level = (v) => (filter ? both(sign * v) : to(v));
      d.set([to(e.attack ?? 0), level(1), to(e.decay ?? 0), level(s), 0, level(s), to(e.release ?? 0)], at);
      if (filter) d[at + 7] = 0;
    };
    // both oscillators' settings, so that DOUBLE plays them alike
    for (const o of [0, 1]) {
      const at = P.OSC + P.OSC2 * o;
      const x = use[o] ?? use[0];
      if (o < use.length) {
        const n = kit ? clamp(Number(kit[1]) - 1, 0, KITS.length - 1) : soundFor(x, o + 1, r, choices);
        d[at] = n >> 8; d[at + 1] = n & 255;
        const semis = num(x.coarse) ? x.coarse : x.coarse === 'wide+' ? 12 : typeof x.coarse === 'string' ? -12 : 0;
        const octave = clamp(Math.trunc(semis / 12), -2, 1);
        d[at + 2] = (12 * octave) & 255; d[at + 4] = clamp(semis - 12 * octave, -12, 12) & 255;
        if (Math.abs(semis - 12 * octave) > 12) r.approximated.push(`OSC ${o + 1} ${semis} semitones → ${12 * octave + clamp(semis - 12 * octave, -12, 12)}`);
        d[at + 5] = clamp(x.fine ?? 0, -99, 99) & 255;
        const part = o ? (balance < 0 ? 1 + balance : 1) : balance > 0 ? 1 - balance : 1;
        d[at + 3] = to((a.level ?? 1) * (x.level ?? 1) * part);
        r.mapped.push(`OSC ${o + 1} level, octave and tuning`);
        if (x.sync) r.dropped.push('Oscillator sync');
      }
      lfoInto(at + 10, l1, p.lfo1); lfoInto(at + 24, f.lfo2 ? l2 : f.lfo1 ? l1 : null, f.lfo2 || f.lfo1);
      if (p.target === 'osc2' && !o) d[at + 14] = 0;
      if (p.target === 'osc1' && o) d[at + 14] = 0;
      if (p.envDepth) { d[at + 15] = both(p.envDepth); d.set([0, to(p.env?.attack ?? 0), 127, to(p.env?.decay ?? 0), 0, 0], at + 18); }
      if (num(f.cutoff)) d[at + 29] = to(f.cutoff);
      if (num(f.resonance)) d[at + 35] = to(f.resonance);
      if (num(f.keyTrack)) { d[at + 32] = both(f.keyTrack); d[at + 31] = f.keyTrack ? 3 : 0; }
      if (num(f.envDepth)) d[at + 37] = both(Math.abs(f.envDepth));
      if (f.env) egInto(at + 41, f.env, (f.envDepth ?? 0) < 0 ? -1 : 1, true);
      if (a.env) egInto(at + 62, a.env, 1, false);
      if (num(a.pan)) d[at + 69] = panTo(a.pan);
      const level = c?.velocity?.depths?.level ?? c?.velocity?.depths?.amp;
      if (num(level)) d[at + 59] = both(c.velocity.on === false ? 0 : level);
      if (num(a.tremolo?.depth)) { d[at + 53] = to(a.tremolo.depth); d[at + 50] = to(a.tremolo.rate ?? 0.5); }
    }
    for (const [has, what] of [[p.lfo1, 'LFO 1 to pitch'], [p.envDepth, 'Pitch EG'], [num(f.cutoff), 'VDF cutoff'], [f.env, 'VDF EG'], [a.env, 'VDA EG'], [f.lfo1 || f.lfo2, 'VDF LFO'], [num(a.pan), 'Pan'], [num(c?.velocity?.depths?.level), 'Level by velocity']]) if (has) r.mapped.push(what);
    if (kit) r.approximated.push('Drum kit: choose one of this unit\'s kits');
    if (f.resonance > 0.05) r.approximated.push('Resonance → Color');
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`);
    const v = c?.voice || {};
    if (v.mode && v.mode !== 'poly') r.dropped.push(`Voices ${v.mode} (a part has MONO/POLY)`);
    if (v.portamento?.on) r.dropped.push('Portamento (a setting of the part)');
    if (num(v.bendUp) || num(v.bendDown)) r.dropped.push('Pitch bend range (a setting of the part)');
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    if (p.lfo2) r.dropped.push('Pitch by LFO 2');
    if (a.lfo1 || a.lfo2) r.dropped.push('Level by LFO');
    if (c?.effects && Object.keys(c.effects).length) r.dropped.push('Effects (a program only names one of the effect banks)');
    if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------------ combinations and multis
  /** Where a part's values are: the bytes of a timbre and of a part of the multi. */
  const FORM = {
    combi: { n: P.TIMBRES, at: P.timbreAt, level: 3, pan: 4, rev: 5, cho: 6, low: 7, high: 8, velLow: 9, velHigh: 10, transpose: 11, fine: 12, init: I.initCombi, what: 'combination' },
    multi: { n: MULTI.parts, at: P.partAt, level: 10, pan: 14, rev: 20, cho: 19, low: 15, high: 16, velLow: 90, velHigh: 91, transpose: 8, fine: 9, init: I.initMulti, what: 'multi' },
  };
  function partsToCommon(kind, d) {
    const F = FORM[kind];
    const parts = P.list(F.n, (i) => {
      const a = F.at(i);
      const bank = P.bankOf(d[a], d[a + 1]);
      return {
        on: kind === 'combi' ? !!(d[a + 13] & 1) : d[a + 3] < 32, channel: kind === 'combi' ? 0 : d[a + 3] & 15, bank: P.BANKS[bank].label, program: d[a + 2], name: P.BANKS[bank].names?.[d[a + 2]] ?? '', level: u(d[a + F.level]), pan: panOf(d[a + F.pan]),
        transpose: s8(d[a + F.transpose]), fine: s8(d[a + F.fine]), low: d[a + F.low], high: d[a + F.high], velLow: d[a + F.velLow], velHigh: d[a + F.velHigh],
      };
    });
    const on = parts.filter((p) => p.on);
    const keyMode = kind === 'multi' ? 'multi' : on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    return { model: COMMON_MODEL, kind: kind === 'combi' ? 'combination' : 'performance', keyMode, parts, ...(kind === 'multi' ? { effects: effectsOf(d, MULTI.effect + P.FX) } : {}), extra: own(kind, d, kind === 'combi' ? 10 : 0) };
  }
  function partsFromCommon(kind, c, base) {
    const F = FORM[kind];
    const same = whole(c, kind, F.what);
    if (same) return same;
    const r = emptyReport();
    const d = start(base, kind, F.init);
    const parts = (c?.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > F.n) r.dropped.push(`${parts.length - F.n} part(s) beyond ${F.n}`);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c?.keyMode);
    if (parts.length) for (let i = parts.length; i < F.n; i++) { const a = F.at(i); if (kind === 'combi') d[a + 13] &= ~1; else d[a + 3] = 32; }
    parts.slice(0, F.n).forEach((p, i) => {
      const a = F.at(i);
      if (kind === 'combi') d[a + 13] |= 1; else d[a + 3] = layered ? p.channel ?? 0 : Number.isInteger(p.channel) ? p.channel & 15 : i;
      const set = (k, v) => { if (num(v)) d[a + F[k]] = v & 255; };
      set('level', num(p.level) ? to(p.level) : null); set('pan', num(p.pan) ? panTo(p.pan) : null); set('transpose', num(p.transpose) ? clamp(p.transpose, -24, 24) : null); set('fine', num(p.fine) ? clamp(p.fine, -50, 50) : null);
      set('low', clamp(p.low ?? 0, 0, 127)); set('high', clamp(p.high ?? 127, 0, 127)); set('velLow', clamp(p.velLow ?? 1, 1, 127)); set('velHigh', clamp(p.velHigh ?? 127, 1, 127));
      if (Math.abs(p.transpose ?? 0) > 24) r.approximated.push(`Part ${i + 1} transpose → 24 semitones`);
    });
    if (c?.keyMode === 'split' && num(c.splitPoint) && parts.length > 1 && parts.every((p) => !(p.low > 0) && !(p.high < 127))) { d[F.at(0) + F.low] = c.splitPoint; d[F.at(1) + F.high] = c.splitPoint - 1; r.mapped.push('Split point'); }
    if (parts.length) { r.mapped.push('Parts: level, pan, transpose, detune, key and velocity zones'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not apply)'); }
    if (c?.effects && Object.keys(c.effects).length) { if (kind === 'multi') effectsInto(d, MULTI.effect + P.FX, c.effects, r); else r.dropped.push('Effects (a combination only names one of the effect banks)'); }
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ drum kits
  function kitToCommon(d) {
    const notes = P.list(P.KIT_KEYS[1] - P.KIT_KEYS[0] + 1, (i) => {
      const a = 14 * i;
      return { note: P.KIT_KEYS[0] + i, wave: `rom:${P.drumSound(d, a)}`, coarse: s8(d[a + 2]), fine: s8(d[a + 3]), level: u(d[a + 4]), pan: panOf(d[a + 11]), muteGroup: d[a + 5], env: { decay: (s8(d[a + 10]) + 64) / 127 }, on: !!(d[a + 6] & 1) && d[a + 4] > 0 };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes: notes.filter((x) => x.on).map(({ on: _on, ...x }) => x), extra: own('kit', d, 0) };
  }
  function kitFromCommon(c, base) {
    const same = whole(c, 'kit', 'drum kit');
    if (same) return same;
    const r = emptyReport();
    const d = start(base, 'kit', I.initKit);
    const notes = (c?.notes || []).filter((x) => Number.isInteger(x?.note));
    const [lo, hi] = P.KIT_KEYS;
    if (notes.length) for (let n = lo; n <= hi; n++) d[P.drumAt(n) + 4] = 0; // the other keys are silent
    let done = 0;
    for (const x of notes) {
      if (x.note < lo || x.note > hi) { r.dropped.push(`Key ${x.note} (a kit has ${lo}-${hi})`); continue; }
      const name = /^rom:(.*)$/.exec(String(x.wave || ''))?.[1];
      const near = name ? nearestName(name, DRUM_SOUNDS) : -1;
      if (near < 0) { r.dropped.push(`Key ${x.note}: ${name || 'its sound'} (no similar drum sound)`); continue; }
      if (DRUM_SOUNDS[near] !== name) r.approximated.push(`Key ${x.note}: ${name} → ${DRUM_SOUNDS[near]}`);
      const a = P.drumAt(x.note);
      d.set([near >> 8, near & 255, clamp(x.coarse ?? 0, -64, 63) & 255, clamp(x.fine ?? 0, -64, 63) & 255, to(x.level ?? 0.8), clamp(x.muteGroup ?? 0, 0, 127), 5], a);
      d[a + 10] = clamp(127 * (x.env?.decay ?? 0.504) - 64, -64, 63) & 255; d[a + 11] = panTo(x.pan ?? 0);
      done++;
    }
    if (done) r.mapped.push(`${done} keys: drum sample, tune, level, decay, pan, group`);
    return { data: d, report: tidy(r) };
  }
  return {
    programToCommon, programFromCommon, kitToCommon, kitFromCommon, effectToCommon, effectFromCommon,
    combiToCommon: (d) => partsToCommon('combi', d), combiFromCommon: (c, base) => partsFromCommon('combi', c, base), multiToCommon: (d) => partsToCommon('multi', d), multiFromCommon: (c, base) => partsFromCommon('multi', c, base),
  };
}
