// The Nova and Nova II editors against their own operating systems run in the H8/300H emulator
// (tools/novation/h8/check_editor.mjs): the check that stands in for a hardware check (programs, performances,
// patterns and the global read, sent as live edits and whole, stored into every bank and recalled; Memory protect,
// Copy banks, the global written and read back). Quick plan: every 9th parameter as a live edit and no complete dump
// (the full plan, with the dump sent back, is `node tools/novation/h8/check_editor.mjs nova nova2`). Skipped when the OS
// image (re/novfw, not in git) is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const MODELS = [
  ['nova', 'Nova OS 4.1', 're/novfw/nova_os41.bin', 're/novfw/nova-laptop-os3/nova4.1/total.mid', 30],
  ['nova2', 'Nova II Keyboard OS 2', 're/novfw/novaii_kbd_os2.bin', 're/novfw/supernova-ii-keyboard-os-2/snv2kos2/pbanka.mid', 38],
];

for (const [model, version, image, factory, steps] of MODELS) {
  test(`${model}: the editor against its own ${version} run in an emulator (skipped without the OS image)`, { timeout: 1800000 }, async (t) => {
    if (!existsSync(image) || !existsSync(factory)) { t.skip(`${image} not present`); return; }
    const { check } = await import('../tools/novation/h8/check_editor.mjs');
    const report = await check(model, { quick: true, sections: ['objects', 'pattern', 'actions', 'global'] });
    assert.ok(report.length >= steps, `every step ran (${report.length})`);
    assert.deepEqual(report.filter((l) => l.startsWith('FAIL')), []);
  });
}
