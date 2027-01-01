// Korg Kaoss Pad KP3+ (js/devices/defs/korg-kaosspad*.js) with the demo unit: memories, pad motion, settings, samples, files, what is sent, translators.
// tests/korg-kaoss-pad-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-kaoss-pad-kp3-plus.js';
import kaossilator from '../js/devices/defs/korg-kaossilator-pro.js';
import * as D from '../js/devices/defs/korg-kaosspad-data.js';
import * as S from '../js/devices/defs/korg-kaosspad-sample.js';
import { toData, BROWSER_MOST } from '../js/devices/defs/korg-kaoss-banks.js';
import { readParam } from '../js/core/model/memmap.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { change } from './helpers/app-order.js';

const { M, program, globalObj, U, select } = def._test, u8 = (x) => Uint8Array.from(x), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const optionsOf = (p, d) => { const v = { ...p, ...p.dynamic?.(d) }; return v.hidden ? [] : v.options ? v.options.map(([x]) => x) : v.max > 300 ? [v.min, 1234, v.max] : upTo((v.max ?? 127) + 1).slice(v.min ?? 0); };
function open(channel = 3) {
  const sim = def.simulate({ channel }), data = {}, sent = [], ctx = () => ({ channel, data, loaded: new Set() }), send = (list) => list.flatMap((m) => { sent.push(u8(m)); return sim.handle(u8(m)) ?? []; });
  const g = { channel, get ctx() { return ctx(); }, client: { request: async (b, o) => { const r = send([b]).find((x) => o.match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  let want = null; const io = { get ctx() { return ctx(); }, waitFor: (match) => new Promise((ok) => { want = { match, ok }; }), send: (b) => { const w = want, r = send([b]).find((x) => w.match(x)); w.ok(r ?? null); } };
  return { sim, sent, io, t: def._test.talk(channel), api: { g, get ctx() { return ctx(); }, send, setData() {}, toast() {} } };
}
const noise = (frames) => { const x = new Int16Array(frames + 1).map((_, i) => ((i * 7919) % 65536) - 32768); return toData([x, x.map((v) => ~v)]); };

test('programs and memories: every value reads, changes and goes back', async () => {
  assert.equal(U.programs.length, 150); assert.equal(new Set(U.programs.map((p) => p.text)).size, 150);
  const { api, sim } = open(), d = u8(await program.fetch(api)); assert.deepEqual(d, sim.state.memories[0]); assert.ok(D.motionLength(d) > 0);
  for (const p of program.params) for (const v of optionsOf(p, d)) {
    const said = [], was = readParam(d, p); change(program, p, v, d, api.ctx, (m) => said.push([...m])); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(D.isMemory(d, U.programs), `${p.key} ${v}`);
    if (v === was || !said.length) continue; assert.deepEqual(said, { program: select(v, 3).map((m) => [...m]), depth: [[0xb3, 94, v]], hold: [[0xb3, 95, v ? 127 : 0]] }[p.key], p.key);
  }
  d[0] = 140; for (const m of program.slots.store(0, 6, api.ctx, d)) api.send([m]); assert.deepEqual(u8(sim.state.memories[6]), d); assert.equal(await program.slots.stored(api, 0, 6, d), true); assert.equal(await program.slots.stored(api, 0, 5, d), false);
  const names = []; await program.slots.scanBank(api, 0, (i, x) => { names[i] = x; }); assert.equal(names[6], U.programs[140].name); assert.deepEqual(program.fromSyx([program.toSyx(d, api.ctx)]), d);
  assert.equal(program.receive(u8([0xb3, 94, 11]), d, api.ctx)[6], 11); assert.equal(program.receive(u8([0xb3, 95, 0]), d, api.ctx)?.[1] ?? 0, 0); assert.equal(program.receive(u8([0xb3, 32, 1]), d, api.ctx), null); assert.equal(program.receive(u8([0xc3, 5]), d, api.ctx)[0], 133);
});

test('pad motion: drawn, read back, longer, shorter, none', () => {
  const pts = upTo(168).map((i) => ({ x: i % 128, y: 127 - (i % 128), touch: i % 10 !== 9 })), d = D.setMotion(D.initMemory(), pts); assert.deepEqual(D.motionOf(d), pts); assert.ok(D.isMemory(d, U.programs));
  assert.equal(D.motionLength(D.setMotion(D.initMemory(), [...pts, ...pts])), 168); const p = program.params.find((x) => x.key === 'motion');
  p.set(d, 100); assert.deepEqual(D.motionOf(d), pts.slice(0, 100)); p.set(d, 104); assert.deepEqual(D.motionOf(d).slice(0, 100), pts.slice(0, 100)); assert.ok(D.motionOf(d).slice(100).every((x) => !x.touch && x.x === pts[99].x)); p.set(d, 0); assert.ok(d.slice(26).every((x) => !x));
});

test('global settings: every value reads, changes and goes back; nothing goes out before Send', async () => {
  const { api, sim } = open(), g = u8(await globalObj.fetch(api));
  for (const p of globalObj.params) for (const v of optionsOf(p, g)) { const x = g.slice(); change(globalObj, p, v, x, api.ctx, () => assert.fail('live')); assert.equal(readParam(x, p), v, p.key); assert.ok(D.isGlobal(x), p.key); }
  globalObj.nameField.set(g, 'Hi there~'); assert.equal(globalObj.nameField.get(g).trimEnd(), 'Hi there~'); api.send(globalObj.sendAll.build(g, api.ctx)); assert.deepEqual(u8(sim.state.global), g);
});

test('controllers and sample notes that are Off: shown so, nothing goes out for them, the number stays', () => {
  const { api } = open(), g = D.initGlobal(), p = (key) => globalObj.params.find((x) => x.key === key), d = D.initMemory(), ctx = { ...api.ctx, data: { global: g }, loaded: new Set(['global']) }, said = () => { const l = []; change(program, program.params.find((x) => x.key === 'depth'), d[6] ^ 1, d, ctx, (m) => l.push([...m])); return l; };
  for (const [key, at, was] of [['x', 0x25, 12], ['hold', 0x2a, 95], ['bank3', 0x24, 39]]) { assert.equal(p(key).options[0][1], 'Off'); p(key).set(g, 128); assert.equal(g[at], 128 | was); assert.equal(p(key).get(g), 128); p(key).set(g, 5); assert.equal(g[at], 5); }
  assert.deepEqual(said(), [[0xb3, 94, d[6]]]); p('depth').set(g, 128); assert.equal(D.liveCC(g, 'depth'), null); assert.equal(D.sampleNote(g, 3), 5); assert.deepEqual(said(), []); assert.equal(program.receive(u8([0xb3, 94, 3]), d, ctx), null);
});

test('samples go in and come back, also as WAV files', async () => {
  const { io, t, sim } = open(); assert.equal(await S.readBank(io, t, 1), null); assert.equal(S.readHead((await S.readBank(io, t, 0)).head).beats, 1);
  const one = { head: S.shotHead(300, 3), data: noise(300) }, beat = S.beatFrames(1730), loop = { head: S.loopHead(1730, 4, 1), data: noise(5 * beat) };
  for (const [bank, s] of [[1, one], [3, loop]]) {
    await S.writeBank(io, t, bank, s); const back = await S.readBank(io, t, bank); assert.deepEqual(back.data, s.data); assert.deepEqual([...back.head.slice(4, 14), back.head[15]], [...s.head.slice(4, 14), s.head[15]]);
    const file = S.toWav(back), again = S.fromWav(file); assert.deepEqual([again.head, again.data], [back.head, back.data]); const w = parseWav(file.slice().buffer); assert.deepEqual([w.sampleRate, w.channels.length], [48000, 2]); assert.ok(back.msgs.every((m) => def.awaitOnSend(m) && !def.skipOnSend(m)));
  }
  assert.equal(sim.state.banks[2], null); assert.equal(S.fromWav(new Uint8Array(writeWav([new Int16Array(100)], 44100))), null);
  const long = { head: S.shotHead(S.MAX_FRAMES + 1), data: new Uint8Array(4 * (S.MAX_FRAMES + 2)) }; await assert.rejects(S.writeBank(io, t, 2, long), /does not fit/); assert.deepEqual(def.tidySend(S.bankMessages(t, 2, long)), []); assert.equal(S.fromWav(S.toWav(long)), null);
  // any sound: a loop holds its beats and one more, which starts over; a one-shot sample is as long as the sound
  const src = { channels: [Float32Array.from({ length: 48000 }, (_, i) => i / 48000)], rate: 48000 }, a = await S.soundSample(src, { beats: 2 }), h = S.readHead(a.head); assert.deepEqual([h.bpm, h.beats, h.play, h.frames, a.data.length], [120, 2, 48000, 72000, 4 * 72001]); assert.deepEqual([...a.data.slice(0, 400)], [...a.data.slice(4 * 48000, 4 * 48000 + 400)]);
  const b = await S.soundSample(src); assert.deepEqual([S.readHead(b.head).loop, S.readHead(b.head).frames], [false, 48000]); assert.deepEqual(S.beatsFor(48000), [1, 2, 4]); assert.equal(S.likelyBeats(48000), 2); assert.equal(S.likelyBeats(100), null); assert.ok(BROWSER_MOST < 262144);
});

test('what is sent, and what is not', () => {
  const c = 3, d = D.initMemory(), t = def._test.talk(c), [a, b] = S.bankMessages(t, 1, { head: S.shotHead(300), data: noise(300) }), mem = M.memory(c, 2, d), glob = M.global(c, D.initGlobal());
  assert.deepEqual(def.tidySend([mem, a, b, glob]), [mem, a, b, glob]); assert.deepEqual(def.tidySend([a, mem, b]), [mem]); assert.deepEqual(def.tidySend([b, a]), []);
  assert.match(def.sendQuestion([mem, a, b, glob]), /global settings, program memory 3, sample bank B/); assert.equal(def.sendQuestion([u8([0xc0, 1])]), null);
  for (const x of [[0xf0, 0x42, 0x22, 0, 1, U.product, 1, 0xf7], [0xf0, 0x42, 0x21, 0, 1, U.product, 0xf7]]) assert.match(def.neverSend(u8(x)), /service/); for (const x of [mem, a, b, glob]) assert.equal(def.neverSend(x), null);
  assert.match(def.skipOnSend(M.globalReq(c)), /requests/); assert.match(def.skipOnSend(kaossilator._test.M.globalReq(c)), /not a message/); assert.equal(kaossilator.recognise(mem), false); assert.equal(def.recognise(mem), true);
  assert.deepEqual([...def.rewriteOnSend(M.memory(9, 2, d), { channel: c })[0]], [...mem]); for (const m of [mem, a, b, glob]) assert.match(def.describe(m), /^Kaoss Pad KP3\+ /);
});

test('the complete dump and its entries', async () => {
  const { api, io, sim } = open(), all = []; for (const s of def.fullDump) { if (s.run) all.push(...await s.run(io)); else { const r = api.send([s.bytes(api.ctx)]); assert.ok(s.accept(r[0]), s.label); all.push(r[0]); } }
  assert.deepEqual(def.libraryItems(all).map((i) => i.label), ['Global settings', ...upTo(8).map((i) => `Program memory ${i + 1}`), 'Sample A']);
  const two = open(); two.sim.state.memories.forEach((m) => { m[0] = 9; }); for (const m of def.tidySend(all)) two.api.send([m]); assert.deepEqual(two.sim.state.memories.map((m) => [...m]), sim.state.memories.map((m) => [...m])); assert.deepEqual(two.sim.state.banks[0].data, sim.state.banks[0].data);
});

test('translators: the same unit exactly, other effects by name and kind', () => {
  const x = D.setMotion(D.initMemory(), [{ x: 5, y: 6, touch: true }, { x: 9, y: 8, touch: true }]); x[0] = 77; x[6] = 33;
  assert.deepEqual(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(x))), D.initMemory()).data, x);
  for (const [fx, re] of [[{ delay: { type: 'Tape echo', level: 0.5 } }, /TapeEcho/], [{ reverb: { type: 'Large hall', level: 1 } }, /Reverb/], [{ modulation: { type: 'Phaser', level: 1 } }, /Phaser/]]) { const r = program.fromCommon({ kind: 'effect', name: 'X', effects: fx }, D.initMemory()); assert.match(U.programs[r.data[0]].name, re); assert.equal(r.data[6], Math.round(Object.values(fx)[0].level * 127)); assert.ok(D.isMemory(r.data, U.programs)); }
  assert.ok(program.fromCommon({ kind: 'patch', name: 'Bass' }, D.initMemory()).report.dropped.length);
});
