// Korg Trinity series programs, combinations, multis and drum kits <-> the shared synth model (core/mainlib/common.js).
//
// A program is one or two ROM multisamples (Single / Double), each with its own two filters, amp and LFOs, or a drum kit; OSC 1's
// filter A, amp and LFOs are read as the voice's. Everything comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes } from './translate-helpers.js';
import { SIZE, slotName } from './korg-trinity-codec.js';
import * as F from './korg-trinity-fx.js';
import * as P from './korg-trinity-params.js';
import * as I from './korg-trinity-init.js';

export const FAMILY = 'korg-trinity';
const WAVES = { saw: 'Saw', square: 'Square', triangle: 'Triangle', sine: 'Sine', noise: '1 White Noise', pulse: 'Pulse-16%', supersaw: 'Detuned-Saw' };
const NEAR = { 'double-saw': 'Detuned-Saw', 'triangle-mod': 'Triangle', xmod: 'Sync Wave 1', feedback: 'Saw', ramp: 'Saw' };
const PLAIN = { ...Object.fromEntries(Object.entries(WAVES).map(([w, n]) => [n, w])), 'Saw-mg': 'saw', 'Saw-mg3c': 'saw', 'Saw-Chroma': 'saw', 'Square-mMG': 'square', 'Square-MG3': 'square', 'Square-JP': 'square', 'Square-OB': 'square', 'Triangle-MG3': 'triangle', 'Sine-JP': 'sine', 'Sine-01/W': 'sine', '2 White Noise': 'noise', Noise: 'noise', 'Pulse-2%': 'pulse', 'Pulse-5%': 'pulse', 'Pulse-8%': 'pulse', 'Pulse-33%': 'pulse', 'Pulse-40%': 'pulse' };
const LFO_OF = [...Array(4).fill('triangle'), 'saw', 'saw', 'saw-down', 'saw-down', 'square', 'square', 'sine', 'sine', 'triangle', ...Array(6).fill('sample-hold')];
const LFO_TO = { triangle: 0, saw: 4, 'saw-up': 4, 'saw-down': 6, square: 8, pulse: 8, sine: 10, 'sample-hold': 13, 'sample-glide': 16, random: 13 };
const TYPES = ['lpf', 'hpf', 'bpf', 'notch'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const KIT = /^korg-trinity-kit:(\d+)$/;

/** The translators of a unit's pages (P.series). */
export function translators(S) {
  const MS = S.V.samples;
  const DS = S.V.drums;
  const UNIT = S.V.trinity ? 'trinity' : 'tr-rack';
  const byName = new Map();
  for (const p of S.PROGRAM_PARAMS) if (!p.name) byName.set(`${p.section}|${p.group}|${p.label}`, p);
  const find = (s, g, l) => { const p = byName.get(`${s}|${g}|${l}`); if (!p) throw new Error(`Trinity program: no ${s} ${g} ${l}`); return p; };
  const own = (key, d) => ({ family: FAMILY, model: FAMILY, unit: UNIT, [key]: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(key === 'multi' ? 100 : 16, key === 'song' ? 540 : undefined)) });
  /** From the TR-Rack to the Trinity or back: samples and a program bank that only the other has. */
  function otherUnit(d, key, r) {
    const from = UNIT === 'trinity' ? P.TRRACK : P.TRINITY;
    const swap = (at, names, first, mine, write) => {
      if (!(d[at] & 0x70)) return;
      const n = first + (((d[at] & 15) << 8) | d[at + 1]);
      const near = UNIT === 'trinity' ? Math.max(0, nearestName(names[n] ?? '', mine)) : 0;
      const w = write(near); d[at] = (d[at] & 0x80) | (w >> 8); d[at + 1] = w & 255;
      r.approximated.push(`${names[n] ?? `Sample ${n}`} → ${mine[near]}`);
    };
    if (key === 'program' && (d[17] & 3) !== 2) for (const at of [31, 33, 31 + P.OSC2, 33 + P.OSC2]) swap(at, from.samples, P.FIRST_SET, S.V.samples.slice(0, P.FIRST_SET), P.toWord);
    if (key === 'kit') for (let k = 0; k < P.KIT_KEYS; k++) for (const at of [18 + 16 * k, 23 + 16 * k]) swap(at, from.drums, from.drumSet - 1, S.V.drums.slice(0, S.V.drumSet - 1), (n) => P.drumWord(n + 1));
    const L = P.LAYOUT[key];
    if (L && S.V.banks < 5) for (let t = 0; t < L.parts; t++) { const a = P.partAt(L, t) + 1; if ((d[a] & 7) === 4) { d[a] &= 0xf8; r.approximated.push(`${L.name} ${t + 1}: a program of bank S or M → bank A`); } }
  }
  const whole = (c, key, size, what) => {
    if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
    const src = fromBase64(c.extra[key]);
    if (src.length !== size) return null;
    const r = emptyReport(); r.mapped.push(`the whole ${what} (the same series)`);
    const d = Uint8Array.from(src);
    if ((c.extra.unit ?? 'tr-rack') !== UNIT) otherUnit(d, key, r);
    return { data: d, report: tidy(r) };
  };

  // ------------------------------------------------------------------ effects
  function effectsOf(d, slots, master) {
    const out = {};
    const put = (name, level) => {
      const kind = effectKind(name);
      const k = kind === 'reverb' || kind === 'delay' ? kind : 'modulation';
      out[out[k] ? 'insert' : k] ??= { type: name, level };
    };
    for (const at of slots) if (d[at + F.AT.size] & 3 && d[at + F.AT.flags] & 0x40) { const e = F.effectOf(d, at); if (e) put(e[0], 1); }
    for (const n of [0, 1]) { const m = F.master(master, n); const e = F.masterEffect(d, master, n); if (e && d[m.flags] & 0x40 && d[m.ret]) put(e[0], d[m.ret] / 127); }
    return out;
  }
  /** The effects of another instrument: a delay and a reverb in master effect 2, the first other one in insert slot `at` (null: left). */
  function effectsInto(d, fx, at, master, r) {
    const on = Object.values(fx || {}).filter((e) => e && (e.level ?? 0) > 0);
    if (at !== null) F.setSize(d, at, 0);
    const m = F.master(master, 1);
    d[m.ret] = 0;
    let send = 0;
    let used = false;
    for (const e of on) {
      const name = String(e.type || '');
      const kind = effectKind(name);
      if (kind === 'reverb' || (kind === 'delay' && !on.some((x) => effectKind(String(x.type || '')) === 'reverb'))) {
        const exact = F.MASTERS[1].findIndex((f) => f[0] === name);
        const t = exact >= 0 ? exact : kind === 'reverb' ? 4 : 0;
        F.setMasterType(d, master, 1, t); d[m.flags] |= 0x40; d[m.ret] = 100; send = clamp((e.level ?? 1) * 127, 0, 127);
        r.approximated.push(`${name || kind} → ${F.MASTERS[1][t][0]}`);
        continue;
      }
      if (at === null || used) { r.dropped.push(`Effect ${name || kind}`); continue; }
      const place = [1, 2, 3].map((s) => [s, F.INSERTS[s].findIndex((f) => f[0] === name)]).find(([, i]) => i >= 0);
      const [s, t] = place || { chorus: [2, 13], flanger: [2, 17], phaser: [2, 20], tremolo: [2, 27], rotary: [2, 36], distortion: [1, 4], delay: [2, 38], eq: [2, 6] }[kind] || [2, 13];
      F.setSize(d, at, s); F.setType(d, at, t); used = true;
      r[place ? 'mapped' : 'approximated'].push(place ? `Effect ${name}` : `${name || kind} → ${F.INSERTS[s][t][0]}`);
    }
    return { send, used };
  }

  // ------------------------------------------------------------------ programs
  const waveOf = (n) => PLAIN[MS[n]] ?? `rom:${MS[n]}`;
  function programToCommon(d) {
    const g = (s, c, l) => readParam(d, find(s, c, l));
    const mode = d[17] & 3;
    const osc = (o) => {
      const tune = g(`osc${o}`, 'Pitch', 'Tune');
      const [hi, lo] = ['High', 'Low'].map((s) => g(`osc${o}`, 'Multisample', `${s} Multisample`));
      return {
        wave: waveOf(hi), coarse: 12 * (g(`osc${o}`, 'Pitch', 'Octave') - 2) + g(`osc${o}`, 'Pitch', 'Transpose') + Math.trunc(tune / 100), fine: tune % 100, level: g(`osc${o}`, 'Multisample', 'High Level') / 127,
        ...(lo !== hi && g(`osc${o}`, 'Multisample', 'High from Velocity') > 1 ? { velocityLayer: waveOf(lo) } : {}),
      };
    };
    const env = (s, c, sus = 'Sustain Level') => ({ attack: g(s, c, 'Attack Time') / 99, decay: (g(s, c, 'Decay Time') + g(s, c, 'Slope Time')) / 198, sustain: Math.max(0, g(s, c, sus)) / 99, release: g(s, c, 'Release Time') / 99 });
    const lfo = (s, c) => ({ wave: LFO_OF[g(s, c, 'Waveform')] ?? 'triangle', rate: g(s, c, 'Frequency') / 99, fade: g(s, c, 'Delay') / 99 });
    const levels = [1, 2].map((o) => (o === 2 && mode !== 1 ? 0 : g(`amp${o}`, 'Amp', 'Level') / 127));
    const vel = g('amp1', 'Amp', 'by Velocity') / 99;
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: d[17] & 8 ? (d[17] & 4 ? 'legato' : 'mono') : 'poly', portamento: { on: false, time: 0 }, bendUp: g('osc1', 'Pitch by controllers', 'JS +X'), bendDown: -g('osc1', 'Pitch by controllers', 'JS -X') },
      osc: mode === 2 ? [{ wave: `${FAMILY}-kit:${d[34]}`, coarse: 0, fine: 0, level: 1 }] : mode === 1 ? [osc(1), osc(2)] : [osc(1)],
      mix: { balance: mode === 1 && levels[0] + levels[1] ? (levels[1] - levels[0]) / Math.max(...levels) : -1 },
      pitch: { lfo1: g('osc1', 'Pitch by LFO', 'LFO Intensity') / 115, envDepth: g('osc1', 'Pitch by OSC EG', 'EG Intensity') / 115, env: { attack: d[23] / 99, decay: d[25] / 99 }, target: 'osc1+2' },
      filter: {
        type: TYPES[g('filter1', 'Filter type', 'Filter A')], slope: 12, cutoff: g('filter1', 'Filter A', 'Cutoff') / 99, resonance: g('filter1', 'Filter A', 'Resonance') / 31, keyTrack: g('filter1', 'Filter A keyboard track', 'High Ramp') / 99,
        envDepth: g('filter1', 'Filter A modulation', 'EG Intensity') / 99, lfo2: g('filter1', 'Filter A modulation', 'LFO Intensity') / 99, env: env('filter1', 'Filter EG'),
      },
      amp: { level: Math.max(...levels), lfo2: g('amp1', 'Amp', 'by Amp LFO') / 99, pan: 'off', env: env('amp1', 'Amp EG') },
      lfo: [lfo('osc1', 'OSC LFO'), lfo('filter1', 'Filter LFO')],
      velocity: { on: vel !== 0, depths: { level: vel } },
      effects: effectsOf(d, [0, 1, 2, 3].map((n) => P.PROGRAM_FX + F.SLOT * n).slice(0, mode === 2 ? 4 : 3), P.PROGRAM_MASTER),
      extra: own('program', d),
    };
  }

  function multisampleFor(wave, r, what) {
    const w = String(wave || 'saw');
    const name = /^rom:(.*)$/.exec(w)?.[1];
    if (name) {
      const i = MS.indexOf(name);
      if (i >= 0) { r.mapped.push(`${what} ${name}`); return i; }
      const near = nearestName(name, MS);
      r.approximated.push(`${what} ${name} → ${MS[near >= 0 ? near : MS.indexOf('Saw')]}`);
      return near >= 0 ? near : MS.indexOf('Saw');
    }
    const to = WAVES[w] ?? NEAR[w] ?? 'Saw';
    (WAVES[w] ? r.mapped : r.approximated).push(WAVES[w] ? `${what} ${w}` : `${what} ${w} → ${to}`);
    return MS.indexOf(to);
  }
  function programFromCommon(c, base) {
    const same = whole(c, 'program', SIZE.program, 'program');
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === SIZE.program ? base : I.initProgram());
    const set = (s, g, l, v, what) => { if (!num(v)) return; writeParam(d, find(s, g, l), v); if (what) r.mapped.push(what); };
    const oscs = (c?.osc || []).filter((o) => o && o.on !== false);
    const kit = KIT.exec(String(oscs[0]?.wave || ''));
    const n = kit ? 1 : Math.min(2, oscs.length);
    if (n) d[17] = (d[17] & ~3) | (kit ? 2 : n - 1);
    if (kit) { d[34] = Number(kit[1]) % 24; r.mapped.push('Drum kit'); }
    if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
    const bal = n === 2 && num(c.mix?.balance) ? c.mix.balance : 0;
    if (!kit) oscs.slice(0, 2).forEach((o, i) => {
      const s = `osc${i + 1}`;
      const ms = multisampleFor(o.wave, r, `Oscillator ${i + 1}`);
      set(s, 'Multisample', 'High Multisample', ms); set(s, 'Multisample', 'Low Multisample', ms);
      set(s, 'Multisample', 'High Level', 127 * (o.level ?? 1)); set(s, 'Multisample', 'Low Level', 127 * (o.level ?? 1));
      const semi = num(o.coarse) ? o.coarse : 0;
      const oct = clamp(Math.round(semi / 12), -2, 1);
      const tr = clamp(semi - 12 * oct, -12, 12);
      set(s, 'Pitch', 'Octave', oct + 2); set(s, 'Pitch', 'Transpose', tr); set(s, 'Pitch', 'Tune', num(o.fine) ? o.fine : 0);
      (12 * oct + tr === semi ? r.mapped : r.approximated).push(`Oscillator ${i + 1} pitch${12 * oct + tr === semi ? '' : ` → ${12 * oct + tr} semitones`}`);
      if (o.sync) r.dropped.push(`Oscillator ${i + 1} sync`);
    });
    const f = c?.filter || {};
    const a = c?.amp || {};
    const p = c?.pitch || {};
    const v = c?.voice || {};
    const [l1, l2] = c?.lfo || [];
    const env = (s, g, e, start) => {
      if (!e) return;
      const sus = (e.sustain ?? 1) * 99;
      for (const [l, x] of [['Start Level', 0], ['Attack Time', (e.attack ?? 0) * 99], ['Attack Level', 99], ['Decay Time', (e.decay ?? 0) * 99], ['Break Point', sus], ['Slope Time', 0], ['Sustain Level', sus], ['Release Time', (e.release ?? 0) * 99]]) set(s, g, l, x);
      r.mapped.push(start);
    };
    for (let i = 1; i <= Math.max(1, n); i++) {
      const once = (t) => (i === 1 ? t : '');
      if (f.type) {
        const t = Math.max(0, TYPES.indexOf(f.type));
        set(`filter${i}`, 'Filter type', 'Filter A', t); set(`filter${i}`, 'Filter type', 'Routing', 2);
        if (i === 1) (TYPES[t] === f.type ? r.mapped : r.approximated).push(TYPES[t] === f.type ? `Filter ${f.type}` : `Filter ${f.type} → low pass`);
        if (i === 1 && f.slope > 12) r.approximated.push(`Filter ${f.slope} dB → 12 dB`);
      }
      set(`filter${i}`, 'Filter A', 'Cutoff', num(f.cutoff) ? f.cutoff * 99 : null, once('Cutoff')); set(`filter${i}`, 'Filter A', 'Resonance', num(f.resonance) ? f.resonance * 31 : null, once('Resonance'));
      set(`filter${i}`, 'Filter A modulation', 'EG Intensity', num(f.envDepth) ? f.envDepth * 99 : null, once('Cutoff by envelope'));
      set(`filter${i}`, 'Filter A modulation', 'LFO Intensity', num(f.lfo2) || num(f.lfo1) ? (f.lfo2 || f.lfo1 || 0) * 99 : null, once('Cutoff by LFO'));
      if (num(f.keyTrack)) { set(`filter${i}`, 'Filter A keyboard track', 'High Ramp', f.keyTrack * 99, once('Cutoff key track')); set(`filter${i}`, 'Filter A keyboard track', 'Low Ramp', -f.keyTrack * 99); }
      env(`filter${i}`, 'Filter EG', f.env, once('Filter envelope')); env(`amp${i}`, 'Amp EG', a.env, once('Amp envelope'));
      const part = i === 1 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal);
      set(`amp${i}`, 'Amp', 'Level', num(a.level) ? a.level * part * 127 : null, once('Level'));
      set(`amp${i}`, 'Amp', 'by Amp LFO', num(a.lfo2) || num(a.lfo1) ? (a.lfo2 || a.lfo1 || 0) * 99 : null, once('Level by LFO'));
      set(`osc${i}`, 'Pitch by LFO', 'LFO Intensity', num(p.lfo1) || num(p.lfo2) ? (p.lfo1 || p.lfo2 || 0) * 115 : null, once('Pitch by LFO'));
      set(`osc${i}`, 'Pitch by OSC EG', 'EG Intensity', num(p.envDepth) ? p.envDepth * 115 : null, once('Pitch by envelope'));
      set(`osc${i}`, 'Pitch by controllers', 'JS +X', num(v.bendUp) ? clamp(v.bendUp, -60, 12) : null, once('Bend range')); set(`osc${i}`, 'Pitch by controllers', 'JS -X', num(v.bendDown) ? clamp(-v.bendDown, -60, 12) : null);
      for (const [l, s, g, k] of [[l1, `osc${i}`, 'OSC LFO', 1], [l2 ?? l1, `filter${i}`, 'Filter LFO', 2]]) {
        if (!l) continue;
        if (l.wave) { const to = LFO_TO[l.wave] ?? 0; set(s, g, 'Waveform', to); if (i === 1) (LFO_OF[to] === l.wave ? r.mapped : r.approximated).push(LFO_OF[to] === l.wave ? `LFO ${k} ${l.wave}` : `LFO ${k} ${l.wave} → ${P.WAVES[to]}`); }
        set(s, g, 'Frequency', num(l.rate) ? l.rate * 99 : null, once(`LFO ${k} rate`)); set(s, g, 'Delay', num(l.fade) ? l.fade * 99 : null);
      }
      const vel = c?.velocity;
      if (vel?.depths) set(`amp${i}`, 'Amp', 'by Velocity', vel.on === false ? 0 : 99 * (vel.depths.level ?? vel.depths.amp ?? 0), once('Level by velocity'));
    }
    if (p.env) { d[23] = clamp((p.env.attack ?? 0) * 99, 0, 99); d[24] = 99; d[25] = clamp((p.env.decay ?? 0) * 99, 0, 99); r.mapped.push('Pitch envelope'); }
    if (v.mode) { const mono = v.mode !== 'poly'; d[17] = (d[17] & ~0x0c) | (mono ? 8 : 0) | (v.mode === 'legato' ? 4 : 0); (v.mode === 'unison' ? r.approximated : r.mapped).push(v.mode === 'unison' ? 'Unison → mono' : `Voices ${v.mode}`); }
    if (v.portamento?.on && v.portamento.time) r.dropped.push('Portamento');
    if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    if (a.pan === 'auto') r.dropped.push('Auto pan');
    if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c?.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c?.effects) {
      const { send, used } = effectsInto(d, c.effects, P.PROGRAM_FX, P.PROGRAM_MASTER, r);
      for (const i of [1, 2]) set(`amp${i}`, 'Output', 'Send 2', send);
      if (used) d[P.PROGRAM_FX + F.AT.send2] = send;
    }
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ combinations and multis
  const LIST = S.V.trinity ? { combi: S.COMBI_PARAMS, song: S.SONG } : { combi: S.COMBI_PARAMS, multi: S.MULTI_PARAMS };
  const partParam = (kind) => { const m = new Map(LIST[kind].filter((p) => p.part !== undefined).map((p) => [`${p.part}|${p.label}`, p])); return (t, l) => m.get(`${t}|${l}`); };
  const PARTS = Object.fromEntries(Object.keys(LIST).map((k) => [k, partParam(k)]));
  /** A song's track plays by status INT or BTH; the other parts by ON. */
  const PLAYS = (kind, v) => (kind === 'song' ? v === 2 || v === 0 : v === 0);
  const STATUS_FOR = (kind, on) => (kind === 'song' ? (on ? 2 : 3) : on ? 0 : 1);
  const START = { combi: () => I.initCombi(), multi: () => I.initMulti(), song: () => S.initSong() };
  function partsToCommon(kind, d) {
    const L = P.LAYOUT[kind];
    const g = (t, l) => readParam(d, PARTS[kind](t, l));
    const parts = Array.from({ length: L.parts }, (_, t) => {
      const ch = g(t, 'Channel');
      const pan = g(t, 'Pan');
      const prog = g(t, 'Program');
      return {
        on: PLAYS(kind, g(t, 'Status')), ...(ch < 16 ? { channel: ch } : {}), bank: 'ABCDS'[prog >> 7], program: prog & 127, level: g(t, 'Level') / 127, pan: pan < 0 || pan > 127 ? 0 : clamp((100 * (pan - 64)) / 63, -100, 100) / 100,
        transpose: g(t, 'Transpose'), fine: g(t, 'Detune'), low: g(t, 'Key Bottom'), high: g(t, 'Key Top'), velLow: g(t, 'Velocity Bottom'), velHigh: g(t, 'Velocity Top'),
      };
    });
    const on = parts.filter((p) => p.on);
    const one = kind === 'combi' && on.every((p) => p.channel === on[0]?.channel);
    const keyMode = !one ? 'multi' : on.length < 2 ? 'single' : on.some((p) => p.low > 0 || p.high < 127) ? 'split' : on.some((p) => p.velLow > 1 || p.velHigh < 127) ? 'velocity-switch' : 'layer';
    return {
      model: COMMON_MODEL, kind: kind === 'combi' ? 'combination' : 'performance', keyMode, parts,
      effects: effectsOf(d, Array.from({ length: 8 }, (_, n) => L.at + P.POOL + F.SLOT * n), L.at + P.SHARED_MASTER), extra: own(kind, d),
    };
  }
  function partsFromCommon(kind, c, base) {
    const L = P.LAYOUT[kind];
    const same = whole(c, kind, SIZE[kind], kind === 'combi' ? 'combination' : kind);
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === SIZE[kind] ? base : START[kind]());
    const other = c?.extra?.family === FAMILY && ['combi', 'multi', 'song'].find((k) => c.extra[k]);
    if (other) {
      // the same series: common settings, effects and timbres / tracks have one layout
      const src = fromBase64(c.extra[other]);
      const from = P.LAYOUT[other];
      const n = Math.min(from.parts, L.parts);
      d.set(src.slice(from.at + 16, from.at + 236 + 19 * n), L.at + 16);
      for (let t = 0; t < n; t++) { const a = P.partAt(L, t) + 18; if (d[a] > L.maxInsert) d[a] = 0; }
      for (let t = n; t < L.parts; t++) { writeParam(d, PARTS[kind](t, 'Status'), STATUS_FOR(kind, false)); d[P.partAt(L, t) + 18] = 0; }
      if (kind === 'song' || other === 'song') (c.parts || []).slice(0, n).forEach((p, t) => { d[P.partAt(L, t) + 2] &= 0x1f; writeParam(d, PARTS[kind](t, 'Status'), STATUS_FOR(kind, p.on !== false)); });
      r.mapped.push(n < 16 ? 'Effects and the first eight parts (the same series)' : 'Effects and all parts (the same series)');
      if (kind === 'combi') r.dropped.push('Tracks 9-16');
      if ((c.extra.unit ?? 'tr-rack') !== UNIT) otherUnit(d, kind, r);
      return { data: d, report: tidy(r) };
    }
    const set = (t, l, v) => { if (num(v)) writeParam(d, PARTS[kind](t, l), v); };
    const parts = (c?.parts || []).filter((p) => p && p.on !== false);
    if (parts.length > L.parts) r.dropped.push(`${parts.length - L.parts} part(s) beyond ${L.parts}`);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c?.keyMode);
    if (parts.length) for (let t = 0; t < L.parts; t++) set(t, 'Status', STATUS_FOR(kind, t < parts.length));
    parts.slice(0, L.parts).forEach((p, t) => {
      d.set([127, 0, 0, 127, 1, 0], P.partAt(L, t) + 12); // whole zones, no slopes
      set(t, 'Channel', layered ? (kind === 'combi' ? 16 : p.channel ?? 0) : Number.isInteger(p.channel) ? p.channel & 15 : t);
      set(t, 'Level', num(p.level) ? p.level * 127 : null); set(t, 'Pan', num(p.pan) ? 64 + p.pan * 63 : null);
      set(t, 'Transpose', num(p.transpose) ? clamp(p.transpose, -24, 24) : null); set(t, 'Detune', num(p.fine) ? clamp(p.fine, -99, 99) : null);
      if (Math.abs(p.transpose ?? 0) > 24) r.approximated.push(`Part ${t + 1} transpose → 24 semitones`);
      set(t, 'Key Bottom', p.low); set(t, 'Key Top', p.high); set(t, 'Velocity Bottom', num(p.velLow) ? Math.max(1, p.velLow) : null); set(t, 'Velocity Top', num(p.velHigh) ? Math.max(1, p.velHigh) : null);
    });
    if (c?.keyMode === 'split' && num(c.splitPoint) && parts.length > 1) { for (const t of [0, 1]) d.set([127, 0, 0], P.partAt(L, t) + 12); set(0, 'Key Bottom', c.splitPoint); set(1, 'Key Top', c.splitPoint - 1); r.mapped.push('Split point'); }
    if (parts.length) { r.mapped.push('Parts: channel, level, pan, transpose, detune, key and velocity zones'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not apply)'); }
    if (c?.effects) { const { send } = effectsInto(d, c.effects, null, L.at + P.SHARED_MASTER, r); for (let t = 0; t < parts.length && t < L.parts; t++) set(t, 'Send 2', send); }
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------------ drum kits
  const KEY = new Map(S.KIT_PARAMS.filter((p) => p.note !== undefined).map((p) => [`${p.note}|${p.label}`, p]));
  function kitToCommon(d) {
    const notes = [];
    for (let k = 0; k < P.KIT_KEYS; k++) {
      const note = P.KIT_FIRST + k;
      const g = (l) => readParam(d, KEY.get(`${note}|${l}`));
      if (!g('Assign') || !g('High Sample')) continue;
      const pan = g('Pan');
      notes.push({ note, wave: `rom:${S.drumName(g('High Sample'))}`, coarse: Math.trunc(g('High Tune') / 2), fine: (g('High Tune') % 2) * 50, level: (g('High Level') + 99) / 198, pan: pan < 0 ? 0 : clamp((100 * (pan - 64)) / 63, -100, 100) / 100, muteGroup: g('Group'), env: { decay: (g('High Decay') + 99) / 198 } });
    }
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: own('kit', d) };
  }
  function kitFromCommon(c, base) {
    const same = whole(c, 'kit', SIZE.kit, 'drum kit');
    if (same) return same;
    const r = emptyReport();
    const d = Uint8Array.from(base?.length === SIZE.kit ? base : I.initKit());
    let n = 0;
    for (const x of (c?.notes || []).filter((q) => Number.isInteger(q?.note))) {
      const set = (l, v) => { if (num(v)) writeParam(d, KEY.get(`${x.note}|${l}`), v); };
      if (!KEY.has(`${x.note}|Pan`)) { r.dropped.push(`Key ${x.note} (the kit has 21-108)`); continue; }
      const name = /^rom:(.*)$/.exec(String(x.wave || ''))?.[1];
      const exact = name ? DS.indexOf(name) : -1;
      const near = exact >= 0 || !name ? exact : nearestName(name, DS);
      if (near < 0) { r.dropped.push(`Key ${x.note}: ${name || 'its sound'} (no similar sample)`); continue; }
      if (exact < 0) r.approximated.push(`Key ${x.note}: ${name} → ${DS[near]}`);
      set('Assign', 1); set('High from Velocity', 1);
      for (const s of ['High', 'Low']) { set(`${s} Sample`, near + 1); if (num(x.coarse)) set(`${s} Tune`, clamp(2 * x.coarse + (x.fine ?? 0) / 50, -120, 48)); if (num(x.level)) set(`${s} Level`, x.level * 198 - 99); if (num(x.env?.decay)) set(`${s} Decay`, x.env.decay * 198 - 99); }
      if (num(x.pan)) set('Pan', 64 + x.pan * 63);
      if (num(x.muteGroup)) set('Group', clamp(x.muteGroup, 0, 16));
      n++;
    }
    if (n) r.mapped.push(`${n} keys: sample, tune, level, decay, pan, group`);
    return { data: d, report: tidy(r) };
  }
  return {
    programToCommon, programFromCommon, kitToCommon, kitFromCommon, effectsOf, effectsInto, own, whole,
    combiToCommon: (d) => partsToCommon('combi', d), combiFromCommon: (c, base) => partsFromCommon('combi', c, base),
    multiToCommon: (d) => partsToCommon(S.V.trinity ? 'song' : 'multi', d), multiFromCommon: (c, base) => partsFromCommon(S.V.trinity ? 'song' : 'multi', c, base),
  };
}
export const { programToCommon, programFromCommon, combiToCommon, combiFromCommon, multiToCommon, multiFromCommon, kitToCommon, kitFromCommon } = translators(P.TR);
export { slotName };
