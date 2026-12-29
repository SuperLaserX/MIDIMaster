// Kawai MP6 (kawai-mp6.js): messages, settings, files, the lists of an opened file and the translator, without the firmware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-mp6.js';
import mp4 from '../js/devices/defs/kawai-mp4.js';
import mp5 from '../js/devices/defs/kawai-mp5.js';
import * as F from '../js/devices/defs/kawai-mp-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [setup, sound] = def.objects, { readFile6, writeFile6 } = def._test, upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (o, k) => o.params.find((p) => p.key === k), look = (p, d) => ({ ...p, ...p.dynamic?.(d) });
const dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const any = (o, r) => { const d = o.init(); for (const p0 of o.params) { const p = look(p0, d); if (!p.hidden) writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d; };
const file = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer });
function bench() {
  const sim = def.simulate(), sent = [], ctx = { channel: 2, data: {} }, api = { ctx, toast() {}, saved: [], files: [], pickFiles: async () => api.files, download: (b, n) => api.saved.push([n, b]), send(l) { for (const m of typeof l[0] === 'number' ? [l] : l) { sent.push(m); sim.handle(m); } }, g: { ctx, emit() {}, setObjectData: (k, d) => { api.data = d; } } }; return { api, sim, sent, ctx };
}
const act = (o, label, api) => o.actions.find((a) => a.label === label).run(api);

test('mp6: every setting is written and read at its own place', () => {
  for (const o of [setup, sound]) { const r = dice(3), keys = new Set(); for (const p0 of o.params) { assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); const d = o.init(), p = look(p0, d); for (let i = 0; i < 6; i++) { const v = p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} = ${v}`); assert.ok(d.every((x) => x < 128), p.key); } } }
});
test('mp6: a zone shows the settings its sound has', () => {
  const d = setup.init(), shown = (k) => !look(by(setup, k), d).hidden, set = (k, v) => writeParam(d, by(setup, k), v);
  assert.deepEqual(['z1.voicing', 'z1.keyOffDelay', 'z1.bar1', 'z1.click', 'z1.ampOn'].map(shown), [true, false, false, false, true]); set('z1.tone', 32); assert.deepEqual(['z1.voicing', 'z1.keyOffDelay', 'z1.keyOff'].map(shown), [false, true, true]); assert.equal(look(by(setup, 'z1.keyOff'), d).label, 'Key-off noise');
  set('z1.tone', 84); assert.deepEqual(['z1.bar1', 'z1.perc', 'z1.click', 'z1.keyOff'].map(shown), [true, true, true, false]); assert.equal(by(setup, 'z2.bar1'), undefined); set('z2.tone', 66); assert.ok(shown('z2.click')); set('z1.mode', 2); assert.ok(!shown('z1.bar1') && shown('z1.out.channel'));
});
test('mp6: messages; a setup of the MP5 is not one of the MP6', () => {
  const d = any(setup, dice(9)), [a, b, c, m] = setup.sendAll.build(d, { channel: 4 }), i = F.PANEL.mp6.indexOf(d[84] * 128 + d[85]); assert.deepEqual([a, b, c], [[0xb4, 0, 0], [0xb4, 32, i >> 7], [0xc4, i & 127]]); assert.equal(m.length, 535); assert.deepEqual(m.slice(0, 6), [0xf0, 0x40, 4, 0x20, 0, 0x0e]); assert.deepEqual(setup.receive(m), d); assert.deepEqual(setup.fromSyx([m]), d);
  const five = mp5.objects[0].toSyx(mp5.objects[0].init(), {}); assert.ok(mp5.recognise(five) && !def.recognise(five) && def.recognise(m) && !mp5.recognise(m)); assert.ok(def.skipOnSend(five)); assert.ok(F.buildAll('mp5', upTo(256).map(() => mp5.objects[0].init())).every((x) => def.skipOnSend(x))); assert.equal(def.skipOnSend(m), null); assert.equal(def.tidySend([m], { channel: 7 })[0][2], 7);
  const p = (k) => setup.sendParam(by(setup, k), 0, d, { channel: 0 }); assert.equal(p('z1.tone').length, 4); assert.equal(p('z1.volume').length, 1); assert.equal(p('tempo').length, 0);
});
test('mp6: files both ways', () => {
  const r = dice(2), setups = upTo(256).map((i) => { const d = F.putName(any(setup, r), `N ${i}`); d[80] = i; return d; }), sounds = upTo(256).map(() => any(sound, r));
  assert.deepEqual(readFile6(writeFile6(6, [setups[3]])), { what: 6, setups: [setups[3]] }); assert.deepEqual(readFile6(writeFile6(3, setups)).setups, setups); assert.deepEqual(readFile6(writeFile6(2, sounds)).sounds, sounds);
  const back = new Uint8Array(16 + 0x30000); back.set(writeFile6(4, [setups[0]]).slice(0, 16)); setups.forEach((d, i) => { const k = Math.min(2, Math.floor(i / 80)); back.set(d, 16 + k * 0x10000 + (i - k * 80) * 528); }); sounds.forEach((d, i) => back.set(d, 16 + (i >> 7) * 0x10000 + 80 * 528 + (i & 127) * 76)); assert.deepEqual(readFile6(back), { what: 4, setups, sounds });
  const bad = writeFile6(6, [setups[3]]); bad[9] = 0x37; assert.equal(readFile6(bad), null); assert.equal(readFile6(writeFile6(3, setups).slice(0, 5000)), null); assert.equal(readFile6(writeFile6(1, [new Uint8Array(167)])), null, 'system settings'); assert.equal(def.readFile('x', writeFile6(3, setups)).length, 256); assert.equal(def.files[0].patches(back).length, 512);
  assert.ok(def.readFile('x', writeFile6(3, setups)).every((x) => x.data.every((v) => v < 128)));
});
test('mp6: an opened file: its list, one setup and one sound replaced, the others as they were', async () => {
  const r = dice(4), { api, sent, ctx } = bench(), setups = upTo(256).map((i) => { const d = F.putName(any(setup, r), `N ${i}`); d[80] = i; return d; }), sounds = upTo(256).map((i) => { const d = any(sound, r); d.set([0, i & 127], 8); return d; });
  for (const [o, what, list] of [[setup, 3, setups], [sound, 2, sounds]]) {
    const s = o.slots; assert.equal(s.writable(0, ctx), false); assert.throws(() => s.store(0, 0, ctx, o.init()), /Open a file/); api.files = [file(writeFile6(what, list), 'A.km')]; await act(o, 'Open file', api); assert.equal(s.names(7, ctx).length, 32); assert.ok(s.writable(7, ctx)); assert.match(s.storeQuestion(6, 5, ctx), /not changed/);
    sent.length = 0; const got = await s.fetch(api, 6, 5); assert.deepEqual(sent, [[0xb2, 0, 0], [0xb2, 32, o === setup ? 3 : 1], [0xc2, 69]]); assert.ok(got.every((v) => v < 128)); if (o === sound) assert.equal(got[8] * 128 + got[9], F.PANEL.mp6[197]);
    const d = any(o, r); assert.deepEqual(s.store(6, 5, ctx, d), []); await act(o, o === setup ? 'Save all setups' : 'Save all sounds', api); const [, bytes] = api.saved.pop(), l = readFile6(bytes)[o === setup ? 'setups' : 'sounds']; l.forEach((x, i) => { if (i !== 197) assert.deepEqual(x, list[i]); }); const want = d.slice(); if (o === setup) want[80] = 197; else want.set(list[197].slice(8, 10), 8); assert.deepEqual(l[197], want);
  }
  api.data = setups[200]; await act(setup, 'Save file', api); const [name, one] = api.saved.pop(); assert.equal(name, 'N 200.km6'); api.files = [file(one, name)]; await act(setup, 'Open file', api); assert.equal(F.nameOf(api.data), 'N 200');
  api.data = sounds[7]; await act(sound, 'Save file', api); api.files = [file(api.saved.pop()[1], 'x.km5')]; await act(sound, 'Open file', api); assert.deepEqual(api.data.slice(1, 75), sounds[7].slice(1, 75).map((v, i) => (i + 1 === 7 ? 127 : i + 1 === 14 ? 1 : v)));
  api.files = [file(one, 'x.km6')]; await assert.rejects(act(sound, 'Open file', api), /holds no sounds/);
});
test('mp6: translator, also to and from the MP5 and MP4', () => {
  for (let i = 0; i < 20; i++) for (const o of [setup, sound]) { const d = any(o, dice(i)), c = o.toCommon(d); JSON.stringify(c); assert.deepEqual(o.fromCommon(c).data, d); }
  const tone = (o, d, z) => F.toneName(o === setup ? 'mp6' : o === mp5.objects[0] ? 'mp5' : 'mp4', readParam(d, by(o, `z${z}.tone`)));
  for (let i = 0; i < 20; i++) for (const other of [mp5.objects[0], mp4.objects[0]]) { const d = any(other, dice(i)), six = setup.fromCommon(other.toCommon(d)), back = other.fromCommon(setup.toCommon(six.data)); assert.equal(six.data.length, 528); assert.equal(back.data.length, 432); assert.ok([...six.data, ...back.data].every((v) => v < 128)); assert.equal(F.nameOf(six.data), F.nameOf(d)); for (const k of ['z1.volume', 'z2.pan', 'z3.low', 'z4.out.channel', 'z1.on']) assert.equal(readParam(six.data, by(setup, k)), readParam(d, by(other, k)), k); for (const z of [1, 2, 3, 4]) if (tone(other, d, z) === 'Concert Grand') assert.equal(tone(setup, six.data, z), 'Concert Grand'); }
  const d = setup.init(); writeParam(d, by(setup, 'z1.ampOn'), 1); writeParam(d, by(setup, 'z1.tone'), 84); const five = mp5.objects[0].fromCommon(setup.toCommon(d)); assert.ok(five.report.dropped.includes('Amp simulator')); assert.equal(tone(mp5.objects[0], five.data, 1), "16' Drawbar");
  const s5 = mp5.objects[1], x = s5.init(), six = sound.fromCommon(s5.toCommon(x)); assert.equal(six.data.length, 76); assert.equal(sound.name(six.data), s5.name(x)); assert.equal(s5.fromCommon(sound.toCommon(six.data)).data.length, 52);
  const c = { model: 1, name: 'Other', parts: [{ on: true, name: 'Rock Organ', low: 0, high: 59, level: 0.5 }], effects: {} }; assert.equal(readParam(setup.fromCommon(c).data, by(setup, 'z1.tone')), 81);
});
test('mp6: demo unit', () => { const { api, sim } = bench(); api.send(setup.slots.recall(0, 2, api.ctx)); assert.equal(F.nameOf(sim.now()), 'Demo Organ'); const d = any(setup, dice(8)); api.send(setup.sendAll.build(d, api.ctx)); assert.deepEqual(sim.now(), d); });
