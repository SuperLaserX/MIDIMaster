// The Bass Station Rack editor against the unit's own program, run in our emulator. Needs the user's archive (NOVATION_FW); skips without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rackChecks } from '../tools/bassstation/check.mjs';
import { rackProgram } from '../tools/bassstation/emu.mjs';

test('Bass Station Rack V1.5 takes and sends what the editor expects', { skip: !rackProgram() && 'no firmware archive' }, () => {
  for (const r of rackChecks()) assert.ok(r.good, `${r.name} ${r.more}`);
});
