// Storing into the user memories of the JUPITER-80 and the JUPITER-50 (js/devices/defs/roland-jupiter80-store.js) with their simulator: the risk is
// accepted each time, a copy is kept first, the unit's librarian mode is opened, everything is read back before the save and after it. Against the
// OS: jupiter-emu-store.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, openDialog } from './fakedom.js';
import { intToAddr, addrToInt, dt1 } from '../../js/core/midi/roland.js';
import { objectApi, asList } from '../../js/devices/generic/objects.js';
import { GenericContext } from '../../js/devices/generic/module.js';
import { MODE_AT } from '../../js/devices/defs/roland-jupiter80-store.js';

export function storeSimTests(U) {
  const { N, def, T, MODEL } = U;
  let restore;
  before(() => { restore = installFakeDom(); });
  after(() => restore());
  const obj = (k) => def.objects.find((o) => o.key === k);
  const addr = (m) => addrToInt(Array.from(m.slice(7, 11)));
  const isDt = (m) => m[0] === 0xf0 && m[1] === 0x41 && m[6] === 0x12;
  const isMode = (m) => isDt(m) && addr(m) === addrToInt(MODE_AT);
  const isWrite = (m) => isDt(m) && T.isUserAddress(addr(m));

  async function unit(answers = {}) {
    T.reset();
    const errors = [], saved = [], said = [], questions = [], held = [];
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved },
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => errors.push(e.message), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const g = new GenericContext(host, { id: U.id, model: U.N, sysex: '41' }, { ...def, connectTasks: [], objects: def.objects.map((o) => ({ ...o, autoLoad: false, slots: o.slots && { ...o.slots, autoNames: [] } })) });
    g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
    await g.connect();
    await settle(20);
    const out = [], send = g.transport.send.bind(g.transport);
    g.transport.send = (b, at) => { out.push({ m: Array.from(b), at }); if (isWrite(b) || isMode(b)) held.push(!!g.client.hold); if (answers.port?.(b, send)) return; send(b, at); };
    T.STORE.times.write = 60;
    const api = objectApi(g, obj('tone'), {
      toast: (t, kind, _ms, o) => said.push({ t, kind, actions: o?.actions }), confirm: async (title) => { questions.push(title); return answers.confirm?.(title) ?? false; },
      askRisk: async (q) => { questions.push(`${q.title}: ${q.what} ${q.note}`.trim()); return answers.risk ? answers.risk() : 'store'; },
    });
    return { g, api, errors, saved, said, questions, held, out, sim: g.transport.sim, writes: () => out.filter((x) => isWrite(x.m)), mode: () => out.filter((x) => isMode(x.m)).map((x) => x.m[11]), done: () => { g.destroy(); T.reset(); } };
  }
  /** What the unit holds at a memory, by the editor's own reader. */
  const holds = (u, kind, i) => { const got = def.fullDump.find((s) => s.label === T.place(T.userAt(kind, i)).label).bytes(u.api.ctx); return Array.from(obj(kind).fromSyx(u.sim.handle(Uint8Array.from(got)).map((m) => Uint8Array.from(m)))); };

  test(`${N}: a sound of each kind into its place: question, copy, librarian mode, read back, save, Put back`, async () => {
    for (const [kind, bank, i, label] of [['tone', 15, 127, 'Stored SN synth tone 2048'], ['liveset', 0, 1, 'Stored Live set 0002'], ['registration', 1, 0, 'Stored Registration 129']]) {
      const u = await unit(), o = obj(kind), d = o.init(), at = 128 * bank + i;
      o.setName(d, 'New sound');
      const old = holds(u, kind, at);
      assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(bank, i, u.api.ctx, d))), true, kind);
      assert.ok(u.questions[0].includes(`This replaces ${label}.`), u.questions[0]);
      assert.equal(/Only the/.test(u.questions[0]), kind !== 'tone');
      assert.equal(o.slots.store(bank, i, u.api.ctx, d), null, 'the page sends nothing more');
      assert.deepEqual(holds(u, kind, at), Array.from(d), kind);
      assert.deepEqual([u.mode(), u.sim.saves(), u.sim.isOpen()], [[0, 1], 1, false], kind);
      assert.ok(u.held.every(Boolean), 'the port was held for every write');
      for (const { m } of u.writes()) assert.ok(m.length <= T.STORE.piece + 13);
      const seen = u.out.map((x) => x.m), save = seen.findIndex((m) => isMode(m) && m[11] === 1), last = seen.findLastIndex(isWrite);
      assert.ok(last < save && seen.slice(last, save).some((m) => m[6] === 0x11 && T.isUserAddress(addr(m))), 'read back before the save');
      assert.equal(u.saved.length, 1);
      assert.ok(u.saved[0].name.startsWith(`Backup of ${label}`));
      assert.match(u.said.at(-1).t, /working memory.*Only a restart proves/);
      await u.said.at(-1).actions[0].run();
      assert.match(u.questions[1], /^Put back/);
      assert.deepEqual(holds(u, kind, at), old, kind);
      assert.equal(u.sim.saves(), 2);
      assert.deepEqual(u.errors, []);
      u.done();
    }
  });

  test(`${N}: a rewrite too short to be noticed: steady answers end the wait, not the longest time`, async () => {
    const u = await unit(), was = { ...T.STORE.times };
    Object.assign(T.STORE.times, { write: 60000, strict: true, start: 0, ask: 20, step: 5, earliest: 50, calm: 300, drain: 0 });
    const t0 = performance.now(), r = await T.STORE.store(u.api, T.STORE.writesOf(T.place(T.userAt('tone', 3)), obj('tone').init()), { title: '', what: '' }), ms = performance.now() - t0;
    assert.deepEqual([r, u.errors], [{ done: true, differ: [] }, []]);
    assert.ok(ms > 300 && ms < 20000, `${ms} ms`);
    Object.assign(T.STORE.times, was); u.done();
  });
  test(`${N}: refused, or no copy: nothing goes out. A message that did not arrive: the old sound goes back and nothing is saved`, async () => {
    const o = obj('tone'), msgs = (u) => asList(o.slots.store(2, 0, u.api.ctx, o.setName(o.init(), 'Lost') ?? o.init()));
    for (const answers of [{ risk: () => null }, { port: (b) => b[6] === 0x11 && T.isUserAddress(addr(b)) }]) {
      const u = await unit(answers);
      assert.equal(await def.beforeWrite(u.api, msgs(u)), false);
      assert.deepEqual([u.writes().length, u.mode(), u.g.client.hold ?? null], [0, [], null]);
      u.done();
    }
    let n = 0;
    const u = await unit({ port: (b) => isWrite(b) && ++n === 2 }), old = holds(u, 'tone', 256), d = Uint8Array.from(old, (v, i) => (i > 12 && i < 500 ? v ^ 1 : v));
    assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(2, 0, u.api.ctx, d))), false);
    assert.deepEqual([u.mode(), u.sim.saves(), u.sim.isOpen()], [[0, 2], 0, false]);
    assert.deepEqual(holds(u, 'tone', 256), old);
    assert.match(u.said.at(-1).t, /Nothing was stored: Stored SN synth tone 0257/);
    u.done();
  });

  test(`${N}: a file with stored sounds is stored here, the rest is left for the page`, async () => {
    const u = await unit(), msgs = [], live = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.SYSTEM + 12), [65]));
    for (const i of [0, 7]) { const d = obj('tone').init(); obj('tone').setName(d, `Tone ${i}`); msgs.push(...asList(obj('tone').slots.store(0, i, u.api.ctx, d)).map((m) => Uint8Array.from(m))); }
    const list = def.tidySend([...msgs, live]);
    assert.equal(list.length, msgs.length + 1);
    assert.equal(await def.beforeWrite(u.api, list), true);
    assert.deepEqual(list.map((m) => Array.from(m)), [Array.from(live)]);
    assert.deepEqual(await def.afterSend(), { lost: [], unread: [] });
    assert.deepEqual([u.sim.saves(), obj('tone').name(holds(u, 'tone', 7)).trim()], [1, 'Tone 7']);
    u.done();
  });

  test(`${N}: pieces never cut a value; the question names the time and the risk, "Store" works only with the tick`, async () => {
    for (const kind of T.KINDS) for (const b of T.blocksOf[kind]) {
      const cut = T.STORE.pieces([{ a: T.userAt(kind, 1) + b.at, data: new Array(b.size).fill(0) }]);
      assert.equal(cut.reduce((n, p) => n + p.data.length, 0), b.size);
      for (const p of cut) { assert.ok(p.data.length <= 100); const o = p.a - T.userAt(kind, 1) - b.at; if (o) assert.ok(b.starts.has(o), `${kind} ${b.at} ${o}`); }
    }
    const u = await unit(), o = obj('tone');
    delete u.api.askRisk;
    const run = def.beforeWrite(u.api, asList(o.slots.store(2, 0, u.api.ctx, o.init())));
    await settle(3);
    const box = openDialog();
    assert.match(box.textContent, new RegExp(`up to ${U.minutes} minutes\\. If the power fails in that time, all stored live sets, tones and registrations can be lost`));
    assert.equal(box.findAll((e) => e.tagName === 'BUTTON').find((b) => /Store/.test(b.textContent)).disabled, true);
    await answer('Cancel');
    assert.equal(await run, false);
    assert.equal(u.writes().length, 0);
    u.done();
  });
}
