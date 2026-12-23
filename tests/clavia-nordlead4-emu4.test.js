// Fourth part of clavia-nordlead4-emu.test.js: live edits of the wheel and velocity morphs.
import { test } from 'node:test';
import { theUnit, liveEdits } from './helpers/clavia-nordlead4-unit.mjs';

const u = theUnit();
test('every edit of the wheel and velocity morphs: the unit has it, and nothing else changed', u.opt, () => liveEdits(u, (p) => /(Wheel|Velocity)$/.test(p.key) && p.morph, 180));
