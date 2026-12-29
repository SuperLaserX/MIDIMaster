// Kawai MP10 (kawai-mp10.js): settings, messages, files, the lists of an opened file and the translator, without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-mp10.js';
import * as F from '../js/devices/defs/kawai-mp10-data.js';

const [setup, sound] = def.objects, panel = def.variant({ mp10Panel: true }), upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) }), put = (o, d, k, v) => { by(o, k).set(d, v); return d; };
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) p.set(d, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer });
function bench(p = false) {
  const sim = def._test.simulate(p), sent = [], ctx = { channel: 0, data: {} }, api = { ctx, toast() {}, saved: [], files: [], pickFiles: async () => api.files, download: (b, n) => api.saved.push([n, b]), send(l) { for (const m of typeof l[0] === 'number' ? [l] : l) { sent.push(m); sim.handle(m); } }, g: { ctx, emit() {}, setObjectData: (k, d) => { api.data = d; } } };
  return { api, sim, sent, ctx };
}
const act = (o, label, api) => o.actions.find((a) => a.label === label).run(api);

test('mp10: every setting is written and read at its own place', () => {
  for (const o of [setup, sound]) { const r = dice(3), keys = new Set(); for (const p0 of o.params) { assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); const d = o.init(), p = look(p0, d); for (let i = 0; i < 6; i++) { const v = p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1); p.set(d, v); assert.equal(p.get(d), v, `${p.key} = ${v}`); assert.equal(d.length, o.size); assert.ok(d.every((x) => x < 128), p.key); } } }
});
test('mp10: effects, amp and reverb start with the values of their type; knob values follow', () => {
  const d = setup.init(); put(setup, d, 'p.fxType', 6); assert.deepEqual(['p.fxWet', 'p.fxOne', 'p.fxTwo'].map((k) => by(setup, k).get(d)), [40, 48, 80]); assert.equal(look(by(setup, 'p.fxOne'), d).label, 'EFX delay time'); put(setup, d, 'p.fxType', 13); assert.ok(look(by(setup, 'p.fxTwo'), d).hidden);
  put(setup, d, 'reverbType', 0); assert.deepEqual([...d.slice(24, 27)], [0, 64, 30]); assert.equal(look(by(setup, 'reverbTime'), d).format(127), '8.00 s'); put(setup, d, 'e.ampType', 1); assert.equal(by(setup, 'e.ampLevel').get(d), 80);
  put(setup, d, 'p.knob0', 47); put(setup, d, 'p.volume', 33); assert.equal(d[50 + 101], 33); put(setup, d, 's.tone', 24); assert.equal(F.nameOf(d.slice(314)), 'Vibraphone');
  const x = sound.init(), shown = (k) => !look(by(sound, k), x).hidden; assert.deepEqual(['voicing', 'ampType', 'sweep'].map(shown), [true, false, false]); put(sound, x, 'tone', 9); assert.deepEqual(['voicing', 'ampType', 'sweep', 'fyType'].map(shown), [false, true, false, true]); put(sound, x, 'tone', 20); assert.deepEqual(['voicing', 'ampType', 'sweep'].map(shown), [false, false, true]);
});
test('mp10: Receive Mode "Section": live settings only, on the channel of each section', () => {
  const d = setup.init(), c = { channel: 14 }, m = (k, v) => [...setup.sendParam(by(setup, k), v, put(setup, d, k, v), c)];
  assert.deepEqual(m('p.volume', 5), [[0xbe, 7, 5]]); assert.deepEqual(m('e.cutoff', 5), [[0xbf, 74, 5]]); assert.deepEqual(m('s.fine', 5), [[0xb0, 101, 0], [0xb0, 100, 1], [0xb0, 6, 5], [0xb0, 101, 127], [0xb0, 100, 127]]); assert.deepEqual(m('p.touch', 1), []); assert.deepEqual(m('m.volume', 1), []); assert.deepEqual(m('s.tone', 25)[0], [0xc0, 7]);
  assert.equal(setup.slots.recall, undefined); assert.deepEqual(sound.slots.recall(1, 3, { channel: 0 }), [[0xc1, 3]]); assert.equal(sound.sendAll.memory, false);
  const { api, sim } = bench(), x = any(setup, dice(8)); for (const s of ['p.', 'e.', 's.']) put(setup, x, `${s}on`, 1); api.send(setup.sendAll.build(x, api.ctx)); for (const p of setup.params.filter((q) => q.live)) assert.equal(p.get(sim.now()), p.get(x), p.key);
});
test('mp10: Receive Mode "Panel": choosing only', () => {
  const [s, x] = panel.objects; assert.equal(s.notLive, true); assert.equal(s.sendParam, undefined); assert.equal(s.sendAll, undefined); assert.equal(x.sendAll, undefined); assert.deepEqual(s.slots.recall(25, 5, { channel: 3 }), [[0xb3, 0, 1], [0xb3, 32, 25], [0xc3, 5]]); assert.deepEqual(x.slots.recall(2, 8, { channel: 3 }), [[0xb3, 0, 0], [0xb3, 32, 2], [0xc3, 8]]);
  const { api, sim } = bench(true); api.send(s.slots.recall(0, 2, api.ctx)); assert.equal(F.nameOf(sim.now()), 'Demo Pno+Str'); assert.equal(def.variant({}), null); assert.equal(def.variant(undefined), null); assert.equal(s.slots.slotLabel(25, 5), 'Z-6');
});
test('mp10: files both ways', () => {
  const r = dice(2), setups = upTo(156).map((i) => F.putName(any(setup, r), `N ${i}`)), sounds = upTo(27).map((i) => F.putTone(any(sound, r), 0, i)), { readFile, writeFile } = F;
  assert.deepEqual(readFile(writeFile(6, [setups[3]])), { what: 6, setups: [setups[3]] }); assert.equal(writeFile(3, setups).length, 0x18610); assert.deepEqual(readFile(writeFile(3, setups)).setups, setups); assert.equal(writeFile(2, sounds).length, 0xf40); assert.deepEqual(readFile(writeFile(2, sounds)).sounds, sounds);
  const back = new Uint8Array(16 + 0x20000); back.set(writeFile(4, [setups[0]]).slice(0, 16)); setups.forEach((d, i) => back.set(d, 16 + (i > 77 ? 0x10000 : 0) + (i % 78) * 640)); sounds.forEach((d, i) => back.set(d, 16 + 0xc300 + i * 144)); assert.deepEqual(readFile(back), { what: 4, setups, sounds });
  for (const x of sounds) { x[14] = 1; assert.deepEqual(readFile(writeFile(5, [F.soundAsSetup(x)])).sounds[0], x); }
  const bad = writeFile(6, [setups[3]]); bad[9] = 0x37; assert.equal(readFile(bad), null); assert.equal(readFile(writeFile(3, setups).slice(0, 5000)), null); assert.equal(readFile(writeFile(1, [new Uint8Array(432)])), null, 'system settings'); assert.equal(def.files[0].patches(back).length, 183); assert.equal(def.readFile('x', new Uint8Array(700)), null);
});
test('mp10: an opened file: its list, one setup and one sound replaced, the others as they were', async () => {
  const r = dice(4), setups = upTo(156).map((i) => { const d = F.putName(any(setup, r), `N ${i}`); d.set([i % 7, i % 6], 34); return d; }), sounds = upTo(27).map((i) => F.putTone(any(sound, r), 0, i)), { api, ctx } = bench();
  for (const [o, what, list, b, i, n] of [[setup, 3, setups, 6, 5, 41], [sound, 2, sounds, 1, 4, 13]]) {
    const s = o.slots; assert.equal(s.writable(0, ctx), false); assert.throws(() => s.store(0, 0, ctx, o.init()), /Open a file/); api.files = [file(F.writeFile(what, list), 'A.km')]; await act(o, 'Open file', api); assert.equal(s.names(0, ctx).length, s.count); assert.match(s.storeQuestion(b, i, ctx), /not changed/); assert.deepEqual(await s.fetch(api, b, i), list[n]);
    const d = any(o, r); assert.deepEqual(s.store(b, i, ctx, d), []); await act(o, o === setup ? 'Save all setups' : 'Save all sounds', api); const l = F.readFile(api.saved.pop()[1])[o === setup ? 'setups' : 'sounds']; l.forEach((x, k) => { if (k !== n) assert.deepEqual(x, list[k]); });
    const want = d.slice(); if (o === setup) want.set(list[n].slice(34, 36), 34); else want.set(list[n].slice(0, 17), 0); assert.deepEqual(l[n], want);
  }
  api.data = setups[100]; await act(setup, 'Save file', api); const [name, one] = api.saved.pop(); assert.equal(name, 'N 100.km6'); api.files = [file(one, name)]; await assert.rejects(act(sound, 'Open file', api), /holds no sounds/); await act(setup, 'Open file', api); assert.deepEqual(api.data, setups[100]);
});
test('mp10: translator', () => {
  for (let i = 0; i < 20; i++) for (const o of [setup, sound]) { const d = any(o, dice(i)), c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.deepEqual(Uint8Array.from(o.fromCommon(c).data), d); delete c.extra; assert.ok([...o.fromCommon(c).data].every((v) => v < 128)); }
  const c = { model: 1, name: 'Other', parts: [{ on: true, name: 'Tine EP 2', low: 0, high: 59, level: 0.5 }, { on: true, name: 'Vibraphone', low: 60, high: 127, transpose: 12 }], effects: { reverb: { type: 'Hall 2', level: 0.5 } } }, d = setup.fromCommon(c).data, v = (k) => by(setup, k).get(d);
  assert.deepEqual(['p.on', 'e.on', 'e.tone', 'e.split', 's.on', 's.tone', 's.split', 's.octave', 'splitKey', 'reverbType'].map(v), [0, 1, 10, 1, 1, 24, 2, 65, 60, 1]);
});
