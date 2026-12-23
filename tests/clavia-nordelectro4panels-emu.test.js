// The Nord Electro 4 SW73 and HP: the same OS as the D with their own panels (tools/clavia/electro3-check.mjs).
import test from 'node:test';
import def from '../js/devices/defs/clavia-nordelectro4.js';

const lab = await import('../tools/clavia/electro3-check.mjs').catch(() => null);
if (lab) { lab.checkPanel('e4sw', def, 2); lab.checkPanel('e4hp', def, 3); } else test('e4 panels', { skip: 'needs tools/clavia' }, () => {});
