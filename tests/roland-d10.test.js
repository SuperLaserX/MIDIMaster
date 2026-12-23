// Roland D-10 editor with its simulator: patches, rhythm setup, rhythm patterns and track, moves to and from the D-110.
// What the D-10's own OS does: roland-la-emu.test.js, roland-d10-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const def = (await import('../js/devices/defs/roland-d10.js')).default;
const d110 = (await import('../js/devices/defs/roland-d110.js')).default;
const { D10_AT } = await import('../js/devices/defs/roland-d10.js');
const R = await import('../js/devices/defs/roland-d10-rhythm.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { splitSysex } = await import('../js/core/midi/describe.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const settle = (ms = 80) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-d10', maker: 'Roland', model: 'D-10', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await done;
  return { g, errors, failed, api: (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim: g.transport.sim };
}

test('parameters: one for every byte of a patch but its name and the unused last one', () => {
  const o = obj('d10patch'), d = o.init();
  const used = new Set(o.params.flatMap((p) => Array.from({ length: p.size || 1 }, (_, i) => p.offset + i)));
  for (let i = 0; i < 21; i++) assert.ok(used.has(i), `byte ${i}`);
  for (const p of o.params) { const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, p.label); }
  assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  const lower = o.params.find((p) => p.label === 'Lower Tone');
  assert.equal(!!lower.dynamic(d).hidden, true); d[0] = 1; assert.equal(!!lower.dynamic(d).hidden, false);
  const [m] = lower.send(66, ctx, (writeParam(d, lower, 66), d));
  assert.deepEqual(m.slice(5, 10), [3, 4, 2, 1, 2]);
  const bal = o.params.find((p) => p.label === 'Tone Balance');
  assert.equal(bal.format(30), '70 / 30'); assert.equal(bal.parse('70 / 30'), 30);
});

test('connect, read, name, store and read back; the kept rhythm setup; whole dump', async () => {
  const { g, errors, failed, api, sim } = await connect();
  assert.deepEqual([errors.map(String), failed], [[], []]);
  assert.equal(g.slotNames.d10patch.get('0:0'), 'Demo Patch 1');
  const o = obj('d10patch'), d = await o.slots.fetch(api('d10patch'), 0, 3);
  assert.equal(o.name(d), 'Demo Patch 4');
  assert.equal(o.slots.slotLabel(0, 127), 'I-B88');
  o.nameField.set(d, 'Sixteen letters!!'); assert.equal(o.name(d), 'Sixteen letters!');
  api('d10patch').send(o.slots.store(0, 9, g.ctx, d)); await settle();
  assert.equal(await o.slots.fetchName(api('d10patch'), 0, 9), 'Sixteen letters!');
  const r = obj('rhythm'), k = await r.fetch(api('rhythm'));
  k.set([64, 50, 7, 1], 0); api('rhythm').send(r.slots.store(0, 0, g.ctx, k)); await settle();
  assert.deepEqual(Array.from(await r.slots.fetch(api('rhythm'), 0, 0)), Array.from(k));
  const dump = def.requests.flatMap((q) => sim.handle(Uint8Array.from(q.bytes(g.ctx))));
  const items = def.libraryItems(dump);
  assert.ok(!items.some((x) => x.key === 'other'));
  for (const label of ['Patch I-A12', 'Kept rhythm setup', 'Rhythm patterns', 'Rhythm track', 'Tone of part 8']) assert.ok(items.some((x) => x.label === label), label);
  for (const it of items.filter((x) => x.object)) assert.ok(obj(it.object).fromSyx(it.msgs), it.label);
  await g.disconnect?.();
});

test('rhythm patterns: bytes, order, limits', () => {
  const d = R.buildPattern({ beats: 3, events: [[0, 36, 100], [24, 38, 90]] });
  assert.equal(d.length, 294);
  assert.deepEqual(Array.from(d.subarray(0, 12)), [2, 2, 0, 0, 36, 100, 24, 38, 90, 255, 128, 0]);
  assert.deepEqual(R.parsePattern(R.fromNibbles(R.toNibbles(d))), { beats: 3, events: [[0, 36, 100], [24, 38, 90]] });
  const m = { ...R.patternModel(), length: 24, events: [{ part: 'R', tick: 30, note: 40, vel: 9 }, { part: 'R', tick: 5, note: 40, vel: 9 }, { part: 'R', tick: 5, note: 40, vel: 80 }, { part: 'R', tick: 0, note: 41, vel: 0 }] };
  const r = R.patternOf(m);
  assert.deepEqual(r.pattern, { beats: 1, events: [[0, 41, 1], [5, 40, 9]] });
  assert.match(r.report[0], /^1 doubled/);
  assert.equal(R.patternNumber(0), 'P-11'); assert.equal(R.patternNumber(63), 'P-88'); assert.equal(R.PRESET_NAMES.length, 32);
  const p = R.patternModel(); p.length = 72;
  assert.equal(def.groove.patterns.lengths(p).length, 8); assert.deepEqual(p.timeSig, [3, 4]);
  assert.deepEqual(R.stepsOf(R.measuresOf([{ pattern: 3, repeats: 2 }, { pattern: 40, repeats: 1 }])), [{ pattern: 3, repeats: 2 }, { pattern: 40, repeats: 1 }]);
  assert.equal(R.buildTrack(Array(200).fill(1))[0], 72);
});

test('rhythm patterns and track through the simulator', async () => {
  const { g, api } = await connect(); const a = api('rhythm'), G = def.groove;
  const p = await G.patterns.read(a, 'U', 2);
  assert.ok(p.events.length > 3);
  p.events.push({ part: 'R', tick: 95, note: 50, vel: 33, gate: 1 });
  await G.patterns.write(a, 'U', 2, p); await settle();
  assert.ok((await G.patterns.read(a, 'U', 2)).events.some((e) => e.tick === 95 && e.note === 50 && e.vel === 33));
  assert.deepEqual((await G.songs.read(a, 0)).steps, [{ pattern: 0, repeats: 2 }, { pattern: 32, repeats: 1 }, { pattern: 33, repeats: 1 }]);
  assert.ok((await G.songs.pattern(a, 34)).events.length); await assert.rejects(G.songs.pattern(a, 3), /P-14 8Beat 4 is a preset/);
  const kit = await G.kits('R', a);
  assert.ok(kit.map.length > 30 && kit.map.every((x) => x.sound));
  await g.disconnect?.();
});

test('with the D-110: tones, timbres and rhythm as they are, parts without channels; patches as performances', () => {
  for (const key of ['patch', 'timbre', 'rhythm']) { const d = obj(key, d110).init(); assert.deepEqual(Array.from(obj(key).fromSyx(splitSysex(Uint8Array.from(obj(key, d110).toSyx(d, ctx))))), Array.from(d), key); }
  const s = obj('performance', d110).init();
  const m = obj('performance', d110).slots.store(0, 1, ctx, s).map((x) => Uint8Array.from(x));
  assert.ok(obj('performance').fromSyx(m));
  const file = splitSysex(Uint8Array.from(obj('d10patch').toSyx(obj('d10patch').init(), ctx)));
  assert.ok(def.prefer(file) > d110.prefer(file));
  const o = obj('d10patch'), d = o.init(); d.set([2, 30, 0, 5, 1, 9, 12, 36, 50, 55], 0); d[19] = 30; d[20] = 80;
  assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d));
  const c = { ...o.toCommon(d), name: 'Split' }; delete c.extra;
  const back = o.fromCommon(c, o.init()).data;
  assert.deepEqual([back[0], back[1], back[6], back[7], back[9], o.name(back)], [2, 30, 12, 36, 55, 'Split']);
  assert.ok(Math.abs(back[19] - 30) <= 1 && Math.abs(back[20] - 80) <= 1, `${back[19]} ${back[20]}`);
  assert.equal(D10_AT.track, 0x30000);
});
