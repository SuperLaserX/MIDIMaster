// Yamaha MU50: performances (sound module mode PERFORM, SysEx model 49). Addresses, ranges and the packing of the stored form
// from the V1.06 operating system (docs/devices/yamaha-mu50.md).
//
// Data (208 bytes), as the unit's edit buffer has it:
//   0-15    common  09 00 00-0F
//   16-55   effects 09 00 20-47
//   56-207  four parts of 38 bytes, 09 01-04 00-25
// The edit buffer takes and gives one address a message. The internal memories go as bulk dumps: 30 pp 00 (16 bytes), 30 pp 20 (40
// bytes, and nine more that are the same everywhere), 31-34 pp 00 (35 bytes a part, the switches packed into the detune).

import * as X from './yamaha-mu50-xg.js';
import { PRESETS } from './yamaha-mu50-data.js';
import { plainPerformance, demoPerformance } from './yamaha-mu-presets.js';

export const PERF_SIZE = 208;
export const PERF_PARTS = 4;
const FX_AT = 16, PART_AT = 56, PART_LEN = 38, STORED_PART = 35;
const at0 = (p, a = 0) => PART_AT + p * PART_LEN + a;
export const partAt = at0;

// ------------------------------------------------------------------ the stored form
/** The 35 bytes of a stored part from the 38 of the edit buffer: without part on, poly and portamento switch, which go into
 *  the detune's first half. */
export function packPart(e) {
  const s = Array.from(e.filter((_, a) => ![0x09, 0x1d, 0x22].includes(a)));
  s[0x11] = (e[0x12] & 15) | (e[0x22] ? 0x10 : 0) | (e[0x1d] ? 0x20 : 0) | (e[0x09] ? 0x40 : 0);
  return s;
}
export function unpackPart(s) {
  const flags = s[0x11];
  const e = [...s.slice(0, 9), (flags >> 6) & 1, ...s.slice(9, 0x1c), (flags >> 5) & 1, ...s.slice(0x1c, 0x20), (flags >> 4) & 1, ...s.slice(0x20, STORED_PART)];
  e[0x12] = flags & 15;
  return e;
}
const TAIL = [0x49, 0x00, 0x28, 0x14, 0x48, 0x35, 0x40, 0x7f, 0x7f]; // what every stored effect block ends with
/** The six bulk dumps of internal memory `slot`. */
export function storedMessages(d, slot, ctx) {
  return [
    X.ownBulk(ctx, [0x30, slot, 0], Array.from(d.subarray(0, 16))),
    X.ownBulk(ctx, [0x30, slot, 0x20], [...d.subarray(FX_AT, PART_AT), ...TAIL]),
    ...Array.from({ length: PERF_PARTS }, (_, p) => X.ownBulk(ctx, [0x31 + p, slot, 0], packPart(d.subarray(at0(p), at0(p + 1))))),
  ];
}
export const STORED_BLOCKS = [[0x30, 0], [0x30, 0x20], [0x31, 0], [0x32, 0], [0x33, 0], [0x34, 0]];
/** Put stored blocks into the data: { data, count, slot }. */
export function applyStored(msgs, base) {
  const d = Uint8Array.from(base);
  let count = 0, slot = null;
  for (const raw of msgs) {
    const m = X.parseOwn(raw);
    if (!m?.bulk || m.addr[0] < 0x30 || m.addr[0] > 0x34) continue;
    slot = m.addr[1];
    if (m.addr[0] === 0x30) { if (m.addr[2] === 0) d.set(m.data.slice(0, 16), 0); else if (m.addr[2] === 0x20) d.set(m.data.slice(0, 40), FX_AT); else continue; } else d.set(unpackPart(m.data), at0(m.addr[0] - 0x31));
    count++;
  }
  return { data: d, count, slot };
}
export const PRESET_NAMES = PRESETS.map((x) => x.trim());
export const RECORD = 196;
/** A preset performance from its record in the ROM (76000h): the parts packed. */
export const fromRecord = (r) => Uint8Array.from([...r.slice(0, 56), ...[0, 1, 2, 3].flatMap((p) => unpackPart(Array.from(r.slice(56 + p * STORED_PART, 56 + (p + 1) * STORED_PART))))]);
export const perfName = (d) => String.fromCharCode(...d.subarray(0, 12)).trimEnd();

// ------------------------------------------------------------------ parameters
const { signed, panText, noteText } = X;
const semis = (v) => `${signed(v)} semitones`;
const SWITCH = { options: [[0, 'Off'], [1, 'On']], control: 'switch' };
const pan1 = { min: 1, format: panText };
const FX = {
  reverb: { type: 0x20, p1: 0x22, bytes: 1 },
  chorus: { type: 0x29, p1: 0x2b, bytes: 1 },
  variation: { type: 0x33, p1: 0x35, bytes: 2, p10: 0x3f },
};
const fxAt = (a) => a - 0x20 + FX_AT;
const typeOf = (kind, d) => { const o = fxAt(FX[kind].type); return X.EFFECT_TYPES[kind].find((t) => t[0] === d[o] && t[1] === d[o + 1]) ?? null; };
/** Put the values of an effect type into the performance (the parameters it keeps: 1-5, and 10 of the variation). */
export function loadPerfType(kind, t, d) {
  const f = FX[kind], n = kind === 'chorus' ? 4 : 5;
  d.set(t[6].slice(0, n * f.bytes), fxAt(f.p1));
  if (f.p10) d.set(t[6].slice(18, 20), fxAt(f.p10));
}
function effectParams() {
  const out = [];
  for (const [kind, title] of [['reverb', 'Reverb'], ['chorus', 'Chorus'], ['variation', 'Variation']]) {
    const f = FX[kind], o = fxAt(f.type), group = title;
    const get = (d) => d[o] * 128 + d[o + 1];
    const types = X.EFFECT_TYPES[kind].map((t) => [t[0] * 128 + t[1], t[2]]);
    out.push({
      key: `${kind}Type`, label: `${title} Type`, offset: o, size: 2, min: 0, max: 0x3fff, section: 'effects', group, relayout: true, control: 'list', options: types, get,
      set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; },
      dynamic: (d) => (types.some(([v]) => v === get(d)) ? {} : { options: [...types, [get(d), `Type ${d[o]}/${d[o + 1]}`]] }),
      after: (d, v) => { const t = X.EFFECT_TYPES[kind].find((x) => x[0] * 128 + x[1] === v); if (t) loadPerfType(kind, t, d); },
      addr: [9, 0, f.type],
    });
    for (const i of kind === 'chorus' ? [0, 1, 2, 3] : kind === 'variation' ? [0, 1, 2, 3, 4, 9] : [0, 1, 2, 3, 4]) {
      const a = i === 9 ? f.p10 : f.p1 + i * f.bytes, at = fxAt(a), wide = f.bytes === 2;
      out.push({
        key: `${kind}P${i + 1}`, label: `${title} parameter ${i + 1}`, offset: at, size: f.bytes, min: 0, max: wide ? 0x3fff : 127, section: 'effects', group, addr: [9, 0, a],
        ...(wide ? { get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } } : {}),
        dynamic: (d) => { const s = X.fxParam(kind, typeOf(kind, d), i); if (!s) return { hidden: true }; const { panel, free, ...rest } = s; return rest; },
      });
    }
    const one = (key, label, a, extra = {}) => out.push({ key: `${kind}${key}`, label, offset: fxAt(a), min: 0, max: 127, section: 'effects', group, addr: [9, 0, a], ...extra });
    if (kind === 'reverb') { one('Return', 'Reverb Return', 0x27); one('Pan', 'Reverb Pan', 0x28, pan1); }
    if (kind === 'chorus') { one('Return', 'Chorus Return', 0x30); one('Pan', 'Chorus Pan', 0x31, pan1); one('ToReverb', 'Send Chorus to Reverb', 0x32); }
    if (kind === 'variation') {
      one('Mode', 'VarConnect', 0x46, { options: [[0, 'Insertion'], [1, 'System']], relayout: true, help: 'Insertion: the effect works on one part, inside its signal. System: every part sends to it.' });
      one('Part', 'Variation Part', 0x47, { control: 'list', options: [[0, 'Part 1'], [1, 'Part 2'], [2, 'Part 3'], [3, 'Part 4'], [127, 'Off']], help: 'The part the effect works on in Insertion mode.', dynamic: (d) => { const v = d[fxAt(0x47)]; return v > 3 && v < 127 ? { options: [[0, 'Part 1'], [1, 'Part 2'], [2, 'Part 3'], [3, 'Part 4'], [v, `Off (${v})`], [127, 'Off']] } : {}; } });
      one('Return', 'Variation Return', 0x41, { help: 'Used in System mode.' });
      one('Pan', 'Variation Pan', 0x42, { ...pan1, help: 'Used in System mode.' });
      one('ToReverb', 'Send Variation to Reverb', 0x43, { help: 'Used in System mode.' });
      one('ToChorus', 'Send Variation to Chorus', 0x44, { help: 'Used in System mode.' });
    }
  }
  return out;
}

const SFX = 127; // the bank byte of the SFX voices
const bankMsb = (b) => (b === SFX ? 64 : 0), bankLsb = (b) => (b === SFX ? 0 : b);
const BANKS = [...X.BANK_OPTIONS.filter(([v]) => v < 128), [SFX, 'SFX 064']];
const PART_LIST = [
  [0x09, 'Part', 'Voice', SWITCH],
  [0x1d, 'Mono/Poly', 'Voice', { options: [[0, 'mono'], [1, 'poly']] }],
  [0x02, 'Volume', 'Mix', {}], [0x03, 'Pan', 'Mix', { format: panText }], [0x04, 'Dry Level', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
  [0x06, 'Reverb Send', 'Mix', {}], [0x05, 'Chorus Send', 'Mix', {}], [0x07, 'Variation Send', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
  [0x08, 'Note Shift', 'Pitch and range', { min: 0x28, max: 0x58, format: semis }],
  [0x12, 'Detune', 'Pitch and range', { nibbles: 2, min: 0, max: 255, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz` }],
  [0x20, 'Note Limit Low', 'Pitch and range', { format: noteText, control: 'list' }], [0x21, 'Note Limit High', 'Pitch and range', { format: noteText, control: 'list' }],
  [0x24, 'Velocity Limit Low', 'Pitch and range', { min: 1 }], [0x25, 'Velocity Limit High', 'Pitch and range', { min: 1 }],
  [0x1e, 'Velocity Depth', 'Pitch and range', {}], [0x1f, 'Velocity Offset', 'Pitch and range', {}],
  [0x22, 'Portamento Sw', 'Pitch and range', SWITCH], [0x23, 'Portamento Time', 'Pitch and range', {}],
  [0x0a, 'Filter Cutoff', 'Filter and EG', { format: signed }], [0x0b, 'Filter Resonance', 'Filter and EG', { format: signed }],
  [0x0c, 'EG Attack Time', 'Filter and EG', { format: signed }], [0x0d, 'EG Decay Time', 'Filter and EG', { format: signed }], [0x0e, 'EG Release Time', 'Filter and EG', { format: signed }],
  [0x0f, 'Vibrato Rate', 'Vibrato', { format: signed }], [0x10, 'Vibrato Depth', 'Vibrato', { format: signed }], [0x11, 'Vibrato Delay', 'Vibrato', { format: signed }],
  [0x14, 'Pitch EG Initial Level', 'Pitch EG', { format: signed }], [0x15, 'Pitch EG Attack Time', 'Pitch EG', { format: signed }],
  [0x16, 'Pitch EG Release Level', 'Pitch EG', { format: signed }], [0x17, 'Pitch EG Release Time', 'Pitch EG', { format: signed }],
  [0x18, 'MW LFO PMod', 'Controllers', { help: 'Modulation wheel: vibrato depth.' }], [0x19, 'MW LFO FMod', 'Controllers', { help: 'Modulation wheel: filter modulation depth.' }],
  [0x1a, 'Pitch Bend Control', 'Controllers', { min: 0x28, max: 0x58, format: semis }],
  [0x1b, 'AC1 Filter Control', 'Controllers', { format: signed }], [0x1c, 'AC1 Amplitude Control', 'Controllers', { format: signed }],
];
// a low note limit set above the high one takes the high one along, and the other way round
const limits = (p, a) => (d, v) => { const o = at0(p, a === 0x20 ? 0x21 : 0x20); if (a === 0x20 ? d[o] < v : d[o] > v) d[o] = v; };
function partParams() {
  const out = [];
  for (let p = 0; p < PERF_PARTS; p++) {
    const base = { section: `p${p}`, part: p }, bank = at0(p, 1), pgm = at0(p, 0);
    const voices = (b) => X.voiceOptions(bankMsb(b), bankLsb(b));
    out.push(
      { ...base, key: `p${p}_bank`, label: 'Bank', offset: bank, min: 0, max: 127, group: 'Voice', kind: 'voice', relayout: true, control: 'list', options: BANKS, dynamic: (d) => (BANKS.some(([v]) => v === d[bank]) ? {} : { options: [...BANKS, [d[bank], `Bank ${d[bank]}`]] }), help: 'The unit takes a bank together with a voice, so the editor sends both.' },
      { ...base, key: `p${p}_voice`, label: 'Voice', offset: pgm, min: 0, max: 127, group: 'Voice', kind: 'voice', control: 'list', options: voices(0), dynamic: (d) => ({ options: voices(d[bank]) }) },
      ...PART_LIST.map(([a, label, group, extra]) => ({ ...(a === 0x20 || a === 0x21 ? { after: limits(p, a) } : {}), ...base, key: `p${p}_${a.toString(16).padStart(2, '0')}`, label, offset: at0(p, a), min: 0, max: 127, group, addr: [9, p + 1, a], ...extra })),
    );
  }
  return out;
}
export const PERF = [
  { key: 'volume', label: 'Pfm Vol', offset: 0x0c, min: 0, max: 127, section: 'common', group: 'Performance', addr: [9, 0, 0x0c] },
  { key: 'pan', label: 'Pfm Pan', offset: 0x0d, min: 0, max: 127, section: 'common', group: 'Performance', addr: [9, 0, 0x0d], ...pan1 },
  { key: 'ac1', label: 'AC1 CC No.', offset: 0x0e, min: 0, max: 95, section: 'common', group: 'Performance', control: 'cc', addr: [9, 0, 0x0e], help: 'The controller that works as AC1.' },
  ...effectParams(),
  ...partParams(),
];
const START = plainPerformance({ size: PERF_SIZE, PERF, partAt, types: Object.entries(FX).map(([kind, f]) => ({ kind, list: X.EFFECT_TYPES[kind], at: fxAt(f.type), load: (t, d) => loadPerfType(kind, t, d) })) });
export const perfInit = () => Uint8Array.from(START);
/** The demo unit's preset n (128 places for the 32). */
export const demoPreset = (n) => demoPerformance(START, partAt, PRESET_NAMES[n % 32], n % 32);
export const perfVoice = (d, p) => X.voiceName(bankMsb(d[at0(p, 1)]), bankLsb(d[at0(p, 1)]), d[at0(p, 0)]);

/** The message(s) for one changed parameter (its value already in d). */
export function sendPerf(p, _v, d, ctx) {
  if (p.kind === 'voice') return [X.ownSet(ctx, [9, p.part + 1, 1], [d[at0(p.part, 1)]]), X.ownSet(ctx, [9, p.part + 1, 0], [d[at0(p.part, 0)]])];
  return X.ownSet(ctx, p.addr, Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1))));
}
export const nameMessages = (d, ctx) => Array.from({ length: 12 }, (_, i) => X.ownSet(ctx, [9, 0, i], [d[i]]));

/** Every address of the edit buffer in the order it is sent (types before their parameters, a bank before its program): [address, place, bytes]. */
export const EDIT_ORDER = [
  ...Array.from({ length: 16 }, (_, a) => [[9, 0, a], a, 1]),
  ...[[0x20, 2], [0x22, 1], [0x23, 1], [0x24, 1], [0x25, 1], [0x26, 1], [0x27, 1], [0x28, 1], [0x29, 2], [0x2b, 1], [0x2c, 1], [0x2d, 1], [0x2e, 1], [0x2f, 1], [0x30, 1], [0x31, 1], [0x32, 1],
    [0x33, 2], [0x35, 2], [0x37, 2], [0x39, 2], [0x3b, 2], [0x3d, 2], [0x3f, 2], [0x41, 1], [0x42, 1], [0x43, 1], [0x44, 1], [0x45, 1], [0x46, 1], [0x47, 1]].map(([a, n]) => [[9, 0, a], fxAt(a), n]),
  ...Array.from({ length: PERF_PARTS }, (_, p) => [1, 0, ...Array.from({ length: 36 }, (_x, i) => i + 2)].filter((a) => a !== 0x13).map((a) => [[9, p + 1, a], at0(p, a), a === 0x12 ? 2 : 1])).flat(),
];
/** The whole performance into the edit buffer (it takes no bulk dump). */
export const editMessages = (d, ctx) => EDIT_ORDER.map(([addr, at, n]) => X.ownSet(ctx, addr, Array.from(d.subarray(at, at + n))));
