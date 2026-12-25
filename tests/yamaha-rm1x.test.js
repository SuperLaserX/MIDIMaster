// Yamaha RM1x editor (js/devices/defs/yamaha-rm1x*.js): messages, demo unit, translators, disk files, songs, styles, phrases and chains.
// The checks against the unit's own operating system: yamaha-rm1x-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-rm1x.js';
import * as X from '../js/devices/defs/yamaha-rm1x-xg.js';
import * as F from '../js/devices/defs/yamaha-rm1x-files.js';
import * as S from '../js/devices/defs/yamaha-rm1x-setup.js';
import * as W from '../js/devices/defs/yamaha-rm1x-work.js';
import { STYLES } from '../js/devices/defs/yamaha-rm1x-data.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const bytes = (x) => Array.from(x);

test('RM1x: Send all sets the demo unit as the page, and is recognised', () => {
  for (const key of ['system', 'effects', 'parts']) {
    const d = obj(key).init(), sim = def.simulate();
    if (key === 'parts') { d[X.PART_SIZE * 8 + 0x0b] = 33; d[X.PART_SIZE * 8 + 1] = 63; d[X.PART_SIZE * 8 + 2] = 3; d[X.PART_SIZE * 8 + 3] = 5; }
    const msgs = obj(key).sendAll.build(d, {});
    for (const m of msgs) { assert.ok(def.recognise(m)); assert.equal(def.neverSend(m), null); sim.handle(m); }
    assert.deepEqual(bytes(sim.state.mem[key]), bytes(d), key);
    assert.deepEqual(bytes(obj(key).fromSyx(msgs)), bytes(d), key);
  }
  assert.equal(def.recognise([0xf0, 0x43, 0, 0x4c, 0, 1, 8, 0, 0, 1, 0, 0xf7]), false, 'a bulk dump is not for it');
});

test('RM1x: sections, and what is never sent', () => {
  const sim = def.simulate();
  sim.handle(X.sectionMessage(15)); assert.equal(sim.state.section, 15);
  assert.equal(def.neverSend(X.sectionMessage(15)), null);
  for (const m of [[0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7], [0xf0, 0x43, 0x10, 0x18, 0x5a, 1, 0xf7], [0xf0, 0x43, 0x7e, 0, 16, 0x7f, 0xf7]]) assert.ok(def.neverSend(m));
});

test('RM1x: translators', () => {
  for (const key of ['effects', 'parts']) {
    const o = obj(key), d = o.init(), c = o.toCommon(d);
    assert.deepEqual(bytes(o.fromCommon(c, o.init()).data), bytes(d), key);
  }
  const o = obj('parts'), c = o.toCommon(o.init()); delete c.extra;
  const r = o.fromCommon(c, o.init()).data;
  for (let p = 0; p < 16; p++) assert.equal(X.isKitBank(r[p * X.PART_SIZE + 1]), p < 8, `part ${p + 1}: kits stay kits`);
});

test('RM1x: names of voices, kits, styles and sounds', () => {
  assert.deepEqual([X.KITS.length, STYLES.length], [47, 60]);
  assert.equal(X.kitNotes(126, 0).length, 72);
  assert.equal(W.kindCode(0), 'BD1');
});

function work() {
  const ws = W.newWork(), song = W.empty('songs', 3), style = W.empty('styles', 7), chain = W.empty('chains', 0);
  W.setName('songs', song, 'MY SONG'); W.setPartVoice(song, 8, 63, 2, 9);
  const p = W.songPattern(song);
  W.keepSongPattern(song, { ...p, events: [{ part: 't0', tick: 0, note: 36, vel: 100, gate: 60 }, { part: 't9', tick: 500, note: 60, vel: 1, gate: 5000 }] });
  W.setMeters(song, [{ measure: 0, meter: 0x1c }, { measure: 2, meter: 0x24 }]); W.setTempos(song, 98.5, [{ tick: 3840, tempo: 133.3 }]);
  const ph = W.newPhrase(style, { name: 'KICK', measures: 2 });
  W.setPhrase(style, 254, W.phraseFromPattern(ph, { ...W.phrasePattern(style, ph, 0), events: [{ part: 'p', tick: 480, note: 36, vel: 99, gate: 20 }] }));
  W.setCell(style, 1, 4, { user: 254 }); W.setCell(style, 1, 5, { category: 0, no: 3 }); W.copySection(style, 1, 15);
  W.setChain(chain, [{ measure: 0, style: { preset: 49 }, section: 1 }, { measure: 4, style: { user: 7 }, section: 2 }, { measure: 9, style: F.NO_STYLE }]);
  W.put(ws, 'songs', song); W.put(ws, 'styles', style); W.put(ws, 'chains', chain);
  return ws;
}

test('RM1x: an All file written and read again', () => {
  const ws = work(), b = W.saveAll(ws), r = W.readFile(b);
  assert.equal(r.kind, 'all'); assert.equal(b.length % 128, 0);
  assert.deepEqual(bytes(F.writeFile(r)), bytes(b));
  const [song] = r.songs, [style] = r.styles, [chain] = r.chains;
  assert.deepEqual([song.no, W.nameOf('songs', song), style.no, chain.no], [3, 'MY SONG', 7, 0]);
  assert.deepEqual(W.partVoice(song, 8), { msb: 63, lsb: 2, pgm: 9 });
  assert.deepEqual(W.songPattern(song).events.map((e) => [e.part, e.tick, e.note, e.vel, e.gate]), [['t0', 0, 36, 100, 60], ['t9', 500, 60, 1, 5000]]);
  assert.deepEqual([W.songPattern(song).tempo, W.tempoList(song)], [98.5, [{ tick: 3840, tempo: 133.3 }]]);
  assert.deepEqual(W.phraseUses(style, 254), ['B', 'P']);
  assert.deepEqual(W.cellAt(style, 15, 5), { category: 0, no: 3 });
  const u = W.userPhrase(style, 254);
  assert.deepEqual([u.name, u.measures, u.events.length], ['KICK', 2, 1]);
  const table = Array.from({ length: 256 }, (_, i) => S.getField(style.setup, S.STYLE_FIELDS.userTable, i)); // which user phrases exist
  assert.deepEqual(table.flatMap((v, i) => (v === 0xfefe ? [] : [i])), [254]);
  W.setPhrase(style, 254, null); assert.equal(S.getField(style.setup, S.STYLE_FIELDS.userTable, 254), 0xfefe);
  assert.deepEqual(W.readChain(chain).items, [{ measure: 0, style: { preset: 49 }, section: 1 }, { measure: 4, style: { user: 7 }, section: 2 }, { measure: 9, style: F.NO_STYLE }]);
});

test('RM1x: a song as a MIDI file and back; parts of a setup as the live page', () => {
  const [song] = work().songs, { song: b, report } = W.songFromMidi(W.songToMidi(song).bytes, 5);
  assert.deepEqual(report, []); assert.equal(b.no, 5);
  // tracks without events leave no gap, as when the unit loads the file
  assert.deepEqual(b.tracks.slice(0, 2).map((t) => F.readTrack(t).events), [0, 9].map((i) => F.readTrack(song.tracks[i]).events));
  assert.deepEqual(W.tempoList(b), W.tempoList(song));
  const d = X.partsOf(song.setup), e = X.effectsOf(song.setup), copy = W.empty('songs', 0);
  d[0x0b] = 12; X.putParts(copy.setup, d); X.putEffects(copy.setup, e);
  assert.deepEqual(bytes(X.partsOf(copy.setup)), bytes(d)); assert.deepEqual(bytes(X.effectsOf(copy.setup)), bytes(e));
});

test('RM1x: broken files are refused', () => {
  const b = W.saveAll(work());
  assert.throws(() => W.readFile(b.subarray(0, 1024)));
  assert.equal(W.kindOf(new Uint8Array(200)), null);
});
