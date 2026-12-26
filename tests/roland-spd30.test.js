// Roland SPD-30: its files, the USB memory (in memory) with its DATA folders, its phrases, kits to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-spd30.js';
import * as F from '../js/devices/defs/roland-spd30-files.js';
import * as C from '../js/devices/defs/roland-spd30-drive.js';
import * as D from '../js/devices/defs/roland-spd30-data.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { readParam, writeParam, writeShown } from '../js/core/model/memmap.js';

const { upTo, M, N } = F, yes = async () => true, [kit, phrase, , chain, setup] = def.objects, G = def.groove, byKey = (l) => new Map(l.map((p) => [p.key, p]));
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const api = (g, more) => ({ g, toast() {}, confirm: yes, form: async (_t, [f]) => ({ [f.key]: f.value }), ...more });
const same = (a, b) => assert.ok(a.length === b.length && a.every((x, i) => x === b[i]));

test('files: a kit, a phrase and a backup there and back; damaged and foreign ones are refused', () => {
  const d = T.demoKit(1), b = F.writeFile(M, 'kit', F.bytesOf(d)), [file] = def.files; assert.equal(b.length, 0x30 + 16 + 654 + 16); assert.deepEqual(F.kitOf(F.readFile(b).data), d); assert.equal(file.identify(b).name, 'Demo 2');
  const bad = b.slice(); bad[100] ^= 1; assert.throws(() => F.readFile(bad), /checksum/); assert.throws(() => F.readFile(b.slice(0, 500)), /length/); assert.throws(() => F.readFile(new Uint8Array(592)), /not a kit/); assert.equal(file.identify(bad), null);
  const p = T.demoPhrase(0), pb = F.patternBytes(p); assert.deepEqual(F.patternOf(F.readFile(pb).data), p); assert.deepEqual(file.patches(pb), []); assert.throws(() => F.readFile(pb.slice(0, -5)), /phrase/);
  const x = T.demoMemory(), back = F.writeFile(M, 'backup', x), f = F.readFile(back).data; same(F.writeFile(M, 'backup', f), back); assert.equal(file.patches(back).length, 99); assert.deepEqual(F.kitIn(f, 2), T.demoKit(2)); assert.equal(F.patternIn(f, 7), null); assert.deepEqual(F.patternIn(f, 1), T.demoPhrase(1));
  const y = F.withKit(f, 98, d); assert.deepEqual(F.kitIn(y, 98), d); assert.deepEqual(F.kitIn(y, 97), F.kitIn(f, 97)); const s = F.setupIn(f); s[F.AT.seq + 7] = 5; assert.deepEqual(F.setupIn(F.withSetup(f, s)), s);
});

/** The bytes that change when every shown control is moved. */
function touched(params, base, views, end = base.length) {
  const seen = new Set();
  for (const view of views) { const d = Uint8Array.from(base); view(d); for (const p of params) {
    const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) continue; const now = readParam(d, p), to = v.options ? v.options.find(([x]) => x !== now)?.[0] : now === v.min ? v.max : v.min; if (to === undefined) continue;
    const e = Uint8Array.from(d); writeShown(e, p, to, {}); assert.equal(readParam(e, p), to, p.key); e.forEach((x, i) => { if (x !== d[i] && i < end) seen.add(i); });
  } } return seen;
}
test('every byte the unit uses has a control', () => {
  const rows = (l, at = 0) => l.map(([n, o, size]) => [n, at + o + size - 1]), missing = (l, seen) => l.filter(([, at]) => !seen.has(at));
  const REV = 0x600 + upTo(173).find((i) => F.canReverse(0x600 + i)), seen = touched(T.KIT, F.makeKit(), upTo(12).map((p) => (d) => { d[F.KIT_SIZE] = p; d[F.padAt(p)] = 2; for (const l of [0, 1]) F.setInst(d, p, l, REV); }), F.KIT_SIZE);
  assert.deepEqual(missing([...rows(D.KIT), ...upTo(12).flatMap((p) => [...rows(D.PAD, F.padAt(p)).filter(([n]) => p < 8 || !/layer|point/.test(n)), ...[0, 1].flatMap((l) => [['group', F.layerAt(p, l)], ['inst', F.layerAt(p, l) + 1], ...rows(D.LAYER, F.layerAt(p, l))])])], seen), []);
  const fx = T.KIT.filter((p) => /^fx\.\d/.test(p.key)); D.EFFECTS.forEach(([name, , list], t) => {
    const s = touched(fx, F.makeKit(), [0, 1].map((on) => (d) => { F.setFxType(d, t); list.forEach(([, , , , , , sync], i) => { if (sync !== undefined && sync !== null && sync !== '') F.fxPut(d, typeof sync === 'number' ? sync : i, on); }); }));
    list.forEach(([n, min, max], i) => { if (min < max) assert.ok(s.has(F.fxAt(i) + 1), `${name}: ${n}`); });
  });
  const st = touched(T.SETUP, F.makeSetup(), [() => {}]); for (const [k, list] of Object.entries(D.SETUP)) if (k !== 'tbk') for (const i of upTo(k === 'ipd' ? 8 : 1)) assert.deepEqual(missing(rows(list, F.AT[k] + 4 * i), st).filter(([n]) => n !== 'display'), [], k);
  const tr = touched(T.TRIG, F.makeTrig(), upTo(4).map((i) => (d) => { d[F.PARTS.trig.size] = i; F.setTrigType(d, i, 3 + D.TRIG_TYPES.findIndex((t) => t[9] && t[10])); })); assert.deepEqual(missing([...rows(D.SETUP.tbk), ...upTo(4).flatMap((i) => rows(D.TRIG, F.inputAt(i)))], tr), []);
  for (const l of [T.KIT, T.SETUP, T.PHRASE, T.TRIG, T.CHAIN]) for (const p of l) if (p.options) assert.ok(p.options.every(([, t]) => String(t).trim()), p.key);
});

test('an instrument, the pedal, an effect and a trigger type bring their other values', () => {
  const d = F.makeKit(), p = byKey(T.KIT); d[F.KIT_SIZE] = 2; writeParam(d, p.get('pad.group.0'), 3); assert.equal(F.instOf(d, 2, 0), 0x300); writeParam(d, p.get('pad.inst.0'), 0x304); assert.equal(F.instOf(d, 2, 0), 0x304);
  const at = (q, l) => d[F.layerAt(q, l) + 12]; assert.equal(at(10, 0), 4); writeParam(d, p.get('pad.hhctrl.0'), 4); assert.deepEqual([at(2, 0), at(10, 0)], [4, 1], 'pad 11 is a hi-hat'); d[F.KIT_SIZE] = 3; writeParam(d, p.get('pad.hhctrl.1'), 4); assert.deepEqual([at(3, 1), at(2, 0)], [4, 1]);
  d[F.KIT_SIZE] = 4; writeParam(d, p.get('pad.group.0'), 3); assert.equal(at(4, 0), 1, 'a hi-hat closes with the pedal'); writeParam(d, p.get('pad.group.0'), 0); assert.equal(at(4, 0), 0);
  writeParam(d, p.get('fx.type'), 11); assert.deepEqual(upTo(3).map((i) => F.fxGet(d, i)), D.EFFECTS[11][2].slice(0, 3).map((r) => r[3]));
  const t = F.makeTrig(), q = byKey(T.TRIG); writeParam(t, q.get('input'), 3); writeParam(t, q.get('type'), 3); assert.deepEqual([...t.slice(F.inputAt(3), F.inputAt(3) + 10)], [40, 3, 6, 8, 0, 16, 10, 5, 0, 0]); assert.equal(q.get('rimgain').dynamic(t).hidden, true);
  const c = F.makeChain(), step = (n) => chain.params[n]; writeParam(c, step(0), 5); writeParam(c, step(1), 6); writeParam(c, step(2), 7); assert.equal(step(4).dynamic(c, {}).hidden, true); writeParam(c, step(1), 0); assert.deepEqual([...c.slice(16, 22)], [1, 5, 0, 0, 0, 0]);
});

test('the USB memory: DATA folders, kits, backups, setup, a trigger bank, put back', async () => {
  const g = app(), dr = await T.demoDrive(); C.setDrive(g, dr); assert.deepEqual([dr.kits.size, dr.backups.size, dr.patterns.size], [3, 1, 1]);
  const d = C.openKit(g, { kind: 'backup', n: 0, k: 1 }); F.setName(d, 'Mine'); const list = C.places(dr), to = String(list.findIndex((x) => x.p.kind === 'backup' && x.p.k === 98)), before = dr.backups.get(0); assert.notEqual(to, '-1', JSON.stringify(list[0]));
  await C.saveKit(g, d, { form: async () => ({ to }), confirm: yes }); assert.equal(F.nameOf(C.readKit(g, { kind: 'backup', n: 0, k: 98 })), 'Mine'); same(dr.backups.get(0).phrases[0], before.phrases[0]); assert.ok(await C.putBack(g)); same(dr.backups.get(0).kit, before.kit);
  const s = C.openSetup(g, 0), ch = byKey(setup.params).get('sys.channel'); writeParam(s, ch, 3); assert.equal(await C.saveSetup(g, s, { form: async () => ({ n: '0' }) }), 0); assert.equal(readParam(C.openSetup(g, 0), ch), 3);
  const b = Uint8Array.from(F.partIn(dr.backups.get(0), 'trig', 1)); F.setName(b, 'Rack'); await C.savePart(g, 'trig', b, { form: async () => ({ to: '1' }) }); assert.equal(F.nameOf(F.partIn(dr.backups.get(0), 'trig', 1)), 'Rack');
  // more than one DATA folder: the one the unit has in use opens first
  const files = T.demoFiles(), more = { ...files, 'ROLAND/SPD30/DATA07/KIT/KIT05.BIN': F.writeFile(M, 'kit', F.bytesOf(F.makeKit('Seven'))) }, two = await C.openFolder(memoryDir('Stick', more), M); assert.equal(two.folders.length, 2); assert.equal(two.kits.size, 3);
  await assert.rejects(C.openFolder(memoryDir('Stick', { 'a/b.txt': new Uint8Array(1) }), M), /No files of an SPD-30/);
});

test('phrases: opened, changed and saved into the backup; files both ways; nothing is lost when a memory is opened later', async () => {
  const g = app(), a = api(g), dr = await T.demoDrive(); assert.equal(G.patterns.open(a, 0, 1), null); C.setDrive(g, dr); const before = dr.backups.get(0), m = G.patterns.open(a, 0, 1);
  assert.equal(m.name, 'Demo 2'); assert.equal(m.tempo, 108); assert.equal(m.length, 4 * 1920); assert.equal(G.patterns.slotLabel(0, 1), 'P02 Demo 2'); assert.equal(m.parts[1].kit, 'kit2'); assert.match(G.kits('kit0', a).map.find((x) => x.note === 64).label, /^Pad 5: /);
  G.patterns.keep(a, 0, 1, m); assert.equal(G.batch.pending(a).length, 0, 'no change, nothing waits'); const more = { ...m, events: [...m.events, { part: 'part3', tick: 5, note: 51, vel: 90, gate: 60 }] };
  G.patterns.keep(a, 0, 1, more); assert.deepEqual(G.batch.pending(a).map((x) => [x.label, x.detail]), [['P02 Demo 2', 'notes']]); assert.equal(dr.backups.get(0), before); assert.equal(C.slotOf(g, 1).head[N.USED_AT + 2 * 13 + 11], 1, 'the pad is marked as used');
  C.showPattern(g, 0, 0); const head = Uint8Array.from(g.objectData.pattern); writeParam(head, byKey(phrase.params).get('measures'), 2); await phrase.actions[0].run({ ...a, data: head }); assert.equal(G.batch.pending(a).length, 0);
  const x = dr.backups.get(0); assert.equal(N.ticksOf(F.patternIn(x, 0).file), 2 * 1920); assert.equal(F.patternIn(x, 1).file.length, F.patternIn(before, 1).file.length + 12); same(x.phrases[2], before.phrases[2]); same(x.kit, before.kit);
  let saved; phrase.actions[2].run({ ...a, data: g.objectData.pattern, download: (b, n) => { saved = [b, n]; } }); assert.equal(saved[1], 'PHRASE01.BIN');
  await phrase.actions[1].run({ ...a, form: async () => ({ i: '7' }), pickFiles: async () => [new File([saved[0]], 'x.BIN')] }); assert.equal(G.batch.pending(a)[0].label, 'P08 Demo 1'); G.batch.pending(a)[0].undo(); assert.equal(G.batch.pending(a).length, 0);
  assert.throws(() => C.savePatternFile({ g: app(), data: F.makePattern() }), /no notes/); await assert.rejects(C.fromFile(g, null), /damaged/);
  const late = app(), b = api(late), n = G.patterns.empty(0, 9); G.patterns.keep(b, 0, 9, { ...n, events: [{ part: 'part1', tick: 0, note: 60, vel: 100, gate: 60 }] }); assert.equal(G.batch.pending(b).length, 1); C.setDrive(late, await T.demoDrive()); await G.batch.send(b); assert.equal(F.patternIn(C.memoryOf(late), 9).file.length, 48);
});

test('phrases and the groove model: long rests, the pedal, unknown events, a hit moved to another pad', () => {
  const head = F.makePattern(), raw = [0xb0, 0, 0, 0, 1, 2, 0, 0, 0, 0], p = { ...N.toModel('', head, new Uint8Array(0)), length: 40 * 1920, events: [{ part: 'part1', tick: 0, note: 46, vel: 90, gate: 60 }, { part: 'part1', tick: 0, ctl: 'pedal', value: 90 }, { part: 'part1', tick: 70000, note: 46, vel: 90, gate: 60 }, { part: 'part1', tick: 70001, ctl: 'other', value: 0xb0, raw }] };
  const f = N.toFile(p); assert.equal(N.ticksOf(f), 40 * 1920); const h = N.toHead(head, p, f), q = N.toModel('', h, f); assert.deepEqual(q.events.map((e) => [e.tick, e.note ?? e.ctl]), [[0, 46], [0, 'pedal'], [70000, 46], [70001, 'other']]); same(N.toFile(q), f); assert.equal(q.events[2].own[2], 90, 'the pedal as it is then');
  const moved = N.toModel('', h, N.toFile({ ...q, events: [{ ...q.events[2], note: 60 }] })).events[0]; assert.notEqual(moved.own[2], 90); assert.throws(() => N.toFile({ ...q, events: [{ part: 'part1', tick: 0, note: 12 }] }), /No pad/);
});

test('kits and the shared model', () => {
  const d = T.demoKit(1), c = kit.toCommon(d); assert.ok(c.notes.length > 8); assert.deepEqual(kit.fromCommon(c).data, d); const name = F.INSTS[5][3];
  const { data, report } = kit.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'nothing like it', level: 0.5, pan: -1, coarse: -2, fine: 5 }, { note: 38, name, level: 1 }, { note: 75 }] }), o = F.layerAt(4, 0);
  assert.equal(F.nameOf(data), 'Other'); assert.deepEqual([data[o + 2], data[o + 3], F.get(data, o + 4, 2) - 2400, data[o + 14]], [50, 0, -195, 36]); assert.equal(F.instName(F.instOf(data, 5, 0)), name); assert.ok(report.approximated.length);
});

test('the simulated unit', () => { const s = T.simulate(); assert.equal(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0][6], 0x4b); for (const m of C.selectMsgs(M, 9, 12)) s.handle(m); assert.equal(s.state.kit, 12); assert.equal(C.selectMsgs(M, 9, 12).length, 1, 'no bank select'); });
