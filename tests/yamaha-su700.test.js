// Yamaha SU700 editor (js/devices/defs/yamaha-su700*.js): the live values, the demo unit, the translator, song files, samples as WAV files both
// ways, scenes, notes, and disks alone and in sets. All data is made here. The checks against the unit's own OS: yamaha-su700-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-su700.js';
import * as L from '../js/devices/defs/yamaha-su700-live.js';
import * as F from '../js/devices/defs/yamaha-su700-files.js';
import * as P from '../js/devices/defs/yamaha-su700-params.js';
import * as S from '../js/devices/defs/yamaha-su700-samples.js';
import * as W from '../js/devices/defs/yamaha-su700-work.js';
import { tone, volume, sameSample, filesOf } from './helpers/yamaha-su700-volume.js';

const obj = def.objects[0], bytes = (x) => Array.from(x);
const read = (images) => filesOf(images.map((x) => x.bytes));

test('SU700: Send all sets the demo unit as the page, and only controllers of the song go out', () => {
  const d = obj.init();
  for (let i = 0; i < d.length; i++) if (i >= L.COUNT) d[i] = (i * 37) & 127;
  const sim = def.simulate(), msgs = obj.sendAll.build(d);
  assert.equal(msgs.length, 16 * 7, 'a new song has numbers for seven values');
  for (const m of msgs) { assert.equal(def.neverSend(m), null); assert.deepEqual(sim.handle(m), []); }
  for (let c = 0; c < 16; c++) for (let i = 0; i < L.COUNT; i++) assert.equal(sim.state.channels[L.at(c, i)], d[i] ? d[L.at(c, i)] : obj.init()[L.at(c, i)]);
  assert.deepEqual(bytes(obj.fromSyx(msgs)), bytes(sim.state.channels));
  d.set(Array.from({ length: 17 }, (_, i) => 20 + i));
  assert.equal(obj.sendAll.build(d).length, 16 * 17);
  assert.deepEqual(L.sendParam(L.PARAMS.find((p) => p.key === 'c4_12'), null, d), [[0xb4, 32, d[L.at(4, 12)]]]);
  assert.deepEqual(L.sendParam(L.PARAMS.find((p) => p.key === 'n3'), null, d), [], 'a number is a setting of the page');
});

test('SU700: the message of its test program never goes out', () => {
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x5a, 0x77, 1, 0xf7]), /Factory Set/);
  assert.equal(def.neverSend([0x90, 60, 100]), null);
});

test('SU700: translator, there and back', () => {
  const d = obj.init();
  for (let i = L.COUNT; i < d.length; i++) d[i] = (i * 11) & 127;
  assert.deepEqual(bytes(obj.fromCommon(obj.toCommon(d), obj.init()).data), bytes(d));
  const c = obj.toCommon(d); delete c.extra;
  const back = obj.fromCommon(c, obj.init()).data;
  for (let ch = 0; ch < 16; ch++) for (const i of [0, 1, 3, 4, 12, 13]) assert.ok(Math.abs(back[L.at(ch, i)] - d[L.at(ch, i)]) <= 1, `${ch} ${i}`);
});

test('SU700: samples: the file, a WAV file, and the same file again', async () => {
  for (const s of [tone(88200), tone(9001), tone(30003, { ch: 2 }), tone(20001, { bits: 8, rate: 22050 }), tone(20003, { ch: 2, bits: 8, rate: 16000 }), tone(5000, { rate: 32000 })]) {
    s.name = 'A B+#-1'; s.start = 7; s.end = s.channels[0].length - 9;
    const file = S.writeSample(s);
    assert.equal(file.length, S.sizeOf(s));
    // bytes the unit leaves behind the sound and in the head must survive too
    file[0x1f0] = 0x5a; if ((s.channels[0].length * s.bits / 8) % 512) file[file.length - 1] = 0xa5;
    const got = S.readSample(file);
    sameSample(got, s);
    assert.equal(Buffer.compare(S.writeSample(got), file), 0, 'the file');
    const wav = S.toWav(got), again = await S.fromAudio(wav, 'other name');
    assert.equal(again.own, true); assert.equal(Buffer.compare(S.writeSample(again.sample), file), 0, 'through WAV');
  }
});

test('SU700: a WAV file from elsewhere, or one that was changed, becomes a new sample', async () => {
  const s = tone(4410), wav = S.toWav({ ...s, sides: S.readSample(S.writeSample(s)).sides });
  const cut = wav.slice(); cut[44 + 200] ^= 0x40;
  const changed = await S.fromAudio(cut, 'x');
  assert.notEqual(changed.sample.channels[0][100], s.channels[0][100], 'the changed sound counts');
  const plain = wav.slice(0, 44 + 8820); new DataView(plain.buffer).setUint32(4, plain.length - 8, true);
  const got = await S.fromAudio(plain, 'loop_ä 120 bpm.wav');
  assert.equal(got.own, false); assert.equal(got.sample.name, 'LOOP 120'); assert.deepEqual(bytes(got.sample.channels[0]), bytes(s.channels[0]));
  assert.equal(got.sample.end, 4405);
});

test('SU700: the beats and the tempo of a loop', () => {
  assert.deepEqual(S.findLoop(88200, 44100), { beats: 4, tempo: 1200 });
  assert.equal(S.findLoop(40, 44100), null);
  for (const bpm of [81, 100, 125, 140, 160]) { const got = S.findLoop(Math.round((44100 * 60 * 8) / bpm), 44100); assert.ok([bpm, bpm / 2, bpm * 2].some((x) => Math.abs(got.tempo / 10 - x) < 0.3), `${bpm}: ${got.tempo}`); }
});

test('SU700: a song written and read is the same, and each field keeps its value', () => {
  const ws = volume(), item = ws.songs[2], raw = F.writeSong(item.song), again = F.readSong(raw);
  assert.equal(Buffer.compare(F.writeSong(again), raw), 0);
  assert.deepEqual(again.used, item.song.used);
  assert.deepEqual(again.seq.map((x) => [x.type, x.track, x.events]), item.song.seq.map((x) => [x.type, x.track, x.events]));
  for (const p of P.PARAMS) {
    if (!F.V[p.key]) continue;
    const o = p.options?.map((x) => x[0]) ?? [p.min, Math.ceil((p.min + p.max) / 2) + 0, p.max];
    for (const v of o) { W.setValue(item, 0, 8, p.key, v); assert.equal(W.valueOf(item, 0, 8, p.key), v, p.key); }
  }
  assert.throws(() => F.readSong(raw.slice(0, 900)));
});

test('SU700: every effect keeps to its lists', () => {
  assert.equal(W.EFFECTS.length, 43);
  for (const [name, label, start, params] of W.EFFECTS) {
    assert.ok(name && label, name);
    params.forEach((p, i) => { assert.ok(start[i] >= p[2] && start[i] <= p[3], `${name} ${p[0]}`); for (let v = p[2]; v <= p[3]; v++) assert.ok(P.effectText(p, v)?.length, `${name} ${p[0]} ${v}`); });
  }
});

test('SU700: scenes, notes, time signatures and markers', () => {
  const item = volume().songs[2];
  assert.ok(W.hasScene(item, 3)); W.copyScene(item, 3, 5); W.deleteScene(item, 3);
  assert.ok(!W.hasScene(item, 3) && W.hasScene(item, 5)); assert.equal(W.valueOf(item, 5, 8, 'pitch'), -20);
  const list = W.notesList(item, 8), notes = [{ at: 0, long: 100, velocity: 1 }, { at: 900, long: 300, velocity: 127 }, { at: 1500, long: 1, velocity: 64 }];
  W.setNotes(item, list, notes);
  assert.deepEqual(W.notesOf(W.notesList(item, 8)), notes);
  W.setMeters(item, [{ pos: 32, beats: 3 }, { pos: 56, beats: 2 }]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((m) => W.measureStart(item, m)), [0, 16, 32, 44, 56, 64]);
  for (const pos of [0, 15, 31, 32, 43, 44, 55, 56, 63, 64]) { const p = W.placeOf(item, pos); assert.equal(W.measureStart(item, p.measure) + p.beat * 4 + p.sixteenth, pos); }
  W.setMarker(item, 0, 48); assert.equal(W.markerOf(item, 0), 48); W.setMarker(item, 0, null); assert.equal(W.markerOf(item, 0), null);
});

test('SU700: the note editors change a track and nothing else', () => {
  const item = volume().songs[2];
  for (const g of W.noteGroups(item)) {
    const before = Buffer.from(F.writeSong(item.song)), p = W.groupPattern(item, g);
    W.keepGroup(item, g, p);
    assert.equal(Buffer.compare(Buffer.from(F.writeSong(item.song)), before), 0, 'unchanged');
    p.events.push({ part: p.parts[0].key, tick: 3000, note: W.NOTE, vel: 55, gate: 256 });
    W.keepGroup(item, g, p);
    assert.ok(W.notesOf(W.notesList(item, g.tracks[0])).some((n) => n.at === 3000 && n.velocity === 55 && n.long === 256));
  }
  const midi = W.toMidi(item);
  assert.ok(midi.tracks.length > 1);
  for (const t of midi.tracks) for (const [i, e] of t.events.entries()) assert.ok(Number.isInteger(e.tick) && (!i || e.tick >= t.events[i - 1].tick));
});

test('SU700: a disk image holds the songs, and is the same again when saved', async () => {
  const ws = volume(), [im] = W.images(ws), files = await read([im]);
  assert.equal(im.bytes.length, 1474560); assert.equal(F.tag(im.bytes, 0x1f0, 8), 'SU700_00');
  assert.ok(W.isDisk(files));
  const { ws: got, report } = W.readDisk(files);
  assert.deepEqual(report, []);
  for (const t of W.usedTracks(ws.songs[2])) sameSample(got.songs[2].samples[t], ws.songs[2].samples[t]);
  const a = W.volumeFiles(ws), b = W.volumeFiles(got);
  assert.deepEqual(b.map((f) => f.name), a.map((f) => f.name));
  a.forEach((f, i) => assert.equal(Buffer.compare(Buffer.from(f.bytes), Buffer.from(b[i].bytes)), 0, f.name));
  const gone = W.readDisk(files.filter((f) => !/BEAT/.test(f.name)));
  assert.match(gone.report.join(), /BEAT\.SSP is missing/);
});

test('SU700: songs that need more than one floppy become a set, and a missing disk is named', async () => {
  const ws = volume(), item = ws.songs[2];
  W.putSample(ws, item, 30, { ...tone(700001), name: 'LONG1' }); W.putSample(ws, item, 31, { ...tone(300000, { ch: 2 }), name: 'LONG2' });
  const imgs = W.images(ws);
  assert.deepEqual(imgs.map((x) => F.tag(x.bytes, 0x1f0, 8)), ['SU700_01', 'SU700_02', 'SU700E03']);
  const { ws: got, report } = W.readDisk(await read(imgs));
  assert.deepEqual(report, []);
  for (const t of W.usedTracks(item)) sameSample(got.songs[2].samples[t], item.samples[t]);
  const two = await read(imgs.slice(0, 2)), odd = await read([imgs[0], imgs[2]]);
  assert.throws(() => W.readDisk(two), /needs disk 3/);
  assert.throws(() => W.readDisk(odd), /Disk 2 of the set is missing/);
});

test('SU700: songs of two disks together get free numbers and names', () => {
  const ws = volume(), { added, report } = W.addSongs(ws, volume());
  assert.equal(added.length, 1); assert.notEqual(added[0].no, 2); assert.ok(report.length > 1);
  const names = W.volumeFiles(ws).map((f) => f.name);
  assert.equal(new Set(names).size, names.length);
  assert.equal(W.songsOf(ws).length, 2); W.copySong(ws, added[0]); assert.equal(W.songsOf(ws).length, 3);
  W.clearTrack(added[0], 8); assert.ok(!W.usedTracks(added[0]).includes(8));
  assert.doesNotThrow(() => W.readDisk(W.volumeFiles(ws)));
});
