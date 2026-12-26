// Roland KR-370 digital piano: its GS sound source of 28 voices (roland-sc-common.js over roland-gs.js, tones and drum kits of its own).
// It takes the GS settings one by one and never sends them; it takes a data request for a write, so nothing here ever asks. Read from its
// ROM and checked by running its own OS (tools/roland/ra/kr370.mjs, tests/roland-kr370-emu.test.js). Notes: docs/devices/roland-kr370.md.
import { dt1 } from '../../core/midi/roland.js';
import { GS_MODEL, drumByte } from './roland-gs.js';
import { pools, UNIT } from './roland-kr370-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { oneWay, pianoLimits } from './roland-gs-oneway.js';

const NAME = 'KR-370', dev = (ctx) => ctx?.deviceId ?? 0x10;
export const SC = soundCanvas({
  id: 'roland-kr370', name: NAME, data: UNIT, pools, generation: 2, options: { voices: 28, kitRound: 0x30, bendMin: 0x40, trimReserve: true, voiceLimit: false }, ident: /^$/,
  unitSetup: [
    { name: 'Computer switch', value: 'MIDI', where: 'On the back. Move it only while the unit is off.', need: 'everything this editor sends.', required: true },
    { name: 'Composer', value: 'Stopped', where: 'Stop playback and recording.', need: 'everything this editor sends.', required: true, more: 'The unit takes no SysEx while the Composer runs.' },
  ],
  coverage: 'Edits the 16 GS parts, both drum maps, effects and master settings of the sound source. Not covered: styles, Composer, panel settings. The unit cannot send its settings: keep yours as files or in the Head Library. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;
pianoLimits(GS);

// ------------------------------------------------------------------ whole sends: the settings in runs, as it does not take the 48 and 49 bulks
const PARTS_IN_ORDER = Array.from({ length: 16 }, (_, b) => b);
const set = (addr, data, ctx) => dt1(GS_MODEL, dev(ctx), addr, data);
/** Addresses of a part that go in one message: [middle nibble, first, last]. */
const RUNS = [[0x10, 0x02, 0x02], [0x10, 0x03, 0x12], [0x10, 0x13, 0x14], [0x10, 0x15, 0x15], [0x10, 0x00, 0x00], [0x10, 0x16, 0x16], [0x10, 0x17, 0x17], [0x10, 0x19, 0x23], [0x10, 0x30, 0x37], [0x10, 0x40, 0x40],
  ...[0, 1, 2, 3, 4, 5].map((i) => [0x20, i * 16, i * 16 + 10])];
const wires = new Map(GS.PARTS.filter((p) => p.wire && !p.hidden).map((p) => [`${p.block}/${p.mid}/${p.a}`, p.wire]));
const partsMessages = (d, ctx) => PARTS_IN_ORDER.flatMap((b) => RUNS.map(([mid, from, to]) => {
  const data = []; for (let a = from; a <= to; a++) data.push(...wires.get(`${b}/${mid}/${a}`).get(d));
  return set([0x40, mid | b, from], data, ctx);
}));
const HALF = 64;
const drumsMessages = (d, ctx, maps = [0, 1]) => maps.flatMap((m) => [1, 2, 3, 4, 5, 6, 7, 8].flatMap((a) => [0, HALF].map((from) => {
  const k = a - 1, at = drumByte(m, k, from), bytes = d.subarray(at, at + HALF);
  return set([0x41, (m << 4) | a, from], Array.from(bytes, (x) => (a === 7 ? x & 1 : a === 8 ? (x >> 4) & 1 : x)), ctx);
})));

const ONE = oneWay(SC, { name: NAME, build: { gsParts: partsMessages, gsDrums: drumsMessages }, unnamed: ['gsDrums'], asWrite: true, bulks: false, keepsMap2: true });
export default ONE.def;
export const _test = { partsMessages, drumsMessages, everything: ONE.everything, follow: ONE.follow, resetMessages: ONE.resetMessages };
