// Korg microX: the parameters of each object (program, combination, multi, global, drum kit, arpeggio pattern,
// external control set), how each change is sent, and the page extras (envelopes, step grid, drum map, MIDI
// channels). Built from the tables generated from the OS 1.05 image (korg-microx-data.js / korg-microx-params.js).
// See docs/devices/korg-microx.md.

import { storeWatched } from '../generic/answers.js';
import * as X from './korg-microx-data.js';
import {
  SIZE, sizeOf, noteName, specText, fromRows, effectParams, effectTypeParam, EFFECT_BLOCKS, kitOptions, categoryNames, sampleOptions, sampleNames, sampleBankName, sampleView, arpLabel, coded, COMBI_STATUS,
} from './korg-microx-params.js';
import { MICROX, tablesOf } from './korg-microx-model.js';
import { msg, unit, enterMode, kitKey, LE_FAMILY } from './korg-microx-midi.js';
import { readParam } from '../../core/model/memmap.js';

const [IFX, MFX1, MFX2, MEQ] = EFFECT_BLOCKS;
const TYPE_BLOCK = { 'Insert Effect': IFX, 'Master Effect 1': MFX1, 'Master Effect 2': MFX2 };
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** p with another dynamic part first: `first` may hide it, else both parts are merged. */
function also(p, first) {
  const own = p.dynamic;
  return {
    ...p,
    dynamic: (d, ctx) => {
      const a = first(d, ctx) || {};
      if (a.hidden) return a;
      return { ...a, ...(own ? own(d, ctx) || {} : {}) };
    },
  };
}

// ------------------------------------------------------------------ sending
// Each object is edited in its own mode (41 mm): a change switches the unit there first (4E) and sends the object
// whole, so the edit buffer is what the page shows; later changes go as single parameter changes. A value with no
// parameter change (names, Control Track) goes with the whole object.
const LIVE = {
  program: { mm: 3, dump: (ctx, d) => msg.program(ctx, d) },
  combination: { mm: 1, dump: (ctx, d) => msg.combi(ctx, d) },
  multi: { mm: 4, dump: (ctx, d) => msg.multi(ctx, d) },
};
/** The object's whole dump: LIVE's, or `dump` (a model's own way: the TRITON Le's song goes in its sequencer dump). */
export function liveSend(object, dump = null) {
  const L = LIVE[object];
  return (p, _v, data, ctx) => {
    // the dump is built only when sent (the TRITON Le's song: null, its sequencer memory is read first and written later)
    const whole = () => (dump || L.dump)(ctx, data);
    unit.last = { object, at: now() };
    const pre = unit.mode === L.mm ? [] : enterMode(ctx, L.mm, whole());
    if (pre.length) return pre;
    if (p.sg == null || p.sg < 0) { const w = whole(); return w ? [w] : null; }
    const change = msg.param(ctx, L.mm, p.sg, p.si, readParam(data, p));
    return p.readBack && object === 'program' ? [change, msg.programRequest(ctx)] : [change];
  };
}
/** One change of a copy of the object (not the page's own data: the Generator's changes from the sound sent before,
 *  the speed test's one-change copies, a probe): the mode change when needed and the 41 alone, as the caller asks;
 *  null for a value with no parameter change (the caller then sends the object whole). */
export function copyChange(object) {
  const L = LIVE[object];
  return (p, _v, data, ctx) => {
    if (p.sg == null || p.sg < 0) return null;
    return [...enterMode(ctx, L.mm, null), msg.param(ctx, L.mm, p.sg, p.si, readParam(data, p))];
  };
}
/** The object sent whole in its mode (names, Send). */
export const wholeIn = (object, dump = null) => (data, ctx) => {
  const L = LIVE[object];
  const pre = enterMode(ctx, L.mm, null);
  return [...pre, (dump || L.dump)(ctx, data)];
};
/** A refusal (24) soon after a change: the unit left the mode on its own (panel); switch back and send the object. */
export function afterRefusal(object, raw, data, ctx) {
  if (storeWatched()) { if (raw?.[4] === 0x24) unit.mode = null; return; } // a Store: the page says it, nothing goes again
  if (!(raw?.[4] === 0x24 && unit.last?.object === object && now() - unit.last.at < 3000 && unit.api)) return;
  const { retry } = unit.last;
  unit.last = null;
  unit.mode = null;
  unit.api.send(retry ? retry() : wholeIn(object)(data, ctx));
}

// ------------------------------------------------------------------ program
const oscMode = (d) => d[0x6c] & 3;
/** Multisample fields: the model's ROM list; a RAM bank (no RAM samples on the microX or X50) shows [N/A]; the TRITON
 *  Le's and TR's RAM multisamples (Sampling mode, EXB-SMPL: 000-999) and the Le 88's Piano bank are numbers (no message
 *  reads their names), the TR's EX bank its own list; in Drums mode the OSC1 High multisample field holds the drum kit (FUN_0c09477e / FUN_0c03c0ac). */
function msParam(p, drumsAt = null, model = MICROX) {
  const bankAt = p.offset + 2;
  const options = sampleOptions(model, 'ms', true);
  const count = model.multisamples.length;
  return {
    ...p, max: 4095, options: undefined, relayout: false,
    dynamic: (d, ctx) => {
      if (drumsAt != null && oscMode(d) === 2) { const kits = kitOptions(ctx, model); return { label: 'Drum Kit', options: kits, min: 0, max: kits.length - 1, format: null }; }
      if (d[bankAt] >= 1 && model.bankIds) return sampleView(model, 'ms', d[bankAt], ((d[p.offset] << 8) | d[p.offset + 1]) & 0xfff, true);
      if (d[bankAt] === 1) return { options: null, format: () => '[N/A]', min: 0, max: 4095 };
      // preload programs hold 4095 in a Low multisample that never sounds (Velocity SW 001): shown as it is
      const v = ((d[p.offset] << 8) | d[p.offset + 1]) & 0xfff;
      if (v >= count) return { options: [...options, [v, `[${v}] (none)`]], format: null, min: 0, max: v };
      return { options, format: null, min: 0, max: count - 1 };
    },
  };
}

const DRUMS_UNUSED = /^(High MS Bank|Low MS Bank|Low Multisample|Low Start Offset|Low Reverse|Low Level|Velocity SW L->H)$/;
/** OSC2's parameters (sysex groups 0F-1B: OSC2, Filter2, Amp2) show in Double mode only. */
const isOsc2 = (p) => p.sg >= 0x0f && p.sg <= 0x1b;

/** The Performance Editor (PROG PLAY, Perform. Edit): offsets the unit applies to the program's values; kept here
 *  (no dump holds them), sent as 41 in Prog Play, after which the program is read back. */
export const perf = { values: new Int8Array(8) };
const PERF = [['Octave', -3, 3], ['Pitch Stretch', -12, 12], ['OSC Balance', -10, 10], ['Amp Level', -10, 10],
  ['Attack Time', -10, 10], ['Decay Time', -10, 10], ['IFX Balance', -10, 10], ['MFX Balance', -10, 10]];
function perfParams() {
  return PERF.map(([label, min, max], i) => ({
    key: `pe${i}`, label, section: 'Play', group: 'Perform. Edit', offset: 0, min, max, perf: i,
    format: (v) => specText(`${min}~${max}\t%+03d,v`, v, min), generator: false,
    help: 'The Performance Editor of PROG PLAY: it moves the program\'s own values (the program is read back after each change). Back to 0 when another program is selected.',
    get: () => perf.values[i], set: (_d, v) => { perf.values[i] = v; },
    send: (v, ctx) => {
      const pre = enterMode(ctx, 2, null, [2]);
      return [...pre, msg.param(ctx, 2, 0, i, v), msg.programRequest(ctx)];
    },
  }));
}

export function programParams(model = MICROX) {
  const rows = fromRows(tablesOf(model).PROGRAM, { prefix: 'p', mode: 3, object: 'program', model });
  const params = rows.map((p) => {
    let q = p;
    if (p.fmt === 'fx') q = effectTypeParam(p, TYPE_BLOCK[p.label]);
    if (p.fmt === 'ms') q = msParam(p, p.offset === 0x86 ? true : null, model);
    if (isOsc2(p)) q = also(q, (d) => (oscMode(d) === 1 ? null : { hidden: true }));
    // Drums (page 1-2d): the kit takes OSC1's High multisample; the bank, the Low layer and its switch are not used
    if (p.sg === 2 && DRUMS_UNUSED.test(p.label)) q = also(q, (d) => (oscMode(d) === 2 ? { hidden: true } : null));
    // the unit puts the drum kit in OSC1's High multisample in Drums and the multisample back out of it (checked on the
    // unit): the program is read back after each change
    if (p.label === 'Oscillator Mode') q = { ...q, relayout: true, readBack: true };
    return q;
  });
  const fx = EFFECT_BLOCKS.flatMap((b) => effectParams('program', b, { prefix: 'pf', mode: 3, model }));
  const all = [...perfParams(), ...params, ...fx];
  return [...all, ...spareParams(all, sizeOf(model).program, { names: [[0, 16]], effects: true, sectionOf: nearestSection(all), prefix: 'px', extra: { what: 'program' }, model })];
}
export const PROGRAM_SECTIONS = ['Play', 'Basic', 'Pitch', 'LFOs', 'Filter1', 'Filter2', 'Amp1/2', 'Arp/Ctrls', 'InsertFX', 'MasterFX']
  .map((k) => ({ key: k, label: k }));

/** Envelope graphs of the EG cards (Start, Attack, Decay, Break / Slope, Sustain, Release). */
export function egInfo(params, groups) {
  const k = (g, l) => params.find((p) => p.group === g && p.label === l)?.key;
  const out = {};
  for (const g of groups) {
    if (/Pitch EG$/.test(g)) {
      out[g] = { envelope: { times: [k(g, 'Attack Time'), k(g, 'Decay Time'), k(g, 'Release Time')], levels: [k(g, 'Attack Level'), 0, k(g, 'Release Level')], start: k(g, 'Start Level'), sustain: 1, bipolar: true } };
    } else if (/Filter\d EG$/.test(g)) {
      out[g] = { envelope: { times: [k(g, 'Attack Time'), k(g, 'Decay Time'), k(g, 'Slope Time'), k(g, 'Release Time')], levels: [k(g, 'Attack Level'), k(g, 'Break Level'), k(g, 'Sustain Level'), k(g, 'Release Level')], start: k(g, 'Start Level'), sustain: 2, bipolar: true } };
    } else if (/Amp\d EG$/.test(g)) {
      out[g] = { envelope: { times: [k(g, 'Attack Time'), k(g, 'Decay Time'), k(g, 'Slope Time'), k(g, 'Release Time')], levels: [k(g, 'Attack Level'), k(g, 'Break Level'), k(g, 'Sustain Level'), 0], start: k(g, 'Start Level'), sustain: 2 } };
    }
  }
  return out;
}

// ------------------------------------------------------------------ combination and multi
/** Tone Adjust: 6 slots per timbre / track, destination u8 at +4n, value s16 at +4n+2 (range and texts follow the
 *  destination: FUN_0c07eab0, table 0x0C14208C). */
function toneAdjust(at, sg, section, mode, prefix) {
  return Array.from({ length: 6 }, (_, n) => {
    const dest = at + 4 * n;
    const val = dest + 2;
    const dOf = (d) => Math.min(d[dest], X.TONE_ADJUST.length - 1);
    return [
      {
        key: `${prefix}d${n}`, label: `Tone Adjust ${n + 1} Destination`, section, group: 'Tone Adjust', offset: dest, min: 0, max: X.TONE_ADJUST.length - 1,
        options: X.TONE_ADJUST.map((r, i) => [i, r[0]]), sg, si: 2 * n, mode, relayout: true,
        get: (d) => d[dest],
        // a new destination starts from 0 (PRG for Hold / Reverse)
        set: (d, v) => { if (d[dest] === v) return; d[dest] = v; d[val] = 0; d[val + 1] = 0; },
      },
      {
        key: `${prefix}v${n}`, label: `Tone Adjust ${n + 1} Value`, section, group: 'Tone Adjust', offset: val, size: 2, signed: true,
        min: -1200, max: 1200, sg, si: 2 * n + 1, mode,
        dynamic: (d) => { const [name, min, max, spec] = X.TONE_ADJUST[dOf(d)]; return { label: `TA${n + 1} ${name}`, min, max, format: (v) => specText(spec, v, min) }; },
      },
    ];
  }).flat();
}

const PART = { combination: { rows: 'TIMBRE', count: 8, ta: 0x160, taSg: 0x12, mode: 1, name: 'Timbre' }, multi: { rows: 'TRACK', count: 16, ta: 0x240, taSg: 0x2b, mode: 4, name: 'Track' } };
/** The GM-style preload multis hold 0 in Bottom Velocity (range 001-127), which the unit prints as 000: kept as read. */
function zeroVelocity(p) {
  const format = p.format;
  return { ...p, dynamic: (d) => (d[p.offset] === 0 ? { min: 0, format: (v) => (v === 0 ? '000' : format ? format(v) : String(v)) } : {}) };
}
/** A combination timbre's Status. A byte the OS never writes there (2, 5-7) is shown as what it is, as one more choice,
 *  and kept until another is chosen. 2 shows as Off on the unit; until 2026-12-22 this editor stored EXT as 2
 *  (model.oldStatus; EX2 as 3, which cannot be told from a true EXT). */
function combiStatus(p, model) {
  const c = coded(p, COMBI_STATUS);
  const raw = (d) => (d[p.offset] >> 5) & 7;
  const bad = (d) => !COMBI_STATUS.includes(raw(d));
  const kept = COMBI_STATUS.length;
  const text = (v) => (v !== 2 ? `Invalid value ${v}` : model.oldStatus ? 'Off (invalid value 2, was EXT)' : 'Off (invalid value 2)');
  return {
    ...c,
    get: (d) => (bad(d) ? kept : c.get(d)),
    set: (d, v) => { if (v !== kept) c.set(d, v); },
    dynamic: (d) => (bad(d) ? {
      max: kept, options: [...c.options, [kept, text(raw(d))]],
      help: raw(d) === 2 ? `The ${model.name} shows this as Off.${model.oldStatus ? ' An older version of this editor stored EXT this way.' : ''} Choose the Status again and store the combination.` : 'Select the Status again and store the combination.',
    } : {}),
  };
}
export function partParams(object, model = MICROX) {
  const P = PART[object];
  return Array.from({ length: P.count }, (_, t) => {
    const section = `t${t}`;
    const rows = fromRows(tablesOf(model)[P.rows], { prefix: `${object[0]}t${t}_`, base: 0x80 + 0x1c * t, sgAdd: t, section, mode: P.mode, object, model })
      .map((p) => (p.label === 'Bottom Velocity' && p.group === 'Velocity Zone' ? zeroVelocity(p) : p.label === 'Status' && object === 'combination' ? combiStatus(p, model) : p));
    // Tone Adjust: the microX and X50 only (model.toneAdjust false: a later model of the family without it)
    return [...rows, ...(model.toneAdjust === false ? [] : toneAdjust(P.ta + 0x18 * t, P.taSg + t, section, P.mode, `${object[0]}a${t}_`))];
  }).flat();
}

export function commonParams(object, model = MICROX) {
  const rows = object === 'combination' ? tablesOf(model).COMBI : tablesOf(model).MULTI;
  const mode = object === 'combination' ? 1 : 4;
  const params = fromRows(rows, { prefix: object === 'combination' ? 'c' : 'm', mode, object, model })
    .map((p) => (p.fmt === 'fx' ? effectTypeParam(p, TYPE_BLOCK[p.label]) : model.song && p.section === 'RPPR' && p.label === 'Pattern' ? rpprPattern(p, model) : p));
  const fx = EFFECT_BLOCKS.flatMap((b) => effectParams(object, b, { prefix: `${object[0]}f`, mode, model }));
  return [...params, ...fx];
}
/** An RPPR key's pattern (TRITON Le song): 0-99 the song's user patterns U00-U99 (named in the song), 100-249 the
 *  presets P00-P149 (the OS's split, 0x004E607C; their names in the OS image). */
function rpprPattern(p, model) {
  const presets = tablesOf(model).PRESET_PATTERNS || [];
  const two = (k) => String(k).padStart(2, '0');
  const options = (d) => [
    ...Array.from({ length: 100 }, (_, k) => { const n = d ? ascii(d, PATTERN_NAMES[k]) : ''; return [k, `U${two(k)}${n ? `: ${n}` : ''}`]; }),
    ...presets.map((n, k) => [100 + k, `P${two(k)}: ${n}`]),
  ];
  return { ...p, options: options(null), dynamic: (d) => ({ options: options(d) }) };
}
/** A combination's or multi's parameters: common, effects, timbres / tracks, and the bytes no page shows. */
export function soundParams(object, model = MICROX) {
  const all = [...commonParams(object, model), ...partParams(object, model)];
  const names = object === 'multi' ? [[0, 16], ...Array.from({ length: 16 }, (_, t) => [TRACK_NAME_AT(t, model), 16]), ...(model.song ? PATTERN_NAMES.map((at) => [at, 16]) : [])] : [[0, 16]];
  const what = object === 'multi' ? (model.song ? 'song' : 'multi') : 'combination';
  return [...all, ...spareParams(all, sizeOf(model)[object], { names, effects: true, sectionOf: nearestSection(all), prefix: `${object[0]}x`, extra: { what }, model })];
}
/** The section of the parameter nearest below an offset (for bytes between parameters). */
function nearestSection(params) {
  const at = params.filter((p) => !p.fx && p.offset != null && p.section && p.perf === undefined).map((p) => [p.offset, p.section]).sort((a, b) => a[0] - b[0]);
  return (o) => { let s = at[0]?.[1]; for (const [x, sec] of at) { if (x > o) break; s = sec; } return s; };
}
export const partSections = (object) => Array.from({ length: PART[object].count }, (_, t) => ({ key: `t${t}`, label: `${PART[object].name} ${t + 1}` }));

/** The parts table: each timbre / track with its program, status (INT plays) and channel (16 = Gch). The first tab of
 *  the combination's or multi's own page (PARTS_TAB; row 78, the user: "On the Multi screen, it should look like the
 *  Multi channels screen ... Maybe remove the Multi channels screen"): there is no MIDI channels page of its own. */
export const PARTS_TAB = { combination: 'Timbres', multi: 'Tracks' };
export function multiPage(object, model = MICROX) {
  const P = PART[object];
  const song = object === 'multi' && model.song;
  return {
    tab: PARTS_TAB[object],
    label: `${P.name}s`, count: P.count, section: (i) => `t${i}`, partLabel: (i) => `${P.name} ${i + 1}`,
    columns: [
      // a multi's track names (MULTI page: the name each track shows), typed here
      ...(object === 'multi' ? [{ label: 'Name', role: 'name', params: [] }] : []),
      { label: 'Program', params: ['Program Select'], role: 'patch' },
      { label: 'Status', params: ['Status'] },
      { label: 'MIDI Channel', params: ['MIDI Channel'], role: 'channel' },
      { label: 'Volume', params: ['Volume'] },
      { label: 'Pan', params: ['Pan'] },
      { label: 'Transpose', params: ['Transpose'] },
      { label: 'Key Zone', params: ['Bottom Key', 'Top Key'] },
    ],
    // a combination's timbre plays at INT; a multi's track at INT or BTH (INT and MIDI OUT)
    on: (i, d) => { const st = (d[0x80 + 0x1c * i + 2] >> 5) & 7; return st === 0 || (object === 'multi' && st === 2); },
    channels: [...Array.from({ length: 16 }, (_, c) => [c, String(c + 1)]), [16, 'Gch']],
    note: object === 'combination'
      ? 'Status INT plays the timbre on its channel (Gch: the global channel); EXT / EX2 send it to MIDI OUT. Changes go to the combination edit buffer: store the combination to keep them.'
      : song
        ? `Each track plays its program on its channel (Gch: the global channel); BTH plays it and sends it to MIDI OUT, EXT / EX2 only send. Changes go to the ${model.name}'s song at once (Sequencer mode).`
        : 'Each track plays its program on its channel (Gch: the global channel); BTH plays it and sends it to MIDI OUT, EXT / EX2 only send. Changes go to the multi edit buffer: store the multi to keep them.',
  };
}

// ------------------------------------------------------------------ global
// The dump (850 bytes): the settings the GLOBAL pages show, 16 user octave scales, the all-notes scale, the 32
// category names; dump 0x07 and 0x348-0x351 (RAM 0x34E-0x357) no page shows: kept as they are. Settings outside the
// dump (MIDI channel, Local Control, Clock, filters, Bank Map, Power On Mode, Memory Protect, LCD contrast) no message
// writes; the 42 mode data reports some of them (read only here).
const NOTES12 = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const OCT_SPEC = '-99~99\t%+03d,v';
export function globalParams(model = MICROX) {
  const T = tablesOf(model);
  const rows = fromRows(T.GLOBAL, { prefix: 'g', mode: null, object: 'global', model }).map((p) => ({ ...p, sg: -1 }));
  const octave = Array.from({ length: 16 }, (_, s) => NOTES12.map((n, k) => ({
    key: `go${s}_${k}`, label: n, section: 'User Scale', group: `Octave Scale ${String(s).padStart(2, '0')}`, offset: 8 + 12 * s + k,
    signed: true, min: -99, max: 99, format: (v) => specText(OCT_SPEC, v, -99), sg: -1,
  }))).flat();
  const raw = (T.GLOBAL_RAW || [0x07, ...Array.from({ length: 10 }, (_, i) => 0x348 + i)]).map((o) => ({
    key: `gx${o}`, label: `Byte ${o.toString(16).toUpperCase().padStart(3, '0')}h`, section: 'System', group: 'Not shown on the unit',
    offset: o, min: 0, max: 255, input: 'number', generator: false, sg: -1,
    help: o === 7 ? 'Global byte 07h: no GLOBAL page shows it; kept as read.' : `Dump byte ${o.toString(16).toUpperCase()}h (global RAM ${(o + 6).toString(16).toUpperCase()}h): no GLOBAL page shows it; kept as read.`,
  }));
  const ram = T.GLOBAL_RAM.map(([label, page, tab, off, bit, width, min, max, fmt], i) => {
    const le = model.family === LE_FAMILY;
    const byte = le ? leByte(off, label) : off === 0x34a ? 'flags' : off === 0x34b ? 'filters' : null;
    const shown = off === 0x34c ? `Memory Protect ${label}` : label || `Byte ${off.toString(16).toUpperCase()}h bit ${bit}`;
    const get = () => {
      if (off === 0x348) return null;
      if (!byte || unit[byte] == null) return null;
      if (le) return leValue(off, label, bit);
      return (unit[byte] >> bit) & ((1 << (width || 8)) - 1);
    };
    return {
      key: `gr${i}`, label: shown, section: page === 'MIDI' ? 'MIDI' : 'System', group: 'On the unit only (read only)', offset: 0,
      min, max, readOnly: true, generator: false, sg: -1,
      get: (_d) => get() ?? 0,
      dynamic: (_d, ctx) => {
        if (off === 0x348) return { format: () => String(((ctx?.deviceId ?? 0) & 15) + 1).padStart(2, '0') };
        if (!byte) return { format: () => 'not reported', help: `No message reads or writes this: set it on the ${model.name} (GLOBAL).` };
        const v = get();
        if (v == null) return { format: () => 'not read yet' };
        return { format: () => (typeof fmt === 'number' && fmt >= 0 ? specText(fmt, v, min, model) : String(v)) };
      },
      help: off === 0x34a && bit === 7 && model.family !== LE_FAMILY ? `Not in the mode data (its bit 7 is cut): set on the ${model.name}.` : `Set on the ${model.name} (GLOBAL); the editor reads it from the mode data. No message writes it.`,
    };
  });
  // The X50 has no external control sets, so no "Ext. Control" Memory Protect (its keys stay those of the microX).
  return [...rows, ...octave, ...raw, ...ram.filter((p) => model.ext || p.label !== 'Memory Protect Ext. Control')];
}
// The TRITON Le's mode data (42, MIDI Implementation *19) reports less: setup data 1 = Note Receive (bits 0-1: 0 Even,
// 1 Odd, 2 All) and the sequencer's clock (bit 3: External); setup data 2 = Memory Protect (bits 0-4: program,
// combination, song, drum kit, arpeggio pattern). The rest is not reported.
const LE_RECEIVE = [1, 2, 0]; // the 42's Even / Odd / All as the rows' All / Even / Odd
function leByte(off, label) {
  if (off === 0x34c) return 'protect';
  if (label === 'Note Receive' || label === 'MIDI Clock') return 'setup';
  return null;
}
function leValue(off, label, bit) {
  if (off === 0x34c) return (unit.protect >> bit) & 1;
  if (label === 'Note Receive') return LE_RECEIVE[unit.setup & 3] ?? 0;
  return (unit.setup >> 3) & 1;
}
// Category: the 16 program and 16 combination category names (GLOBAL 0-3 Category Name), after User Scale (row 78)
export const GLOBAL_SECTIONS = [{ key: 'System', label: 'System' }, { key: 'MIDI', label: 'MIDI' }, { key: 'User Scale', label: 'User Scale' }, { key: 'Category', label: 'Category' }];

// ------------------------------------------------------------------ drum kit
export const kitState = { kit: 0 };
export function kitParams(model = MICROX) {
  const keys = Array.from({ length: 128 }, (_, k) => fromRows(tablesOf(model).KIT_KEY, { prefix: `k${k}_`, base: 0x10 + 0x20 * k, section: 'Keys', card: `${noteName(k)} `, model })
    .map((p) => ({ ...p, note: k, column: p.label })))
    .flat();
  // per key: +01h bits 2-7, +0Bh, +0Dh bits 2-7, +17h, +1Dh bits 4-7, +1Fh (a column each in the drum map)
  const spare = spareParams(keys, sizeOf(model).drumkit, { names: [[0, 16]], sectionOf: () => 'Keys', prefix: 'kx', extra: { what: 'drum kit' }, model })
    .map((p) => {
      const rel = (p.offset - 0x10) & 0x1f;
      const column = p.label.replace(/^Byte [0-9A-F]+h/, `Byte +${hex(rel)}h`);
      return { ...p, note: (p.offset - 0x10) >> 5, column, label: column, group: `${noteName((p.offset - 0x10) >> 5)} Not shown on the unit` };
    });
  return [...keys, ...spare];
}
/** The drum map's columns: the key settings, then the bytes no page shows. */
export const KIT_SPARE_COLUMNS = ['Byte +01h bits 2-7', 'Byte +0Bh', 'Byte +0Dh bits 2-7', 'Byte +17h', 'Byte +1Dh bits 4-7', 'Byte +1Fh'];
/** 53 drum kit parameter change: taken in Global mode only (24 in the others); null (send the kit whole) for the keys
 *  53 cannot reach. It changes the kit in the unit's working memory: Store (the whole 52) keeps it over power off. */
export const kitSend = (p, _v, data, ctx) => {
  if (kitKey(p.note) == null) return null;
  const out = [...enterMode(ctx, 6, null, [6]), msg.kitParam(ctx, kitState.kit, p.note, p.si, readParam(data, p))];
  unit.last = { object: 'drumkit', at: now(), retry: () => [msg.mode(ctx, 6), out[out.length - 1]] };
  return out;
};
/** The name of key n's high drum sample (a RAM one: its number). */
function kitSample(model, d, n) {
  const at = 0x10 + 0x20 * n;
  const v = ((d[at + 2] << 8) | d[at + 3]) & 0xfff;
  const names = sampleNames(model, 'ds', model.bankIds ? d[at] : 0);
  return names ? names[v] ?? '' : `${sampleBankName(model, d[at])} ${String(v).padStart(4, '0')}`;
}
export function kitView(params, model = MICROX) {
  const byNote = new Map();
  for (const p of params) { if (!byNote.has(p.note)) byNote.set(p.note, new Map()); byNote.get(p.note).set(p.column, p); }
  const spare = [...new Set(params.filter((p) => p.spare).map((p) => p.column))];
  const columns = [...tablesOf(model).KIT_KEY.map((r) => ({ key: r[0], label: r[0] })), ...spare.map((c) => ({ key: c, label: c, help: `No ${model.name} page shows this and the OS does not use it: kept as read.` }))];
  return {
    label: 'Drum kit',
    maps: (d) => [{ key: 'kit', label: 'Keys', kit: { label: 'Keys', notes: Array.from({ length: 128 }, (_, n) => ({ note: n, label: `${noteName(n)} ${kitSample(model, d, n)}`.trim() })) } }],
    columns,
    param: (_m, col, note) => byNote.get(note)?.get(col) || null,
    channel: (_m, g) => (g.ctx?.deviceId ?? 0) & 15,
    playTitle: `Plays the note on the global channel: the ${model.name} sounds it with the program or combination selected now (select one that uses this kit).`,
    keepOrder: false,
    note: 'Each change reaches this kit at once (53 drum kit parameter change, in Global mode); keys G#8-G9 go as the whole kit.',
  };
}

// ------------------------------------------------------------------ arpeggio pattern
export const arpState = { pattern: 0 };
const STEPS = 48;
/** 6D: user pattern number, step (step data), tone (tone note number). */
export function arpParams(model = MICROX) {
  const common = fromRows(tablesOf(model).ARP, { prefix: 'a', section: 'Pattern', model }).filter((p) => p.label !== 'Fixed Note No.');
  const tones = Array.from({ length: 12 }, (_, t) => ({
    key: `at${t}`, label: `Tone ${t} Note`, section: 'Pattern', group: 'Fixed Note', offset: 0x14 + t, min: 0, max: 127,
    options: Array.from({ length: 128 }, (_x, n) => [n, noteName(n)]), si: 5, tone: t,
  }));
  // every step in one card, drawn as the step grid (arpGrid)
  const steps = Array.from({ length: STEPS }, (_, s) => fromRows(tablesOf(model).ARP_STEP, { prefix: `as${s}_`, base: 0x20 + 6 * s, section: 'Pattern', model })
    .map((p) => ({ ...p, group: 'Steps', label: `Step ${s + 1} ${p.label}`, step: s, lane: p.label }))).flat();
  const all = [...common, ...tones, ...steps];
  const spare = spareParams(all, sizeOf(model).arppattern, { names: [[0, 16]], sectionOf: () => 'Pattern', prefix: 'ax', extra: { what: 'pattern' }, model });
  return [...all, ...spare, ...arpTestParams(model)];
}
/** 6D in any mode; in Global the unit also points the current program's / combination's arpeggiator at the pattern
 *  (its GLOBAL 5 page edits "the pattern in use"), so there the pattern goes whole (69) instead: null. */
export const arpSend = (p, _v, data, ctx) => {
  if (p.test !== undefined) return p.send(readParam(data, p), ctx);
  if (unit.mode === 6) return null;
  return [msg.arpParam(ctx, arpState.pattern, p.step ?? 0, p.tone ?? 0, p.si, readParam(data, p))];
};
/** What a Tone lane is (Parameter Guide 5-1d, 5-2): not a timbre; the keys held, so there are 12. */
export const TONE_HINT = (t) => `Tone ${t}: the ${['1st', '2nd', '3rd'][t] ?? `${t + 1}th`} of up to 12 keys held (lowest first with Sort on, else in the order pressed). `
  + `With Fixed Note on, it plays its own note number instead (Tone ${t} Note, Fixed Note card). A click switches the step on or off.`;
/** The Steps card's note (row 78: the user asked for the Tones explained on the page): one line, the rest behind
 *  "More". From the Parameter Guide 5-1b (Type and its example), 5-1d (Fixed Note, Mode) and 5-2 (Tone, Flam). */
export const TONES_NOTE = 'Tones 0-11 are the keys you hold (up to 12): a step plays the Tones lit on it, and a click lights or clears one. '
  + 'With Sort on, Tone 0 is the lowest key held and Tone 1 the next up; with Sort off, the keys go in the order pressed (Sort: the '
  + 'program\'s arpeggiator, or the Test tab here). When fewer keys are held than a step\'s Tones, Arpeggio Type decides: As Played '
  + 'leaves those Tones silent, As Played (Fill) plays the last key again, Running Up starts again from the first key, Up&Down turns '
  + 'back down. With Fixed Note on, the keys only start the pattern: each Tone plays its own note number, set by the Tone 0-11 Note '
  + 'knobs of the Fixed Note card (a drum pattern: Tone 0 a kick, Tone 1 a snare...). There are 12 Tones because the arpeggiator '
  + 'takes up to 12 keys; they are not timbres. Steps after Length are not played. Gate 101 = LGT (legato), Velocity 128 = Key '
  + '(as played); Flam spreads a step\'s Tones in Tone order.';
/** The Fixed Note card's note: what the Tone knobs set. */
export const FIXED_NOTE_NOTE = 'With Fixed Note on (Setup), Tone n plays the note set here, whatever key is held. '
  + 'Fixed Note Mode: Trigger As Played sounds as many Tones as keys held (one key: Tone 0 only), Trigger All Tones sounds them '
  + 'all from one key. With Fixed Note off these notes are not used: the Tones play the keys held.';
export function arpGrid(params) {
  const lane = (label) => params.filter((p) => p.lane === label).sort((a, b) => a.step - b.step);
  const LANES = [['Pitch Offset', 'bar', -48, 48, 0], ['Gate', 'bar', 0, 101, 0], ['Velocity', 'bar', 1, 128, 1], ['Flam', 'bar', -99, 99, 0]];
  return {
    wide: true,
    note: TONES_NOTE,
    pattern: ({ data }) => ({
      length: STEPS, end: Math.max(1, Math.min(STEPS, data[0x11])), stepLabel: (i) => String(i + 1),
      lanes: [
        ...LANES.map(([label, kind, min, max, zero]) => ({ label, kind, steps: lane(label), min, max, zero })),
        ...Array.from({ length: 12 }, (_, t) => ({ label: `Tone ${t}`, kind: 'bar', steps: lane(`Tone ${t}`), min: 0, max: 1, zero: 0, height: 24, hint: TONE_HINT(t) })),
      ],
    }),
  };
}

/** GLOBAL > Arpeggio Pattern > Setup: how the pattern plays while it is edited (41 in GLOBAL mode, group 7C); no dump
 *  holds it. Labels of the bytes the page draws without a name follow the program's arpeggiator. */
export const arpTest = { values: [5, 3, 0, 80, 128, 0, 0, 0, 0, 1, 127, 0, 127, 1, 0, 0, 0, 0, 0, 120, 1] };
const ARP_TEST = [
  ['Pattern', 0, 255, 'arp'], ['Resolution', 0, 5, 'spec'], ['Octave', 0, 3, 'spec'], ['Gate', 0, 101, 'spec'], ['Velocity', 1, 129, 'spec'],
  ['Swing', -100, 100, 'spec'], ['Sort', 0, 1, 'spec'], ['Latch', 0, 1, 'spec'], ['Key Sync.', 0, 1, 'spec'], ['Keyboard', 0, 1, 'spec'],
  ['Top Key', 0, 127, 'note'], ['Bottom Key', 0, 127, 'note'], ['Top Velocity', 1, 127, 'spec'], ['Bottom Velocity', 1, 127, 'spec'],
  ['Realtime Controls', 0, 1, 'spec'], ['Realtime Controls (C)', 0, 1, 'spec'], ['Arp.Gate Control', -64, 63, 'spec'], ['Arp.Velocity Control', -64, 63, 'spec'],
  ['Arp.Length Control', -64, 63, 'spec'], ['Tempo', 40, 240, 'spec'], ['Arpeggiator Switch', 0, 1, 'spec'],
];
function specOf(name, model) {
  // the program's own rows carry the same specs: look them up by label so the indices follow the generator
  const r = tablesOf(model).PROGRAM.find((x) => x[0] === name && x[1] === 'Arp/Ctrls' && typeof x[10] === 'number' && x[10] >= 0);
  return r ? r[10] : null;
}
function arpTestParams(model = MICROX) {
  // the TRITON Le's group 39 has the first 14 (Pattern .. Bottom Velocity)
  return ARP_TEST.slice(0, model.arpTestCount ?? ARP_TEST.length).map(([label, min, max, kind], i) => {
    const spec = kind === 'spec' ? specOf(label, model) : null;
    const top = kind === 'arp' ? 4 + model.arpUsers : max;
    // choices and switches as the program's arpeggiator has them
    const options = spec != null && max - min < 8 && label !== 'Octave' ? Array.from({ length: max - min + 1 }, (_x, k) => [min + k, specText(spec, min + k, min, model)]) : null;
    const presets = tablesOf(model).ARP_PRESETS;
    return {
      key: `aq${i}`, label, section: 'Test', group: 'Test setup (GLOBAL mode)', offset: 0, min, max: top, test: i, generator: false,
      get: () => arpTest.values[i], set: (_d, v) => { arpTest.values[i] = v; },
      ...(kind === 'note' ? { options: Array.from({ length: 128 }, (_x, n) => [n, noteName(n)]) } : {}),
      ...(kind === 'arp' ? { options: Array.from({ length: top + 1 }, (_x, v) => [v, v < 5 ? `${arpLabel(v, model)} ${presets[v]}` : arpLabel(v, model)]) } : {}),
      ...(options ? { options } : spec != null ? { format: (v) => specText(spec, v, min, model) } : {}),
      help: `How the pattern plays on the ${model.name} while it is edited (GLOBAL mode, Arpeggio Pattern Setup): sent as a parameter change in GLOBAL mode; nothing keeps it.`,
      send: (v, ctx) => [...enterMode(ctx, 6, null, [6]), msg.param(ctx, 6, model.arpTestGroup ?? 0x7c, i, v)],
    };
  });
}

// ------------------------------------------------------------------ the TRITON Le's cue lists
// TABLE 10 (220 bytes each, 20 lists): the name, Tempo, Tempo Mode, then 100 steps of song (S000-S199, End, Continue to
// Step01), repeats (01-64, FS) and Load FX; the texts of SEQ P2.1 Cue Edit.
export const cueState = { list: 0 };
export function cueParams(model, songName = () => '') {
  const pad = (n, w = 3) => String(n).padStart(w, '0');
  const songs = (names) => [...Array.from({ length: model.songs }, (_, n) => [n, `S${pad(n)}: ${names(n) || ''}`.replace(/: $/, '')]), [0xff, 'End'], [0xfe, 'Continue to Step01']];
  const head = [
    { key: 'qt', label: 'Tempo', section: 'Cue list', group: 'Cue list', offset: 16, min: 40, max: 240, format: (v) => pad(v), sg: -1 },
    { key: 'qm', label: 'Tempo Mode', section: 'Cue list', group: 'Cue list', offset: 17, min: 0, max: 1, options: [[0, 'Auto'], [1, 'Manu']], sg: -1 },
  ];
  const steps = Array.from({ length: 100 }, (_, k) => {
    const at = 20 + 2 * k;
    const group = `Step ${pad(k + 1, 2)}`;
    return [
      { key: `qs${k}`, label: 'Song', section: 'Steps', group, offset: at, min: 0, max: 255, options: songs(() => ''), dynamic: () => ({ options: songs(songName) }), sg: -1 },
      { key: `qr${k}`, label: 'Rep', section: 'Steps', group, offset: at + 1, shift: 0, bits: 7, min: 0, max: 127, sg: -1,
        options: [...Array.from({ length: 64 }, (_x, r) => [r, pad(r + 1, 2)]), [127, 'FS']] },
      { key: `qf${k}`, label: 'FX', section: 'Steps', group, offset: at + 1, shift: 7, bits: 1, min: 0, max: 1, options: [[0, 'Off'], [1, 'On']], sg: -1 },
    ];
  }).flat();
  const all = [...head, ...steps];
  return [...all, ...spareParams(all, 220, { names: [[0, 16]], sectionOf: () => 'Cue list', prefix: 'qx', extra: { what: 'cue list' }, model })];
}

// ------------------------------------------------------------------ external control set
export const extState = { set: 0 };
export function extParams() {
  return fromRows(X.EXT, { prefix: 'e', section: 'Knobs' }).map((p) => (/CC Assign/.test(p.label)
    ? { ...p, options: [[-1, 'Off'], ...Array.from({ length: 120 }, (_, c) => [c, `CC#${String(c).padStart(3, '0')}`])], control: 'cc' }
    : p));
}
export const extSend = (p, _v, data, ctx) => [msg.extParam(ctx, extState.set, p.si, readParam(data, p))];

// ------------------------------------------------------------------ bytes no page shows
// re/korg/microx/work/fw_params.md section 6: program 0x22, 0x23, 0x5d, 0xb7, 0x115, 0x11a, 0x151, 0x1af, 0x1b4, 0x1ba,
// 0x1bb and spare bits; combination / multi 0x22/0x23, 0x3a/0x3b, 0x4e, 0x76 bits 4-7, timbre / track +0x1b, the Tone
// Adjust pad bytes, multi 0x4c1-0x4c3; drum kit key +0x01 bits 2-7, +0x0b, +0x0d bits 2-7, +0x17, +0x1d bits 4-7,
// +0x1f; arpeggio pattern 0x10 bits 6-7, 0x12, 0x13, step word bits 12-15. No page or code reads them (all zero in the
// unit's data): each is a typed value here, kept as read and sent with the whole object.
const hex = (o) => o.toString(16).toUpperCase().padStart(2, '0');
const bitList = (m) => {
  const on = [0, 1, 2, 3, 4, 5, 6, 7].filter((b) => (m >> b) & 1);
  const runs = [];
  for (const b of on) { const r = runs[runs.length - 1]; if (r && r[1] === b - 1) r[1] = b; else runs.push([b, b]); }
  return runs.map(([a, z]) => (a === z ? String(a) : `${a}-${z}`)).join(', ');
};
function markBits(bits, o, size, shift, nb) {
  const s = size || 1;
  if (nb) {
    let m = (2 ** nb - 1) * 2 ** (shift || 0);
    for (let i = s - 1; i >= 0; i--) { bits[o + i] |= m % 256; m = Math.floor(m / 256); }
  } else for (let i = 0; i < s; i++) bits[o + i] = 255;
}
/** The effect blocks' bytes any type uses (each type's parameters sit in the same bytes). */
function markEffects(bits) {
  for (const b of EFFECT_BLOCKS) {
    const types = b.type == null ? [90] : X.EFFECT_TYPES.map((_, i) => i);
    for (const t of types) for (const r of X.EFFECTS[t]?.[1] || []) markBits(bits, b.at + r[2], r[3], r[4], r[5]);
  }
}
/**
 * Typed values for the bits of `size` bytes no parameter of `params` covers. names: [[at, length]] (name boxes);
 * effects: the object holds effect blocks; sectionOf(offset) -> section; base / stride: a part's bytes (drum key).
 */
export function spareParams(params, size, { names = [], effects = false, sectionOf = () => undefined, prefix, group = 'Not shown on the unit', extra = {}, model = MICROX } = {}) {
  const bits = new Uint8Array(size);
  for (const [at, n] of names) for (let i = 0; i < n; i++) bits[at + i] = 255;
  if (effects) markEffects(bits);
  for (const p of params) {
    if (p.fx || p.perf !== undefined || p.test !== undefined || p.spare || p.offset == null) continue;
    if (p.group === 'On the unit only (read only)') continue;
    markBits(bits, p.offset, p.size, p.shift, p.bits);
  }
  const out = [];
  for (let o = 0; o < size; o++) {
    const mask = 255 & ~bits[o];
    if (!mask) continue;
    out.push({
      key: `${prefix}${o}`, label: mask === 255 ? `Byte ${hex(o)}h` : `Byte ${hex(o)}h bits ${bitList(mask)}`, section: sectionOf(o), group,
      offset: o, min: 0, max: mask, input: 'number', generator: false, sg: -1, spare: true,
      get: (d) => d[o] & mask, set: (d, v) => { d[o] = (d[o] & ~mask) | (v & mask); },
      help: `No ${model.name} page shows ${mask === 255 ? 'this byte' : `these bits (the value is the byte with its other bits cleared)`} and the OS does not use it (0 in the unit's data); kept as read and sent with the whole ${extra.what || 'object'}.`,
      ...extra.param,
    });
  }
  return out;
}

// ------------------------------------------------------------------ names
const ascii = (d, at, n = 16) => String.fromCharCode(...d.subarray(at, at + n)).replace(/[^\x20-\x7e]/g, ' ').replace(/\s+$/, '');
export const nameOf = (d) => ascii(d, 0);
/** A 16-character name as the unit keeps it (ASCII, padded with spaces). */
export function nameBox(at, label, send) {
  return {
    length: 16, label,
    get: (d) => ascii(d, at),
    set: (d, text) => { const out = Uint8Array.from(d); for (let i = 0; i < 16; i++) out[at + i] = i < text.length ? text.charCodeAt(i) : 32; return out; },
    send,
    help: 'Printable ASCII; sent with the whole object (names have no parameter change)',
  };
}
export const categoryLabel = (ctx, combi, v) => categoryNames(ctx, combi)[v] ?? String(v);
/** The TRITON Le song's 100 user patterns (TABLE 11: 916 + 24 x pattern, the name first). */
export const PATTERN_NAMES = Array.from({ length: 100 }, (_, k) => 916 + 24 * k);
/** Multi track names (0x3C0 + 16 x track): the names the MULTI page shows for each track. */
export const TRACK_NAME_AT = (t, model) => (model?.trackNameAt ?? 0x3c0) + 16 * t;

export { SIZE, IFX, MFX1, MFX2, MEQ };
