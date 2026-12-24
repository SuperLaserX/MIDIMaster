// The MU50 editor against the unit's own operating system (V1.06) in an H8/300H interpreter, tools/yamaha/mu50_emu.mjs (not
// in git: skipped without it): the complete dump.
// Not a check on hardware. The other parts: yamaha-mu50-emu, -emu-modes, -emu-perf.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test } from '../js/devices/defs/yamaha-mu50.js';
import * as P from '../js/devices/defs/yamaha-mu50-perf.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const file = (f) => new URL(`../tools/yamaha/${f}`, import.meta.url);
const U = fs.existsSync(file('mu50_unit.mjs')) ? await import(file('mu50_unit.mjs').href) : null;
const opt = { skip: U?.haveRom() ? false : 'firmware not present', timeout: 300000 };

test('the complete dump: every request answered at the first try, with the dump\'s own pause', opt, () => {
  const u = new U.Mu50Unit(def), msgs = [];
  for (const s of fullDumpSteps(def)) {
    const r = u.ask(Array.from(s.bytes({ deviceId: 0 })), s.accept, { rest: s.gap, wait: s.timeout });
    assert.ok(r, s.label);
    msgs.push(r);
  }
  const sim = def.simulate(), rom = _test.PRE.fw.open(fs.readFileSync(new URL('../re/yamaha/mu/img/mu50_106.bin', import.meta.url)));
  sim.own.memory.forEach((_m, i, l) => { l[i] = P.fromRecord(rom.subarray((i % 32) * P.RECORD, (i % 32 + 1) * P.RECORD)); }); // a new unit's memories hold the presets
  const want = fullDumpSteps(def).flatMap((s) => sim.handle(Uint8Array.from(s.bytes({ deviceId: 0 })))).map((x) => Buffer.from(x).toString('hex'));
  assert.deepEqual(msgs.map((x) => Buffer.from(x).toString('hex')), want, 'a unit with its start values: the simulator gives the same dump');
  assert.equal(def.libraryItems(msgs).length, 132);
});
