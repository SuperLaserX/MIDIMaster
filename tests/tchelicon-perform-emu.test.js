// The editors of the TC-Helicon units Perform-V, VK, VE, VG and Play Acoustic against the units' own programs in emulation
// (tools/tchelicon/voicelive2/check_touch.mjs; the units are split over four files so that they can run side by side). Skipped without the programs.
import test from 'node:test';
import assert from 'node:assert/strict';

const tool = await import('../tools/tchelicon/voicelive2/check_touch.mjs').catch(() => null);
for (const [key, unit] of Object.entries(tool?.UNITS ?? { none: { name: 'Perform-V, VK, VE, VG and Play Acoustic' } }).filter(([key]) => ['Perform-V', 'Perform-VK', 'Perform-VE', 'Perform-VG', 'PlayAcoustic'].includes(key) || key === 'none')) test(`${unit.name}: value texts, presets, setup, every control and storing, against its own program`, { skip: !tool?.ready(key) && 'the program is not here', timeout: 1800000 }, async () => {
  const lines = [], r = await tool.check(key, (t) => lines.push(t), true); assert.deepEqual(lines.filter((l) => l.startsWith('FAIL')), []); assert.ok(r.good > 8);
});
