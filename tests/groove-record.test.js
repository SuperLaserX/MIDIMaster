// Recording and step input on the groove Pattern page (queue row 66, intdocs/GROOVEBOX_CONTROLS.md "Recording and step
// input"): live capture from a MIDI input of Settings (MidiInputs) and from the unit (a LoopbackTransport's 'midi'),
// count-in, quantize, replace / overdub, loop passes; TR-REC; the tracker's notes, rest and tie, and step entry at its
// cursor; the step grid's cursor; per-step motion lanes. Fake DOM, a fake device; synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, byText, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { MidiInputs } from '../js/core/midi/inputs.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
/** A tracker cell focused (the fake DOM's inputs have no select()). */
const focus = (el) => { el.select ??= () => {}; el.dispatchEvent(new Event('focus')); };
const key = (k, extra = {}) => Object.assign(new Event('keydown', { bubbles: true }), { key: k, shiftKey: false, ...extra });

function device() {
  const transport = new LoopbackTransport({ id: 'test', model: 'Unit' }, null);
  const inputs = new MidiInputs({ value: { inputs: [{ port: 'Keys', enabled: true, thru: false, channel: 0 }] } }, () => {});
  const sent = [];
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test', model: 'Unit' }, def: null, job: null, destroyed: false, transport, connected: true,
    grooveState: {}, ctx: { deviceId: 0x10, channel: 0 },
    client: {
      s: {}, hold: null, pending: 0,
      send: async (b) => { sent.push(Array.from(b)); },
      sendNow: (b) => sent.push(Array.from(b)),
      sendAt: (b) => sent.push(Array.from(b)),
    },
    host: { device: { value: {} }, shell: { inputs } },
    setBusy: () => {},
    error: (err) => { throw err; },
  });
  return { g, sent, transport, inputs };
}

function withToasts() {
  const box = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? box : null);
  return box;
}

/** Rec, then Play: a recording starts. rec(root): the Rec button, by its word. */
const rec = (root) => root.findAll((e) => e.tagName === 'BUTTON' && e.classList.contains('rec'))[0];
const startRec = (root) => { rec(root).click(); byText(root, 'button', 'Play').click(); };

const PARTS = [{ key: 'A', label: 'Synth', kind: 'melodic', channel: 0 }, { key: 'R', label: 'Rhythm', kind: 'drum', channel: 9, kit: 'k' }];
const KIT = { label: 'Kit', map: [{ note: 36, label: 'Kick' }, { note: 38, label: 'Snare' }, { note: 42, label: 'CH' }] };

function grooveDef({ pattern, record, preview = false, transport = true }) {
  return {
    groove: {
      ppq: 96, parts: pattern.parts,
      patterns: { label: 'Pattern', banks: [['U', 'User']], count: 1, empty: () => structuredClone(pattern), read: async () => structuredClone(pattern), writable: () => true },
      kits: async () => KIT,
      transport: transport ? { tempo: { min: 20, max: 300 }, start: () => [0xfa], stop: () => [0xfc] } : null,
      ...(preview ? { preview: {} } : {}),
      motion: { controls: [{ key: 'cutoff', label: 'Cutoff', cc: 74, min: 0, max: 127 }] },
      record,
    },
  };
}

test('live recording: count-in, quantize, velocity and length, a CC into its lane, a MIDI input and the unit; Replace', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, sent, transport, inputs } = device();
    const pattern = { ppq: 96, length: 384, tempo: 120, timeSig: [4, 4], swing: 0.5, parts: PARTS,
      events: [{ part: 'A', tick: 0, note: 48, vel: 80, gate: 96 }, { part: 'A', tick: 300, note: 50, vel: 80, gate: 24 }, { part: 'R', tick: 0, note: 36, vel: 100, gate: 10 }] };
    const def = grooveDef({ pattern, record: { live: true, tracker: true, trRec: true } });
    g.grooveState.record = { countIn: 1, click: 'off', quantize: 'grid', mode: 'replace', into: 'part', from: 'all', stepEntry: true };
    const root = document.createElement('div');
    const page = view(root, g, def);
    await settle();
    const ps = g.grooveState.pattern;
    assert.equal(ps.grid, 24, 'the page\'s grid: 1/16');
    // the bar under the transport
    for (const label of ['Count-in', 'Click', 'Quantize', 'Into']) assert.ok(byText(root, 'span', label) || byText(root, 'button', label), label);
    const ms = 500 / 96; // ms a tick at 120 BPM
    const t0 = now() + 2000 + 60; // the first beat: one bar counted in (and the 60 ms the clock starts after)
    const at = (tick) => t0 + tick * ms;
    startRec(root);
    assert.equal(rec(root).textContent, 'Stop recording', 'recording');
    // a note-on 3 ticks early in the count-in counts on the first beat; one a half bar early is left out
    inputs.receive(0, [0x90, 62, 90], at(-192));
    inputs.receive(0, [0x90, 60, 100], at(-3));
    inputs.receive(0, [0x80, 60, 40], at(90));
    // the unit's own keys (its MIDI out), on another channel: Into "This part"
    transport.emit('midi', Uint8Array.of(0x92, 64, 70), at(101));
    transport.emit('midi', Uint8Array.of(0x92, 64, 0), at(190));
    inputs.receive(0, [0xb0, 74, 50], at(200)); // the Cutoff lane (its cc)
    inputs.receive(0, [0xb0, 1, 20], at(210)); // no lane
    inputs.receive(0, [0xf8], at(210)); // a clock: not a channel message
    rec(root).click();
    await settle(2);
    const evs = ps.pattern.events.filter((e) => e.part === 'A');
    const notes = evs.filter((e) => e.note !== undefined && e.ctl === undefined);
    assert.deepEqual(notes.map((e) => [e.tick, e.note, e.vel]), [[0, 60, 100], [96, 64, 70], [300, 50, 80]], 'quantized starts; the old note in the span replaced, the one after it kept');
    assert.ok(Math.abs(notes[0].gate - 90) <= 2, `the length from the first beat it was counted on (${notes[0].gate})`);
    assert.equal(notes[0].offVel, 40, 'an 8n off\'s velocity kept');
    assert.ok(Math.abs(notes[1].gate - 89) <= 2 && notes[1].offVel === undefined, 'a 9n off of velocity 0');
    const cc = evs.find((e) => e.ctl === 'cutoff');
    assert.ok(cc && cc.value === 50 && Math.abs(cc.tick - 200) <= 2, 'the CC in its lane, not quantized');
    assert.ok(ps.pattern.events.some((e) => e.part === 'R' && e.note === 36), 'the other part untouched');
    assert.ok(toasts.textContent.includes('2 notes and 1 controller move recorded, replacing what was there.'), toasts.textContent);
    assert.ok(toasts.textContent.includes('1 controller move has no lane here'), 'the CC without a lane said');
    assert.ok(!sent.some((m) => m[0] === 0xfa), 'stopped in the count-in: the unit was not started');
    page.destroy();
  } finally { restore(); }
});

test('live recording: the unit\'s sequencer started on the first beat, the transport\'s Stop ends the take; From and Overdub', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, sent, inputs, transport } = device();
    const pattern = { ppq: 96, length: 384, tempo: 120, timeSig: [4, 4], swing: 0.5, parts: PARTS, events: [{ part: 'A', tick: 0, note: 48, vel: 80, gate: 96 }] };
    const def = grooveDef({ pattern, record: { live: true } });
    g.grooveState.record = { countIn: 0, click: 'off', quantize: 0, mode: 'overdub', into: 'channel', from: 'inputs', stepEntry: true };
    const root = document.createElement('div');
    const page = view(root, g, def);
    await settle();
    const ps = g.grooveState.pattern;
    assert.ok(!byText(root, 'button', 'Tracker') && !byText(root, 'button', 'TR-REC'), 'only live recording opted in');
    const t0 = now() + 60;
    startRec(root);
    await sleep(150);
    assert.ok(sent.some((m) => m[0] === 0xfa), 'the unit started (its own sequencer plays)');
    inputs.receive(0, [0x99, 38, 110], t0 + 10 * (500 / 96)); // channel 10: the rhythm part (By channel)
    inputs.receive(0, [0x89, 38, 0], t0 + 20 * (500 / 96));
    inputs.receive(0, [0x93, 70, 90], t0 + 30 * (500 / 96)); // channel 4: no part
    transport.emit('midi', Uint8Array.of(0x90, 72, 90), t0); // From: MIDI inputs only
    byText(root, 'button', 'Stop').click(); // the transport's Stop
    await settle(2);
    assert.equal(rec(root).textContent, 'Record', 'the take ended with the transport');
    assert.ok(sent.some((m) => m[0] === 0xfc), 'Stop went to the unit');
    const ev = ps.pattern.events;
    const snare = ev.find((e) => e.part === 'R' && e.note === 38);
    assert.ok(snare && Math.abs(snare.tick - 10) <= 2, `not quantized (${snare?.tick})`);
    assert.ok(ev.some((e) => e.part === 'A' && e.note === 48), 'Overdub keeps what was there');
    assert.ok(!ev.some((e) => e.note === 70 || e.note === 72), 'a channel without a part, and the unit, left out');
    page.destroy();
  } finally { restore(); }
});

test('loop recording while the editor plays: each pass heard on the next, both passes kept', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, inputs } = device();
    // one beat at 240 BPM: a pass of 250 ms
    const pattern = { ppq: 96, length: 96, tempo: 240, timeSig: [4, 4], swing: 0.5, parts: PARTS, events: [] };
    const def = grooveDef({ pattern, record: { live: true }, preview: true });
    g.grooveState.record = { countIn: 0, click: 'off', quantize: 48, mode: 'overdub', into: 'part', from: 'all', stepEntry: true };
    const root = document.createElement('div');
    const page = view(root, g, def);
    await settle();
    const ps = g.grooveState.pattern;
    startRec(root);
    await sleep(80);
    inputs.receive(0, [0x90, 60, 100]);
    await sleep(30);
    inputs.receive(0, [0x80, 60, 0]);
    // the first pass ends: the take so far goes into the pattern (the editor plays it from the next pass)
    await sleep(350);
    assert.equal(rec(root).textContent, 'Stop recording', 'still recording');
    assert.equal(ps.pattern.events.filter((e) => e.note === 60).length, 1, 'pass 1 is in the pattern');
    inputs.receive(0, [0x90, 67, 90]);
    await sleep(30);
    inputs.receive(0, [0x80, 67, 0]);
    rec(root).click();
    await settle(2);
    const notes = ps.pattern.events.filter((e) => e.part === 'A');
    assert.deepEqual(notes.map((e) => e.note).sort(), [60, 67]);
    for (const n of notes) assert.ok(n.tick % 48 === 0 && n.tick < 96, `on the 1/8 grid within the pattern (${n.tick})`);
    page.destroy();
  } finally { restore(); }
});

test('TR-REC: one instrument on 16 step buttons, keys and Shift accent, pages, typed velocity, a pad chooses, the ACCENT track', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, sent, inputs } = device();
    const pattern = { ppq: 96, length: 768, tempo: 120, timeSig: [4, 4], swing: 0.5, parts: [PARTS[1]], events: [] };
    const def = grooveDef({ pattern, record: { trRec: { accent: { ctl: 'accent', label: 'ACCENT', levels: [[1, 'weak'], [2, 'ACCENT']] } } } });
    const root = document.createElement('div');
    const page = view(root, g, def);
    await settle();
    const ps = g.grooveState.pattern;
    assert.ok(!rec(root), 'live recording not opted in: no Rec button');
    byText(root, 'button', 'TR-REC').click();
    const el = root.findAll((e) => e.classList.contains('trrec'))[0];
    assert.ok(el, 'the TR-REC view');
    const inst = el.findAll((e) => e.tagName === 'SELECT')[0];
    assert.equal(inst.value, '36', 'the kick first');
    assert.deepEqual(inst.findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent.replace(/^\S+\s/, '')), ['CH', 'Snare', 'Kick', 'ACCENT']);
    const steps = () => el.findAll((e) => e.classList.contains('trrec-step'));
    assert.equal(steps().length, 16);
    steps()[0].click();
    el.dispatchEvent(key('5'));
    el.dispatchEvent(key('W', { shiftKey: true })); // step 10, accent: velocity 127
    const kicks = () => ps.pattern.events.filter((e) => e.note === 36).map((e) => [e.tick, e.vel]);
    assert.deepEqual(kicks(), [[0, 100], [96, 100], [216, 127]]);
    assert.ok(steps()[9].classList.contains('accent') && steps()[0].classList.contains('on'));
    assert.ok(sent.some((m) => m[0] === 0x99 && m[1] === 36), 'the kick heard (Play notes)');
    el.dispatchEvent(key('5')); // again: off
    assert.deepEqual(kicks().map((x) => x[0]), [0, 216]);
    // the second page; a velocity typed under a step
    el.dispatchEvent(key('ArrowRight'));
    assert.equal(steps()[0].textContent, '17');
    steps()[0].click();
    change(el.findAll((e) => e.classList.contains('trrec-vcell'))[0], '64');
    assert.deepEqual(kicks().at(-1), [384, 64]);
    // a pad played on a MIDI input chooses the instrument
    inputs.receive(0, [0x99, 38, 100]);
    assert.equal(inst.value, '38');
    el.dispatchEvent(key('1'));
    assert.ok(ps.pattern.events.some((e) => e.note === 38 && e.tick === 384), 'the snare on step 17');
    // the ACCENT track: a click sets ACCENT, Shift+click weak, as knob events of the part
    el.dispatchEvent(key('ArrowDown'));
    el.dispatchEvent(key('ArrowDown'));
    assert.equal(inst.value, 'accent');
    el.dispatchEvent(key('ArrowLeft'));
    steps()[2].click();
    steps()[3].dispatchEvent(Object.assign(new Event('click', { bubbles: true }), { shiftKey: true }));
    assert.deepEqual(ps.pattern.events.filter((e) => e.ctl === 'accent').map((e) => [e.tick, e.value]), [[48, 2], [72, 1]]);
    assert.equal(steps()[2].textContent, '3ACCENT');
    page.destroy();
  } finally { restore(); }
});

test('Tracker: notes as numbers or names, rest and tie, velocity and length; step entry at the cursor (chords, wrap)', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g, inputs } = device();
    const pattern = { ppq: 96, length: 384, tempo: 120, timeSig: [4, 4], swing: 0.5, parts: [PARTS[0]], events: [] };
    const def = grooveDef({ pattern, record: { tracker: true } });
    const root = document.createElement('div');
    const page = view(root, g, def);
    await settle();
    const ps = g.grooveState.pattern;
    byText(root, 'button', 'Tracker').click();
    const cell = (r, c) => root.findAll((e) => e.tagName === 'INPUT' && e.classList.contains('tr-cell') && e.attributes['data-r'] === String(r) && e.attributes['data-c'] === String(c))[0];
    const notes = () => ps.pattern.events.filter((e) => e.note !== undefined).map((e) => [e.tick, e.note, e.vel, e.gate]);
    change(cell(0, 0), 'C4');
    assert.deepEqual(notes(), [[0, 60, 100, 12]], 'a name: middle C, half a step long');
    change(cell(1, 0), '=');
    assert.deepEqual(notes(), [[0, 60, 100, 48]], 'a tie: the note goes on through step 2');
    assert.equal(cell(1, 0).value, '=');
    change(cell(1, 0), '-');
    assert.deepEqual(notes(), [[0, 60, 100, 24]], 'a rest ends it');
    change(cell(2, 0), '64');
    change(cell(2, 1), '90');
    change(cell(2, 2), '30');
    assert.deepEqual(notes().at(-1), [48, 64, 90, 30], 'a number; its velocity and length typed');
    change(cell(3, 0), 'x?');
    assert.equal(notes().length, 2, 'text that is not a note changes nothing');
    // step entry: the cursor's row (the cell last focused); a chord goes in together, the cursor moves on when let go
    change(cell(4, 0), 'E4');
    focus(cell(4, 0));
    inputs.receive(0, [0x90, 67, 100]);
    inputs.receive(0, [0x90, 71, 90]);
    assert.deepEqual(notes().filter((n) => n[0] === 96), [[96, 67, 100, 24], [96, 71, 90, 24]], 'the chord replaced the step\'s note');
    inputs.receive(0, [0x80, 67, 0]);
    inputs.receive(0, [0x90, 71, 0]);
    const rows = root.findAll((e) => e.tagName === 'TR' && e.classList.contains('tr-cursor'));
    assert.equal(rows.length, 1);
    assert.ok(rows[0].textContent.startsWith('6'), 'the cursor on step 6');
    inputs.receive(0, [0x90, 72, 80]);
    inputs.receive(0, [0x80, 72, 0]);
    assert.deepEqual(notes().at(-1), [120, 72, 80, 24]);
    // the last step: the cursor wraps to the first
    focus(cell(15, 0));
    inputs.receive(0, [0x90, 48, 100]);
    inputs.receive(0, [0x80, 48, 0]);
    assert.deepEqual(notes().find((n) => n[1] === 48), [360, 48, 100, 24]);
    assert.ok(root.findAll((e) => e.tagName === 'TR' && e.classList.contains('tr-cursor'))[0].textContent.startsWith('1'), 'wrapped');
    // Step entry off: notes played change nothing
    const box = root.findAll((e) => e.tagName === 'LABEL' && e.textContent.includes('Step entry'))[0].findAll((e) => e.tagName === 'INPUT')[0];
    change(box, false);
    const before = notes().length;
    inputs.receive(0, [0x90, 50, 100]);
    inputs.receive(0, [0x80, 50, 0]);
    assert.equal(notes().length, before);
    page.destroy();
  } finally { restore(); }
});

test('step grid: the tracker\'s cursor (step entry), setCursor, repaint, no view buttons with tabs: false', async () => {
  const restore = installFakeDom();
  try {
    const { patternEditor } = await import('../js/core/ui/stepgrid.js');
    const vals = [60, 62, 64, 65];
    const model = { length: 4, end: 4, lanes: [{ label: 'Vel', kind: 'bar', steps: [10, 11, 12, 13], min: 0, max: 127 }, { label: 'Note', kind: 'bar', input: 'note', steps: [0, 1, 2, 3], min: 0, max: 127 }] };
    const read = (s) => (s >= 10 ? 100 : vals[s]);
    const el = patternEditor({ model, read, write: (s, v) => { vals[s] = v; }, format: (_s, v) => String(v), view: 'tracker', tabs: false });
    assert.ok(!el.findAll((e) => e.tagName === 'BUTTON').length, 'no Grid / Tracker buttons');
    assert.deepEqual([el.cursor().step, el.cursor().lane.label], [0, 'Note'], 'the first note column at first');
    el.setCursor(2);
    assert.equal(el.cursor().step, 2);
    assert.ok(el.findAll((e) => e.tagName === 'TR' && e.classList.contains('tr-cursor'))[0].textContent.startsWith('3'));
    vals[2] = 72;
    el.repaint();
    const cells = el.findAll((e) => e.tagName === 'INPUT' && e.attributes['data-r'] === '2');
    assert.ok(cells.some((c) => c.value === '72'), 'a write made outside drawn again');
    const grid = patternEditor({ model, read, write: () => {}, format: (_s, v) => String(v), view: 'grid' });
    assert.equal(grid.cursor(), null, 'no cursor in the grid');
  } finally { restore(); }
});

test('motion lanes per step (motion.perStep): each step its own value, repeats kept, other fields kept', async () => {
  const { stepValues, setSteps, laneValues } = await import('../js/core/ui/automation.js');
  const ev = [{ tick: 0, ctl: 'm', value: 5 }, { tick: 2, ctl: 'm', value: 5, asg: 3 }, { tick: 3, ctl: 'x', value: 9 }];
  assert.deepEqual(laneValues(ev, 'm', 1, 4), [5, 5, 5, 5], 'the value in force');
  assert.deepEqual(stepValues(ev, 'm', 1, 4), [5, null, 5, null], 'per step: only the steps with motion');
  const out = setSteps(ev, 'm', [[1, 5], [2, 7], [0, null]], 1);
  assert.deepEqual(out.filter((e) => e.ctl === 'm'), [{ tick: 1, ctl: 'm', value: 5 }, { tick: 2, ctl: 'm', value: 7, asg: 3 }]);
  const restore = installFakeDom();
  try {
    const { automationLanes } = await import('../js/core/ui/automation.js');
    let got = null;
    const el = automationLanes({ controls: [{ key: 'm', label: 'M', min: 0, max: 10 }], events: ev.filter((e) => e.ctl === 'm'), length: 4, res: 1, zoom: 10, perStep: true, onChange: (l) => { got = l; } });
    assert.equal(el.findAll((e) => e.classList.contains('au-bar')).length, 2, 'two steps drawn, not four');
    const box = el.findAll((e) => e.classList.contains('au-lane'))[0];
    // a stroke on step 2 with the value of step 1: a repeat, kept as its own event
    box.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0, offsetX: 15, offsetY: 20 }));
    const bars = () => el.findAll((e) => e.classList.contains('au-bar')).map((b) => b.attributes.title);
    assert.deepEqual(bars(), ['M: 5', 'M: 5', 'M: 5']);
    // Ramp: a value on every step; the event already on step 3 keeps its other fields
    byText(el, 'button', 'Ramp').click();
    assert.deepEqual(got.map((e) => [e.tick, e.value, e.asg]), [[0, 0, undefined], [1, 3, undefined], [2, 7, 3], [3, 10, undefined]]);
    el.destroy();
  } finally { restore(); }
});
