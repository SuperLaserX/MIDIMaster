// The Roland GAIA SH-01 editor (roland-gaia.js, roland-gaia-file.js) with its simulator: connecting, patches, files, the translator, the store with its question.
// What the unit's own OS does with the messages: tests/roland-gaia-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { envelopeShape } from '../js/core/ui/envgraph.js';
import { objectApi, asList } from '../js/devices/generic/objects.js';
import { GenericContext } from '../js/devices/generic/module.js';
import * as FW from '../js/devices/defs/roland-gaia-fw.js';
import * as F from '../js/devices/defs/roland-gaia-file.js';
import def, { _test as T, MODEL, DO } from '../js/devices/defs/roland-gaia.js';
import { step } from './helpers/random.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());
const patch = def.objects[0], system = def.objects[1], addr = (m) => addrToInt(Array.from(m.slice(7, 11)));
const isDt = (m) => m[0] === 0xf0 && m[1] === 0x41 && m[6] === 0x12, isWrite = (m) => isDt(m) && T.isUserAddress(addr(m)), isSave = (m) => isDt(m) && addr(m) === DO.store;
let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const now = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, { names: {} }) } : p; return q.hidden || q.readOnly ? null : q; };
function fill(o) {
  const d = o.init();
  for (const p of [...o.params.filter((x) => x.fx), ...o.params.filter((x) => !x.fx)]) { const q = now(p, d); if (!q || p.picker || p.program || p.kind === 'char') continue; writeParam(d, { ...q, dynamic: undefined, options: undefined }, q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1)); p.after?.(d, p.read(d)); }
  return d;
}

async function unit(answers = {}) {
  const errors = [], saved = [], said = [], questions = [], out = [], files = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, library: { put: async (e) => { saved.push(e); return saved.length; }, list: async () => saved },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e.message), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-gaia-sh01', model: 'GAIA SH-01', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  const loaded = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await loaded; await settle(20);
  g.client.setSettings({ minGap: 0 }); g.client.gapAfterFn = null;
  const send = g.transport.send.bind(g.transport);
  g.transport.send = (b, at) => { out.push(Array.from(b)); if (answers.port?.(b)) return; send(b, at); };
  Object.assign(T.STORE.times, { write: 60 });
  const api = Object.assign(objectApi(g, patch), {
    toast: (t, kind, _ms, o) => said.push({ t, kind, actions: o?.actions }), confirm: async (title) => { questions.push(title); return answers.confirm?.(title) ?? true; }, form: async () => answers.form,
    askRisk: async (q) => { questions.push(`${q.title}: ${q.what} ${q.note}`.trim()); return answers.risk ? answers.risk() : 'store'; }, download: (d, name) => files.push([name, d]), pickFiles: async () => (answers.file ? [{ arrayBuffer: async () => answers.file.buffer }] : []),
  });
  return { g, api, errors, saved, said, questions, out, files, sim: g.transport.sim, done: () => g.destroy() };
}
const holds = (u, i) => patch.fromSyx(u.sim.handle(rq1(MODEL, 0x10, intToAddr(T.userAt(i)), T.WHOLE)).map((m) => Uint8Array.from(m)));

test('connecting reads the patch; every value starts in its range and has a text', async () => {
  const u = await unit();
  assert.deepEqual([u.errors, [...u.g.loadedKeys], patch.name(u.g.ctx.data.patch).trim()], [[], ['patch'], 'INIT PATCH']);
  assert.deepEqual([patch.size, system.size, F.PATCH], [61 + 3 * 62 + 129 + 3 * 81 + 8 + 16 * 66, 110, patch.size]);
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) { const q = now(p, d); if (!q || p.picker || p.program) continue; const v = p.read(d); assert.ok(v >= q.min && v <= q.max, `${p.section} ${p.label} ${v}`); if (q.options) assert.ok(q.options.some(([x]) => x === v), p.label); } }
  u.done();
});

test('effects: a type shows its own values and starts with the first ones; synced times take the place of the rate and the time', () => {
  const d = patch.init(), type = patch.params.find((p) => p.fx === 'flanger'), shown = () => patch.params.filter((p) => p.block === 'flanger' && !p.fx).map((p) => now(p, d)).filter(Boolean).map((q) => [q.label, readParam(d, { ...q, options: undefined })]);
  assert.deepEqual(shown(), []);
  d[type.offset] = 3; type.after(d, 3);
  assert.deepEqual(shown(), [['Level', 127], ['Pitch', 7], ['Detune', 1]]);
  const sent = asList(type.send(3, { deviceId: 16 }, d)); assert.deepEqual(sent.map(addr).map((a) => a - T.TEMP), [0x300, 0x301]);
  for (const [on, block, a, b] of [['Delay Tempo Sync', 'delay', 1, 2]]) { const dt = patch.params.find((p) => p.fx === block); d[dt.offset] = 1; dt.after(d, 1); const sync = patch.params.find((p) => p.plain === on), [t, s] = [a, b].map((k) => patch.params.find((p) => p.block === block && p.fxSlot === k)); assert.ok(now(t, d) && !now(s, d)); d[sync.offset] = 1; assert.ok(!now(t, d)); assert.equal(now(s, d).label, 'Time'); }
  const rate = T.P('LFO Rate', 't1'), note = T.P('LFO Tempo Sync Note', 't1'); assert.ok(now(rate, d) && !now(note, d)); d[T.P('LFO Tempo Sync Switch', 't1').offset] = 1; assert.ok(!now(rate, d) && now(note, d));
});

test('envelope graphs: the filter and the amplifier draw their shape, on the units of the same generation too', async () => {
  for (const [id, k, s] of [['gaia', 'patch', 't0'], ['jdxi', 'digital', 't0'], ['jupiter80', 'tone', 't0'], ['jupiter50', 'tone', 't0'], ['integra7', 'synth', 't0']]) {
    const o = (await import(`../js/devices/defs/roland-${id}.js`)).default.objects.find((x) => x.key === k), d = o.init();
    for (const card of ['Filter', 'Amplifier']) {
      const ps = o.params.filter((p) => p.section === s && p.group === card), spec = o.groupInfo[card].envelope(ps);
      assert.ok(envelopeShape(spec, (key) => { const p = ps.find((x) => x.key === key); return { v: p.read(d), min: p.min, max: p.max }; }).points.filter((q) => q.time).length >= 3, `${id} ${card}`);
    }
  }
});

test('the pattern: 16 rows of 32 steps with rests, ties and velocities', () => {
  const d = patch.init(), m = T.pattern({ data: d });
  assert.deepEqual([m.length, m.lanes.length, m.lanes[0].label, m.lanes[1].muted, m.end], [32, 16, '1: C4', true, 1]);
  const s = m.lanes[3].steps[31]; writeParam(d, s, 128); assert.deepEqual(Array.from(d.slice(s.offset, s.offset + 2)), [8, 0]);
  assert.deepEqual(asList(s.send(128, { deviceId: 16 }, d)).map((x) => [addr(x) - T.TEMP, Array.from(x.slice(11, -2))]), [[0x0d * 128 + 3 * 128 + 64, [8, 0]]]);
});

test('messages: files back into patches; commands, damaged messages and the choice of a patch stay out of a send', () => {
  const ctx = { deviceId: 16 }, d = fill(patch), syx = patch.toSyx(d, ctx), msgs = []; let at = 0;
  for (let i = 0; i < syx.length; i++) if (syx[i] === 0xf7) { msgs.push(Uint8Array.from(syx.slice(at, i + 1))); at = i + 1; }
  assert.deepEqual(patch.fromSyx(msgs), d);
  const user = patch.slots.store(0, 9, ctx, d).map((m) => Uint8Array.from(m)); assert.deepEqual(patch.fromSyx(user), d); assert.deepEqual(def.libraryItems(user).map((x) => x.label), ['User patch B-2']);
  const bad = Uint8Array.from(msgs[0]); bad[20] ^= 1;
  for (const m of [bad, ...Object.values(DO).map((a) => dt1(MODEL, 16, intToAddr(a), [1])), dt1(MODEL, 16, [0x30, 0, 0, 0], [1])]) assert.ok(def.skipOnSend(m), Array.from(m).join());
  for (const m of [...msgs, ...user]) assert.equal(def.skipOnSend(m), null);
  const all = asList(system.sendAll.build(fill(system), ctx)); assert.deepEqual(all.map(addr), [T.SYSTEM + 3]);
  assert.deepEqual(def.tidySend([Uint8Array.from(system.toSyx(system.init(), ctx)), bad]).map((m) => [addr(m), m.length]), [[T.SYSTEM + 3, 13 + 107]]);
});

test('patches by number and name; the unit\'s own functions', async () => {
  const u = await unit({ form: { n: '127' } }), s = patch.slots;
  assert.equal(patch.name(await s.fetch(u.api, 1, 2)).trim(), FW.PRESETS[2]);
  await assert.rejects(() => s.fetch(u.api, 2, 0), /no USB memory/);
  assert.equal((await s.fetchName(u.api, 0, 63)).trim(), 'INIT PATCH');
  assert.deepEqual([s.slotLabel(0, 0), s.slotLabel(0, 63), s.count(0), s.writable(0), s.writable(1), s.writable(2)], ['A-1', 'H-8', 64, true, false, false]);
  await patch.actions.find((a) => /arpeggio/.test(a.label)).run(u.api);
  assert.ok(T.rowsOf.every((r) => r.note.read(u.g.ctx.data.patch) === 128));
  await patch.actions.find((a) => /empty patch/.test(a.label)).run(u.api);
  assert.deepEqual(u.g.ctx.data.patch, patch.init());
  assert.equal(u.sim.saves(), 0);
  u.done();
});

test('Store: question, copy, read back, one save, Put back; refused or lost: nothing is saved', async () => {
  const u = await unit(), d = fill(patch); patch.setName(d, 'New sound');
  const old = holds(u, 12);
  assert.equal(await def.beforeWrite(u.api, patch.slots.store(0, 12, u.api.ctx, d)), true);
  assert.match(u.questions[0], /This replaces User patch B-5\. The write protect/);
  assert.equal(patch.slots.store(0, 12, u.api.ctx, d), null, 'the page sends nothing more');
  assert.deepEqual(holds(u, 12), d); assert.equal(u.sim.saves(), 1);
  const last = u.out.findLastIndex(isWrite), save = u.out.findIndex(isSave);
  assert.ok(last < save && u.out.slice(last, save).some((m) => m[6] === 0x11 && T.isUserAddress(addr(m))), 'read back before the save');
  assert.equal(u.saved.length, 1); assert.match(u.said.at(-1).t, /Only a restart proves/);
  await u.said.at(-1).actions[0].run(); assert.deepEqual(holds(u, 12), old); assert.equal(u.sim.saves(), 2);
  u.done();
  const no = await unit({ risk: () => null }); assert.equal(await def.beforeWrite(no.api, patch.slots.store(0, 1, no.api.ctx, d)), false); assert.ok(!no.out.some((m) => isWrite(m) || isSave(m))); no.done();
  let n = 0; const lost = await unit({ port: (b) => isWrite(b) && ++n === 3 }), before = holds(lost, 1);
  assert.equal(await def.beforeWrite(lost.api, patch.slots.store(0, 1, lost.api.ctx, d)), false);
  assert.ok(!lost.out.some(isSave)); assert.deepEqual(holds(lost, 1), before); assert.match(lost.said.at(-1).t, /Nothing was stored: User patch A-2/); lost.done();
});

test('USB files: 64 patches and back, one place changed, the rest as it was', async () => {
  const list = Array.from({ length: 64 }, (_, i) => { const d = fill(patch); patch.setName(d, `P ${i}`); return d; }), file = F.makeFile(list), kind = def.files[0];
  assert.deepEqual(kind.patches(file).map((p) => p.data), list); assert.equal(kind.identify(file).name, 'GAIA SH-01 USB patches'); assert.equal(kind.identify(file.slice(0, 900)), null);
  assert.deepEqual(kind.patches(file)[7].name, 'P 7');
  const u = await unit({ file, form: { n: '3' } });
  await T.putIntoFile(u.api);
  const [name, got] = u.files[0], back = F.readPatches(got); assert.equal(name, 'SH01_PAT.SVD'); assert.deepEqual(back[3], u.api.data); back[3] = list[3]; assert.deepEqual(back, list);
  await T.userFile(u.api); assert.equal(F.readPatches(u.files[1][1]).length, 64); assert.deepEqual(F.readPatches(u.files[1][1])[5], holds(u, 5));
  u.done();
});

test('translator: exact within the GAIA, tones, filter and envelopes to and from others', () => {
  const d = fill(patch), c = patch.toCommon(d), r = patch.fromCommon(c, patch.init());
  assert.deepEqual(r.data, d);
  const { extra, ...rest } = c; assert.ok(extra);
  const x = patch.fromCommon({ ...rest, filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25 } }, patch.init()).data;
  assert.equal(T.P('FILTER Mode', 't0').read(x), 2);
  for (const n of [0, 1, 2]) assert.equal(T.P(`Partial${n + 1} Switch`, 'common').read(x) ? 1 : 0, n < (c.osc.length || 1) ? 1 : 0);
});

test('bank numbers of the MIDI Implementation', async () => {
  const s = patch.slots, u = await unit(), ctx = u.api.ctx;
  const sent = (b, i) => Array.from(s.recall(b, i, ctx)[0]).slice(11, 14);
  assert.deepEqual([sent(0, 63), sent(1, 0), sent(2, 5), sent(3, 7)], [[87, 0, 63], [87, 64, 0], [87, 32, 5], [88, 64, 7]]);
  assert.deepEqual([s.count(2), s.count(3), s.slotLabel(3, 7), s.writable(3)], [64, 8, '8', false]);
  await s.play(u.api, 3, 1);
  await assert.rejects(() => s.fetch(u.api, 3, 1), /no patch to read/);
  u.done();
});
