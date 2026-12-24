// Waldorf M, firmware 1.11: its SysEx messages and data, taken from its own program (tools/waldorf/m_emu.py runs it).
// docs/devices/waldorf-m.md.
//
// F0 3E 30 00 <message> ... F7: no device ID, no checksum, no reply to an identity request. A number n goes as n + 8192, low 7 bits first.
//   70 / 71  one value of a sound (byte 5: the part, in Multi mode)      7A / 7B  one value of a part of the multi (Multi mode only)
//   74 / 72  a sound        75 / 73  a multi (Multi mode only)           7C / 7D  one global setting
//   60 / 61  what is selected        64  Single or Multi mode            66  load a stored multi (Multi mode only)
//   42 / 50  a sound / a bank of the Microwave 1: taken, converted and stored; never asked for
//
// Kept here: a sound and a multi are the 26 letters of the name, then the values as 16-bit numbers, low byte first (238; 27 for each of
// four parts, in the order of message 73). The settings are 81 of them, by their number in 7C.

export const ID = { state: 0x60, stateIs: 0x61, mode: 0x64, load: 0x66, paramReq: 0x70, param: 0x71, sound: 0x72, multi: 0x73, soundReq: 0x74, multiReq: 0x75, partReq: 0x7a, part: 0x7b, globalReq: 0x7c, global: 0x7d };
export const [NAME, VALUES, PARTS, WORDS, GLOBALS] = [26, 238, 4, 27, 81];
export const LETTERS = 25; // of the name: the unit ends it with a 0 in the last place
export const [BANKS, COUNT] = [16, 128];
export const SOUND = NAME + 2 * VALUES;
export const MULTI = NAME + 2 * PARTS * WORDS;
export const GLOBAL = 2 * GLOBALS;
export const [CLASSIC, MODERN, MVA] = [0, 1, 2]; // OSCMODE
export const OSCMODE = 200;

export const wordAt = (d, at) => { const v = d[at] | (d[at + 1] << 8); return v > 32767 ? v - 65536 : v; };
export const putWord = (d, at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; };
export const soundAt = (i) => NAME + 2 * i;
export const partAt = (part, k) => NAME + 2 * (WORDS * part + k);
export const val = (d, i) => wordAt(d, soundAt(i));

// ------------------------------------------------------------------ what a value can be, as the unit limits it: "smallest,largest=start"
const TYPES = {
  u: [0, 127], s: [-64, 63], b: [0, 1], m: [0, 37], o: [-2, 2], t: [-12, 12], r: [0, 48], f: [0, 60], q: [0, 7], l: [0, 112], w: [0, 63], a: [0, 3], y: [0, 18], h: [0, 4], v: [1, 127], g: [0, 90], c: [0, 2],
};
// one letter a value and its start, where it is not 0
const SOUND_TYPES = 'o t s r2 b f m3 m1 s20 m3 s q u u o t s r2 b f m3 m1 s20 m3 s q b y b1 b u w u1 s s s m3 m1 s m3 s a m u w u1 s s s m3 m1 s m3 s a s b l64 l64 l l m s m s m s m s '
  + 'u127 b u s s s m3 m1 s m3 s m3 s u90 s63 s s m3 m1 s m3 s s m3 s u u32 u127 u16 m25 s m24 s m27 s m26 s b c2 u u u32 u127 u16 m3 s m25 s m24 s m27 s m26 s b b '
  + 'u32 u127 u32 u64 u16 u u u u u u u u u u u m s m s q1 b q q6 u u u u u u127 u u m s m s v25 h s q m25 s m30 b u u u c v50 h s q g c c u32 b1 q v1 '
  + '0,3 0,11 30,300=30 0,15 0,3 0,9 u 0,6 u 0,6 0,15 b 0,15 b b 0,28 0,2 0,2 0,3 h m s q u m s q u m s b u b u m s s s s m m s m s u b w f39 0,4 0,32767 0,32767=32767 s 0,14 b';
const limits = (text) => text.trim().split(/\s+/).map((t) => {
  const [range, start] = t.split('=');
  if (range.includes(',')) return [...range.split(',').map(Number), Number(start ?? range.split(',')[0])];
  return [...TYPES[t[0]], Number(t.slice(1) || 0)];
});
export const SOUND_LIMITS = limits(SOUND_TYPES);
// ENABLE, MIDI CH, P.BANK, P.SOUND, K.LIM L, H, V.LIM L, H, V.CURVE, TRANSP, DETUNE, BCH.FILT, P.VOL, PAN, PANMOD, AUXOUT, PCH, PB, MW, AT, PP, VOL, PAN.FILT, -, V.STEAL, V.TOTAL, LOCKVCF
export const PART_LIMITS = limits('b1 1,16 0,15 1,128 1,108 1,108=108 1,127 1,127=127 0,9 -24,24=0 s b u100 s b 0,3 b b b b b b b 0,0 0,3 1,8 b');
/** The number of each of those values in messages 7A and 7B. */
export const PART_IDS = [4, 0, 2, 3, 8, 9, 10, 11, 14, 12, 13, 15, 1, 6, 7, 5, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26];
/** Settings 7C reads; 7, 25, 63 and 64 are not taken by 7D, 0 and 43-53 mean nothing. */
const GLOBAL_RUNS = {
  1: '16,255=255 16,255=255 0,5=2 420,460=440 -12,12=0 1,16 u 0,9 0,2 0,3=2 b1 0,64=64 0,3 0,3 102,119=102 102,119=103 102,119=104 102,119=105 102,119=106 102,119=107 102,119=108 102,119=109 0,31 1,4 b 0,100=50',
  27: Array(16).fill('-8191,8191=0').join(' '), 54: `b ${Array(7).fill('0,100').join(' ')} b 0,999 0,63`, 65: Array(16).fill('-500,0=0').join(' '),
};
export const GLOBAL_LIMITS = [];
for (const [first, text] of Object.entries(GLOBAL_RUNS)) limits(text).forEach((l, i) => { GLOBAL_LIMITS[Number(first) + i] = l; });
export const GLOBAL_NUMBERS = Object.keys(GLOBAL_LIMITS).map(Number);
export const READ_ONLY = [7, 25, 63, 64];

const within = ([lo, hi], v) => Math.max(lo, Math.min(hi, v));
const letter = (c) => (c >= 32 && c < 127 ? c : 32);
const NAMED = (text) => Array.from({ length: NAME }, (_, i) => text.charCodeAt(i) || 32);

/** Every value inside its limits, as the unit does it; the name's letters printable. */
export function cleanSound(d) {
  const o = new Uint8Array(SOUND);
  for (let i = 0; i < NAME; i++) o[i] = i < LETTERS ? letter(d[i] || 32) : 32;
  SOUND_LIMITS.forEach((l, i) => putWord(o, soundAt(i), within(l, val(d, i))));
  return o;
}
export function cleanMulti(d) {
  const o = new Uint8Array(MULTI);
  for (let i = 0; i < NAME; i++) o[i] = i < LETTERS ? letter(d[i] || 32) : 32;
  for (let p = 0; p < PARTS; p++) PART_LIMITS.forEach((l, k) => putWord(o, partAt(p, k), within(l, wordAt(d, partAt(p, k)))));
  return o;
}
export function cleanGlobal(d) {
  const o = new Uint8Array(GLOBAL);
  for (const n of GLOBAL_NUMBERS) putWord(o, 2 * n, within(GLOBAL_LIMITS[n], wordAt(d, 2 * n)));
  return o;
}
export function initSound() {
  const o = new Uint8Array(SOUND);
  o.set(NAMED('Init'));
  SOUND_LIMITS.forEach(([, , start], i) => putWord(o, soundAt(i), start));
  return o;
}
export function initMulti() {
  const o = new Uint8Array(MULTI);
  o.set(NAMED('Init Multi'));
  for (let p = 0; p < PARTS; p++) PART_LIMITS.forEach(([, , start], k) => putWord(o, partAt(p, k), k === 0 ? Number(p === 0) : k === 1 ? p + 1 : k === 25 ? 2 : start));
  return o;
}
export function initGlobal() {
  const o = new Uint8Array(GLOBAL);
  for (const n of GLOBAL_NUMBERS) putWord(o, 2 * n, GLOBAL_LIMITS[n][2]);
  return o;
}

// ------------------------------------------------------------------ messages
const HDR = [0xf0, 0x3e, 0x30, 0x00];
export const frame = (id, ...data) => [...HDR, id, ...data, 0xf7];
export const v14 = (v) => [(v + 8192) & 127, ((v + 8192) >> 7) & 127];
export const from14 = (lo, hi) => (lo | (hi << 7)) - 8192;
const FULL = [233, 234]; // TR.START and TR.END: 15 bits as they are, the top one in byte 5
/** The value's bytes, and what byte 5 adds. */
const valueBytes = (i, v) => (FULL.includes(i) ? [(v >> 14) & 1 ? 0x40 : 0, v & 127, (v >> 7) & 127] : [0, ...v14(v)]);

export const M = {
  state: () => frame(ID.state, 1, 0, 0),
  mode: (multi) => frame(ID.mode, multi ? 1 : 0, 0, 0),
  load: (n) => frame(ID.load, n, 0, 0),
  paramReq: (part, i) => frame(ID.paramReq, part, ...v14(i)),
  param: (part, i, v) => { const [top, lo, hi] = valueBytes(i, v); return frame(ID.param, part | top, ...v14(i), lo, hi, 1); },
  /** bank 1-16, or 0, 0: the sound being edited (in Multi mode that of the part selected on the unit). */
  soundReq: (bank, n) => frame(ID.soundReq, 0, bank, n),
  /** To bank 1-16, slot n; bank 0: to the edit buffer only (byte 34; without it the unit also stores the sound in the slot selected). */
  sound(bank, n, data) {
    const d = cleanSound(data);
    const tops = FULL.map((i, k) => ((val(d, i) >> 14) & 1) << (k + 1));
    const words = Array.from({ length: VALUES - 1 }, (_, i) => valueBytes(i, val(d, i)).slice(1)).flat();
    return frame(ID.sound, 1, ...d.slice(0, NAME), bank, bank ? n : 0, bank ? 0 : 1, val(d, 237) | tops[0] | tops[1], ...words, 0x7f);
  },
  /** n null: the multi being edited. */
  multiReq: (n) => frame(ID.multiReq, n === null ? 1 : 0, n ?? 0, 0),
  /** To stored multi n; null: the multi selected, which the unit changes and stores. */
  multi(n, data) {
    const d = cleanMulti(data);
    const part = (p) => [...Array.from({ length: 32 }, (_, k) => v14(k < WORDS ? wordAt(d, partAt(p, k)) : 0)).flat()];
    return frame(ID.multi, 1, ...d.slice(0, NAME), n === null ? 0 : 1, n ?? 0, 0, 0, ...Array.from({ length: PARTS }, (_, p) => part(p)).flat(), ...new Array(26).fill(0), 0x7f);
  },
  partReq: (part, id) => frame(ID.partReq, part, ...v14(id)),
  part: (part, id, v) => frame(ID.part, part, ...v14(id), ...v14(v), 1),
  /** Twelve bytes, not the nine of the maker's document, which get no answer. */
  globalReq: (n) => frame(ID.globalReq, 0, ...v14(n), 0, 0, 0),
  global: (n, v) => frame(ID.global, 0, ...v14(n), ...v14(v), 1),
};

const SIZE = { [ID.state]: 9, [ID.stateIs]: 0, [ID.mode]: 9, [ID.load]: 9, [ID.paramReq]: 9, [ID.param]: 12, [ID.sound]: 512, [ID.multi]: 320, [ID.soundReq]: 9, [ID.multiReq]: 9, [ID.partReq]: 9, [ID.part]: 12, [ID.globalReq]: 12, [ID.global]: 12 };
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x30 && raw[3] === 0 && raw.length >= 6 && raw[raw.length - 1] === 0xf7;
/** A whole message, with what is in it; null for anything else. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const id = raw[4];
  if (!(id in SIZE) || (SIZE[id] && raw.length !== SIZE[id])) return null;
  const b = raw[5];
  switch (id) {
    case ID.stateIs: return raw.length < 10 ? null : { id, bank: raw[6], n: raw[7], multi: raw[8] };
    case ID.mode: return { id, multi: !!b };
    case ID.load: return { id, n: b };
    case ID.paramReq: return { id, part: b & 3, p: from14(raw[6], raw[7]) };
    case ID.param: { const p = from14(raw[6], raw[7]); return { id, part: b & 3, p, v: FULL.includes(p) ? raw[8] | (raw[9] << 7) | ((b & 0x40) << 8) : from14(raw[8], raw[9]) }; }
    case ID.soundReq: return { id, bank: raw[6], n: raw[7] };
    case ID.multiReq: return { id, n: b ? null : raw[6] };
    case ID.partReq: return { id, part: b & 3, p: from14(raw[6], raw[7]) };
    case ID.globalReq: return { id, p: from14(raw[6], raw[7]) };
    case ID.part: return { id, part: b & 3, p: from14(raw[6], raw[7]), v: from14(raw[8], raw[9]) };
    case ID.global: return { id, p: from14(raw[6], raw[7]), v: from14(raw[8], raw[9]) };
    case ID.sound: {
      const d = new Uint8Array(SOUND);
      d.set(raw.slice(6, 6 + NAME));
      for (let i = 0; i < VALUES - 1; i++) {
        const [lo, hi] = [raw[36 + 2 * i], raw[37 + 2 * i]];
        const k = FULL.indexOf(i);
        putWord(d, soundAt(i), k < 0 ? from14(lo, hi) : lo | (hi << 7) | (((raw[35] >> (k + 1)) & 1) << 14));
      }
      putWord(d, soundAt(237), raw[35] & 1);
      return { id, bank: raw[32], n: raw[33], data: cleanSound(d) };
    }
    case ID.multi: {
      const d = new Uint8Array(MULTI);
      d.set(raw.slice(6, 6 + NAME));
      for (let p = 0; p < PARTS; p++) for (let k = 0; k < WORDS; k++) putWord(d, partAt(p, k), from14(raw[36 + 64 * p + 2 * k], raw[37 + 64 * p + 2 * k]));
      return { id, stored: raw[32] === 1, n: raw[33], data: cleanMulti(d) };
    }
    default: return { id };
  }
}
/** A sound (42) or bank (50) of the Microwave 1, which the M converts and stores by itself. */
export const isMicrowave1 = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0 && [0x42, 0x50].includes(raw[4]);

// ------------------------------------------------------------------ places as the display shows them
const three = (n) => String(n + 1).padStart(3, '0');
export const bankLabel = (b) => String(b).padStart(2, '0');
export const soundSlot = (b, n) => `${bankLabel(b)}.${three(n)}`;
export const multiSlot = (_b, n) => `A${three(n)}`;
