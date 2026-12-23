// Yamaha MU5: the editor against its simulator. The unit's own operating system: tests/yamaha-mu5-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-mu5.js';
import * as M from '../js/devices/defs/yamaha-mu5-common.js';
import { formatParam } from '../js/core/model/memmap.js';
import { mu5Checks, obj, shown } from './helpers/yamaha-mu5.js';

const begin = () => { const sim = def.simulate(); return { sim, k: mu5Checks({ send: (b) => sim.handle(Uint8Array.from(b)) ?? [] }) }; };

test('MU5: start values, live changes, Send all, complete dump', async () => {
  const { k } = begin();
  await k.start();
  await k.live(Array.from({ length: 16 }, (_, p) => p));
  await k.sendAll();
  await k.banks();
  k.dump();
});

test('MU5: messages', () => {
  const part = (label, p) => M.PARAMS.find((x) => x.part === p && x.label === label), d = M.partsInit();
  assert.deepEqual(M.request({}, [2, 0, 0], 22), [0xf0, 0x43, 0x20, 0x44, 2, 0, 0, 0, 0, 22, 104, 0xf7]);
  assert.deepEqual(M.sendParam(part('Volume', 9), 100, d, {}), [0xf0, 0x43, 0x10, 0x44, 2, 0, 5, 100, 21, 0xf7]); // part 10 is block 0
  assert.equal(M.sendParam(part('Volume', 0), 100, d, {})[5], 1);
  assert.equal(M.sendParam(part('Volume', 15), 100, d, {})[5], 15);
  assert.deepEqual(M.sendParam(part('Tune', 0), 128, d, {}).slice(4, 9), [2, 1, 10, 8, 0]);
  for (let b = 0; b < 16; b++) assert.equal(M.blockOf(M.partOf(b)), b);
  const bad = M.message({}, [2, 1, 5], [9]); bad[8] ^= 1;
  assert.equal(M.applyMessages('parts', [bad], d).count, 0, 'a wrong checksum is not taken');
  assert.ok(M.systemMessages(M.systemInit(), {}).every((m) => m[6] !== 2 && !(m[6] < 2 && m.length > 11)), 'the Device Number is never sent');
});

test('MU5: texts', () => {
  const d = M.partsInit(), of = (label, p = 0) => shown(M.PARAMS.find((x) => x.part === p && x.label === label), d);
  assert.equal(of('Voice').options[0][1], '001 GrandPno');
  assert.equal(of('Voice', 9).options.find(([v]) => v === 25)[1], '026 Analog');
  assert.equal(formatParam(of('Tune'), 0x1c), '-100 cents');
  assert.equal(formatParam(of('Note Limit Low'), 0), 'C-2');
  d[0] = 5;
  assert.equal(of('Bank').options.at(-1)[1], 'Bank 5: silent');
});

test('MU5: Head Library', () => {
  const { k } = begin(), o = obj('parts'), d = k.randomData('parts'), c = o.toCommon(d);
  assert.deepEqual(o.fromCommon(c, M.partsInit()).data, d);
  delete c.extra;
  const r = o.fromCommon(c, M.partsInit());
  c.parts.filter((p) => !p.rhythm).length === 16 && assert.equal(r.data[5], d[5]);
  assert.ok(r.report.mapped.length && r.report.approximated.length);
  const kit = { parts: [{ level: 1, rhythm: true, channel: 9 }, { level: 0.5, pan: -1, transpose: 30, fine: 10, channel: 3 }] };
  const x = o.fromCommon(kit, M.partsInit()).data;
  assert.equal(x[9 * 22 + 5], 127);
  assert.deepEqual([...x.slice(0, 12)], [0, 0, 3, 1, 1, 64, 1, 88, 0, 127, 8, 10]);
});
