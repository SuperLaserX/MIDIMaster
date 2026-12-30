// Korg CX-3 and BX-3 (js/devices/defs/korg-cx3*.js, korg-bx3.js): settings, messages, programs, panel, files, the translator.
// tests/korg-cx3-emu.test.js checks the same against the units' own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import cx from '../js/devices/defs/korg-cx3.js';
import bx from '../js/devices/defs/korg-bx3.js';
import xk from '../js/devices/defs/hammond-xk3c.js';
import * as P from '../js/devices/defs/korg-cx3-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { M, FN, AT, GL, fnOf } = P, u8 = (m) => Uint8Array.from(m), msgs = (o) => (Array.isArray(o?.[0]) || o?.[0] instanceof Uint8Array ? o : [o]).map(u8), key = (def, obj, k) => def._test[obj].params.find((p) => p.key === k);
function open(def = cx) {
  const sim = def.simulate(), data = {}, loaded = new Set(), sent = [], kept = [], fresh = () => ({ channel: 0, names: {}, data, loaded });
  const send = (out) => msgs(out).flatMap((m) => { sent.push(m); return sim.handle(m) ?? []; });
  const g = { objectData: data, loadedKeys: loaded, get ctx() { return fresh(); }, entry: { id: 'korg-cx3' }, host: { library: { put: async (x) => kept.push(x) } }, setObjectData(k, d) { data[k] = u8(d); loaded.add(k); }, setSlotName() {},
    client: { send: async (b) => send(b), request: async (b, { match }) => { const raw = send(b).find((r) => match(null, r)); assert.ok(raw); return { raw }; } } };
  return { sim, sent, kept, g, get ctx() { return fresh(); }, send, api: { g, get ctx() { return fresh(); }, request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r); return decode(r); }, confirm: async () => true, toast() {} } };
}
let seed = 3; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };

test('settings: every value written and read, every one on a page; the split is on the CX-3 only', () => {
  for (const def of [cx, bx]) for (const obj of def.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length);
    for (const p of obj.params) { assert.ok(obj.layout.some((l) => l.group === p.group), p.group); const { min, max } = paramRange(p); for (let v = min; v <= max; v++) { if (p.options && !p.options.some(([o]) => o === v)) continue; const d = obj.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(formatParam(p, v)); } }
  }
  assert.ok(key(cx, 'program', 'splitOn')); assert.ok(!key(bx, 'program', 'splitOn')); assert.ok(!key(bx, 'global', 'merge'));
  const d = P.initProgram(); assert.equal(formatParam(key(cx, 'program', 'treble'), readParam(d, key(cx, 'program', 'treble'))), '0'); assert.equal(formatParam(key(cx, 'program', 'splitPoint'), 60), 'C7');
  assert.deepEqual([0, 1, 2, 3].map((t) => P.reverbTimes(t)[0]), [0.4, 1, 0.74, 0.74]); assert.equal(formatParam(key(cx, 'global', 'tune'), 0), '440.0Hz');
});

test('the mode: other drawbars, and the wheel keeps its destination', () => {
  const mode = key(cx, 'program', 'mode'), wheel = key(cx, 'program', 'wheel'), d = P.initProgram(), shown = (k) => !key(cx, 'program', k).dynamic?.(d).hidden;
  assert.ok(shown('l0') && !shown('e0') && !shown('p4')); writeParam(d, wheel, 6); writeParam(d, mode, 1); assert.equal(readParam(d, wheel), 7); assert.ok(!shown('l0') && shown('e0') && shown('x2'));
  assert.equal(wheel.dynamic(d).options[7][1], 'WheelBrake'); writeParam(d, wheel, 5); writeParam(d, mode, 0); assert.equal(readParam(d, wheel), 0, 'ExLm Level is not in normal programs');
  const speed = key(cx, 'program', 'speed'); for (const [v, bytes] of [[1, [0, 1, 1]], [2, [0, 0, 2]], [4, [1, 0, 4]], [3, [0, 1, 3]]]) { writeParam(d, speed, v); assert.deepEqual([d[0x5e], d[0x5f], d[0x71]], bytes); } d[0x71] = 0; d[0x5e] = 1; assert.equal(readParam(d, speed), 4, 'a program of the first OS');
});

test('messages: lengths, packing, only whole ones', () => {
  const d = Uint8Array.from({ length: 128 }, () => rnd(256)), all = Uint8Array.from({ length: 16640 }, () => rnd(256)); assert.deepEqual(P.unpack(P.pack(all)), all);
  assert.deepEqual(P.programOf(u8(M.program({}, d))), d); assert.deepEqual(P.bodyOf(u8(M.all({}, all))), all);
  assert.deepEqual([M.program({}, d), M.global({}, d.slice(0, 0).length ? d : all.slice(0, 256)), M.programs({}, all.slice(0, 16384)), M.all({}, all)].map((m) => m.length), [153, 300, 18732, 19025]);
  assert.equal(fnOf(u8(M.program({ channel: 5 }, d))), 0x40); assert.equal(fnOf(u8(M.program({}, d)).slice(0, -1)), null); assert.deepEqual(M.write({ channel: 2 }, 70), [0xf0, 0x42, 0x32, 0x5b, 0x11, 0, 70, 0xf7]); assert.throws(() => M.write({}, 128));
});

test('a change sends the whole program; drawbars also select the drawbar preset', async () => {
  const x = open(), { program } = cx._test, d = await program.fetch(x.api), set = (k, v) => { const p = key(cx, 'program', k); writeParam(d, p, v); return program.sendParam(p, v, d, x.ctx); };
  const a = set('gain', 33); assert.equal(a.length, 1); assert.equal(a.sendKey, 'program:all'); x.send(a); assert.deepEqual(x.sim.state.edit, d);
  const b = set('u2', 3); assert.deepEqual(b.slice(1), [[0xb0, 79, 0], [0xb0, 80, 0]]); assert.equal(b[0][4], 0x40); assert.equal(b.sendKey, 'program:bars');
  const g = P.initGlobal(); g[GL.cc] = 20; g[GL.cc + 1] = 96; x.g.setObjectData('global', g); assert.deepEqual(set('u3', 1).slice(1), [[0xb0, 20, 0]], 'the numbers of the unit; Off has none');
  assert.equal(program.sendAll.build(d, x.ctx)[0][4], 0x40); assert.equal(program.nameField.get(program.nameField.set(d, 'Bell é 1234567')), 'Bell   12345');
});

test('programs: names, selecting through the mapper, storing; the wrong bank is refused and what was there is kept', async () => {
  const x = open(), { program } = cx._test, s = x.sim.state, names = []; await program.slots.scanBank(x.api, 1, (i, n) => { names[i] = n; }); assert.equal(names.length, 64); assert.equal(names[0], 'EX Bright');
  assert.equal(program.slots.slotLabel(1, 9), 'EB-2'); assert.deepEqual(await program.slots.fetch(x.api, 0, 9), s.programs[9]); assert.deepEqual([...x.sent.at(-2)], [0xc0, 9]);
  const g = P.initGlobal(); g[GL.map + 9] = 77; s.global = g.slice(); x.g.setObjectData('global', g); await program.slots.fetch(x.api, 0, 9); assert.deepEqual([...x.sent.at(-2)], [0xc0, 77]); assert.equal(cx._test.changeFor(g, 77), null, 'program 9 has this number too');
  assert.deepEqual(await program.slots.fetch(x.api, 1, 13), s.programs[77]); assert.deepEqual(s.edit, s.programs[77]);
  const d = P.initProgram('Mine'), out = program.slots.store(0, 5, x.ctx, d), was = s.programs[5].slice(); assert.equal(await cx.beforeWrite(x.api, out), true); assert.equal(x.kept.length, 1); assert.match(x.kept[0].name, /A-6/); assert.deepEqual(P.programOf(x.kept[0].bytes.slice(0, 153)), was);
  assert.equal(fnOf(x.send(out).at(-1)), FN.written); assert.deepEqual(s.programs[5], d);
  assert.match(program.slots.storeQuestion(1, 5, x.ctx, d), /refuse/); const no = x.send(program.slots.store(1, 5, x.ctx, d)).at(-1); assert.match(cx.refusal(no), /EX programs/); assert.ok(cx.awaitOnSend(u8(out[1])).answer(no)); assert.ok(!cx.awaitOnSend(u8(out[1])).ok(no));
});

test('the panel moves the controls here', () => {
  const x = open(), { program } = cx._test, d = P.initProgram(), rx = (cc, v, from = d) => program.receive(u8([0xb0, cc, v]), from, x.ctx);
  assert.equal(rx(16, 127), null, 'which drawbars are in use is not known'); assert.equal(rx(79, 64), null); assert.equal(rx(16, 71)[AT.upper], 5); assert.equal(rx(70, 71), null); rx(80, 127); assert.equal(rx(71, 127)[AT.lower + 1], 8); rx(79, 0); assert.equal(rx(16, 71), null, 'the preset: the unit does not listen either');
  assert.equal(rx(84, 66)[AT.vc], 3); assert.equal(rx(87, 64)[AT.percOn], 1); assert.equal(rx(82, 127)[AT.speed], 1); assert.equal(rx(83, 127)[AT.speed], 4); assert.equal(rx(1, 5), null);
  const e = P.initProgram('E', true); rx(79, 127); assert.equal(rx(72, 127, e)[AT.exBars + 2], 8); assert.equal(rx(17, 14, e)[AT.upper + 1], 1);
  assert.equal(program.badge(x.g), null); program.receive(u8([0xc0, 4]), d, x.ctx); assert.equal(program.badge(x.g).text, 'Read again');
});

test('global settings: only after a read, with the unit\'s own pedal calibration', async () => {
  const x = open(), { global } = cx._test, p = key(cx, 'global', 'transpose'), own = x.sim.state.global; own.set([1, 2, 3], 0xcc); own[0xda] = 240;
  assert.throws(() => global.sendAll.build(P.initGlobal(), x.ctx), /Read the global settings/); const d = await global.fetch(x.api); writeParam(d, p, -5); x.send(global.sendParam(p, -5, d, x.ctx)); assert.deepEqual(x.sim.state.global, d);
  const other = P.initGlobal(); x.send(global.sendAll.build(other, x.ctx)); assert.equal(x.sim.state.global[0xda], 240, 'settings of another unit keep this calibration'); assert.equal(global.multi.columns.length, 3);
});

test('files: a dump as single programs and settings; what is never sent', () => {
  const x = open(), [all] = x.send(M.askAll({})), items = cx.libraryItems([all]); assert.equal(items.length, 129); assert.equal(items[64].label, 'EA-1'); assert.deepEqual(items[64].data, x.sim.state.programs[64]); assert.equal(items[128].object, 'global'); assert.ok(cx.recognise(all));
  assert.equal(cx.skipOnSend(all), null); for (const b of [[0xf0, 0x42, 0x30, 0x5b, 0x53, 1, 0xf7], [0xf0, 0x42, 0x30, 0x5b, 0x40, 0, 0xf7], [0xf0, 0x42, 0x30, 0x58, 0x40, 0xf7]]) assert.ok(cx.skipOnSend(u8(b)), 'parts of the updater, damaged, another model');
  assert.match(cx.sendQuestion([all]), /all 128 programs and the global/); assert.equal(cx.sendQuestion([u8(M.program({}, P.initProgram()))]), null); assert.equal(cx.rewriteOnSend(u8(M.program({ channel: 7 }, P.initProgram())), { channel: 2 })[0][2], 0x32);
  assert.match(cx.describe(u8(M.write({}, 65))), /EA-2/); assert.ok(cx.fullDump.every((s) => cx.requests.some((r) => r.label === s.request)));
});

test('the common sound: back exactly, and to and from another organ', () => {
  for (const ex of [false, true]) { const d = P.initProgram('Round', ex); d[AT.gain] = 44; assert.deepEqual(cx.objects[0].fromCommon(cx.objects[0].toCommon(d), null).data, d); }
  const d = P.initProgram('Out'); d.set([8, 0, 8, 0, 0, 0, 0, 0, 5], AT.upper); d[AT.gain] = 40; const c = cx.objects[0].toCommon(d), there = xk.objects[0].fromCommon(c, null).data, { data, report } = cx.objects[0].fromCommon(xk.objects[0].toCommon(there), null);
  assert.deepEqual([...data.slice(AT.upper, AT.upper + 9)], [8, 0, 8, 0, 0, 0, 0, 0, 5]); assert.equal(data[AT.rotary], 1); assert.equal(P.nameOf(data), 'Out'); assert.ok(Math.abs(data[AT.gain] - 40) < 3); assert.ok(report.mapped.includes('Drawbars')); assert.ok(!P.isEx(data));
});
