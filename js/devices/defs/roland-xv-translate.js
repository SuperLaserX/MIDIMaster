// Roland XV family patch, performance and rhythm set <-> the shared synth model (core/mainlib/common.js).
//
// A patch has up to four tones, each one or two waves (left / mono and right) with its own pitch, filter (TVF) and amplifier
// (TVA) envelopes and two LFOs, and the patch's MFX, chorus and reverb. Every tone switched on in the tone mix table is an
// oscillator (`rom:<wave name>`); tone 1's TVF, TVA, pitch envelope and LFOs are the voice's. The 4-step envelopes read as
// ADSR: T1 attack, T2 + T3 decay, L3 sustain, T4 release. A performance is 32 parts; a rhythm set 88 keys (21-108), of which
// wave 1 is used. Everything is kept in `extra` (family "roland-xv"), so another XV takes it block by block, byte for byte.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { CATEGORIES } from '../../core/mainlib/categories.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, placeFeatureReported, ownSynthWaves, romSynthWave, ownFeature } from './translate-helpers.js';
import { WAVES } from './roland-xv-fw.js';
import { SRJV80_BOARDS } from './roland-srjv80.js';
import { waveName, fxFirst, fxTypes, fxMove, fxShape, FX, boardLabel } from './roland-xv-map.js';

const FAMILY = 'roland-xv';
const JV = 'roland-jv2080'; // the XV's internal waves keep the JV's names: the alias table lists those
const FILTERS = [null, 'lpf', 'bpf', 'hpf', 'peak', 'lpf', 'lpf']; // OFF LPF BPF HPF PKG LPF2 LPF3
const LFOS = ['sine', 'triangle', 'saw', 'saw-down', 'square', 'random', null, null, 'trapezoid', 'sample-hold', 'chaos'];
const LFO_NAMES = ['SIN', 'TRI', 'SAW-UP', 'SAW-DW', 'SQR', 'RND', 'BEND-UP', 'BEND-DW', 'TRP', 'S&H', 'CHAOS'];
const FILTER_NAMES = ['OFF', 'LPF', 'BPF', 'HPF', 'PKG', 'LPF2', 'LPF3'];
const REVERBS = ['ROOM1', 'ROOM2', 'STAGE1', 'STAGE2', 'HALL1', 'HALL2', 'DELAY', 'PAN-DLY'];
const bare = (name) => (name ?? '').replace(/^\d+ /, '');
const modelOf = (id) => String(id).replace('roland-xv-', '');
const MFX = { flanger: 15, phaser: 4, tremolo: 62, rotary: 8, eq: 1, delay: 17, reverb: 24 };

const TONE_WAVE = { type: 'Wave group type', id: 'Wave group ID', l: 'Wave number L (mono)', r: 'Wave number R' };
const KEY_WAVE = { type: 'Wave 1 group type', id: 'Wave 1 group ID', l: 'Wave 1 number L (mono)', r: 'Wave 1 number R' };
/** [type, id, number] of a wave name: internal, then on a board. */
function find(name, jv80 = true) {
  const n = WAVES.indexOf(name);
  if (n >= 0) return [0, 1, n + 1];
  if (jv80) for (const [id, b] of Object.entries(SRJV80_BOARDS)) { const i = b.waves?.indexOf(name) ?? -1; if (i >= 0) return [1, Number(id), i + 1]; }
  return null;
}

/**
 * B: {patch, performance, rhythm} as built in roland-xv.js; unit: {id, name, parts}. A unit of another family with these blocks also
 * gives family, waves ({id: its wave group ID, names, synth: {shared wave id: its name}}; with more than one group also at(i): [type, id,
 * number] of names[i], and nameOf(type, id, number)) and rhythmBanks (bank MSBs of rhythm sets). Effects of its own: mfx ({kind of effect:
 * its number}), chorus ({rate, rateMax, depth}: parameter numbers) and delay ({time: [numbers], off: [the sync switches], feedback});
 * partCount: how many parts (32); sameBlocks: the units of this family have the same blocks and effects and differ in their wave lists, so the
 * names of the waves are kept too and looked up again on the other unit; noMfx: its performances have a chorus and a reverb only; plainChorus: its chorus has no delay; noJv80: it takes no SR-JV80 boards; ownBoards: its expansions are not the SRX boards of the others. noFx: its patches and rhythm sets have no effects of their own (it
 * has the unit's word for where they are); rhythmKeys: [first, last] note of a rhythm set, pads: [the usual drum notes of each of them].
 */
export function xvTranslator(B, unit) {
  const family = unit.family ?? FAMILY;
  const rom = unit.waves;
  const kinds = unit.mfx ?? { ...MFX, overdrive: 2, distortion: 3 };
  const [CH, DL] = [unit.chorus ?? { rate: 1, rateMax: 125, depth: 2 }, unit.delay ?? { time: [1, 2, 3], off: [], feedback: 4 }];
  const synth = rom && Object.entries(rom.synth).map(([id, label]) => ({ value: rom.names.indexOf(label) + 1, label, id }));
  const waveOf = (g, s, k) => {
    const [type, id, n] = [g(s, k.type), g(s, k.id), g(s, k.l)];
    const name = !rom ? waveName(type, id, n) : rom.nameOf ? rom.nameOf(type, id, n) : type === 0 && id === rom.id ? rom.names[n - 1] : null;
    const plain = !name || type !== 0 ? null : rom ? synth.find((f) => f.label === name)?.id : ownFeature('osc-wave', name, JV);
    return name ? plain || `rom:${name}` : `xv-wave:${type}-${id}-${n}`;
  };
  const model = modelOf(unit.id);
  const mfxName = (t) => bare(fxTypes(model, 'mfx')[t]?.name);
  const finder = (params) => {
    const map = new Map(params.map((p) => [`${p.section}|${p.plain ?? p.label}`.toLowerCase(), p]));
    return (section, label) => { const p = map.get(`${section}|${label}`.toLowerCase()); if (!p) throw new Error(`${unit.name}: no parameter ${section} ${label}`); return p; };
  };
  const [PP, FP, RP] = [B.patch.params, B.performance.params, B.rhythm.params].map(finder);
  const put = (d, p, v) => writeParam(d, { ...p, options: undefined }, v);
  const io = (P, d, r) => ({
    g: (s, l) => readParam(d, P(s, l)),
    set: (s, l, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; put(d, P(s, l), Math.round(v)); if (what) r.mapped.push(what); },
  });
  const keep = (kind, d) => ({ family, model: unit.id, [kind]: toBase64(d), sizes: B[kind].parts.map((p) => p.size), ...(unit.ownBoards ? { ownBoards: true } : {}), match: hashBytes(d.subarray(12)), ...(unit.sameBlocks ? { waves: waveNames(kind, d) } : {}) });
  /** The wave numbers of a sound with their type and group: [[type, id, number parameters]]. */
  function wavesOf(kind) {
    const out = [], now = {};
    for (const p of B[kind].params) { if (p.wave === 'number') out.push([now.type, now.id, p]); else if (p.wave) now[p.wave] = p; }
    return out;
  }
  const waveNames = (kind, d) => Object.fromEntries(wavesOf(kind).flatMap(([t, i, p]) => { const name = rom.nameOf(readParam(d, t), readParam(d, i), readParam(d, p)); return name ? [[p.offset, name]] : []; }));
  /** Data of a relative with the same blocks: its waves by name; samples are only in the unit they were made on. */
  function fromRelative(kind, d, x, r) {
    // block by block: a unit can have some bytes more at the end of a block
    const src = fromBase64(x[kind]), parts = B[kind].parts, sizes = x.sizes?.length === parts.length ? x.sizes : parts.map((p) => p.size);
    let from = 0;
    const starts = sizes.map((n) => { const a = from; from += n; return a; });
    parts.forEach((p, i) => d.set(src.subarray(starts[i], starts[i] + Math.min(p.size, sizes[i])), p.offset));
    const there = (offset) => { const i = parts.findIndex((p) => offset >= p.offset && offset < p.offset + p.size); return starts[i] + offset - parts[i].offset; };
    for (const [t, i, p] of wavesOf(kind)) {
      if (!readParam(d, p)) continue;
      const type = readParam(d, t);
      const board = type === 1;
      if (board && !x.ownBoards && !unit.ownBoards && readParam(d, i) <= 12) continue; // an SRX board: the same on both (the JUNO-STAGE has one more built in, 47)
      const name = x.waves?.[there(p.offset)];
      const n = name ? nearestName(name, rom.names) : -1;
      if (n < 0) { put(d, t, 0); put(d, i, rom.id); put(d, p, 0); r.dropped.push(name ? `Wave ${name} (not in the ${unit.name})` : board ? 'Waves of an expansion the other unit cannot have' : 'Samples (they are only in the unit they were made on)'); continue; }
      const [, id, number] = rom.at(n);
      put(d, i, id); put(d, p, number);
      if (rom.names[n] !== name) r.approximated.push(`Wave ${name} → ${rom.names[n]}`);
    }
    for (const p of B[kind].params.filter((q) => q.fx && readParam(d, q) > q.max)) { // an effect only the other unit has
      put(d, p, 0); d.set(fxFirst(model, p.fx, 0), p.offset + fxShape(model, p.fx).first);
      r.dropped.push(`An effect the ${unit.name} does not have (${p.label})`);
    }
    for (const p of B[kind].params) { if (p.fxSlot !== undefined) continue; const v = readParam(d, p); const w = clamp(v, p.min, p.max); if (w !== v) { put(d, p, w); if (!p.hidden) r.approximated.push(`${p.label} ${v} → ${w}`); } }
    if (kind === 'performance') r.approximated.push('The parts keep their bank and program numbers: other sounds may lie there');
    r.dropped = [...new Set(r.dropped)]; r.approximated = [...new Set(r.approximated)];
  }
  /** Data kept from an XV into this one's blocks; values this unit does not have become its nearest. */
  function restore(kind, d, x, r) {
    const src = fromBase64(x[kind]);
    if (x.model === unit.id) d.set(src.subarray(0, d.length));
    else if (unit.sameBlocks) fromRelative(kind, d, x, r);
    else {
      let a = 0;
      const sizes = x.sizes || [];
      B[kind].parts.forEach((p, i) => { if (sizes[i] === undefined) return; if (sizes[i] === p.size) d.set(src.subarray(a, a + p.size), p.offset); else r.approximated.push(`Keyboard and arpeggio settings (another layout on the ${unit.name})`); a += sizes[i]; });
      // the multi-effects from 71 on have other numbers on the XV-3080 and XV-88; a type this unit does not have goes off, its GM2 chorus and reverb become the plain ones
      for (const p of B[kind].params.filter((q) => q.fx)) {
        const was = d[p.offset];
        const type = fxTypes(modelOf(x.model), p.fx)[was];
        const now = fxMove(p.fx, was, modelOf(x.model), model) || (was && p.fx !== 'mfx' ? 1 : 0);
        put(d, p, now);
        if (was && fxTypes(model, p.fx)[now].from !== type?.from) {
          d.set(fxFirst(model, p.fx, now), p.offset + fxShape(model, p.fx).first);
          r.approximated.push(`${FX[p.fx].name} ${bare(type?.name) || was} is not on the ${unit.name}: ${now ? bare(fxTypes(model, p.fx)[now].name) : 'off'}`);
        }
      }
      const moved = B[kind].params.filter((p) => { const v = readParam(d, p); const w = clamp(v, p.min, p.max); if (w === v) return false; put(d, p, w); return true; });
      for (const p of B[kind].params.filter((q) => q.fxSlot !== undefined && !q.fx)) { // effect parameters by the type's own range
        const q = p.dynamic(d, {}, p);
        if (!q.hidden) { const v = readParam(d, p); const w = clamp(v, q.min, q.max); if (w !== v) { put(d, p, w); moved.push(p); } }
      }
      if (moved.length) r.approximated.push(`${moved.length} value(s) outside the ${unit.name}'s ranges: ${[...new Set(moved.map((p) => p.label))].slice(0, 4).join(', ')}`);
      r.approximated = [...new Set(r.approximated)];
    }
    r.mapped.push(`all ${Math.min(src.length, d.length)} ${kind === 'rhythm' ? 'rhythm set' : kind} bytes (same family: ${x.model})`);
    return { data: d, report: r };
  }

  const env4 = (g, s, k) => ({
    attack: g(s, `${k}-env time 1`) / 127, decay: Math.min(1, (g(s, `${k}-env time 2`) + g(s, `${k}-env time 3`)) / 127),
    sustain: g(s, `${k}-env level 3`) / 127, release: g(s, `${k}-env time 4`) / 127,
  });
  const envInto = (set, s, k, e) => {
    set(s, `${k}-env time 1`, (e.attack ?? 0) * 127); set(s, `${k}-env level 1`, 127);
    set(s, `${k}-env time 2`, (e.decay ?? 0) * 127); set(s, `${k}-env level 2`, (e.sustain ?? 1) * 127);
    set(s, `${k}-env time 3`, 0); set(s, `${k}-env level 3`, (e.sustain ?? 1) * 127);
    set(s, `${k}-env time 4`, (e.release ?? 0) * 127);
    if (k === 'F') { set(s, 'F-env level 0', 0); set(s, 'F-env level 4', 0); }
  };
  function setWave(set, P, s, k, o, n, r, choices) {
    const w = String(o.wave || 'saw');
    const own = /^xv-wave:(\d)-(\d+)-(\d+)$/.exec(w);
    const named = /^rom:(.*)$/.exec(w);
    let t = own ? own.slice(1).map(Number) : null;
    if (rom && !t) {
      const i = named ? nearestName(named[1], rom.names) : -1;
      if (i >= 0 && rom.names[i] !== named[1]) r.approximated.push(`Wave ${named[1]} → ${rom.names[i]}`);
      t = i >= 0 && rom.at ? rom.at(i) : [0, rom.id, i >= 0 ? i + 1 : placeFeatureReported(r, choices ?? [], `OSC ${n} wave`, 'osc-wave', w, synth, 'saw', { apply: (d, v, init) => put(d, P(s, k.l), v === null ? readParam(init, P(s, k.l)) : v) })];
    }
    if (!t && named) {
      t = find(named[1], !unit.noJv80);
      if (t?.[0] === 1) r.approximated.push(`Wave ${named[1]} is on the ${boardLabel(t[1])} board (it must be installed)`);
      if (!t) { const i = nearestName(named[1], WAVES); if (i >= 0) { t = [0, 1, i + 1]; r.approximated.push(`Wave ${named[1]} → ${WAVES[i]}`); } }
    }
    if (!t) {
      const x = romSynthWave(w, JV, WAVES, WAVES.includes('JP-8 Saw A') ? 'JP-8 Saw A' : WAVES.find((y) => /saw/i.test(y)));
      t = [0, 1, x.index + 1];
      if (!x.exact) {
        const feats = ownSynthWaves(JV, WAVES).map(([i, label, id]) => ({ value: i + 1, label, id }));
        if (choices) placeFeatureReported(r, choices, `OSC ${n} wave`, 'osc-wave', w, feats, 'saw', { apply: (d, v, init) => put(d, P(s, k.l), v === null ? readParam(init, P(s, k.l)) : v) });
        else r.approximated.push(`OSC ${n} ${w} → ${x.name}`);
      }
    }
    set(s, k.type, t[0]); set(s, k.id, t[1]); set(s, k.l, t[2], `Tone ${n} wave`); set(s, k.r, 0);
  }

  // ------------------------------------------------------------ effects
  function effectsOf(d, P, sends) {
    if (unit.noFx) return {};
    const g = (l) => readParam(d, P('mfx', l));
    const slot = (kind, i) => readParam(d, P('mfx', `${FX[kind].name} parameter ${i}`));
    const out = {};
    if (sends.mfx && !unit.noMfx && g('MFX type')) out.modulation = { type: mfxName(g('MFX type')), level: Math.max(g('MFX dry send'), g('MFX chorus send'), g('MFX reverb send')) / 127 };
    if (sends.chorus && g('Chorus type') === 1) out.chorus = { type: 'Chorus', level: (g('Chorus level') / 127) * sends.chorus, rate: slot('chorus', CH.rate) / CH.rateMax, depth: slot('chorus', CH.depth) / 127 };
    if (sends.chorus && g('Chorus type') === 2) out.delay = { type: 'panning-lr', time: Math.min(1, slot('chorus', DL.time[0]) / 1000), feedback: Math.max(0, (slot('chorus', DL.feedback) - 49) / 49), level: (g('Chorus level') / 127) * sends.chorus };
    const rt = g('Reverb type');
    if (sends.reverb && rt) {
      const kind = rt === 1 ? REVERBS[slot('reverb', 1)] : ['', '', 'SRV ROOM', 'SRV HALL', 'SRV PLATE', 'GM2'][rt] ?? bare(fxTypes(model, 'reverb')[rt]?.name);
      const level = (g('Reverb level') / 127) * sends.reverb;
      const time = slot('reverb', rt === 5 && !rom ? 4 : 2) / (rt > 5 ? 60 : 127); // the Fantom-G's own reverbs: 0.1 s steps up to 6 s
      if (kind === 'DELAY' || kind === 'PAN-DLY') out.delay ??= { type: kind === 'DELAY' ? 'mono-long' : 'panning-lr', time, feedback: slot('reverb', 4) / 127, level };
      else out.reverb = { type: kind, level, time };
    }
    return out;
  }
  function effectsInto(d, P, fx, r, tones, set) {
    if (unit.noFx) {
      const used = ['modulation', 'chorus', 'delay', 'reverb'].filter((k) => fx?.[k]?.level > 0);
      if (used.length) r.dropped.push(`Effects (${used.join(', ')}): ${unit.noFx}`);
      for (const s of tones) { set(s, 'Output assign', 0); set(s, 'Dry send level', 127); set(s, 'Reverb send (not MFX)', (fx?.reverb?.level ?? 0) * 127); }
      return;
    }
    const type = (kind, v) => { // a type with its first values, as when chosen on the unit
      const part = P('mfx', `${FX[kind].name === 'MFX' ? 'MFX' : FX[kind].name} type`);
      put(d, part, v);
      d.set(fxFirst(model, kind, v), part.offset + fxShape(model, kind).first);
    };
    const e = (l, v, what) => { put(d, P('mfx', l), Math.round(v)); if (what) r.mapped.push(what); };
    let mfx = 0;
    let chorus = fx?.chorus?.level || 0;
    const mod = fx?.modulation;
    if (mod?.level > 0) {
      const kind = effectKind(mod.type);
      // by this unit's name or the XV-5050's
      const named = String(mod.type || '').toUpperCase();
      const exact = fxTypes(model, 'mfx').findIndex((t, i) => i && (mfxName(i) === named || (!unit.mfx && bare(fxTypes('5050', 'mfx')[t.from].name).toUpperCase() === named)));
      const t = unit.noMfx ? 0 : exact > 0 ? exact : kind === 'distortion' ? (/DIST|FUZZ/i.test(mod.type) ? kinds.distortion : kinds.overdrive) : kinds[kind];
      if (t) { type('mfx', t); e('MFX dry send', mod.level * 127); mfx = 1; if (exact > 0) r.mapped.push(`MFX ${mfxName(t)}`); else r.approximated.push(`Effect ${mod.type} → MFX ${mfxName(t)} (its parameters at their first values)`); } else { chorus = Math.max(chorus, mod.level); r.mapped.push(`Effect ${mod.type} → chorus`); }
    }
    const [rv, dl] = [fx?.reverb, fx?.delay];
    let reverb = 0;
    if (rv?.level > 0) {
      const name = String(rv.type || '').toUpperCase();
      const i = REVERBS.indexOf(name);
      const srv = ['SRV ROOM', 'SRV HALL', 'SRV PLATE'].indexOf(name);
      type('reverb', srv >= 0 ? srv + 2 : 1);
      if (srv < 0) { const k = i >= 0 && i < 6 ? i : /ROOM/.test(name) ? 0 : /STAGE|PLATE/.test(name) ? 2 : 4; e('Reverb parameter 1', k); if (k !== i) r.approximated.push(`Reverb ${rv.type || ''} → ${REVERBS[k]}`.replace('  ', ' ')); }
      e('Reverb level', 127, 'Reverb');
      if (rv.time !== undefined) e('Reverb parameter 2', rv.time * 127);
      reverb = rv.level;
    }
    if (chorus) {
      type('chorus', 1); e('Chorus level', 127, 'Chorus');
      if (fx.chorus?.rate !== undefined) e(`Chorus parameter ${CH.rate}`, fx.chorus.rate * CH.rateMax);
      if (fx.chorus?.depth !== undefined) e(`Chorus parameter ${CH.depth}`, fx.chorus.depth * 127);
    }
    if (dl?.level > 0) {
      if (!chorus && !unit.plainChorus) {
        type('chorus', 2); e('Chorus level', 127, 'Delay (chorus type DELAY)'); chorus = dl.level;
        if (dl.time !== undefined) { for (const k of DL.off) e(`Chorus parameter ${k}`, 0); for (const k of DL.time) e(`Chorus parameter ${k}`, dl.time * 1000); }
        if (dl.feedback !== undefined) e(`Chorus parameter ${DL.feedback}`, 49 + dl.feedback * 49);
      } else if (!reverb) {
        type('reverb', 1); e('Reverb parameter 1', 6); e('Reverb level', 127, 'Delay (reverb type DELAY)'); reverb = dl.level;
        if (dl.time !== undefined) e('Reverb parameter 2', dl.time * 127);
        if (dl.feedback !== undefined) e('Reverb parameter 4', dl.feedback * 127);
      } else r.dropped.push(unit.plainChorus ? 'Delay (the reverb is in use)' : 'Delay (chorus and reverb are in use)');
    }
    if (mfx) { e('MFX chorus send', chorus * 127); e('MFX reverb send', reverb * 127); }
    for (const s of tones) {
      set(s, 'Output assign', mfx ? 0 : 1); set(s, 'Dry send level', 127);
      set(s, 'Chorus send (MFX)', chorus * 127); set(s, 'Reverb send (MFX)', reverb * 127);
      set(s, 'Chorus send (not MFX)', chorus * 127); set(s, 'Reverb send (not MFX)', reverb * 127);
    }
  }

  // ------------------------------------------------------------ patch
  const TONES = ['t0', 't1', 't2', 't3'];
  const sw = (n) => ['tmt', `Tone ${n + 1} switch`];
  const s64 = (v) => (v - 64) / 63;
  function patchToCommon(d) {
    const { g } = io(PP, d);
    const on = TONES.filter((_, n) => g(...sw(n)));
    const t = on[0] || 't0';
    const osc = on.map((s) => ({ wave: waveOf(g, s, TONE_WAVE), coarse: g(s, 'Coarse tune') - 64, fine: g(s, 'Fine tune') - 64, level: g(s, 'Tone level') / 127, pan: s64(g(s, 'Tone pan')) }));
    const mfxed = on.some((s) => g(s, 'Output assign') === 0);
    const send = (what) => Math.max(0, ...on.map((s) => g(s, `${what} send (${g(s, 'Output assign') ? 'not MFX' : 'MFX'})`) / 127));
    const ft = FILTERS[g(t, 'Filter type')];
    const lfo = (n) => ({ wave: LFOS[g(t, `LFO${n} waveform`)] ?? 'triangle', rate: Math.min(127, g(t, `LFO${n} rate`)) / 127, fade: g(t, `LFO${n} delay time`) / 127 });
    const [a1, a2] = [osc[0]?.level ?? 0, osc[1]?.level ?? 0];
    const c = (l) => g('common', l);
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: c('Key assign mode') ? 'poly' : c('Legato switch') ? 'legato' : 'mono', legato: !!c('Legato switch'),
        portamento: { on: !!c('Portamento switch'), time: c('Portamento time') / 127 }, bendUp: c('Bend range up'), bendDown: c('Bend range down'), octave: clamp(c('Octave shift') - 64, -2, 2),
      },
      osc, mix: { balance: osc.length > 1 && (a1 || a2) ? (a2 - a1) / Math.max(a1, a2) : -1 },
      pitch: { lfo1: s64(g(t, 'LFO1 pitch depth')), lfo2: s64(g(t, 'LFO2 pitch depth')), envDepth: (g(t, 'P-env depth') - 64) / 12, env: { attack: g(t, 'P-env time 1') / 127, decay: Math.min(1, (g(t, 'P-env time 2') + g(t, 'P-env time 3')) / 127) }, target: 'osc1+2' },
      filter: {
        type: ft || 'lpf', cutoff: ft ? g(t, 'Cutoff frequency') / 127 : 1, resonance: g(t, 'Resonance') / 127, keyTrack: (g(t, 'Cutoff keyfollow') - 64) / 10,
        envDepth: s64(g(t, 'F-env depth')), lfo1: s64(g(t, 'LFO1 filter depth')), lfo2: s64(g(t, 'LFO2 filter depth')), env: env4(g, t, 'F'),
      },
      amp: { level: c('Patch level') / 127, lfo1: s64(g(t, 'LFO1 level depth')), lfo2: s64(g(t, 'LFO2 level depth')), env: env4(g, t, 'A'), pan: 'off' },
      lfo: [lfo(1), lfo(2)],
      effects: effectsOf(d, PP, { mfx: mfxed, chorus: send('Chorus'), reverb: send('Reverb') }),
      extra: keep('patch', d),
    };
  }
  function patchFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.patch) return restore('patch', d, c.extra, r);
    const { set } = io(PP, d, r);
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillator(s) beyond the 4 tones`);
    const used = TONES.slice(0, Math.min(4, oscs.length));
    const [a, f, p] = [c.amp || {}, c.filter || {}, c.pitch || {}];
    const lfos = c.lfo || [];
    const bal = oscs.length > 1 ? (c.mix?.balance ?? 0) : -1;
    const choices = [];
    const all = (label) => ({ apply: (x, v, init) => { for (const s of used) { const q = PP(s, label); put(x, q, v === null ? readParam(init, q) : v); } } });
    const feats = (ids, names) => names.map((label, value) => ({ value, label, id: ids[value] })).filter((x) => x.id);
    const fType = f.type || f.cutoff !== undefined ? placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type || 'lpf', feats(FILTERS, FILTER_NAMES), 'lpf', all('Filter type')) : null;
    const lWave = [0, 1].map((j) => (lfos[j]?.wave ? placeFeatureReported(r, choices, `LFO ${j + 1} wave`, 'lfo-wave', lfos[j].wave, feats(LFOS, LFO_NAMES), 'triangle', all(`LFO${j + 1} waveform`)) : null));
    set('common', 'Tone type', 0);
    TONES.forEach((s, n) => set(...sw(n), used.includes(s) ? 1 : 0));
    used.forEach((s, k) => {
      const o = oscs[k];
      setWave(set, PP, s, TONE_WAVE, o, k + 1, r, choices);
      if (typeof o.coarse === 'number') { set(s, 'Coarse tune', 64 + clamp(o.coarse, -48, 48), `Tone ${k + 1} coarse tune`); if (Math.abs(o.coarse) > 48) r.approximated.push(`Tone ${k + 1} coarse → ±48`); } else if (typeof o.coarse === 'string') { set(s, 'Coarse tune', o.coarse === 'wide+' ? 88 : 40); r.approximated.push(`OSC ${k + 1} range ${o.coarse} → two octaves`); }
      if (o.fine !== undefined) set(s, 'Fine tune', 64 + clamp(o.fine, -50, 50), `Tone ${k + 1} fine tune`);
      const bf = k === 0 ? (bal > 0 ? 1 - bal : 1) : k === 1 ? (bal < 0 ? 1 + bal : 1) : 1;
      set(s, 'Tone level', 127 * (o.level ?? 1) * bf, `Tone ${k + 1} level`);
      if (typeof o.pan === 'number') set(s, 'Tone pan', 64 + o.pan * 63);
      if (o.sync) r.dropped.push('Oscillator sync');
      if (fType !== null) set(s, 'Filter type', fType);
      if (f.cutoff !== undefined) set(s, 'Cutoff frequency', f.cutoff * 127, 'Cutoff');
      if (f.resonance !== undefined) set(s, 'Resonance', f.resonance * 127, 'Resonance');
      if (f.keyTrack !== undefined) set(s, 'Cutoff keyfollow', 64 + clamp(f.keyTrack * 10, -20, 20), 'Cutoff keyfollow');
      if (f.envDepth !== undefined) set(s, 'F-env depth', 64 + f.envDepth * 63, 'Filter envelope depth');
      if (f.env) { envInto(set, s, 'F', f.env); r.mapped.push('Filter envelope'); }
      if (a.env) { envInto(set, s, 'A', a.env); r.mapped.push('Amp envelope'); }
      const tgt = p.target || 'osc1+2';
      const here = tgt === 'osc1+2' || (tgt === 'osc1' && k === 0) || (tgt === 'osc2' && k === 1) ? 1 : 0;
      for (const n of [1, 2]) {
        const l = lfos[n - 1];
        if (p[`lfo${n}`] !== undefined) set(s, `LFO${n} pitch depth`, 64 + p[`lfo${n}`] * here * 63, `Pitch LFO ${n}`);
        if (f[`lfo${n}`] !== undefined) set(s, `LFO${n} filter depth`, 64 + f[`lfo${n}`] * 63);
        if (a[`lfo${n}`] !== undefined) set(s, `LFO${n} level depth`, 64 + a[`lfo${n}`] * 63);
        if (!l) continue;
        if (lWave[n - 1] !== null) set(s, `LFO${n} waveform`, lWave[n - 1]);
        if (l.rate !== undefined) set(s, `LFO${n} rate`, l.rate * 127, `LFO ${n} rate`);
        if (l.fade !== undefined) set(s, `LFO${n} delay time`, l.fade * 127);
      }
      if (p.envDepth) {
        set(s, 'P-env depth', 64 + p.envDepth * here * 12, 'Pitch envelope');
        [64, 127, 64, 64, 64].forEach((v, i) => set(s, `P-env level ${i}`, v));
        [(p.env?.attack ?? 0) * 127, (p.env?.decay ?? 0) * 127, 0, 0].forEach((v, i) => set(s, `P-env time ${i + 1}`, v));
      }
    });
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation (the structures ring-modulate tone pairs; not set)');
    const v = c.voice || {};
    if (v.mode) {
      set('common', 'Key assign mode', v.mode === 'mono' || v.mode === 'legato' ? 0 : 1, 'Key assign mode'); set('common', 'Legato switch', v.mode === 'legato' || v.legato ? 1 : 0);
      if (v.mode === 'unison') r.approximated.push('Unison → POLY');
    }
    if (v.portamento) { set('common', 'Portamento switch', v.portamento.on ? 1 : 0, 'Portamento'); set('common', 'Portamento time', (v.portamento.time ?? 0) * 127); }
    if (v.bendUp !== undefined) set('common', 'Bend range up', clamp(v.bendUp, 0, 48), 'Bend range up');
    if (v.bendDown !== undefined) set('common', 'Bend range down', clamp(v.bendDown, 0, 48), 'Bend range down');
    if (v.octave !== undefined) set('common', 'Octave shift', 64 + clamp(v.octave, -3, 3), 'Octave shift');
    if (a.level !== undefined) set('common', 'Patch level', a.level * 127, 'Patch level');
    if (a.pan && a.pan !== 'off') r.dropped.push(`Pan mode ${a.pan}`);
    effectsInto(d, PP, c.effects, r, used, set);
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }
  const setCategory = (d, id) => { const n = CATEGORIES.findIndex(([k]) => k === id); if (n > 0) put(d, PP('common', 'Category'), n); };

  // ------------------------------------------------------------ performance
  const PARTS = Array.from({ length: unit.partCount ?? 32 }, (_, i) => `p${i}`);
  const isRhythm = (bank) => (unit.rhythmBanks ?? [86, 88, 90, 92, 120]).includes(bank >> 7);
  function perfToCommon(d) {
    const { g } = io(FP, d);
    const parts = PARTS.map((s) => ({
      on: !!g(s, 'Receive switch'), channel: g(s, 'Receive channel'), program: { bank: g(s, 'Patch bank'), number: g(s, 'Patch number') },
      level: g(s, 'Part level') / 127, pan: s64(g(s, 'Part pan')), transpose: g(s, 'Coarse tune') - 64 + 12 * (g(s, 'Octave shift') - 64), fine: g(s, 'Fine tune') - 64,
      low: g(s, 'Key range lower'), high: g(s, 'Key range upper'), rhythm: isRhythm(g(s, 'Patch bank')),
    }));
    return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, effects: effectsOf(d, FP, { mfx: true, chorus: 1, reverb: 1 }), extra: keep('performance', d) };
  }
  function perfFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.performance) return restore('performance', d, c.extra, r);
    const { set } = io(FP, d, r);
    const parts = (c.parts || []).filter(Boolean);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode);
    if (layered && new Set(parts.map((p) => p.channel)).size > 1) r.approximated.push(`${c.keyMode} → parts on one channel (part 1's), so they play together`);
    const ch0 = typeof parts[0]?.channel === 'number' ? parts[0].channel & 15 : 0;
    PARTS.forEach((s, i) => { if (i >= parts.length) set(s, 'Receive switch', 0); });
    parts.forEach((p, i) => {
      const s = PARTS[i];
      const k = i + 1;
      if (!s) { r.dropped.push(`Part ${k}`); return; }
      set(s, 'Receive switch', p.on === false ? 0 : 1, `Part ${k} receive switch`);
      const chan = layered ? ch0 : p.channel;
      if (typeof chan === 'number') set(s, 'Receive channel', chan & 15, `Part ${k} channel`);
      if (p.rhythm && !isRhythm(readParam(d, FP(s, 'Patch bank')))) { set(s, 'Patch bank', 120 * 128); set(s, 'Patch number', 0); r.approximated.push(`Part ${k} plays the GM2 standard rhythm set`); }
      if (p.level !== undefined) set(s, 'Part level', p.level * 127, `Part ${k} level`);
      if (typeof p.pan === 'number') set(s, 'Part pan', 64 + p.pan * 63);
      if (typeof p.transpose === 'number') { set(s, 'Coarse tune', 64 + clamp(p.transpose, -48, 48), `Part ${k} transpose`); if (Math.abs(p.transpose) > 48) r.approximated.push(`Part ${k} transpose ${p.transpose} → ${p.transpose > 0 ? '+' : '-'}48 (coarse tune range)`); }
      if (typeof p.fine === 'number') set(s, 'Fine tune', 64 + clamp(p.fine, -50, 50));
      if (typeof p.low === 'number') set(s, 'Key range lower', p.low, `Part ${k} key range`);
      if (typeof p.high === 'number') set(s, 'Key range upper', p.high);
      if (typeof p.velLow === 'number' && (p.velLow > 1 || p.velHigh < 127)) r.dropped.push(`Part ${k} velocity window (no per-part velocity range)`);
    });
    if (c.keyMode === 'split' && typeof c.splitPoint === 'number' && parts.length >= 2) { set('p0', 'Key range lower', c.splitPoint, 'Split point'); set('p1', 'Key range upper', c.splitPoint - 1); }
    if (parts.length) r.approximated.push(`Part patches left to choose (another model's program numbers do not apply to the ${unit.name})`);
    if (typeof c.tempo === 'number') r.dropped.push('Tempo (a system setting here)');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    effectsInto(d, FP, c.effects, r, [], set);
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ rhythm set
  const [K0, K1] = unit.rhythmKeys ?? [21, 108];
  const KEYS = Array.from({ length: K1 - K0 + 1 }, (_, i) => K0 + i);
  /** Notes of a set for a unit with other keys: each drum on the pad for its kind, the rest on the pads left. */
  function onPads(notes, r) {
    if (!unit.pads || notes.every((n) => n.note >= K0 && n.note <= K1)) return notes;
    const free = new Set(KEYS), at = new Map();
    const take = (n, k) => { if (k === undefined) return; free.delete(k); at.set(n, k); };
    for (const n of notes) take(n, KEYS.find((k, i) => free.has(k) && unit.pads[i]?.includes(n.note)));
    for (const n of notes) if (!at.has(n)) take(n, KEYS.find((k) => free.has(k)));
    const lost = notes.filter((n) => !at.has(n));
    r.approximated.push('Drums moved to the pads (' + [...at].slice(0, 4).map(([n, k]) => `${n.note} → ${k}`).join(', ') + (at.size > 4 ? ', ...' : '') + ')');
    if (lost.length) r.dropped.push(`${lost.length} drum key(s) beyond the ${KEYS.length} pads`);
    return [...at].map(([n, k]) => ({ ...n, note: k }));
  }
  function rhythmToCommon(d) {
    const { g } = io(RP, d);
    const notes = KEYS.filter((k) => g(`k${k}`, 'Wave 1 switch') && g(`k${k}`, KEY_WAVE.l)).map((k) => {
      const s = `k${k}`;
      const ft = FILTERS[g(s, 'Filter type')];
      return {
        note: k, wave: waveOf(g, s, KEY_WAVE), coarse: g(s, 'Coarse tune') - 60 + g(s, 'Wave 1 coarse tune') - 64, fine: g(s, 'Fine tune') - 64,
        level: g(s, 'Key level') / 127, pan: s64(g(s, 'Key pan')), muteGroup: g(s, 'Mute group'), sustain: !!g(s, 'Envelope mode'),
        filter: { type: ft || 'lpf', cutoff: ft ? g(s, 'Cutoff frequency') / 127 : 1, resonance: g(s, 'Resonance') / 127 }, env: env4(g, s, 'A'),
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: keep('rhythm', d) };
  }
  function rhythmFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.rhythm) return restore('rhythm', d, c.extra, r);
    const { set } = io(RP, d, r);
    const quiet = emptyReport();
    for (const k of KEYS) for (const w of [1, 2, 3, 4]) set(`k${k}`, `Wave ${w} switch`, 0);
    let mapped = 0;
    for (const nt of onPads((c.notes || []).filter((x) => typeof x?.note === 'number'), r)) {
      if (nt.note < K0 || nt.note > K1) { r.dropped.push(`Key ${nt.note} (the rhythm set has keys ${K0}-${K1})`); continue; }
      const s = `k${nt.note}`;
      set(s, 'Wave 1 switch', 1);
      setWave(set, RP, s, KEY_WAVE, nt, nt.note, r, null);
      set(s, 'Coarse tune', 60 + (typeof nt.coarse === 'number' ? nt.coarse : 0)); set(s, 'Wave 1 coarse tune', 64);
      if (nt.fine !== undefined) set(s, 'Fine tune', 64 + clamp(nt.fine, -50, 50));
      if (nt.level !== undefined) set(s, 'Key level', nt.level * 127);
      if (typeof nt.pan === 'number') set(s, 'Key pan', 64 + nt.pan * 63);
      if (nt.muteGroup !== undefined) set(s, 'Mute group', nt.muteGroup);
      if (nt.sustain !== undefined) set(s, 'Envelope mode', nt.sustain ? 1 : 0);
      if (nt.filter) {
        set(s, 'Filter type', placeFeatureReported(quiet, [], 'Filter type', 'filter-type', nt.filter.type || 'lpf', FILTER_NAMES.map((label, value) => ({ value, label, id: FILTERS[value] })).filter((x) => x.id), 'lpf', {}));
        if (nt.filter.cutoff !== undefined) set(s, 'Cutoff frequency', nt.filter.cutoff * 127);
        if (nt.filter.resonance !== undefined) set(s, 'Resonance', nt.filter.resonance * 127);
      }
      if (nt.env) envInto(set, s, 'A', nt.env); else if (nt.decay !== undefined) set(s, 'A-env time 3', nt.decay * 127);
      mapped++;
    }
    r.mapped.push(`${mapped} drum key(s): wave, tuning, level, pan`);
    return { data: d, report: tidy(r) };
  }
  return { patchToCommon, patchFromCommon, setCategory, perfToCommon, perfFromCommon, rhythmToCommon, rhythmFromCommon };
}

/** Write a 12-character name. */
export function setXvName(d, name) {
  for (let i = 0; i < 12; i++) d[i] = Math.max(32, Math.min(126, String(name ?? '').charCodeAt(i) || 32));
}
