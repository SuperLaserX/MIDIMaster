// Yamaha SEQTRAK: the editor against the unit's own operating system (2.00.2) in tools/yamaha/seqtrak_emu.py. Skipped
// without its files in re/ and without Python with Unicorn. About a minute.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-seqtrak.js';
import * as C from '../js/devices/defs/yamaha-seqtrak-common.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/seqtrak_unit.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = tool?.canRun() ? false : 'needs re/yamaha/seqtrak and Python with Unicorn';
const ctx = { deviceId: 0, channel: 0, data: {} }, obj = (key) => def.objects.find((o) => o.key === key);
const list = (out) => (out ? (Array.isArray(out[0]) ? out : [out]) : []);
let seed = Number(process.env.SEQTRAK_SEED) || 7; // other random values: SEQTRAK_SEED=8, 9...
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);

test('SEQTRAK: the editor and the operating system agree', { skip }, async (t) => {
  const u = await tool.createUnit();
  t.after(() => u.close());
  const group = (place) => u.send([C.groupRequest(place, ctx)], { ticks: 6000, until: Buffer.from([C.FOOT, ...place]).toString('hex') });
  const place = { awm: [2, 7], dx: [2, C.DX], sampler: [2, C.SAMPLER], project: [0, 0] };

  await t.test('identity', async () => {
    const [id] = await u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]], { ticks: 20 });
    assert.deepEqual([id[5], id[6], id[7], id[8], id[9]], [0x43, ...def.identity.family, ...def.identity.model]);
  });

  for (const key of ['project', 'awm', 'sampler', 'dx']) await t.test(`${key}: random values of every setting`, async () => {
    const o = obj(key), read = async () => C.apply(key, await group(place[key]), o.init()).data;
    for (let round = 0; round < 3; round++) {
      const d = await read(), msgs = [];
      for (const p of o.params) {
        const v = shown(p, d);
        if (v.hidden || v.readOnly) continue;
        const { min, max } = paramRange(v), x = v.options ? v.options[rnd(v.options.length)][0] : [min, max, min + rnd(max - min + 1)][rnd(3)];
        if (writeShown(d, p, x, ctx)) msgs.push(...list(o.sendParam(p, x, d, ctx, null)));
      }
      assert.ok(msgs.length > 100);
      await u.send(msgs, { ticks: 30 });
      const unit = await read();
      for (const p of o.params) { const v = shown(p, d); if (!v.hidden && !v.readOnly && !(key === 'sampler' && p.key.startsWith('w') && p.lo === 95)) assert.equal(readParam(unit, p), readParam(d, p), `${p.key} ${v.label}`); }
    }
  });

  // (Loop of a pad is left out above: the unit takes it from the recording, and the page asks for it after a new wave)
  await t.test('user sounds are stored and read back byte for byte', async () => {
    for (const [key, n] of [['awm', 5], ['dx', 6]]) {
      const o = obj(key), d = o.setName(o.init(), `Mine ${n}`);
      await u.send(o.slots.store(100, n, ctx, d), { ticks: 200 });
      const got = await group(C.userPlace(n));
      assert.equal(C.kindOf(got), key);
      const back = C.apply(key, got, new Uint8Array(o.size)).data, arp = C.at(key, 0x31, 0x50);
      for (let i = 0; i < d.length; i++) if (i < arp || i >= arp + 32) assert.equal(back[i], d[i], `${key} byte ${i}`);
    }
    // a place without a sound: the unit sends the sound before again (the editor asks its lists)
    const none = await group(C.userPlace(900)); assert.equal(C.nameOf(C.apply('dx', none, new Uint8Array(obj('dx').size)).data, 0, 40), 'Mine 6');
  });

  await t.test('presets by bank select and program change', async () => {
    for (const [key, bank, i] of [['awm', obj('awm').slots.banks.at(20)[0], 3], ['dx', obj('dx').slots.banks[0][0], 4]]) {
      const o = obj(key), track = place[key][1];
      await u.send(o.slots.recall(bank, i).map((m) => Array.from(m)), { ticks: 200 });
      if (key === 'awm') assert.equal(track, 7);
      assert.equal(o.name(C.apply(key, await group(place[key]), o.init()).data), o.slots.names(bank)[i]);
    }
  });
});
