// The groove pages' frame (UI 10, 17, 20): the transport group with Rec, the rows, the drum grid by key, Solo, the piano
// roll's width, the mixer strips. What is sent does not change: tests/groove-controls, groove-record, groove-putback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { zeroValue } from '../js/core/model/memmap.js';

const settle = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const key = (el, k) => { const e = Object.assign(new Event('keydown', { bubbles: true }), { key: k }); el.dispatchEvent(e); return e; };
const PARTS = [{ key: 'R', label: 'Rhythm', kind: 'drum', channel: 9, kit: 'k' }, { key: 'A', label: 'Synth', kind: 'melodic', channel: 0 }];

function unit({ record = null, preview = false, transport = true, connected = true, batch = null } = {}) {
  const pattern = { ppq: 96, length: 384, tempo: 120, timeSig: [4, 4], swing: 0.5, parts: PARTS, events: [{ part: 'R', tick: 0, note: 36, vel: 90, gate: 10 }] };
  const sent = [], g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test', model: 'Unit' }, job: null, connected, grooveState: {}, ctx: {}, transport: new Emitter(),
    client: { send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)), sendAt: (b) => sent.push(Array.from(b)) },
    host: { device: { value: {} }, shell: {} }, setBusy() {}, error: (e) => { throw e; },
  });
  const def = { groove: {
    ppq: 96, parts: PARTS, batch,
    patterns: { label: 'Pattern', banks: [['U', 'User']], count: 2, empty: () => structuredClone(pattern), read: async () => structuredClone(pattern), writable: () => true, note: 'About patterns' },
    kits: async () => ({ label: 'Kit', map: [{ note: 36, label: 'Kick' }, { note: 38, label: 'Snare' }] }),
    transport: transport ? { tempo: { min: 20, max: 300 }, start: () => [0xfa], stop: () => [0xfc] } : null,
    ...(preview ? { preview: {} } : {}), record,
  } };
  return { g, def, sent };
}
async function page(o) {
  const { view } = await import('../js/devices/generic/views/groove-pattern.js');
  const u = unit(o), root = document.createElement('div'), v = view(root, u.g, u.def);
  await settle();
  return { ...u, root, v, ps: u.g.grooveState.pattern };
}
const inDom = (fn) => async () => { const restore = installFakeDom(); try { const box = document.createElement('div'); document.getElementById = (id) => (id === 'toasts' ? box : null); await fn(); } finally { restore(); } };

test('transport: one group of Play, Stop and Rec with icons, each with its word; the tempo carries BPM', inDom(async () => {
  const { root, v } = await page({ record: { live: true } });
  const buttons = cls(root, 'tr-group')[0].findAll((e) => e.tagName === 'BUTTON');
  assert.deepEqual(buttons.map((b) => b.textContent), ['Play', 'Stop', 'Record']);
  assert.deepEqual(buttons.map((b) => b.findAll((e) => e.tagName === 'WA-ICON')[0].getAttribute('name')), ['play', 'stop', 'circle']);
  for (const b of buttons) assert.ok(b.title || b.getAttribute('title'), 'a tooltip');
  assert.equal(cls(root, 'tr-tempo')[0].getAttribute('aria-label'), 'Tempo (BPM)');
  assert.equal(cls(root, 'num-unit')[0].textContent, 'BPM');
  v.destroy();
}));

test('Rec arms: the options show, nothing is sent; again: they go; Play starts the recording; Stop ends it', inDom(async () => {
  const { root, v, g, sent } = await page({ record: { live: true } });
  g.grooveState.record.countIn = 1; g.grooveState.record.click = 'off';
  const [play, stop, rec] = cls(root, 'tr-group')[0].findAll((e) => e.tagName === 'BUTTON'), row = cls(root, 'groove-rec')[0];
  assert.equal(row.hidden, true, 'the options are out of the way');
  rec.click();
  assert.equal(row.hidden, false); assert.equal(rec.getAttribute('aria-pressed'), 'true'); assert.deepEqual(sent, []);
  rec.click();
  assert.equal(row.hidden, true); assert.equal(rec.getAttribute('aria-pressed'), 'false');
  rec.click(); play.click(); await settle();
  assert.equal(rec.textContent, 'Stop recording');
  assert.ok(play.classList.contains('playing'), 'Play is lit in the count-in too');
  stop.click(); await settle();
  assert.equal(rec.textContent, 'Record', 'Stop ends it also in the count-in'); assert.equal(row.hidden, true);
  assert.ok(!sent.some((m) => m[0] === 0xfa), 'the unit was not started');
  v.destroy();
}));

test('without the unit: Play is off, an armed recording can start (the notes come from a MIDI input)', inDom(async () => {
  const { root, v, sent } = await page({ record: { live: true }, connected: false });
  const [play, , rec] = cls(root, 'tr-group')[0].findAll((e) => e.tagName === 'BUTTON');
  assert.equal(play.disabled, true); assert.match(play.title ?? play.getAttribute('title'), /Connect the unit/);
  rec.click(); assert.equal(play.disabled, false);
  rec.click(); assert.equal(play.disabled, true); assert.deepEqual(sent, []);
  v.destroy();
}));

test('a page without a transport (files only) keeps its Rec button beside the options', inDom(async () => {
  const { root, v } = await page({ record: { live: true }, transport: false });
  assert.equal(cls(root, 'tr-group').length, 0);
  const row = cls(root, 'groove-rec')[0];
  assert.equal(row.hidden, false); assert.equal(cls(row, 'rec').length, 1);
  v.destroy();
}));

test('the rows: title and memory state, lists with transport and File menu, views with edit tools', inDom(async () => {
  const { root, v, ps } = await page({ batch: { local: true, refresh: async () => {}, pending: () => [], send: async () => {}, empty: () => 'No file open', sendLabel: 'Save' } });
  const head = cls(root, 'groove-head')[0], [one, two] = cls(root, 'groove-bar');
  assert.match(head.textContent, /Pattern.*No file open.*Get all.*No changes to save.*Save/s);
  assert.equal(cls(head, 'groove-batch').length, 1);
  assert.equal(head.findAll((e) => e.tagName === 'BUTTON')[0].disabled, false, 'a unit of files needs no connection');
  assert.match(one.textContent, /Play.*Stop.*Get.*Send.*File.*New pattern.*Save MIDI file.*Open MIDI file.*General MIDI drum notes: Off/s);
  assert.match(two.textContent, /Drum grid.*Piano roll.*Length.*Quantize.*Copy.*Paste.*Clear part/s);
  one.findAll((e) => e.tagName === 'BUTTON' && e.textContent.startsWith('General MIDI'))[0].click();
  assert.equal(ps.gm, true); assert.match(one.textContent, /General MIDI drum notes: On/);
  assert.equal(cls(one, 'info-mark')[0].getAttribute('aria-label'), 'About patterns');
  v.destroy();
}));

test('Solo: the editor plays one part; the pattern keeps its mutes and is not marked as changed', inDom(async () => {
  const { root, v, ps, sent } = await page({ preview: true });
  const solo = () => root.findAll((e) => e.getAttribute?.('aria-label') === 'Solo Synth')[0];
  solo().click();
  assert.equal(ps.solo, 'A'); assert.equal(ps.dirty, false); assert.ok(ps.pattern.parts.every((p) => !p.mute));
  assert.equal(solo().getAttribute('aria-pressed'), 'true');
  root.findAll((e) => e.getAttribute?.('aria-label') === 'Mute Rhythm')[0].click();
  assert.equal(ps.pattern.parts[0].mute, true, 'Mute is the pattern\'s own'); assert.equal(ps.dirty, true);
  solo().click(); assert.equal(ps.solo, null); assert.deepEqual(sent, []);
  v.destroy();
  const plain = await page({});
  assert.ok(!plain.root.findAll((e) => /^Solo/.test(e.getAttribute?.('aria-label') ?? '')).length, 'no Solo where the unit plays');
  plain.v.destroy();
}));

test('drum grid by key: a cursor that names its step, Space, plus, Delete', inDom(async () => {
  const { drumGrid } = await import('../js/core/ui/drumgrid.js');
  const on = new Map(), at = (r, c) => `${r.key}:${c}`;
  const el = drumGrid({ rows: [{ key: 38, label: 'D1 Snare', notation: 'D1', name: 'Snare' }, { key: 36, label: 'C1 Kick' }], cols: 8, defaultVel: 100, cell: (r, c) => on.get(at(r, c)) ?? null, set: (r, c, s) => (s.on ? on.set(at(r, c), s) : on.delete(at(r, c))) });
  assert.deepEqual(cls(el, 'dg-label').slice(1, 3).map((e) => e.textContent), ['D1 Snare', 'C1 Kick']);
  key(el, 'ArrowRight'); // the first key shows the cursor
  assert.equal(cls(el, 'cur')[0].dataset.c, 0);
  key(el, 'ArrowRight'); key(el, 'ArrowDown'); assert.equal(key(el, ' ').defaultPrevented, true);
  assert.deepEqual([...on.keys()], ['36:1']);
  key(el, '+'); assert.equal(on.get('36:1').vel, 105);
  assert.match(cls(el, 'cur')[0].getAttribute('aria-label'), /C1 Kick.*2.*velocity 105/);
  assert.equal(el.getAttribute('aria-activedescendant'), 'dg-cursor');
  key(el, 'Delete'); assert.equal(on.size, 0);
  assert.equal(key(el, 'x').defaultPrevented, false, 'other keys go on to the page');
  el.dispatchEvent(new Event('blur')); assert.equal(cls(el, 'cur').length, 0);
  el.destroy();
}));

test('piano roll: places in parts of the width it gets, only the C keys named', inDom(async () => {
  const { pianoRoll } = await import('../js/core/ui/pianoroll.js');
  const el = pianoRoll({ notes: [{ tick: 96, note: 60, gate: 48, vel: 100 }], length: 384, snap: 24, beat: 96, range: [48, 72], noteLabel: (n) => `n${n}` });
  const n = cls(el, 'pr-note')[0];
  assert.equal(n.style.left, '25.000%'); assert.match(n.style.width, /12\.500%/); assert.equal(n.style.height, '15px');
  assert.deepEqual(cls(el, 'pr-key').map((e) => e.textContent).filter(Boolean), ['n72', 'n60', 'n48']);
  assert.ok(cls(el, 'pr-key').every((e) => e.getAttribute('title')));
  el.setPos(192); assert.equal(cls(el, 'pr-pos')[0].style.left, '50.000%');
  el.destroy();
}));

test('a dial starts at its centre where the values read left and right, a word at the lowest value included', () => {
  const pan = (v) => (v === 0 ? 'RND' : v === 64 ? '0 (center)' : v < 64 ? `L${64 - v}` : `R${v - 64}`);
  assert.equal(zeroValue({}, 0, 127, pan), 64); assert.equal(zeroValue({}, 1, 127, pan), 64);
  assert.equal(zeroValue({}, 40, 88, (v) => `${v - 64} semitones`), 64);
  assert.equal(zeroValue({}, 0, 127, String), undefined); assert.equal(zeroValue({ center: 5 }, 0, 9, String), 5);
  assert.equal(zeroValue({}, 0, 127, (v) => (v ? `${v}` : 'OFF')), undefined);
});

test('mixer strips: the dials in one block above the fader, short values', inDom(async () => {
  const { view, _test } = await import('../js/devices/generic/views/groove-mixer.js');
  assert.deepEqual(['0 semitones', '1 semitone', '0 (center)', 'L12', '(x)'].map(_test.shortValue), ['0 st', '1 st', '0', 'L12', '']);
  const params = [['Tone', { options: [[0, 'A'], [1, 'B']] }], ['Reverb', {}], ['Pan', {}], ['Level', {}], ['Mute', { options: [[0, 'Off'], [1, 'On']] }]].map(([label, x], i) => ({ key: label, label, section: 'p0', offset: i, max: 127, ...x }));
  const obj = { key: 'parts', label: 'Parts', params, init: () => new Uint8Array(5), sendParam: () => null, multi: { count: 1, section: () => 'p0', partLabel: () => 'Part 1', columns: params.map((p) => ({ label: p.label, params: [p.label], role: { Tone: 'patch', Reverb: 'send', Pan: 'pan', Level: 'level', Mute: 'mute' }[p.label] })) } };
  const g = Object.assign(new Emitter(), { objectData: {}, ctx: {}, entry: { model: 'Unit' } }), root = document.createElement('div');
  const v = view(root, g, { groove: { mixer: 'parts' }, objects: [obj] });
  const strip = cls(root, 'strip')[0], [top, fader, buttons] = strip.childNodes;
  assert.deepEqual([top, fader, buttons].map((e) => [...e.classList.set][0]), ['strip-top', 'fader', 'row']);
  assert.equal(top.childNodes[0].textContent, 'Part 1');
  assert.equal(cls(cls(top, 'strip-knobs')[0], 'knob').length, 2); assert.ok(cls(top, 'knob').every((k) => k.classList.contains('s')));
  assert.equal(strip.getAttribute('aria-label'), 'Part 1');
  assert.deepEqual(buttons.findAll((e) => e.tagName === 'BUTTON').map((b) => b.getAttribute('aria-label')), ['Mute Part 1', 'Solo Part 1']);
  v.destroy();
}));

test('icons of the groove pages are bundled; no typed marks are left in the shared pages', async () => {
  const root = new URL('../', import.meta.url);
  const files = ['core/ui/transport.js', 'core/ui/songlist.js', 'core/ui/eventlist.js', 'core/ui/trrec.js', ...['common', 'pattern', 'song', 'pads', 'mixer', 'record'].map((x) => `devices/generic/views/groove-${x}.js`)];
  for (const f of files) {
    const s = readFileSync(new URL(`js/${f}`, root), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '');
    for (const [, name] of s.matchAll(/\b(?:icon|item)\('([a-z-]+)'/g)) assert.ok(existsSync(new URL(`vendor/icons/solid/${name}.svg`, root)), `${f}: ${name}`);
    assert.doesNotMatch(s, /'[^'\n]*[▶■●⏯ⓘ⇩⇧✕＋▲▼◂▸][^'\n]*'/, f);
  }
});

// ---- U18: undo and redo (groove/undo.js)
/** The keys and presses a page listens to on the document: fire(name, event). */
function documentEvents() {
  const heard = [];
  document.addEventListener = (n, f, o) => { heard.push([n, f, o === true || !!o?.capture]); };
  document.removeEventListener = (n, f) => { const i = heard.findIndex((x) => x[0] === n && x[1] === f); if (i >= 0) heard.splice(i, 1); };
  return { heard, fire(n, ev = {}) { const e = { target: {}, preventDefault() { this.defaultPrevented = true; }, ...ev }; for (const c of [true, false]) for (const x of [...heard]) if (x[0] === n && x[2] === c) x[1](e); return e; } };
}
const byWord = (root, word) => root.findAll((e) => e.tagName === 'BUTTON').find((b) => b.textContent.trim() === word);
const notes = (p) => p.events.map((e) => `${e.part}${e.tick}:${e.note}`).join(' ');

test('undo: Clear part, Quantize and Paste are steps; the keys and the buttons; "not sent" follows; nothing is sent', inDom(async () => {
  const doc = documentEvents(), { root, v, ps, sent } = await page({});
  const undo = byWord(root, 'Undo'), redo = byWord(root, 'Redo'), read = ps.pattern;
  assert.ok(undo.disabled && redo.disabled, 'nothing to take back yet');
  const word = (w) => byWord(root, w).click();
  word('Copy'); word('Clear part');
  assert.equal(notes(ps.pattern), ''); assert.equal(ps.dirty, true); assert.ok(!undo.disabled);
  word('Paste'); assert.equal(notes(ps.pattern), 'R0:36');
  assert.ok(doc.fire('keydown', { key: 'z', ctrlKey: true }).defaultPrevented); assert.equal(notes(ps.pattern), '', 'Paste taken back');
  undo.click();
  assert.equal(ps.pattern, read); assert.equal(ps.dirty, false, 'as it was read: nothing to send'); assert.ok(undo.disabled && !redo.disabled);
  doc.fire('keydown', { key: 'y', ctrlKey: true }); assert.equal(notes(ps.pattern), '');
  doc.fire('keydown', { key: 'Z', ctrlKey: true, shiftKey: true }); assert.equal(notes(ps.pattern), 'R0:36'); assert.ok(redo.disabled);
  // a text box and AltGr keep their keys
  assert.ok(!doc.fire('keydown', { key: 'z', ctrlKey: true, target: { tagName: 'INPUT', type: 'text' } }).defaultPrevented);
  assert.ok(!doc.fire('keydown', { key: 'z', ctrlKey: true, altKey: true }).defaultPrevented);
  assert.equal(notes(ps.pattern), 'R0:36'); assert.deepEqual(sent, []);
  v.destroy(); assert.deepEqual(doc.heard, [], 'the page took its keys away');
}));

test('undo: a drag is one step, two presses are two; an edit after an undo ends the redo', inDom(async () => {
  const doc = documentEvents();
  const { modelUndo, stepsFor } = await import('../js/devices/generic/groove/undo.js');
  let m = { n: 0 };
  const U = modelUndo({ keep: {}, id: () => 1, same: (a, b) => a.n === b.n, get: () => m, put: (x) => { m = x; }, size: () => 1 });
  const edit = (n) => { U.mark(U.turn()); m = { n }; U.done(m); };
  U.open(m);
  doc.fire('pointerdown'); edit(1); edit(2); edit(3); doc.fire('click');
  doc.fire('pointerdown'); edit(4); doc.fire('click');
  doc.fire('click'); edit(5); // (a click without a press: a screen reader)
  doc.fire('keydown', { key: 'ArrowUp' }); edit(6); doc.fire('keydown', { key: 'ArrowUp', repeat: true }); edit(7);
  const back = []; while (U.canUndo) { U.undo(); back.push(m.n); }
  assert.deepEqual(back, [5, 4, 3, 0]);
  U.redo(); assert.equal(m.n, 3); doc.fire('pointerdown'); edit(9); assert.ok(!U.canRedo);
  U.destroy();
  assert.deepEqual([stepsFor(10), stepsFor(8000), stepsFor(500000)], [100, 50, 5], 'a long song keeps fewer steps');
}));

test('undo: each slot has its steps; a read over edits is a step; a page left and opened again goes on', inDom(async () => {
  documentEvents();
  const { root, v, g, def, ps } = await page({});
  byWord(root, 'Clear part').click();
  byWord(root, 'Undo').click(); byWord(root, 'Redo').click();
  v.destroy();
  const root2 = document.createElement('div'), { view } = await import('../js/devices/generic/views/groove-pattern.js'), v2 = view(root2, g, def); await settle();
  assert.ok(!byWord(root2, 'Undo').disabled, 'the steps are still there');
  byWord(root2, 'Undo').click(); assert.equal(notes(ps.pattern), 'R0:36');
  byWord(root2, 'Clear part').click(); ps.dirty = false; // (as if sent)
  byWord(root2, 'Get').click(); await settle(8);
  assert.equal(notes(ps.pattern), 'R0:36'); byWord(root2, 'Undo').click(); assert.equal(notes(ps.pattern), '', 'the edit before the read'); assert.equal(ps.dirty, true);
  const slot = root2.findAll((e) => e.tagName === 'SELECT').find((s) => s.getAttribute('aria-label') === 'Pattern');
  slot.selectedIndex = 1; slot.value = '1'; slot.dispatchEvent(new Event('change')); await settle();
  assert.equal(ps.index, 1); assert.ok(byWord(root2, 'Undo').disabled, 'another slot starts without steps');
  v2.destroy();
}));

test('undo on the Song page: a step added and taken back, "not sent" with it', inDom(async () => {
  documentEvents();
  const { view } = await import('../js/devices/generic/views/groove-song.js'), { g, def } = unit({}), root = document.createElement('div');
  def.groove.songs = { count: 2, patternChoices: () => [[0, 'P1'], [1, 'P2']], repeats: [1, 9], maxSteps: 9, read: async () => ({ name: '', loop: 0, steps: [] }), write: async () => {} };
  const v = view(root, g, def), ss = g.grooveState.song; await settle();
  byWord(root, 'Add step').click(); assert.equal(ss.song.steps.length, 1); assert.equal(ss.dirty, true);
  byWord(root, 'Undo').click(); assert.equal(ss.song.steps.length, 0); assert.equal(ss.dirty, false);
  byWord(root, 'Redo').click(); assert.equal(ss.song.steps.length, 1);
  v.destroy();
}));

test('the edit tools take the notes drawn just before, and a tool that changes nothing is no step', inDom(async () => {
  documentEvents();
  const { root, v, ps } = await page({});
  const grid = cls(root, 'drumgrid')[0]; grid.dispatchEvent(new Event('focus')); key(grid, 'ArrowRight'); key(grid, 'Enter');
  assert.equal(ps.pattern.events.length, 2, 'a note drawn with the keys');
  byWord(root, 'Copy').click(); byWord(root, 'Clear part').click(); assert.equal(notes(ps.pattern), '');
  byWord(root, 'Paste').click(); assert.equal(ps.pattern.events.length, 2, 'the drawn note was copied too');
  byWord(root, 'Clear part').click(); byWord(root, 'Clear part').click();
  byWord(root, 'Undo').click(); assert.equal(ps.pattern.events.length, 2, 'the second Clear was no step');
  v.destroy();
}));
