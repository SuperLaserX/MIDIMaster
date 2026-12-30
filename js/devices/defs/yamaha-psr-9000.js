// Yamaha PSR-9000, from its owner's manual and the lists in its program (docs/devices/yamaha-psr-9000.md).
import * as data from './yamaha-psr-9000-data.js';
import * as fxData from './yamaha-psr-9000-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

/** Its style sections by the manual; the numbers between them do the same as the one before. */
const SECTIONS = [[127, 'None yet'], [4, 'Intro I'], [0, 'Intro II'], [2, 'Intro III'], ...['Main', 'Fill In', 'Break Fill'].flatMap((n, i) => ['A', 'B', 'C', 'D'].map((l, k) => [8 * (i + 1) + k, `${n} ${l}`])), [36, 'Ending I'], [32, 'Ending II'], [34, 'Ending III']];
const def = arrangerDevice({
  id: 'yamaha-psr-9000', name: 'PSR-9000', gen: 8000, data, mask: 1, fxData, fx: '9000', sectionsAB: false, sections: SECTIONS, noFoot: null, insertions: 5, fullInsertions: [0, 1, 2, 3], coverage: 'Custom voices, samples and disks have no messages either. ',
  source: 'Made from Yamaha\'s manual and checked with the unit\'s own program (3.06) in our emulator',
  unitSetup: [
    { name: 'SYS/EX. RECEIVE', value: 'ON', where: 'FUNCTION, MIDI, SETUP, SYSTEM', need: 'everything this editor does.', required: true },
    { name: 'SYS/EX. TRANSMIT', value: 'ON', where: 'FUNCTION, MIDI, SETUP, SYSTEM', need: 'the editor to read the unit.', required: true },
    { name: 'Receive part of the channels', value: 'XG/GM', where: 'FUNCTION, MIDI, SETUP, RECEIVE', need: 'the 16 parts to play on their MIDI channels.', required: true },
    { name: 'CHORD SYS/EX. RECEIVE', value: 'ON', where: 'FUNCTION, MIDI, SETUP, SYSTEM', when: 'for the page Panel', need: 'the chords of the page Panel.' },
    { name: 'HOST SELECT switch', value: 'MIDI', when: 'with MIDI cables', need: 'the MIDI connectors to work.', required: true },
  ],
});
/** Seen in the program: the unit's own Master EQ page holds the master EQ, and the five insertion blocks keep the panel's types after XG On. */
const NOTE = ' The unit answers for its master EQ, but keeps the setting of its own Master EQ page.';
export default { ...def, objects: def.objects.map((o) => (o.key === 'effects' ? { ...o, note: o.note + NOTE } : o)) };
