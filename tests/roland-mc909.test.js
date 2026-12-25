// Roland MC-909: the editor with its simulator (tests/helpers/mc-sim.js).
import def, { _test as T } from '../js/devices/defs/roland-mc909.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mcSim } from './helpers/mc-sim.js';

const { connected } = mcSim({ id: 'roland-mc909', model: 'MC-909', def, T, names: { patchA2: 'UltimateEuro', rhythm1: '909 TR-909 1' }, mfx: [39, 48] });

test('names from messages no manual names: the expansion board and the samples', async () => {
  const { g, errors, api } = await connected();
  const patch = def.objects.find((o) => o.key === 'patch'), system = def.objects.find((o) => o.key === 'system'), S = g.host.device.value;
  assert.deepEqual(S.mcBoard, { id: 5, name: 'Demo Board' }, 'asked when connecting');
  const ctx = { ...g.ctx, settings: S }, note = (id) => patch.slots.note(T.BANKS.patch.findIndex((b) => b.board === id), ctx);
  assert.match(note(5), /This board is in the unit/);
  assert.match(note(1), /the unit has SRX-05/);
  assert.match(patch.slots.note(T.BANKS.patch.findIndex((b) => b.board === 1)), /Needs this board in the unit/, 'without a context');
  assert.equal(await system.actions[0].run(api('system')), true);
  // the wave lists of a tone
  const wave = patch.params.find((p) => p.wave === 'number' && p.section === 't0'), id = patch.params.find((p) => p.wave === 'id' && p.section === 't0'), type = patch.params.find((p) => p.wave === 'type' && p.section === 't0');
  const d = patch.init(), put = (p, v) => { if (p.set) p.set(d, v); else for (let i = (p.nibbles || 1) - 1, x = v; i >= 0; i--) { d[p.offset + i] = p.nibbles ? x & 15 : x; x >>= 4; } };
  put(type, 3); put(id, 2); put(wave, 60);
  assert.equal(wave.dynamic(d, ctx, wave).input, 'number', 'before the names are read');
  assert.equal(await patch.actions[0].run({ ...api('patch'), g, ctx: g.ctx, form: async () => ({ what: 'card' }) }), true);
  ctx.settings = g.host.device.value;
  assert.deepEqual(ctx.settings.mcSamples, { 1: { 1: 'Demo Beat', 28: 'Demo Hit' }, 2: { 1: 'Demo Loop', 60: 'Demo Voice', 2000: 'Demo Last' }, 3: {} });
  assert.deepEqual(wave.dynamic(d, ctx, wave).options, [[0, 'OFF'], [1, '0001 Demo Loop'], [60, '0060 Demo Voice'], [2000, '2000 Demo Last']]);
  put(wave, 7);
  assert.deepEqual(wave.dynamic(d, ctx, wave).options.at(-1), [7, '0007'], 'a number without a sample stays');
  put(type, 0); put(id, 1);
  assert.ok(wave.dynamic(d, ctx, wave).options.length > 100, 'the internal waves keep their names');
  assert.deepEqual(errors, []);
  g.destroy();
});
