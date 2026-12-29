// Peavey DPM V3 and DPM 4 with the demo units. With the units' own programs: peavey-dpm-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import v3, { _test as T3 } from '../js/devices/defs/peavey-dpm3.js';
import v4, { _test as T4 } from '../js/devices/defs/peavey-dpm4.js';
import * as D from '../js/devices/defs/peavey-dpm-data.js';
import * as S from '../js/devices/defs/peavey-dpm-samples.js';
import { demoProgram } from '../js/devices/defs/peavey-dpm-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const BOTH = [[v3, T3], [v4, T4]], same = (a, b, m) => assert.deepEqual([...a], [...b], m), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
function demo(def, name) {
  const sim = def.simulate(), subs = [], out = [], toasts = [], errors = [];
  const tell = (raw) => subs.forEach((s) => { if (s.ev === 'midi' || (s.ev === 'sysex' && raw[0] === 0xf0)) s.f(Uint8Array.from(raw)); });
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const s = { ev, f }; subs.push(s); return () => subs.splice(subs.indexOf(s), 1); },
    send: (raw) => { out.push(Uint8Array.from(raw)); const back = sim.handle(Uint8Array.from(raw)); for (const r of back) setImmediate(() => tell(r)); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e7, replyBps: 1e7 }, { deviceName: name }); client.gapAfterFn = () => 0;
  const g = { client, transport, objectData: {}, entry: { id: def.deviceIds[0], model: name }, job: null, toast: (t) => toasts.push(t), emit() {}, on: () => () => {}, setBusy() {}, error: (e) => errors.push(e.message) }, ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx;
  const saved = []; g.host = { library: { put: async (x) => saved.push(x) } };
  const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), confirm: async () => true, send: (o) => { for (const m of list(o)) transport.send(m); } };
  return { sim, g, ctx, api, out, toasts, errors, saved, send: api.send };
}

test('every value has one control and a text for each of its values', () => {
  for (const [def, { M }] of BOTH) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const init = o.init();
    for (const p of o.params) { const d = init.slice(), { min, max } = paramRange(p), v = readParam(d, p); assert.ok(v >= min && v <= max, `${M.name} ${o.key} ${p.key} = ${v}`); for (const x of p.options ? p.options.map(([y]) => y) : [min, Math.ceil((min + max) / 2), max]) { writeParam(d, p, x); assert.equal(readParam(d, p), x, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, x)), p.key); if (p.parse) assert.equal(p.parse(formatParam(p, x)), x, `${p.key} ${formatParam(p, x)}`); } }
  }
  const text = (def, key, v) => formatParam(def.objects[0].params.find((p) => p.key === key), v);
  assert.deepEqual([text(v3, 'fx1aReverbTime', 80), text(v3, 'fx1aReverbTime', 81), text(v3, 'fx1aReverbTime', 102), text(v3, 'fx1aDelayTimeL', 0), text(v3, 'fx1aChorusDelay', 1), text(v3, 'fx1aReverbMix', 30), text(v3, 'lfo1Delay', 3), text(v3, 'osc1Wave', 116), text(v3, 'link2Program', 200)], ['8.0 s', '9.0 s', '30.0 s', '2.5 ms', '1.0 ms', '70:30', '15 ms', 'RAM wave 2', 'P199']);
  assert.deepEqual([text(v4, 'osc1Wave', 1), text(v4, 'osc2Wave', 0), text(v4, 'osc1Wave', 187), text(v4, 'env1Loop', 1), text(v4, 'link1Program', 255)], ['SINE', 'OFF', 'RAM wave 1', '0→→3K', 'OFF']);
});
test('messages: whole ones only, and what the editor never sends', () => {
  for (const [def, { P, M }] of BOTH) {
    const d = demoProgram(M, 3), raw = P.program(2, 5, d); assert.deepEqual([raw.length, P.parse(raw).ch, P.parse(raw).n], [M.v3 ? 486 : 466, 2, 5]); same(P.parse(raw).data, d); assert.equal(P.parse(raw.slice(0, -1)), null); assert.equal(P.parse(raw.map((x, i) => (i === 20 ? 0x31 : x))), null);
    for (const cmd of [0x07, 0x0c, 0x0d, 0x10, 0x40, 0x7e]) assert.ok(def.skipOnSend(P.message(0, cmd, 0)), `${cmd}`); assert.ok(def.skipOnSend(Uint8Array.from([0xf0, 0x41, 1, 0xf7]))); assert.equal(def.skipOnSend(raw), null); if (!M.v3) for (const cmd of [6, 8, 9, 10, 11]) assert.ok(def.skipOnSend(P.message(0, cmd, 0)));
    assert.ok(def.recognise(raw)); assert.ok(!def.recognise(P.askProgram(0, 1))); assert.ok(def.isRequest(P.askProgram(0, 1)));
  }
  assert.ok(!v3.recognise(T4.P.program(0, 1, demoProgram(T4.M, 1)))); assert.deepEqual([D.weight(1, 1), D.weight(8, 3), D.weight(8, 8), D.weight(0, 0)], [84, 74, 110, 0]);
});
test('V3: the edit buffer, single changes, the name, the whole program', async () => {
  const { sim, api, ctx, send, out } = demo(v3, 'DPM V3'), [program] = v3.objects, { M } = T3; const d = await program.fetch(api); same(d, sim.state.edit); assert.deepEqual([...out[1]], [0xb0, 64, 0]);
  for (const p of program.params.filter((q) => !/^fx[12]Type$/.test(q.key))) { writeParam(d, p, readParam(d, p) === paramRange(p).max ? paramRange(p).min : paramRange(p).max); send(program.sendParam(p, 0, d, ctx)); } same(sim.state.edit, d);
  D.setName(M, d, 'Other'); send(program.nameField.send(d, ctx)); assert.equal(D.nameOf(M, sim.state.edit), 'Other'); const x = demoProgram(M, 40); send(program.sendAll.build(x, ctx)); same(sim.state.edit, x);
});
for (const [def, T] of BOTH) test(`${T.M.name}: names, a store with its backup, read back, Put back`, async () => {
  const { sim, api, g, ctx, send, saved, toasts } = demo(def, T.M.name), { M } = T, s = def.objects[0].slots, bank = M.banks - 1, n = bank * 100 + 9, was = sim.state.programs[n].slice(), names = [];
  if (s.scanBank) { await s.scanBank(api, 1, (i, name) => { names[i] = name; }); assert.deepEqual([names.length, names[3]], [100, D.nameOf(M, sim.state.programs[103])]); } assert.equal(await s.fetchName(api, bank, 9), D.nameOf(M, was)); same(await s.fetch(api, bank, 9), was); assert.equal(sim.state.program, n);
  const x = demoProgram(M, 61); if (!M.v3) { x[0xcb] = 28; x[0xe3] = 77; } const out = s.store(bank, 9, ctx, x); assert.equal(T.putBack.available(g), false); assert.equal(await def.beforeWrite(api, out), true); assert.equal(saved.length, 1); assert.equal(await s.stored(api, bank, 9, x), false); send(out);
  assert.equal(await s.stored(api, bank, 9, x), true); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] }); if (!M.v3) assert.match(toasts.at(-1), /last value of a dump.*FX2 B: Reverb, Time/);
  assert.deepEqual((await def.afterSend(api, s.store(0, 3, ctx, x))).lost, [M.v3 ? 'program P003' : 'program 03']); assert.equal(T.putBack.available(g), true); await T.putBack.run(api); assert.ok(T.same('program', sim.state.programs[n], was)); assert.equal(T.putBack.available(g), false);
  // the backup puts everything back into an empty unit
  const other = demo(def, M.name); other.sim.state.programs = other.sim.state.programs.map(() => D.initProgram(M)); other.sim.state.kits.fill(0); const msgs = []; for (let i = 0, a = saved[0].bytes; i < a.length;) { const e = a.indexOf(0xf7, i); msgs.push(a.slice(i, e + 1)); i = e + 1; }
  for (const m of msgs) { assert.equal(def.skipOnSend(m), null); other.send(m); } const fresh = def.simulate().state; assert.ok(other.sim.state.programs.every((p, i) => T.same('program', p, fresh.programs[i]))); assert.ok(T.same('kits', other.sim.state.kits, fresh.kits));
});
for (const [def, T] of BOTH) test(`${T.M.name}: kits and settings written, read back, put back; a new channel`, async () => {
  const { sim, api, ctx, toasts } = demo(def, T.M.name), [, kits, settings] = def.objects, { M } = T;
  api.data = await kits.fetch(api); const k = sim.state.kits.slice(); api.data[5] ^= 3; api.data[M.piece * 40] = M.v3 ? 7 : 0; api.data[M.size.kits - 1] ^= 1; assert.equal(await kits.actions[0].run(api), true); assert.ok(T.same('kits', sim.state.kits, api.data)); assert.match(toasts.at(-2), /KIT9, piece 32/); await kits.actions[1].run(api); assert.ok(T.same('kits', sim.state.kits, k));
  const d = await settings.fetch(api), g0 = sim.state.global.slice(); for (const p of settings.params.filter((q) => !q.readOnly && q.key !== 'channel')) { const { min, max } = paramRange(p); writeParam(d, p, readParam(d, p) === max ? min : max); } if (M.v3) d[3] = 0; else d[4] = 0; api.data = d; assert.equal(await settings.actions[0].run(api), true); d[M.v3 ? 3 : 4] = 1; assert.ok(T.same('global', sim.state.global, d)); await settings.actions[1].run(api); same(sim.state.global, g0);
  api.data = g0.slice(); api.data[1] = 5; assert.equal(await settings.actions[0].run(api), true); assert.match(toasts.at(-1), /channel 6 in the editor/); await assert.rejects(settings.fetch(api), /did not answer/); ctx.channel = 5; assert.equal((await settings.fetch(api))[1], 5);
});
for (const [def, T] of BOTH) test(`${T.M.name}: the whole dump and its files`, async () => {
  const { sim } = demo(def, T.M.name), { M, P } = T, ctx = { channel: 0 }, all = [];
  for (const s of def.fullDump) { const r = sim.handle(Uint8Array.from(s.bytes(ctx))); assert.equal(r.length, 1); assert.ok(s.accept(r[0]), s.label); all.push(r[0]); }
  const items = def.libraryItems(all); assert.deepEqual(['program', 'kits', 'global'].map((o) => items.filter((i) => i.object === o).length), [M.programs, 1, 1]); assert.equal(items[M.programs - 1].label, M.v3 ? 'Program P199' : 'Program 99'); same(items[7].data, sim.state.programs[7]);
  if (M.v3) { assert.equal(all[0].length, 95210); assert.equal(T.storesOf([all[0]]).size, 200); const half = P.pack(0, [9, 1], sim.state.programs.slice(100).reduce((a, p, i) => { a.set(p, i * 238); return a; }, new Uint8Array(23800))); assert.deepEqual([...T.storesOf([half]).keys()].slice(0, 2), ['p100', 'p101']); assert.equal(def.libraryItems([half])[4].label, 'Program P104'); assert.equal(P.parse(P.message(0, 9, 1)), null); }
  for (const o of def.objects) { const d = o.key === 'program' ? sim.state.programs[4] : sim.state[o.key]; same(o.fromSyx([o.toSyx(d, ctx)].map((x) => Uint8Array.from(x))), d); }
});
test('V3: nothing is read from or stored in a bank while the unit selects none; the whole dump and Put back work', async () => {
  const { sim, api, ctx, send } = demo(v3, 'DPM V3'), s = v3.objects[0].slots, x = demoProgram(T3.M, 61);
  for (const [at, v, text] of [[3, 0xf7, /PROGRAMS is IGNOR/], [297, 1, /program map is on/], [0, 3, /MULTI2/]]) { const g0 = sim.state.global.slice(); sim.state.global[at] = v; await assert.rejects(v3.beforeWrite(api, s.store(1, 9, ctx, x)), text); await assert.rejects(s.fetch(api, 1, 9), text); sim.state.global = g0; }
  sim.state.global[0] = 3; const was = sim.state.programs.map((p) => p.slice()), other = Uint8Array.from({ length: 47600 }, (_, i) => x[i % 238]), out = [T3.P.programs(0, other)]; assert.equal(await v3.beforeWrite(api, out), true); send(out); assert.deepEqual(await v3.afterSend(api, out), { lost: [], unread: [] }); same(sim.state.programs[150], x);
  await T3.putBack.run(api); assert.ok(sim.state.programs.every((p, i) => T3.same('program', p, was[i])));
});
test('translators: own programs whole, others as two waves, filter and effects', () => {
  for (const [def, { M }] of BOTH) {
    const [o] = def.objects; for (let n = 0; n < 12; n++) { const d = demoProgram(M, n), c = o.toCommon(d); same(o.fromCommon(structuredClone(c)).data, d); delete c.extra; const x = o.fromCommon(c), again = o.toCommon(x.data); assert.equal(again.osc[0].wave, c.osc[0].wave); assert.equal(again.filter.cutoff, c.filter.cutoff); assert.ok(D.weight(x.data[M.fxAt.type], x.data[M.fxAt.type + 1]) <= 100); }
    const x = o.fromCommon({ name: 'A long name of a pad', osc: [{ wave: 'square', pulseWidth: 0.25, coarse: 60 }, { wave: 'rom:Slap Bass' }, { wave: 'saw' }], filter: { type: 'hpf', cutoff: 0.5, envDepth: 0.5, env: { attack: 0.2, decay: 0.4, sustain: 0.5, release: 0.3 } }, effects: { reverb: { level: 0.4 }, delay: { level: 0.2 } }, voice: { mode: 'mono', bendUp: 2 } });
    assert.equal(M.waves[x.data[M.v3 ? 13 : 7] - M.waveBase], '25%PUL'); assert.ok(x.report.dropped.length >= 2 && x.report.approximated.length >= 2); assert.equal(x.choices.length, 1); assert.equal(o.toCommon(x.data).filter.env.sustain, 0.5 * 100 / 99 > 0.5 ? Math.round(0.5 * 99) / 99 : 0);
  }
});
for (const [def, { M }] of BOTH) test(`${M.name}: samples as WAV files, both ways`, async () => {
  const x = demo(def, M.name), tools = S.sampleTools(M), notes = [], answer = {}, read = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => tools.readList(x.g, io) });
  const form = async (_t, fields, _ok, note) => { notes.push(note); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...answer }; }, add = (name, bytes, have = null) => tools.add(x.g, { list: have, form, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }] });
  const all = await read(); assert.deepEqual(all.map((s) => [s.n, s.words, s.rate, s.loop]), [[0, 3000, 44099, null], [1, 2000, 32000, { start: 1500, end: 1999 }]]);
  const files = await tools.save(x.g, all, { save: (_d, name) => { x.name = name; } }); assert.match(x.name, /^dpm[34]-samples\.zip$/); const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop.start, w.loop.end], [2000, 32000, 1500, 1999]);
  answer.check = 'yes'; const now = await add('a.wav', files[1].bytes); assert.deepEqual(x.errors, []); same(x.sim.state.samples[2].words, x.sim.state.samples[1].words); assert.equal(now.length, 3); assert.deepEqual(await read(), now); assert.equal(/edit buffer/.test(notes.at(-1)), M.v3);
  const tone = Int16Array.from({ length: 3000 }, (_, i) => 9000 * Math.sin(i / 9)), wav = new Uint8Array(writeWav([tone], 44100, { start: 100, end: 1000, alternate: true })); const more = await add('b.wav', wav); assert.match(notes.at(-1), /both directions.*after the loop is left out/); assert.deepEqual([more[3].words, more[3].loop.start], [1900, 100]);
  assert.equal(await add('c.wav', wav, all), null); assert.match(x.errors.at(-1), /have changed/); assert.equal(x.sim.state.samples.length, 4); // an old list: nothing is replaced
  x.g.transport.send = () => {}; assert.equal(await read(), null); assert.match(x.errors.at(-1), /did not answer/);
});
