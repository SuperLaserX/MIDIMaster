// The Yamaha RX5 editor: format, simulator, pages, translators. Against the unit's own OS: yamaha-rx5-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-rx5.js';
import * as F from '../js/devices/defs/yamaha-rx5-format.js';
import { writeParam } from '../js/core/model/memmap.js';

const obj = (key) => def.objects.find((o) => o.key === key), { R, E } = T, ctx0 = { deviceId: 2 }, h = (tick, inst, more) => ({ tick, inst, ...F.HIT, ...more });
function editor(sim = def.simulate()) {
  sim.state.device = 2;
  const said = [], asked = [], g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b) => { const [r] = sim.handle(b); if (!r) throw new Error('no reply'); return { raw: Uint8Array.from(r) }; }, send: async (b) => { sim.handle(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 2 }, e = { g, ctx, said, asked, sim, yes: true };
  e.api = { g, ctx, confirm: async (t, x) => { asked.push(`${t}: ${x}`); return e.yes; }, toast: (t) => said.push(t), refresh() {} };
  return e;
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const full = () => {
  const m = F.empty();
  for (let i = 0; i < 100; i += 3) m.patterns[i] = F.withHits({ beats: 1 + (i % 9), unit: i % 8, bars: 1 + (i % 4), data: null }, Array.from({ length: 1 + (i % 17) }, (_, k) => h((k * 7) % 48, (k * 5 + i) % 64, k % 5 === 4 ? { damp: 1 } : { level: (k * 13) % 63 - 31, pitch: k % 3 ? (k * 97) % 1201 - 600 : 0, attack: k % 4 ? k - 63 : 0, decay: k % 2 ? 63 - k : 0, rev: k % 2 })));
  m.songs[0] = { name: 'FULL', tempo: 250, rows: [{ mark: 'A1' }, { start: 1 }, { pattern: 3 }, { times: 99 }, { tempo: 0, beats: 0, down: true }, { tempo: 99, beats: 16, down: false }, { volume: 31, down: true }, { volume: 1, down: false }, { pattern: 99 }] };
  m.songs[19] = { name: '', tempo: 0, rows: [{ pattern: 0 }] };
  return m;
};

test('RX5: the memory taken apart and put together is the same; the message has its id once', () => {
  const m = full(), b = F.build(m), x = F.parse(F.build(m));
  b[F.CHAIN_AT + 8] = 19; b[F.CHAIN_AT + 98] = 0x41; b[F.CHAIN_AT + 98 + 8] = 0;
  assert.deepEqual(F.build(x), F.build(m)); assert.deepEqual(x.songs, m.songs); assert.deepEqual(x.patterns.filter((p) => p.data), m.patterns.filter((p) => p.data));
  const r = F.BULK.message(ctx0, b); assert.equal(r.length, 32810); assert.deepEqual(F.BULK.bytesOf(r), b); assert.equal(def.recognise(Uint8Array.from(r)), true); assert.equal(def.isOwn(r), true);
  assert.equal(String.fromCharCode(...r).split('LM  8512  ').length, 2); assert.deepEqual(F.BULK.ask(ctx0), [0xf0, 0x43, 0x22, 0x7e, 0xf7]);
  const bad = [...r]; bad[20000] ^= 1; assert.equal(F.BULK.bytesOf(bad), null); assert.match(def.describe(Uint8Array.from(bad)), /damaged/);
  b.fill(1, F.CHAIN_AT + 8, F.CHAIN_AT + 98); assert.throws(() => F.BULK.message(ctx0, b), /chains do not fit/);
  m.patterns.forEach((_p, i) => { m.patterns[i] = F.withHits({ ...F.emptyPattern(), bars: 2 }, Array.from({ length: 90 }, (_, k) => h(k * 2, k % 16))); });
  assert.throws(() => F.build(m), /do not fit/);
});

test('RX5: the order of a song: repeats inside repeats, an end without a start', () => {
  const p = (pattern) => ({ pattern }), S = { start: 1 };
  assert.deepEqual(F.playOrder([S, p(0), { times: 3 }, p(1)]), [1, 1, 1, 1, 3]);
  assert.deepEqual(F.playOrder([p(0), { times: 2 }, p(1)]), [0, 2]);
  assert.deepEqual(F.playOrder([S, S, p(0), { times: 2 }, p(1), { times: 2 }]), [2, 2, 2, 4, 2, 2, 2, 4, 2, 2, 2, 4]);
});

test('RX5: a hit keeps its level, pitch, attack, decay, reverse and damp through the Pattern page', () => fast(async () => {
  const e = editor(), { api, g } = e, G = def.groove; e.sim.state.bytes = F.build(full());
  for (const i of [3, 16, 33, 48]) { const p = await G.patterns.read(api, 'U', i); G.patterns.keep(api, 'U', i, p); }
  assert.deepEqual(E.pending(g), [], 'opened and kept: no change');
  const p = G.patterns.open(api, 'U', 1); assert.equal(p.events.length, 0);
  G.patterns.keep(api, 'U', 1, { ...p, length: 192, events: [{ part: 'D', tick: 5, note: F.NOTES[2], vel: 126, pitch: -590, rev: 1, gate: 1 }, { part: 'D', tick: 190, note: F.NOTES[63], vel: 64, damp: 1, attack: 5, gate: 1 }] });
  assert.deepEqual(F.hitsOf(R.item(E.stateOf(g), 'patterns', 1)), [h(5, 2, { level: 31, pitch: -590, rev: 1 }), h(190, 63, { damp: 1 })]);
}));

test('RX5: Send says when to turn the page, puts all edits in and keeps what changed on the unit', () => fast(async () => {
  const e = editor(), { api, g } = e, G = def.groove; e.sim.state.bytes = F.build(full());
  const s = await G.songs.read(api, 0); assert.match(e.asked[0], /then 10\. The display shows "Transmit Bulk \?"/);
  G.songs.keep(api, 0, s); assert.deepEqual(E.pending(g), []); assert.equal(G.songs.tempo(api, 0, s), 250);
  s.steps.push({ pattern: 202, a: -12, b: 4 }, { pattern: 200, a: 1, b: 0 }); G.songs.keep(api, 0, s); G.songs.setTempo(api, 0, 90);
  const V = obj('voice'), d = await V.fetch(api); g.setObjectData('voice', d); V.warning(e.ctx); writeParam(g.objectData.voice, V.params[1], -120);
  const C = obj('chain'); g.setObjectData('chain', await C.fetch(api)); C.warning(e.ctx); C.nameField.set(g.objectData.chain, 'live set'); g.objectData.chain[8] = 19;
  const now = F.parse(e.sim.state.bytes); now.patterns[50] = F.withHits(F.emptyPattern(), [h(0, 1)]); e.sim.state.bytes = F.build(now);
  assert.deepEqual(E.pending(g).map((x) => x.key), ['voice:0', 'chain:0', 'songs:0']);
  e.asked.length = 0; assert.deepEqual(await G.batch.send(api), []);
  assert.equal(e.asked.length, 3); assert.match(e.asked[0], /Transmit Bulk/); assert.match(e.asked[1], /Receive Bulk/); assert.match(e.asked[2], /reading back.*Transmit Bulk/);
  const x = F.parse(e.sim.state.bytes); assert.equal(x.songs[0].tempo, 90); assert.deepEqual(x.songs[0].rows.slice(-2), [{ tempo: 12, beats: 4, down: true }, { start: 1 }]); assert.equal(F.hitsOf(x.patterns[50]).length, 1);
  assert.equal(E.part(e.sim.state.bytes, 'voice', 0)[0], 0x42); assert.equal(E.part(e.sim.state.bytes, 'voice', 0)[1], 0); assert.equal(C.name(E.part(e.sim.state.bytes, 'chain', 0)), 'live set'); assert.deepEqual(E.pending(g), []);
  e.yes = false; await assert.rejects(E.read(api), (err) => err.cancelled);
}));

test('RX5: every setting of the voice, copies and chain pages writes its own bytes', () => {
  for (const [key, free] of [['voice', [10]], ['copies', [12, 13, 14, 15, 16]], ['chain', [0, 1, 2, 3, 4, 5, 6, 7]]]) {
    const o = obj(key), seen = new Set(o.params.flatMap((p) => p.covers ?? [p.offset]));
    assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !seen.has(i)), free, key);
    for (const p of o.params) for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) { const d = Uint8Array.from(o.init()); writeParam(d, p, v); assert.equal(p.get ? p.get(d) : d[p.offset], v, `${key} ${p.label}`); }
  }
});

test('RX5: library files give the memory and its 64 voices; a voice of another unit gives its envelope', () => {
  const b = F.build(full()), items = def.libraryItems([Uint8Array.from(F.BULK.message(ctx0, b))]);
  assert.equal(items.length, 65); assert.match(items[0].name, /34 patterns, 2 songs/); assert.equal(items[1].name, 'BD 1');
  const V = obj('voice'), d = Uint8Array.from([0x02, 0, 9, 20, 30, 40, 50, 60, 5, 0xbc, 0, 20]);
  assert.deepEqual(V.fromCommon(V.toCommon(d), F.plainVoice()).data, d);
  const c = V.toCommon(d); delete c.extra; const r = V.fromCommon(c, F.plainVoice()); assert.deepEqual([...r.data.slice(1, 7)], [0, 9, 20, 30, 60, 50]); assert.equal(r.data[11], 20); assert.match(r.report.dropped.join(), /Wave/);
});
