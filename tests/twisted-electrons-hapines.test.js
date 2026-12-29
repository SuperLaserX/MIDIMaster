// Twisted Electrons hapiNES L: its memory format, the messages, the USB link and the editor against the pretend unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, ARPS } from '../js/devices/defs/twisted-electrons-hapines.js';
import * as H from '../js/devices/defs/twisted-electrons-hapines-data.js';
import { HapinesLink, linkOf } from '../js/devices/defs/twisted-electrons-hapines-link.js';
import { putBack } from '../js/devices/defs/twisted-electrons-hapines-page.js';
import { FakeHapines, hapinesSerial } from '../js/devices/defs/twisted-electrons-hapines-sim.js';
import { Emitter } from '../js/core/emitter.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), same = (a, b, m) => assert.deepEqual([...a], [...b], m);
class Editor extends Emitter {
  constructor(serial, more = {}) { super(); Object.assign(this, { objectData: { pattern: H.initPattern(), settings: H.initSettings() }, loadedKeys: new Set(), entry: { id: 'twisted-electrons-hapines', model: 'hapiNES L' }, kept: [], serialForTest: { serial, clicked: () => true, timeout: 60, poll: 0 }, ...more }); this.ctx = { channel: 0, data: this.objectData }; this.host = { library: { put: async (e) => { this.kept.push(e); } } }; }
  setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }
  setBusy() {} error(e) { this.failed = e; }
}
async function joined(unit = new FakeHapines()) { const serial = hapinesSerial(unit), g = new Editor(serial); T.follow(g); const L = linkOf(g); await L.connect(); return { g, L, unit, serial }; }
const settle = async (L) => { do { await wait(1); await L.pumping; } while (L.pumping); };

test('every control has its own bits; a value past the limits is what the unit takes for it', () => {
  for (const o of [T.pattern, T.settings]) for (const p of o.params) { const d = o.init(), list = p.options ? p.options.map((x) => x[0]) : H.upTo(p.max - p.min + 1).map((i) => p.min + i); for (const v of list) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); if (p.key !== 'length' && p.key !== 'stepTime') for (const q of o.params) if (q !== p) assert.equal(readParam(e, q), readParam(d, q), `${p.key} moves ${q.key}`); } }
  const x = new Uint8Array(128).fill(255), s = H.readStep(H.clean(x), 1, 3); assert.deepEqual(s, { note: 0, octave: 2, slide: 1, rest: 1, end: 0, repeat: 0 });
  assert.equal(ARPS.length, 16); const st = T.settings.params.find((p) => p.key === 'stepTime'); assert.equal(st.parse('120'), 64); assert.equal(st.parse(st.format(100)), 100);
});
test('frames: found in any cut, damaged ones left out; only the messages known, inside their limits', () => {
  const got = [], bad = [], f = new H.Frames((m) => got.push(m), (t) => bad.push(t)), a = H.frame(0x85, 7), b = H.frame(0x88, 8, H.upTo(8)), c = H.frame(0x88, 9, H.upTo(8)); c[10] ^= 1;
  for (const v of [1, 0x48, ...a, ...c, 0x48, 0x4e, ...b]) f.feed([v]); assert.deepEqual(got.map((m) => m.seq), [7, 8]); assert.equal(bad.length, 1);
  for (const c1 of H.upTo(256)) { const len = { 1: 0, 2: 0, 3: 9, 4: 34, 5: 2, 6: 0, 7: 1, 8: 0 }[c1]; assert.equal(H.refused(H.frame(c1, 1, new Array(len ?? 0).fill(0))) === '', len !== undefined, `${c1}`); }
  for (const [c1, d] of [[5, [0x43, 0]], [5, [1, 16]], [7, [16]], [3, [16, 0, 0, 0, 0, 0, 0, 0, 0]], [3, [0, 0, 0, 12, 0, 0, 0, 0, 0]], [4, [0, 4, ...new Array(32).fill(0)]]]) assert.notEqual(H.refused(H.frame(c1, 1, d)), ''); const x = H.frame(1, 1); x[7] ^= 1; assert.notEqual(H.refused(x), '');
});
test('connect: asks what it is first, shows the unit; another unit or firmware gets nothing more', async () => {
  const { g, L, unit } = await joined(); assert.deepEqual(unit.log.map((m) => m[3]), [1, 2]); same(g.objectData.settings, H.settingsOf(unit.memory)); same(g.objectData.pattern, L.patternAt(0)); await L.dispose();
  const mute = new FakeHapines(); mute.quiet = () => true; const e = new Editor(hapinesSerial(mute)); await assert.rejects(linkOf(e).connect(), /does not answer/); assert.ok(mute.log.every((m) => m[3] === 1)); assert.equal(linkOf(e).state, 'failed'); assert.equal(linkOf(e).port.state, 'closed');
  const newer = new FakeHapines(), was = newer.answer; newer.answer = function answer(c, d) { const a = was.call(this, c, d); if (c === 1) a[0] = 2; return a; }; const e2 = new Editor(hapinesSerial(newer)); await assert.rejects(linkOf(e2).connect(), /not known/); assert.equal(newer.log.length, 1);
  const e3 = new Editor(hapinesSerial()); e3.serialForTest.clicked = () => false; await assert.rejects(linkOf(e3).connect(), /Click/);
});
test('a change goes alone, after one copy; other steps keep what the panel put there', async () => {
  const { g, L, unit } = await joined(), before = Uint8Array.from(unit.memory), d = g.objectData.pattern, p = T.pattern.params.find((x) => x.key === 'pitch1_3');
  unit.memory[H.blockAt(0, 2) + 5] = 0x70; // a step changed on the panel since
  for (const v of [3, 9, 11]) { writeParam(d, p, v); assert.equal(T.pattern.sendParam(p, v, d, g.ctx), null); } await settle(L);
  assert.equal(g.kept.length, 1); const copy = H.unpack(g.kept[0].bytes); assert.equal(copy.patterns.length, 16); assert.equal(H.readStep(copy.patterns[0], 1, 2).note, H.readStep(before, 1, 2 + 480).note);
  assert.equal(unit.log.filter((m) => m[3] === 3).length, 1); assert.equal(unit.memory[H.blockAt(0, 1) + 2] >> 4, 11); assert.equal(unit.memory[H.blockAt(0, 2) + 5], 0x70); assert.equal(H.readStep(g.objectData.pattern, 2, 5).note, 7);
  const len = T.pattern.params[0]; writeParam(d, len, 6); T.pattern.sendParam(len, 6, d, g.ctx); await settle(L); assert.equal(H.lengthOf(unit.memory), 6); writeParam(d, len, 16); T.pattern.sendParam(len, 16, d, g.ctx); await settle(L); assert.equal(H.lengthOf(unit.memory), 16); assert.equal(g.kept.length, 1);
  same(H.clean(H.patternOf(unit.memory, 0).subarray(0, 128)), g.objectData.pattern.subarray(0, 128)); await L.dispose();
});
test('no copy, no change', async () => {
  const { g, L, unit } = await joined(), was = Uint8Array.from(unit.memory); g.host.library.put = async () => { throw new Error('disk full'); };
  const p = T.settings.params.find((x) => x.key === 'width1'); writeParam(g.objectData.settings, p, 9); T.settings.sendParam(p, 9, g.objectData.settings, g.ctx); await settle(L); same(unit.memory, was);
  await assert.rejects(L.pattern(H.initPattern(3)), /Nothing was sent/); await assert.rejects(L.select(3), /Nothing was sent/); same(unit.memory, was); await L.dispose();
});
test('settings: every one arrives, with its control change; undo goes one by one, a whole pattern does not', async () => {
  const { g, L, unit } = await joined(), d = g.objectData.settings, ccs = new Map();
  for (const p of T.settings.params) { const v = p.options ? p.options.at(-1)[0] : p.max; writeParam(d, p, v); const m = T.settings.sendParam(p, v, d, g.ctx); if (m) ccs.set(m[1], m[2]); } await settle(L); const got = H.settingsOf(unit.memory); for (const i of H.USED) assert.equal(H.setting(got, i), H.setting(d, i), `${i}`);
  assert.deepEqual([...ccs.keys()].sort((a, b) => a - b), [12, 13, 15, 16, 23, 24, 25, 27, 28, 29, 30, 31, 38, 82, 83, 113]); assert.ok([...ccs.values()].every((v) => v >= 0 && v < 128));
  const from = Uint8Array.from(d), to = Uint8Array.from(d); H.putSetting(to, 0x1a, 3); assert.equal(T.settings.liveLink(g).step(from, to), 'params'); await settle(L); assert.equal(H.setting(H.settingsOf(unit.memory), 0x1a), 3);
  const a = Uint8Array.from(g.objectData.pattern), b = Uint8Array.from(a); H.writeStep(b, 3, 4, { ...H.readStep(b, 3, 4), note: 9 }); const link = T.pattern.liveLink(g); assert.equal(link.step(a, b), 'params'); await settle(L); assert.equal(unit.memory[H.blockAt(0, 3) + 4] >> 4, 9);
  assert.equal(link.step(b, H.initPattern(0)), false); assert.equal(link.step(a, b), false); assert.equal(link.step(L.patternAt(1), b), false); await L.dispose(); assert.equal(T.pattern.liveLink(g), null);
});
test('a lost or damaged answer is asked again once; an error says why; a pulled cable', async () => {
  const { g, L, unit } = await joined(); let n = 0; unit.quiet = () => n++ === 0; await L.dump(); n = 0; unit.quiet = null; unit.spoil = (f) => { if (n++) return f; const x = Uint8Array.from(f); x[x.length - 1] ^= 1; return x; }; await L.dump(); assert.equal(n, 2); unit.spoil = null;
  unit.answer = () => 3; await assert.rejects(L.dump(), /past its limits/); const p = L.ask(8); unit.port.breaks?.(); await L.disconnect(); await p.catch(() => {}); assert.equal(L.state, 'idle'); assert.equal(unit.port.taken ?? false, false); await assert.rejects(L.dump(), /not connected/); g.emit('destroyed'); assert.equal(L.state, 'unsupported');
  const second = await joined(); second.serial.pull(second.unit.port); await wait(5); assert.equal(second.L.state, 'lost'); second.serial.plug(second.unit.port); await wait(5); assert.equal(second.L.state, 'back'); await wait(20); assert.equal(second.L.open, false); await second.L.connect(); assert.ok(second.L.open); assert.equal(second.L.kept, false); await second.L.dispose();
});
test('Edit, Play, Store, Send and Get of a pattern', async () => {
  const { g, L, unit } = await joined(), api = { g, data: g.objectData.pattern }, s = T.pattern.slots; g.setObjectData('pattern', await s.fetch(api, 0, 7)); assert.equal(g.objectData.pattern[128], 7); same(await T.pattern.fetch({ g, data: g.objectData.pattern }), g.objectData.pattern);
  H.putSetting(L.memory.subarray(0x800), 0x19, 0); unit.set(0x19, 0); await s.play(api, 0, 5); assert.equal(unit.pattern, 5);
  const d = H.initPattern(7); H.writeStep(d, 0, 0, { note: 5, octave: 3, slide: 0, rest: 0, end: 0, repeat: 2 }); s.store(0, 12, g.ctx, d); assert.equal(await s.stored(api, 0, 12, d), true); same(H.patternOf(unit.memory, 12).subarray(0, 128), d.subarray(0, 128)); assert.equal(g.objectData.pattern[128], 12);
  assert.match(T.pattern.sendAll.question(g.objectData.pattern), /pattern 13/); T.pattern.sendAll.build(H.initPattern(1), g.ctx); await wait(20); same(H.patternOf(unit.memory, 1).subarray(0, 128), H.initPattern(1).subarray(0, 128)); assert.equal(g.failed, undefined); await L.dispose();
});
test('files: whole, damaged and other ones; put back is read back and stored', async () => {
  const { g, L, unit } = await joined(), x = H.ofMemory(unit.memory), b = H.pack(x), y = H.unpack(b); assert.deepEqual(y, x); assert.equal(H.unpack(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9])), null); assert.throws(() => H.unpack(b.slice(0, -1)), /damaged/); assert.match(def.files[0].identify(b, 'a.hapines').notes, /16 patterns and settings/);
  unit.memory.fill(0); const j = await putBack(g, y); await (j?.finished ?? g.job?.finished ?? wait(200)); await wait(20); const now = H.ofMemory(unit.memory); assert.deepEqual(now.patterns, x.patterns); for (const i of H.USED) assert.equal(H.setting(now.settings, i), H.setting(x.settings, i)); assert.equal(unit.saves, 1); assert.ok(g.kept.length >= 1); same(unit.flash, unit.memory); await L.dispose();
});
test('changes on the panel and the pattern that plays reach the page', async () => {
  const { g, L, unit } = await joined(); unit.memory[H.blockAt(0, 0) + 1] = 0x90; unit.dirty = 1; unit.pattern = 0; await L.look(); assert.equal(H.readStep(g.objectData.pattern, 0, 1).note, 9); assert.equal(L.now.unsaved, true);
  H.writeStep(g.objectData.pattern, 0, 2, { note: 2, octave: 1, slide: 0, rest: 0, end: 0, repeat: 0 }); unit.memory[H.blockAt(0, 0) + 2] = 0x30; await L.look(); assert.equal(H.readStep(g.objectData.pattern, 0, 2).note, 2); await L.dispose(); // (the page's own change stays)
});
test('Play page: controls on the channel of the editor', () => { const d = T.play.init(); assert.equal(T.play.sendAll.build(d, { channel: 3 }).length, 8); for (const [, n, v] of T.play.sendAll.build(d, { channel: 3 })) assert.ok(n < 128 && v < 128); assert.match(def.describe([0xb3, 22, 64]), /Drum pitch/); });
test('no HapinesLink where serial ports are missing', async () => { const L = new HapinesLink(null, { serial: null }); assert.equal(L.state, 'unsupported'); await assert.rejects(L.connect(), /Chrome/); });
