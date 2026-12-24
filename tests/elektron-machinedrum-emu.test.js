// The Machinedrum editor against the unit's own OS 1.63 in the emulator (tools/elektron). Skipped without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';

let lib = null;
try { const f = await import('../tools/elektron/firmware.mjs'); if (f.present('md')) lib = await import('../tools/elektron/check_md.mjs'); } catch { lib = null; }

test('Machinedrum OS 1.63: settings, dumps, patterns, songs, global, demo unit, samples, knobs', { skip: !lib && 'no Machinedrum firmware here' }, async () => {
  const u = new lib.Unit(), said = [], log = (t) => said.push(t);
  lib.groups.params(u, log, 1); lib.groups.machines(u, log, 3);
  for (const k of ['dumps', 'patterns', 'songs', 'globals', 'sim', 'receive', 'samples']) await lib.groups[k](u, log);
  assert.equal(said.length, 9);
});
