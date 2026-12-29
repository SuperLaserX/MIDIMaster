// Peavey Spectrum Synth with the demo unit. With the unit's own program: peavey-spectrum-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-spectrumsynth.js';
import * as D from '../js/devices/defs/peavey-spectrum-data.js';
import { demoProgram } from '../js/devices/defs/peavey-spectrum-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const [program] = def.objects, s = program.slots, same = (a, b, m) => assert.deepEqual([...a], [...b], m), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
function demo() {
  const sim = def.simulate(), subs = [], out = [], toasts = [], saved = [], tell = (raw) => subs.forEach((x) => { if (x.ev === 'midi' || (x.ev === 'sysex' && raw[0] === 0xf0)) x.f(Uint8Array.from(raw)); });
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const x = { ev, f }; subs.push(x); return () => subs.splice(subs.indexOf(x), 1); },
    send: (raw) => { out.push(Uint8Array.from(raw)); for (const r of sim.handle(Uint8Array.from(raw))) setImmediate(() => tell(r)); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e7, replyBps: 1e7 }, { deviceName: 'Spectrum Synth' }); client.gapAfterFn = () => 0;
  const ctx = { channel: 0, data: {}, loaded: new Set() }, g = { client, transport, objectData: ctx.data, entry: { id: 'peavey-spectrumsynth' }, ctx, emit() {}, host: { library: { put: async (x) => saved.push(x), list: async () => [] } } };
  const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), confirm: async () => true, send: (o) => { for (const m of list(o)) transport.send(m); } };
  return { sim, g, ctx, api, out, toasts, saved, send: api.send };
}
const other = (p, d) => { const { min, max } = paramRange(p), v = readParam(d, p), to = p.options ? p.options.at(-1)[0] : max; writeParam(d, p, v === to ? (p.options?.[0][0] ?? min) : to); };

test('every value has one control, and a text for each of its values', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length); const init = program.init();
  for (const p of program.params) { const d = init.slice(), { min, max } = paramRange(p); for (const x of p.options ? p.options.map(([y]) => y) : [min, Math.ceil((min + max) / 2), max]) { writeParam(d, p, x); assert.equal(readParam(d, p), x, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, x)), p.key); if (p.parse) assert.equal(p.parse(formatParam(p, x)), x); } assert.ok(D.isSafe(d), p.key); }
  const used = new Set(program.params.map((p) => p.offset)); for (let i = 0; i < D.SIZE; i++) if (!used.has(i)) assert.ok(i > 273 || [142, 154, 162, 182, 199, ...D.ENVS.flatMap(([, o]) => [o, o + 8])].includes(i), `no control for ${i}`);
  assert.deepEqual([D.WAVES.length, D.WAVES[24], D.WAVES[52], D.WAVES[102], D.WAVES[123], D.PRESETS.length, D.PRESETS[0], D.PRESETS[128 - 64], D.PRESETS[191]], [124, 'saw overdrive1', 'pulse od12', 'white noise', 'zap', 192, 'Polyana', 'Funkoid', 'Falling Down']);
});
test('messages: whole ones only, and what the editor never sends', () => {
  const d = demoProgram(3), raw = D.program(2, 5, d); assert.deepEqual([raw.length, D.parse(raw).ch, D.parse(raw).n], [670, 2, 5]); same(D.parse(raw).data, d); assert.equal(D.parse(raw.slice(0, -1)), null); assert.equal(D.parse(raw.map((x, i) => (i === 20 ? 0x31 : x))), null); assert.equal(D.parse(D.program(0, 64, d)), null);
  const own = (...b) => Uint8Array.from([0xf0, 0, 0, 0x1b, 2, 9, 0, ...b, 0xf7]); for (const b of [[2], [3], [6, 0], [0x7f], [0x7f, 0], [7, 0], [8, 0, 42, 0, 4], [8, 2, 0x4a, 0, 3], [8, 0, 5, 1, 0], [8, 1, 0x29, 0, 5]]) assert.ok(def.skipOnSend(own(...b)), `${b}`);
  assert.ok(def.skipOnSend(Uint8Array.from([0xb3, 27, 0]))); assert.equal(def.skipOnSend(Uint8Array.from([0xb3, 28, 0])), null); assert.ok(def.skipOnSend(Uint8Array.from([0xf0, 0x41, 1, 0xf7]))); assert.equal(def.skipOnSend(raw), null);
  for (const [o, max] of D.LIMITS) { const x = d.slice(); x[o] = max + 1; assert.ok(def.skipOnSend(D.program(0, 1, x)), `${o}`); assert.ok(D.isSafe(D.safe(x))); assert.equal(D.safe(x)[o], 0); } assert.ok(def.recognise(raw)); assert.ok(def.isRequest(D.askProgram(0, 1)));
});
test('live: each control, all values, Init; nothing unsafe leaves the editor', () => {
  const { sim, api, ctx, send, out } = demo(), x = demoProgram(9); send(s.recall(0, 9, ctx)); send(program.sendAll.build(demoProgram(40), ctx)); same(sim.state.edit, demoProgram(40)); send(s.recall(0, 9, ctx));
  for (const p of program.params) { other(p, x); send(program.sendParam(p, 0, x, ctx)); } same(sim.state.edit, x); same(sim.state.user[9], demoProgram(9));
  program.actions[0].run(api); same(sim.state.edit, D.initProgram()); send(program.sendAll.build(new Uint8Array(D.SIZE).fill(255), ctx)); assert.equal(sim.state.restarts, 0); for (const m of out) assert.equal(def.skipOnSend(m), null);
});
test('a store: a copy of all first, after a preset too; read back, Put back; the copy fills an empty unit', async () => {
  const { sim, api, g, ctx, send, saved } = demo(), was = sim.state.user[9].slice(), x = demoProgram(61), out = s.store(0, 9, ctx, x); send(s.recall(2, 5, ctx)); assert.equal(sim.state.program, 133);
  assert.equal(T.putBack.available(g), false); assert.equal(await def.beforeWrite(api, out), true); assert.equal(saved.length, 1); send(s.recall(2, 5, ctx)); send(out); assert.equal(sim.state.program, 9); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] }); same(sim.state.user[9], x); assert.equal(await s.stored(api, 0, 9, x), true); assert.equal(await s.stored(api, 0, 8, x), false);
  assert.deepEqual((await def.afterSend(api, s.store(0, 3, ctx, x))).lost, ['program 03']); await T.putBack.run(api); same(sim.state.user[9], was); assert.equal(T.putBack.available(g), false); assert.deepEqual(s.store(1, 3, ctx, x), []);
  // a file: one message without a selection, while a preset plays
  const file = [D.program(0, 12, x)]; send(s.recall(2, 100, ctx)); await def.beforeWrite(api, file); send(file); assert.deepEqual((await def.afterSend(api, file)).lost, []);
  const fresh = demo(), msgs = []; fresh.sim.state.user.forEach((d) => d.fill(0)); for (let i = 0; i < saved[0].bytes.length; i += 670) msgs.push(saved[0].bytes.slice(i, i + 670)); assert.equal(msgs.length, 64); for (const m of msgs) { assert.equal(def.skipOnSend(m), null); fresh.send(m); } fresh.sim.state.user.forEach((d, n) => assert.ok(T.same(d, demoProgram(n))));
});
test('programs and presets: read, selected, refused; the presets of a firmware file', async () => {
  const { sim, api, ctx } = demo(); same(await s.fetch(api, 0, 7), demoProgram(7)); assert.equal(sim.state.program, 7); const names = []; await s.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names.length, names[3]], [64, '(own program)']);
  assert.match(s.cannotRead(1, 3), /Load from firmware/); assert.equal(s.cannotRead(2, 63), null); assert.ok(s.cannotRead(2, 64)); await assert.rejects(s.fetch(api, 1, 3), /does not send/); await assert.rejects(s.fetch(api, 2, 3), /does not send/); // (the demo unit has presets of its own)
  assert.deepEqual([s.names(1)[0], s.names(2)[127], s.names(0), s.slotLabel(2, 127)], ['Polyana', 'Falling Down', null, '255']); await assert.rejects(T.fw.read([{ name: 'a.bin', bytes: new Uint8Array(131072) }]), /no Spectrum Synth presets/);
  const own = new Uint8Array(D.SIZE * 192); for (let n = 0; n < 192; n++) own.set(demoProgram(n), n * D.SIZE); T.fw.use(own); same(await s.fetch(api, 2, 127), demoProgram(191)); assert.equal(sim.state.program, 255); assert.equal(s.cannotRead(1, 3), null); T.fw.clear(); void ctx;
});
test('no answer; the whole dump and its files', async () => {
  const { sim, api, g } = demo(), all = [], ctx = { channel: 0 }; sim.handle([0xb0, 32, 1]); sim.handle([0xc0, 5]);
  for (const step of def.fullDump) { const r = step.bytes(ctx).flatMap((m) => sim.handle(Uint8Array.from(m))); assert.equal(r.length, 1); assert.ok(step.accept(r[0])); all.push(r[0]); }
  const items = def.libraryItems(all); assert.deepEqual([items.length, items[63].label], [64, 'Program 63']); same(items[7].data, demoProgram(7)); same(program.fromSyx([Uint8Array.from(program.toSyx(demoProgram(4), ctx))]), demoProgram(4));
  g.ctx.channel = 4; await assert.rejects(s.fetch(api, 0, 1), /did not answer/);
});
test('translator: own programs whole, others as waves, filter and envelopes', () => {
  for (let n = 0; n < 20; n++) { const d = demoProgram(n), c = program.toCommon(d); same(program.fromCommon(structuredClone(c)).data, d); delete c.extra; const x = program.fromCommon(c), again = program.toCommon(x.data); assert.ok(D.isSafe(x.data)); const on = c.osc.filter((o) => o.on); assert.deepEqual(again.osc.filter((o) => o.on).map((o) => o.wave), on.map((o) => o.wave)); assert.deepEqual([again.filter.cutoff, again.filter.type, again.amp.env.attack], [c.filter.cutoff, c.filter.type, c.amp.env.attack]); }
  const x = program.fromCommon({ osc: [{ wave: 'square', pulseWidth: 0.26, coarse: 60 }, { wave: 'rom:Slap Bass' }, { wave: 'saw' }, { wave: 'sine' }, { wave: 'saw' }], filter: { type: 'bpf', cutoff: 0.5, envDepth: 0.5 }, effects: { reverb: { level: 0.4 } }, voice: { mode: 'mono', bendUp: 30, portamento: { on: true, time: 0.3 } } });
  assert.equal(D.WAVES[x.data[0]], 'pwm26'); assert.deepEqual([x.data[D.TYPE], x.data[177], x.data[178], x.data[42], x.data[225]], [2, 1, 24, 2, 2]); assert.ok(x.report.dropped.length >= 2 && x.report.approximated.length >= 2); assert.equal(x.choices.length, 1);
});
