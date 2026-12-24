// Roland SC-50 Sound Canvas: the SC-55mkII without the CM-64 tones, 28 voices (roland-sc-common.js;
// docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas, setupItems } from './roland-sc-common.js';

const MENU = 'ALL, then PART ◄ and ► together; MUTE for the next page';
export const SC = soundCanvas({
  id: 'roland-sc50', name: 'SC-50', data: UNITS.sc50, generation: 2, lcd: true, ownTune: true, ident: /^GS-28 VER=\d\.\d\d  SC$/,
  options: { bendMin: 0x40, strictKits: true, trimReserve: true },
  unitSetup: setupItems(MENU),
  coverage: 'Edits every setting the SC-50 keeps: the 16 parts, both drum maps, reverb, chorus, voice reserve and master settings. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;
export default SC.def;
