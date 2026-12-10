// Sequential Circuits Drumtraks: the program memory codec (songs and patterns, Tables 5-7 of its MIDI implementation
// and its OS v0.5), the dump messages, the mix messages, the Branch / Head Library hooks, the Patterns and Songs pages,
// and (when the OS image is in re/) the whole check against the OS in its emulator (tools/sequential/check_drumtraks.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import def, * as M from '../js/devices/defs/seq-drumtraks.js';
import * as D from '../js/devices/defs/seq-drumtraks-data.js';
import { songPlan } from '../js/devices/defs/seq-drumtraks-songs.js';

const ROM = 're/sequential/drumtraks/work/dt05.bin';
const bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));

test('a cleared memory: 99 empty songs and patterns laid out as the OS does (1130), 99 % and 3289 notes free', () => {
  const m = D.emptyMemory();
  const p = D.parseMemory(m);
  assert.equal(m.length, 7680);
  assert.ok(p.valid);
  assert.equal(p.songs[0].addr, 0x2392);
  assert.equal(p.patterns[0].addr, 0x3e0c);
  assert.equal(p.patterns[99].addr + 5, 0x4000);
  assert.equal(p.free, 6578);
  assert.equal(D.percentFree(m), 99);
  assert.equal(D.notesFree(m), 3289);
  assert.deepEqual(Array.from(p.patterns[7].bytes), Array.from(D.EMPTY_PATTERN));
  assert.equal(p.patterns[7].length, 0);
  assert.deepEqual({ beats: p.patterns[7].beats, beatNote: p.patterns[7].beatNote, measures: p.patterns[7].measures, errorCorrect: p.patterns[7].errorCorrect, swing: p.patterns[7].swing },
    { beats: 4, beatNote: 1, measures: 1, errorCorrect: 5, swing: 0 });
});

test('a pattern the OS recorded on its panel (3/4, 6 measures, swing 62 %, 1/8): read and rebuilt byte for byte', () => {
  // from check_drumtraks.mjs "record": MIDI notes (three-byte, own volume), a 252-tick filler, an accented panel hit
  const b = bytes('03 33 86 00 40 c8 18 48 c8 18 49 c8 fc 20 54 14 18 4c 58 18 80');
  const p = D.decodePattern(b);
  assert.deepEqual([p.beats, D.BEAT_NOTES[p.beatNote], p.measures, D.SWING[p.swing], D.ERROR_CORRECT[p.errorCorrect], p.length], [3, '1/4', 6, 62, '1/8', 432]);
  assert.deepEqual(p.events.map((e) => [e.tick, D.DRUMS[e.drum].name, e.accent, e.volume ?? null, e.pitch ?? null]),
    [[0, 'Bass', false, 12, 8], [24, 'Open Hi-Hat', false, 12, 8], [48, 'Claps', false, 12, 8], [384, 'Tom 2', true, null, null], [408, 'Cabasa', false, 5, 8]]);
  assert.equal(p.extends, 1);
  assert.deepEqual(Array.from(D.encodePattern(p)), Array.from(b));
  assert.equal(D.patternTicks(p), 432);
});

test('an appended pattern (COPY/APPEND TO on the OS): the loop runs past the time signature', () => {
  const p = D.decodePattern(bytes('03 25 82 00 40 c8 90 40 c8 90 80'));
  assert.equal(p.length, 288);
  assert.equal(D.patternTicks(p), 144);
  assert.deepEqual(p.events.map((e) => e.tick), [0, 144]);
  assert.deepEqual(Array.from(D.encodePattern(p)), Array.from(bytes('03 25 82 00 40 c8 90 40 c8 90 80')));
});

test('erased notes keep their bits with E set: read as time only, dropped when the pattern is rebuilt', () => {
  const p = D.decodePattern(bytes('04 05 81 00 01 0c 31 0c 07 48 80'));
  assert.equal(p.erased, 1);
  assert.deepEqual(p.events.map((e) => [e.tick, e.drum, e.accent]), [[0, 1], [24, 7]].map(([t, d]) => [t, d, false]));
  assert.equal(p.length, 96);
  assert.deepEqual(Array.from(D.encodePattern(p)), Array.from(bytes('04 05 81 00 01 18 07 48 80')));
});

test('long gaps are carried by 252-tick fillers (as the OS lays them), an empty pattern keeps its END at 0', () => {
  const b = D.encodePattern({ beats: 1, beatNote: 7, errorCorrect: 7, swing: 0, measures: 99, events: [{ tick: 296, drum: 2, accent: false }] });
  assert.deepEqual(Array.from(b), [0x81, 0x87, 0xe3, 252, 0x20, 44, 0x02, 1, 0x80]);
  assert.equal(D.decodePattern(b).length, 297);
  assert.deepEqual(Array.from(D.encodePattern({ beats: 4, beatNote: 1, errorCorrect: 5, swing: 0, measures: 1, events: [], length: 0 })), Array.from(D.EMPTY_PATTERN));
  // the beat value's three bits sit in the prologue's top bits (d2 d1 d0)
  for (let n = 0; n < 8; n++) assert.equal(D.decodePattern(D.encodePattern({ beats: 5, beatNote: n, errorCorrect: 9, swing: 5, measures: 99, events: [] })).beatNote, n);
});

test('a song built on the OS\'s panel (BUILD MODE): initial tempo, patterns, an empty step, volume and tempo changes', () => {
  const b = bytes('22 05 05 e0 92 a4 07 c0');
  const s = D.decodeSong(b);
  assert.equal(s.tempo, 34);
  assert.equal(D.TEMPO_BPM[34], 103);
  assert.deepEqual(s.steps.map((x) => [x.kind, x.pattern ?? x.amount ?? null]), [['pattern', 5], ['pattern', 5], ['empty', null], ['volume', -2], ['tempo', 4], ['pattern', 7]]);
  assert.deepEqual(Array.from(D.encodeSong(s)), Array.from(b));
  assert.deepEqual(Array.from(D.encodeSong({ tempo: null, steps: [] })), Array.from(D.EMPTY_SONG));
  // a tempo change moves the tempo number the other way (0 = 250 BPM): +4 faster
  assert.equal(D.tempoAfter(34, 4), 30);
  assert.equal(D.tempoAfter(125, -7), 127);
  const plan = songPlan(s, D.parseMemory(D.emptyMemory()).patterns);
  assert.deepEqual(plan.map((x) => [x.tempo, x.vol]), [[34, 0], [34, 0], [34, 0], [34, -2], [30, -2], [30, -2]]);
});

test('the tempo table: 128 tempo numbers from 250 to 40 BPM, 100 BPM at power on', () => {
  assert.equal(D.TEMPO_BPM.length, 128);
  assert.equal(D.TEMPO_BPM[0], 250);
  assert.equal(D.TEMPO_BPM[127], 40);
  assert.equal(D.TEMPO_BPM[D.POWER_ON_TEMPO], 100);
  for (let n = 0; n < 128; n++) assert.ok(Math.abs(D.exactBpm(n) - D.TEMPO_BPM[n]) <= 1, `tempo ${n}`);
});

test('memory: replacing a pattern or song moves the rest and keeps the pointers right; overflow is refused', () => {
  const m0 = M.demoMemory();
  const p0 = D.parseMemory(m0);
  const big = D.encodePattern({ beats: 4, beatNote: 1, errorCorrect: 9, swing: 0, measures: 8, events: Array.from({ length: 700 }, (_, i) => ({ tick: i, drum: i % 13, accent: false, volume: 3, pitch: 4 })) });
  const m1 = D.replacePattern(m0, 40, big);
  const p1 = D.parseMemory(m1);
  assert.ok(p1.valid);
  assert.deepEqual(Array.from(p1.patterns[40].bytes), Array.from(big));
  for (const k of [0, 1, 2, 39, 41, 99]) assert.deepEqual(Array.from(p1.patterns[k].bytes), Array.from(p0.patterns[k].bytes));
  assert.equal(p1.free, p0.free - (big.length - 5));
  const m2 = D.replaceSong(m1, 9, D.encodeSong({ tempo: 3, steps: [{ kind: 'pattern', pattern: 40 }] }));
  assert.deepEqual(D.parseMemory(m2).songs[0].steps, p0.songs[0].steps);
  assert.throws(() => D.replacePattern(m1, 41, big.subarray(0) && new Uint8Array(7000).fill(0x80)), /holds/);
});

test('dump: request, frame (15360 nibbles, the low one first), the memory back; the pattern marker', () => {
  const m = M.demoMemory();
  const f = D.dumpFrame(m);
  assert.equal(f.length, 15364);
  assert.deepEqual(f.slice(0, 5), [0xf0, 0x01, 0x06, m[0] & 15, m[0] >> 4]);
  assert.ok(D.isDump(f));
  assert.deepEqual(Array.from(D.decodeDump(f)), Array.from(m));
  assert.ok(D.isRequest(D.REQUEST));
  assert.ok(def.isRequest([0xf0, 0x01, 0x00, 0xf7]));
  assert.ok(def.recognise(f));
  assert.ok(def.isOwn([0xf0, 0x01, 0x7f, 0xf7]));
  assert.match(def.describe(f), /3 patterns, 1 songs/);
  assert.match(def.describe([0xf0, 0x01, 0x7f, 0xf7]), /pattern marker/);
  assert.ok(def.fullDump[0].accept(f));
  const items = def.libraryItems([[0xf0, 0x01, 0x7f, 0xf7], f]);
  assert.equal(items.length, 1);
  assert.equal(items[0].object, 'memory');
  assert.deepEqual(Array.from(items[0].data), Array.from(m));
});

test('the memory object: Send refuses a memory the OS would clear; translators exact within the family', () => {
  const obj = def.objects.find((o) => o.key === 'memory');
  const bad = M.demoMemory();
  bad[0] = 0x93;
  assert.throws(() => obj.sendAll.build(bad), /check/);
  assert.equal(obj.sendAll.build(M.demoMemory()).length, 15364);
  const m = M.demoMemory();
  const c = obj.toCommon(m);
  assert.equal(c.kind, 'sequence');
  assert.deepEqual(Array.from(obj.fromCommon(c, D.emptyMemory()).data), Array.from(m));
  const other = obj.fromCommon({ kind: 'patch' }, m);
  assert.deepEqual(Array.from(other.data), Array.from(m));
  assert.ok(other.report.dropped.length);
  const info = Object.fromEntries(obj.params.map((p) => [p.key, p.get(m)]));
  assert.deepEqual(info, { percent: 99, free: D.parseMemory(m).free, patterns: 3, songs: 1 });
});

test('the mix: CC 1 / pitch bend and the drum\'s key set one instrument; a rhythm translator by MIDI keys', () => {
  assert.deepEqual(M.volumeMessages(1, 5, 14), [[0xbe, 1, 127], [0xbe, 1, 44], [0x9e, 40, 64], [0x9e, 40, 0]]);
  assert.deepEqual(M.tuningMessages(12, 3, 0), [[0xe0, 0, 100], [0x90, 58, 64], [0x90, 58, 0]]);
  const obj = def.objects.find((o) => o.key === 'mix');
  assert.equal(obj.params.length, 26);
  assert.deepEqual(Array.from(obj.init()), [...Array(13).fill(12), ...Array(13).fill(8)]);
  const vol3 = obj.params.find((p) => p.key === 'vol3');
  assert.deepEqual(vol3.send(9, { channel: 2 }), M.volumeMessages(3, 9, 2));
  const d = obj.init(); d[2] = 7; d[13 + 4] = 15;
  const c = obj.toCommon(d);
  assert.equal(c.kind, 'rhythm');
  assert.equal(c.notes.find((n) => n.name === 'Rim').level, 7 / 15);
  assert.deepEqual(Array.from(obj.fromCommon(c, obj.init()).data), Array.from(d));
  const fromGm = obj.fromCommon({ kind: 'rhythm', notes: [{ note: 38, level: 1 }, { note: 42, level: 0 }, { note: 80, level: 1 }] }, obj.init());
  assert.equal(fromGm.data[1], 15, 'key 38 is the snare');
  assert.equal(fromGm.data[7], 0, 'key 42 the closed hi-hat');
  assert.ok(fromGm.report.dropped.some((x) => /no drum/.test(x)));
  assert.equal(M.drumLabel(7).label, 'Closed Hi-Hat');
  assert.match(M.drumLabel(0).text, /CH 1; MIDI keys 35, 36/);
});

test('the keys: Table 1 for the 13 drums (the key each is sent on first), 65-80 the tune keys', () => {
  assert.deepEqual(D.DRUMS.map((x) => x.send), [36, 40, 37, 43, 47, 49, 51, 44, 46, 39, 54, 56, 58]);
  assert.deepEqual(D.DRUMS.map((x) => x.ch), [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6, 6]);
  assert.equal(D.drumOfKey(35), 0);
  assert.equal(D.drumOfKey(48), null);
  assert.equal(D.tuneKey(15), 65);
  assert.equal(D.tuningOfKey(80), 0);
  assert.equal(D.tuningOfKey(84), 0);
});

test('demo mode answers as the OS: the dump, a load kept only when it passes the check', () => {
  const sim = M._test.simulate();
  const [reply] = sim.handle(D.REQUEST);
  assert.ok(D.isDump(reply));
  const m = D.replaceSong(M.demoMemory(), 4, D.encodeSong({ tempo: 1, steps: [{ kind: 'pattern', pattern: 2 }] }));
  sim.handle(D.dumpFrame(m));
  assert.deepEqual(Array.from(sim.state.mem), Array.from(m));
  const bad = Uint8Array.from(m); bad[0] = 0;
  sim.handle(D.dumpFrame(bad));
  assert.ok(D.parseMemory(sim.state.mem).songs.every((s) => !s.steps.length));
});

/** A context like the generic module's, enough for the pages. */
function fakeG() {
  const listeners = {};
  const g = {
    def, objectData: {}, loadedKeys: new Set(), connected: false, channel: 14, sent: [],
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); (listeners.object || []).forEach((f) => f(key)); },
    on(ev, f) { (listeners[ev] ??= []).push(f); return () => {}; },
    error: (e) => { throw e; },
    client: { send: async (b) => g.sent.push([...b]), sendNow: (b) => g.sent.push([...b]) },
  };
  g.objectData.memory = M.demoMemory();
  return g;
}

test('Patterns page: the pattern list, its settings, the grid (a click adds a note), the note\'s values', async () => {
  const restore = installFakeDom();
  try {
    const { patternsPage } = await import('../js/devices/defs/seq-drumtraks-patterns.js');
    const g = fakeG();
    const root = document.createElement('div');
    patternsPage(root, g);
    const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
    assert.equal(sel.findAll((e) => e.tagName === 'OPTION').length, 99);
    assert.match(sel.findAll((e) => e.tagName === 'OPTION')[0].textContent, /^00 \(4\/4, 2 meas\., 24 notes\)/);
    // the drum rows are named as the panel's keys
    assert.ok(root.textContent.includes('Closed Hi-Hat'));
    // pick pattern 05 (empty) and click the snare row at step 3 (a 1/16 grid: tick 18)
    change(sel, '5');
    const svgEl = root.findAll((e) => e.tagName === 'SVG')[0];
    svgEl.getBoundingClientRect = () => ({ left: 0, top: 0 });
    svgEl.listeners.click[0]({ clientX: 3 * 16 + 4, clientY: 1 * 20 + 5 });
    let p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual(p.events.map((e) => [e.tick, e.drum]), [[18, 1]]);
    assert.equal(p.length, 96, 'the first note gives an empty pattern its loop');
    // accent on, then its own volume
    const selects = () => root.findAll((e) => e.tagName === 'SELECT');
    const field = (label) => root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => e.tagName === 'SELECT' || e.tagName === 'INPUT')[0];
    change(field('Accent'), '1');
    change(field('Volume'), '3');
    p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual(p.events.map((e) => [e.tick, e.drum, e.accent, e.volume, e.pitch]), [[18, 1, true, 3, 8]]);
    // the time signature: 7/8 over 2 measures
    change(field('Beats per measure'), '7');
    change(field('Beat note'), '3');
    change(field('# of measures'), '2');
    p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual([p.beats, p.beatNote, p.measures, p.length], [7, 3, 2, 168]);
    assert.equal(selects().length, 5, 'the pattern, grid, beat note, error correct and swing lists (no note picked)');
    assert.ok(D.parseMemory(g.objectData.memory).valid);
  } finally { restore(); }
});

test('Songs page: steps added and changed as BUILD MODE makes them', async () => {
  const restore = installFakeDom();
  try {
    const { songsPage } = await import('../js/devices/defs/seq-drumtraks-songs.js');
    const g = fakeG();
    const root = document.createElement('div');
    songsPage(root, g);
    const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
    change(sel, '3');
    const button = (t) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === t)[0];
    button('Add step').click();
    button('Add step').click();
    const rows = () => root.findAll((e) => e.tagName === 'TR');
    // step 01: a tempo change of +4 (faster)
    const kind1 = rows()[2].findAll((e) => e.tagName === 'SELECT')[0];
    change(kind1, 'tempo');
    change(rows()[2].findAll((e) => e.tagName === 'SELECT')[1], '4');
    const tempo = root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith('Initial tempo'))[0].findAll((e) => e.tagName === 'SELECT')[0];
    change(tempo, '36');
    const s = D.parseMemory(g.objectData.memory).songs[3];
    assert.deepEqual(Array.from(s.bytes), [36, 0, 0xa4, 0xc0]);
    await settle();
  } finally { restore(); }
});

test('the OS in the emulator: every check as the OS (when the OS image is in re/)', { skip: !fs.existsSync(ROM), timeout: 300000 }, async () => {
  const { check, allOk } = await import('../tools/sequential/check_drumtraks.mjs');
  const res = check(fs.readFileSync(ROM));
  assert.ok(allOk(res), JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => x.ok) : v.ok]))));
});
