// Yamaha QY700: the songs and styles open in the editor, their groove patterns and MIDI files.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as S from '../js/devices/defs/yamaha-qy700-setup.js';
import * as X from '../js/devices/defs/yamaha-qy700-xg.js';
import * as W from '../js/devices/defs/yamaha-qy700-work.js';
import * as MF from '../js/devices/defs/yamaha-qy700-smf.js';

const EVENTS = [{ tick: 0, program: 5, flag: 1, bank: [0, 3] }, { tick: 0, note: 60, vel: 100, gate: 200 }, { tick: 0, note: 64, vel: 90, gate: 960 }, { tick: 100, ctl: 7, value: 33 },
  { tick: 200, bend: -300 }, { tick: 201, touch: 9 }, { tick: 202, polyTouch: 60, value: 12 }, { tick: 203, param: 'nrpn', flags: 0x21, lsb: 8, msb: 1, dataLsb: 0, dataMsb: 70 },
  { tick: 204, sysex: [0xf0, 0x43, 0x10, 0x4c, 2, 1, 0, 1, 0, 0xf7] }, { tick: 5000, note: 67, vel: 1, gate: 10 }];
function song() {
  const s = W.emptySong(2);
  S.setField(s.setup, S.SONG_FIELDS.name, 0, 'TEST');
  s.tracks[0] = F.writeTrack({ events: EVENTS, length: 5000 });
  s.tracks[17] = F.writeTrack({ events: [{ tick: 480, note: 38, vel: 80, gate: 0 }], length: 9000 });
  s.tracks[F.TEMPO_TRACK] = F.writeTrack({ events: [{ tick: 960, tempo: 99.9 }], length: 960 });
  s.tracks[F.METER_TRACK] = F.writeMeters({ items: [{ measure: 0, meter: 0x14 }, { measure: 2, meter: 0x1c }], measures: 3 });
  s.tracks[F.CHORD_TRACK] = F.writeChords({ items: Array.from({ length: 28 }, (_, i) => ({ beat: i + 1, push: i % 5, root: i % 12, type: i, bass: i % 2 ? i % 12 : F.NO_BASS, bassType: i % 2 ? i : F.NO_BASS_CHORD })), beats: 29 });
  return s;
}

test('a song through the groove pattern: the same tracks back, and an edit writes one track only', () => {
  const s = song(), before = s.tracks.map((t) => Array.from(t));
  const p = W.songPattern(s);
  assert.equal(p.parts.length, 32);
  assert.deepEqual(p.timeSig, [3, 4]);
  assert.equal(p.length % (3 * 480), 0);
  // everything as a changed copy: written again to the same bytes
  W.keepSongPattern(s, { ...p, events: p.events.map((e) => ({ ...e })) });
  assert.deepEqual(s.tracks.map((t) => Array.from(t)), before);
  const q = W.songPattern(s);
  const keep = s.tracks[17];
  W.keepSongPattern(s, { ...q, tempo: 87.5, parts: q.parts.map((x, i) => (i === 4 ? { ...x, mute: true } : x)), events: [...q.events.filter((e) => !(e.part === 't0' && e.note === 67)), { part: 't3', tick: 7, note: 50, vel: 60, gate: 30 }] });
  assert.equal(s.tracks[17], keep);
  assert.deepEqual(F.readTrack(s.tracks[3]).events, [{ tick: 7, note: 50, vel: 60, gate: 30 }]);
  assert.ok(!F.readTrack(s.tracks[0]).events.some((e) => e.note === 67));
  assert.equal(S.getField(s.setup, S.SONG_FIELDS.tempo), 875);
  assert.equal(S.getField(s.setup, S.SONG_FIELDS.mutes), 16);
});

test('a song as a MIDI file and back', () => {
  const s = song();
  const { bytes } = W.songToMidi(s);
  const { song: b, report } = W.songFromMidi(bytes, 4);
  assert.deepEqual(report, []);
  assert.equal(b.no, 4);
  assert.equal(W.nameOf('songs', b), 'TEST');
  assert.deepEqual(F.readTrack(b.tracks[0]).events.filter((e) => e.note === undefined), EVENTS.filter((e) => e.note === undefined));
  assert.deepEqual(F.readTrack(b.tracks[0]).events.filter((e) => e.note !== undefined), EVENTS.filter((e) => e.note !== undefined));
  // the second track of the file is track 2 here: the unit's own files lose empty tracks the same way
  assert.equal(F.readTrack(b.tracks[1]).events[0].note, 38);
  assert.deepEqual(F.readTrack(b.tracks[F.TEMPO_TRACK]).events, [{ tick: 0, tempo: 120 }, { tick: 960, tempo: 99.9 }]);
  assert.deepEqual(W.readMeterTrack(b).items, W.readMeterTrack(s).items);
  assert.deepEqual(W.readChordTrack(b).items, W.readChordTrack(s).items);
});

test('MIDI files that do not fit are reported', () => {
  const tr = (name, channel, events) => ({ name, channel, events, length: 0 });
  const many = MF.writeMidi({ tempo: 400, tracks: Array.from({ length: 35 }, (_, i) => tr(`T${i}`, i % 16, [{ tick: 0, note: 60, vel: 1, gate: 10 }])) });
  const { song: s, report } = W.songFromMidi(many, 0, 'NAME');
  assert.equal(S.getField(s.setup, S.SONG_FIELDS.tempo), 3000);
  assert.equal(report.length, 2);
  assert.throws(() => W.songFromMidi(MF.writeMidi({ tracks: [] }), 0));
  assert.throws(() => MF.readMidi(new Uint8Array(20)));
});

test('a style: phrases in its sections, its length, a user phrase and its MIDI file', () => {
  const st = W.emptyStyle(0);
  W.setCell(st, 1, 0, 0, 5); W.setCell(st, 1, 0, 3, 'rest'); W.setCell(st, 1, 2, 2, { user: 7 });
  assert.deepEqual(W.readSection(st, 1).tracks[0], { measures: 4, items: [{ measure: 0, phrase: 5 }, { measure: 3, phrase: 'rest' }] });
  assert.deepEqual(W.phraseUses(st, 7), ['B']);
  W.setSectionLength(st, 1, 3);
  assert.deepEqual(W.readSection(st, 1).tracks[0], { measures: 3, items: [{ measure: 0, phrase: 5 }] });
  W.setCell(st, 1, 0, 0, null); W.setCell(st, 1, 2, 2, null);
  assert.equal(st.sections[1].length, 0);
  const ph = { ...W.newPhrase(st, { name: 'My phrase', measures: 2 }), bank: [127, 0], type: 3, events: [{ tick: 0, note: 36, vel: 100, gate: 60 }, { tick: 1920, note: 38, vel: 90, gate: 60 }] };
  W.setPhrase(st, 7, ph);
  const p = W.phrasePattern(W.userPhrase(st, 7));
  assert.equal(p.parts[0].kind, 'drum');
  assert.deepEqual(W.phraseFromPattern(W.userPhrase(st, 7), p), W.userPhrase(st, 7));
  assert.equal(W.phraseFromPattern(ph, { ...p, length: 1920 }).events.length, 1);
  const m = MF.readMidi(W.phraseToMidi(ph));
  const r = W.phraseFromMidi(m, m.tracks[0], W.newPhrase(st));
  assert.deepEqual([r.phrase.events, r.phrase.bank, r.phrase.measures, r.phrase.type], [ph.events, ph.bank, 2, 3]);
});

test('the workspace as a .Q7A: numbers, pattern tracks that follow a style, settings', () => {
  const ws = W.newWork();
  const s = song();
  s.tracks[F.PATTERN_TRACK] = F.writePatterns({ items: [{ measure: 0, style: 0, section: 1 }, { measure: 4, section: 3 }], measures: 8 });
  W.put(ws, 'songs', s); W.put(ws, 'styles', W.emptyStyle(0)); W.put(ws, 'styles', W.emptyStyle(3));
  assert.equal(W.freeNo(ws, 'songs'), 0);
  assert.equal(W.freeNo(ws, 'styles'), 1);
  W.renumber(ws, 'styles', 0, 3);
  assert.deepEqual(W.readPatternTrack(s).items, [{ measure: 0, style: 3, section: 1 }, { measure: 4, section: 3 }]);
  const b = F.readFile(W.saveAll(ws));
  assert.deepEqual([b.songs.length, b.styles.length, b.settings[10], b.settings.length], [1, 2, 3, 112]);
  assert.deepEqual(b.songs[0].setup, s.setup);
  assert.equal(W.memoryUse(ws).blocks, F.blocksUsed(b));
});

test('a song\'s sounds as the live pages\' data and back', () => {
  const s = W.emptySong(0);
  assert.equal(W.songSounds(s).parts[9 * 128 + 1], 127);
  const parts = X.partsInit(), drums = X.drumsInit(), effects = X.effectsInit();
  parts[3 * 128 + 0x0b] = 55; parts[2 * 128 + 9] = 7; parts[2 * 128 + 10] = 9; drums[X.drumAt(1, 40, 2)] = 11;
  effects[0x40] = 5; effects[0x41] = 0; effects[0x42] = 12; effects[0x43] = 34;
  const { lost } = W.setSongSounds(s, { parts, effects, drums });
  assert.deepEqual(lost, []);
  const b = W.songSounds(s);
  assert.deepEqual(Array.from(b.parts), Array.from(parts));
  assert.deepEqual(Array.from(b.drums), Array.from(drums));
  assert.deepEqual(Array.from(b.effects), Array.from(effects));
  W.setPartVoice(s, 0, 127, 0, 77);
  assert.deepEqual([W.partVoice(s, 0), W.songSounds(s).parts[7]], [{ msb: 127, lsb: 0, pgm: 0 }, 1]);
});

test('disk names are DOS names and free', () => {
  assert.equal(W.diskName('My Song 1!', 'Q7S', []), 'MYSONG1.Q7S');
  assert.equal(W.diskName('My Song 123', 'Q7S', ['MYSONG12.Q7S']), 'MYSONG11.Q7S');
  assert.equal(W.diskName('***', 'MID'), 'QY700.MID');
});
