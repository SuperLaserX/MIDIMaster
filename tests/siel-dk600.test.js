// Siel DK-600 / Opera 6: the program format, the message, the tape, the editor against its demo unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk600.js';
import * as D from '../js/devices/defs/siel-dk600-data.js';
import { encodeTape, decodeTape, programAt } from '../js/devices/defs/siel-dk600-tape.js';
import { simulate, demoProgram, panelSend } from '../js/devices/defs/siel-dk600-sim.js';
import dk70 from '../js/devices/defs/siel-dk70.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { writeWav, floatToInt16 } from '../js/core/wav.js';

const ctx = { channel: 2 }, valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : [0, 1, 77, 128, 254, 255]);
const noise = (seed, n = D.SIZE) => { let x = seed; return Uint8Array.from({ length: n }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); };
const fresh = () => { Object.assign(T.unit, { copies: new Map(), n: 94, live: false, g: null }); const s = simulate(); return { s, put: (l) => { for (const m of l) s.handle(Uint8Array.from(m)); } }; };

test('every setting has its own bits, and together they are the whole program', () => {
  assert.equal(D.PARAMS.length, 30); const used = new Uint8Array(D.SIZE);
  for (const p of D.PARAMS) {
    const m = p.bits ? p.bits << p.at : 255; assert.equal(used[p.offset] & m, 0, p.key); used[p.offset] |= m;
    const d = D.initProgram(), was = D.PARAMS.filter((q) => q !== p).map((q) => D.get(d, q.key));
    for (const v of valuesOf(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.equal(D.get(d, p.key), v); } assert.deepEqual(D.PARAMS.filter((q) => q !== p).map((q) => D.get(d, q.key)), was);
  }
  assert.deepEqual([...used], [...Array(18).fill(255), 0x1f, 0x0f]);
});
test('the message both ways; other lengths, numbers and the DK-70 are not ours', () => {
  const d = noise(4), m = D.programMessage(33, d); assert.equal(m.length, 45); assert.deepEqual([m[4], m[5]], [d[19] & 15, d[19] >> 4]); assert.ok(D.isProgram(m)); assert.deepEqual(D.programOf(m), d);
  for (const bad of [Uint8Array.from([...m.subarray(0, 3), 95, ...m.subarray(4)]), m.subarray(0, 44), Uint8Array.from([...m.subarray(0, 20), 0xf7]), Uint8Array.from([...m.subarray(0, -1), 1, 0xf7]), Uint8Array.from([0xff])]) assert.match(def.skipOnSend(bad.at(-1) === 0xf7 || bad.length === 1 ? bad : Uint8Array.from([...bad.subarray(0, 43), 0xf7])), /other memory|restarts/);
  assert.equal(def.skipOnSend(m), null); assert.deepEqual([[123, 0], [125, 0], [7, 90]].map(([n, v]) => def.skipOnSend(Uint8Array.from([0xb1, n, v]))), [null, null, null]); for (const [n, v] of [[124, 0], [126, 0], [123, 127], [125, 1]]) assert.ok(def.skipOnSend(Uint8Array.from([0xb1, n, v]))); assert.ok(!dk70.recognise(m)); assert.ok(def.recognise(m)); assert.deepEqual(D.writeMessages(ctx, 95, d), []);
  assert.match(def.sendQuestion([m]), /program 33 /); assert.match(def.describe(m), /program 33/);
  assert.deepEqual(def.tidySend([m, D.programMessage(34, d)], ctx).map((x) => x.length), [3, 45, 3, 45, 3, 45]); for (const twice of [false, true]) assert.deepEqual(def.tidySend(D.writeMessages(ctx, 3, d, twice), ctx).map((x) => x.length), [3, 45, 3, 45]);
});
test('nothing goes out before Send; then each change goes into the program selected', () => {
  const { s, put } = fresh(), d = demoProgram(5), p = D.BY_KEY.get('cutoff'), before = s.state.programs.map((x) => [...x]); T.program.target.set(20);
  assert.equal(T.program.sendParam(p, 9, d, ctx), null); assert.match(T.program.sendAll.question(), /program 20 /);
  put(T.program.sendAll.build(d, ctx)); assert.deepEqual(s.state.programs[20], d); assert.equal(T.program.sendAll.question(), null); assert.equal(T.program.badge().text, 'Live');
  writeParam(d, p, 9); const out = T.program.sendParam(p, 9, d, ctx); assert.equal(out.sendKey, 'program:all'); put(out); assert.deepEqual(s.state.edit, d); before[20] = [...d]; assert.deepEqual(s.state.programs.map((x) => [...x]), before);
  T.program.target.set(21); assert.equal(T.program.sendParam(p, 9, d, ctx), null); assert.equal(T.program.warning().includes('Send'), true);
});
test('programs that the unit sends are opened and kept; a program without a copy says how to get it', async () => {
  const { s } = fresh(); await assert.rejects(T.program.slots.fetch(null, 0, 7), /press RECORD/); s.state.edit = demoProgram(7);
  const [open, m] = panelSend(s, 7); assert.equal(T.program.receive(open), null); assert.deepEqual(T.program.receive(m), demoProgram(7)); assert.deepEqual(await T.program.slots.fetch(null, 0, 7), demoProgram(7));
  assert.match(T.program.slots.names(0)[7], /cutoff/); assert.equal(T.program.slots.names(0)[8], null); T.hear(D.programMessage(8, demoProgram(8))); assert.equal(T.unit.copies.size, 2);
  assert.deepEqual(T.program.slots.store(0, 9, ctx, demoProgram(1)).map((x) => x.length), [3, 45, 3, 45]); assert.match(T.program.slots.storeQuestion(0, 91), /service/);
});
test('tape: all programs both ways, upside down, slow, quiet, with hum and noise; an incomplete one is refused', () => {
  const bank = noise(9, D.BANK), x = encodeTape(bank, { lead: 1500 }), ok = (y, rate = 44100) => { const r = decodeTape(y, rate); assert.equal(r?.bad, 0); assert.deepEqual(r.data, bank); };
  ok(x); ok(x.map((v) => -v)); ok(x, 42000); ok(x, 46500); ok(x.map((v) => v * 0.03)); let s = 3; ok(x.map((v, i) => v * 0.5 + 0.1 * Math.sin(i * 2 * Math.PI * 50 / 44100) + 0.06 * ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5)));
  let y = 0, last = 0; const k = Math.exp(-2 * Math.PI * 72 / 44100); ok(x.map((v) => { y = k * (y + v - last); last = v; return y; })); // the capacitors of a line input
  assert.equal(decodeTape(x.subarray(0, x.length / 2), 44100), null); assert.equal(decodeTape(new Float32Array(9000), 44100), null);
  const wav = writeWav([floatToInt16(x)], 44100), buf = wav.buffer ? wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength) : wav, { list } = T.programsIn('a.WAV', buf); assert.equal(list.length, 95); assert.deepEqual(list[94][1], programAt(bank, 94));
  assert.throws(() => T.programsIn('a.syx', Uint8Array.from([0xf0, 1, 0xf7]).buffer), /no DK-600 programs/); assert.deepEqual(T.programsIn('a.syx', D.programMessage(3, noise(1)).buffer).list, [[3, noise(1)]]);
});
test('translator: its own sound exactly, another one in range', () => {
  for (const n of [0, 1, 2, 3, 10, 24]) {
    const d = demoProgram(n), c = T.program.toCommon(d); assert.deepEqual(T.program.fromCommon(c, D.initProgram()).data, d); delete c.extra; const { data } = T.program.fromCommon(c, D.initProgram());
    for (const k of ['wavesA', 'footA', 'noise', 'cutoff', 'resonance', 'track', 'attack', 'decay', 'sustain', 'release', 'depth1']) assert.ok(Math.abs(D.get(data, k) - D.get(d, k)) <= 1, `${n} ${k}`);
  }
  const { data, report } = T.program.fromCommon({ osc: [{ wave: 'saw', coarse: 0 }, { wave: 'square', coarse: -5, pulseWidth: 0.25, level: 0.4 }, { wave: 'sine', coarse: 12 }], filter: { cutoff: 1, envDepth: -1 }, voice: { mode: 'mono' }, effects: { reverb: { type: 'Hall', level: 1 } } }, D.initProgram());
  assert.deepEqual(['wavesA', 'footA', 'wavesB', 'footB', 'pwB', 'half', 'adsr'].map((k) => D.get(data, k)), [1, 1, 2, 1, 64, 1, 2]); assert.ok(D.get(data, 'coarse') > 40 && D.get(data, 'coarse') < 110); assert.ok(report.dropped.length >= 4);
});
test('demo unit: a program needs controller 87 before it', () => {
  const { s } = fresh(), m = D.programMessage(4, noise(2)); s.handle(m); assert.deepEqual(s.state.programs[4], demoProgram(4)); s.handle(D.openMessage(ctx)); s.handle(m); assert.deepEqual(s.state.programs[4], noise(2));
});
