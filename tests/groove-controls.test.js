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

test('transport: each clock carries when it is due (a Web MIDI timestamp), Stop goes after the last one', async () => {
  const { clockScheduler, CLOCK, START, STOP } = await import('../js/core/ui/transport.js');
  let t = 100;
  const sent = [];
  const s = clockScheduler({ now: () => t, send: (b, at) => sent.push([b[0], at]), bpm: 125, lookahead: 25 });
  s.start();
  assert.deepEqual(sent[0], [START, undefined]);
  assert.deepEqual(sent.slice(1).map(([b, at]) => [b, at]), [[CLOCK, 100], [CLOCK, 120]], 'due at 100 and 120 (look-ahead 25 ms), not now');
  t = 110; s.pump();
  assert.equal(sent.length, 3, 'nothing new until the next one is within the look-ahead');
  t = 120; s.pump();
  assert.deepEqual(sent.at(-1), [CLOCK, 140]);
  s.stop();
  assert.deepEqual(sent.at(-1), [STOP, 140], 'Stop after the clock already sent for 140');
  const late = clockScheduler({ now: () => t, send: (b, at) => sent.push([b[0], at]), bpm: 125, lookahead: 0 });
  late.start(); t = 200; late.stop();
  assert.deepEqual(sent.at(-1), [STOP, undefined], 'no clock ahead: Stop goes now');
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

test('mixer: a cell of several settings shows each setting\'s own label', async () => {
  const { _test } = await import('../js/devices/generic/views/groove-mixer.js');
  const [bank, sound] = [{ label: 'Bank' }, { label: 'Sound' }];
  assert.deepEqual([bank, sound].map((p) => _test.cellLabel({ label: 'Patch', params: [bank, sound] }, p)), ['Bank', 'Sound']);
  assert.equal(_test.cellLabel({ label: 'Patch', params: [sound] }, sound), 'Patch');
});

test('event list: a column for each of the device\'s note fields (the MC-303\'s note-off velocity)', async () => {
  const restore = installFakeDom();
  try {
    const { eventList } = await import('../js/core/ui/eventlist.js');
    let got = null;
    const el = eventList({ events: [{ part: 'A', tick: 0, note: 60, vel: 100, gate: 24 }, { part: 'A', tick: 0, note: 62, vel: 90, gate: 24, offVel: 10 }], ppq: 96, part: 'A',
      noteFields: [{ key: 'offVel', label: 'Off vel.', min: 0, max: 127, default: 64 }], onChange: (e) => { got = e; } });
    assert.ok(el.findAll((e) => e.tagName === 'TH').some((e) => e.textContent === 'Off vel.'));
    const inputs = el.findAll((e) => e.tagName === 'INPUT');
    assert.deepEqual([inputs[4].value, inputs[9].value], ['64', '10'], 'a note without the field shows its default');
    change(inputs[4], '33');
    assert.equal(got[0].offVel, 33);
    change(el.findAll((e) => e.tagName === 'INPUT')[9], '200');
    assert.equal(got[1].offVel, 10, 'out of range refused');
  } finally { restore(); }
});

test('event list: a note field with options is a dropdown; a value outside them stays listed', async () => {
  const restore = installFakeDom();
  try {
    const { eventList } = await import('../js/core/ui/eventlist.js');
    let got = null;
    const el = eventList({ events: [{ part: 'A', tick: 0, note: 60, vel: 100, gate: 24 }, { part: 'A', tick: 24, note: 60, vel: 100, gate: 24, alt: 7 }], ppq: 96, part: 'A',
      noteFields: [{ key: 'alt', label: 'ALT', options: [[0, 'OFF'], [1, 'ON']] }], onChange: (e) => { got = e; } });
    const [a, b] = el.findAll((e) => e.tagName === 'SELECT');
    assert.deepEqual(a.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent), ['OFF', 'ON']);
    assert.deepEqual(b.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent), ['7', 'OFF', 'ON']);
    a.selectedIndex = 1;
    a.onchange ? a.onchange({ target: a }) : a.dispatchEvent({ type: 'change', target: a });
    assert.equal(got[0].alt, 1);
  } finally { restore(); }
});

test('the editor plays a pattern: messages by tick, a loop scheduled ahead, notes ended on stop', async () => {
  const { patternMessages, createPlayer } = await import('../js/devices/generic/groove/player.js');
  const p = { ppq: 96, length: 384, tempo: 120, parts: [{ key: 'R', channel: 9 }, { key: '1', channel: 0 }, { key: '2', channel: 1, mute: true }],
    events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 12 }, { part: '1', tick: 96, note: 60, vel: 80, gate: 400, offVel: 64 }, { part: '1', tick: 100, ctl: 'cutoff', value: 70 },
      { part: '1', tick: 200, ctl: 74, value: 5 }, { part: '2', tick: 0, note: 70, vel: 90, gate: 10 }] };
  const ev = patternMessages(p, { channel: (x) => x.channel, knob: (part, ctl, v, ch) => [[0xb0 | ch, 99, v]], start: (part) => (part.key === '1' ? [[0xb0, 121, 0]] : []) });
  assert.deepEqual(ev.map((e) => [e.tick, ...e.msg]), [[0, 0xb0, 121, 0], [0, 0x99, 36, 100], [12, 0x89, 36, 0], [96, 0x90, 60, 80], [100, 0xb0, 99, 70], [200, 0xb0, 74, 5], [384, 0x80, 60, 64]],
    'a muted part left out; in a loop a note ends by the pattern\'s end, with its note-off velocity');
  // preview.beforeNote: messages just before each note on, after the offs of that tick; without it nothing changes
  const opt = { channel: (x) => x.channel };
  assert.deepEqual(patternMessages(p, { ...opt, beforeNote: () => null }), patternMessages(p, opt));
  const q = { ...p, events: [{ part: 'R', tick: 0, note: 36, gate: 12, vel: 9 }, { part: 'R', tick: 12, note: 38, gate: 5, vel: 9, pan: 3 }, { part: 'R', tick: 12, note: 40, gate: 5, vel: 9 }, { part: '2', tick: 12, note: 1, pan: 9 }] };
  const own = (part, e, ch) => (e.pan ? [[0xb0 | ch, 10, e.pan], [0xb0 | ch, 8, 1]] : null), want = [[0, 0x99, 36, 9], [12, 0x89, 36, 0], [12, 0xb9, 10, 3], [12, 0xb9, 8, 1], [12, 0x99, 38, 9], [12, 0x99, 40, 9], [17, 0x89, 38, 0], [17, 0x89, 40, 0]];
  assert.deepEqual(patternMessages(q, { ...opt, beforeNote: own }).map((e) => [e.tick, ...e.msg]), want);
  const { songMessages } = await import('../js/devices/generic/groove/player.js');
  assert.deepEqual(songMessages([{ pattern: q }], { ...opt, beforeNote: own }).events.map((e) => [e.tick, ...e.msg]), want);
  // the player: 120 BPM, 96 ppq: 5.208 ms a tick; a 100 ms look-ahead
  let t = 0;
  const timers = [];
  const out = [];
  const pl = createPlayer({ now: () => t, send: (m, at) => out.push([Math.round(at), ...m]), timer: { set: (f) => { timers.push(f); return 1; }, clear: () => {} }, lookahead: 100 });
  pl.play(ev, { ppq: 96, length: 384, tempo: 120, loop: true, delay: 0 });
  assert.deepEqual(out.map((x) => x[0]), [0, 0, 63], 'what falls in the first 100 ms');
  t = 2000; timers[0]();
  assert.ok(out.some((x) => x[0] === 2000 && x[1] === 0x99), 'the second pass starts at 2 s');
  assert.equal(Math.round(pl.beat() * 100) / 100, 4);
  pl.setTempo(240);
  t = 2200; timers[0]();
  assert.ok(out.some((x) => x[1] === 0x90 && x[0] === 2250), 'at 240 BPM the next quarter comes in 250 ms');
  const offs = pl.stop();
  assert.deepEqual(offs, [[0x80, 60, 0]], 'the note still sounding ends');
  assert.equal(pl.beat(), null);
});

test('transport bar: Editor plays runs the editor\'s player (no Start or clock to the unit); Unit plays sends Start', async () => {
  const restore = installFakeDom();
  try {
    const { transportBar, START } = await import('../js/core/ui/transport.js');
    const calls = [];
    const local = { on: true, start: async () => calls.push('local start'), stop: async () => calls.push('local stop'), beat: () => 1, busy: () => false, onSource: (on) => calls.push(`source ${on}`) };
    const bar = transportBar({ tempo: 120, start: () => calls.push('start'), stop: () => calls.push('stop'), send: (b) => calls.push(b[0]), clock: 'send', clockOn: true, now: () => 0, timer: { set: () => 1, clear: () => {} }, local });
    const btn = (t) => bar.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes(t))[0];
    btn('Play').click(); btn('Stop').click();
    assert.deepEqual(calls, ['local start', 'local stop']);
    change(bar.findAll((e) => e.tagName === 'SELECT')[0], 'unit');
    btn('Play').click();
    assert.ok(calls.includes('source false') && calls.includes('start') && calls.includes(START));
  } finally { restore(); }
});

test('the editor plays: the position starts again at each loop; a new length from the next pass; "again" messages from the second pass', async () => {
  const { createPlayer } = await import('../js/devices/generic/groove/player.js');
  let t = 0;
  const timers = [];
  const out = [];
  const pl = createPlayer({ now: () => t, send: (m, at) => out.push([Math.round(at), ...m]), timer: { set: (f) => { timers.push(f); return 1; }, clear: () => {} }, lookahead: 100 });
  const ev = [{ tick: 0, msg: [0xc0, 5], first: true, again: true }, { tick: 0, msg: [0x99, 36, 100] }, { tick: 12, msg: [0x89, 36, 0], off: true }];
  pl.play(ev, { ppq: 96, length: 384, tempo: 120, loop: true, delay: 0 }); // 2 s a pass
  assert.ok(!out.some((x) => x[1] === 0xc0), 'not in the first pass (the unit was set before playing)');
  t = 1000; timers[0]();
  assert.equal(pl.pos(), 2);
  t = 1950; timers[0](); // sent a little ahead
  t = 2050; timers[0]();
  assert.ok(out.some((x) => x[1] === 0xc0 && x[0] === 2000), 'from the second pass on');
  assert.equal(Math.round(pl.pos() * 10) / 10, 0.1, 'the position starts again');
  assert.equal(Math.round(pl.beat() * 10) / 10, 4.1, 'beat() counts from Play');
  pl.update(ev, 192); // an edit to half the length: from the next pass
  t = 3950; timers[0]();
  t = 4600; timers[0]();
  assert.equal(Math.round(pl.pos() * 10) / 10, 1.2);
  t = 4950; timers[0]();
  t = 5050; timers[0]();
  assert.ok(out.some((x) => x[1] === 0x99 && x[0] === 5000), 'the shorter pass ends after 1 s');
  assert.equal(Math.round(pl.pos() * 10) / 10, 0.1);
  pl.stop();
  assert.equal(pl.pos(), null);
});

test('the editor plays a song: its steps in order, a setup where the pattern changes, marks for the step shown', async () => {
  const { songMessages } = await import('../js/devices/generic/groove/player.js');
  const A = { ppq: 96, length: 384, parts: [{ key: '1', channel: 0 }, { key: '2', channel: 1, mute: true }], events: [{ part: '1', tick: 0, note: 60, vel: 100, gate: 10 }, { part: '2', tick: 0, note: 70, vel: 100, gate: 10 }] };
  const B = { ppq: 48, length: 96, parts: [{ key: '1', channel: 0 }], events: [{ part: '1', tick: 24, note: 62, vel: 90, gate: 1000 }] };
  const setups = [];
  const r = songMessages([{ pattern: A, repeats: 2, key: 1 }, { pattern: B, repeats: 1, key: 2 }, { pattern: B, key: 2 }], {
    setup: (part, p, ch, prev) => { setups.push([p === A ? 'A' : 'B', prev === A ? 'A' : 'B']); return [[0xc0 | ch, p === A ? 1 : 2]]; },
  });
  assert.equal(r.ppq, 96);
  assert.equal(r.length, 384 * 2 + 192 * 2, 'B (48 ppq) counted at the first pattern\'s 96');
  assert.deepEqual(r.marks.map((m) => [m.tick, m.step, m.repeat]), [[0, 0, 0], [384, 0, 1], [768, 1, 0], [960, 2, 0]]);
  assert.deepEqual(r.events.filter((e) => e.msg[0] === 0xc0).map((e) => [e.tick, e.msg[1], !!e.again]), [[0, 1, true], [768, 2, false]],
    'B\'s sound where the song turns to it (not again for the second B); A\'s at the top again only after the song ends on B');
  assert.deepEqual(setups, [['A', 'B'], ['B', 'A']], 'the part muted in A gets no setup');
  assert.deepEqual(r.events.filter((e) => (e.msg[0] & 0xf0) === 0x90).map((e) => [e.tick, e.msg[1]]), [[0, 60], [384, 60], [816, 62], [1008, 62]]);
  assert.ok(r.events.some((e) => e.tick === 960 && e.msg[0] === 0x80 && e.msg[1] === 62), 'a note ends by its pattern\'s end');
  assert.deepEqual(songMessages([], {}), { events: [], length: 0, ppq: 96, marks: [] });
});

test('transport bar: the position starts again when the pattern loops (its own length and bar)', async () => {
  const restore = installFakeDom();
  try {
    const { transportBar } = await import('../js/core/ui/transport.js');
    let t = 0;
    const timers = [];
    const pos = (bar) => bar.findAll((e) => e.classList.contains('tr-pos'))[0].textContent;
    const btn = (bar, label) => bar.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes(label))[0];
    // the unit plays: counted from Play at the tempo, wrapped at the pattern's 4 bars
    const unit = transportBar({ tempo: 120, start: () => {}, stop: () => {}, now: () => t, timer: { set: (f) => { timers.push(f); return 1; }, clear: () => {} }, loopBeats: () => 16, barBeats: () => 4 });
    btn(unit, 'Play').click();
    t = 9000; timers.at(-1)(); // 18 beats at 120 BPM
    assert.equal(pos(unit), '1 : 3');
    btn(unit, 'Stop').click();
    // the editor plays: its player's position within the pass; 3/4 bars
    let beat = 7;
    const local = { on: true, start: async () => {}, stop: async () => {}, beat: () => beat, busy: () => false };
    const ed = transportBar({ tempo: 120, now: () => t, timer: { set: (f) => { timers.push(f); return 1; }, clear: () => {} }, local, loopBeats: () => 6, barBeats: () => 3 });
    btn(ed, 'Play').click();
    timers.at(-1)();
    assert.equal(pos(ed), '1 : 2', 'beat 7 of a 6-beat pattern in 3/4');
  } finally { restore(); }
});

test('song list: the step that plays is lit', async () => {
  const restore = installFakeDom();
  try {
    const { songList } = await import('../js/core/ui/songlist.js');
    const el = songList({ steps: [{ pattern: 1 }, { pattern: 2 }, { pattern: 1 }], patterns: [[1, 'P001'], [2, 'P002']] });
    const rows = () => el.findAll((e) => e.tagName === 'TR').slice(1);
    el.setCurrent(1);
    assert.deepEqual(rows().map((r) => r.classList.contains('now')), [false, true, false]);
    el.setCurrent(null);
    assert.ok(!rows().some((r) => r.classList.contains('now')));
  } finally { restore(); }
});

test('groovePreview plays a song: prepared with its first pattern, the song\'s own messages first, its step and length known', async () => {
  const { groovePreview } = await import('../js/devices/generic/views/groove-common.js');
  const calls = [];
  const sent = [];
  const A = { ppq: 96, length: 384, tempo: 120, parts: [{ key: '1', channel: 0 }], events: [{ part: '1', tick: 0, note: 60, vel: 100, gate: 10 }] };
  const B = { ...A, length: 192, events: [{ part: '1', tick: 0, note: 62, vel: 100, gate: 10 }] };
  const def = { groove: { preview: {
    prepare: async (api, p) => calls.push(['prepare', p === A]), finish: async () => calls.push(['finish']),
    setup: (part, p, ch, prev) => (prev && p !== prev ? [[0xc0 | ch, p === A ? 1 : 2]] : []),
  } } };
  const g = { connected: true, grooveState: {}, client: { sendAt: (b) => sent.push(Array.from(b)), sendNow: (b) => sent.push(Array.from(b)) }, setBusy: () => {}, error: (err) => { throw err; } };
  const pv = groovePreview(g, def, null, { song: async () => ({ steps: [{ pattern: A, repeats: 1, key: 1 }, { pattern: B, repeats: 2, key: 2 }], tempo: 150, before: async () => calls.push(['before']) }) });
  await pv.local.start();
  assert.deepEqual(calls, [['prepare', true], ['before']]);
  assert.equal(pv.length(), 8, 'one bar of A and two half bars of B');
  assert.deepEqual(pv.step(), { tick: 0, step: 0, repeat: 0 });
  assert.ok(sent.some((m) => m[0] === 0x90 && m[1] === 60), 'the first notes sent ahead');
  await pv.stop();
  assert.deepEqual(calls.at(-1), ['finish']);
  assert.equal(pv.step(), null);
});

test('groovePreview: preview.beforeNote goes out before the note; preview.note is only the transport\'s words', async () => {
  const { groovePreview } = await import('../js/devices/generic/views/groove-common.js');
  const P = { ppq: 96, length: 384, tempo: 120, parts: [{ key: '1', channel: 3 }], events: [{ part: '1', tick: 0, note: 60, vel: 100, gate: 10, pan: 5 }] };
  const play = async (more) => {
    const sent = [], g = { connected: true, grooveState: {}, client: { sendAt: (b) => sent.push(Array.from(b)), sendNow: (b) => sent.push(Array.from(b)) }, setBusy() {}, error: (err) => { throw err; } };
    const pv = groovePreview(g, { groove: { preview: { prepare: async () => {}, finish: async () => {}, ...more } } }, () => P);
    await pv.local.start(); await pv.stop();
    return sent;
  };
  const plain = await play({});
  assert.deepEqual(await play({ note: 'Words' }), plain); assert.deepEqual(await play({ note: () => 'Words' }), plain);
  assert.deepEqual((await play({ beforeNote: (_part, e, ch) => [[0xb0 | ch, 10, e.pan]] })).slice(0, 2), [[0xb3, 10, 5], plain[0]]);
});

test('A pattern played by the editor sends a knob message given bare or in a list', async () => {
  const { patternMessages } = await import('../js/devices/generic/groove/player.js');
  const p = { length: 96, parts: [{ key: 'A', channel: 2 }], events: [{ tick: 0, part: 'A', ctl: 'bend', value: 8192 }] };
  for (const give of [(m) => m, (m) => [m]]) {
    const out = patternMessages(p, { knob: (_part, _ctl, v, ch) => give([0xe0 | ch, v & 127, v >> 7]) });
    assert.deepEqual(out.map((x) => x.msg), [[0xe2, 0, 64]]);
  }
});

test('player: Solo and Mute act in the middle of a pass', async () => {
  const { patternMessages, createPlayer } = await import('../js/devices/generic/groove/player.js');
  let t = 0; const out = [], timers = [];
  const pl = createPlayer({ now: () => t, send: (m, at) => out.push([Math.round(at), ...m]), timer: { set: (f) => { timers.push(f); return 1; }, clear: () => {} }, lookahead: 100 });
  const run = (to) => { for (; t < to; t += 20) timers[0](); };
  const part = (key, channel) => ({ key, channel }), note = (k, tick, n, gate) => ({ part: k, tick, note: n, vel: 100, gate });
  const p = { ppq: 96, length: 384, parts: [part('A', 0), part('B', 1)], events: [note('A', 0, 60, 380), note('A', 96, 62, 40), note('A', 288, 64, 40), note('B', 0, 36, 20), note('B', 96, 36, 20), note('B', 192, 36, 20), note('B', 288, 36, 20), { part: 'B', tick: 0, ctl: 7, value: 40 }] };
  const list = (mute) => patternMessages({ ...p, parts: p.parts.map((x) => ({ ...x, mute: x.key === mute })) });
  pl.play(list('B'), { ppq: 96, length: 384, tempo: 120, delay: 0 }); // 500 ms a beat
  run(600); assert.deepEqual(out.map((m) => m[1] & 15).filter(Boolean), []); out.length = 0;
  pl.swap(list('A')); // B alone from now on
  assert.deepEqual(out, [[600, 0xb1, 7, 40], [600, 0x80, 60, 0], [600, 0x80, 62, 0]]); out.length = 0; // its controller, and the notes that sounded
  run(1990); assert.deepEqual(out.filter((m) => (m[1] & 0xf0) === 0x90).map((m) => [m[0], m[1]]), [[1000, 0x91], [1500, 0x91], [2000, 0x91]]); // no wait for the next pass, nothing twice
  out.length = 0; pl.swap(list(null), 768); run(2600); // another length: the pass that plays stays as long as it was
  assert.deepEqual(out.filter((m) => m[1] === 0x90).map((m) => m[0]), [2500]);
  pl.stop();
});
