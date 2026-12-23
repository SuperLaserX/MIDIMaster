// Waldorf Microwave (1): its SysEx messages, OS 2.00 (68000, "2.00, 7 March 1994"). docs/devices/waldorf-microwave.md.
//
// F0 3E 00 <device number, 7F = all> <message> <data> <checksum: the data added, 7 bits> F7. A request 00-15 is answered
// by the message 40h higher; no acknowledge. BYTE = two nibbles, WORD = four, the high one first.

export const SOUND = 180;
export const MULTI = 226;
export const VALID = 0x55; // the last byte of a sound, byte 9 of a multi
export const INSTRUMENTS = 8;
export const instAt = (i) => 26 + 25 * i;

const HDR = [0xf0, 0x3e, 0x00];
export const sum7 = (b) => { let s = 0; for (const x of b) s += x; return s & 0x7f; };
export const frame = (dev, id, data = []) => [...HDR, dev, id, ...data, sum7(data), 0xf7];
export const word = (v) => [(v >> 12) & 15, (v >> 8) & 15, (v >> 4) & 15, v & 15];
const wordAt = (d, i) => (d[i] << 12) | (d[i + 1] << 8) | (d[i + 2] << 4) | d[i + 3];

/** Every message's data length (0-15 are the requests). */
const LEN = {
  0x04: 4, 0x05: 1, 0x06: 1, 0x07: 1, 0x0b: 1,
  0x40: 10, 0x41: 4, 0x42: 180, 0x43: 226, 0x44: 132, 0x45: 257, 0x46: 257, 0x47: 129, 0x48: 128, 0x49: 128, 0x4a: 18, 0x4b: 181,
  0x50: 11520, 0x51: 14464, 0x52: 1024, 0x53: 10880, 0x54: 38016,
  0x60: 4, 0x61: 3, 0x62: 2, 0x63: 4, 0x64: 3, 0x70: 1, 0x71: 2, 0x72: 0, 0x73: 1, 0x74: 0, 0x75: 1, 0x76: 2,
};
export const KIND = {
  0x40: 'version', 0x41: 'device', 0x42: 'sound', 0x43: 'multi', 0x44: 'wave', 0x45: 'positions', 0x46: 'tuning', 0x47: 'velocity', 0x48: 'soundMap',
  0x49: 'multiMap', 0x4a: 'global', 0x4b: 'instSound', 0x50: 'sounds', 0x51: 'multis', 0x52: 'tables', 0x53: 'waves', 0x54: 'all', 0x55: 'multiSounds',
};

export const isMicrowave = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x00 && raw.length >= 7 && raw[raw.length - 1] === 0xf7;

/** A whole message with a good checksum: {id, dev, data}, else null. */
export function parse(raw) {
  if (!isMicrowave(raw)) return null;
  const id = raw[4];
  const data = raw.slice(5, -2);
  const n = data.length;
  if (id === 0x55 ? n < MULTI + SOUND || (n - MULTI) % SOUND || n > MULTI + 8 * SOUND : id === 0x41 ? n !== 3 && n !== 4 : n !== (LEN[id] ?? (id <= 0x15 ? 0 : -1))) return null;
  return sum7(data) === raw[raw.length - 2] ? { id, dev: raw[3], data } : null;
}
export const kindOf = (raw) => KIND[parse(raw)?.id] ?? null;

// ------------------------------------------------------------------ what the OS keeps of a byte
// The OS checks each byte of a sound it stores (805A, table A816: smallest-largest/step=default): a value outside, or
// between two steps, becomes the default. Its pages do the same (AC22). Sounds from before OS 2.0 carry such values in
// the bytes that were new. "*n": the same for n bytes.
const CHECKS =
  '0-64/16=32 0-96/8=0 0-127/1=64 0-12/1=0 0-1/1=0 0-23/1=0*2 0-127/1=64 0-23/1=0 0-127/1=64 0-7/1=0 0-64/16=32 ' +
  '0-96/8=0 0-127/1=64 0-12/1=0 0-1/1=0 0-23/1=0*2 0-127/1=64 0-23/1=0 0-127/1=64 0-7/1=0 0-1/1=0 0-87/1=0 0-63/1=0 ' +
  '0-127/1=0 0-127/1=64*3 0-23/1=0*2 0-127/1=64 0-23/1=0 0-127/1=64 0-1/1=0 0-31/1=0 0-63/1=0 0-127/1=0 ' +
  '0-127/1=64*3 0-23/1=0*2 0-127/1=64 0-23/1=0 0-127/1=64 0-1/1=0*2 0-112/16=0*3 0-127/1=0 0-127/1=64*3 0-23/1=0*2 ' +
  '0-127/1=64 0-23/1=0 0-127/1=64 0-127/1=0*2 0-127/1=64*3 0-23/1=0*2 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 ' +
  '0-127/1=64 0-127/1=0*4 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-1/1=0 ' +
  '0-127/1=0*5 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 ' +
  '0-1/1=0 0-127/1=0*16 0-23/1=0 0-127/1=64 0-23/1=0 0-127/1=64 0-7/1=0*2 0-1/1=0 1-127/1=0 0-4/1=0 0-127/1=64 ' +
  '0-7/1=0 0-23/1=0 0-127/1=64 1-23/1=0 0-1/1=0 0-127/1=0*3 1-127/1=0 0-4/1=0 0-127/1=64 0-7/1=0 0-90/1=0 0-0/0=0 ' +
  '0-127/1=64 0-23/1=0 0-127/1=64 0-6/1=0 0-127/1=0 0-1/1=0 0-8/1=0 32-122/1=32*16 0-23/1=0 8-120/8=64 0-23/1=0 ' +
  '8-120/8=64 0-23/1=0 8-120/8=64 0-127/1=0 0-120/1=0*4 0-2/1=0 0-7/1=0 0-0/0=0*3 32-122/1=32*16 0-2/1=0 0-15/1=0 ' +
  '0-127/1=0*3 1-127/1=0*2 0-9/1=0 0-48/1=24 0-127/1=64 0-8/1=0 0-127/1=0 0-127/1=64 0-2/1=0 0-4/1=0 0-1/1=0*8 ' +
  '0-6/1=0 0-0/0=0 0-127/1=0*2 0-127/1=64 0-16/1=0 0-120/1=0*4 0-1/1=0*10 0-2/1=0 0-1/1=0 0-126/1=0 0-1/1=0 ' +
  '0-0/72=231 252-32/116=0 38-2/40=2 42-2/20=19 22-26/24=26 26-18/194=197 74-64/107=20 96-8/22=130 76-223/4=63 ' +
  '78-117/212=65 184-66/100=242 52-4/96=238 148-65/180=67 101-6/8=2 0-15/103=226 52-3/96=222 72-231/96=0 ' +
  '16-19/18=42 0-2/83=1 ';
const TABLE = CHECKS.trim().split(/\s+/).flatMap((t) => {
  const [, a, b, s, d, n] = /^(\d+)-(\d+)\/(\d+)=(\d+)(?:\*(\d+))?$/.exec(t).map(Number);
  return Array.from({ length: n || 1 }, () => [a, b, s, d]);
});
/** [smallest, largest, step, default] of sound byte i / multi byte i. */
export const soundCheck = (i) => TABLE[i];
export const multiCheck = (i) => TABLE[170 + (i < 26 ? i : 26 + ((i - 26) % 25))];
export const globalCheck = (i) => TABLE[221 + i];
export const kept = (v, [min, max, step, def]) => (v & (step - 1) || v > max || v < min ? def : v);

/** A sound as the unit stores it. */
export function cleanSound(d) {
  const o = Uint8Array.from({ length: SOUND }, (_, i) => kept(d[i] ?? 0, soundCheck(i)));
  o[SOUND - 1] = VALID;
  return o;
}
/** A multi as the unit stores it. */
export function cleanMulti(d) {
  const o = Uint8Array.from({ length: MULTI }, (_, i) => kept(d[i] ?? 0, multiCheck(i)));
  o[9] = VALID;
  return o;
}

// ------------------------------------------------------------------ messages
export const M = {
  request: (dev, id, ...data) => frame(dev, id, data),
  sound: (dev, d) => frame(dev, 0x42, cleanSound(d)),
  instSound: (dev, i, d) => frame(dev, 0x4b, [i, ...cleanSound(d)]),
  multi: (dev, d) => frame(dev, 0x43, cleanMulti(d)),
  soundParam: (dev, i, p, v) => frame(dev, 0x60, [i, p >> 4, p & 15, v]),
  multiParam: (dev, p, v) => frame(dev, 0x61, [p >> 4, p & 15, v]),
  globalParam: (dev, p, v) => frame(dev, 0x62, [p, v]),
  tuningParam: (dev, t, p, v) => frame(dev, 0x63, [t, p >> 4, p & 15, v]),
  velocityParam: (dev, t, p, v) => frame(dev, 0x64, [t, p, v]),
  storeMulti: (dev, n) => frame(dev, 0x70, [n]),
  storeSound: (dev, i, n) => frame(dev, 0x71, [i, n]),
  global: (dev, d) => frame(dev, 0x4a, Array.from(d.slice(0, 18))),
  device: (dev, d) => frame(dev, 0x41, Array.from(d.slice(0, 4))),
  tuning: (dev, t, d) => frame(dev, 0x46, [t, ...d]),
  velocity: (dev, t, d) => frame(dev, 0x47, [t, ...d]),
  soundMap: (dev, d) => frame(dev, 0x48, Array.from(d)),
  multiMap: (dev, d) => frame(dev, 0x49, Array.from(d)),
  wave: (dev, n, bytes) => frame(dev, 0x44, [...word(n), ...Array.from(bytes).flatMap((b) => [b >> 4, b & 15])]),
  positions: (dev, t, list) => frame(dev, 0x45, [t, ...positionWords(list)]),
};

// ------------------------------------------------------------------ waves and wavetables
export const POSITIONS = 61; // 61-63 are the triangle, square and sawtooth of every table
export const NO_WAVE = -1; // the unit works this position out between its neighbours
export const LAST_WAVE = 505;
/** The 64 WORDs of a table's control data from its 61 wave numbers. */
export const positionWords = (list) => Array.from({ length: 64 }, (_, i) => word((i < POSITIONS ? list[i] ?? NO_WAVE : NO_WAVE) & 0xffff)).flat();
/** The 61 wave numbers in 256 nibbles (a number past the last wave: none). */
export const positionsFrom = (d) => Array.from({ length: POSITIONS }, (_, i) => { const n = wordAt(d, 4 * i); return n > LAST_WAVE ? NO_WAVE : n; });
/** The 64 sample bytes (80h = 0) in 128 nibbles. */
export const waveBytes = (d) => Uint8Array.from({ length: 64 }, (_, i) => (d[2 * i] << 4) | d[2 * i + 1]);
export const waveNumber = (d) => wordAt(d, 0);

const slice = (d, at, size, n) => Array.from({ length: n }, (_, i) => d.slice(at + i * size, at + (i + 1) * size));
/** The parts of the 14 / 54 dump of everything, as the messages of its parts (the same data). */
export function splitAll(raw) {
  const { dev, data: d } = parse(raw);
  const part = (id, a, b) => frame(dev, id, Array.from(d.slice(a, b)));
  return [part(0x50, 0, 11520), part(0x51, 11520, 25984), part(0x52, 25984, 27008), part(0x4a, 27008, 27026), part(0x41, 27072, 27076), part(0x53, 27136, 38016)];
}
/** The single dumps in a bank dump. */
export const soundsOf = (raw) => slice(parse(raw).data, 0, SOUND, 64).map(cleanSound);
export const multisOf = (raw) => slice(parse(raw).data, 0, MULTI, 64).map(cleanMulti);
/** A 52 table dump: {tuning: [T1, T2], velocity: [T1, T2], soundMap, multiMap}. */
export function tablesOf(raw) {
  const d = parse(raw).data;
  return { tuning: slice(d, 0, 256, 2), velocity: slice(d, 512, 128, 2), soundMap: d.slice(768, 896), multiMap: d.slice(896, 1024) };
}
/** A 53 dump: {positions: [12 lists], waves: [61 waves]}. */
export function wavesOf(raw) {
  const d = parse(raw).data;
  return { positions: slice(d, 0, 256, 12).map(positionsFrom), waves: slice(d, 3072, 128, 61).map(waveBytes) };
}
/** A 55 dump: {multi, sounds: one per instrument}. */
export function multiSoundsOf(raw) {
  const d = parse(raw).data;
  return { multi: cleanMulti(d.slice(0, MULTI)), sounds: slice(d, MULTI, SOUND, (d.length - MULTI) / SOUND).map(cleanSound) };
}

/** A sound / multi number as the display shows it: A01-D32 (C and D on the card). */
export const slotName = (n) => `${'ABCD'[n >> 5]}${String((n & 31) + 1).padStart(2, '0')}`;

// ------------------------------------------------------------------ the unit's own starting data (Init Memory)
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const INIT_SOUND = '2000400200000c540040002000400200000c5400400000000001404040000c40004001000001404040000c40004001004040005a7f4040000c4000407f0040'
  + '4040000c400040004000207f100740064009400840000000207f100040074006400940084000207f204010000000000000000000000006400940010000320040'
  + '000740150000000032004000000040004000200100536f756e6420496e697420202020202000400040004000000000000000000055';
export const initSound = () => hex(INIT_SOUND);
const INIT_INST = '010000007f017f001840007f4001000101010101010101' + '0000';
export const initMulti = () => hex('7f0000000000000000554d756c746920496e697420202020' + '2020' + INIT_INST.repeat(8));
export const initGlobal = () => hex('7f7f40000000000001010101010101010000' + '00000000');
