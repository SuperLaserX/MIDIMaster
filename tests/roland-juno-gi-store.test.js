// Storing into the JUNO-Gi's user memories (js/devices/defs/roland-juno-gi-store.js) with its simulator: the risk is accepted each time, a copy
// is kept first, the unit is left alone while it writes, everything is read back. Against the OS: roland-juno-gi-store-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';
import { intToAddr, addrToInt, dt1 } from '../js/core/midi/roland.js';
import { objectApi, asList } from '../js/devices/generic/objects.js';
import { GenericContext } from '../js/devices/generic/module.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-juno-gi.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
const obj = (k) => def.objects.find((o) => o.key === k);
const addr = (m) => addrToInt(Array.from(m.slice(7, 11)));
const isDt = (m) => m[0] === 0xf0 && m[1] === 0x41 && m[6] === 0x12;
const isWrite = (m) => isDt(m) && T.isUserAddress(addr(m));

async function unit(answers = {}) {
  T.reset();
  const errors = [], saved = [], said = [], questions = [], held = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e.message), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-juno-gi', model: 'JUNO-Gi', sysex: '41' }, { ...def, connectTasks: [], objects: def.objects.map((o) => ({ ...o, autoLoad: false, slots: o.slots && { ...o.slots, autoNames: [] } })) });
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  await g.connect();
  await settle(20);
  const out = [], send = g.transport.send.bind(g.transport);
  g.transport.send = (b, at) => { out.push({ m: Array.from(b), at }); if (isWrite(b)) held.push(!!g.client.hold); if (answers.port?.(b, send)) return; send(b, at); };
  T.STORE.times.write = 60;
  const api = objectApi(g, obj('live'), {
    toast: (t, kind, _ms, o) => said.push({ t, kind, actions: o?.actions }), confirm: async (title) => { questions.push(title); return answers.confirm?.(title) ?? false; },
    askRisk: async (q) => { questions.push(`${q.title}: ${q.what} ${q.note}`.trim()); return answers.risk ? answers.risk() : 'store'; },
  });
  return { g, api, errors, saved, said, questions, held, out, sim: g.transport.sim, writes: () => out.filter((x) => isWrite(x.m)), done: () => { g.destroy(); T.reset(); } };
}
/** What the unit holds at a memory, by the editor's own reader. */
const holds = (u, kind, i) => { const got = def.fullDump.find((s) => s.label === T.place(T.userAt(kind, i)).label).bytes(u.api.ctx); return Array.from(obj(kind).fromSyx(u.sim.handle(Uint8Array.from(got)).map((m) => Uint8Array.from(m)))); };

test('a live set into its place: question, copy, one stream, read back, Put back', async () => {
  for (const [bank, i, label] of [[0, 1, 'User live set 002'], [1, 127, 'User live set 256']]) {
    const u = await unit(), o = obj('live'), d = o.init(), at = 128 * bank + i;
    o.setName(d, 'New sound');
    const old = holds(u, 'live', at);
    assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(bank, i, u.api.ctx, d))), true);
    assert.ok(u.questions[0].includes(`This replaces ${label}.`), u.questions[0]);
    assert.match(u.questions[0], /Edits on the PCM tone and Rhythm set pages are not stored/);
    assert.equal(o.slots.store(bank, i, u.api.ctx, d), null, 'the page sends nothing more');
    assert.deepEqual(holds(u, 'live', at), Array.from(d));
    assert.ok(u.held.length && u.held.every(Boolean), 'the port was held for every write');
    for (const { m } of u.writes()) assert.ok(m.length <= T.STORE.piece + 13);
    assert.equal(u.saved.length, 1);
    assert.ok(u.saved[0].name.startsWith(`Backup of ${label}`));
    assert.match(u.said.at(-1).t, /working memory.*Only a restart proves/);
    await u.said.at(-1).actions[0].run();
    assert.match(u.questions[1], /^Put back/);
    assert.deepEqual(holds(u, 'live', at), old);
    assert.deepEqual(u.errors, []);
    u.done();
  }
});

test('refused, or no copy: nothing goes out', async () => {
  const o = obj('live');
  for (const answers of [{ risk: () => null }, { port: (b) => b[0] === 0xf0 && b[6] === 0x11 && T.isUserAddress(addr(b)) }]) {
    const u = await unit(answers);
    assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(1, 0, u.api.ctx, o.init()))), false);
    assert.deepEqual([u.writes().length, u.g.client.hold ?? null], [0, null]);
    u.done();
  }
});

test('just switched on: the copy waits until the unit has loaded its last live set; a silent unit gets nothing', async () => {
  const o = obj('live'), u = await unit(), msgs = () => asList(o.slots.store(1, 0, u.api.ctx, o.init()));
  u.g.demo = false; T.STORE.times.loadStep = 5; T.STORE.times.loadWait = 1e6;
  let asked = 0;
  const real = u.g.client.request.bind(u.g.client);
  u.g.client.request = async (bytes, how) => { if (addr(bytes) === T.userAt('live', 255) && ++asked === 3) u.sim.handle(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt('live', 255)), Array.from('My Last Live Set', (c) => c.charCodeAt(0))))); return real(bytes, how); };
  u.api.askRisk = async () => { assert.equal(asked, 3); return null; };
  assert.equal(await def.beforeWrite(u.api, msgs()), false);
  assert.match(u.said[0].t, /waits up to a minute/);
  u.done();
  const v = await unit();
  v.g.client.request = async () => { throw new Error('no answer'); };
  assert.equal(await def.beforeWrite(v.api, msgs()), false);
  assert.deepEqual([v.questions.length, v.writes().length], [0, 0]);
  assert.match(v.said[0].t, /does not answer/);
  v.done();
});

test('a file with stored live sets is stored here, the rest is left for the page; stored studio sets never go', async () => {
  const u = await unit(), msgs = [], live = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.SYSTEM + 0x20), [65]));
  for (const i of [0, 7]) { const d = obj('live').init(); obj('live').setName(d, `Set ${i}`); msgs.push(...asList(obj('live').slots.store(0, i, u.api.ctx, d)).map((m) => Uint8Array.from(m))); }
  const studio = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt('studio', 2)), [65]));
  const list = def.tidySend([...msgs, studio, live]);
  assert.equal(list.length, msgs.length + 1);
  assert.equal(await def.beforeWrite(u.api, list), true);
  assert.deepEqual(list.map((m) => Array.from(m)), [Array.from(live)]);
  assert.deepEqual(await def.afterSend(), { lost: [], unread: [] });
  assert.equal(obj('live').name(holds(u, 'live', 7)).trim(), 'Set 7');
  u.done();
});

test('pieces never cut a value; the question names the time and the risk, "Store" works only with the tick', async () => {
  for (const b of T.blocksOf.live) {
    const cut = T.STORE.pieces([{ a: T.userAt('live', 1) + b.at, data: new Array(b.size).fill(0) }]);
    assert.equal(cut.reduce((n, p) => n + p.data.length, 0), b.size);
    for (const p of cut) { assert.ok(p.data.length <= 100); const o = p.a - T.userAt('live', 1) - b.at; if (o) assert.ok(b.starts.has(o), `${b.at} ${o}`); }
  }
  const u = await unit(), o = obj('live');
  delete u.api.askRisk;
  const run = def.beforeWrite(u.api, asList(o.slots.store(1, 0, u.api.ctx, o.init())));
  for (let i = 0; i < 100 && !openDialog(); i++) await settle(1);
  const box = openDialog();
  assert.match(box.textContent, /up to 3 minutes\. If the power fails in that time, all 256 user live sets can be lost/);
  assert.equal(box.findAll((e) => e.tagName === 'BUTTON').find((b) => /Store/.test(b.textContent)).disabled, true);
  await answer('Cancel');
  assert.equal(await run, false);
  assert.equal(u.writes().length, 0);
  u.done();
});
