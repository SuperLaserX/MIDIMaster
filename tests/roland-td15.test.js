// Roland TD-15 and TD-11: their files, the USB memory (in memory), kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import td15, { _test as T15 } from '../js/devices/defs/roland-td15.js';
import td11, { _test as T11 } from '../js/devices/defs/roland-td11.js';
import * as F from '../js/devices/defs/roland-td15-files.js';
import * as C from '../js/devices/defs/roland-td15-drive.js';
import * as D from '../js/devices/defs/roland-td15-data.js';
import { md5 } from '../js/devices/defs/roland-usb-files.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';

const { upTo } = F, BOTH = [[td15, T15], [td11, T11]], yes = async () => true;
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }

test('MD5', () => { for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 5000]) { const b = Uint8Array.from({ length: n }, (_, i) => i * 7); assert.equal(Buffer.from(md5(b)).toString('hex'), createHash('md5').update(b).digest('hex'), String(n)); } });

test('files: a kit and a backup there and back; damaged and foreign ones are refused', () => {
  for (const [def, T] of BOTH) {
    const d = T.demoKit(2), b = F.writeFile(T.m, 'kit', F.bytesOf(d)), other = T === T15 ? T11.m : T15.m; assert.equal(b.length, 592);
    assert.deepEqual(F.kitOf(F.ownFile(b, T.m).data), d); assert.equal(def.files[0].identify(b).name, 'Demo 3'); assert.equal(def.files[0].patches(b)[0].object, 'kit');
    assert.throws(() => F.ownFile(b, other), /Head Library/); const bad = b.slice(); bad[100] ^= 1; assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 500)), /length/); assert.equal(def.files[0].identify(new Uint8Array(592)), null);
    const back = T.demoFiles()[`Roland/${T.m.name}/${F.backupFile(0)}`]; assert.equal(back.length, 57376); assert.equal(def.files[0].patches(back).length, T.m.kits); assert.equal(def.files[0].patches(back)[1].name, 'Demo 2');
    const x = F.withKit(F.readFile(back).data, 99, d); assert.deepEqual(F.kitIn(x, 99), d); assert.deepEqual(F.kitIn(x, 98), F.kitIn(F.readFile(back).data, 98));
  }
});

test('every byte the unit uses has a control or a name', () => {
  for (const [, T] of BOTH) {
    const run = (params, d0, views, types) => { const seen = new Set(); for (const v of upTo(views)) for (const t of types) { const d = Uint8Array.from(d0); if (t != null) F.setFxType(d, t); if (d.length === F.KIT) d[F.KIT - 1] = v; else { d[F.SETUP_FILE] = v % 10; d[F.SETUP_FILE + 1] = v; } for (const p of params) { if (p.dynamic?.(d, {})?.hidden) continue; const now = readParam(d, p), to = p.options ? (p.dynamic?.(d, {})?.options ?? p.options).find(([x]) => x !== now)?.[0] : now === p.min ? p.max : p.min; if (to === undefined) continue; const e = Uint8Array.from(d); writeShown(e, p, to, {}); assert.equal(readParam(e, p), to, p.key); e.forEach((x, i) => { if (x !== d[i]) seen.add(i); }); } } return seen; };
    const kit = run(T.KIT, F.makeKit(T.m), 20, upTo(11)), rows = (list, at = 0) => list.map(([n, o, size]) => [n, at + o + size - 1]);
    assert.deepEqual([...rows(D.KIT), ...upTo(20).flatMap((p) => rows(D.PAD, F.padAt(p)))].filter(([, at]) => !kit.has(at)), []); for (const i of upTo(19)) assert.ok(kit.has(F.FX + 2 * i + 1), `effect value ${i}`);
    const setup = run(T.SETUP, F.makeSetup(), 100, [null]); assert.deepEqual([...rows(D.SETUP), ...upTo(100).flatMap((i) => rows([['loop', 0, 1], ['volume', 1, 1]], 0x36c + 36 * i)), ...upTo(10).flatMap((i) => rows(D.TRIG.filter(([n]) => n !== 'MountType'), 0x140 + 0x30 * i))].filter(([, at]) => !setup.has(at)), []);
  }
});

test('values stay within the limits of the unit, instruments keep both numbers', () => {
  for (const [, T] of BOTH) {
    const d = F.makeKit(T.m), p = new Map(T.KIT.map((x) => [x.key, x])); writeParam(d, p.get('p3.group'), 0); assert.equal(F.instOf(d, 3), 0); writeParam(d, p.get('p3.inst'), 5); assert.equal(F.get(d, F.padAt(3) + 4, 2), T.m.inst.ids[5]);
    writeParam(d, p.get('pad'), 3); assert.equal(readParam(d, p.get('pad.inst')), 5); writeParam(d, p.get('pad.pitch'), -240); assert.equal(F.get(d, F.padAt(3) + 6, 2, true), -240);
    writeParam(d, p.get('fx.type'), 6); assert.equal(F.get(d, F.FX + 2, 2), 100); const hidden = T.KIT.filter((x) => x.group === 'Not on the display' && !x.dynamic(d).hidden); assert.deepEqual(hidden.map((x) => x.label), ['Limiter']);
    assert.equal(T.m.inst.names.split('|').length, T.m.inst.ids.length); assert.ok(D.LISTS.every((l) => l.split('|').every((x) => x.trim())));
  }
});

test('the USB memory: kits, backups, setup, put back', async () => {
  for (const [, T] of BOTH) {
    const g = app(), dr = await T.demoDrive(); C.setDrive(g, dr); assert.equal(dr.kits.size, 3); assert.equal(dr.backups.size, 1);
    const d = C.openKit(g, { kind: 'kit', n: 1 }); assert.equal(F.kitName(d), 'Demo 2'); F.setKitName(d, 'Mine');
    const at = (re) => { const i = C.places(dr).findIndex((x) => re.test(x.text)); assert.ok(i >= 0); return async () => ({ to: String(i) }); };
    assert.equal((await C.saveKit(g, d, { form: at(/: new$/), confirm: yes })).n, 3); assert.equal(F.kitName(C.readKit(g, { kind: 'kit', n: 3 })), 'Mine'); assert.equal(dr.before, null);
    assert.equal(await C.saveKit(g, d, { form: at(/^Kit file 001/), confirm: async () => false }), null);
    const before = dr.backups.get(0).slice(); await C.saveKit(g, d, { form: at(/^Backup 001, kit 010/), confirm: yes }); assert.equal(F.kitName(C.readKit(g, { kind: 'backup', n: 0, k: 9 })), 'Mine');
    assert.match(await C.putBack(g), /Backup 001, kit 010/); assert.deepEqual(dr.backups.get(0), before);
    const s = C.openSetup(g, 0), p = T.SETUP.find((x) => x.key === 'midisetupdrumch'); writeParam(s, p, 3); assert.equal(await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }), 0); assert.equal(readParam(C.openSetup(g, 0), p), 3);
    assert.deepEqual(dr.backups.get(0).slice(F.SETUP_FILE), before.slice(F.SETUP_FILE), 'kits as they were'); C.setDrive(g, null);
  }
  const bad = T15.demoFiles(); bad['Roland/TD-15/Kit/KIT-002.TD0'] = new Uint8Array(9); assert.equal((await C.openFolder(memoryDir('Stick', bad), T15.m)).kits.get(1), null);
  await assert.rejects(C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), T15.m), /No folder Roland/);
  const made = await C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), T11.m, yes); assert.equal(made.kits.size, 0); const g = app(); C.setDrive(g, made); await C.saveKit(g, T11.demoKit(0), { form: async () => ({ to: '0' }), confirm: yes }); assert.equal(made.kits.size, 1);
  await assert.rejects(C.saveSetup(g, F.makeSetup()), /Save a backup/); C.setDrive(g, null);
});

test('kits and the shared model; from a TD-15 to a TD-11', () => {
  for (const [def, T] of BOTH) {
    const kit = def.objects[0], d = T.demoKit(1), c = kit.toCommon(d); assert.equal(c.notes.length, 20); assert.deepEqual(kit.fromCommon(c).data, d);
    const { data, report } = kit.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1 }, { note: 38, name: F.instNames(T.m)[70], level: 1 }, { note: 75 }] }); const v = (p, o, size) => F.get(data, F.padAt(p) + o, size, true);
    assert.equal(F.kitName(data), 'Other'); assert.deepEqual([v(0, 0), v(0, 10), v(0, 16, 2)], [50, -15, 36]); assert.equal(F.instOf(data, 1), 70); assert.equal(v(18, 16, 2), 75); assert.equal(F.instOf(data, 9), F.OFF(T.m)); assert.ok(report.mapped.length);
  }
  const x = T15.demoKit(2), { data, report } = td11.objects[0].fromCommon(td15.objects[0].toCommon(x)); assert.equal(data[F.FX_TYPE], 4); assert.equal(F.kitName(data), 'Demo 3'); for (const p of upTo(20)) assert.equal(F.get(data, F.padAt(p) + 4, 2), T11.m.inst.ids[F.instOf(data, p)]); assert.match(report.mapped[0], /TD-15/);
});

test('the simulated unit', () => { const s = T15.simulate(); assert.equal(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0][6], 0x66); s.handle([0xc9, 12]); assert.equal(s.state.kit, 12); });
