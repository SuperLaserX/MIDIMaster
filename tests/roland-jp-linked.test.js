// JP-8000 / JP-8080: a Head Library performance stored with its two linked patches (performance
// object linkedParts.store): the user performance's own patches at 03 nn 40 00 / 42 00. With the
// JP-8000 OS image present (re/jp8080/fw, not in git), the messages are also run in its emulator:
// stored, recalled with bank select + program change, and read back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { parseDt1, addrToInt, intToAddr, rq1 } from '../js/core/midi/roland.js';
import jp8000, { _test as T8 } from '../js/devices/defs/roland-jp8000.js';
import jp8080, { _test as T80 } from '../js/devices/defs/roland-jp8080.js';

const objOf = (def, key) => def.objects.find((o) => o.key === key);
const ctx = { deviceId: 0x10 };

for (const [def, T] of [[jp8000, T8], [jp8080, T80]]) {
  test(`${def.name || T.MODEL}: linked patches stored into the user performance's own patch areas`, () => {
    const perf = objOf(def, 'performance');
    const patch = objOf(def, 'patch');
    const d = patch.init();
    const upper = perf.linkedParts.store(0, 63, 'Upper', ctx, d).map((m) => parseDt1(m, T.MODEL));
    const lower = perf.linkedParts.store(0, 5, 'Lower', ctx, d).map((m) => parseDt1(m, T.MODEL));
    assert.equal(addrToInt(upper[0].addr), T.userPerf(63) + T.A('00 00 40 00'));
    assert.equal(addrToInt(lower[0].addr), T.userPerf(5) + T.A('00 00 42 00'));
    assert.equal(upper.reduce((n, p) => n + p.data.length, 0), d.length, 'the whole patch');
    assert.ok(upper.every((p) => p.ok));
    assert.deepEqual(perf.linkedParts.store(1, 0, 'Upper', ctx, d), [], 'not into a preset bank');
    assert.deepEqual(perf.linkedParts.store(0, 0, 'Rhythm', ctx, d), [], 'only the two parts');
    // libraryParts reads them back from the same addresses
    const item = { key: 'uf63', msgs: perf.linkedParts.store(0, 63, 'Upper', ctx, d) };
    assert.deepEqual(def.libraryParts(item).map((x) => [x.role, x.msgs.length]), [['Upper', item.msgs.length]]);
  });
}

const IMAGE = new URL('../re/jp8080/fw/jp8000_v1.05.bin', import.meta.url);
test('JP-8000 emulator: a performance stored with its patches recalls them', { skip: !fs.existsSync(IMAGE) }, async () => {
  const { boot, exchange, stream } = await import('../tools/roland/jp8000/emu.mjs');
  const m = boot({ save: false });
  const read = (addr, size) => exchange(m, rq1(T8.MODEL, 0x10, intToAddr(addr), size)).flatMap((r) => { const p = parseDt1(Uint8Array.from(r), T8.MODEL); return p?.ok ? Array.from(p.data) : []; });
  const perf = objOf(jp8000, 'performance');
  const patch = objOf(jp8000, 'patch');
  const pd = perf.init();
  const up = patch.init();
  const lo = patch.init();
  for (let i = 0; i < 16; i++) { pd[i] = 'Linked test     '.charCodeAt(i); up[i] = 'Upper linked    '.charCodeAt(i); lo[i] = 'Lower linked    '.charCodeAt(i); }
  up[0x30] = 77; lo[0x30] = 33;
  stream(m, [...perf.slots.store(0, 62, ctx, pd), ...perf.linkedParts.store(0, 62, 'Upper', ctx, up), ...perf.linkedParts.store(0, 62, 'Lower', ctx, lo)]);
  const ch = read(0, 3)[2];
  exchange(m, [0xb0 | ch, 0, 0x50, 0xb0 | ch, 32, 0, 0xc0 | ch, 62]);
  // ECh-EEh are the OS's own active indicators (set from the depths)
  const cmp = (got, want) => Array.from(want).map((v, i) => (i >= 0xec && i <= 0xee ? 0 : v - got[i])).every((x) => x === 0);
  assert.ok(cmp(read(T8.A('01 00 40 00'), up.length), up), 'upper part plays the stored upper patch');
  assert.ok(cmp(read(T8.A('01 00 42 00'), lo.length), lo), 'lower part plays the stored lower patch');
});
