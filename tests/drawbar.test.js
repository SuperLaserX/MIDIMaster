// The drawbar control (js/devices/generic/drawbar.js): the control of an organ's drawbar for units with real ones.
//  - pushed in (0) the handle is at the top, pulled out (8) at the bottom; the rod shows the numbers that came out
//  - the handle has the colour of its footage (brown, white, black), or the one a definition names
//  - mouse and touch (pointer events), the wheel and the keys go the way the handle goes: down pulls out
//  - it is a fader for every rule of the editor (control: 'drawbar' -> controlKind 'fader'): rows, typed values,
//    the sound generator; only its drawing differs
//  - a screen reader gets a vertical slider with the whole name, called a drawbar
// No MIDI port is used.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { controlKind } from '../js/core/model/memmap.js';
import { drawbar, drawbarColour, drawbarName, DRAWBAR_COLOURS } from '../js/devices/generic/drawbar.js';

let restore;
before(() => { restore = installFakeDom(); Element.prototype.select ??= function select() {}; }); // (a typed value is selected when its box opens)
after(() => restore());

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const app = read('css/app.css').replace(/\r\n/g, '\n');
const rule = (sel) => {
  const at = app.indexOf(`\n${sel} {`);
  assert.ok(at >= 0, `css/app.css has the rule ${sel}`);
  return app.slice(at, app.indexOf('}', at));
};
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));
const tag = (root, t) => root.findAll((e) => e.tagName === t.toUpperCase());
const fire = (el, type, more = {}) => { const ev = new Event(type, { bubbles: true }); Object.assign(ev, more); el.dispatchEvent(ev); return ev; };
const key = (el, k, more = {}) => fire(el, 'keydown', { key: k, ...more });
const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
const out = (t) => `calc(${t.toFixed(4)} * (var(--db-h) - var(--db-cap)))`;
const tabOf = (e) => Number(e.tabIndex ?? e.getAttribute('tabIndex') ?? e.getAttribute('tabindex')); // (the small test DOM keeps it as an attribute)
/** A drawbar of 0 to 8 with what it reported; its slot is 132 px high from y = 100, its handle 20 px. */
function bar(more = {}) {
  const got = [];
  const el = drawbar({ label: "8'", value: 0, min: 0, max: 8, onChange: (v) => got.push(v), ...more });
  const track = cls(el, 'f-track')[0], cap = cls(el, 'f-cap')[0];
  track.getBoundingClientRect = () => ({ top: 100, bottom: 232, height: 132 });
  cap.getBoundingClientRect = () => ({ height: 20 });
  return { el, got, track, cap, rod: cls(el, 'db-rod')[0], value: cls(el, 'f-value')[0] };
}

test('colour: brown for 16\' and 5 1/3\', white for 8\' and its octaves, black for the other harmonics', () => {
  assert.deepEqual(FEET.map(drawbarColour), ['brown', 'brown', 'white', 'white', 'black', 'white', 'black', 'black', 'white']);
  // as units write them: with a hyphen, with the part before it, with a number before it
  assert.deepEqual(["5-1/3'", "2-2/3'", "Upper 16'", "Lower 1 3/5'", "1  16'", "3  8'", 'Pedal 16\u2032'].map(drawbarColour), ['brown', 'black', 'brown', 'black', 'brown', 'white', 'brown']);
  assert.equal(drawbarColour('Drawbar 3'), 'white', 'no footage: white');
  assert.equal(drawbarColour(undefined), 'white');
  assert.deepEqual(DRAWBAR_COLOURS, ['brown', 'white', 'black']);
  // a definition's own colour wins (the pedal drawbars of an organ are brown, also the 8'); an unknown one does not
  assert.ok(drawbar({ label: "8'", value: 0, min: 0, max: 8, colour: 'brown' }).classList.contains('brown'));
  assert.ok(drawbar({ label: "8'", value: 0, min: 0, max: 8, colour: 'green' }).classList.contains('white'));
});

test('name: a footage alone gets its row or card before it; "Drawbars" adds nothing', () => {
  assert.equal(drawbarName("16'", 'Upper', 'Drawbars'), "Upper 16'");
  assert.equal(drawbarName("5 1/3'", undefined, 'Lower'), "Lower 5 1/3'");
  assert.equal(drawbarName("Upper 16'", 'Upper', 'Drawbars'), "Upper 16'", 'a name that says more is kept');
  assert.equal(drawbarName("8'", undefined, 'Drawbars'), "8'");
  assert.equal(drawbarName("8'"), "8'");
});

test('drawbar: the parts of a fader; 0 is at the top, 8 at the bottom; the rod shows the numbers that came out', () => {
  const { el, track, cap, rod, value } = bar({ label: "16'", name: "Upper 16'", value: 0 });
  assert.ok(el.classList.contains('fader') && el.classList.contains('drawbar') && el.classList.contains('brown'));
  assert.deepEqual(el.childNodes.map((c) => c.className), ['f-value', 'f-track', 'f-label'], 'the number, the drawbar, the footage');
  assert.equal(cls(el, 'f-label')[0].textContent, "16'");
  assert.equal(value.textContent, '0');
  // pushed in: the handle at the top, nothing of the rod out
  assert.equal(cap.style.top, out(0));
  assert.equal(rod.style.height, out(0));
  // the marks of the rod: 8 at the housing end, 1 next to the handle, so the number at the housing is the value
  assert.deepEqual(tag(cls(rod, 'db-strip')[0], 'span').map((s) => s.textContent), ['8', '7', '6', '5', '4', '3', '2', '1']);
  assert.equal(rod.getAttribute('aria-hidden'), 'true', 'the marks are for the eye: the slider has the value');
  el.setValue(8, false);
  assert.equal(cap.style.top, out(1), 'pulled out: the handle at the bottom');
  assert.equal(rod.style.height, out(1));
  assert.equal(value.textContent, '8');
  el.setValue(5, false);
  assert.equal(cap.style.top, out(5 / 8));
  // a range that is not 0 to 9 at most has marks without numbers
  const wide = drawbar({ label: "8'", value: 64, min: 0, max: 127 });
  assert.deepEqual(tag(wide, 'span').slice(1).map((s) => s.textContent), ['', '', '', '', '', '', '', '']);
  assert.equal(cls(wide, 'f-cap')[0].style.top, out(64 / 127));
  // stored as 0 to 127 and shown in eight steps: the numbers of the shown values
  const steps = drawbar({ label: "8'", value: 48, min: 0, max: 127, format: (v) => String(Math.round(v * 8 / 127)) });
  assert.deepEqual(tag(steps, 'span').slice(1).map((s) => s.textContent), ['8', '7', '6', '5', '4', '3', '2', '1']);
  assert.equal(cls(steps, 'f-value')[0].textContent, '3');
  assert.equal(track.childNodes.length, 2, 'the slot holds the rod and the handle');
  assert.equal(track.childNodes[1], cap);
});

test('drawbar: a vertical slider with the whole name for a screen reader, called a drawbar', () => {
  const { el, track } = bar({ label: "16'", name: "Upper 16'", value: 0, title: 'Harmonic bar 16\': 0 is pushed in, 8 is pulled out.' });
  assert.equal(track.getAttribute('role'), 'slider');
  assert.equal(track.getAttribute('aria-orientation'), 'vertical');
  assert.equal(track.getAttribute('aria-roledescription'), 'drawbar');
  assert.equal(track.getAttribute('aria-label'), "Upper 16'");
  assert.deepEqual([track.getAttribute('aria-valuemin'), track.getAttribute('aria-valuemax'), track.getAttribute('aria-valuenow')].map(Number), [0, 8, 0]);
  assert.equal(track.getAttribute('aria-valuetext'), '0, pushed in');
  assert.equal(tabOf(track), 0, 'it takes the focus');
  assert.equal(el.getAttribute('title'), 'Harmonic bar 16\': 0 is pushed in, 8 is pulled out.');
  el.setValue(8, false);
  assert.equal(track.getAttribute('aria-valuetext'), '8, pulled out');
  el.setValue(3, false);
  assert.equal(track.getAttribute('aria-valuetext'), '3');
  assert.equal(Number(track.getAttribute('aria-valuenow')), 3);
  // without a name the footage is the name
  assert.equal(cls(drawbar({ label: "4'", value: 0, min: 0, max: 8 }), 'f-track')[0].getAttribute('aria-label'), "4'");
});

test('keys: down and right pull out, up and left push in, Page keys two steps, Home in, End out, Delete the default', () => {
  const { el, got, track } = bar({ value: 4, reset: 8 });
  key(track, 'ArrowDown');
  key(track, 'ArrowRight');
  assert.deepEqual(got, [5, 6], 'down is out: the handle goes the way of the key');
  key(track, 'ArrowUp');
  key(track, 'ArrowLeft');
  assert.deepEqual(got.slice(2), [5, 4]);
  key(track, 'PageDown');
  key(track, 'PageUp');
  key(track, 'ArrowDown', { shiftKey: true });
  assert.deepEqual(got.slice(4), [6, 4, 6], 'a larger step is two of the eight');
  key(track, 'Home');
  key(track, 'End');
  assert.deepEqual(got.slice(7), [0, 8]);
  key(track, 'End');
  key(track, 'ArrowDown');
  assert.equal(got.length, 9, 'at the end nothing is reported again');
  key(track, 'Home');
  const del = key(track, 'Delete');
  assert.deepEqual(got.slice(9), [0, 8], 'Delete: the default value');
  assert.ok(del.defaultPrevented);
  // a key that moves the drawbar does not also scroll the page; a digit is left for the notes of the computer keys
  assert.ok(key(track, 'ArrowUp').defaultPrevented);
  const before = got.length;
  const digit = key(track, '5');
  assert.equal(got.length, before, 'a digit sets nothing: 2, 3, 5, 6 and 7 play notes');
  assert.ok(!digit.defaultPrevented);
  assert.ok(!el.classList.contains('k-move'));
});

test('wheel: down pulls out, up pushes in; the page does not scroll', () => {
  const { got, track } = bar({ value: 3 });
  const ev = fire(track, 'wheel', { deltaY: 100 });
  assert.ok(ev.defaultPrevented);
  fire(track, 'wheel', { deltaY: 100 });
  fire(track, 'wheel', { deltaY: -100 });
  assert.deepEqual(got, [4, 5, 4]);
  fire(track, 'wheel', { deltaY: 100, shiftKey: true });
  assert.deepEqual(got.slice(3), [6]);
});

test('pointer (mouse, pen, touch): a click on the slot brings the handle there; the handle is dragged without a jump', () => {
  const { el, got, track, cap } = bar({ value: 0, reset: 8 });
  // the way of the handle is 132 - 20 = 112 px from y = 100: its middle at y = 110 for 0 and y = 222 for 8
  fire(track, 'pointerdown', { clientY: 166, pointerId: 1, target: track });
  assert.deepEqual(got, [4], 'the middle of the slot is 4');
  fire(track, 'pointermove', { clientY: 166 + 28 });
  assert.deepEqual(got, [4, 6], 'two steps further down: 28 px');
  fire(track, 'pointerup', {});
  fire(track, 'pointermove', { clientY: 100 });
  assert.equal(got.length, 2, 'after the release nothing moves');
  // grabbed by the handle anywhere on it: no jump, then it follows the pointer
  fire(cap, 'pointerdown', { clientY: 190, pointerId: 2 });
  assert.equal(got.length, 2, 'taking the handle sets nothing');
  fire(track, 'pointermove', { clientY: 190 - 42 });
  assert.deepEqual(got.slice(2), [3], 'three steps up: pushed in');
  fire(track, 'pointercancel', {});
  fire(cap, 'pointerdown', { clientY: 150, pointerId: 7 });
  fire(track, 'pointermove', { clientY: 150 + 28, shiftKey: true });
  assert.equal(got.length, 3, 'with Shift a tenth of the way: 28 px are less than a step');
  fire(track, 'pointerup', {});
  // above the slot and under it: the two ends
  fire(track, 'pointerdown', { clientY: 20, pointerId: 3, target: track });
  fire(track, 'pointerup', {});
  fire(track, 'pointerdown', { clientY: 400, pointerId: 4, target: track });
  fire(track, 'pointerup', {});
  assert.deepEqual(got.slice(3), [0, 8]);
  // Ctrl + click: the default value
  fire(track, 'pointerdown', { clientY: 110, pointerId: 5, ctrlKey: true, button: 0, target: track });
  assert.equal(got.length, 5, 'the default is where it stands: nothing new');
  el.setValue(2, false);
  fire(track, 'pointerdown', { clientY: 110, pointerId: 6, ctrlKey: true, button: 0, target: track });
  assert.deepEqual(got.slice(5), [8]);
});

test('a value from outside glides, a move by the person does not; the number is typed in a box over it', () => {
  const { el, got, track, value } = bar({ value: 2 });
  el.setValue(7);
  assert.ok(el.classList.contains('k-move'), 'a value that arrives moves there in a short time');
  assert.deepEqual(got, [], 'and is not reported back');
  key(track, 'ArrowUp');
  assert.ok(!el.classList.contains('k-move'));
  assert.deepEqual(got, [6]);
  // click the number: a box over it; Enter sets what was typed
  value.click();
  assert.ok(value.classList.contains('editing'));
  const box = tag(value, 'input')[0];
  assert.match(box.getAttribute('title'), /Type a value as shown \(0 to 8\)/);
  box.value = '3';
  key(box, 'Enter');
  assert.deepEqual(got, [6, 3]);
  assert.ok(!value.classList.contains('editing'));
  assert.equal(value.textContent, '3');
  // Enter on the drawbar opens the box too; what cannot be a value shows as an error and sets nothing
  key(track, 'Enter');
  const again = tag(value, 'input')[0];
  again.value = 'far';
  key(again, 'Enter');
  assert.deepEqual(got, [6, 3]);
  assert.ok(el.classList.contains('error'));
  // a page drawn again while a value is typed: the typed text goes to the new control (as a fader's)
  key(track, 'Enter');
  tag(value, 'input')[0].value = '5';
  const state = el.typed();
  assert.equal(state.text, '5');
  assert.equal(tag(value, 'input').length, 0);
  el.setState('pending');
  assert.ok(el.classList.contains('pending'));
});

test('read only: it shows the value, takes no focus and no move', () => {
  const { el, got, track } = bar({ value: 5, readOnly: true });
  assert.ok(el.classList.contains('readonly'));
  assert.equal(tabOf(track), -1);
  assert.equal(track.getAttribute('aria-readonly'), 'true');
  key(track, 'ArrowDown');
  fire(track, 'wheel', { deltaY: 100 });
  fire(track, 'pointerdown', { clientY: 110, pointerId: 1, target: track });
  cls(el, 'f-value')[0].click();
  assert.deepEqual(got, []);
  assert.equal(tag(el, 'input').length, 0);
});

// ------------------------------------------------------------ in an editor page
async function page() {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const obj = {
    key: 'organ', label: 'Organ', size: 24, init: () => { const d = new Uint8Array(24); d[0] = 8; d[2] = 8; return d; },
    sendParam: (p, v) => [0xb0, 70 + p.offset, v & 0x7f],
    params: [
      ...FEET.map((f, i) => ({ key: `u${i}`, label: `Upper ${f}`, group: 'Drawbars', offset: i, min: 0, max: 8, control: 'drawbar', help: `Harmonic bar ${f}` })),
      { key: 'p0', label: "16'", group: 'Pedal', offset: 9, min: 0, max: 8, control: 'drawbar' },
      { key: 'p1', label: "8'", group: 'Pedal', offset: 10, min: 0, max: 8, control: 'drawbar', bar: 'brown' },
      { key: 'lvl', label: 'Level', group: 'Amp', offset: 11, min: 0, max: 127, control: 'fader' },
      { key: 'perc', label: 'Percussion', group: 'Amp', offset: 12, options: [[0, 'Off'], [1, 'On']] },
    ],
    layout: [{ group: 'Drawbars', wide: true, rows: [{ label: 'Upper', keys: FEET.map((f, i) => `u${i}`) }] }, { group: 'Pedal' }, { group: 'Amp' }],
  };
  const g = new Emitter();
  const sent = [];
  Object.assign(g, {
    def: { objects: [obj] }, entry: { id: 'test-organ', model: 'Test', sysex: '7D' }, ctx: { deviceId: 0, channel: 0 }, deviceId: 0,
    objectData: { organ: obj.init() }, slotNames: {}, loadedKeys: new Set(['organ']), loading: new Set(), setBusy() {}, connected: true,
    pages: [{ key: 'organ', label: 'Organ' }], nav() {}, transport: { input: null, output: null, on: () => () => {} },
    host: { error: (err) => { throw err; } }, error: (err) => { throw err; },
    client: { on() {}, off() {}, sendNow: (b) => sent.push([...b]), send: async (b) => { sent.push([...b]); return { sent: true }; } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); },
  });
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const card = (name) => cls(root, 'card').find((c) => tag(c, 'h2')[0]?.textContent === name);
  return { g, obj, sent, root, view, card };
}

test('editor page: control "drawbar" is a fader for every rule, drawn as a drawbar with its colour and whole name', async () => {
  const { obj, sent, root, view, card } = await page();
  for (const p of obj.params.slice(0, 11)) assert.equal(controlKind(p), 'fader', `${p.label}: the kind every rule asks for`);
  assert.equal(controlKind({ control: 'fader', min: 0, max: 8 }), 'fader');
  const bars = cls(card('Drawbars'), 'drawbar');
  assert.equal(bars.length, 9);
  assert.ok(bars.every((b) => b.classList.contains('fader')));
  assert.equal(cls(card('Drawbars'), 'fader-rows').length, 1, 'a row of drawbars is a row of a panel, as a row of faders');
  assert.deepEqual(bars.map((b) => cls(b, 'f-label')[0].textContent), FEET, 'the footage under each: the row names the manual');
  assert.deepEqual(bars.map((b) => DRAWBAR_COLOURS.find((c) => b.classList.contains(c))), ['brown', 'brown', 'white', 'white', 'black', 'white', 'black', 'black', 'white']);
  assert.deepEqual(bars.map((b) => cls(b, 'f-track')[0].getAttribute('aria-label')), FEET.map((f) => `Upper ${f}`));
  assert.deepEqual(bars.map((b) => cls(b, 'f-value')[0].textContent).join(''), '808000000', 'the numbers of a row read as the registration');
  assert.equal(bars[0].getAttribute('title'), "Upper 16'\nHarmonic bar 16'", 'the tooltip: the whole name and what it does');
  // a card of its own: the card's name goes before a footage; a definition's colour wins
  const pedal = cls(card('Pedal'), 'drawbar');
  assert.deepEqual(pedal.map((b) => cls(b, 'f-track')[0].getAttribute('aria-label')), ["Pedal 16'", "Pedal 8'"]);
  assert.deepEqual(pedal.map((b) => DRAWBAR_COLOURS.find((c) => b.classList.contains(c))), ['brown', 'brown']);
  // a fader stays a fader
  const amp = cls(card('Amp'), 'fader');
  assert.equal(amp.length, 1);
  assert.ok(!amp[0].classList.contains('drawbar'));
  // one step sends the one message the setting has, with the new value
  key(cls(bars[1], 'f-track')[0], 'ArrowDown');
  await settle(4);
  assert.deepEqual(sent, [[0xb0, 71, 1]]);
  assert.equal(cls(bars[1], 'f-value')[0].textContent, '1');
  view.destroy?.();
  assert.ok(root);
});

test('styles: the sizes are two variables (compact is lower), three handle colours, the glide of a value that arrives', () => {
  assert.match(rule('.fader.drawbar'), /--db-h: 132px; --db-cap: 20px; min-width: 32px;/, 'as wide as a fader; in a narrow card it gets narrower, down to the handle');
  assert.match(rule('.params:has(> .drawbar):not(:has(> :not(.drawbar)))'), /flex-wrap: nowrap; gap: 0 2px; max-width: 100%;/, 'the drawbars of a manual stay in one line, inside the card');
  assert.match(rule('.card.wide .rows:has(.drawbar)'), /minmax\(min\(420px, 100%\), 1fr\)/, 'a row of drawbars is not wider than a narrow card');
  assert.match(rule(':root[data-density="compact"] .fader.drawbar'), /--db-h: 108px; --db-cap: 18px;/);
  for (const c of DRAWBAR_COLOURS) assert.match(rule(`.fader.drawbar.${c}`), /--db-colour: #[0-9a-f]{6};/, c);
  assert.match(rule('.fader.drawbar .f-track'), /height: var\(--db-h\);[^}]*box-shadow: 0 -3px 0 0 var\(--control-line\);/, 'the housing is at the top, and takes no room from the handle\'s way');
  assert.match(rule('.fader.drawbar .db-strip'), /bottom: 0; height: calc\(var\(--db-h\) - var\(--db-cap\)\);/, 'the marks keep their place on the rod: they come out with it');
  assert.match(rule('.fader.drawbar .f-cap'), /height: var\(--db-cap\);[^}]*background: var\(--db-colour\); border-color: color-mix\(in srgb, var\(--text\) 55%, transparent\);/, 'the edge shows a white handle on a light card and a black one on a dark card');
  assert.match(rule('.fader.drawbar.k-move :is(.f-cap, .db-rod)'), /transition: top var\(--t-med\) var\(--ease\), height var\(--t-med\) var\(--ease\);/);
  assert.match(rule('.fader .f-track'), /touch-action: none;/, 'a finger moves the drawbar, not the page');
  assert.match(rule('.fader .f-track:focus-visible .f-cap'), /outline: 2px solid var\(--accent\)/, 'the focus shows on the handle');
});

test('editors of units with real drawbars use it: the VR-700 and the XK-3c; sliders that the manual says pull down: the PC3', async () => {
  const vr = read('js/devices/defs/roland-vr700.js');
  assert.match(vr, /const bar = \(label\) => \(\{ control: 'drawbar', help: `Harmonic bar \$\{label\}: 0 is pushed in, 8 is pulled out\.` \}\);/);
  const P = await import('../js/devices/defs/hammond-xk3c-params.js');
  const bars = P.SOUND_PARAMS.filter((p) => p.control === 'drawbar');
  assert.deepEqual(bars.map((p) => `${p.group} ${p.label}`), [...P.FEET.map((f) => `Upper ${f}`), ...P.FEET.map((f) => `Lower ${f}`), "Pedal 16'", "Pedal 8'"]);
  assert.ok(bars.every((p) => p.min === 0 && p.max === 8 && controlKind(p) === 'fader'));
  assert.deepEqual(bars.slice(18).map((p) => p.bar || drawbarColour(p.label)), ['brown', 'brown'], 'the two pedal drawbars are brown');
  assert.ok(!P.SOUND_PARAMS.some((p) => p.control === 'fader'), 'no drawbar is left as a plain fader');
  // the PC3's nine sliders are its drawbars in a KB3 program and pull down for more (its manual); the PC4 family
  // shares the parameters, and no document says it for them: faders
  const pc3 = (await import('../js/devices/defs/kurzweil-pc3-params.js')).programParams().filter((p) => /^kb3\.bar\d$/.test(p.key));
  assert.deepEqual(pc3.map((p) => [p.control, drawbarColour(p.label)]), FEET.map((f) => ['drawbar', drawbarColour(f)]));
  assert.ok(pc3.every((p) => controlKind(p) === 'fader'));
  assert.match(read('js/devices/defs/kurzweil-vast-params.js'), /control: o\.drawbars \? 'drawbar' : 'fader'/, 'a follower says it only when its manual does');
  assert.doesNotMatch(read('js/devices/defs/kurzweil-pc4-params.js'), /drawbars: true/);
});
