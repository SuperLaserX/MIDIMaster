// Roland SCB-55 (SCD-10, SCD-15): the Sound Canvas as a daughterboard, 28 voices, no panel (roland-sc-common.js;
// docs/devices/roland-sc55.md).
import { UNITS } from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';

export const SC = soundCanvas({
  id: 'roland-scb55', name: 'SCB-55', data: UNITS.scb55, generation: 2, ident: /^GS-28 VER=\d\.\d\d  LCGS-3 module$/,
  coverage: 'Edits every setting the SCB-55 keeps: the 16 parts, both drum maps, reverb, chorus, voice reserve and master settings. Tones and drum kits by name. Checked with its own OS in an emulator, not on hardware.',
});
export const { GS } = SC;
export default SC.def;
