// Yamaha QY20 editor (js/devices/defs/yamaha-qy20*.js): messages, demo unit, translators, dumps, songs from MIDI files. The checks
// against the unit's own operating system: yamaha-qy20-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as D from '../js/devices/defs/yamaha-qy20.js';
import * as S from '../js/devices/defs/yamaha-qy20-song.js';
import * as U from '../js/devices/defs/yamaha-qy20-ui.js';
import { VOICES, PATTERNS, GM_VOICES } from '../js/devices/defs/yamaha-qy20-names.js';
import { readMidi, writeMidi } from '../js/devices/defs/yamaha-qy700-smf.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const mix = def.objects[0], P = Object.fromEntries(D.PARAMS.map((p) => [p.key, p]));
const send = (key, v) => { const d = D.init(); writeParam(d, P[key], v); return mix.sendParam(P[key], v, d, {}); };
const file = (tracks, more = {}) => Uint8Array.from(writeMidi({ name: 'My tune', tempo: 100, meters: [{ measure: 0, meter: 0x1c }], chords: [], tracks, ...more }));
const drumsAndPiano = () => file([
  { name: 'Lead', channel: 0, events: [{ tick: 0, program: 56 }, { tick: 0, note: 60, vel: 90, gate: 240 }, { tick: 1920, note: 62, vel: 91, gate: 480 }], length: 3840 },
  { name: 'Kit', channel: 9, events: [{ tick: 0, program: 40 }, { tick: 0, note: 36, vel: 100, gate: 60 }], length: 3840 }]);
const flat = (msgs) => Uint8Array.from(msgs.flatMap((m) => [...m]));

test('QY20: messages', () => {
  assert.deepEqual([VOICES.length, PATTERNS.length, GM_VOICES.length], [100, 100, 128]);
  assert.deepEqual(send('voice3', 107), [[0xc2, 107]]);
  assert.deepEqual(send('pan1', 15), [[0xb0, 10, 120]]);
  assert.deepEqual(send('volume16', 99), [[0xbf, 7, 99]]);
  assert.ok(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]) && def.neverSend([0xf0, 0x43, 0x1f, 0x18, 0x5a, 1, 0xf7]));
  assert.equal(D.gmVoice(56), 56); assert.equal(D.gmVoice(47), null, 'a program without a voice'); assert.equal(D.gmVoice(40, true), 107);
});

test('QY20: Send all sets the demo unit as the page', () => {
  const d = D.init(), sim = D.simulate();
  D.PARAMS.forEach((p, i) => writeParam(d, p, p.options ? p.options[(i * 7) % p.options.length][0] : (i * 13) % 128));
  for (const m of mix.sendAll.build(d)) sim.handle(m);
  for (const p of D.PARAMS) assert.equal(readParam(sim.state.data, p), readParam(d, p), p.key);
});

test('QY20: translators', () => {
  const d = D.init(); d[D.at(2)] = 56; d[D.at(2, D.F.pan)] = 1; d[D.at(9)] = 104;
  assert.deepEqual(D.fromCommon(D.toCommon(d)).data, d);
  const c = D.toCommon(d); delete c.extra;
  assert.deepEqual(D.fromCommon(c).data, d, 'by names and numbers too');
  const r = D.fromCommon({ parts: [{ channel: 0, program: { number: 47 } }, { channel: 1, on: false, program: { number: 0 } }] });
  assert.equal(r.report.dropped.length, 1); assert.equal(r.data[D.at(1, D.F.volume)], 0);
});

test('QY20: a dump as a file and back, a damaged one is refused', () => {
  U.forget(); U.openMidi(drumsAndPiano(), 'tune'); const song = U.fileSong();
  assert.deepEqual([song.voices.slice(0, 2), song.volumes.slice(4)], [[56, 107], [0, 0, 0, 0]], 'voices by its GM tables, no backing');
  assert.equal(song.tracks[0][2], 0xd0, 'the program at the start is a setting of the song');
  assert.equal(S.songMeasures(song), 2);
  const msgs = S.songDump(song, { no: 4 });
  assert.deepEqual(msgs.map((m) => def.describe(m)), ['QY20 song: name, voices, tempo', 'QY20 song: tracks']);
  assert.deepEqual(U.openSyx(flat(msgs)), ['Song 5 is here.']);
  assert.deepEqual(U.memory().set.songs[4].tracks.map((t) => t && Buffer.from(t).toString('hex')), song.tracks.map((t) => t && Buffer.from(t).toString('hex')));
  const bad = Uint8Array.from(msgs[1]); bad[40] ^= 1;
  assert.throws(() => U.openSyx(bad), /damaged/);
  assert.throws(() => U.openSyx(Uint8Array.from([0xf0, 0x7e, 0xf7])), /no songs/);
  const smf = readMidi(S.toMidi(song, D.voiceName));
  assert.deepEqual(smf.tracks.flatMap((t) => t.events.filter((e) => e.note !== undefined).map((e) => [e.tick, e.note, e.vel, e.gate])), [[0, 60, 90, 240], [1920, 62, 91, 480], [0, 36, 100, 60]]);
});

test('QY20: patterns get a free number, all goes out as one dump, memory and settings', () => {
  U.forget();
  const p = Uint8Array.from([0xf3, 0x1c, 3, ...Buffer.from('My Pat  '), ...new Array(29).fill(0), 0xf2, 0xf2, 0xf2, 0xf2, 0xf1]);
  U.openSyx(flat(S.patternDump(p))); U.openSyx(flat(S.patternDump(S.renamePattern(p, 'Second'))));
  const { set } = U.memory(); assert.deepEqual(set.patterns.slice(0, 2).map((x) => S.patternInfo(x).name), ['My Pat', 'Second']);
  U.openMidi(drumsAndPiano(), 'tune'); U.memory().file.backing = { user: true, no: 1, section: 5 }; set.songs[19] = U.fileSong();
  assert.deepEqual(S.readBacking(set.songs[19].tracks[4]).patterns, [{ measure: 0, user: true, no: 1, section: 5 }]);
  set.settings = Uint8Array.from([1, 1, 17, 64, 2, 0, 12, 36, 54, 5, 1, 3, 2, 0, 1, 0, 0, 4, 2, 1, 1]);
  const shown = S.SETTINGS_LIST.find((x) => x.wide); assert.equal(S.readSetting(set.settings, shown), 103); S.writeSetting(set.settings, shown, 199); assert.deepEqual([...set.settings.slice(10, 12)], [1, 99]);
  for (const x of S.SETTINGS_LIST) assert.ok(x.options.some(([v]) => v === S.readSetting(set.settings, x)), x.label);
  const { msgs, danger } = U.sendPlan('all'), back = S.parseDump(msgs);
  assert.ok(danger); assert.deepEqual([back.kind, back.set.settings, back.set.patterns[1], back.set.songs[19].name], ['all', set.settings, set.patterns[1], 'My tune']);
  assert.equal(S.blocksUsed(set), 5);
});
