// Kurzweil PC361: its editor against the operating system it shares with the PC3 (OS 2.21, tools/kurzweil/pc3_unit.mjs): identity, a
// request, a stored program, setup and chain, live edits, and what is not its own. Everything else: tests/kurzweil-pc3-emu.test.js.
// Skipped where re/kurzweil/pc3 is not there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kurzweil-pc361.js';
import * as M from '../js/devices/defs/kurzweil-pc3-model.js';
import { present, boot, ask } from '../tools/kurzweil/pc3_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

const { HEAD } = M, skip = present() ? false : 're/kurzweil/pc3 is not here';
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
/** An editor page connected to the emulated unit. */
function page(b, key) {
  const o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, refused = [];
  const to = (msgs) => { for (const m of flat(msgs)) { if (m[0] !== 0xf0) { b.scif[0].rx.push(...m); b.run(m[0] >= 0xc0 ? 800 : 3); continue; } const r = ask(b, m, { done: (x) => x[1] === 7, quiet: 4000 }); if (!r.length || r.some((x) => M.ioOf(x) === M.IO.NACK)) refused.push(def.describe(Uint8Array.from(m))); } };
  const client = { request: async (m, opt) => { let hit = null; ask(b, m, { quiet: 3000, done: (r) => { if (opt.match(null, r)) hit = r; return !!hit; } }); if (!hit) throw new Error('no answer'); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: to, setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  return { o, ctx, api, to, refused, set(k, v) { const p = o.params.find((x) => x.key === k); assert.ok(p, k); p.set(api.data, v); to(o.sendParam(p, v, api.data, ctx)); }, badge: () => o.badge?.(api.g)?.text };
}

test('identity, a request, stored objects and live edits', { skip }, async () => {
  const b = await boot(), [id] = ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(def.describeIdentity(id), 'PC361 (OS 2.21)');
  for (const key of ['program', 'setup', 'chain']) {
    const p = page(b, key), d = p.o.setName(p.o.init(), 'Sixty-one'); p.to(p.o.slots.store(8, 90, p.ctx, d));
    const back = await p.o.slots.fetch(p.api, 8, 90); assert.equal(M.nameOf(back).trim(), 'Sixty-one'); assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD)); assert.deepEqual(p.refused, [], key);
  }
  const p = page(b, 'program'); p.api.setData(await p.o.slots.fetch(p.api, 8, 90)); assert.equal(p.badge(), 'Live: 1114');
  const plays = (seg, inst = 0) => M.parseSegment(ask(b, M.build.segment(127, M.LIVE.PROGRAM, 0, seg, inst, 0), { done: (x) => x[4] === 2 && x[8] === seg, quiet: 4000 }).at(-1)).data;
  p.set('algorithm', 5); p.set('LFO1.shape', 3); p.set('arp.on', 1);
  assert.deepEqual([...plays(1)].slice(0, 0x122), [...p.api.data.subarray(M.layerAt(0), M.layerAt(0) + 0x122)]); assert.deepEqual([...plays(0)].slice(0, 132), [...p.api.data.subarray(HEAD + 5, HEAD + 137)]);
  assert.deepEqual(p.refused, []);
});

test('messages of other units, makers and device IDs, and damaged ones, change nothing', { skip }, async () => {
  const b = await boot(), p = page(b, 'program');
  await checkVastHeaders(def, M, { ways: wrongWays({ device: 3, model: 2, models: [0x41, 0x46, 0x78] }), ask: (m) => ask(b, m, { quiet: 400 }), fetch: (bank, i) => p.o.slots.fetch(p.api, bank, i), slot: [8, 111], own: M.build });
});
