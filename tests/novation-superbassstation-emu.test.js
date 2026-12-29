// The Super Bass Station editor against the unit's own program, run in our emulator. Needs the user's archive (NOVATION_FW); skips without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { superChecks } from '../tools/bassstation/check-super.mjs';
import { superProgram } from '../tools/bassstation/super.mjs';

test('Super Bass Station V1.9 takes and sends what the editor expects', { skip: !superProgram() && 'no firmware archive' }, () => {
  for (const r of superChecks()) assert.ok(r.good, `${r.name} ${r.more}`);
});
