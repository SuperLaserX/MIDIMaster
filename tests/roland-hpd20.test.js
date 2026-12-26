// Roland HPD-20: its files, the USB memory (in memory), user instruments as WAV both ways, kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-hpd20.js';
import * as F from '../js/devices/defs/roland-hpd20-files.js';
import * as P from '../js/devices/defs/roland-hpd20-params.js';
import * as C from '../js/devices/defs/roland-hpd20-drive.js';
import * as D from '../js/devices/defs/roland-hpd20-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readAudio, wavBytes } from '../js/core/sample/file.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';

const { upTo, M } = F, yes = async () => true, [kit, setup] = def.objects, byKey = (list) => new Map(list.map((p) => [p.key, p]));
function app() { const on = {}, g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit(e) { (on[e] ?? []).forEach((f) => f()); }, on(e, f) { (on[e] ??= []).push(f); return () => {}; } }; return g; }

test('files: a kit and a backup there and back; damaged and foreign ones are refused', () => {
  const d = T.demoKit(2), b = F.writeFile(M, 'kit', F.bytesOf(d)); assert.equal(b.length, 1456);
  assert.deepEqual(F.kitOf(F.readFile(b).data), d); assert.equal(def.files[0].identify(b).name, 'Demo 3'); const bad = b.slice(); bad[100] ^= 1;
  assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 500)), /length/); assert.throws(() => F.readFile(new Uint8Array(592)), /not a kit/); assert.equal(def.files[0].identify(bad), null);
  const back = T.demoFiles()[`Roland/HPD-20/${F.backupFile(0)}`], f = F.readFile(back); assert.equal(back.length, 282812 + 0x7160 + 3 * 0x20004); assert.deepEqual(F.writeFile(M, 'backup', f.data), back);
  assert.match(def.files[0].identify(back).notes, /2 user instruments/); assert.equal(def.files[0].patches(back)[1].name, 'Demo 2'); assert.equal(def.files[0].patches(back).length, 200);
  const x = F.withKit(f.data, 199, d); assert.deepEqual(F.kitIn(x, 199), d); assert.deepEqual(F.kitIn(x, 198), F.kitIn(f.data, 198)); assert.equal(F.writeFile(M, 'backup', { ...x, waves: null }).length, 282812);
});

/** The bytes that change when every shown control is moved. */
function touched(params, base, views, file) {
  const seen = new Set();
  for (const view of views) { const d = Uint8Array.from(base); view(d); for (const p of params) {
    const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) continue; const now = readParam(d, p), to = v.options ? v.options.find(([x]) => x !== now)?.[0] : now === v.min ? v.max : v.min; if (to === undefined) continue;
    const e = Uint8Array.from(d); writeShown(e, p, to, {}); assert.equal(readParam(e, p), to, p.key); e.forEach((x, i) => { if (x !== d[i] && i < file) seen.add(i); });
  } } return seen;
}
test('every byte the unit uses has a control or a name', () => {
  const rows = (list, at = 0) => list.map(([n, o, size]) => [n, at + o + size - 1]);
  const seen = touched(P.KIT, F.makeKit(), upTo(26).flatMap((t) => [(d) => { d[F.KIT_FILE] = t % 17; d[F.KIT_FILE + 1] = t % 3; F.setFxType(d, t % 3, t); }]), F.KIT_FILE);
  assert.deepEqual([...rows(D.KIT), ...upTo(17).flatMap((p) => rows(D.PAD, F.padAt(p)))].filter(([, at]) => !seen.has(at)), []);
  D.EFFECTS.forEach(([name, , knob, list], t) => { const s = touched(P.KIT.filter((p) => p.key !== 'fx.type'), F.makeKit(), [(d) => { d[F.KIT_FILE + 1] = 1; F.setFxType(d, 1, t); }], F.KIT_FILE); list.forEach(([n, min, max], i) => assert.equal(s.has(F.fxAt(1) + 2 * i + 1), min !== max, `${name} ${n}`)); assert.equal(s.has(F.RTM + 3), knob >= 0, name); });
  const set = touched(P.SETUP, F.makeSetup(), upTo(100).map((i) => (d) => { d[F.SETUP_FILE] = i % 15; d[F.SETUP_FILE + 1] = i % 15; d[F.SETUP_FILE + 2] = i; for (const s of upTo(i % 50)) F.put(d, F.chainAt(i % 15) + F.CHAIN_NAME + 2 * s, 3, 2); }), F.SETUP_FILE);
  assert.deepEqual([...rows(D.SETUP.filter(([n]) => n !== 'EncoderDbeamSetting')), ['tempo', 0xb3], ...upTo(100).flatMap((i) => [['loop', 0xc1c + 36 * i], ['volume', 0xc1d + 36 * i]]), ...upTo(13).flatMap((i) => rows(D.TRIG.filter(([n]) => !/Rim|Pedal/.test(n)), 0x140 + 0x30 * i)), ...rows(D.TRIG.filter(([n]) => !/Pedal|Pressure/.test(n)), 0x140 + 0x30 * 14), ['pedal', 0x140 + 0x30 * 15 + 12]].filter(([, at]) => !set.has(at)), []);
  for (const p of [...P.KIT, ...P.SETUP]) if (p.options) assert.ok(p.options.every(([, t]) => String(t).trim()), p.key);
});

test('instruments keep place, number and kind; user instruments; the raw order of some lists', () => {
  const d = F.makeKit(), p = byKey(P.KIT), at = F.padAt(3), hex = (o, n) => Buffer.from(d.slice(at + o, at + o + n)).toString('hex');
  writeParam(d, p.get('pad'), 3); writeParam(d, p.get('pad.a.group'), 1); writeParam(d, p.get('pad.a.group'), 0); assert.equal(F.instOf(d, 3), 0); writeParam(d, p.get('pad.a.inst'), 5); assert.equal(hex(4, 2) + hex(8, 2) + hex(0x32, 1), '0005084d01'); assert.equal(readParam(d, p.get('p3.a.inst')), 5);
  writeParam(d, p.get('pad.b.group'), 24); assert.equal(hex(6, 2) + hex(10, 2) + hex(0x33, 1) + hex(0x36, 2), '0352000002' + '0000'); writeParam(d, p.get('pad.b.inst'), 855); assert.equal(hex(6, 2) + hex(0x36, 2), '03570005'); // as the unit's own program writes them
  assert.deepEqual(p.get('pad.tokit').options.slice(0, 3), [[0, 'OFF'], [9, 'RT MODIFY PITCH+'], [10, 'RT MODIFY PITCH-']]); assert.equal(F.INST.names.length, F.INST.ids.length); assert.equal(F.INST.names.length, 850);
  writeParam(d, p.get('fx'), 2); writeParam(d, p.get('fx.type'), 3); assert.equal(F.get(d, F.fxAt(2) + 2, 2), 110); assert.equal(F.get(d, F.RTM + 4, 2), 110); assert.equal(d[F.FX_TYPE], 0);
  const s = F.makeSetup(), q = byKey(P.SETUP); assert.deepEqual(q.get('autooff').options.map(([v]) => v), [0, 2, 1]); assert.equal(q.get('trig.sensitivity').dynamic(s).max, 9); writeParam(s, q.get('input'), 13); assert.equal(q.get('trig.sensitivity').dynamic(s).max, undefined);
  writeParam(s, q.get('chain'), 4); writeParam(s, q.get('step0'), 7); assert.equal(q.get('step1').dynamic(s).hidden, false); assert.equal(q.get('step2').dynamic(s).hidden, true); setup.nameField[0].set(s, 'Encore'); assert.equal(P.chainName(s), 'Encore'); assert.equal(s[0x460 + 0x80 * 4 + 11], 7);
});

test('user instruments: blocks, both chips, names, removal', () => {
  const one = [Int16Array.from({ length: 1000 }, (_, i) => i - 500)], long = [Int16Array.from({ length: 70000 }, (_, i) => i & 0x7fff), Int16Array.from({ length: 70000 }, (_, i) => -(i & 0x7fff))];
  let w = F.addWave(F.emptyWaves(), 3, { name: 'One', channels: one }); const first = w; w = F.addWave(w, 7, { name: 'Two', channels: long, loop: true }); assert.equal(first.blocks.size, 1, 'the old one stays');
  assert.deepEqual(F.waveOf(w, 7), { n: 7, name: 'Two', stereo: true, loop: true, frames: 70000 }); assert.deepEqual(F.soundOf(w, 7), long); assert.deepEqual(F.soundOf(w, 3), one); assert.equal(F.freeBlocks(w), 512 - 5);
  w = F.changeWave(w, 3, { name: 'A name that is long', loop: true }); assert.equal(F.waveOf(w, 3).name, 'A name that is'); assert.throws(() => F.addWave(w, 3, { name: 'x', channels: one }), /in use/);
  const gone = F.removeWave(w, 3); assert.equal(F.waveOf(gone, 3), null); assert.deepEqual(F.soundOf(gone, 7), long); const again = F.addWave(gone, 0, { name: 'Again', channels: one }); assert.ok(again.blocks.has(0)); assert.equal(F.removeWave(F.removeWave(again, 0), 7).blocks.size, 0);
  let full = F.emptyWaves(); const big = [new Int16Array(16777216 - 4)]; full = F.addWave(full, 0, { name: 'A', channels: big }); full = F.addWave(full, 1, { name: 'B', channels: big }); assert.equal(F.freeBlocks(full), 0); assert.throws(() => F.addWave(full, 2, { name: 'C', channels: one }), /No room/);
});

test('the USB memory: kits, backups, setup, user instruments, put back', async () => {
  const g = app(), dr = await T.demoDrive(); C.follow(g); C.setDrive(g, dr); assert.deepEqual([dr.kits.size, dr.backups.size], [3, 1]); const same = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => x === b[i]));
  assert.equal(P.instName(F.USER + 1), 'User 002 Demo knock'); assert.equal(byKey(P.SETUP).get('step0').dynamic(F.makeSetup()).options[2][1], '002 Demo 2');
  const d = C.openKit(g, { kind: 'backup', n: 0, k: 1 }); F.setKitName(d, 'Mine'); const at = (re) => async () => ({ to: String(C.places(dr).findIndex((x) => re.test(x.text))) }), before = dr.backups.get(0);
  await C.saveKit(g, d, { form: at(/^Backup 001, kit 200/), confirm: yes }); assert.equal(F.kitName(C.readKit(g, { kind: 'backup', n: 0, k: 199 })), 'Mine'); same(dr.backups.get(0).waves.table, before.waves.table); assert.equal(dr.backups.get(0).waves.blocks.size, 3);
  assert.match(await C.putBack(g), /kit 200/); same(dr.backups.get(0).memory, before.memory);
  const s = C.openSetup(g, 0); writeParam(s, byKey(P.SETUP).get('midisetupdrumch'), 3); assert.equal(await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }), 0); assert.equal(readParam(C.openSetup(g, 0), byKey(P.SETUP).get('midisetupdrumch')), 3);
  // WAV files: 16-bit 44.1 kHz goes in and comes out as it is, others are converted
  const s16 = Float32Array.from({ length: 5000 }, (_, i) => ((i * 13) % 65536 - 32768) / 32768), wav = wavBytes({ channels: [s16, s16.map((v) => -v / 2)], rate: 44100, bits: 16 }), high = wavBytes({ channels: [s16], rate: 48000, bits: 24 });
  const r = await C.addWaves(g, 0, [{ name: 'Mine own.wav', bytes: wav }, { name: 'High.wav', bytes: high }, { name: 'bad.wav', bytes: new Uint8Array(9) }], { loop: true }); assert.deepEqual(r.added, [2, 3]); assert.equal(r.bad.length, 1);
  const now = dr.backups.get(0).waves; same(C.wavOf(now, 2), wav); const h = readAudio(C.wavOf(now, 3)); assert.equal(h.rate, 44100); assert.equal(h.frames, Math.round(5000 * 44100 / 48000)); assert.equal(F.waveOf(now, 2).name, 'Mine own'); assert.equal(P.instName(F.USER + 2), 'User 003 Mine own');
  await C.saveWave(g, 0, 2, { name: 'Other', loop: false }); assert.equal(F.waveOf(dr.backups.get(0).waves, 2).name, 'Other'); assert.deepEqual(C.usersOf(dr.backups.get(0), 0), ['002 Demo 2']);
  await C.removeWaves(g, 0, [0, 1, 2, 3]); assert.equal(dr.backups.get(0).waves, null); C.setDrive(g, null);
  await assert.rejects(C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), M), /No folder Roland/);
});

test('kits and the shared model', () => {
  const d = T.demoKit(2), c = kit.toCommon(d); assert.equal(c.notes.length, 17); assert.deepEqual(kit.fromCommon(c).data, d); const v = (x, p, o, size) => F.get(x, F.padAt(p) + o, size, true);
  const { data, report } = kit.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1, coarse: -2, fine: 5 }, { note: 38, name: F.INST.names[70], level: 1 }, { note: 75 }] });
  assert.equal(F.kitName(data), 'Other'); assert.deepEqual([v(data, 0, 0), v(data, 0, 0x12), v(data, 0, 0x20, 2), v(data, 0, 12, 2)], [50, -15, 36, -195]); assert.equal(F.instOf(data, 1), 70); assert.equal(v(data, 2, 0x20, 2), 75); assert.equal(F.instOf(data, 9), F.OFF); assert.ok(report.mapped.length);
});

test('the simulated unit', () => { const s = T.simulate(); assert.equal(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0][6], 0x78); s.handle([0xc9, 12]); assert.equal(s.state.kit, 12);
  for (const k of [0, 127, 128, 199]) { const msgs = C.selectMsgs(M, 9, k); assert.equal(msgs.length, 3); msgs.forEach((m) => s.handle(m)); assert.equal(s.state.kit, k); } assert.deepEqual(C.selectMsgs(M, 9, 130), [[0xb9, 0, 1], [0xb9, 32, 0], [0xc9, 2]]);
});
