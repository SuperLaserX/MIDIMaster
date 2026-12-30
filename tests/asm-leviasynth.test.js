// ASM Leviasynth: its messages against the test values printed in ASM's SysEx Specification 1.2.0, the structures, the fixed
// command list, and the USB link, the store with its copy and the editor against the pretend unit. No real port is opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import def, {} from '../js/devices/defs/asm-leviasynth-keyboard.js';
import desktop from '../js/devices/defs/asm-leviasynth-desktop.js';
import * as X from '../js/devices/defs/asm-leviasynth-codec.js';
import * as D from '../js/devices/defs/asm-leviasynth-data.js';
import * as P from '../js/devices/defs/asm-leviasynth-params.js';
import * as S from '../js/devices/defs/asm-leviasynth-sound.js';
import { pack, unpack } from '../js/devices/defs/asm-leviasynth-files.js';
import { LeviasynthLink, linkOf, baudFor, PRODUCTS, VENDOR } from '../js/devices/defs/asm-leviasynth-link.js';
import { putBack, DUMP, readFile } from '../js/devices/defs/asm-leviasynth-library.js';
import { FakeLeviasynth, leviaSerial, demoSound, simulate } from '../js/devices/defs/asm-leviasynth-sim.js';
import { SERIAL_UNITS } from '../electron/serial.mjs';
import { Emitter } from '../js/core/emitter.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const hex = (t) => Uint8Array.from(t.split(' ').map((x) => parseInt(x, 16)));
const same = (a, b, m) => assert.deepEqual([...a], [...b], m);
const seq = (n) => { const s = new Uint8Array(n).map((_, i) => (i * 7) & 255); s.set([n & 255, (n >> 8) & 255, (n >> 16) & 255, 0, 12, 0, 1, 0, 0x41, 0x53, 0x4d, 0]); return s; };
const withSeq = (d, n) => Uint8Array.from([...d.slice(0, X.PATCH), ...seq(n)]);
class Editor extends Emitter {
  constructor(serial, more = {}) { super(); Object.assign(this, { objectData: { sound: S.initPatch() }, def, entry: { id: 'asm-leviasynth-keyboard', model: 'Leviasynth Keyboard' }, kept: [], names: [], serialForTest: { serial, clicked: () => true, timeout: 40, ...more } }); this.host = { library: { put: async (e) => { this.kept.push(e); } } }; }
  setSlotName(...a) { this.names.push(a); }
  setBusy() {} error(e) { this.failed = e; }
}
async function joined(unit = new FakeLeviasynth()) { const g = new Editor(leviaSerial({ unit })); const L = linkOf(g); await L.connect(); return { g, L, unit }; }

test('the messages of the serial port have the bytes that ASM prints', () => {
  same(X.frame([0x28, 0]), hex('F0 00 20 2B 00 6F 71 6B 4E 37 34 79 67 41 F7')); same(X.frame([0x18, 0]), hex('F0 00 20 2B 00 6F 57 58 55 39 50 42 67 41 F7'));
  same(X.frame([4, 0, 0, 0]), hex('F0 00 20 2B 00 6F 74 4C 66 5A 55 51 51 41 41 41 41 3D F7')); same(X.frame([0x1a, 0]), hex('F0 00 20 2B 00 6F 32 78 63 4C 44 68 6F 41 F7'));
  const text = (b) => String.fromCharCode(...X.frame(b).slice(6, -1)); assert.equal(text([0x14, 0]), 'VTqIkBQA'); assert.equal(text([0x15, 0]), 'FAuTiRUA'); assert.equal(text([0x19, 0]), 'GEQmJRkA');
  const m = X.frame([4, 0, 2, 9]); assert.deepEqual(X.parse(m), { cmd: 4, data: Uint8Array.from([2, 9]) }); for (let i = 6; i < m.length - 1; i++) { const b = Uint8Array.from(m); b[i] = b[i] === 65 ? 66 : 65; assert.equal(X.parse(b), null, `byte ${i}`); }
  const got = []; const r = new X.Reader((b) => got.push(X.parse(b)?.cmd)); for (const b of [1, 2, 0xf0, 5, ...m, ...X.frame([0x1b, 0])]) r.push([b]); assert.deepEqual(got, [4, 0x1b]);
});
test('dumps over MIDI: the packing and check sum that ASM prints; pieces joined, damaged ones left out', () => {
  const raw = hex('80 01 FF 7F 00 A5 55'); const e = X.pack7(raw); same(e, hex('52 00 01 7F 7F 00 25 55')); assert.equal(X.crc16(e), 0x1c45); same(X.unpack7(e), raw); for (const n of [1, 6, 7, 8, 13]) same(X.unpack7(X.pack7(raw.slice(0, 1).length ? Uint8Array.from({ length: n }, (_, i) => 200 + i) : [])), Uint8Array.from({ length: n }, (_, i) => 200 + i));
  const d = withSeq(demoSound(2, 5), 300); const l = X.dumpSound(d, { bank: 2, slot: 5 }); assert.equal(l.length, Math.ceil(d.length / 857)); assert.ok(l.every((m) => m.length <= 1024)); const [x] = X.joinDumps([[0xf8], ...l]); assert.deepEqual([x.slotBank, x.slot, x.state], [2, 5, 0x0e]); same(X.contentOf(x).sound, d);
  assert.equal(X.joinDumps([l[0], ...l.slice(2)]).length, 0); const bad = Uint8Array.from(l[1]); bad[40] ^= 1; assert.equal(X.joinDumps([l[0], bad, ...l.slice(2)]).length, 0);
  assert.throws(() => X.dumpSound(withSeq(demoSound(0, 0), 857 * 7 - X.PATCH)), /exactly this length/);
});
test('the fixed command list: nothing else, no other place, no other size can be built; no file holds another command', () => {
  assert.deepEqual([...X.ALLOWED].sort((a, b) => a - b), [0, 4, 6, 0x14, 0x16, 0x17, 0x18, 0x1a, 0x20, 0x22, 0x28]);
  const d = demoSound(0, 0); const m = S.initMulti();
  for (let c = 0; c < 512; c++) if (![0, 4, 6, 0x14, 0x18, 0x1a, 0x20, 0x22, 0x28].includes(c)) for (const x of [[], [0, 0], [0, 0, ...d], [0, 0, ...m]]) assert.throws(() => X.command(c, x), `command ${c}`);
  for (const [c, x] of [[4, [18, 0]], [4, [0, 128]], [4, [0]], [4, [0, 0, 0]], [6, [0, 0]], [6, [18, 0, ...d]], [6, [0, 128, ...d]], [6, [0, 0, ...d.slice(1)]], [6, [0, 0, ...d, 1, 2, 3]], [6, [13, 0, ...withSeq(d, 40)]], [0x20, [5, 0]], [0x22, [5, 0, ...m]], [0x22, [0, 0, ...d]], [0x22, [0, 0, ...m, 0]], [0x14, [1]], [0x18, [0]], [0x28, [0]]]) assert.throws(() => X.command(c, x), `${c} ${x.length}`);
  assert.throws(() => X.command(6, [0, 0, ...withSeq(d, 2 * 8192 - 4 - X.PATCH)]), /exactly this length/); assert.ok(X.command(6, [0, 0, ...withSeq(d, 2 * 8192 - 5 - X.PATCH)]));
  const dir = new URL('../js/devices/defs/', import.meta.url); for (const f of readdirSync(dir).filter((n) => /^asm-leviasynth/.test(n))) { const t = readFileSync(new URL(f, dir), 'utf8'); assert.doesNotMatch(t, /1200\b(?!,)|setSignals|dataTerminalReady|requestToSend/, f); if (!/codec/.test(f)) assert.doesNotMatch(t, /X\.frame\(/, f); }
});
test('a raw message that is not on the list never reaches the port', async () => {
  const { L, unit } = await joined(); const n = unit.port.log.length; for (const m of [X.frame([0x30, 0]), X.frame([0x02, 0]), Uint8Array.from([0xf0, 0, 0x20, 0x2b, 0, 0x6f, 0xf7]), Uint8Array.from([1, 2, 3])]) await assert.rejects(L.raw(m), /not on the list/); assert.equal(unit.port.log.length, n); await L.dispose();
});
test('the structures: 5120 and 256 bytes, the last fields where the specification has them', () => {
  assert.equal(D.PATCH_USED, X.PATCH - 1838); assert.equal(D.MULTI_USED, X.MULTI - 132); assert.equal(D.AT['Op[1].Mode'] - D.AT['Op[0].Mode'], 112); assert.equal(D.AT['Env[1].EnvAttack'] - D.AT['Env[0].EnvAttack'], 58); assert.equal(D.AT['Lfo[1].LfoWave'] - D.AT['Lfo[0].LfoWave'], 164);
  assert.equal(D.WAVES.length, 323); assert.equal(D.TARGETS.length, 290); assert.equal(D.SOURCES.length, 43); assert.equal(D.ALGORITHMS.length, 144);
  for (const [i, a] of D.ALGORITHMS.entries()) { const heard = new Set(a.carriers); for (let k = 0; k < 8; k++) for (const [m, c] of a.mods) if (heard.has(c)) heard.add(m); assert.equal(heard.size, 8, `algorithm ${i + 1} uses every oscillator`); assert.ok(a.carriers.includes(1)); }
});
test('every setting reads and writes its own bytes and stays inside its range', () => {
  const start = S.initPatch(); assert.ok(X.soundOk(start)); assert.ok(X.multiOk(S.initMulti())); assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  for (const p of P.PARAMS) { const v = { ...p, ...p.dynamic?.(start) }; const now = readParam(start, p); if (!v.readOnly && !v.hidden) { if (v.options) assert.ok(v.options.some(([x]) => x === now), `${p.key} ${now}`); else assert.ok(now >= (v.min ?? 0) && now <= v.max, `${p.key} ${now}`); }
    if (p.readOnly) continue; for (const x of p.options ? [p.options[0][0], p.options[p.options.length - 1][0]] : [p.min, p.max]) { const d = Uint8Array.from(start); writeParam(d, p, x); assert.equal(readParam(d, p), x, p.key); } }
});
test('an algorithm brings its connections; the custom one starts from them', () => {
  const d = S.initPatch(); const p = P.BY_KEY.get('AlgoSelect'); for (const n of [1, 8, 29, 52, 97, 144]) { writeParam(d, p, n); assert.deepEqual(P.algorithmOf(d), D.ALGORITHMS[n - 1]); const c = Uint8Array.from(d); P.set(c, 'AlgoMode', 2); const a = P.algorithmOf(c); assert.deepEqual(a.carriers, D.ALGORITHMS[n - 1].carriers); assert.deepEqual(a.mods.map(String).sort(), D.ALGORITHMS[n - 1].mods.map(String).sort()); }
});
test('live changes: the controllers of the manual, one each, both ways', () => {
  const list = P.PARAMS.filter((p) => p.cc !== undefined); assert.equal(new Set(list.map((p) => p.cc)).size, list.length); assert.ok(list.every((p) => ![0, 1, 6, 7, 11, 32, 38, 64, 98, 99, 100, 101].includes(p.cc) && p.cc < 120)); const d = S.initPatch(); const cut = P.BY_KEY.get('Flt1Cutoff');
  P.set(d, 'Flt1Cutoff', 1024); assert.deepEqual(P.ccOf(cut, d, 3), [0xb3, 55, 127]); P.set(d, 'Flt1Cutoff', 0); assert.deepEqual(P.ccOf(cut, d), [0xb0, 55, 0]); assert.equal(P.applyCc(d, 55, 64), 'Flt1Cutoff'); assert.equal(P.get(d, 'Flt1Cutoff'), 516);
  P.set(d, 'Flt1Cutoff', 518); assert.equal(P.applyCc(d, 55, 64), null); assert.equal(P.get(d, 'Flt1Cutoff'), 518); assert.equal(P.applyCc(d, 7, 100), null); assert.deepEqual(def.objects[0].sendParam(cut, 0, d, { channel: 1 }), [[0xb1, 55, 64]]); assert.equal(def.objects[0].sendParam(P.BY_KEY.get('Polymode'), 0, d, {}), null);
});
test('connect: only from a click, by the two ids, at ASM\'s rates; another model or other banks end it', async () => {
  assert.deepEqual([VENDOR, PRODUCTS[5], PRODUCTS[6]], [0x0a67, 0x5023, 0x5123]); for (const p of Object.values(PRODUCTS)) assert.ok(SERIAL_UNITS.some((u) => u.vendorId === VENDOR && u.productId === p)); assert.equal(baudFor('Windows'), 256000); assert.equal(baudFor('macOS'), 38400); assert.equal(baudFor('MacIntel'), 38400);
  const { L, unit } = await joined(); assert.equal(L.unit.type, 5); assert.deepEqual(unit.log.map((x) => x[0]), [0x28, 0]); await L.dispose();
  const g = new Editor(leviaSerial({}), { clicked: () => false }); await assert.rejects(linkOf(g).connect(), /Click/);
  const wrong = new FakeLeviasynth(); wrong.type = 6; const g2 = new Editor(leviaSerial({ unit: wrong })); await assert.rejects(linkOf(g2).connect(), /Desktop/); assert.deepEqual(wrong.log.map((x) => x[0]), [0x28]); assert.equal(wrong.port.isOpen, false);
  const other = new FakeLeviasynth(); const was = other.hear; other.hear = function hear(m) { return m.cmd === 0 ? X.messages(Uint8Array.from([1, 0, 65, 58, 66, 0])) : was.call(this, m); }; const g3 = new Editor(leviaSerial({ unit: other })); await assert.rejects(linkOf(g3).connect(), /other banks/);
  const mute = new FakeLeviasynth(); mute.quiet = () => true; const g4 = new Editor(leviaSerial({ unit: mute })); await assert.rejects(linkOf(g4).connect(), /does not answer/); assert.deepEqual(mute.log.map((x) => x[0]), [0x28]);
});
test('a sound with a long sequence comes and goes in pieces, byte for byte', async () => {
  const { L, unit, g } = await joined(); const d = withSeq(demoSound(1, 7), 20000); unit.sounds.set('1:7', d); same(await L.read(1, 7), d); assert.deepEqual(unit.log.slice(2).map((x) => x[0]), [0x18, 4, 0x1a]);
  const n = withSeq(demoSound(3, 3), 30001); assert.deepEqual(await L.store([{ bank: 2, slot: 100, data: n }]), []); const now = unit.sound(2, 100); assert.ok(S.same(now, n)); assert.equal(X.rd16(now, 2), 2 * 128 + 100); assert.equal(unit.burns, 1); assert.equal(g.kept.length, 1); await L.dispose();
});
test('a store: read, kept, written, saved once, read back; the same sound is not written again', async () => {
  const { L, unit, g } = await joined(); const old = Uint8Array.from(unit.sound(0, 4)); const d = Uint8Array.from(old); S.NAME.set(d, 'Mine'); assert.deepEqual(await L.store([{ bank: 0, slot: 4, data: d }]), []);
  assert.deepEqual(unit.log.slice(2).map((x) => x[0]), [0x18, 4, 6, 0x14, 4, 0x1a]); const [kept] = unpack(g.kept[0].bytes); same(kept.data, old); assert.deepEqual([kept.bank, kept.slot, g.kept[0].kind], [0, 4, 'mmlevia']);
  unit.log.length = 0; assert.deepEqual(await L.store([{ bank: 0, slot: 4, data: d }]), []); assert.ok(!unit.log.some((x) => x[0] === 6 || x[0] === 0x14)); assert.equal(g.kept.length, 1);
  g.host.library.put = async () => { throw new Error('full'); }; const e = Uint8Array.from(d); S.NAME.set(e, 'Other'); await assert.rejects(L.store([{ bank: 0, slot: 4, data: e }]), /Nothing was stored/); assert.equal(S.soundName(unit.sound(0, 4)), 'Mine');
  await assert.rejects(L.store([{ bank: 0, slot: 5, data: e }, { bank: 0, slot: 6, data: e.slice(5) }]), /whole sound/); await L.dispose();
});
test('a protected memory is found by the read back; a silent unit is asked again, then the reason is said', async () => {
  const { L, unit } = await joined(); const was = unit.hear; unit.hear = function hear(m) { return m.cmd === 6 ? X.messages(Uint8Array.from([7, 0, m.data[0], m.data[1]])) : was.call(this, m); }; const d = demoSound(5, 5); assert.deepEqual(await L.store([{ bank: 0, slot: 1, data: d }]), ['A002']); unit.hear = was;
  let n = 0; unit.quiet = (c) => c === 4 && n++ < 1; assert.ok(await L.read(0, 0)); assert.equal(n, 2); unit.quiet = (c) => c === 4; await assert.rejects(L.read(0, 0), /does not answer/); unit.quiet = null; assert.ok(await L.read(0, 0)); await L.dispose();
});
test('a Lower sound goes without a sequence; a Multi keeps its bytes', async () => {
  const { L, unit } = await joined(); assert.deepEqual(await L.store([{ bank: 14, slot: 0, data: withSeq(demoSound(0, 9), 100) }]), []); assert.equal(unit.sound(14, 0).length, X.PATCH); const m = Uint8Array.from(await L.readMulti(2, 3)); S.MULTI_NAME.set(m, 'Two of them'); m[70] = 77; assert.deepEqual(await L.store([{ multi: 2, slot: 3, data: m }]), []); assert.ok(S.same(unit.multi(2, 3), m)); await L.dispose();
});
test('Store of the editor: the link does it, and the copy goes back from the Branch Library', async () => {
  const { g, unit, L } = await joined(); const ctx = { data: g.objectData, channel: 0 }; def.status(g); const slots = def.objects[0].slots; const old = Uint8Array.from(unit.sound(0, 9)); const d = withSeq(demoSound(6, 1), 60); const sent = []; const api = { g, ctx, send: async (m) => { sent.push(m); } };
  assert.deepEqual(slots.store(0, 9, ctx, d), []); assert.equal(await slots.stored(api, 0, 9, d), true); assert.ok(S.same(unit.sound(0, 9), d)); assert.deepEqual(sent.flat(), [[0xb0, 0, 0], [0xb0, 32, 0], [0xc0, 9]]);
  assert.match(slots.storeQuestion(0, 9, ctx, demoSound(0, 0)), /sequence of that place is deleted/); assert.doesNotMatch(slots.storeQuestion(0, 9, ctx, d), /sequence/); assert.match(slots.storeQuestion(13, 9, ctx, d), /left out/);
  await L.store(unpack(g.kept[0].bytes)); assert.ok(S.same(unit.sound(0, 9), old)); const names = []; await slots.scanBank(api, 1, (i, n) => names.push(n)); assert.equal(names.length, 128); assert.equal(names[0], S.soundName(unit.sound(1, 0))); await L.dispose(); assert.ok(putBack);
});
test('files: this app\'s own, whole; damaged ones are refused; the dump names every place once', () => {
  const l = [{ bank: 0, slot: 1, data: withSeq(demoSound(0, 1), 99) }, { bank: 13, slot: 2, data: demoSound(13, 2) }, { multi: 4, slot: 127, data: S.initMulti() }]; const b = pack(l); const u = unpack(b); assert.deepEqual(u.map(({ data, ...x }) => x), l.map(({ data, ...x }) => x)); u.forEach((x, i) => same(x.data, l[i].data)); assert.throws(() => unpack(b.slice(0, -1)), /damaged/); const bad = Uint8Array.from(b); bad[9] = 18; assert.throws(() => unpack(bad), /damaged/);
  assert.equal(unpack(Uint8Array.from([1, 2, 3])), null); assert.equal(readFile('x', b).length, 3); assert.equal(readFile('x', Uint8Array.from([1])), null); assert.equal(new Set(DUMP.flatMap((x) => x.places.map((p) => JSON.stringify(p)))).size, 18 * 128 + 5 * 128); assert.equal(DUMP.length, 13);
});
test('ASM\'s bank files are read by their table', () => {
  const sounds = [withSeq(demoSound(0, 0), 40), demoSound(0, 1)]; const at = 29 + 24; const head = new Uint8Array(at); head.set([...'LEVIASINGLEBANK\0'].map((c) => c.charCodeAt(0))); const w = new DataView(head.buffer); w.setUint32(21, 2, true); w.setUint32(25, at, true); w.setUint32(29, 0, true); w.setUint32(33, 0, true); w.setUint32(37, sounds[0].length, true); w.setUint32(41, 7, true); w.setUint32(45, sounds[0].length, true); w.setUint32(49, sounds[1].length, true);
  const b = Uint8Array.from([...head, ...sounds[0], ...sounds[1]]); const l = X.readBankFile(b); assert.deepEqual(l.map((x) => x.index), [0, 7]); same(l[0].data, sounds[0]); assert.throws(() => X.readBankFile(b.slice(0, -2)), /damaged/); assert.equal(readFile('a.Leviasynth', b)[1].name, S.soundName(sounds[1]));
});
test('a dump from the unit is recognised and kept; it is not sent back blindly', () => {
  const d = demoSound(1, 1); const l = X.dumpSound(d, { model: 2, bank: 1, slot: 1 }); assert.ok(l.every((m) => def.recognise(m) && desktop.recognise(m))); const [x] = def.libraryItems(l); assert.equal(x.label, 'Sound B002'); same(x.data, d); assert.match(def.skipOnSend(l[0]), /use Store/); let got = null; for (const m of l) got = def.objects[0].receive(m) ?? got; same(got, d); assert.match(def.describe(l[0]), /Desktop single B002, piece 1 of 6/);
  const m = Uint8Array.from([...S.initMulti(), ...demoSound(13, 0), ...demoSound(8, 0)]); const e = X.pack7(Uint8Array.from([0, 4, 8, 0, 1, 0, 0, 0, m.length & 255, m.length >> 8, ...m])); const c = X.crc16(e); const raw = Uint8Array.from([0xf0, 0, 0x20, 0x2b, 0x31, 1, 0, 1, 4, ...e, c & 255, c >> 8, 0xf7]); assert.deepEqual(def.libraryItems([raw]).map((y) => y.label), ['Multi M1 001', 'M1 001 Upper', 'M1 001 Lower']);
  const u = simulate(); u.handle([0xb0, 0, 0]); u.handle([0xb0, 32, 2]); u.handle([0xc0, 3]); assert.equal(S.soundName(u.state.edit), S.soundName(demoSound(2, 3))); assert.ok(LeviasynthLink);
});

test('the sections have a key and a name, and each draws something', () => {
  for (const o of def.objects) for (const s of o.sections ?? []) { assert.ok(s.key && s.label, JSON.stringify(s)); assert.ok(o.params.some((p) => p.section === s.key), s.key); }
  assert.equal(def.objects[0].sections.length, 19);
});
