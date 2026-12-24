// Roland SCC-1 (SCC-1A, SCC-1B): the Sound Canvas on a PC card, 24 voices, no panel (roland-sc-common.js;
// docs/devices/roland-sc55.md). Lists from the SCC-1A's ROM (GS Standard VER=1.30).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';

export const SC = soundCanvas({
  id: 'roland-scc1', name: 'SCC-1', data: UNITS.scc1a, generation: 1, ident: /^GS Standard +VER=1\.\d\d$/,
  options: { cutoffMax: 0x72, fallback: false, kitRound: 0 },
  coverage: 'Edits every setting the SCC-1 keeps: the 16 parts, both drum maps, reverb, chorus, voice reserve and master settings. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;
export default SC.def;
