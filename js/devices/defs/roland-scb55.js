// Roland SCB-55 (SCD-10, SCD-15): the Sound Canvas as a daughterboard, 28 voices, no panel (roland-sc-common.js;
// docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';

export const SC = soundCanvas({
  id: 'roland-scb55', name: 'SCB-55', data: UNITS.scb55, generation: 2, ident: /^GS-28 VER=\d\.\d\d  LCGS-3 module$/,
  coverage: 'Every setting the SCB-55 keeps: the 16 parts with their controllers and scale tuning, both drum maps, reverb, chorus, voice reserve and master settings, with the names of its 418 tones and 14 drum kits.',
});
export const { GS } = SC;
export default SC.def;
