// The 740 family core on its own: what each instruction does by the maker's table, before any device's OS runs in it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const here = new URL('../tools/m740/cpu.mjs', import.meta.url);
const skip = existsSync(here) ? false : 'tools/ not here';
const { M740, C, Z, I, D, B, T, V, N } = skip ? {} : await import(here);
const { OPS, LENGTH } = skip ? {} : await import('../tools/m740/isa.mjs');
const rig = (code, set = {}, mem = {}, more = {}) => {
  const m = new Uint8Array(65536);
  m.set(code, 0x8000);
  for (const [a, v] of Object.entries(mem)) m[a] = v;
  const c = new M740({ read: (a) => m[a], write: (a, v) => { m[a] = v; }, ...more });
  c.pc = 0x8000; c.p = 0; Object.assign(c, set);
  return { c, m, go: (n = 1) => { let t = 0; while (n--) t += c.step(); return t; } };
};

test('the table: the 25 undefined codes are absent, every other one has a length', { skip }, () => {
  // from the maker's list of codes: undefined are 04 0C 14 1C 34 52 54 5A 5C 72 74 7A 7C 89 92 9C 9E D2 D4 DA DC F2 F4 FA FC
  const undef = [0x04, 0x0c, 0x14, 0x1c, 0x34, 0x52, 0x54, 0x5a, 0x5c, 0x72, 0x74, 0x7a, 0x7c, 0x89, 0x92, 0x9c, 0x9e, 0xd2, 0xd4, 0xda, 0xdc, 0xf2, 0xf4, 0xfa, 0xfc];
  assert.deepEqual(Array.from({ length: 256 }, (_, i) => i).filter((i) => !OPS[i]), undef);
  for (const [, mode] of Object.values(OPS)) assert.ok(LENGTH[mode]);
});
test('binary ADC and SBC over every pair: result, C, Z, N, V', { skip }, () => {
  const { c } = rig([]);
  for (const carry of [0, 1]) for (let a = 0; a < 256; a++) for (let b = 0; b < 256; b++) {
    const s = (v) => (v > 127 ? v - 256 : v);
    c.p = carry; let r = c.add(a, b), sum = a + b + carry, ss = s(a) + s(b) + carry;
    if (r !== (sum & 255) || !!(c.p & C) !== sum > 255 || !!(c.p & V) !== (ss > 127 || ss < -128) || !!(c.p & Z) !== !r || !!(c.p & N) !== r > 127) assert.fail(`adc ${a} ${b} ${carry}`);
    c.p = carry; r = c.sub(a, b); sum = a - b - 1 + carry; ss = s(a) - s(b) - 1 + carry;
    if (r !== (sum & 255) || !!(c.p & C) !== sum >= 0 || !!(c.p & V) !== (ss > 127 || ss < -128)) assert.fail(`sbc ${a} ${b} ${carry}`);
  }
});
test('decimal ADC and SBC over every pair of two digits', { skip }, () => {
  const { c } = rig([]), bcd = (n) => Math.floor(n / 10) << 4 | n % 10;
  for (const carry of [0, 1]) for (let a = 0; a < 100; a++) for (let b = 0; b < 100; b++) {
    c.p = D | carry; const s = a + b + carry;
    assert.equal(c.add(bcd(a), bcd(b)), bcd(s % 100)); assert.equal(!!(c.p & C), s > 99);
    c.p = D | carry; const d = a - b - 1 + carry;
    assert.equal(c.sub(bcd(a), bcd(b)), bcd((d + 100) % 100)); assert.equal(!!(c.p & C), d >= 0);
  }
});
test('the T flag: the operation works on M(X), A stays; cycles 3, 2 and 1 more', { skip }, () => {
  let r = rig([0x69, 5], { p: T, x: 0x20, a: 7 }, { 0x20: 3 });
  assert.equal(r.go(), 5); assert.equal(r.m[0x20], 8); assert.equal(r.c.a, 7);
  r = rig([0xa9, 5], { p: T, x: 0x20, a: 7 }); assert.equal(r.go(), 4); assert.equal(r.m[0x20], 5); assert.equal(r.c.a, 7);
  r = rig([0xc9, 3], { p: T, x: 0x20, a: 7 }, { 0x20: 3 }); assert.equal(r.go(), 3); assert.ok(r.c.p & Z); assert.ok(r.c.p & C);
  r = rig([0x32, 0x12]); r.go(); assert.ok(r.c.p & T); r.go(); assert.ok(!(r.c.p & T));
});
test('single bits: SEB, CLB, BBS, BBC in A and in the zero page, no flags touched', { skip }, () => {
  for (let b = 0; b < 8; b++) {
    let r = rig([b << 5 | 0x0f, 0x40, b << 5 | 0x1f, 0x40, b << 5 | 0x0b, b << 5 | 0x1b], { p: Z | C });
    assert.equal(r.go(), 5); assert.equal(r.m[0x40], 1 << b); r.go(); assert.equal(r.m[0x40], 0);
    assert.equal(r.go(), 2); assert.equal(r.c.a, 1 << b); r.go(); assert.equal(r.c.a, 0); assert.equal(r.c.p, Z | C);
    for (const [code, on] of [[0x07, 1], [0x17, 0]]) for (const v of [0, 1 << b]) {
      r = rig([b << 5 | code, 0x40, 0x10], {}, { 0x40: v }); const taken = !!v === !!on;
      assert.equal(r.go(), taken ? 7 : 5); assert.equal(r.c.pc, taken ? 0x8013 : 0x8003);
      r = rig([b << 5 | (code - 4), 0xfe], { a: v }); r.go(); assert.equal(r.c.pc, taken ? 0x8000 : 0x8002);
    }
  }
});
test('LDM, COM, TST, RRF, INC A, DEC A, BRA', { skip }, () => {
  const r = rig([0x3c, 0x5a, 0x40, 0x82, 0x40, 0x44, 0x40, 0x64, 0x40, 0x3a, 0x1a, 0x1a, 0x80, 0xf2]);
  assert.equal(r.go(), 4); assert.equal(r.m[0x40], 0x5a);
  assert.equal(r.go(), 8); assert.equal(r.m[0x40], 0xa5);
  r.go(); assert.equal(r.m[0x40], 0x5a); r.go(); assert.ok(!(r.c.p & (Z | N)));
  r.go(); assert.equal(r.c.a, 1); r.go(2); assert.equal(r.c.a, 0xff); assert.ok(r.c.p & N);
  assert.equal(r.go(), 4); assert.equal(r.c.pc, 0x8000);
});
test('jumps and calls: absolute, special page, both pointers, and back', { skip }, () => {
  const mem = { 0x50: 0x34, 0x51: 0x92, 0x9234: 0x60, 0xff40: 0x60, 0x9000: 0x60, 0x7000: 0x78, 0x7001: 0x96 };
  const r = rig([0x20, 0, 0x90, 0x22, 0x40, 0x02, 0x50, 0xb2, 0x50], { s: 0x27 }, mem);
  r.go(); assert.equal(r.c.pc, 0x9000); assert.deepEqual([r.m[0x127], r.m[0x126], r.c.s], [0x80, 0x02, 0x25]); r.go(); assert.equal(r.c.pc, 0x8003);
  r.go(); assert.equal(r.c.pc, 0xff40); r.go(); assert.equal(r.c.pc, 0x8005);
  r.go(); assert.equal(r.c.pc, 0x9234); r.go(); assert.equal(r.c.pc, 0x8007); r.go(); assert.equal(r.c.pc, 0x9234);
  const j = rig([0x6c, 0, 0x70], {}, mem); j.go(); assert.equal(j.c.pc, 0x9678);
});
test('interrupt, BRK and RTI: the stack holds PC and flags, I is set', { skip }, () => {
  const r = rig([0xea], { s: 0x27, p: C }, { 0xfff8: 0, 0xfff9: 0x90, 0x9000: 0x40 });
  r.c.interrupt(0xfff8); assert.equal(r.c.pc, 0x9000); assert.ok(r.c.p & I); assert.equal(r.m[0x125], C);
  r.go(); assert.equal(r.c.pc, 0x8000); assert.equal(r.c.p, C); assert.equal(r.c.s, 0x27);
  const b = rig([0, 0], { s: 0x27 }, { 0xfff4: 0, 0xfff5: 0x90 }); b.go(); assert.equal(b.m[0x125] & B, B); assert.equal(b.m[0x126], 0x02);
});
test('addressing: wrap in the zero page, indirect X and Y; shifts; compares', { skip }, () => {
  let r = rig([0xb5, 0xf0], { x: 0x20 }, { 0x10: 9 }); r.go(); assert.equal(r.c.a, 9);
  r = rig([0xa1, 0xf0], { x: 0x0f }, { 0xff: 0x34, 0x00: 0x12, 0x1234: 7 }); r.go(); assert.equal(r.c.a, 7);
  r = rig([0xb1, 0x40], { y: 0xff }, { 0x40: 0x01, 0x41: 0x12, 0x1300: 8 }); assert.equal(r.go(), 6); assert.equal(r.c.a, 8);
  r = rig([0x6a, 0x2a, 0x4a, 0x0a], { a: 1, p: C }); r.go(); assert.equal(r.c.a, 0x80); assert.ok(r.c.p & C); r.go(); assert.equal(r.c.a, 1); r.go(); assert.equal(r.c.a, 0); r.go();
  r = rig([0xc0, 5, 0xe0, 5], { y: 4, x: 5 }); r.go(); assert.ok(!(r.c.p & C)); r.go(); assert.ok(r.c.p & Z && r.c.p & C);
});
test('MUL and DIV of the M37450 class, refused elsewhere; undefined codes stop', { skip }, () => {
  let r = rig([0x62, 0x40, 0xe2, 0x50], { a: 200, s: 0x27 }, { 0x40: 100, 0x50: 0xe8, 0x51: 3 }, { mul: true });
  r.go(); assert.equal(r.c.a | r.m[0x127] << 8, 20000); r.c.a = 7; r.go(); assert.equal(r.c.a, 142); assert.equal(r.m[0x126] ^ 255, 6);
  r = rig([0x62, 0x40]); assert.throws(() => r.go(), /no MUL/);
  r = rig([0x04]); assert.throws(() => r.go(), /undefined code 4/);
});
