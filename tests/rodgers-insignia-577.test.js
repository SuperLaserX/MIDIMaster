// Rodgers Insignia 557 and 577 (docs/devices/rodgers-insignia-577.md) against the MIDI pages of their user's guide.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import big from '../js/devices/defs/rodgers-insignia-577.js';
import small from '../js/devices/defs/rodgers-insignia-557.js';
import * as R from '../js/devices/defs/rodgers-insignia-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const DEFS = [['577', big], ['557', small]], stops = (def) => def.objects[0], par = (def, k) => stops(def).params.find((p) => p.key === k);

test('bits of the stops as the guide lists them', () => {
  const set = (def, k, v = 1) => { const d = new Uint8Array(R.SIZE); writeParam(d, par(def, k), v); return [...d.keys()].flatMap((b) => [0, 1, 2, 3, 4, 5, 6].filter((i) => (d[b] >> i) & 1).map((i) => `${b}.${i}`)).join(); };
  for (const [k, v, at] of [['bourdon16', 1, '0.2'], ['bourdon16', 2, '0.1'], ['gedackt8', 2, '1.1'], ['mixture', 1, '2.6'], ['clarion4', 1, '3.6'], ['krummhorn', 1, '3.4'], ['chimes', 1, '4.1'], ['geigen8', 1, '9.1'], ['geigen8', 2, '8.0'], ['swBourdon8', 1, '8.4'], ['celeste', 1, '8.2'], ['celeste', 2, '9.0'], ['pleinjeu', 2, '10.1'], ['basson16', 1, '10.6'], ['reed8', 1, '11.2'], ['reed8', 2, '11.1'], ['subbass16', 1, '21.4'], ['pdOctave8', 1, '22.2'], ['pdGedackt8', 2, '24.3'], ['choral4', 1, '22.6']]) for (const [, def] of DEFS) assert.equal(set(def, k, v), at, k);
  assert.deepEqual([set(big, 'pdPrincipal16', 1), set(big, 'pdPrincipal16', 2), set(small, 'pdPrincipal16'), set(big, 'posaune16', 1), set(big, 'posaune16', 2), set(big, 'posaune16', 3), set(small, 'posaune16'), set(big, 'quint', 2)], ['21.3', '21.5', '21.5', '24.0', '24.1', '24.2', '24.2', '2.2']);
  for (const [kind] of DEFS) { const l = R.stopsOf(kind).flatMap((s) => s.choices.map(([b, i]) => `${b}.${i}`)); assert.equal(new Set(l).size, l.length); }
});

test('messages: only the bytes of a changed stop go; other bits stay', () => {
  const d = new Uint8Array(R.SIZE).fill(0); d[1] = 0x08; writeParam(d, par(big, 'octave4'), 1); const m = stops(big).sendParam(par(big, 'octave4'), 1, d, {});
  assert.deepEqual(m.slice(0, 8), [0xf0, 0x41, 0x10, 0x30, 0x12, 1, 1, 0x28]); assert.equal((m.slice(5, -1).reduce((a, b) => a + b)) & 127, 0); assert.equal(m.length, 10);
  const wide = stops(big).sendParam(par(big, 'pdGedackt8'), 2, d, {}); assert.equal(wide[6], 22); assert.equal(wide.length, 12); assert.equal(R.buildStops({}, d).length, 7 + 35 + 2);
  assert.equal(R.parse(m.map((v, i) => (i === 7 ? 0 : v))), null); assert.equal(readParam(stops(big).receive(m, new Uint8Array(R.SIZE)), par(big, 'octave4')), 1);
  const dump = [0xf0, 0x41, 0x10, 0x30, 0x12, 3, 1, 4, 5, 0x73, 0xf7]; assert.equal(big.libraryItems([dump])[0].label, 'Memory M2, all pistons');
});

test('orchestral voices', () => {
  assert.deepEqual(Object.values(R.VOICES['577']).map((l) => l.length), [16, 14, 10]); assert.deepEqual(Object.values(R.VOICES['557']).map((l) => l.length), [10, 12, 10]);
  const o = big.objects[1], p = o.params.find((x) => x.key === 'swellVoice'), out = p.send(5, {}); assert.deepEqual(out.slice(0, 6), [[0xbc, 99, 80], [0xbc, 98, 0], [0xbc, 6, 73], [0xbc, 100, 127], [0xbc, 101, 127], [0xbc, 99, 81]]); assert.deepEqual(out[7], [0xbc, 6, 2]);
  let d = o.init(); for (const m of out) d = o.receive(m, d, {}) ?? d; assert.equal(readParam(d, p), 5); d = o.receive([0xbd, 7, 90], d, {}); assert.equal(readParam(d, o.params.find((x) => x.key === 'pedalVolume')), 90);
});

test('demo organ: read, piston, all stops off', async () => {
  for (const [kind, def] of DEFS) {
    const sim = def.simulate(), on = new Set(), emit = (l) => { for (const m of l ?? []) for (const f of [...on]) f(Uint8Array.from(m)); }, sent = [], ctx = { data: {} }, send = (m) => { sent.push(m); setTimeout(() => emit(sim.handle(m)), 0); };
    const api = { ctx, send, g: { transport: { sim, on: (_e, f) => { on.add(f); return () => on.delete(f); } } } }, s = stops(def);
    assert.deepEqual([...await s.fetch(api)], [...sim.mem.stops]); assert.deepEqual(sent, [[0xfa], [0xfc]]); const last = s.slots.banks.length - 1; assert.equal(last, kind === '577' ? 3 : 1);
    sim.mem.pistons[8 * last + 7][20] = 5; const d = await s.slots.fetch(api, last, 7); assert.equal(d[20], 5); assert.equal(on.size, 0);
    let out = null; await s.actions[0].run({ ctx, data: d, setData: (x) => { out = x; }, send: (m) => sim.handle(m) }); assert.equal(out.reduce((a, b) => a + b), 5); assert.deepEqual([...sim.mem.stops], [...out]);
  }
});
