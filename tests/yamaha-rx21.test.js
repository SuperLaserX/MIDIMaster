// The Yamaha RX21 editor: format, simulator, presets. Against the unit's own OS: yamaha-rx21-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, firmware, NOTES } from '../js/devices/defs/yamaha-rx21.js';
import * as F from '../js/devices/defs/yamaha-rx21-format.js';

const { E } = T, G = def.groove;
function editor(sim = def.simulate()) {
  const said = [], g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b) => { const [r] = sim.handle(b); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; }, send: async (b) => { sim.handle(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 }; return { g, ctx, said, sim, api: { g, ctx, confirm: async () => true, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const full = () => {
  const m = F.empty();
  for (let i = 0; i < 40; i++) { const p = { cells: 1 + (i % 16), q: i % 4, steps: null }, t = F.QUANTIZE[p.q][1]; m.patterns[i] = F.withHits(p, Array.from({ length: Math.ceil((12 * p.cells) / t) }, (_, k) => ({ tick: k * t, inst: (k + i) % 9, acc: k % 4 === 0 }))); }
  m.songs[1] = { rows: [{ pattern: 0 }, { start: 1 }, { pattern: 99 }, { times: 99 }] }; m.songs[3] = { rows: Array.from({ length: 400 }, (_, k) => ({ pattern: k % 56 })) };
  return m;
};

test('RX21: the memory taken apart and put together is the same', () => {
  const m = full(), b = F.build(m), x = F.parse(b); assert.deepEqual(x, m); assert.deepEqual(F.build(x), b);
  const r = Uint8Array.from(F.BULK.message({}, b)); assert.deepEqual(F.BULK.bytesOf(r), b); assert.equal(def.recognise(r), true); assert.equal(r.length, 4 + 2 + 10 + 3510 + 2); assert.deepEqual(F.BULK.ask(), [0xf0, 0x43, 0x20, 0x7e, 0xf7]);
  for (let i = 40; i < 56; i++) m.patterns[i] = F.withHits({ cells: 16, q: 1, steps: null }, [{ tick: 0, inst: 0 }]);
  assert.throws(() => F.build(m), /do not fit/);
});

test('RX21: hits take the quantize that moves them least; the length cuts them', () => {
  const P = F.emptyPattern(), q = (ticks, p = P) => F.withHits(p, ticks.map((tick) => ({ tick, inst: 0 })));
  assert.equal(q([0, 12, 36]).q, 0); assert.equal(q([0, 6]).q, 1); assert.equal(q([0, 16, 32]).q, 2); assert.equal(q([0, 8, 16]).q, 3); assert.equal(q([0, 48], { ...P, q: 3 }).q, 3);
  assert.equal(F.hitsOf(q([0, 100, 188])).length, 3); assert.equal(q([]).steps, null); assert.equal(F.hitsOf({ ...q([0, 96]), cells: 8 }).length, 1);
});

test('RX21: patterns and songs wait, one Send puts them in', () => fast(async () => {
  const e = editor(), { api, g } = e; e.sim.state.bytes = F.build(full());
  const p = await G.patterns.read(api, 'U', 5); G.patterns.keep(api, 'U', 5, p); assert.deepEqual(E.pending(g), []);
  G.patterns.keep(api, 'U', 50, { ...p, length: 192, events: [{ part: 'D', tick: 0, note: NOTES[8], vel: 100, gate: 6 }] });
  const s = G.songs.open(api, 1); assert.deepEqual(s.steps, [{ pattern: 0, a: 1 }, { pattern: 200, a: 1 }, { pattern: 99, a: 1 }, { pattern: 201, a: 99 }]); G.songs.keep(api, 1, s); assert.equal(E.pending(g).length, 1);
  G.songs.keep(api, 0, s); assert.deepEqual(E.pending(g).map((x) => x.label), ['Pattern 50', 'Song 1']);
  assert.equal(G.songs.pattern(api, 99).length, 144, 'a preset without the ROM: silent, its own length');
  assert.deepEqual(await G.batch.send(api), []); const x = F.parse(e.sim.state.bytes); assert.deepEqual(F.hitsOf(x.patterns[50]), [{ tick: 0, inst: 8, acc: true }]); assert.deepEqual(x.songs[0], x.songs[1]);
  assert.deepEqual(F.playOrder([{ pattern: 0 }, { start: 1 }, { pattern: 1 }, { times: 2 }, { pattern: 2 }]), [0, 2, 2, 2, 4]);
}));

test('RX21: presets need the program ROM; their lengths are known without it', async () => {
  const { api } = editor(); assert.equal(G.patterns.open(api, 'P', 10), null); await assert.rejects(G.patterns.read(api, 'P', 10), /Load from firmware/);
  assert.equal(G.patterns.open(api, 'P', 0).length, 48, 'pattern 56 is empty on the unit'); assert.equal(firmware.tables(), null);
});
