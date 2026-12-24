// Roland SC-155 Sound Canvas: the SC-55 with sliders, 24 voices (roland-sc-common.js; docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas, setupItems } from './roland-sc-common.js';

const MENU = 'ALL, then PART ◄ and ► together; MUTE for the next page';
export const SC = soundCanvas({
  id: 'roland-sc155', name: 'SC-155', data: UNITS.sc155, generation: 1, sameAs: ['roland-sc55'], lcd: true, ident: /^GS +VER=1\.\d\d$/,
  options: { kitRound: 0x30 },
  unitSetup: setupItems(MENU),
  coverage: 'Edits every setting the SC-155 keeps: the 16 parts, both drum maps, reverb, chorus, voice reserve and master settings. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;
export default SC.def;
