// RM1x, RS7000, Motif ES and SU700: Undo and Redo over the pages of an open file (js/devices/defs/yamaha-item-undo.js), with their samples.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
const div = () => document.createElement('div');
const word = (root, w) => root.findAll((e) => e.tagName === 'BUTTON').filter((b) => b.textContent.trim() === w);
const named = (root, label) => root.findAll((e) => (e.tagName === 'INPUT' || e.tagName === 'SELECT') && e.getAttribute('aria-label') === label)[0];
function documentEvents() {
  const heard = [];
  document.addEventListener = (n, f, o) => { heard.push([n, f, o === true || !!o?.capture]); };
  document.removeEventListener = (n, f) => { const i = heard.findIndex((x) => x[0] === n && x[1] === f); if (i >= 0) heard.splice(i, 1); };
  return { heard, fire(n, ev = {}) { const e = { target: {}, preventDefault() { this.defaultPrevented = true; }, ...ev }; for (const c of [true, false]) for (const x of [...heard]) if (x[0] === n && x[2] === c) x[1](e); } };
}
/** Everything an item holds, as text. */
const image = (x) => JSON.stringify(x, (_k, v) => (ArrayBuffer.isView(v) ? [...v].join() : v));

/** The modules of a unit's file pages: of its own, or made for one of the Motif ES line (ui 'card'). */
async function modules(id, ui) {
  if (ui !== 'card') return { UI: await import(`../js/devices/defs/${ui}-ui.js`), W: await import(`../js/devices/defs/${ui}-work.js`), F: await import(`../js/devices/defs/${ui}-files.js`) };
  const { card } = await import(`../js/devices/defs/${id}-card.js`), pages = (await import('../js/devices/defs/yamaha-motif-card-ui.js')).cardPages(card);
  return { ...card, UI: pages.ui, pages };
}
async function bench(id, model, ui) {
  const { default: def } = await import(`../js/devices/defs/${id}.js`), { UI, W, F, pages } = await modules(id, ui);
  Element.prototype.replaceChildren ??= function (...n) { for (const c of [...this.childNodes]) this.removeChild(c); this.append(...n); };
  const sent = [], g = new Emitter(), toasts = div();
  Object.assign(g, { def, entry: { id, model }, connected: false, objectData: {}, slotNames: {}, loadedKeys: new Set(), loading: new Set(), leaveGuards: new Map(), setBusy() {}, error: (e) => { throw e; }, client: { on() {}, send: async (b) => sent.push(b) }, ctx: { deviceId: 0, data: {} } });
  document.getElementById = (k) => (k === 'toasts' ? toasts : null);
  const doc = documentEvents(), w = UI.work(g);
  const pressed = async (fn) => { doc.fire('pointerdown'); doc.fire('click'); fn(); await settle(); };
  return { g, w, W, F, UI, pages, sent, doc, toasts,
    press: (el) => { assert.ok(el, 'the button'); return pressed(() => el.click()); },
    set: (el, v) => { assert.ok(el, 'the control'); return pressed(() => change(el, v)); },
    /** The entry at this place of a list. */
    choose: (el, value) => { assert.ok(el, 'the list'); return pressed(() => { el.selectedIndex = value; el.dispatchEvent(new Event('change')); }); },
    async key(k) { doc.fire('keydown', { key: k, ctrlKey: true }); await settle(); } };
}
const note = [{ tick: 0, note: 60, velocity: 100, gate: 240 }];

for (const [id, ui, model] of [['yamaha-rm1x', 'yamaha-rm1x', 'RM1x'], ['yamaha-rs7000', 'yamaha-rs7000', 'RS7000'], ['yamaha-motif-es', 'card', 'MOTIF ES'], ['yamaha-mo6', 'card', 'MO6']]) {
  test(`${model}: song, pattern and phrases have one undo each, over all their tabs and pages`, async () => {
    const x = await bench(id, model, ui), { songPage, patternPage, phrasesPage } = x.pages ? { songPage: x.pages.song, patternPage: x.pages.pattern, phrasesPage: x.pages.phrases } : { ...await import(`../js/devices/defs/${ui}-ui-song.js`), ...await import(`../js/devices/defs/${ui}-ui-style.js`) };
    const song = x.W.empty('songs', 0), style = x.W.empty('styles', 0);
    song.tracks[0] = x.F.writeTrack({ events: note, length: 1920 });
    x.W.setPhrase(style, 2, x.W.newPhrase(style, { name: 'ONE' }));
    x.w.ws.songs.push(song); x.w.ws.styles.push(style);
    // the song
    const r = div(), v = songPage(r, x.g), start = image(song); await settle();
    assert.equal(word(r, 'Undo').length, 1); assert.equal(word(r, 'Undo')[0].disabled, true);
    await x.press(word(r, 'Clear part')[0]); const cleared = image(song); assert.notEqual(cleared, start);
    await x.set(named(r, 'Song name'), 'NIGHT'); const name = image(song); assert.notEqual(name, cleared);
    await x.press(word(r, 'Tempo and meter')[0]); await x.set(named(r, 'Tempo'), '99'); const slow = image(song); assert.notEqual(slow, name);
    await x.press(word(r, 'Tracks')[0]);
    await x.press(word(r, 'Undo')[0]); assert.equal(image(song), name); assert.equal(x.w.tabs.song, 'tempo', 'the tab of the change');
    await x.key('z'); await x.key('z'); assert.equal(image(song), start); assert.equal(x.w.tabs.song, 'tracks');
    await x.key('y'); await x.key('y'); await x.key('y'); assert.equal(image(song), slow);
    assert.ok(x.w.unsaved.has(song)); v.destroy(); assert.deepEqual(x.doc.heard, []);
    // the phrases, and their pattern
    x.w.phrase = 2; const s0 = image(style), r1 = div(), v1 = phrasesPage(r1, x.g); await settle();
    await x.set(named(r1, 'Phrase name'), 'TWO'); const two = image(style); assert.notEqual(two, s0);
    await x.key('z'); assert.equal(image(style), s0); await x.key('y'); assert.equal(image(style), two); v1.destroy();
    const r2 = div(), v2 = patternPage(r2, x.g); await settle();
    await x.set(named(r2, 'Measures'), '7'); assert.notEqual(image(style), two); await x.key('z'); assert.equal(image(style), two);
    await x.key('z'); assert.equal(image(style), s0); assert.match(x.toasts.textContent, /The change is on the Phrases page/);
    v2.destroy(); assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
  });
}

test('RM1x and RS7000: the pattern chain and the Utility settings go back too', async () => {
  for (const [id, model] of [['yamaha-rm1x', 'RM1x'], ['yamaha-rs7000', 'RS7000']]) {
    const x = await bench(id, model, id), { chainPage } = await import(`../js/devices/defs/${id}-ui-song.js`), chain = x.W.empty('chains', 0);
    x.w.ws.chains.push(chain);
    const r = div(), v = chainPage(r, x.g), start = image(chain); await settle();
    await x.press(word(r, 'Add')[0]); const one = image(chain); assert.notEqual(one, start);
    await x.set(named(r, 'Chain name'), 'SET'); assert.equal(chain.name, 'SET');
    await x.key('z'); assert.equal(image(chain), one); await x.key('z'); assert.equal(image(chain), start); v.destroy();
    const r2 = div(), v2 = x.UI.setupPage(r2, x.g); await settle();
    const b = x.w.ws.settings, was = image(b), el = r2.findAll((e) => e.tagName === 'SELECT')[0];
    x.doc.fire('pointerdown'); x.doc.fire('click'); el.selectedIndex = el.selectedIndex === 1 ? 0 : 1; el.dispatchEvent(new Event('change')); await settle();
    assert.notEqual(image(b), was); await x.press(word(r2, 'Undo')[0]); assert.equal(image(x.w.ws.settings), was);
    v2.destroy(); assert.deepEqual(x.doc.heard, []);
  }
});

test('S90 ES: every edit of the Sequence Play chain is a step', async () => {
  const x = await bench('yamaha-s90es', 'S90 ES', 'card'), r = div(), v = x.pages.play(r, x.g), chain = () => image(x.w.ws.playChain); await settle();
  await x.press(word(r, 'New chain')[0]); const one = chain();
  await x.choose(named(r, 'Step 2'), 0); const two = chain(); assert.notEqual(two, one);
  await x.set(named(r, 'File of step 2'), 'OURS.MID'); assert.notEqual(chain(), two);
  await x.press(word(r, 'Outputs')[1]); await x.choose(named(r, 'Channel 3 port'), 2); const port = chain();
  await x.press(word(r, 'Same for all steps')[0]); assert.notEqual(chain(), port);
  await x.key('z'); assert.equal(chain(), port); await x.key('z'); await x.key('z'); assert.equal(chain(), two); await x.key('z'); assert.equal(chain(), one);
  v.destroy(); assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
});

test('Motif ES: scenes, mixing voices and the chain of a pattern are steps; so are the arpeggios', async () => {
  const x = await bench('yamaha-motif-es', 'MOTIF ES', 'card'), { pattern: patternPage, arpeggios: arpsPage } = x.pages;
  const style = x.W.empty('styles', 0); x.w.ws.styles.push(style);
  const r = div(), v = patternPage(r, x.g), start = image(style); await settle();
  await x.press(word(r, 'Scenes')[0]); await x.press(word(r, 'Store')[0]); assert.ok(style.scenes[0]); const stored = image(style);
  await x.set(named(r, 'Scene 1 tempo'), '77'); assert.notEqual(image(style), stored);
  await x.press(word(r, 'Chain')[0]); await x.press(word(r, 'Add')[0]); assert.ok(style.chain);
  await x.key('z'); assert.equal(style.chain, null); await x.key('z'); assert.equal(image(style), stored); assert.equal(x.w.tabs.style, 'scenes');
  await x.key('z'); assert.equal(image(style), start); v.destroy();
  const r2 = div(), v2 = arpsPage(r2, x.g); await settle();
  await x.press(word(r2, 'New arpeggio')[0]); await x.set(named(r2, 'Arpeggio name'), 'Up'); assert.equal(x.w.ws.arpeggios[0].name, 'Up');
  await x.key('z'); assert.notEqual(x.w.ws.arpeggios[0].name, 'Up'); await x.key('z'); assert.equal(x.w.ws.arpeggios.length, 0);
  await x.key('y'); await x.key('y'); assert.equal(x.w.ws.arpeggios[0].name, 'Up'); v2.destroy(); assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
});

for (const [id, ui, model, label, tab, voice] of [['yamaha-rs7000', 'yamaha-rs7000', 'RS7000', 'sample', 'Sample voices', 'Sample voice 1'], ['yamaha-motif-es', 'card', 'MOTIF ES', 'waveform', 'Sample voices', 'Sample voice 1']]) {
  test(`${model}: names, settings, deletes and voices of samples have one undo; the sound itself is not copied`, async () => {
    const x = await bench(id, model, ui), samplesPage = x.pages?.samples ?? (await import(`../js/devices/defs/${ui}-ui-samples.js`)).samplesPage, SMP = await import(`../js/devices/defs/${ui === 'card' ? 'yamaha-motif' : ui}-samples.js`);
    const wav = (n) => { const b = new Uint8Array(44 + n * 2), d = new DataView(b.buffer), t = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); t(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); t(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 44100, true); d.setUint32(28, 88200, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); t(36, 'data'); d.setUint32(40, n * 2, true); for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, (i % 100) * 90, true); return b; };
    const { ws } = x.w, song = x.W.empty('songs', 0), sound = SMP.elementsOf([(await SMP.fromAudio(wav(4000), null)).sound]);
    ws.songs.push(song); x.W.putSample(ws, x.W.newSample(0, 'KICK', sound)); x.W.putSample(ws, x.W.newSample(1, 'SNARE', SMP.elementsOf([SMP.soundsOf(sound)[0]])));
    const table = () => (x.W.tableOf ? x.W.tableOf(ws, song) : song.table); x.W.setSampleAt(table(), 5, 0);
    const all = () => image([ws.samples, [...table()], ws.common ?? null]), kick = ws.samples[0], data = kick.elements[0].data;
    const r = div(), v = samplesPage(r, x.g), start = all(); await settle();
    await x.set(named(r, `Name of ${label} 1`), 'BOOM'); assert.equal(kick.name, 'BOOM'); const boom = all();
    if (ui === 'yamaha-rs7000') { await x.choose(named(r, 'How sample 2 plays'), 2); } else { await x.press(word(r, 'Samples').at(-1)); await x.choose(named(r, 'Sample 1 lowest key'), 40); }
    const mode = all(); assert.notEqual(mode, boom);
    await x.press(word(r, tab)[0]); x.w.at.voicesOf = 's0'; x.UI.refresh(x.g); await x.choose(named(r, voice), 2); assert.equal(x.W.sampleAt(table(), 0), 1);
    await x.key('z'); assert.equal(all(), mode); assert.equal(x.w.tabs.samples, 'voices'); assert.ok(x.w.unsaved.has(song));
    await x.key('z'); assert.equal(all(), boom); await x.key('z'); assert.equal(all(), start); assert.equal(x.w.tabs.samples, 'list');
    assert.equal(ws.samples[0], kick, 'the same sample: a second file still finds it'); assert.equal(kick.elements[0].data, data, 'its sound is not copied');
    x.W.removeSample(ws, 0); x.doc.fire('pointerdown'); x.UI.mark(x.g, 'samples'); x.UI.refresh(x.g); assert.equal(ws.samples.length, 1); assert.equal(x.W.sampleAt(table(), 5), x.W.NO_SAMPLE);
    await x.press(word(r, 'Undo')[0]); assert.equal(all(), start, 'the sample and the voice that played it are back');
    // other songs are open: no way back past that
    ws.songs.push(x.W.empty('songs', 1)); x.UI.refresh(x.g); assert.equal(word(r, 'Undo')[0].disabled, true); assert.equal(word(r, 'Redo')[0].disabled, true);
    v.destroy(); assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
  });
}

test('SU700: the Song, Mixer, Effects and Samples pages of a song have one undo', async () => {
  const x = await bench('yamaha-su700', 'SU700', 'yamaha-su700'), { W, w } = x, { songPage } = await import('../js/devices/defs/yamaha-su700-ui-song.js'), { mixerPage, effectsPage } = await import('../js/devices/defs/yamaha-su700-ui-mixer.js');
  const item = W.newSong(0), other = W.newSong(1), sample = (name) => ({ name, bits: 16, rate: 44100, channels: [Int16Array.from({ length: 44100 }, (_, i) => i % 300)], start: 0, end: 44099 });
  W.putSong(w.ws, item); W.putSong(w.ws, other);
  const t = Array.from({ length: x.F.TRACKS }, (_, i) => i).find((i) => x.F.kindOf(i) === 'phrase'); W.putSample(w.ws, item, t, sample('KICK'));
  const channels = item.samples[t].channels, track = x.F.trackName(t), start = image(item);
  const r = div(); let v = songPage(r, x.g); await settle();
  await x.press(word(r, 'Notes')[0]); await x.press(word(r, 'Tempo and markers')[0]); await x.set(named(r, 'Tempo'), '99'); const slow = image(item); assert.notEqual(slow, start); v.destroy();
  const r2 = div(); v = mixerPage(r2, x.g); await settle();
  await x.set(named(r2, `${track} Level`), '11'); const mix = image(item); assert.notEqual(mix, slow);
  await x.press(word(r2, 'Undo')[0]); assert.equal(image(item), slow); await x.key('y'); assert.equal(image(item), mix); v.destroy();
  const r3 = div(); v = x.UI.samplesPage(r3, x.g); await settle();
  await x.set(named(r3, `Name of the sample on ${track}`), 'BOOM'); assert.equal(item.samples[t].name.trimEnd(), 'BOOM');
  await x.set(named(r3, `Start on ${track}`), '1000'); assert.equal(item.samples[t].start, 1000);
  await x.key('z'); assert.equal(item.samples[t].start, 0); await x.key('z'); assert.equal(image(item), mix); assert.equal(item.samples[t].channels, channels, 'the sound is not copied');
  W.clearTrack(item, t); x.doc.fire('pointerdown'); x.UI.mark(x.g, item); x.UI.refresh(x.g); assert.equal(item.samples[t], null); await x.key('z'); assert.equal(image(item), mix); v.destroy();
  const r4 = div(); v = effectsPage(r4, x.g); await settle();
  await x.key('z'); assert.equal(image(item), slow); assert.match(x.toasts.textContent, /The change is on the Mixer page/);
  await x.key('z'); assert.equal(image(item), start); v.destroy();
  assert.deepEqual(x.doc.heard, []); assert.deepEqual(x.sent, []);
});

test('SU700: a name that another song took in between comes back as a free one', async () => {
  const x = await bench('yamaha-su700', 'SU700', 'yamaha-su700'), { W, w } = x, { songPage } = await import('../js/devices/defs/yamaha-su700-ui-song.js');
  const item = W.newSong(0), other = W.newSong(1); W.putSong(w.ws, item); W.putSong(w.ws, other); const first = item.name;
  const r = div(), v = songPage(r, x.g); await settle();
  await x.set(named(r, 'Song name'), 'NIGHT'); assert.equal(item.name, 'NIGHT'); other.name = first;
  await x.key('z'); assert.notEqual(item.name, first); assert.notEqual(item.name, 'NIGHT'); assert.equal(word(r, 'Redo')[0].disabled, false);
  await x.key('y'); assert.equal(item.name, 'NIGHT'); v.destroy();
});
