// Fender Cyber-Twin SE: the printed messages, every setting, preset copies, two posted dumps of the first Cyber-Twin, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { FX, VALS, nameOf } from '../js/devices/defs/fender-cyber-twin-se.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2, deviceId: 16 }, [amp, preset] = def.objects, T = def._test, p = (k) => amp.params.find((x) => x.key === k), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16));
// made here in the form of the first Cyber-Twin's packets: the high bits of seven bytes come first, all bytes together make 0 with XOR
const OLD = (() => { const b = [8, 0x21, 0x11, 2, 0, 1, 0x2a, 0, ...[...'My lead'].map((c) => c.charCodeAt(0)), 0, ...[...' sound '].map((c) => c.charCodeAt(0)), 5, 32, 32, 0x24, 0x0c, 0x40, 0x42, 0x71]; return [[0xf0, 8, 0x21, 0x11, 2, 0xf7], [0xf0, ...b, b.reduce((a, x) => a ^ x, 0), 0xf7], [0xf0, 8, 0x21, 0x11, 2, 0x7b, 0xf7]]; })();

test('messages as printed', () => {
  assert.deepEqual(p('fx').send(42, ctx)[0], hex('F0 08 10 12 05 03 2A 7B F7')); assert.deepEqual(p('byp').send(8, ctx)[0], hex('F0 08 10 12 05 0C 08 7B F7')); assert.deepEqual(p('rdiff').send(5, ctx)[0], [0xb2, 118, 5]);
  assert.deepEqual(T.request(ctx, 2), hex('F0 08 10 21 04 23 00 00 00 02 7B F7')); assert.deepEqual(amp.slots.recall(3, 49, ctx), [[0xb2, 0, 0], [0xb2, 32, 3], [0xc2, 49]]);
  assert.deepEqual(T.SETTINGS.map((s) => s.x.options?.length ?? 0), [6, 2, 16, 43, 11, 9, 4, 5, 0, 3, 17, 17, 9]); assert.equal(FX.length, 43); assert.equal(VALS.length, 43); assert.ok(VALS.slice(1).every((v) => v.length === 5));
  assert.deepEqual([FX[0x15], FX[0x1c], FX[0x25], VALS[0x28][2], VALS[0x24][3]], ['Triangle Flange', 'Ring Mod+Delay', 'Fuzz+Pedal Wah', '~Echo time', '?Peak (LowQ or HighQ)']);
});
test('every setting reaches the amplifier alone, and comes back when it is turned there', () => {
  const unit = def.simulate(); let page = amp.init();
  for (const x of amp.params) for (const v of x.options ? x.options.map(([n]) => n) : [0, 1, 64, 127]) { const d = Uint8Array.from(unit.state.data); writeParam(d, x, v); assert.equal(readParam(d, x), v); for (const m of x.send(v, ctx, d)) { unit.handle(m); page = amp.receive(m, page); } assert.deepEqual(unit.state.data, d, x.key); assert.deepEqual(page, d, x.key); }
  assert.deepEqual([0, 40, 124 / 2, 100, 127].map(p('gain').format), ['1.0', '3.8', '5.4', '8.1', '10.0']); assert.equal(p('gain').parse('10.0'), 127); assert.equal(amp.receive([0xb2, 74, 3], page), null); assert.equal(amp.receive(T.setting(ctx, 3, 99), page), null);
});
test('the whole page: all but Master volume, and back from a file', () => { const d = amp.init(); d[T.AT.fx] = 9; d[T.AT.master] = 100; const msgs = amp.sendAll.build(d, ctx); assert.equal(msgs.length, T.ROWS.length - 1); assert.ok(!msgs.some((m) => m[1] === 109 && m[0] === 0xb2)); const back = amp.fromSyx(msgs); d[T.AT.master] = 0; assert.deepEqual(back, d); });
test('the effect gives its values their names', () => { const d = amp.init(); assert.ok(p('v1').dynamic(d).hidden); d[T.AT.fx] = 11; assert.deepEqual([p('v1').dynamic(d).label, p('v3').dynamic(d).label], ['Rate', 'Offset']); assert.equal(p('v1').dynamic(d).format, undefined); assert.equal(p('v2').dynamic(d).format(127), '10.0'); });
test('a preset copy: read with either number, sent back as it came', async () => {
  for (const only of [0x21, 0x12]) {
    const unit = def.simulate(), api = { ctx, request: async (b, ok, get) => { if (b[3] === only) for (const r of unit.handle(b)) if (ok(r)) return get(r); throw new Error('No reply'); } };
    const d = await preset.fetch(api); assert.equal(preset.name(d), 'Demo preset'); const m = preset.sendAll.build(d); assert.equal(m.length, 3); for (const x of m) unit.handle(x); assert.deepEqual(unit.state.taken, m); assert.deepEqual(preset.fromSyx(m), d); assert.match(preset.params[0].get(d), /Demo preset, 68 bytes/);
    let live = null; for (const x of m) live = preset.receive(x) ?? live; assert.deepEqual(live, d); assert.equal(def.libraryItems([...m, ...m]).length, 2); assert.deepEqual(m.map(def.gapAfter), [200, 200, 200]);
  }
  await assert.rejects(preset.fetch({ ctx, request: async () => { throw new Error('x'); } }), /No answer/); assert.equal(preset.fromSyx([OLD[0], OLD[2]]), null);
});
test('presets of the first Cyber-Twin are known; other messages are not', () => {
  assert.equal(nameOf(OLD), 'My lead sound'); assert.ok(OLD.every(def.recognise)); assert.match(def.describe(OLD[1]), /^Fender Cyber-Twin part/); assert.ok(!def.recognise(hex('F0 08 10 12 05 0D 00 7B F7'))); assert.ok(!def.recognise(hex('F0 7E 10 7F 00 F7')));
  assert.match(def.sendQuestion([hex('F0 08 10 12 03 00 01 02 F7')]), /100 presets/); assert.equal(def.sendQuestion(OLD), null);
});
test('translator', () => {
  const d = amp.init(); d[T.AT.fx] = 0x16; d[T.AT.comp] = 1; const c = amp.toCommon(d); assert.deepEqual(amp.fromCommon(c).data, d); assert.ok(c.effects.delay && c.effects.modulation.type === 'Chorus'); const back = amp.fromCommon({ ...c, extra: undefined }); assert.equal(back.data[T.AT.fx], 0x16); assert.ok(Math.abs(back.data[T.AT.v1] - d[T.AT.v1]) < 2); assert.equal(back.data[T.AT.rtype], 7);
  for (let t = 0; t < 43; t++) { d[T.AT.fx] = t; const e = amp.toCommon(d).effects; for (const x of Object.values(e)) for (const v of Object.values(x)) assert.ok(typeof v !== 'number' || Number.isFinite(v)); const r = amp.fromCommon({ effects: e }).data; for (const x of amp.params) { const v = readParam(r, x); assert.ok(x.options ? x.options.some(([n]) => n === v) : v >= 0 && v < 128, x.key); } }
  assert.equal(amp.fromCommon({ effects: { modulation: { type: 'Tremolo', rate: 1 } } }).data[T.AT.fx], 11); assert.equal(amp.fromCommon({ effects: { pitch: { cents: 0 } } }).data[T.AT.v1], 64); assert.ok(amp.fromCommon({}).report.dropped.length);
});
