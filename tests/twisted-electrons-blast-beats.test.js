// Twisted Electrons Blast Beats: its messages, the files of its card and the editor against the pretend unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/twisted-electrons-blast-beats.js';
import * as D from '../js/devices/defs/twisted-electrons-blast-beats-data.js';
import * as M from '../js/devices/defs/twisted-electrons-blast-beats-params.js';
import * as C from '../js/devices/defs/twisted-electrons-blast-beats-card.js';
import * as S from '../js/devices/defs/twisted-electrons-blast-beats-sim.js';
import * as X from '../js/devices/defs/twisted-electrons-blast-beats-translate.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { Emitter } from '../js/core/emitter.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { upTo, P } = D, wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), same = (a, b, m) => assert.deepEqual([...a], [...b], m);
class Editor extends Emitter {
  constructor(unit = S.simulate()) {
    super(); this.unit = unit; this.log = []; const t = this.transport = new Emitter(); t.output = {}; t.send = (b) => { this.log.push(Uint8Array.from(b)); for (const a of unit.handle(Uint8Array.from(b)) ?? []) queueMicrotask(() => t.emit(a[0] === 0xf0 ? 'sysex' : 'midi', a)); };
    this.client = { send: async (b) => { t.send(b); }, request: (b, { match, timeout }) => new Promise((ok, no) => { const f = (raw) => { if (match(null, raw)) { clearTimeout(w); off(); ok(raw); } }, off = t.on('sysex', f), w = setTimeout(() => { off(); no(new Error('No reply')); }, Math.min(timeout, 60)); t.send(b); }) }; this.objectData = {}; this.loadedKeys = new Set(); this.entry = { id: 'twisted-electrons-blast-beats', model: 'Blast Beats' }; this.kept = []; this.host = { library: { put: async (e) => { this.kept.push(e); } }, device: { value: {}, update(x) { Object.assign(this.value, x); } } };
    for (const o of def.objects) this.objectData[o.key] = o.init(); T.follow(this);
  }
  get ctx() { return { channel: 9, data: this.objectData, loaded: this.loadedKeys }; }
  setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }
  setBusy() {} error(e) { this.failed = e; }
}
const obj = (k) => def.objects.find((o) => o.key === k), api = (g, k) => ({ g, ctx: g.ctx, data: g.objectData[k], confirm: async () => true, send: (b) => g.transport.send(b) });
const turn = (g, k, key, v) => { const o = obj(k), p = o.params.find((x) => x.key === key), d = g.objectData[k]; writeParam(d, p, v); const out = o.sendParam(p, v, d, g.ctx); if (out) g.transport.send(out); return out; };
const withCard = async (g = new Editor()) => { await C.setCard(g, C.memoryCard(S.demoFiles())); return g; };

test('every control has its own bits and takes each of its values', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); const base = o.init();
    for (const p of o.params) {
      if (p.readOnly || (o.key === 'cardPattern' && /_(?:[2-9]|[1-5]\d|6[0-3])$/.test(p.key))) continue; // (steps: the first and the last)
      const list = p.options ? p.options.map((x) => x[0]) : [p.min, p.max];
      for (const v of list.length > 12 ? [list[0], list[5], list.at(-1)] : list) { const e = Uint8Array.from(base); writeParam(e, p, v); assert.equal(readParam(e, p), v, `${o.key} ${p.key} ${v}`); if (!['fader', 'scene', 'part'].includes(p.key)) for (const q of o.params.slice(0, 300)) if (q !== p) assert.equal(readParam(e, q), readParam(base, q), `${p.key} moves ${q.key}`); }
    }
  }
});
test('messages: the unit\'s own and nothing else', () => {
  same(D.ASK_PATTERN, [0xf0, 0x7d, 0x42, 0x42, 2, 0xf7]); same(D.synthStep(3, 63, 1, 5), [0xf0, 0x7d, 0x42, 0x42, 5, 3, 63, 1, 5, 0xf7]); same(D.setSettings([[9, 4]]), [0xf0, 0x7d, 0x42, 0x42, 0x12, 1, 9, 4, 0xf7]);
  for (const b of [[0xf0, 0x7d, 0x42, 0x43, 2, 0xf7], [0xf0, 0x7d, 0x54, 0x57, 2, 0xf7], [0xf0, 0x7d, 0x42, 0x42, 1, 0, 0xf7], [0xf0, 0x7d, 0x42, 0x42, 0x11, 9, 1, 0xf7], [0x90, 1, 2]]) { assert.equal(def.recognise(Uint8Array.from(b)), false); }
  const d = S.demoPattern(1); D.setNote(d, 2, 5, 63); const back = T.patternOf(D.parse(S.liveMessage(d))); assert.equal(D.changes(back, d).length, 0); assert.equal(back[P.place], 1); assert.equal(def.recognise(S.liveMessage(d)), true); assert.match(def.describe(S.liveMessage(d)), /Pattern 2/); assert.match(def.skipOnSend(S.liveMessage(d)), /Pattern page/); assert.equal(def.skipOnSend(D.drumStep(0, 0, 1)), null);
  const s = S.settingsMessage(D.initSetup()); assert.equal(Buffer.from(s).toString('hex'), 'f07d4242111e000701011e241f26202d212a222e233109090a000b010c020d03460f470f480f030f040f050f060f070f120f130f08010f001d011700180019001a00f7'); same(obj('setup').fromSyx([s]), D.initSetup()); same(obj('setup').fromSyx(obj('setup').toSyx(D.initSetup())), D.initSetup());
  const items = def.libraryItems([S.liveMessage(d), s]); assert.deepEqual(items.map((i) => i.object), ['pattern', 'setup']); assert.ok(def.sendQuestion([D.setSettings([[9, 1]])])); assert.equal(def.sendQuestion([D.ASK_PATTERN]), null);
});
test('the pattern of the unit: read, one step, a note, old echoes, another pattern', async () => {
  const g = new Editor(), o = obj('pattern'); g.setObjectData('pattern', await o.fetch(api(g, 'pattern'))); const u = g.unit.state; assert.equal(D.changes(u.patterns[0], g.objectData.pattern).length, 0);
  const v = 1 - D.hit(u.patterns[0], 2, 7); turn(g, 'pattern', 'hit2_8', v); assert.equal(D.hit(u.patterns[0], 2, 7), v); turn(g, 'pattern', 'hit7_2', 0); assert.equal(turn(g, 'pattern', 'note1_2', 9), null); turn(g, 'pattern', 'hit7_2', 1); assert.equal(D.note(u.patterns[0], 1, 1), 9); turn(g, 'pattern', 'note1_2', 10); assert.equal(D.note(u.patterns[0], 1, 1), 10); await wait(5); assert.equal(D.changes(u.patterns[0], g.objectData.pattern).length, 0);
  const old = Uint8Array.from(u.patterns[0]); D.setHit(old, 2, 7, 1 - v); D.setHit(old, 5, 3, 1); T.takePattern(g, D.parse(S.liveMessage(old))); assert.equal(D.hit(g.objectData.pattern, 2, 7), v); assert.equal(D.hit(g.objectData.pattern, 5, 3), 1); // (the panel's change comes in, the old echo of ours does not)
  await wait(900); assert.equal(D.hit(g.objectData.pattern, 5, 3), D.hit(u.patterns[0], 5, 3)); // asked again: what the unit really holds
  const x = await o.slots.fetch(api(g, 'pattern'), 0, 6); assert.equal(x[P.place], 6); assert.equal(u.n, 6); same(o.slots.recall(0, 3, g.ctx), [0xcf, 3]); g.setObjectData('pattern', x);
  g.setObjectData('pattern', S.demoPattern(2)); T.takePattern(g, D.parse(S.liveMessage(S.demoPattern(9)))); assert.equal(D.changes(g.objectData.pattern, S.demoPattern(2)).length, 0); // a pattern from elsewhere stays on the page
  u.handle = null; g.emit('destroyed');
});
test('Send: a copy, only what differs, read back; no copy, nothing sent', async () => {
  const g = new Editor(), u = g.unit.state, want = S.demoPattern(3), n = D.changes(u.patterns[0], want).length; await T.sendPattern(g, want); assert.equal(g.kept.length, 1); assert.equal(D.changes(u.patterns[0], want).length, 0); assert.equal(g.log.filter((b) => [4, 5].includes(b[4])).length, n); assert.equal(D.changes(T.patternOf(D.parse(g.kept[0].bytes)), S.demoPattern(0)).length, 0);
  g.host.library.put = async () => { throw new Error('disk full'); }; await assert.rejects(T.sendPattern(g, S.demoPattern(5)), /disk full/); assert.equal(D.changes(u.patterns[0], want).length, 0); const mute = new Editor({ handle: () => [] }); await assert.rejects(obj('pattern').fetch(api(mute, 'pattern')), /USB only/); g.emit('destroyed'); mute.emit('destroyed');
});
test('drums and synths: every control goes to its place, moves of the unit come back', () => {
  const g = new Editor(), u = g.unit.state; for (const p of M.drumParams) { const v = p.options ? p.options.at(-1)[0] : p.max, out = turn(g, 'drums', p.key, v); assert.equal(out === null, p.offset > 35, p.key); if (out) assert.equal(u.kit[D.kitPlace(p.offset)], g.objectData.drums[p.offset], p.key); }
  for (const s of upTo(4)) { turn(g, 'synth', 'part', s); for (const p of M.synthParams) { const v = p.options ? p.options.at(-1)[0] : p.max, out = turn(g, 'synth', p.key, v); assert.equal(out[0], 0xb0 | s); assert.equal(u.kit[D.SYNTH_AT + 28 * s + p.offset], g.objectData.synth[p.offset], p.key); } }
  assert.equal(obj('drums').sendAll.build(g.objectData.drums, g.ctx).length, 35); assert.equal(obj('synth').sendAll.build(g.objectData.synth, g.ctx).length, 28); g.loadedKeys.add('drums').add('synth'); T.stateOf(g).cc.clear();
  g.transport.emit('midi', Uint8Array.of(0xb9, 0x14, 0x48)); assert.equal(g.objectData.drums[1], 9); g.transport.emit('midi', Uint8Array.of(0xb3, 0x14, 0x20)); assert.equal(g.objectData.synth[0], 4); g.transport.emit('midi', Uint8Array.of(0xb2, 0x14, 0x38)); assert.equal(g.objectData.synth[0], 4); g.emit('destroyed');
});
test('settings: a question first, then live; no note goes out until the unit was switched off', async () => {
  const g = new Editor(), o = obj('setup'), u = g.unit.state, notes = () => g.log.filter((b) => [0x80, 0x90].includes(b[0] & 0xf0)).length; assert.equal(o.notLive, true); await assert.rejects(o.fetch({ ...api(g, 'setup'), confirm: async () => false }), (e) => e.cancelled); assert.equal(g.log.length, 0);
  g.transport.send([0x99, 36, 1]); assert.equal(notes(), 1); u.setup[0] = 4; g.setObjectData('setup', await o.fetch(api(g, 'setup'))); assert.equal(o.notLive, false); assert.equal(g.host.device.value.blastbeatsTool, true); assert.equal(g.objectData.setup[0], 4); g.transport.send([0x89, 36, 1]); g.transport.send([0x99, 36, 1]); assert.equal(notes(), 1);
  for (const p of M.setupParams) if (!p.readOnly) { const v = p.options.at(-1)[0]; turn(g, 'setup', p.key, v); assert.equal(u.setup[p.offset], v, p.key); } turn(g, 'setup', 'chDrums', 6); assert.equal(obj('drums').sendAll.build(g.objectData.drums, g.ctx)[0][0], 0xb6);
  const off = o.actions[0]; assert.ok(off.available(g)); await off.run(api(g, 'setup')); assert.equal(off.available(g), false); g.transport.send([0x99, 36, 1]); assert.equal(notes(), 2); g.emit('destroyed');
});
test('the files of a song: read and written byte for byte; the other patterns stay', () => {
  const f = S.demoFiles(), at = 'SONGS/BANK1/SONG1/', auto = f.get(`${at}AUTO.BB`); assert.ok(D.knownAuto(auto)); assert.equal(auto.length, 36404);
  for (const n of upTo(4)) { const [a, b, c] = D.PATTERN_FILES(n), d = D.readPattern({ patd: f.get(at + a), pats: f.get(at + b), nudg: f.get(at + c), auto }, n), w = D.writePattern(d, n, auto); same(w.patd, f.get(at + a)); same(w.pats, f.get(at + b)); same(w.nudg, f.get(at + c)); same(w.auto, auto); assert.ok(T.samePattern(d, S.demoPattern(n), n)); }
  const s = D.readSong(auto, f.get(`${at}CHAIN.BB`)), w = D.writeSong(s, auto); same(w.auto, auto); same(w.chain, f.get(`${at}CHAIN.BB`)); assert.equal(D.tempo(s), 118); assert.equal(readParam(s, M.songParams.find((p) => p.key === 'chainLength')), 4);
  const bad = Uint8Array.from(auto); bad[27892 + 2 + 12] = 0; assert.throws(() => D.writePattern(D.initPattern(), 0, bad), /another firmware/); assert.throws(() => D.writeSong(s, bad), /another firmware/); assert.throws(() => D.writePattern(D.initPattern(), 0, auto.subarray(1)), /another firmware/);
  const d = D.initPattern(); for (const i of upTo(1001)) assert.equal(D.setMove(d, 1 + (i >> 6), i & 63, i & 15), i < 1000); assert.equal(D.move(d, 1, 5), 5); D.setMove(d, 1, 5, -1); assert.equal(D.move(d, 1, 5), -1); assert.throws(() => D.writePattern(d, 0, auto), /room for/);
});
test('the card: open, store, read back, copy first, put back', async () => {
  const g = await withCard(), s = C.stateOf(g), o = obj('cardPattern'), files = s.card.files, at = 'SONGS/BANK1/SONG1/', was = new Map([...files].map(([k, v]) => [k, Uint8Array.from(v)])); assert.deepEqual(s.songs, ['0:0']);
  const d = await o.slots.fetch(api(g, 'cardPattern'), 0, 1); assert.ok(T.samePattern(d, S.demoPattern(1), 1)); D.setMove(d, 9, 3, 7); D.setLength(d, 4, 21); o.slots.store(0, 5, g.ctx, d); assert.equal(await o.slots.stored(api(g, 'cardPattern'), 0, 5, d), true); assert.equal(g.kept.length, 1); assert.equal(D.lengthOf(files.get(`${at}PATD6.BB`), 4), 21); for (const n of [1, 2, 3, 4]) same(files.get(`${at}PATD${n}.BB`), was.get(`${at}PATD${n}.BB`));
  assert.equal(await C.putBack(g), 1); same(files.get(`${at}AUTO.BB`), was.get(`${at}AUTO.BB`));
  const k = obj('synth'), x = await k.slots.fetch(api(g, 'synth'), 0, 6); assert.equal(x[D.PART], 2); x[0] = 3; k.slots.store(0, 6, g.ctx, x); assert.equal(await k.slots.stored(api(g, 'synth'), 0, 6, Uint8Array.from([...x.subarray(0, 28), 0])), true); const y = files.get('KITS/BANK1/SYNT2.BB'); assert.equal(y[56], 3); same(y.subarray(0, 56), was.get('KITS/BANK1/SYNT2.BB').subarray(0, 56));
  const dr = obj('drums'); dr.slots.store(0, 9, g.ctx, D.initDrums()); assert.equal(await dr.slots.stored(api(g, 'drums'), 0, 9, D.initDrums()), true); assert.equal(g.kept.length, 1); await assert.rejects(dr.slots.fetch(api(g, 'drums'), 3, 0), /not on the card/);
  const so = obj('cardSong'), z = await so.slots.fetch(api(g, 'cardSong'), 0, 0); D.setTempo(z, 140); so.slots.store(1, 2, g.ctx, z); assert.equal(await so.slots.stored(api(g, 'cardSong'), 1, 2, z), true); assert.ok(files.has('SONGS/BANK2/SONG3/AUTO.BB')); assert.ok(s.songs.includes('1:2'));
  const real = s.card.write; s.card.write = async (p, b) => real.call(s.card, p, b.map((v) => v ^ 1)); g.failed = null; dr.slots.store(0, 2, g.ctx, D.initDrums()); await assert.rejects(dr.slots.stored(api(g, 'drums'), 0, 2, D.initDrums()), /not what was written/);
  g.host.library.put = async () => { throw new Error('disk full'); }; const h = await withCard(); h.host.library.put = g.host.library.put; await assert.rejects(C.storeKit(h, 'DRUM', 0, 0, D.initSynth()), /disk full/); same(C.stateOf(h).card.files.get('KITS/BANK1/DRUM1.BB'), was.get('KITS/BANK1/DRUM1.BB')); await assert.rejects(C.setCard(h, C.memoryCard(new Map([['A.TXT', new Uint8Array(1)]]))), /No SONGS/); const none = new Editor(); await assert.rejects(C.readSong(none), /Open the card/);
});
test('a song\'s own kits come first', async () => { const files = S.demoFiles(); files.set('SONGS/BANK1/SONG1/KITS/BANK1/DRUM1.BB', D.initDrums()); const g = new Editor(); await C.setCard(g, C.memoryCard(files)); assert.equal(C.stateOf(g).own, true); same(await C.readKit(g, 'DRUM', 0, 0), D.initDrums()); same(await C.readKit(g, 'DRUM', 0, 1), S.demoDrums(1)); await C.storeKit(g, 'DRUM', 0, 1, D.initDrums()); same(files.get('KITS/BANK1/DRUM2.BB'), S.demoDrums(1)); assert.ok(files.has('SONGS/BANK1/SONG1/KITS/BANK1/DRUM2.BB')); });
test('a folder card: names in any case, folders made when needed', async () => {
  const file = (n, b) => ({ kind: 'file', n, b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer }; }, async createWritable() { const f = this; return { write: async (x) => { f.b = Uint8Array.from(x); }, close: async () => {} }; } });
  const dir = (n) => { const m = new Map(); return { kind: 'directory', name: n, m, async* entries() { yield* m; }, async getDirectoryHandle(x) { const d = dir(x); m.set(x, d); return d; }, async getFileHandle(x) { const f = file(x, []); m.set(x, f); return f; } }; };
  const root = dir('CARD'), kits = await (await root.getDirectoryHandle('kits')).getDirectoryHandle('Bank1'); kits.m.set('drum1.bb', file('drum1.bb', S.demoDrums(0))); const c = C.folderCard(root); same(await c.read('KITS/BANK1/DRUM1.BB'), S.demoDrums(0)); assert.equal(await c.read('KITS/BANK2/DRUM1.BB'), null); await c.write('KITS/BANK1/DRUM1.BB', D.initDrums()); same(kits.m.get('drum1.bb').b, D.initDrums()); assert.equal(kits.m.size, 1); await c.write('SONGS/BANK3/SONG2/AUTO.BB', [1, 2]); same(await c.read('songs/bank3/song2/auto.bb'), [1, 2]);
});
test('copies: a ZIP of the song, its kits for the libraries, written to another place', async () => {
  const g = await withCard(); assert.equal(await C.completeDump(g), 34); const e = g.kept[0], [song, kit] = def.files; assert.equal(e.kind, song.kind); assert.ok(song.identify(e.bytes, 'x.zip')); assert.equal(song.identify(zipBytes([{ name: 'a.txt', bytes: new Uint8Array(3) }]), 'x.zip'), null); assert.equal((await song.patches(e.bytes)).length, 50); assert.equal(kit.identify(D.initDrums(), 'DRUM1.BB').name, 'DRUM1'); assert.equal(kit.identify(new Uint8Array(41), 'x.bb'), null);
  const patches = await song.patches(e.bytes); for (const p of [...patches, ...kit.patches(S.demoSynths(1), {})]) assert.equal(p.data.length, obj(p.object).size, p.object);
  assert.equal(await C.writeCopy(g, e.bytes, { form: async () => null }), null); const n = await C.writeCopy(g, e.bytes, { form: async () => ({ from: '0:0', to: '2:4', kits: 'song' }) }); assert.equal(n, 14); same(C.stateOf(g).card.files.get('SONGS/BANK3/SONG5/PATD2.BB'), S.demoFiles().get('SONGS/BANK1/SONG1/PATD2.BB'));
  await assert.rejects(C.openCopy(zipBytes([{ name: '../KITS/x', bytes: new Uint8Array(3) }])), /No files/);
});
test('sounds: to the shared model and back', () => {
  for (const n of upTo(3)) { const d = D.sound(S.demoSynths(n), 1), c = obj('synth').toCommon(d), r = obj('synth').fromCommon(c, D.sound(D.initSynth(), 3)); same(r.data, [...d.subarray(0, 28), 3]); delete c.extra.blastbeats; const x = obj('synth').fromCommon(c).data; assert.equal(x.length, D.SOUND); for (const at of [2, 4, 5, 9, 0x12, 0x17]) assert.equal(x[at], d[at], `byte ${at}`); }
  const k = S.demoDrums(2), c = X.kitToCommon(k); same(X.kitFromCommon(c).data, k); delete c.extra; const r = X.kitFromCommon(c); for (const at of [1, 0xf, 0x17]) assert.equal(r.data[at], k[at]); assert.equal(X.kitFromCommon({ notes: [] }).report.dropped.length, 1);
});
