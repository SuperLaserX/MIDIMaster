// Roland G-600 arranger workstation (1997): its GS sound module is that of the G-800 (roland-g800.js), compared list by list in its owner's
// manual (docs/devices/roland-gs-arrangers.md). Its styles are printed without their bank numbers.
import * as T from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';
import { G800_TONES, PARTS_NOTE, absent, addKit, arabicKit, setupFor, withArabic } from './roland-g800.js';

const tones = G800_TONES.map((list, pc) => (pc === 21 ? list.filter(([b]) => b !== 17) : pc === 23 ? [...list, [17, 'DetunedAcc2']] : list));
export const SC = soundCanvas88({
  id: 'roland-g600', name: 'G-600', tables: { ...withArabic(T), TONES: [T.TONES[0], tones] }, data: T.UNITS.sc88, kits: [T.KITS.sc88[0], addKit(T.KITS.sc88[1], arabicKit(T, 'ORIENTAL'))],
  unitSetup: setupFor('G-600').filter((x) => x.name !== 'MIDI cable'),
  plain: { absent, eq: [['Low', 'High'], ['Low', 'High']], reset: 'It goes into the GM/GS mode: the arranger stops.' },
  mapText: ['', 'SC-55', 'G-600'], mapButton: false, noDisplay: true, noAuto: true, partsNote: PARTS_NOTE,
  coverage: 'Edits the sound module: the 32 parts, the four drum maps, reverb, chorus, delay, EQ and master settings, with the names of all tones and drum sets. Built from the owner\'s manual and the messages of the G-800, not checked on a unit: reading may not work. Styles, performance memories and songs are not included.',
});
SC.def.fromDocs = true;
export default SC.def;
