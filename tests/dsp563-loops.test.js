// The DSP56300 core of the emulators (tools/waldorf/dsp563.mjs): hardware loops with interrupts and loops in loops.
// Skipped without the core (tools/ is not in git).
import test from 'node:test';
import assert from 'node:assert/strict';

const core = await import('../tools/waldorf/dsp563.mjs').catch(() => null), Dsp = core && Object.values(core).find((v) => typeof v === 'function' && v.prototype?.loopEnd), opts = { skip: !Dsp && 'the core is not here' };
const load = (words) => { const c = new Dsp(); for (const [a, l] of Object.entries(words)) l.forEach((w, i) => c.wp(+a + i, w)); c.sr = 0xc00000; c.pc = 0x100; return c; };

test('rti to the word after a loop is not the end of the loop', opts, () => {
  // do #3 over 102-103. While the loop is open, an interrupt comes at 104 (a jump took the program there); its rti goes back to 104
  const c = load({ 0x100: [0x060380, 0x000103, 0, 0, 0, 0], 0x200: [0x000004] });
  c.step(); assert.equal(c.lc, 3); c.pc = 0x104; c.push(c.pc, c.sr); c.pc = 0x200; c.step();
  assert.equal(c.pc, 0x104); assert.equal(c.lc, 3); assert.ok(c.sr & 0x8000);
});
test('the last word of the loop still ends a pass, and the loop ends after its count', opts, () => {
  const c = load({ 0x100: [0x060380, 0x000103, 0, 0, 0, 0] }), seen = []; for (let i = 0; i < 8; i++) { c.step(); seen.push(c.pc); }
  assert.deepEqual(seen, [0x102, 0x103, 0x102, 0x103, 0x102, 0x103, 0x104, 0x105]); assert.equal(c.sr & 0x18000, 0); assert.equal(c.sp, 0);
});
test('a counted DO inside DO FOREVER ends after its count, and the outer loop goes on for ever', opts, () => {
  const c = load({ 0x100: [0x000203, 0x000105, 0x060280, 0x000104, 0, 0, 0] }), seen = []; c.step(); assert.equal(c.sr & 0x18000, 0x18000);
  c.step(); assert.equal(c.sr & 0x18000, 0x8000); for (let i = 0; i < 4; i++) { c.step(); seen.push(c.pc); }
  assert.deepEqual(seen, [0x104, 0x105, 0x102, 0x104]); assert.equal(c.lc, 2);
});
test('a DO with count 0 inside DO FOREVER is passed over and keeps the outer flag', opts, () => {
  const c = load({ 0x100: [0x000203, 0x000105, 0x060080, 0x000104, 0, 0, 0] }); c.step(); c.step(); assert.equal(c.pc, 0x105); assert.equal(c.sr & 0x18000, 0x18000); assert.equal(c.sp, 2);
});
test('a long interrupt starts with the scaling mode off, and rti brings it back; a fast one leaves it', opts, () => {
  // vector 0x30: jsr 0x200, there an rti. Vector 0x40: two words without a jump
  const c = load({ 0x100: [0, 0, 0, 0], 0x30: [0x0d0200, 0], 0x40: [0, 0], 0x200: [0x000004] }); c.vba = 0; c.sr = 0xc00c00;
  c.pending.push({ vector: 0x30, level: 2 }); c.step(); assert.equal(c.pc, 0x200); assert.equal(c.sr & 0xc00, 0); assert.equal(c.sr & 0x300, 0x300);
  c.step(); assert.equal(c.pc, 0x100); assert.equal(c.sr, 0xc00c00);
  c.pending.push({ vector: 0x40, level: 2 }); c.step(); assert.equal(c.pc, 0x100); assert.equal(c.sr & 0xc00, 0xc00);
});
