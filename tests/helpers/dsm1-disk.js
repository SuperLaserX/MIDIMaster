// Disks of a DSM-1 with multisounds of our own, for the tests: as its own program lays them out.
import * as D from '../../js/devices/defs/korg-dsm1-disk.js';
import * as P from '../../js/devices/defs/korg-dsm1-params.js';

const w3 = (d, at, v) => { d[at] = v; d[at + 1] = v >> 8; d[at + 2] = v >> 16; };
/** Words that differ everywhere. */
export const values = (n, seed) => Uint16Array.from({ length: n }, (_, i) => (Math.imul(i + seed * 7919, 2654435761) >>> 12) & 0xfff);
/** sounds: [[words, loop start, rate's number]]; a loop start on the last word: no loop. */
export function settings(name, sounds) {
  const d = P.withMsName(P.initMultisound(), name), one = d.slice(P.SOUND_AT, P.SOUND_AT + P.SOUND_SIZE); let from = 0; d[11] = 0x40 | sounds.length;
  sounds.forEach(([n, loop, rate], i) => { const o = P.SOUND_AT + i * P.SOUND_SIZE; d.set(one, o); d[o] = 40 + 4 * i; d[o + 1] = 38 + 4 * i; w3(d, o + 5, n); w3(d, o + 8, from); w3(d, o + 11, from + loop); w3(d, o + 14, n - loop); d[o + 17] = rate; from += n; });
  w3(d, 8, from); d[12] = P.highestShift(d); return d;
}
const SETS = [['ALPHA', [[1000, 200, 0], [1500, 100, 1], [700, 699, 3]]], ['BETA', [[300, 10, 0], [5000, 4000, 0]]], ['GAMMA', [[900, 10, 2]]]], words = (d) => d[8] | (d[9] << 8) | (d[10] << 16);
export function work(edit = () => {}) { const b = D.emptyDisk(); for (const [name, s] of SETS.slice(0, 2)) { const d = settings(name, s); if (name === 'ALPHA') edit(d); D.addSet(b, name, d, values(words(d), name.charCodeAt(0))); } return b; }
/** ALPHA and BETA in bank 1, GAMMA in bank 3. */
export function perform() {
  const b = new Uint8Array(D.DISK); b.set([0x42, 0x15, 1], 0x37f); b.set([2, 3, 3], 0x400); let start = 0;
  for (const [i, bank, slot] of [[0, 0, 0], [1, 0, 1], [2, 2, 0]]) {
    const [name, s] = SETS[i], d = settings(name, s), l = 9 * 1024 + 1 + 113 * bank, e = l + 1 + 14 * slot, at = bank ? 0 : start; b[l]++; b[9 * 1024]++; b.set(d.subarray(0, 8), e); w3(b, e + 8, words(d)); w3(b, e + 11, at); if (!bank) start += words(d);
    const x = D.openDisk(b); D.putSet(x, x.sets.find((y) => y.name === name), d, values(words(d), name.charCodeAt(0)));
  }
  return b;
}
