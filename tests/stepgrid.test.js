// The shared step grid / tracker (js/core/ui/stepgrid.js): the note helpers, a plain pattern drawn as before, and the
// opt-in parts (queue row 52a): lane groups with headers and folding, lanes for one view, cell heights, note input
// (numbers, hex, names), a lane's own parse / show, `end` as a function and refresh().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { parseNote, noteName } from '../js/core/ui/stepgrid.js';

test('stepgrid notes: numbers, hex and names; the octave of note 0', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(60, { octave: 0 }), 'C5');
  assert.equal(noteName(0), 'C-1');
  for (const t of ['60', '3C', '3c', '0x3C', '$3C', '3Ch', 'C4', 'c4', 'B#3', ' C4 ']) assert.equal(parseNote(t), 60, t);
  assert.equal(parseNote('C5', { octave: 0 }), 60);
  assert.deepEqual(['C#4', 'Db4', 'C♯4', 'D♭4'].map((t) => parseNote(t)), [61, 61, 61, 61]);
  assert.equal(parseNote('C-1'), 0);
  assert.equal(parseNote('G9'), 127);
  assert.equal(parseNote('G#9'), null, 'over 127');
  assert.equal(parseNote('128', { max: 128 }), 128);
  for (const t of ['', 'x', '-1', '1e2', '6.5', 'H4', 'C', '0x']) assert.equal(parseNote(t), null, JSON.stringify(t));
  assert.equal(parseNote('10'), 10, 'digits only: decimal');
  assert.equal(parseNote('1A'), 26, 'a hex letter: hex');
});

function dom() {
  const restore = installFakeDom();
  Element.prototype.querySelectorAll ??= function (sel) { return this.findAll((e) => e.tagName === sel.toUpperCase()); };
  Element.prototype.select ??= function () {};
  if (!('lastChild' in Node.prototype)) Object.defineProperty(Node.prototype, 'lastChild', { get() { return this.childNodes[this.childNodes.length - 1] || null; } });
  return restore;
}
const store = () => {
  const vals = new Map();
  return { vals, read: (s) => vals.get(s) ?? 0, write: (s, v) => vals.set(s, v), format: (s, v) => String(v) };
};
const steps = (name, n = 4) => Array.from({ length: n }, (_, i) => `${name}${i}`);
const typeInto = (inp, text) => { inp.value = text; inp.dispatchEvent(new Event('change')); };

test('stepgrid: a pattern without the new options draws as before', async () => {
  const restore = dom();
  try {
    const { patternEditor } = await import('../js/core/ui/stepgrid.js');
    const s = store();
    const model = { length: 4, end: 3, lanes: [{ label: 'Velocity', kind: 'bar', steps: steps('v'), min: 0, max: 127, zero: 0 }, { label: 'Gate', kind: 'note', steps: steps('g'), min: 0, max: 127, rest: 0, tie: 128, on: 100 }] };
    const el = patternEditor({ model, ...s });
    assert.equal(el.findAll((e) => e.classList.contains('pg-group')).length, 0);
    assert.deepEqual(el.findAll((e) => e.classList.contains('pg-label')).map((e) => e.textContent), ['Velocity', 'Gate']);
    const rows = el.findAll((e) => e.classList.contains('pg-steps') && !e.classList.contains('pg-numbers'));
    assert.ok(rows.every((r) => !r.getAttribute('style')), 'no cell height set');
    const tr = patternEditor({ model, ...s, view: 'tracker' });
    assert.deepEqual(tr.findAll((e) => e.tagName === 'TH').map((e) => e.textContent), ['Step', 'Velocity', 'Gate']);
    const inp = tr.findAll((e) => e.tagName === 'INPUT')[0];
    typeInto(inp, '64');
    assert.equal(s.vals.get('v0'), 64);
    typeInto(tr.findAll((e) => e.tagName === 'INPUT')[1], '=');
    assert.equal(s.vals.get('g0'), 128, 'a tie');
    assert.equal(tr.findAll((e) => e.tagName === 'TR').filter((r) => r.classList.contains('off')).length, 1, 'step 4 past the end');
  } finally { restore(); }
});

test('stepgrid: groups (headers, folding kept in state), lanes for one view, heights, note input, own parse / show, refresh', async () => {
  const restore = dom();
  try {
    const { patternEditor } = await import('../js/core/ui/stepgrid.js');
    const s = store();
    let len = 2;
    const model = {
      length: 4, end: 4,
      groups: [{ key: 'a', label: 'Track 1', title: 'Notes', header: ['len'] }, { key: 'b', label: 'Track 2', title: 'Off', folded: true }],
      lanes: [
        { group: 'a', view: 'grid', label: 'Note', kind: 'bar', steps: steps('n'), min: 0, max: 127, end: () => len },
        { group: 'a', view: 'grid', label: 'Rest', kind: 'bar', steps: steps('r'), min: 0, max: 1, names: { 1: 'Rest' }, height: 24 },
        { group: 'a', view: 'tracker', label: 'Note', kind: 'bar', steps: steps('n'), min: 0, max: 127, input: 'note', end: () => len, hint: 'A note' },
        { group: 'a', view: 'tracker', label: 'Both', kind: 'bar', steps: steps('n'), min: 0, max: 127, show: (v, i) => `${i}:${v}`, parse: (t, v, i) => (t === 'up' ? v + 1 + i : null) },
        { group: 'b', label: 'Value', kind: 'bar', steps: steps('b'), min: 0, max: 255 },
        { label: 'Loose', kind: 'bar', steps: steps('x'), min: 0, max: 9 },
      ],
    };
    const state = {};
    const headers = [];
    const open = (view) => patternEditor({ model, ...s, view, state, header: (x) => { if (!x.header?.length) return null; headers.push(x.key); return document.createElement('span'); } });
    const grid = open('grid');
    const heads = grid.findAll((e) => e.classList.contains('pg-group'));
    assert.deepEqual(heads.map((e) => e.findAll((x) => x.tagName === 'BUTTON')[0].textContent), ['▾ Track 1', '▸ Track 2']);
    assert.ok(heads[0].textContent.includes('Notes'));
    assert.deepEqual(headers, ['a'], 'the header controls of a group that has them');
    assert.deepEqual(grid.findAll((e) => e.classList.contains('pg-label')).map((e) => e.textContent), ['Note', 'Rest', 'Loose'], 'grid lanes only; Track 2 folded');
    const rest = grid.findAll((e) => e.classList.contains('lane-bar'))[1];
    assert.equal(rest.getAttribute('style'), '--cell-h: 24px');
    const noteCells = grid.findAll((e) => e.classList.contains('lane-bar'))[0].findAll((e) => e.classList.contains('pg-cell'));
    assert.deepEqual(noteCells.map((c) => c.classList.contains('off')), [false, false, true, true], 'end() = 2');
    len = 3;
    grid.refresh();
    assert.deepEqual(noteCells.map((c) => c.classList.contains('off')), [false, false, false, true], 'refresh() reads end() again');
    heads[1].findAll((e) => e.tagName === 'BUTTON')[0].click();
    assert.equal(state.folded.b, false);
    assert.ok(grid.findAll((e) => e.classList.contains('pg-label')).some((e) => e.textContent === 'Value'), 'opened');
    grid.findAll((e) => e.classList.contains('pg-group'))[0].findAll((e) => e.tagName === 'BUTTON')[0].click();
    assert.equal(state.folded.a, true);
    // the tracker: two header rows; a folded group is one empty column
    const tr = open('tracker');
    const [row1, row2] = tr.findAll((e) => e.tagName === 'TR');
    assert.deepEqual(row1.findAll((e) => e.tagName === 'TH').map((e) => e.findAll((x) => x.tagName === 'BUTTON')[0]?.textContent ?? e.textContent), ['Step', '▸ Track 1', '▾ Track 2', '']);
    assert.deepEqual(row2.findAll((e) => e.tagName === 'TH').map((e) => e.textContent), ['Value', 'Loose']);
    state.folded.a = false;
    const tr2 = open('tracker');
    const ths = tr2.findAll((e) => e.tagName === 'TR')[1].findAll((e) => e.tagName === 'TH');
    assert.deepEqual(ths.map((e) => e.textContent), ['Note', 'Both', 'Value', 'Loose']);
    assert.equal(ths[0].getAttribute('title'), 'A note');
    const cell = (r, c) => tr2.findAll((e) => e.tagName === 'INPUT' && e.attributes['data-r'] === String(r) && e.attributes['data-c'] === String(c))[0];
    for (const [text, want] of [['60', 60], ['3C', 60], ['0x3D', 61], ['D4', 62], ['nonsense', 62]]) { typeInto(cell(0, 0), text); assert.equal(s.vals.get('n0'), want, text); }
    assert.equal(cell(0, 0).value, '62');
    assert.equal(cell(0, 0).parentNode.childNodes[1].textContent, 'D4', 'the name beside it');
    assert.equal(cell(0, 1).value, '0:62', 'the lane\'s own show, the same step');
    typeInto(cell(1, 1), 'up');
    assert.equal(s.vals.get('n1'), 2, 'the lane\'s own parse: value 0 + 1 + step 1');
    const tds = tr2.findAll((e) => e.tagName === 'TR').slice(2).map((r) => r.findAll((e) => e.tagName === 'TD')[1]);
    assert.deepEqual(tds.map((td) => td.classList.contains('off')), [false, false, false, true], 'cells past their lane\'s end dimmed');
  } finally { restore(); }
});

test('stepgrid: a two-value bar lane toggles on a click, a drag gives the steps the first value; its hint is the label tooltip (row 78)', async () => {
  const restore = dom();
  try {
    const { patternEditor } = await import('../js/core/ui/stepgrid.js');
    const s = store();
    const model = { length: 4, lanes: [{ label: 'Tone 0', kind: 'bar', steps: steps('t'), min: 0, max: 1, zero: 0, height: 24, hint: 'the first key held' },
      { label: 'Gate', kind: 'bar', steps: steps('g'), min: 0, max: 100, zero: 0 }] };
    const el = patternEditor({ model, ...s });
    const label = el.findAll((e) => e.classList.contains('pg-label') && e.textContent === 'Tone 0')[0];
    assert.equal(label.getAttribute('title'), 'the first key held');
    const rows = el.findAll((e) => e.classList.contains('pg-steps') && !e.classList.contains('pg-numbers'));
    assert.ok(rows[0].classList.contains('lane-toggle') && !rows[1].classList.contains('lane-toggle'));
    for (const r of rows) r.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 100 });
    const at = (row, type, step, y = 50) => row.dispatchEvent(Object.assign(new Event(type), { button: 0, clientX: step * 100 + 50, clientY: y }));
    // a click anywhere in the cell (not its height) switches it
    at(rows[0], 'pointerdown', 1, 95); at(rows[0], 'pointerup', 1, 95);
    assert.equal(s.vals.get('t1'), 1, 'off -> on, low in the cell');
    at(rows[0], 'pointerdown', 1, 5); at(rows[0], 'pointerup', 1, 5);
    assert.equal(s.vals.get('t1'), 0, 'on -> off, high in the cell');
    // a drag from an off step paints on across the steps, whatever their height
    s.vals.set('t2', 1);
    at(rows[0], 'pointerdown', 0, 90); at(rows[0], 'pointermove', 2, 10); at(rows[0], 'pointermove', 3, 90); at(rows[0], 'pointerup', 3);
    assert.deepEqual(steps('t').map((k) => s.vals.get(k)), [1, 1, 1, 1]);
    // a wider bar lane still sets by height
    at(rows[1], 'pointerdown', 0, 25); at(rows[1], 'pointerup', 0, 25);
    assert.equal(s.vals.get('g0'), 75);
  } finally { restore(); }
});
