// Roland MC-505 and JX-305 without their OS: the pages' bytes, files, the demo unit (choosing, reading, the guided pattern send),
// the Head Library. Against the units' own OS: roland-mc505-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { asList } from '../js/devices/generic/objects.js';
import { runFullDump, fullDumpSteps } from '../js/devices/generic/fulldump.js';
import * as P from '../js/devices/defs/roland-mc505-pattern.js';
import * as MC from '../js/devices/defs/roland-mc505.js';
import * as JX from '../js/devices/defs/roland-jx305.js';
import * as JV from '../js/devices/defs/roland-jv2080.js';

const UNITS = { 'MC-505': [MC, 'roland-mc505', 119], 'JX-305': [JX, 'roland-jx305', 143] };
const objOf = (def, k) => def.objects.find((o) => o.key === k);
const at = (o, section, label) => { const q = o.params.find((x) => x.section === section && x.label === label); assert.ok(q, `${section} ${label}`); return q; };
/** The editor's `api` on the demo unit; `sim` is that unit. */
function bench(def, id, yes = true) {
  let sim; const make = def.simulate, d = { ...def, simulate: () => (sim = make()) };
  const t = new LoopbackTransport({ id, model: def.name ?? id, sysex: '41' }, d), client = new DeviceClient(t, { minGap: 0, timeout: 600 }), toasts = [];
  const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = { client, transport: t, demo: true, ctx, def, emit() {}, setBusy() {}, setObjectData: (k, v) => { ctx.data[k] = v; ctx.loaded.add(k); } };
  return { get sim() { return sim; }, ctx, g, toasts, api: { g, ctx, toast: (m) => toasts.push(m), confirm: async () => yes, send: (out) => { for (const b of asList(out)) client.send(Uint8Array.from(b)); } } };
}

for (const [name, [{ default: def, _test: T }, id, head]] of Object.entries(UNITS)) {
  const [patch, rhythm, setup, pattern, system] = def.objects;

  const WITH = { 'EFX type': 13, 'Wave group ID': 3, 'Patch group type': 4 }; // these bring the values that go out in their message
  test(`${name}: each setting changes its own bytes; files give the same data back`, () => {
    for (const o of [patch, rhythm, setup, system]) {
      const d = o.init();
      assert.equal(new Set(o.params.map((q) => q.key)).size, o.params.length);
      for (const q of o.params) { const x = { ...q, ...(q.dynamic?.(d, { names: {} }) ?? {}) }, v = x.options ? x.options.at(-1)[0] : x.max, e = Uint8Array.from(d); writeParam(e, q, v); assert.equal(readParam(e, q), v, `${o.key} ${q.section} ${q.label}`); assert.ok(e.every((b, i) => b === d[i] || (i >= q.offset && i < q.offset + (WITH[q.label] ?? q.nibbles ?? 1))), q.label); }
      const syx = o.toSyx(d, { deviceId: 0x10 }), msgs = []; let m = [];
      for (const b of syx) { m.push(b); if (b === 0xf7) { msgs.push(Uint8Array.from(m)); m = []; } }
      assert.deepEqual(o.fromSyx(msgs), d, o.key);
      assert.deepEqual(def.libraryItems(msgs).map((x) => x.object), [o.key]);
    }
  });

  test(`${name}: only the values of the chosen EFX and delay type show`, () => {
    const d = patch.init(), type = at(patch, 'common', 'EFX type'), shown = () => patch.params.filter((q) => /^EFX parameter/.test(q.label)).map((q) => q.dynamic(d, {})).filter((x) => !x.hidden).map((x) => x.label);
    assert.equal(type.options.length, 24);
    const seen = type.options.map(([v]) => { writeParam(d, type, v); return shown().join(); });
    assert.equal(new Set(seen).size > 15, true);
    assert.ok(seen.every((x) => x && !/EFX parameter/.test(x)));
    const time = at(patch, 'common', 'Delay time'), long = at(patch, 'common', 'Delay type');
    writeParam(d, time, 0); writeParam(d, long, 0); assert.equal(time.dynamic(d, {}).format(0), '0.1 ms'); writeParam(d, long, 1); assert.equal(time.dynamic(d, {}).format(0), '200 ms'); assert.equal(time.dynamic(d, {}).format(120), '1/2');
  });

  test(`${name}: the parts are 1 to 7 and R`, () => {
    assert.deepEqual(Array.from({ length: setup.multi.count }, (_, i) => setup.multi.partLabel(i)), ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5', 'Part 6', 'Part 7', 'Part R']);
    const d = setup.init(), kit = setup.multi.drumKits({ names: {} })[1], m = parseDt1(Uint8Array.from(setup.multi.setDrumKit(7, kit, d, { deviceId: 0x10 })), P.MODEL);
    assert.deepEqual([m.addr, m.data].map((x) => Array.from(x)), [[1, 0, 0x19, 2], [0, 3, 0, 1]]);
    assert.ok(setup.multi.drumPart(7) && !setup.multi.drumPart(6));
    assert.equal(readParam(d, at(setup, 'p9', 'Receive channel')), 9);
  });

  test(`${name}: patches are chosen and read in the demo unit, scanning puts all back`, async () => {
    const b = bench(def, id), { api, ctx } = b;
    ctx.data.setup = await setup.fetch(api); ctx.loaded.add('setup');
    const last = patch.slots.banks[T.BANKS.findIndex((x) => x.label === 'User B')];
    const d = await patch.slots.fetch(api, last[0], 127);
    assert.equal(patch.name(d), name === 'MC-505' ? 'U:B128' : 'U:D88');
    assert.deepEqual([...ctx.data.setup.subarray(T.setupBuilt.parts[1].offset + 2, T.setupBuilt.parts[1].offset + 6)], [3, 2, 7, 15]);
    T.edit.part = 3;
    assert.equal(patch.name(await patch.slots.fetch(api, 1, 4)), name === 'MC-505' ? 'P:B005' : 'P:C15');
    T.edit.part = 0;
    const card = patch.slots.banks.at(-1)[0];
    await assert.rejects(patch.slots.fetch(api, card, 0), /memory card/);
    // scan the user rhythm sets: 20 names, then the set in use again
    const user = rhythm.slots.banks.find(([, l]) => l === 'User')[0], names = [], before = await rhythm.fetch(api);
    await rhythm.slots.scanBank(api, user, (i, n) => { names[i] = n; });
    assert.equal(names.length, 20); assert.match(names[19], /^U:A?020$/);
    assert.deepEqual(await rhythm.fetch(api), before);
  });

  test(`${name}: a complete dump of the demo unit holds every part`, async () => {
    const b = bench(def, id), run = await runFullDump({ transport: b.g.transport, client: b.g.client, ctx: b.ctx }, fullDumpSteps(def).map((s) => ({ ...s, quiet: 60, timeout: 600 })));
    assert.ok(run.results.every((r) => r.count), JSON.stringify(run.results.map((r) => r.count)));
    assert.ok(def.fullDump.every((s) => s.entry));
    const items = def.libraryItems(run.messages);
    assert.deepEqual(items.map((x) => x.label), ['System', 'Setup', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `Patch of Part ${n}`), 'Rhythm set', 'Pattern']);
    const got = setup.fromSyx(items[1].msgs), sys = system.fromSyx(items[0].msgs);
    assert.deepEqual([got.length, sys.length], [setup.size, system.size]);
    assert.equal(readParam(got, at(setup, 'p9', 'Patch group ID')), 3);
  });

  test(`${name}: a pattern is sent on the BULK: RECEIVE page only, and nothing edited is lost`, async () => {
    const b = bench(def, id), { api, g } = b, groove = def.groove, p = await groove.patterns.read({ g });
    assert.equal(groove.batch.pending({ g }).length, 0);
    p.name = 'TEST 1'; p.tempo = 141.5;
    p.events.push({ part: '1', tick: 0, note: 48, vel: 100, gate: 20, offVel: 64 }, { part: 'R', tick: 96, note: 36, vel: 127, gate: 12, offVel: 64 });
    groove.patterns.keep(api, 0, 0, p);
    assert.equal(groove.batch.pending({ g }).length, 1);
    const said = await groove.batch.send(api);
    assert.match(said[0], /did not take the pattern/);
    assert.equal(groove.batch.pending({ g }).length, 1, 'still waiting');
    b.sim.receiving = true;
    assert.deepEqual(await groove.batch.send(api), []);
    assert.equal(groove.batch.pending({ g }).length, 0);
    const again = await groove.patterns.read({ g });
    assert.deepEqual([again.name, again.tempo, again.events.filter((e) => e.note).map((e) => [e.part, e.tick, e.note, e.vel, e.gate])], ['TEST 1', 141.5, [['1', 0, 48, 100, 20], ['R', 96, 36, 127, 12]]]);
    assert.throws(() => groove.patterns.keep(api, 0, 0, { ...p, timeSig: [3, 32] }), /1\/32/);
    assert.equal(P.patternMessages(b.ctx.data.pattern, head, 0x10).every((m) => def.recognise(Uint8Array.from(m))), true);
  });

  test(`${name}: sounds through the Head Library and back`, () => {
    for (const o of [patch, rhythm, setup, pattern]) { const d = o.init(), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, o.init()).data, d, o.key); }
    const jv = JV.default.objects.find((o) => o.key === 'patch'), d = patch.init();
    for (const [l, v] of [['Filter type', 1], ['Cutoff frequency', 40], ['Resonance', 90], ['Wave number', 6]]) writeParam(d, at(patch, 't0', l), v);
    const over = jv.fromCommon(patch.toCommon(d), jv.init()).data, back = patch.fromCommon(jv.toCommon(over), patch.init()).data;
    for (const l of ['Cutoff frequency', 'Resonance', 'Filter type']) assert.equal(readParam(back, at(patch, 't0', l)), readParam(d, at(patch, 't0', l)), l);
  });
}

test('sounds and patterns between the two units', () => {
  const mc = objOf(MC.default, 'patch'), jx = objOf(JX.default, 'patch'), d = jx.init();
  writeParam(d, at(jx, 't0', 'Wave group ID'), 3);
  const x = mc.fromCommon(jx.toCommon(d), mc.init());
  assert.equal(readParam(x.data, at(mc, 't0', 'Wave group ID')), 1);
  assert.ok(x.report.approximated.some((l) => /wave/.test(l)));
  writeParam(d, at(jx, 't0', 'Wave group ID'), 2);
  assert.deepEqual(mc.fromCommon(jx.toCommon(d), mc.init()).data, d, 'the same bytes when the waves are in both');
  for (const [a, b, h] of [[MC, JX, 119], [JX, MC, 143]]) {
    const from = objOf(a.default, 'pattern'), to = objOf(b.default, 'pattern'), p = P.patternModel(from.init(), h);
    p.events.push({ part: '3', tick: 5, note: 60, vel: 99, gate: 30, offVel: 64 }); p.tempo = 99;
    const got = P.patternModel(to.fromCommon(from.toCommon(P.patternBytes(p, from.init(), h)), to.init()).data, 262 - h);
    assert.deepEqual([got.tempo, got.length, got.events.length, got.events[0].note, got.events[0].part], [99, p.length, 1, 60, '3']);
  }
});

test('a file goes to its own unit; update messages are never sent', () => {
  const u8 = (L) => L.map((m) => Uint8Array.from(m)), pat = (h) => u8(P.patternMessages(P.initPattern(h), h, 0x10));
  assert.ok(MC.default.prefer(pat(119)) > JX.default.prefer(pat(119)));
  assert.ok(JX.default.prefer(pat(143)) > MC.default.prefer(pat(143)));
  const jx = objOf(JX.default, 'patch'), d = jx.init(); writeParam(d, at(jx, 't0', 'Wave group ID'), 3);
  const raw = u8(jx.sendAll.build(d, { deviceId: 0x10 }));
  assert.ok(JX.default.prefer(raw) > MC.default.prefer(raw));
  assert.ok(MC.default.skipOnSend([0xf0, 0x41, 0x10, 0x6a, 0x12, 0x70, 0xf7]));
  assert.equal(addrToInt([1, 0]), 128);
});

test('JX-305: a pattern has keyboard settings of its own or leaves the unit\'s', () => {
  const o = objOf(JX.default, 'pattern'), d = o.init(), own = at(o, 'common', 'Keyboard settings'), mode = at(o, 'common', 'Keyboard mode');
  assert.equal(readParam(d, own), 1);
  assert.equal(mode.dynamic(d, {}).hidden, false);
  writeParam(d, own, 0);
  assert.deepEqual([readParam(d, own), mode.dynamic(d, {}).hidden, Array.from(d.slice(127, 143))], [0, true, Array(16).fill(32)]);
  writeParam(d, own, 1);
  assert.deepEqual(d, o.init());
  assert.ok(!objOf(MC.default, 'pattern').params.some((q) => q.label === 'Keyboard settings'));
});
