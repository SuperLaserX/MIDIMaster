// The Monomachine editor against the unit's own OS 1.32B in the emulator (tools/elektron). Skipped without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let lib = null;
try { const f = await import('../tools/elektron/firmware.mjs'); if (f.present('mnm')) lib = await import('../tools/elektron/check_mnm.mjs'); } catch { lib = null; }

test('Monomachine OS 1.32B: settings, machines, dumps, Store, patterns, songs, global, demo unit, knobs', { skip: !lib && 'no Monomachine firmware here' }, async () => {
  const u = new lib.Unit(), said = [], log = (t) => said.push(t);
  u.wait(); lib.groups.params(u, log, 1); lib.groups.machines(u, log, 3);
  for (const k of ['dumps', 'store', 'patterns', 'songs', 'globals', 'sim', 'receive']) await lib.groups[k](u, log);
  assert.equal(said.length, 9);
});
