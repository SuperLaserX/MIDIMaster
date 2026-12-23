// Korg X5 family programs, combinations, multis and drum kits <-> the shared model (core/mainlib/common.js).
//
// A program plays one or two oscillators (SINGLE, DOUBLE; DRUMS plays a drum kit), each a multisound with a low-pass filter
// without resonance (VDF, an 8-stage EG), a level (VDA, a 7-stage EG) and a pitch MG of its own; a pitch EG and a VDF MG serve
// both. The shared model takes oscillator 1's filter, level and pitch MG (LFO 1) and the VDF MG (LFO 2). An 8-stage EG reads as
// ADSR: decay and slope as decay. The whole record stays in `extra`, so the family's own models exchange it unchanged.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, featureChoice } from './translate-helpers.js';
import { SIZE } from './korg-ai2-codec.js';
import * as F from './korg-ai2-fx.js';
import * as P from './korg-ai2-params.js';
import * as I from './korg-ai2-init.js';
import * as X5_NAMES from './korg-ai2-data.js';

const { EFFECTS } = X5_NAMES;

const FAMILY = 'korg-ai2';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
/** Multisounds that are plain synth waves, by the shared names; pw: pulse width. */
const SYNTH = [['Saw', 'saw'], ['Square', 'square', 0.5], ['Pulse 25%', 'pulse', 0.25], ['Pulse 8%', 'pulse', 0.08], ['Pulse 4%', 'pulse', 0.04], ['Sine', 'sine'], ['Syn Sine', 'sine'], ['WhiteNoise', 'noise']];
const NEAR = { supersaw: 'Saw', 'double-saw': 'Saw', 'hq-saw': 'Saw', 'la-saw': 'Saw', ramp: 'Ramp', juno: 'Saw', 'hq-square': 'Square', 'la-square': 'Square', triangle: 'Sine', 'triangle-mod': 'Sine' };
const WAVES = ['triangle', 'saw', 'saw-down', 'square', 'random', 'square'];
const WAVE_TO = { triangle: 0, saw: 1, 'saw-up': 1, 'saw-down': 2, square: 3, 'sample-hold': 4, random: 4 };
const KINDS = [null, ...Array(12).fill('reverb'), ...Array(6).fill('delay'), ...Array(6).fill('chorus'), 'flanger', 'flanger', 'flanger', 'eq', 'eq', 'distortion', 'distortion', 'phaser', 'phaser', 'rotary', 'tremolo', 'tremolo', 'eq', 'chorus', 'flanger',
  ...Array(8).fill('delay')];
const SECOND = { 38: 'delay', 39: 'delay', 40: 'reverb', 41: 'reverb', 42: 'chorus', 43: 'flanger', 44: 'distortion', 45: 'distortion', 46: 'phaser', 47: 'rotary' };
const slotOf = (kind) => (kind === 'reverb' || kind === 'delay' ? kind : 'modulation');

function effectType(kind, e) {
  const n = String(e.type || '').toUpperCase();
  const exact = EFFECTS.findIndex((x, i) => i && x.toUpperCase() === n);
  if (exact > 0) return { type: exact, exact: true };
  const type = {
    reverb: /ROOM/.test(n) ? 4 : /STAGE/.test(n) ? 6 : /EARLY|E\.?R\b/.test(n) ? 10 : /PLATE/.test(n) ? 8 : /SPRING/.test(n) ? 9 : 1,
    delay: /CROSS|PAN|PING/.test(n) ? 14 : /TAP/.test(n) ? 16 : 13, chorus: /ENSEMBLE|SYMPH/.test(n) ? 24 : 19, flanger: 25, phaser: 32, tremolo: /PAN/.test(n) ? 35 : 36, rotary: 34, distortion: /OVER|DRIVE/.test(n) ? 31 : 30, eq: /EXCIT/.test(n) ? 28 : /ENHAN/.test(n) ? 29 : 37,
  }[kind];
  return type ? { type, exact: false } : null;
}

/** names: the unit's own sounds (korg-03rw-translate.js works on records in the X5's form, with the 03R/W's sound numbers). */
export function translators(S = P.series(), unitName = 'X5DR', { MULTISOUNDS, DRUM_SOUNDS, G_PROGRAMS } = X5_NAMES) {
  const V = S.V;
  const sounds = MULTISOUNDS.slice(0, V.sounds);
  const drums = DRUM_SOUNDS.slice(0, V.drums);
  const own = (kind, d) => ({ family: FAMILY, model: unitName, [kind]: toBase64(d), match: hashBytes(d.subarray(kind === 'program' || kind === 'combi' ? 10 : 0)) });
  const finder = (params) => { const m = new Map(params.map((p) => [`${p.section}|${p.group}|${p.label}`, p])); return (s, g, l) => { const p = m.get(`${s}|${g}|${l}`); if (!p) throw new Error(`no parameter ${s} ${g} ${l}`); return p; }; };
  const PP = finder(S.PROGRAM_PARAMS);

  /** The sounds a smaller unit lacks, replaced by the nearest it has. */
  function fit(d, r) {
    if (d[10] === 2) return;
    for (const [o, at] of [[1, 12], [2, 15]]) {
      if (o === 2 && d[10] !== 1) continue;
      const v = d[at] | (d[at + 1] << 8);
      if (v < sounds.length) continue;
      const near = Math.max(0, nearestName(MULTISOUNDS[v] ?? '', sounds));
      d[at] = near & 255; d[at + 1] = near >> 8;
      r.approximated.push(`OSC ${o} ${MULTISOUNDS[v] ?? v} \u2192 ${sounds[near]} (not on this unit)`);
    }
  }
  /** A kit's (or both kits') drum sounds this unit lacks, replaced by the nearest it has; report: what changed. */
  function fitKit(d, report = []) {
    for (let at = 0; at < d.length; at += 7) {
      const v = d[at];
      if (v <= V.drums) continue;
      const near = nearestName(DRUM_SOUNDS[v - 1] ?? '', drums);
      d[at] = near + 1;
      report.push(`#${(at / 7) % P.KIT_COUNT} ${P.drumName(v)} \u2192 ${P.drumName(near + 1)} (not on this unit)`);
    }
    return d;
  }
  /** The family's own record, taken whole. */
  function whole(c, kind, size, what) {
    if (c?.extra?.family !== FAMILY || !c.extra[kind]) return null;
    const src = fromBase64(c.extra[kind]);
    if (src.length !== size) return null;
    const d = Uint8Array.from(src);
    const r = emptyReport();
    r.mapped.push(`The whole ${what} (the same series)`);
    r.approximated.push(...(c.extra.approximated ?? []));
    if (kind === 'program') fit(d, r);
    if (kind === 'kit') fitKit(d, r.approximated);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ effects
  function effectsOf(d, at) {
    const out = {};
    for (const e of [0, 1]) {
      const p = F.place(at, e);
      const type = d[p.type];
      if (!type || !((d[at + 8] >> p.on) & 3)) continue;
      const kind = KINDS[type];
      const level = d[p.balance] / 100;
      if (!level && !SECOND[type]) continue;
      if (level) out[slotOf(kind)] ??= { type: EFFECTS[type], level };
      if (SECOND[type]) out[slotOf(SECOND[type])] ??= { type: `${EFFECTS[type]}`, level: d[p.balance + 1] / 100 };
    }
    return out;
  }
  function effectsInto(d, at, fx, r) {
    const want = [];
    const seen = new Set();
    for (const [slot, e] of Object.entries(fx || {})) {
      if (!e || !e.type || !(e.level > 0) || seen.has(e.type)) continue;
      let kind = slot === 'modulation' ? effectKind(e.type) : slot;
      if (kind === 'other') kind = 'chorus';
      const t = effectType(kind, e);
      if (!t) { r.dropped.push(`Effect ${e.type}`); continue; }
      if (t.exact) seen.add(e.type);
      want.push({ ...t, slot, level: e.level, name: e.type });
    }
    F.initFx(d, at);
    // two effects: the modulation first, the reverb last; a delay takes the free one or joins the reverb
    const of = (s) => want.find((w) => w.slot === s);
    let use = [of('modulation'), of('delay'), of('reverb')].filter(Boolean);
    if (use.length > 2) {
      const [mod, dly, rev] = use;
      const type = /ROOM/i.test(rev.name) ? 41 : 40;
      use = [mod, { type, exact: false, level: dly.level, second: rev.level, name: `${dly.name} and ${rev.name}` }];
    }
    if (use.length > 1 && !F.fits(use[0].type, use[1].type)) use = use.map((w) => (w.type === 24 ? { ...w, type: 19, exact: false } : w));
    use.forEach((w, e) => {
      F.setType(d, at, e, w.type);
      const p = F.place(at, e);
      d[p.balance] = clamp(w.level * 100, 0, 100);
      if (!F.halves(w.type)) d[p.balance + 1] = d[p.balance]; else if (num(w.second)) d[p.balance + 1] = clamp(w.second * 100, 0, 100);
      (w.exact ? r.mapped : r.approximated).push(w.exact ? `Effect ${EFFECTS[w.type]}` : `Effect ${w.name} \u2192 ${EFFECTS[w.type]}`);
    });
    if (use.length) r.approximated.push('Effect values at this unit\'s starting values for each type');
  }

  // ------------------------------------------------------------------ program
  function programToCommon(d) {
    const g = (s, grp, l) => readParam(d, PP(s, grp, l));
    const mode = d[10];
    const osc = (o) => {
      const s = `osc${o}`;
      const name = MULTISOUNDS[g(s, 'Oscillator', 'Multisound')] ?? '';
      const synth = SYNTH.find(([n]) => n === name);
      return {
        wave: mode === 2 ? `drum-kit:${d[12] + 1}` : synth ? synth[1] : `rom:${name}`, ...(synth?.[2] ? { pulseWidth: synth[2] } : {}),
        coarse: 12 * g(s, 'Oscillator', 'Octave') + (o === 2 ? g(s, 'Oscillator', 'Interval') : 0), fine: o === 2 ? g(s, 'Oscillator', 'Detune') : 0, level: g(s, 'Oscillator', 'Level') / 99,
      };
    };
    const [l1, l2] = [d[65], d[65 + P.OSC2]];
    const eg = (card) => {
      const e = (l) => g('osc1', card, l);
      return { attack: e('Attack Time') / 99, decay: Math.min(1, (e('Decay Time') + e('Slope Time')) / 198), sustain: Math.max(0, e('Sustain Level')) / 99, release: e('Release Time') / 99 };
    };
    const bend = Math.abs(g('common', 'Joystick', 'Left/Right: Pitch Bend'));
    const fmg = (d[29] >> 5) & 3;
    const mg = (l) => g('osc1', 'Pitch MG', l);
    const pan = g('osc1', 'Output', 'Pan');
    return {
      model: COMMON_MODEL, kind: 'program', voice: { mode: d[11] & 1 ? 'mono' : 'poly', bendUp: bend, bendDown: bend },
      osc: mode === 1 ? [osc(1), osc(2)] : [osc(1)], mix: { balance: mode === 1 && (l1 || l2) ? (l2 - l1) / Math.max(l1, l2) : -1 },
      pitch: { lfo1: mg('Intensity') / 99, target: 'osc1+2', envDepth: g('osc1', 'Oscillator', 'Pitch EG Intensity') / 99, env: { attack: d[22] / 99, decay: d[24] / 99 } },
      filter: { type: 'lpf', cutoff: d[50] / 99, resonance: d[83] / 99, keyTrack: g('osc1', 'VDF by keyboard', 'Intensity') / 99, envDepth: d[53] / 99, lfo2: fmg ? d[32] / 99 : 0, env: eg('VDF EG') },
      amp: { level: Math.max(l1, mode === 1 ? l2 : 0) / 99, env: eg('VDA EG'), pan: pan < 0 ? 'off' : clamp((100 * (pan - 15)) / 15, -100, 100) / 100 },
      lfo: [{ wave: WAVES[d[41] & 7] ?? 'triangle', rate: mg('Frequency') / 99, fade: mg('Delay') / 99 }, { wave: WAVES[d[29] & 7] ?? 'triangle', rate: d[30] / 99, fade: d[31] / 99, target: 'filter' }],
      velocity: { on: true, depths: { level: g('osc1', 'VDA by velocity', 'Amplitude') / 99 } }, effects: effectsOf(d, P.PROGRAM_FX), ...(mode === 2 ? { drums: true } : {}), extra: own('program', d),
    };
  }

  function soundFor(o, i, r, choices) {
    const id = String(o.wave || 'saw');
    const rom = /^rom:(.*)$/.exec(id)?.[1];
    if (rom) {
      const near = nearestName(rom, sounds);
      if (near >= 0) { (sounds[near] === rom ? r.mapped : r.approximated).push(sounds[near] === rom ? `OSC ${i} ${rom}` : `OSC ${i} ${rom} \u2192 ${sounds[near]}`); return near; }
    }
    const pw = o.pulseWidth ?? 0.25;
    const name = id === 'pulse' ? (pw < 0.06 ? 'Pulse 4%' : pw < 0.17 ? 'Pulse 8%' : pw > 0.4 && pw < 0.6 ? 'Square' : 'Pulse 25%') : SYNTH.find(([n, w]) => w === id && sounds.includes(n))?.[0];
    if (name) { r.mapped.push(`OSC ${i} ${name}`); return sounds.indexOf(name); }
    const wanted = NEAR[id] ?? (id === 'noise' ? 'BrushNoise' : 'Saw');
    const near = [wanted, id === 'noise' ? 'Hi Hat NT' : 'Saw'].find((n) => sounds.includes(n)) ?? 'Saw';
    const at = sounds.indexOf(near);
    r.approximated.push(`OSC ${i} ${rom ?? id} \u2192 ${near}`);
    const options = SYNTH.filter(([n]) => sounds.includes(n)).map(([n]) => [sounds.indexOf(n), n]);
    if (!options.some(([v]) => v === at)) options.push([at, near]);
    choices.push(featureChoice(`OSC ${i} wave`, 'osc-wave', id, options, at, { param: PP(`osc${i}`, 'Oscillator', 'Multisound').key }));
    return at;
  }
  function programFromCommon(c, base) {
    const same = whole(c, 'program', SIZE.program, 'program');
    if (same) return same;
    const r = emptyReport();
    const choices = [];
    const d = Uint8Array.from(base?.length === SIZE.program ? base : I.initProgram());
    const set = (s, grp, l, v, what) => { if (!num(v)) return; writeParam(d, PP(s, grp, l), Math.round(v)); if (what) r.mapped.push(what); };
    const both = (grp, l, v, what) => { set('osc1', grp, l, v, what); set('osc2', grp, l, v); };
    let oscs = (c?.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs = [{ wave: 'saw' }];
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    const pair = oscs.slice(0, 2);
    const kit = /^drum-kit:(\d+)$/.exec(pair[0].wave || '');
    d[10] = kit ? 2 : pair.length > 1 ? 1 : 0;
    if (kit) { d[12] = clamp(Number(kit[1]) - 1, 0, 1); d[13] = 0; r.approximated.push('Drum kit: choose one of this unit\'s kits'); }
    const a = c?.amp || {};
    const balance = pair.length > 1 ? c?.mix?.balance ?? 0 : -1;
    pair.forEach((o, k) => {
      const s = `osc${k + 1}`;
      if (!kit) set(s, 'Oscillator', 'Multisound', soundFor(o, k + 1, r, choices));
      const semis = num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 12 : typeof o.coarse === 'string' ? -12 : 0;
      const octave = clamp(k ? Math.trunc(semis / 12) : semis / 12, -2, 1);
      set(s, 'Oscillator', 'Octave', octave, `OSC ${k + 1} octave`);
      const rest = semis - 12 * octave;
      if (k) { set(s, 'Oscillator', 'Interval', clamp(rest, -12, 12)); set(s, 'Oscillator', 'Detune', clamp((o.fine || 0) - (pair[0].fine || 0), -50, 50), 'OSC 2 interval and detune'); }
      if (Math.abs(rest) > (k ? 12 : 0)) r.approximated.push(`OSC ${k + 1} ${semis} semitones \u2192 ${12 * octave}`);
      if (o.sync) r.dropped.push('Oscillator sync');
      const part = k ? (balance < 0 ? 1 + balance : 1) : balance > 0 ? 1 - balance : 1;
      set(s, 'Oscillator', 'Level', 99 * (a.level ?? 1) * (o.level ?? 1) * part, `OSC ${k + 1} level`);
    });
    const v = c?.voice || {};
    if (v.mode) { d[11] = (d[11] & ~1) | (v.mode === 'mono' || v.mode === 'legato' ? 1 : 0); (v.mode === 'poly' || v.mode === 'mono' ? r.mapped : r.approximated).push(`Voices ${v.mode}${v.mode === 'legato' ? ' \u2192 MONO' : v.mode === 'unison' ? ' \u2192 POLY' : ''}`); }
    if (num(v.bendUp) || num(v.bendDown)) { set('common', 'Joystick', 'Left/Right: Pitch Bend', clamp(Math.max(v.bendUp ?? 0, v.bendDown ?? 0), 0, 12), 'Pitch bend'); if (num(v.bendUp) && num(v.bendDown) && v.bendUp !== v.bendDown) r.approximated.push('Bend up and down \u2192 one range'); }
    if (v.portamento?.on) r.dropped.push('Portamento');
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    const p = c?.pitch || {};
    const [l1, l2] = c?.lfo || [];
    const waveOf = (l, k) => { if (!l?.wave) return null; const w = WAVE_TO[l.wave]; (w === undefined ? r.approximated : r.mapped).push(w === undefined ? `LFO ${k} ${l.wave} \u2192 TRI` : `LFO ${k} ${l.wave}`); return w ?? 0; };
    const w1 = waveOf(l1, 1);
    if (l1 || p.lfo1) {
      both('Pitch MG', 'Waveform', w1); both('Pitch MG', 'Frequency', num(l1?.rate) ? 99 * l1.rate : null, 'LFO 1 rate'); both('Pitch MG', 'Delay', num(l1?.fade) ? 99 * l1.fade : null);
      const depth = 99 * Math.min(1, Math.abs(p.lfo1 ?? 0));
      set('osc1', 'Pitch MG', 'Intensity', p.target === 'osc2' ? 0 : depth, 'LFO 1 to pitch'); set('osc2', 'Pitch MG', 'Intensity', p.target === 'osc1' ? 0 : depth);
    }
    if (p.lfo2) r.dropped.push('Pitch by LFO 2');
    if (p.envDepth) {
      both('Oscillator', 'Pitch EG Intensity', 99 * p.envDepth, 'Pitch envelope');
      for (const [l, x] of [['Start Level', 0], ['Attack Time', 99 * (p.env?.attack ?? 0)], ['Attack Level', 99], ['Decay Time', 99 * (p.env?.decay ?? 0)], ['Release Time', 0], ['Release Level', 0]]) set('common', 'Pitch EG', l, x);
    }
    const f = c?.filter || {};
    const eg = (card, e, sign = 1) => {
      const at = (l, x) => both(card, l, x);
      const sustain = 99 * (e.sustain ?? 1);
      at('Attack Time', 99 * (e.attack ?? 0)); at('Attack Level', 99 * sign); at('Decay Time', 99 * (e.decay ?? 0)); at('Break Point', sustain * sign); at('Slope Time', 0); at('Sustain Level', sustain * sign); at('Release Time', 99 * (e.release ?? 0));
    };
    if (num(f.cutoff)) both('VDF', 'Cutoff', 99 * f.cutoff, 'VDF cutoff');
    if (num(f.resonance)) { both('VDF', 'Color Intensity', 99 * f.resonance); if (f.resonance > 0.05) r.approximated.push('Resonance \u2192 Color'); }
    if (num(f.keyTrack)) both('VDF by keyboard', 'Intensity', clamp(99 * f.keyTrack, -99, 99), 'VDF by keyboard');
    if (num(f.envDepth)) both('VDF', 'EG Intensity', 99 * Math.abs(f.envDepth), 'VDF EG intensity');
    if (f.env) { eg('VDF EG', f.env, (f.envDepth ?? 0) < 0 ? -1 : 1); both('VDF EG', 'Release Level', 0); r.mapped.push('VDF EG'); }
    if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} \u2192 low pass`);
    const fl = f.lfo2 ? l2 : f.lfo1 ? l1 : null;
    if (f.lfo2 || f.lfo1) {
      const w = fl === l1 ? w1 : waveOf(fl, 2);
      set('common', 'VDF MG', 'Waveform', w); set('common', 'VDF MG', 'Oscillator', 3); set('common', 'VDF MG', 'Frequency', num(fl?.rate) ? 99 * fl.rate : null, 'VDF MG'); set('common', 'VDF MG', 'Delay', num(fl?.fade) ? 99 * fl.fade : null);
      set('common', 'VDF MG', 'Intensity', 99 * Math.min(1, Math.abs(f.lfo2 || f.lfo1)));
    }
    if (a.env) { eg('VDA EG', a.env); r.mapped.push('VDA EG'); }
    if (num(a.pan)) both('Output', 'Pan', clamp(15 + 15 * a.pan, 0, 30), 'Pan'); else if (a.pan && a.pan !== 'off') r.dropped.push(`Pan ${a.pan}`);
    if (a.lfo1 || a.lfo2) r.dropped.push('Level by LFO');
    const depths = c?.velocity?.depths || {};
    const level = depths.level ?? depths.amp;
    if (num(level)) both('VDA by velocity', 'Amplitude', c.velocity.on === false ? 0 : 99 * level, 'Level by velocity');
    if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c?.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c?.effects) effectsInto(d, P.PROGRAM_FX, c.effects, r);
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------------ combinations and the multi
  const PARTS = Object.fromEntries([['combi', S.COMBI_PARAMS], ['multi', S.MULTI_PARAMS]].map(([k, l]) => [k, new Map(l.filter((p) => p.part !== undefined).map((p) => [`${p.part}|${p.label}`, p]))]));
  const START = { combi: I.initCombi, multi: I.initMulti };
  function partsToCommon(kind, d) {
    const L = P.LAYOUT[kind];
    const parts = Array.from({ length: L.parts }, (_, t) => {
      const g = (l) => readParam(d, PARTS[kind].get(`${t}|${l}`));
      const prog = g('Program');
      const pan = g('Pan');
      return {
        on: !!prog, channel: g('Channel'), ...(prog > 100 ? { bank: 'G', program: prog - 101, name: G_PROGRAMS[prog - 101] } : { bank: 'A', program: Math.max(0, prog - 1) }), level: g('Level') / 127, pan: pan < 0 || pan > 30 ? 0 : clamp((100 * (pan - 15)) / 15, -100, 100) / 100,
        transpose: g('Transpose'), fine: g('Detune'), low: g('Key Bottom'), high: g('Key Top'), velLow: g('Velocity Bottom'), velHigh: g('Velocity Top'),
      };
    });
    const on = parts.filter((p) => p.on);
    const one = kind === 'combi' && on.every((p) => p.channel === on[0]?.channel);
    const keyMode = !one ? 'multi' : on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    return { model: COMMON_MODEL, kind: kind === 'combi' ? 'combination' : 'performance', keyMode, parts, effects: effectsOf(d, L.fx), extra: own(kind, d) };
  }
  /** A multi as this unit can hold it: where each track plays the channel of its number, without zones and filters of its own. */
  function fitMulti(d, r = emptyReport()) {
    if (S.tracks) return d;
    const start = I.powerOnMulti();
    const out = Uint8Array.from(start);
    out.set(d.slice(0, 29));
    const used = new Set();
    let zones = false;
    for (let t = 0; t < 16; t++) { const a = P.partAt(P.LAYOUT.multi, t); P.writeProgram(out, a, 0); out[P.BEND_AT + t] = 2; }
    for (let t = 0; t < 16; t++) {
      const a = P.partAt(P.LAYOUT.multi, t);
      if (!P.readProgram(d, a)) continue;
      const to = d[a + 11] & 15;
      if (used.has(to)) { r.dropped.push(`Track ${t + 1} (channel ${to + 1} is taken: each channel has one track)`); continue; }
      used.add(to);
      const b = P.partAt(P.LAYOUT.multi, to);
      out.set(d.slice(a, a + 6), b); out[P.BEND_AT + to] = d[P.BEND_AT + t];
      out[b + 10] = (d[a + 10] & 0xc1) | (start[b + 10] & 0x3e); out[b + 11] = to;
      if (d[a + 6] < 127 || d[a + 7] > 0 || d[a + 8] < 127 || d[a + 9] > 1) zones = true;
    }
    if (zones) r.dropped.push('Key and velocity zones (the multi has none)');
    return out;
  }
  function partsFromCommon(kind, c, base) {
    const x = partsInto(kind, c, base);
    if (kind === 'multi' && x?.data && !S.tracks) { x.report ??= emptyReport(); x.data = fitMulti(x.data, x.report); }
    return x;
  }
  function partsInto(kind, c, base) {
    const L = P.LAYOUT[kind];
    const same = whole(c, kind, SIZE[kind], kind === 'combi' ? 'combination' : 'multi');
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === SIZE[kind] ? base : START[kind]());
    const other = kind === 'combi' ? 'multi' : 'combi';
    if (c?.extra?.family === FAMILY && c.extra[other]) {
      const src = fromBase64(c.extra[other]);
      const from = P.LAYOUT[other];
      if (kind === 'multi') d.set(I.initMulti());
      d.set(src.slice(from.fx, from.fx + 29), L.fx);
      for (let t = 0; t < 8; t++) d.set(src.slice(P.partAt(from, t), P.partAt(from, t) + 12), P.partAt(L, t));
      r.mapped.push('Effects and the first eight parts (the same series)');
      if (kind === 'combi') r.dropped.push('Tracks 9-16 and the bend ranges');
      return { data: d, report: tidy(r) };
    }
    const set = (t, l, v) => { const p = PARTS[kind].get(`${t}|${l}`); if (num(v) && p) writeParam(d, p, Math.round(v)); };
    const parts = (c?.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > L.parts) r.dropped.push(`${parts.length - L.parts} part(s) beyond ${L.parts}`);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c?.keyMode);
    if (parts.length) for (let t = parts.length; t < L.parts; t++) set(t, 'Program', 0);
    parts.slice(0, L.parts).forEach((p, t) => {
      if (!readParam(d, PARTS[kind].get(`${t}|Program`))) set(t, 'Program', 1);
      d.set([127, 0, 127, 1], P.partAt(L, t) + 6);
      set(t, 'Channel', layered ? (kind === 'combi' ? 0 : p.channel ?? 0) : Number.isInteger(p.channel) ? p.channel & 15 : t);
      set(t, 'Level', num(p.level) ? 127 * p.level : null); set(t, 'Pan', num(p.pan) ? 15 + 15 * p.pan : null); set(t, 'Transpose', num(p.transpose) ? clamp(p.transpose, -24, 24) : null); set(t, 'Detune', num(p.fine) ? clamp(p.fine, -50, 50) : null);
      if (Math.abs(p.transpose ?? 0) > 24) r.approximated.push(`Part ${t + 1} transpose \u2192 24 semitones`);
      set(t, 'Key Top', p.high); set(t, 'Key Bottom', p.low); set(t, 'Velocity Top', num(p.velHigh) ? Math.max(1, p.velHigh) : null); set(t, 'Velocity Bottom', num(p.velLow) ? Math.max(1, p.velLow) : null);
    });
    if (c?.keyMode === 'split' && num(c.splitPoint) && parts.length > 1 && parts.every((p) => !(p.low > 0) && !(p.high < 127))) { set(0, 'Key Bottom', c.splitPoint); set(1, 'Key Top', c.splitPoint - 1); r.mapped.push('Split point'); }
    if (parts.length) { r.mapped.push('Parts: channel, level, pan, transpose, detune, key and velocity zones'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not apply)'); }
    if (c?.effects) effectsInto(d, L.fx, c.effects, r);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ drum kits
  function kitToCommon(d) {
    const notes = [];
    for (let i = 0; i < P.KIT_COUNT; i++) {
      const [sound, note, pan, tune, level, decay] = d.slice(P.kitAt(i), P.kitAt(i) + 7);
      if (!sound) continue;
      const s8 = (v) => (v > 127 ? v - 256 : v);
      const at = pan & 31;
      notes.push({ note, wave: `rom:${DRUM_SOUNDS[sound - 1] ?? '?'}`, coarse: Math.trunc(s8(tune) / 10), fine: (s8(tune) % 10) * 10, level: (s8(level) + 99) / 198, pan: at === 31 ? 0 : clamp((100 * (at - 15)) / 15, -100, 100) / 100, muteGroup: pan >> 5, env: { decay: (s8(decay) + 99) / 198 } });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes: notes.sort((a, b) => a.note - b.note), extra: own('kit', d) };
  }
  function kitFromCommon(c, base) {
    const same = whole(c, 'kit', SIZE.kit, 'drum kit');
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === SIZE.kit ? base : I.initKit());
    const good = [];
    for (const x of (c?.notes || []).filter((q) => Number.isInteger(q?.note)).sort((a, b) => a.note - b.note)) {
      if (x.note < P.KIT_KEYS[0] || x.note > P.KIT_KEYS[1]) { r.dropped.push(`Key ${x.note} (a kit has 12-115)`); continue; }
      const name = /^rom:(.*)$/.exec(String(x.wave || ''))?.[1];
      const near = name ? nearestName(name, drums) : -1;
      if (near < 0) { r.dropped.push(`Key ${x.note}: ${name || 'its sound'} (no similar drum sound)`); continue; }
      if (drums[near] !== name) r.approximated.push(`Key ${x.note}: ${name} \u2192 ${drums[near]}`);
      good.push({ ...x, near });
    }
    if (good.length > P.KIT_COUNT) r.dropped.push(`${good.length - P.KIT_COUNT} key(s) beyond ${P.KIT_COUNT} drums`);
    const use = good.slice(0, P.KIT_COUNT);
    if (use.length) {
      const taken = new Set(use.map((x) => x.note));
      let free = P.KIT_KEYS[1];
      for (let i = 0; i < P.KIT_COUNT; i++) {
        const x = use[i];
        if (!x) { while (taken.has(free)) free--; taken.add(free); d.set([0, free, 15, 0, 0, 0, 0], P.kitAt(i)); continue; }
        const tune = clamp(10 * (x.coarse ?? 0) + (x.fine ?? 0) / 10, -120, 120);
        const pan = num(x.pan) ? clamp(15 + 15 * x.pan, 0, 30) : 15;
        d.set([x.near + 1, x.note, pan | (clamp(x.muteGroup ?? 0, 0, 7) << 5), tune & 255, clamp(198 * (x.level ?? 0.5) - 99, -99, 99) & 255, clamp(198 * (x.env?.decay ?? 0.5) - 99, -99, 99) & 255, 0x99], P.kitAt(i));
      }
      r.mapped.push(`${use.length} keys: drum sound, tune, level, decay, pan, group`);
    }
    return { data: d, report: tidy(r) };
  }
  return {
    fitKit, fitMulti, programToCommon, programFromCommon, kitToCommon, kitFromCommon,
    combiToCommon: (d) => partsToCommon('combi', d), combiFromCommon: (c, base) => partsFromCommon('combi', c, base), multiToCommon: (d) => partsToCommon('multi', d), multiFromCommon: (c, base) => partsFromCommon('multi', c, base),
  };
}
