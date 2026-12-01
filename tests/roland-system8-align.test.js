// Roland SYSTEM-8: every DT1 the editor sends for one value starts at an OS parameter's own address and covers whole OS
// parameters (roland-system8.js OS_SPANS / osAlign). A DT1 into the middle of an OS parameter (the second character of
// a 4-character name word, 03 00 01 02) hung the unit three times on 2026-11-30 (docs/devices/roland-system8.md, "Hangs").
import { test } from 'node:test';
import assert from 'node:assert/strict';

import S8, { osAlign, NAME_CHARS, setName, nameOf } from '../js/devices/defs/roland-system8.js';
import * as M from '../js/devices/defs/roland-system8-mem.js';
import { ENGINE_IDS } from '../js/devices/defs/roland-system8-engines.js';

const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
const BLOCK_BASE = { 3: M.A(3), 4: M.A(4), 5: M.A(5), 6: M.A(6) };

function checkObject(obj, label) {
  const d = obj.init();
  let n = 0;
  for (const p of obj.params) {
    if (typeof p.offset !== 'number' || p.readOnly) continue;
    const m = obj.sendParam(p, 0, d, { deviceId: 0x10 });
    const pm = M.parse(m);
    assert.ok(pm?.ok, `${label} ${p.key}: a DT1`);
    const b0 = pm.addr >>> 21;
    const t = [0, 0x20, 0x30].includes((pm.addr >>> 14) & 0x7f) ? ((pm.addr >>> 14) & 0x70) << 14 : 0;
    const rel = pm.addr - BLOCK_BASE[b0] - t;
    const [a, b] = osAlign(b0, rel, rel + pm.data.length);
    assert.deepEqual([a, b], [rel, rel + pm.data.length], `${label} ${p.key}: the DT1 covers whole OS parameters`);
    n++;
  }
  return n;
}

test('every value goes out as whole OS parameters (SYSTEM-8 patch and performance, the nine engines)', async () => {
  const patch = S8.objects.find((o) => o.key === 'patch');
  const perf = S8.objects.find((o) => o.key === 'performance');
  assert.ok(checkObject(patch, 'SYSTEM-8') > 3000);
  assert.ok(checkObject(perf, 'performance') > 100);
  for (const [name, id] of Object.entries(ENGINE_IDS)) assert.ok(checkObject((await load(id)).objects[0], name) > 3000);
});

test('whole sounds and performances (Send, Store, Play, restore) go out leaf by leaf, each leaf from an OS parameter start', () => {
  for (const [b0, st] of [[3, M.S_PATCH], [5, M.S_PATCH2], [6, M.S_PATCH3], [4, M.S_PERF]]) {
    for (const [p, n] of st.leaves) {
      const [a, b] = osAlign(b0, p, p + n);
      assert.equal(a, p, `${st.key} leaf ${p.toString(16)}h starts at an OS parameter`);
      assert.ok(b <= p + n || b - (p + n) < 8, `${st.key} leaf ${p.toString(16)}h ends inside the leaf`);
    }
  }
  const patch = S8.objects.find((o) => o.key === 'patch');
  for (const m of patch.sendAll.build(patch.init(), { deviceId: 0x10 })) {
    const pm = M.parse(m);
    const b0 = pm.addr >>> 21;
    const rel = pm.addr - BLOCK_BASE[b0];
    assert.equal(osAlign(b0, rel, rel + 1)[0], rel, `Send to temporary patch: ${M.hexAddr(pm.addr)}`);
  }
});

test('a name or notes character goes out as its whole 4-character word', () => {
  const patch = S8.objects.find((o) => o.key === 'patch');
  const d = patch.init();
  setName(d, 'ABCDEFGH');
  const p1 = patch.params.find((p) => p.key === 'name1');
  const m = M.parse(patch.sendParam(p1, 66, d, { deviceId: 0x10 }));
  assert.deepEqual(M.a28(m.addr), [0x03, 0x00, 0x01, 0x00], 'from the word start (03 00 01 00), never 03 00 01 02');
  assert.deepEqual(m.data, [4, 1, 4, 2, 4, 3, 4, 4], 'the four characters ABCD');
  const c5 = patch.params.find((p) => p.key === 'comment5');
  const mc = M.parse(patch.sendParam(c5, 32, d, { deviceId: 0x10 }));
  assert.equal(mc.data.length, 8, 'a notes character: its 8-nibble word');
  assert.equal((mc.addr & 0x3fff) % 8, 0);
  const perf = S8.objects.find((o) => o.key === 'performance');
  const pn = perf.params.find((p) => p.key === 'pname6');
  const mp = M.parse(perf.sendParam(pn, 65, perf.init(), { deviceId: 0x10 }));
  assert.equal(mp.data.length, 8, 'a performance name character: its word');
});

test('names: the characters of the unit\'s own name entry (32-125); 126 is never written', () => {
  assert.deepEqual(NAME_CHARS, [32, 125]);
  const patch = S8.objects.find((o) => o.key === 'patch');
  const d = patch.init();
  setName(d, 'A~B}');
  assert.equal(nameOf(d), 'A B}');
  for (const p of patch.params.filter((q) => /^name\d+$/.test(q.key))) assert.equal(p.max, 125);
  for (const p of patch.params.filter((q) => /^name_x\d+$/.test(q.key))) assert.ok(p.readOnly, `${p.key} read only`);
});
