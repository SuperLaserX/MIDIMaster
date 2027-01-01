// Korg Kaoss Pad KP3 (js/devices/defs/korg-kaoss-pad-kp3.js) against the bytes of its MIDI implementation 1.1, and with the demo unit. What it
// shares with the KP3+ is tested in korg-kaoss-pad-kp3.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-kaoss-pad-kp3.js';
import plus from '../js/devices/defs/korg-kaoss-pad-kp3-plus.js';
import * as D from '../js/devices/defs/korg-kaosspad-data.js';
import * as S from '../js/devices/defs/korg-kaosspad-sample.js';
import { readParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

const { M, program, globalObj, U, B, select, talk } = def._test, u8 = (x) => Uint8Array.from(x), upTo = (n) => Array.from({ length: n }, (_, i) => i), ctx = { channel: 2 };
const optionsOf = (p, d) => { const v = { ...p, ...p.dynamic?.(d) }; return v.hidden ? [] : v.options ? v.options.map(([x]) => x) : v.max > 300 ? [v.min ?? 0, 1000, v.max] : upTo((v.max ?? 127) + 1).slice(v.min ?? 0); };
function open() { const sim = def.simulate({ channel: 2 }); let want = null; return { sim, io: { ctx, waitFor: (match) => new Promise((ok) => { want = { match, ok }; }), send: (b) => { const w = want, r = (sim.handle(u8(b)) ?? []).find((x) => w.match(x)); w.ok(r ?? null); } } }; }

test('KP3: the messages of the document', () => {
  assert.deepEqual([...M.globalReq(2)], [0xf0, 0x42, 0x32, 0x78, 0x0e, 0xf7]); assert.deepEqual([...M.memoryReq(2, 5)], [0xf0, 0x42, 0x32, 0x78, 0x1c, 5, 0xf7]);
  const mem = M.memory(2, 7, D.initMemory()), glob = M.global(2, D.initGlobal()); assert.deepEqual([...mem.slice(0, 6)], [0xf0, 0x42, 0x32, 0x78, 0x4c, 7]); assert.equal(mem.length, 6 + 803 + 1); assert.equal(glob.length, 5 + 293 + 1);
  const [head, sound] = B.bankMessages(talk(2), 3, { head: S.shotHead(300), data: new Uint8Array(4 * 301) }); assert.deepEqual([...head.slice(0, 6)], [0xf0, 0x42, 0x32, 0x78, 0x4e, 3]); assert.equal(head.length, 6 + 19 + 1); assert.deepEqual([...sound.slice(0, 6)], [0xf0, 0x42, 0x32, 0x78, 0x4f, 0]); assert.equal(sound.length, 6 + 1376 + 1);
  assert.deepEqual(select(127, 2).map((m) => [...m]), [[0xc2, 127]]); assert.ok(def.identity(u8([0xf0, 0x7e, 2, 6, 2, 0x42, 0x78, 0, 0, 0, 0, 0, 0, 2, 0xf7]))); assert.ok(!plus.identity(u8([0xf0, 0x7e, 2, 6, 2, 0x42, 0x78, 0, 0, 0, 0, 0, 0, 2, 0xf7]))); assert.ok(def.identity(def.simulate().handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
  for (const m of [mem, glob, head, sound]) { assert.ok(def.recognise(m)); assert.ok(!plus.recognise(m)); assert.equal(def.skipOnSend(m), null); assert.match(def.describe(m), /^Kaoss Pad KP3 /); } assert.ok(!def.recognise(plus._test.M.globalReq(2)));
  assert.match(def.neverSend(u8([0xf0, 0x42, 0x22, 0x78, 1, 0xf7])), /service/); assert.deepEqual(def.libraryItems([glob, mem, head, sound]).map((i) => i.label), ['Global settings', 'Program memory 8', 'Sample D']); assert.deepEqual(def.tidySend([sound, head]), []);
});

test('KP3: 128 programs; every setting changes alone and goes back; the motion stays as it is', () => {
  assert.equal(U.programs.length, 128); assert.equal(new Set(U.programs.map((p) => p.text)).size, 128); for (const [i, text, kind] of [[0, 'FLt1 LPF', 'filter'], [16, 'Eq1 4bandEQ', 'eq'], [31, 'CMP2 LowComp', 'compressor'], [56, 'LF25 Gate&HPF', 'lfo'], [78, 'rVb6 3bandGateR', 'reverb'], [96, 'LP13 Loop&Noise', 'looper'], [127, 'Voc4 VocoderMix', 'vocoder']]) assert.deepEqual([U.programs[i].text, U.programs[i].kind], [text, kind]);
  const d = D.initMemory(); for (let i = 7; i < D.MEMORY_SIZE; i++) d[i] = (i * 73) & 255; const was = d.slice(); assert.ok(!program.params.some((p) => p.key === 'motion')); assert.equal(program.groupInfo, undefined); assert.ok(!program.actions.some((a) => /motion/i.test(a.label)));
  for (const p of program.params) for (const v of optionsOf(p, d)) { change(program, p, v, d, ctx, () => {}); assert.equal(readParam(d, p), v, `${p.key} ${v}`); } assert.deepEqual(d.slice(7), was.slice(7)); assert.deepEqual(program.fromSyx([program.toSyx(d, ctx)]), d);
  const g = D.initGlobal(); for (const p of globalObj.params) for (const v of optionsOf(p, g)) { change(globalObj, p, v, g, ctx, () => assert.fail('live')); assert.equal(readParam(g, p), v, p.key); } assert.deepEqual(globalObj.fromSyx([globalObj.toSyx(g, ctx)]), g);
  assert.deepEqual(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), D.initMemory()).data, d); const p = plus._test.program.toCommon(D.initMemory()); assert.equal(U.programs[program.fromCommon(p, D.initMemory()).data[0]].name, 'MorphFilt', 'the same effect of the KP3+, by its name');
});

test('KP3: samples and the complete dump, there and back', async () => {
  const { io, sim } = open(), t = talk(2), one = { head: S.shotHead(300, 3), data: u8(upTo(1204).map((i) => (i * 7) & 255)) }; await B.writeBank(io, t, 1, one); const back = await B.readBank(io, t, 1); assert.deepEqual(back.data, one.data); assert.equal(S.readHead(back.head).mode, 3); assert.deepEqual(back.msgs[1].slice(4, 6), u8([0x4f, 0])); assert.deepEqual(B.fromWav(B.toWav(back)).data, one.data); assert.equal(await B.readBank(io, t, 2), null);
  const long = { head: S.shotHead(662000), data: new Uint8Array(4 * 662001) }; await assert.rejects(B.writeBank(io, t, 2, long), /does not fit/);
  const all = []; for (const s of def.fullDump) { if (s.run) all.push(...await s.run(io)); else { const [r] = sim.handle(u8(s.bytes(ctx))); assert.ok(s.accept(r), s.label); all.push(r); } } assert.deepEqual(def.libraryItems(all).map((i) => i.label), ['Global settings', ...upTo(8).map((i) => `Program memory ${i + 1}`), 'Sample A', 'Sample B']);
  const two = open(); for (const m of def.tidySend(all)) two.sim.handle(m); assert.deepEqual(two.sim.state.banks.slice(0, 2).map((b) => b.data), sim.state.banks.slice(0, 2).map((b) => b.data));
});
