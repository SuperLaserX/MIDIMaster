// K2000 songs in the shared groove editors (queue row 66, docs/devices/kurzweil-k2000.md "Song events"): the song's
// events as a groove pattern and back (model/songgroove.js), drum tracks found from the DrumTrack switch, the OS's
// drum-program rule and the programs' layers and keymaps (model/drums.js), and the Songs page editing a RAM song in the
// piano roll and the drum grid, written whole to the software K2000.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as song from '../js/devices/kurzweil-k2000/model/song.js';
import { songToPattern, patternToSong, ctlOfMessage, knobMessages } from '../js/devices/kurzweil-k2000/model/songgroove.js';
import { drumSource, keySounds, trackDrums, songDrumTracks } from '../js/devices/kurzweil-k2000/model/drums.js';
import { T } from '../js/devices/kurzweil-k2000/model/types.js';
import { MockK2000 } from '../js/devices/kurzweil-k2000/mock.js';
import { seedDemo, demoObjects as D } from '../js/devices/kurzweil-k2000/demo.js';
import { K2Client } from '../js/devices/kurzweil-k2000/client.js';
import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';

const V = JSON.parse(fs.readFileSync(new URL('./k2000-songs.vectors.json', import.meta.url), 'utf8'));
const hex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameSteps = (a, b) => JSON.stringify(a.map((s) => Array.from(s))) === JSON.stringify(b.map((s) => Array.from(s)));
const evKey = (e) => `${e.time}|${e.status}|${e.type ?? ''}|${Array.from(e.data).join(',')}`;

function osSongs() {
  const out = [], seen = new Set();
  const add = (label, data) => { if (typeof data !== 'string' || seen.has(data)) return; seen.add(data); out.push([label, hex(data)]); };
  for (const c of V.imports) for (const s of c.songs ?? []) add(c.label, s.data);
  for (const c of V.exports) add(c.label, c.song?.data);
  return out;
}

test('every song the OS wrote: a groove pattern and back byte for byte; made again from its events, the same events', () => {
  const songs = osSongs();
  assert.ok(songs.length > 150, `${songs.length} songs`);
  let remade = 0;
  for (const [label, data] of songs) {
    const p = songToPattern(data);
    assert.equal(p.ppq, 768);
    assert.equal(p.parts.length, 16);
    assert.ok(same(patternToSong(p), data), `${label}: unchanged`);
    // the stream made again (as after an edit): the same events, an end of track added where the song had none.
    // Left out: the fuzzed songs and two whose streams end inside a message (a SysEx without its end, a note off
    // without its last byte): there the stream made again ends the message.
    if (/^random/.test(label) || label === 'sysex packets' || label === 'large deltas') continue;
    const re = patternToSong({ ...p, k2: { ...p.k2, sig: 'edited' } });
    const a = song.songEvents(data).map(evKey).filter((k) => !k.endsWith('|255|47|')).sort();
    const b = song.songEvents(re).map(evKey).filter((k) => !k.endsWith('|255|47|')).sort();
    assert.deepEqual(b, a, `${label}: made again`);
    const [ca, cb] = [song.decodeSong(data).common, song.decodeSong(re).common];
    assert.ok(ca == null ? cb == null : same(ca, cb), `${label}: the settings kept`);
    remade++;
  }
  assert.ok(remade >= 30, `${remade} made again`);
});

test('drum tracks: Preview Drums and the kits are drum programs named by their keys (Xpose included); Orch Hit is not', () => {
  const src = drumSource();
  const drum = (program, opts = {}) => trackDrums(src, { program, ...opts });
  assert.equal(drum(4).drum, true, '4 Preview Drums');
  assert.equal(drum(24).drum, true, '24 West Room Kit');
  assert.equal(drum(104).drum, true, '104 3 Layer Kit (a kit keymap)');
  for (const id of [1, 3, 163]) assert.equal(drum(id).drum, false, `${id} ${src.programName(id)}: wide layers, one sound each`);
  const ks = keySounds(src, 4);
  assert.equal(ks.keys.get(36).name, '22in Dry Kick');
  assert.equal(ks.keys.get(42).name, 'Dual Metal Snare');
  assert.equal(ks.keys.get(56).name, 'Vol Closed Hat', 'keymap 21 at key 56 + Xpose 8');
  assert.equal(ks.keys.get(58).name, 'Vol Open Hat', 'keymap 21 at key 58 + Xpose 11');
  // the rows: each sound of the kit once (a wide run, the kick on every key up to C2: its top key)
  const rows = drum(4).map;
  assert.equal(rows[0].note, 36);
  assert.ok(rows.some((r) => r.note === 56 && r.label === 'Vol Closed Hat'));
  // the notes decide for a program that is half a kit: Orchestral Perc
  assert.equal(drum(14).drum, false, 'no notes: most keys are not kit keys');
  const kitKeys = [...keySounds(src, 14).keys].filter(([, v]) => v.kit).map(([k]) => k);
  assert.equal(drum(14, { notes: kitKeys.slice(0, 4) }).drum, true, 'notes on its kit keys');
  assert.equal(drum(14, { notes: [60, 62, 64, 65] }).drum, false, 'notes on its melodic keys');
  // DrumTrack on: a drum track whatever it plays
  const bit = drum(1, { drumBit: true });
  assert.equal(bit.drum, true);
  assert.equal(bit.why, 'DrumTrack is on');
});

test('drum tracks: a RAM kit (its keymap and samples read from the K2000), each layer\'s Xpose picking the sample', () => {
  const kit = D.program([
    D.layer({ lo: 36, hi: 36, keymap: 200 }), D.layer({ lo: 38, hi: 38, keymap: 200, xpose: 48 }),
    D.layer({ lo: 42, hi: 42, keymap: 200 }), D.layer({ lo: 46, hi: 46, keymap: 200 }), D.layer({ lo: 49, hi: 49, keymap: 3 }),
  ]);
  const src = drumSource({
    programs: { 210: { name: 'RAM Kit', data: kit }, 200: { name: 'Pad', data: D.program([D.layer({ keymap: 200 })]) } },
    keymaps: { 200: { name: 'My Keymap', data: D.keymap([200, 201]) } },
    soundblocks: { 200: { name: 'Stereo Loop', data: D.soundblock(88200, 22676, true, ['Loop L', 'Loop R']) }, 201: { name: 'Kick', data: D.soundblock(12000, 22676) } },
  });
  assert.deepEqual(src.layers(210).map((l) => l[3]), [0, 48, 0, 0, 0], 'the Xpose read from the CAL segment');
  const t = trackDrums(src, { program: 210 });
  assert.equal(t.drum, true);
  assert.equal(t.label, '210 RAM Kit');
  assert.deepEqual(t.map.map((r) => [r.note, r.label]), [[36, 'Loop L'], [38, 'Kick'], [42, 'Loop L'], [46, 'Loop L'], [49, 'Hard Elec Piano']]);
  assert.equal(trackDrums(src, { program: 200 }).drum, false, 'one layer: melodic');
});

test('the demo song: its drum track by its notes, 16 parts on the tracks\' channels; an edit written whole, the rest kept', () => {
  const k2 = new MockK2000();
  seedDemo(k2);
  const data = k2.get(T.SONG, 200).data;
  const tracks = songDrumTracks(data, drumSource());
  assert.deepEqual(tracks.filter((t) => t.drum).map((t) => t.track), [4, 10], 'track 10 by its notes; track 4 (no notes) by its program');
  assert.match(tracks[9].why, /^32 of 32 notes play kit sounds of 4 Preview Drums$/);
  const p = songToPattern(data, { drums: tracks.map((t) => t.drum), labels: tracks.map((t) => t.label) });
  assert.deepEqual([p.tempo, p.timeSig, p.length], [120, [4, 4], 4 * 4 * 768]);
  assert.deepEqual(p.parts[9], { key: '10', label: '10', kind: 'drum', channel: 9, kit: 't10', track: 10, sound: { label: '4 Preview Drums' } });
  assert.equal(p.parts[1].kind, 'melodic');
  assert.equal(patternToSong(p, { base: data }), data, 'unchanged: the song itself');
  // a snare added, a bass note shorter, a CC and pitch bend: the song made again
  const bass = p.events.find((e) => e.part === '2' && e.note === 36);
  const edited = { ...p, events: [...p.events.map((e) => (e === bass ? { ...e, gate: 600 } : e)), { part: '10', tick: 384, note: 38, vel: 99, gate: 96 },
    { part: '2', tick: 100, ctl: 7, value: 90 }, { part: '2', tick: 200, ctl: 'bend', value: 10000 }] };
  const out = patternToSong(edited, { base: data });
  const back = songToPattern(out);
  const strip = (list) => list.map(({ offVel, ...e }) => e);
  assert.deepEqual(strip(back.events.filter((e) => e.part === '10' && e.note === 38 && e.tick === 384)), [{ part: '10', tick: 384, note: 38, vel: 99, gate: 96 }]);
  assert.equal(back.events.find((e) => e.part === '2' && e.note === 36 && e.tick === 0).gate, 600);
  assert.ok(back.events.some((e) => e.part === '2' && e.ctl === 7 && e.value === 90 && e.tick === 100));
  assert.ok(back.events.some((e) => e.part === '2' && e.ctl === 'bend' && e.value === 10000 && e.tick === 200));
  const a = song.decodeSong(data), b = song.decodeSong(out);
  assert.ok(same(a.common, b.common) && sameSteps(a.steps, b.steps), 'settings and arrangement kept');
  // a longer song: its end of track moves
  assert.deepEqual(song.songLength(patternToSong({ ...p, length: 8 * 3072 }, { base: data })), { ticks: 8 * 3072, bars: 8 });
  // the DrumTrack switch makes track 1 a drum track
  const d2 = Uint8Array.from(data);
  song.writeField(d2, song.TRACK_FIELDS[0], 1, { track: 1 });
  assert.equal(songDrumTracks(d2, drumSource())[0].drum, true);
});

test('live recording and the editor playing a song: channel messages as knob events and back', () => {
  assert.deepEqual(ctlOfMessage([0xb2, 74, 33]), { ctl: 74, value: 33 });
  assert.deepEqual(ctlOfMessage([0xe0, 0, 64]), { ctl: 'bend', value: 8192 });
  assert.deepEqual(ctlOfMessage([0xd1, 50]), { ctl: 'press', value: 50 });
  assert.deepEqual(ctlOfMessage([0xc0, 5]), { ctl: 'prog', value: 5 });
  assert.equal(ctlOfMessage([0x90, 60, 100]), null);
  assert.deepEqual(knobMessages('bend', 8192, 3).map((m) => Array.from(m)), [[0xe3, 0, 64]]);
  assert.deepEqual(knobMessages(7, 90, 1).map((m) => Array.from(m)), [[0xb1, 7, 90]]);
});

// ------------------------------------------------------------------ the Songs page on the software K2000
let restoreDom;
before(() => { restoreDom = installFakeDom(); });
after(() => restoreDom());

function fakeApp(k2) {
  const client = new K2Client(k2, { deviceId: 0, minGap: 0, timeout: 1500 });
  const errors = [];
  return {
    client, connected: true, online: true, errors, names: new Map(), memory: { programFreeK: 700, sampleFreeK: 0 },
    rememberInfo() {}, refreshMemory() {}, nav() {},
    error: (e) => errors.push(e),
    on: () => () => {}, emit: () => {},
    setBusy() {},
    host: { entry: { id: 'kurzweil-k2000', maker: 'Kurzweil', model: 'K2000' }, shell: {} },
  };
}
const waitFor = async (pred, ms = 4000) => { for (let t = 0; t < ms && !pred(); t += 20) await new Promise((r) => setTimeout(r, 20)); return pred(); };
const button = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === label)[0];
const mouse = (type, extra = {}) => Object.assign(new Event(type, { bubbles: false }), { button: 0, clientX: 0, clientY: 0, ...extra });

test('Songs page: a drum track in the drum grid named by the kit, a melodic one in the piano roll; Write puts the whole song in RAM', async () => {
  const { songsView } = await import('../js/devices/kurzweil-k2000/views/songs.js');
  const { drumRows } = await import('../js/devices/generic/views/groove-pattern.js');
  const k2 = new MockK2000();
  seedDemo(k2);
  const before0 = Uint8Array.from(k2.get(T.SONG, 200).data);
  const app = fakeApp(k2);
  const root = document.createElement('div');
  songsView(root, app, { id: 200 });
  assert.ok(await waitFor(() => root.findAll((e) => e.classList.contains('gp-part')).length === 16), 'the 16 tracks as parts');
  await settle(5);
  const part = (k) => root.findAll((e) => e.classList.contains('gp-part') && e.findAll((x) => x.classList.contains('gp-key'))[0]?.textContent === k)[0];
  assert.ok(part('10').textContent.includes('4 Preview Drums'), 'the track\'s program');
  // the drum track: a drum grid with the kit's names
  part('10').click();
  assert.ok(await waitFor(() => root.textContent.includes('22in Dry Kick')), 'the kit\'s names');
  assert.ok(button(root, 'Drum grid').classList.contains('primary'));
  for (const v of ['Steps', 'Tracker', 'TR-REC', 'Event list']) assert.ok(button(root, v), `${v} a click away`);
  const ps = app.grooveState.pattern;
  const p10 = ps.pattern.parts[9];
  const rows = drumRows(ps.pattern, p10, ps.kits.t10);
  const r = rows.findIndex((x) => x.note === 56);
  assert.ok(rows[r].label.endsWith('Vol Closed Hat'), rows[r].label);
  assert.ok(!ps.pattern.events.some((e) => e.part === '10' && e.note === 56), 'not in the song yet');
  const cell = root.findAll((e) => e.dataset?.r === r && e.dataset?.c === 2)[0];
  cell.dispatchEvent(mouse('mousedown'));
  await settle(2);
  assert.ok(ps.pattern.events.some((e) => e.part === '10' && e.note === 56 && e.tick === 384), 'a hat on step 3');
  assert.ok(button(root, 'Write').classList.contains('primary'), 'not written yet');
  assert.ok(same(k2.get(T.SONG, 200).data, before0), 'the K2000 unchanged until Write');
  // the chords' track: a piano roll; a right-click removes a note
  part('3').click();
  assert.ok(button(root, 'Piano roll').classList.contains('primary'));
  const notes = root.findAll((e) => e.classList.contains('pr-note'));
  const g4 = notes.find((n) => /^G4 /.test(n.attributes.title ?? ''));
  const g4s = (evs) => evs.filter((e) => e.part === '3' && e.note === 67).length;
  const g4Count = g4s(ps.pattern.events);
  assert.ok(g4, notes.map((n) => n.attributes.title).join());
  g4.dispatchEvent(mouse('contextmenu'));
  await settle(2);
  button(root, 'Write').click();
  assert.ok(await waitFor(() => !!openDialog()), 'the Write dialog');
  await answer('Write');
  assert.ok(await waitFor(() => !same(k2.get(T.SONG, 200).data, before0)), 'written');
  const now = k2.get(T.SONG, 200).data;
  const back = songToPattern(now);
  assert.ok(back.events.some((e) => e.part === '10' && e.note === 56 && e.tick === 384), 'the hat on the K2000');
  assert.equal(g4s(back.events), g4Count - 1, 'a G4 gone');
  assert.ok(back.events.some((e) => e.part === '3' && e.note === 64), 'the other notes kept');
  const a = song.decodeSong(before0), b = song.decodeSong(now);
  assert.ok(same(a.common, b.common) && sameSteps(a.steps, b.steps), 'settings and arrangement kept');
  assert.equal(app.errors.length, 0, app.errors.map((e) => e.message).join());
  await waitFor(() => !app.client.pending);
  await settle(10);
  app.client.dispose();
});
