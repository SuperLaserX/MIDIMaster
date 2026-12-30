// Twisted Electrons AY3 (twisted-electrons-ay3*.js): controllers, settings, what may go out, demo mode, translator, songs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, toCommon, fromCommon } from '../js/devices/defs/twisted-electrons-ay3.js';
import * as A from '../js/devices/defs/twisted-electrons-ay3-data.js';
import * as S from '../js/devices/defs/twisted-electrons-ay3-song.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const { upTo, AT } = A, { sound, settings } = T, dice = (seed) => (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = (r) => { const d = A.initSound(); for (const p of sound.params) { const lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); } return d; };
/** The sound as the unit can tell it: no detune amount while a chord plays. */
const heard = (d) => { const x = Uint8Array.from(d); if (x[AT.detuneMode]) x[AT.detune] = 0; return x; };

test('every value has a controller value that gives it back, and its own place', () => {
  const keys = new Set(), places = new Set();
  for (const p of sound.params) {
    assert.ok(!keys.has(p.key), p.key); keys.add(p.key); places.add(p.offset);
    for (const v of p.options ? p.options.map(([x]) => x) : upTo(p.max - p.min + 1).map((x) => x + p.min)) {
      const d = A.initSound(); writeParam(d, p, v); assert.equal(readParam(d, p), v); const [c, x] = A.ccOf(d, p.offset); assert.equal(c, p.cc, p.key); assert.ok(x >= 0 && x < 128);
      const e = A.initSound(); assert.ok(A.takeCC(e, c, x)); assert.equal(readParam(e, p), v, `${p.key} ${v}`);
    }
  }
  assert.equal(places.size, A.SIZE); assert.ok(!A.takeCC(A.initSound(), 4, 1) && !A.takeCC(A.initSound(), 54, 1));
});
test('whole sounds and single changes in demo mode; the channel', () => {
  const r = dice(4), sim = def.simulate(); let d;
  for (const _ of upTo(30)) { d = random(r); for (const m of sound.sendAll.build(d, { channel: 6 })) { assert.equal(m[0], 0xb6); sim.handle(m); } assert.deepEqual(heard(sim.state.sound), heard(d)); }
  for (const _ of upTo(200)) { const p = sound.params[r(sound.params.length)], lo = p.min ?? 0; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : lo + r(p.max - lo + 1)); const m = sound.sendParam(p, 0, d, { channel: 1 }); for (const x of Array.isArray(m[0]) ? m : [m]) sim.handle(x); assert.deepEqual(heard(sim.state.sound), heard(d), p.key); }
  assert.deepEqual(sound.slots.recall(7, 7, { channel: 2 }), [[0xc2, 63]]);
});
test('settings: what is left as it is goes as 7F; never the board, a reset or a calibration', () => {
  assert.deepEqual(settings.sendAll.build(settings.init()), [[0xf0, 0, 0x21, 0x7f, 3, 2, 0x7f, 0x7f, 0x7f, 0x7f, 0xf7]]);
  assert.deepEqual(settings.sendAll.build(Uint8Array.of(2, 1, 0)), [[0xf0, 0, 0x21, 0x7f, 3, 2, 0, 0x7f, 2, 1, 0xf7]]); assert.ok(def.sendQuestion(settings.sendAll.build(settings.init())));
  const H = A.HEAD; for (const b of [[...H, 1, 0, 0xf7], [...H, 1, 1, 0xf7], [...H, 3, 0x7f, 0xf7], [...H, 4, 0, 1, 2, 3, 4, 1, 0xf7], [...H, 2, 0x7f, 1, 0, 0, 0xf7], [...H, 2, 5, 0x7f, 0, 0, 0xf7], [...H, 2, 0x7f, 0x7f, 3, 0, 0xf7], [0xf0, 0, 0x21, 0x44, 0, 0x7f, 0x7e, 0, 0, 0xf7], [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]) assert.equal(typeof def.skipOnSend(b), 'string');
  for (const b of [A.startMessage(), A.stopMessage(), A.frameMessage(new Map([[13, 200]])), [0xb0, 7, 1], ...settings.sendAll.build(Uint8Array.of(0, 0, 127))]) assert.equal(def.skipOnSend(b), null);
});
test('translator: a sound of the unit comes back whole; others keep pitch, level and the kind of play', () => {
  const r = dice(12); for (const _ of upTo(20)) { const d = random(r); assert.deepEqual(fromCommon(JSON.parse(JSON.stringify(toCommon(d)))).data, d); }
  const { data, report } = fromCommon({ kind: 'patch', voice: { mode: 'poly' }, osc: [{ wave: 'saw', coarse: 12, level: 1 }, { wave: 'noise', level: 0.5 }], filter: { cutoff: 1 }, pitch: { lfo1: 0.5 }, lfo: [{ rate: 1 }] });
  assert.equal(data[AT.detuneMode], 8); assert.equal(data[AT.tune], 12); assert.equal(data[AT.volume], 15); assert.equal(data[AT.noise + 1], 1); assert.equal(data[AT.speed], 127); assert.ok(report.dropped.length && report.approximated.length);
});

const song = (n, r) => upTo(n).map(() => upTo(16).map((i) => (i === 13 ? (r(3) ? 255 : r(16)) : i > 13 ? 0 : r(256)) & (i === 13 ? 255 : [255, 15, 255, 15, 255, 15, 31, 63, 31, 31, 31, 255, 255, 255, 0, 0][i])));
const be = (v, n) => upTo(n).map((i) => Math.floor(v / 256 ** (n - 1 - i)) & 255), chars = (s) => [...s].map((c) => c.charCodeAt(0));
const maps = (l) => l.map((f) => upTo(14).filter((i) => i !== 13 || f[13] !== 255).map((i) => [i, f[i]]));
test('songs: YM3, YM6 in both orders with drums, PSG, inside an archive; damaged files', () => {
  const r = dice(9), l = song(40, r), turned = (regs) => upTo(regs).flatMap((i) => l.map((f) => f[i]));
  const ym3 = [...chars('YM3!'), ...turned(14)], a = S.parseSong(ym3); assert.deepEqual(a.frames.map((f) => [...f]), maps(l)); assert.equal(a.clock, 2000000);
  const ym6 = (order) => [...chars('YM6!LeOnArD!'), ...be(40, 4), ...be(order, 4), ...be(1, 2), ...be(1000000, 4), ...be(50, 2), ...be(7, 4), ...be(0, 2), ...be(3, 4), 1, 2, 3, ...chars('Tune\0Maker\0Text\0'), ...(order ? turned(16) : l.flat()), ...chars('End!')];
  for (const o of [0, 1]) { const b = S.parseSong(ym6(o)); assert.deepEqual(b.frames.map((f) => [...f]), maps(l)); assert.deepEqual([b.name, b.author, b.clock, b.loop], ['Tune', 'Maker', 1000000, 7]); }
  const inside = ym6(1), le = (v) => be(v, 4).reverse(), box = [22, 0, ...chars('-lh0-'), ...le(inside.length), ...le(inside.length), 0, 0, 0, 0, 0x20, 0, 0, 0, 0, ...inside]; assert.equal(S.parseSong(box).name, 'Tune');
  const psg = S.parseSong([...chars('PSG\x1a'), ...new Array(12).fill(0), 0xff, 0, 5, 8, 15, 0xfe, 1, 13, 10, 0xfd]); assert.equal(psg.frames.length, 5); assert.deepEqual([...psg.frames[0]], [[0, 5], [8, 15]]); assert.deepEqual([...psg.frames[4]], [[13, 10]]);
  for (const bad of [[], chars('YM3!'), chars('YM9!LeOnArD!'), ym6(0).slice(0, 200), chars('nothing')]) assert.throws(() => S.parseSong(bad), /song|file/i);
  for (const _ of upTo(200)) { const b = [...(r(2) ? ym6(1) : box)]; for (const __ of upTo(4)) b[r(60)] = r(256); try { S.parseSong(b); } catch (err) { assert.ok(err instanceof Error); } }
});
test('song frames: there and back, only what changed, periods for the clock of the unit', () => {
  const r = dice(7), regs = new S.Registers(2); for (const f of maps(song(100, r))) { regs.take(f); const w = regs.wanted(), m = regs.flush(); if (!m) continue; const b = A.frameMessage(m); assert.ok(b.length <= 22 && b.every((x, i) => !i || i === b.length - 1 || x < 128)); assert.deepEqual([...A.readFrame(b)], [...m]); assert.ok(A.isSong(b)); assert.ok(w[1] < 16); }
  const x = new S.Registers(2); x.take([[0, 100], [1, 1], [11, 255], [12, 255], [13, 8]]); assert.deepEqual([...x.wanted()].slice(0, 2), [(356 * 2) & 255, 2]); assert.deepEqual([x.wanted()[11], x.wanted()[12]], [255, 255]); x.flush(); assert.equal(x.flush(), null); x.take([[13, 8]]); assert.deepEqual([...x.flush()], [[13, 8]]);
  x.mute[1] = true; assert.equal(x.wanted()[9], 0); assert.equal(x.wanted()[7] & 18, 18);
});
test('the player: in time, frames joined when the line is full, start and stop, repeat', () => {
  let now = 0; const sent = [], frames = upTo(100).map((i) => new Map([[0, i], [2, i + 1]])), mk = (o) => new S.SongStream({ song: { rate: 50, clock: 2e6, loop: 10, frames }, clock: 2e6, now: () => now, lookahead: () => 200, send: (b, t) => sent.push([b, t]), ...o });
  const st = mk({}); st.start(); while (st.running) { now += 25; st.pump(); } assert.deepEqual(sent[0][0], A.startMessage()); assert.deepEqual(sent.at(-1)[0], A.stopMessage()); assert.equal(sent.length, 102); for (let i = 1; i < sent.length; i++) assert.ok(sent[i][1] >= sent[i - 1][1] + sent[i - 1][0].length / 3.125 - 1e-9); assert.ok(Math.abs(sent[51][1] - 60 - 1000) < 5);
  sent.length = 0; now = 0; const fast = mk({ song: { rate: 600, clock: 2e6, loop: 0, frames } }); fast.start(); while (fast.running) { now += 25; fast.pump(); } assert.ok(fast.merged > 0); assert.equal(A.readFrame(sent.at(-2)[0]).get(0) >= 97, true);
  const again = mk({ repeat: true }); again.start(); now += 5000; again.pump(); assert.ok(again.running); again.stop(); assert.ok(!again.running);
});
