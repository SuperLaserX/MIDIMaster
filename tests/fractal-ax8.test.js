// Fractal Audio AX8: messages, the image of a preset, grid, scenes, modifiers, texts of values, the translator, what is never sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { CMD, _test, dumpOf, imageOf, keyTakes, msg, read } from '../js/devices/defs/fractal-ax8.js';
import { readParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

const { F, params, preset, globals, targetNo } = _test, ctx = { channel: 0, settings: {} }, by = new Map(params.map((p) => [p.key, p])), hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');
const sent = (key, v, d, o = preset) => { const out = []; change(o, o === preset ? by.get(key) : o.params.find((p) => p.key === key), v, d, ctx, (m) => out.push(...(m[0] instanceof Uint8Array ? m : [m]))); return out.map(hex); };
const withDelay = () => { const d = F.blank(); F.setCell(d, F.inRow(4), 112); return d; };

test('keys, sections and groups', () => {
  assert.equal(new Set(params.map((p) => p.key)).size, params.length); const s = new Set(preset.sections.map((x) => x.key)); assert.ok(params.every((p) => s.has(p.section)));
  const d = F.blank(); for (const p of params) { const v = readParam(d, { ...p, ...p.dynamic?.(d, ctx) }); assert.ok(Number.isInteger(v), p.key); }
});
test('the check sum and a setting', () => {
  assert.equal(hex(msg(CMD.dump, 0x7f, 0x7f)), 'f0 00 01 74 08 03 7f 7f 0e f7'); assert.equal(read([0xf0, 0, 1, 0x74, 8, 3, 0x7f, 0x7f, 0x0f, 0xf7]), null);
  const d = withDelay(); assert.deepEqual(sent('b112.17', 32767, d), ['f0 00 01 74 08 02 70 00 11 00 7f 7f 01 01 6e f7']); assert.equal(F.raw(d, 112, 17), 32767);
  assert.equal(sent('b112.0', 4, d).length, 2, 'a type is followed by the question for the block');
});
test('a preset goes out in 66 messages and comes back', () => {
  const d = withDelay(); F.setName(d, 'Test'); const l = dumpOf(d); assert.equal(l.length, 66); assert.ok(l.every((b) => read(b))); assert.deepEqual(imageOf(l.map(read)), d); assert.equal(imageOf(l.slice(0, 40).map(read)), null);
  const bad = l.map(read); bad[5].data[3] ^= 1; assert.equal(imageOf(bad), null); assert.deepEqual(Array.from(dumpOf(d, [3, 2])[0].slice(5, 10)), [0x77, 3, 2, 0, 0x20]);
  const items = def.libraryItems([...l, ...dumpOf(d, [1, 2])]); assert.deepEqual(items.map((x) => [x.name, x.slot]), [['Test', 'Preset being played'], ['Test', '011']]);
});
test('the grid: one place for a block, its own number for a shunt, cables of the next column', () => {
  const d = F.blank(); assert.deepEqual(sent('c9', 112, d), ['f0 00 01 74 08 05 70 00 09 09 f7'.replace('09 f7', `${hex([[0xf0, 0, 1, 0x74, 8, 5, 0x70, 0, 9].reduce((a, v) => a ^ v, 0) & 127])} f7`), hex(msg(CMD.block, 112, 0))]);
  assert.equal(F.cell(d, 9), 112); assert.equal(F.cabled(d, 5, 9), 1); assert.ok(F.find(d, 112)); F.setCell(d, 21, 112); assert.equal(F.cell(d, 9), 0); assert.equal(F.cables(d, 9), 0); assert.equal(F.cables(d, 13), 0);
  const shunts = F.range(F.CELLS).map((i) => F.cell(d, i)).filter((v) => v >= F.SHUNT); assert.equal(new Set(shunts).size, shunts.length);
  F.setCell(d, 21, 0); assert.equal(F.find(d, 112), null); assert.deepEqual(F.parts(d).map((p) => p.id), F.FIXED);
});
test('X, Y and bypass follow the scene', () => {
  const d = withDelay(); F.setRaw(d, 112, 17, 100); assert.equal(sent('b112.xy', 1, d).length, 1); F.setRaw(d, 112, 17, 200); assert.equal(F.raw(d, 112, 17, 0), 100); assert.equal(F.raw(d, 112, 17), 200);
  sent('scene', 3, d); assert.equal(F.raw(d, 112, 17), 100); sent('b112.on', 0, d); assert.equal(F.bypassed(d, 112), 1); assert.equal(F.bypassed(d, 112, 0), 0);
  assert.deepEqual(sent('on112.5', 0, d), [], 'another scene waits for Send'); assert.equal(sent('on112.3', 1, d).length, 1);
});
test('a modifier: made, moved and taken away on the unit too', () => {
  const d = withDelay(), t = targetNo(112, 2), u = targetNo(112, 17), first = sent('m1.t', t, d); assert.equal(first.length, 13); assert.ok(first[0].startsWith('f0 00 01 74 08 07 70 00 02 00 00 00 01'));
  const moved = sent('m1.t', u, d); assert.equal(moved.length, 14); assert.ok(moved[0].startsWith('f0 00 01 74 08 07 70 00 02 00 00 00 00 00 00 01')); assert.equal(_test.targetOf(d, 1), u);
  assert.equal(sent('m2.t', u, d).length, 0, 'a setting has one modifier'); assert.equal(sent('m1.t', 0, d).length, 1); assert.equal(F.modOf(d, 1), null);
});
test('the unit tells a block after a choice of type', () => {
  const d = withDelay(), sim = def.simulate(); let page = U8(d); F.setCell(sim.state.now, 21, 112); const o = preset;
  F.setRaw(sim.state.now, 112, 2, 4321); for (const m of sim.handle(msg(CMD.block, 112, 0))) page = o.receive(m, page) ?? page; assert.equal(F.raw(page, 112, 2), 4321);
});
function U8(l) { return Uint8Array.from(l); }
test('texts of values as the AX8 writes them', () => {
  for (const [code, k, v, t] of [['DLY', 2, 0, '1 ms'], ['DLY', 7, 49085, '49.7'], ['DLY', 7, 65534, '100.0'], ['DLY', 7, 32767, '0.0'], ['FLG', 4, 65534, '99.5 %'], ['PHR', 2, 0, 'LFO1 SYNC'], ['PIT', 53, 4, '5']]) assert.equal(F.textOf(code, k, v), t, `${code} ${k} ${v}`);
  for (const p of params) { if (!p.format || !p.parse || p.dynamic?.(withDelay(), ctx).hidden) continue; const t = p.format(Math.round((p.min + p.max) / 3)); assert.equal(p.format(p.parse(t)), t, p.key); }
});
test('global settings: both EQs and the function keys', async () => {
  const d = globals.init(); assert.deepEqual(sent('g15', 65534, d, globals), ['f0 00 01 74 08 02 01 00 0f 00 7e 7f 03 01']
    .map((s) => { const b = s.split(' ').map((x) => parseInt(x, 16)); return hex([...b, b.reduce((a, v) => a ^ v, 0) & 127, 0xf7]); })); assert.equal(globals.params[0].format(65534), '12.00'); assert.equal(globals.params[0].format(0), '-12.00');
  assert.equal(keyTakes(1, 8), false); assert.equal(keyTakes(2, 2), false); assert.equal(keyTakes(0, 2), true); assert.deepEqual(globals.fromSyx(globals.sendAll.build(d)), d);
});
test('never sent: firmware, system data, erasing and what the editor does not know', () => {
  assert.match(def.skipOnSend(msg(0x7d, 0)), /firmware/); assert.match(def.skipOnSend(msg(0x77, 64, 1, 0, 0x20)), /system/); for (const c of [0x41, 0x42, 0x43, 0x46, 0x47, 0x61, 0x62, 0x63, 0x6d, 0x6e, 0x6f, 0x3e, 0x1c, 0x1d]) assert.ok(def.skipOnSend(msg(c, 0)), c.toString(16));
  assert.ok(def.skipOnSend([0xf0, 0, 1, 0x74, 8, 2, 1, 0, 0, 0xf7])); assert.equal(def.skipOnSend([0xf0, 0x41, 0xf7]), null); for (const b of [...dumpOf(F.blank()), ...dumpOf(F.blank(), [63, 7]), msg(CMD.scene, 1)]) assert.equal(def.skipOnSend(b), null);
});
test('the translator: exact for an AX8, effects for others', () => {
  const d = def.simulate().state.now, c = JSON.parse(JSON.stringify(preset.toCommon(d))), back = preset.fromCommon(c); assert.deepEqual(back.data, d); for (const k of ['dynamics', 'distortion', 'delay', 'reverb']) assert.ok(c.effects[k], k);
  delete c.extra; const other = preset.fromCommon(c); assert.ok(other.report.mapped.length >= 4); const e = preset.toCommon(other.data).effects; assert.equal(e.reverb.type, c.effects.reverb.type); assert.ok(Math.abs(e.delay.ms - c.effects.delay.ms) < 2); assert.ok(F.cabled(other.data, F.inRow(10), F.inRow(11)));
});
