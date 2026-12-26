// Roland TD-25: its files, the USB memory (in memory), the sounds of its pads, kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-td25.js';
import * as F from '../js/devices/defs/roland-td25-files.js';
import * as C from '../js/devices/defs/roland-td25-drive.js';
import * as D from '../js/devices/defs/roland-td25-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { upTo, M } = F, yes = async () => true, [kit] = def.objects, key = new Map(T.KIT.map((x) => [x.key, x]));
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }

test('files: a kit and a backup there and back; damaged and foreign ones are refused', () => {
  const d = T.demoKit(2), b = F.writeFile(M, 'kit', F.bytesOf(d)), file = def.files[0]; assert.equal(b.length, 4012);
  assert.deepEqual(F.kitOf(F.ownFile(b).data), d); assert.equal(file.identify(b).name, 'Demo 3'); assert.equal(file.patches(b)[0].object, 'kit');
  const bad = b.slice(); bad[100] ^= 1; assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 500)), /length/); const other = b.slice(); other[4] = 51; assert.throws(() => F.readFile(other), /TD-25/); assert.equal(file.identify(new Uint8Array(592)), null);
  const memory = T.demoMemory(), back = F.writeFile(M, 'backup', memory); assert.equal(back.length, 917568); assert.equal(file.patches(back).length, 36); assert.equal(file.patches(back)[1].name, 'Demo 2'); assert.equal(file.identify(back).name, 'TD25Backup');
  const x = F.withKit(memory, 35, d); assert.deepEqual(F.kitIn(x, 35), d); assert.deepEqual(F.kitIn(x, 34), F.kitIn(memory, 34)); assert.deepEqual(F.withSetup(memory, F.setupIn(memory)), memory); assert.equal(F.programOf(memory, 5), 5);
});

test('every byte the unit uses has a control or a name', () => {
  const run = (params, d0, views, types = [null]) => { const seen = new Set(); for (const v of views) for (const t of types) { const d = Uint8Array.from(d0); if (t != null) F.setFxType(d, t); if (v !== null) d[d.length - 1] = v; for (const p of params) { if (p.dynamic?.(d, {})?.hidden) continue; const now = readParam(d, p), to = p.options ? (p.dynamic?.(d, {})?.options ?? p.options).find(([x]) => x !== now)?.[0] : now === p.max ? p.min : p.max, e = Uint8Array.from(d); if (to === undefined) continue; writeParam(e, p, to); e.forEach((x, i) => { if (x !== d[i]) seen.add(i); }); } } return seen; };
  const rows = (list, at = 0) => list.map(([n, o, size]) => [n, at + o + size - 1]), missing = (list, seen) => list.filter(([, at]) => !seen.has(at));
  const base = T.KIT.filter((p) => !/^p\d|sound$|^reverb/.test(p.key)), seen = run(base.filter((p) => /^(pad|v)\./.test(p.key)), F.makeKit(), F.ACTIVE); for (const x of run(base.filter((p) => !/^(pad|v)/.test(p.key)), F.makeKit(), [null], upTo(D.EFFECTS.length))) seen.add(x);
  { const d = F.makeKit(); d[14] = 1; for (const p of T.KIT) if (/eq(lo|hi)type$/.test(p.key)) writeParam(d, p, 1); for (const x of run(base.filter((p) => /q$|^tempo$/.test(p.key)), d, [null])) seen.add(x); }
  assert.deepEqual(missing([...rows(D.KIT), ...F.ACTIVE.flatMap((s) => rows(D.PAD.filter(([n]) => n !== 'PadPtnMulti' || !(s & 1)), F.sideAt(s)))], seen), []);
  const s = F.makeSetup(); for (const k of ['mastereqlotype', 'mastereqhitype']) writeParam(s, T.SETUP.find((p) => p.key === k), 1);
  assert.deepEqual(missing(rows(D.SETUP), new Set([...run(T.SETUP, F.makeSetup(), [null]), ...run(T.SETUP, s, [null])])), []);
  assert.deepEqual(missing([...rows(D.BANK), ...[0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11].flatMap((i) => rows(D.INPUT, F.inputAt(i)))], new Set([...run(T.TRIG, F.makeTrig(), upTo(12)), ...upTo(3).flatMap((t) => { const d = F.makeTrig(); d[20] = t; return [...run(T.TRIG, d, [0])]; })])), []);
});

test('a sound sets both sides; tuning, size and decay follow it', () => {
  const d = F.makeKit(), p = (k) => key.get(k), now = (k) => readParam(d, p(k)), hidden = (k) => !!p(k).dynamic(d).hidden;
  d[F.KIT - 1] = 3; assert.equal(now('pad.sound'), 0); writeParam(d, p('pad.sound'), 16); assert.equal(F.listOf(1).names[16], 'TR808'); assert.match(F.INSTS[F.instOf(d, 2)], /TR808/); assert.match(F.INSTS[F.instOf(d, 3)], /TR808/); assert.deepEqual([hidden('pad.decay'), hidden('pad.size'), hidden('pad.muffling.snare')], [false, true, true]);
  const pitch = F.get(d, F.sideAt(2) + 108, 2, true); writeParam(d, p('pad.tuning'), 40); assert.equal(F.get(d, F.sideAt(2) + 108, 2, true), pitch + 40); writeParam(d, p('pad.sound'), 0); assert.equal(now('pad.tuning'), 40, 'the pad keeps its tuning'); assert.equal(hidden('pad.muffling.snare'), false);
  writeParam(d, p('pad.muffling.snare'), 3); assert.equal(d[F.sideAt(2) + 112] + d[F.sideAt(3) + 112], 6);
  d[F.KIT - 1] = 18; assert.equal(now('pad.size'), 20); for (const v of [1, 40, 22]) { writeParam(d, p('pad.size'), v); assert.equal(now('pad.size'), v); } assert.equal(F.get(d, F.sideAt(21) + 108, 2, true), F.get(d, F.sideAt(18) + 108, 2, true)); writeParam(d, p('pad.decay'), -9); assert.equal(F.decayOf(d, 21), -9);
  F.setSound(d, 2, 14); assert.deepEqual([d[16], d[17]], [1, 0]); F.setSound(d, 2, 20); assert.deepEqual([d[16], d[17]], [0, 1]);
  assert.equal(key.has('p3.sound'), false); assert.equal(p('p22.sound').options.length, 233); F.put(d, F.sideAt(0) + 20, 0x7fff, 2); d[F.KIT - 1] = 0; assert.equal(p('pad.sound').dynamic(d).options.at(-1)[1], 'Not in the list'); F.setTuning(d, 0, 5);
  for (const k of ['kick', 'snare', 'tom', 'hihat', 'cymbal', 'aux']) assert.equal(D.SOUND_LISTS[k].names.split('|').length, D.SOUND_LISTS[k].list.split(' ').length); assert.ok(D.LISTS.every((l) => l.split('|').every((x) => x.trim())));
});

test('reverb type and effect type', () => {
  const d = F.makeKit(), p = key.get('reverb.type'), fx = key.get('fx.type'); writeParam(d, p, 0); assert.equal(D.REVERBS[0][0], 'OFF'); assert.equal(d[0x40], 0); const room = d[0x3f]; writeParam(d, p, 7); assert.equal(d[0x3f], room); assert.equal(d[F.sideAt(2) + 42], D.REVERBS[7][2][2][2]);
  writeParam(d, fx, F.FX_NONE); assert.deepEqual([d[F.FX_TYPE], d[182]], [31, 0]); writeParam(d, fx, 0); assert.deepEqual([d[F.FX_TYPE], d[182], F.get(d, F.FX + 2, 2)], [0, 1, 96]);
});

test('the USB memory: kits, a trigger bank, the setup, put back', async () => {
  const g = app(), dr = await T.demoDrive(); C.setDrive(g, dr); assert.deepEqual([dr.kits.size, dr.backups.size], [3, 1]);
  const d = C.openKit(g, { kind: 'kit', n: 1 }); F.setName(d, 'Mine'); const at = (re) => { const i = C.places(dr).findIndex((x) => re.test(x.text)); assert.ok(i >= 0); return async () => ({ to: String(i) }); };
  assert.equal((await C.saveKit(g, d, { form: at(/^Kit file 0004: new$/), confirm: yes })).n, 3); assert.equal(C.places(dr).length, 5 + 36);
  const before = dr.backups.get(0).slice(); await C.saveKit(g, d, { form: at(/^Backup 001, kit 010/), confirm: yes }); assert.equal(F.nameOf(C.readKit(g, { kind: 'backup', n: 0, k: 9 })), 'Mine'); await C.putBack(g); assert.deepEqual(dr.backups.get(0), before);
  C.openPart(g, 'trig', 0, 1); await C.savePart(g, 'trig', F.makeTrig('Own'), { form: async (_t, [f]) => ({ to: f.value }) }); assert.equal(F.nameOf(F.partIn(dr.backups.get(0), 'trig', 1)), 'Own');
  const s = C.openSetup(g, 0), p = T.SETUP.find((x) => x.key === 'pan18'); writeParam(s, p, -7); await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }); assert.equal(readParam(C.openSetup(g, 0), p), -7); assert.equal(s[F.PAN_AT + 21], 249); assert.equal(F.partIn(dr.backups.get(0), 'chain', 1)[0], 67);
  assert.match(T.SETUP.find((x) => x.key === 'kitnum').dynamic(null, g).options[1][1], /^002 Demo 2$/); assert.equal(T.SETUP.find((x) => x.key === 'kitnum').dynamic(null, {}).options[1][1], '002');
  C.setDrive(g, null); const made = await C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), M, yes); C.setDrive(g, made); await assert.rejects(C.savePart(g, 'trig', F.makeTrig()), /Save Backup/);
});

test('kits and the shared model', () => {
  const d = T.demoKit(1), c = kit.toCommon(d); assert.equal(c.notes.length, 20, 'the kick rim has no note'); assert.deepEqual(kit.fromCommon(c).data, d);
  const foreign = { kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1 }, { note: 38, name: F.INSTS[F.instOf(d, 2)], level: 1, sends: { reverb: 1 } }, { note: 75 }] }, { data, report } = kit.fromCommon(foreign);
  assert.equal(F.nameOf(data), 'Other'); assert.equal(data[F.sideAt(0) + 32], 64); assert.equal(data[F.sideAt(2) + 42], 127); assert.equal(F.soundOf(data, 2), 16, 'the pad\'s own sound with this instrument'); assert.ok(F.isOff(F.instOf(data, 3))); assert.ok(F.isOff(F.instOf(data, 12))); assert.ok(F.isOff(F.instOf(data, 20))); assert.ok(!F.isOff(F.instOf(data, 22))); assert.ok(report.mapped.length);
});

test('the simulated unit and the program changes', () => {
  const s = T.simulate(), b = s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]; assert.deepEqual(b.slice(5, 8), [0x41, 0x10, 3]); s.handle([0xc9, 12]); assert.equal(s.state.kit, 12);
  const x = T.demoMemory(); assert.deepEqual(C.selectMsgs(M, 9, 12, x), [[0xc9, 12]]); assert.equal(C.selectMsgs(M, 9, 12, null), null);
});
