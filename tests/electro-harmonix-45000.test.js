// Electro-Harmonix 45000: the files of its card, the loops in memory, its MIDI. The same rules ran against its own program (tools/ehx/check_45000.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { PARAMS } from '../js/devices/defs/electro-harmonix-45000.js';
import * as F from '../js/devices/defs/electro-harmonix-45000-files.js';
import * as C from '../js/devices/defs/electro-harmonix-45000-card.js';
import * as M from '../js/devices/defs/electro-harmonix-45000-midi.js';
import { memoryDir } from '../js/core/sample/folder.js';
import { wavBytes, readAudio, probe } from '../js/core/sample/file.js';

const upTo = (n) => Array.from({ length: n }, (_, i) => i), text = (s) => new TextEncoder().encode(s), { O } = F, ctx = { channel: 4 };
const app = () => { const g = { objectData: {}, setObjectData(k, d) { g.objectData[k] = d; }, emit() {}, on: () => () => {} }; return g; };
const open = async () => { const g = app(); C.setCard(g, await C.demoCard()); return g; };
const wav = (frames, channels = 1, rate = 44100, bits = 16) => ({ name: 'a.wav', bytes: wavBytes({ channels: upTo(channels).map((c) => Float32Array.from({ length: frames }, (_, i) => Math.round(9000 * Math.sin(i / (20 + c))) / 32768)), rate, bits }) });
const read = (s) => { const { data, known } = F.readText(text(s)); return [known, F.getTempo(data), ...data.subarray(4)]; };

test('TEMPO.TXT as the unit reads it', () => { // each line gave the same in the unit's own reader
  assert.deepEqual(read('Record:\r\n  Tempo=  97.25000 bpm (Min 59)\r\n  QUANTISE= On  (Off or On)\r\n  STEREO= Off\r\nLast Play:\r\n  TEMPO POT=   5 (0 to 127)\r\n  OCTAVE= On\r\n  REVERSE= Off'), [true, 9725000, 5, 1, 0, 1, 0]);
  assert.deepEqual(read('A=100'), [true, 10000000, 255, 0, 0, 0, 0]); assert.deepEqual(read('A=100 Q=On S=on P=200 O=ON R=oN'), [true, 10000000, 127, 1, 1, 1, 1]); assert.deepEqual(read('A= 100 Q= 1 S= yes P= O= On'), [true, 10000000, 255, 0, 0, 1, 0]);
  for (const s of ['', 'A= 58.99999', 'A= 300.01', 'A= x Q= On', 'A==100 Q=On']) assert.deepEqual(read(s), [false, 12000000, 255, 0, 0, 0, 0], s);
  const d = F.makeData(9999999); Object.assign(d, { [O.pot]: 64, [O.stereo]: 1, [O.reverse]: 1 }); const b = F.writeText(d); assert.equal(b.length, 512); assert.deepEqual(F.readText(b).data, d); d[O.pot] = F.AUTO; assert.deepEqual(F.readText(F.writeText(d)).data, d);
});

test('the speed of playing', () => { // from the unit's own calculation
  for (const [v, tempo, k] of [[54, 59, 10], [107, 59, 20], [11, 139.32523, -13], [127, 300, -4], [45, 120, -4], [63, 120, 0], [64, 120, 0], [0, 116.42381, -11]]) assert.equal(F.semitones(v, tempo) + 0, k, `${v} ${tempo}`);
  const d = F.makeData(); assert.equal(F.playTempo(d), 12000000); d[O.octave] = 1; assert.equal(F.playTempo(d), 6000000); d[O.octave] = 0; d[O.pot] = 127; assert.equal(F.playTempo(d), 24000000);
  assert.equal(F.likelyBeats(88200), 4); assert.equal(F.likelyBeats(176400), 8); assert.deepEqual(F.beatsList(22050), [1, 2]); assert.equal(F.beatsTempo(176400, 8), 12000000);
});

test('which WAV files it takes', async () => {
  const why = (f, t) => F.problemOf(F.wavHead(f.bytes), t); assert.equal(why(wav(30000), 0), ''); assert.equal(why(wav(30000, 2), F.MIX), '');
  assert.deepEqual([why(wav(3000, 2), 1), why(wav(3000), F.MIX), why(wav(3000, 1, 48000), 0), why(wav(3000, 1, 44100, 24), 0), F.problemOf(null, 0)], ['not mono', 'not stereo', 'not 44.1 kHz', 'not 16-bit', 'not a WAV file it can read']);
  const w = wav(30000).bytes, odd = new Uint8Array(w.length + 110); odd.set(w.subarray(0, 12)); odd.set(text('LIST'), 12); odd[16] = 101; odd.set(w.subarray(12), 122); assert.match(why({ bytes: odd }, 0), /odd length/);
  const b = F.wavOf(F.samplesOf(w, 0), 0, 30000); assert.deepEqual(b, w, 'the same samples give the same file'); const p = await probe(new Blob([F.wavOf(new Uint8Array(0), F.MIX, 22016)])); assert.deepEqual([p.channels, p.rate, p.bits, p.frames], [2, 44100, 16, 22016]);
  assert.equal(F.loopFrames([30001, 25001, 40000]), 25000);
});

test('the card: open, settings, put back', async () => {
  const g = await open(), c = C.cardOf(g); assert.deepEqual(c.list.map((x, k) => (x ? k : null)).filter((x) => x !== null), [0, 1]); assert.deepEqual([c.list[1].frames, c.list[1].problem, c.list[1].known], [176400, '', true]);
  C.openLoop(g, 1); const d = Uint8Array.from(g.objectData.loop); assert.deepEqual([F.getTempo(d), d[O.pot], d[O.octave]], [9600000, 32, 1]); F.putTempo(d, 10050000); d[O.pot] = F.AUTO; await C.saveLoop(g, 1, d); assert.deepEqual(c.list[1].data, d); assert.equal(F.tempoText(F.getTempo(g.objectData.loop), 2), '100.5');
  assert.equal(await C.putBack(g), 'The settings of Loop 01'); assert.equal(F.getTempo(g.objectData.loop), 9600000); assert.equal(await C.putBack(g), null); await assert.rejects(C.saveLoop(g, 9, d), /no tracks/);
  const asked = []; assert.equal(await C.openFolder(memoryDir('Docs', { 'a.txt': text('x') }), { confirm: async (...a) => { asked.push(a[0]); return false; } }), null); assert.equal(asked.length, 1); await assert.rejects(C.openFolder(memoryDir('LOOP05', {})), /one loop/);
});

test('tracks: new loop, replace, lengths, copy, remove, repair', async () => {
  const g = await open(), c = C.cardOf(g), len = async (k) => Promise.all(upTo(5).map(async (t) => (await probe(new Blob([await C.trackBytes(g, k, t)]))).frames));
  const a = await C.prepare(wav(88201, 2), 1); assert.equal(a.frames, 88201); await C.newLoop(g, 7, 1, a, F.beatsTempo(88201, 4)); assert.deepEqual(await len(7), upTo(5).map(() => 88202)); assert.deepEqual([c.list[7].problem, c.list[7].known, c.open], ['', true, 7]);
  await C.setTrack(g, 7, 4, (await C.prepare(wav(30000), F.MIX)).samples); assert.deepEqual(await len(7), upTo(5).map(() => 88202), 'filled with silence'); const was = await C.trackBytes(g, 7, 1);
  await C.setTrack(g, 7, 0, (await C.prepare(wav(40000), 0)).samples, 40000); assert.deepEqual(await len(7), upTo(5).map(() => 40000)); assert.deepEqual((await C.trackBytes(g, 7, 1)).subarray(44), was.subarray(44, 44 + 80000), 'cut, not changed'); await C.putBack(g); assert.deepEqual(await C.trackBytes(g, 7, 1), was);
  const short = await C.prepare(wav(5000), 0); await C.newLoop(g, 8, 0, short, 12000000); assert.equal(c.list[8].frames, 22016); await C.setTrack(g, 8, 0, null); assert.ok(readAudio(await C.trackBytes(g, 8, 0)).channels[0].every((x) => x === 0));
  await C.copyLoop(g, 7, 9); assert.deepEqual(await C.trackBytes(g, 9, 1), was); assert.deepEqual(c.list[9].data, c.list[7].data); await C.removeLoop(g, 9); assert.equal(c.list[9], null); await C.putBack(g); assert.deepEqual(await C.trackBytes(g, 9, 1), was);
  const two = app(); C.setCard(two, await C.openFolder(memoryDir('Card', { 'LOOP03/track1.wav': wav(50000, 2, 48000).bytes, 'LOOP03/TRACKM.WAV': wav(30000).bytes, 'LOOP03/TRACK2.WAV': text('no sound') }))); const k = C.cardOf(two); assert.match(k.list[3].problem, /^Track 1: not .*4 more$/);
  await assert.rejects(C.setTrack(two, 3, 0, null), /repair/); assert.match(await C.repairLoop(two, 3), /Track 2/); assert.deepEqual([k.list[3].problem, k.list[3].known, k.list[3].frames], ['', true, 45938]);
});

test('MIDI: faders, buttons, names, pauses', () => {
  const at = (key) => M.remote.params.find((p) => p.key === key), sent = (key, v) => at(key).send(v, ctx); assert.deepEqual([sent('loop', 99), sent('tempo', 64), sent('omni', 0), sent('pan4', 127), sent('click', 1), sent('loop', M._test.UNKNOWN)], [[[0xc4, 99]], [[0xb4, 26, 64]], [[0xb4, 124, 0]], [[0xb4, 31, 127]], [[0xb4, 9, 1]], []]);
  assert.deepEqual(['L10', 'r 5', 'center', '-3', '?'].map(M._test.PAN.parse), [54, 69, 64, 61, null]); assert.equal(M._test.TEMPO.parse('120 BPM'), 63); assert.equal(M.bpm(127), '240.0 BPM');
  const unit = M.simulate({ channel: 4 }), d = M.remote.init(); at('level2').set(d, 80); at('loop').set(d, 12); for (const b of M.remote.sendAll.build(d, ctx)) unit.handle(b); assert.deepEqual([unit.state.loop, unit.state.faders], [12, { 22: 80 }]); unit.handle([0xb0, 22, 1]); assert.equal(unit.state.faders[22], 80, 'another channel');
  assert.deepEqual([[0xb4, 104, 127], [0xc4, 5], [0xc4, 101], [0xb4, 27, 0], [0xb4, 7, 1]].map(M.describe), ['45000 Play', '45000 loop 05', '45000 mute track 1', '45000 pan dry out: L64', null]);
  assert.deepEqual([[0xb0, 102, 127], [0xb0, 113, 127], [0xc0, 106], [0xc0, 101], [0xc0, 5], [0xb0, 20, 127]].map(def.gapAfter), [350, 0, 350, 0, 0, 0]); assert.equal(new Set([...M.BUTTONS, ...M.SELECT, ...M.MUTES].map(([n, name]) => `${n}${name}`)).size, 25);
});

test('the page of a loop', () => {
  const d = F.makeData(), at = (k) => PARAMS.find((p) => p.key === k); at('tempo').set(d, at('tempo').parse('97,25')); assert.equal(at('tempo').format(at('tempo').get(d)), '97.25'); assert.equal(at('tempo').format(12000000), '120'); assert.equal(at('pot').options.length, 129); assert.equal(at('plays').format(at('plays').get(d)), '97.25');
  assert.ok(def.objects.every((o) => o.mainlib === false), 'no sounds for the Head Library'); for (const k of def.unitSetup) assert.ok(k.where.length <= 90 && k.more.length <= 170);
});
