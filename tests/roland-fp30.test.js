// Roland FP-30 (roland-fp30.js): the piano's own settings both ways, the GS sound source one way. What its OS does with the messages:
// tests/roland-fp30-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T } = await import('../js/devices/defs/roland-fp30.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');

const { GS } = T, ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const obj = (key) => def.objects.find((o) => o.key === key), param = (key, p) => obj(key).params.find((x) => x.key === p), settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
const random = (o, d, skip = () => false) => { for (const p of o.params) if (!p.readOnly && !skip(p)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
const host = (errors) => ({
  demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
  device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
});

test('no message goes out that updates, formats or resets the unit', () => {
  const all = [...def.objects.flatMap((o) => list(o.sendAll.build(o.init(), ctx))), ...obj('piano').params.filter((p) => p.send).flatMap((p) => list(p.send(readParam(obj('piano').init(), p), ctx, obj('piano').init())))].filter((m) => m[0] === 0xf0);
  for (const m of all) if (m[3] === 0) assert.ok(m[8] === 1 && !m[9] && [1, 2, 3, 5].includes(m[10]), hex(m)); else assert.ok(m[3] === 0x42 && m[4] === 0x12 && [0x40, 0x41].includes(m[5]) && !(m[5] === 0x40 && !m[6] && m[7] > 6), hex(m));
});

test('whole sends arrive in the demo unit, and files come back', () => {
  for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system'], ['gsEffect', 'effect'], ['piano', 'piano']]) {
    const sim = def.simulate(), o = obj(key), d = random(o, o.init(), (p) => p.group === 'Voice reserve' || ['Tone', 'Drum part'].includes(p.label) && key === 'gsParts' || /Macro/.test(p.key) || (key === 'piano' && /playAll|playing|accompaniment|leftPart|rightPart|metronome/.test(p.key)));
    if (key === 'piano') d[0x13] = Math.min(d[0x13], 20 * d[0x14] + 20);
    for (const m of list(o.sendAll.build(d, ctx))) sim.handle(u8(m));
    const got = key === 'gsEffect' || key === 'piano' ? sim.state[area] : sim.state.gs[area];
    if (key === 'piano') { assert.equal(hex(got.subarray(0, 32)), hex(d.subarray(0, 32))); assert.deepEqual([got[37], got[44], got[45], got[58]], [d[37], d[44], d[45], d[58]]); } else assert.equal(hex(got), hex(d), key);
    const flat = o.toSyx(d, ctx), msgs = []; let from = 0; flat.forEach((x, i) => { if (x === 0xf7) { msgs.push(u8(flat.slice(from, i + 1))); from = i + 1; } });
    assert.ok(msgs.every((m) => m[0] === 0xf0), `${key}: only SysEx in a file`); const back = o.fromSyx(msgs);
    if (key === 'piano') assert.equal(hex(back.subarray(0, 32)), hex(d.subarray(0, 32))); else assert.equal(hex(back), hex(d), `${key} file`);
    const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object), [key]); assert.ok(msgs.some(def.recognise)); assert.ok(msgs.every((m) => def.describe(m)));
  }
});

test('the demo unit takes no piano setting before the connection, and answers requests', () => {
  const sim = def.simulate(), volume = u8(T.own(2, 0x13, [33])); assert.deepEqual(sim.handle(volume), []); assert.notEqual(sim.state.piano[0x13], 33);
  for (const m of T.CONNECT) sim.handle(u8(m)); sim.handle(volume); assert.equal(sim.state.piano[0x13], 33);
  assert.equal(hex(sim.handle(u8(T.ask(2, 0x13, 1)))[0]), hex(volume)); const bad = u8(volume); bad[12] = 44; assert.equal(sim.handle(bad), null); assert.equal(sim.state.piano[0x13], 33);
});

test('tones: bank number 0 goes out first, but not over another part of the channel', () => {
  const d = obj('gsParts').init(), tone = GS.PARTS.find((p) => p.block === 1 && !p.a && p.mid === 0x10), kit = GS.PARTS.find((p) => !p.block && !p.a && p.mid === 0x10);
  const out = list(obj('gsParts').sendParam(tone, 24, d, ctx)); assert.deepEqual(out.map((m) => Array.from(m).slice(0, 3)), [[0xb0, 32, 0], [0xc0, 24], [0xf0, 0x41, 0x10]]);
  assert.equal(list(obj('gsParts').sendParam(kit, 24, d, ctx)).length, 1);
  d[2 * 112 + 4] = 0; assert.equal(list(obj('gsParts').sendParam(tone, 24, d, ctx)).length, 1);
});

test('a type change of the effect brings its values and goes to the parts that use it', () => {
  const o = obj('gsEffect'), d = o.init(), type = o.params[0]; d[0x17] = 99; writeParam(d, param('gsEffect', 'part3'), 1);
  const out = list(type.send(0x0110, ctx, d)); assert.deepEqual(out.map((m) => Array.from(m).slice(5, -2)), [[0x40, 3, 0, 1, 0x10], [0x40, 0x43, 0x23, 1, 0x10]]);
  writeParam(d, type, 0x0110); type.after(d, 0x0110); assert.equal(d[0x17], 99); assert.ok(o.params.filter((p) => /^Parameter/.test(p.label) && !p.dynamic(d).hidden).length > 0);
  for (const [v] of type.options) { writeParam(d, type, v); type.after(d, v); for (const p of o.params) if (p.dynamic) { const x = p.dynamic(d); if (!x.hidden) { assert.ok(x.label); if (x.options) assert.ok(x.options.some(([y]) => y === d[p.offset]), `${v.toString(16)} ${x.label}`); } } }
});

test('the pages follow the unit, a GS reset and the commands', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [];
  const g = new GenericContext(host(errors), { id: 'roland-fp30', maker: 'Roland', model: 'FP-30', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(); def.status(g); await settle(300);
  const api = (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {}, form: async () => ({ ch: '2', tone: '3' }) }), sim = g.transport.sim, piano = obj('piano');
  g.setObjectData('piano', await piano.fetch(api('piano'))); await settle(); assert.equal(hex(g.objectData.piano), hex(sim.state.piano));
  g.transport.on('sysex', (raw) => { const next = piano.receive(raw, g.objectData.piano, g.ctx); if (next) g.setObjectData('piano', next); }); // (the page does this: views/editor.js)
  const act = (key, label) => obj(key).actions.find((a) => a.label === label).run(api(key));
  // the switches send a command that turns the unit's setting over; the unit answers with what it did
  assert.ok(g.setParam(piano, param('piano', 'metronome'), 1)); await settle(); assert.equal(sim.state.piano[36 + 15], 1); assert.equal(g.objectData.piano[36 + 15], 1);
  assert.ok(g.setParam(piano, param('piano', 'metronome'), 0)); await settle(); assert.equal(sim.state.piano[36 + 15], 0);
  await act('piano', 'Next song'); await settle(300); assert.equal(sim.state.piano[0x12], 1); const page = piano.receive(u8(T.own(2, 0x10, [1, 0, 7])), g.objectData.piano, g.ctx); assert.equal(page[0x12], 7);
  assert.equal(piano.receive(u8([0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0, 4, 1, 0x3b, 0xf7]), g.objectData.piano, g.ctx), null);
  g.setParam(piano, param('piano', 'tempo'), 300); g.setParam(piano, param('piano', 'transpose'), 60); g.setParam(piano, param('piano', 'octave'), 65); await settle(); assert.deepEqual([...sim.state.piano.subarray(44, 46), sim.state.piano[37], sim.state.piano[2], sim.state.piano[4]], [2, 44, 60, 65, 65]);
  const d = u8(g.objectData.gsParts); d[112 + 8] = 5; g.setObjectData('gsParts', d); const fx = u8(obj('gsEffect').init()); fx[32] = 1; g.setObjectData('gsEffect', fx);
  assert.equal(await act('gsParts', 'Send everything'), true); await settle(2500); assert.equal(hex(sim.state.gs.parts), hex(d)); assert.equal(hex(sim.state.effect), hex(fx));
  await act('gsParts', 'GS reset'); await settle(); assert.equal(hex(g.objectData.gsParts), hex(obj('gsParts').init())); assert.equal(hex(g.objectData.gsEffect), hex(fx));
  await act('gsParts', 'All tones'); assert.deepEqual(errors, []); g.disconnect?.();
});
