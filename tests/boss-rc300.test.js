// Boss RC-300 (boss-rc300*.js): its files, loop measures and tempo against its own OS 1.05 (tests/boss-rc300.vectors.json, made by tools/boss/rc300_vectors.py),
// the drive (in memory), loops, memories to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import def, { _test, simulate } from '../js/devices/defs/boss-rc300.js';
import * as D from '../js/devices/defs/boss-rc300-data.js';
import * as F from '../js/devices/defs/boss-rc300-files.js';
import * as P from '../js/devices/defs/boss-rc300-params.js';
import { drive as C } from '../js/devices/defs/boss-rc300-drive.js';
import { toCommon, fromCommon, bare } from '../js/devices/defs/boss-rc300-translate.js';
import { formatParam, readParam, writeParam, writeShown } from '../js/core/model/memmap.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { wavBytes } from '../js/core/sample/file.js';

const V = JSON.parse(readFileSync(new URL('./boss-rc300.vectors.json', import.meta.url), 'utf8')), { ID, get, put } = F;
const MEM = new Map(P.MEMORY_PARAMS.map((p) => [p.key, p])), sha = (b) => createHash('sha1').update(b).digest('hex'), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const mine = (sys) => D.VALUES.flatMap((r, p) => ((p < F.SYS) === sys ? upTo(r[5] ?? 1).map((i) => [p, i]) : []));
/** Values from the lowest to the highest of every setting; seed 0: the lowest, 1: the highest. */
function varied(sys, seed) { const d = new Uint8Array(sys ? F.SYS_SIZE : F.SIZE); mine(sys).forEach(([p, i], n) => { const [, lo, hi] = D.VALUES[p]; put(d, p, seed === 0 ? lo : seed === 1 ? hi : lo + ((n * 7919 + seed * 104729) % (hi - lo + 1)), i); }); return d; }
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const yes = async () => true, open = async () => { const g = app(); C.setDrive(g, await C.demoDrive()); return g; };
const wav = (frames, channels = 2, rate = 44100) => ({ name: 'a.wav', bytes: wavBytes({ channels: upTo(channels).map((c) => Float32Array.from({ length: frames }, (_, i) => Math.round(9000 * Math.sin(i / (20 + c))) / 32768)), rate, bits: 16 }) });
const fact = (d, t, p) => get(d, p, t);

test('its files: the unit reads the editor\'s and writes them the same', () => {
  const mem = F.memoryFile(upTo(99).map((k) => varied(false, k))), sys = F.systemFile(varied(true, 5));
  assert.deepEqual([mem.length, sys.length], [85964, 144]); assert.equal(sha(mem), V.memory); assert.equal(sha(sys), V.system); // the bytes that went through its reader and writer
  F.readAll(mem).forEach((d, k) => assert.deepEqual(d, varied(false, k))); assert.deepEqual(F.readSystem(sys).setup, varied(true, 5));
  assert.equal(new Set(mine(false).map(([p, i]) => F.place(p, i))).size, 187, 'every word of a memory is known');
});

test('a file is changed in place', () => {
  const mem = F.memoryFile(upTo(99).map((k) => varied(false, k))); mem.fill(9, F.MEMORY_SIZE - 50); const out = F.writeMemory(mem, 3, F.makeMemory('Changed'));
  assert.equal(F.nameOf(F.readAll(out)[3]), 'Changed'); const at = F.HEAD + 3 * F.SIZE; assert.deepEqual(out.slice(0, at), mem.slice(0, at)); assert.deepEqual(out.slice(at + F.SIZE), mem.slice(at + F.SIZE));
  assert.ok(F.isRc300(mem)); mem[3]++; assert.equal(F.isRc300(mem), false); assert.equal(F.isRc300(out.slice(0, 5000)), false);
});

test('measures and tempo of a loop, as the unit works them out', () => {
  for (const [frames, e8, m, tempo] of V.guess) { assert.equal(F.guessMeasures(frames, e8), m, `${frames} ${e8}`); assert.equal(Math.min(1600, F.tempoOf(e8, Math.floor(frames / m))), tempo, `${frames} ${e8}`); }
  for (const [frames, e8, want, m, tempo] of V.known) { const f = F.loopFacts(frames, e8, want); assert.equal(!!f, m === want || F.guessMeasures(frames, e8) === want, `${frames} ${e8} ${want}`); if (f && m === want) assert.equal(Math.abs(f[ID.LOOP_TEMPO] - tempo) <= (tempo === 1600 ? 1 : 0), true, `${frames} ${e8} ${want}`); }
  assert.deepEqual(F.loopFacts(176400, 8, 2), { [ID.HAS_LOOP]: 1, [ID.LENGTH]: 176400, [ID.LOOP_TEMPO]: 1200, [ID.MEASURE_MODE]: 2, [ID.MEASURES]: 2 }); assert.equal(F.loopFacts(176400, 8, 40), null);
  assert.equal(F.measuresAt(352800, 8, F.measureLength(8, 1200)), 4);
});

test('every value of the files has a control, but for the facts of a loop and what the unit keeps', () => {
  const missed = (params, sys) => { const seen = new Set(); for (const seed of [0, 1]) { const d = varied(sys, seed); for (const p of params) { if (p.readOnly) continue; for (const v of p.options?.map(([x]) => x) ?? [p.min, p.max]) { const e = Uint8Array.from(d); writeParam(e, p, v); for (const [q, i] of mine(sys)) if (get(e, q, i) !== get(d, q, i)) seen.add(`${q}.${i}`); } } } return [...new Set(mine(sys).filter(([p, i]) => !seen.has(`${p}.${i}`)).map(([p]) => p))]; };
  assert.deepEqual(missed(P.MEMORY_PARAMS, false), [ID.NAME, ID.LOOP_TEMPO, ID.LENGTH, ID.HAS_LOOP, 60, 61, 120, 121]); assert.deepEqual(missed(P.SYSTEM_PARAMS, true), P.OWN);
  assert.equal(new Set(P.MEMORY_PARAMS.map((p) => p.key)).size, P.MEMORY_PARAMS.length);
});

test('measure, Loop FX, assigns, beat', () => {
  const d = F.makeMemory(), m = MEM.get('tracks.measure.1');
  for (const v of upTo(202).map((i) => i - 1)) { writeParam(d, m, v); assert.equal(readParam(d, m), v); } F.setFacts(d, 0, F.loopFacts(176400, 8, 2)); assert.equal(readParam(d, m), 2); assert.equal(m.dynamic(d).readOnly, true);
  const shown = () => P.MEMORY_PARAMS.filter((p) => p.group === 'Loop FX' && !p.dynamic?.(d).hidden).map((p) => p.label).slice(3), type = MEM.get(`fx.${ID.FX_TYPE}`);
  writeShown(d, type, 13); assert.deepEqual(shown(), ['Mode', 'Time', 'Feedback', 'Effect level']); assert.deepEqual([get(d, ID.FX_GROUP), get(d, ID.FX_LAST, 4)], [4, 13]); writeShown(d, type, 2); assert.deepEqual([get(d, ID.FX_GROUP), get(d, ID.FX_LAST, 1), get(d, ID.FX_LAST, 4)], [1, 2, 13]);
  assert.deepEqual([0, 1, 2, 3, 4].map((c) => readParam(F.makeMemory(), MEM.get(`fx.last.${c}`))), D.GROUPS.slice(0, 5), 'the first of each group'); D.EFFECTS.forEach((set, i) => { writeShown(d, type, i); assert.equal(shown().length, set.length); });
  const text = (p) => formatParam({ ...p, ...p.dynamic(d) }, readParam(d, p)), [tgt, lo, hi] = [ID.TARGET, ID.MIN, ID.MAX].map((p) => MEM.get(`assigns.${p}.1`));
  writeShown(d, tgt, 5); assert.deepEqual([text(lo), text(hi)], ['L50', 'R50']); writeShown(d, tgt, 42); assert.equal(lo.dynamic(d).hidden, true); assert.deepEqual([get(d, ID.MIN), get(d, ID.MAX)], [0, 1]); writeShown(d, tgt, 29); assert.deepEqual([text(lo), text(hi)], ['40.0', '250.0']);
  writeShown(d, tgt, 21); assert.equal(text(hi), 'Conga & Maracas'); writeParam(d, MEM.get(`rhythm.${ID.PATTERN}`), 40); writeParam(d, MEM.get(`rhythm.${ID.BEAT}`), 0); assert.deepEqual([get(d, ID.PATTERN), readParam(d, hi)], [0, 19]);
  assert.equal(formatParam(MEM.get('fx.110'), 607), '1/8'); assert.equal(P.targetName(22), 'Rhythm level');
});

test('the drive: open, save, keep or copy loops, put back', async () => {
  const g = await open(), dr = C.driveOf(g); assert.deepEqual([dr.list.length, dr.wavs.size], [99, 3]);
  C.openMemory(g, 0); const d = F.setName(Uint8Array.from(g.objectData.memory), 'New name'); put(d, ID.LENGTH, 5); let r = await C.saveMemory(g, d, { form: async () => ({ k: '0' }), confirm: yes });
  assert.deepEqual(r, { k: 0, stale: false }); assert.equal(F.nameOf(dr.list[0]), 'New name'); assert.equal(fact(dr.list[0], 0, ID.LENGTH), 176400, 'facts of the loop on the drive');
  r = await C.saveMemory(g, d, { form: async () => ({ k: '4', loops: 'copy' }), confirm: yes }); assert.deepEqual(C.loops(dr, 4), [0, 1, 2]); assert.deepEqual(await C.loopBytes(g, 4, 1), await C.loopBytes(g, 0, 1)); assert.equal(fact(dr.list[4], 2, ID.MEASURES), 2);
  await C.putBack(g); assert.deepEqual(C.loops(dr, 4), []); assert.equal(F.nameOf(dr.list[4]), 'INIT MEMORY'); assert.equal(await C.putBack(g), null);
  dr.open = 0; await C.saveMemory(g, d, { form: async () => ({ k: '5', loops: 'keep' }), confirm: yes }); assert.deepEqual([fact(dr.list[5], 0, ID.HAS_LOOP), fact(dr.list[5], 0, ID.LENGTH)], [0, 0]);
  assert.equal(await C.saveMemory(g, d, { form: async () => ({ k: '6' }), confirm: async () => false }), null);
});

test('the setup on the drive: what the unit keeps for itself stays', async () => {
  const g = await open(), d = Uint8Array.from(C.openSystem(g)); for (const [p, v] of [[27, 1], [0, 5], [2, 1], [ID.IN_USE, 9]]) put(d, p, v); assert.equal(await C.saveSystem(g, d, { confirm: yes }), true);
  assert.deepEqual([27, 0, 2, ID.IN_USE].map((p) => get(F.readSystem(C.driveOf(g).sys).setup, p)), [1, 448, 0, 0]);
});

test('loops: add, measures and tempo, replace, remove', async () => {
  const g = await open(), dr = C.driveOf(g), a = await C.prepare(wav(88200)); assert.deepEqual(a.bytes, wav(88200).bytes, '16-bit stereo stays as it is');
  C.openMemory(g, 2); put(g.objectData.memory, 29, 77); assert.equal(C.likelyMeasures(dr.list[2], 1, 88200), 1);
  await C.setLoop(g, 2, 1, a, 2); assert.deepEqual([ID.TEMPO, 29].map((p) => get(g.objectData.memory, p)), [2400, 77], 'the open page follows, its changes stay'); assert.equal(fact(dr.list[2], 1, ID.LOOP_TEMPO), 2400);
  const mono = await C.prepare(wav(96000, 1, 48000)); assert.equal(mono.frames, 88200); await C.setLoop(g, 2, 2, mono, 1); assert.equal(get(dr.list[2], ID.TEMPO), 2400, 'track 2 leads'); await C.setLoop(g, 2, 0, mono, 1); assert.equal(get(dr.list[2], ID.TEMPO), 1200, 'the first track with a loop leads, as on the unit');
  await C.setLoop(g, 2, 0, mono, 0); assert.equal(fact(dr.list[2], 0, ID.HAS_LOOP), 0, 'the unit works it out'); assert.deepEqual(await C.loopBytes(g, 2, 0), mono.bytes);
  await C.removeLoop(g, 2, 1); assert.deepEqual(C.loops(dr, 2), [0, 2]); assert.deepEqual([fact(dr.list[2], 1, ID.HAS_LOOP), fact(dr.list[2], 1, ID.MEASURES)], [0, 2]); await C.putBack(g); assert.deepEqual(C.loops(dr, 2), [0, 1, 2]); assert.equal(fact(dr.list[2], 1, ID.LENGTH), 88200);
  await assert.rejects(C.setLoop(g, 2, 0, a, 90), /tempo/); await assert.rejects(C.prepare(wav(66149)), /too short/);
});

test('other files and folders', async () => {
  const files = C.demoFiles(), w = files['ROLAND/WAVE/001_1/001_1.WAV'], root = memoryDir('D', { ...files, 'ROLAND/WAVE/001_4/a.wav': w, 'ROLAND/WAVE/100_1/a.wav': w, 'ROLAND/WAVE/TAKEFILE/a.wav': w, 'ROLAND/WAVE/001_1/001_1.TMP': w }), g = app();
  C.setDrive(g, await C.openFolder(root)); assert.equal(C.driveOf(g).wavs.size, 3);
  await assert.rejects(C.openFolder(memoryDir('X', { 'ROLAND/a.txt': new Uint8Array(1) })), /MEMORY\.RC3/); await assert.rejects(C.openFolder(memoryDir('ROLAND', { 'DATA/MEMORY.RC3': new Uint8Array(90000) })), /not from an RC-300/);
});

test('library: exact between RC-300s, effects from other units', () => {
  const d = _test.demoMemory(1), c = toCommon(d); put(d, ID.LENGTH, 0); assert.deepEqual([c.effects.delay.ms, c.effects.reverb], [250, undefined]); assert.deepEqual(fromCommon(c).data, bare(d));
  assert.equal(fact(fromCommon(toCommon(_test.demoMemory(0))).data, 0, ID.LENGTH), 0, 'no loop travels');
  const { data, report } = fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects: { modulation: { type: 'Chorus', rate: 0.3, depth: 0.6, level: 0.5 }, delay: { type: 'Delay', ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Hall', seconds: 3, level: 0.4 }, eq: { bands: [] } } }), back = toCommon(data);
  assert.deepEqual([back.effects.delay.ms, back.effects.delay.feedback, back.effects.reverb.level], [350, 0.4, 0.4]); assert.ok(report.dropped.some((x) => /Chorus/.test(x)) && report.dropped.includes('EQ'));
  const one = (effects) => toCommon(fromCommon({ kind: 'effect', effects }).data).effects; assert.deepEqual(one({ modulation: { type: 'Phaser', rate: 0.3, depth: 0.6 } }).modulation, { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 });
  assert.equal(one({ pitch: { cents: -500 } }).pitch.cents, -500); assert.equal(one({ distortion: { drive: 0.5, level: 0.7 } }).distortion.drive, 0.5); assert.equal(fromCommon({}).data.length, F.SIZE);
});

test('definition and simulator', () => {
  const s = simulate(); s.handle([0xc0, 5]); assert.equal(s.state.memory, 5); assert.deepEqual(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0].slice(6, 8), def.identity.family);
});
