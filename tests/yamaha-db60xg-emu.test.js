// The DB60XG editor against the board's own operating system (0.05) in an H8/300H interpreter, tools/yamaha/xgboard_emu.mjs
// (not in git: skipped without it). What the OS holds is read with its own dump routine, which the board never uses.
// Not a check on hardware.
import { test } from 'node:test';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-db60xg.js';
import { MODE } from '../js/devices/defs/yamaha-mu50-xg.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = ['xgboard_unit.mjs', 'xgboard_emu.mjs', 'mu50_check.mjs'].every((f) => fs.existsSync(file(f))) ? await import(file('xgboard_unit.mjs').href) : null;
const opt = { skip: U?.haveRom('db60xg') ? false : 'firmware not present', timeout: 300000 };

test('XG: start values, every parameter live, voices, kits, part modes, Send everything', opt, () => U.run('db60xg', def, T, MODE.XG, 11));
test('TG300B: the same', opt, () => U.run('db60xg', def, T, MODE.TG300B, 12));
