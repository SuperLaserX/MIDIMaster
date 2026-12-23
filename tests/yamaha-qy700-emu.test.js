// The QY700 editor against the unit's own operating system (v1.10) run in an SH-1 interpreter (re/yamaha/qy700/emu, not in git:
// skipped without it). Not a check on hardware: the XG messages were also checked on a unit (2026-12-22), the disk files and
// images only here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as S from '../js/devices/defs/yamaha-qy700-setup.js';
import * as X from '../js/devices/defs/yamaha-qy700-xg.js';
import * as W from '../js/devices/defs/yamaha-qy700-work.js';
import * as MF from '../js/devices/defs/yamaha-qy700-smf.js';

const DIR = new URL('../re/yamaha/qy700/', import.meta.url);
const here = fs.existsSync(new URL('work/main.bin', DIR)) && fs.existsSync(new URL('emu/simcheck.mjs', DIR));
const opt = { skip: here ? false : 'firmware not present', timeout: 300000 };
const load = (f) => import(new URL(`emu/${f}`, DIR).href);

test('the simulator answers as the OS does (300 random changes, every block compared)', opt, async () => {
  const { check } = await load('simcheck.mjs');
  const lines = [];
  assert.equal(check(300, 7, (l) => lines.push(l)), 0, lines.join('\n'));
});

test('a song and a style written by the editor load in the OS and come back the same', opt, async () => {
  const { QY, disk, files } = await load('qy.mjs');
  const q0 = new QY(disk([], '1440')).init();
  q0.save(0xa00ba6c, 'S1.Q7S', 0); q0.save(0xa00bd76, 'P1.Q7P', 0);
  const empty = await files(q0.img);
  const song = F.readFile(new Uint8Array(empty['S1.Q7S']));
  const s = song.songs[0];
  s.tracks = s.tracks.map(() => new Uint8Array(0));
  s.tracks[0] = F.writeTrack({ length: 7680, events: [{ tick: 0, note: 60, vel: 100, gate: 100 }, { tick: 480, note: 64, vel: 90, gate: 5000 }, { tick: 7000, ctl: 7, value: 33 }] });
  s.tracks[F.TEMPO_TRACK] = F.writeTrack({ length: 7680, events: [{ tick: 0, tempo: 133.3 }] });
  s.tracks[F.PATTERN_TRACK] = F.writePatterns({ items: [{ measure: 0, style: 3, section: 2 }], measures: 4 });
  S.setField(s.setup, S.SONG_FIELDS.name, 0, 'EDITOR');
  const bytes = F.writeFile(song);
  const q = new QY(disk([{ name: 'S1.Q7S', bytes }], '1440')).init();
  assert.equal(q.load(0xa00a8f4, 'S1.Q7S', 0), 0);
  q.save(0xa00ba6c, 'S2.Q7S', 0);
  const back = F.readFile(new Uint8Array((await files(q.img))['S2.Q7S'])).songs[0];
  assert.equal(S.getField(back.setup, S.SONG_FIELDS.name), 'EDITOR');
  s.tracks.forEach((t, i) => assert.deepEqual(Array.from(back.tracks[i].slice(0, t.length)), Array.from(t), `track ${i}`));
});

test('the setup of a saved song holds the tone generator\'s settings where the editor looks for them', opt, async () => {
  const { QY, disk, files } = await load('qy.mjs');
  const q = new QY(disk([], '1440')).init(), c = q.c;
  const send = (m) => { m.forEach((v, i) => c.w8(0x907f800 + i, v)); c.call(0xa023b1e, [0x907f800, m.length, 0]); };
  c.hooks.set(0xa005c9c, () => 0); c.hooks.set(0xa005da2, () => 0);
  const ctx = { deviceId: 0 };
  // a value of its own for every part and drum parameter
  const parts = X.partsInit(), drums = X.drumsInit(), fx = X.effectsInit();
  for (let p = 0; p < 32; p++) for (const a of [0x0b, 0x0c, 0x0d, 0x0e, 0x11, 0x12, 0x13, 0x14, 0x15, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x68]) parts[p * 128 + a] = 1 + ((p * 3 + a) % 126);
  for (let i = 0; i < drums.length; i++) if (i % 16 < 8 || i % 16 > 10) drums[i] = (i * 5 + (i >> 4)) % 127;
  for (const [k, d] of [['parts', parts], ['effects', fx], ['drums', drums]]) for (const m of X.objectMessages(k, d, ctx)) send(m);
  const setup = q.ram(0x9071104, F.SONG_SETUP);
  for (let p = 0; p < 32; p++) for (const [a, at] of Object.entries(S.PART_AT)) if (Number(a) !== 9 && Number(a) !== 0) assert.equal(setup[at + p], parts[p * 128 + Number(a)], `part ${p + 1} ${Number(a).toString(16)}h`);
  for (let s = 0; s < 2; s++) for (let n = 0; n < 79; n++) for (const [a, at] of Object.entries(S.DRUM_AT)) assert.equal(setup[at + s * 79 + n], drums[X.drumAt(s, 13 + n, Number(a))], `drum ${s + 1} note ${13 + n} ${a}`);
  for (const [a, at] of Object.entries(S.EFFECT_AT)) assert.equal(setup[at], fx[Number(a)], `effect ${Number(a).toString(16)}h`);
  assert.ok(files);
  // the editor's own reading of a song's sounds gives the settings back (what a song does not hold aside)
  const back = W.songSounds({ setup });
  for (let p = 0; p < 32; p++) for (const a of Object.keys(S.PART_AT).map(Number)) if (a) assert.equal(back.parts[p * 128 + a], parts[p * 128 + a], `read part ${p + 1} ${a.toString(16)}h`);
  assert.deepEqual(Array.from(back.drums).filter((_, i) => S.DRUM_AT[i % 16] !== undefined), Array.from(drums).filter((_, i) => S.DRUM_AT[i % 16] !== undefined));
  assert.deepEqual(Array.from(back.effects), Array.from(fx));
});

// a song with every kind of event, for the MIDI files
function fullSong() {
  const s = W.emptySong(0), rnd = ((x) => () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)(5);
  S.setField(s.setup, S.SONG_FIELDS.name, 0, 'MIDI TEST');
  for (const t of [0, 1, 9, 20, 31]) {
    const ev = [{ tick: 0, program: 5 + t, flag: 1, bank: [0, 3] }, { tick: 1, param: 'rpn', flags: 0x20, lsb: 0, msb: 0, dataLsb: 0, dataMsb: 12 }, { tick: 2, param: 'nrpn', flags: 0x21, lsb: 8, msb: 1, dataLsb: 0, dataMsb: 70 },
      { tick: 3, bend: -300 }, { tick: 4, touch: 9 }, { tick: 5, polyTouch: 60, value: 12 }, { tick: 6, sysex: [0xf0, 0x43, 0x10, 0x4c, 2, 1, 0, 1, 0, 0xf7] }];
    // a pitch once at a time: a MIDI file cannot tell two of the same apart
    for (let tick = 10, k = 0; k < 120; k++) { ev.push(k % 6 ? { tick, note: 30 + (k % 60), vel: 1 + Math.floor(rnd() * 127), gate: 1 + Math.floor(rnd() * 3000) } : { tick, ctl: 7, value: Math.floor(rnd() * 128) }); tick += Math.floor(rnd() * 400); }
    s.tracks[t] = F.writeTrack({ events: ev, length: ev.at(-1).tick });
  }
  s.tracks[F.TEMPO_TRACK] = F.writeTrack({ events: [{ tick: 960, tempo: 99.9 }, { tick: 5000, tempo: 250 }], length: 5000 });
  s.tracks[F.METER_TRACK] = F.writeMeters({ items: [{ measure: 0, meter: 0x14 }, { measure: 2, meter: 0x32 }], measures: 3 });
  s.tracks[F.CHORD_TRACK] = F.writeChords({ items: Array.from({ length: 28 }, (_, i) => ({ beat: i + 1, push: i % 5, root: i % 12, type: i, bass: i % 2 ? i % 12 : F.NO_BASS, bassType: i % 2 ? i : F.NO_BASS_CHORD })), beats: 28 });
  return s;
}

test('MIDI files: the editor writes what the OS writes for the same song', opt, async () => {
  const { exp, dump } = await load('osmidi.mjs');
  const s = fullSong(), r = await exp(s);
  assert.deepEqual([r.r, r.e], [0, 0]);
  const list = (b) => dump(b).map((t) => t.filter((m) => !m.endsWith('ff 2f')).map((m) => (m.includes(':ff 03') ? m.replace(/( 20)+$/, '') : m)).sort());
  assert.deepEqual(list(W.songToMidi(s).bytes), list(r.mid));
});

test('MIDI files: the editor reads a file into the tracks the OS makes of it', opt, async () => {
  const { imp } = await load('osmidi.mjs');
  const s = fullSong();
  s.tracks[F.CHORD_TRACK] = F.writeChords({ items: W.readChordTrack(s).items.map((c) => ({ ...c, push: 0 })), beats: 28 });
  const { bytes } = W.songToMidi(s), os = await imp(bytes), me = W.songFromMidi(bytes, 0).song;
  assert.equal(os.e, 0);
  const sorted = (b) => F.readTrack(b).events.map((e) => JSON.stringify(e)).sort();
  for (let t = 0; t < 32; t++) assert.deepEqual(sorted(me.tracks[t]), sorted(os.song.tracks[t]), `track ${t + 1}`);
  assert.deepEqual(F.readTrack(me.tracks[F.TEMPO_TRACK]).events, F.readTrack(os.song.tracks[F.TEMPO_TRACK]).events);
  assert.deepEqual(W.readMeterTrack(me).items, W.readMeterTrack(os.song).items);
  assert.deepEqual(W.readChordTrack(me).items.map((c) => [c.beat, c.root, c.type, c.bass]), W.readChordTrack(os.song).items.map((c) => [c.beat, c.root, c.type, c.bass]));
  for (const k of ['name', 'tempo']) assert.equal(S.getField(me.setup, S.SONG_FIELDS[k]), S.getField(os.song.setup, S.SONG_FIELDS[k]));
  for (const k of ['trackNames', 'outA', 'outB', 'toTg']) for (let i = 0; i < 32; i++) assert.equal(S.getField(me.setup, S.SONG_FIELDS[k], i), S.getField(os.song.setup, S.SONG_FIELDS[k], i), `${k} ${i + 1}`);
});

test('a .Q7A made in the editor from nothing loads in the OS and is saved back the same', opt, async () => {
  const { QY, disk, files } = await load('qy.mjs');
  const ws = W.newWork(), song = fullSong(), st = W.emptyStyle(4);
  song.no = 6;
  S.setField(st.setup, S.STYLE_FIELDS.name, 0, 'EDSTYLE');
  W.setPhrase(st, 98, { ...W.newPhrase(st, { name: 'Mine', measures: 3 }), events: [{ tick: 5, note: 60, vel: 100, gate: 60 }] });
  W.setCell(st, 0, 0, 0, 12); W.setCell(st, 0, 0, 2, 'rest'); W.setCell(st, 0, 15, 1, { user: 98 }); W.setCell(st, 7, 3, 0, 3875); W.setSectionLength(st, 7, 9);
  song.tracks[F.PATTERN_TRACK] = F.writePatterns({ items: [{ measure: 0, style: 4, section: 0 }, { measure: 4, section: 7 }], measures: 13 });
  W.put(ws, 'songs', song); W.put(ws, 'styles', st);
  const bytes = W.saveAll(ws);
  const q = new QY(disk([{ name: 'A1.Q7A', bytes }], '1440')).init();
  assert.equal(q.load(0xa009eda, 'A1.Q7A'), 0);
  assert.equal(q.save(0xa00b110, 'A2.Q7A'), 0);
  const back = F.readFile(new Uint8Array((await files(q.img))['A2.Q7A']));
  assert.equal(back.settings[10], 3);
  assert.deepEqual([back.songs.map((x) => x.no), back.styles.map((x) => x.no)], [[6], [4]]);
  song.tracks.slice(0, 35).forEach((t, i) => assert.deepEqual(Array.from(back.songs[0].tracks[i].slice(0, t.length)), Array.from(t), `track ${i}`));
  // the OS makes the meter track as long as the song
  assert.deepEqual(W.readMeterTrack(back.songs[0]).items, W.readMeterTrack(song).items);
  assert.deepEqual(back.songs[0].setup, song.setup);
  st.sections.forEach((t, i) => assert.deepEqual(Array.from(back.styles[0].sections[i].slice(0, t.length)), Array.from(t), `section ${i}`));
  assert.deepEqual(W.userPhrase(back.styles[0], 98), W.userPhrase(st, 98));
  assert.deepEqual(back.styles[0].setup.slice(0, 0x84a), st.setup.slice(0, 0x84a));
});
