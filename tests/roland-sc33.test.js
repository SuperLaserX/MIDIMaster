// Roland SC-33 (js/devices/defs/roland-sc33.js over boss-dr-synth.js, roland-gs.js) against its demo unit; the demo unit is held to
// the SC-33's own OS in tests/roland-sc33-emu.test.js and, for its GS side, tests/roland-sc55-emu.test.js (SC_UNIT=sc33).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, checksum } from '../js/core/midi/roland.js';
import def, { GS, TONE, SETUP, simulate, toneDefault, DR, _test as T } from '../js/devices/defs/roland-sc33.js';

const ctx = { deviceId: 0x10 };
const obj = (key) => def.objects.find((o) => o.key === key);
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const same = (a, b, what) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), what);
function setup(multi = false) {
  const sim = simulate();
  sim.state.multi = multi;
  const client = { request: async (raw, { collect }) => { const out = sim.handle(Uint8Array.from(raw)); if (!out) throw new Error('No reply'); out.forEach((r) => collect({}, Uint8Array.from(r))); } };
  const g = { client, objectData: {} };
  const sent = [];
  const api = { g, ctx, send: (m) => list(m).forEach((x) => { sent.push(x); assert.equal(sim.handle(Uint8Array.from(x)), null); }), setData: (d) => { api.data = d; }, confirm: async () => true };
  return { sim, api, sent };
}

test('every object: its size is covered, parameters are in range, texts are short', () => {
  for (const o of def.objects) {
    const d = o.init(), used = new Set();
    assert.equal(d.length, o.size, o.key);
    const keys = new Set();
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`);
      keys.add(p.key);
      for (let i = 0; i < (p.nibbles ?? p.size ?? 1); i++) used.add(p.offset + i);
      if (p.readOnly) continue;
      const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, v = readParam(d, p);
      assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= q.max, `${o.key} ${p.label} = ${v}`);
      assert.ok((p.help ?? '').length < 130, `${p.label}: help`);
    }
    // names are in the name boxes
    const boxes = [o.nameField ?? []].flat();
    if (boxes.length) { const x = Uint8Array.from(d); boxes.forEach((f) => f.set(x, '~'.repeat(f.length))); const y = Uint8Array.from(d); boxes.forEach((f) => f.set(y, 'a'.repeat(f.length))); x.forEach((v, i) => { if (v !== y[i]) used.add(i); }); }
    assert.equal(used.size, o.size, `${o.key}: bytes without a parameter`);
  }
});

test('Single mode: a tone from the list plays, is changed and stored', async () => {
  const { sim, api, sent } = setup();
  const o = obj('tone');
  assert.equal(o.slots.slotLabel(0, 127), '16-8');
  const d = await o.slots.play(api, 0, 48);
  assert.equal(o.name(d), 'Strings');
  assert.equal(sim.state.now[39], 48);
  const p = (label) => TONE.find((x) => x.label === label);
  api.send(T.sendTone(p('Variation'), 1, d, ctx)); writeParam(d, p('Variation'), 1);
  assert.equal(o.name(d), 'Orchestra');
  // another SUB tone goes back to its first variation, here and there
  d[38] = 1; sim.state.now[38] = 1;
  api.send(T.sendTone(p('SUB tone'), 25, d, ctx)); writeParam(d, p('SUB tone'), 25); p('SUB tone').after(d);
  assert.deepEqual([d[3], d[38]], [25, 0]);
  same(sim.state.now, d);
  assert.deepEqual(p('SUB variation').dynamic(d).options.map(([, l]) => l), ['Steel-str.Gt', '12-str.Gt', 'Mandolin']);
  api.send(o.slots.store(0, 48, ctx, d));
  same(sim.state.tones[48], d.subarray(0, 39));
  assert.match(o.slots.storeQuestion(0, 3, ctx, d), /4 Honky-tonk|1-4/);
  assert.ok(sent.length > 3);
  // the sound engine takes an edit with the tone's number, so that follows every one
  const two = list(T.sendTone(p('Resonance'), 70, d, ctx));
  assert.deepEqual(two.map((m) => parseDt1(Uint8Array.from(m), [0x55], 3).addr[2]), [p('Resonance').offset, 39]);
  assert.ok(def.gapAfter(two[1]) >= 60 && !(def.gapAfter(def.probe.bytes(ctx)) > 0), 'the next message waits for it');
  // in Multi mode the unit is silent: the error says why
  sim.state.multi = true;
  await assert.rejects(() => o.fetch(api), /Bulk Load/);
});

test('settings: stored and applied; the master tune the unit sends short is mended', async () => {
  const { sim, api } = setup();
  const o = obj('setup'), d = o.init(), p = (k) => SETUP.find((x) => x.key === k);
  for (const [k, v] of [['tune', 0x4b7], ['keyShift', 0x43], ['prgRx', 0], ['map5', 77]]) { api.send(o.sendParam(p(k), v, d, ctx)); writeParam(d, p(k), v); }
  assert.deepEqual([sim.state.gs.system[0], sim.state.gs.system[1], sim.state.gs.system[5]], [4, 0xb7, 0x43]);
  same(await o.fetch(api), d);
  // a file with the settings and the GS memory
  const ask = (s) => sim.handle(Uint8Array.from(s.bytes(ctx))).map((x) => Uint8Array.from(x));
  const msgs = def.fullDump.flatMap(ask);
  const raw = msgs.find((m) => parseDt1(m, [0x55], 3)?.addr[1] === 1);
  assert.deepEqual(Array.from(raw.slice(8, 12)), [0, 4, 0, 7]);
  const fixed = DR.mendTune(msgs).find((m) => parseDt1(m, [0x55], 3)?.addr[1] === 1);
  assert.deepEqual(Array.from(fixed.slice(8, 12)), [0, 4, 11, 7]);
  assert.equal(checksum(Array.from(fixed.slice(5, -2))), fixed.at(-2));
  // the Branch Library's list of that dump
  const items = def.libraryItems(msgs);
  assert.equal(items.filter((i) => i.object === 'tone').length, 129);
  assert.deepEqual(items.filter((i) => i.object !== 'tone').map((i) => i.object).sort(), ['drumset', 'gsDrums', 'gsParts', 'gsSystem', 'setup']);
  same(items.find((i) => i.object === 'setup').data, d);
  for (const i of items) same(obj(i.object).fromSyx(i.msgs.map((m) => Uint8Array.from(m))), i.data, i.label);
  assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && def.describe(m)));
});

test('a complete dump: every step answered in the mode it needs, as many messages as it expects', () => {
  for (const [multi, silent] of [[false, 0], [true, 4]]) {
    const { sim } = setup(multi);
    let none = 0;
    for (const s of def.fullDump) {
      const got = (sim.handle(Uint8Array.from(s.bytes(ctx))) ?? []).filter((m) => s.accept(Uint8Array.from(m)));
      if (!got.length) { none++; assert.ok(s.silentOk, s.label); } else assert.equal(got.length, s.expect, s.label);
    }
    assert.equal(none, silent);
  }
});

test('GS parts and drum maps: kits, the kit page, whole sends', async () => {
  const { sim, api } = setup(true);
  const parts = obj('gsParts'), drums = obj('gsDrums');
  const d = parts.init();
  api.g.objectData.gsParts = d;
  const p = (b, a) => GS.PARTS.find((x) => x.block === b && x.a === a && x.mid === 0x10);
  const tone = p(0, 0);
  assert.equal(tone.dynamic(d).options.length, 13, 'part 10 lists the drum kits');
  assert.equal(p(1, 0).dynamic(d).options.length, 226);
  api.send(parts.sendParam(tone, 25, d, ctx)); writeParam(d, tone, 25); tone.after(d);
  const map = await drums.fetch(api);
  api.g.objectData.gsDrums = map;
  assert.equal(drums.name(map), 'TR-808');
  const [m1, m2] = drums.kit.maps(map, ctx, api.g);
  assert.match(m1.label, /Part 10/);
  assert.equal(m1.kit.notes.find((n) => n.note === 36).label, '808 Kick');
  assert.equal(m1.warning, null);
  assert.match(m2.warning, /No part/);
  assert.equal(drums.kit.channel(0, api.g), 9);
  // an edit, then the kit's own values
  const cell = drums.kit.param(0, 1, 36);
  api.send(drums.sendParam(cell, 5, map, ctx)); writeParam(map, cell, 5);
  same(sim.state.gs.drums, map);
  await drums.kit.actions[0].run({ ...api, data: map, setData: (x) => { api.data = x; } }, 0);
  same(sim.state.gs.drums, api.data);
  // a part joining a map: the kit there; an unknown map: the first kit is chosen
  assert.equal(list(parts.sendParam(p(1, 0x15), 1, d, ctx)).length, 1);
  assert.equal(list(parts.sendParam(p(1, 0x15), 2, d, ctx)).length, 2);
  const e = Uint8Array.from(d); writeParam(e, p(1, 0x15), 1); p(1, 0x15).after(e, 1, ctx);
  assert.equal(e[112 + 1], 25);
  for (const m of parts.sendAll.build(e, ctx)) api.send(m);
  same(await parts.fetch(api), e);
});

test('Head Library: every sound comes back exactly; other instruments translate into valid values', async () => {
  for (const o of def.objects.filter((x) => x.toCommon)) {
    const d = o.init(), c = o.toCommon(d);
    same(o.fromCommon(c, o.init()).data, d, o.key);
    const bare = { ...c };
    delete bare.extra;
    const back = o.fromCommon(bare, o.init());
    assert.equal(back.data.length, o.size);
    for (const p of o.params) { const v = readParam(back.data, p); if (!p.options && !p.readOnly) assert.ok(v >= p.min && v <= p.max, `${o.key} ${p.label}`); }
  }
  const o = obj('tone');
  const r = o.fromCommon({ model: 1, kind: 'patch', name: 'Big Lead', voice: { mode: 'mono', bendUp: 12 }, osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }], filter: { cutoff: 0.8 }, effects: { reverb: { type: 'Plate 2', level: 0.5 } } }, o.init());
  assert.equal(o.name(r.data), 'Saw');
  assert.equal(T.variationList(r.data[3])[r.data[38]][1], 'Square');
  assert.deepEqual([r.data[5], r.data[24], r.data[20], r.data[9], r.data[16], r.data[17]], [2, 0, 76, 5, 1, 0]);
  assert.ok(r.report.dropped.some((x) => /tuning/.test(x)));
  // the parts by tone name
  const parts = obj('gsParts');
  const c = parts.toCommon(parts.init());
  delete c.extra;
  c.parts[0].name = 'Slow Strings';
  assert.equal(parts.fromCommon(c, parts.init()).data[112 + 1], 49);
});

test('Head Library import: a message is taken only when it gives an item; a GS reset stays stored data', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { dt1 } = await import('../js/core/midi/roland.js');
  const u8 = (x) => Uint8Array.from(x);
  const reset = u8([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0x00, 0x7f, 0x00, 0x41, 0xf7]);
  assert.ok(!def.recognise(reset) && !def.isOwn(reset));
  const alone = await importSysex([reset]);
  assert.deepEqual(alone.patches.map((p) => [p.device.id, p.kind]), [['unknown', 'data']]);
  // every address of both models, alone: taken exactly when it comes out as an item
  let taken = 0, left = 0;
  for (const [model, highs] of [[0x42, [0x40, 0x41, 0x48, 0x49, 0x4f, 0x00]], [0x55, [0x20, 0x21, 0x22, 0x23, 0x30]]]) {
    for (const hh of highs) for (let mm = 0; mm < 128; mm += hh === 0x40 ? 1 : 5) for (const ll of [0, 1, 2, 4, 5, 0x15, 0x17, 0x22, 0x26, 0x30, 0x40, 0x50, 0x7e, 0x7f]) for (const n of [1, 2, 16]) {
      const m = u8(dt1([model], 0x10, [hh, mm, ll], Array(n).fill(1)));
      const items = def.libraryItems([m]);
      assert.equal(def.recognise(m), items.length > 0, Buffer.from(m).toString('hex'));
      if (items.length) taken++; else left++;
      for (const i of items) assert.ok(i.data && obj(i.object), i.label);
    }
  }
  assert.ok(taken > 500 && left > 500, `${taken} ${left}`);
  // a reset in front of a song's part settings: both are kept
  const both = await importSysex([reset, u8(dt1([0x42], 0x10, [0x40, 0x11, 0], [0, 48]))]);
  assert.deepEqual(both.patches.map((p) => p.kind).sort(), ['data', 'gsParts']);
  // the exact bytes are kept as GS, not as this model's
  assert.equal(obj('gsParts').toCommon(obj('gsParts').init()).extra.family, 'roland-gs');
});

test('demo mode, first defaults: the demo unit starts as the editor does', async () => {
  const { api } = setup(true);
  for (const k of ['gsParts', 'gsDrums', 'gsSystem']) same(await obj(k).fetch(api), obj(k).init(), k);
  const { api: a } = setup(false);
  same(await obj('tone').fetch(a), toneDefault(0));
  same(await obj('setup').fetch(a), obj('setup').init());
});
