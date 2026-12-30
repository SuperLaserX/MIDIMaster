// Roland G-1000 arranger workstation: its GS sound module (roland-sc88-common.js). Tone map 3 is that of the SC-88Pro, tone for tone, map 2
// that of the G-800. The EM-2000 has the same lists and styles (roland-em2000.js). Its own MIDI booklet is not available: the addresses are those of the G-800 (docs/devices/roland-g800.md).
import * as T from './roland-sc88pro-data.js';
import * as T88 from './roland-sc88-data.js';
import { soundCanvas88 } from './roland-sc88-common.js';
import { G800_TONES, PARTS_NOTE, absent, addKit, arabicKit, setupFor, withArabic, withTones } from './roland-g800.js';
import { withStyles } from './roland-gs-arrangers.js';
import { G1000_STYLES } from './roland-gs-styles.js';

/** What map 2 has over the G-800. */
const FOLK = [
  [24, [[16, 'DetunedAcc2'], [17, 'It. Musette']]], [41, [[16, 'Folk Violin'], [17, 'FolkViolnVb']]], [57, [[17, 'FolkTrumpet'], [18, 'FolkTrumpVb']]],
  [66, [[17, 'Folk A.Sax'], [18, 'FolkA.SaxVb']]], [72, [[16, 'Folk Clarin'], [17, 'FolkClarnVb']]],
];
// map 2 of the SC-88Pro has the CM-64 tones (banks 126 and 127) too; the G-1000 has DetunedAcc2 at program 24
const base = G800_TONES.map((l, pc) => [...l.filter(([b]) => b < 126 && !(pc === 21 && b === 17)), ...T.TONES[1][pc].filter(([b]) => b > 125)]);
const own = { ...T88.UNITS.sc88, more: T88.UNITS.sc88.more.replace(/^0002/, '0003'), drumMore: T88.UNITS.sc88.drumMore.replace(/^0002/, '0003') };

export const g1000Module = ({ id, name }) => soundCanvas88({
  id, name, tables: { ...withArabic(T), TONES: [T.TONES[0], withTones(base, FOLK), T.TONES[2]] }, data: own, unitSetup: setupFor(name),
  kits: [T.KITS[0], addKit(T.KITS[1].filter(([pc]) => pc !== 127), arabicKit(T, 'ORIENTAL')), T.KITS[2].filter(([pc]) => pc !== 127)],
  plain: { absent, eq: [['Low', 'High'], ['Low', 'High']], reset: 'It goes into the GM/GS mode: the arranger stops.' },
  mapText: ['', 'SC-55', 'G-800', name], mapButton: false, noDisplay: true, noAuto: true, partsNote: PARTS_NOTE,
  coverage: 'Edits the sound module: the 32 parts, the four drum maps, reverb, chorus, delay, EQ and master settings, with the names of all tones and drum sets. Built from the owner\'s manual and the messages of the G-800, not checked on a unit: reading may not work. Chooses styles and their sections. The insertion effects, user styles, performance memories and songs are not included.',
});
export const SC = g1000Module({ id: 'roland-g1000', name: 'G-1000' });
SC.def.fromDocs = true;
export default withStyles(SC.def, { name: 'G-1000', styles: G1000_STYLES });
