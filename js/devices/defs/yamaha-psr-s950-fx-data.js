// Yamaha PSR-S950: its effect types and the values they start with, read from its program in our emulator (docs/devices/yamaha-psr-s950.md).
// All 308 types are on the CVP-609 too, with the same settings and start values: this file only leaves out the types that this unit does not have.
import * as F from './yamaha-cvp-609-fx-data.js';
export const { FX_SPECS, FX_START, STARTS } = F;
/** The short delays of the V Flanger (0.09ms and up) have one decimal on this unit. */
export const FX_TEXTS = F.FX_TEXTS.map((t) => (t.startsWith('0.09ms|') ? t.split('|').map((x) => `${(Math.round(parseFloat(x) * 10 + 1e-6) / 10).toFixed(1)}ms`).join('|') : t));
/** The types with the MSB 123 (Damper Reso), 124 and 125 (Vintage) are not in the unit's list. */
const missing = /^12[345]\//;
export const FX = { S950: Object.fromEntries(Object.entries(F.FX['609']).map(([k, list]) => [k, list.split('|').filter((x) => !missing.test(x)).join('|')])) };
