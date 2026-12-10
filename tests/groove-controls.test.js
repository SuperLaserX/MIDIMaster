// The shared groovebox controls (intdocs/GROOVEBOX_CONTROLS.md §4, queue row 56): drum grid, piano roll, event list,
// knob motion lanes, transport and clock, song list, pad grid, and the groove pages' hook in the generic module.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, change } from './helpers/fakedom.js';
import * as M from '../js/devices/generic/groove/model.js';

const mouse = (type, extra = {}) => Object.assign(new Event(type, { bubbles: false }), { button: 0, clientX: 0, clientY: 0, ...extra });

test('drum grid: cells from the model, a click and a drag write notes, right-click clears, off-grid notes kept', async () => {
  const restore = installFakeDom();
  try {
    const { drumGrid } = await import('../js/core/ui/drumgrid.js');
    let p = M.emptyPattern({ ppq: 96, bars: 1, parts: [{ key: 'R', kind: 'drum' }] });
    p = { ...p, events: [{ part: 'R', tick: 5, note: 36, vel: 90, gate: 10 }] }; // 5 ticks late of step 0
    const grid = 24, cols = 16;
    const rows = [{ key: 38, note: 38, label: 'Snare' }, { key: 36, note: 36, label: 'Kick' }];
    const cell = (row, c) => { const cs = M.rowCells(p, 'R', row.note, grid, cols)[c]; return cs.length ? { on: true, vel: cs[0].event.vel, offset: cs[0].offset, count: cs.length } : null; };
    const heard = [];
    const el = drumGrid({ rows, cols, cell, beat: 4, defaultVel: 100, set: (row, c, s) => { p = M.setCell(p, { part: 'R', note: row.note, col: c, grid, on: s.on, vel: s.vel }); }, onAudition: (row, v) => heard.push([row.note, v]) });
    const cellEl = (r, c) => el.findAll((e) => e.dataset?.r === r && e.dataset?.c === c)[0];
    assert.ok(cellEl(1, 0).classList.contains('on'), 'the late kick shows on step 1');
    assert.ok(cellEl(1, 0).classList.contains('micro'), 'and is marked off the grid');
    cellEl(0, 4).dispatchEvent(mouse('mousedown'));
    cellEl(0, 5).dispatchEvent(mouse('mouseenter'));
    cellEl(0, 6).dispatchEvent(mouse('mouseenter'));
    globalThis.dispatchEvent?.(mouse('mouseup'));
    el.destroy();
    const snares = p.events.filter((e) => e.note === 38).map((e) => e.tick);
    assert.deepEqual(snares, [96, 120, 144], 'a drag paints the steps it passes');
    assert.deepEqual(heard[0], [38, 100]);
    cellEl(0, 5).dispatchEvent(mouse('contextmenu'));
    assert.deepEqual(p.events.filter((e) => e.note === 38).map((e) => e.tick), [96, 144]);
    assert.equal(p.events.find((e) => e.note === 36).tick, 5, 'the off-grid kick is untouched');
  } finally { restore(); }
});

test('piano roll helpers: snap, add, move, stretch, overlap rules', async () => {
  const { snapTick, addNote, moveNote, stretchNote, fixOverlaps } = await import('../js/core/ui/pianoroll.js');
  assert.equal(snapTick(37, 24), 24);
  assert.equal(snapTick(37, 24, true), 48);
  let notes = addNote([], { tick: 50, note: 60, snap: 24, length: 384 });
  assert.deepEqual(notes, [{ tick: 48, note: 60, vel: 100, gate: 24 }]);
  notes = moveNote(notes, notes[0], { dt: 30, dn: 2, snap: 24, length: 384 });
  assert.deepEqual([notes[0].tick, notes[0].note], [72, 62]);
  notes = stretchNote(notes, notes[0], { gate: 70, snap: 24, length: 384 });
  assert.equal(notes[0].gate, 72);
  assert.equal(stretchNote(notes, notes[0], { gate: 1000, length: 384 })[0].gate, 384 - 72, 'not past the pattern\'s end');
  const keep = { tick: 0, note: 60, gate: 96, vel: 100, extra: 'kept' };
  const out = fixOverlaps([keep, { tick: 48, note: 60, gate: 24, vel: 80 }, { tick: 48, note: 60, gate: 10, vel: 70 }]);
  assert.deepEqual(out.map((n) => [n.tick, n.gate, n.vel]), [[0, 48, 100], [48, 10, 70]], 'cut at the next start; the later duplicate wins');
  assert.equal(out[0].extra, 'kept', 'unknown fields stay');
});

test('piano roll element: notes drawn, a right-click removes one', async () => {
  const restore = installFakeDom();
  try {
    const { pianoRoll } = await import('../js/core/ui/pianoroll.js');
    let got = null;
    const el = pianoRoll({ notes: [{ tick: 0, note: 60, gate: 24, vel: 100 }, { tick: 48, note: 64, gate: 24, vel: 90 }], length: 384, snap: 24, beat: 96, range: [48, 72], onChange: (n) => { got = n; } });
    const bars = el.findAll((e) => e.classList.contains('pr-note'));
    assert.equal(bars.length, 2);
    bars[1].dispatchEvent(mouse('contextmenu'));
    assert.deepEqual(got.map((n) => n.note), [60]);
    el.destroy();
  } finally { restore(); }
});

test('event list: positions as bar:beat:tick, typed edits', async () => {
  const restore = installFakeDom();
  try {
    const { eventList, posText, parsePos } = await import('../js/core/ui/eventlist.js');
    assert.equal(posText(96 * 5 + 7, 96), '2:2:07');
    assert.equal(parsePos('2:2:7', 96), 96 * 5 + 7);
    assert.equal(parsePos('2:5', 96), null, 'beat 5 of 4');
    assert.equal(parsePos('100', 96), 100);
    let got = null;
    const el = eventList({ events: [{ part: 'A', tick: 0, note: 60, vel: 100, gate: 24 }, { part: 'A', tick: 24, ctl: 'cutoff', value: 40 }], ppq: 96, part: 'A', onChange: (e) => { got = e; } });
    const inputs = el.findAll((e) => e.tagName === 'INPUT');
    change(inputs[1], 'D4');
    assert.equal(got[0].note, 62);
    const again = () => el.findAll((e) => e.tagName === 'INPUT');
    change(again()[0], '1:2:00');
    assert.equal(got[0].tick, 96);
    change(again().at(-3), '200');
    assert.equal(got[0].vel, 100, 'a velocity over 127 is refused');
  } finally { restore(); }
});

test('motion lanes: values per column, strokes and ramps as events', async () => {
  const { laneValues, strokeEvents, replaceSpan, rampEvents } = await import('../js/core/ui/automation.js');
  const ev = [{ tick: 0, ctl: 'cut', value: 10 }, { tick: 48, ctl: 'cut', value: 20 }, { tick: 30, ctl: 'res', value: 5 }];
  assert.deepEqual(laneValues(ev, 'cut', 24, 4), [10, 10, 20, 20]);
  assert.deepEqual(strokeEvents('cut', [[2, 5], [0, 5], [1, 5], [3, 6]], 24), [{ tick: 0, ctl: 'cut', value: 5 }, { tick: 72, ctl: 'cut', value: 6 }]);
  assert.deepEqual(replaceSpan(ev, 'cut', 24, 96).map((e) => e.tick), [0, 30]);
  const r = rampEvents('cut', 0, 96, 0, 3, 24);
  assert.deepEqual(r.map((e) => e.value), [0, 1, 2, 3]);
});

test('transport: the clock is 24 a quarter note at the tempo, Start and Stop sent once', async () => {
  const { clockScheduler, clockMs, CLOCK, START, STOP } = await import('../js/core/ui/transport.js');
  assert.equal(clockMs(125), 20);
  let t = 0;
  const sent = [];
  const s = clockScheduler({ now: () => t, send: (b) => sent.push(b[0]), bpm: 125, lookahead: 0 });
  s.start();
  for (t = 0; t < 1000; t += 7) s.pump();
  t = 1000; s.pump();
  assert.equal(sent[0], START);
  assert.equal(sent.filter((b) => b === CLOCK).length, 51, 'one second at 125 BPM: 50 clocks plus the one at 0');
  s.stop(); s.stop();
  assert.equal(sent.filter((b) => b === STOP).length, 1);
});

test('transport bar: Play sends start, Stop sends stop and the clock stops', async () => {
  const restore = installFakeDom();
  try {
    const { transportBar, START, STOP } = await import('../js/core/ui/transport.js');
    const calls = [];
    const timers = [];
    const bar = transportBar({ tempo: 120, start: () => calls.push('start'), stop: () => calls.push('stop'), send: (b) => calls.push(b[0]), clock: 'send', clockOn: true, now: () => 0, timer: { set: (f) => timers.push(f), clear: () => {} } });
    bar.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Play'))[0].click();
    bar.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Stop'))[0].click();
    assert.deepEqual(calls.filter((c) => typeof c === 'string'), ['start', 'stop']);
    assert.ok(calls.includes(START) && calls.includes(STOP));
  } finally { restore(); }
});

test('song list and pad grid: steps edited, pads picked', async () => {
  const restore = installFakeDom();
  try {
    const { songList } = await import('../js/core/ui/songlist.js');
    const { padGrid } = await import('../js/core/ui/padgrid.js');
    let got = null;
    const el = songList({ steps: [{ pattern: 1, repeats: 2, x: 'kept' }], patterns: [[1, 'P001'], [2, 'P002']], repeats: [1, 99], maxSteps: 2, onChange: (s) => { got = s; } });
    change(el.findAll((e) => e.tagName === 'SELECT')[0], '2');
    assert.deepEqual(got, [{ pattern: 2, repeats: 2, x: 'kept' }]);
    el.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Add step'))[0].click();
    assert.equal(got.length, 2);
    assert.ok(el.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Add step'))[0].disabled, 'at most maxSteps');
    let picked = null;
    const pads = padGrid({ pads: [{ label: 'A' }, { label: 'B' }], onPick: (i) => { picked = i; } });
    pads.findAll((e) => e.classList.contains('pad'))[1].click();
    assert.equal(picked, 1);
  } finally { restore(); }
});

test('groove pages: a definition with def.groove gets its pages first; others get none', async () => {
  const { groovePages } = await import('../js/devices/generic/groove/views.js');
  assert.deepEqual(groovePages({ objects: [] }), []);
  const keys = groovePages({ groove: { patterns: {}, songs: {}, pads: [{}], mixer: 'parts' } }).map((p) => p.key);
  assert.deepEqual(keys, ['groove-pattern', 'groove-song', 'groove-pads', 'groove-mixer']);
  assert.deepEqual(groovePages({ groove: { pages: ['mixer', 'nope'], mixer: 'x' } }).map((p) => p.key), ['groove-mixer']);
  const { createGenericModule } = await import('../js/devices/generic/module.js');
  assert.equal(typeof createGenericModule, 'function');
});

test('mixer strips from obj.multi columns with roles', async () => {
  const { _test } = await import('../js/devices/generic/views/groove-mixer.js');
  const params = [0, 1].flatMap((i) => [{ key: `l${i}`, label: 'Level', section: `p${i}`, offset: i * 2 }, { key: `m${i}`, label: 'Mute', section: `p${i}`, offset: i * 2 + 1, options: [[0, 'Off'], [1, 'On']] }]);
  const def = { groove: { mixer: 'parts' }, objects: [{ key: 'parts', params, multi: { count: 2, section: (i) => `p${i}`, partLabel: (i) => `P${i}`, columns: [{ label: 'Level', params: ['Level'], role: 'level' }, { label: 'Mute', params: ['Mute'], role: 'mute' }] } }] };
  const { strips } = _test.mixerStrips(def, new Uint8Array(4), {});
  assert.deepEqual(strips.map((s) => [s.label, s.cells.map((c) => c.role)]), [['P0', ['level', 'mute']], ['P1', ['level', 'mute']]]);
});
