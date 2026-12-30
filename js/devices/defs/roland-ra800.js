// Roland RA-800 Realtime Arranger (1996): its GS sound module is that of the G-800 (roland-g800.js), the same tone and drum set lists; the
// styles by their bank numbers. From its player's guide and reference manual (docs/devices/roland-gs-arrangers.md).
import * as T from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';
import { G800_TONES, PARTS_NOTE, absent, addKit, arabicKit, setupFor, withArabic } from './roland-g800.js';
import { withStyles } from './roland-gs-arrangers.js';
import { RA800_STYLES } from './roland-gs-styles.js';

export const SC = soundCanvas88({
  id: 'roland-ra800', name: 'RA-800', tables: { ...withArabic(T), TONES: [T.TONES[0], G800_TONES] }, data: T.UNITS.sc88, kits: [T.KITS.sc88[0].filter(([pc]) => pc !== 127), addKit(T.KITS.sc88[1], arabicKit(T, 'ARABIC'))],
  unitSetup: [
    { name: 'MIDI IN A/RRC switch', value: 'MIDI A', where: 'On the back', need: 'reaching the parts by the names shown here.', required: true, more: 'All 32 parts are edited over this one input; on MIDI IN B parts A and B change places.' },
    setupFor('RA-800')[1],
  ],
  plain: { absent, eq: [['Low', 'High'], ['Low', 'High']], reset: 'It goes into the GM/GS mode: the arranger stops.' },
  mapText: ['', 'SC-55', 'RA-800'], mapButton: false, noDisplay: true, noAuto: true, partsNote: PARTS_NOTE,
  coverage: 'Edits the sound module: the 32 parts, the four drum maps, reverb, chorus, delay, EQ and master settings, with the names of all tones and drum sets. Chooses styles and their sections. Built from the manuals and the messages of the G-800, not checked on a unit: reading may not work. Performance memories and songs are not included.',
});
SC.def.fromDocs = true;
export default withStyles(SC.def, { name: 'RA-800', styles: RA800_STYLES });
