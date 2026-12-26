// The Yamaha RX11 editor: format, simulator, pages, translators. Against the unit's own OS: yamaha-rx11-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, oneSetting } from '../js/devices/defs/yamaha-rx11.js';
import * as F from '../js/devices/defs/yamaha-rx11-format.js';
import * as TR from '../js/devices/defs/yamaha-rx11-translate.js';
import { writeParam } from '../js/core/model/memmap.js';

const obj = (key) => def.objects.find((o) => o.key === key), { R, E } = T, ctx0 = { deviceId: 2 };
function editor(sim = def.simulate()) {
  sim.state.mem.device = sim.state.set.device = 2;
  const said = [], sent = [], g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b) => { const [r] = sim.handle(b); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; }, send: async (b) => { sent.push(b); sim.handle(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 2 }; return { g, ctx, said, sent, sim, api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const full = () => { // patterns of every shape, songs with sets and marks
  const m = F.empty();
  for (let i = 0; i < 100; i += 3) m.patterns[i] = F.withHits({ beats: 1 + (i % 9), unit: i % 7, bars: 1 + (i % 4), data: null }, Array.from({ length: i % 23 }, (_, k) => ({ tick: (k * 7) % 48, inst: (k * 5 + i) % 16, acc: k % 3 === 0 })));
  m.songs[0] = { ...F.emptySong(), level: F.setOf('level', Array(16).fill(22)), pan: F.setOf('pan', F.PADS.map((_, i) => 1 + (i % 15))), rows: [{ pattern: 3 }, { tempo: -20 }, { pattern: 99 }, { to: 1, times: 7 }, { tempo: 5 }] };
  m.songs[9] = { ...F.emptySong(), rows: [{ pattern: 0 }] }; m.chain = [9, 0, ...Array(8).fill(0xfe)];
  return m;
};

test('RX11: the memory taken apart and put together is the same', () => {
  const m = full(), b = F.build(m), x = F.parse(b);
  assert.deepEqual(F.build(x), b); assert.deepEqual(x.songs, m.songs); assert.deepEqual(x.patterns, m.patterns); assert.deepEqual(x.chain, m.chain);
  assert.deepEqual(F.setValues('level', x.songs[0].level), Array(16).fill(22)); assert.deepEqual(F.setValues('pan', x.songs[0].pan), F.PADS.map((_, i) => 1 + (i % 15)));
  const r = F.BULK.message(ctx0, b); assert.deepEqual(F.BULK.bytesOf(r), b); assert.equal(def.recognise(Uint8Array.from(r)), true);
  assert.deepEqual(F.BULK.ask(ctx0), [0xf0, 0x43, 0x22, 0x7e, 0xf7]);
  m.patterns.forEach((_p, i) => { m.patterns[i] = F.withHits({ ...F.emptyPattern(), bars: 2 }, Array.from({ length: 60 }, (_, k) => ({ tick: k * 6, inst: k % 16 }))); });
  assert.throws(() => F.build(m), /do not fit/);
});

test('RX11: the order of a song with repeats', () => {
  assert.deepEqual(F.playOrder([{ pattern: 1 }, { pattern: 2 }, { to: 2, times: 2 }, { pattern: 3 }, { to: 1, times: 1 }]), [0, 1, 1, 1, 3, 0, 1, 1, 1, 3]);
});

test('RX11: patterns and songs wait, one Send puts them in, what changed on the unit stays', () => fast(async () => {
  const e = editor(), { api, g } = e, G = def.groove; e.sim.state.mem.bytes = F.build(full());
  const p = await G.patterns.read(api, 'U', 3), was = p.events.length; assert.deepEqual(p.timeSig, [4, 12]);
  G.patterns.keep(api, 'U', 3, p); assert.deepEqual(E.pending(g), [], 'opened and kept: no change');
  G.patterns.keep(api, 'U', 3, { ...p, events: [...p.events, { part: 'D', tick: 1, note: F.NOTES[3], vel: 127, gate: 1 }] });
  const s = G.songs.open(api, 0); assert.deepEqual(s.steps.map((x) => x.pattern), [3, 201, 99, 200, 201]);
  G.songs.keep(api, 0, s); assert.deepEqual(E.pending(g).map((x) => x.key), ['patterns:3']);
  s.steps.push({ pattern: 6, a: 1, b: 1 }); G.songs.keep(api, 0, s);
  const now = F.parse(e.sim.state.mem.bytes); now.patterns[50] = F.withHits(F.emptyPattern(), [{ tick: 0, inst: 1 }]); e.sim.state.mem.bytes = F.build(now);
  assert.deepEqual(await G.batch.send(api), []);
  const x = F.parse(e.sim.state.mem.bytes); assert.equal(F.hitsOf(x.patterns[3]).length, was + 1); assert.equal(F.hitsOf(x.patterns[50]).length, 1); assert.equal(x.songs[0].rows.length, 6); assert.ok(x.songs[0].level, 'the sets of the song stay');
  assert.deepEqual(E.pending(g), []); assert.deepEqual(Array.from(e.sent[0]), oneSetting(ctx0, 0x7d, 0), 'SYS EXCL AVAIL first');
  E.stateOf(g).playing = true; G.patterns.keep(api, 'U', 4, p); await assert.rejects(G.batch.send(api), /Stop playing/);
  E.pending(g)[0].undo(); assert.deepEqual(E.pending(g), []);
}));

test('RX11: a memory that is too full is told at Send, reading still works', () => fast(async () => {
  const e = editor(), { api, g } = e, G = def.groove; e.sim.state.mem.bytes = F.build(F.empty()); await E.read(api);
  const big = F.withHits({ ...F.emptyPattern(), bars: 8 }, Array.from({ length: 1536 }, (_, k) => ({ tick: k, inst: k % 16 }))); for (const i of [0, 1]) R.keep(E.stateOf(g), 'patterns', i, big);
  await E.read(api); await assert.rejects(G.batch.send(api), /do not fit/); assert.equal(E.pending(g).length, 2);
}));

test('RX11: the setup is live, one message a setting, and takes what the unit sends', () => fast(async () => {
  const e = editor(), S = obj('setup'), d = Uint8Array.from(await S.fetch(e.api));
  for (const p of S.params) { const v = p.options ? p.options[0][0] : p.max; writeParam(d, p, v); e.sim.handle(S.sendParam(p, v, d, ctx0)); }
  assert.deepEqual(Uint8Array.from(e.sim.state.set.bytes), d); assert.equal(new Set(S.params.map((p) => p.offset)).size, F.SETUP, 'every byte has its control');
  const n = S.receive(Uint8Array.from(oneSetting(ctx0, 0x7c, 1)), d); assert.equal(n[0x58], 1); assert.equal(S.receive(Uint8Array.from(oneSetting(ctx0, 0x7f, 1)), d), null);
  assert.equal(def.describe(Uint8Array.from(oneSetting(ctx0, 0x20, 9))), 'RX11 SD1 INST LEVEL = 9'); assert.match(def.describe(Uint8Array.from(S.sendAll.build(d, ctx0))), /setup$/);
}));

test('RX11: library files hold the setup and the memory; a kit of another unit gives notes and levels', () => {
  const s = F.emptySetup(), msgs = [F.SETUP_BULK.message(ctx0, s), F.BULK.message(ctx0, F.build(full()))].map((m) => Uint8Array.from(m)), items = def.libraryItems(msgs);
  assert.deepEqual(items.map((x) => x.object), ['setup', 'memory']); assert.match(items[1].name, /patterns, 2 songs/);
  assert.deepEqual(TR.setupFromCommon(TR.setupToCommon(s), F.emptySetup()).data, s);
  const kit = { kind: 'rhythm', notes: [{ note: 36, name: 'Kick Dry', level: 1 }, { note: 42, name: 'Closed HH', level: 0.5, pan: -1 }, { note: 46, name: 'Open HiHat' }, { note: 60, name: 'Bongo Hi' }] }, r = TR.setupFromCommon(kit, s);
  assert.equal(r.data[0x13], 36); assert.equal(r.data[0x1c], 42); assert.equal(r.data[0x4c], 1); assert.equal(r.data[0x14], 46); assert.deepEqual(r.report.dropped, ['Bongo Hi']);
});
