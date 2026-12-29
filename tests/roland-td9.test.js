// Roland TD-9: its files, the USB memory (in memory), its recordings, kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-td9.js';
import * as F from '../js/devices/defs/roland-td9-files.js';
import * as C from '../js/devices/defs/roland-td9-drive.js';
import * as D from '../js/devices/defs/roland-td9-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';
import { patternToSmf, smfToPattern } from '../js/devices/generic/groove/model.js';

const { upTo, M, N } = F, yes = async () => true, [kit, setup] = def.objects, G = def.groove, byKey = (l) => new Map(l.map((p) => [p.key, p]));
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const api = (g, more) => ({ g, toast() {}, confirm: yes, form: async (_t, [f]) => ({ [f.key]: f.value }), ...more });
const same = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => x === b[i]));

test('files: a backup and a recording there and back; damaged ones and those of version 1.x are refused', () => {
  const [file] = def.files, x = T.demoMemory(), b = F.writeFile(M, 'backup', x); assert.equal(b.length, 113188); same(F.readFile(b).data, x); assert.equal(file.identify(b).name, 'DEMO'); assert.equal(file.patches(b).length, 99); assert.equal(file.patches(b)[1].name, 'Demo 2');
  const r = T.demoRec(1), rb = F.writeFile(M, 'pattern', r); assert.equal(rb.length, 256142); assert.deepEqual(F.readFile(rb).data, r); assert.deepEqual(file.patches(rb), []); assert.equal(file.identify(rb).name, 'DEMO 2');
  const bad = b.slice(); bad[90] ^= 1; assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 60000)), /version 1\.x/); assert.throws(() => F.readFile(new Uint8Array(113188)), /not a backup/); assert.equal(file.identify(bad), null);
  const d = T.demoKit(1), y = F.withKit(x, 98, d); assert.deepEqual(F.kitIn(y, 98), d); assert.deepEqual(F.kitIn(y, 97), F.kitIn(x, 97)); assert.deepEqual(F.setupIn(y), F.setupIn(x));
});

/** The bytes that change when every shown control is moved. */
function touched(params, base, views, end) {
  const seen = new Set();
  for (const view of views) { const d = Uint8Array.from(base); view(d); for (const p of params) {
    const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) continue; const now = readParam(d, p), to = v.options ? v.options.find(([x]) => x !== now)?.[0] : now === v.min ? v.max : v.min; if (to === undefined) continue;
    const e = Uint8Array.from(d); writeShown(e, p, to, {}); assert.equal(readParam(e, p), to, p.key); e.forEach((x, i) => { if (x !== d[i] && i < end) seen.add(i); });
  } } return seen;
}
test('every byte the unit uses has a control', () => {
  const rows = (l, at = 0) => l.map(([n, o, size]) => [n, at + o + size - 1]), missing = (l, seen) => l.filter(([, at]) => !seen.has(at));
  const k = touched(T.KIT, F.makeKit(), upTo(20).flatMap((p) => [0, 6, 11].map((g) => (d) => { F.setInst(d, p, F.firstOf(g)); d[F.KIT_SIZE] = p; })), F.KIT_SIZE); assert.deepEqual(missing([...rows(D.KIT), ...upTo(20).flatMap((p) => rows(D.PAD, F.padAt(p)))], k), []);
  const views = upTo(100).map((i) => (d) => { d[F.SETUP_SIZE] = i % 10; d[F.SETUP_SIZE + 1] = i; if (i < 10) F.setTrigType(d, i, 7); }), few = T.SETUP.filter((p) => !/^n\d/.test(p.key));
  const s = new Set([...touched(few, F.makeSetup(), views, F.SETUP_SIZE), ...touched(T.SETUP.filter((p) => /^n\d/.test(p.key)), F.makeSetup(), [() => {}], F.SETUP_SIZE)]);
  assert.deepEqual(missing([...rows(D.SETUP, 12), ...upTo(100).flatMap((i) => rows([['Type', 0, 1], ['Vol', 1, 1]], F.AT.song + 36 * i)), ...upTo(10).flatMap((i) => rows(D.TRIG, F.AT.trig + 44 * i)), ...upTo(128).flatMap((n) => rows([['inst', 0, 2], ...D.PERC], F.AT.perc + 44 * n))], s), []);
  for (const l of [T.KIT, T.SETUP, T.REC]) for (const p of l) if (p.options) assert.ok(p.options.every(([, t]) => String(t).trim()), p.key);
});

test('an instrument and a pad type bring their other values', () => {
  const d = F.makeKit(), p = byKey(T.KIT), at = (q, o) => d[F.padAt(q) + o]; writeParam(d, p.get('pad'), 11); writeParam(d, p.get('pad.sustain'), 40); writeParam(d, p.get('pad.inst'), F.firstOf(7) + 3); assert.deepEqual([at(11, 8), at(11, 9)], [Number(D.SIZES.split(' ')[F.firstOf(7) + 3]), 40], 'the same group keeps the sustain');
  writeParam(d, p.get('pad.group'), 6); assert.equal(at(11, 9), 100); writeParam(d, p.get('pad.mount'), 3); writeParam(d, p.get('pad.inst'), F.firstOf(6) + 1); assert.equal(at(11, 12), 0);
  assert.equal(p.get('pad.muffling').dynamic(d).hidden, true); writeParam(d, p.get('pad.group'), 2); assert.deepEqual(p.get('pad.muffling').dynamic(d).options.map(([, t]) => t), ['OFF', 'TAPE1', 'TAPE2', 'DOUGHNUTS1', 'DOUGHNUTS2']);
  const s = F.makeSetup(), q = byKey(T.SETUP), o = F.AT.trig + 44; writeParam(s, q.get('input'), 1); writeParam(s, q.get('trig.xtalkcancel'), 35); writeParam(s, q.get('trig.type'), D.TRIG_TYPES.findIndex(([n]) => n === 'PDX8')); assert.deepEqual([...s.slice(o, o + 11)], [13, 7, 2, 0, 20, 6, 4, 35, 1, 15, 14]);
  assert.equal(new Set(D.IDS.split(' ')).size, F.NAMES.length); assert.ok(F.NAMES.every((x) => x));
});

test('the USB memory: kits and the setup in a backup, put back, a file of another version', async () => {
  const g = app(), dr = await T.demoDrive(); C.setDrive(g, dr); assert.deepEqual([dr.kits.size, dr.backups.size, dr.patterns.size, dr.show], [0, 1, 3, '0']);
  const d = C.openKit(g, { kind: 'backup', n: 0, k: 1 }); F.setKitName(d, 'Mine'); const list = C.places(dr); assert.equal(list.length, 99); const before = dr.backups.get(0);
  await C.saveKit(g, d, { form: async () => ({ to: '98' }), confirm: yes }); assert.equal(F.kitName(C.readKit(g, { kind: 'backup', n: 0, k: 98 })), 'Mine'); assert.ok(await C.putBack(g)); same(dr.backups.get(0), before);
  const s = C.openSetup(g, 0), ch = byKey(T.SETUP).get('drumch'); writeParam(s, ch, 3); F.setName(s, 'STAGE'); assert.equal(await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }), 0); assert.equal(readParam(C.openSetup(g, 0), ch), 3); assert.equal(F.backName(dr.backups.get(0)), 'STAGE');
  assert.match(byKey(T.SETUP).get('kitno').dynamic().options[1][1], /02 Demo 2/);
  const files = T.demoFiles(); files['Roland/TD9/BACKUP2.TD9'] = files['Roland/TD9/BACKUP1.TD9'].slice(0, 70000); files['Roland/TD9/BACKUP3.TD9'] = files['Roland/TD9/BACKUP1.TD9'].map((x, i) => (i === 5000 ? x ^ 1 : x));
  const two = await C.openFolder(memoryDir('Stick', files), M); assert.deepEqual([two.backups.get(1), two.backups.get(2)], [null, null]); C.setDrive(g, two); assert.throws(() => C.openSetup(g, 1), /not a file of version 2/); assert.throws(() => C.openSetup(g, 2), /damaged/);
  await assert.rejects(C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), M), /No folder Roland\/TD9/);
  const none = app(); C.setDrive(none, await C.openFolder(memoryDir('Stick', { 'Roland/TD9/x.txt': new Uint8Array(1) }), M)); await assert.rejects(C.saveKit(none, d, { confirm: yes }), /Save a backup/); assert.equal(C.driveOf(none).show, 'pattern');
});

test('a recording and the groove model: hits, percussion, pedal, choke, measures', () => {
  const r = T.demoRec(0), p = N.toModel('', r.head, r.file); assert.deepEqual(N.toRec(r.head, p), r); assert.equal(p.length, 4 * 1920); assert.equal(p.events.filter((e) => e.part === 'perc').length, 12);
  // as the unit records: a start inside a measure of a song, a cymbal choked, the foot, a song that starts and stops, an odd end
  const ev = (t, ...b) => [t >> 24 & 255, t >> 16 & 255, t >> 8 & 255, t & 255, ...b, ...new Array(4 - b.length).fill(0)], head = N.makeRec('REC'); head[8 + 13] = 0; head[8 + 14] = 7680 + 480 >> 8; head[8 + 15] = 480 & 255; head[8 + 16] = 1;
  const file = Uint8Array.from([...ev(0, 16, 1), ...ev(3, 32, 1), ...ev(10, 0, 0, 10, 90), ...ev(400, 2, 0, 64), ...ev(500, 3, 0, 10, 127), ...ev(700, 4, 0, 80), ...ev(1440, 16, 0, 0, 0), ...ev(1500, 1, 60, 90), ...ev(1600, 0, 0, 22, 9), ...ev(3000, 32, 2), ...ev(3100, 16, 2)]);
  const m = N.toModel('', head, file); assert.equal(m.events[1].tick, 490); assert.equal(m.length, 3840); assert.deepEqual(N.toRec(head, m), { head, file });
  const early = N.toRec(head, { ...m, events: [{ part: 'pads', tick: 0, note: 36, vel: 100, gate: 60 }, ...m.events] }); assert.equal(early.head[8 + 14], 0); assert.equal(N.toModel('', early.head, early.file).events.find((e) => e.note === 49).tick, 490);
  assert.equal(N.toModel('', N.makeRec(), new Uint8Array(0)).length, 1920); assert.throws(() => N.toFile({ ...p, length: 1e6, events: upTo(N.ROOM).map((i) => ({ part: 'pads', tick: i, note: 36, vel: 1 })) }, head), /room for/);
  const cut = N.fit(Uint8Array.from(r.head).fill(3, 18, 19), r.file), c = N.toModel('', cut.head, cut.file); assert.deepEqual(c.timeSig, [3, 4]); assert.equal(c.length % 1440, 0); assert.equal(c.events.length, p.events.length);
});

test('recordings: a MIDI file in and out, changes that wait, saved into their files', async () => {
  const g = app(), dr = await T.demoDrive(), a = api(g); C.setDrive(g, dr); const p = G.patterns.open(a, 0, 1), { bytes } = patternToSmf(p, { cc: () => 4 }), back = smfToPattern(bytes, { ...G.patterns.empty(), length: p.length }, { limits: { ...G.patterns.limits, length: p.length } });
  assert.deepEqual(back.pattern.events.map((e) => [e.part, e.tick, e.note]).sort(), p.events.map((e) => [e.part, e.tick, e.note]).sort()); assert.equal(back.pattern.tempo, p.tempo);
  G.patterns.keep(a, 0, 1, p); assert.equal(C.pendingRecs(g).length, 0, 'no change'); G.patterns.keep(a, 0, 1, { ...p, tempo: 99 }); G.patterns.keep(a, 0, 7, back.pattern); assert.equal(C.pendingRecs(g).length, 2);
  const s = Uint8Array.from(g.objectData.rec); assert.equal(C.placeOf(g), 1); F.setName(s, 'GROOVE'); C.keepSettings(g, s); assert.ok(await T.saveRecs(a)); assert.equal(C.pendingRecs(g).length, 0); assert.equal(dr.patterns.size, 4);
  const f = F.readFile(await dr.read('SEQD002.TD9')); assert.equal(f.name, 'GROOVE'); assert.equal(N.toModel('', f.data.head, f.data.file).tempo, 99); assert.equal(G.patterns.open(a, 0, 7).events.length, p.events.length);
  G.patterns.keep(a, 0, 1, { ...p, events: [] }); await assert.rejects(T.saveRecs(a), /is empty/); C.pendingRecs(g)[0].undo(); await T.openRecFile(api(g, { pickFiles: async () => [new File([F.writeFile(M, 'pattern', T.demoRec(2))], 'x.td9')] })); assert.equal(C.placeOf(g), 3); assert.equal(g.grooveState.pattern.index, 3);
  const loose = app(); G.patterns.keep(api(loose), 0, 0, p); C.setDrive(loose, await T.demoDrive()); assert.equal(C.pendingRecs(loose).length, 1, 'drawn before the USB memory was opened');
});

test('kits and the shared model', () => {
  const d = T.demoKit(2), c = kit.toCommon(d); assert.equal(c.notes.length, 20); assert.deepEqual(kit.fromCommon(c).data, d);
  const { data, report } = kit.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1 }, { note: 38, name: F.NAMES[80], level: 1 }, { note: 75 }] }), v = (p, o, size) => F.get(data, F.padAt(p) + o, size, true);
  assert.deepEqual([v(0, 0), v(0, 11), v(0, 14, 2)], [50, -15, 36]); assert.equal(F.instOf(data, 1), 80); assert.equal(v(18, 14, 2), 75); assert.equal(F.instOf(data, 9), F.OFF); assert.ok(report.mapped.length); assert.equal(setup.mainlib, false);
});
test('the simulated unit', () => { const s = T.simulate(); assert.equal(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0][6], 0x2d); s.handle([0xc9, 12]); assert.equal(s.state.kit, 12); });
test('notes: the pads on the set channel, the percussion set always on channel 11 (Owner\'s Manual)', () => {
  const [pads, perc] = G.parts, ctx = { g: { channel: 3 } };
  assert.deepEqual([pads.key, perc.key], ['pads', 'perc']); assert.deepEqual([G.audition(pads, 36, 90, ctx)[0], G.audition(perc, 60, 90, ctx)[0]], [[0x93, 36, 90], [0x9a, 60, 90]]); assert.equal(G.preview.channel(perc), 10);
  assert.equal(T.KIT.find((p) => p.key === 'xstickswitch').group, 'Kit');
});
