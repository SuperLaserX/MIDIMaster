// Storing into the user memories of the INTEGRA-7 and the AE-10 (js/devices/defs/roland-user-store.js) with their simulators: the risk is accepted each
// time, a copy is kept first, everything is read back before the save and after it, Put back. Against the OS: sn-store-emu.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, openDialog } from './fakedom.js';
import { parseDt1, intToAddr, addrToInt, dt1 } from '../../js/core/midi/roland.js';
import { objectApi, asList } from '../../js/devices/generic/objects.js';
import { GenericContext } from '../../js/devices/generic/module.js';

/** places: [kind, bank, number, memory] of the lists; time: the longest one, as the question says it. */
export function snStoreTests({ id, model, def, T, MODEL, places, time }) {
  let restore;
  before(() => { restore = installFakeDom(); });
  after(() => restore());
  const CMD = 3 + MODEL.length, obj = (k) => def.objects.find((o) => o.key === k), PCM = T.BANKS.pcm.findIndex((b) => b.user !== undefined);
  const at = (m) => (m[0] === 0xf0 && m[1] === 0x41 ? addrToInt(Array.from(m.slice(CMD + 1, CMD + 5))) : -1);
  const isWrite = (m) => m[CMD] === 0x12 && T.isUserAddress(at(m)), isSave = (m) => m[CMD] === 0x12 && at(m) === T.SAVE_AT;
  async function unit(answers = {}) {
    T.reset();
    const errors = [], saved = [], said = [], questions = [], held = [], out = [];
    const host = {
      demo: true, transport: null, useTransport(tr) { this.transport = tr; }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved },
      settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
      setBusy() {}, error: (e) => errors.push(e.message), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
    };
    const g = new GenericContext(host, { id, model, sysex: '41' }, { ...def, connectTasks: [], objects: def.objects.map((o) => ({ ...o, autoLoad: false, slots: o.slots && { ...o.slots, autoNames: [] } })) });
    g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
    await g.connect(); await settle(20);
    const send = g.transport.send.bind(g.transport);
    g.transport.send = (b, when) => { out.push(Array.from(b)); if (isWrite(b) || isSave(b)) held.push(!!g.client.hold); if (answers.port?.(b)) return; send(b, when); };
    T.STORE.times.write = 60;
    const api = objectApi(g, obj('pcm'), {
      toast: (t, kind, _ms, o) => said.push({ t, kind, actions: o?.actions }), confirm: async () => false,
      askRisk: async (q) => { questions.push(`${q.title}: ${q.what} ${q.note}`.trim()); return answers.risk ? answers.risk() : 'store'; },
    });
    return { g, api, errors, saved, said, questions, held, out, sim: g.transport.sim, writes: () => out.filter(isWrite), done: () => { g.destroy(); T.reset(); } };
  }
  /** What the unit holds at a memory, by the editor's own reader. */
  const holds = (u, kind, i) => Array.from(obj(kind).fromSyx(u.sim.handle(Uint8Array.from(def.fullDump.find((s) => s.label === T.place(T.userAt(kind, i)).label).bytes(u.api.ctx))).map((m) => Uint8Array.from(m))));

  test(`${model}: a sound of each kind into its place: question, copy, read back, save, Put back`, async () => {
    for (const [kind, bank, i, n] of places) {
      const u = await unit(), o = obj(kind), d = o.init(), { label } = T.place(T.userAt(kind, n));
      o.setName(d, 'New sound');
      const old = holds(u, kind, n);
      assert.ok(o.slots.writable(bank)); assert.match(o.slots.storeQuestion(bank, i), /The next question tells the risk/);
      assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(bank, i, u.api.ctx, d))), true, kind);
      assert.ok(u.questions[0].includes(`This replaces ${label}.`), u.questions[0]);
      assert.equal(/Only the studio set/.test(u.questions[0]), kind === 'studio');
      assert.equal(o.slots.store(bank, i, u.api.ctx, d), null, 'the page sends nothing more');
      assert.deepEqual(holds(u, kind, n), Array.from(d), kind);
      assert.equal(u.sim.saves(), 1);
      assert.ok(u.held.every(Boolean), 'the port was held for every write');
      const save = u.out.findIndex(isSave), last = u.out.findLastIndex(isWrite);
      assert.ok(last < save && u.out.slice(last, save).some((m) => m[CMD] === 0x11 && T.isUserAddress(at(m))), 'read back before the save');
      assert.deepEqual([u.saved.length, u.saved[0].name.startsWith(`Backup of ${label}`)], [1, true]);
      assert.match(u.said.at(-1).t, /working memory.*Only a restart proves/);
      await u.said.at(-1).actions[0].run();
      assert.match(u.questions[1], /^Put back/);
      assert.deepEqual([holds(u, kind, n), u.sim.saves(), u.errors], [old, 2, []], kind);
      u.done();
    }
    for (const o of def.objects.filter((x) => x.slots)) { assert.ok(o.actions.includes(T.STORE.putBack), o.key); for (const [bank] of o.slots.banks({})) assert.equal(o.slots.writable(bank), T.BANKS[o.key][bank].user !== undefined, `${o.key} ${bank}`); }
  });

  test(`${model}: refused, or no copy: nothing goes out. A message that did not arrive: the old sound goes back, no save`, async () => {
    const o = obj('pcm'), msgs = (u) => asList(o.slots.store(PCM, 0, u.api.ctx, o.init()));
    for (const answers of [{ risk: () => null }, { port: (b) => b[CMD] === 0x11 && T.isUserAddress(at(b)) }]) {
      const u = await unit(answers);
      assert.equal(await def.beforeWrite(u.api, msgs(u)), false);
      assert.deepEqual([u.writes().length, u.out.filter(isSave).length, u.g.client.hold ?? null], [0, 0, null]);
      u.done();
    }
    let n = 0;
    const u = await unit({ port: (b) => isWrite(b) && ++n === 2 }), old = holds(u, 'pcm', 0), d = Uint8Array.from(old); d[100] ^= 1; d[101] ^= 1; for (let i = 20; i < 700; i++) d[i] = old[i] ^ 1;
    assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(PCM, 0, u.api.ctx, d))), false);
    assert.deepEqual([u.out.filter(isSave).length, u.sim.saves(), holds(u, 'pcm', 0)], [0, 0, old]);
    assert.match(u.said.at(-1).t, /Nothing was stored/);
    u.done();
  });

  test(`${model}: a file with stored sounds asks first, the rest is left for the page; the save command and damaged messages of a file never go out`, async () => {
    const u = await unit(), live = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.STUDIO), [65])), save = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.SAVE_AT), [1])), msgs = [];
    for (const i of [0, 7]) { const d = obj('pcm').init(); obj('pcm').setName(d, `Tone ${i}`); msgs.push(...asList(obj('pcm').slots.store(PCM, i, u.api.ctx, d)).map((m) => Uint8Array.from(m))); }
    const damaged = msgs.slice(0, 2).map((m) => { const b = m.slice(); b[b.length - 2] ^= 1; return b; });
    for (const m of damaged) assert.match(def.skipOnSend(m), /damaged/);
    assert.match(def.skipOnSend(save), /user memory/);
    assert.match(def.skipOnSend(Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.userAt('pcm', 0) + 0x7f), [0]))), /does not know/);
    const list = def.tidySend([save, ...damaged, ...msgs, live]);
    assert.equal(list.length, msgs.length + 1);
    assert.equal(await def.beforeWrite(u.api, list), true);
    assert.equal(u.questions.length, 1);
    assert.deepEqual(list.map((m) => Array.from(m)), [Array.from(live)]);
    assert.deepEqual([u.sim.saves(), obj('pcm').name(holds(u, 'pcm', 7)).trim()], [1, 'Tone 7']);
    u.done();
  });

  test(`${model}: pieces never cut a value; the question names the time and the risk, "Store" works only with the tick`, async () => {
    for (const kind of ['studio', ...T.KINDS]) for (const b of T.blocksOf[kind]) {
      const cut = T.STORE.pieces([{ a: T.userAt(kind, 1) + b.at, data: new Array(b.size).fill(0) }]);
      assert.equal(cut.reduce((n, p) => n + p.data.length, 0), b.size);
      for (const p of cut) { assert.ok(p.data.length <= 100); const o = p.a - T.userAt(kind, 1) - b.at; if (o) assert.ok(b.starts.has(o), `${kind} ${b.at} ${o}`); }
    }
    const u = await unit(), o = obj('pcm');
    delete u.api.askRisk;
    const run = def.beforeWrite(u.api, asList(o.slots.store(PCM, 0, u.api.ctx, o.init())));
    await settle(3);
    const box = openDialog();
    assert.ok(box.textContent.includes(`up to ${time} minutes. If the power fails in that time, all stored studio sets, tones and drum kits can be lost.`), box.textContent);
    assert.equal(box.findAll((e) => e.tagName === 'BUTTON').find((b) => /Store/.test(b.textContent)).disabled, true);
    await answer('Cancel');
    assert.equal(await run, false);
    assert.equal(u.writes().length, 0);
    u.done();
  });
}
