// Bass Station keyboard (js/devices/defs/novation-bassstation*.js): the 32 bytes, the way to the Rack's form and back, files, translator. When the
// archive of the Rack is there, its own program (in our emulator) makes the keyboard's form and is compared.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/novation-bassstation.js';
import rack from '../js/devices/defs/novation-bassstationrack.js';
import * as P from '../js/devices/defs/novation-bassstation-data.js';
import * as R from '../js/devices/defs/novation-bassstationrack-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { RackEmu, rackProgram } from '../tools/bassstation/emu.mjs';
import { step } from './helpers/random.js';

const [program] = def.objects, hex = (b) => Buffer.from(b).toString('hex'); let seed = 3; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (params, d) => { for (const p of params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };

test('every setting alone in its bits, with a text; the Rack reads the same setting', () => {
  const same = new Set(R.PARAMS.map((p) => p.key)), used = new Set();
  for (const p of P.PARAMS) for (const v of p.options ? p.options.map(([x]) => x) : R.upTo(p.max - p.min + 1).map((x) => x + p.min)) {
    const d = any(P.PARAMS, P.initProgram()), was = P.PARAMS.map((q) => readParam(d, q)); writeParam(d, p, v); used.add(p.offset); assert.equal(readParam(d, p), v, p.key); P.PARAMS.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), was[i], `${p.key} moves ${q.key}`); });
    assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); assert.ok(same.has(p.key)); assert.ok(program.layout.some((l) => l.group === p.group)); assert.equal(p.cc, undefined);
    if (p.key !== 'mix' && !(p.key === 'attack2' && v < 16)) assert.equal(readParam(P.toRack(d), R.PARAMS.find((q) => q.key === p.key)), v, `${p.key} in the Rack`);
  }
  assert.equal(used.size, P.PROGRAM); assert.ok(generatorOf(program));
});

test('the form of the keyboard to the Rack and back', () => {
  for (let i = 0; i < 200; i++) { const d = any(P.PARAMS, P.initProgram()), back = P.fromRack(P.toRack(d)); assert.ok(Math.abs(back[3] - d[3]) <= 2); if (d[0x11] < 16) back[0x11] = d[0x11]; back[3] = d[3]; assert.equal(hex(back), hex(d)); }
});

test('the Rack\'s own program makes the same bytes ("Sb")', { skip: !rackProgram() && 'no firmware archive' }, () => {
  const mem = rack.simulate().state.mem, u = new RackEmu(rackProgram(), [...mem, 0x80, 0x80]).run(300000);
  for (let i = 0; i < 12; i++) {
    const d = R.usable(any(R.PARAMS, R.initProgram())); u.midi(R.single(d), 110000); assert.equal(hex(u.edit), hex(d));
    const from = u.sent.length; u.cpu.push16(u.cpu.pc); u.cpu.pc = 0x7421; u.run(200000); assert.equal(hex(u.sent.slice(from)), hex(P.single(P.fromRack(d.with(0x20, d[0x20] & 0xf3)))), `program ${i}`); // (it loses 12 dB and the use of the Mod Depth knob: a fault of the Rack, it does take them)
  }
});

test('messages, files, what is not sent', () => {
  const list = R.upTo(7).map(() => any(P.PARAMS, P.initProgram())), one = P.single(list[2]), all = P.bank(list); assert.equal(one.length, 72); assert.equal(all.length, 456);
  assert.equal(hex(program.receive(one)), hex(list[2])); assert.equal(program.receive(all), null); assert.equal(hex(program.fromSyx([program.toSyx(list[1])])), hex(list[1]));
  const items = def.libraryItems([all, one]); assert.equal(items.length, 9); assert.equal(hex(items[3].data), hex(list[2]));
  assert.equal(def.recognise(R.single(R.initProgram())), false); assert.match(def.describe(all), /7 programs/); assert.equal(def.skipOnSend(one), null); assert.ok(def.skipOnSend(one.slice(0, 40).with(39, 0xf7))); assert.ok(def.skipOnSend(P.bank([])), 'an empty bank is never sent');
  assert.ok(def.sendQuestion([all])); assert.equal(def.sendQuestion([one]), null); assert.ok(program.sendAll.question);
});

test('translator: itself, the Rack with what is lost', () => {
  const d = any(P.PARAMS, P.initProgram()); assert.equal(hex(program.fromCommon(program.toCommon(d)).data), hex(d));
  const r = R.initProgram(); R.setIn(r, 'sync', 1); R.setIn(r, 'touchFilter', 3); const x = program.fromCommon(rack.objects[0].toCommon(r)); assert.equal(hex(x.data), hex(P.fromRack(r))); assert.ok(x.report.dropped.includes('oscillator sync')); assert.ok(x.report.dropped.includes('aftertouch and breath'));
  const back = rack.objects[0].fromCommon(program.toCommon(P.initProgram())).data; for (const k of ['wave1', 'cutoff', 'decay2', 'lfoWave', 'trigger']) assert.equal(readParam(back, R.PARAMS.find((p) => p.key === k)), readParam(P.initProgram(), P.PARAMS.find((p) => p.key === k)), k);
});
