// The Roland JUNO-Gi editor against the unit's own OS 1.11, run in tools/roland/sn (skipped without the tools or the images), first half: its
// requests get the blocks it expects, what plays now goes back as it was read, the lists select what they name. The second half:
// roland-juno-gi-emu-edit.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addrToInt, intToAddr, rq1, dt1 } from '../js/core/midi/roland.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-juno-gi.js';
import { headerCheck, NO_SUM } from './helpers/roland-header-check.js';
import { skip, obj, hex, same, on } from './helpers/juno-gi-emu.js';

test('JUNO-Gi: the tracked parameter file is what the generator reads from the OS', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'junogi-'));
  try {
    const out = join(dir, 'fw.js');
    const r = spawnSync(process.execPath, [fileURLToPath(new URL('../tools/roland/sn/gen_junogi.mjs', import.meta.url)), '--out', out], { encoding: 'utf8', timeout: 200000 });
    assert.equal(r.status, 0, r.stderr?.slice(-400));
    assert.equal(readFileSync(out, 'utf8'), readFileSync(new URL('../js/devices/defs/roland-juno-gi-fw.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const pc3 = (a, b) => dt1(MODEL, 0x10, intToAddr(a), b);
test('JUNO-Gi: identity, and each request of the editor answered with the blocks it expects', { skip }, () => {
  const { raw, send, ctx, ask } = on(), sim = def.simulate();
  for (const dev of [0x10, 0x7f]) {
    const q = [0xf0, 0x7e, dev, 0x06, 0x01, 0xf7], id = raw(q).filter((m) => m[1] === 0x7e);
    assert.equal(id.length, 1);
    assert.ok(def.identity(Uint8Array.from(id[0])));
    assert.deepEqual(id[0], Array.from(sim.handle(Uint8Array.from(q))[0]));
  }
  // layer 1 a tone, layer 2 a rhythm set; the parts likewise: the same in the simulator
  for (const [n, x] of [[0, [87, 0, 0]], [1, [86, 0, 0]], [2, [87, 0, 1]], [3, [87, 0, 2]], ...Array.from({ length: 16 }, (_, i) => [4 + i, i === 9 ? [86, 0, 0] : [87, 1, i]])]) { const m = pc3(T.PLACES[n].sel, x); send(m); sim.handle(Uint8Array.from(m)); }
  let blocks = 0;
  for (const o of def.objects) { if (o.key === 'kit') T.target.kit.n = 1; for (const part of T.BUILT[o.key].parts) { const a = T.BUILT[o.key].rebase(part.address); assert.deepEqual(ask(a, part.size, 5e5).map(([y, d]) => [hex(y), d.length]), [[hex(a), part.size]], `${o.key} ${part.key}`); blocks++; } }
  assert.equal(blocks, 18 + 69 + 8 + 91 + 7 - 0, `${blocks}`);
  const lens = (ms) => ms.map((m) => [hex(addrToInt(Array.from(m).slice(7, 11))), m.length - 13]);
  const steps = [...def.requests.filter((s) => !/^(Layer [34]|Part ([2-9]|1[1-6])):/.test(s.label)), ...def.fullDump.filter((s) => /^(User live set (001|256)|Stored studio set 8)$/.test(s.label))];
  for (const s of steps) { const got = raw(s.bytes(ctx), 1.5e7, 2e8); if (s.expect) assert.equal(got.length, s.expect, s.label); assert.deepEqual(lens(got), lens(sim.handle(Uint8Array.from(s.bytes(ctx)))), s.label); }
  // requests that end inside a block, or start in one: the simulator answers as the OS
  for (const [a, n] of [[T.LIVE, 12], [T.LIVE + 5, 9], [T.LIVE, 400], [T.STUDIO + 256 + 18, 3], [T.PLACES[0].at + 1, 130], [T.SYSTEM, 60]]) {
    const q = rq1(MODEL, 0x10, intToAddr(a), n); assert.deepEqual(lens(raw(q, 5e6)), lens(sim.handle(Uint8Array.from(q))), `${hex(a)} size ${n}`);
  }
  T.reset();
});

test('JUNO-Gi: what plays now, read, changed and sent back message by message, is the same again', { skip }, async () => {
  const { raw, send, ctx, stored } = on();
  const dump = () => def.requests.flatMap((s) => raw(s.bytes(ctx), 4e6, 3e7)).filter((m) => m[1] === 0x41 && m[6] === 0x12);
  const now = dump();
  assert.ok(now.length > 180, `${now.length}`);
  send(pc3(T.layerAt(0) + 6, [87, 3, 9])); send(pc3(T.partAt(9) + 6, [87, 3, 9]));
  send(pc3(T.LIVE, [90, 90, 90]));
  send(def.tidySend(now.map((m) => Array.from(m))));
  const after = dump(), at = (m) => hex(addrToInt(m.slice(7, 11)));
  assert.deepEqual(after.map(at), now.map(at));
  for (const [i, m] of now.entries()) assert.deepEqual(after[i], m, at(m));
  assert.equal(stored(), false);
});

test('JUNO-Gi: a selection loads the sound it names', { skip }, async () => {
  const { api } = on();
  for (const kind of ['live', 'studio', 'tone', 'kit']) {
    T.reset(); if (kind === 'tone') T.target.tone = { n: 6, chosen: true }; if (kind === 'kit') T.target.kit = { n: 2, chosen: true };
    const s = obj(kind).slots;
    for (const bank of new Set([0, 1, Math.min(4, s.banks().length - 1), s.banks().length - 1])) { // every bank was read once for the generated names
      if (!s.banks()[bank]) continue;
      const i = bank % 2 ? 0 : s.count(bank) - 1, names = [];
      if (s.names(bank)) names[i] = s.names(bank)[i]; else await s.scanBank(api, bank, (k, n) => { names[k] = n; }, () => names[i] !== undefined);
      const d = await s.fetch(api, bank, i);
      assert.equal(obj(kind).name(d).trimEnd(), names[i].trimEnd(), `${kind} ${bank} ${i}`);
      if (bank === 1) same(kind, await obj(kind).fetch(api), d, 'read again');
    }
  }
  T.reset();
});

test('JUNO-Gi: whole messages with a wrong header are ignored; its OS does not look at the checksum, so the editor holds damaged messages back', { skip }, async () => {
  const x = on(), m = dt1(MODEL, 0x10, [0x01, 0, 0, 0], [1]);
  await headerCheck({ model: MODEL, obj: obj('live'), send: (b) => x.raw(b, 2e7), lax: NO_SUM, ctx: { deviceId: 0x10, data: {}, loaded: new Set(), names: {}, settings: {} } });
  m[m.length - 2] ^= 1; assert.match(def.skipOnSend(m), /damaged/);
});
