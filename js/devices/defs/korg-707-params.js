// The Korg 707 (1987): the DS-8's voice without its multi effect, in its own order. From its own system program (870904);
// docs/devices/korg-707.md. The messages are the DS-8's (korg-ds8-params.js) with model byte 1A. What differs:
//   the numbers of message 41 and the places in the 84 bytes are those of the 707's pages (ROWS below turns the DS-8's into them);
//   an Octave for each program, two more modulation settings, bend ranges with a half semitone;
//   a combination has a volume for each group and no effect: 51 bytes;
//   "all programs" (1C, 4C) holds the ten combinations too.
import { readParam, writeParam, paramRange } from '../../core/model/memmap.js';
import * as DS8 from './korg-ds8-params.js';

const { texts, at } = DS8;
export { PROGRAMS, COMBIS, KEYBOARD, GROUPS, progName, nameOf, withName, sameSound, PROGRAM_MODE, VOICE_MODE, COMBI_MODE } from './korg-ds8-params.js';
export const SIZE = 84, PACKED = 66, NAME = DS8.NAME, FAMILY = 'korg-707', BANK_COMBIS = true;
const { fx: _fx, ...groups } = DS8.G;
export const G = { ...groups, joy: 'Wheel', octave: 'Octave' };
/** Semitones for each value of Bend Pitch. */
export const BENDS = [0, 0.5, ...Array.from({ length: 12 }, (_, i) => i + 1)];

/** Keyboard Track stands before the envelope's times here, after them on the DS-8. */
const moved = (p) => {
  const m = /^[ta][12](Track|[ADSR])$/.exec(p.key), by = m && (m[1] === 'Track' ? -4 : 1);
  if (m) return { offset: p.offset + by, no: p.no + by };
  if (p.offset >= 0x42 && p.offset <= 0x46) return { offset: p.offset + 1 };
  if (p.offset >= 0x50) return { offset: p.offset - 3 };
  return {};
};
const own = (no, key, group, label, offset, bits, more) => ({ key, group, label, offset, size: 1, bits, no, ...more }), THREE = { min: 0, max: 3 };
export const PARAMS = [
  ...DS8.PARAMS.filter((p) => p.group !== DS8.G.fx && p.group !== DS8.G.joy).map((p) => ({ ...p, ...moved(p) })),
  own(80, 'bendPitch', G.joy, 'Bend Pitch', 0x48, 4, { options: texts(...BENDS.map(String)), control: 'list', help: 'Semitones.' }), own(81, 'bendTimbre', G.joy, 'Bend Timbre', 0x49, 2, THREE),
  own(82, 'modPitch', G.joy, 'Modulation Pitch Intensity', 0x4a, 2, THREE), own(83, 'modTimbre', G.joy, 'Modulation Timbre Intensity', 0x4b, 2, THREE), own(84, 'modSpeed', G.joy, 'Modulation Speed', 0x4c, 2, THREE),
  own(120, 'octave', G.octave, 'Octave', 0x42, 2, { options: texts('Low', 'Middle', 'High'), help: 'The whole program an octave down or up.' }),
].sort((a, b) => a.no - b.no);
export const BY_KEY = new Map(PARAMS.map((p) => [p.key, p]));
export const topOf = (p) => paramRange(p).max + (p.bias || 0);

/** Only values the unit can have: it does not check them and can crash on others. */
export function tidy(bytes) {
  const d = new Uint8Array(SIZE);
  for (const p of PARAMS) d[p.offset] = Math.min(bytes[p.offset] ?? 0, topOf(p));
  for (let i = 0; i < 10; i++) { const c = bytes[NAME + i] ?? 0; d[NAME + i] = c > 0x5f ? 0 : c; }
  return d;
}
/** The settings both models have, by name, from one to the other. */
const shared = (from, a, to, b) => { for (const p of b.PARAMS) { const q = a.BY_KEY.get(p.key); if (q && p.key !== 'bendPitch') writeParam(to, p, readParam(from, q)); } to.set(from.slice(NAME, NAME + 10), NAME); return to; };
const HERE = { PARAMS, BY_KEY };
export function initProgram() {
  const d = shared(DS8.initProgram(), DS8, new Uint8Array(SIZE), HERE);
  for (const [k, v] of Object.entries({ bendPitch: 3, modPitch: 2, modTimbre: 0, octave: 1 })) writeParam(d, BY_KEY.get(k), v);
  return d;
}
/** A DS-8 program as the 707 takes it over from a DS-8 card, and the way back. */
export function fromDs8(bytes) { const s = DS8.tidy(bytes), v = readParam(s, DS8.BY_KEY.get('bendPitch')), d = shared(s, DS8, initProgram(), HERE); d[BY_KEY.get('bendPitch').offset] = v && v + 1; return d; }
export function toDs8(bytes) { const s = tidy(bytes), d = shared(s, HERE, DS8.initProgram(), DS8); writeParam(d, DS8.BY_KEY.get('bendPitch'), Math.ceil(BENDS[readParam(s, BY_KEY.get('bendPitch'))])); return DS8.tidy(d); }

// ------------------------------------------------------------------ the memory's own format
// the DS-8's bits, from the places here; the last six bytes, the DS-8's effect, are always the same
const placeOf = new Map(DS8.PARAMS.filter((p) => BY_KEY.has(p.key) && p.group !== G.joy && p.key !== 'bendPitch').map((p) => [p.offset, BY_KEY.get(p.key).offset])), TAIL = [0, 1, 0, 1, 0xaa, 0xaa];
const PACK = [
  ...DS8.PACK.filter(([a]) => placeOf.has(a) || (a >= NAME && a < NAME + 10)).map(([a, ...rest]) => [placeOf.get(a) ?? a, ...rest]),
  at(0x48, 40, 4), at(0x49, 41, 2), at(0x4a, 41, 2, 2), at(0x4b, 41, 2, 4), at(0x4c, 42, 2), at(0x42, 59, 2),
];
const memory = DS8.packer(PACK, SIZE, PACKED);
export const packProgram = (d) => { const m = memory.pack(d); m.set(TAIL, PACKED - TAIL.length); return m; }, unpackProgram = memory.unpack;

const upTo8 = (f) => Array.from({ length: 8 }, (_, i) => f(i));
export const {
  AT, KBD, COMBI_SIZE, COMBI_PACKED, COMBI_PARAMS, COMBI_KEY, setKeyboard, tidyCombi, packCombi, unpackCombi, sameCombi, initCombi,
} = DS8.combination({
  size: 51, packed: 38, splitMax: 72, pan: (k, i) => (k === 0 ? (i ? 0 : 2) : k === 3 ? 2 : i === 1 ? 1 : 0), stick: 'wheel',
  AT: { pan: 4, volume: 12, voices: 20, channel: 28, interval: 36, program: 42, keyboard: 50 },
  pack: [
    ...[0, 1, 2, 3].map((i) => at(i, i, 8)), ...upTo8((i) => at(4 + i, 4 + (i >> 2), 2, 2 * (i & 3))), ...upTo8((i) => at(12 + i, 6 + i, 6)), ...upTo8((i) => at(20 + i, 14 + (i >> 1), 4, 4 * (i & 1))),
    ...upTo8((i) => at(28 + i, 18 + (i >> 1), 4, 4 * (i & 1))), at(36, 23, 4), at(37, 24, 6), at(38, 25, 7), at(39, 26, 7), at(40, 27, 2), at(41, 28, 2), ...upTo8((i) => at(42 + i, 29 + i, 8)), at(50, 37, 2),
  ],
});

export const messages = (MODEL) => DS8.messages(MODEL, { tidy, packProgram, unpackProgram, tidyCombi, packCombi, unpackCombi, COMBI_SIZE, COMBI_PACKED, bankCombis: true });
/** The setting message 41 means by its number, and back. */
export const paramNo = (no) => PARAMS.find((p) => p.no === Math.min(no, 120)) ?? null, numberOf = (p) => p.no;
