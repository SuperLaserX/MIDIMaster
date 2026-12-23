// The Nord Electro 4 editor against the unit's own OS on the D's board (tools/clavia/electro3-check.mjs); the SW73 and HP panels
// in clavia-nordelectro4panels-emu.test.js. Skipped without tools/clavia or the image.
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordelectro4.js';

const lab = await import('../tools/clavia/electro3-check.mjs').catch(() => null);
if (lab) lab.checkElectro('e4d', def, 'e4'); else test('e4d: against its OS', { skip: 'needs tools/clavia' }, () => {});
