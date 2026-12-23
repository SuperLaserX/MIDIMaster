// Oberheim Xpander and Matrix-12 (6809). Every byte, range and text comes from the units' own OS (Xpander main 1.2, Matrix-12
// main 1.1), run in an emulator (tools/xpander/); the check of this file against both is tools/xpander/check_editor.mjs.
// Notes and evidence: docs/devices/oberheim-xpander.md.
//
// SysEx F0 10 02 <cmd> (taken only while SYSTEMX is ON). Data goes as two bytes per byte: the low 7 bits, then the top bit.
//   00 type nn  request (0 single, 1 multi)     01 type nn data  store into the memory      02 00  everything
//   0B page sub  show a page        0A (00 idx 00 op 00 lo hi)...  turn that page's knobs (idx 8-13) and press its buttons (0-5)
//   0F (the same records)  the modulation pages        0D 01 / 0D 02  the SINGLE / MULTI buttons, 0D 04-80 the voice buttons
//   10 v  (Matrix-12) voices 1-6 or 7-12 on the pages
// The Matrix-12 sends its own, longer multi as F0 10 04 01 01 nn. It also takes the Xpander's, but always into multi 00
// (its converter loses the number): this editor converts first and never sends one.
//
// The unit gives no copy of its edit buffer. So the page has two ways of editing (`target`): on the unit's own pages (heard,
// nothing stored), or every change written into the open memory. SINGLE pressed twice after an edit is "compare" on the
// unit, which then ignores program changes: a memory is always opened with MULTI, SINGLE, program change (or the reverse).
// A page takes its knobs only once it is shown, and more than ten changes at once stop the unit: gapFor, OPS.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { charRange } from '../generic/namefield.js';
import { xpanderTranslator, multiTranslator } from './oberheim-xpander-translate.js';

export const SINGLE_SIZE = 196;
export const MULTI_SIZE = { xpander: 58, matrix12: 118 };
const SLOTS = 100;
const OPS = 5; // changes per message
const PAGE_MS = { xpander: 60, matrix12: 120 }; // a page, a button or a memory shown, before the next message
const two = (n) => String(n).padStart(2, '0');
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const s8 = (v) => (v << 24) >> 24;

// ------------------------------------------------------------------ messages
const pack = (data) => Array.from(data, (b) => [b & 0x7f, b >> 7]).flat();
const x2 = (cmd, ...b) => [0xf0, 0x10, 0x02, cmd, ...b, 0xf7];
const records = (cmd, ops) => x2(cmd, ...ops.flatMap(([idx, op, v]) => [0, idx, 0, op, 0, v & 0x7f, (v >> 7) & 1]));
export const msg = {
  request: (type, n) => x2(0x00, type, n),
  single: (n, data) => x2(0x01, 0, n, ...pack(wireSingle(data))),
  multi: (n, data) => (data.length === MULTI_SIZE.matrix12 ? [0xf0, 0x10, 0x04, 0x01, 1, n, ...pack(data), 0xf7] : x2(0x01, 1, n, ...pack(data))),
  page: (page, sub) => x2(0x0b, page, sub),
  knobs: (ops) => records(0x0a, ops),
  mods: (ops) => records(0x0f, ops),
  singleButton: () => x2(0x0d, 1, 0),
  multiButton: () => x2(0x0d, 2, 0),
  voiceButton: (v) => { const bit = 4 << (v % 6); return x2(0x0d, bit & 0x7f, bit >> 7); },
  voiceBank: (upper) => x2(0x10, upper ? 1 : 0),
  program: (n, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), n],
};
const isX = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x10 && (raw[2] === 0x02 || raw[2] === 0x04);
const len = (size) => 7 + 2 * size;
const isSingle = (raw) => isX(raw) && raw[2] === 0x02 && raw[3] === 0x01 && raw[4] === 0 && raw.length === len(SINGLE_SIZE);
const isMultiX = (raw) => isX(raw) && raw[2] === 0x02 && raw[3] === 0x01 && raw[4] === 1 && raw.length === len(MULTI_SIZE.xpander);
const isMulti12 = (raw) => isX(raw) && raw[2] === 0x04 && raw[3] === 0x01 && raw[4] === 1 && raw.length === len(MULTI_SIZE.matrix12);
const isMulti = (raw) => isMultiX(raw) || isMulti12(raw);
function unpack(raw) {
  const n = (raw.length - 7) / 2;
  const d = new Uint8Array(n);
  for (let i = 0; i < n; i++) d[i] = (raw[6 + 2 * i] & 0x7f) | ((raw[7 + 2 * i] & 1) << 7);
  return d;
}

const nameAt = (d) => d.length - 8;
export const soundName = (d) => String.fromCharCode(...d.subarray(nameAt(d)).map((c) => (c >= 32 && c < 96 ? c : 32)));
export function setSoundName(d, name) {
  const s = String(name ?? '').toUpperCase();
  for (let i = 0; i < 8; i++) { const c = s.charCodeAt(i) || 32; d[nameAt(d) + i] = c >= 32 && c < 96 ? c : 32; }
  return d;
}

// ------------------------------------------------------------------ value texts, as the display shows them
export const SOURCES = ['KEYBD (keyboard)', 'LAG', 'VEL (velocity)', 'R VEL (release velocity)', 'PRESS (pressure)', 'TRK 1 (tracking)', 'TRK 2 (tracking)',
  'TRK 3 (tracking)', 'RAMP1', 'RAMP2', 'RAMP3', 'RAMP4', 'ENV 1', 'ENV 2', 'ENV 3', 'ENV 4', 'ENV 5', 'PED 1 (pedal)', 'PED 2 (pedal)',
  'LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'LFO 5', 'VIB (vibrato)', 'LEV 1 (lever)', 'LEV 2 (lever)'];
export const DESTINATIONS = ['VCO1 FRQ', 'VCO1 PW', 'VCO1 VOL', 'VCO2 FRQ', 'VCO2 PW', 'VCO2 VOL', 'VCF FRQ', 'VCF RES', 'VCA 1', 'VCA 2',
  ...[1, 2, 3, 4, 5].flatMap((n) => [`LFO${n} SPD (speed)`, `LFO${n} AMP (amplitude)`]),
  ...[1, 2, 3, 4, 5].flatMap((n) => [`ENV${n} DLY (delay)`, `ENV${n} ATK (attack)`, `ENV${n} DEC (decay)`, `ENV${n} REL (release)`, `ENV${n} AMP (amplitude)`]),
  'FM AMP', 'LAG RATE'];
const NO_SRC = 31, NO_DST = 63; // an unused modulation, as the unit stores it
/** The unit's modulation page of each destination: [page, sub]. */
export const DEST_PAGE = [[0x20, 2], [0x20, 5], [0x20, 7], [0x21, 2], [0x21, 5], [0x21, 7], [0x22, 2], [0x22, 3], [0x22, 6], [0x22, 7],
  ...[0, 1, 2, 3, 4].flatMap((n) => [[0x30 + n, 2], [0x30 + n, 7]]),
  ...[0, 1, 2, 3, 4].flatMap((n) => [2, 3, 4, 6, 7].map((s) => [0x28 + n, s])), [0x23, 2], [0x23, 6]];
const onOff = named(['OFF', 'ON']);
const FILTERS = ['1 POLE LOW', '2 POLE LOW', '3 POLE LOW', '4 POLE LOW', '1 POLE HIGH', '2 POLE HIGH', '3 POLE HIGH', '2 POLE BAND', '4 POLE BAND',
  '2 POLE NOTCH', '3 POLE PHASE', '2 HIGH+1 LOW', '3 HIGH+1 LOW', '2 NOTCH+1 LOW', '3 PHASE+1 LOW'];
const LFO_WAVES = ['TRIANGLE', 'UP SAW', 'DOWN SAW', 'SQUARE', 'RANDOM', 'NOISE', 'SAMPLE'];
const RETRIG = ['OFF', 'SINGLE', 'MULTI', 'EXTRIG (external)'];
const LFO_TRIG = ['LFO 1', 'LFO 2', 'LFO 3', 'LFO 4', 'LFO 5', 'VIB (vibrato)'];
const ZONE_MODES = ['ROTATE', 'REASSIGN', 'RESET', 'UNI-LOW (unison)', 'UNI-HIGH (unison)', 'UNI-LAST (unison)'];
const VIB_SRC = ['OFF', 'LEV 2 (lever)', 'PED 2 (pedal)'];
const CH = Array.from({ length: 16 }, (_, i) => `CH ${i + 1}`);

// ------------------------------------------------------------------ the single's parameters
// live: [page, sub, index] on the unit (index 0-5: a button, 8-13: a knob)
const amount = { min: 0, max: 63 };
function singleTable() {
  const L = [];
  const add = (section, group, key, label, offset, spec, live, screen) => L.push({ section, group, key, label, offset, ...(Array.isArray(spec) ? { options: named(spec) } : spec), live, screen });
  const flag = (section, group, key, label, offset, bit, live, screen, options = onOff, more = {}) => add(section, group, key, label, offset, { shift: bit, bits: 1, options, ...more }, live, screen);
  const modFlags = (group, k, o, page) => [['kbd', 'Keyboard', 'KEYBD'], ['lag', 'Lag', 'LAG'], ['lev', 'Lever 1', 'LEV 1'], ['vib', 'Vibrato', 'VIB']]
    .forEach(([s, label, scr], b) => flag('osc', group, `${k}${s}`, label, o, b, [page, 1, 1 + b], `MOD ${scr}`));
  for (const n of [1, 2]) {
    const o = 6 * (n - 1), pg = 0x1f + n, g = `VCO ${n}`, k = `o${n}`;
    add('osc', g, `${k}freq`, 'Frequency', o, amount, [pg, 0, 8], 'FREQ');
    add('osc', g, `${k}det`, 'Detune', o + 1, { signed: true, min: -31, max: 31, format: signed }, [pg, 0, 9], 'DETUNE');
    add('osc', g, `${k}pw`, 'Pulse width', o + 2, amount, [pg, 0, 11], 'PW');
    add('osc', g, `${k}vol`, 'Volume', o + 3, amount, [pg, 0, 13], 'VOL');
    flag('osc', g, `${k}tri`, 'Triangle', o + 5, 0, [pg, 1, 9], 'WAVE TRI');
    flag('osc', g, `${k}saw`, 'Saw', o + 5, 1, [pg, 1, 10], 'WAVE SAW');
    flag('osc', g, `${k}pul`, 'Pulse', o + 5, 2, [pg, 1, 11], 'WAVE PULSE');
    if (n === 2) {
      flag('osc', g, `${k}noi`, 'Noise', o + 5, 4, [pg, 1, 12], 'WAVE NOISE');
      flag('osc', g, `${k}syn`, 'Sync', o + 5, 3, [pg, 1, 5], 'SYNC');
    }
    modFlags(g, k, o + 4, pg);
  }
  add('osc', 'VCF / VCA', 'ffreq', 'Filter frequency', 12, { min: 0, max: 127 }, [0x22, 0, 8], 'FREQ');
  add('osc', 'VCF / VCA', 'fres', 'Resonance', 13, amount, [0x22, 0, 9], 'RES');
  add('osc', 'VCF / VCA', 'fmode', 'Filter mode', 14, FILTERS, [0x22, 0, 10], 'MODE');
  add('osc', 'VCF / VCA', 'vca1', 'VCA 1', 15, amount, [0x22, 0, 12], 'VCA1');
  add('osc', 'VCF / VCA', 'vca2', 'VCA 2', 16, amount, [0x22, 0, 13], 'VCA2');
  modFlags('VCF / VCA', 'f', 17, 0x22);
  add('osc', 'FM / Lag', 'fmamp', 'FM amount', 18, amount, [0x23, 0, 8], 'FM AMP');
  add('osc', 'FM / Lag', 'fmdst', 'FM destination', 19, ['VCO 1', 'VCF'], [0x23, 0, 9], 'FM DEST');
  add('osc', 'FM / Lag', 'lagin', 'Lag input', 20, SOURCES, [0x23, 0, 11], 'LAG IN');
  add('osc', 'FM / Lag', 'lagrate', 'Lag rate', 21, amount, [0x23, 0, 12], 'LAG RATE');
  flag('osc', 'FM / Lag', 'lagexp', 'Lag curve', 22, 1, [0x23, 1, 8], 'LINEAR', named(['LINEAR', 'EXPO (exponential)']));
  flag('osc', 'FM / Lag', 'lageq', 'Equal time', 22, 0, [0x23, 1, 11], 'EQUAL TIME', onOff, { dynamic: (d) => ({ hidden: !!(d[22] & 2) }) });
  flag('osc', 'FM / Lag', 'lagleg', 'Legato', 22, 2, [0x23, 1, 3], 'LEGATO');
  for (let n = 1; n <= 5; n++) {
    const o = 50 + 8 * n, pg = 0x27 + n, g = `Env ${n}`, k = `e${n}`;
    const trig = (d) => ({ hidden: !(d[o] & 48) });
    ['Delay', 'Attack', 'Decay', 'Sustain', 'Release', 'Amplitude'].forEach((label, i) => add('env', g, `${k}${'dadsra'[i]}${i}`, label, o + 2 + i, amount, [pg, 0, 8 + i], ['DELAY', 'ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE', 'AMP'][i]));
    flag('env', g, `${k}multi`, 'Trigger', o, 2, [pg, 1, 9], 'SINGLE', named(['SINGLE', 'MULTI']));
    flag('env', g, `${k}reset`, 'Reset', o, 0, [pg, 1, 1], 'RESET');
    flag('env', g, `${k}free`, 'Free run', o, 7, [pg, 1, 2], 'FREERUN');
    flag('env', g, `${k}dadr`, 'DADR (no sustain)', o, 6, [pg, 1, 3], 'DADR');
    flag('env', g, `${k}ext`, 'External trigger', o, 4, [pg, 1, 10], 'EXTRIG');
    flag('env', g, `${k}lfo`, 'LFO trigger', o, 5, [pg, 1, 11], 'LFOTRIG');
    add('env', g, `${k}lfon`, 'Triggered by', o + 1, { options: named(LFO_TRIG), dynamic: (d) => ({ hidden: !(d[o] & 32) }) }, [pg, 1, 12], 'LFOTRIG');
    flag('env', g, `${k}gate`, 'Gated', o, 3, [pg, 1, 13], 'GATED', onOff, { dynamic: trig });
  }
  for (let n = 1; n <= 5; n++) {
    const o = 16 + 7 * n, pg = 0x2f + n, g = `LFO ${n}`, k = `l${n}`;
    add('lfo', g, `${k}speed`, 'Speed', o, amount, [pg, 0, 8], 'SPEED');
    add('lfo', g, `${k}amp`, 'Amplitude', o + 6, amount, [pg, 0, 13], 'AMP');
    add('lfo', g, `${k}wave`, 'Wave', o + 3, LFO_WAVES, [pg, 0, 9], 'WAVE');
    add('lfo', g, `${k}smp`, 'Sampled source', o + 5, { options: named(SOURCES), dynamic: (d) => ({ hidden: d[o + 3] !== 6 }) }, [pg, 0, 10], 'SAMPLE');
    add('lfo', g, `${k}trig`, 'Retrigger', o + 1, RETRIG, [pg, 1, 10], 'RETRIG MODE');
    add('lfo', g, `${k}point`, 'Retrigger point', o + 4, { ...amount, dynamic: (d) => ({ hidden: !d[o + 1] }) }, [pg, 0, 11], 'RETRIG');
    add('lfo', g, `${k}lag`, 'Lag', o + 2, onOff.map(([, t]) => t), [pg, 1, 0], 'LAG');
  }
  for (let n = 1; n <= 4; n++) {
    const o = 113 + 3 * n, pg = 0x3f + n, g = `Ramp ${n}`, k = `r${n}`;
    add('lfo', g, `${k}rate`, 'Rate', o, amount, [pg, 0, 9], 'RATE');
    flag('lfo', g, `${k}multi`, 'Trigger', o + 1, 0, [pg, 1, 9], 'SINGLE', named(['SINGLE', 'MULTI']));
    flag('lfo', g, `${k}ext`, 'External trigger', o + 1, 1, [pg, 1, 10], 'EXTRIG');
    flag('lfo', g, `${k}lfo`, 'LFO trigger', o + 1, 2, [pg, 1, 11], 'LFOTRIG');
    add('lfo', g, `${k}lfon`, 'Triggered by', o + 2, { options: named(LFO_TRIG), dynamic: (d) => ({ hidden: !(d[o + 1] & 4) }) }, [pg, 1, 12], 'LFOTRIG');
    flag('lfo', g, `${k}gate`, 'Gated', o + 1, 3, [pg, 1, 13], 'GATED', onOff, { dynamic: (d) => ({ hidden: !(d[o + 1] & 6) }) });
  }
  for (let n = 1; n <= 3; n++) {
    const o = 92 + 6 * n, pg = 0x37 + n, g = `Tracking ${n}`, k = `t${n}`;
    add('mod', g, `${k}in`, 'Input', o, SOURCES, [pg, 0, 8], 'INPUT');
    for (let i = 1; i <= 5; i++) add('mod', g, `${k}p${i}`, `Point ${i}`, o + i, amount, [pg, 0, 8 + i], `POINT${i}`);
  }
  return L;
}

// ------------------------------------------------------------------ modulations: 20 x (source, amount, destination)
const MODS = 20;
const modAt = (d, i) => ({ src: d[128 + 3 * i], amt: d[129 + 3 * i], dst: d[130 + 3 * i] });
const used = (m) => !!m && m.src < SOURCES.length && m.dst < DESTINATIONS.length;
const slotsOf = (d) => Array.from({ length: MODS }, (_, i) => { const m = modAt(d, i); return used(m) ? m : null; });
const PER_DEST = 6;
/** The modulations the unit can hold of the page's: complete rows, six at most per destination. */
export function heldMods(d) {
  const count = new Map();
  return slotsOf(d).filter((m) => { if (!m) return false; const n = count.get(m.dst) || 0; count.set(m.dst, n + 1); return n < PER_DEST; });
}
/** The single as sent: a half-filled row goes as an unused one. */
function wireSingle(d) {
  const x = Uint8Array.from(d);
  for (let i = 0; i < MODS; i++) if (!used(modAt(x, i))) x.set([NO_SRC, 0, NO_DST], 128 + 3 * i);
  return x;
}
/**
 * The changes on the unit's modulation pages that take `slots` (what the unit holds, in its order: 20 entries, null for
 * free) to the modulations of `want`: { msgs, slots, amountsOnly }. A record's index is the place among the entries of
 * that destination; adding fills the first free entry with amount 0, deleting moves the later ones up.
 */
export function modChanges(slots0, want) {
  const slots = slots0.map((m) => (m ? { ...m } : null));
  const pos = (at) => slots.slice(0, at).filter((m) => m?.dst === slots[at].dst).length;
  const edits = [], adds = [];
  let amountsOnly = true;
  const amountOps = (at, amt, to) => {
    const cur = slots[at], p = pos(at), ops = [];
    if ((cur.amt ^ amt) & 0x3f) ops.push([p, 3, amt & 0x3f]);
    if ((cur.amt ^ amt) & 0x40) ops.push([p, 7, amt & 0x40 ? 1 : 0]);
    if ((cur.amt ^ amt) & 0x80) { ops.push([p, 6, 0]); amountsOnly = false; } // Q is a switch: it must arrive
    cur.amt = amt;
    for (const o of ops) to.push([cur.dst, o]);
  };
  const free = new Set(slots.map((m, i) => (m ? i : -1)).filter((i) => i >= 0));
  let rest = [...want];
  const pair = (test, then) => {
    rest = rest.filter((w) => { const i = [...free].find((k) => test(slots[k], w)); if (i === undefined) return true; free.delete(i); then(i, w); return false; });
  };
  pair((m, w) => m.src === w.src && m.dst === w.dst && m.amt === w.amt, () => {});
  pair((m, w) => m.src === w.src && m.dst === w.dst, (i, w) => amountOps(i, w.amt, edits));
  pair((m, w) => m.dst === w.dst, (i, w) => { amountsOnly = false; edits.push([w.dst, [pos(i), 2, w.src]]); slots[i].src = w.src; amountOps(i, w.amt, edits); });
  for (const i of [...free].sort((a, b) => b - a)) { amountsOnly = false; edits.push([slots[i].dst, [pos(i), 1, 0]]); slots.splice(i, 1); slots.push(null); }
  for (const w of rest) {
    const i = slots.indexOf(null);
    if (i < 0) break;
    amountsOnly = false;
    adds.push([w.dst, [0, 0, w.src]]);
    slots[i] = { src: w.src, amt: 0, dst: w.dst };
    amountOps(i, w.amt, adds);
  }
  return { msgs: [...pageMessages(edits), ...pageMessages(adds)], slots, amountsOnly };
}
/** [[destination, record]...] as page and change messages, in order for each destination. */
function pageMessages(list) {
  const out = [];
  for (const dst of [...new Set(list.map(([d]) => d))]) {
    const ops = list.filter(([d]) => d === dst).map(([, o]) => o);
    out.push(msg.page(...DEST_PAGE[dst]));
    for (let i = 0; i < ops.length; i += OPS) out.push(msg.mods(ops.slice(i, i + OPS)));
  }
  return out;
}
const modParams = () => Array.from({ length: MODS }, (_, s) => {
  const o = 128 + 3 * s;
  const m = { section: 'mod', group: 'Modulations', mod: true };
  return [
    { ...m, key: `m${s}src`, label: 'Source', offset: o, options: [[NO_SRC, 'OFF'], ...named(SOURCES)], get: (d) => (d[o] < SOURCES.length ? d[o] : NO_SRC), set: (d, v) => { d[o] = v; } },
    { ...m, key: `m${s}amt`, label: 'Amount', offset: o + 1, min: -63, max: 63, format: signed,
      get: (d) => (d[o + 1] & 0x40 ? -1 : 1) * (d[o + 1] & 0x3f) || 0, set: (d, v) => { d[o + 1] = (d[o + 1] & 0x80) | (v < 0 ? 0x40 : 0) | Math.abs(v); } },
    { ...m, key: `m${s}q`, label: 'Quantize', offset: o + 1, shift: 7, bits: 1, options: named(['OFF', 'Q (in semitones)']) },
    { ...m, key: `m${s}dst`, label: 'Destination', offset: o + 2, options: [[NO_DST, 'OFF'], ...named(DESTINATIONS)], get: (d) => (d[o + 2] < DESTINATIONS.length ? d[o + 2] : NO_DST), set: (d, v) => { d[o + 2] = v; } },
  ];
}).flat();

// ------------------------------------------------------------------ the multi's parameters
// The two layouts: where each voice's and each zone's bytes are.
const XP = { voices: 6, zones: 3, vib: 18, patches: 44, size: 58,
  voice: (i) => ({ transpose: i, volume: 6 + i, pan: 12 + i, input: 26 + i }),
  zone: (z) => ({ channel: 32 + z, low: 35 + 2 * z, high: 36 + 2 * z, mode: 41 + z }) };
const M12 = { voices: 12, zones: 6, vib: 60, patches: 98, size: 118,
  voice: (i) => { const o = i < 6 ? i : 24 + i; return { transpose: o, volume: o + 6, pan: o + 12, detune: o + 18, input: o + 24 }; },
  zone: (z) => { const o = 68 + 5 * z; return { channel: o, low: o + 1, high: o + 2, mode: o + 3, flags: o + 4 }; } };
export const LAYOUT = { xpander: XP, matrix12: M12 };
// CONTROLLERS is on zone 1's page alone
const ZONE_FLAGS = [['MIDI in', 'MIDI IN', 0], ['MIDI out', 'MIDI OUT', 2], ['Voice rob', 'VOICE ROB', 4], ['Keyboard', 'KEYBOARD', 8], ['Controllers', 'CONTROLLERS', 10]];

function multiTable(m12) {
  const Y = m12 ? M12 : XP;
  const L = [];
  const add = (section, group, key, label, offset, spec, live, screen, more = {}) => L.push({ section, group, key, label, offset, ...(Array.isArray(spec) ? { options: named(spec) } : spec), live, screen, ...more });
  const inputs = m12 ? [...Array.from({ length: 6 }, (_, i) => `ZONE${i + 1}`), ...CH]
    : ['ZONE1', 'ZONE2', 'ZONE3', ...Array.from({ length: 6 }, (_, i) => `CV${i + 1}`), ...CH];
  // a memory may hold OMNI here (sent over MIDI): the unit's knob stops before it
  const input = { options: [...named(inputs), [inputs.length, 'OMNI, not on the panel']] };
  for (let i = 0; i < Y.voices; i++) {
    const v = Y.voice(i), s = `v${i}`, g = `Voice ${i + 1}`, k = 8 + (i % 6), up = i > 5;
    add(s, g, `${s}patch`, 'Patch', Y.patches + i, programList({ object: 'patch', count: SLOTS }), null, 'the voice\'s patch number', { voice: i });
    add(s, g, `${s}in`, 'Input', v.input, input, [0x62, 0, k, up], m12 ? 'VASSIGN' : 'CV/MIDI');
    add(s, g, `${s}trans`, 'Transpose', v.transpose, { signed: true, min: -36, max: 24, format: signed }, [0x60, 0, k, up], 'TRANS');
    add(s, g, `${s}vol`, 'Volume', v.volume, amount, [0x67, 0, k, up], 'VOLUME');
    add(s, g, `${s}pan`, 'Pan', v.pan, ['LEFT', 'LF2', 'LF1', 'MID', 'RT1', 'RT2', 'RIGHT', m12 ? 'OFF' : 'DIR (direct output only)'], [0x61, 0, k, up], 'PAN');
    if (m12) add(s, g, `${s}det`, 'Detune', v.detune, { signed: true, min: -31, max: 31, format: signed }, [0x6a, 0, k, up], 'DETUNE');
  }
  for (let z = 0; z < Y.zones; z++) {
    const o = Y.zone(z), g = `Zone ${z + 1}`, k = `z${z}`;
    const at = (what) => (m12 ? { channel: [0x50 + z, 0, 13], low: [0x50 + z, 0, 10], high: [0x50 + z, 0, 11], mode: [0x50 + z, 0, 8] }
      : { channel: [0x64, 0, 8 + 2 * z], low: [0x65, 0, 8 + 2 * z], high: [0x65, 0, 9 + 2 * z], mode: [0x66, 0, 8 + 2 * z] })[what];
    add('zones', g, `${k}ch`, 'MIDI channel', o.channel, [...CH, 'OMNI'], at('channel'), m12 ? 'CHANNEL' : 'ZONE INPUT');
    // the unit keeps the two in order: it stops one at the other
    add('zones', g, `${k}low`, 'Lowest note', o.low, { min: 0, max: 127, set: (d, v) => { d[o.low] = Math.min(v, d[o.high]); } }, at('low'), 'LIMITS', { opens: at('high')[2] });
    add('zones', g, `${k}high`, 'Highest note', o.high, { min: 0, max: 127, set: (d, v) => { d[o.high] = Math.max(v, d[o.low]); } }, at('high'), 'LIMITS');
    add('zones', g, `${k}mode`, 'Voice mode', o.mode, ZONE_MODES, at('mode'), 'MODE');
    if (m12) ZONE_FLAGS.slice(0, z ? 4 : 5).forEach(([label, scr, idx], b) => add('zones', g, `${k}f${b}`, label, o.flags, { shift: b, bits: 1, options: onOff }, [0x50 + z, 1, idx], scr));
  }
  const V = Y.vib, vib = (key, label, o, spec, live, screen) => add('vib', 'Vibrato', key, label, V + o, spec, live, screen);
  vib('vspeed', 'Speed', 0, amount, [0x68, 0, 8], 'SPEED');
  vib('vamp', 'Amplitude', 3, amount, [0x68, 0, 13], 'AMP');
  vib('vwave', 'Wave', 2, LFO_WAVES.slice(0, 6), [0x68, 0, 9], 'WAVE');
  vib('vlag', 'Lag', 1, onOff.map(([, t]) => t), [0x68, 1, 0], 'LAG');
  vib('vssrc', 'Speed source', 4, VIB_SRC, [0x68, 1, 9], 'SPEED=');
  vib('vsamt', 'Speed amount', 6, { ...amount, format: signed }, [0x68, 1, 10], 'SPEED=');
  vib('vasrc', 'Amplitude source', 5, VIB_SRC, [0x68, 1, 12], 'AMP=');
  vib('vaamt', 'Amplitude amount', 7, { ...amount, format: signed }, [0x68, 1, 13], 'AMP=');
  return L;
}

// ------------------------------------------------------------------ start values, as the units' own memory reset leaves them
export function initSingle(name = 'INIT') {
  const d = new Uint8Array(SINGLE_SIZE);
  d.set([12, 0, 31, 63, 13, 2, 12, 0, 31, 63, 13, 2, 48, 0, 3, 63, 0, 5, 0, 0, 0, 10, 0]);
  for (let i = 0; i < 5; i++) { d.set([56, 0, 0, 0, 0, 0, 63], 23 + 7 * i); d.set([0, 0, 0, 0, 0, 63, 0, 63], 58 + 8 * i); }
  for (let i = 0; i < 3; i++) d.set([0, 0, 15, 31, 47, 63], 98 + 6 * i);
  for (let i = 0; i < 4; i++) d.set([31, 0, 0], 116 + 3 * i);
  for (let i = 0; i < MODS; i++) d.set([NO_SRC, 0, NO_DST], 128 + 3 * i);
  d.set([12, 32, 6, 13, 63, 9], 128);
  return setSoundName(d, name);
}
export function initMulti(m12, name = 'INIT') {
  const Y = m12 ? M12 : XP;
  const d = new Uint8Array(Y.size);
  for (let i = 0; i < Y.voices; i++) { const v = Y.voice(i); d[v.transpose] = 244; d[v.volume] = 63; d[v.pan] = m12 ? 3 : [0, 1, 2, 4, 5, 6][i]; }
  d.set([56, 0, 0, 0, 0, 1, 0, 63], Y.vib);
  for (let z = 0; z < Y.zones; z++) { const o = Y.zone(z); d[o.channel] = 16; d[o.high] = 127; if (o.flags) d[o.flags] = z ? 13 : 31; }
  return setSoundName(d, name);
}
/** What a memory keeps of each byte of a single: found by writing every value in the emulator. */
export function storedSingle(d) {
  const x = wireSingle(d);
  for (let i = 128; i < 188; i += 3) { x[i] &= 31; x[i + 2] &= 63; }
  return x;
}

// ------------------------------------------------------------------ simulator (demo mode, tests)
function simulate(m12) {
  const table = singleTable(), mtable = multiTable(m12);
  const st = {
    mode: 'single', single: 0, multi: 0, page: [0x20, 0], upper: false, protect: false, voice: null,
    edit: initSingle(), editMulti: initMulti(m12),
    singles: Array.from({ length: SLOTS }, (_, i) => initSingle(`INIT ${two(i)}`)),
    multis: Array.from({ length: SLOTS }, (_, i) => initMulti(m12, `MULTI ${two(i)}`)),
  };
  const Y = m12 ? M12 : XP;
  const value = (p, v) => (p.signed ? s8(v) : v);
  return {
    state: st,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) {
        if (d[1] >= SLOTS) return [];
        if (st.voice !== null) st.editMulti[Y.patches + st.voice] = d[1];
        else if (st.mode === 'single') { st.single = d[1]; st.edit = Uint8Array.from(st.singles[d[1]]); } else { st.multi = d[1]; st.editMulti = Uint8Array.from(st.multis[d[1]]); }
        return [];
      }
      if (!isX(d)) return null;
      const [, , , cmd, a, b] = d;
      if (cmd === 0x00) return b >= SLOTS ? [] : a === 0 ? [msg.single(b, st.singles[b])] : a === 1 ? [msg.multi(b, st.multis[b])] : [];
      if (cmd === 0x01 && b < SLOTS && !st.protect) {
        if (isSingle(d)) st.singles[b] = storedSingle(unpack(d));
        else if (m12 ? isMulti12(d) : isMultiX(d)) st.multis[b] = unpack(d);
        else if (m12 && isMultiX(d)) st.multis[0] = toMatrix12(unpack(d));
      } else if (cmd === 0x02) {
        return [...st.singles.map((x, n) => msg.single(n, x)).reverse(), ...st.multis.map((x, n) => msg.multi(n, x)).reverse()];
      } else if (cmd === 0x0b) st.page = [a, b];
      else if (cmd === 0x10) st.upper = !!(a & 1);
      else if (cmd === 0x0d) {
        const bits = a | (b << 7);
        if (bits === 1 || bits === 2) { st.mode = bits === 1 ? 'single' : 'multi'; st.voice = null; } else st.voice = Math.log2(bits / 4) + (st.upper ? 6 : 0);
      } else if (cmd === 0x0a || cmd === 0x0f) {
        for (let i = 4; i + 6 < d.length; i += 7) {
          const [idx, op, v] = [d[i + 1], d[i + 3], d[i + 5] | (d[i + 6] << 7)];
          if (cmd === 0x0f) { simMod(st, idx, op, v); continue; }
          const multi = st.page[0] >= 0x50;
          const p = (multi ? mtable : table).find((x) => x.live && x.live[0] === st.page[0] && x.live[1] === st.page[1] && x.live[2] === idx && (x.live[3] === undefined || !m12 || x.live[3] === st.upper));
          if (p) writeRaw(multi ? st.editMulti : st.edit, p, value(p, v));
        }
      }
      return [];
    },
  };
}
const writeRaw = (d, p, v) => { d[p.offset] = p.bits ? (d[p.offset] & ~(1 << p.shift)) | ((v & 1) << p.shift) : v & 0xff; };
function simMod(st, idx, op, v) {
  const dst = DEST_PAGE.findIndex(([p, s]) => p === st.page[0] && s === st.page[1]);
  if (dst < 0) return;
  const slots = slotsOf(st.edit);
  const mine = slots.map((m, i) => (m?.dst === dst ? i : -1)).filter((i) => i >= 0);
  const at = mine[idx];
  if (op === 0) { const f = slots.indexOf(null); if (f >= 0 && mine.length < PER_DEST) slots[f] = { src: v, amt: 0, dst }; }
  else if (at === undefined) return;
  else if (op === 1) { slots.splice(at, 1); slots.push(null); }
  else if (op === 2) slots[at].src = v;
  else if (op === 3) slots[at].amt = (slots[at].amt & 0xc0) | v;
  else if (op === 6) slots[at].amt ^= 0x80;
  else if (op === 7) slots[at].amt = (slots[at].amt & 0xbf) | (v ? 0x40 : 0);
  slots.forEach((m, i) => st.edit.set(m ? [m.src, m.amt, m.dst] : [NO_SRC, 0, NO_DST], 128 + 3 * i));
}

// ------------------------------------------------------------------ Xpander multi <-> Matrix-12 multi
/** An Xpander multi as the Matrix-12's own OS turns it (B290): both halves of the voices play it, CV inputs become zone 6. */
export function toMatrix12(x) {
  const d = initMulti(true);
  const input = (v) => (v <= 2 ? v : v <= 8 ? 5 : v - 3);
  for (let i = 0; i < 12; i++) {
    const a = XP.voice(i % 6), b = M12.voice(i);
    d[b.transpose] = x[a.transpose]; d[b.volume] = x[a.volume]; d[b.pan] = x[a.pan]; d[b.detune] = 0; d[b.input] = input(x[a.input]);
    d[M12.patches + i] = x[XP.patches + (i % 6)];
  }
  d.set(x.subarray(XP.vib, XP.vib + 8), M12.vib);
  for (let z = 0; z < 3; z++) { const a = XP.zone(z), b = M12.zone(z); for (const k of ['channel', 'low', 'high', 'mode']) d[b[k]] = x[a[k]]; }
  d.set(x.subarray(50), 110);
  return d;
}
/** A Matrix-12 multi for the Xpander: voices 1-6 and zones 1-3 (the unit has no such conversion). `lost`: what does not fit. */
export function toXpander(x) {
  const d = initMulti(false);
  const lost = [];
  for (let i = 0; i < 6; i++) {
    const a = M12.voice(i), b = XP.voice(i), v = x[a.input];
    d[b.transpose] = x[a.transpose]; d[b.volume] = x[a.volume]; d[b.pan] = x[a.pan]; d[XP.patches + i] = x[M12.patches + i];
    d[b.input] = v <= 2 ? v : v <= 5 ? 0 : v + 3;
    if (v > 2 && v <= 5) lost.push(`voice ${i + 1} in zone ${v + 1} → zone 1`);
    if (x[a.detune]) lost.push('Voice detune');
  }
  // the second six playing what the first six play (a converted Xpander multi) lose nothing
  const same = Array.from({ length: 6 }, (_, i) => { const a = M12.voice(i), b = M12.voice(i + 6); return x[M12.patches + i] === x[M12.patches + 6 + i] && Object.keys(a).every((k) => x[a[k]] === x[b[k]]); }).every(Boolean);
  if (!same) lost.push('Voices 7 to 12');
  d.set(x.subarray(M12.vib, M12.vib + 8), XP.vib);
  for (let z = 0; z < 3; z++) { const a = M12.zone(z), b = XP.zone(z); for (const k of ['channel', 'low', 'high', 'mode']) d[b[k]] = x[a[k]]; }
  d.set(x.subarray(110), 50);
  return { data: d, lost: [...new Set(lost)] };
}

// ------------------------------------------------------------------ monitor text, library
const kindName = (raw) => (raw[2] === 0x04 ? 'Matrix-12' : 'Xpander');
function describe(raw) {
  if (!isX(raw)) return null;
  const c = raw[3];
  if (isSingle(raw)) return `Xpander / Matrix-12 single ${two(raw[5])} "${soundName(unpack(raw)).trimEnd()}"`;
  if (isMulti(raw)) return `${kindName(raw)} multi ${two(raw[5])} "${soundName(unpack(raw)).trimEnd()}"`;
  const known = {
    0x00: () => `request ${raw[4] ? 'multi' : 'single'} ${two(raw[5])}`, 0x02: () => 'request everything', 0x0a: () => 'change on the page shown', 0x0f: () => 'change on the modulation page shown',
    0x0b: () => `show page ${raw[4].toString(16).toUpperCase()}.${raw[5]}`, 0x10: () => `voices ${raw[4] & 1 ? '7-12' : '1-6'}`,
    0x0d: () => { const b = raw[4] | (raw[5] << 7); return `${b === 1 ? 'SINGLE' : b === 2 ? 'MULTI' : 'voice'} button`; },
  };
  return `Xpander / Matrix-12 ${known[c]?.() ?? `command ${c.toString(16)}`}`;
}
function libraryItems(msgs) {
  const items = [];
  for (const m of msgs) {
    const type = isSingle(m) ? 'patch' : isMulti(m) ? 'performance' : null;
    if (type) items.push({ key: `${type}${items.length}`, label: `${type === 'patch' ? 'Single' : 'Multi'} ${two(m[5])}`, name: soundName(unpack(m)).trimEnd(), object: type, msgs: [m] });
  }
  return items;
}
function sendQuestion(msgs) {
  const list = msgs.map((m) => Array.from(m));
  const count = (test, one, many) => { const n = [...new Set(list.filter(test).map((m) => m[5]))]; return n.length > 1 ? `${n.length} ${many}` : n.length ? `${one} ${two(n[0])}` : null; };
  const what = [count(isSingle, 'single', 'singles'), count(isMulti, 'multi', 'multis')].filter(Boolean);
  return what.length ? `This replaces ${what.join(' and ')} in the unit's memory. Send?` : null;
}
/** The time from the start of a message until the unit takes the next one: its own length, and the work it causes. */
export const gapFor = (m12) => (b) => {
  const page = m12 ? PAGE_MS.matrix12 : PAGE_MS.xpander, wire = b.length * 0.32;
  if ((b[0] & 0xf0) === 0xc0) return page;
  if (!isX(b)) return 0;
  if ([0x0b, 0x0d, 0x10].includes(b[3])) return wire + page;
  if (b[3] === 0x0a || b[3] === 0x0f) return wire + (page / 2) * (1 + Math.floor((b.length - 5) / 7) / 4);
  return wire;
};

// ------------------------------------------------------------------ definition
/** The editor for one model: {name, id, m12}. */
export function makeXpander({ name, id, m12 }) {
  const Y = m12 ? M12 : XP;
  // patch / multi: the memories the pages show; write: changes go into them; mode: the unit's, as this editor set it;
  // slots: the modulations of the unit's sound, known once a memory is opened; key: the queue key of the last message built
  const unit = { patch: 0, write: false, multi: 0, multiWrite: false, keep: false, mode: null, slots: null, key: null, seq: 0 };
  const must = () => { unit.key = `step${unit.seq += 1}`; }; // a message that must go out: nothing replaces it in the queue
  const openMsgs = (kind, n, ctx) => (kind === 'single' ? [msg.multiButton(), msg.singleButton(), msg.program(n, ctx)] : [msg.singleButton(), msg.multiButton(), msg.program(n, ctx)]);
  const enter = (mode) => { if (!unit.mode || unit.mode === mode) return []; unit.mode = mode; must(); return [mode === 'single' ? msg.singleButton() : msg.multiButton()]; };

  const sendMods = (data, key) => {
    if (!unit.slots) return [];
    const c = modChanges(unit.slots, heldMods(data));
    if (!c.msgs.length) return [];
    unit.key = key;
    const pre = enter('single');
    if (!c.amountsOnly) must();
    unit.slots = c.slots;
    return [...pre, ...c.msgs];
  };
  const writeSingle = (data, ctx) => { unit.mode = 'single'; unit.slots = slotsOf(wireSingle(data)); unit.key = 'patch'; return [msg.single(unit.patch, data), ...openMsgs('single', unit.patch, ctx)]; };
  const writeMulti = (data, ctx) => { unit.mode = 'multi'; unit.key = 'multi'; return [msg.multi(unit.multi, data), ...openMsgs('multi', unit.multi, ctx)]; };
  const byteOf = (p, v) => (p.signed ? v & 0xff : v);
  const pageOf = ([page, sub, , upper]) => [...(m12 && upper !== undefined ? [msg.voiceBank(upper)] : []), msg.page(page, sub)];
  const voicePatch = (i, n, ctx) => [...(m12 ? [msg.voiceBank(i > 5)] : []), msg.voiceButton(i), msg.program(n, ctx), msg.multiButton()];

  const keyed = (p) => Object.defineProperty(p, 'sendKey', { enumerable: true, get: () => unit.key || p.key });
  const help = (p, about) => ({ ...p, help: `On the unit: ${p.screen}${about ? `. ${about}` : ''}` });
  const patchParams = [...singleTable().map((p) => help(p)), ...modParams().map((p) => ({ ...p }))].map((p) => keyed({
    ...p,
    send: (v, ctx, data) => {
      if (unit.write) return writeSingle(data, ctx);
      if (p.mod) return sendMods(data, p.key);
      unit.key = p.key;
      return [...enter('single'), ...pageOf(p.live), msg.knobs([[p.live[2], 0, byteOf(p, v)]])];
    },
  }));
  const multiParams = multiTable(m12).map((p) => keyed({
    ...help(p),
    send: (v, ctx, data) => {
      if (unit.multiWrite) return writeMulti(data, ctx);
      unit.key = p.key;
      const pre = enter('multi');
      if (p.voice !== undefined) { must(); return [...pre, ...voicePatch(p.voice, v, ctx)]; }
      return [...pre, ...pageOf(p.live), msg.knobs([[p.live[2], 0, byteOf(p, v)]])];
    },
  }));
  /** Every value of an object on the unit's own pages (nothing stored). */
  const allPages = (params, data) => {
    const pages = new Map();
    for (const p of params) {
      if (!p.live) continue;
      const k = p.live.filter((_, i) => i !== 2).join();
      if (!pages.has(k)) pages.set(k, { live: p.live, ops: [] });
      const raw = p.bits ? (data[p.offset] >> p.shift) & 1 : data[p.offset];
      if (p.opens) pages.get(k).ops.push([p.opens, 0, 127]); // the unit's old upper limit would stop the lower one
      pages.get(k).ops.push([p.live[2], 0, raw]);
    }
    const out = [];
    for (const { live, ops } of pages.values()) { out.push(...pageOf(live)); for (let i = 0; i < ops.length; i += OPS) out.push(msg.knobs(ops.slice(i, i + OPS))); }
    return out;
  };
  // messages that must arrive in order whatever else is changed meanwhile: no key, so the queue drops none
  async function playSingle(api, data) {
    if (!unit.slots) await openPatch(api, unit.patch);
    api.send([...enter('single'), ...allPages(patchParams, data), ...sendMods(data)]);
  }
  async function playMulti(api, data) {
    const ctx = api.ctx;
    if (unit.mode !== 'multi') await openMulti(api, unit.multi);
    api.send([...allPages(multiParams, data), ...Array.from({ length: Y.voices }, (_, i) => voicePatch(i, data[Y.patches + i], ctx)).flat()]);
  }

  const isMine = m12 ? isMulti12 : isMultiX;
  const multiFrom = (raw) => { const d = unpack(raw); return isMine(raw) ? d : m12 ? toMatrix12(d) : toXpander(d).data; };
  const read = (api, type, n) => api.request(msg.request(type, n), (raw) => (type ? isMine(raw) : isSingle(raw)) && raw[5] === n, unpack);
  const switchMode = (key) => (v) => { const on = String(v) === '1'; if (on !== unit[key]) { unit[key] = on; unit.keep = on; setTimeout(() => { unit.keep = false; }, 300); } };
  const kept = (api) => { const k = unit.keep; unit.keep = false; return k && api.data ? Uint8Array.from(api.data) : null; };
  async function openPatch(api, n) {
    const d = await read(api, 0, n);
    unit.patch = n; unit.mode = 'single'; unit.slots = slotsOf(d);
    api.send(openMsgs('single', n, api.ctx));
    return d;
  }
  async function openMulti(api, n) {
    const d = await read(api, 1, n);
    unit.multi = n; unit.mode = 'multi';
    api.send(openMsgs('multi', n, api.ctx));
    return d;
  }
  const label = (kind, n, ctx) => { const t = ctx?.names?.[kind]?.get?.(`0:${n}`); return `${two(n)}${t ? ` ${String(t).trim()}` : ''}`; };
  const replace = (kind, what, n, ctx) => `Write this ${what} into ${what} ${label(kind, n, ctx)}? It replaces the ${what} stored there.`;
  const scan = (type) => async (api, _bank, onName, stop) => { for (let i = 0; i < SLOTS && !stop?.(); i++) onName(i, soundName(await read(api, type, i))); };
  const nameField = (send) => ({
    length: 8, get: (d) => soundName(d).trimEnd(), set: setSoundName, upper: true, chars: charRange(32, 95), help: 'Capitals, digits and punctuation', send,
  });
  const target = (key, what, n) => ({
    label: 'Changes', title: 'Where changes go',
    options: () => [[0, 'Heard only (not stored)'], [1, `Written into ${what} ${two(n())}`]],
    value: () => (unit[key] ? 1 : 0), set: switchMode(key),
  });
  const slots = (kind, type, what, labelText) => ({
    label: labelText, banks: [[0, `${labelText} 00-99`]], count: SLOTS, slotLabel: (_b, i) => two(i),
    note: `Edit reads a ${what} and selects it on the unit. The unit must be on this editor's MIDI channel for Play.`,
    writable: () => true, name: soundName, namesOnOpen: false,
    recall: (_b, i, ctx) => { unit.mode = type ? 'multi' : 'single'; if (!type) unit.slots = null; return openMsgs(type ? 'multi' : 'single', i, ctx); },
    fetch: (api, _b, i) => (type ? openMulti : openPatch)(api, i),
    scanBank: scan(type),
    store: (_b, i, _ctx, data) => (type ? msg.multi : msg.single)(i, data),
    write: (_b, i, data) => (type ? msg.multi : msg.single)(i, data),
    storeQuestion: (_b, i, ctx) => replace(kind, what, i, ctx),
  });
  const TR = xpanderTranslator(patchParams, { modelId: id, unitName: name, init: initSingle });
  const MT = multiTranslator({ modelId: id, unitName: name, m12, layout: Y, init: () => initMulti(m12), toMatrix12, toXpander });
  const voiceList = Array.from({ length: Y.voices }, (_, i) => i);

  const def = {
    id,
    coverage: `Edits every ${name} single, with its 20 modulations, and every multi, with its ${Y.voices} voices, ${Y.zones} zones and vibrato, in the words of its display. Reads and writes the 100 singles and 100 multis and makes a complete dump. Built from the ${m12 ? 'Matrix-12 OS 1.1' : 'Xpander OS 1.2'} and checked against it in an emulator, not on hardware.`,
    unitSetup: [
      { name: 'SYSTEMX', value: 'ON', where: 'MASTER page MIDI, ENABLES', need: 'everything this editor reads and sends.', more: 'It is off after a memory reset.', required: true },
      { name: 'PATCH', value: 'ON', where: 'MASTER page MIDI, ENABLES', need: 'opening a single or a multi on the unit.', more: 'Set the channel of this editor to the unit\'s basic channel.' },
      { name: 'Memory protect', value: 'OFF', need: 'writing singles and multis.' },
    ],
    sysex: { manufacturer: [0x10], model: 0x02 },
    minGap: 20,
    gapAfter: gapFor(m12),
    describe,
    recognise: (raw) => isSingle(raw) || isMulti(raw),
    isRequest: (raw) => isX(raw) && (raw[3] === 0x00 || raw[3] === 0x02),
    simulate: () => simulate(m12),
    objects: [
      {
        key: 'patch', page: 'Single', icon: '◆', label: 'Single', size: SINGLE_SIZE, fetchOnOpen: false,
        init: () => initSingle(),
        fetch: async (api) => kept(api) || openPatch(api, unit.patch),
        params: patchParams,
        name: soundName, setName: setSoundName,
        nameField: nameField((d, ctx) => (unit.write ? writeSingle(d, ctx) : null)),
        toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
        sections: [{ key: 'osc', label: 'VCO / VCF / VCA' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs / Ramps' }, { key: 'mod', label: 'Modulation' }],
        cols: 3,
        layout: [
          { group: 'VCO 1' }, { group: 'VCO 2' }, { group: 'VCF / VCA' }, { group: 'FM / Lag' },
          ...[1, 2, 3, 4, 5].map((n) => ({ group: `Env ${n}` })), ...[1, 2, 3, 4, 5].map((n) => ({ group: `LFO ${n}` })), ...[1, 2, 3, 4].map((n) => ({ group: `Ramp ${n}` })),
          { group: 'Modulations', rows: Array.from({ length: MODS }, (_, s) => ({ label: String(s + 1), keys: [`m${s}src`, `m${s}amt`, `m${s}q`, `m${s}dst`] })), wide: true },
          ...[1, 2, 3].map((n) => ({ group: `Tracking ${n}` })),
        ],
        groupInfo: { Modulations: { note: 'Up to six sources per destination. A row counts once it has a source and a destination.' } },
        target: target('write', 'single', () => unit.patch),
        warning: () => (unit.write ? `Every change replaces single ${two(unit.patch)} in the unit's memory.` : unit.slots ? null : 'Open a single with Edit first: until then modulation changes are not sent.'),
        note: 'Open a single with Edit in the list: the unit cannot say which one is selected. A new name goes to the unit when the single is written.',
        sendAll: {
          label: 'Write single', title: 'Write the whole single into the open memory',
          build: (data, ctx) => writeSingle(data, ctx), question: (_d, ctx) => replace('patch', 'single', unit.patch, ctx),
        },
        toSyx: (data) => msg.single(unit.patch, data),
        fromSyx: (msgs) => { const m = msgs.find(isSingle); return m ? unpack(m) : null; },
        actions: [
          { label: 'Play on the unit', title: `Send every value to the sound now playing, without storing it (about ${m12 ? 20 : 12} seconds)`, run: (api) => playSingle(api, Uint8Array.from(api.data)) },
          { label: 'Init', title: 'Start from a basic single (not sent)', run: (api) => api.setData(initSingle()) },
        ],
        slots: slots('patch', 0, 'single', 'Singles'),
      },
      {
        // key: a performance to the Head Library
        key: 'performance', page: 'Multi', icon: '⇶', label: 'Multi', size: Y.size, fetchOnOpen: false, namesFrom: ['patch'],
        init: () => initMulti(m12),
        fetch: async (api) => kept(api) || openMulti(api, unit.multi),
        params: multiParams,
        name: soundName, setName: setSoundName,
        nameField: nameField((d, ctx) => (unit.multiWrite ? writeMulti(d, ctx) : null)),
        toCommon: (d) => MT.toCommon(d), fromCommon: (c, base) => MT.fromCommon(c, base),
        sections: [{ key: 'voices', label: 'Voices' }, { key: 'zones', label: 'Zones' }, { key: 'vib', label: 'Vibrato' }, ...voiceList.map((i) => ({ key: `v${i}`, label: `Voice ${i + 1}` }))],
        multi: {
          tab: 'voices', label: 'Voices', count: Y.voices, section: (i) => `v${i}`, partLabel: (i) => `Voice ${i + 1}`,
          columns: [{ label: 'Patch', params: ['Patch'], role: 'patch' }, { label: 'Input', params: ['Input'], role: 'channel' }, { label: 'Transpose', params: ['Transpose'] },
            { label: 'Volume', params: ['Volume'] }, { label: 'Pan', params: ['Pan'] }, ...(m12 ? [{ label: 'Detune', params: ['Detune'] }] : [])],
          channels: CH.map((t, i) => [i + (m12 ? 6 : 9), t]),
          note: `Input: a zone shares its notes among its voices; a MIDI channel plays the voice alone${m12 ? '' : '; CV1-6 is the voice\'s CV and gate input'}. Patch names show after Read names on the Single page.`,
        },
        cols: 3,
        target: target('multiWrite', 'multi', () => unit.multi),
        warning: () => (unit.multiWrite ? `Every change replaces multi ${two(unit.multi)} in the unit's memory.` : 'A new name goes to the unit only when the multi is written.'),
        note: 'Open a multi with Edit in the list.',
        sendAll: {
          label: 'Write multi', title: 'Write the whole multi into the open memory',
          build: (data, ctx) => writeMulti(data, ctx), question: (_d, ctx) => replace('performance', 'multi', unit.multi, ctx),
        },
        toSyx: (data) => msg.multi(unit.multi, data),
        fromSyx: (msgs) => { const m = msgs.find(isMulti); return m ? multiFrom(m) : null; },
        actions: [
          { label: 'Play on the unit', title: `Send every value to the multi now playing, without storing it (about ${m12 ? 20 : 12} seconds)`, run: (api) => playMulti(api, Uint8Array.from(api.data)) },
          { label: 'Init', title: 'Start from a basic multi (not sent)', run: (api) => api.setData(initMulti(m12)) },
        ],
        slots: slots('performance', 1, 'multi', 'Multis'),
      },
    ],
    // one entry per bank, a request per sound (the next one goes out when the last is in)
    fullDump: [[0, 'Single', 'Singles 00-99', isSingle, 0.2], [1, 'Multi', 'Multis 00-99', isMine, 0.1]].flatMap(([type, one, entry, match, seconds]) => Array.from({ length: SLOTS }, (_, i) => (
      { label: `${one} ${two(i)}`, entry, bytes: () => msg.request(type, i), accept: (m) => match(m) && m[5] === i, expect: 1, timeout: 2000, seconds }))),
    libraryItems,
    sendQuestion,
    // the other model's multi goes in this unit's own form (a Matrix-12 stores an Xpander's in multi 00 whatever its number)
    rewriteOnSend: (m) => (isMulti(m) && !isMine(m) ? [msg.multi(m[5], multiFrom(m))] : null),
    templates: [
      { label: 'SINGLE button', bytes: () => msg.singleButton() },
      { label: 'MULTI button', bytes: () => msg.multiButton() },
      { label: 'Show page VCF/VCA', bytes: () => msg.page(0x22, 0) },
    ],
    midiNotes: [
      'Program change 0-99 selects a single, or a multi in multi mode, on the basic channel (PATCH ON).',
      'The master settings cannot be read or sent over MIDI: only the unit\'s panel and cassette port carry them.',
      'The unit does not answer an identity request.',
    ],
  };
  return { def, unit, patchParams, multiParams };
}

const made = makeXpander({ name: 'Xpander', id: 'oberheim-xpander', m12: false });
export const _test = made;
export default made.def;
