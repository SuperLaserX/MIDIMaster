// Studiologic Sledge (Sledge 1, Sledge 2.0, Black Edition), OS 2.5: its SysEx messages and data, taken from its own OS
// (tools/waldorf/sledge-unit.mjs runs it). Its engine is Waldorf's: the data of a sound are those of a Blofeld, with fewer values
// in use. docs/devices/studiologic-sledge.md.
//
// F0 3E 15 <device ID, 7F = all> <message> <location, data> <checksum> F7. The checksum is the data added, 7 bits; 7F is always taken.
//   00 / 10  a sound (383 bytes), at bank 0-7, number; bank 7F: the edit buffer, 0 = the sound, 1 = the second sound of a split or layer
//   04 / 14  the settings (73 bytes)       50 60  one setting       20  one value of a sound
// Never sent: 01 (stops the unit's MIDI), 6F and 70-7F (the OS updater), the other messages of the front panel (40, 50-52, 7A, 7C).

import { sum7, hex, ranges, cleaner } from './waldorf-q-protocol.js';

export const ID = { soundReq: 0x00, globalReq: 0x04, sound: 0x10, global: 0x14, param: 0x20, panel: 0x50 };
export const [SOUND, GLOBAL] = [383, 73];
export const [BANKS, COUNT, SOUNDS] = [8, 128, 1000];
export const EDIT = 0x7f;
const SETTING = 0x60;
/** Where things are in a sound and in the settings. */
export const AT = { octaves: [1, 17, 33], dual: 101, second: 106, arp: 311, name: 363, category: 379, sound: 2, channel: 36, id: 37 };
/** The sounds in a bank: the last one has 104. */
export const countOf = (b) => Math.min(COUNT, SOUNDS - COUNT * b);

// ------------------------------------------------------------------ values a byte can hold: smallest-largest ("*n": the same for n bytes)
const SOUND_CHECK = '0-127 16-112 52-76 0-127 40-88 96-96 0-0*2 0-6 0-127 0-0 64-64 0-31 0-127 0-66 0-127*2 16-112 52-76 0-127 40-88 96-96 1-1 0-127 0-4 0-127 0-0 64-64 0-31 0-127*4 16-112 52-76 0-127 40-88 96-96 2-2 0-127 0-4 '
  + '0-127 0-0 64-64 0-127*5 0-1 0-0 64-64 0-0 0-1 0-5 0-1 0-3 0-127*5 0-1 0-127 0-1 0-127 0-1 0-127 0-1 0-127*2 0-0 0-127*5 0-11 0-127*4 0-12 0-127*6 0-0 64-64 0-0*2 64-64 0-0 64-64 0-127 0-0 0-127*4 0-0 0-127*6 '
  + '0-30 0-127 0-0 64-64*2 0-0 64-64 0-127 0-0 1-3 0-127*4 0-0 64-64 0-127*3 0-3 0-127*15 0-3 0-127*15 0-5 0-127*2 0-0*4 64-64 0-9 0-127 64-64 0-127 0-5 0-127*2 0-0*4 64-64 0-9 0-127*3 0-5 0-127*2 0-0*4 64-64 0-9 '
  + '0-127 64-64 0-127*50 16-16 13-13 6-6 0-127 25-25 5-5 2-2 0-127 0-30*2 0-7 0-127 0-30*2 0-7 0-127 1-1 0-32 0-127 1-1 0-32 0-127 1-1 0-32 0-127 3-3 0-57 0-127 3-3 0-57 0-127 3-3 0-57 0-127 26-26 0-57 0-127 '
  + '26-26 0-57 0-127 26-26 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-0 0-57 0-127 0-30 0-127 0-3 0-0 0-15 0-42 0-43 0-9 0-3*2 0-0 12-12 0-1 0-0 15-15 '
  + '0-127*39 32-127*16 0-12 0-127*3';
// the OS keeps any setting; these are the values its panel can choose
const GLOBAL_CHECK = '0-127*16 0-1 0-2*2 0-127*17 0-16 0-126 0-127*2 54-74 52-76 0-127*2 0-1*2 0-127*2 0-2 0-12 0-127*4 0-2 0-127*2 0-1 0-127*14 0-0';

// ------------------------------------------------------------------ starting data: the sound and settings of a unit without any
const INIT_SOUND = '024040404260000001400040000000000040404042600100014000400000000000344040426002000140004000000000000000400000000000140000007f017f017f0100000000000000000000017f400000000000004040400040000040004000007f40'
  + '0000000000004040400040004040004000000300007f7200400000000000144040007f7f7f7f7f7f7f7f7f7f001035406400406400646e000f407f7f003240000000004000404000002840000000004000404000001e40000000004000404001004000007f'
  + '3200007f000000004000007f347f007f00000000400000404040404040000000400000404040404040000001100d06401905024000000040000000400101400100400100400300400300400300401a00401a00401a00400000400000400000400000400000'
  + '40000040000040106400000f0805000000000c00000f000037040404040404040404040404040404044444444444444444444444444444444444000000496e697420202020202020202020202000000000';
const INIT_GLOBAL = '02000000000000000000000000000000000000000000000000000000000000000000000100000d2d404000000000000002000302040b0c7f00010000000000007f0000000000000000';
const [S0, G0] = [INIT_SOUND, INIT_GLOBAL].map(hex);
const [SC, GC] = [SOUND_CHECK, GLOBAL_CHECK].map(ranges);
export const soundCheck = (i) => SC[i];
export const globalCheck = (i) => GC[i];
export const cleanSound = cleaner(SOUND, soundCheck, S0);
export const cleanGlobal = cleaner(GLOBAL, globalCheck, G0);
export const initSound = () => Uint8Array.from(S0);
export const initGlobal = () => Uint8Array.from(G0);

// ------------------------------------------------------------------ messages
const HDR = [0xf0, 0x3e, 0x15];
const BARE = { [ID.soundReq]: 2, [ID.globalReq]: 0, [ID.param]: 4, [ID.panel]: 3 }; // without a checksum
const DUMP = { [ID.sound]: [2, SOUND], [ID.global]: [0, GLOBAL] }; // bytes of location, data
const plain = (dev, id, data) => [...HDR, dev, id, ...data, 0xf7];
export const frame = (dev, id, at, data) => plain(dev, id, [...at, ...data, sum7(data)]);
export const M = {
  soundReq: (dev, at) => plain(dev, ID.soundReq, at),
  globalReq: (dev) => plain(dev, ID.globalReq, []),
  sound: (dev, at, d) => frame(dev, ID.sound, at, cleanSound(d)),
  global: (dev, d) => frame(dev, ID.global, [], cleanGlobal(d)),
  param: (dev, part, p, v) => plain(dev, ID.param, [part, p >> 7, p & 127, v]),
  setting: (dev, p, v) => plain(dev, ID.panel, [SETTING, p, v]),
};
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x3e && raw[2] === 0x15 && raw.length >= 6 && raw[raw.length - 1] === 0xf7;
/** A whole message with a good checksum: {id, dev, at: its location, data}, else null. */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const [dev, id] = [raw[3], raw[4]];
  const n = raw.length - 6;
  if (id in BARE) return n === BARE[id] && (id !== ID.panel || raw[5] === SETTING) ? { id, dev, at: raw.slice(5, -1), data: raw.slice(5, -1) } : null;
  if (!(id in DUMP)) return null;
  const [k, size] = DUMP[id];
  if (n - 1 !== k + size) return null;
  const data = raw.slice(5 + k, -2);
  return [0x7f, sum7(data)].includes(raw[raw.length - 2]) ? { id, dev, at: raw.slice(5, 5 + k), data } : null;
}
export const isUpdate = (raw) => isOwn(raw) && raw[4] >= 0x6f;
/** Why a message must not go to a unit, or null: only the messages above were checked with its OS. */
export const unsafe = (raw) => (!isOwn(raw) || parse(raw) ? null : isUpdate(raw) ? 'an OS update message for the Sledge' : 'a Sledge message that is damaged or that this editor does not know');
/** The identity reply's {version}, or null. */
export function identity(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x7e || raw[3] !== 6 || raw[4] !== 2 || raw[5] !== 0x3e || raw[6] !== 0x15) return null;
  return { version: String.fromCharCode(...raw.slice(10, 14)) };
}

// ------------------------------------------------------------------ places: the display counts the sounds from 1 to 1000
export const soundSlot = (b, n) => String(COUNT * b + n + 1).padStart(3, '0');
