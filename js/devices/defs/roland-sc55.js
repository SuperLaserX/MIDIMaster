// Roland SC-55 Sound Canvas: 16-part GS module, 24 voices (roland-sc-common.js; docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas, setupItems } from './roland-sc-common.js';

const MENU = 'ALL, then PART ◄ and ► together; MUTE for the next page';
export const SC = soundCanvas({
  id: 'roland-sc55', name: 'SC-55', data: UNITS.sc55, generation: 1, sameAs: ['roland-sc155'], options: { kitRound: 0x40 }, lcd: true, ident: /^GS +VER=1\.\d\d$/,
  unitSetup: setupItems(MENU),
  coverage: 'Every setting the SC-55 keeps: the 16 parts with their controllers and scale tuning, both drum maps, reverb, chorus, voice reserve and master settings, with the names of its 381 tones and 10 drum kits.',
});
export const { GS } = SC;
export default SC.def;
