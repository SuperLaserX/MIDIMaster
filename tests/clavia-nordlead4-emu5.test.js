// Fifth part of clavia-nordlead4-emu.test.js: live edits of the Impulse Morphs, over all seven.
import { test } from 'node:test';
import { theUnit, liveEdits } from './helpers/clavia-nordlead4-unit.mjs';

const u = theUnit();
test('every edit of the Impulse Morphs, over all seven: the unit has it, and nothing else changed', u.opt, () => liveEdits(u, (p) => /Impulse$/.test(p.key), 140));
