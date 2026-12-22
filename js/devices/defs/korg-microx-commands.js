// Korg microX: the edit commands of the UTILITY menus (the OS 1.05 menu texts, re/korg/microx/work/fw_strings.txt;
// what each does: the Parameter Guide and Korg's microX Editor, read statically, work/dll/korg_editor.md). Each works
// on the editor's copy and is then sent as the unit takes it: a program, combination or multi to its edit buffer, a
// drum kit, arpeggio pattern or external control set as its own dump (into the microX's memory).
//
//   PROG      Copy Oscillator, Swap Oscillator, Swap LFO 1&2 (of OSC1 / OSC2), Copy Arpeggiator, Copy Insert Effect,
//             Copy Master Effect, Swap Master Effect
//   COMBI     Detune BPM Adjust, Copy Arpeggiator, Copy Insert Effect, Copy Master Effect, Swap Master Effect
//   MULTI     Copy From Combi (with Effects, To Track 1-8 / 9-16), GM Initialize, Detune BPM Adjust, the copies above
//   GLOBAL    Copy Scale, Copy Drum Kit, Copy Key Setup, Copy Arpeggio Pattern, Initialize Steps, Copy Step,
//             Delete Step, Insert Step, Rotate Step, Reset Ext. Control Setup
// (Write / Rename / Dump are the slots, the name boxes and the Branch Library; Select by Category is the program
// lists; Solo Selected Timbre / Track, DKit IFX Patch (a timbre setting here), Load Preload Data, Change all bank
// references and Half Damper Calibration work on the unit only: docs/devices/korg-microx.md.)

import * as X from './korg-microx-data.js';
import { SIZE, programLabel, arpLabel, EFFECT_BLOCKS, loadEffectDefaults, noteName } from './korg-microx-params.js';
import { msg, dumpData, ask, serial } from './korg-microx-midi.js';
import { MICROX, kitLabel, kitCount, gmKitCount } from './korg-microx-model.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

const [IFX, MFX1, MFX2, MEQ] = EFFECT_BLOCKS;
const BLOCKS = { IFX, MFX1, MFX2 };
const OSC_AT = [0x86, 0x120];
const OSC_SIZE = 0x9a;
const PB = ['A', 'B', 'C', 'D', 'E'];

// ------------------------------------------------------------------ reading stored items
const READ = {
  program: (ctx, bank, n) => [msg.programsRequest(ctx, 2, bank, n), 0x4c, SIZE.program],
  combination: (ctx, bank, n) => [msg.combisRequest(ctx, 2, bank, n), 0x4d, SIZE.combination],
  multi: (ctx, _b, n) => [msg.multisRequest(ctx, 1, n), 0x48, SIZE.multi],
  drumkit: (ctx, _b, n) => [msg.kitsRequest(ctx, 1, n), 0x52, SIZE.drumkit],
  arppattern: (ctx, _b, n) => [msg.arpsRequest(ctx, 1, n), 0x69, SIZE.arppattern],
  setup: (ctx, _b, n) => [msg.extRequest(ctx, 1, n), 0x6e, SIZE.extcontrol],
};
/** One stored item, read from the microX (for use inside a serial read); its size is the definition's object's (the
 *  TRITON Le's combination is 352 bytes). */
export async function readStoredNow(api, object, bank, n) {
  const [bytes, want, own] = READ[object](api.ctx, bank, n);
  const size = api.g?.def?.objects?.find((o) => o.key === object)?.size ?? own;
  const raw = await ask(api, bytes, want, Math.ceil((size * 8) / 7) + 16);
  const d = dumpData(raw);
  if (d.length < size) throw new Error(`The ${api.g?.def?.unitName || 'microX'} sent a short ${object} dump.`);
  return d.slice(0, size);
}
export const readStored = serial(readStoredNow);

// ------------------------------------------------------------------ source choices
const nameIn = (ctx, object, bank, i) => String(ctx?.names?.[object]?.get?.(`${bank}:${i}`) ?? '').trim();
const withName = (label, name) => (name ? `${label} ${name}` : label);
/** Stored items as select options {value 'object:bank:n', label}. */
export function storedChoices(ctx, object, model = MICROX) {
  const out = [];
  if (object === 'program') for (let b = 0; b < model.programBanks; b++) for (let i = 0; i < 128; i++) out.push({ value: `program:${b}:${i}`, label: withName(`Program ${programLabel((b << 7) | i, false, model)}`, nameIn(ctx, 'program', b, i)) });
  if (object === 'combination') for (let b = 0; b < 3; b++) for (let i = 0; i < 128; i++) out.push({ value: `combination:${b}:${i}`, label: withName(`Combination ${PB[b]}${String(i).padStart(3, '0')}`, nameIn(ctx, 'combination', b, i)) });
  // (the TRITON Le's songs are not stored items: its song in the editor is the choice)
  if (object === 'multi' && !model.song) for (let i = 0; i < 128; i++) out.push({ value: `multi:0:${i}`, label: withName(`Multi ${String(i).padStart(3, '0')}`, nameIn(ctx, 'multi', 0, i)) });
  if (object === 'drumkit') for (let i = 0; i < kitCount(model); i++) out.push({ value: `drumkit:0:${i}`, label: withName(kitLabel(model, i), nameIn(ctx, 'drumkit', 0, i)) });
  if (object === 'arppattern') for (let i = 0; i < model.arpUsers; i++) out.push({ value: `arppattern:0:${i}`, label: withName(arpLabel(i + 5, model), nameIn(ctx, 'arppattern', 0, i)) });
  return out;
}
/** The item a choice names: the editor's copy ('edit:object') or a stored one read from the microX. */
async function source(api, choice) {
  const [a, b, c] = String(choice).split(':');
  if (a === 'edit') {
    const d = api.g?.objectData?.[b];
    if (!d) throw new Error(`The editor has no ${b} yet: open its page first.`);
    return { object: b, data: Uint8Array.from(d) };
  }
  return { object: a, data: await readStored(api, a, Number(b), Number(c)) };
}
const editChoice = (object, label) => ({ value: `edit:${object}`, label });

// ------------------------------------------------------------------ params by label
const byLabel = (params, keep) => {
  const m = new Map();
  for (const p of params) if (!p.spare && p.perf === undefined && p.test === undefined && !p.fx && keep(p) && !m.has(p.label)) m.set(p.label, p);
  return m;
};
function copyValues(dst, dstMap, src, srcMap, name = (l) => l) {
  for (const [label, p] of dstMap) {
    const q = srcMap.get(name(label));
    if (q) writeParam(dst, p, readParam(src, q));
  }
}

// ------------------------------------------------------------------ oscillators and LFOs
/** Copy Oscillator: an oscillator of a program (its OSC, pitch, filter, amp and LFO settings) into this one's. */
export function copyOscillator(dst, src, from, to) {
  const d = Uint8Array.from(dst);
  d.set(src.subarray(OSC_AT[from], OSC_AT[from] + OSC_SIZE), OSC_AT[to]);
  return d;
}
/** Swap Oscillator: OSC1 and OSC2 change places (Double programs). */
export function swapOscillators(dst) {
  const d = Uint8Array.from(dst);
  d.set(dst.subarray(OSC_AT[1], OSC_AT[1] + OSC_SIZE), OSC_AT[0]);
  d.set(dst.subarray(OSC_AT[0], OSC_AT[0] + OSC_SIZE), OSC_AT[1]);
  return d;
}
/** Swap LFO 1&2 of OSC1 / OSC2: every LFO page setting (a modulation that names LFO2 stays as it is, as on the unit). */
export function swapLfos(dst, params, osc) {
  const d = Uint8Array.from(dst);
  const a = byLabel(params, (p) => p.group === `OSC${osc + 1} LFO1`);
  const b = byLabel(params, (p) => p.group === `OSC${osc + 1} LFO2`);
  copyValues(d, a, dst, b);
  copyValues(d, b, dst, a);
  return d;
}

// ------------------------------------------------------------------ arpeggiators
const ARP_FIELDS = ['Pattern', 'Resolution', 'Octave', 'Gate', 'Velocity', 'Swing', 'Sort', 'Latch', 'Key Sync.', 'Keyboard', 'Top Key', 'Bottom Key', 'Top Velocity', 'Bottom Velocity'];
/** The arpeggiator settings of a program, or arpeggiator A / B of a combination or multi, by field name. */
function arpMap(params, object, which) {
  const m = new Map();
  const isProg = object === 'program';
  for (const p of params) {
    if (p.spare) continue;
    if (isProg && (p.group === 'Arpeggiator' || p.group === 'Arp Scan Zone') && ARP_FIELDS.includes(p.label)) m.set(p.label, p);
    if (!isProg && p.group === `Arp. ${which}` && ARP_FIELDS.includes(p.label)) m.set(p.label, p);
    if (!isProg && p.group === 'Arp Scan Zone' && p.label.startsWith(`${which}-`)) m.set(p.label.slice(2), p);
  }
  const tempo = params.find((p) => p.label === 'Tempo' && (p.group === 'Arpeggiator' || p.group === 'Arp Setup'));
  if (tempo) m.set('Tempo', tempo);
  return m;
}
/** Copy Arpeggiator: the pattern settings (and the tempo) of another program, or arpeggiator A / B of a combination
 *  or multi, into this one's (A or B in a combination or multi). */
export function copyArpeggiator(P, dst, dstObject, dstWhich, src, srcObject, srcWhich) {
  const d = Uint8Array.from(dst);
  copyValues(d, arpMap(P[dstObject], dstObject, dstWhich), src, arpMap(P[srcObject], srcObject, srcWhich));
  return d;
}

// ------------------------------------------------------------------ effects
const FLAG = 0x11; // the block's on / off byte (bit 6) after its type
/** Copy Insert / Master Effect: a block's type, parameters and on / off into another block (as the unit, the routing
 *  and levels around it stay). */
export function copyEffect(dst, dstBlock, src, srcBlock) {
  const d = Uint8Array.from(dst);
  const to = BLOCKS[dstBlock];
  const from = BLOCKS[srcBlock];
  d.set(src.subarray(from.at, from.at + 0x10), to.at);
  d[to.type] = src[from.type];
  d[to.at + FLAG] = (d[to.at + FLAG] & ~0x40) | (src[from.at + FLAG] & 0x40);
  return d;
}
/** Swap Master Effect: MFX1 and MFX2 change places (types, parameters, on / off). */
export function swapMasterEffects(dst) {
  return copyEffect(copyEffect(dst, 'MFX1', dst, 'MFX2'), 'MFX2', dst, 'MFX1');
}

// ------------------------------------------------------------------ combination and multi
const PART = 0x1c;
const TA = { combination: 0x160, multi: 0x240 };
const TA_SIZE = 0x18;
// Status: a combination INT, Off, EXT, EX2; a multi INT, Off, BTH, EXT, EX2
const STATUS_TO_MULTI = [0, 1, 3, 4];
const STATUS_TO_COMBI = [0, 1, 0, 2, 3];
const setStatus = (d, at, v) => { d[at + 2] = (d[at + 2] & 0x1f) | ((v & 7) << 5); };
/** The bits of `size` bytes the parameters `keep` covers. */
function maskOf(params, size, keep) {
  const m = new Uint8Array(size);
  for (const p of params) {
    if (p.spare || p.perf !== undefined || p.test !== undefined || p.offset == null || p.readOnly || !keep(p)) continue;
    if (p.fx) {
      const b = EFFECT_BLOCKS.find((x) => x.key === p.fx);
      const end = b.type == null ? MEQ_END : b.at + 0x10;
      for (let o = b.at; o < end && o < size; o++) m[o] = 255;
      continue;
    }
    const s = p.size || 1;
    if (p.bits) {
      let v = (2 ** p.bits - 1) * 2 ** (p.shift || 0);
      for (let i = s - 1; i >= 0; i--) { m[p.offset + i] |= v % 256; v = Math.floor(v / 256); }
    } else for (let i = 0; i < s; i++) m[p.offset + i] = 255;
  }
  return m;
}
const MEQ_END = MEQ.at + Math.max(...(X.EFFECTS[90]?.[1] || []).map((r) => r[2] + (r[3] || 1)), 1);
const FX_GROUPS = new Set(['IFX Setup', 'IFX', 'MFX Setup', 'MFX1', 'MFX2', 'Master EQ']);
const isCommon = (p) => !/^t\d/.test(p.section || '');
const MASKS = new WeakMap(); // per model's parameters
/** The models with Tone Adjust (the microX and X50; not the TRITON Le). */
const hasTA = (P) => P.combination.some((p) => p.group === 'Tone Adjust');
function commonMasks(P) {
  if (MASKS.has(P)) return MASKS.get(P);
  const all = maskOf(P.multi, 0x80, isCommon);
  const fx = maskOf(P.multi, 0x80, (p) => isCommon(p) && (FX_GROUPS.has(p.group) || !!p.fx));
  MASKS.set(P, { all, fx });
  return MASKS.get(P);
}
/** Copy From Combi: the combination's settings into the multi (its name and the track names stay); with effects, its
 *  insert and master effects and master EQ too; its 8 timbres into tracks 1-8 or 9-16. */
export function copyCombiIntoMulti(P, multi, combi, { effects = true, to = 0, keepName = true } = {}) {
  const d = Uint8Array.from(multi);
  const { all, fx } = commonMasks(P);
  for (let o = keepName ? 16 : 0; o < 0x80; o++) {
    const m = o < 16 ? 255 : effects ? all[o] : all[o] & ~fx[o];
    d[o] = (d[o] & ~m) | (combi[o] & m);
  }
  for (let t = 0; t < 8; t++) {
    const at = 0x80 + PART * (t + 8 * to);
    d.set(combi.subarray(0x80 + PART * t, 0x80 + PART * (t + 1)), at);
    setStatus(d, at, STATUS_TO_MULTI[(combi[0x80 + PART * t + 2] >> 5) & 3]);
    if (hasTA(P)) d.set(combi.subarray(TA.combination + TA_SIZE * t, TA.combination + TA_SIZE * (t + 1)), TA.multi + TA_SIZE * (t + 8 * to));
  }
  return d;
}
/** A multi's common settings and first 8 tracks as a combination (the Head Library's cross-copy). */
export function copyMultiIntoCombi(P, combi, multi, { keepName = true } = {}) {
  const d = Uint8Array.from(combi);
  const { all } = commonMasks(P);
  for (let o = keepName ? 16 : 0; o < 0x80; o++) {
    const m = o < 16 ? 255 : all[o];
    d[o] = (d[o] & ~m) | (multi[o] & m);
  }
  for (let t = 0; t < 8; t++) {
    const at = 0x80 + PART * t;
    d.set(multi.subarray(at, at + PART), at);
    setStatus(d, at, STATUS_TO_COMBI[Math.min(4, (multi[at + 2] >> 5) & 7)]);
    if (hasTA(P)) d.set(multi.subarray(TA.multi + TA_SIZE * t, TA.multi + TA_SIZE * (t + 1)), TA.combination + TA_SIZE * t);
  }
  return d;
}

/** Detune BPM Adjust: the timbre's / track's Detune moved by the pitch that turns From bpm into To bpm (added to
 *  the Detune it has: set From with Detune at +0000). */
export function detuneBpm(P, object, dst, part, from, to) {
  const d = Uint8Array.from(dst);
  const p = P[object].find((x) => x.section === `t${part}` && x.label === 'Detune (BPM Adj.)');
  const cents = Math.round(1200 * Math.log2(to / from));
  writeParam(d, p, Math.max(-1200, Math.min(1200, readParam(d, p) + cents)));
  return d;
}

/** GM Initialize (MULTI): tracks 1-9 and 11-16 G001 Acoustic Piano, track 10 g(d)001 STANDARD Kit (BUS DKit), pan
 *  C064, volume 100, BUS L/R, Send1 0, Send2 40; MFX1 St. Chorus and MFX2 Rev Smth. Hall at their defaults, Return1 127,
 *  Return2 50; the rest stays (the Parameter Guide's "GM Initialize Parameters" table). */
export function gmInitialize(P, dst, model = MICROX) {
  const gm = model.gmBank ?? 5; // G (the TRITON Le: bank 4), g(d) the next
  const d = Uint8Array.from(dst);
  const F = new Map(P.multi.filter((p) => !p.spare).map((p) => [`${p.section}|${p.group}|${p.label}`, p]));
  const set = (s, g, l, v) => { const p = F.get(`${s}|${g}|${l}`); if (p) writeParam(d, p, v); };
  for (let t = 0; t < 16; t++) {
    const s = `t${t}`;
    set(s, 'Program', 'Program Select', t === 9 ? ((gm + 1) << 7) : (gm << 7));
    set(s, 'Mixer', 'Pan', 64);
    set(s, 'Mixer', 'Volume', 100);
    set(s, 'BUS', 'BUS Select', t === 9 ? 0 : 1);
    set(s, 'BUS', 'Send1(MFX1)', 0);
    set(s, 'BUS', 'Send2(MFX2)', 40);
  }
  d[MFX1.type] = 16; loadEffectDefaults(d, MFX1, 16);
  d[MFX2.type] = 53; loadEffectDefaults(d, MFX2, 53);
  set('MasterFX', 'MFX Setup', 'Return1', 127);
  set('MasterFX', 'MFX Setup', 'Return2', 50);
  return d;
}

// ------------------------------------------------------------------ global
/** Copy Scale: one user octave scale (12 notes) over another. */
export function copyScale(dst, from, to) {
  const d = Uint8Array.from(dst);
  d.set(dst.subarray(8 + 12 * from, 8 + 12 * from + 12), 8 + 12 * to);
  return d;
}

// ------------------------------------------------------------------ drum kits
const KEY = 0x20;
const keyAt = (k) => 0x10 + KEY * k;
/** Copy Drum Kit: another kit's keys over this kit's (the name stays). */
export function copyDrumKit(dst, src) {
  const d = Uint8Array.from(dst);
  d.set(src.subarray(0x10, SIZE.drumkit), 0x10);
  return d;
}
/** Copy Key Setup: `count` keys from `from` (this kit or another) onto `to` and up. */
export function copyKeySetup(dst, src, from, to, count = 1) {
  const d = Uint8Array.from(dst);
  for (let i = 0; i < count && from + i < 128 && to + i < 128; i++) d.set(src.subarray(keyAt(from + i), keyAt(from + i) + KEY), keyAt(to + i));
  return d;
}

// ------------------------------------------------------------------ arpeggio patterns
const STEP = 6;
const STEPS = 48;
const stepAt = (s) => 0x20 + STEP * s;
/** An empty step: no tone, pitch +00, gate 50%, velocity 64, flam 0 (the steps past Length in every factory pattern). */
const initStep = () => Uint8Array.of(0, 50, 64, 0, 0, 0);
const EMPTY_STEP = initStep;
export function copyPattern(dst, src) {
  const d = Uint8Array.from(dst);
  d.set(src.subarray(16, SIZE.arppattern), 16);
  return d;
}
/** Initialize Steps: every step empty. */
export function initializeSteps(dst) {
  const d = Uint8Array.from(dst);
  for (let s = 0; s < STEPS; s++) d.set(initStep(), stepAt(s));
  return d;
}
/** Copy Step: `count` steps from `from` onto `to` and right. */
export function copySteps(dst, from, to, count = 1) {
  const d = Uint8Array.from(dst);
  for (let i = 0; i < count && from + i < STEPS && to + i < STEPS; i++) d.set(dst.subarray(stepAt(from + i), stepAt(from + i) + STEP), stepAt(to + i));
  return d;
}
/** Delete Step: the step goes, the later steps move one to the left (the last becomes empty). */
export function deleteStep(dst, at) {
  const d = Uint8Array.from(dst);
  d.set(dst.subarray(stepAt(at + 1), stepAt(STEPS)), stepAt(at));
  d.set(EMPTY_STEP(), stepAt(STEPS - 1));
  return d;
}
/** Insert Step: an empty step at `at`, the later steps one to the right (the 48th drops off). */
export function insertStep(dst, at) {
  const d = Uint8Array.from(dst);
  d.set(dst.subarray(stepAt(at), stepAt(STEPS - 1)), stepAt(at + 1));
  d.set(EMPTY_STEP(), stepAt(at));
  return d;
}
/** Rotate Step: the steps up to Length move one place (Forward: step 1 to 2 ... the last to 1). */
export function rotateSteps(dst, forward = true) {
  const d = Uint8Array.from(dst);
  const n = Math.max(1, Math.min(STEPS, dst[0x11]));
  for (let s = 0; s < n; s++) {
    const from = forward ? (s + n - 1) % n : (s + 1) % n;
    d.set(dst.subarray(stepAt(from), stepAt(from) + STEP), stepAt(s));
  }
  return d;
}

// ------------------------------------------------------------------ external control sets
/** Reset Ext. Control Setup: Korg's reset (its editor): the name "ExternalSet000" (000 whatever the set), every knob
 *  on channel 1, CC#000. */
export function resetExtSet() {
  const d = new Uint8Array(SIZE.extcontrol);
  const name = 'ExternalSet000  ';
  for (let i = 0; i < 16; i++) d[i] = name.charCodeAt(i);
  return d;
}

// ------------------------------------------------------------------ the actions
const OSC_CHOICES = [{ value: '0', label: 'OSC1' }, { value: '1', label: 'OSC2' }];
const keyChoices = () => Array.from({ length: 128 }, (_, k) => ({ value: String(k), label: noteName(k) }));
const stepChoices = () => Array.from({ length: STEPS }, (_, s) => ({ value: String(s), label: `Step ${s + 1}` }));
const countChoices = (n, what) => Array.from({ length: n }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${what}${i ? 's' : ''}` }));
const SOURCES = {
  program: (ctx, model) => [editChoice('program', 'The program in the editor'), ...storedChoices(ctx, 'program', model)],
  sound: (ctx, model) => [editChoice('program', 'The program in the editor'), editChoice('combination', 'The combination in the editor'), editChoice('multi', 'The multi in the editor'),
    ...storedChoices(ctx, 'program', model), ...storedChoices(ctx, 'combination', model), ...storedChoices(ctx, 'multi', model)],
};
const AB = [{ value: 'A', label: 'Arpeggiator A' }, { value: 'B', label: 'Arpeggiator B' }];
const FX_CHOICES = [{ value: 'IFX', label: 'Insert effect' }, { value: 'MFX1', label: 'Master effect 1' }, { value: 'MFX2', label: 'Master effect 2' }];

/**
 * The UTILITY commands of an object as page actions. P: the params of every object; done(api, data): put the result in
 * the editor and send it as the unit takes it (wholeIn / the item's dump).
 */
export function commandActions(object, P, done, model = MICROX) {
  const run = (label, title, fn, extra = {}) => ({
    label, title, ...extra,
    run: async (api) => { try { const d = await fn(api); if (d) await done(api, d); } catch (err) { api.toast(err.message, 'warn', 6000); } },
  });
  const ask1 = (api, title, fields, ok = 'Copy') => api.form(title, fields, ok);
  const copyArp = run('Copy Arpeggiator', 'Another program\'s arpeggiator, or arpeggiator A / B of a combination or multi, into this one\'s', async (api) => {
    const f = await ask1(api, 'Copy Arpeggiator', [
      { key: 'src', label: 'From', type: 'select', options: SOURCES.sound(api.ctx, model), value: `edit:${object}` },
      { key: 'from', label: 'From (combination / multi)', type: 'select', options: AB, value: 'A' },
      ...(object === 'program' ? [] : [{ key: 'to', label: 'To', type: 'select', options: AB, value: 'A' }]),
    ]);
    if (!f) return null;
    const s = await source(api, f.src);
    return copyArpeggiator(P, api.data, object, f.to || 'A', s.data, s.object, f.from);
  });
  const copyIfx = run('Copy Insert Effect', 'An effect of another program, combination or multi into the insert effect', async (api) => {
    const f = await ask1(api, 'Copy Insert Effect', [
      { key: 'src', label: 'From', type: 'select', options: SOURCES.sound(api.ctx, model), value: `edit:${object}` },
      { key: 'fx', label: 'Effect', type: 'select', options: FX_CHOICES, value: 'IFX' },
    ]);
    if (!f) return null;
    const s = await source(api, f.src);
    return copyEffect(api.data, 'IFX', s.data, f.fx);
  });
  const copyMfx = run('Copy Master Effect', 'An effect of another program, combination or multi into a master effect', async (api) => {
    const f = await ask1(api, 'Copy Master Effect', [
      { key: 'src', label: 'From', type: 'select', options: SOURCES.sound(api.ctx, model), value: `edit:${object}` },
      { key: 'fx', label: 'Effect', type: 'select', options: FX_CHOICES, value: 'MFX1' },
      { key: 'to', label: 'To', type: 'select', options: FX_CHOICES.slice(1), value: 'MFX1' },
    ]);
    if (!f) return null;
    const s = await source(api, f.src);
    return copyEffect(api.data, f.to, s.data, f.fx);
  });
  const swapMfx = run('Swap Master Effect', 'Master effects 1 and 2 change places', async (api) => swapMasterEffects(api.data));
  const parts = object === 'multi' ? 16 : 8;
  const detune = run('Detune BPM Adjust', 'Detune a timbre / track so that a loop played at From bpm plays at To bpm', async (api) => {
    const f = await ask1(api, 'Detune BPM Adjust', [
      { key: 'part', label: object === 'multi' ? 'Track' : 'Timbre', type: 'select', options: Array.from({ length: parts }, (_, i) => ({ value: String(i), label: String(i + 1) })), value: '0' },
      { key: 'from', label: 'From (bpm)', type: 'number', value: 120, min: 40, max: 240 },
      { key: 'to', label: 'To (bpm)', type: 'number', value: 120, min: 40, max: 240 },
    ], 'Adjust');
    if (!f) return null;
    const from = Math.max(40, Math.min(240, Number(f.from) || 120));
    const to = Math.max(40, Math.min(240, Number(f.to) || 120));
    return detuneBpm(P, object, api.data, Number(f.part), from, to);
  });

  if (object === 'program') {
    return [
      run('Copy Oscillator', 'An oscillator of this or another program (its OSC, pitch, filter, amp and LFO settings) into OSC1 or OSC2', async (api) => {
        const f = await ask1(api, 'Copy Oscillator', [
          { key: 'src', label: 'From program', type: 'select', options: SOURCES.program(api.ctx, model), value: 'edit:program' },
          { key: 'from', label: 'From', type: 'select', options: OSC_CHOICES, value: '0' },
          { key: 'to', label: 'To', type: 'select', options: OSC_CHOICES, value: '1' },
        ]);
        if (!f) return null;
        const s = await source(api, f.src);
        return copyOscillator(api.data, s.data, Number(f.from), Number(f.to));
      }),
      run('Swap Oscillator', 'OSC1 and OSC2 change places (Double programs)', async (api) => swapOscillators(api.data),
        { disabled: (g) => ((g.objectData?.program?.[0x6c] & 3) === 1 ? null : 'The program is not Double (Oscillator Mode)') }),
      run('Swap LFO 1&2', 'LFO1 and LFO2 of an oscillator change places', async (api) => {
        const f = await ask1(api, 'Swap LFO 1&2', [{ key: 'osc', label: 'Of', type: 'select', options: OSC_CHOICES, value: '0' }], 'Swap');
        return f ? swapLfos(api.data, P.program, Number(f.osc)) : null;
      }),
      copyArp, copyIfx, copyMfx, swapMfx,
    ];
  }
  if (object === 'combination') return [detune, copyArp, copyIfx, copyMfx, swapMfx];
  if (object === 'multi') {
    return [
      run('Copy From Combi', 'A combination\'s settings and its 8 timbres into this multi (the multi and track names stay)', async (api) => {
        const f = await ask1(api, 'Copy From Combi', [
          { key: 'src', label: 'Combination', type: 'select', options: [editChoice('combination', 'The combination in the editor'), ...storedChoices(api.ctx, 'combination', model)], value: 'edit:combination' },
          { key: 'fx', label: 'with Effects', type: 'select', options: [{ value: '1', label: 'Yes' }, { value: '0', label: 'No' }], value: '1' },
          { key: 'to', label: 'To', type: 'select', options: [{ value: '0', label: 'Track 1 to 8' }, { value: '1', label: 'Track 9 to 16' }], value: '0' },
        ]);
        if (!f) return null;
        const s = await source(api, f.src);
        if (s.object !== 'combination') throw new Error('Choose a combination.');
        return copyCombiIntoMulti(P, api.data, s.data, { effects: f.fx === '1', to: Number(f.to) });
      }),
      run('GM Initialize', 'The multi set up for GM: G001 on every track, the GM drum kit on track 10, chorus and reverb', async (api) => (
        (await api.confirm('GM Initialize', 'Set the tracks to GM programs (track 10: drums) and the master effects to chorus and reverb?', 'Initialize')) ? gmInitialize(P, api.data, model) : null)),
      detune, copyArp, copyIfx, copyMfx, swapMfx,
    ];
  }
  if (object === 'global') {
    const scales = Array.from({ length: 16 }, (_, i) => ({ value: String(i), label: `Octave Scale ${String(i).padStart(2, '0')}` }));
    return [run('Copy Scale', 'One user octave scale over another', async (api) => {
      const f = await ask1(api, 'Copy Scale', [{ key: 'from', label: 'From', type: 'select', options: scales, value: '0' }, { key: 'to', label: 'To', type: 'select', options: scales, value: '1' }]);
      return f ? copyScale(api.data, Number(f.from), Number(f.to)) : null;
    })];
  }
  if (object === 'drumkit') {
    return [
      run('Copy Drum Kit', `Another kit's keys over this kit's (the name stays; the GM kits ${kitCount(model)}-${kitCount(model) + gmKitCount(model) - 1} are copied on the ${model.name})`, async (api) => {
        const f = await ask1(api, 'Copy Drum Kit', [{ key: 'src', label: 'From', type: 'select', options: storedChoices(api.ctx, 'drumkit', model), value: 'drumkit:0:0' }]);
        if (!f) return null;
        return copyDrumKit(api.data, (await source(api, f.src)).data);
      }),
      run('Copy Key Setup', 'One key, or several in a row, of this or another kit onto other keys', async (api) => {
        const f = await ask1(api, 'Copy Key Setup', [
          { key: 'src', label: 'From kit', type: 'select', options: [editChoice('drumkit', 'This kit'), ...storedChoices(api.ctx, 'drumkit', model)], value: 'edit:drumkit' },
          { key: 'from', label: 'From key', type: 'select', options: keyChoices(), value: '36' },
          { key: 'count', label: 'Keys', type: 'select', options: countChoices(128, 'key'), value: '1' },
          { key: 'to', label: 'To key', type: 'select', options: keyChoices(), value: '37' },
        ]);
        if (!f) return null;
        return copyKeySetup(api.data, (await source(api, f.src)).data, Number(f.from), Number(f.to), Number(f.count));
      }),
    ];
  }
  if (object === 'arppattern') {
    return [
      run('Copy Arpeggio Pattern', 'Another user pattern over this one (the name stays)', async (api) => {
        const f = await ask1(api, 'Copy Arpeggio Pattern', [{ key: 'src', label: 'From', type: 'select', options: storedChoices(api.ctx, 'arppattern', model), value: 'arppattern:0:0' }]);
        return f ? copyPattern(api.data, (await source(api, f.src)).data) : null;
      }),
      run('Initialize Steps', 'Every step empty', async (api) => ((await api.confirm('Initialize Steps', 'Empty every step of this pattern?', 'Initialize')) ? initializeSteps(api.data) : null)),
      run('Copy Step', 'A step, or several in a row, onto other steps', async (api) => {
        const f = await ask1(api, 'Copy Step', [
          { key: 'from', label: 'From step', type: 'select', options: stepChoices(), value: '0' },
          { key: 'count', label: 'Steps', type: 'select', options: countChoices(STEPS, 'step'), value: '1' },
          { key: 'to', label: 'To step', type: 'select', options: stepChoices(), value: '1' },
        ]);
        return f ? copySteps(api.data, Number(f.from), Number(f.to), Number(f.count)) : null;
      }),
      run('Delete Step', 'A step goes; the later steps move one to the left', async (api) => {
        const f = await ask1(api, 'Delete Step', [{ key: 'at', label: 'Step', type: 'select', options: stepChoices(), value: '0' }], 'Delete');
        return f ? deleteStep(api.data, Number(f.at)) : null;
      }),
      run('Insert Step', 'An empty step; the later steps move one to the right (step 48 drops off)', async (api) => {
        const f = await ask1(api, 'Insert Step', [{ key: 'at', label: 'Step', type: 'select', options: stepChoices(), value: '0' }], 'Insert');
        return f ? insertStep(api.data, Number(f.at)) : null;
      }),
      run('Rotate Step', 'The steps up to Length move one place', async (api) => {
        const f = await ask1(api, 'Rotate Step', [{ key: 'dir', label: 'Direction', type: 'select', options: [{ value: 'f', label: 'Forward' }, { value: 'b', label: 'Backward' }], value: 'f' }], 'Rotate');
        return f ? rotateSteps(api.data, f.dir === 'f') : null;
      }),
    ];
  }
  if (object === 'setup') {
    return [run('Reset Ext. Control Setup', 'This set back to Korg\'s reset: "ExternalSet000", every knob channel 1, CC#000', async (api) => (
      (await api.confirm('Reset Ext. Control Setup', 'Reset this external control set?', 'Reset')) ? resetExtSet() : null))];
  }
  return [];
}

export const _test = { OSC_AT, OSC_SIZE, MEQ_END, STATUS_TO_MULTI, STATUS_TO_COMBI, stepAt, keyAt };
