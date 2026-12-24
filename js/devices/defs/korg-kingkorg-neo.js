// Korg KingKORG NEO: a KingKORG with other digital waves and categories, 37 keys, no tube and no CV/Gate. No system file of
// it was available: it is built from Korg's MIDI document and Parameter Guide and from the tables in its Sound Librarian;
// what the unit does with a message is taken from the KingKORG's own system (docs/devices/korg-kingkorg-neo.md).

import { MODELS } from './korg-king-models.js';
import { kingDevice } from './korg-king-def.js';

const M = MODELS['korg-kingkorg-neo'];
export const KINGKORG_NEO = {
  id: 'korg-kingkorg-neo', member: 9, version: [1, 0, 0, 0], programs: 300, size: { program: 320, global: 224 },
  ...M, other: 'KingKORG', protectPage: 'g11',
  lists: { commonCategory: M.categories }, withoutGlobals: ['gtube', 'gcv', 'gcommon_13'],
  labels: { 'gfav/BRASS': 'PAD/AIR', 'gfav/STRINGS': 'BEL/DEC', 'gfav/PIANO': 'MOTION', 'gfav/KEY': 'SE/VOC', 'gfav/SE/VOC': 'MISC' },
  ports: { input: /KingKORG NEO.*KBD/i, output: /KingKORG NEO.*SOUND/i },
  unitSetup: [
    { name: 'SysEx', value: 'Enable', where: 'GLOBAL (SHIFT/EXIT + PROGRAM), page g26 MIDI Filter', need: 'everything this editor reads and sends.', required: true },
    { name: 'Routing', value: 'MIDI+USB', where: 'GLOBAL, page g17 MIDI Basic', need: 'both ways to connect it: MIDI is the sockets only, USB the cable only.', required: true },
    { name: 'Protect', value: 'Off', where: 'GLOBAL, page g11 Common', need: 'Store, and sending the global settings.' },
  ],
  coverage: 'Edits every program (two timbres with three oscillators each, virtual patches, effects, vocoder, arpeggiator) and the global settings; reads, stores and dumps all 300. Built from Korg\'s documents, not tried on a unit.',
};
export default kingDevice(KINGKORG_NEO);
