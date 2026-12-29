// Siel DK-80: the program and sequencer formats, the messages, the editor against its demo unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk80.js';
import * as D from '../js/devices/defs/siel-dk80-data.js';
import { simulate, demoProgram } from '../js/devices/defs/siel-dk80-sim.js';
import { toNotes, fromNotes, toSmf, importSmf } from '../js/devices/defs/siel-dk80-sequence-view.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2 }, valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const noise = (seed) => { let x = seed; return Uint8Array.from({ length: 36 }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); };
function unit() {
  const s = simulate(), sent = [], put = (l) => { for (const m of l) { sent.push([...m]); s.handle(Uint8Array.from(m)); } };
  const api = { ctx, send: put, async request(b, match, decode) { sent.push([...b]); const r = s.handle(b)?.find(match); if (!r) throw new Error('No reply'); return decode(r); }, toast() {}, confirm: async () => false };
  return { s, sent, put, api };
}

test('every setting has its own place and takes all its values', () => {
  assert.equal(D.PARAMS.length, 83); assert.equal(new Set(D.PARAMS.map((p) => p.key)).size, 83);
  for (const p of D.PARAMS) {
    const d = D.initProgram(); if (p.visible) D.BY_KEY.get(`${p.key[0]}62`).set(d, /6[4-7]$/.test(p.key) ? 1 : 2);
    for (const v of valuesOf(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
    if (p.num === 62 || p.num === 63) continue;
    const was = D.PARAMS.filter((q) => q !== p).map((q) => q.get(d)); writeParam(d, p, valuesOf(p)[0]); assert.deepEqual(D.PARAMS.filter((q) => q !== p).map((q) => q.get(d)), was, `${p.key} changes nothing else`);
  }
});
test('controller numbers, and the voice before each one', () => {
  const cc = (k) => D.ccOf(D.BY_KEY.get(k).num);
  assert.deepEqual(['a11', 'a18', 'p21', 'a31', 'a37', 'a41', 'a46', 'a51', 'a55', 'a61', 'a67', 'a71', 'a75', 'a81', 'a82'].map(cc), [21, 28, 29, 32, 38, 39, 44, 45, 49, 50, 56, 57, 61, 62, 63]);
  assert.equal(new Set(D.PARAMS.map((p) => `${p.voice}:${D.ccOf(p.num)}`)).size, 83);
  const d = D.initProgram(), p = D.BY_KEY.get('b71'); p.set(d, 99); assert.deepEqual(T.program.sendParam(p, 99, d, ctx).map((m) => [...m]), [[0xb2, 68, 127], [0xb2, 57, 99]]);
});
test('messages: programs and sequencer both ways, other lengths are not ours', () => {
  const d = noise(5), m = D.programMessage(47, d); assert.equal(m.length, 78); assert.ok(D.isProgram(m)); assert.deepEqual(D.programOf(m), d);
  const q = Uint8Array.from({ length: D.SEQ_SIZE }, (_, i) => (i * 7) & 255), n = D.sequenceMessage(q); assert.equal(n.length, 2760); assert.ok(D.isSequence(n)); assert.deepEqual(D.sequenceOf(n), q);
  assert.equal(n[5] | (n[6] << 4), q.at(-1)); // the unit starts with the last byte
  assert.equal(def.skipOnSend(m), null); assert.equal(def.skipOnSend(n), null); assert.match(def.skipOnSend(D.programMessage(5, d)), /factory/);
  for (const bad of [Uint8Array.from([...m.subarray(0, -1), 1, 1, 0xf7]), m.subarray(0, 20), Uint8Array.from([...m.subarray(0, 3), 101, ...m.subarray(4)]), Uint8Array.from([...m.subarray(0, 3), SEQ_(), ...m.subarray(4)])]) assert.ok(def.skipOnSend(bad), 'not sent');
  assert.ok(def.skipOnSend(Uint8Array.from([0xff]))); assert.match(def.sendQuestion([m, n]), /program 47 and the sequencer/); assert.equal(def.sendQuestion([Uint8Array.from(D.request(4))]), null);
});
const SEQ_ = () => D.SEQ;
test('Get, a change, Edit, Store with read back, no cartridge', async () => {
  const { s, sent, put, api } = unit(); T.on.n = 12;
  const d = await T.program.fetch(api); assert.deepEqual(d, demoProgram(12)); assert.equal(s.state.at, 12); assert.deepEqual(sent[0], [0xc2, 12]);
  for (const k of ['a62', 'b71', 'p21', 'b45', 'a81']) { const p = D.BY_KEY.get(k), v = valuesOf(p)[1]; writeParam(d, p, v); put(T.program.sendParam(p, v, d, ctx)); }
  assert.deepEqual(s.state.edit, d);
  put(T.program.slots.store(1, 5, ctx, d)); assert.deepEqual(s.state.programs[45], d); assert.equal(s.state.at, 45); assert.equal(T.on.n, 45); assert.equal(await T.program.slots.stored(api, 1, 5, d), true);
  assert.deepEqual(T.program.slots.store(0, 5, ctx, d), []); assert.equal(await T.program.slots.stored(api, 1, 6, d), false);
  const z = Uint8Array.from(d); z.fill(0, 14, 16); put(T.program.slots.store(1, 5, ctx, z)); const p = D.BY_KEY.get('a13'); p.set(z, 9); // a 0 in a break point: 15 goes first, once
  assert.deepEqual(T.program.sendParam(p, 9, z, ctx).map((m) => m[2]), [0, 15, 9]); assert.deepEqual(T.program.sendParam(p, 9, z, ctx).map((m) => m[2]), [0, 9]);
  T.program.receive(Uint8Array.from([0xc0, 33])); assert.equal(T.on.n, 33); assert.equal(T.program.slots.count(2), 50);
  const bare = simulate({ cartridge: false }), api2 = { ...api, async request(b, match, decode) { return decode(bare.handle(b).find(match)); } }; await assert.rejects(T.program.slots.fetch(api2, 2, 0), /no cartridge/);
});
test('Send: the whole program as controllers, any bytes, and it is not stored', () => {
  const { s, put } = unit(), before = s.state.programs.map((p) => [...p]); assert.equal(T.program.sendAll.memory, false);
  for (let i = 1; i < 60; i++) { const d = D.tidy(noise(i)); for (const v of 'ab') { const w = D.BY_KEY.get(`${v}62`); w.set(d, w.get(d)); } const out = T.program.sendAll.build(d, ctx); assert.ok(out.every((m) => m.length === 3)); put(out); assert.ok(D.sameSound(s.state.edit, d), `sound ${i}`); }
  assert.deepEqual(s.state.programs.map((p) => [...p]), before);
});
test('sequencer: tracks both ways, the room, an empty memory, MIDI files', () => {
  const d = simulate().state.sequence, t = D.readSequence(d); assert.deepEqual(t.map((x) => [x.events.length, x.end]), [[17, 192], [5, 192]]); assert.deepEqual(D.writeSequence(t), d);
  const list = toNotes(t); assert.equal(list.filter((e) => e.note !== undefined).length, 10); assert.deepEqual(D.writeSequence(fromNotes(list, t.map((x) => x.end))), d);
  assert.deepEqual(D.readSequence(D.emptySequence()).map((x) => x.events.length), [0, 0]); assert.deepEqual(D.writeSequence([{ events: [] }, { events: [] }]), D.emptySequence());
  assert.deepEqual(D.readSequence(Uint8Array.from([0x22, 0xa5, 0x27, 0xf0, 0x27, 0xff, ...Array(D.SEQ_SIZE - 6).fill(0)])).map((x) => x.events.length), [0, 0]); // as after it is switched on
  const long = [{ events: [{ tick: 300, note: 50, on: true, velocity: 127 }, { tick: 70000, note: 50, on: false, velocity: 0 }] }, { events: [] }]; assert.throws(() => D.writeSequence(long), /too long/); long[0].events[1].tick = 60000; assert.deepEqual(D.readSequence(D.writeSequence(long))[0].events.map((e) => e.tick), [0, 300, 60000]);
  assert.throws(() => D.writeSequence([{ events: Array.from({ length: 700 }, (_, i) => ({ tick: i, note: 60, on: true, velocity: 9 })) }, { events: [] }]), /too long/);
  const back = importSmf(toSmf(t)); assert.deepEqual(back.tracks[0].events.filter((e) => e.on).map((e) => [e.tick, e.note]), t[0].events.filter((e) => e.on).map((e) => [e.tick, e.note])); assert.equal(back.tracks[1].end, 192);
});
test('Play page: switches, and the two locks ask first', async () => {
  const { sent, api } = unit(); assert.deepEqual(T.play.sendParam(T.play.params[1], 1, null, ctx), [[0xb2, 66, 127]]);
  assert.deepEqual([[65, 127], [67, 127], [64, 127], [66, 0]].map(([n, v]) => [...T.play.receive(Uint8Array.from([0xb0, n, v]), Uint8Array.from([0, 1, 0]))].join('')), ['110', '020', '011', '000']);
  for (const a of T.play.actions) await a.run(api); assert.deepEqual(sent, [[0xb2, 123, 0], [0xb2, 122, 127], [0xb2, 125, 0]]);
  await T.play.actions[2].run({ ...api, confirm: async () => true }); assert.deepEqual(sent.at(-1), [0xb2, 122, 0]);
});
test('files: a dump gives its programs, the monitor names the messages', () => {
  const items = def.libraryItems([D.programMessage(41, demoProgram(1)), D.sequenceMessage(D.emptySequence())]); assert.deepEqual(items.map((x) => x.label), ['Program 41', 'Sequencer']);
  assert.match(def.describe(Uint8Array.from([0xb0, 57, 9])), /Cutoff/); assert.ok(def.recognise(D.programMessage(41, demoProgram(1)))); assert.ok(!def.recognise(Uint8Array.from([0xf0, 0x21, 0x04, 0x08, 0, 0xf7])));
});
test('translator: its own sound exactly, another one in range', () => {
  const d = demoProgram(10), c = T.program.toCommon(d); assert.deepEqual(T.program.fromCommon(c, D.initProgram()).data, d); assert.equal(c.osc.length, 2);
  delete c.extra; const { data } = T.program.fromCommon(c, D.initProgram()); for (const k of ['a62', 'b62', 'a71', 'a72', 'a11', 'a31', 'a51', 'a81', 'p21']) assert.equal(D.BY_KEY.get(k).get(data), D.BY_KEY.get(k).get(d), k);
  // fine tune lowers voice B, about 3 cents a step: a pair is turned so that voice B is the lower one
  const pair = (coarse, fine) => { const x = T.program.fromCommon({ osc: [{ wave: 'saw' }, { wave: 'saw', coarse, fine }] }, D.initProgram()).data; return ['p21', 'p22'].map((k) => D.BY_KEY.get(k).get(x)); };
  assert.deepEqual([pair(0, 0), pair(0, 9), pair(0, -9), pair(5, -30), pair(4, 70), pair(5, 5)], [[0, 0], [0, 3], [0, 3], [5, 10], [5, 10], [5, 0]]);
  const low = D.initProgram(); D.BY_KEY.get('p22').set(low, 4); assert.equal(T.program.toCommon(low).osc[1].fine, -12);
  const one = T.program.fromCommon({ osc: [{ wave: 'pulse', coarse: -12 }], filter: { cutoff: 1, envDepth: -1 }, voice: { mode: 'mono' }, effects: { reverb: { type: 'Hall', level: 1 } } }, D.initProgram()); assert.equal(D.BY_KEY.get('b61').get(one.data), 61); assert.equal(D.BY_KEY.get('a64').get(one.data), 15); assert.ok(one.report.dropped.length >= 3);
});
