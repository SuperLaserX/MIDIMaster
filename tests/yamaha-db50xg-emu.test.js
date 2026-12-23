// The DB50XG editor against the board's own operating system (1.02) in an H8/300H interpreter, tools/yamaha/xgboard_emu.mjs
// (not in git: skipped without it). What the OS holds is read with its own dump routine, which the board never uses.
// Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test as T } from '../js/devices/defs/yamaha-db50xg.js';
import { MODE } from '../js/devices/defs/yamaha-mu50-xg.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = ['xgboard_unit.mjs', 'xgboard_emu.mjs', 'mu50_check.mjs'].every((f) => fs.existsSync(file(f))) ? await import(file('xgboard_unit.mjs').href) : null;
const opt = { skip: U?.haveRom('db50xg') ? false : 'firmware not present', timeout: 300000 };

test('XG: start values, every parameter live, voices, kits, part modes, Send everything', opt, () => U.run('db50xg', def, T, MODE.XG, 11));
test('TG300B: the same', opt, () => U.run('db50xg', def, T, MODE.TG300B, 12));
test('DOC: its start values; a voice by program change; nothing else is taken', opt, async () => {
  const b = new U.Board('db50xg', def, T);
  b.rnd = U.random(13);
  await b.mode(MODE.DOC);
  b.same('DOC start values', ['system', 'effects', 'parts']);
  for (const p of def.objects[2].params.filter((x) => [1, 9].includes(x.part) && x.kind === 'voice')) b.live('parts', p);
  b.same('DOC voices', ['parts']);
  assert.equal(def.objects[1].sendParam(def.objects[1].params[1], 5, b.g.objectData.effects, b.g.ctx), null);
  await b.mode(MODE.XG);
  b.same('back in XG');
});
