// Live MIDI capture (groove/capture.js), the bar window of long patterns (model.js windowOf / mergeWindow) and the
// player's clock (tickAt / timeOf) that places what an input plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTake, applyTake, clickTicks } from '../js/devices/generic/groove/capture.js';
import { emptyPattern, windowOf, mergeWindow } from '../js/devices/generic/groove/model.js';
import { createPlayer } from '../js/devices/generic/groove/player.js';

const parts = [{ key: 'A', kind: 'melodic', channel: 0 }, { key: 'R', kind: 'drum', channel: 9 }];
const byChannel = (ch) => parts.find((p) => p.channel === ch)?.key ?? null;
const pat = () => ({ ...emptyPattern({ ppq: 96, bars: 1, parts }), events: [] });

test('notes are paired into velocity and length, a note-off velocity kept', () => {
  const t = createTake({ length: 384, part: byChannel });
  t.input([0x90, 60, 100], 0);
  t.input([0x99, 36, 127], 96);
  t.input([0x80, 60, 40], 48);
  t.input([0x99, 36, 0], 120);
  t.end(200);
  const r = t.result();
  assert.deepEqual(r.events, [
    { part: 'A', tick: 0, note: 60, vel: 100, gate: 48, offVel: 40 },
    { part: 'R', tick: 96, note: 36, vel: 127, gate: 24 },
  ]);
  assert.deepEqual([...r.parts].sort(), ['A', 'R']);
  assert.equal(r.notes, 2);
  assert.deepEqual(r.span, [[0, 201]]);
});

test('quantize moves the start only; a note a hair early in the count-in lands on the first beat', () => {
  const t = createTake({ length: 384, quantize: 24, part: () => 'A' });
  t.input([0x90, 62, 90], -5); // early: on the first beat
  t.input([0x90, 64, 90], -200); // in the count-in: left out
  t.input([0x80, 62, 0], 30);
  t.input([0x90, 65, 80], 37); // -> 48
  t.input([0x80, 65, 0], 70);
  t.end(100);
  const r = t.result();
  assert.deepEqual(r.events.map((e) => [e.tick, e.note, e.gate]), [[0, 62, 30], [48, 65, 33]]);
  assert.equal(r.ignored.countIn, 1);
});

test('loop recording wraps passes onto the pattern; a note held at the end of a pass is cut there', () => {
  const t = createTake({ length: 384, loop: true, part: () => 'A' });
  t.input([0x90, 60, 100], 380);
  t.input([0x80, 60, 0], 400);
  t.input([0x90, 67, 100], 384 + 96);
  t.input([0x80, 67, 0], 384 + 120);
  t.end(900);
  const r = t.result();
  assert.deepEqual(r.events.map((e) => [e.tick, e.note, e.gate]), [[380, 60, 4], [96, 67, 24]]);
  assert.deepEqual(r.span, [[0, 384]]);
});

test('without loop what comes after the end is left out and reported', () => {
  const t = createTake({ length: 384, loop: false, part: () => 'A' });
  t.input([0x90, 60, 100], 400);
  t.input([0x80, 60, 0], 420);
  t.end(500);
  const r = t.result();
  assert.equal(r.events.length, 0);
  assert.equal(r.ignored.late, 1);
  assert.match(applyTake(pat(), r).report.join(' '), /Loop was off/);
});

test('controller moves go to a lane through the ctl hook; moves without a lane are counted', () => {
  const t = createTake({ length: 384, part: () => 'A', ctl: (part, b) => ((b[0] & 0xf0) === 0xb0 && b[1] === 74 ? { ctl: 74, value: b[2] } : null) });
  t.input([0xb0, 74, 10], 0);
  t.input([0xb0, 74, 90], 192);
  t.input([0xb0, 7, 90], 200);
  t.end(300);
  const r = t.result();
  assert.deepEqual(r.events, [{ part: 'A', tick: 0, ctl: 74, value: 10 }, { part: 'A', tick: 192, ctl: 74, value: 90 }]);
  assert.deepEqual([...r.ctls], ['A:74']);
  assert.equal(r.ignored.noLane, 1);
});

test('held notes end at Stop; the result before end() leaves them out', () => {
  const t = createTake({ length: 384, part: () => 'A' });
  t.input([0x90, 60, 100], 10);
  assert.equal(t.result(50).events.length, 0);
  t.end(110);
  const r = t.result();
  assert.equal(r.held, 1);
  assert.equal(r.events[0].gate, 100);
});

test('replace clears the recorded part over the span played; overdub keeps it', () => {
  const p = pat();
  p.events = [
    { part: 'A', tick: 0, note: 48, vel: 100, gate: 24 },
    { part: 'A', tick: 300, note: 50, vel: 100, gate: 24 },
    { part: 'R', tick: 0, note: 36, vel: 100, gate: 6 },
    { part: 'A', tick: 10, ctl: 74, value: 1 },
  ];
  const t = createTake({ length: 384, part: () => 'A' });
  t.input([0x90, 60, 100], 96);
  t.input([0x80, 60, 0], 120);
  t.end(200);
  const r = t.result();
  const rep = applyTake(p, r, { mode: 'replace' });
  assert.deepEqual(rep.pattern.events.map((e) => [e.part, e.tick, e.note ?? e.ctl]), [['R', 0, 36], ['A', 10, 74], ['A', 96, 60], ['A', 300, 50]]);
  assert.match(rep.report[0], /1 note recorded, replacing/);
  const ov = applyTake(p, r, { mode: 'overdub' });
  assert.equal(ov.pattern.events.length, 5);
});

test('clickTicks gives the beats with accents on bar starts, count-in included', () => {
  assert.deepEqual(clickTicks(-384, 192, { ppq: 96 }), [
    { tick: -384, accent: true }, { tick: -288, accent: false }, { tick: -192, accent: false }, { tick: -96, accent: false },
    { tick: 0, accent: true }, { tick: 96, accent: false },
  ]);
  assert.deepEqual(clickTicks(0, 400, { ppq: 96, timeSig: [3, 4] }).filter((c) => c.accent).map((c) => c.tick), [0, 288]);
});

test('windowOf / mergeWindow edit a few bars of a long pattern', () => {
  const p = { ...emptyPattern({ ppq: 96, bars: 8, parts }), events: [0, 384, 400, 800, 1600].map((tick) => ({ part: 'A', tick, note: 60, vel: 100, gate: 24 })) };
  const w = windowOf(p, 384, 768);
  assert.equal(w.length, 384);
  assert.deepEqual(w.events.map((e) => e.tick), [0, 16]);
  w.events = [{ part: 'A', tick: 200, note: 72, vel: 90, gate: 10 }];
  const m = mergeWindow(p, 384, 768, w);
  assert.deepEqual(m.events.map((e) => [e.tick, e.note]), [[0, 60], [584, 72], [800, 60], [1600, 60]]);
  assert.equal(m.length, p.length);
});

test('the player clock places input times as ticks, negative in a count-in', () => {
  let t = 1000;
  const pl = createPlayer({ now: () => t, send: () => {}, timer: { set: () => 1, clear: () => {} } });
  pl.play([], { ppq: 96, length: 384, tempo: 120, delay: 2000 });
  // 120 bpm: 500 ms a beat; tick 0 at 3000
  assert.equal(pl.tickAt(3000), 0);
  assert.equal(pl.tickAt(2000), -192);
  assert.equal(pl.timeOf(96), 3500);
  t = 3250;
  assert.equal(pl.tickAt(), 48);
  pl.stop();
  assert.equal(pl.tickAt(), null);
});
