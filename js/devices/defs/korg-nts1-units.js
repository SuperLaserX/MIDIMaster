// The user units of the NTS-1: korg-logue-units.js with its own mark, model and way to show an oscillator's settings (docs/devices/korg-nts1.md).
// It starts with its own sound (0x0802F828), so power off and on leads out of a faulty unit. By the Load button only: skipOnSend holds 4A back everywhere else.
import { logueUnits } from './korg-logue-units.js';
import { NAME, PRODUCT, paramsOf } from './korg-nts1-data.js';

export const message = (channel, fn, ...x) => Uint8Array.from([0xf0, 0x42, 0x30 | channel, 0, 1, PRODUCT, fn, ...x, 0xf7]);
export const UNITS = logueUnits({ name: NAME, product: PRODUCT, platform: 'nutekt-digital', mark: 3, file: '.ntkdigunit', message, params: paramsOf });
export const { readNames, readUnit, fileOf, unitOf, refused, loadMessage, loadUnit } = UNITS;
export { LOAD, DONE, BUSY, KINDS, crc32, kindOf, slotLabel, unitsOf, headOf } from './korg-logue-units.js';
