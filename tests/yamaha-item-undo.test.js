// QY700: undo over everything a page changes (js/devices/defs/yamaha-item-undo.js, the same as the QY70's), and where a step brings you.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
function documentEvents() {
  const heard = [];
  document.addEventListener = (n, f, o) => { heard.push([n, f, o === true || !!o?.capture]); };
  document.removeEventListener = (n, f) => { const i = heard.findIndex((x) => x[0] === n && x[1] === f); if (i >= 0) heard.splice(i, 1); };
  return { heard, fire(n, ev = {}) { const e = { target: {}, preventDefault() { this.defaultPrevented = true; }, ...ev }; for (const c of [true, false]) for (const x of [...heard]) if (x[0] === n && x[2] === c) x[1](e); } };
}
const div = () => document.createElement('div');
const word = (root, w) => root.findAll((e) => e.tagName === 'BUTTON').filter((b) => b.textContent.trim() === w);
const named = (root, label) => root.findAll((e) => (e.tagName === 'INPUT' || e.tagName === 'SELECT') && e.getAttribute('aria-label') === label)[0];

async function open() {
  const { default: def } = await import('../js/devices/defs/yamaha-qy700.js'), { work } = await import('../js/devices/defs/yamaha-qy700-ui.js');
  const W = await import('../js/devices/defs/yamaha-qy700-work.js'), F = await import('../js/devices/defs/yamaha-qy700-files.js'), sent = [], g = new Emitter();
  Object.assign(g, { def, entry: { id: 'yamaha-qy700', model: 'QY700' }, connected: false, objectData: {}, slotNames: {}, loadedKeys: new Set(), loading: new Set(), leaveGuards: new Map(), setBusy() {}, error: (e) => { throw e; }, client: { on() {}, send: async (b) => sent.push(b) }, ctx: { deviceId: 0, data: {} } });
  const w = work(g), song = W.emptySong(0), style = W.emptyStyle(0);
  song.tracks[0] = F.writeTrack({ events: [{ tick: 0, note: 60, velocity: 100, gate: 240 }], length: 1920 });
  W.setPhrase(style, 2, W.newPhrase(style, { name: 'ONE' }));
  w.ws.songs.push(song); w.ws.styles.push(style);
  const doc = documentEvents();
  return { g, w, W, song, style, sent, doc,
    press: async (el) => { assert.ok(el, 'the button'); doc.fire('pointerdown'); doc.fire('click'); el.click(); await settle(); },
    set: async (el, v) => { assert.ok(el, 'the control'); doc.fire('pointerdown'); doc.fire('click'); change(el, v); await settle(); } };
}
const image = (x) => JSON.stringify([[...x.setup], (x.tracks ?? [...x.sections, ...x.phrases]).map((t) => [...t].join())]);

test('a song: notes, names, tempo and voices are steps of one undo; the tab with the change is shown; nothing is sent', async () => {
  const { songPage } = await import('../js/devices/defs/yamaha-qy700-ui-song.js');
  const x = await open(), root = div(), v = songPage(root, x.g), start = image(x.song); await settle();
  assert.equal(word(root, 'Undo').length, 1, 'one undo on the page');
  await x.press(word(root, 'Clear part')[0]); const cleared = image(x.song); assert.notEqual(cleared, start);
  await x.press(word(root, 'Names and outputs')[0]);
  await x.set(named(root, 'Name of track 3'), 'BASS'); const names = image(x.song); assert.notEqual(names, cleared);
  await x.press(word(root, 'Tempo and meter')[0]);
  await x.press(word(root, 'Chords')[0]);
  await x.press(word(root, 'Undo')[0]); assert.equal(image(x.song), cleared); assert.equal(x.w.tabs.song, 'outputs', 'the tab of the change'); assert.notEqual(named(root, 'Name of track 3').value, 'BASS');
  await x.press(word(root, 'Undo')[0]); assert.equal(image(x.song), start); assert.equal(x.w.tabs.song, 'tracks'); assert.ok(x.w.unsaved.has(x.song));
  x.doc.fire('keydown', { key: 'y', ctrlKey: true }); x.doc.fire('keydown', { key: 'y', ctrlKey: true }); await settle();
  assert.equal(image(x.song), names); assert.equal(x.w.tabs.song, 'outputs');
  v.destroy(); assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
});

test('a style: the Pattern and the Phrases page share the steps, and each says when the change is on the other', async () => {
  const { patternPage, phrasesPage } = await import('../js/devices/defs/yamaha-qy700-ui-style.js');
  const x = await open(), start = image(x.style); x.w.phrase = 2;
  const r1 = div(), v1 = phrasesPage(r1, x.g); await settle();
  await x.set(named(r1, 'Phrase name'), 'TWO'); const two = image(x.style); assert.notEqual(two, start);
  x.w.phrase = 7; x.g.emit('qy700Work-files');
  await x.press(word(r1, 'Undo')[0]); assert.equal(image(x.style), start); assert.equal(x.w.phrase, 2, 'the phrase of the change is shown');
  await x.press(word(r1, 'Redo')[0]); v1.destroy();
  const r2 = div(), v2 = patternPage(r2, x.g), toasts = div(); document.getElementById = (id) => (id === 'toasts' ? toasts : null); await settle();
  await x.press(word(r2, 'Undo')[0]); assert.equal(image(x.style), start); assert.match(toasts.textContent, /The change is on the Phrases page/);
  v2.destroy();
});

test('Setup: the Utility settings go back too', async () => {
  const { setupPage } = await import('../js/devices/defs/yamaha-qy700-ui.js'), x = await open(), root = div(), v = setupPage(root, x.g); await settle();
  const b = x.w.ws.settings, start = [...b].join(), el = root.findAll((e) => e.tagName === 'SELECT')[0];
  x.doc.fire('pointerdown'); x.doc.fire('click'); el.selectedIndex = el.selectedIndex === 1 ? 0 : 1; el.dispatchEvent(new Event('change')); await settle(); const now = [...b].join(); assert.notEqual(now, start);
  await x.press(word(root, 'Undo')[0]); assert.equal([...x.w.ws.settings].join(), start); assert.equal(x.w.ws.settings, b);
  v.destroy();
});
