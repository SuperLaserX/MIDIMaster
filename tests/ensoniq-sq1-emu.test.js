// The SQ-1 family editors' own messages through the units' own OS in an emulator (tools/ensoniq/sq1/): needs the firmware
// images under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/sq1/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/sq1/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;

for (const [m, name] of [['sq1', 'SQ-1 2.03'], ['sq2', 'SQ-2 2.00'], ['sqr', 'SQ-R 1.02'], ['ks32', 'KS-32 3.01']]) {
  test(`${name}: values as the unit shows them, sounds, Store, the bank, presets and sequences: the unit holds what the editor says`, { skip: !T?.present(m) && 'no firmware here' }, async () => {
    assert.deepEqual(T.checkTexts(m).bad, []);
    assert.deepEqual((await T.checkPages(m, { count: 2 })).bad, []);
    assert.deepEqual((await T.checkPrograms(m, { count: 4 })).bad, []);
    if (m === 'sq2' || m === 'ks32') return; // the same MIDI code as the SQ-1: the full run covers them
    assert.deepEqual((await T.checkBank(m)).bad, []);
    assert.deepEqual((await T.checkStore(m, { every: 40 })).bad, []);
    assert.deepEqual((await T.checkMemory(m)).bad, []);
  });
}
