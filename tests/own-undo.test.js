// Undo and redo on the pages with a pattern, song or memory model of their own (generic/groove/undo.js watchUndo and
// stateUndo, defs/seq-memory-undo.js): Elektron, Korg ES, Yamaha QY70, Drumtraks and TOM.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { installFakeDom, settle, change } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
/** The listeners on the document, and a press or key sent to them. */
function documentEvents() {
  const heard = [];
  document.addEventListener = (n, f, o) => { heard.push([n, f, o === true || !!o?.capture]); };
  document.removeEventListener = (n, f) => { const i = heard.findIndex((x) => x[0] === n && x[1] === f); if (i >= 0) heard.splice(i, 1); };
  return { heard, fire(n, ev = {}) { const e = { target: {}, preventDefault() { this.defaultPrevented = true; }, ...ev }; for (const c of [true, false]) for (const x of [...heard]) if (x[0] === n && x[2] === c) x[1](e); return e; } };
}
const div = () => document.createElement('div');
// (the list of changes to send has an Undo for each entry: that one goes back to the copy read)
const word = (root, w) => root.findAll((e) => e.tagName === 'BUTTON').filter((b) => b.textContent.trim() === w && !/^Undo this change/.test(b.getAttribute('title') ?? b.title ?? ''));
const press = (doc, el) => { doc.fire('pointerdown'); doc.fire('click'); el.click(); };
/** A change of a field as a press of its own (a long list is filled at the focus). */
const set = (doc, el, v) => { doc.fire('pointerdown'); doc.fire('click'); el.dispatchEvent(new Event('focus')); change(el, v); };
const selects = (root) => root.findAll((e) => e.tagName === 'SELECT');
const field = (root, label) => root.findAll((e) => e.tagName === 'LABEL' && e.textContent.startsWith(label))[0].findAll((e) => e.tagName === 'SELECT' || e.tagName === 'INPUT')[0];
const one = (list, what = 'one of them') => { assert.equal(list.length, 1, `${what}: ${list.length}`); return list[0]; };

function elektron(def) {
  const sim = def.simulate(), sent = [];
  const g = {
    connected: false, loadedKeys: new Set(), slotNames: {}, entry: { model: 'x' }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => { throw e; }, setSlotName() {}, objectData: {},
    client: {
      send: async (b) => { sent.push(b); sim.handle(Uint8Array.from(b)); },
      request: async (b, { match }) => { const r = (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x)).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; },
    },
  };
  return { g, sent };
}

for (const [id, file, steps] of [['Machinedrum', 'elektron-machinedrum', 'elektron-md-steps'], ['Monomachine', 'elektron-monomachine', 'elektron-mnm-steps']]) {
  test(`${id}: Steps and Pattern have the same steps; the song too; "not sent" follows; nothing is sent`, async () => {
    const { default: def } = await import(`../js/devices/defs/${file}.js`), { stepsPage, songPage } = await import(`../js/devices/defs/${steps}.js`);
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const doc = documentEvents(), { g, sent } = elektron(def), root = div(), v = stepsPage(root, g, def), ps = g.grooveState.pattern, first = ps.pattern, len = first.length;
    assert.ok(word(root, 'Undo')[0].disabled);
    set(doc, field(root, 'Length'), '8'); const eight = ps.pattern; assert.notEqual(eight.length, len);
    set(doc, field(root, 'Length'), '4');
    assert.equal(ps.dirty, true); assert.match(root.textContent, /not sent/);
    press(doc, one(word(root, 'Undo'), 'one Undo on the page')); assert.equal(ps.pattern, eight);
    v.destroy();
    // the Pattern page goes on with them
    const r2 = div(), v2 = view(r2, g, def); await settle();
    press(doc, one(word(r2, 'Undo'))); assert.equal(ps.pattern.length, len); assert.equal(ps.dirty, false);
    press(doc, word(r2, 'Redo')[0]); assert.equal(ps.pattern.length, eight.length); v2.destroy();
    const r3 = div(), v3 = stepsPage(r3, g, def);
    doc.fire('keydown', { key: 'z', ctrlKey: true }); assert.equal(ps.pattern.length, len); assert.doesNotMatch(r3.textContent, /not sent/);
    v3.destroy(); assert.deepEqual(doc.heard, [], 'the pages took their keys away');
    // the song
    const r4 = div(); (g.grooveState.song = { index: 0, song: { name: 'A', loop: 0, steps: [] }, dirty: false });
    const v4 = songPage(r4, g, def), ss = g.grooveState.song, name = r4.findAll((e) => e.tagName === 'INPUT')[0];
    set(doc, name, 'NEW'); assert.equal(ss.song.name, 'NEW'); assert.equal(ss.dirty, true);
    press(doc, word(r4, 'Undo')[0]); assert.equal(ss.song.name, 'A'); assert.equal(ss.dirty, false); v4.destroy();
    assert.deepEqual(sent, []);
  });
  test(`${id}: after Send, an undo is "not sent" again; Get over edits is a step`, async () => {
    const { default: def } = await import(`../js/devices/defs/${file}.js`), { stepsPage } = await import(`../js/devices/defs/${steps}.js`);
    const doc = documentEvents(), { g } = elektron(def), root = div(), v = stepsPage(root, g, def), ps = g.grooveState.pattern, len = ps.pattern.length;
    g.connected = true;
    set(doc, field(root, 'Length'), '8'); const eight = ps.pattern.length;
    word(root, 'Send')[0].click(); await settle(12); assert.equal(ps.dirty, false);
    press(doc, word(root, 'Undo')[0]); assert.equal(ps.pattern.length, len); assert.equal(ps.dirty, true, 'the unit has the other one');
    press(doc, word(root, 'Redo')[0]); assert.equal(ps.dirty, false);
    word(root, 'Get')[0].click(); await settle(12); assert.equal(ps.pattern.length, eight); assert.equal(ps.dirty, false);
    press(doc, word(root, 'Undo')[0]); assert.ok(ps.pattern); assert.equal(ps.dirty, true, 'the edits before the read'); v.destroy();
  });
}

for (const [id, file] of [['drumtraks', 'seq-drumtraks'], ['tom', 'seq-tom']]) {
  test(`${id}: one undo for the whole memory; a change on the other page is told, one of another pattern comes into view`, async () => {
    const M = await import(`../js/devices/defs/${file}.js`), { patternsPage } = await import(`../js/devices/defs/${file}-patterns.js`), { songsPage } = await import(`../js/devices/defs/${file}-songs.js`);
    const doc = documentEvents(), heard = [];
    const g = {
      def: M.default, objectData: {}, loadedKeys: new Set(), connected: false, channel: 14, sent: [], error: (e) => { throw e; }, slotNames: {},
      setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); heard.slice().forEach((f) => f(key)); },
      on(ev, f) { if (ev !== 'object') return () => {}; heard.push(f); return () => heard.splice(heard.indexOf(f), 1); },
      client: { send: async (b) => g.sent.push([...b]), sendNow: (b) => g.sent.push([...b]) },
    };
    g.objectData.memory = M.demoMemory();
    const mem = () => [...g.objectData.memory].join(), start = mem(), root = div(), v = patternsPage(root, g);
    const beats = () => field(root, 'Beats per measure');
    set(doc, selects(root)[0], '5'); set(doc, beats(), '7'); const a = mem(); assert.notEqual(a, start);
    set(doc, selects(root)[0], '6'); set(doc, beats(), '5'); const b = mem(); assert.notEqual(b, a);
    press(doc, one(word(root, 'Undo'), 'one Undo')); assert.equal(mem(), a);
    press(doc, word(root, 'Undo')[0]); assert.equal(mem(), start); assert.equal(String(selects(root)[0].value), '5', 'the pattern that changed is shown');
    press(doc, word(root, 'Redo')[0]); press(doc, word(root, 'Redo')[0]); assert.equal(mem(), b); assert.equal(String(selects(root)[0].value), '6');
    assert.ok(word(root, 'Redo')[0].disabled);
    v?.destroy?.();
    const r2 = div(), v2 = songsPage(r2, g);
    press(doc, word(r2, 'Undo')[0]); assert.equal(mem(), a, 'the steps go on from page to page');
    press(doc, word(r2, 'Add step')[0]); const s = mem(); assert.notEqual(s, a);
    press(doc, word(r2, 'Undo')[0]); assert.equal(mem(), a); assert.ok(!word(r2, 'Redo')[0].disabled);
    v2?.destroy?.(); assert.deepEqual(g.sent, []); assert.deepEqual(doc.heard, []);
  });
}

test('memories: which patterns and songs differ', async () => {
  const { changedIn } = await import('../js/devices/defs/seq-memory-undo.js'), of = (...b) => b.map((x) => ({ bytes: Uint8Array.of(x) }));
  assert.deepEqual(changedIn({ patterns: of(1, 2), songs: of(3) }, { patterns: of(1, 4), songs: of(3) }), { patterns: [1], songs: [] });
});

for (const which of ['es1', 'esx1']) {
  test(`${which}: the events of a song: taken back at their position; each song has its steps`, async () => {
    const doc = documentEvents(), x = which === 'es1' ? (await import('./helpers/korg-es1-bench.js')).bench() : await import('./helpers/korg-esx-bench.js').then((m) => m.bench(m.DEFS.esx1));
    const def = x.g.def, own = def.es1 ?? def.esx, { eventsPage } = await import(`../js/devices/defs/korg-${which === 'es1' ? 'es1' : 'esx'}-pages.js`);
    const D = own.D ?? await import('../js/devices/defs/korg-es1-data.js'), song = () => D.eventsOf(own.songAt(own.stateOf(x.g), 0));
    await def._test.readAll(x.api);
    const root = div(), v = eventsPage(root, x.g, def), n = song(), sent = x.sent.length;
    set(doc, selects(root)[1], '1');
    press(doc, word(root, 'Add event')[0]); press(doc, word(root, 'Add event')[0]); assert.equal(song(), n + 2);
    set(doc, selects(root)[1], '0');
    press(doc, one(word(root, 'Undo'))); assert.equal(song(), n + 1); assert.equal(String(selects(root)[1].value), '1', 'its position is shown');
    press(doc, word(root, 'Undo')[0]); assert.equal(song(), n); press(doc, word(root, 'Redo')[0]); assert.equal(song(), n + 1);
    set(doc, selects(root)[0], '1'); assert.ok(word(root, 'Undo')[0].disabled && word(root, 'Redo')[0].disabled);
    set(doc, selects(root)[0], '0'); press(doc, word(root, 'Undo')[0]); assert.equal(song(), n);
    assert.equal(x.sent.length, sent, 'nothing is sent'); v.destroy(); assert.deepEqual(doc.heard, []);
  });
}

test('QY70: one undo for all tabs of a song and of a style; notes, names and tempos; "not stored" stays', async () => {
  const { work } = await import('../js/devices/defs/yamaha-qy70-ui.js'), { songPage } = await import('../js/devices/defs/yamaha-qy70-ui-song.js'), { phrasesPage } = await import('../js/devices/defs/yamaha-qy70-ui-style.js');
  const { demoSong, demoStyle } = await import('../js/devices/defs/yamaha-qy70-demo.js'), { Emitter } = await import('../js/core/emitter.js'), { default: def } = await import('../js/devices/defs/yamaha-qy70.js');
  const doc = documentEvents(), sent = [], g = new Emitter();
  Object.assign(g, { def, entry: { id: 'yamaha-qy70', model: 'QY70' }, connected: false, objectData: {}, slotNames: {}, loadedKeys: new Set(), loading: new Set(), leaveGuards: new Map(), setBusy() {}, setSlotName() {}, error: (e) => { throw e; }, client: { on() {}, send: async (b) => sent.push(b) }, ctx: { channel: 0, data: {}, names: {} } });
  const w = work(g), song = demoSong(0), style = demoStyle(0);
  w.songs.push(song); w.styles.push(style);
  const image = (x) => createHash('sha1').update(JSON.stringify([[...x.setup], (x.tracks ?? x.phrases).map((t) => (t ? [...t] : null))])).digest('hex');
  song.tracks[0] = Uint8Array.from(song.tracks[1]); // (the note editor opens on part 1)
  const start = image(song), root = div(), v = songPage(root, g); await settle();
  assert.equal(one(word(root, 'Undo'), 'the page has it, the note editor has none of its own').disabled, true);
  // the notes of a track
  press(doc, word(root, 'Clear part')[0]); await settle(); const cleared = image(song); assert.notEqual(cleared, start); assert.ok(w.unsaved.has(song));
  press(doc, word(root, 'Undo')[0]); await settle(); assert.equal(image(song), start);
  press(doc, word(root, 'Redo')[0]); await settle(); assert.equal(image(song), cleared);
  // the name, on another tab
  press(doc, word(root, 'Mutes')[0]); await settle();
  const name = root.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('aria-label') === 'Song name')[0];
  set(doc, name, 'OTHER'); await settle(); const named = image(song); assert.notEqual(named, cleared);
  doc.fire('keydown', { key: 'z', ctrlKey: true }); await settle(); assert.equal(image(song), cleared);
  doc.fire('keydown', { key: 'z', ctrlKey: true }); await settle(); assert.equal(image(song), start); assert.equal(w.tabs.song, 'tracks', 'the tab with the change is shown');
  assert.ok(w.pane, 'the notes are drawn'); v.destroy();
  const s0 = image(style), r2 = div(), v2 = phrasesPage(r2, g); await settle();
  press(doc, word(r2, 'Clear part')[0]); await settle(); assert.notEqual(image(style), s0);
  press(doc, one(word(r2, 'Undo'))); await settle(); assert.equal(image(style), s0); v2.destroy();
  assert.deepEqual(sent, []); assert.deepEqual(doc.heard, []);
});
