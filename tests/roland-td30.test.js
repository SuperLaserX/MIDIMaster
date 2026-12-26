// Roland TD-30: its files, the USB memory (in memory), its patterns, kits and sets to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-td30.js';
import * as F from '../js/devices/defs/roland-td30-files.js';
import * as C from '../js/devices/defs/roland-td30-drive.js';
import * as P from '../js/devices/defs/roland-td30-params.js';
import * as D from '../js/devices/defs/roland-td30-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';

const { upTo, M } = F, yes = async () => true, [kit, perc, trig, chain, pattern] = def.objects, G = def.groove;
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const api = (g, more) => ({ g, toast() {}, confirm: yes, form: async (_t, [f]) => ({ [f.key]: f.value }), ...more });

test('files: a kit, a pattern and a backup there and back; damaged and foreign ones are refused', () => {
  const d = T.demoKit(2), b = F.writeFile(M, 'kit', F.bytesOf(d)), file = def.files[0]; assert.equal(b.length, 48 + 0xf6c + 16);
  assert.deepEqual(F.kitOf(F.ownFile(b).data), d); assert.equal(file.identify(b).name, 'Demo 3'); assert.equal(file.patches(b)[0].object, 'kit');
  const bad = b.slice(); bad[100] ^= 1; assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 500)), /length/); assert.equal(file.identify(new Uint8Array(592)), null);
  const p = T.demoPattern(1), q = F.patternOf(F.readFile(F.writeFile(M, 'pattern', F.patternBytes(p))).data); assert.deepEqual(q, p); assert.deepEqual(file.patches(F.writeFile(M, 'pattern', F.patternBytes(p))), []);
  const memory = T.demoMemory(), back = F.writeFile(M, 'backup', memory); assert.equal(file.patches(back).length, 108); assert.equal(file.patches(back)[1].name, 'Demo 2'); assert.equal(file.identify(back).name, 'TD30Backup');
  const x = F.withKit(memory, 99, d); assert.deepEqual(F.kitIn(x, 99), d); assert.deepEqual(F.kitIn(x, 98), F.kitIn(memory, 98)); assert.deepEqual(F.withSetup(memory, F.setupIn(memory)), memory);
  assert.equal(F.programOf(memory, 5), 5); const s = F.setupIn(memory); s[F.MAP.kits + 7] = 5; const y = F.withSetup(memory, s); assert.equal(F.programOf(y, 5), 5); assert.equal(F.programOf(y, 7), null);
});

test('every byte the unit uses has a control or a name', () => {
  const run = (params, d0, views, types = [null]) => { const seen = new Set(); for (const v of upTo(views)) for (const t of types) { const d = Uint8Array.from(d0); if (t != null) F.setFxType(d, t); if (views > 1) d[d.length - 1] = v; for (const p of params) { if (p.dynamic?.(d, {})?.hidden) continue; const now = readParam(d, p), to = p.options ? (p.dynamic?.(d, {})?.options ?? p.options).find(([x]) => x !== now)?.[0] : now === p.min ? p.max : p.min; if (to === undefined) continue; const e = Uint8Array.from(d); writeShown(e, p, to, {}); assert.equal(readParam(e, p), to, p.key); e.forEach((x, i) => { if (x !== d[i]) seen.add(i); }); } } return seen; };
  const rows = (list, at = 0) => list.map(([n, o, size]) => [n, at + o + size - 1]), missing = (list, seen) => list.filter(([, at]) => !seen.has(at));
  const setupWith = (o) => { const d = F.makeSetup(); for (const [k, v] of Object.entries(o)) writeParam(d, T.SETUP.find((p) => p.key === k), v); return d; };
  const base = T.KIT.filter((p) => !/^p\d/.test(p.key)), seen = run(base.filter((p) => /^(pad|v)\./.test(p.key)), F.makeKit(), F.SIDES); for (const x of run(base.filter((p) => !/^(pad|v)/.test(p.key)), F.makeKit(), 1, upTo(D.EFFECTS.length))) seen.add(x);
  { const d = F.makeKit(); d[14] = 1; for (const p of T.KIT) if (/eq(lo|hi)type$/.test(p.key)) writeParam(d, p, 1); for (const x of run(base.filter((p) => /q$|^tempo$/.test(p.key)), d, 1)) seen.add(x); }
  assert.deepEqual(missing([...rows(D.KIT), ...upTo(F.SIDES).flatMap((s) => rows(D.PAD.filter(([n]) => n !== 'PadPtnMulti' || !(s & 1)), F.sideAt(s)))], seen), []);
  assert.deepEqual(missing(rows(D.SETUP), new Set([...run(T.SETUP, F.makeSetup(), 1), ...run(T.SETUP, setupWith({ footswfunc: 8, padswfunc: 17, prevdynamics: 0, mastereqlotype: 1, mastereqhitype: 1 }), 1)])), []); assert.deepEqual(missing(rows(D.PATTERN.filter(([n, , , min, max]) => !n.startsWith('PtnPart') && min < max)), run(P.PATTERN_PARAMS, F.makePattern(), 1)), []);
  assert.deepEqual(missing(upTo(128).flatMap((n) => rows(D.PERC, F.noteAt(n))), run(P.PERC_PARAMS, F.makePerc(), 1)), []);
  assert.deepEqual(missing([...rows(D.BANK), ...upTo(15).flatMap((i) => rows(D.INPUT.filter(([n]) => !/XTalk/i.test(n)), F.inputAt(i)))], new Set([...run(T.TRIG, F.makeTrig(), 15), ...upTo(3).flatMap((t) => { const d = F.makeTrig(); d[20] = t; return [...run(T.TRIG, d, 1)]; })])), []);
});

test('an instrument sets its kind and page, a pad its values; sizes in inches', () => {
  const d = F.makeKit(), p = new Map(T.KIT.map((x) => [x.key, x])), page = (n) => T.KIT.filter((x) => x.key.startsWith('v.') && !x.dynamic(d).hidden).map((x) => x.key.split('.')[1]).every((x) => x === n);
  assert.ok(page('kick')); writeParam(d, p.get('pad'), 2); assert.ok(page('snare')); writeParam(d, p.get('pad.group'), F.GROUPS.findIndex((g) => g.name === 'CRASH A')); assert.ok(page('cymbal')); assert.equal(F.instOf(d, 2), F.GROUPS.find((g) => g.name === 'CRASH A').list[0]);
  const size = p.get('v.cymbal.size'), was = size.get(d); assert.ok(was > 10); size.set(d, 20); assert.equal(size.get(d), 20); assert.equal(size.format(20), '20"');
  const min = p.get('pad.min'); for (const v of upTo(16)) { min.set(d, v); assert.equal(min.get(d), v); } assert.equal(d[F.sideAt(2) + 34], 48); min.set(d, 0); assert.equal(d[F.sideAt(2) + 34], 128);
  writeParam(d, p.get('pad.dryoff'), 1); assert.equal(d[F.sideAt(2) + 45], 127); writeParam(d, p.get('pad.dryoff'), 0); writeParam(d, p.get('pad.fx'), 33); assert.equal(d[F.sideAt(2) + 45], 33);
  const t = F.makeTrig(), h = T.TRIG.find((x) => x.key === 'hihatctrltype'); writeParam(t, h, 2); assert.deepEqual([t[F.inputAt(6)], t[F.inputAt(6) + 1]], [18, 18]);
  assert.equal(F.INSTS.length, 1103); assert.ok(D.LISTS.every((l) => l.split('|').every((x) => x.trim()))); assert.equal(D.EFFECTS.length, 31);
});

test('the USB memory: kits, parts of a backup, setup, put back', async () => {
  const g = app(), dr = await T.demoDrive(); C.setDrive(g, dr); assert.deepEqual([dr.kits.size, dr.backups.size, dr.patterns.size], [3, 1, 1]);
  const d = C.openKit(g, { kind: 'kit', n: 1 }); F.setName(d, 'Mine'); const at = (re) => { const i = C.places(dr).findIndex((x) => re.test(x.text)); assert.ok(i >= 0); return async () => ({ to: String(i) }); };
  assert.equal((await C.saveKit(g, d, { form: at(/^Kit file 0004: new$/), confirm: yes })).n, 3); assert.ok(dr.kits.has(3));
  const before = dr.backups.get(0).slice(); await C.saveKit(g, d, { form: at(/^Backup 001, kit 010/), confirm: yes }); assert.equal(F.nameOf(C.readKit(g, { kind: 'backup', n: 0, k: 9 })), 'Mine'); await C.putBack(g); assert.deepEqual(dr.backups.get(0), before);
  for (const [key, make] of [['perc', F.makePerc], ['trig', F.makeTrig], ['chain', F.makeChain]]) { C.openPart(g, key, 0, 1); await C.savePart(g, key, make('Own'), { form: async (_t, [f]) => ({ to: f.value }) }); assert.equal(F.nameOf(F.partIn(dr.backups.get(0), key, 1)), 'Own'); assert.notEqual(F.nameOf(F.partIn(dr.backups.get(0), key, 0)), 'Own'); }
  const s = C.openSetup(g, 0), p = T.SETUP.find((x) => x.key === 'part5.ch'); writeParam(s, p, 3); await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }); assert.equal(readParam(C.openSetup(g, 0), p), 3); assert.equal(F.partIn(dr.backups.get(0), 'chain', 1)[0], 79);
  assert.match(chain.params[0].dynamic(null, g).options[1][1], /^002 Demo 2$/); assert.match(T.SETUP.find((x) => x.key === 'ptnnum').dynamic(null, g).options[101][1], /^U102 Demo 2$/); assert.equal(chain.params[0].dynamic(null, {}).options[1][1], '002');
  C.setDrive(g, null); const made = await C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), M, yes); C.setDrive(g, made); await assert.rejects(C.savePart(g, 'perc', F.makePerc()), /USB SAVE/);
});

test('patterns: opened, changed and saved into the backup; files both ways; nothing is lost when a memory is opened later', async () => {
  const g = app(), a = api(g), dr = await T.demoDrive(); assert.equal(G.patterns.open(a, 0, 1), null);
  C.setDrive(g, dr); const before = dr.backups.get(0).slice(), m = G.patterns.open(a, 0, 1); assert.equal(m.name, 'Demo 2'); assert.equal(m.tempo, 108); assert.equal(m.events.filter((e) => e.part === 'bass').length, 4); assert.equal(G.patterns.slotLabel(0, 1), 'U102 Demo 2');
  G.patterns.keep(a, 0, 1, m); assert.equal(G.batch.pending(a).length, 0, 'no change, nothing waits');
  G.patterns.keep(a, 0, 1, { ...m, events: [...m.events, { part: 'perc', tick: 10, note: 60, vel: 90, gate: 24 }] }); assert.deepEqual(G.batch.pending(a).map((x) => [x.label, x.detail]), [['U102 Demo 2', 'notes']]); assert.deepEqual(dr.backups.get(0), before);
  C.showPattern(g, 0, 0); const head = Uint8Array.from(g.objectData.pattern); writeParam(head, pattern.params.find((p) => p.key === 'ptntempo'), 150); await pattern.actions[0].run({ ...a, data: head });
  assert.equal(G.batch.pending(a).length, 0); const x = dr.backups.get(0); assert.equal(F.get(F.patternIn(x, 0).head, 14, 2), 150); assert.deepEqual(F.patternIn(x, 0).file, F.patternIn(before, 0).file); assert.ok(F.patternIn(x, 1).file.length > F.patternIn(before, 1).file.length); assert.deepEqual(F.patternIn(x, 2), F.patternIn(before, 2)); assert.deepEqual(x.slice(0, F.PARTS.pattern.at), before.slice(0, F.PARTS.pattern.at));
  let saved; pattern.actions[2].run({ ...a, data: g.objectData.pattern, download: (b, n) => { saved = [b, n]; } }); assert.equal(saved[1], 'TD30_Pattern0001.TD0');
  await pattern.actions[1].run({ ...a, form: async () => ({ i: '7' }), pickFiles: async () => [new File([saved[0]], 'x.TD0')] }); assert.equal(G.patterns.open(a, 0, 7).tempo, 150); assert.equal(G.batch.pending(a)[0].label, 'U108 Demo 1'); G.batch.pending(a)[0].undo(); assert.equal(G.batch.pending(a).length, 0);
  assert.throws(() => C.savePatternFile({ g: app(), data: F.makePattern() }), /no notes/); await assert.rejects(C.fromFile(g, null), /damaged/);
  const late = app(), b = api(late), n = G.patterns.empty(0, 3); G.patterns.keep(b, 0, 3, { ...n, events: [{ part: 'drum', tick: 0, note: 36, vel: 100, gate: 24 }] }); assert.equal(G.batch.pending(b).length, 1); C.setDrive(late, await T.demoDrive()); assert.equal(G.batch.pending(b).length, 1); await G.batch.send(b); assert.equal(F.patternIn(C.memoryOf(late), 3).file.length, 24);
  assert.deepEqual(G.audition({ key: 'drum', channel: 9 }, 36, 100, g), [[0x99, 36, 100], [0x89, 36, 0]]); assert.equal(G.kits('kit', a).map.length, 35); assert.ok(G.kits('set0', a).map.length > 10);
});

test('kits and percussion sets and the shared model', () => {
  const d = T.demoKit(1), c = kit.toCommon(d); assert.equal(c.notes.length, 30); assert.deepEqual(kit.fromCommon(c).data, d); const s = F.makePerc('Set'), q = perc.toCommon(s); assert.ok(q.notes.length > 20); assert.deepEqual(perc.fromCommon(q).data, s);
  const foreign = { kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1 }, { note: 38, name: F.INSTS[70], level: 1, sends: { reverb: 1 } }, { note: 75 }] }, { data, report } = kit.fromCommon(foreign), v = (x, o) => F.get(data, F.sideAt(x) + o, 1, true);
  assert.equal(F.nameOf(data), 'Other'); assert.deepEqual([v(0, 32), v(0, 33), v(0, 48), v(2, 42), v(22, 48)], [64, -15, 36, 127, 75]); assert.equal(F.INSTS[F.instOf(data, 2)], F.INSTS[70]); assert.ok(F.isOff(F.instOf(data, 12))); assert.ok(report.mapped.length);
  const e = perc.fromCommon(foreign).data; assert.equal(F.isOff(F.get(e, F.noteAt(40), 2)), true); assert.equal(e[F.noteAt(38) + 8], 127); assert.equal(upTo(128).filter((n) => !F.isOff(F.get(e, F.noteAt(n), 2))).length, 3);
});

test('the simulated unit and the program changes', async () => {
  const s = T.simulate(); assert.equal(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0][6], 0x61); s.handle([0xc9, 12]); assert.equal(s.state.kit, 12);
  const x = T.demoMemory(); assert.deepEqual(C.selectMsgs(M, 9, 12, x), [[0xc9, 12]]); assert.equal(C.selectMsgs(M, 9, 12, null), null);
});
