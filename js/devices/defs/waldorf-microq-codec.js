// Waldorf Micro Q (rack, keyboard): SysEx messages, taken from its own OS 2.23. docs/devices/waldorf-microq.md.
//
// F0 3E 10 <device ID, 7F = all> <message> <location, data> <checksum> F7. The checksum is the data added, 7 bits, without the
// location; the OS looks at it in dumps only, and always takes 7F. Requests and changes have none.

export const SOUND = 383;
export const MULTI = 384; // 32 bytes, then 22 for each instrument
export const DRUM = 384; // 32 drums of 9 bytes, two effects, arpeggiator, name
export const GLOBAL = 200; // the unit uses the first 75
export const INSTRUMENTS = 16;
export const DRUMS = 32;
export const DRUM_FX = 288;
export const DRUM_ARP = 320;
export const instAt = (i) => 32 + 22 * i;
export const drumAt = (i) => 9 * i;

const HDR = [0xf0, 0x3e, 0x10];
export const sum7 = (b) => { let s = 0; for (const x of b) s += x; return s & 0x7f; };
export const ID = {
  soundReq: 0x00, multiReq: 0x01, drumReq: 0x02, globalReq: 0x04, modeReq: 0x07, sound: 0x10, multi: 0x11, drum: 0x12, global: 0x14, mode: 0x17,
  soundParam: 0x20, multiParam: 0x21, drumParam: 0x22, globalParam: 0x24,
};
const located = (id) => (id >= 0x10 && id < 0x13 ? 2 : 0); // bytes of location before a dump's data
export const frame = (dev, id, data) => [...HDR, dev, id, ...data, sum7(data.slice(located(id))), 0xf7];
const plain = (dev, id, data = []) => [...HDR, dev, id, ...data, 0xf7];

const LEN = { 0x10: 2 + SOUND, 0x11: 2 + MULTI, 0x12: 2 + DRUM, 0x14: GLOBAL }; // data between the message number and the checksum
const BARE = { 0x00: 2, 0x01: 2, 0x02: 2, 0x04: 0, 0x07: 0, 0x17: 1, 0x20: 4, 0x21: 3, 0x22: 4, 0x24: 3 }; // without a checksum
export const isMicroQ = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x10 && raw.length >= 6 && raw[raw.length - 1] === 0xf7;

/** A whole message with a good checksum: {id, dev, data}, else null. A request may carry a checksum too; the unit's mode answer does. */
export function parse(raw) {
  if (!isMicroQ(raw)) return null;
  const id = raw[4];
  const n = raw.length - 6;
  if (id in BARE) return n === BARE[id] || ((id < 8 || id === ID.mode) && n === BARE[id] + 1) ? { id, dev: raw[3], data: raw.slice(5, 5 + BARE[id]) } : null;
  if (n - 1 !== LEN[id]) return null;
  const data = raw.slice(5, -2);
  const sum = raw[raw.length - 2];
  return [0x7f, sum7(data.slice(located(id))), sum7(data), sum7([...data, id])].includes(sum) ? { id, dev: raw[3], data } : null;
}

// ------------------------------------------------------------------ places
export const EDIT = [0x20, 0]; // the edit buffer: of the instrument chosen on the unit, the multi, the drum map
export const partBuffer = (i) => [0x30, i]; // the sound of an instrument of the multi
export const BANKS = 'ABCX'; // X: the memory card
const two = (n) => String(n).padStart(2, '0');
const three = (n) => String(n).padStart(3, '0');
/** Places as the display shows them. */
export const soundSlot = (b, n) => `${BANKS[b]}${three(n + 1)}`;
export const multiSlot = (b, n) => (b ? `X${two(n + 1)}` : three(n + 1));
export const drumSlot = (b, n) => `${b ? 'E' : 'D'}${two(n + 1)}`;

const change = (dev, id, p, v, before = []) => plain(dev, id, [...before, p >> 7, p & 127, v]);
export const M = {
  soundReq: (dev, at) => plain(dev, ID.soundReq, at),
  multiReq: (dev, at) => plain(dev, ID.multiReq, at),
  drumReq: (dev, at) => plain(dev, ID.drumReq, at),
  globalReq: (dev) => plain(dev, ID.globalReq),
  modeReq: (dev) => plain(dev, ID.modeReq),
  sound: (dev, at, d) => frame(dev, ID.sound, [...at, ...cleanSound(d)]),
  multi: (dev, at, d) => frame(dev, ID.multi, [...at, ...cleanMulti(d)]),
  drum: (dev, at, d) => frame(dev, ID.drum, [...at, ...cleanDrum(d)]),
  global: (dev, d) => frame(dev, ID.global, [...cleanGlobal(d)]),
  /** Bit 0: Multi mode, which also loads the stored multi; the other bits: the instrument the panel edits. */
  mode: (dev, v) => plain(dev, ID.mode, [v]),
  soundParam: (dev, i, p, v) => change(dev, ID.soundParam, p, v, [i]),
  multiParam: (dev, p, v) => change(dev, ID.multiParam, p, v),
  /** The OS takes a drum map's value from the fourth byte; the third is not looked at. */
  drumParam: (dev, p, v) => plain(dev, ID.drumParam, [p >> 7, p & 127, v, v]),
  globalParam: (dev, p, v) => change(dev, ID.globalParam, p, v),
};
export const paramAt = (d) => (d[0] << 7) | d[1];

// ------------------------------------------------------------------ values a byte can hold, from the OS's parameter tables
// smallest-largest ("*n": the same for n bytes)
const SOUND_CHECK = '1-1 16-112 52-76 0-127 40-88 0-127 0-11 0-127 0-6 0-127 0-13 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 0-11 0-127 0-6 0-127 0-13 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 0-11 0-127 '
  + '0-4 0-127 0-13 0-127*6 0-1 0-13 0-127*2 0-1 0-5 0-1 0-3 0-127*16 0-5*2 0-3*2 0-10 0-127*11 0-13 0-127 0-11 0-127*2 0-13 0-127*2 0-10 0-127*11 0-13 0-127 0-11 0-127*2 0-13 0-127*2 0-1 1-3 0-127*4 0-13 '
  + '0-127*4 0-6 0-127*15 0-10 0-127*15 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*7 0-4 0-127*11 0-4 0-127*11 0-4 0-127*11 0-4 0-127*12 0-39*2 0-7 0-127 0-39*2 0-7 0-127 '
  + '0-39*2 0-7 0-127 0-39*2 0-7 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-13 0-30 0-127 0-39 0-57 0-127 0-39 0-57 0-127 0-39 '
  + '0-57 0-127 0-39 0-57 0-127 0-39 0-57 0-127 0-39 0-57 0-127 0-39 0-57 0-127 0-39 0-57 0-127*3 0-3 0-16 0-15 0-127*2 0-9 0-3 0-5 0-2 0-127 0-1*2 0-15 0-127*39 32-127*20 ';
const MULTI_CHECK = '0-127 0-121*4 0-127*11 32-127*16 0-5 0-99 0-17 0-127 16-112 0-127 0-7 0-3 0-127 0-2 0-127*2 1-127*2 0-127*8 ';
const GLOBAL_CHECK = '49-49 0-127*4 54-74 52-76 0-3 0-2 0-127*4 0-3 0-127 0-1 0-127*3 0-3 0-127*4 0-16 0-126 0-1 1-127 0-127*2 0-8 0-9 0-4 0-3 0-127 0-4 0-10 0-127*15 0-15 0-120*4 0-2 0-7 0-127*14 0-7 0-2 ';

// ------------------------------------------------------------------ starting data: "Init Sound V1.3", "Free Multi", "Init Drummap 1.0", the settings
const INIT_SOUND = '0140404042600000017f0140010000000040403b42600000007f035c010000000040404042600000007f054000000000000002540001000000000000007f000000000000004040000000000000017f400000404040404040400140000040014000007f40'
  + '0000404040404040400340000040034000000300006e720540000000000014407f007f7f7f7f7f7f7f7f7f7f07007f7f006964647f0100000f407f7f003200000000004000004000002800000000004000004000001e0000000000400000400100400000'
  + '40007f40400000000040000040007f40400000000040000040007f40400000000040000040007f40400000000100000040000000400000004000000040000040000040000040000040000040000040000040000040000040000040000040000040000040'
  + '000040000040000040400000000f090b000000000000000f000037040404040404040404040407040404044447444744474447444744474447444744000000496e697420536f756e642056312e3320496e6974';
const INIT_MULTI = '7f02040b0c370000000000000000000046726565204d756c74692056312e3020000002644040000140000000017f007f000000000000000103644040000140000000017f007f000000000000000204644040000140000000017f007f0000000000000003'
  + '05644040000140000000017f007f000000000000000406644040000140000000017f007f000000000000000507644040000140000000017f007f000000000000000608644040000140000000017f007f000000000000000709644040000140000000017f'
  + '007f00000000000000080a644040000140000000017f007f00000000000000090b644040000140000000017f007f000000000000000a0c644040000140000000017f007f000000000000000b0d644040000140000000017f007f000000000000000c0e64'
  + '4040000140000000017f007f000000000000000d0f644040000140000000017f007f000000000000000e10644040000140000000017f007f000000000000000f11644040000140000000017f007f000000000000';
const INIT_DRUM = '0263004024407f00000262004025407f00000261004026407f00000260004027407f0000025f004028407f0000025e004029407f0000025d00402a407f0000025c00402b407f0000025b00402c407f0000025a00402d407f0000025900402e407f000002'
  + '5800402f407f00000257004030407f00000256004031407f00000255004032407f00000254004033407f00000253004034407f00000252004035407f00000251004036407f00000250004037407f0000024f004038407f0000024e004039407f0000024d'
  + '00403a407f0000024c00403b407f0000024b00403c407f0000024a00403d407f0000024900403e407f0000024800403f407f00000247004040407f00000246004041407f00000245004042407f00000244004043407f0000000014407f007f7f7f7f7f7f'
  + '7f7f7f7f07007f7f006964647f0100000f407f7f00000f090b000000000000000f0000370404040404040404040404070404040444474447444744474447444744474447496e6974204472756d6d617020312e30';
const INIT_GLOBAL = '311000000040400000000000000000000000000000000200000001201021000000006401004141414141414141414141414141410602040b0c00000000000000000000000000404000000000000000000000000000000000000000000000000000000000'
  + '00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const [S0, M0, D0, G0] = [INIT_SOUND, INIT_MULTI, INIT_DRUM, INIT_GLOBAL].map(hex);
const table = (text) => text.trim().split(/\s+/).flatMap((t) => {
  const [, a, b, n] = /^(\d+)-(\d+)(?:\*(\d+))?$/.exec(t).map(Number);
  return Array.from({ length: n || 1 }, () => [a, b]);
});
const [SC, MC, GC] = [SOUND_CHECK, MULTI_CHECK, GLOBAL_CHECK].map(table);
export const soundCheck = (i) => SC[i];
export const multiCheck = (i) => MC[i < 32 ? i : 32 + ((i - 32) % 22)];
export const globalCheck = (i) => GC[i] ?? [0, 127];
/** A drum map: 32 drums of 9 bytes, then the effects, the arpeggiator and the name, each as in a sound. */
export const drumCheck = (i) => {
  if (i < 288) return [[0, 3], [0, 99], [0, 2], [0, 127], [0, 127], [4, 124], [0, 127], [0, 127], [0, 127]][i % 9];
  return i < DRUM_ARP ? SC[i - DRUM_FX + 128] : SC[i - DRUM_ARP + 311];
};
/** The envelope mode bytes: the mode in the low bits, the trigger in bit 5. */
export const ENV_MODES = [196, 208, 220, 232];
const inside = (v, [a, b]) => v >= a && v <= b;
const clean = (size, check, init) => (d) => Uint8Array.from({ length: size }, (_, i) => { const v = (d[i] ?? 0) & 127; return inside(v, check(i)) ? v : init[i]; });
const plainSound = clean(SOUND, soundCheck, S0);
export const cleanSound = (d) => { const out = plainSound(d); for (const i of ENV_MODES) out[i] = inside(d[i] & 31, SC[i]) ? d[i] & 0x3f : S0[i]; return out; };
export const cleanMulti = clean(MULTI, multiCheck, M0);
export const cleanDrum = clean(DRUM, drumCheck, D0);
export const cleanGlobal = clean(GLOBAL, globalCheck, G0);
export const initSound = () => Uint8Array.from(S0);
export const initMulti = () => Uint8Array.from(M0);
export const initDrum = () => Uint8Array.from(D0);
export const initGlobal = () => Uint8Array.from(G0);

/** The identity reply's {version}, or null. */
export function identity(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e) return null;
  const k = raw.findIndex((x, i) => i > 1 && i < 4 && x === 6 && raw[i + 1] === 2);
  if (k < 0 || raw[k + 2] !== 0x3e || raw[k + 3] !== 0x10) return null;
  return { version: String.fromCharCode(...raw.slice(k + 7, k + 11)) };
}
