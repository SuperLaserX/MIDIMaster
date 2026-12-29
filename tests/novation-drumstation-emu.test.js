// The Drum Station editor against the unit's own program, run in our emulator. Needs the user's archive (NOVATION_FW); skips without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drumChecks } from '../tools/bassstation/check-drum.mjs';
import { drumProgram } from '../tools/bassstation/drum.mjs';

test('Drum Station V1.2 takes and sends what the editor expects', { skip: !drumProgram() && 'no firmware archive' }, () => {
  for (const r of drumChecks()) assert.ok(r.good, `${r.name} ${r.more}`);
});
