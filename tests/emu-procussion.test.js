// E-mu ProCussion: messages, the demo unit, the kit's own lists, the translator. The checks through the unit's own OS are in
// emu-procussion-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import def from '../js/devices/defs/emu-procussion.js';
import * as P from '../js/devices/defs/emu-procussion-params.js';
import { writeParam } from '../js/core/model/memmap.js';

/** The kits of the demo unit's ROM places: made up. */
const demo = def.simulate().state.kits, demoKit = (n) => Uint8Array.from(demo[n]);
const C = def._codec, [kit, master, zonemaps, map] = def.objects, by = (o, key) => o.params.find((p) => p.key === key);
const ctx = (more) => ({ channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set(['zonemaps', 'map']), ...more });
/** The editor with the demo unit at the other end; questions sent at once are answered into the request that waits. */
function link() {
  const sim = def.simulate(), late = [], c = ctx();
  const client = {
    sendNow: (m) => late.push(...sim.handle(m)),
    request: async (m, o) => {
      const queue = sim.handle(m), got = [];
      while (queue.length || late.length) { const x = queue.shift() ?? late.shift(); if (o.collect?.(x, x)) { got.push(x); if (o.complete(got)) return { messages: got }; } else if (o.match?.(x, x)) return { raw: x }; }
      throw new Error('no reply');
    },
  };
  const names = new Map();
  return { sim, names, api: { ctx: c, g: { client, setSlotName: (k, b, i, n) => names.set(`${b}:${i}`, n), host: { device: { update: (x) => Object.assign(c.settings, x) } } } } };
}

test('connecting: kit names; a unit with the usual sounds keeps the built-in lists', async () => {
  const l = link(); await def.connectTasks[0].run(l.api);
  assert.equal(l.names.size, 128); assert.equal(l.names.get('0:0'), 'Ampitheater'); assert.equal(l.names.get('1:63'), '--Default--'); assert.equal(l.api.ctx.settings.procussionLayout, null);
  assert.equal(P.stackOptions(P.initKit(), ctx()).length, 557); assert.equal(P.instrumentOptions(ctx()).length, 222);
});

test('the edit buffer is read without a kit request, which would lose it', async () => {
  const l = link(), d = await kit.fetch(l.api); assert.deepEqual(d, demoKit(0));
  for (const [k, v] of [['z3.0', 2], ['z3.3', -12], ['k14', -128], ['s8l4.14', -256], ['s1l1.7', 255]]) { writeParam(d, by(kit, k), v); for (const m of kit.sendParam(by(kit, k), v, d, ctx())) l.sim.handle(m); }
  assert.deepEqual(await kit.fetch(l.api), d);
  l.sim.handle(C.message(0, C.CMD.askKit, 5, 0)); assert.deepEqual(await kit.fetch(l.api), demoKit(0), 'a kit request loads the stored kit again');
});

test('Store writes a user kit and chooses it; ROM kits stay as they are', async () => {
  const l = link(), d = demoKit(20); kit.nameField[0].set(d, 'My kit'); for (const m of kit.slots.store(1, 5, ctx(), d)) l.sim.handle(m);
  assert.deepEqual(l.sim.state.edit, d); assert.ok(await kit.slots.stored(l.api, 1, 5, d));
  l.sim.handle(C.kitMessage(0, 3, d)); assert.deepEqual(await kit.slots.fetch(l.api, 0, 3), demoKit(3)); assert.ok(kit.slots.writable(1) && !kit.slots.writable(0));
  const onFive = P.setWord(P.initMaster(), P.masterAt(0x3000), 4); assert.deepEqual(C.pairsOf(kit.slots.recall(0, 9, ctx({ data: { master: onFive }, loaded: new Set(['master']) }))[0]), [[0x3240, 9]]);
});

test("stacks: a zone's list shows the kit's own names; Copy stack takes a whole stack", async () => {
  const d = P.initKit(), sent = []; kit.nameField[3].set(d, 'My stack');
  assert.deepEqual(by(kit, 'z1.0').dynamic(d, ctx()).options[3], [3, 'S003 My stack']);
  let fields = null; const api = { ctx: ctx(), data: d, setData(x) { this.data = x; }, send: (out) => sent.push(...out), form: async (t, list) => { fields = list; return { from: '9', to: '3' }; } };
  await kit.actions.find((a) => a.label === 'Copy stack…').run(api);
  assert.deepEqual([fields[0].options[2].label, fields[0].options.at(-1).value, fields[0].options.at(-1).label, fields[1].options.length], ['S003 My stack', 556, 'S556 TheyreHere', 8]);
  assert.equal(P.stackName(d, 2), 'My stack'); assert.equal(P.stackName(api.data, 2), 'Dry Kick 1'); assert.equal(sent.flatMap(C.pairsOf).length, 94);
  assert.equal(P.stackName(api.data, 1), 'Custom #2'); assert.equal(P.stackName(api.data, 3), 'Custom #4');
});

test('pauses: 4 ms for each parameter of a long message, time to store a kit', () => {
  const [m] = kit.sendAll.build(P.initKit(), ctx()); assert.ok(m.length / 3.125 + def.gapAfter(m) >= 32 * 4); assert.ok(def.gapAfter(C.kitMessage(0, 64, P.initKit())) >= 100);
  assert.equal(def.gapAfter(kit.sendParam(by(kit, 'z1.5'), 9, P.initKit(), ctx())[0]), 0);
});

test('maps: nothing goes out before they were read; .syx files', () => {
  for (const o of [zonemaps, map]) { const d = o.init(); assert.deepEqual(o.sendParam(o.params[0], 1, d, ctx({ loaded: new Set() })), []); assert.match(o.warning(ctx({ loaded: new Set() })), /first/); assert.equal(o.warning(ctx()), null); assert.deepEqual(o.fromSyx([o.toSyx(d, ctx())].flat()), d); }
  const d = demoKit(9), msgs = [kit.toSyx(d, ctx()), master.toSyx(master.init(), ctx()), ...zonemaps.toSyx(zonemaps.init(), ctx()), map.toSyx(map.init(), ctx())];
  assert.deepEqual(def.libraryItems(msgs, ctx()).map((x) => x.object).sort(), ['kit', 'map', 'master', 'zonemaps']); assert.ok(msgs.every((m) => def.recognise(m) && def.describe(m)));
  assert.deepEqual(kit.fromSyx(msgs), d); assert.deepEqual(master.fromSyx(msgs), master.init()); assert.match(def.describe(msgs[0]), /064 "Tool Kit"/); assert.ok(!def.recognise([0xf0, 0x18, 4, 0, 1, 0xf7]));
});

test('the translator: exact between ProCussions, by name and kind from other drum machines', () => {
  const d = demoKit(0), c = kit.toCommon(d, ctx()); assert.equal(c.kind, 'rhythm'); assert.deepEqual(kit.fromCommon(c, kit.init()).data, d);
  const other = kit.fromCommon({ ...c, extra: undefined }, kit.init()).data, again = kit.toCommon(other, ctx()); assert.equal(P.word(other, P.zoneAt(0, 0)) > 8, true);
  assert.equal(again.name, c.name); const at = new Map(again.notes.map((n) => [n.note, n])); let n = 0;
  for (const x of c.notes) { const y = at.get(x.note); if (!y) continue; n++; assert.deepEqual([y.name, y.coarse, y.muteGroup], [x.name, x.coarse, x.muteGroup], `key ${x.note}`); assert.ok(Math.abs(y.level - x.level) < 0.01); }
  assert.ok(n >= 24, `${n} keys`);
  const r = kit.fromCommon({ model: 1, kind: 'rhythm', name: 'GM', notes: [{ note: 36, name: 'Bass Drum 1' }, { note: 42, name: 'Closed Hi-Hat', muteGroup: 1, level: 0.5, pan: -1 }, { note: 46, name: 'Open HH', muteGroup: 1 }, { note: 60, name: 'Zzyx' }] }, kit.init());
  const names = [0, 1, 2].map((z) => P.stackText(r.data, P.word(r.data, P.zoneAt(z, 0)), ctx())); assert.match(names[0], /kick/i); assert.match(names[1], /hat/i); assert.match(names[2], /hat/i);
  assert.deepEqual([5, 6, 7, 8].map((i) => P.word(r.data, P.zoneAt(1, i))), [64, -7, 2, 6]); assert.equal(P.word(r.data, P.zoneAt(3, 0)), 0); assert.ok(r.report.dropped.length);
});

const files = firmware('E-mu/E-Mu_ProCussion v1.01.zip');
test('ROM kits and stacks from the firmware: the stacks as the editor has them, every kit opens', { skip: !files && NO_FIRMWARE }, async () => {
  const own = P.firmware.tables(), t = await P.firmware.read(files); assert.equal(t.length, 78 * 548 + 218 * 64); assert.ok(Buffer.from(P.firmware.needed(t)).equals(Buffer.from(own)));
  assert.deepEqual(P.firmware.open(P.firmware.pack(t)), t); assert.ok(kit.actions.some((a) => a.label === 'Load from firmware…'));
  P.firmware.use(t); for (let n = 0; n < 64; n++) assert.equal(P.kitName(P.romKit(n)).trim(), P.ROM_KIT_NAMES[n].trim());
  P.firmware.clear(); assert.equal(P.romKit(0), null);
  await assert.rejects(P.firmware.read([{ name: 'other.bin', bytes: new Uint8Array(4096) }]), /no ProCussion ROM kits and stacks/);
});
