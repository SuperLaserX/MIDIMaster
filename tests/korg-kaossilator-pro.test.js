// Korg Kaossilator Pro and Pro+ (js/devices/defs/korg-kaossilator*.js) with the demo unit: settings, memories, loops, files, what is sent, translators.
// tests/korg-kaossilator-emu.test.js checks the same against the units' own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pro from '../js/devices/defs/korg-kaossilator-pro.js';
import plus from '../js/devices/defs/korg-kaossilator-pro-plus.js';
import * as D from '../js/devices/defs/korg-kaossilator-data.js';
import * as L from '../js/devices/defs/korg-kaossilator-loop.js';
import { readParam } from '../js/core/model/memmap.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { change } from './helpers/app-order.js';

const UNITS = [pro, plus], u8 = (x) => Uint8Array.from(x), optionsOf = (p, d) => { const v = { ...p, ...p.dynamic?.(d) }; return v.hidden ? [] : v.options ? v.options.map(([x]) => x) : [v.min ?? 0, v.max ?? 127]; };
function open(def, channel = 3) {
  const sim = def.simulate({ channel }), data = {}, sent = [], ctx = () => ({ channel, data }), send = (list) => list.flatMap((m) => { sent.push(u8(m)); return sim.handle(u8(m)) ?? []; });
  const g = { channel, get ctx() { return ctx(); }, client: { request: async (b, o) => { const r = send([b]).find((x) => o.match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  let want = null; const io = { get ctx() { return ctx(); }, waitFor: (match) => new Promise((ok) => { want = { match, ok }; }), send: (b) => { const w = want, r = send([b]).find((x) => w.match(x)); w.ok(r ?? null); } };
  return { sim, sent, io, t: def._test.talk(channel), api: { g, get ctx() { return ctx(); }, send, setData() {}, toast() {} } };
}
const loopOf = (frames, beats) => { const x = new Int16Array(frames + 1).map((_, i) => ((i * 7919) % 65536) - 32768); return { head: L.makeHead(frames, beats), data: L.toData([x, x.map((v) => ~v)]) }; };

for (const def of UNITS) {
  const { M, program, globalObj, U, select } = def._test, n = def.unitName;
  test(`${n}: programs, scales, memories and global settings read, change and go back`, async () => {
    assert.equal(U.programs.length, def === pro ? 200 : 250); assert.equal(U.scales.length, def === pro ? 32 : 36); assert.equal(new Set(U.programs.map((p) => p.text)).size, U.programs.length);
    const { api, sim, sent } = open(def), d = u8(await program.fetch(api)); assert.deepEqual(d, sim.state.memories[0]);
    for (const p of program.params) for (const v of optionsOf(p, d)) { const said = []; change(program, p, v, d, api.ctx, (m) => said.push([...m])); assert.equal(readParam(d, p), v, p.key); assert.ok(D.isMemory(d, U.programs, U.scales), `${p.key} ${v}`); if (said.length) assert.deepEqual([p.key, said], ['program', select(v, 3).map((m) => [...m])]); }
    assert.deepEqual(select(U.programs.length - 1, 3).map((m) => [...m]), [[0xb3, 0, 0], [0xb3, 32, 1], [0xc3, U.programs.length - 129]]); api.send(select(U.programs.length - 1, 3)); assert.equal(sim.state.program, U.programs.length - 1);
    d[0] = 130; d[7] = 5; for (const m of program.slots.store(0, 6, api.ctx, d)) api.send([m]); assert.deepEqual(u8(sim.state.memories[6]), d); assert.equal(await program.slots.stored(api, 0, 6, d), true); assert.equal(await program.slots.stored(api, 0, 5, d), false);
    const names = []; await program.slots.scanBank(api, 0, (i, x) => { names[i] = x; }); assert.equal(names.length, 8); assert.equal(names[6], U.programs[130].name); assert.deepEqual(program.fromSyx([program.toSyx(d, api.ctx)]), d);
    assert.equal(program.receive(u8([0xb3, 32, 1]), d, api.ctx), null); assert.equal(program.receive(u8([0xc3, 5]), d, api.ctx)[0], 133); assert.equal(program.receive(u8([0xc4, 5]), d, api.ctx), null);
    const g = u8(await globalObj.fetch(api)); for (const p of globalObj.params) for (const v of optionsOf(p, g)) { const x = g.slice(); change(globalObj, p, v, x, api.ctx, () => assert.fail('live')); assert.equal(readParam(x, p), v, p.key); assert.ok(D.isGlobal(x), p.key); }
    globalObj.nameField.set(g, 'Hi there~'); assert.equal(globalObj.nameField.get(g).trimEnd(), 'Hi there~'); api.send(globalObj.sendAll.build(g, api.ctx)); assert.deepEqual(u8(sim.state.global), g); assert.ok(sent.every((m) => !def.neverSend(m)));
  });

  test(`${n}: loops go in and come back, also as WAV files`, async () => {
    const { io, t, sim } = open(def); assert.equal(await L.readBank(io, t, 1), null); const demo = await L.readBank(io, t, 0); assert.equal(L.readHead(demo.head).frames, 24000);
    for (const [bank, frames, beats] of [[1, 9601, 1], [3, 40002, 2]]) {
      const loop = loopOf(frames, beats); await L.writeBank(io, t, bank, loop); const back = await L.readBank(io, t, bank); assert.deepEqual(back.data, loop.data); assert.equal(L.readHead(back.head).beats, beats);
      const file = L.loopWav(back), again = L.wavLoop(file); assert.deepEqual([again.head, again.data], [back.head, back.data]); const w = parseWav(file.slice().buffer); assert.deepEqual([w.sampleRate, w.channels.length, w.channels[0].length], [48000, 2, frames + 1]);
      assert.equal(back.msgs.length, 2); assert.ok(back.msgs.every((m) => def.awaitOnSend(m) && !def.skipOnSend(m)));
    }
    assert.ok(sim.state.loops[2] === null); assert.equal(L.wavLoop(new Uint8Array(writeWav([new Int16Array(100)], 44100))), null);
    const long = { head: L.makeHead(L.MAX_FRAMES + 1, 16), data: new Uint8Array(4 * (L.MAX_FRAMES + 2)) }; await assert.rejects(L.writeBank(io, t, 2, long), /does not fit/); assert.deepEqual(def.tidySend(L.bankMessages(t, 2, long)), []); assert.equal(L.wavLoop(L.loopWav(long)), null);
    const s = await L.soundLoop({ channels: [new Float32Array(44100).fill(0.5)], rate: 44100 }, 2); assert.deepEqual([L.readHead(s.head).frames, L.readHead(s.head).bpm, s.data.length], [48000, 120, 4 * 48001]);
    assert.deepEqual(L.beatsFor(48000), [1, 2, 4]); assert.equal(L.likelyBeats(48000), 2); assert.equal(L.likelyBeats(100), null);
  });

  test(`${n}: what is sent, and what is not`, () => {
    const c = 3, d = D.initMemory(), t = def._test.talk(c), [a, b] = L.bankMessages(t, 1, loopOf(4800, 1)), mem = M.memory(c, 2, d), glob = M.global(c, D.initGlobal());
    assert.deepEqual(def.tidySend([mem, a, b, glob]), [mem, a, b, glob]); assert.deepEqual(def.tidySend([a, mem, b]), [mem]); assert.deepEqual(def.tidySend([b, a]), []);
    assert.match(def.sendQuestion([mem, a, b, glob]), /global settings, program memory 3, loop bank B/); assert.equal(def.sendQuestion([u8([0xc0, 1])]), null);
    for (const x of [[0xf0, 0x42, 0x22, 0, 1, U.product, 1, 0xf7], [0xf0, 0x42, 0x21, 0, 1, U.product, 0xf7]]) assert.match(def.neverSend(u8(x)), /service/); for (const x of [mem, a, b, glob]) assert.equal(def.neverSend(x), null);
    assert.match(def.skipOnSend(M.globalReq(c)), /requests/); assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0, 1, 0x7f, 0x51, 0xf7])), /not a message/); assert.match(def.skipOnSend(t.make(0x4c, 9, ...mem.slice(8, -1))), /only/);
    assert.deepEqual([...def.rewriteOnSend(M.memory(9, 2, d), { channel: c })[0]], [...mem]); assert.equal(def.rewriteOnSend(mem, { channel: c }), null);
    const no = t.make(0x22), yes = t.make(0x21); assert.match(def.refusal(no), /refused/); assert.equal(def.refusal(yes), null); assert.equal(def.awaitOnSend(mem).ok(yes), true); assert.equal(def.awaitOnSend(mem).ok(no), false); assert.equal(def.awaitOnSend(M.globalReq(c)), null);
    const other = (def === pro ? plus : pro)._test.M.memory(c, 0, d); assert.equal(def.isOwn(other), false); assert.equal(def.recognise(mem), true);
    for (const m of [mem, a, b, glob, no]) assert.match(def.describe(m), new RegExp(`^${n.replace('+', '\\+')} `));
  });

  test(`${n}: the complete dump and its entries`, async () => {
    const { api, io, sim } = open(def), all = [];
    for (const s of def.fullDump) { if (s.run) all.push(...await s.run(io)); else { const r = api.send([s.bytes(api.ctx)]); assert.ok(s.accept(r[0]), s.label); all.push(r[0]); } }
    assert.equal(all.length, 1 + 8 + 2); const items = def.libraryItems(all); assert.deepEqual(items.map((i) => i.label), ['Global settings', ...D.upTo(8).map((i) => `Program memory ${i + 1}`), 'Loop A']); assert.equal(items.at(-1).msgs.length, 2);
    const two = open(def); two.sim.state.memories.forEach((m) => { m[0] = 9; }); for (const m of def.tidySend(all)) two.api.send([m]); assert.deepEqual(two.sim.state.memories.map((m) => [...m]), sim.state.memories.map((m) => [...m])); assert.deepEqual(two.sim.state.loops[0].data, sim.state.loops[0].data);
  });
}

test('translators: the same unit exactly, the other one by names, other sounds by kind', () => {
  const [a, b] = UNITS.map((d) => d._test), x = D.initMemory(); x[0] = 77; x[7] = 9;
  const c = a.program.toCommon(x), own = a.program.fromCommon(JSON.parse(JSON.stringify(c)), D.initMemory()); assert.deepEqual(own.data, x);
  const other = b.program.fromCommon(c, D.initMemory()); assert.equal(b.U.scales[other.data[7]], a.U.scales[9]); assert.ok(D.isMemory(other.data, b.U.programs, b.U.scales));
  const back = a.program.fromCommon(b.program.toCommon(other.data), D.initMemory()); if (!other.report.approximated.length) assert.deepEqual(back.data, x);
  const y = D.initMemory(); y[7] = b.U.scales.indexOf('Chinese'); assert.ok(y[7] > 0); const lost = a.program.fromCommon(b.program.toCommon(y), D.initMemory()); assert.equal(lost.data[7], 0); assert.match(lost.report.dropped.join(), /Chinese/);
  const bass = a.program.fromCommon({ kind: 'patch', name: 'Deep one', category: 'synth-bass' }, D.initMemory()); assert.equal(a.U.programs[bass.data[0]].letter, 'B'); assert.ok(bass.report.dropped.length);
});
