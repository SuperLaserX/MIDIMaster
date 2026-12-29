// Yamaha DS55 from its MIDI Data Format (Add-1 to Add-5): byte places, messages, whole sends against the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const M = await import('../js/devices/defs/yamaha-ds55.js'), { default: def, SIZE, DELAY_AT, toMem, instrumentMsgs, simulate, _test: T } = M;
const ctx = { channel: 2 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (k) => def.objects.find((o) => o.key === k);
const unit = () => { const s = simulate(); s.unit.setup[1] = 2; s.unit.setup[2] = 2; return s; };

test('DS55: single settings', () => {
  const v = obj('voice'), d = v.init(), one = (key, val) => { const p = v.params.find((x) => x.key === key); d[p.offset] = val; return hex(list(v.sendParam(p, val, d, ctx))[0]); };
  assert.equal(d.length, SIZE); assert.equal(one('delay_sw', 1), 'f04312250601f7'); assert.equal(one('delay_len', 1), 'f04312250701f7'); assert.equal(one('alg', 4), 'f04312123404f7'); assert.equal(one('rev', 3), 'f04312131403f7');
  const m = obj('multi'), md = m.init(), p = m.params.find((x) => x.key === 'p2_vol'); md[p.offset] = 50; assert.equal(hex(m.sendParam(p, 50, md, ctx)), 'f04312101432f7');
  const s = obj('system'), sd = s.init(); assert.equal(hex(s.sendParam(s.params.find((x) => x.key === 'tune'), 64, sd, ctx)), 'f04312107b40f7'); assert.equal(hex(s.sendParam(s.params.find((x) => x.key === 'protect'), 0, sd, ctx)), 'f04312250300f7');
  assert.deepEqual(T.P.PRESETS.map((l) => l.length), [100, 100]); assert.deepEqual([T.P.PRESETS[0][74], T.P.PRESETS[1][50], T.P.PRESETS[1][99]], ['Horn 2', 'FletlessB.', 'ClashClap']);
});

test('DS55: a stored voice has its delay in byte 90; a whole voice arrives', () => {
  const v = obj('voice'), d = v.init(), sim = unit(); let s = 3; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const p of v.params) if (!p.readOnly && !p.hidden && p.offset !== 93 && !/_(crs|fin)$/.test(p.key)) d[p.offset] = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1);
  d.set([1, 1], DELAY_AT); const m = toMem(d); assert.equal(m[90], 3); assert.ok(m.subarray(91).every((x) => !x)); assert.equal(hex(T.fromMem(m)), hex(d));
  const msgs = v.sendAll.build(d, ctx); assert.deepEqual(msgs.slice(0, 3).map((x) => x.length), [20, 41, 101]); for (const x of msgs) sim.handle(u8(x));
  assert.equal(hex(sim.unit.voice), hex(d)); assert.equal(hex(v.fromSyx(sim.handle(u8([0xf0, 0x43, 0x22, 0x7e, ...Buffer.from('LM  8054DL'), 0xf7])).map(u8))), hex(d));
});

test('DS55: the instruments, never more than 8 notes; both lengths of the state dump', () => {
  const d = obj('multi').init(), sim = unit(); [2, 2, 1, 1, 1, 1, 0, 0].forEach((n, i) => { d[i * 12] = n; d[i * 12 + 2] = i; d[i * 12 + 3] = i; });
  for (const x of instrumentMsgs(2, d)) sim.handle(u8(x)); assert.equal(hex(sim.unit.multi), hex(d)); assert.equal(hex(obj('multi').fromSyx(instrumentMsgs(2, d).map(u8))), hex(d));
  for (const n of [122, 123]) { const u = simulate(n), r = u.handle(u8([0xf0, 0x43, 0x20, 0x7e, ...Buffer.from('LM  8054S '), 0xf7])).map(u8); assert.equal(r[1].length, n + 18); assert.equal(obj('system').fromSyx(r)[4], 1); assert.equal(obj('multi').fromSyx(r)[0], 8); }
});

test('DS55: a store changes one user voice and keeps the others; voices stored on the unit since are not lost', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [], settle = (ms) => new Promise((r) => setTimeout(r, ms));
  const host = { demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 500, bytesPerSecond: 3000 } } }, device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} } };
  const g = new GenericContext(host, { id: 'yamaha-ds55', maker: 'Yamaha', model: 'DS55', sysex: '43' }, def); g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(100);
  const v = obj('voice'), api = objectApi(g, v, { confirm: async () => true, toast() {} }), unitNow = g.transport.sim.unit, user = () => unitNow.banks[2];
  assert.equal(v.slots.writable(2, g.ctx), false); await v.slots.scanBank(api, 2, () => {}); assert.equal(v.slots.writable(2, g.ctx), true); assert.equal(v.slots.writable(0, g.ctx), false);
  const before = user().map(hex), d = v.setName(v.init(), 'MINE'); let msgs = v.slots.store(2, 30, g.ctx, d);
  assert.equal(await def.beforeWrite(api, msgs), true); api.send(msgs); await settle(300);
  assert.deepEqual(user().map(hex).filter((x, i) => x !== before[i]).length, 1); assert.equal(hex(user()[30]), hex(toMem(d))); assert.equal(await v.slots.stored(api, 2, 30, d), true);
  user()[31] = toMem(v.setName(v.init(), 'PANEL')); msgs = v.slots.store(2, 32, g.ctx, d); assert.equal(await def.beforeWrite(api, msgs), false);
  msgs = v.slots.store(2, 32, g.ctx, d); assert.equal(await def.beforeWrite(api, msgs), true); api.send(msgs); await settle(300); assert.match(String.fromCharCode(...user()[31].slice(57, 62)), /PANEL/);
  assert.equal(voiceNameOf(await v.slots.fetch(api, 1, 73)), 'CowBell'); assert.deepEqual(errors, []); g.disconnect?.();
});
const voiceNameOf = (d) => String.fromCharCode(...d.subarray(77, 87)).trim();
