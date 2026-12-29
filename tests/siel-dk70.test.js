// Siel DK-70: the program and sequencer formats, the messages, the editor against its demo unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk70.js';
import * as D from '../js/devices/defs/siel-dk70-data.js';
import dk80 from '../js/devices/defs/siel-dk80.js';
import { simulate, demoProgram } from '../js/devices/defs/siel-dk70-sim.js';
import { toNotes, fromNotes } from '../js/devices/defs/siel-dk80-sequence-view.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ctx = { channel: 2 }, valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const noise = (seed) => { let x = seed; return Uint8Array.from({ length: D.SIZE }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); };
function unit(o) {
  const s = simulate(o), sent = [], put = (l) => { for (const m of l) { sent.push([...m]); s.handle(Uint8Array.from(m)); } };
  const api = { ctx, send: put, async request(b, match, decode) { sent.push([...b]); const r = s.handle(b)?.find(match); if (!r) throw new Error('No reply'); return decode(r); }, toast() {}, confirm: async () => false };
  return { s, sent, put, api };
}

test('every setting has its own place, takes all its values, and has its own controller', () => {
  assert.equal(D.PARAMS.length, 49); assert.equal(new Set(D.PARAMS.map((p) => p.key)).size, 49);
  const ccs = D.PARAMS.map((p) => D.ccOf(p.num)).sort((a, b) => a - b); assert.equal(new Set(ccs).size, 49);
  assert.deepEqual(ccs, Array.from({ length: 52 }, (_, i) => 12 + i).filter((n) => ![18, 27, 39].includes(n)));
  for (const p of D.PARAMS) {
    const d = D.initProgram(); D.BY_KEY.get('p62').set(d, /^p6[4-7]$/.test(p.key) ? 1 : 2);
    for (const v of valuesOf(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
    if (p.num === 62 || p.num === 63) continue;
    const others = () => D.PARAMS.filter((q) => q !== p).map((q) => q.get(d)), was = others(); writeParam(d, p, valuesOf(p)[0]); assert.deepEqual(others(), was, `${p.key} changes nothing else`);
  }
});
test('messages: programs and sequencer both ways, other lengths and the DK-80 are not ours', () => {
  const d = noise(5), m = D.programMessage(47, d); assert.equal(m.length, 50); assert.ok(D.isProgram(m)); assert.deepEqual(D.programOf(m), d);
  const flag = Uint8Array.from(m); flag[4] = 2; assert.ok(D.isProgram(flag)); // from a unit with a cartridge
  const q = Uint8Array.from({ length: D.SEQ_SIZE }, (_, i) => (i * 7) & 255), n = D.sequenceMessage(q); assert.equal(n.length, 3256); assert.ok(D.isSequence(n)); assert.deepEqual(D.sequenceOf(n), q);
  assert.equal(def.skipOnSend(m), null); assert.equal(def.skipOnSend(n), null); assert.match(def.skipOnSend(D.programMessage(5, d)), /factory/);
  for (const bad of [Uint8Array.from([...m.subarray(0, -1), 1, 1, 0xf7]), m.subarray(0, 20), Uint8Array.from([...m.subarray(0, 3), 101, ...m.subarray(4)]), Uint8Array.from([...m.subarray(0, 3), D.SEQ, ...m.subarray(4)]), Uint8Array.from([0xff])]) assert.ok(def.skipOnSend(bad), 'not sent');
  assert.match(def.sendQuestion([m, n]), /program 47 and the sequencer/); assert.equal(def.sendQuestion([Uint8Array.from(D.request(4))]), null);
  const x = Uint8Array.from(m); x[2] = 2; assert.ok(!def.recognise(x)); assert.ok(def.recognise(m)); assert.ok(!dk80.recognise(m));
});
test('Get, a change, Store with read back, no cartridge', async () => {
  const { s, sent, put, api } = unit(); T.on.n = 13;
  const d = await T.program.fetch(api); assert.deepEqual(d, demoProgram(13)); assert.equal(s.state.at, 13); assert.deepEqual(sent[0], [0xc2, 13]);
  for (const k of ['p62', 'p71', 'p21', 'p45', 'p81']) { const p = D.BY_KEY.get(k), v = valuesOf(p)[1]; writeParam(d, p, v); put(T.program.sendParam(p, v, d, ctx)); }
  assert.deepEqual(s.state.edit, d);
  put(T.program.slots.store(1, 5, ctx, d)); assert.deepEqual(s.state.programs[45], d); assert.equal(s.state.at, 45); assert.equal(await T.program.slots.stored(api, 1, 5, d), true);
  assert.deepEqual(T.program.slots.store(0, 5, ctx, d), []); assert.equal(await T.program.slots.stored(api, 1, 6, d), false);
  const z = Uint8Array.from(d); z[9] = 0; put(T.program.slots.store(1, 5, ctx, z)); const p = D.BY_KEY.get('p03'); p.set(z, 9); // a 0 in a break point: 15 goes first, once
  assert.deepEqual(T.program.sendParam(p, 9, z, ctx).map((m) => m[2]), [15, 9]); assert.deepEqual(T.program.sendParam(p, 9, z, ctx).map((m) => m[2]), [9]);
  await assert.rejects(T.program.slots.fetch(unit({ cartridge: false }).api, 2, 0), /no cartridge/);
});
test('Send: the whole program as controllers, any sound, and it is not stored', () => {
  const { s, put } = unit(), before = s.state.programs.map((p) => [...p]); assert.equal(T.program.sendAll.memory, false);
  for (let i = 1; i < 80; i++) { const d = D.tidy(noise(i)), out = T.program.sendAll.build(d, ctx); assert.ok(out.every((m) => m.length === 3)); put(out); assert.ok(D.sameSound(s.state.edit, d), `sound ${i}`); assert.deepEqual(D.tidy(d), d); }
  assert.deepEqual(s.state.programs.map((p) => [...p]), before);
});
test('settings that the unit does not have at the moment are hidden', () => {
  const d = D.initProgram(), shown = (n) => !(D.BY_KEY.get(`p${n}`).dynamic?.(d).hidden ?? false), set = (n, v) => D.BY_KEY.get(`p${n}`).set(d, v);
  assert.deepEqual(['63', '64', '11', '17', '22', '01'].map(shown), [true, false, true, true, true, true]); set('08', 1); set('81', 1); assert.deepEqual(['11', '17', '22'].map(shown), [false, false, false]);
  set('62', 0); assert.deepEqual(['63', '64', '01', '07'].map(shown), [false, false, false, true]);
});
test('sequencer: tracks both ways, the room, an empty memory', () => {
  const d = simulate().state.sequence, t = D.readSequence(d); assert.deepEqual([d[0], d[1]], [0x21, 0xad]); assert.deepEqual(t.map((x) => [x.events.length, x.end]), [[17, 192], [5, 192]]); assert.deepEqual(D.writeSequence(t), d);
  assert.deepEqual(D.writeSequence(fromNotes(toNotes(t), t.map((x) => x.end))), d);
  assert.deepEqual(D.readSequence(D.emptySequence()).map((x) => x.events.length), [0, 0]); assert.deepEqual([...D.emptySequence().subarray(0, 6)], [0x21, 0xad, 0x27, 0xf0, 0x27, 0xff]);
  assert.throws(() => D.writeSequence([{ events: Array.from({ length: 830 }, (_, i) => ({ tick: i, note: 60, on: true, velocity: 9 })) }, { events: [] }]), /too long for the DK-70/);
});
test('Play page: switches, Local and Omni', async () => {
  const { sent, api } = unit(); assert.deepEqual(T.play.sendParam(T.play.params[1], 2, null, ctx), [[0xb2, 67, 127]]);
  assert.deepEqual([[65, 127], [67, 127], [64, 127], [66, 0]].map(([n, v]) => [...T.play.receive(Uint8Array.from([0xb0, n, v]), Uint8Array.from([0, 1, 0]))].join('')), ['110', '020', '011', '000']);
  for (const a of T.play.actions) await a.run(api); assert.deepEqual(sent, [[0xb2, 123, 0], [0xb2, 122, 127], [0xb2, 122, 0], [0xb2, 125, 0], [0xb2, 124, 0]]);
});
test('files: a dump gives its programs, the monitor names the messages', () => {
  assert.deepEqual(def.libraryItems([D.programMessage(41, demoProgram(1)), D.sequenceMessage(D.emptySequence())]).map((x) => x.label), ['Program 41', 'Sequencer']);
  assert.match(def.describe(Uint8Array.from([0xb0, 57, 9])), /Cutoff/); assert.equal(def.describe(Uint8Array.from([0xb0, 68, 9])), null);
});
test('translator: its own sound exactly, another one in range', () => {
  const d = demoProgram(10), c = T.program.toCommon(d); assert.deepEqual(T.program.fromCommon(c, D.initProgram()).data, d); assert.equal(c.osc.length, 2);
  delete c.extra; const { data } = T.program.fromCommon(c, D.initProgram()); for (const k of ['p62', 'p08', 'p71', 'p72', 'p01', 'p31', 'p51', 'p21']) assert.equal(D.BY_KEY.get(k).get(data), D.BY_KEY.get(k).get(d), k);
  // fine tune is the speed of a movement, as the chorus: a chorus in the common format, and a detune becomes speed 2
  const pair = (fine, effects) => { const x = T.program.fromCommon({ osc: [{ wave: 'saw' }, { wave: 'saw', coarse: 7, fine }], effects }, D.initProgram()).data; return ['p21', 'p22', 'p81'].map((k) => D.BY_KEY.get(k).get(x)); };
  assert.deepEqual([pair(0), pair(9), pair(-9), pair(9, { modulation: { type: 'Chorus', level: 0.5 } })], [[7, 0, 0], [7, 2, 0], [7, 2, 0], [7, 0, 1]]);
  const slow = D.initProgram(); D.BY_KEY.get('p81').set(slow, 0); D.BY_KEY.get('p22').set(slow, 4); assert.ok(T.program.toCommon(slow).effects?.modulation);
  const one = T.program.fromCommon({ osc: [{ wave: 'pulse', coarse: -12 }], filter: { cutoff: 1, envDepth: -1 }, voice: { mode: 'mono' }, effects: { reverb: { type: 'Hall', level: 1 } } }, D.initProgram()); assert.equal(D.BY_KEY.get('p08').get(one.data), 1); assert.equal(D.BY_KEY.get('p64').get(one.data), 15); assert.ok(one.report.dropped.length >= 3);
});
