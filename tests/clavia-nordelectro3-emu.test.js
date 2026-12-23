// The Nord Electro 3 editor against the unit's own OS (tools/clavia/electro3-check.mjs). Skipped without tools/clavia or the image.
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordelectro3.js';

const lab = await import('../tools/clavia/electro3-check.mjs').catch(() => null);
if (lab) lab.checkElectro('e3', def, false); else test('e3: against its OS', { skip: 'needs tools/clavia' }, () => {});
