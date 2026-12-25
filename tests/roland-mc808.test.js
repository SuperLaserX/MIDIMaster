// Roland MC-808: the editor with its simulator (tests/helpers/mc-sim.js).
import def, { _test as T } from '../js/devices/defs/roland-mc808.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mcSim } from './helpers/mc-sim.js';

// every sound is in a user memory: there are no presets
const { connected } = mcSim({ id: 'roland-mc808', model: 'MC-808', def, T, names: { patchA2: null, rhythm1: null, lastPatch: ['USER H', 127, 'Patch 1024'], card: 'CARD A' }, mfx: [48, 48], pc: true });

test('the names of samples used as sounds come in one answer; the sound of the part stays', async () => {
  const { g, errors, api } = await connected();
  const patch = def.objects.find((o) => o.key === 'patch'), bank = T.BANKS.patch.findIndex((b) => b.label.startsWith('USAM')), got = [], a = api('patch'), sent = [];
  const names = def.objects.find((o) => o.key === 'sample');
  const want = []; await names.slots.scanBank(api('sample'), 0, (i, n) => { want[i] = n; });
  await patch.slots.scanBank({ ...a, g, ctx: g.ctx, send: (m) => sent.push(m), toast: () => {} }, bank, (i, n) => { got[i] = n; });
  assert.ok(want.some(Boolean));
  assert.deepEqual(got, want);
  assert.equal(sent.length, 0, 'nothing is selected');
  assert.equal(await patch.actions[0].run({ ...a, g, ctx: g.ctx, form: async () => ({ what: 'own' }) }), true);
  assert.deepEqual(Object.keys(g.host.device.value.mcSamples), ['2']);
  assert.deepEqual(errors, []);
  g.destroy();
});
