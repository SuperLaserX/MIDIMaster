// Roland JV-35 and JV-50 (1993; the JV-50 adds a song file player): 16 parts, 28 voices, 256 user tones, 9 user drum sets, a slot for the VE-JV1 board.
// From their owner's manual (roland-jv30-common.js, docs/devices/roland-jv30.md).
import * as SC from './roland-sc-data.js';
import { jvGs, AREAS, EXPANSION, kitOf, setupOf } from './roland-jv30-common.js';

/** Variations of the 28-voice Sound Canvas that the tone chart (p. 92, 93) does not have. */
const NOT_HERE = new Set(['98:1', '102:1', '102:2', '104:1', '118:9', '123:3']), three = (n) => String(n).padStart(3, '0');
export const TONES = SC.TONES[1].map((l, pc) => [...l.filter(([b]) => b < 64 && !NOT_HERE.has(`${pc}:${b}`)).map(([b, n]) => [b, pc === 3 && b === 8 ? 'Honky-tonk 2' : n]), [64, `User 1:${three(pc + 1)}`], [65, `User 2:${three(pc + 1)}`]]);
const unit = SC.UNITS.sc50, std = SC.NOTES[unit.kits[0][2]], CHANGES = { 40: [[35, 'Jazz BD 2'], [36, 'Jazz BD 1']], 48: [[57, 'Concert Cym.2']] };
/** The drum set chart (p. 94). It gives JAZZ the notes of STANDARD with two kicks of its own, and has no list for SFX: the 28-voice Sound Canvas's. */
const kits = unit.kits.map(([pc, name, n]) => [pc, name, pc === 32 ? kitOf(std, CHANGES[40]) : kitOf(SC.NOTES[n], CHANGES[pc] ?? [])]);
export const { def, GS, _test } = jvGs({
  id: 'roland-jv35', name: 'JV-35', tones: TONES, kits, areas: [...AREAS(40 * 128), ...EXPANSION], generation: 2, options: { voices: 28 }, unitSetup: setupOf('System Exclusive Receive Switch'),
  coverage: 'For the JV-35 and the JV-50. Edits the 16 parts, both drum maps, effects and master settings. A complete dump keeps the performances, user tones, user drum sets and those of the VE-JV1 board too; the editor does not show what is in them. Not covered: the JV-50\'s song player. Built from the owner\'s manual, not checked on a unit.',
});
export default def;
