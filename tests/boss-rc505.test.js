// Boss RC-505 (boss-rc505*.js): its files and loop measures against its own OS 2.01 (tests/boss-rc505.vectors.json, made by tools/boss/rc505_vectors.py),
// the drive (in memory), loops, memories to and from the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import def, { _test, demoDrive, demoFiles, simulate } from '../js/devices/defs/boss-rc505.js';
import * as F from '../js/devices/defs/boss-rc505-files.js';
import * as P from '../js/devices/defs/boss-rc505-params.js';
import * as C from '../js/devices/defs/boss-rc505-drive.js';
import { toCommon, fromCommon, bare } from '../js/devices/defs/boss-rc505-translate.js';
import { formatParam, readParam, writeParam, writeShown } from '../js/core/model/memmap.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { wavBytes } from '../js/core/sample/file.js';

const V = JSON.parse(readFileSync(new URL('./boss-rc505.vectors.json', import.meta.url), 'utf8'));
const MEM = new Map(P.MEMORY_PARAMS.map((p) => [p.key, p])), sha = (t) => createHash('sha1').update(F.encode(t)).digest('hex'), upTo = (n) => Array.from({ length: n }, (_, i) => i);
function varied(t, seed) { const d = F.make(t); t.slots.forEach((s, i) => F.put(d, s, seed === 0 ? s.lo : seed === 1 ? s.hi : s.lo + ((i * 7919 + seed * 104729) % (s.hi - s.lo + 1)))); return d; }
function app() { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; }
const yes = async () => true, open = async () => { const g = app(); C.setDrive(g, await demoDrive()); return g; };
const wav = (frames, channels = 2, rate = 44100) => ({ name: 'a.wav', bytes: wavBytes({ channels: upTo(channels).map((c) => Float32Array.from({ length: frames }, (_, i) => Math.round(9000 * Math.sin(i / (20 + c))) / 32768)), rate, bits: 16 }) });
const now = (g) => F.readSystem(C.driveOf(g).sys).now, fact = (d, t, x) => F.get(d, `TRACK${t + 1}.${x}`);

test('its files: the unit reads the editor\'s and writes them the same', () => {
  const mem = F.memoryText(upTo(99).map((k) => varied(F.MEM, k))), sys = F.systemText(varied(F.SYS, 5), varied(F.MEM, 7));
  assert.equal(sha(mem), V.memory); assert.equal(sha(sys), V.system); // the bytes that went through its reader and writer
  F.readAll(mem).forEach((d, k) => assert.deepEqual(d, varied(F.MEM, k)));
  const s = F.readSystem(sys); assert.deepEqual([s.setup, s.now], [varied(F.SYS, 5), varied(F.MEM, 7)]); assert.equal(F.writeSystem(sys, s), sys);
});

test('a file is changed in place: other memories, unknown and missing values', () => {
  const mem = F.memoryText(upTo(99).map(() => F.makeMemory('A'))), odd = mem.replace('<mem id="3">\n', '<mem id="3">\n<NEW>\n\t<X>5</X>\n</NEW>\n').replace(/(<mem id="3">[\s\S]*?)\t<Rev>0<\/Rev>\n/, '$1\t<Rev>7</Rev>\n\t<New>x</New>\n').replace(/(<mem id="3">[\s\S]*?)\t<Pan>50<\/Pan>\n/, '$1');
  const d = F.readMemory(odd, 3); assert.equal(fact(d, 0, 'Rev'), 0, 'out of range: the first value'); assert.equal(fact(d, 0, 'Pan'), 50);
  F.setName(d, 'Changed'); const out = F.writeMemory(odd, 3, d);
  assert.match(out, /<NEW>\n\t<X>5<\/X>/); assert.match(out, /<New>x<\/New>/); assert.deepEqual(F.readMemory(out, 3), d); assert.equal(out.split('<mem id="4">')[1], odd.split('<mem id="4">')[1]);
  assert.throws(() => F.writeMemory(odd.replace('<mem id="3">', '<m>'), 3, d), /not in the file/); assert.equal(F.isRc505(mem.replace('RC-505', 'RC-505MK2')), false);
  assert.throws(() => F.writeMemory(mem + ' '.repeat(F.LIMIT[F.MEMORY_FILE]), 3, d), /larger/);
});

test('measures of a loop, as the unit works them out', () => {
  for (const [frames, s16, m] of V.guess) assert.equal(F.guessMeasures(frames, s16), m, `${frames} ${s16}`);
  for (const [frames, s16, measure, m] of V.known) assert.equal(F.measuresAt(frames, s16, measure), m, `${frames} ${s16} ${measure}`);
  assert.deepEqual(F.loopFacts(176400, 16, 2), { WavStat: 1, WavLen: 176400, MeasLen: 2, MeasBtLp: 0, RecTmp: 1200 }); assert.equal(F.loopFacts(176400, 16, 40), null);
});

test('every value of the files has a control, but for the facts of a loop', () => {
  const hit = (params, t) => { const seen = new Set(); for (const p of params) { const d0 = F.make(t), d1 = varied(t, 1); for (const d of [d0, d1]) { const list = p.options?.map(([v]) => v) ?? [p.min, p.max]; for (const v of list) { const e = Uint8Array.from(d); if (!p.readOnly) writeParam(e, p, v); t.slots.forEach((s) => { if (F.get(e, s) !== F.get(d, s)) seen.add(`${s.group}.${s.tag}`); }); } } } return seen; };
  const missed = (params, t) => { const seen = hit(params, t); return t.slots.map((s) => `${s.group}.${s.tag}`).filter((k) => !seen.has(k) && !/^NAME|\.(RecTmp|WavStat|WavLen)$/.test(k)); };
  assert.deepEqual(missed(P.MEMORY_PARAMS, F.MEM), []); assert.deepEqual(missed(P.SYSTEM_PARAMS, F.SYS), []);
  assert.equal(new Set(P.MEMORY_PARAMS.map((p) => p.key)).size, P.MEMORY_PARAMS.length);
});

test('measure, effects, assigns, rhythm', () => {
  const d = F.makeMemory(), m = MEM.get('track1.measure');
  for (const v of upTo(208).map((i) => i - 7)) { writeParam(d, m, v); assert.equal(readParam(d, m), v); } writeParam(d, m, -7); assert.equal(m.dynamic(d).readOnly, false);
  F.setFacts(d, 0, F.loopFacts(176400, 16, 2)); assert.equal(readParam(d, m), 2); assert.equal(m.dynamic(d).readOnly, true);
  const shown = (re) => P.MEMORY_PARAMS.filter((p) => re.test(p.key) && !p.dynamic?.(d).hidden).map((p) => p.label);
  assert.deepEqual(shown(/^input_fx1\./), ['Type', 'Rate', 'Depth', 'Resonance', 'Cutoff', 'Step rate']);
  F.put(d, 'INPUT_FX.Typ1', 21); assert.deepEqual(shown(/^input_fx1\./), ['Time', 'Feedback', 'Effect level']); // the panning delay, not the pan
  F.put(d, 'INPUT_FX.Mod', 0); F.put(d, 'INPUT_FX.MltTyp1', 16); assert.deepEqual(shown(/^input_fx1\./), ['Type', 'Rate', 'Depth', 'Step rate', 'Position']);
  F.put(d, 'TRACK_FX.Typ2', 29); assert.deepEqual(shown(/^(track_fx2|beat_fx2)\./), ['Type', 'Length']);
  for (const fx of ['INPUT_FX', 'TRACK_FX']) for (const single of [0, 1]) for (const n of [1, 2, 3]) P.typesOf(fx, single, n).forEach((_, i) => { F.put(d, `${fx}.Mod`, single); F.put(d, `${fx}.${single ? '' : 'Mlt'}Typ${n}`, i); assert.ok(shown(new RegExp(`^(${fx}${n}${fx === 'TRACK_FX' ? `|beat_fx${n}` : ''})\\.`, 'i')).length, `${fx} ${n} ${i}`); });
  const tgt = MEM.get('assign1.tgt'), lo = MEM.get('assign1.tgtmin'), hi = MEM.get('assign1.tgtmax'), text = (p) => formatParam({ ...p, ...p.dynamic(d) }, readParam(d, p));
  writeShown(d, tgt, 25); assert.deepEqual([text(lo), text(hi)], ['L50', 'R50']); writeShown(d, tgt, 39); assert.equal(text(hi), 'Metronome 2'); writeShown(d, tgt, 0); assert.equal(lo.dynamic(d).hidden, true); writeShown(d, tgt, 80); assert.equal(readParam(d, hi), 127);
  writeShown(d, MEM.get('rhythm.ptn'), 40); writeParam(d, MEM.get('rhythm.bt'), 0); assert.equal(F.get(d, 'RHYTHM.Ptn'), 0);
});

test('the drive: open, save, keep or copy loops, put back', async () => {
  const g = await open(), dr = C.driveOf(g), first = [dr.mem, dr.sys]; assert.equal(dr.list.length, 99); assert.equal(dr.wavs.size, 3);
  C.openMemory(g, 0); const d = F.setName(Uint8Array.from(g.objectData.memory), 'New name'); F.setFacts(d, 0, { WavLen: 5, RecTmp: 500 });
  let r = await C.saveMemory(g, d, { form: async () => ({ k: '0' }), confirm: yes });
  assert.deepEqual(r, { k: 0, stale: false }); assert.equal(F.nameOf(dr.list[0]), 'New name'); assert.equal(fact(dr.list[0], 0, 'WavLen'), 176400, 'facts of the loop on the drive'); assert.deepEqual(now(g), dr.list[0], 'the copy of the memory in use');
  r = await C.saveMemory(g, d, { form: async () => ({ k: '4', loops: 'copy' }), confirm: yes });
  assert.deepEqual(C.loops(dr, 4), [0, 1, 2]); assert.deepEqual(await C.loopBytes(g, 4, 1), await C.loopBytes(g, 0, 1)); assert.equal(fact(dr.list[4], 2, 'MeasLen'), 2);
  await C.putBack(g); assert.deepEqual(C.loops(dr, 4), []); assert.equal(F.nameOf(dr.list[4]), 'INIT MEMORY'); assert.equal(await C.putBack(g), null);
  dr.open = 0; await C.saveMemory(g, d, { form: async () => ({ k: '5', loops: 'keep' }), confirm: yes }); assert.equal(fact(dr.list[5], 0, 'WavLen'), 0); assert.equal(fact(dr.list[5], 0, 'MeasLen'), 0);
  assert.equal(await C.saveMemory(g, d, { form: async () => ({ k: '6' }), confirm: async () => false }), null);
  dr.sys = F.writeSystem(dr.sys, { now: F.makeMemory('Edited') }); r = await C.saveMemory(g, d, { form: async () => ({ k: '0' }), confirm: yes }); assert.equal(r.stale, true); assert.equal(F.nameOf(now(g)), 'Edited');
  assert.notEqual(dr.mem, first[0]);
});

test('the setup on the drive', async () => {
  const g = await open(), d = Uint8Array.from(C.openSystem(g)); F.put(d, 'USB.Mod', 1, F.SYS); F.put(d, 'SETUP.MemNum', 9, F.SYS); assert.equal(await C.saveSystem(g, d, { confirm: yes }), true);
  const s = F.readSystem(C.driveOf(g).sys); assert.equal(F.get(s.setup, 'USB.Mod', F.SYS), 1); assert.equal(F.get(s.setup, 'SETUP.MemNum', F.SYS), 0, 'stays with its copy of the memory');
});

test('loops: add, measures and tempo, replace, remove', async () => {
  const g = await open(), dr = C.driveOf(g), a = await C.prepare(wav(88200)); assert.equal(a.frames, 88200); assert.deepEqual(a.bytes, wav(88200).bytes, '16-bit stereo stays as it is');
  C.openMemory(g, 2); F.put(g.objectData.memory, 'MASTER.Lvl', 77);
  assert.equal(C.likelyMeasures(dr.list[2], 0, 88200), 1); await C.setLoop(g, 2, 0, a, 2); assert.deepEqual([F.get(dr.list[2], 'MASTER.Tmp'), fact(dr.list[2], 0, 'RecTmp'), fact(dr.list[2], 0, 'MeasLen')], [2400, 2400, 2]);
  assert.deepEqual([F.get(g.objectData.memory, 'MASTER.Tmp'), F.get(g.objectData.memory, 'MASTER.Lvl'), fact(g.objectData.memory, 0, 'WavLen')], [2400, 77, 88200], 'the open page follows, its changes stay');
  const mono = await C.prepare(wav(48000, 1, 48000)); assert.equal(mono.frames, 44100); assert.equal(C.likelyMeasures(dr.list[2], 1, 44100), 1);
  await C.setLoop(g, 2, 1, mono, 1); assert.equal(F.get(dr.list[2], 'MASTER.Tmp'), 2400, 'the second loop leaves the tempo'); await C.setLoop(g, 2, 2, mono, 0); assert.equal(fact(dr.list[2], 2, 'WavLen'), 0, 'the unit works it out');
  assert.deepEqual(await C.loopBytes(g, 2, 2), mono.bytes); await C.removeLoop(g, 2, 0); assert.deepEqual(C.loops(dr, 2), [1, 2]); assert.equal(fact(dr.list[2], 0, 'WavStat'), 0); await C.putBack(g); assert.deepEqual(C.loops(dr, 2), [0, 1, 2]); assert.equal(fact(dr.list[2], 0, 'WavLen'), 88200);
  await assert.rejects(C.setLoop(g, 2, 0, a, 90), /tempo/); await assert.rejects(C.prepare(wav(100)), /too short/); await assert.rejects(C.prepare({ name: 'x', bytes: new Uint8Array(40) }), /WAV/);
});

test('other files in a loop\'s folder, other folders', async () => {
  const files = demoFiles(), w = files['ROLAND/WAVE/001_1/001_1.WAV']; delete files['ROLAND/WAVE/001_1/001_1.WAV'];
  Object.assign(files, { 'ROLAND/WAVE/001_1/My loop.wav': w, 'ROLAND/WAVE/001_1/z.wav': w, 'ROLAND/WAVE/100_1/a.wav': w, 'ROLAND/WAVE/TEMP/a.wav': w });
  const dir = memoryDir('D', files), g = app(); C.setDrive(g, await C.openFolder(dir)); const dr = C.driveOf(g); assert.equal(dr.wavs.size, 3);
  await C.setLoop(g, 0, 0, await C.prepare(wav(88200)), 1); assert.deepEqual(dr.wavs.get('0_0').map(([n]) => n), ['My loop.wav']); await C.putBack(g); assert.equal(dr.wavs.get('0_0').length, 2);
  await assert.rejects(C.openFolder(memoryDir('X', { 'a/b.txt': new Uint8Array(1) })), /MEMORY\.RC0/); await assert.rejects(C.openFolder(memoryDir('ROLAND', { 'DATA/MEMORY.RC0': F.encode('<x>') })), /not from an RC-505/);
});

test('library: exact between RC-505s, effects from other units', () => {
  const d = _test.demoMemory(1), c = toCommon(d); assert.deepEqual([c.effects.modulation.type, c.effects.delay.ms, c.effects.reverb.seconds], ['Phaser', 200, 2.7]); assert.deepEqual(fromCommon(c).data, bare(d));
  assert.equal(fact(fromCommon(toCommon(_test.demoMemory(0))).data, 0, 'WavLen'), 0, 'no loop travels');
  const { data, report } = fromCommon({ model: 1, kind: 'effect', name: 'From afar', effects: { modulation: { type: 'Chorus', rate: 0.3, depth: 0.6, level: 0.5 }, delay: { type: 'Delay', ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Hall', seconds: 3, level: 0.4 }, eq: { bands: [] } } });
  const back = toCommon(data); assert.equal(back.effects.reverb.seconds, 3); assert.equal(back.effects.delay.ms, 350); assert.equal(back.effects.modulation, undefined); assert.ok(report.dropped.some((x) => /Chorus/.test(x)) && report.dropped.includes('EQ'));
  const two = toCommon(fromCommon({ kind: 'patch', effects: { modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 0.5 }, distortion: { drive: 0.7, level: 0.5 }, reverb: { seconds: 1, level: 0.4 } } }).data); assert.deepEqual([two.effects.modulation.rate, two.effects.distortion.drive, two.effects.reverb.seconds], [0.3, 0.7, 1]);
  assert.equal(fromCommon({}).data.length, F.MEM.size);
});

test('definition and simulator', () => {
  const s = simulate(); assert.deepEqual(s.handle([0xc0, 5]), []); assert.equal(s.state.memory, 5); assert.deepEqual(s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0].slice(6, 8), def.identity.family);
});
