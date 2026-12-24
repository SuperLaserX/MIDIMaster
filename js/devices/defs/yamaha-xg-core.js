// The XG tone generator over MIDI (model 4C), shared by Yamaha's XG units: messages, the system, effects, parts and drum setups
// as parameter tables, blocks and reads. xgCore(unit) builds them from a unit's own tables and differences. First written for
// the QY700 (ranges and couplings from its operating system and the unit), then the MU family.
//
// Object data (the editors' own layout):
//   system:  00 00 00-06 (7 bytes)
//   effects: 02 01 00-75, one byte per address (118 bytes)
//   parts:   parts x 128 bytes: 08 pp 00-6E
//   drums:   2 setups x 79 notes (13-91) x 16 bytes: 30 nn 00-0F, 31 nn 00-0F

import { readParam, writeParam } from '../../core/model/memmap.js';

export const YAMAHA = 0x43;
export const XG = 0x4c;

// ------------------------------------------------------------------ messages
const dev = (ctx) => (ctx?.deviceId ?? 0) & 15;
export const checksum = (bytes) => -bytes.reduce((s, b) => s + b, 0) & 0x7f;
/** A parameter change (one address, its one, two or four data bytes). */
export const xgSet = (ctx, addr, bytes) => [0xf0, YAMAHA, 0x10 | dev(ctx), XG, ...addr, ...bytes, 0xf7];
export const xgRequest = (ctx, addr) => [0xf0, YAMAHA, 0x20 | dev(ctx), XG, ...addr, 0xf7];
export function xgBulk(ctx, addr, data) {
  const body = [data.length >> 7, data.length & 127, ...addr, ...data];
  return [0xf0, YAMAHA, dev(ctx), XG, ...body, checksum(body), 0xf7];
}
export const isXg = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === YAMAHA && raw[3] === XG;
/** A bulk dump or a parameter change: { bulk, addr, data } (a bad checksum or another message: null). */
export function parseXg(raw) {
  if (!isXg(raw)) return null;
  const kind = raw[2] & 0xf0;
  if (kind === 0x10) return { bulk: false, addr: Array.from(raw.slice(4, 7)), data: Array.from(raw.slice(7, -1)) };
  if (kind !== 0x00 || raw.length < 12) return null;
  const n = raw[4] * 128 + raw[5];
  const data = Array.from(raw.slice(9, -2));
  if (data.length !== n || checksum(Array.from(raw.slice(4, -2))) !== raw[raw.length - 2]) return null;
  return { bulk: true, addr: Array.from(raw.slice(6, 9)), data };
}
/** The message that starts the unit's test program, which holds Factory Set: never sent. */
export const isTestStart = (raw) => raw?.[0] === 0xf0 && raw[1] === YAMAHA && (raw[2] & 0xf0) === 0x10 && raw[3] === 0x18 && raw[4] === 0x5a;

// ------------------------------------------------------------------ values as the unit writes them
export const signed = (v) => (v > 64 ? `+${v - 64}` : String(v - 64));
export const panText = (v) => (v === 0 ? 'Random' : v === 64 ? 'Center' : v < 64 ? `Left ${64 - v}` : `Right ${v - 64}`);
const pan0 = (v) => (v === 0 ? 'Left 64' : panText(v)); // the effect returns have no Random (lowest value 1)
const semis = (v) => `${signed(v)} semitones`;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
export const noteText = (n) => `${NAMES[n % 12]}${Math.floor(n / 12) - 2}`; // Yamaha: middle C is C3
const OFF_ON = [[0, 'Off'], [1, 'On']];
const bytesOf = (d, p) => Array.from(d.subarray(p.offset, p.offset + (p.nibbles || p.size || 1)));

// ------------------------------------------------------------------ sizes and places
export const SYSTEM_SIZE = 7;
export const EFFECTS_SIZE = 0x76;
/** The bulk blocks of the effects: [low address, bytes]. */
export const FX_BLOCKS = [[0x00, 14], [0x10, 6], [0x20, 15], [0x30, 6], [0x40, 33], [0x70, 6]];
/** Variation parameters 11-16 (on a unit with tailUnread, the OS answers a request with the chorus's). */
export const VAR_TAIL = 0x70;
export const PART_SIZE = 128;
export const PART_BLOCKS = [[0x00, 41], [0x30, 63]];
export const partLabel = (p) => `Part ${p + 1}`;
export const NOTE_LOW = 13, NOTE_HIGH = 91, NOTES = 79;
export const DRUM_SIZE = NOTES * 16;
export const drumAt = (s, note, k = 0) => s * DRUM_SIZE + (note - NOTE_LOW) * 16 + k;
export const isKitBank = (msb) => msb === 127 || msb === 126;
export const DRUM_LIST = [
  ['Pitch Coarse', { format: signed }], ['Pitch Fine', { format: signed }], ['Level', {}],
  ['Alternate Group', { format: (v) => (v ? String(v) : 'Off'), help: 'Instruments of one group cut each other off (open and closed hi-hat).' }],
  ['Pan', { format: panText }], ['Reverb Send', {}], ['Chorus Send', {}], ['Variation Send', {}],
  ['Key Assign', { options: [[0, 'Single'], [1, 'Multi']] }], ['Rcv Note Off', { options: OFF_ON, control: 'switch' }], ['Rcv Note On', { options: OFF_ON, control: 'switch' }],
  ['Cutoff Frequency', { format: signed }], ['Resonance', { format: signed }], ['EG Attack', { format: signed }], ['EG Decay1', { format: signed }], ['EG Decay2', { format: signed }],
];
const pairs = (s) => new Map(s.split('|').filter(Boolean).map((x) => { const i = x.indexOf(':'); return [Number(x.slice(0, i)), x.slice(i + 1)]; }));
const n3 = (v) => String(v).padStart(3, '0');

/**
 * The tables of one unit. unit: {
 *   data: its generated tables (EFFECTS, TEXTS, LIST, VOICES, BANKS, SFX_VOICES, DRUM_KITS, SFX_KITS, DRUM_NOTES, KIT_NOTES, KIT_ROWS, KIT_SETUPS),
 *   parts, channels: [[value, text]...], channelText(value), channelHelp, noteText(note), keyAssign (that parameter's spec), partModes,
 *   systemInit: the 7 bytes after XG on, velocityLimits: part 6D 6E after XG on,
 *   partMore: more part parameters [[address, label, group, extra]...],
 *   fxParam(kind, type, i, list): optional, another answer than the common one for an effect parameter (undefined: the common
 *     one, null: not shown); list(name, lowest) gives the range and texts of a value list (LIST),
 *   data.MORE_BANKS: optional, more voice banks: { 'MSB/LSB': 'program:name|...' } (the other programs are silent),
 *   sounds(ctx): optional, the voices of the sound module mode the unit is in: { banks: [[value, text]...], voices(msb, lsb, kit),
 *     kits: [[value, text]...] (banks of a drum part) }; null: the XG ones,
 *   parse: optional, the unit's own reading of a message (as parseXg), where its answers are not in the common form,
 *   tailUnread: true where a request for variation 11-16 is answered with the chorus's values,
 *   setups: the number of drum setups (2 where left out), noteBlocks: the blocks of one drum note, [low address, bytes]... (0, 16 where
 *     left out: they lie one after the other in the data), drumMore: more parameters of a drum note [[its place in the note, label, extra]...],
 *   partMode: the help of Part Mode,
 *   blocks: more blocks of an object, or of objects of the unit's own [{ key, addr, size, at }...],
 *   objects: those objects: { key: { params, init } } }
 */
export function xgCore(unit) {
  const SETUPS = unit.setups ?? 2, NOTE_BLOCKS = unit.noteBlocks ?? [[0, 16]];
  const NOTE_SIZE = NOTE_BLOCKS.reduce((s, [, n]) => s + n, 0), SETUP_SIZE = NOTES * NOTE_SIZE;
  const noteAt = (s, note, k = 0) => s * SETUP_SIZE + (note - NOTE_LOW) * NOTE_SIZE + k;
  const noteBlocks = NOTE_BLOCKS.map(([low, size], i) => ({ low, size, k: NOTE_BLOCKS.slice(0, i).reduce((s, [, n]) => s + n, 0) }));
  const MORE_BLOCKS = unit.blocks ?? [];
  const { EFFECTS, TEXTS, LIST, VOICES, BANKS, SFX_VOICES, DRUM_KITS, SFX_KITS, DRUM_NOTES: NOTE_TEXT, KIT_NOTES, KIT_ROWS, KIT_SETUPS } = unit.data;

  // ------------------------------------------------------------------ system
  const systemInit = () => Uint8Array.from(unit.systemInit);
  const SYSTEM = [
    { key: 'tune', label: 'Master Tune', offset: 0, nibbles: 4, min: 0, max: 0x7ff, addr: [0, 0, 0], group: 'System', format: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} cent` },
    { key: 'volume', label: 'Master Volume', offset: 4, min: 0, max: 127, addr: [0, 0, 4], group: 'System' },
    { key: 'transpose', label: 'Transpose', offset: 6, min: 0x28, max: 0x58, addr: [0, 0, 6], group: 'System', format: semis },
  ];

  // ------------------------------------------------------------------ effects
  const FX = {
    reverb: { at: 0x00, p1: 0x02, p11: 0x10, bytes: 1 },
    chorus: { at: 0x20, p1: 0x22, p11: 0x30, bytes: 1 },
    variation: { at: 0x40, p1: 0x42, p11: 0x70, bytes: 2 },
  };
  const slotAt = (f, i) => (i < 10 ? f.p1 + i * f.bytes : f.p11 + i - 10);
  const typeOf = (kind, d) => EFFECTS[kind].find((t) => t[0] === d[FX[kind].at] && t[1] === d[FX[kind].at + 1]) ?? null;

  // The parameters the unit keeps, sends and takes but has no screen for: names and places from Yamaha's XG format; the
  // OS's own starting values fit them for every type. A few places hold a value XG gives no name (DELAY 12, KARAOKE 11,
  // FLANGER 15, 2-BAND EQ 11-13): kept and sent as they are, not shown.
  // Ranges: what the OS lets through for each type; free: it keeps any 7-bit value there.
  const list = (id, min, free) => ({ id, min, ...(free ? { free } : {}) });
  const EQ = { 5: ['EQ Low Frequency', list(LIST.eqLow, 8)], 6: ['EQ Low Gain', list(LIST.gain, -12)], 7: ['EQ High Frequency', list(LIST.eqHigh, 28)], 8: ['EQ High Gain', list(LIST.gain, -12)] };
  const MID = { 10: ['EQ Mid Frequency', list(LIST.eqMid, 28, true)], 11: ['EQ Mid Gain', list(LIST.gain, -12, true)], 12: ['EQ Mid Width', list(LIST.width, 10, true)] };
  const DW = { 9: ['Dry/Wet', list(LIST.dryWet, 1)] };
  const BAL = { min: 1, max: 127, format: (v) => (v === 64 ? 'E=R' : v < 64 ? `E${64 - v}>R` : `E<R${v - 64}`) };
  const REV = { ...DW, 10: ['Rev Delay', list(LIST.initDelay, 0)], 11: ['Density', { min: 0, max: 3 }], 12: ['Er/Rev Balance', BAL], 13: ['High Damp', list(LIST.damp, 1, true)], 14: ['Feedback Level', list(LIST.signed, -63)] };
  // WHITE ROOM, TUNNEL, BASEMENT: the OS turns whatever it is sent for Dry/Wet and High Damp into 127, so they are left out
  const SPACE = { 9: null, 13: null, 5: ['Width', { min: 0, max: 37 }], 6: ['Height', { min: 0, max: 73 }], 7: ['Depth', { min: 0, max: 104 }], 8: ['Wall Vary', { min: 0, max: 30 }] };
  const TAIL_EQ = { 12: ['EQ Low Frequency', list(LIST.eqLow, 8)], 13: ['EQ Low Gain', list(LIST.gain, -12)], 14: ['EQ High Frequency', list(LIST.eqHigh, 28)], 15: ['EQ High Gain', list(LIST.gain, -12)] };
  const DELAY = { min: 1, max: 7150, format: (v) => `${(v / 10).toFixed(1)}ms` };
  const DAMP = list(LIST.damp, 1);
  const PHASE = { min: 4, max: 124, format: (v) => `${(v - 64) * 3} deg` };
  const INPUT = { options: [[0, 'Mono'], [1, 'Stereo']] };
  const ER = { ...DW, 5: ['HPF Cutoff', list(LIST.hpf, 0)], 6: ['LPF Cutoff', list(LIST.lpf, 34)], 10: ['Liveness', { min: 0, max: 10 }], 11: ['Density', { min: 0, max: 3 }], 12: ['High Damp', DAMP] };
  const MOD = { ...EQ, ...DW, ...MID };
  const EDGE = { ...DW, 10: ['Edge (Clip Curve)', { min: 0, max: 127 }] };
  const DRIVE = { ...EDGE, 6: ['EQ Mid Frequency', list(LIST.eqMid, 28)], 7: ['EQ Mid Gain', list(LIST.gain, -12)], 8: ['EQ Mid Width', list(LIST.width, 10)] };
  const HIDDEN = {
    0x01: REV, 0x02: REV, 0x03: REV, 0x04: REV, 0x10: { ...REV, ...SPACE }, 0x11: { ...REV, ...SPACE }, 0x12: { ...REV, ...SPACE }, 0x13: { ...REV, ...SPACE },
    0x05: { ...DW, 5: ['Cch Level', { min: 0, max: 127 }], 6: ['High Damp', DAMP], ...TAIL_EQ },
    0x06: { ...DW, 5: ['High Damp', DAMP], ...TAIL_EQ },
    0x07: { ...DW, 5: ['Lch Delay2', { ...DELAY, max: 3550 }], 6: ['Rch Delay2', { ...DELAY, max: 3550 }], 7: ['Delay2 Level', { min: 0, max: 127 }], ...TAIL_EQ },
    0x08: { ...DW, ...TAIL_EQ },
    0x09: ER, 0x0a: ER, 0x0b: ER, 0x14: DW,
    0x41: { ...MOD, 14: ['Input Mode', INPUT] }, 0x42: { ...MOD, 14: ['Input Mode', INPUT] }, 0x43: { ...MOD, 13: ['LFO Phase Difference', PHASE] },
    0x44: MOD, 0x45: MOD, 0x46: { ...EQ, ...MID, 13: ['LFO Phase Difference', PHASE], 14: ['Input Mode', INPUT] }, 0x47: { ...EQ, ...MID },
    0x48: { ...EQ, ...DW, 10: ['Stage', { min: 6, max: 10 }], 11: ['Diffusion', { ...INPUT, free: true }], 12: ['LFO Phase Difference', PHASE] },
    0x49: DRIVE, 0x4a: DRIVE, 0x4b: EDGE, 0x4c: { 5: ['EQ Low Frequency', list(LIST.eqLow, 8)], 6: ['EQ High Frequency', list(LIST.eqHigh, 28)], 14: ['Input Mode', { ...INPUT, free: true }] }, 0x4d: {}, 0x4e: { ...EQ, ...DW, 10: ['Drive', { min: 0, max: 127 }] },
  };
  /** Range and texts of a value list: { min, max, format } on raw values, or options for a short list of names. */
  function listSpec({ id, min, free }) {
    return { ...textSpec(id, min), ...(free ? { free } : {}) };
  }
  function textSpec(id, min) {
    const t = TEXTS[id];
    const lo = min < 0 ? min + 64 : min;
    if (t.length <= 6) return { options: t.map((x, i) => [lo + i, x]), min: lo, max: lo + t.length - 1 };
    const text = (x) => (/^0\d+$/.test(x) ? String(Number(x)) : x.replace(/^([+-])0(\d)/, '$1$2').replace(/^\+0(?=\D|$)/, '0'));
    return { min: lo, max: lo + t.length - 1, format: (v) => text(t[v - lo] ?? String(v)) };
  }
  /** What parameter i (0-15) of an effect type is: { label, min, max, format | options, panel } or null (none). */
  function fxParam(kind, type, i) {
    if (!type) return null;
    const other = unit.fxParam?.(kind, type, i, (id, min) => listSpec({ id: LIST[id], min }));
    if (other !== undefined) return other;
    const own = type[5].find((p) => p[0] === i);
    if (own) return { label: own[1], panel: true, ...(own[3] < 0 ? { ...DELAY, max: own[4] } : listSpec({ id: own[3], min: own[2] })) };
    const h = HIDDEN[type[0]]?.[i];
    if (h && type[0] === 0x48 && i === (type[1] === 8 ? 11 : 12)) return null; // Diffusion: PHASER 1; phase: PHASER 2
    if (h && type[0] === 0x48 && type[1] === 8 && i === 10) return { label: h[0], panel: false, min: 3, max: 5 };
    return h ? { label: h[0], panel: false, ...(h[1].id !== undefined ? listSpec(h[1]) : h[1]) } : null;
  }
  const NOT_SHOWN = 'The unit keeps and uses this value but has no screen for it (name from Yamaha\'s XG format).';

  const EFFECT_TYPES = EFFECTS;
  const FX_TITLE = { reverb: 'Reverb', chorus: 'Chorus', variation: 'Variation' };
  const PART_NAMES = Array.from({ length: unit.parts }, (_, p) => `Part ${p + 1}`);
  /** Channels as the editor writes them. */
  const { channelText, channels: CHANNELS } = unit;

  function effectParams() {
    const out = [];
    for (const kind of ['reverb', 'chorus', 'variation']) {
      const f = FX[kind], title = FX_TITLE[kind], section = kind;
      const get = (d) => d[f.at] * 128 + d[f.at + 1];
      const types = EFFECTS[kind].map((t) => [t[0] * 128 + t[1], t[2], t[3]]);
      out.push({
        key: `${kind}Type`, label: `${title} Type`, offset: f.at, size: 2, min: 0, max: 0x3fff, section, group: 'Type', relayout: true, kind: 'fxType', control: 'list',
        options: types.filter((t) => t[2]).map(([v, l]) => [v, l]), get, set: (d, v) => { d[f.at] = v >> 7; d[f.at + 1] = v & 127; },
        dynamic: (d) => { const v = get(d); const t = types.find((x) => x[0] === v); return t?.[2] ? {} : { options: [...types.filter((x) => x[2]).map(([a, b]) => [a, b]), [v, t?.[1] ?? `Type ${v >> 7}/${v & 127}`]] }; },
        // choosing a type loads its sixteen parameters (the returns, pans and sends stay)
        after: (d, v) => { const t = EFFECTS[kind].find((x) => x[0] * 128 + x[1] === v); if (t) loadType(kind, t, d); },
        addr: [2, 1, f.at],
      });
      for (let i = 0; i < 16; i++) {
        const at = slotAt(f, i), wide = f.bytes === 2 && i < 10;
        const spec = (d) => fxParam(kind, typeOf(kind, d), i);
        out.push({
          key: `${kind}P${i + 1}`, label: `${title} parameter ${i + 1}`, offset: at, size: wide ? 2 : 1, min: 0, max: wide ? 0x3fff : 127, section, group: 'Parameters', addr: [2, 1, at],
          ...(wide ? { get: (d) => d[at] * 128 + d[at + 1], set: (d, v) => { d[at] = v >> 7; d[at + 1] = v & 127; } } : {}),
          dynamic: (d) => {
            const s = spec(d);
            if (!s) return { hidden: true };
            const { panel, free, ...rest } = s;
            return { ...rest, group: panel ? 'Parameters' : 'Not on the unit\'s screens', help: panel ? s.label : `${s.label}. ${NOT_SHOWN}` };
          },
        });
      }
      const one = (key, label, at, extra, group = 'Level') => out.push({ key: `${kind}${key}`, label, offset: at, min: 0, max: 127, section, group, addr: [2, 1, at], ...extra });
      if (kind === 'reverb') {
        one('Return', 'Reverb Return', 0x0c, {});
        one('Pan', 'Reverb Pan', 0x0d, { min: 1, format: pan0 });
      } else if (kind === 'chorus') {
        one('Return', 'Chorus Return', 0x2c, {});
        one('Pan', 'Chorus Pan', 0x2d, { min: 1, format: pan0 });
        one('ToReverb', 'Send Chorus to Reverb', 0x2e, {});
      } else {
        one('Mode', 'Variation Mode', 0x5a, { options: [[0, 'Insertion'], [1, 'System']], relayout: true, help: 'Insertion: the effect works on one part, inside its signal. System: every part sends to it, as to the reverb and chorus.' }, 'Type');
        one('Part', 'Variation Part', 0x5b, { control: 'list', options: [...PART_NAMES.map((l, v) => [v, `${l} (${channelText(v)})`]), [127, 'Off']], help: 'The part the effect works on in Insertion mode.', dynamic: (d) => (d[0x5b] >= PARTS && d[0x5b] < 127 ? { options: [...PART_NAMES.map((l, v) => [v, `${l} (${channelText(v)})`]), [127, 'Off'], [d[0x5b], `Off (${d[0x5b]})`]] } : {}) }, 'Type');
        one('Return', 'Variation Return', 0x56, { help: 'Used in System mode.' });
        one('Pan', 'Variation Pan', 0x57, { min: 1, format: pan0, help: 'Used in System mode.' });
        one('ToReverb', 'Send Variation to Reverb', 0x58, { help: 'Used in System mode.' });
        one('ToChorus', 'Send Variation to Chorus', 0x59, { help: 'Used in System mode.' });
        for (const [k, l, a] of [['Mw', 'Modulation Wheel Depth', 0x5c], ['Bend', 'Pitch Bend Depth', 0x5d], ['Cat', 'Channel After Touch Depth', 0x5e], ['Ac1', 'AC1 Depth', 0x5f], ['Ac2', 'AC2 Depth', 0x60]]) one(k, l, a, { format: signed, help: 'How far the controller moves the effect\'s main parameter, in Insertion mode.' }, 'Controllers');
      }
    }
    return out;
  }
  /** Put a type's own parameter values into the data, as the unit does when the type is chosen. */
  function loadType(kind, t, d) {
    const f = FX[kind];
    const n = 10 * f.bytes;
    d.set(t[6].slice(0, n), f.p1);
    d.set(t[6].slice(n, n + 6), f.p11);
  }
  function effectsInit() {
    const d = new Uint8Array(EFFECTS_SIZE);
    for (const [kind, msb, lsb] of [['reverb', 1, 0], ['chorus', 0x41, 0], ['variation', 5, 0]]) {
      d[FX[kind].at] = msb; d[FX[kind].at + 1] = lsb;
      loadType(kind, typeOf(kind, d), d);
    }
    d.set([64, 64], 0x0c); d.set([64, 64, 0], 0x2c); d.set([64, 64, 0, 0, 0, 127, 64, 64, 64, 64, 64], 0x56);
    return d;
  }

  // ------------------------------------------------------------------ voices and kits
  const BANK_VOICES = new Map(Object.entries(BANKS).map(([l, s]) => [Number(l), pairs(s)]));
  const SFX = pairs(SFX_VOICES);
  const EXTRA = new Map(Object.entries(unit.data.MORE_BANKS ?? {}).filter(([k]) => k.includes('/')).map(([k, s]) => [k.split('/').reduce((a, x) => a * 128 + Number(x), 0), pairs(s)]));
  /** The voice list of a bank: [[program, "001 GrandPno"]...]. A program a normal bank lacks plays the voice of bank 0 (first: other
   *  names of bank 0, program -> name). */
  function voiceOptions(msb, lsb, first = null) {
    if (msb === 127 || msb === 126) return Object.entries(msb === 127 ? DRUM_KITS : SFX_KITS).map(([p, n]) => [Number(p), `${n3(Number(p) + 1)} ${n}`]);
    const own = msb === 0 && lsb ? BANK_VOICES.get(lsb) : null, extra = EXTRA.get(msb * 128 + lsb);
    const name = msb === 64 ? (p) => SFX.get(p) ?? 'Silence' : msb === 0 ? (p) => own?.get(p) ?? first?.get(p) ?? VOICES[p] : extra ? (p) => extra.get(p) ?? 'Silence' : () => '';
    return Array.from({ length: 128 }, (_, p) => [p, `${n3(p + 1)} ${name(p)}`.trim()]);
  }
  const voiceName = (msb, lsb, pgm) => (voiceOptions(msb, lsb).find(([p]) => p === pgm)?.[1] ?? `${n3(pgm + 1)}`).slice(4);
  const NORMAL_BANKS = [[0, 'Normal 000'], ...[...BANK_VOICES.keys()].sort((a, b) => a - b).map((l) => [l, `Normal ${n3(l)}`])];
  const BANK_OPTIONS = [...NORMAL_BANKS, ...[...EXTRA.keys()].filter((v) => v < 64 * 128).map((v) => [v, `Bank ${n3(v >> 7)}/${n3(v & 127)}`]), [64 * 128, 'SFX 064'], [127 * 128, 'Drum kits 127'], [126 * 128, 'SFX kits 126']];
  /** Every kit a drum part can play: [{ msb, pgm, name }]. */
  const KITS = [...Object.entries(DRUM_KITS).map(([p, name]) => ({ msb: 127, pgm: Number(p), name })), ...Object.entries(SFX_KITS).map(([p, name]) => ({ msb: 126, pgm: Number(p), name }))];
  const KIT_NAMES = new Map();
  /** The instruments of a kit: [[note, name]...]. */
  function kitNotes(msb, pgm) {
    const key = `${msb}/${pgm}`;
    if (!KIT_NAMES.has(key)) {
      const base = msb === 127 ? pairs(NOTE_TEXT) : new Map();
      for (const [n, name] of pairs(KIT_NOTES[key] ?? '')) base.set(n, name);
      KIT_NAMES.set(key, [...base].sort((a, b) => a[0] - b[0]));
    }
    return KIT_NAMES.get(key);
  }

  // ------------------------------------------------------------------ parts
  const PARTS = unit.parts;
  const PART_MODES = unit.partModes;
  const part0 = [2, 0, 0, 0, 0, 1, 1, 0, 0x40, 8, 0, 100, 0x40, 0x40, 0x40, 0, 127, 127, 0, 40, 0, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 0x40, 10, 0, 0, 0x42, 0x40, 0x40, 0, 0, 0];
  const part1 = [...Array(17).fill(1), ...Array(15).fill(0x40), 0, 0, 0, 0x40, 0x40, 0x40, 0, 0, 0, 0x10, 0x40, 0x40, 0x40, 0, 0, 0, 0x11, 0x40, 0x40, 0x40, 0, 0, 0, 0, 0, 0x40, 0x40, 0x40, 0x40, ...unit.velocityLimits];
  function partsInit() {
    const d = new Uint8Array(PARTS * PART_SIZE);
    for (let p = 0; p < PARTS; p++) {
      d.set(part0, p * PART_SIZE); d.set(part1, p * PART_SIZE + 0x30);
      d[p * PART_SIZE + 4] = p;
      if (p > 15 || p === 9) d[p * PART_SIZE] = 0;
    }
    d[9 * PART_SIZE + 1] = 127; d[9 * PART_SIZE + 7] = 2;
    return d;
  }

  // [address, label, group, extra]
  const PART_LIST = [
    [0x07, 'Part Mode', 'Voice', { options: PART_MODES, kind: 'reread', relayout: true, help: unit.partMode ?? 'NORMAL: a voice. DRUM: a kit as it is. DRUMS1, DRUMS2: a kit with the settings of drum setup 1 or 2, which can be edited.' }],
    [0x05, 'Mono/Poly', 'Voice', { options: [[0, 'Mono'], [1, 'Poly']] }],
    [0x06, 'Key Assign', 'Voice', unit.keyAssign],
    [0x00, 'Element Reserve', 'Voice', { min: 0, max: 32, kind: 'reread', help: 'Notes kept for this part. The unit lowers a value that takes the sum of all parts over 32.' }],
    [0x04, 'Channel', 'Voice', { options: CHANNELS, control: 'list', help: unit.channelHelp }],
    [0x0b, 'Volume', 'Mix', {}],
    [0x0e, 'Pan', 'Mix', { format: panText }],
    [0x13, 'Reverb Send', 'Mix', {}],
    [0x12, 'Chorus Send', 'Mix', {}],
    [0x14, 'Variation Send', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
    [0x11, 'Dry Level', 'Mix', { help: 'Used while the variation effect is in System mode.' }],
    [0x08, 'Note Shift', 'Pitch and range', { min: 0x28, max: 0x58, format: semis }],
    [0x09, 'Detune', 'Pitch and range', { nibbles: 2, min: 0, max: 255, format: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz` }],
    [0x0f, 'Note Limit Low', 'Pitch and range', { format: unit.noteText, control: 'list' }],
    [0x10, 'Note Limit High', 'Pitch and range', { format: unit.noteText, control: 'list' }],
    [0x0c, 'Velocity Depth', 'Pitch and range', {}],
    [0x0d, 'Velocity Offset', 'Pitch and range', {}],
    [0x67, 'Portamento Sw', 'Pitch and range', { options: OFF_ON, control: 'switch' }],
    [0x68, 'Portamento Time', 'Pitch and range', {}],
    [0x18, 'Filter Cutoff', 'Filter and EG', { format: signed }],
    [0x19, 'Filter Resonance', 'Filter and EG', { format: signed }],
    [0x1a, 'EG Attack Time', 'Filter and EG', { format: signed }],
    [0x1b, 'EG Decay Time', 'Filter and EG', { format: signed }],
    [0x1c, 'EG Release Time', 'Filter and EG', { format: signed }],
    [0x15, 'Vibrato Rate', 'Vibrato', { format: signed }],
    [0x16, 'Vibrato Depth', 'Vibrato', { format: signed }],
    [0x17, 'Vibrato Delay', 'Vibrato', { format: signed }],
    [0x69, 'Pitch EG Initial Level', 'Pitch EG', { format: signed }],
    [0x6a, 'Pitch EG Attack Time', 'Pitch EG', { format: signed }],
    [0x6b, 'Pitch EG Release Level', 'Pitch EG', { format: signed }],
    [0x6c, 'Pitch EG Release Time', 'Pitch EG', { format: signed }],
    ...[['Modulation Wheel', 0x1d], ['Pitch Bend', 0x23], ['Channel After Touch', 0x4d]].flatMap(([c, a]) => [
      [a, 'Pitch Control', c, { min: 0x28, max: 0x58, format: semis }], [a + 1, 'Filter Control', c, { format: signed }], [a + 2, 'Amplitude Control', c, { format: signed }],
      [a + 3, 'PMod Depth', c, {}], [a + 4, 'FMod Depth', c, {}], [a + 5, 'AMod Depth', c, {}],
    ].map(([x, l, g, e]) => [x, `${c} ${l}`, g, e])),
    ...(unit.partMore ?? []),
  ];
  /** The bank list of a part in another sound module mode, and what choosing a bank there changes. */
  const otherBank = (mode, v, o, d) => {
    const banks = d[o + 7] > 0 ? mode.kits : mode.banks;
    return {
      options: banks.some(([x]) => x === v) ? banks : [...banks, [v, `Bank ${n3(v >> 7)}`]],
      set: (e, x) => { e[o + 1] = x >> 7; e[o + 2] = x & 127; },
    };
  };
  function partParams() {
    const out = [];
    for (let p = 0; p < PARTS; p++) {
      const o = p * PART_SIZE, section = `p${p}`;
      const base = { section, part: p };
      const bank = (d) => d[o + 1] * 128 + d[o + 2];
      const other = (ctx) => unit.sounds?.(ctx) ?? null; // another sound module mode than XG
      out.push({
        ...base, key: `p${p}_bank`, label: 'Bank', offset: o + 1, size: 2, min: 0, max: 0x3fff, group: 'Voice', kind: 'voice', relayout: true, control: 'list', options: BANK_OPTIONS, get: bank,
        // a kit bank has few kits: a program it lacks becomes its first
        set: (d, v) => { d[o + 1] = v >> 7; d[o + 2] = v & 127; const l = voiceOptions(v >> 7, v & 127); if (!l.some(([x]) => x === d[o + 3])) d[o + 3] = l[0][0]; },
        dynamic: (d, ctx) => {
          const mode = other(ctx), v = bank(d);
          if (mode && !mode.xg) return otherBank(mode, v, o, d);
          return BANK_OPTIONS.some(([x]) => x === v) ? {} : { options: [...BANK_OPTIONS, [v, `Bank ${n3(v >> 7)}/${n3(v & 127)}`]] };
        },
        help: 'The unit takes a bank together with a voice, so the editor sends both.',
      }, {
        ...base, key: `p${p}_voice`, label: 'Voice', offset: o + 3, min: 0, max: 127, group: 'Voice', kind: 'voice', control: 'list', options: voiceOptions(0, 0),
        dynamic: (d, ctx) => { const l = other(ctx)?.voices(d[o + 1], d[o + 2], d[o + 7] > 0) ?? voiceOptions(d[o + 1], d[o + 2]); return { options: l.some(([x]) => x === d[o + 3]) ? l : [...l, [d[o + 3], n3(d[o + 3] + 1)]] }; },
      });
      for (const [a, label, group, extra] of PART_LIST) out.push({ ...base, key: `p${p}_${a.toString(16).padStart(2, '0')}`, label, offset: o + a, min: 0, max: 127, group, addr: [8, p, a], ...extra });
    }
    return out;
  }

  // ------------------------------------------------------------------ drum setups
  /** Put a kit's own settings into drum setup s, as the unit does when the kit is chosen (most kits leave the notes above
   *  their last instrument as they were). */
  function loadKit(d, s, msb, pgm) {
    (KIT_SETUPS[`${msb}/${pgm}`] ?? KIT_SETUPS['127/0']).split(' ').forEach((r, i) => {
      if (r !== '-') d.set(Array.from({ length: NOTE_SIZE }, (_, k) => parseInt(KIT_ROWS[Number(r)].slice(k * 2, k * 2 + 2), 16)), noteAt(s, NOTE_LOW + i));
    });
  }
  function drumsInit() {
    const d = new Uint8Array(SETUPS * SETUP_SIZE);
    for (let s = 0; s < SETUPS; s++) {
      for (let n = NOTE_LOW; n <= NOTE_HIGH; n++) d.set([0x40, 0x40, 0, 0, 0x40, 0, 0, 0, 0, 0, 0, 0x40, 0x40, 0x40, 0x40, 0x40], noteAt(s, n));
      loadKit(d, s, 127, 0);
    }
    return d;
  }
  function drumParams() {
    const out = [];
    const list = [...DRUM_LIST.map(([label, extra], k) => [k, label, extra]), ...(unit.drumMore ?? [])];
    const low = (k) => { const b = noteBlocks.findLast((x) => x.k <= k); return b.low + k - b.k; };
    for (let s = 0; s < SETUPS; s++) for (let n = NOTE_LOW; n <= NOTE_HIGH; n++) for (const [k, label, extra] of list) {
      out.push({ key: `d${s}_${n}_${k}`, label, offset: noteAt(s, n, k), min: 0, max: 127, group: `Drum setup ${s + 1}, note ${n}`, addr: [0x30 + s, n, low(k)], ...extra });
    }
    return out;
  }

  const PARAMS = { system: SYSTEM, effects: effectParams(), parts: partParams(), drums: drumParams(), ...Object.fromEntries(Object.entries(unit.objects ?? {}).map(([k, o]) => [k, o.params])) };

  /** The message(s) for one changed parameter (its value already in d). */
  function sendParam(p, _v, d, ctx) {
    if (p.kind === 'voice') {
      const o = p.part * PART_SIZE;
      // bank MSB, LSB, program: taken together at the program; then the part is asked for, since the unit may change its mode
      return [xgSet(ctx, [8, p.part, 1], [d[o + 1]]), xgSet(ctx, [8, p.part, 2], [d[o + 2]]), xgSet(ctx, [8, p.part, 3], [d[o + 3]]), xgRequest(ctx, [8, p.part, 0])];
    }
    const m = xgSet(ctx, p.addr, bytesOf(d, p));
    return p.kind === 'reread' ? [m, xgRequest(ctx, [8, p.part, 0])] : m;
  }

  // ------------------------------------------------------------------ objects as blocks
  /** Every bulk block of an object: [{ addr, size, at (its place in the data), unread, when(data): the unit has it only with this data }]. */
  const BLOCKS = {
    system: [{ addr: [0, 0, 0], size: 7, at: 0 }],
    effects: FX_BLOCKS.map(([a, size]) => ({ addr: [2, 1, a], size, at: a, ...(unit.tailUnread ? { unread: a === VAR_TAIL } : {}) })),
    parts: Array.from({ length: PARTS }, (_, p) => PART_BLOCKS.map(([a, size]) => ({ addr: [8, p, a], size, at: p * PART_SIZE + a }))).flat(),
    drums: Array.from({ length: SETUPS }, (_, s) => Array.from({ length: NOTES }, (_n, i) => noteBlocks.map((b) => ({ addr: [0x30 + s, NOTE_LOW + i, b.low], size: b.size, at: noteAt(s, NOTE_LOW + i, b.k) })))).flat(2),
  };
  for (const { key, ...b } of MORE_BLOCKS) (BLOCKS[key] ??= []).push(b);
  const INIT = { system: systemInit, effects: effectsInit, parts: partsInit, drums: drumsInit, ...Object.fromEntries(Object.entries(unit.objects ?? {}).map(([k, o]) => [k, o.init])) };
  /** Where an address lies: { key, at } or null. */
  function placeOf([h, m, l]) {
    if (h === 0 && m === 0 && l < 7) return { key: 'system', at: l };
    if (h === 2 && m === 1 && l < EFFECTS_SIZE) return { key: 'effects', at: l };
    if (h === 8 && m < PARTS) return { key: 'parts', at: m * PART_SIZE + l };
    if (h >= 0x30 && h < 0x30 + SETUPS && m >= NOTE_LOW && m <= NOTE_HIGH) {
      const b = noteBlocks.find((x) => l >= x.low && l < x.low + x.size);
      return b ? { key: 'drums', at: noteAt(h - 0x30, m, b.k + l - b.low) } : null;
    }
    const b = MORE_BLOCKS.find((x) => x.addr[0] === h && x.addr[1] === m && l >= x.addr[2] && l < x.addr[2] + x.size);
    return b ? { key: b.key, at: b.at + l - b.addr[2] } : null;
  }
  /** The whole object as bulk dumps. */
  const objectMessages = (key, d, ctx) => BLOCKS[key].filter((b) => b.when?.(d) ?? true).map((b) => xgBulk(ctx, b.addr, Array.from(d.subarray(b.at, b.at + b.size))));
  /** Put messages into an object's data. The answer to a request for variation 11-16 holds the chorus's: `answers` skips it. */
  function applyMessages(key, msgs, base, { answers = false } = {}) {
    const d = Uint8Array.from(base);
    let any = 0;
    for (const raw of msgs) {
      const m = (unit.parse ?? parseXg)(raw);
      const at = m && placeOf(m.addr);
      if (at?.key !== key) continue;
      if (unit.tailUnread && answers && m.bulk && key === 'effects' && m.addr[2] === VAR_TAIL) continue;
      const types = key === 'effects' ? ['reverb', 'chorus', 'variation'].map((k) => typeOf(k, d)) : null;
      m.data.forEach((v, i) => { if (at.at + i < d.length) d[at.at + i] = v & 127; });
      // a type (sent alone, or seen in the variation block) brings its own values for what the message does not hold
      if (types) ['reverb', 'chorus', 'variation'].forEach((k, i) => {
        const t = typeOf(k, d);
        if (!t || t === types[i]) return;
        if (!m.bulk) loadType(k, t, d);
        else if (k === 'variation') d.set(t[6].slice(20, 26), VAR_TAIL);
      });
      any++;
    }
    return { data: d, count: any };
  }

  return {
    SETUPS, NOTE_SIZE, DRUM_SIZE: SETUP_SIZE, drumAt: noteAt, DRUM_COLUMNS: [...DRUM_LIST.map(([label, extra], k) => [k, label, extra]), ...(unit.drumMore ?? [])],
    BANK_OPTIONS, BLOCKS, CHANNELS, EFFECT_TYPES, INIT, KITS, PARAMS, PARTS, PART_MODES, SYSTEM, applyMessages, channelText, drumsInit, effectsInit, fxParam, kitNotes, loadKit, loadType, objectMessages, partsInit, placeOf, sendParam, systemInit, typeOf, voiceName, voiceOptions,
  };
}
