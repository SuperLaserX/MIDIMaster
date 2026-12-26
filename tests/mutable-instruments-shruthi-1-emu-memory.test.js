// Mutable Instruments Shruthi-1: the unit's own system (1.02) in an emulator takes and gives what the editor writes: settings and the whole memory.
// Skipped without the firmware (tools/mutable/shruthi.mjs). Whole messages, F0 to F7, go into the unit's own receiver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, internals as I, kindOf, sequenceAt } from '../js/devices/defs/mutable-instruments-shruthi-1.js';
import { writeParam } from '../js/core/model/memmap.js';
import { skip, connect, hex, sample, store, valuesOf } from './helpers/mutable-instruments-shruthi-1-emu.js';

const { M } = I, [patch, , global] = def.objects;

test('Shruthi-1: every setting, at once or with Store settings, kept through power off', { skip }, async () => {
  const b = connect(), d = Uint8Array.from(b.settings()), c = b.api.ctx;
  for (let k = 0; k < 4; k++) {
    for (const p of I.G_PARAMS) { if (p.readOnly) continue; const v = valuesOf(p), x = k ? v[(k * 7 + p.offset) % v.length] : v.at(-1); if (p.key === 'g5') continue; const before = Uint8Array.from(d); writeParam(d, p, x); const live = p.send(x, c, d); if (live) { b.all(live); const e = b.settings(); assert.equal(e[p.offset], d[p.offset], `${p.key} ${x}`); } void before; }
    d[6] = 3; assert.ok(await store(b, global.sendAll.build(d).at(0) === 0xf0 ? [global.sendAll.build(d)] : global.sendAll.build(d))); assert.equal(hex(b.settings()), hex(d));
  }
  d[5] = 6; b.send(M.global(d)); const x = connect({ eeprom: b.u.eeprom, ext: b.u.ext }), e = x.settings(); for (const i of [0, 1, 4, 5, 6, 7, 8, 9, 10, 11]) assert.equal(e[i], d[i], `byte ${i}`);
  x.api.ctx.data.global = e; x.api.ctx.loaded.add('global'); const p = Uint8Array.from(x.patchNow()), cut = I.PATCH_PARAMS.find((y) => y.key === 'p12'); writeParam(p, cut, 33); const out = cut.send(33, x.api.ctx, p); assert.equal(out[0][0], 0xb5); x.all(out); assert.equal(x.patchNow()[12], 33);
});

test('Shruthi-1: the whole memory: read, taken apart, and sent back into an empty unit', { skip }, async () => {
  const b = connect(), p = I.clean(sample(I.PATCH_PARAMS, I.initPatch(), 6)); await store(b, patch.slots.store(1, 7, b.api.ctx, p)); b.sent = [];
  const all = () => b.sent.filter((x) => Array.isArray(x) && kindOf(x) >= 0x40 && kindOf(x) < 0x50);
  b.send(M.askMemory()); for (let i = 0; i < 400 && all().length < 80; i++) { b.u.ms(100); b.take(); }
 const blocks = all(); assert.equal(blocks.length, 80); assert.ok(blocks.every((x) => def.fullDump[0].accept(x)));
  const items = def.libraryItems(blocks), one = items.find((x) => x.key === 'p23'); assert.equal(one.label, 'Patch 24'); assert.equal(hex(one.data), hex(p));
  const c = connect(); c.all(blocks.map((x) => [...x])); assert.equal(hex(c.u.eeprom), hex(b.u.eeprom)); assert.equal(hex(c.u.ext), hex(b.u.ext)); assert.equal(sequenceAt(16), 2048 + 5888);
  assert.equal(hex(await patch.slots.fetch(c.api, 1, 7)), hex(p));
});
