// The ART Multiverb Alpha 2 and Alpha 2 SE editors against each unit's own firmware run in the Z80 emulator
// (tools/art/emu: z80.mjs, board.mjs, emu.mjs, check_alpha.mjs): the check that stands in for a hardware check (no unit
// is connected). Each image boots from reset with an empty RAM, gets the panel's factory reset, and then takes every
// kind of message the editor makes through its own ACIA receiver; the quick plan (every third configuration for the live
// edits, fewer slots) runs here. Skipped when the firmware files (re/fx/art-alpha2/fw/, re/fx/art-alpha2se/fw/, not in
// git) are absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present, UNITS, unit } from '../tools/art/emu/emu.mjs';

test('Alpha 2 family boards: each image boots, takes the factory reset and answers the identity request', { timeout: 120000 }, async (t) => {
  const keys = Object.keys(UNITS).filter(present);
  if (!keys.length) { t.skip('firmware not present'); return; }
  const { exchange } = await import('../tools/art/emu/emu.mjs');
  for (const key of keys) {
    const b = unit(key);
    assert.equal(b.ram[0xb4], 1, `${key}: MIDI CHANNEL 1 after the factory reset`);
    const got = exchange(b, [0xf0, 0x1a, 0x00, 0x11, 0x41, 0xf7]);
    assert.deepEqual(got.map((m) => Array.from(m)), [[0xf0, 0x1a, 0x00, 0x11, 0x01, 0xf7]], key);
    assert.deepEqual(exchange(b, [0xf0, 0x1a, 0x01, 0x11, 0x41, 0xf7]), [], `${key}: no answer on channel 2`);
  }
});

for (const key of Object.keys(UNITS)) {
  test(`${UNITS[key].name}: the editor against its own firmware run in an emulator (skipped without the image)`, { timeout: 600000 }, async (t) => {
    if (!present(key)) { t.skip('firmware not present'); return; }
    const { check } = await import('../tools/art/emu/check_alpha.mjs');
    const report = await check(key, { quick: true });
    assert.ok(report.length >= 19, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
