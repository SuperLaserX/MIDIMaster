// Mutable Instruments Ambika: single changes, one at a time, in the unit's own system in an emulator. Skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import { internals as I, kindOf, M, initMulti } from '../js/devices/defs/mutable-instruments-ambika.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { skip, connect, hex, valuesOf } from './helpers/mutable-instruments-ambika-emu.js';

const S = 196;

test('Ambika: every value of a program, one at a time by NRPN, ends in the unit as in the editor', { skip }, async (t) => {
  const b = connect(), ctx = await b.know(); t.after(() => { I.unit.part = 0; }); I.unit.part = 1;
  assert.ok(I.unit.known, 'the memory is where the editor thinks'); const d = new Uint8Array(212); d.set(b.program(1)); const first = b.program(0);
  for (let k = 0; k < 5; k++) {
    for (const p of I.P_PARAMS.filter((x) => !x.readOnly)) { const v = valuesOf(p), x = k === 0 ? v[0] : k === 1 ? v.at(-1) : v[(k * 29 + p.offset * 7 + (p.slot ?? 0) * 3) % v.length]; writeParam(d, p, x); assert.equal(readParam(d, p), x, p.key); const out = p.send(x, ctx, d); assert.equal(out[0][0], 0xb1); b.all(out); }
    assert.equal(hex(b.program(1)), hex(d.slice(0, S)), `round ${k}`);
  }
  assert.equal(hex(b.program(0)), hex(first), 'part 1 has another channel');
});

test('Ambika: two parts on one channel: a change goes whole to the part chosen only', { skip }, async () => {
  const b = connect(), m = initMulti(); m[4] = 1; b.send(M.multi(m)); const ctx = await b.know(); assert.equal(hex(ctx.data.multi), hex(m));
  const one = b.program(1), d = new Uint8Array(212); d.set(b.program(0)); d[16] = 33; const p = I.P_PARAMS.find((x) => x.key === 'p16'), out = p.send(33, ctx, d);
  assert.equal(out.length, 1); assert.equal(kindOf(out[0]), 1); b.all(out); assert.equal(b.program(0)[16], 33); assert.equal(hex(b.program(1)), hex(one));
});
