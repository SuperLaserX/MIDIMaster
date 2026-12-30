// The Bit 99 / Bit 01 editors against the units' own OS in the emulator (tools/crumar). Skipped without the firmware or tools.
// All values of all settings: node tools/crumar/check_bit.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def99, { bit01 as def01 } from '../js/devices/defs/crumar-bit99.js';
import * as M from '../js/devices/defs/crumar-bit-data.js';
import { step } from './helpers/random.js';

const url = (n) => new URL(`../tools/crumar/${n}`, import.meta.url);
const T = fs.existsSync(url('check_bit.mjs')) ? await import(url('check_bit.mjs').href) : null;
const B = T && await import(url('bit_board.mjs').href);
const models = [['bit99', def99], ['bit01', def01], ['bit01b', def01]];
let seed = 7; const rnd = (n = 256) => { seed = step(seed); return (seed >> 8) % n; };
const noise = (n) => Uint8Array.from({ length: M.sizeOf(n) }, () => rnd());
const at = (n) => (n < 75 ? 0x380 + 37 * n : 0xe57 + 7 * (n - 75));
const held = (b, n) => b.ram.slice(at(n), at(n) + M.sizeOf(n));
/** At the speed of the wire, with the pauses the definition asks for. */
const wire = (b, def, msgs) => { for (const m of msgs) { b.send([...m]); b.run(m.length * 0.32 + def.gapAfter(m)); } };

for (const [model, def] of models) {
  const opts = { skip: B?.present(model) ? false : 'no Crumar firmware here' }, [prog, combo] = def.objects, ctx = { channel: 0, loaded: new Set() };
  test(`${model} OS: every setting as the panel shows it (ends and middle)`, opts, () => {
    const r = T.check(model, { all: false }); assert.deepEqual(r.wrong, []); assert.ok(r.values > 160, String(r.values));
  });
  test(`${model} OS: all 99 programs sent one after another arrive whole`, opts, () => {
    const b = T.open(model), mem = M.upTo(99).map(noise);
    wire(b, def, mem.map((d, n) => M.storeMsg(b.def.id, n, d))); b.run(50);
    mem.forEach((d, n) => assert.deepEqual(held(b, n), d, `program ${n + 1}`));
    if (def.fullDump) for (const s of def.fullDump) { const raw = b.exchange(s.bytes(ctx)); assert.equal(raw.pop(), 0xf7); // it ends its answer twice
      assert.ok(s.accept(raw), s.label); assert.deepEqual(M.programOf(raw).data, mem[M.programOf(raw).n]); }
    else assert.deepEqual(b.exchange(M.askMsg(b.def.id, 3)), []);
    b.exchange(M.storeMsg(b.def.id | 3, 5, noise(5))); assert.deepEqual(held(b, 5), mem[5]); // another channel
  });
  test(`${model} OS: Hear edits plays the edit, and the program is back`, opts, () => {
    const b = T.open(model), old = noise(74), oldC = Uint8Array.from([3, 9, 1, 10, 20, 100, 200]), s = def._test.stateOf(ctx);
    T.go(b, M.storeMsg(b.def.id, 74, old), M.storeMsg(b.def.id, 98, oldC)); s.known.set(74, old).set(98, oldC); s.hear.program = s.hear.combo = true;
    for (let k = 0; k < 20; k++) {
      const d = M.initProgram(), cut = rnd(64); d[14] = cut * 4;
      wire(b, def, prog.sendParam(null, 0, d, ctx)); b.run(30);
      assert.equal(b.quickRead(19), String(cut)); assert.deepEqual(held(b, 74), old);
      const c = Uint8Array.from([1 + rnd(75), 1 + rnd(75), 1, rnd(61), rnd(61), 252, 252]);
      wire(b, def, combo.sendParam(null, 0, c, ctx)); b.run(30);
      assert.deepEqual([b.lower(), b.upper(), b.quickRead(64), b.quickRead(65)], [c[0], c[1], c[3] + 1, c[4] + 1].map(String)); assert.deepEqual(held(b, 98), oldC);
    }
  });
}
test('Bit One OS: takes no sound data (3000 random messages leave its programs alone) and sends nothing', { skip: B?.present('bitone') ? false : 'no Crumar firmware here' }, () => {
  const b = new B.BitBoard('bitone').boot(); for (let i = 0x100; i < 0x7dc; i++) b.ram[i] = rnd(64);
  const before = b.ram.slice(0x100, 0x7dc);
  for (let c = 0; c < 3000; c++) {
    const m = [0xf0, c % 8 ? 0x25 : rnd(128), rnd(c % 3 ? 32 : 128), ...Array.from({ length: rnd(90) }, () => rnd(c & 1 ? 16 : 128)), 0xf7];
    if (m[2] === 3) for (let i = 3; i < m.length - 1; i++) m[i] = Math.min(62, m[i]); // the upper program, each byte up to F7 is one: past the end the unit runs into other code
    b.exchange(m, 2);
  }
  assert.deepEqual(b.ram.slice(0x100, 0x7dc), before); assert.equal(b.out.length, 0);
});
