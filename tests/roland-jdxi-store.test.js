// Storing into the JD-Xi's user memories (js/devices/defs/roland-jdxi-store.js) with its simulator: the risk is accepted each time, a copy is
// kept first, one stream goes out while the port is held, and what was stored is read back. Against the unit's OS: roland-jdxi-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';
import { parseDt1, addrToInt, intToAddr, dt1 } from '../js/core/midi/roland.js';
import { objectApi, asList } from '../js/devices/generic/objects.js';
import { beforeWrite } from '../js/devices/generic/beforewrite.js';
import { GenericContext } from '../js/devices/generic/module.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jdxi.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
const obj = (k) => def.objects.find((o) => o.key === k);
const isWrite = (m) => m[0] === 0xf0 && m[1] === 0x41 && m[7] === 0x12 && addrToInt(Array.from(m.slice(8, 12))) >= T.USER.program.at;

async function unit(answers = {}) {
  const errors = [], saved = [], said = [], questions = [], held = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e.message), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jdxi', model: 'JD-Xi', sysex: '41' }, { ...def, objects: def.objects.map((o) => ({ ...o, autoLoad: false, slots: o.slots && { ...o.slots, autoNames: [] } })) });
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  await g.connect();
  await settle(20);
  const out = [], send = g.transport.send.bind(g.transport);
  g.transport.send = (b, at) => { out.push({ m: Array.from(b), at }); if (isWrite(b)) held.push(!!g.client.hold); if (answers.port) { const r = answers.port(b, send); if (r !== undefined) return; } send(b, at); };
  T.STORE.times.write = 60;
  const api = objectApi(g, obj('program'), {
    toast: (t, kind, _ms, o) => said.push({ t, kind, actions: o?.actions }), confirm: async (title) => { questions.push(title); return answers.confirm?.(title) ?? false; },
    askRisk: async (q) => { questions.push(`${q.title}: ${q.what} ${q.note}`.trim()); return answers.risk ? answers.risk() : 'store'; }, form: async (_t, fields) => answers.form?.(fields) ?? null,
  });
  return { g, api, errors, saved, said, questions, held, out, sim: g.transport.sim, writes: () => out.filter((x) => isWrite(x.m)), done: () => g.destroy() };
}
/** What the unit holds at a memory. */
const holds = (u, kind, i) => T.blocksOf[kind].flatMap((b) => Array.from({ length: b.size }, (_, k) => u.sim.mem.get(T.userAt(kind, i) + b.at + k)));

test('one program into a place: question, copy, one stream while the port is held, read back, Put back', async () => {
  const u = await unit(), o = obj('program'), d = o.init();
  o.setName(d, 'New program');
  const old = holds(u, 'program', 130), build = () => asList(o.slots.store(3, 2, u.api.ctx, d)); // G03
  assert.equal(o.slots.slotLabel(3, 2), 'G03');
  assert.equal(await def.beforeWrite(u.api, build()), true);
  assert.match(u.questions[0], /This replaces User program G03\. Only the program itself/);
  assert.equal(o.slots.store(3, 2, u.api.ctx, d), null, 'the page sends nothing more');
  assert.ok(Array.isArray(o.slots.store(3, 2, u.api.ctx, d)), 'the next store is a new one');
  assert.deepEqual(holds(u, 'program', 130), Array.from(d));
  assert.equal(u.sim.rewrites(), 1);
  assert.ok(u.held.length > 50 && u.held.every(Boolean), 'the port was held for every write');
  for (const { m } of u.writes()) assert.ok(m.length <= T.STORE.piece + 14);
  const at = u.writes().map((x) => x.at);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] < 60, `message ${i} ${at[i] - at[i - 1]} ms after the one before`);
  assert.equal(u.g.client.hold, null);
  assert.equal(u.saved.length, 1);
  assert.match(u.saved[0].name, /Backup of User program G03 "INIT PROGRAM"/);
  assert.equal(u.said.at(-1).kind, 'good');
  assert.match(u.said.at(-1).t, /working memory.*Only a restart proves/);
  // back again: the question comes again
  await u.said.at(-1).actions[0].run();
  assert.equal(u.questions.length, 2);
  assert.match(u.questions[1], /^Put back/);
  assert.deepEqual(holds(u, 'program', 130), old);
  assert.deepEqual(u.errors, []);
  u.done();
});

test('without the accepted risk, or without a copy, nothing goes to the user memory', async () => {
  for (const [what, answers, asked] of [
    ['refused', { risk: () => null }, 1],
    ['the read fails, second question refused', { port: (b) => (b[7] === 0x11 && b[8] === 0x30 ? true : undefined) }, 3],
  ]) {
    const u = await unit(answers), o = obj('program');
    assert.equal(await def.beforeWrite(u.api, asList(o.slots.store(2, 0, u.api.ctx, o.init()))), false, what);
    assert.equal(u.writes().length, 0, what);
    assert.equal(u.questions.length, asked, `${what}: ${u.questions.join(' / ')}`);
    assert.ok(!u.g.client.hold, what);
    u.done();
  }
});

test('everything that plays now goes into one user program, its parts on its own sounds', async () => {
  const u = await unit({ form: () => ({ to: '255' }) });
  u.g.transport.send(dt1(MODEL, 0x10, intToAddr(T.partPick[0].address), [95, 64, 5])); // a preset tone on part 1
  await def.objects[0].actions.find((a) => a.label === 'Store all that plays now').run(u.api);
  assert.deepEqual(u.errors, []);
  const p = holds(u, 'program', 255);
  T.PART.forEach((part, n) => assert.deepEqual(p.slice(part.offset + 6, part.offset + 9), [T.MSB[T.PARTS[n].kind], T.OWN, 0]));
  const text = (kind, i) => String.fromCharCode(...holds(u, kind, i).slice(0, 12)).trim();
  assert.equal(text('digital', 510), T.BANKS.digital[0].known[5].slice(0, 12).trim());
  assert.equal(u.sim.rewrites(), 1, 'one rewrite for all five');
  assert.match(u.questions[0], /This replaces User program H64 and its tones/);
  assert.equal(u.g.slotNames.program.get('3:127').trim(), T.BANKS.program[0].known[0]);
  u.done();
});

test('a Branch Library file: its user memories are stored here, the rest is left for the page; what differs is said', async () => {
  const u = await unit(), msgs = [];
  for (const i of [0, 7]) { const d = obj('digital').init(); obj('digital').setName(d, `Tone ${i}`); msgs.push(...T.writeParts(T.BUILT.digital, d, 0x10, T.userAt('digital', i)).map((m) => Uint8Array.from(m))); }
  const live = Uint8Array.from(dt1(MODEL, 0x10, intToAddr(T.tempAt(2)), [65]));
  for (const m of [...msgs, live]) assert.equal(def.skipOnSend(m), null);
  const list = def.tidySend([...msgs, live]);
  assert.equal(await beforeWrite({ def, ...u.g, get ctx() { return u.g.ctx; }, objectData: u.g.objectData, error: (e) => u.errors.push(e.message) }, obj('program'), []), true, 'nothing to store: no question');
  assert.equal(await def.beforeWrite(u.api, list), true);
  assert.deepEqual(list.map((m) => Array.from(m)), [Array.from(live)]);
  assert.deepEqual(await def.afterSend(), { lost: [], unread: [] });
  assert.equal(u.sim.rewrites(), 1);
  u.done();
  // a message lost on the way
  let n = 0;
  const v = await unit({ port: (b) => (isWrite(b) && ++n === 3 ? true : undefined) });
  const again = def.tidySend([...msgs]); again[1] = Uint8Array.from(dt1(MODEL, 0x10, Array.from(again[1].slice(8, 12)), Array.from(again[1].slice(12, -2), (x) => (x + 1) & 7)));
  assert.equal(await def.beforeWrite(v.api, again), true);
  assert.deepEqual((await def.afterSend()).lost, ['Digital tone 1 of E01']);
  assert.equal(v.said.at(-1).kind, 'bad');
  v.done();
});

test('messages that do not fit a user memory stay blocked; pieces never cut a value', () => {
  const at = (a, n) => def.skipOnSend(dt1(MODEL, 0x10, intToAddr(a), new Array(n).fill(1)));
  assert.equal(at(T.userAt('program', 0), 36), null);
  assert.match(at(T.userAt('program', 0), 37), /does not know/);
  assert.match(at(T.userAt('kit', 3) + 0x90 * 4, 100), /does not know/);
  assert.match(at(T.USER.analog.at + 256 * T.USER.analog.step, 1), /does not know/);
  for (const kind of ['program', 'digital', 'analog', 'kit']) for (const b of T.blocksOf[kind]) {
    const cut = T.STORE.pieces([{ a: T.userAt(kind, 1) + b.at, data: new Array(b.size).fill(0) }]);
    assert.equal(cut.reduce((n, p) => n + p.data.length, 0), b.size);
    for (const p of cut) { assert.ok(p.data.length <= 100); const o = p.a - T.userAt(kind, 1) - b.at; if (o) assert.ok(b.starts.has(o), `${kind} ${b.at} ${o}`); }
  }
});

test('the unit answers again before the longest time ends: only after a silence; then a small notice with Close', async () => {
  const o = obj('program'), small = () => document.body.findAll((e) => e.classList?.contains('toast') && /answers again/.test(e.textContent));
  const run = async (slot, silentMs, answersFirst = 0) => {
    let from = 0, asked = 0;
    const u = await unit({ port: (b) => {
      if (isWrite(b)) { from = performance.now(); asked = 0; return undefined; }
      if (!from || b[7] !== 0x11) return undefined;
      return ++asked > answersFirst && performance.now() - from < silentMs ? true : undefined;
    } });
    Object.assign(T.STORE.times, { write: 9000, strict: true, start: 0, ask: 20, earliest: 0, drain: 0 });
    const t0 = performance.now(), done = def.beforeWrite(u.api, asList(o.slots.store(2, slot, u.api.ctx, o.init())));
    await settle(5);
    assert.equal(small().length, 0, 'no Close before the answers');
    assert.equal(await done, true);
    return { u, ms: performance.now() - t0 };
  };
  const before = { ...T.STORE.times };
  try {
    const a = await run(1, 2500, 3); // three answers from before the rewrite, then silence
    assert.ok(a.ms > 2500 && a.ms < 8000, `${a.ms}`);
    assert.equal(a.u.g.client.hold, null, 'the editor may work again');
    assert.equal(small().length, 1);
    assert.match(small()[0].textContent, /most likely written\. To be safe, leave the power on until the time ends\..* s left.*Close/);
    assert.match(a.u.said.at(-1).t, /when the time ends/);
    small()[0].findAll((e) => e.tagName === 'BUTTON')[0].click();
    assert.equal(small().length, 0);
    a.u.done();
    const b = await run(2, 0); // never silent: the answers prove nothing, the longest time goes by
    assert.ok(b.ms > 9000, `${b.ms}`);
    assert.equal(small().length, 0);
    assert.match(b.u.said.at(-1).t, /switch the JD-Xi off now/);
    b.u.done();
  } finally { for (const k of Object.keys(T.STORE.times)) delete T.STORE.times[k]; Object.assign(T.STORE.times, before); }
});

test('the dialog: "Store" works only with the tick', async () => {
  const u = await unit();
  delete u.api.askRisk;
  const o = obj('program'), run = def.beforeWrite(u.api, asList(o.slots.store(2, 0, u.api.ctx, o.init())));
  await settle(3);
  const box = openDialog();
  assert.match(box.textContent, /up to 13 minutes\. If the power fails in that time, all 256 user programs can be lost/);
  const store = box.findAll((e) => e.tagName === 'BUTTON').find((b) => /Store/.test(b.textContent));
  assert.equal(store.disabled, true);
  const tick = box.findAll((e) => e.tagName === 'INPUT')[0];
  tick.checked = true; tick.dispatchEvent({ type: 'change', target: tick });
  assert.equal(store.disabled, false);
  await answer('Cancel');
  assert.equal(await run, false);
  assert.equal(u.writes().length, 0);
  u.done();
});
