// Yamaha QY700: what the pages on disk files do to a song or style, and the editor's own playback: its voices on the parts, and
// the parts put back at Stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-qy700.js';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as S from '../js/devices/defs/yamaha-qy700-setup.js';
import * as W from '../js/devices/defs/yamaha-qy700-work.js';
import * as X from '../js/devices/defs/yamaha-qy700-xg.js';
import { chordPlace } from '../js/devices/defs/yamaha-qy700-smf.js';
import { previewOf } from '../js/devices/defs/yamaha-qy700-ui-tracks.js';
import { songSoundsFor } from '../js/devices/defs/yamaha-qy700-ui-song.js';

const ctx = { deviceId: 0 };
const chord = (beat, root) => ({ beat, push: 0, root, type: 1, bass: F.NO_BASS, bassType: F.NO_BASS_CHORD });

test('tempo changes: the first tempo joins the track only when there are changes', () => {
  const s = W.emptySong(0);
  W.setTempos(s, 98.5, [{ tick: 960, tempo: 133.3 }]);
  assert.equal(S.getField(s.setup, S.SONG_FIELDS.tempo), 985);
  assert.deepEqual(W.tempoList(s), [{ tick: 960, tempo: 133.3 }]);
  assert.equal(W.readTempoTrack(s).events.find((e) => e.tick === 0)?.tempo, 98.5);
  W.setTempos(s, 100, []);
  assert.deepEqual(W.tempoList(s), []);
  assert.equal(s.tracks[F.TEMPO_TRACK].length, 0);
});

test('a time signature moves chords and tempo changes with their measure', () => {
  const s = W.emptySong(0);
  W.setChords(s, [chord(0, 0), chord(6, 7)]); // measure 2, beat 3
  W.setTempos(s, 120, [{ tick: 1920 + 480, tempo: 90 }]); // measure 2, beat 2
  W.setMeters(s, [{ measure: 0, meter: F.meterByte({ num: 3, den: 4 }) }]);
  const meters = W.readMeterTrack(s).items, c = W.readChordTrack(s).items[1], at = chordPlace(meters, c.beat);
  assert.deepEqual([at.measure, at.beat, c.root], [1, 2, 7]);
  assert.deepEqual(W.tempoList(s), [{ tick: 3 * 480 + 480, tempo: 90 }]);
  const place = W.placeOf(meters, 1920);
  assert.deepEqual([place.measure, place.beat, place.clock], [1, 1, 0]);
  assert.equal(W.tickOf(meters, place), 1920);
});

test('the user groove template: one line changed, the entry after the last line repeats the first', () => {
  const s = W.emptySong(0), D = S.SONG_FIELDS.userGroove, b = S.getField(s.setup, D), t = W.readTemplate(b), n = W.GROOVE_LINES[t.quantize];
  let x = W.editTemplate(b, 0, 'clock', -5);
  x = W.editTemplate(x, 0, 'gate', 150); x = W.editTemplate(x, 1, 'velocity', -12);
  const r = W.readTemplate(x);
  assert.deepEqual([r.lines[0].clock, r.lines[0].gate, r.lines[1].velocity], [-5, 150, -12]);
  assert.equal(r.lines[n].clock, -5);
  assert.deepEqual(r.lines.slice(2, n), t.lines.slice(2, n));
});

test('a section copied to another letter, and one of 256 measures', () => {
  const st = W.emptyStyle(0);
  W.setCell(st, 0, 0, 0, 12); W.setCell(st, 0, 1, 2, 'rest');
  W.copySection(st, 0, 3);
  assert.deepEqual(Array.from(st.sections[3]), Array.from(st.sections[0]));
  W.setCell(st, 3, 0, 0, 13);
  assert.notDeepEqual(Array.from(st.sections[3]), Array.from(st.sections[0]), 'the copy is its own');
  S.setField(st.setup, S.STYLE_FIELDS.measures, 0, 255);
  assert.equal(S.getField(st.setup, S.STYLE_FIELDS.measures, 0), 255);
});

test('a track is named once', () => {
  const s = W.emptySong(0);
  assert.equal(W.trackLabel(s, 4), 'Track 5');
  S.setField(s.setup, S.SONG_FIELDS.trackNames, 4, 'Brass');
  assert.equal(W.trackLabel(s, 4), '5 Brass');
});

test('the editor plays: the used parts get the song\'s voices, and everything is back at Stop, drum setups included', async () => {
  const sim = def.simulate(), sent = [];
  const send = (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) { sent.push(x); sim.handle(Uint8Array.from(x)); } };
  const g = { def, ctx, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {}, client: { on() {}, drain: async () => {} } };
  const api = { g, ctx, send, request: async (m, match, decode) => decode(sim.handle(Uint8Array.from(m)).map((x) => Uint8Array.from(x)).find(match)) };
  const read = async (key) => Array.from(await def.objects.find((o) => o.key === key).fetch(api));
  const load = async () => { for (const key of ['parts', 'drums']) { g.objectData[key] = Uint8Array.from(await read(key)); g.loadedKeys.add(key); } };
  // what the user has on the unit: part 10 on drum setup 1 with one drum changed, part 2 with a voice of its own
  await load();
  const parts = g.objectData.parts, drums = g.objectData.drums;
  parts[1 * X.PART_SIZE + 3] = 40; parts[1 * X.PART_SIZE + 0x0b] = 77;
  assert.equal(parts[9 * X.PART_SIZE + 7], 2, 'part 10 is on drum setup 1');
  drums[20] = drums[20] === 9 ? 10 : 9;
  for (const key of ['parts', 'drums']) for (const m of X.objectMessages(key, g.objectData[key], ctx)) send(m);
  await load();
  const before = { parts: await read('parts'), drums: await read('drums') };
  assert.equal(before.drums[20], drums[20]);

  const song = W.emptySong(0);
  song.tracks[1] = F.writeTrack({ events: [{ tick: 0, note: 60, vel: 100, gate: 200 }], length: 1920 });
  song.tracks[9] = F.writeTrack({ events: [{ tick: 0, note: 36, vel: 100, gate: 20 }], length: 1920 });
  W.setPartVoice(song, 1, 0, 0, 33);
  sent.length = 0;
  const p = previewOf(g, songSoundsFor(song));
  assert.equal(await p.prepare(api, null, { current: () => true }), true);
  const playing = await read('parts'), size = X.PART_SIZE;
  assert.equal(playing[1 * size + 3], 33);
  assert.equal(playing[9 * size + 7], 1, 'a kit plays in mode DRUM');
  for (let q = 0; q < X.PARTS; q++) if (q !== 1 && q !== 9) assert.deepEqual(playing.slice(q * size, (q + 1) * size), before.parts.slice(q * size, (q + 1) * size), `part ${q + 1} is not touched`);
  await p.finish(api);
  assert.deepEqual(await read('parts'), before.parts);
  assert.deepEqual(await read('drums'), before.drums);
  assert.ok(sent.every((m) => m[0] === 0xf0 && m[1] === 0x43 && m[3] === 0x4c), 'XG messages only');
  sent.length = 0;
  await p.finish(api);
  assert.equal(sent.length, 0, 'nothing twice');
});
