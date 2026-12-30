// AlphaTheta Chordcat: the project and the chordset as the pages show them, files, the reports that may go out, the USB session with a
// pretend unit on a pretend WebHID, the Pattern page's notes. The unit's own program: alphatheta-chordcat-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import { patternToSmf } from '../js/devices/generic/groove/model.js';
import * as X from '../js/devices/defs/alphatheta-chordcat-protocol.js';
import * as F from '../js/devices/defs/alphatheta-chordcat-format.js';
import * as P from '../js/devices/defs/alphatheta-chordcat-params.js';
import { ChordcatLink, linkOf } from '../js/devices/defs/alphatheta-chordcat-link.js';
import { fakeHid, demoUnit } from '../js/devices/defs/alphatheta-chordcat-sim.js';
import def, { importMidi, chordsInto, chordsFrom } from '../js/devices/defs/alphatheta-chordcat.js';

const { same } = F, par = (k) => P.PROJECT_PARAMS.find((p) => p.key === k), now = (d, p) => ({ ...p, ...(p.dynamic?.(d, { data: {} }) ?? {}) });
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
/** A project with every part filled, by the pages' own controls. */
let made = null;
function filled(name = 'FILLED') {
  if (made) return F.setProjectName(Uint8Array.from(made), name);
  const d = F.newProject(); F.setProjectName(d, name);
  for (let k = 0; k < 25; k++) { d[F.SHOWN] = rnd(8); d[F.SHOWN + 1] = rnd(16); d[F.SHOWN + 2] = rnd(8); for (const p of P.PROJECT_PARAMS) { if (p.group === 'Shown' || p.group === 'Chords') continue; const q = now(d, p); if (q.hidden || rnd(3)) continue; const v = q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1); writeShown(d, p, v, { data: {} }); } }
  made = d; return Uint8Array.from(d);
}
const start = async (unit = demoUnit()) => { const hid = fakeHid({ allowed: true, unit }), g = new Emitter(); g.hidForTest = { hid, clicked: () => true, timeout: 60, pause: 1 }; const L = linkOf(g); await L.connect(); return { hid, g, L, unit }; };

test('every value shows a text, can be typed, and written back changes no byte', () => {
  for (const d of [F.newProject(), filled(), F.newChordset()]) {
    for (const p of d.length === F.CHORDSET_BYTES ? P.CHORDSET_PARAMS : P.PROJECT_PARAMS) {
      const q = now(d, p), v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, { data: {} }); assert.ok(same(d, y), p.key); if (q.hidden) continue;
      const t = formatParam(q, v); assert.ok(t !== '' && !/undefined|NaN/.test(t), `${p.key}: ${t}`); if (q.options) assert.ok(q.options.some((o) => o[0] === v), `${p.key} ${v}`); else assert.equal(formatParam(q, parseParam(q, t)), t, `${p.key}: ${t}`);
    }
  }
  assert.equal(new Set(P.PROJECT_PARAMS.map((p) => p.key)).size, P.PROJECT_PARAMS.length); assert.ok(P.PROJECT_PARAMS.every((p) => p.section));
});

test('steps keep the unit\'s order: sorted, each pitch once, off without notes', () => {
  const d = F.newProject(), at = F.patternAt(0, 0) + F.stepAt(3), put = (k, v) => par(k).set(d, v); assert.equal(par('s3n0').get(d), -1);
  put('s3n0', 67); assert.equal(par('s3on').get(d), 1); put('s3n1', 60); put('s3n2', 64); assert.deepEqual([0, 1, 2, 3].map((n) => par(`s3n${n}`).get(d)), [60, 64, 67, -1]);
  put('s3v2', 90); put('s3n0', 72); assert.deepEqual(F.readStep(d, at).notes.map((n) => [n.note, n.velocity]), [[64, 100], [67, 90], [72, 100]]); put('s3n0', 67); assert.equal(F.readStep(d, at).notes.length, 2, 'the same pitch twice is one note');
  for (let n = 0; n < 2; n++) put('s3n0', -1); assert.ok(F.isEmpty(d, 0, 0), 'as before'); put('s3a1', 7); assert.deepEqual(F.readStep(d, at).auto, [null, 7, null, null]);
  d[F.SHOWN + 2] = 2; put('s0n0', 50); assert.equal(F.readStep(d, F.patternAt(0, 0) + F.stepAt(32)).notes[0].note, 50); put('t0cat', F.KIT); assert.deepEqual([d[F.trackAt(0) + 6], d[F.trackAt(0) + 7]], [0, 1]);
  put('t2out', 20); assert.equal(P.midiOut(d, 2), 20); assert.equal(par('t2pan').get(d), 64); put('chainlen', 3); assert.deepEqual([...d.subarray(F.trackAt(0) + 8, F.trackAt(0) + 12)], [0, 0, 0, 255]); assert.equal(par('t0level').get(d), 100); put('chainlen', 0); assert.equal(d[F.trackAt(0) + 8], 255);
});

test('files: a project and chordsets there and back; damaged ones are refused', () => {
  const d = filled(), b = F.projectBlocks(d), back = F.blocksProject(b); assert.ok(same(back.subarray(0, F.RAM_BYTES), d.subarray(0, F.RAM_BYTES))); assert.equal(F.patternsOf(b[0]), b.length - 1);
  assert.equal(F.projectBlocks(F.newProject()).length, 1); const file = F.joinBlocks(b); assert.ok(same(F.readProjectFile(file), back)); assert.equal(F.readChordsetFile(file), null);
  assert.throws(() => F.readProjectFile(file.slice(0, -X.BLOCK)), /cut short/); const wrong = Uint8Array.from(file); wrong[0xffc] ^= 1; assert.throws(() => F.readProjectFile(wrong), /do not match/); assert.equal(F.readProjectFile(file.slice(1)), null);
  const c = F.newChordset(); F.setChordsetName(c, 'Fifteen letters'); const two = F.joinBlocks([F.chordsetBlock(c), F.chordsetBlock(F.newChordset())]); assert.equal(F.readChordsetFile(two).length, 2); assert.equal(F.chordsetName(F.readChordsetFile(two)[0]), 'Fifteen letters'); assert.equal(F.readProjectFile(two), null);
  assert.equal(def.readFile('x.chordcat', file)[0].object, 'project'); assert.equal(def.readFile('x.chordset', two).length, 2); assert.equal(def.readFile('x.bin', new Uint8Array(100)), null); assert.equal(def.files[0].identify(file, 'a.chordcat').name, 'a'); assert.equal(def.files[1].identify(file, 'a'), null);
  const p = chordsInto(c, d); assert.ok(same(chordsFrom(p, F.newChordset()).subarray(8, 0x70), c.subarray(8, 0x70)));
});

test('only the listed requests can go out', async () => {
  const { L } = await start(), ok = (r) => L.port.allowed(r);
  for (const c of [0x01, 0x51, 0x32, 0x80, 0x81, 0x90, 0x06, 0x34, 0x56]) for (const r of [X.startReport(c, X.four()), ...X.dataReports(c, X.four()), X.word(0xa8, c), X.word(0xae, c)]) assert.equal(ok(r), null, `${r}`);
  for (const [c, d] of [[2, Uint8Array.of(0, 6, 65)], [2, Uint8Array.of(0, 64, 65)], [2, Uint8Array.of(2, 8)], [3, X.four(64)], [3, X.four(0, 3)], [5, X.four(2)], [0x33, Uint8Array.of(1, 0xa0)], [0x52, Uint8Array.of(0, 100, 65)], [0x55, X.four(2)]]) assert.equal(ok(X.dataReports(c, d)[0]), null, `${c} ${d}`);
  assert.equal(ok(X.startReport(5, new Uint8Array(4095))), null); assert.equal(ok(X.startReport(0x33, new Uint8Array(4))), null); assert.equal(ok(Uint8Array.of(0x90, 0)), null); assert.equal(ok(X.dataReports(5, new Uint8Array(8192))[7]), null);
  assert.ok(F.projectBlocks(filled()).every((b) => X.dataReports(5, b).every(ok))); assert.ok(X.dataReports(0x33, F.newPattern()).every(ok));
});

test('the session: lists, read, add, rename, patterns, all read back', async () => {
  const { L, unit } = await start(), d = filled('MINE');
  assert.deepEqual((await L.lists()).list.filter((p) => p.slot > 5).map((p) => [p.slot, p.name]), [[7, 'DEMO'], [6, 'PLACE 7'], [8, 'DEMO 2']]); assert.equal((await L.lists()).current, 7);
  const slot = await L.work(() => L.addProject(F.projectBlocks(d))); assert.equal(slot, 9); assert.ok(same(F.blocksProject(await L.project(9)).subarray(0, 0x85), d.subarray(0, 0x85)));
  await assert.rejects(L.renameProject(7, 'X'), /open on the Chordcat/); await assert.rejects(L.renameProject(3, 'X'), /cannot be renamed/); await assert.rejects(L.renameProject(40, 'X'), /cannot be renamed/); await L.renameProject(9, 'TWELVE CHARS'); assert.equal((await L.lists()).list.at(-1).name, 'TWELVE CHARS');
  assert.equal(await L.project(50), null); const c = F.newChordset(); F.setChordsetName(c, 'Ours'); assert.equal(await L.addChordset(F.chordsetBlock(c)), 1); await L.renameChordset(1, 'Ours too'); assert.equal(F.chordsetName(F.blockChordset(await L.chordset(1))), 'Ours too');
  unit.pick = [2, 5]; const old = await L.pattern(); assert.deepEqual([old.track, old.pattern], [2, 5]); assert.ok(same(old.data, F.newPattern())); const p = F.patternOf(d, 0, 0); await L.sendPattern(p, old); assert.ok(same((await L.pattern()).data, F.cleanPattern(p)));
  unit.pick = [2, 6]; await assert.rejects(L.sendPattern(p, old), /Another pattern/); assert.ok(F.isEmpty(unit.project, 2, 6));
});

test('a refused or broken import leaves nothing, a lost or silent unit says so', async () => {
  const { L, unit, hid } = await start(), b = F.projectBlocks(filled()), n = unit.projects.size, real = unit.answer.bind(unit); let k = 0;
  unit.answer = (c, d) => (c === X.CMD.writeProject && d.length > 4 && ++k === 3 ? Uint8Array.of(0) : real(c, d)); await assert.rejects(L.addProject(b), /refused/); assert.equal(unit.projects.size, n); assert.equal(unit.half, null, 'taken back'); unit.answer = real;
  await assert.rejects(L.addProject(b.slice(0, -1)), /damaged/); const stop = () => { throw new Error('Stopped.'); }; await assert.rejects(L.addProject(b, (i) => i > 1 && stop()), /Stopped/); assert.equal(unit.half, null); assert.equal(unit.projects.size, n);
  hid.device.deaf = true; await assert.rejects(L.work(() => L.lists()), { code: 'timeout' }); hid.device.deaf = false; assert.ok((await L.work(() => L.lists())).list.length);
  hid.pull(); assert.equal(L.state, 'lost'); await assert.rejects(L.work(() => 1), { code: 'lost' }); assert.equal(new ChordcatLink(null, { hid: null }).state, 'unsupported');
});

test('the Pattern page: notes there and back, MIDI files, automation and settings stay', () => {
  const d = filled(), g = P.toGroove(d, 4), r = P.fromGroove(d, 4, g); assert.equal(r.crowded, 0); assert.ok(same(r.data, d), 'nothing changed, no byte changed'); const h = P.fromGroove(d, 4, { ...g, tempo: 93.5, parts: g.parts.map((x) => (x.key === 't2' ? { ...x, mute: !x.mute } : x)) }).data; assert.equal(par('bpm').get?.(h) ?? h[2] | (h[3] << 8), 935); assert.notEqual(par('t2mute').get(h), par('t2mute').get(d));
  const e = F.newProject(); e[F.patternAt(5, 0) + 0xc04] = 3; const m = P.toGroove(e, 0); assert.equal(m.length, 24 * 48); m.events.push({ part: 't3', tick: 24 * 40, note: 64, vel: 90, gate: 48 }); const f = P.fromGroove(e, 0, m).data; assert.equal(P.pagesOf(f, 3, 0), 3, 'more pages for later notes'); assert.deepEqual(F.readStep(f, F.patternAt(3, 0) + F.stepAt(40)).notes, [{ gate: 7, note: 64, velocity: 90 }]);
  const smf = patternToSmf(P.toGroove(f, 0)).bytes, { data, report } = importMidi(e, 1, smf); assert.deepEqual(report, []); assert.ok(same(F.patternOf(data, 3, 1), F.patternOf(f, 3, 0)));
  const wide = P.toGroove(e, 0); for (let i = 0; i < 9; i++) wide.events.push({ part: 't0', tick: 0, note: 50 + i, vel: 100, gate: 24 }); const w = P.fromGroove(e, 0, wide); assert.equal(w.crowded, 1); assert.equal(F.readStep(w.data, F.patternAt(0, 0) + 4).notes.length, 6);
});
