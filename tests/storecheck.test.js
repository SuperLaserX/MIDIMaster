// slots.stored (generic/storecheck.js): a store the unit loses is sent once more, and a slot that still differs is reported.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStored, notStored } from '../js/devices/generic/storecheck.js';

const g = { ctx: {}, client: {}, entry: { model: 'Unit' } };
const run = async (answers) => {
  let sent = 0, asked = 0;
  const obj = { key: 'x', slots: { stored: async (_api, bank, slot, data) => { assert.deepEqual([bank, slot, data], [1, 5, 'd']); const a = answers[asked++]; if (a instanceof Error) throw a; return a; } } };
  return { kept: await checkStored(g, obj, 1, 5, 'd', async () => { sent++; }), sent, asked };
};

test('a kept store is read once and not sent again', async () => assert.deepEqual(await run([true]), { kept: true, sent: 0, asked: 1 }));
test('a lost store is sent once more', async () => assert.deepEqual(await run([false, true]), { kept: true, sent: 1, asked: 2 }));
test('a store lost twice is reported', async () => assert.deepEqual(await run([false, false]), { kept: false, sent: 1, asked: 2 }));
test('no answer: not known, not sent again', async () => {
  assert.deepEqual(await run([new Error('no reply')]), { kept: null, sent: 0, asked: 1 });
  assert.notEqual(notStored('Unit', 'A1', null), notStored('Unit', 'A1', false));
});
test('without the hook nothing is read', async () => assert.equal(await checkStored(g, { slots: {} }, 0, 0, null, () => assert.fail()), true));
