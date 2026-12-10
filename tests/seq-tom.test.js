// Sequential Circuits TOM: the program memory codec (songs and patterns, as its OS v1.6 keeps them), the dump
// messages, the instrument messages, the Branch / Head Library hooks, the Patterns and Songs pages, and (when the OS
// image is in re/) the whole check against the OS in its emulator (tools/sequential/check_tom.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import def, * as M from '../js/devices/defs/seq-tom.js';
import * as D from '../js/devices/defs/seq-tom-data.js';

const ROM = 're/sequential/tom/work/tom16.bin';
const SOUNDS = 're/sequential/tom/fw/x/TOMinbth.bin';
const bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));
const ev = (tick, sound, x = {}) => ({ tick, sound, pan: 3, tuning: 16, volume: 5, improv: false, reverse: false, ...x });

test('a cleared memory: 200 pointers to single 00 bytes from 846E, the end at 8536, as the OS clears it (082A)', () => {
  const m = D.emptyMemory();
  const p = D.parseMemory(m);
  assert.equal(m.length, 602);
  assert.ok(p.valid && p.kept);
  assert.equal(p.end, 0x8536);
  assert.equal(p.songs[0].addr, 0x846e);
  assert.equal(p.patterns[0].addr, 0x846e + 100);
  assert.ok(p.songs.every((s) => s.empty) && p.patterns.every((x) => x.empty));
  assert.equal(D.percentFree(m), 99, 'Memory Status page 1 shows "1 99" (8 KB)');
  assert.equal(D.freeBytes(m), 0xa000 - 0x8536);
  assert.equal(D.percentFree(m, 32), 99);
  // an empty pattern reads with the settings a new one gets (09B9: 4/4, improv 50 %, one measure)
  assert.deepEqual([p.patterns[7].beats, p.patterns[7].beatNote, p.patterns[7].measures, p.patterns[7].improv, p.patterns[7].loop], [4, 1, 1, 50, 96]);
  assert.deepEqual([p.songs[3].tempo, p.songs[3].tempoOn, p.songs[3].human], [100, false, 0]);
});

test('a pattern the OS recorded (6/8, 3 measures, improv 30 %, stack, panel and MIDI notes): read and rebuilt byte for byte', () => {
  // from check_tom.mjs "record": Snare tuned 20, volume 7, pan L; Open Hi Hat 10, pan R; Bass reversed; the Trigger
  // Out; a MIDI Crash after a pitch bend (tuning 25) at velocity 40 (volume 3)
  const b = bytes('46 9e 83 0c 42 a7 0c 88 55 0c c1 85 0c de 85 18 cc cb 90 de 00');
  const p = D.decodePattern(b);
  assert.deepEqual([p.beats, D.BEAT_NOTES[p.beatNote], p.measures, p.improv, p.stack, p.loop, p.length], [6, '08', 3, 30, true, 216, 216]);
  assert.deepEqual(p.events.map((e) => [e.tick, e.sound, e.pan, e.tuning, e.volume, e.reverse, e.improv]),
    [[12, 1, 1, 20, 7, false, false], [24, 4, 2, 10, 5, false, false], [36, 0, 3, 16, 5, true, false], [48, 15, 3, 16, 5, false, false], [72, 6, 3, 25, 3, false, false]]);
  assert.equal(p.fillers, 1, 'the closing DE 00 carries the time to the loop point');
  assert.deepEqual(Array.from(D.encodePattern(p)), Array.from(b));
});

test('event times: one byte up to 255, then a low and a high byte; gaps over 3FFF carried by DE 00 events', () => {
  const b = D.encodePattern({ beats: 63, beatNote: 0, measures: 9, events: [ev(1000, 2), ev(20000, 3)] });
  assert.deepEqual(Array.from(b.subarray(0, 7)), [0x3f, 0x00, 0x09, 0xe8, 0x03, 0xc4, 0x85]);
  const p = D.decodePattern(b);
  assert.deepEqual(p.events.map((e) => e.tick), [1000, 20000]);
  assert.equal(p.loop, 9 * 63 * 48);
  assert.equal(p.length, p.loop);
  assert.ok(p.fillers >= 2);
  // the beat note's three bits sit in the header's top bits (n2 n1 n0)
  for (let n = 0; n < 8; n++) assert.equal(D.decodePattern(D.encodePattern({ beats: 5, beatNote: n, measures: 2, events: [] })).beatNote, n);
  // notes at or past the loop are left out; an erased pattern is a single 00
  assert.equal(D.decodePattern(D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(95, 0), ev(96, 1)] })).events.length, 1);
  assert.deepEqual(Array.from(D.encodePattern({ empty: true })), [0]);
});

test('Copy/Append to and Reframe as the OS does them', () => {
  const a = D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(0, 0), ev(48, 1)] });
  const b = D.encodePattern({ beats: 4, beatNote: 1, measures: 2, improv: 10, events: [ev(12, 5), ev(100, 6)] });
  const c = D.encodePattern({ beats: 3, beatNote: 1, measures: 1, events: [ev(0, 2)] });
  assert.deepEqual(Array.from(D.appendPattern(Uint8Array.of(0), b)), Array.from(b), 'onto an empty pattern: a copy');
  const ab = D.appendPattern(a, b);
  const p = D.decodePattern(ab);
  assert.equal(p.measures, 3);
  assert.equal(p.improv, 0, 'the destination keeps its settings');
  assert.deepEqual(p.events.map((e) => [e.tick, e.sound]), [[0, 0], [48, 1], [108, 5], [196, 6]]);
  assert.equal(D.appendPattern(a, c), null, 'another time signature: refused');
  // the OS's Reframe at tick 30 (check: t17): the notes from 30 on come first
  const os = D.decodePattern(bytes('04 00 81 12 c4 85 18 c6 85 18 de 00 00 c0 85 18 c2 85 06 de 00'));
  assert.deepEqual(os.events.map((e) => [e.tick, e.sound]), [[18, 2], [42, 3], [66, 0], [90, 1]]);
  // songs: the source's steps before the destination's end
  const s1 = D.encodeSong({ tempo: 90, tempoOn: true, human: 3, steps: [{ kind: 'pattern', n: 0 }] });
  const s2 = D.encodeSong({ tempo: 130, human: 8, steps: [{ kind: 'tempo', n: 2 }, { kind: 'pattern', n: 1 }] });
  assert.deepEqual(Array.from(D.appendSong(s1, s2)), [0x5a, 0x83, 0x00, 0xd3, 0x01, 0xff]);
});

test('a song built on the OS\'s panel: initial tempo 97 on, human factor 42, every step kind; texts as the display shows them', () => {
  const b = bytes('61 aa 00 c8 02 cc da df e9 ea 64 ff');
  const s = D.decodeSong(b);
  assert.deepEqual([s.tempo, s.tempoOn, s.human], [97, true, 42]);
  assert.equal(D.initialTempoText(s), ' 097');
  assert.deepEqual(s.steps.map((x) => D.stepText(x).text + (D.stepText(x).dp ? '.' : '')), ['00', ' [', '02', ']4', 'T9', 'T5.', 'U6', 'U1.', '00.']);
  assert.deepEqual(Array.from(D.encodeSong(s)), Array.from(b));
  // every code 00-EF reads to a step that encodes back to it; F0-FF end the song
  for (let c = 0; c < 0xf0; c++) assert.equal(D.stepCode(D.stepOf(c)), c);
  assert.equal(D.stepOf(0xf5).kind, 'end');
  assert.equal(D.tempoStep(9), 25);
});

test('what a song plays: repeats, a sub song with its own tempo, tempo and volume changes (the OS\'s stepping)', () => {
  const pats = [], songs = [];
  pats[0] = D.encodePattern({ beats: 4, beatNote: 1, measures: 1, events: [ev(0, 0)] });
  pats[1] = D.encodePattern({ beats: 3, beatNote: 1, measures: 2, events: [ev(0, 6)] });
  pats[2] = D.encodePattern({ beats: 2, beatNote: 3, measures: 1, events: [ev(6, 4)] });
  songs[0] = D.encodeSong({ tempo: 150, tempoOn: true, steps: [{ kind: 'repeat' }, { kind: 'pattern', n: 0 }, { kind: 'endRepeat', n: 1 }, { kind: 'volume', n: 3, softer: true }, { kind: 'subsong', n: 4 }, { kind: 'tempo', n: 4 }, { kind: 'pattern', n: 2 }] });
  songs[4] = D.encodeSong({ tempo: 90, tempoOn: true, steps: [{ kind: 'pattern', n: 1 }, { kind: 'volume', n: 6 }, { kind: 'pattern', n: 2 }] });
  const p = D.parseMemory(D.buildMemory(songs, pats));
  const plan = D.songPlan(p.songs, p.patterns, 0);
  // as the OS played it from MIDI clock (check_tom.mjs "play")
  assert.deepEqual(plan.steps.map((s) => `${s.n}@${s.tick} L${s.level} ${s.tempo}`), ['0@0 L7 150', '0@96 L7 150', '1@192 L4 90', '2@336 L10 90', '2@360 L10 100']);
  assert.equal(plan.ticks, 384);
  assert.equal(D.volumeDac(5, 7), 7);
  assert.equal(D.volumeDac(0, 13), 0, 'volume 00 is silent');
  // an empty pattern stops the song
  const stop = D.parseMemory(D.buildMemory([D.encodeSong({ tempo: 100, steps: [{ kind: 'pattern', n: 0 }, { kind: 'pattern', n: 5 }] })], pats));
  assert.match(D.songPlan(stop.songs, stop.patterns, 0).stop, /pattern 05 is empty/);
});

test('memory: replacing a pattern or song moves the rest and keeps the pointers right; the RAM limits what can be sent', () => {
  const m0 = M.demoMemory();
  const p0 = D.parseMemory(m0);
  assert.ok(p0.valid);
  const big = D.encodePattern({ beats: 4, beatNote: 1, measures: 8, events: Array.from({ length: 300 }, (_, i) => ev(i * 2, i % 15)) });
  const m1 = D.replacePattern(m0, 40, big);
  const p1 = D.parseMemory(m1);
  assert.ok(p1.valid);
  assert.deepEqual(Array.from(p1.patterns[40].bytes), Array.from(big));
  for (const k of [0, 1, 2, 39, 41, 99]) assert.deepEqual(Array.from(p1.patterns[k].bytes), Array.from(p0.patterns[k].bytes));
  assert.equal(m1.length, m0.length + big.length - 1);
  const many = D.buildMemory([], Array.from({ length: 20 }, () => big));
  assert.ok(!D.fits(many, 8) && D.fits(many, 24));
  assert.match(M.sendProblem(many, 8), /8 KB/);
  assert.equal(M.sendProblem(many, 24), null);
  const bad = Uint8Array.from(m0); bad[0] = 0x70;
  assert.match(M.sendProblem(bad), /check/);
});

test('dump: request, frame (the memory in use as nibbles, the low one first), the memory back; the pattern marker', () => {
  const m = M.demoMemory();
  const f = D.dumpFrame(m);
  assert.equal(f.length, 4 + 2 * m.length);
  assert.deepEqual(f.slice(0, 5), [0xf0, 0x01, 0x0e, m[0] & 15, m[0] >> 4]);
  assert.ok(D.isDump(f));
  assert.deepEqual(Array.from(D.decodeDump(f)), Array.from(m));
  assert.ok(def.isRequest([0xf0, 0x01, 0x00, 0xf7]) && def.isRequest([0xf0, 0x01, 0x00]));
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

test('the memory object: Send refuses what the OS would clear or the RAM cannot hold; translators exact within the family', () => {
  const obj = def.objects.find((o) => o.key === 'memory');
  const bad = M.demoMemory(); bad[0] = 0x93;
  assert.throws(() => obj.sendAll.build(bad, {}), /check/);
  assert.equal(obj.sendAll.build(M.demoMemory(), {}).length, 4 + 2 * M.demoMemory().length);
  const m = M.demoMemory();
  const c = obj.toCommon(m);
  assert.equal(c.kind, 'sequence');
  assert.deepEqual(Array.from(obj.fromCommon(c, D.emptyMemory()).data), Array.from(m));
  const other = obj.fromCommon({ kind: 'patch' }, m);
  assert.deepEqual(Array.from(other.data), Array.from(m));
  assert.ok(other.report.dropped.length);
  const shown = Object.fromEntries(obj.params.map((p) => [p.key, p.dynamic(m, { settings: { tomRamKB: 16 } }).options[0][1]]));
  assert.deepEqual(shown, { percent: `${D.percentFree(m, 16)} %`, free: String(D.freeBytes(m, 16)), bytes: `${m.length} bytes`, patterns: '3', songs: '1' });
});

test('the instrument settings: pitch bend, CC 1, a pan key and the sound\'s key set one sound; a rhythm translator', () => {
  assert.deepEqual(M.soundMessages(1, { pan: 1, tuning: 20, volume: 7 }, 2), [[0xb2, 1, 127], [0xb2, 1, 104], [0xe2, 0, 82], [0x92, 62, 64], [0x82, 62, 0], [0x92, 40, 104], [0x82, 40, 0]]);
  assert.equal(M.velocityOf(1), 8);
  assert.equal(M.velocityOf(0), 1);
  const obj = def.objects.find((o) => o.key === 'mix');
  assert.equal(obj.params.length, 45);
  assert.deepEqual(Array.from(obj.init()), Array.from({ length: 32 }, (_, i) => (i & 1 ? 0x85 : 0xc0)));
  const d = obj.init();
  const tune3 = obj.params.find((p) => p.key === 'tune3');
  d[7] = (9 << 3) | 5;
  assert.deepEqual(tune3.send(9, { channel: 0 }, d), M.soundMessages(3, { pan: 3, tuning: 9, volume: 5 }, 0));
  d[2 * 6] = 0x80; d[2 * 6 + 1] = (2 << 3) | 6;
  const c = obj.toCommon(d);
  assert.equal(c.kind, 'rhythm');
  assert.deepEqual(c.notes.find((n) => n.note === 51), { note: 51, name: 'Crash', level: 6 / 7, coarse: 0, tuning: 2, pan: 1 });
  assert.deepEqual(Array.from(obj.fromCommon(c, obj.init()).data), Array.from(d));
  const fromGm = obj.fromCommon({ kind: 'rhythm', notes: [{ note: 38, level: 1, pan: -1 }, { note: 42, level: 0 }, { note: 80, level: 1 }] }, obj.init());
  assert.equal(fromGm.data[3] & 7, 7, 'key 38 is the snare');
  assert.equal(fromGm.data[2], 0x40, 'panned left');
  assert.equal(fromGm.data[11] & 7, 0, 'key 42 the closed hi-hat');
  assert.ok(fromGm.report.dropped.some((x) => /no sound/.test(x)));
  assert.equal(M.soundLabel(4).label, 'Open Hi Hat');
  assert.match(M.soundLabel(0).text, /pad 1; MIDI keys 35, 36/);
  assert.match(M.soundLabel(15).text, /Claps pad with CARTRIDGE/);
});

test('the keys: 35-60 as the receive table (343F), the keys the TOM sends (3459)', () => {
  assert.deepEqual(D.SOUNDS.map((x) => x.key), [36, 40, 43, 47, 46, 44, 51, 39, 48, 50, 52, 53, 55, 57, 59, 60]);
  const table = [0, 0, 7, 1, 7, 1, 2, 5, 2, 5, 3, 4, 3, 8, 6, 9, 6, 10, 11, null, 12, null, 13, null, 14, 15];
  for (let k = 35; k <= 60; k++) assert.equal(D.soundOfKey(k), table[k - 35], `key ${k}`);
  assert.equal(D.soundOfKey(34), null);
  assert.equal(D.soundOfKey(61), null);
});

test('demo mode answers as the OS: the dump, a load kept only when it passes the check', () => {
  const sim = M._test.simulate();
  const [reply] = sim.handle(D.REQUEST);
  assert.ok(D.isDump(reply));
  const m = D.replaceSong(M.demoMemory(), 4, D.encodeSong({ tempo: 77, steps: [{ kind: 'pattern', n: 2 }] }));
  sim.handle(D.dumpFrame(m));
  assert.deepEqual(Array.from(sim.state.mem), Array.from(m));
  const bad = Uint8Array.from(m); bad[0] = 0;
  sim.handle(D.dumpFrame(bad));
  assert.deepEqual(Array.from(sim.state.mem), Array.from(D.emptyMemory()));
});

/** A context like the generic module's, enough for the pages. */
function fakeG() {
  const listeners = {};
  const g = {
    def, objectData: {}, loadedKeys: new Set(), connected: false, channel: 0, sent: [],
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); (listeners.object || []).forEach((f) => f(key)); },
    on(ev, f) { (listeners[ev] ??= []).push(f); return () => {}; },
    error: (e) => { throw e; },
    client: { send: async (b) => g.sent.push([...b]), sendNow: (b) => g.sent.push([...b]) },
  };
  g.objectData.memory = M.demoMemory();
  return g;
}

test('Patterns page: the pattern list, its settings, the grid (a click adds a note with the sound\'s settings), the note\'s values', async () => {
  const restore = installFakeDom();
  try {
    const { patternsPage } = await import('../js/devices/defs/seq-tom-patterns.js');
    const g = fakeG();
    const mix = M.initMix(); mix[3] = (21 << 3) | 6; mix[2] = 0x80; // Snare: tuning 21, volume 6, right
    g.objectData.mix = mix;
    const root = document.createElement('div');
    patternsPage(root, g);
    const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
    assert.equal(sel.findAll((e) => e.tagName === 'OPTION').length, 100);
    assert.match(sel.findAll((e) => e.tagName === 'OPTION')[0].textContent, /^00 \(4\/4, 2 meas\., 24 notes\)/);
    assert.ok(root.textContent.includes('Closed Hi Hat') && root.textContent.includes('Trigger Out'));
    // pick pattern 05 (empty) and click the snare row at step 3 (a 1/16 grid: tick 18)
    change(sel, '5');
    const svgEl = root.findAll((e) => e.tagName === 'SVG')[0];
    svgEl.getBoundingClientRect = () => ({ left: 0, top: 0 });
    svgEl.listeners.click[0]({ clientX: 3 * 16 + 4, clientY: 1 * 18 + 5 });
    let p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual(p.events.map((e) => [e.tick, e.sound, e.pan, e.tuning, e.volume]), [[18, 1, 2, 21, 6]]);
    assert.equal(p.loop, 96);
    const field = (label) => root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => e.tagName === 'SELECT' || e.tagName === 'INPUT')[0];
    change(field('Reverse'), '1');
    change(field('Volume'), '3');
    change(field('Pan'), '1');
    p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual(p.events.map((e) => [e.tick, e.sound, e.pan, e.volume, e.reverse]), [[18, 1, 1, 3, true]]);
    // the time signature: 7/8 over 2 measures, improv 25 %, stack on
    change(field('Beats per measure'), '7');
    change(field('Beat note'), '3');
    change(field('Number of measures'), '2');
    change(field('Improv %'), '25');
    change(field('Stack'), '1');
    p = D.parseMemory(g.objectData.memory).patterns[5];
    assert.deepEqual([p.beats, p.beatNote, p.measures, p.improv, p.stack, p.loop], [7, 3, 2, 25, true, 168]);
    assert.ok(D.parseMemory(g.objectData.memory).valid);
  } finally { restore(); }
});

test('Songs page: steps added and changed as Build Song makes them, shown as the display shows them', async () => {
  const restore = installFakeDom();
  try {
    const { songsPage, songEvents } = await import('../js/devices/defs/seq-tom-songs.js');
    const g = fakeG();
    const root = document.createElement('div');
    songsPage(root, g);
    const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
    change(sel, '3');
    const button = (t) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === t)[0];
    button('Add step').click();
    button('Add step').click();
    const rows = () => root.findAll((e) => e.tagName === 'TR');
    // step 01: a tempo change 4, slower
    change(rows()[2].findAll((e) => e.tagName === 'SELECT')[0], 'tempo');
    change(rows()[2].findAll((e) => e.tagName === 'SELECT')[1], '-4');
    assert.ok(rows()[2].textContent.includes('"T4."'));
    const field = (label) => root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => e.tagName === 'SELECT')[0];
    change(field('Initial tempo'), '1');
    change(field('BPM'), '136');
    change(field('Human factor'), '12');
    const s = D.parseMemory(g.objectData.memory).songs[3];
    assert.deepEqual(Array.from(s.bytes), [136, 0x80 | 12, 0x00, 0xde, 0xff]);
    // the demo song as a MIDI file's events: tempo events and notes in the OS's order
    const { events, plan } = songEvents(D.parseMemory(g.objectData.memory), 0);
    assert.equal(plan.steps.length, 6);
    assert.ok(events.some((e) => e.bytes[0] === 0xff && e.bytes[1] === 0x51));
    await settle();
  } finally { restore(); }
});

test('the OS in the emulator: every check as the OS (when the OS image is in re/)', { skip: !fs.existsSync(ROM) || !fs.existsSync(SOUNDS), timeout: 300000 }, async () => {
  const { check, allOk } = await import('../tools/sequential/check_tom.mjs');
  const cart = 're/sequential/tom/fw/x/bas8bth.bin';
  const res = check(fs.readFileSync(ROM), fs.readFileSync(SOUNDS), fs.existsSync(cart) ? fs.readFileSync(cart) : null);
  assert.ok(allOk(res), JSON.stringify(Object.fromEntries(Object.entries(res).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => x.ok) : v.ok]))));
});
