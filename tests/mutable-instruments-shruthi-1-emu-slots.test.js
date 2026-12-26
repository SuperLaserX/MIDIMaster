// Mutable Instruments Shruthi-1: the unit's own system (1.02) in an emulator takes and gives what the editor writes: slots and sequences.
// Skipped without the firmware (tools/mutable/shruthi.mjs). Whole messages, F0 to F7, go into the unit's own receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, patchAt, stepBytes } from '../js/devices/defs/mutable-instruments-shruthi-1.js';
import { writeParam } from '../js/core/model/memmap.js';
import { skip, connect, hex, sample, store, valuesOf } from './helpers/mutable-instruments-shruthi-1-emu.js';

const { M, msg } = I, [patch, sequence] = def.objects;

test('Shruthi-1: slots: store with a copy first, read, empty, put back, and no store past the end', { skip }, async () => {
  const b = connect(), seq = sample(I.SEQUENCE_PARAMS, I.initSequence(), 3), p = I.clean(sample(I.PATCH_PARAMS, I.initPatch(), 4)); seq[0] = 11; seq[1] = 0; seq[2 + 6] = seq[2 + 7] = 0;
  const { slots } = patch;
  for (const [bank, i] of [[0, 3], [1, 0], [1, 63]]) {
    assert.ok(await store(b, slots.store(bank, i, b.api.ctx, p))); assert.equal(hex(await slots.fetch(b.api, bank, i)), hex(p)); assert.ok(await slots.stored(b.api, bank, i, p)); assert.equal(await slots.stored(b.api, bank, i, I.initPatch()), false);
    const n = bank ? 16 + i : i, at = patchAt(n), mem = n < 16 ? b.u.eeprom.slice(at, at + 92) : b.u.ext.slice(at - 2048, at - 2048 + 92); assert.equal(hex(mem), hex(p));
    assert.ok(await store(b, sequence.slots.store(bank, i, b.api.ctx, seq))); assert.ok(await sequence.slots.stored(b.api, bank, i, seq));
    const back = await sequence.slots.fetch(b.api, bank, i); assert.equal(back[0], 11, 'a rest inside does not end the sequence'); assert.equal(hex(back.slice(2)), hex(stepBytes(seq)));
  }
  await assert.rejects(slots.fetch(b.api, 1, 30), /empty/); assert.ok(b.put.length >= 3);
  const was = b.u.eeprom.slice(patchAt(3), patchAt(3) + 92); assert.ok(await store(b, slots.store(0, 3, b.api.ctx, I.initPatch()))); assert.notEqual(hex(b.u.eeprom.slice(patchAt(3), patchAt(3) + 92)), hex(was));
  b.api.confirm = async () => true; await patch.actions.at(-1).run(b.api); assert.equal(hex(b.u.eeprom.slice(patchAt(3), patchAt(3) + 92)), hex(was));
  const mem = hex(b.u.eeprom) + hex(b.u.ext), over = slots.store(2, 5, b.api.ctx, p); assert.equal(await store(b, over), false); assert.match(b.toasts.at(-1)[0], /80 slots/); assert.equal(hex(b.u.eeprom) + hex(b.u.ext), mem); assert.ok(def.skipOnSend(over[1]));
  // what the pages show stays: reading a slot for the copy leaves the patch and the sequence that play
  b.all(patch.sendAll.build(p, b.api.ctx)); b.all(sequence.sendAll.build(seq, b.api.ctx)); await I.readSlot(b.api, 0, ['patch', 'sequence']); assert.equal(hex(b.patchNow()), hex(p)); const rest = Uint8Array.from(seq); rest.set([60, 0], 8); assert.equal(hex(I.fromAll(b.allNow())), hex(rest));
});

test('Shruthi-1: a sequence: steps, length and start one at a time, whole, and through power off', { skip }, async () => {
  const b = connect(), d = I.initSequence(); b.all(sequence.sendAll.build(d, b.api.ctx)); assert.equal(hex(I.fromAll(b.allNow())), hex(d));
  for (let k = 0; k < 5; k++) { for (const p of I.SEQUENCE_PARAMS) { const v = valuesOf(p), x = k ? v[(k * 13 + p.offset * 5) % v.length] : v.at(-1); writeParam(d, p, x); b.all(p.send(x, b.api.ctx, d)); } assert.equal(hex(I.fromAll(b.allNow())), hex(d), `round ${k}`); }
  d[0] = 9; await store(b, sequence.slots.store(0, 2, b.api.ctx, d));
  const c = connect({ eeprom: b.u.eeprom, ext: b.u.ext }); assert.equal(hex((await sequence.slots.fetch(c.api, 0, 2)).slice(2)), hex(stepBytes(d)));
  c.send(msg(0x32)); c.send(msg(0x31)); assert.ok(patch.decode(M.patch(c.patchNow()))); assert.equal(sequence.decode(msg(7, 0, c.allNow())).length, 34);
});
