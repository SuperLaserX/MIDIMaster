// Roland GR-1 without its firmware: the messages, the demo unit, reading, storing, the Head Library.
// Against the unit's own program: roland-gr1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { step } from './helpers/random.js';

const restore = installFakeDom(); test.after(() => restore());
const def = (await import('../js/devices/defs/roland-gr1.js')).default, P = await import('../js/devices/defs/roland-gr1-params.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js'), { Emitter } = await import('../js/core/emitter.js');
const [patch, system, song] = def.objects, upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (k) => P.PATCH_PARAMS.find((p) => p.key === k);

/** The demo unit behind a transport; ctx is new at every use, as in the app. */
const bench = (channel = 10) => {
  const unit = def.simulate(), transport = new Emitter(), data = {}, sent = []; transport.sim = unit;
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : out.length ? [out] : []) { sent.push(m); unit.handle(m); } };
  const g = { transport, objectData: data, emit() {}, get ctx() { return { channel, deviceId: 16, data }; } };
  return { unit, g, sent, send, api: { g, get ctx() { return g.ctx; }, get data() { return data.patch ?? P.initPatch(); }, send, confirm: async () => true } };
};

test('every parameter holds its first and last value and changes only its own bytes', () => {
  for (const obj of def.objects) for (const p of obj.params) {
    const d = obj.init(), q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) };
    for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) {
      const c = Uint8Array.from(d); writeParam(c, p, v); assert.equal(readParam(c, p), v, `${obj.key} ${p.key} ${v}`); const n = upTo(obj.size).filter((i) => c[i] !== d[i]); assert.ok(n.length <= 2 && n.every((i) => i === p.offset || i === p.offset + 1), p.key);
    }
  }
  assert.equal(P.TONES.length, 200); assert.equal(new Set(P.TONES).size, 200); assert.equal(new Set(def.objects.flatMap((o) => o.params.map((p) => `${o.key}.${p.key}`))).size, def.objects.reduce((s, o) => s + o.params.length, 0));
});

test('what goes out is in range, whatever comes in', () => {
  let seed = 7; const dice = () => (seed = step(seed)) >> 12 & 255;
  for (const [obj, legal] of [[patch, P.legalPatch], [system, P.legalSystem], [song, P.legalSong]]) {
    assert.deepEqual(legal(obj.init()), obj.init(), obj.key);
    for (const _ of upTo(20)) { const c = legal(Uint8Array.from({ length: obj.size }, dice)); assert.deepEqual(legal(c), c); for (const p of obj.params) { const v = readParam(c, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${p.key} ${v}`); } }
  }
  const c = P.legalPatch(new Uint8Array(68).fill(255)); assert.equal(c[9] & 0xcc, 0); assert.equal(c[11], 7); assert.ok(c.slice(0, 8).every((x) => x < 64));
});

test('the messages: built, read, damaged', () => {
  const d = P.initPatch(), m = P.patchMessages(d, 63, 16); assert.deepEqual(m.map((x) => x.length), [138, 18]); assert.deepEqual(m[0].slice(0, 8), [0xf0, 0x41, 16, 0x54, 0x12, 1, 0x7e, 0]);
  assert.deepEqual(P.collect(m).patches.get(63), d); assert.equal(P.collect([m[1]]).patches.size, 0); for (const i of [5, 9, 60, 136]) { const bad = [...m[0]]; bad[i] ^= 1; assert.equal(P.parse(bad), null); }
  assert.ok(m.flat().every((x, i, a) => x < 128 || x === 0xf0 || x === 0xf7)); assert.ok(def.recognise(m[0])); assert.equal(def.describe(m[0]), 'Patch 284: INIT');
  assert.deepEqual([m[0], P.systemMessages(P.initSystem(), 16)[0], ...[0, 234, 235].map((i) => P.songMessages(P.initSong(), 16)[i]), [0xc0, 1]].map(def.gapAfter), [25, 1500, 25, 25, 1500, 0]);
  const s = P.songMessages(P.initSong(), 16); assert.equal(s.length, 236); assert.deepEqual(P.collect(s).song, P.initSong()); assert.equal(P.collect(s.toSpliced(9, 1)).song, null); assert.equal(P.collect(s.slice(0, -1)).song, null);
  assert.deepEqual([0, 3, 4, 31, 32, 63].map(P.placeLabel), ['111', '114', '121', '184', '211', '284']);
});

test('reading: the dumps started on the panel fill the pages and the list', async () => {
  const { unit, g, api, sent } = bench(); assert.equal(patch.slots.names(0, g.ctx), null); await assert.rejects(patch.slots.fetch(api, 0, 1), /start the dump/);
  assert.deepEqual(await patch.fetch(api), unit.bank[0]); assert.deepEqual(patch.slots.names(0, g.ctx).slice(0, 2), ['DEMO PNO', 'DEMO LYR']); assert.deepEqual(await patch.slots.fetch(api, 0, 2), unit.bank[2]); assert.equal(sent.length, 0);
  await assert.rejects(patch.slots.fetch(api, 1, 0), /card/); assert.deepEqual([patch.slots.recall(0, 5, g.ctx), patch.slots.recall(1, 5, g.ctx)], [[0xca, 5], [0xca, 69]]);
  assert.deepEqual(await system.fetch(api), unit.system); assert.deepEqual(await song.fetch(api), unit.song);
  const other = bench(); def.status(other.g); for (const m of P.patchMessages(unit.bank[1], 5)) other.g.transport.emit('sysex', Uint8Array.from(m)); assert.equal(patch.slots.names(0, other.g.ctx)[5], 'DEMO LYR'); def.status(null);
});

test('Send, Store and Live write a place', async () => {
  const { unit, g, api, send } = bench(), d = P.initPatch(); writeParam(d, by('tone1'), 146); send(patch.sendAll.build(d, g.ctx)); assert.deepEqual(unit.bank[63], d); send(patch.slots.store(0, 4, g.ctx, d)); assert.deepEqual(unit.bank[4], d);
  assert.match(patch.slots.storeQuestion(0, 4, g.ctx), /patch 121 \(INIT\).*RECV/); d[12] = 5; assert.deepEqual(patch.sendParam(by('level'), 5, d, g.ctx), []);
  const [live] = patch.actions; assert.equal(await live.run(api), true); assert.equal(patch.badge(g).text, 'Live'); send(patch.sendParam(by('level'), 5, d, g.ctx)); assert.deepEqual(unit.bank[63], d); assert.equal(await live.run(api), false); assert.equal(patch.badge(g), null);
  assert.equal(await live.run({ ...api, confirm: async () => false }), false); assert.equal(patch.badge(g), null);
  const s = P.initSystem(); s[0] = 70; send(system.sendAll.build(s, g.ctx)); assert.deepEqual(unit.system, s); const w = P.initSong(); w[0x12] = 99; send(song.sendAll.build(w, g.ctx)); assert.deepEqual(unit.song, w);
});

test('files: only whole parts go, for the Device ID in use', () => {
  const { unit, g } = bench(), dump = [...unit.dump(), ...unit.songDump()], ctx = { ...g.ctx, deviceId: 3 }, out = def.tidySend(dump, ctx); assert.equal(out.length, 129 + 236); assert.ok(out.every((m) => m[2] === 3)); assert.match(def.sendQuestion(out), /64 patches and the system settings and the song/);
  assert.deepEqual(def.tidySend([...P.songMessages(P.initSong(), 16).slice(0, 50), [0xb0, 7, 1]], ctx), [[0xb0, 7, 1]]); const items = def.libraryItems(dump); assert.equal(items.length, 66); assert.equal(items[1].name, 'DEMO LYR'); assert.deepEqual(items[1].msgs, dump.slice(2, 4));
});

test('the voices reserved never pass 24', () => {
  const d = P.initSong(), find = (k) => P.SONG_PARAMS.find((p) => p.key === `reserve.${k}`); assert.equal(P.reserved(d), 24); assert.equal(find('drums').dynamic(d).max, 3); writeParam(d, find('guitar1'), 0); assert.equal(find('drums').dynamic(d).max, 9);
});

test('Head Library: whole at home, the two tones and effects elsewhere', () => {
  for (const d of bench().unit.bank.slice(0, 3)) {
    const c = patch.toCommon(d); assert.deepEqual(patch.fromCommon(c).data, d); const { extra: _x, ...plain } = c, r = patch.fromCommon(plain).data;
    for (const k of ['tone1', 'reverbType', 'chorusOn', 'level', ...(c.parts.length > 1 ? ['tone2', 'balance'] : [])]) assert.equal(readParam(r, by(k)), readParam(d, by(k)), k);
  }
  const d = P.initPatch(); writeParam(d, by('mode3'), 0); for (const v of [-40, 0, 40]) { writeParam(d, by('balance'), v); const { extra: _x, ...plain } = patch.toCommon(d); assert.ok(Math.abs(readParam(patch.fromCommon(plain).data, by('balance')) - v) <= 1); }
  const other = patch.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'saw' }] }); assert.equal(other.data.length, 68); assert.ok(other.report.dropped.length);
});
