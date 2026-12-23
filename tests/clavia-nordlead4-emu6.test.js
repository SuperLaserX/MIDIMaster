// Sixth part of clavia-nordlead4-emu.test.js: the maker's own factory performances, loaded from Nord Sound Manager files by the editor
// and, as they are, by the unit's OS 1.32: both must get the same. Skipped without the factory file, the unpacked firmware or
// the emulator (they stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/clavia-nordlead4.js';
import { D } from '../js/devices/defs/clavia-nordlead4-data.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { theUnit, same, rawMessage, bitsOf, FACTORY } from './helpers/clavia-nordlead4-unit.mjs';

const have = fs.existsSync(FACTORY), { ok, call, send, perfNow, settled } = theUnit(), F = def._test.files;

test('factory performances become what the unit makes of them', { skip: !have || !ok }, async () => {
  const zip = await readZip(new BytesSource(new Uint8Array(fs.readFileSync(FACTORY)), 'restore')), all = [];
  for (const e of zip.entries) { const b = await zip.read(e), one = F.readOne(e.name, b); if (one) all.push({ ...one, bits: bitsOf(b.subarray(26, -2)), v: b[25], file: e.name }); }
  const perfs = all.filter((x) => x.object === 'performance').filter((_, i) => i % 9 === 0), seen = new Set();
  await call({ perf: 1 });
  const all4 = (d) => { const o = Uint8Array.from(d); o.fill(0, D.PERF_NAME, D.PERF_SOUND); return o; };
  for (const x of perfs) {
    await send(rawMessage(D.encodeStoredPerf(1, 7, x.data), x.v, x.bits), 40);
    const want = all4(x.data); await send([[0xb0, 0, 0], [0xb0, 32, 1], [0xc0, 7]], 120);
    same(want, await settled(want, async () => all4(await perfNow())), `${x.file}, format ${x.v}`); seen.add(x.v);
  }
  assert.equal(perfs.length, 10); assert.ok(seen.has(8));
});
