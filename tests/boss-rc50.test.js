// Boss RC-50 (boss-rc50*.js): its files against its own OS 1.01 (tests/boss-rc50.vectors.json, made by tools/boss/rc50_vectors.mjs), the drive (in memory), loops, patches
// to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import def, { _test, simulate } from '../js/devices/defs/boss-rc50.js';
import * as D from '../js/devices/defs/boss-rc50-data.js';
import * as F from '../js/devices/defs/boss-rc50-files.js';
import * as P from '../js/devices/defs/boss-rc50-params.js';
import { drive as C } from '../js/devices/defs/boss-rc50-drive.js';
import { toCommon, fromCommon, bare } from '../js/devices/defs/boss-rc50-translate.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { wavBytes, probe } from '../js/core/sample/file.js';

const V = JSON.parse(readFileSync(new URL('./boss-rc50.vectors.json', import.meta.url), 'utf8')), { ID, get, put } = F;
const MEM = new Map([...P.MEMORY_PARAMS, ...P.SYSTEM_PARAMS].map((p) => [p.key, p])), sha = (b) => createHash('sha1').update(b).digest('hex'), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const each = (sys, f) => D.VALUES.forEach((r, p) => { if ((p < F.SYS) === sys) for (const i of upTo(r[5] ?? 1)) f(p, i); });
/** Values from the lowest to the highest of every setting; seed 0: the lowest, 1: the highest. The same in tools/boss/rc50_vectors.mjs. */
function varied(sys, seed) {
  const d = new Uint8Array(sys ? F.SYS_SIZE : F.SIZE); let n = 0;
  each(sys, (p, i) => { const [, lo, hi] = D.VALUES[p]; F.put(d, p, seed === 0 ? lo : seed === 1 ? hi : lo + ((n * 7919 + seed * 104729) % (hi - lo + 1)), i); n++; });
  if (sys && F.get(d, 2) > F.get(d, 3)) { const a = F.get(d, 2); F.put(d, 2, F.get(d, 3)); F.put(d, 3, a); }
  if (!sys) F.put(d, 0x3f, F.get(d, 0x3f) % D.PATTERNS[F.get(d, 0x40)].split('|').length);
  return d;
}
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const yes = async () => true, open = async () => { const g = app(); C.setDrive(g, await C.demoDrive()); return g; };
const wav = (frames, channels = 2, rate = 44100) => ({ name: 'a.wav', bytes: wavBytes({ channels: upTo(channels).map((c) => Float32Array.from({ length: frames }, (_, i) => Math.round(9000 * Math.sin(i / (20 + c))) / 32768)), rate, bits: 16 }) });

test('its files: the unit reads the editor\'s and writes them the same', () => {
  const mem = F.memoryFile(upTo(99).map((k) => varied(false, k))), sys = varied(true, 5);
  assert.deepEqual([mem.length, sys.length], [8613, 56]); assert.equal(sha(mem), V.patches); assert.equal(sha(sys), V.setup); // the bytes that went through its reader, its check and its writer
  F.readAll(mem).forEach((d, k) => assert.deepEqual(d, varied(false, k))); assert.deepEqual(F.readSystem(sys).setup, sys);
  for (const sys of [true, false]) { const used = new Set(); each(sys, (p, i) => { for (const n of upTo(D.VALUES[p][4])) used.add(F.place(p, i) + n); }); assert.equal(used.size, sys ? 56 : 87, 'every byte is known'); }
  const out = F.writeMemory(mem, 3, F.makeMemory('Changed')); assert.equal(F.nameOf(F.readAll(out)[3]), 'Changed'); assert.deepEqual(out.slice(0, 261), mem.slice(0, 261)); assert.deepEqual(out.slice(348), mem.slice(348));
});

test('what is an RC-50 file; values outside their limits', () => {
  const mem = F.memoryFile(upTo(99).map(() => F.makeMemory())); assert.ok(F.isRc50(mem) && F.isRc50(F.makeSystem())); assert.equal(F.isRc50(mem.slice(1)), false); assert.equal(F.isRc50(new Uint8Array(8613)), false); assert.equal(F.isRc50(new Uint8Array(56)), false);
  const d = F.makeMemory(); assert.equal(F.nameOf(d), 'INIT PATCH'); d[F.place(ID.LEVEL)] = 101; d[F.place(ID.TEMPO)] = 255; assert.deepEqual([get(d, ID.LEVEL), get(d, ID.TEMPO)], [50, 1200], 'the first value, as on the unit');
  d[F.place(ID.BEAT)] = 0; d[F.place(ID.PATTERN)] = 20; assert.equal(readParam(d, MEM.get('patch.3f')), 0, '2/4 has 20 patterns');
});

test('loops: names, formats, measures and tempo', () => {
  for (const [k, t, n] of V.names) assert.equal(`${F.wavFolder(k, t)}/${F.wavName(k, t)}`, `WAVE/${n}`);
  assert.deepEqual(V.sounds.filter((x) => x[5]).map((x) => x.slice(0, 3)), [[2, 44100, 16], [1, 44100, 16], [2, 44100, 16]], 'the player takes 16-bit, 44.1 kHz, mono or stereo');
  assert.deepEqual(F.loopFacts(211680, 8, 2), { [ID.LOOP_TEMPO]: 1000 }, '4.8 seconds, 2 measures of 4/4'); assert.equal(F.loopFacts(176400, 8, 40), null); assert.equal(F.loopFacts(176400, 8, 0), null);
  assert.deepEqual([F.guessMeasures(176400, 8), F.guessMeasures(88200, 8), F.guessMeasures(132300, 6), F.measuresAt(352800, 8, F.measureLength(8, 1200))], [2, 1, 2, 4]);
  const d = F.makeMemory(); assert.deepEqual([176400, 264600, 132300].map((n) => F.measuresOf(d, 0, n)), ['2', '3', '1.5']); assert.deepEqual([F.eighths(2), F.eighths(8), F.eighths(16)], [8, 7, 15]);
});

test('every value of the files has a control, but for what the unit keeps', () => {
  const missed = (params, sys) => { const seen = new Set(); for (const seed of [0, 1]) { const d = varied(sys, seed); for (const p of params) { if (p.readOnly) continue; for (const v of p.options?.map(([x]) => x) ?? [p.min, p.max]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p) === v || p.key === 'patch.3f', true, p.key); each(sys, (q, i) => { if (get(e, q, i) !== get(d, q, i)) seen.add(`${q}.${i}`); }); } } } const out = new Set(); each(sys, (p, i) => { if (!seen.has(`${p}.${i}`)) out.add(p); }); return [...out]; };
  assert.deepEqual(missed(P.MEMORY_PARAMS, false), [ID.NAME]); assert.deepEqual(missed(P.SYSTEM_PARAMS, true), P.UNUSED);
  assert.equal(MEM.size, P.MEMORY_PARAMS.length + P.SYSTEM_PARAMS.length);
});

test('texts, beat and patterns, range of patches, pedals', () => {
  const d = F.makeMemory(), text = (k, v) => formatParam(MEM.get(k), v); assert.deepEqual([text('phrases.57.1', 0), text('phrases.57.1', 50), text('phrases.57.1', 100), text('patch.2e', 50), text('patch.3e', 0), text('patch.3b', 1200)], ['L50', 'Center', 'R50', '100', 'Off', '120.0']);
  assert.deepEqual([2, 14, 23, 24, 25, 28].map((v) => MEM.get('setup.1b').options[v][1]), ['Phrase 1 play/stop', 'Phrase 1 one shot', 'Undo/redo', 'Patch tempo (tap)', 'Next overdub mode', 'Patch number up']);
  const pattern = MEM.get('patch.3f'); assert.equal(pattern.dynamic(d).options.length, 56); writeParam(d, pattern, 40); writeParam(d, MEM.get('patch.40'), 0); assert.equal(readParam(d, pattern), 0); assert.deepEqual(pattern.dynamic(d).options.at(-1), [19, 'Conga & Hi-Hat 3']);
  const s = F.makeSystem(); writeParam(s, MEM.get('setup.2'), 40); writeParam(s, MEM.get('setup.3'), 10); assert.deepEqual([get(s, ID.FIRST), get(s, ID.LAST)], [10, 10]); assert.equal(MEM.get('setup.1b').dynamic(s).readOnly, true); put(s, 0x11, 0); assert.equal(MEM.get('setup.1b').dynamic(s).readOnly, false);
});

test('the drive: open, save, keep or copy loops, put back', async () => {
  const g = await open(), dr = C.driveOf(g); assert.deepEqual([dr.list.length, dr.wavs.size, dr.wavs.get('0_1')[0][2]], [99, 3, 176400]);
  C.openMemory(g, 0); const d = F.setName(Uint8Array.from(g.objectData.memory), 'New name'); put(d, ID.LOOP_TEMPO, 600, 1); let r = await C.saveMemory(g, d, { form: async () => ({ k: '0' }), confirm: yes });
  assert.deepEqual(r, { k: 0, stale: false }); assert.deepEqual([F.nameOf(dr.list[0]), get(dr.list[0], ID.LOOP_TEMPO, 1)], ['New name', 600], 'the tempo of a loop is the user\'s to set');
  r = await C.saveMemory(g, d, { form: async () => ({ k: '4', loops: 'copy' }), confirm: yes }); assert.deepEqual(C.loops(dr, 4), [0, 1, 2]); assert.deepEqual(await C.loopBytes(g, 4, 1), await C.loopBytes(g, 0, 1)); assert.equal(get(dr.list[4], ID.LOOP_TEMPO, 1), 600);
  await C.putBack(g); assert.deepEqual(C.loops(dr, 4), []); assert.equal(F.nameOf(dr.list[4]), 'INIT PATCH'); assert.equal(await C.putBack(g), null);
  dr.open = 0; await C.saveMemory(g, d, { form: async () => ({ k: '5', loops: 'keep' }), confirm: yes }); assert.equal(get(dr.list[5], ID.LOOP_TEMPO, 1), 1200, 'the tempos belong to the loops');
  assert.equal(await C.saveMemory(g, d, { form: async () => ({ k: '6' }), confirm: async () => false }), null);
});

test('the setup on the drive: what the unit keeps for itself stays', async () => {
  const g = await open(), d = Uint8Array.from(C.openSystem(g)); for (const [p, v] of [[1, 3], [ID.IN_USE, 9], [0x2a, 9], [0x2c, 9]]) put(d, p, v); assert.equal(await C.saveSystem(g, d, { confirm: yes }), true);
  assert.deepEqual([1, ID.IN_USE, 0x2a, 0x2c].map((p) => get(F.readSystem(C.driveOf(g).sys).setup, p)), [3, 0, 50, 50]);
});

test('loops: add, measures and tempo, replace, remove', async () => {
  const g = await open(), dr = C.driveOf(g), a = await C.prepare(wav(88200)); assert.deepEqual(a.bytes, wav(88200).bytes, '16-bit stereo stays as it is');
  C.openMemory(g, 2); put(g.objectData.memory, ID.LEVEL, 77); assert.equal(C.likelyMeasures(dr.list[2], 1, 88200), 1);
  await C.setLoop(g, 2, 1, a, 2); assert.deepEqual([ID.TEMPO, ID.LEVEL].map((p) => get(g.objectData.memory, p)), [2400, 77], 'the open page follows, its changes stay'); assert.equal(get(g.objectData.memory, ID.LOOP_TEMPO, 1), 2400);
  put(g.objectData.memory, ID.LOOP_TEMPO, 777, 1); const mono = await C.prepare(wav(96000, 1, 48000)); assert.equal(mono.frames, 88200); assert.equal((await probe(new Blob([mono.bytes]))).channels, 1, 'mono stays mono');
  assert.equal(C.likelyMeasures(dr.list[2], 2, 88200, 1), 2, 'at the tempo of the patch'); await C.setLoop(g, 2, 2, mono, 1); assert.deepEqual([get(dr.list[2], ID.TEMPO), get(dr.list[2], ID.LOOP_TEMPO, 2)], [2400, 1200], 'only the first loop sets the tempo of the patch'); assert.deepEqual([1, 2].map((t) => get(g.objectData.memory, ID.LOOP_TEMPO, t)), [777, 1200], 'what was not saved stays');
  await C.removeLoop(g, 2, 1); assert.deepEqual(C.loops(dr, 2), [2]); assert.equal(get(dr.list[2], ID.LOOP_TEMPO, 1), 1200); await C.putBack(g); assert.deepEqual(C.loops(dr, 2), [1, 2]); assert.equal(get(dr.list[2], ID.LOOP_TEMPO, 1), 2400);
  await assert.rejects(C.setLoop(g, 2, 0, a, 90), /tempo/); await assert.rejects(C.prepare(wav(66047)), /too short/); await C.prepare(wav(66048));
});

test('other files and folders', async () => {
  const files = C.demoFiles(), w = files['ROLAND/WAVE/001_1.WAV'], root = memoryDir('D', { ...files, 'ROLAND/WAVE/001_4.WAV': w, 'ROLAND/WAVE/100_1.WAV': w, 'ROLAND/WAVE/000_1.WAV': w, 'ROLAND/WAVE/TK_TMP.WAV': w, 'ROLAND/WAVE/002_1/002_1.WAV': w, 'ROLAND/WAVE/007_2.wav': w }), g = app();
  C.setDrive(g, await C.openFolder(root)); assert.deepEqual([...C.driveOf(g).wavs.keys()].sort(), ['0_0', '0_1', '0_2', '6_1']);
  await assert.rejects(C.openFolder(memoryDir('X', { 'ROLAND/a.txt': new Uint8Array(1) })), /PATCH\.RC5/); await assert.rejects(C.openFolder(memoryDir('ROLAND', { 'DATA/PATCH.RC5': new Uint8Array(8613) })), /not from an RC-50/);
});

test('library: exact between RC-50s, the name for others', () => {
  const d = _test.demoMemory(0); put(d, ID.LOOP_TEMPO, 900, 1); const c = toCommon(d); assert.deepEqual(fromCommon(c).data, bare(d)); assert.equal(get(fromCommon(c).data, ID.LOOP_TEMPO, 1), 1200, 'no loop travels'); assert.deepEqual([c.kind, c.effects], ['effect', {}]);
  const { data, report } = fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects: { delay: { type: 'Delay', ms: 350, level: 0.5 } } }); assert.equal(F.nameOf(data), 'From afar'); assert.ok(report.dropped.some((x) => /no effects/.test(x))); assert.equal(fromCommon({}).data.length, F.SIZE);
});

test('definition and simulator', () => {
  const s = simulate(); s.handle([0xc0, 5]); assert.equal(s.state.memory, 5); assert.deepEqual(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), [], 'it does not say who it is'); assert.equal(def.identity, undefined);
});
