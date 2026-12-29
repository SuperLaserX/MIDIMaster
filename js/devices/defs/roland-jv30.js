// Roland JV-30 (1992): 16 parts, 24 voices, 128 user tones, 9 user drum sets. From its owner's manual (roland-jv30-common.js, docs/devices/roland-jv30.md).
import * as SC from './roland-sc-data.js';
import { jvGs, AREAS, setupOf } from './roland-jv30-common.js';

// The tone table (p. 52-55): programs 1-32 and 97-128 as the first Sound Canvas, 33-88 with the later variations; the MT-32's sounds are bank 127.
const [first, later] = SC.TONES, unit = SC.UNITS.sc55, std = SC.NOTES[unit.kits[0][2]];
export const TONES = first.map((l, pc) => (pc >= 32 && pc < 88 ? [...later[pc].filter(([b]) => b < 64), ...l.filter(([b]) => b === 127)] : l.filter(([b]) => b < 64 || b === 127)));
/** The drum set table (p. 56-58): as the SC-55's, but JAZZ has the notes of STANDARD. */
const kits = unit.kits.map(([pc, name, n]) => [pc, name, pc === 32 ? std : SC.NOTES[n]]);
export const { def, GS, _test } = jvGs({
  id: 'roland-jv30', name: 'JV-30', tones: TONES, kits, areas: AREAS(20 * 128), options: { voices: 24, cutoffMax: 0x50 }, unitSetup: setupOf('Exclusive Receive Switch'),
  coverage: 'Edits the 16 parts, both drum maps, effects and master settings. A complete dump keeps the performances, user tones and user drum sets too; the editor does not show what is in them. Built from the owner\'s manual, not checked on a unit.',
});
export default def;
