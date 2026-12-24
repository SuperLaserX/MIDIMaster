// The helper in helpers/zenology against its practice window: the tests that the quick set (tests/zenology-helper.test.js)
// leaves out. Every habit of the practice window on a pack of 40, a stop at every click, a pack of 300, and windows that
// the system draws enlarged. No window opens, and the real pointer is not used. Skipped where Windows PowerShell is not there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { helperTests } from './helpers/zenology-helper.js';

const part = (name, args, least) => test(`ZENOLOGY helper: ${name}`, { timeout: 900000 }, (t) => {
  const n = helperTests(t, args);
  if (n >= 0) assert.ok(n >= least, `tests that ran: ${n}`);
});

part('every habit of the practice window, a stop at every click', ['-Set', 'rest'], 8);
part('a pack of 300', ['-Set', 'long', '-Only', 'pack of 300'], 1);
for (const scale of [125, 150, 175, 200]) part(`a window drawn at ${scale} %`, ['-Set', 'long', '-Only', `drawn at ${scale} %`], 1);
