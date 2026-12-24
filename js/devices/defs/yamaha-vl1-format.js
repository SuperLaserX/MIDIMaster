// Yamaha VL1 (OS V2.00): a voice, the system settings and a micro tuning as editor data, and the messages for them
// (docs/devices/yamaha-vl1.md). The object data are the unit's own bytes, as its dumps carry them:
//   voice:  3068 bytes: common 0-107, element 1 at 108, element 2 at 1588 (1480 each)
//           (a VL7's: the first 1588, it has one element)
//   system: 64 bytes; micro tuning: 266 bytes (128 keys of two, a name of 10); the VL1-m's program change table: 128 bytes
// Values of two bytes are 7 bits each, high first; signed ones in two's complement of 8, 9 or 10 bits.

import * as D from './yamaha-vl1-data.js';
import { initVl } from './yamaha-ex-vl.js';

export const YAMAHA = 0x43;
export const COM_SIZE = 108, ELE_SIZE = 1480, VOICE_SIZE = COM_SIZE + 2 * ELE_SIZE, SYSTEM_SIZE = 64, TUNING_SIZE = 266;
export const EL = [COM_SIZE, COM_SIZE + ELE_SIZE], ONE_SIZE = EL[1], TABLE_SIZE = 128;
export const NAME_LEN = 10, ELE_NAME = 231, GREETING_LEN = 20;
export const KEY_MODE = 16, VOICE_MODE = 17, PART = 3, MOD = 61, FBD = 75, REV = 95;
/** Common settings only units with two elements have (Yamaha's MIDI document marks them "VL1,1-m only"). */
export const TWO_ELEMENTS = new Set([16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 28, 38, 40, 42, 44, 46, 48, 51, 52, 62, 63]);
export const TYPES = D.TYPES;

// ------------------------------------------------------------------ values
const SPAN = { 4: 256, 5: 512, 7: 1024 }; // the signed kinds of two bytes
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export const sizeOf = (t) => (TYPES[t][2] > 2 ? 2 : 1);
/** The value of type t at byte at. */
export function getValue(d, at, t) {
  const k = TYPES[t][2], b = d[at] & 127;
  if (k === 1) return b;
  if (k === 2) return b > 63 ? b - 128 : b;
  const v = b * 128 + (d[at + 1] & 127), s = SPAN[k];
  return s && v >= s / 2 ? v - s : v;
}
/** The bytes of a value of type t. */
export function valueBytes(v, t) {
  const k = TYPES[t][2];
  if (k < 3) return [v & 127];
  const r = v < 0 ? v + SPAN[k] : v;
  return [(r >> 7) & 127, r & 127];
}
const plus = (v) => (v > 0 ? `+${v}` : String(v));
/** How the unit shows value v of type t. */
export function textOf(t, v) {
  const [lo, , , f] = TYPES[t];
  if (Array.isArray(f)) return f[v - lo] ?? String(v);
  if (f === 'note') return noteName(v);
  if (f === 'oct3') return `${(v / 256).toFixed(3)} oct`;
  if (f?.[0] === '/') return `${((v + 1) / Number(f.slice(1))).toFixed(3)} ms`;
  return `${lo < 0 ? plus(v) : v}${f ?? ''}`;
}
const LISTED = new Map();
const optionsOf = (t) => { if (!LISTED.has(t)) { const [lo, hi] = TYPES[t]; LISTED.set(t, Array.from({ length: hi - lo + 1 }, (_, i) => [lo + i, textOf(t, lo + i)])); } return LISTED.get(t); };
const isList = (t) => D.LISTS.has(t) || TYPES[t][3] === 'note';
/** What a value type makes of a parameter: range, texts and control. */
const viewOf = (t) => ({ min: TYPES[t][0], max: TYPES[t][1], options: isList(t) ? optionsOf(t) : undefined, format: (v) => textOf(t, v), control: !isList(t) && TYPES[t][1] - TYPES[t][0] > 400 ? 'number' : undefined });

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
export const EDIT = 0x7f; // memory type: the voice being played
/** What a dump holds: [the name in its header, data bytes]. */
export const DUMPS = { voice: ['LM 20117VC', VOICE_SIZE], system: ['LM 20117SY', SYSTEM_SIZE], tuning: ['LM  8101MT', TUNING_SIZE], program: ['LM 20117PR', TABLE_SIZE] };
const place = (kind, type, no) => (kind === 'tuning' ? [...Array(15).fill(0), no] : [type, no, ...Array(14).fill(0)]);
/** Ask for a dump: a voice (type 0 and its number, or EDIT), the system, a micro tuning (0-1 Internal, 2-85 Preset). */
export const askDump = (ctx, kind, type = 0, no = 0) => [0xf0, YAMAHA, 0x20 | dev(ctx), 0x7a, ...ascii(DUMPS[kind][0]), ...place(kind, type, no), 0xf7];
export function dumpMsg(ctx, kind, data, type = 0, no = 0) {
  const body = [...ascii(DUMPS[kind][0]), ...place(kind, type, no), ...Array.from(data, (b) => b & 127)];
  return [0xf0, YAMAHA, dev(ctx), 0x7a, body.length >> 7, body.length & 127, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
}
/** A dump taken apart: { kind, type, no, data }, or null (another message, a wrong length or checksum). */
export function parseDump(raw) {
  const b = Array.from(raw ?? []);
  if (b[0] !== 0xf0 || b[1] !== YAMAHA || (b[2] & 0xf0) || b[3] !== 0x7a || b.at(-1) !== 0xf7) return null;
  const head = String.fromCharCode(...b.slice(6, 16)), kind = Object.keys(DUMPS).find((k) => DUMPS[k][0] === head);
  if (!kind || (b.length !== DUMPS[kind][1] + 34 && !(kind === 'voice' && b.length === ONE_SIZE + 34)) || b[4] * 128 + b[5] !== b.length - 8) return null;
  if (b.slice(6, -1).reduce((a, x) => a + x, 0) & 127) return null;
  return { kind, type: kind === 'tuning' ? 0 : b[16], no: kind === 'tuning' ? b[31] : b[17], data: b.slice(32, -2) };
}
/** Parameter types of a change. */
export const COMMON = 0, ELEMENT = 1, SYSTEM = 2, TABLE = 7;
export const change = (ctx, type, element, at, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), 0x54, type, element, bytes.length, at >> 7, at & 127, ...bytes, 0xf7];
/** A parameter change taken apart: { type, element, at, bytes }, or null. */
export function parseChange(raw) {
  const b = Array.from(raw ?? []);
  if (b[0] !== 0xf0 || b[1] !== YAMAHA || (b[2] & 0xf0) !== 0x10 || b.at(-1) !== 0xf7) return null;
  if (b[3] === 4 && b[4] === 0x40 && b.length === 7) return { type: SYSTEM, element: 0, at: 23, bytes: [(b[5] + 64) & 127] };
  if (b[3] !== 0x54 || b.length < 11) return null;
  return { type: b[4], element: b[5], at: b[7] * 128 + b[8], bytes: b.slice(9, -1) };
}
export const masterTuning = (ctx, v) => [0xf0, YAMAHA, 0x10 | dev(ctx), 4, 0x40, v + 64, 0xf7];
/** Where a change belongs in a voice's bytes, or -1. */
export function placeOf(m) {
  if (m.type === COMMON) return m.at < COM_SIZE ? m.at : -1;
  return m.type === ELEMENT && m.element < 2 && m.at < ELE_SIZE ? EL[m.element] + m.at : -1;
}

/** How long the VL1 takes to answer a request, from its start to the end of the answer (ms, measured with its OS). */
export const ANSWER_MS = { voice: 1170, system: 205, tuning: 270, program: 270 }; // (the table: not measured, taken as the longer tuning)
const DEAF = 350; // after a dump of its own it takes nothing for about a quarter of a second
/** ms from the start of a message until the VL1 takes the next one. */
export function gapAfter(b) {
  const wire = Math.ceil(b.length * 0.32);
  if (b[0] !== 0xf0) return 0;
  if ((b[2] & 0xf0) === 0x20 && b[3] === 0x7a) return (ANSWER_MS[Object.keys(DUMPS).find((k) => DUMPS[k][0] === String.fromCharCode(...b.slice(4, 14)))] ?? 0) + DEAF;
  return b.length > 60 ? wire + 100 : wire + 30; // a change takes it up to 20 ms
}

// ------------------------------------------------------------------ a voice's pages
export const SECTIONS = [
  ['common', 'Voice'], ['fx', 'Effects'], ['e1', 'Element 1 setting'], ['e2', 'Element 2 setting'],
  ...[0, 1].flatMap((e) => [
    ['ctl', 'controllers'], ['brn', 'breath noise and throat'], ['drv', 'driver and pipe'], ['emb', 'embouchure'], ['mix', 'mixing and excitation'], ['mod', 'modifiers'], ['env', 'envelopes'], ['len', 'pipe length per key'],
  ].map(([k, l]) => [`${k}${e + 1}`, `Element ${e + 1}: ${l}`])),
];
const CARD_SECTION = {
  brn: ['Setting', 'Breath Noise', 'Throat Formant', 'Beat'], drv: ['Pipe/String', 'Driver', 'Outputs and tap', 'Reed', 'Horn'], emb: ['Embouchure'], mix: ['Mixing', 'Excitation'],
  mod: ['Harmonic Enhancer', 'Dynamic Filter', 'Equalizer', 'Impulse Expander', 'Resonator'], env: ['Pressure EG', 'Embouchure & Pitch EG', 'Vibrato', 'Growl', 'Amplitude & Filter EG', 'Pitch Compensation'],
};
const sectionOf = (card) => (/ control$/.test(card) ? 'ctl' : Object.keys(CARD_SECTION).find((k) => CARD_SECTION[k].includes(card)));
const single = (d) => d[VOICE_MODE] === 0 || d.length <= ONE_SIZE;

/** A parameter of type t (or t(d): the type now, null when it isn't in use) at byte `at`; msg: how its change is sent. */
function param(key, label, group, section, at, t, msg, more = {}) {
  const t0 = typeof t === 'function' ? more.first : t;
  const now = (d) => (typeof t === 'function' ? t(d) ?? t0 : t);
  const { first, dynamic, ...rest } = more;
  void first;
  const p = {
    key, label, group, section, offset: at, size: sizeOf(t0), type: t0, msg, ...viewOf(t0), ...rest,
    get: (d) => getValue(d, at, now(d)),
    set: (d, v) => { valueBytes(v, now(d)).forEach((b, i) => { d[at + i] = b; }); },
    typeNow: now,
  };
  if (typeof t === 'function' || dynamic) {
    p.dynamic = (d, ctx) => {
      if (!d) return {};
      const x = typeof t === 'function' ? t(d) : t;
      const out = x === null ? { hidden: true } : x === t0 ? {} : viewOf(x);
      return dynamic && !out.hidden ? { ...out, ...dynamic(d, ctx) } : out;
    };
  }
  return p;
}

const pad = (n) => String(n).padStart(2, '0');
export const TUNING_NAMES = [...D.TUNINGS];
const tuningText = (ctx, v) => {
  if (!v) return 'off';
  if (v > 2) return `P-${pad(v - 2)} ${TUNING_NAMES[v - 3]}`;
  const name = ctx?.names?.tuning?.get?.(`0:${v - 1}`);
  return `I-${v}${name ? ` ${name}` : ''}`;
};
const tuningOptions = (ctx) => Array.from({ length: 87 }, (_, v) => [v, tuningText(ctx, v)]);

/** What a continuous slider moves: the list of its class now. */
export function sliderTargets(d, cls) {
  if (cls >= 2) return D.CS_ELEMENT.map((n, i) => [i, n || `No Assign (${i})`]);
  const own = D.CS_COMMON.map((n, i) => (single(d) && /^Elem2/.test(n) ? '' : n));
  const list = [...own, ...Array.from({ length: 10 }, (_, i) => D.CS_MOD[d[MOD]]?.[i]), ...Array.from({ length: 10 }, (_, i) => D.CS_FBD[d[FBD]]?.[i]), ...Array.from({ length: 9 }, (_, i) => (d[REV] ? D.CS_REV[i] : ''))];
  return list.map((n, i) => [i, n || `No Assign (${i})`]);
}
const destinations = (d) => [[0, 'off'], [1, D.FX_DEST[d[MOD]]], [2, d[FBD] ? 'FBD Send Level' : 'FBD isn\'t used'], [3, d[REV] ? 'REV Send Level' : 'REV isn\'t used']];

const COMMON_HELP = {
  16: 'Part: each element is a part of its own on its own MIDI channel (Voice Mode becomes Dual).',
  26: 'The controller that sets how many notes sound.',
  34: 'on: MIDI Portamento Time (controller 5) sets the time.',
};
const HIDDEN = 'Stored with the voice; the VL1 has no screen for it.';

function commonParams() {
  const out = [];
  for (const [o, t, name, card] of D.COMMON) {
    const el = /^Element ([12])(?: (.*))?$/.exec(name), own = el && /^Element [12]$/.test(card) ? el : null;
    const receive = el && /Receive Channel$/.test(name), porta = el && /Portamento$/.test(name);
    let label = name, group = card === 'Category' ? 'Voice categories' : card === 'Voice' ? 'Modes' : card, section = ['Modulation effect', 'Feedback delay', 'Reverb', 'Effect control'].includes(card) ? 'fx' : 'common', type = t;
    const more = {};
    if (own || receive || porta) {
      section = `e${el[1]}`; group = 'Element'; label = receive ? 'MIDI Channel' : el[2];
      if (receive) more.help = 'Key Mode Part: the channel this element plays on.';
      if (el[1] === '2') more.dynamic = (d) => (single(d) ? { hidden: true } : {});
    }
    if (o === 45 || o === 46) more.dynamic = (d, ctx) => (o === 46 && single(d) ? { hidden: true } : { options: tuningOptions(ctx), format: (v) => tuningText(ctx, v) });
    // the VL1 keeps the left end left of the right one
    if (o >= 49 && o <= 52) more.dynamic = (d) => (o > 50 && single(d) ? { hidden: true } : o & 1 ? { max: getValue(d, o + 1, t) } : { min: getValue(d, o - 1, t) });
    if (o >= 10 && o <= 15) more.help = HIDDEN;
    if (COMMON_HELP[o]) more.help = COMMON_HELP[o];
    if (o === KEY_MODE) more.after = (d) => { if (d[KEY_MODE] === PART) d[VOICE_MODE] = 1; };
    if (o === 53 || o === 56) { more.first = 90; type = (d) => (single(d) ? 91 : 90); }
    if (o === 54 || o === 57) {
      const cls = (d) => d[o - 1];
      Object.assign(more, { min: 0, max: 150, options: Array.from({ length: 151 }, (_, i) => [i, String(i)]), dynamic: (d) => { if (!cls(d)) return { hidden: true }; const options = sliderTargets(d, cls(d)); return { options, max: options.length - 1, format: (v) => options[v]?.[1] ?? String(v) }; } });
      type = 29; // two plain bytes
    }
    if (o === 59) Object.assign(more, { min: 0, max: 3, options: destinations(new Uint8Array(108)), dynamic: (d) => { const options = destinations(d); return { options, format: (v) => options[v]?.[1] ?? String(v) }; } });
    if (o === 59) type = 88;
    if (o === 62 || o === 63) { label = `Element ${o - 61}`; more.control = 'switch'; more.dynamic = (d) => ({ hidden: !d[MOD] || (o === 63 && single(d)) }); }
    if (o === 74) more.dynamic = (d) => ({ hidden: !d[FBD] || !d[REV] });
    if ([6, 7, 8].includes(t)) more.control = 'switch';
    if ([KEY_MODE, VOICE_MODE, MOD, FBD, REV, 53, 56].includes(o)) more.relayout = true;
    out.push(param(`c${o}`, label, group, section, o, type, { type: COMMON, element: 0, at: o }, more));
  }
  // the effects' settings: those of the type chosen
  const fx = (kind, group, at, types) => {
    const byPlace = new Map();
    types.forEach((rows, type) => rows.forEach(([o, t, name]) => {
      const key = `${kind}${type}_${o}`, on = (d) => d[at] === type;
      const swap = kind === 'mod' && ((type === 1 && o === 65) ? (d) => (d[64] === 2 ? 102 : 101) : type === 5 && o === 65 ? (d) => (d[64] ? 155 : 156) : type === 5 && o === 69 ? (d) => (d[64] ? 106 : 163) : null);
      const more = swap ? { first: t } : {};
      if (type === 5 && o === 69 && swap) more.dynamic = (d) => ({ label: d[64] ? 'Phase' : 'Diffusion' });
      if ((type === 5 || type === 1) && o === 64 && kind === 'mod') more.relayout = true;
      out.push(param(key, name, group, 'fx', o, (d) => (on(d) ? (swap ? swap(d) : t) : null), { type: COMMON, element: 0, at: o }, { first: t, ...more }));
      byPlace.set(o, true);
    }));
  };
  fx('mod', 'Modulation effect', MOD, D.FX_MOD);
  fx('fbd', 'Feedback delay', FBD, D.FX_FBD);
  fx('rev', 'Reverb', REV, [[], ...Array.from({ length: 8 }, () => D.FX_REV)]);
  // two bytes of the Distortion the effect processor never gets
  for (const o of [65, 66]) out.push(param(`mod3_${o}`, o === 65 ? 'Low (no effect)' : 'High (no effect)', 'Modulation effect', 'fx', o, (d) => (d[MOD] === 3 ? 114 : null), { type: COMMON, element: 0, at: o }, { first: 114, help: 'Kept by the VL1: without a screen, and its effect processor never gets it.' }));
  return out;
}

// types that follow another setting of the element: [byte, type](get(byte))
const SWAPS = {
  93: [20, (g) => (g(92) ? 22 : g(119) > 63 ? 21 : 20)], 197: [61, (g) => (g(196) === 2 || g(196) === 4 ? 200 : 61)], 243: [24, (g) => (g(242) ? 25 : 24)], 820: [66, (g) => (g(819) ? 67 : 66)],
  ...Object.fromEntries([576, 578].map((o) => [o, [29, (g) => (g(575) ? (o === 576 ? 27 : 28) : g(469) ? 30 : 29)]])),
};
for (let o = 581; o < 640; o += 5) for (const x of [o, o + 2]) SWAPS[x] = [46, (g) => (g(575) ? 48 : 46)];
const RELAYOUT = new Set([92, 196, 242, 469, 575, 819]);
/** Every parameter of an element, by its byte: [byte, type, name, card, row]. */
export const ELEMENT_ROWS = D.ELEMENT.flatMap(([o, t, name, card, points = 0, offsets]) => {
  const label = name.startsWith(`${card} `) ? name.slice(card.length + 1) : name;
  // the pairs (lowest and highest value of a control, decay and damping) share their points: one row for both
  const pair = /^(.*?)(\((min|max)\))( \d+)?$/.test(label) || / (Breakpoint|Offset(\(\w+\))?) \d+$/.test(label) || /^(Decay|Damping)$/.test(label);
  const row = points ? label : !pair ? '' : /^(Decay|Damping)$/.test(label) ? 'Decay and Damping' : label.replace(/^Decay\/Damping/, 'Decay and Damping').replace(/( Breakpoint| Offset(\(\w+\))?) \d+$/, '').replace(/\((min|max)\)$/, '');
  const rows = [[o, t, label, card, row]];
  let at = o + sizeOf(t);
  for (let k = 1; k <= points; k++) {
    rows.push([at, 68, `${label} Breakpoint ${k}`, card, label]);
    rows.push([at + 1, offsets, `${label} Offset ${k}`, card, label]);
    at += 1 + sizeOf(offsets);
  }
  return rows;
});

// the breakpoints a change of their own stores wrongly (see needsWhole)
const WRONG_POINTS = [[326, 347], [351, 361], [383, 398], [499, 520], [525, 546], [551, 572], [580, 635], [642, 675], [1060, 1093]];
/** A breakpoint's neighbours: [byte before, byte after] by its byte. The VL1 keeps the points in order. */
const NEIGHBOURS = (() => {
  const out = new Map(), last = new Map();
  for (const [o, , label, card, row] of ELEMENT_ROWS) {
    if (!/ Breakpoint \d+$/.test(label)) continue;
    const id = `${card}|${row}`, before = last.get(id);
    out.set(o, [before, undefined]);
    if (before !== undefined) out.get(before)[1] = o;
    last.set(id, o);
  }
  return out;
})();

const isPoint = (label) => / (Breakpoint|Offset(\(\w+\))?) \d+$/.test(label);
/** Points with two offsets (a pair) get a line each: "Slit Initial Aperture Control 1" with Breakpoint, Offset(min), Offset(max). */
const PAIRS = new Set(ELEMENT_ROWS.filter((r) => / Offset\(/.test(r[2])).map((r) => `${r[3]}|${r[4]}`));
const pointLine = (label, card, row) => (PAIRS.has(`${card}|${row}`) ? `${row} ${/\d+$/.exec(label)[0]}` : row);
const shownLabel = (label, card, row) => (isPoint(label) && PAIRS.has(`${card}|${row}`) ? `${pointLine(label, card, row)} ${/(Breakpoint|Offset(\(\w+\))?) \d+$/.exec(label)[1]}` : label);
const PLAIN = { control: 'number', format: undefined, unit: undefined }; // typed; the number says it all
function elementParams(e) {
  const base = EL[e], n = e + 1, out = [], hide = e ? single : null;
  const add = (o, t, label, card, section, more = {}, shown = label) => {
    const swap = SWAPS[o], type = swap ? (d) => swap[1]((x) => d[base + x]) : t;
    if (swap) more.first = swap[0];
    if (RELAYOUT.has(o)) more.relayout = true;
    if ([6, 7, 8].includes(t)) more.control = 'switch';
    const near = NEIGHBOURS.get(o);
    if (near) {
      more.dynamic = (d) => {
        const v = d[base + o], lo = Math.min(v, near[0] === undefined ? 0 : d[base + near[0]]), hi = Math.max(v, near[1] === undefined ? 127 : d[base + near[1]]);
        return { min: lo, max: hi, options: optionsOf(68).slice(lo, hi + 1) };
      };
      more.help = 'Between the breakpoints before and after it.';
      if (WRONG_POINTS.some(([a, b]) => o >= a && o <= b)) { more.help += ' Sent with the whole voice (1 s).'; more.sendKey = 'whole'; }
    }
    if (isPoint(label) && !near) Object.assign(more, PLAIN);
    const dyn = more.dynamic;
    if (hide || dyn) more.dynamic = (d) => (hide?.(d) ? { hidden: true } : dyn?.(d) ?? {});
    out.push(param(`e${n}_${o}`, shown, card, `${section}${n}`, base + o, type, { type: ELEMENT, element: e, at: o }, more));
  };
  for (const [o, t, label, card, row] of ELEMENT_ROWS) add(o, t, label, card, sectionOf(card), {}, shownLabel(label, card, row));
  for (let k = 0; k < 128; k++) add(1096 + 2 * k, 82, noteName(k), 'Pipe/String length', 'len', { ...PLAIN });
  for (let k = 0; k < 128; k++) add(1352 + k, 1, noteName(k), 'Pipe/String length derivative', 'len', { ...PLAIN });
  return out;
}
export const VOICE_PARAMS = [...commonParams(), ...[0, 1].flatMap(elementParams)];

/** The cards: the values in a row, then the key scaling points of each parameter (a key and its offset, or two). */
export const LAYOUT = (() => {
  const cards = [];
  for (const g of new Set(VOICE_PARAMS.map((p) => p.group))) {
    const rows = ELEMENT_ROWS.filter((r) => r[3] === g);
    if (!rows.some((r) => r[4])) { cards.push({ group: g }); continue; }
    const list = [{ label: '', keys: [] }];
    for (const [o, , label, , row] of rows) {
      const at = isPoint(label) ? pointLine(label, g, row) : '';
      let line = list.find((x) => x.label === at);
      if (!line) list.push(line = { label: at, keys: [] });
      line.keys.push(`e1_${o}`, `e2_${o}`);
    }
    cards.push({ group: g, rows: list, wide: true });
  }
  const last = cards.findIndex((c) => c.group === 'Voice categories');
  cards.push(...cards.splice(last, 1));
  return cards;
})();

// Changes the VL1's OS stores wrongly. The breakpoints of some parameters: it looks up their neighbours in the wrong place and puts
// another key there. And a value whose scale follows a setting that differs between the two elements: it reads it with the other
// element's scale; the switches of those scales go as a whole voice too, which makes it look at both elements again. It takes a
// whole voice as it is.
const SCALE_BY = [[93, 93, 92], [576, 638, 575, 469], [820, 820, 819]], SWITCHES = new Set([92, 469, 575, 819]);
export function needsWhole(p, d) {
  if (p.msg.type !== ELEMENT) return false;
  const o = p.msg.at;
  if (p.type === 68) return WRONG_POINTS.some(([a, b]) => o >= a && o <= b);
  if (SWITCHES.has(o)) return true;
  const s = d.length > ONE_SIZE && SWAPS[o] && SCALE_BY.find(([a, b]) => o >= a && o <= b);
  return !!s && s.slice(2).some((x) => d[EL[0] + x] !== d[EL[1] + x]);
}
export const sendVoiceParam = (p, _v, d, ctx) => (needsWhole(p, d) ? dumpMsg(ctx, 'voice', d, EDIT, 0) : change(ctx, p.msg.type, p.msg.element, p.msg.at, Array.from(d.subarray(p.offset, p.offset + sizeOf(p.typeNow(d))))));

// ------------------------------------------------------------------ names
const clean = (c) => (c >= 32 && c <= 126 ? c : 32);
export const textAt = (d, at, n) => String.fromCharCode(...Array.from(d.subarray(at, at + n), clean)).trimEnd();
export const setText = (d, at, n, s) => { for (let i = 0; i < n; i++) d[at + i] = clean(String(s ?? '').charCodeAt(i)); return d; };
export const voiceName = (d) => textAt(d, 0, NAME_LEN);
export const setName = (d, s) => setText(d, 0, NAME_LEN, s);
/** One change per letter that differs; type and element as change(), at: the name's place there, base: in the data. */
export const nameChanges = (ctx, d, before, base, type, element, at, n) => Array.from({ length: n }, (_, i) => i).filter((i) => d[base + i] !== before?.[base + i]).map((i) => change(ctx, type, element, at + i, [d[base + i]]));

// ------------------------------------------------------------------ the system
const SYS_HELP = {
  23: 'About 1.17 cent a step.', 24: 'Off lets this editor store voices and send the system and micro tunings.', 38: 'All: the VL1 answers whatever this editor\'s device number is. Set on the unit: UTILITY, F1, MIDI Setting.',
};
export const SYSTEM_PARAMS = D.SYSTEM.map(([o, t, name, card]) => param(`s${o}`, name, card, undefined, o, t, { type: SYSTEM, element: 0, at: o }, {
  ...(SYS_HELP[o] ? { help: SYS_HELP[o] } : {}), ...([6, 7, 8].includes(t) ? { control: 'switch' } : {}), ...(o === 38 ? { readOnly: true } : {}),
}));
export const sendSystemParam = (p, v, d, ctx) => (p.offset === 23 ? masterTuning(ctx, v) : change(ctx, SYSTEM, 0, p.offset, Array.from(d.subarray(p.offset, p.offset + 1))));

/** The system as it is sent: with a Device Number that still hears this editor (a file's may be off or another). */
export function systemToSend(d, ctx) {
  const out = Uint8Array.from(d), own = dev(ctx) + 1;
  if (out[38] !== 17 && out[38] !== own) out[38] = own;
  return out;
}

// ------------------------------------------------------------------ micro tunings: a pitch per key, 1024 steps an octave from C#-2
export const EQUAL = Array.from({ length: 128 }, (_, k) => (k ? Math.round(((k - 1) * 1024) / 12) : 939));
export function pitchText(v) {
  const n = Math.round((v * 12) / 1024), cents = Math.round(((v * 12) / 1024 - n) * 100);
  return `${noteName(n + 1)}${cents ? ` ${plus(cents)}` : ''}`;
}
export const TUNING_PARAMS = Array.from({ length: 128 }, (_, k) => ({
  key: `k${k}`, label: noteName(k), group: `Octave ${Math.floor(k / 12) - 2}`, offset: 2 * k, size: 2, min: 0, max: 10794, control: 'number', format: pitchText,
  get: (d) => d[2 * k] * 128 + d[2 * k + 1], set: (d, v) => { d[2 * k] = v >> 7; d[2 * k + 1] = v & 127; },
}));

// ------------------------------------------------------------------ the VL1-m's program change table: the voice each program number calls
export const tableInit = () => Uint8Array.from({ length: TABLE_SIZE }, (_, i) => i);

// ------------------------------------------------------------------ contents of our own
/** Voice data in the size of a unit: cut to one element, or with the Init voice's second one. */
export function fitVoice(data, size) {
  const d = voiceInit().slice(0, size);
  d.set(data.subarray ? data.subarray(0, size) : data.slice(0, size));
  return d;
}
export function tuningInit() {
  const d = new Uint8Array(TUNING_SIZE);
  EQUAL.forEach((v, k) => { d[2 * k] = v >> 7; d[2 * k + 1] = v & 127; });
  return setText(d, 256, NAME_LEN, 'Init');
}
export function systemInit() {
  const d = new Uint8Array(SYSTEM_SIZE);
  for (const [o, v] of [[21, 1], [25, 1], [26, 1], [30, 1], [31, 64], [32, 65], [33, 4], [34, 11], [35, 2], [37, 16], [38, 17], [40, 1], [44, 40], [45, 127], [47, 0], [49, 64]]) d[o] = v;
  return setText(d, 0, GREETING_LEN, '');
}

// ------------------------------------------------------------------ the VL element of the other Yamaha units (yamaha-vl.js)
/** The same parameters in an element here and in theirs: [here, there, bytes]. Sizes and scales are the same. */
export const SHARED = [
  [1, 14, 1], [2, 12, 2], [5, 28, 1], [6, 24, 4], [19, 32, 1], [20, 30, 2], [23, 22, 1], [24, 20, 2], [28, 36, 1], [29, 34, 2], [33, 40, 1], [34, 38, 2], [38, 44, 1], [39, 42, 2], [43, 48, 1], [44, 46, 2],
  [47, 18, 1], [48, 16, 2], [51, 52, 1], [52, 50, 2], [55, 56, 1], [56, 54, 2], [59, 60, 1], [60, 58, 2],
  [63, 70, 168], [242, 238, 51], [363, 289, 79], [443, 368, 265], [708, 633, 11], [726, 644, 28], [755, 673, 115], [877, 789, 9], [888, 798, 3], [892, 801, 2], [895, 803, 1], [898, 804, 56], [954, 860, 28], [982, 898, 7], [994, 905, 1],
  [995, 910, 1], [1000, 911, 2], [1002, 914, 7], [1009, 921, 1], [1011, 922, 1], [1013, 923, 7], [1023, 930, 34], [1058, 965, 422],
];
/** The controllers: [here, there]. */
const CONTROLS = [[0, 11], [4, 23], [18, 29], [22, 19], [26, 33], [31, 37], [36, 41], [41, 45], [46, 15], [50, 49], [54, 53], [58, 57]];
const TO_EX = { 120: 96, 121: 98, 122: 97 }, FROM_EX = { 96: 120, 97: 122, 98: 121 };
const ROW_AT = new Map(ELEMENT_ROWS.map((r) => [r[0], r]));
/** Their element (1387 bytes) from one of ours; base: what it holds where ours has nothing for it. */
export function toVl(el, base) {
  const d = Uint8Array.from(base);
  for (const [a, b, n] of SHARED) d.set(el.subarray(a, a + n), b);
  for (const [a, b] of CONTROLS) d[b] = TO_EX[el[a]] ?? (el[a] < 96 && el[a] !== 32 ? el[a] : 0);
  d[203] = Math.min(2, d[203]);
  return setText(d, 0, NAME_LEN, textAt(el, ELE_NAME, NAME_LEN));
}
/** One of our elements from theirs, on `base`. */
export function fromVl(vl, base) {
  const d = Uint8Array.from(base);
  for (const [a, b, n] of SHARED) d.set(vl.subarray(b, b + n), a);
  for (const [a, b] of CONTROLS) d[a] = FROM_EX[vl[b]] ?? (vl[b] < 96 ? vl[b] : 0);
  // a few ranges end earlier here
  for (const o of [64, 196, 455]) { const t = ROW_AT.get(o)[1]; if (getValue(d, o, t) > TYPES[t][1]) d[o] = TYPES[t][1]; }
  return setText(d, ELE_NAME, NAME_LEN, textAt(vl, 0, NAME_LEN));
}

/** An element of our own: the plain VL element of the EX5 page, played by breath and pitch bend. */
export function elementInit() {
  const d = fromVl(initVl(), new Uint8Array(ELE_SIZE));
  for (const [o, v] of [[0, 2], [10, 121], [12, 2], [13, 126], [14, 1], [17, 64], [994, 127], [995, 40], [1000, 0], [1001, 20]]) d[o] = v;
  return setText(d, ELE_NAME, NAME_LEN, 'Init');
}
export function voiceInit() {
  const d = new Uint8Array(VOICE_SIZE);
  for (const [o, v] of [[19, 60], [20, 0], [22, 1], [31, 64], [33, 64], [47, 100], [48, 100], [49, 64], [50, 63], [51, 64], [52, 63], [62, 1], [63, 1]]) d[o] = v;
  for (const at of EL) d.set(elementInit(), at);
  return setName(d, 'Init Voice');
}
