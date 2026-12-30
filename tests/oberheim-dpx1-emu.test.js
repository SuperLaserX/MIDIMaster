// The Oberheim DPX-1 editor against the unit's own programs 2.2 and 1.5 in an emulator (tools/oberheim/dpx1.mjs). Skipped without the ROMs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { present, board } from '../tools/oberheim/dpx1.mjs';
import def, { init, paramMsgs, PARAMS, simulate, _test } from '../js/devices/defs/oberheim-dpx1.js';
import * as S from '../js/devices/defs/oberheim-dpx1-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

const PRESET = 0x170, CHANNEL = 0x136e, TABLES = 0x41585c, HDX = 0x179, BANK = 0x17a, { B, sound } = _test;
const opts = (os) => ({ skip: present(os) ? false : `no DPX-1 ROM ${os} here` });
const start = (os) => { const u = board(os); u.run(7000); u.take(); return u; };
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
/** The page's transfers with the unit on the other end of the cables. */
function desk(os) {
  const u = start(os), subs = new Set(), x = { u, errors: [], answer: {} }; let left = 0, msg = [];
  const pump = () => { u.run(4); for (const b of u.take()) { if (b === 0xf0) msg = []; msg.push(b); if (b === 0xf7) { const m = Uint8Array.from(msg); for (const f of [...subs]) f(m); } } if (--left > 0) setImmediate(pump); };
  x.g = { entry: { model: 'DPX-1' }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { u.send([...m]); const idle = left <= 0; left = 60; if (idle) setImmediate(pump); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.send = (files, st) => S.importSamples(x.g, st, { pick: async () => files.map(([name, b]) => ({ name, arrayBuffer: async () => buf(b) })), form: async (_t, fields) => ({ ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }) });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => S.readList(io, 40) });
  return x;
}
const tone = (n, f) => Array.from({ length: n }, (_, i) => Math.round(30000 * Math.sin(i * f)) & ~15);

for (const os of ['v22', 'v15']) test(`DPX-1 OS ${os}: samples go in and come out as the same words; what clears the memory`, opts(os), async () => {
  const x = desk(os), a = tone(700, 0.05), b = tone(130, 0.31); x.answer = { check: 'yes' };
  let st = await x.send([['one.wav', wav(a, 44100)], ['two.wav', wav(b, 22050, { start: 20, end: 120, alternate: true })]], { list: null, adds: false }); assert.deepEqual(x.errors, []);
  assert.deepEqual(st.list, [{ n: 0, words: 701, rate: 44053, loop: null, added: true }, { n: 1, words: 130, rate: 22026, loop: { start: 20, end: 120, alternate: true }, added: false }]);
  x.answer = { first: '9' }; st = await x.send([['three.wav', wav(b, 32000, { start: 5, end: 129 })]], st); assert.deepEqual(await x.list(), st.list); assert.deepEqual(st.list.map((s) => s.n), [0, 1, 9]);
  const files = await S.saveSamples(x.g, st.list, { save() {} }), got = files.map((f) => parseWav(buf(f.bytes))); assert.deepEqual(got.map((w) => [...w.channels[0]].map((v) => Math.round(v * 32768))), [a, b, b]); assert.deepEqual(got.map((w) => w.loop && [w.loop.start, w.loop.end, !!w.loop.alternate]), [null, [20, 120, true], [5, 129, false]]);
  x.answer = {}; await x.send([[files[1].name, files[1].bytes]], { list: null, adds: false }); assert.deepEqual((await x.list()).map((s) => s.n), [1]); assert.deepEqual(x.errors, []); // (a number in use clears all)
});
test('DPX-1 OS 2.2: a dump that is cut off, then the next sample; more than 14 bits are spoiled, 12 are not', opts('v22'), async () => {
  const x = desk('v22'), { u } = x, st = await x.send([['a.wav', wav(tone(100, 0.1), 44100)]], { list: null, adds: false }); u.send([...S.headerMsg(3, 200, 22700, null)]); u.run(500); u.send([0xf0, 0x7e, 0, 0x7d, 0, 0xf7]); u.run(500); u.take();
  assert.deepEqual((await x.list()).map((s) => s.n), [0, 3]); x.answer = { first: '4' }; await x.send([['b.wav', wav(tone(100, 0.1), 44100)]], st); assert.deepEqual((await x.list()).map((s) => s.n), [4]);
  /** One packet of this many bits a word (number 4, in use: it starts the memory again) -> how far the 12-bit words in memory are off. */
  const worst = (bits, bytes) => {
    const v = Array.from({ length: 120 / bytes }, (_, i) => (i * 1237 + 5) % 2 ** bits), h = [...S.headerMsg(4, v.length, 22700, null)], p = [0x7e, 0, 2, 0, ...v.flatMap((w) => Array.from({ length: bytes }, (_, k) => ((w * 2 ** (bytes * 7 - bits)) >> (7 * (bytes - 1 - k))) & 127))];
    h[6] = bits; u.send(h); u.run(500); u.send([0xf0, ...p, p.reduce((q, r) => q ^ r, 0), 0xf7]); u.run(500); u.take(); return Math.max(...v.map((w, i) => Math.abs((u.r16(0x800000 + 2 * i) >> 4) - (w >> (bits - 12)))));
  };
  assert.equal(worst(12, 2), 0); assert.ok(worst(14, 2) <= 1); assert.ok(worst(16, 3) > 1000);
});
test('DPX-1 OS 2.2: presets, controllers and modes do in the unit what they do in the demo unit', opts('v22'), () => {
  const u = start('v22'), sim = simulate({ channel: 2 }), ctx = { channel: 2 }, d = init(), cell = (n) => u.r16(u.r32(TABLES + 8) + 2 * n) >> 8; u.ram[CHANNEL] = 3; u.ram[0x172] = 3;
  const both = (msgs, ms = 60) => { for (const m of msgs) { u.send([...m]); sim.handle(m); } u.run(ms); };
  Object.assign(d, { [B.preset]: 63, [B.volume]: 40, [B.vibrato]: 77, [B.sustain]: 127 }); for (const m of sound.sendAll.build(d, ctx)) both([m], def.gapAfter(m) + 2); u.run(100); assert.deepEqual([u.r8(PRESET), cell(7), cell(1), cell(64)], [63, 40, 77, 127]); assert.equal(sim.state.preset, 63);
  for (const [n] of PARAMS[B.number].options) { d[B.number] = n; d[B.value] = (n * 7 + 3) & 127; both(paramMsgs('value', d, ctx), 5); } u.run(200); for (const [n] of PARAMS[B.number].options) assert.equal(cell(n), sim.state.cc[n], `CC ${n}`);
  both([[0xc1, 9]], 2500); assert.equal(u.r8(PRESET), 63); both([[0xb2, 124, 0]]); assert.equal(u.r8(CHANNEL), 3); both([[0xb2, 125, 0]]); assert.equal(u.r8(CHANNEL), 0); both([[0xb2, 124, 0]]); assert.deepEqual([u.r8(CHANNEL), sim.state.channel], [0, 16]); assert.deepEqual(u.take(), []);
});
test('DPX-1 OS 2.2: with a hard disk, programs from 52 on and CC 31 load banks', opts('v22'), () => {
  for (const [msgs, bank] of [[[[0xc0, 55]], 3], [[[0xc0, 71]], 19], [[[0xb0, 31, 64], [0xc0, 7]], 7], [[[0xb0, 31, 63], [0xc0, 7]], null], [[[0xc0, 51]], null]]) {
    const u = start('v22'), sim = simulate({ hdx: true }); u.ram[HDX] = 0; for (const m of msgs) { u.send(m); sim.handle(m); } u.run(300);
    assert.equal(sim.state.loaded, bank); assert.equal(u.r8(BANK), bank ?? 0); assert.equal(u.r16(u.r32(TABLES) + 62), msgs.length > 1 && bank === null ? 63 << 8 : 0);
  }
});
test('DPX-1 OS 2.2: a preset chosen on the panel is sent, a sample plays at its rate on note 60', opts('v22'), async () => {
  const x = desk('v22'), { u } = x; await x.send([['a.wav', wav(tone(6000, 0.1), 32000)]], { list: null, adds: false }); assert.deepEqual(x.errors, []); u.run(1000); u.take();
  u.send([0x90, 60, 100]); u.run(25); assert.equal(u.r16(0x2c12), 313); u.send([0x80, 60, 0]); u.run(500);
  let key = 0; u.read = (a) => (a === 0xff9c01 ? key : 0); for (const k of [2, 4]) { key = k; u.run(120); key = 0; u.run(700); } assert.deepEqual(u.take(), [0xc0, 1]);
});
