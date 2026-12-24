// Yamaha QY70: the editor (js/devices/defs/yamaha-qy70*.js) against its simulator. The simulator and the formats are held to the
// unit's own operating system in tests/yamaha-qy70-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer, byText, change } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/yamaha-qy70.js';
import * as F from '../js/devices/defs/yamaha-qy700-files.js';
import * as Q from '../js/devices/defs/yamaha-qy70-format.js';
import * as S from '../js/devices/defs/yamaha-qy70-seq.js';
import * as W from '../js/devices/defs/yamaha-qy70-work.js';
import * as X from '../js/devices/defs/yamaha-qy70-xg.js';
import { songSoundsFor } from '../js/devices/defs/yamaha-qy70-ui-song.js';
import { previewOf } from '../js/devices/defs/yamaha-qy700-ui-tracks.js';
import { demoSong, demoStyle } from '../js/devices/defs/yamaha-qy70-demo.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { Emitter } from '../js/core/emitter.js';

const ctx = () => ({ deviceId: 0, data: {}, loaded: new Set() });
const obj = (key) => def.objects.find((o) => o.key === key);
const bytes = (x) => Array.from(x);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
/** An open device on a simulator, with the client's request / send / drain. */
function unit() {
  const sim = def.simulate(), sent = [], g = new Emitter();
  const send = async (m) => { sent.push(bytes(m)); return sim.handle(Uint8Array.from(m)) ?? []; };
  const client = {
    on() {}, send, drain: async () => {},
    async request(m, o) {
      const got = [];
      for (const r of await send(m)) { const raw = Uint8Array.from(r); if (o.match?.(null, raw)) return { raw }; if (o.collect?.(null, raw)) { got.push(raw); if (o.complete?.(got)) return { messages: got }; } }
      throw new Error('no answer');
    },
  };
  Object.assign(g, { def, entry: { id: 'yamaha-qy70', model: 'QY70' }, client, connected: true, ctx: ctx(), objectData: {}, slotNames: {}, loadedKeys: new Set(), loading: new Set(), leaveGuards: new Map(), setBusy() {}, errors: [], error(e) { this.errors.push(e); },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); } });
  g.ctx.data = g.objectData;
  const api = { g, ctx: g.ctx, request: async (m, match, decode) => decode((sim.handle(Uint8Array.from(m)) ?? []).map((x) => Uint8Array.from(x)).find(match)) };
  return { sim, g, api, sent };
}

test('live objects: read, send, .syx and back, equal; every value has its text', async () => {
  for (const o of def.objects) {
    const { api, sim } = unit(), d = await o.fetch(api);
    assert.deepEqual(bytes(d), bytes(o.init()), o.key);
    assert.deepEqual(bytes(o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d, ctx()))))), bytes(d), `${o.key} .syx`);
    for (const p of o.params) { const v = view(p, d); if (v.hidden) continue; const x = readParam(d, v); if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key}: ${x}`); else { const r = paramRange(v); assert.ok(x >= r.min && x <= r.max && formatParam(v, x) !== '', `${p.key}: ${x}`); } }
    if (o.key === 'drums') d.forEach((_, i) => { d[i] = (i * 7) % 2; });
    for (const m of o.sendAll.build(d, ctx())) sim.handle(m);
    assert.deepEqual(bytes(await o.fetch(api)), bytes(d), `${o.key}: sent whole, read back`);
  }
});

test('parts: 16 channels, a drum setup shares its kit, a kit brings the drum mode', async () => {
  const { api, g, sim } = unit(), m = obj('parts').multi;
  assert.deepEqual([m.count, m.channels.length], [16, 16]);
  for (const c of m.columns) for (const l of c.params) assert.ok(obj('parts').params.some((p) => p.section === 'p15' && p.label === l), l);
  const d = X.partsInit();
  d[7] = 2; d[3] = 5; d.set([127, 0, 24], 9 * X.PART_SIZE + 1);
  X.shareKit(d, 9);
  assert.equal(d[3], 24, 'both parts are on drum setup 1');
  const p = obj('parts').params.find((x) => x.key === 'p1_bank'), parts = await obj('parts').fetch(api);
  g.ctx.data.parts = parts;
  writeParam(parts, p, 127 * 128);
  for (const x of [obj('parts').sendParam(p, 127 * 128, parts, g.ctx)].flat(Array.isArray(obj('parts').sendParam(p, 127 * 128, parts, g.ctx)[0]) ? 1 : 0)) sim.handle(x);
  assert.equal((await obj('parts').fetch(api))[X.PART_SIZE + 7], 3, 'as the OS: DrumSet2 for a part that never was a drum part');
  assert.ok(S.liveEdited(g), 'a live edit is noted');
});

test('songs, styles, settings as messages and back; damaged ones are counted, not guessed', () => {
  const s = demoSong(3), y = demoStyle(7), set = Uint8Array.from({ length: 32 }, (_, i) => i * 5);
  const r = Q.readMessages([...Q.songMessages(s), ...Q.styleMessages(y), Q.settingsMessage(set)]);
  assert.deepEqual([r.songs[0], r.styles[0], r.settings], [s, y, set]);
  assert.ok(Q.songMessages(s).every((m) => m.length === 158), 'blocks of 128 bytes');
  const cut = Q.songMessages(s); cut[0][20] ^= 1; cut.pop();
  const bad = Q.readMessages(cut);
  assert.deepEqual([bad.songs.length, bad.damaged], [0, 2]);
  for (let n = 1; n < 20; n++) { const b = Uint8Array.from({ length: n }, (_, i) => (i * 77 + n) & 255); assert.deepEqual(Q.unpack(Q.pack(b)).slice(0, n), b); }
});

test('store: what is there is read first, then written and read back; nothing is written without an answer or room', async () => {
  const { g, sim, sent } = unit(), blocks = () => sent.filter((m) => m[3] === Q.SEQ && m[2] === 0);
  g.objectData.parts = X.partsInit(); g.loadedKeys.add('parts');
  const x = demoSong(0); Q.setField(x.setup, Q.SONG_FIELDS.name, 0, 'NEW');
  const r = await S.writeItem(g, 'songs', x);
  assert.ok(r.ok);
  assert.equal(Q.nameOf(r.before), 'DEMO');
  assert.equal(r.lists.songs[0].name, 'NEW');
  assert.equal(sim.seq.on, false, 'bulk mode is left');
  assert.ok(!g.loadedKeys.has('parts'), 'the live pages read again');
  sent.length = 0;
  sim.seq.ready = false; // not on a main page, or playing
  await assert.rejects(S.writeItem(g, 'songs', x), /main page/);
  assert.equal(blocks().length, 0);
  assert.deepEqual(sent.at(-1), Q.leaveBulk());
  sim.seq.ready = true;
  const big = demoSong(1);
  big.tracks[0] = F.writeTrack({ events: Array.from({ length: 60000 }, (_, i) => ({ tick: i * 10, note: 60, vel: 100, gate: 5 })), length: 600000 });
  sent.length = 0;
  await assert.rejects(S.writeItem(g, 'songs', big), /no room/);
  assert.equal(blocks().length, 0);
  const s = await S.readSettings(g), t = Uint8Array.from(s); t[0] = 3;
  assert.ok((await S.writeSettings(g, t)).ok);
  assert.equal((await S.readSettings(g))[0], 3);
});

test('never sent: clear messages, the test program, the display dump', () => {
  for (const kind of [1, 2, 3, 4]) assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x5f, 8, kind, 0, 0, 0xf7]), /clears/);
  for (const n of [0, 1]) assert.match(def.skipOnSend([0xf0, 0x43, 0x10, 0x18, 0x5a, n, 0xf7]), /test program/);
  for (const m of [Q.enterBulk(), Q.leaveBulk(), Q.askStatus(), Q.songMessages(demoSong(0))[0], X.xgSet(ctx(), [8, 0, 11], [1])]) assert.equal(def.neverSend(m), null);
  assert.match(def.skipOnSend(X.xgBulk(ctx(), [1, 0, 0], Array(12).fill(32))), /read only/);
  assert.match(def.skipOnSend(Q.listMessage(false, 0, [])), /read only/);
});

test('the complete dump holds everything, opens as items and goes back in one bulk mode', async () => {
  const { sim } = unit(), results = [];
  for (const s of fullDumpSteps(def)) {
    const b = s.bytes(ctx()), got = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? []).map((m) => Uint8Array.from(m));
    for (const m of got) assert.ok(s.accept(m), s.label);
    if (got.length && typeof s.expect === 'function') assert.ok(s.expect(got), s.label);
    results.push({ label: s.label, step: s, messages: got, count: got.length });
  }
  const out = [];
  await def.afterFullDump({ results, send: async (m) => { out.push(bytes(m)); } });
  assert.deepEqual(out, [Q.leaveBulk()]);
  const msgs = results.flatMap((r) => r.messages);
  assert.ok(msgs.every((m) => def.recognise(m)));
  assert.deepEqual(def.libraryItems(msgs).map((x) => x.label), ['System', 'Effects', 'Parts 1-16', 'Drum setups 1-2', 'Song 01', 'Style U01', 'Utility settings']);
  const back = def.tidySend(msgs.filter((m) => !def.skipOnSend(m)));
  assert.deepEqual(bytes(back[0]), Q.enterBulk());
  const leave = back.findIndex((m) => bytes(m).join() === Q.leaveBulk().join());
  assert.ok(leave > 2 && back.slice(leave + 1).every(X.isXg) && back.slice(2, leave).every((m) => Q.parseBulk(m)));
  assert.ok(def.awaitOnSend(back[1]).ok([0xf0, 0x43, 0x10, 0x5f, 0, 0, 0, 1, 0xf7]));
  assert.match(def.sendQuestion(back).text, /song 01 DEMO, style U01 DEMO, the Utility settings/);
  assert.equal(def.sendQuestion(X.objectMessages('system', X.systemInit(), ctx())), null);
  const other = unit().sim; other.seq.songs.clear(); other.seq.styles.clear();
  for (const m of back) other.handle(m);
  assert.deepEqual(other.seq.songs.get(0), sim.seq.songs.get(0));
  assert.deepEqual(other.seq.styles.get(0), sim.seq.styles.get(0));
});

test('a song in the note editors: unchanged tracks keep their bytes; tempo, meters and chords', () => {
  const s = demoSong(0), old = s.tracks.map(bytes), p = W.songPattern(s);
  assert.equal(p.parts.length, 16);
  assert.equal(p.parts[9].kind, 'drum');
  W.keepSongPattern(s, p);
  assert.deepEqual(s.tracks.map(bytes), old);
  W.keepSongPattern(s, { ...p, events: [...p.events, { part: 't5', tick: 480, note: 60, vel: 90, gate: 100 }] });
  assert.deepEqual(s.tracks.map((t, i) => (bytes(t).join() === old[i].join() ? null : i)).filter((x) => x !== null), [5]);
  W.setTempos(s, 98.5, [{ tick: 960, tempo: 133.3 }]);
  assert.deepEqual([Q.getField(s.setup, Q.SONG_FIELDS.tempo), W.tempoList(s)], [985, [{ tick: 960, tempo: 133.3 }]]);
  const before = W.readChordTrack(s).items;
  W.setMeters(s, [{ measure: 0, meter: F.meterByte({ num: 3, den: 4 }) }]);
  assert.deepEqual(W.readChordTrack(s).items.map((c) => c.beat), [0, 12], 'the chord of measure 5 stays there');
  assert.equal(before[1].beat, 16);
  for (let o = 2, b = s.tracks[Q.CHORD_TRACK]; b[o] !== 0xf2; o += (b[o] & 0xf0) === 0x80 ? 2 : 5) assert.notEqual(b[o] & 0xf0, 0xc0, 'no QY700 rests');
});

test('MIDI files: a song out and in again', () => {
  const s = demoSong(0), { bytes: b } = W.songToMidi(s), { song } = W.songFromMidi(b, 4);
  assert.equal(song.no, 4);
  assert.equal(Q.nameOf(song), 'DEMO');
  for (const t of [1, 2, 9]) assert.deepEqual(F.readTrack(song.tracks[t]).events.filter((e) => e.note !== undefined), F.readTrack(s.tracks[t]).events.filter((e) => e.note !== undefined), `track ${t + 1}`);
  assert.deepEqual(W.trackVoice(song, 2), W.trackVoice(s, 2));
});

test('voices of a song: kits, modes and the live pages', () => {
  const s = Q.emptySong(0), D = Q.SONG_FIELDS, g = (d, i) => Q.getField(s.setup, d, i);
  W.setPartMode(s, 3, 2);
  assert.deepEqual([g(D.bankMsb, 3), g(D.program, 3)], [127, g(D.drumKit, 0)]);
  W.setPartVoice(s, 3, 127, 0, 24);
  assert.deepEqual([g(D.program, 9), g(D.drumKit, 0)], [24, 24], 'part 10 is on the same drum setup');
  W.setPartVoice(s, 3, 0, 0, 5);
  assert.deepEqual([g(D.partMode, 3), g(D.program, 9)], [0, 24]);
  const parts = X.partsInit(), effects = X.effectsInit(), drums = X.drumsInit();
  parts[0x0b] = 33; effects[0x0c] = 20; drums[X.drumAt(0, 36, 2)] = 99;
  W.setSongSounds(s, { parts, effects, drums });
  const b = W.songSounds(s, { parts });
  assert.deepEqual([b.parts[0x0b], b.drums[X.drumAt(0, 36, 2)]], [33, 99]);
});

test('styles: phrases per track, own voices, the drum setup, user phrases of at most 8 measures', () => {
  const y = demoStyle(0), D = Q.STYLE_FIELDS;
  assert.deepEqual(W.readCell(y, 1, 0), { user: 0 });
  W.setCell(y, 0, 3, { code: 0x69, no: 4 });
  assert.match(W.phraseText(W.readCell(y, 0, 3), y).code, /^Ba 16 005$/);
  W.copySection(y, 1, 5);
  assert.deepEqual(W.readCell(y, 5, 4), { user: 4 });
  W.setTrackVoice(y, 4, 0, 0, 80);
  assert.equal(Q.getField(y.setup, D.ownVoice), 0x10);
  W.setTrackMode(y, 0, 4); W.setTrackVoice(y, 0, 127, 0, 24);
  assert.equal(Q.getField(y.setup, D.drumKit), 24);
  const d = W.styleDrums(y); d[X.drumAt(0, 36, 2)] = 11;
  assert.deepEqual(W.setStyleDrums(y, d), { lost: [] });
  assert.equal(W.styleDrums(y)[X.drumAt(0, 36, 2)], 11);
  const ph = W.userPhrase(y, 3), p = W.phrasePattern(ph), long = W.phraseFromPattern(ph, { ...p, length: 12 * 1920 });
  assert.equal(long.measures, Q.MAX_MEASURES);
  assert.deepEqual(W.phraseUses(y, 3), ['Main A', 'Main B', 'Ending']);
  for (let t = 0; t < 8; t++) for (const [c] of W.categoriesOf(t)) for (const [b] of W.BEATS) for (const x of W.presetList(c | b)) assert.ok(x.name && x.measures >= 1 && x.measures <= 8);
});

// ---- The pages -------------------------------------------------------------------------------------------------------
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
const buttons = (root, label) => root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.trim() === label);
const click = async (root, label, n = 0) => { const b = buttons(root, label)[n]; assert.ok(b, `button ${label}`); b.click(); await settle(12); };

test('pages: read the list, open a song, edit, store, put the old one back', async () => {
  const { memoryPage, setupPage, work } = await import('../js/devices/defs/yamaha-qy70-ui.js');
  const { songPage } = await import('../js/devices/defs/yamaha-qy70-ui-song.js');
  const { patternPage, phrasesPage } = await import('../js/devices/defs/yamaha-qy70-ui-style.js');
  const { g, sim } = unit(), root = () => document.createElement('div'), mem = root();
  const page = memoryPage(mem, g);
  await click(mem, 'Read the list');
  assert.match(mem.textContent, /DEMO/);
  await click(mem, 'Read', 0); await click(mem, 'Read', 1);
  const w = work(g);
  assert.deepEqual([w.songs.length, w.styles.length, w.unsaved.size], [1, 1, 0]);
  // every tab of every page draws
  for (const [view, key, labels] of [[songPage, 'song', ['Pattern track', 'Chords', 'Tempo and meter', 'Voices', 'Play effects', 'Mutes']], [patternPage, 'style', ['Style', 'Voices', 'Play effects', 'Sections']], [phrasesPage, 'phrases', ['Preset phrases']]]) {
    const el = root(), v = view(el, g);
    for (const l of labels) { await click(el, l); assert.ok(el.textContent.length > 200, `${key} ${l}`); }
    v.destroy();
  }
  Q.setField(w.songs[0].setup, Q.SONG_FIELDS.name, 0, 'EDITED'); w.unsaved.add(w.songs[0]);
  assert.ok(g.leaveGuards.get('qy70-items').asks());
  buttons(mem, 'Store')[0]?.click();
  await settle(4); await answer('Store'); await settle(40);
  assert.equal(Q.nameOf(sim.seq.songs.get(0)), 'EDITED');
  assert.equal(w.replaced.length, 1);
  assert.equal(w.unsaved.size, 0);
  assert.match(mem.textContent, /Put back/);
  buttons(mem, 'Put back')[0].click(); await settle(4); await answer('Store'); await settle(40);
  assert.equal(Q.nameOf(sim.seq.songs.get(0)), 'DEMO');
  page.destroy();
  const setup = root(), sp = setupPage(setup, g);
  await click(setup, 'Read from the QY70');
  assert.match(setup.textContent, /Click mode/i);
  await click(setup, 'MIDI'); await click(setup, 'Fingered zone');
  sp.destroy();
  assert.deepEqual(g.errors, []);
  void byText; void change; void T;
});

test('voice and kit names: bank 0 is the QY700\'s with some other spellings, no name cut', async () => {
  const X7 = await import('../js/devices/defs/yamaha-qy700-xg.js');
  const a = X.voiceOptions(0, 0), b = X7.voiceOptions(0, 0);
  assert.equal(a.length, 128);
  assert.deepEqual(a.filter(([, n], i) => n[4] !== b[i][1][4]), [], 'the first letters are the same');
  assert.deepEqual([X.voiceName(0, 0, 0), X.voiceName(127, 0, 0), W.voiceName(0, 73, 55)], ['GrandPno', 'StandKit', 'EuroHit+']);
});

test('chords: a push the QY70 does not have becomes a plain one', () => {
  const s = Q.emptySong(0);
  W.setChords(s, [0, 1, 2, 3, 4].map((push) => ({ beat: push * 4, root: 0, type: 0, push })));
  assert.deepEqual(W.readChordTrack(s).items.map((c) => c.push), [0, 1, 2, 1, 2]);
});

test('the editor plays: only the used parts change, and parts and drum setups are back at Stop', async () => {
  const { g, api, sim, sent } = unit(), size = X.PART_SIZE;
  const send = (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) { sent.push(bytes(x)); sim.handle(Uint8Array.from(x)); } };
  const read = async (key) => bytes(await obj(key).fetch(api));
  const load = async () => { for (const key of ['parts', 'drums']) { g.objectData[key] = Uint8Array.from(await read(key)); g.loadedKeys.add(key); } };
  await load();
  const { parts, drums } = g.objectData;
  parts[size + 3] = 40; parts[size + 0x0b] = 77;
  assert.equal(parts[9 * size + 7], 2, 'part 10 is on drum setup 1');
  drums[20] = drums[20] === 9 ? 10 : 9;
  for (const key of ['parts', 'drums']) for (const m of X.objectMessages(key, g.objectData[key], g.ctx)) send(m);
  await load();
  const before = { parts: await read('parts'), drums: await read('drums') };
  assert.equal(before.drums[20], drums[20]);
  const song = demoSong(0), used = song.tracks.slice(0, 16).flatMap((t, i) => (t.length ? [i] : []));
  assert.ok(used.includes(9) && used.length > 2);
  const p = previewOf(g, songSoundsFor(song), X, 'x');
  sent.length = 0;
  assert.equal(await p.prepare({ ...api, send }, null, { current: () => true }), true);
  const playing = await read('parts'), want = W.songSounds(song, { parts: Uint8Array.from(before.parts) }).parts;
  for (let q = 0; q < 16; q++) {
    const at = q * size;
    if (used.includes(q)) assert.deepEqual(playing.slice(at + 1, at + 4), bytes(want.slice(at + 1, at + 4)), `part ${q + 1} has the song's voice`);
    else assert.deepEqual(playing.slice(at, at + size), before.parts.slice(at, at + size), `part ${q + 1} is not touched`);
  }
  await p.finish({ ...api, send });
  assert.deepEqual(await read('parts'), before.parts);
  assert.deepEqual(await read('drums'), before.drums);
  assert.ok(sent.length && sent.every((m) => m[1] === 0x43 && m[3] === 0x4c), 'XG messages only');
});
