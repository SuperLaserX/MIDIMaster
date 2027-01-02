// Roland TD-7 that answers no request: its Bulk Dump, started on the panel, goes into the lists and pages; before it, an error says how to start it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/roland-td7.js';
import * as P from '../js/devices/defs/roland-td7-model.js';
import { GenericContext } from '../js/devices/generic/module.js';
import { objectApi, loadObject } from '../js/devices/generic/objects.js';
import { startCapture } from '../js/devices/generic/dumpjob.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { Emitter } from '../js/core/emitter.js';
import { writeShown } from '../js/core/model/memmap.js';
import { installFakeDom } from './helpers/fakedom.js';

installFakeDom();
const { M } = P, { W, U } = _test, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), object = (key) => def.objects.find((o) => o.key === key);
/** A TD-7 on a cable. answers: false: it takes messages and sends nothing by itself. */
function open({ answers = false } = {}) {
  const S = def.simulate(), port = new Emitter(), saved = []; let on = answers;
  const come = (raw) => { const data = Uint8Array.from(raw); port.emit('traffic', { dir: 'in', data }); port.emit('sysex', data); };
  Object.assign(port, { input: { name: 'in' }, output: { name: 'out' }, connected: true, access: {}, requests: 0, send(b) { const data = Uint8Array.from(b); port.emit('traffic', { dir: 'out', data }); if (M.isRequest(data)) port.requests++; const r = S.handle(data); if (on) (r ?? []).forEach((m) => queueMicrotask(() => come(m))); } });
  const host = { demo: false, transport: port, useTransport() {}, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 800, bytesPerSecond: 3125 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { async put(e) { saved.push(e); return 1; }, async list() { return []; } }, setBusy() {}, error() {}, setStatus() {}, setOnline() {}, shell: { real: port } };
  const g = new GenericContext(host, { id: 'roland-td-7', model: 'TD-7' }, def); g.client.gapAfterFn = null; g.client.s.minGap = 0;
  const ask = g.client.request.bind(g.client); g.client.request = (b, o = {}) => ask(b, { ...o, timeout: 30 }); // (the test does not wait 2 s for each answer)
  def.opened(g);
  return { S, g, port, come, saved, api: (key) => objectApi(g, object(key)), answer: (v) => { on = v; } };
}
/** The dump of all, one message for each block; halves: each block in two messages. */
function bulk(own, { halves = false } = {}) {
  const out = [];
  for (const key of ['setup', 'pfm', 'chain', 'patch', 'inst']) own[key].forEach((d, n) => { for (const m of M.messages(key, n, d, 0x10)) {
    const b = m.slice(M.HEAD + 1, -2), k = halves ? (b.length - 4) >> 1 : 0; if (!k) { out.push(m); continue; }
    out.push(M.message(0x10, 0x12, b.slice(0, 4 + k)), M.message(0x10, 0x12, [b[0], b[1], b[2], b[3] + k, ...b.slice(4 + k)]));
  } });
  return [...out, M.message(0x10, 0x12, [5, 0, 0, 0, 1, 2, 3])];
}

test('TD-7 without answers: the error names Bulk Dump and its steps, for pages, names and settings', async () => {
  const u = open();
  for (const run of [() => object('patch').slots.fetch(u.api('patch'), 0, 3), () => object('patch').slots.fetchName(u.api('patch'), 0, 3), () => object('inst').slots.fetchName(u.api('inst'), 0, 3), () => loadObject(u.g, object('setup'))]) await assert.rejects(run, /TD-7 did not answer\. Start Bulk Dump on the TD-7: .*SYSTEM.*MIDI.*Bulk Dump.*ALL.*ENTER/);
  u.g.destroy();
});

for (const halves of [false, true]) test(`TD-7: a dump started on its panel fills the lists and pages${halves ? ' (blocks in two messages)' : ''}`, async () => {
  const u = open(), { own } = { own: u.S.state.memory }; await assert.rejects(() => loadObject(u.g, object('setup')));
  own.setup[0][P.CTRL_CH] = 4; own.patch[7][0] = 99;
  for (const m of bulk(own, { halves })) u.come(m); await wait(700);
  for (const key of ['setup', 'pfm', 'chain']) assert.deepEqual([...u.g.objectData[key]], [...own[key][0]], key);
  assert.equal(u.g.slotNames.patch.get('0:7'), 'Demo8'); assert.equal(u.g.slotNames.patch.size, 32); assert.equal(u.g.slotNames.inst.size, 512);
  assert.deepEqual([...object('patch').slots.recall(0, 7, u.g.ctx)], [0xc4, 99], 'the program number and channel of the dump');
  const asked = u.port.requests;
  for (const n of [0, 7, 31]) assert.deepEqual([...await object('patch').slots.fetch(u.api('patch'), 0, n)], [...own.patch[n]]);
  assert.deepEqual([...await object('inst').slots.fetch(u.api('inst'), 0, 511)], [...own.inst[511]]); assert.equal(await object('patch').slots.fetchName(u.api('patch'), 0, 2), 'Demo3');
  assert.equal(u.port.requests, asked, 'a unit that does not answer is not asked again');
  u.g.destroy();
});

test('TD-7: a change after the dump goes out, and the page opened again has it; a later dump updates the open page', async () => {
  const u = open(), own = u.S.state.memory, o = object('patch'); await assert.rejects(() => o.slots.fetch(u.api('patch'), 0, 5));
  for (const m of bulk(own)) u.come(m); await wait(400);
  const d = await loadObject(u.g, { ...o, fetch: (api) => o.slots.fetch(api, 0, 5) }), p = o.params.find((x) => x.key === 'n36.ap'), was = d.slice(), next = d.slice(); writeShown(next, p, 5, u.g.ctx);
  for (const m of [o.sendParam(p, 5, next, u.g.ctx, was)].flat()) u.port.send(m);
  assert.deepEqual([...own.patch[5]], [...next], 'in the unit'); assert.deepEqual([...await o.slots.fetch(u.api('patch'), 0, 5)], [...next], 'read again');
  u.g.setObjectData('patch', next); own.patch[5][2] = 65; for (const m of bulk(own)) u.come(m); await wait(400);
  assert.deepEqual([...u.g.objectData.patch], [...own.patch[5]]); assert.equal(o.badge(u.g).kind, 'live');
  const mine = u.g.objectData.patch.slice(); mine[3] = 66; u.g.setObjectData('patch', mine); own.patch[5][4] = 67; for (const m of bulk(own)) u.come(m); await wait(400);
  assert.deepEqual([...u.g.objectData.patch], [...mine], 'a sound that is only here stays'); assert.equal(o.badge(u.g).kind, 'warn');
  u.g.destroy();
});

test('TD-7: a unit that answers is asked; a new connection asks again; other failures are told as they are', async () => {
  const u = open({ answers: true }), own = u.S.state.memory;
  assert.deepEqual([...await object('patch').slots.fetch(u.api('patch'), 0, 1)], [...own.patch[1]]); own.patch[1][5] = 70;
  assert.equal((await object('patch').slots.fetch(u.api('patch'), 0, 1))[5], 70);
  u.answer(false); assert.equal((await object('patch').slots.fetch(u.api('patch'), 0, 1))[5], 70, 'as seen last'); const n = u.port.requests;
  u.answer(true); own.patch[1][5] = 71; assert.equal((await object('patch').slots.fetch(u.api('patch'), 0, 1))[5], 70); assert.equal(u.port.requests, n);
  u.port.emit('connection', {}); assert.equal((await object('patch').slots.fetch(u.api('patch'), 0, 1))[5], 71);
  assert.throws(() => W.instead(u.g, 'patch', 1, Object.assign(new Error('cancelled'), { cancelled: true })), /^Error: cancelled/); assert.throws(() => W.instead(u.g, 'patch', 1, new Error('The recording runs')), /recording/);
  u.g.destroy();
});

test('TD-7: the recorded dump is one entry with every object and the sequences', async () => {
  const u = open(); startCapture(u.g, { name: 'Complete dump', quiet: 100 }); const { job } = u.g;
  for (const m of bulk(u.S.state.memory)) u.come(m); await job.finished; await wait(400);
  assert.equal(u.saved.length, 1); const items = def.libraryItems(splitSysex(u.saved[0].bytes)); assert.equal(items.length, 1 + 3 + 512 + 32);
  assert.equal(items.filter((x) => x.object === null).length, 1); assert.equal(u.g.slotNames.patch?.size ?? 0, 32);
  u.g.destroy();
});
