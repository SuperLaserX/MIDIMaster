// Twisted Electrons Deton8: its packets, files and kit, the USB link and the editor against the pretend unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/twisted-electrons-deton8.js';
import * as D from '../js/devices/defs/twisted-electrons-deton8-data.js';
import * as H from '../js/devices/defs/twisted-electrons-hapines-data.js';
import { Deton8Link, linkOf } from '../js/devices/defs/twisted-electrons-deton8-link.js';
import { putBack, putSound } from '../js/devices/defs/twisted-electrons-deton8-page.js';
import { FakeDeton8, deton8Serial } from '../js/devices/defs/twisted-electrons-deton8-sim.js';
import { SERIAL_UNITS } from '../electron/serial.mjs';
import { wavOf } from '../js/core/sample/keep.js';
import { Emitter } from '../js/core/emitter.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), same = (a, b, m) => assert.deepEqual([...a], [...b], m), text = (m) => String.fromCharCode(m[0]);
class Editor extends Emitter {
  constructor(serial, more = {}) { super(); Object.assign(this, { objectData: { pattern: D.initPattern(), setup: D.initSetup() }, loadedKeys: new Set(), entry: { id: 'twisted-electrons-deton8', model: 'Deton8' }, kept: [], serialForTest: { serial, clicked: () => true, timeout: 60, poll: 0 }, ...more }); this.ctx = { channel: 9, data: this.objectData }; this.host = { library: { put: async (e) => { this.kept.push(e); } } }; }
  setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }
  setBusy() {} error(e) { this.failed = e; }
}
async function joined(unit = new FakeDeton8()) { const serial = deton8Serial(unit), g = new Editor(serial); T.follow(g); const L = linkOf(g); await L.connect(); return { g, L, unit, serial }; }
const settle = async (L) => { do { await wait(1); await L.pumping; } while (L.pumping); };
const param = (o, key) => o.params.find((p) => p.key === key), turn = (o, g, key, v) => { const p = param(o, key), d = g.objectData[o.key]; writeParam(d, p, v); return o.sendParam(p, v, d, g.ctx); };

test('every control has its own bits; the ids are this unit\'s own', () => {
  for (const o of [T.pattern, T.setup, T.sounds]) for (const p of o.params) { const d = o.init(), list = p.options ? p.options.map((x) => x[0]) : [p.min, p.max]; for (const v of list) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); for (const q of o.params) if (q !== p) assert.equal(readParam(e, q), readParam(d, q), `${p.key} moves ${q.key}`); } }
  assert.notEqual(D.PRODUCT, H.PRODUCT); for (const X of [D, H]) assert.ok(SERIAL_UNITS.some((u) => u.vendorId === X.VENDOR && u.productId === X.PRODUCT)); assert.equal(SERIAL_UNITS.length, 2);
});
test('packets: found in any cut, damaged ones left out; only what is known and inside its limits may go out', () => {
  const got = [], bad = [], other = [], f = new D.Frames((m) => got.push(m), (v) => other.push(v), (t) => bad.push(t)), a = D.packet('SE', [10, 0, 1]), b = D.packet('CH', [2, 0, 1, ...new Array(14).fill(0)]), c = Uint8Array.from(a); c[6] ^= 1;
  for (const v of [1, 0x44, 9, ...a, ...c, 0x44, 0x38, 0x5a, 0x5a, ...b]) f.feed([v]); assert.deepEqual(got.map((m) => m.tag), ['SE', 'CH']); assert.equal(bad.length, 2); same(other, [1, 0x44, 9]);
  for (const v of D.upTo(256)) assert.equal(D.refused(Uint8Array.of(v)) === '', [0x71, 0x72, 0x53].includes(v), `${v}`); // (the kit order 'R' is not among them)
  for (const m of [[0x52], [0x52, 0], [0x51, 16], [0x70, 16], [0x48, 0x4e, 0x4c], [0x31, 0x45, 0x41, 0x46], SAYS([0, ...new Array(16).fill(0)]), SAYS([1, 16, ...new Array(15).fill(0)]), D.SAY.settings(Uint8Array.of(17, 0, 0)), D.SAY.settings(Uint8Array.of(1, 2, 0)), []]) assert.notEqual(D.refused(Uint8Array.from(m)), '', `${m}`);
  for (const m of [D.SAY.pattern(15, new Uint8Array(17).fill(255)), D.SAY.select(0), D.ASK.pattern(255), D.SAY.settings(Uint8Array.of(16, 1, 1))]) assert.equal(D.refused(m), '');
});
const SAYS = (s) => D.SAY.song(Uint8Array.from(s));
test('connect: the settings question first, then everything; a unit that does not know it gets nothing else', async () => {
  const { g, L, unit } = await joined(); assert.equal(text(unit.log[0]), 'r'); assert.ok(unit.log.every((m) => 'pqr'.includes(text(m)))); same(g.objectData.setup, [...unit.song, ...unit.settings]); same(g.objectData.pattern, unit.patterns[0]); assert.equal(g.kept.length, 0); await L.dispose();
  const mute = new FakeDeton8(); mute.quiet = () => true; const e = new Editor(deton8Serial(mute)); await assert.rejects(linkOf(e).connect(), /does not answer.*R8/); assert.ok(mute.log.every((m) => m.length === 1 && text(m) === 'r')); assert.equal(linkOf(e).state, 'failed'); assert.equal(linkOf(e).port.state, 'closed');
  const e3 = new Editor(deton8Serial()); e3.serialForTest.clicked = () => false; await assert.rejects(linkOf(e3).connect(), /Click/);
  const cut = new FakeDeton8(); cut.buf.push(0x50, 1, 2, 3); const x = await joined(cut); assert.ok(x.L.open); same(cut.patterns[3], new FakeDeton8().patterns[3]); await x.L.dispose(); // half a message of another program
});
test('changes go out after one copy; steps that the panel set stay', async () => {
  const { g, L, unit } = await joined(), was = unit.patterns.map((p) => Uint8Array.from(p)); unit.patterns[0][5] ^= 0x40; unit.port.say(unit.tell(0)); await wait(2); assert.equal(g.objectData.pattern[5], was[0][5] ^ 0x40); // a panel edit reaches the page
  unit.patterns[0][6] ^= 0x20; for (const v of [1, 0, 1]) assert.equal(turn(T.pattern, g, 'hit7_3', v), null); await settle(L);
  assert.equal(g.kept.length, 1); const copy = D.unpack(g.kept[0].bytes); assert.equal(copy.patterns.length, 16); assert.equal(copy.patterns[0][2], was[0][2]); assert.equal(unit.log.filter((m) => text(m) === 'P').length, 1);
  assert.equal(D.hit(unit.patterns[0], 7, 2), 1); assert.equal(unit.patterns[0][6], was[0][6] ^ 0x20); same(g.objectData.pattern, unit.patterns[0]);
  turn(T.setup, g, 'songLength', 3); turn(T.setup, g, 'song3', 9); turn(T.setup, g, 'sync', 1); await settle(L); assert.equal(unit.song[0], 3); assert.equal(unit.song[3], 9); same(unit.settings, [10, 1, 0]); assert.equal(g.kept.length, 1); await L.dispose();
});
test('no copy, no change, no kit', async () => {
  const { g, L, unit } = await joined(); g.host.library.put = async () => { throw new Error('disk full'); }; const n = () => unit.log.filter((m) => 'PQRSTU'.includes(text(m))).length;
  turn(T.setup, g, 'channel', 3); await settle(L); await assert.rejects(L.pattern(D.initPattern(3)), /Nothing was sent/); await assert.rejects(L.select(3), /Nothing was sent/); await assert.rejects(L.sendKit(D.kitImage([])), /Nothing was sent/); assert.equal(n(), 0); await L.dispose();
});
test('undo goes step by step, a whole pattern does not', async () => {
  const { g, L, unit } = await joined(), a = Uint8Array.from(g.objectData.pattern), b = Uint8Array.from(a); D.setHit(b, 5, 9, 1 - D.hit(a, 5, 9)); const link = T.pattern.liveLink(g); assert.equal(link.step(a, b), 'params'); await settle(L); same(unit.patterns[0], b);
  assert.equal(link.step(a, b), false); assert.equal(link.step(L.patterns[1], b), false); assert.equal(link.step(b, Uint8Array.from(b, (v, i) => (i < 16 ? v ^ 255 : v))), false); const s = Uint8Array.from(g.objectData.setup), t = Uint8Array.from(s); t[0] = 5; assert.equal(T.setup.liveLink(g).step(s, t), 'params'); await settle(L); assert.equal(unit.song[0], 5); await L.dispose(); assert.equal(T.pattern.liveLink(g), null);
});
test('a lost or damaged answer is asked again once; three silences close the port; a pulled cable', async () => {
  const { g, L, unit } = await joined(); let n = 0; unit.quiet = (m) => text(m) === 'q' && n++ === 0; await L.readAll(); assert.equal(n, 2); unit.quiet = null; n = 0; unit.spoil = (f) => { if (n++) return f; const x = Uint8Array.from(f); x[x.length - 1] ^= 1; return x; }; await L.readAll(); unit.spoil = null;
  const answer = unit.answer; unit.answer = function wrong(m) { return text(m) === 'P' ? [this.tell(m[6])] : answer.call(this, m); }; await assert.rejects(L.pattern(D.initPattern(0)), /does not answer/); // (it says the old steps: the change did not arrive)
  unit.quiet = () => true; for (const _ of [1, 2, 3]) await L.look(); assert.equal(L.state, 'failed'); assert.match(L.why, /does not answer any more/); g.emit('destroyed'); assert.equal(L.state, 'unsupported');
  const second = await joined(); second.serial.pull(second.unit.port); await wait(5); assert.equal(second.L.state, 'lost'); second.serial.plug(second.unit.port); await wait(5); assert.equal(second.L.state, 'back'); assert.equal(second.L.open, false); await second.L.connect(); assert.ok(second.L.open); await second.L.dispose();
});
test('Edit, Play, Store, Send and Get of a pattern', async () => {
  const { g, L, unit } = await joined(), api = { g, data: g.objectData.pattern }, s = T.pattern.slots; g.setObjectData('pattern', await s.fetch(api, 0, 7)); same(g.objectData.pattern, unit.patterns[7]); same(await T.pattern.fetch({ g, data: g.objectData.pattern }), unit.patterns[7]);
  await L.setup(D.initSetup()); await s.play(api, 0, 5); assert.equal(unit.pattern, 5); same(unit.song.subarray(0, 2), [1, 5]); same(g.objectData.setup.subarray(0, 2), [1, 5]);
  const d = D.initPattern(7); d[3] = 0x81; s.store(0, 12, g.ctx, d); assert.equal(await s.stored(api, 0, 12, d), true); same(unit.patterns[12].subarray(0, 16), d.subarray(0, 16)); assert.equal(g.objectData.pattern[D.PLACE], 12);
  assert.match(T.pattern.sendAll.question(g.objectData.pattern), /pattern 13/); T.pattern.sendAll.build(D.initPattern(1), g.ctx); await wait(20); same(unit.patterns[1], D.initPattern(1)); assert.equal(g.failed, undefined); await L.dispose();
});
test('files: whole, damaged and other ones; put back is stored', async () => {
  const { g, L, unit } = await joined(), b = L.copy(), x = D.unpack(b); same(D.pack(x), b); assert.equal(D.unpack(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9])), null); assert.throws(() => D.unpack(b.slice(0, -1)), /damaged/); const w = b.slice(); w[w.length - 20] = 17; assert.throws(() => D.unpack(w), /damaged/); assert.match(def.files[0].identify(b, 'a.deton8').notes, /16 patterns and song and settings/);
  for (const p of unit.patterns) p.fill(0, 0, 16); unit.song[0] = 9; unit.settings[0] = 4; const j = await putBack(g, x); await (j?.finished ?? g.job?.finished ?? wait(300)); await wait(20); assert.deepEqual(unit.patterns, x.patterns); same([...unit.song, ...unit.settings], x.setup); assert.equal(unit.saves, 1); assert.equal(g.kept.length, 1); await L.dispose();
});
test('look: the song and pattern of the panel, and whether it plays', async () => {
  const { g, L, unit } = await joined(); unit.song.set([1, 6]); unit.pattern = 6; await L.look(); assert.equal(L.now.pattern, 6); same(g.objectData.setup.subarray(0, 2), [1, 6]);
  unit.port.say(D.packet('ST', [4, 3])); await wait(2); assert.deepEqual(L.now, { pattern: 4, step: 3, playing: true }); L.heard -= 5000; await L.look(); assert.equal(L.now.playing, false); await L.dispose();
});
test('a kit: over the link block by block; a break says that the kit is not whole; as messages the same bytes', async () => {
  const { L, unit } = await joined(), sounds = D.upTo(7).map((i) => (i === 3 ? null : { name: `S${i}`, data: Uint8Array.from({ length: 1000 + i * 700 }, (_, k) => k * (i + 1) & 255) })), kit = D.kitImage(sounds), steps = [];
  await L.sendKit(kit, (b) => steps.push(b)); assert.equal(steps.length, 28); same(unit.loaded.subarray(0, D.KIT_BYTES), kit.image); same(unit.loaded.subarray(D.KIT_BYTES), kit.info); assert.ok(L.open); await L.readAll();
  const list = [...D.kitMessages(kit)]; assert.equal(list.length, 2 + 28 * 16); assert.equal(list.filter((m) => m.block).length, 29); for (const { bytes } of list) { assert.ok(D.isKit(bytes) && bytes.at(-1) === 0xf7 && bytes.subarray(1, -1).every((v) => v < 128)); assert.match(def.describe(bytes), /Deton8 kit/); }
  assert.throws(() => D.kitImage([{ data: new Uint8Array(D.KIT_BYTES) }]), /too long/); assert.equal(D.kitImage([{ data: new Uint8Array(D.ROOM) }]).image.length, D.KIT_BYTES); await assert.rejects(L.sendKit({ image: new Uint8Array(5), info: kit.info }), /no kit/);
  same(D.packKit(D.unpackKit(D.packKit(sounds))), D.packKit(sounds)); assert.throws(() => D.unpackKit(D.packKit(sounds).slice(0, -3)), /damaged/); assert.equal(D.unpackKit(new Uint8Array(20)), null);
  await L.dispose(); const two = await joined(); await assert.rejects(two.L.sendKit(kit, (b) => { if (b === 3) two.serial.pull(two.unit.port); }), /kit is not whole now.*send the kit again/); assert.equal(two.L.state, 'lost'); await two.L.dispose();
});
test('a sound from a WAV: one channel of 8 bits at the rate of the unit, cut when the kit is full', async () => {
  const wav = wavOf(Uint16Array.from({ length: 48000 }, (_, i) => 32768 + Math.round(20000 * Math.sin(i / 20))), 48000, null, 16), kit = { sounds: new Array(7).fill(null) }; assert.match(await putSound(kit, 1, 'a.wav', wav), /1\.00 s|0\.99 s|1\.01 s/); assert.equal(kit.sounds[1].name, 'a'); assert.ok(Math.max(...kit.sounds[1].data) > 190);
  assert.match(await putSound(kit, 2, 'b.wav', wav), /full now/); assert.equal(D.kitLength(kit.sounds), D.ROOM); await assert.rejects(putSound(kit, 3, 'c.wav', wav), /full/); D.kitImage(kit.sounds);
});
test('Sounds page: 33 controls on the channel of the editor; one effect at a time', () => {
  const d = T.sounds.init(), all = T.sounds.sendAll.build(d, { channel: 3 }); assert.deepEqual([...new Set(all.map((m) => m[1]))].sort((a, b) => a - b), [7, ...D.upTo(8).map((i) => 10 + i), ...D.upTo(8).map((i) => 20 + i), ...D.upTo(8).map((i) => 30 + i), ...D.upTo(8).map((i) => 40 + i)]); for (const m of all) assert.ok(m[0] === 0xb3 && m[1] < 128 && m[2] >= 0 && m[2] < 128);
  const p = param(T.sounds, 'effect'); writeParam(d, p, 2); assert.deepEqual(T.sounds.sendParam(p, 2, d, { channel: 0 }), [[0xb0, 43, 0], [0xb0, 46, 127]]); assert.match(def.describe([0xb9, 44, 64]), /Cutoff/); assert.equal(param(T.sounds, 'pitch0').parse('+3'), 11);
});
test('no link where serial ports are missing', async () => { const L = new Deton8Link(null, { serial: null }); assert.equal(L.state, 'unsupported'); await assert.rejects(L.connect(), /Chrome/); });
