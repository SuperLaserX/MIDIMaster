// The JS Z80 (tools/art/emu/z80.mjs) that runs the ART Multiverb Alpha 2 family's firmware: flags, T-states, the index
// registers and the interrupt system (EI delay, IM 1 / IM 2, HALT, NMI / RETN). tools/art/emu/z80_diff.mjs compares it
// with the older Python core on random code (a development check that needs Python).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Z80 } from '../tools/art/emu/z80.mjs';

/** A CPU with 64 KB of RAM holding `code` at 0000; irq() as given. */
function cpu(code, { irq = () => false, vector = () => 0xff } = {}) {
  const m = new Uint8Array(0x10000);
  m.set(code, 0);
  const c = new Z80({ read: (a) => m[a], write: (a, v) => { m[a] = v; }, input: (p) => p & 0xff, output: () => {}, irq, vector });
  c.sp = 0xf000;
  c.m = m;
  return c;
}
const run = (c, n) => { let t = 0; for (let i = 0; i < n; i++) t += c.step(); return t; };

test('Z80 flags: 8-bit ALU, DAA, 16-bit SBC, INC, BIT', () => {
  let c = cpu([0x3e, 0x7f, 0xc6, 0x01]); run(c, 2); // LD A,7F; ADD A,1
  assert.equal(c.a, 0x80); assert.equal(c.f, 0x94); // S H V
  c = cpu([0x3e, 0x00, 0xd6, 0x01]); run(c, 2); // SUB 1
  assert.equal(c.a, 0xff); assert.equal(c.f, 0xbb); // S Y H X N C
  c = cpu([0x3e, 0x10, 0xfe, 0x28]); run(c, 2); // CP 28h: X / Y from the operand
  assert.equal(c.a, 0x10); assert.equal(c.f, 0xbb);
  c = cpu([0x3e, 0x15, 0xc6, 0x27, 0x27]); run(c, 3); // 15 + 27, DAA
  assert.equal(c.a, 0x42); assert.equal(c.f, 0x14);
  c = cpu([0x21, 0x00, 0x80, 0x11, 0x01, 0x00, 0xb7, 0xed, 0x52]); run(c, 4); // HL 8000h - DE 1 (SBC HL,DE)
  assert.equal(c.hl, 0x7fff); assert.equal(c.f, 0x3e);
  c = cpu([0x37, 0x06, 0x7f, 0x04]); run(c, 3); // SCF; LD B,7F; INC B: carry kept
  assert.equal(c.b, 0x80); assert.equal(c.f, 0x95);
  c = cpu([0x3e, 0x80, 0xcb, 0x7f]); run(c, 2); // BIT 7,A
  assert.equal(c.f & 0xfe, 0x90);
  c = cpu([0x3e, 0x01, 0xed, 0x44]); run(c, 2); // NEG
  assert.equal(c.a, 0xff); assert.equal(c.f & 0x01, 1);
});

test('Z80 T-states: DJNZ, LDIR, index instructions', () => {
  let c = cpu([0x06, 0x03, 0x00, 0x10, 0xfd]); // LD B,3; loop: NOP; DJNZ loop
  assert.equal(run(c, 7), 7 + 3 * 4 + 13 + 13 + 8);
  c = cpu([0x21, 0x00, 0x10, 0x11, 0x00, 0x20, 0x01, 0x04, 0x00, 0xed, 0xb0]);
  c.m.set([1, 2, 3, 4], 0x1000);
  assert.equal(run(c, 3), 30);
  let t = 0;
  while (c.pc !== 11) t += c.step();
  assert.equal(t, 21 * 3 + 16); // LDIR: 21 a byte, 16 the last
  assert.deepEqual(Array.from(c.m.subarray(0x2000, 0x2004)), [1, 2, 3, 4]);
  assert.equal(c.bc, 0); assert.equal(c.f & 0x04, 0);
  // LD IX,2000h; LD (IX+5),42h; LD H,(IX+5) (H, not IXH); INC (IX+5); LD IXL,7
  c = cpu([0xdd, 0x21, 0x00, 0x20, 0xdd, 0x36, 0x05, 0x42, 0xdd, 0x66, 0x05, 0xdd, 0x34, 0x05, 0xdd, 0x2e, 0x07]);
  assert.deepEqual([c.step(), c.step(), c.step(), c.step(), c.step()], [14, 19, 19, 23, 11]);
  assert.equal(c.h, 0x42); assert.equal(c.m[0x2005], 0x43); assert.equal(c.ix, 0x2007);
  // R counts instruction fetches, prefixes included
  assert.equal(c.r, 10);
});

test('Z80 interrupts: EI waits one instruction, IM 1, HALT, IM 2, NMI and RETN', () => {
  let line = true;
  // IM 1; EI; LD A,1; LD A,2 ... (0038: LD A,55h; HALT)
  let c = cpu([0xed, 0x56, 0xfb, 0x3e, 0x01, 0x3e, 0x02], { irq: () => line });
  c.m.set([0x3e, 0x55, 0x76], 0x38);
  run(c, 2);
  assert.equal(c.iff1, 1);
  run(c, 1); // LD A,1 runs before the interrupt
  assert.equal(c.a, 1);
  assert.equal(c.step(), 13); // accepted: 13 T, IFF cleared, return address = LD A,2
  assert.equal(c.pc, 0x38); assert.equal(c.iff1, 0); assert.equal(c.m[c.sp] | (c.m[c.sp + 1] << 8), 5);
  run(c, 2); assert.equal(c.halted, true);
  assert.equal(c.step(), 4); // halted (interrupts off): 4 T a step
  // HALT with interrupts on: the line wakes it, the return address is after the HALT
  line = false;
  c = cpu([0xed, 0x56, 0xfb, 0x76, 0x3e, 0x09], { irq: () => line });
  c.m.set([0xfb, 0xc9], 0x38); // EI; RET
  run(c, 5);
  assert.equal(c.halted, true);
  line = true; c.step(); line = false;
  assert.equal(c.pc, 0x38); assert.equal(c.m[c.sp] | (c.m[c.sp + 1] << 8), 4);
  run(c, 3);
  assert.equal(c.a, 9);
  // IM 2: the vector byte selects a word of the table at I x 100h
  c = cpu([0x3e, 0x30, 0xed, 0x47, 0xed, 0x5e, 0xfb, 0x00], { irq: () => true, vector: () => 0x10 });
  c.m.set([0x34, 0x12], 0x3010);
  run(c, 5);
  assert.equal(c.step(), 19); assert.equal(c.pc, 0x1234);
  // NMI: to 0066 whatever IFF1 is; IFF2 keeps IFF1 and RETN puts it back
  c = cpu([0xfb, 0x00, 0x00]);
  c.m.set([0xed, 0x45], 0x66);
  run(c, 2);
  c.nmi();
  assert.equal(c.step(), 11); assert.equal(c.pc, 0x66); assert.equal(c.iff1, 0); assert.equal(c.iff2, 1);
  run(c, 1);
  assert.equal(c.pc, 2); assert.equal(c.iff1, 1);
});
