// Demo mode of every Yamaha editor: a page that reads from the unit gets an answer it can use, and each slot list too. Without this the page shows
// "Read ... failed" (the EX5 had no simulator: finding 48 of the polish work).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEF_IDS, loadDef, getDevice } from '../js/devices/registry.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { panelStore } from '../js/devices/defs/yamaha-ex5.js';

function demo(id, def) {
  const t = new LoopbackTransport(getDevice(id), def), c = new DeviceClient(t, { minGap: 0, timeout: 1500 });
  const ctx = { channel: 0, deviceId: def.sysex?.deviceIdDefault ?? 0, data: {} };
  const send = async (out) => { for (const b of out?.length && typeof out[0] !== 'number' ? out : [out]) await c.send(Uint8Array.from(b)); };
  const g = { client: c, transport: t, ctx, entry: getDevice(id), def, demo: true, connected: true, objectData: {}, emit() {}, on: () => () => {}, setBusy() {}, cannot: () => null,
    loadedKeys: new Set(), setObjectData(key, data) { g.objectData[key] = Uint8Array.from(data); g.loadedKeys.add(key); } }; // as the app's (generic/module.js): one read of a unit's whole memory fills all its pages
  const asked = []; // the questions a page asks before it reads: the person says yes
  const api = { g, ctx, data: null, send, confirm: async (title) => { asked.push(title); return true; }, toast() {}, status() {}, progress() {}, request: async (bytes, match, decode, o = {}) => { const r = await c.request(Uint8Array.from(bytes), { match: (_m, raw) => match(raw), timeout: o.timeout ?? 1500 }); return decode(r.raw ?? r, ctx); } };
  const read = (o) => { api.data = o.init?.(); return o.fetch ? o.fetch(api) : api.request(o.request(ctx), (r) => o.match(r, ctx), (r) => o.decode(r, ctx)); };
  return { api, read, asked, sim: t.sim };
}

test('EX5 in demo mode: every page and slot list reads, changes and stores arrive', async () => {
  const def = await loadDef('yamaha-ex5'), { api, read, sim } = demo('yamaha-ex5', def), obj = (k) => def.objects.find((o) => o.key === k);
  for (const o of def.objects) {
    if (o.key === 'drum') { await assert.rejects(read(o), /not a drum voice/); await o.slots.play(api, 2, 127); } // the unit has one voice edit buffer
    const d = await read(o);
    assert.equal(d.length, o.size, o.key);
    assert.match(o.name(d), /\d{3}$/, o.key);
    for (const [bank] of o.slots.banks) { const i = o.key === 'drum' ? 120 : 1, slot = await o.slots.fetch(api, bank, i); assert.equal(slot.length, o.size); if (o.slots.fetchName) assert.ok(await o.slots.fetchName(api, bank, i)); }
  }
  const voice = obj('voice');
  await voice.slots.play(api, 3, 4);
  const d = await read(voice), p = voice.params.find((x) => x.pc && x.section === 'common' && !x.options && x.group !== 'Name' && !x.get && x.max === 127);
  d[p.offset] = 99;
  await api.send(voice.sendParam(p, 99, d, api.ctx));
  assert.equal((await read(voice))[p.offset], 99, p.label);
  await api.send(panelStore(api.ctx, 3, 5, [voice.sendAll.build(voice.setName(Uint8Array.from(d), 'Stored'), api.ctx)].flat(Number(typeof voice.sendAll.build(d, api.ctx)[0] !== 'number'))));
  assert.equal(voice.name(await voice.slots.fetch(api, 3, 5)), 'Stored');
  assert.equal(voice.name(await voice.slots.fetch(api, 2, 5)), 'Demo 006');
  assert.equal(sim.state.storing, false);
});

/** Pages the unit itself answers only in one of its modes, which the page says: the demo unit is in the other one. */
const MODE = /^yamaha-(tg33 multi: No reply|mu[0-9]+ performance: The MU[0-9R]+ does not answer for the performance: it does so only in the sound module mode)/;

/** Pages that may ask before they read: the RX5 sends its memory only from its own panel, so the page says which keys to press. */
const ASKS = /^yamaha-rx5 /;

test('every Yamaha page with a read button gets its answer in demo mode', async () => {
  const bad = [], late = (ms) => new Promise((_, no) => { setTimeout(() => no(new Error(`no end after ${ms / 1000} s`)), ms).unref(); });
  const check = async (id) => {
    const def = await loadDef(id);
    if (!def.simulate) { bad.push(`${id}: no simulator`); return; }
    for (const o of def.objects ?? []) {
      if (!o.fetch && !o.request) continue;
      const { api, read, asked } = demo(id, def);
      if (id === 'yamaha-ex5' && o.key === 'drum') await o.slots.play(api, 2, 127);
      try { const d = await Promise.race([read(o), late(100000)]); if (o.size && d?.length !== o.size) bad.push(`${id} ${o.key}: ${d?.length} bytes, not ${o.size}`); } catch (e) { bad.push(`${id} ${o.key}: ${e.message}`); }
      if (asked.length && !ASKS.test(`${id} `)) bad.push(`${id} ${o.key}: asks "${asked[0]}" before it reads`);
    }
  };
  await Promise.all(DEF_IDS.filter((x) => x.startsWith('yamaha-')).map(check));
  assert.deepEqual(bad.filter((t) => !MODE.test(t)), []);
});
