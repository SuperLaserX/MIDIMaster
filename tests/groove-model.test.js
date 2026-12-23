// The shared groovebox model (js/devices/generic/groove/model.js) and the registry of groove pages
// (js/devices/generic/groove/views.js): steps and swing, cells that keep notes between columns and fields the model
// does not know, quantize, ranges, General MIDI drum matching, MIDI files out and in (with reports), songs flattened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/devices/generic/groove/model.js';
import { groovePages, registerGrooveView, grooveViewKeys } from '../js/devices/generic/groove/views.js';

const parts = [
  { key: 'R', label: 'R', kind: 'drum', channel: 9, kit: 'k1' },
  { key: '1', label: '1', kind: 'melodic', channel: 0 },
];
const kit = { key: 'k1', label: 'Test kit', map: [
  { note: 36, sound: '909 Kick', pad: 'C2' }, { note: 38, sound: '909 Snare' }, { note: 42, sound: '909 CHH' },
  { note: 46, sound: 'Open Hat' }, { note: 30, sound: 'Scratch' }, { note: 44, sound: '808 Kick' },
] };
const pat = () => G.emptyPattern({ name: 'T', ppq: 96, bars: 1, parts });

test('groove model: lengths, swing and cells', () => {
  const p = pat();
  assert.equal(G.barTicks(p), 384);
  assert.equal(p.length, 384);
  assert.equal(G.barTicks({ ppq: 96, timeSig: [3, 4] }), 288);
  assert.equal(G.barTicks({ ppq: 96, timeSig: [6, 8] }), 288);
  assert.equal(G.swingTick(0, 24), 0);
  assert.equal(G.swingTick(1, 24), 24);
  assert.equal(G.swingTick(1, 24, 0.75), 36);
  assert.equal(G.swingTick(3, 24, 0.75), 84);
  assert.deepEqual(G.cellOf(37, 24, 0.75), { col: 1, offset: 1 });
  assert.deepEqual(G.cellOf(50, 24), { col: 2, offset: 2 });
});

test('groove model: setCell adds on the column, removes the cell, keeps other notes and unknown fields', () => {
  let p = pat();
  p.events.push({ part: 'R', tick: 50, note: 36, vel: 90, gate: 6, lock: { cutoff: 20 } }); // between columns
  p.events.push({ part: 'R', tick: 0, note: 38, vel: 70, gate: 6, cond: '1:2' });
  p = G.setCell(p, { part: 'R', note: 36, col: 0, grid: 24, on: true, vel: 110 });
  assert.equal(p.events.filter((e) => e.note === 36).length, 2);
  const cells = G.rowCells(p, 'R', 36, 24, 16);
  assert.equal(cells[0].length, 1);
  assert.equal(cells[0][0].event.vel, 110);
  assert.equal(cells[2][0].offset, 2, 'the off-grid note stays in the nearest cell with its offset');
  p = G.setCell(p, { part: 'R', note: 36, col: 0, grid: 24, on: false });
  assert.equal(p.events.filter((e) => e.note === 36).length, 1);
  assert.deepEqual(p.events.find((e) => e.note === 36).lock, { cutoff: 20 }, 'fields the model does not know are kept');
  assert.equal(p.events.find((e) => e.note === 38).cond, '1:2');
});

test('groove model: quantize, ranges, time and transpose', () => {
  let p = pat();
  p.events = [{ part: '1', tick: 29, note: 60, vel: 100, gate: 10 }, { part: 'R', tick: 47, note: 36, vel: 100, gate: 5 }];
  const q = G.quantize(p, { grid: 24 });
  assert.deepEqual(q.events.map((e) => e.tick), [24, 48]);
  const half = G.quantize(p, { grid: 24, strength: 0.5, parts: ['1'] });
  assert.deepEqual(half.events.map((e) => [e.part, e.tick]).sort(), [['1', 26], ['R', 47]]);
  const copied = G.copyRange(p, '1', 24, 48);
  assert.deepEqual(copied.map((e) => e.tick), [5]);
  p = G.pasteRange(p, '1', 96, copied);
  assert.ok(p.events.some((e) => e.part === '1' && e.tick === 101));
  const ins = G.insertTime(p, 96, 384);
  assert.equal(ins.length, 768);
  assert.ok(ins.events.some((e) => e.tick === 485));
  const del = G.deleteTime(ins, 96, 384);
  assert.deepEqual(del.events.map((e) => e.tick).sort((a, b) => a - b), p.events.map((e) => e.tick).sort((a, b) => a - b));
  const tr = G.transpose(p, 12);
  assert.ok(tr.events.filter((e) => e.part === '1').every((e) => e.note === 72));
  assert.ok(tr.events.filter((e) => e.part === 'R').every((e) => e.note === 36), 'drum notes are sounds: not transposed');
});

test('groove model: General MIDI drum notes from sound names', () => {
  const cases = { 'Kick 1': 36, '909 Kick': 36, 'BD': 36, 'Snare': 38, 'Rim Shot': 37, 'Hand Clap': 39, 'CHH': 42, 'Closed Hi-Hat': 42,
    'Open Hi-Hat': 46, 'OHH': 46, 'Pedal HH': 44, 'Crash': 49, 'Ride Bell': 53, 'Low Tom': 45, 'Hi Tom': 50, 'Cowbell': 56,
    'Tambourine': 54, 'Shaker': 70, 'Claves': 75, 'Scratch': null, '': null };
  for (const [name, n] of Object.entries(cases)) assert.equal(G.gmNoteOf(name), n, name);
  const t = G.gmTable(kit);
  assert.equal(t.toGm.get(36), 36);
  assert.equal(t.toGm.get(44), 36, 'a second kick also plays as the GM kick');
  assert.equal(t.fromGm.get(36), 36, 'GM 36 comes back to the first kick of the map');
  assert.equal(t.toGm.get(46), 46);
  assert.deepEqual(t.unmatched.map((m) => m.note), [30]);
});

test('groove model: a pattern to a MIDI file and back', () => {
  const p = { ...pat(), tempo: 135, events: [
    { part: 'R', tick: 0, note: 36, vel: 120, gate: 12, offVel: 64 }, { part: 'R', tick: 96, note: 38, vel: 100, gate: 12 },
    { part: 'R', tick: 96, note: 30, vel: 100, gate: 12 },
    { part: '1', tick: 0, note: 48, vel: 90, gate: 90 }, { part: '1', tick: 90, note: 48, vel: 80, gate: 90 },
    { part: '1', tick: 10, ctl: 'cutoff', value: 70 }, { part: '1', tick: 20, ctl: 74, value: 30 },
  ] };
  const { bytes, report } = G.patternToSmf(p, { cc: (part, ctl) => (ctl === 'cutoff' ? 71 : null) });
  assert.deepEqual(report, []);
  const f = G.readSmfTicks(bytes);
  assert.equal(f.ppq, 96);
  assert.equal(f.tempo, 135);
  assert.deepEqual(f.timeSig, [4, 4]);
  assert.equal(f.tracks.length, 2);
  const drums = f.tracks[0].events.filter((e) => e.note !== undefined);
  assert.deepEqual(drums.map((e) => [e.tick, e.channel, e.note, e.vel, e.gate]), [[0, 9, 36, 120, 12], [96, 9, 38, 100, 12], [96, 9, 30, 100, 12]]);
  const mel = f.tracks[1].events;
  assert.deepEqual(mel.filter((e) => e.note !== undefined).map((e) => [e.tick, e.gate]), [[0, 90], [90, 90]], 'a repeated note is not cut by its own off');
  assert.deepEqual(mel.filter((e) => e.cc !== undefined).map((e) => [e.tick, e.cc, e.value]), [[10, 71, 70], [20, 74, 30]]);
  assert.deepEqual(drums.map((e) => e.offVel), [64, 0, 0], 'the note-off velocity from offVel, else 0');
  // back into an empty pattern
  const back = G.smfToPattern(bytes, pat(), { ctlOf: (part, n) => (n === 71 ? 'cutoff' : n) });
  assert.deepEqual(back.report, []);
  const strip = (e) => ({ ...e });
  // notes come back with their note-off velocity (offVel; 0 where the pattern had none)
  assert.deepEqual(back.pattern.events.map(strip), G.sortEvents(p).events.map((e) => (e.note !== undefined ? { ...e, offVel: e.offVel ?? 0 } : e)));
  assert.equal(back.pattern.tempo, 135);
});

test('groove model: General MIDI drum translation on export and import, with reports', () => {
  const p = { ...pat(), events: [{ part: 'R', tick: 0, note: 44, vel: 100, gate: 6 }, { part: 'R', tick: 24, note: 30, vel: 100, gate: 6 }] };
  const out = G.patternToSmf(p, { gm: true, kits: { k1: kit } });
  const f = G.readSmfTicks(out.bytes);
  assert.deepEqual(f.tracks[0].events.map((e) => e.note), [36, 30], '808 Kick plays as the GM kick; Scratch stays');
  assert.equal(out.report.length, 1);
  assert.match(out.report[0], /no General MIDI drum for 30 Scratch/);
  const gmFile = G.patternToSmf({ ...pat(), parts: [{ ...parts[0] }], events: [{ part: 'R', tick: 0, note: 42, vel: 100, gate: 6 }, { part: 'R', tick: 0, note: 49, vel: 100, gate: 6 }] }).bytes;
  const imp = G.smfToPattern(gmFile, pat(), { gm: true, kits: { k1: kit } });
  assert.deepEqual(imp.pattern.events.map((e) => e.note).sort(), [42, 49]);
  assert.equal(imp.report.length, 1);
  assert.match(imp.report[0], /49 \(Crash Cymbal 1\)/);
});

test('groove model: a MIDI file fitted to the unit, with a report of what did not fit', () => {
  // a 480-ppq file: notes on channel 1 and 10, one on channel 3 (no part), one after the end, one out of range
  const src = { ...G.emptyPattern({ ppq: 480, bars: 2, parts: [...parts, { key: 'x', label: 'x', kind: 'melodic', channel: 2 }] }), tempo: 100, events: [
    { part: '1', tick: 0, note: 60, vel: 100, gate: 240 }, { part: '1', tick: 130, note: 62, vel: 100, gate: 240 },
    { part: 'R', tick: 960, note: 36, vel: 127, gate: 60 }, { part: 'x', tick: 0, note: 60, vel: 100, gate: 60 },
    { part: '1', tick: 1920, note: 60, vel: 100, gate: 60 }, { part: '1', tick: 480, note: 20, vel: 100, gate: 60 },
  ] };
  const bytes = G.patternToSmf(src).bytes;
  const { pattern, report } = G.smfToPattern(bytes, { ...pat(), parts: parts.map((x) => (x.key === '1' ? { ...x, range: [24, 108] } : x)) }, { limits: { grid: 6 } });
  assert.deepEqual(pattern.events.map((e) => [e.part, e.tick, e.note, e.gate]), [['1', 0, 60, 48], ['1', 24, 62, 48], ['R', 192, 36, 12]]);
  assert.equal(pattern.tempo, 100);
  assert.ok(report.some((r) => /Channels 3 have no part/.test(r)));
  assert.ok(report.some((r) => /1 events after the pattern's end/.test(r)));
  assert.ok(report.some((r) => /1 notes outside a part's range/.test(r)));
  assert.ok(report.some((r) => /moved to the unit's timing grid/.test(r)));
});

test('groove model: a song flattened, its mutes and tempo changes', () => {
  const a = { ...pat(), tempo: 120, events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 6 }, { part: '1', tick: 0, note: 60, vel: 100, gate: 6 }] };
  const b = { ...pat(), tempo: 130, events: [{ part: 'R', tick: 96, note: 38, vel: 100, gate: 6 }] };
  const song = { name: 'S', steps: [{ pattern: 'a', repeats: 2 }, { pattern: 'b', repeats: 1 }, { pattern: 'a', mutes: ['1'] }] };
  const { pattern, tempos } = G.flattenSong(song, (k) => ({ a, b }[k]));
  assert.equal(pattern.length, 384 * 4);
  assert.deepEqual(pattern.events.map((e) => [e.tick, e.note]), [[0, 36], [0, 60], [384, 36], [384, 60], [864, 38], [1152, 36]]);
  assert.deepEqual(tempos, [[0, 120], [768, 130], [1152, 120]]);
  const f = G.readSmfTicks(G.songToSmf(song, (k) => ({ a, b }[k])).bytes);
  assert.equal(f.tempo, 120);
  assert.equal(f.tracks[0].events.length, 4);
});

test('groove model: stepPattern changes how a step plays, with the step before unchanged', () => {
  const a = { ...pat(), events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 6 }] };
  const seen = [];
  const stepPattern = (step, p, prev) => { seen.push([step.fill ?? 0, prev && [prev.step.fill ?? 0, prev.pattern === a]]); return step.fill ? { ...p, events: [{ ...p.events[0], note: 50 }] } : p; };
  const song = { steps: [{ pattern: 'a', fill: 1 }, { pattern: 'gone' }, { pattern: 'a' }] };
  const { pattern } = G.flattenSong(song, (k) => ({ a }[k]), { stepPattern });
  assert.deepEqual(pattern.events.map((e) => [e.tick, e.note]), [[0, 50], [384, 36]]);
  assert.deepEqual(seen, [[1, null], [0, [0, false]]], 'a step without a pattern is not asked for');
  assert.deepEqual(G.readSmfTicks(G.songToSmf(song, (k) => ({ a }[k]), { stepPattern }).bytes).tracks[0].events.length, 2);
});

test('groove pages: a registry the definitions choose from', () => {
  for (const k of ['pattern', 'song', 'pads', 'mixer']) assert.ok(grooveViewKeys().includes(k), k);
  assert.deepEqual(groovePages({}).length, 0, 'no groove: no pages');
  const all = groovePages({ groove: { patterns: {}, songs: {}, pads: [{}], mixer: 'parts' } });
  assert.deepEqual(all.map((p) => p.key), ['groove-pattern', 'groove-song', 'groove-pads', 'groove-mixer']);
  assert.deepEqual(groovePages({ groove: { patterns: {} } }).map((p) => p.label), ['Pattern'], 'only what the groove has');
  assert.deepEqual(groovePages({ groove: { pages: ['mixer', 'nothing', 'pattern'], patterns: {}, mixer: 'x', labels: { mixer: 'Parts' } } }).map((p) => p.label), ['Parts', 'Pattern']);
  registerGrooveView('test-scenes', { label: 'Scenes', order: 25, needs: (gr) => !!gr.scenes, load: async () => ({ view: () => null }) });
  assert.deepEqual(groovePages({ groove: { patterns: {}, songs: {}, scenes: {} } }).map((p) => p.label), ['Pattern', 'Song', 'Scenes'], 'a new kind joins without changing the others');
  assert.throws(() => registerGrooveView('x', {}));
});

test('groove model: a time signature a MIDI file cannot hold is written with the same bar length, or said', () => {
  const sigOf = (timeSig) => { const { bytes, report } = G.patternToSmf({ ...pat(), timeSig }); return { bytes: Array.from(bytes), report }; };
  const meta = (b) => { const i = b.findIndex((x, k) => x === 0xff && b[k + 1] === 0x58); return [b[i + 3], 1 << b[i + 4]]; };
  for (const [from, to] of [[[4, 4], [4, 4]], [[7, 8], [7, 8]], [[6, 6], [4, 4]], [[9, 12], [3, 4]], [[3, 12], [1, 4]]]) {
    const r = sigOf(from); assert.deepEqual(meta(r.bytes), to, from.join('/')); assert.ok(!r.report.some((x) => /cannot hold/.test(x)));
  }
  assert.ok(sigOf([5, 6]).report.some((x) => /cannot hold 5\/6/.test(x)));
});
