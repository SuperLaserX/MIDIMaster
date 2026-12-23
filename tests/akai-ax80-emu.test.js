// The AX80 editor against the whole replacement OS K2 in the emulator (tools/akai/ax80_machine.mjs). Skipped without the ROMs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, * as A from '../js/devices/defs/akai-ax80.js';

const tool = new URL('../tools/akai/ax80_machine.mjs', import.meta.url);
const M = fs.existsSync(tool) ? await import(tool.href) : null;
const revs = ['I2', 'K2', 'L2'].filter((r) => M?.haveRom(r));
const opts = { skip: revs.length ? false : 'no AX80 ROMs here' };
const [o] = def.objects, ctx = { channel: 0 };
const some = (k) => Uint8Array.from(A.PARAMS, (p, i) => (i * 7 + k * 13) % (A._test.maxOf(p) + 1));

for (const rev of revs) test(`AX80 OS ${rev}: edits are heard at once, stores arrive, a program change plays them`, opts, () => {
  const u = new M.Ax80({ rev }).boot(2000);
  u.midi([0xc0, 32], { after: 200 });
  const before = u.patch(0).slice();
  for (const k of [1, 2]) { for (const m of A.allSettings(some(k))) u.midi(m, { after: 1 }); u.ms(60); assert.deepEqual(u.edit(), some(k)); }
  assert.deepEqual(u.patch(0), before, 'the stored program stays');
  for (const [b, i] of [[0, 0], [0, 31], [32, 0], [32, 31]]) {
    const d = some(b + i + 3); for (const m of o.slots.store(b, i, ctx, d)) u.midi(m, { after: 1 }); u.ms(200);
    assert.deepEqual(u.patch(b + i), d); assert.deepEqual(u.edit(), d, `${A.label(b + i)} plays`);
  }
  // the highest and the lowest value of every setting
  for (const f of [(p) => A._test.maxOf(p), () => 0]) { const d = Uint8Array.from(A.PARAMS, f); for (const m of A.allSettings(d)) u.midi(m, { after: 1 }); u.ms(60); assert.deepEqual(u.edit(), d); }
});

test('AX80 OS K2: all 64 programs go in without a pause, and come out by Tape, 30', { skip: revs.includes('K2') ? false : 'no K2 ROM' }, () => {
  const u = new M.Ax80().boot(2000);
  for (let n = 0; n < 64; n++) u.midi(A.programMsg(n, some(n)), { after: 0 });
  u.ms(100); for (let n = 0; n < 64; n++) assert.deepEqual(u.patch(n), some(n), A.label(n));
  u.sent.length = 0; u.press(41, 100); u.press(29, 5000); // the button 30
  const got = []; for (let i = 0; i < u.sent.length; i += 50) got.push(u.sent.slice(i, i + 50));
  const progs = got.filter(A.isProgram); assert.equal(progs.length, 64);
  progs.forEach((m, n) => { const x = A.decodeProgram(m); assert.equal(x.n, n); assert.deepEqual(x.data, some(n)); });
});

test('AX80 OS K2: Memory Protect keeps A1-B13, B14 in part', { skip: revs.includes('K2') ? false : 'no K2 ROM' }, () => {
  const u = new M.Ax80().boot(2000); u.protect = true; const was = Array.from({ length: 64 }, (_, n) => u.patch(n));
  for (let n = 0; n < 64; n++) u.midi(A.programMsg(n, some(n)), { after: 2 });
  u.ms(100); for (let n = 0; n < 64; n++) if (n !== 45) assert.deepEqual(u.patch(n), n < 45 ? was[n] : some(n), A.label(n));
});
