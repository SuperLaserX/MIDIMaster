// Waldorf Blofeld (desktop, keyboard), OS 1.25: its SysEx messages and data, taken from its own OS (tools/waldorf/blofeld-unit.mjs runs it).
// docs/devices/waldorf-blofeld.md.
//
// F0 3E 13 <device ID, 7F = all> <message> <location, data> <checksum> F7. The checksum is the data added, 7 bits; 7F is always taken.
//   00 / 10  a sound (383 bytes), at bank 0-7, number; bank 7F: the edit buffer of part "number"
//   01 / 11  a multi (416 bytes), at 0, number; bank 7F: the edit buffer, taken in Multi Mode only
//   04 / 14  the settings (73 bytes)       12  a wave of a user wavetable, to the unit only       20  one value of a sound
// 6F and 70-7F belong to the OS updater: never sent.

import { sum7, hex, ranges, cleaner } from './waldorf-q-protocol.js';

export const ID = { soundReq: 0x00, multiReq: 0x01, globalReq: 0x04, sound: 0x10, multi: 0x11, wave: 0x12, global: 0x14, param: 0x20 };
export const [SOUND, MULTI, GLOBAL] = [383, 416, 73];
export const [BANKS, COUNT, PARTS] = [8, 128, 16];
export const EDIT = 0x7f;
const HEAD = 32; // a multi: 32 bytes, then 24 for each part
export const partAt = (i) => HEAD + 24 * i;
/** Where things are: in a sound the arpeggiator, name and category; in the settings the mode, the multi, the channel, the device ID. */
export const AT = { arp: 311, name: 363, category: 379, mode: 1, sounds: 2, multi: 34, channel: 36, id: 37 };

// ------------------------------------------------------------------ values a byte can hold: smallest-largest ("*n": the same for n bytes)
const SOUND_CHECK = '0-127 16-112 52-76 0-127 40-88 0-127 0-11 0-127*3 0-30 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 0-11 0-127*3 0-30 0-127 0-31 0-127*4 16-112 52-76 0-127 40-88 0-127 0-11 0-127 0-4 '
  + '0-127 0-30 0-127*6 0-1 0-30 0-127 0-1*2 0-5 0-1 0-3 0-127*16 0-5*2 0-127*2 0-11 0-127*4 0-12 0-127*6 0-30 0-127 0-11 0-127*2 0-30 0-127*2 0-11 0-127*4 0-12 0-127*6 0-30 0-127 0-11 0-127*2 '
  + '0-30 0-127*2 0-1 1-3 0-127*4 0-30 0-127*4 0-5 0-127*15 0-8 0-127*15 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*7 0-5 0-127*2 0-1*2 0-127*56 0-30*2 0-7 0-127 0-30*2 0-7 0-127 0-30*2 '
  + '0-7 0-127 0-30*2 0-7 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 '
  + '0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-57 0-127 0-30 0-127 0-3 0-16 0-15 0-42 0-43 0-9 0-3 0-5 0-6 0-127 0-1*2 0-15 0-127*39 32-127*16 0-12 '
  + '0-127*3 ';
const HEAD_CHECK = '32-127*16 0-127*3 0-1 0-127 0-121*4 0-127*7';
const PART_CHECK = '0-7 0-127*4 16-112 0-127 0-17 0-127*2 1-127*2 0-127*12';
const GLOBAL_CHECK = '0-127 0-1 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-7 0-127 0-127 0-1 0-16 0-126 1-127 0-127 54-74 52-76 0-127*2 0-3 0-1*2 0-2 0-1 0-127 0-8 0-120*4 0-127 0-13 0-1 0-127 0-11 0-1 0-127*12';

// ------------------------------------------------------------------ starting data: "Init", "Init Multi", the settings
const INIT_SOUND = '0140404042600000017f0140000000000040404042600000017f0340000000000034404042600000017f054000000000000002400000000000140000007f007f007f0000004000000000010000017f400000000000004040400140000040014000017f40'
  + '0000000000004040400040000040034000000300007f7205400000000100144040007f7f7f7f7f7f7f7f7f7f080035406400406400646e000f407f7f003240000000004000004000002840000000004000004000001e4000000000400000400100400000'
  + '7f3200007f000000004000007f347f007f0000000040000040404040404000000040000040404040404000000100000040000000400000004000000040010140000040000040000040000040000040000040000040000040000040000040000040000040'
  + '000040000040000040106400010f0805000000010c00010f000037040404040404040404040404040404044444444444444444444444444444444444000000496e697420202020202020202020202000000000';
const INIT_HEAD = '496e6974204d756c7469202020202020007f37010002040b0c00000000000000';
const INIT_PART = '0000644000404000007f017f073f013f0000000000000000';
const INIT_GLOBAL = '02000000000000000000000000000000000000000000000000000000000000000000000100000d2d404000000000000002000302040b0c7f00010000000000007f0000000000000000';
const S0 = hex(INIT_SOUND);
const M0 = hex(INIT_HEAD + INIT_PART.repeat(PARTS));
const G0 = hex(INIT_GLOBAL);
const [SC, HC, PC, GC] = [SOUND_CHECK, HEAD_CHECK, PART_CHECK, GLOBAL_CHECK].map(ranges);
export const soundCheck = (i) => SC[i];
export const multiCheck = (i) => (i < HEAD ? HC[i] : PC[(i - HEAD) % 24]);
export const globalCheck = (i) => GC[i];
export const cleanSound = cleaner(SOUND, soundCheck, S0);
export const cleanMulti = cleaner(MULTI, multiCheck, M0);
export const cleanGlobal = cleaner(GLOBAL, globalCheck, G0);
export const initSound = () => Uint8Array.from(S0);
export const initMulti = () => Uint8Array.from(M0);
export const initGlobal = () => Uint8Array.from(G0);

// ------------------------------------------------------------------ messages
const HDR = [0xf0, 0x3e, 0x13];
const WAVE = 403; // slot, wave, 0, 128 samples of 3 bytes, 14 characters, 2 zeros
const BARE = { [ID.soundReq]: 2, [ID.multiReq]: 2, [ID.globalReq]: 0, [ID.param]: 4 }; // without a checksum
const DUMP = { [ID.sound]: [2, SOUND], [ID.multi]: [2, MULTI], [ID.wave]: [2, WAVE - 2], [ID.global]: [0, GLOBAL] }; // bytes of location, data
const plain = (dev, id, data) => [...HDR, dev, id, ...data, 0xf7];
export const frame = (dev, id, at, data) => plain(dev, id, [...at, ...data, sum7(data)]);
export const M = {
  soundReq: (dev, at) => plain(dev, ID.soundReq, at),
  /** Stored multis only: OS 1.25 answers a request for the edit buffer (7F), but then spoils the first letter of each multi it gets. */
  multiReq: (dev, n) => plain(dev, ID.multiReq, [0, n]),
  globalReq: (dev) => plain(dev, ID.globalReq, []),
  sound: (dev, at, d) => frame(dev, ID.sound, at, cleanSound(d)),
  multi: (dev, at, d) => frame(dev, ID.multi, at, cleanMulti(d)),
  global: (dev, d) => frame(dev, ID.global, [], cleanGlobal(d)),
  wave: (dev, slot, n, data) => frame(dev, ID.wave, [slot, n], data),
  param: (dev, part, p, v) => plain(dev, ID.param, [part, p >> 7, p & 127, v]),
};
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x13 && raw.length >= 6 && raw[raw.length - 1] === 0xf7;
/** A whole message with a good checksum: {id, dev, at: its location, data}, else null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const [dev, id] = [raw[3], raw[4]];
  const n = raw.length - 6;
  if (id in BARE) return n === BARE[id] ? { id, dev, at: raw.slice(5, -1), data: raw.slice(5, -1) } : null;
  if (!(id in DUMP)) return null;
  const [k, size] = DUMP[id];
  // the maker's document has one byte of settings less
  if (n - 1 !== k + size && !(id === ID.global && n === size)) return null;
  const data = raw.slice(5 + k, -2);
  return [0x7f, sum7(data)].includes(raw[raw.length - 2]) ? { id, dev, at: raw.slice(5, 5 + k), data } : null;
}
export const isUpdate = (raw) => isOwn(raw) && raw[4] >= 0x6f;
/** The identity reply's {version}, or null. */
export function identity(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 6 || raw[4] !== 2 || raw[5] !== 0x3e || raw[6] !== 0x13) return null;
  return { version: String.fromCharCode(...raw.slice(10, 14)) };
}

// ------------------------------------------------------------------ places as the display shows them
const three = (n) => String(n + 1).padStart(3, '0');
export const bankLetter = (b) => 'ABCDEFGH'[b] ?? '?';
export const soundSlot = (b, n) => `${bankLetter(b)}${three(n)}`;
export const multiSlot = (_b, n) => three(n);
