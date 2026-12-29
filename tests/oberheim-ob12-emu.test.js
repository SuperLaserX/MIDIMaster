// The OB-12 editor against the unit's own OS 1.5.2 in our emulator (tools/oberheim/check_ob12.mjs): whole messages at its MIDI receiver, its
// own answers, its flash memory. Skipped without re/ob12 and tools/ (not in git).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), NEED = ['tools/oberheim/check_ob12.mjs', 'tools/oberheim/ob12.mjs', 'tools/sony/dpsv55/f2mc16l.mjs', 're/ob12/12cpu152.bin', 're/ob12/system_parameters.bin', 're/ob12/flash0.bin'];
for (const part of ['timbre', 'program', 'store', 'system']) test(`OB-12, ${part}: all as the unit`, { timeout: 300000 }, (t) => {
  const missing = NEED.find((p) => !existsSync(at(p))); if (missing) return t.skip(`${missing} is not here`);
  const r = spawnSync(process.execPath, [at(NEED[0]), part], { encoding: 'utf8' }), out = `${r.stdout}${r.stderr}`;
  assert.equal(r.status, 0, out.slice(-3000)); assert.match(out, /all as the unit/);
});
