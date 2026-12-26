// The GS sound part of Roland's song players MT-120 and SD-35: 28 voices, 16 parts, the SC-50's tones and nine drum kits. Its own program is
// in no archive. The tone and kit table of the MT-120's main program is the SC-50's; the SD-35's manual prints the address map and its lists.
// Notes: docs/devices/roland-mt120.md, roland-sd35.md.
import { UNITS } from './roland-sc-data.js';
import { soundCanvas } from './roland-sc-common.js';
import { pianoLimits } from './roland-gs-oneway.js';

const NAME_AT = 8, NAME_LENGTH = 16; // in the system memory: a name that neither manual has
const unnamed = (hex) => hex.slice(0, 2 * NAME_AT) + '20'.repeat(NAME_LENGTH) + hex.slice(2 * (NAME_AT + NAME_LENGTH));

/** soundCanvas() for a player; `system` sends the effects and master settings without that name. */
export function player(cfg) {
  const SC = soundCanvas({ generation: 2, ident: /^$/, ...cfg, data: { ...UNITS.sc50, system: unnamed(UNITS.sc50.system), ...cfg.data }, options: { bendMin: 0x40, strictKits: true, trimReserve: true, voiceLimit: false } });
  pianoLimits(SC.GS);
  const system = (d, ctx) => SC.GS.systemMessages(d, ctx).filter((m) => !(m[6] === 1 && m[7] === 0));
  return { SC, system };
}
