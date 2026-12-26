// Twisted Electrons ACID8 MKII: the pattern format, the messages, the editor against its demo unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, gapAfter, waveToTable, tableToWave } from '../js/devices/defs/twisted-electrons-acid8.js';
import * as A from '../js/devices/defs/twisted-electrons-acid8-data.js';
import { simulate, demoPattern } from '../js/devices/defs/twisted-electrons-acid8-sim.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

/** A page context joined to a unit: handle(bytes) -> answers. */
function join(handle) {
  const ears = new Set(), sent = [], say = (raw) => { for (const f of [...ears]) f(Uint8Array.from(raw)); };
  const g = { ctx: { channel: 0 }, objectData: {}, emit() {}, transport: { on: (k, f) => { if (k === 'midi') ears.add(f); return () => ears.delete(f); } }, client: { async send(b) { sent.push([...b]); for (const r of handle(b) || []) say(r); } } };
  return { g, sent, say, api: { g, ctx: g.ctx, data: null }, async all(l) { for (const m of l) await g.client.send(m); } };
}

test('pattern: 21 bytes as the unit keeps them, every setting in its own bits', () => {
  const d = new Uint8Array(21), used = new Uint8Array(21);
  for (const p of T.pattern.params) { const max = p.options ? p.options.length - 1 : p.max, top = p.key.startsWith('pitch') ? 12 : max; d.fill(0); writeParam(d, p, top); assert.equal(readParam(d, p), top, p.key); if (top !== max) continue; for (let i = 0; i < 21; i++) { assert.equal(used[i] & d[i], 0, p.key); used[i] |= d[i]; } }
  assert.ok(used.slice(8).every((b) => b === 255));
  const e = demoPattern(37), f = new Uint8Array(21); for (const [, n, v] of A.patternMessages(e)) assert.ok(A.takePattern(f, n, v));
  assert.deepEqual(f, e); assert.equal(A.patternMessages(e).length, 99);
});
test('Get, one change, Select, Edit and Store of a pattern', async () => {
  const s = simulate(), { g, sent, api, all } = join(s.handle);
  s.state.bank = 1; s.state.slot = 2;
  const d = await T.pattern.fetch(api); assert.deepEqual(d, demoPattern(18)); g.objectData.pattern = d;
  const p = T.pattern.params.find((x) => x.key === 'pitch3'); writeParam(d, p, 12); await all(T.pattern.sendParam(p, 12, d));
  assert.deepEqual(s.state.patterns[18], d); assert.deepEqual(sent.slice(-2), [[0x8f, 99, 0], [0x8f, 2, 12]]);
  const e = await T.pattern.slots.fetch(api, 3, 4); assert.deepEqual(e, demoPattern(52)); assert.equal(T.seen.shown, 52); g.objectData.pattern = e;
  await all(T.pattern.slots.recall(0, 5)); assert.equal(T.seen.moved, true);
  writeParam(e, p, 1); const out = T.pattern.sendParam(p, 1, e); assert.equal(out.sendKey, null); await all(out); // the change goes to the pattern on the page
  assert.deepEqual(s.state.patterns[52], e); assert.deepEqual(s.state.patterns[5], demoPattern(5));
  await all(T.pattern.slots.store(7, 15, g.ctx, e)); assert.deepEqual(s.state.patterns[127], e);
  assert.equal(T.pattern.sendAll.memory, true); await all(T.pattern.sendAll.build(demoPattern(9), g.ctx)); assert.deepEqual(s.state.patterns[127], demoPattern(9));
});
test('a pattern nobody knows the number of: after the unit moved on, nothing is written until Get', async () => {
  const s = simulate(), { g, api, say } = join(s.handle); g.objectData.pattern = await T.pattern.fetch(api); assert.equal(T.seen.shown, null);
  const p = T.pattern.params[0]; assert.equal(T.pattern.sendParam(p, 1, g.objectData.pattern).length, 2);
  say([0x8f, 3, 5]); assert.equal(A.get(g.objectData.pattern, 'pitch', 3), 5); // a step changed on the unit
  say([0x8f, 106, 8]); assert.equal(T.pattern.sendParam(p, 1, g.objectData.pattern).length, 0);
  const was = A.get(g.objectData.pattern, 'pitch', 3); say([0x8f, 3, 1]); assert.equal(A.get(g.objectData.pattern, 'pitch', 3), was);
  await T.pattern.fetch(api); assert.equal(T.seen.shown, 8); assert.equal(T.pattern.sendParam(p, 1, g.objectData.pattern).length, 2);
});
test('chains: read, change, never without a part', async () => {
  const s = simulate(), { api, all } = join(s.handle); T.chosen.chain = 2;
  const d = await T.chain.fetch(api); assert.deepEqual(d, s.state.chains[2]);
  const on = (i) => T.chain.params.find((p) => p.key === `on${i}`); for (const i of [2, 3, 4]) { writeParam(d, on(i), 0); await all(T.chain.sendParam(on(i), 0, d)); }
  writeParam(d, on(8), 1); await all(T.chain.sendParam(on(8), 1, d)); writeParam(d, on(1), 0); await all(T.chain.sendParam(on(1), 0, d)); assert.equal(d[8], 0x80); assert.deepEqual(s.state.chains[2], d);
  writeParam(d, on(8), 0); assert.equal(d[8], 1); assert.deepEqual(A.maskMessages(0x80)[0], [0x8f, 127, 1]);
  T.chosen.chain = 4; const out = T.chain.sendParam(T.chain.params[0], 9, Uint8Array.from([9, 0, 0, 0, 0, 0, 0, 0, 1])); await all(out); assert.equal(s.state.chains[4][0], 9); T.chosen.chain = 0;
});
test('waves: 200 samples there and back, checked, the shape of the pattern put back', async () => {
  const s = simulate(), { g, all } = join(s.handle), w = Uint8Array.from({ length: 200 }, (_, i) => (i * 53) % 255);
  assert.deepEqual(tableToWave(waveToTable(w, 'x')), w);
  await def.wavetables.send(g, waveToTable(w, 'x'), 2); assert.deepEqual(s.state.waves[2], w); assert.deepEqual(tableToWave(await def.wavetables.read(g, 2)), w);
  await all([]); assert.deepEqual(s.state.patterns[0], demoPattern(0));
  const f = { name: '', frameLength: 256, frames: [Float32Array.from({ length: 256 }, (_, i) => Math.sin((2 * Math.PI * i) / 256))] }, x = tableToWave(f); assert.ok(x.every((v, i) => Math.abs(v - 127 - 127 * Math.sin((2 * Math.PI * i) / 200)) < 1.2));
});
test('files: every kind in and out, sent to its own place, damaged ones refused', async () => {
  const s = simulate(), { all } = join(s.handle), p = A.wrap(0, 127, demoPattern(3)), c = A.wrap(1, 4, Uint8Array.from([127, 0, 0, 0, 0, 0, 0, 5, 0x81])), w = A.wrap(2, 3, new Uint8Array(200).fill(254));
  assert.ok([p, c, w].every((m) => m.slice(1, -1).every((b) => b < 128) && def.isOwn(m)));
  assert.deepEqual(def.libraryItems([p, c, w]).map((x) => x.label), ['Bank 8, pattern 16', 'Chain 5', 'User wave 4']);
  for (const m of [p, c, w]) await all(def.rewriteOnSend(m)); assert.deepEqual(s.state.patterns[127], demoPattern(3)); assert.equal(s.state.chains[4][8], 0x81); assert.equal(s.state.waves[3][9], 254);
  assert.equal(def.rewriteOnSend(A.wrap(0, null, demoPattern(3))), null); assert.equal(A.unwrap(A.wrap(0, null, demoPattern(3))).place, null);
  assert.equal(def.isOwn(p.slice(0, -2)), false); assert.equal(def.isOwn(A.wrap(1, 5, c)), false); assert.match(def.skipOnSend([0xf0, 1, 0xf7]), /not a/); assert.match(def.sendQuestion(def.rewriteOnSend(p)).text, /replaces/);
});
test('Play and unit: firmware, MIDI thru, options; pauses', async () => {
  const s = simulate(), { g, api, all } = join(s.handle), d = await T.play.fetch(api); assert.deepEqual([...d], [0, 0, 3, 0, 1]);
  const press = (label) => T.play.actions.find((a) => a.label === label).run({ ...api, data: d, send: (l) => { for (const m of l) g.client.send(m); }, setData: (x) => d.set(x), confirm: async () => true });
  await press('MIDI thru on / off'); assert.equal(d[4], 2); await press('MIDI thru on / off'); assert.equal(d[4], 1); await press('Sync out rate'); await press('Choose MIDI IN channel'); assert.deepEqual(s.state.options, [8, 8, 6, 4]);
  await all([T.play.sendParam(T.play.params[1], 5, d, g.ctx)]); assert.equal(s.state.transpose, 5);
  assert.equal(gapAfter([0x8f, 5, 5]), 30); assert.equal(gapAfter([0x8f, 99, 0]), 0); assert.equal(gapAfter([0x90, 5, 5]), 0);
});
test('complete dump: 137 parts, then the first pattern again', async () => {
  const s = simulate(), { g } = join(s.handle); T.follow(g); const x = T.dumpSpec(g); let parts;
  await x.around(async () => { parts = await x.plan(); for (const p of parts) p.got = await p.read(); });
  assert.equal(parts.length, 137); assert.equal(new Set(parts.map((p) => p.label)).size, 137); assert.deepEqual(A.unwrap(parts[70].got), { kind: 0, place: 70, data: demoPattern(70) }); assert.deepEqual(A.unwrap(parts[136].got).data, s.state.waves[3]); assert.equal(s.state.bank * 16 + s.state.slot, 0);
});
