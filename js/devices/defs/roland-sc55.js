// Roland SC-55 Sound Canvas: 16-part GS module, 24 voices (roland-sc-common.js; docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas, setupItems } from './roland-sc-common.js';

const MENU = 'ALL, then PART ◄ and ► together; MUTE for the next page';
export const SC = soundCanvas({
  id: 'roland-sc55', name: 'SC-55', data: UNITS.sc55, generation: 1, sameAs: ['roland-sc155'], options: { kitRound: 0x40 }, lcd: true, ident: /^GS +VER=1\.\d\d$/,
  unitSetup: setupItems(MENU),
  coverage: 'Edits every setting the SC-55 keeps: the 16 parts, both drum maps, reverb, chorus, voice reserve and master settings. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware. Also, by its manual, the GS part of the CM-500 (modes A, C and D).',
});
export const { GS } = SC;
export default SC.def;
