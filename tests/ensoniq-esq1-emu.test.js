// The ESQ-1 family editors' own messages through the units' own OS in an emulator (tools/ensoniq/esq/): needs the
// firmware images under re/ (git-ignored); skipped without them. The full run: node tools/ensoniq/esq/check_editor.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/esq/check_editor.mjs', import.meta.url);
const T = existsSync(tool) ? { ...(await import(tool)), ...(await import(new URL('../tools/ensoniq/esq/board.mjs', import.meta.url))) } : null;

for (const [m, name, keys] of [['esq1', 'ESQ-1 3.5', true], ['sq80', 'SQ-80 1.8', true], ['esqm', 'ESQ-M 1.2'], ['sq80m', 'SQ-80M 1.3']]) {
  test(`${name}: live edits, Store, the bank, Master${keys ? ', sequences played' : ''}: the unit holds what the editor says`, { skip: !T?.present(m) && 'no firmware here' }, () => {
    const p = T.checkParams(m, { quick: true });
    assert.ok(p.n > 250);
    assert.deepEqual(p.bad, []);
    assert.deepEqual(T.checkMemory(m).bad, []);
    assert.deepEqual(T.checkMaster(m).bad, []);
    if (keys) assert.deepEqual(T.checkSequences(m).bad, []);
  });
}
