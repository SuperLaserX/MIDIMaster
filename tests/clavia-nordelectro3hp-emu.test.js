// The Nord Electro 3 HP editor against the unit's own OS (tools/clavia/electro3-check.mjs). Skipped without tools/clavia or the image.
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordelectro3hp.js';

const lab = await import('../tools/clavia/electro3-check.mjs').catch(() => null);
if (lab) lab.checkElectro('e3hp', def, true); else test('e3hp: against its OS', { skip: 'needs tools/clavia' }, () => {});
