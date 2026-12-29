// Yamaha SPX2000 from its Owner's Manual (p. 25-26, 88-96): messages as printed, values by the printed equation, whole sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const M = await import('../js/devices/defs/yamaha-spx2000.js'), { TYPES, PROGRAMS } = await import('../js/devices/defs/yamaha-spx2000-data.js');
const { default: def, _test: T, SIZE, blank, recall, request, parse, toCC, textOf, setTitle, titleOf, simulate } = M;
const hex = (x) => Buffer.from(x).toString('hex'), ctx = { channel: 2 }, eff = def.objects[0], p = (k) => eff.params.find((x) => x.key === k), named = (t, n) => p(`t${TYPES.findIndex(([x]) => x === t)}_${TYPES.find(([x]) => x === t)[3].find(([, y]) => y === n)[0]}`);

test('SPX2000: messages as the manual prints them', () => {
  assert.equal(hex(recall(0, 221)), 'f043101e091004015d0000f7'); assert.equal(hex(request(2, 'E', 256)), 'f043227e4c4d20203844313145' + '0200f7');
  assert.equal(hex(T.storeMsgs(0, 123, blank(1))[1]), 'f043101e091024007b0000f7');
  const d = blank(4); assert.deepEqual(p('t0_31').send(50, ctx), [[0xb2, 31, 64]]); assert.deepEqual(p('t0_31').send(-1, ctx), []);
  assert.equal(d.length, SIZE); assert.equal(titleOf(d), 'REV-X TINY HALL'); assert.equal(PROGRAMS.length, 122);
});

test('SPX2000: every value reached is the one shown (value = controller x steps / 127, cut)', () => {
  for (const s of T.SPECS) if (!s.ends && s.steps <= 127) for (let i = 0; i <= s.steps; i++) { const cc = toCC(s, i); assert.ok(cc <= 127 && Math.floor((cc * s.steps) / 127) === i); }
  const f = named('Dual pitch', 'FB.G 1'); assert.equal(f.format(0), '-99%'); assert.equal(f.format(127), '+99%'); assert.equal(f.format(64), '0%');
  assert.equal(named('Dual pitch', 'PAN 1').format(126), 'R63'); assert.equal(named('REV-X', 'HI.RATIO').format(9), '1.0'); assert.equal(named('Phaser', 'PHASE').format(63), '354.38 dg');
  assert.equal(named('Early reflection', 'FB.GAIN').format(-1), '—'); assert.deepEqual(named('Mono delay', 'NOTE').options.at(-1), [14, '2/1']); assert.equal(named('Mono delay', 'SYNC').options[1][1], 'OFF');
  assert.equal(textOf(T.SPECS.find((s) => s.ends?.[1] === 'Thru'), 127), '127: Thru');
});

test('SPX2000: the controllers of each type are 1-31, once each', () => {
  for (const [n, , , list] of TYPES) { const c = list.map(([x]) => x); assert.equal(new Set(c).size, c.length, n); assert.ok(c.every((x) => x >= 1 && x <= 31) && c.at(-1) === 31, n); }
  for (const [n, t] of PROGRAMS) assert.ok(TYPES[t], n);
});

test('SPX2000: read, change, store, protect with the demo unit', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [], said = [], settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const host = { demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 30000 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} } };
  const g = new GenericContext(host, { id: 'yamaha-spx2000', maker: 'Yamaha', model: 'SPX2000', sysex: '43' }, def); g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(100);
  const api = objectApi(g, eff, { confirm: async () => true, toast: (t) => said.push(t) }), u = g.transport.sim.unit;
  const d = await eff.slots.fetch(api, 0, 45); assert.equal(titleOf(d), 'MONO DELAY'); assert.equal(u.now, 46); assert.equal(T.blocksOf(d)[0].length, 101);
  const mix = named('Mono delay', 'MIX BAL.'); mix.set(d, 25); setTitle(d, 'MINE'); assert.equal(mix.get(d), 25);
  let msgs = eff.slots.store(2, 8, g.ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); api.send(msgs); await settle(1500);
  assert.equal(u.programs[130].title, 'MINE'); assert.equal(u.programs[130].cc[31], toCC(T.SPECS[TYPES[d[0]][3].at(-1)[2]], 25)); assert.equal(u.programs[129].title, 'DEMO 8'.replace(/.*/, u.programs[129].title));
  const back = await eff.slots.fetch(api, 2, 8); assert.equal(titleOf(back), 'MINE'); assert.equal(back[0], d[0]); assert.equal(mix.get(back), -1); assert.equal(back[T.O.protect], 1);
  u.programs[130].protect = 1; assert.equal(await def.beforeWrite(api, msgs), false); assert.match(said.at(-1), /USER 9 is protected/);
  const now = await eff.fetch(api); assert.equal(now.length, SIZE); assert.deepEqual(errors, []); g.disconnect?.();
});

test('SPX2000: files and the way to and from other units', () => {
  const sim = simulate(), all = [...sim.handle(request(0, 'E', 122)), ...sim.handle([0xf0, 0x43, 0x30, 0x1e, 9, 0x10, 0x44, 0, 123, 0xf7]), ...sim.handle(request(0, 'S', 256))].map((x) => Uint8Array.from(x));
  assert.equal(all[0].length, 101 + 21); assert.equal(hex(all[0].slice(4, 6)), '0072'); // 114, as printed
  const items = def.libraryItems(all); assert.deepEqual(items.map((x) => [x.label, x.name]), [['USER 1', 'DEMO 1'], ['Setup', '']]);
  const c = eff.toCommon(items[0].data), r = eff.fromCommon(c); assert.equal(hex(r.data), hex(items[0].data));
  const o = eff.fromCommon({ name: 'Wide', effects: { chorus: { type: 'Stereo Chorus', level: 0.5, depth: 0.4 } } }); assert.equal(M.typeName(o.data[0]), 'Chorus');
  assert.deepEqual(eff.sendAll.build(o.data, ctx).map((x) => parse(x)?.what ?? [x[1], x[2]]), ['recall', [3, 51], [31, 64]]);
  assert.equal(def.skipOnSend(M.recall(0, 1)), null); assert.match(def.skipOnSend(Uint8Array.from(sim.handle(request(0, 'E', 3))[0])), /cannot be written/);
});
