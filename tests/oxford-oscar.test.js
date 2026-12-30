// Oxford OSCar (js/devices/defs/oxford-oscar*.js): the packed voice, waveforms, sequences, messages, stores, what is never sent, the translator.
// tests/oxford-oscar-emu.test.js checks the same against the unit's own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, checkSequence } from '../js/devices/defs/oxford-oscar.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/oxford-oscar-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step } from './helpers/random.js';

const [voice, waveform, sequence, unitPage] = def.objects, { EV, KIND } = P, u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let seed = 5; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = () => { const d = new Uint8Array(P.VOICE); for (const p of P.PARAMS) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : rnd(256)); return d; };
function open(software = 'm2') {
  const sim = def.simulate({ software }), subs = new Set(), sent = [], said = [], data = {}; let dumps = true;
  const transport = { sim: { dump: () => (dumps ? sim.dump() : []) }, on: (_k, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => subs.forEach((f) => f(m)), 0) };
  const g = { transport, objectData: data, setObjectData: (k, d) => { data[k] = d; }, client: { send: async (b) => { sent.push(u8(b)); sim.handle(u8(b)); } } };
  const ctx = { channel: 0 }, api = (key, form) => ({ g, ctx, get data() { return data[key]; }, toast: (t) => said.push(t), form: async () => form, send: (l) => l.forEach((b) => sent.push(u8(b))) });
  T.on(g); T.setSoftware(0, g); T.unit.live = false;
  return { sim, sent, said, data, g, ctx, api, silent: () => { dumps = false; }, put: async (msgs) => { for (const b of msgs) await g.client.send(b); } };
}

test('a voice: every byte has its settings, each alone in its bits, all with a text', () => {
  assert.equal(P.PARAMS.length, 38); const used = new Uint8Array(P.VOICE);
  for (const p of P.PARAMS) {
    const list = p.options ? p.options.map(([v]) => v) : P.upTo(256);
    for (const v of list) {
      const d = any(), was = P.PARAMS.map((q) => readParam(d, q)), o = new Uint8Array(P.VOICE); writeParam(o, p, v); o.forEach((x, i) => { used[i] |= x; });
      writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); P.PARAMS.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), was[i], `${p.key} moved ${q.key}`); });
    }
    assert.ok(voice.layout.some((l) => l.group === p.group), p.group);
  }
  assert.ok(used.every(Boolean)); assert.ok(generatorOf(voice));
});

test('times and amounts as the programs work them out', () => {
  const f = (key, v, d) => { const p = P.PARAMS.find((x) => x.key === key); return p.format ? p.format(v, d) : formatParam(p, v); };
  assert.equal(f('detune', 128), '0'); assert.equal(f('envFilter', 128), '0'); assert.equal(f('oscBalance', 0), 'Osc 1 only'); assert.equal(f('oscBalance', 127), 'both'); assert.equal(f('oscBalance', 255), 'Osc 2 only');
  assert.equal(P.attackTicks(P.working('attack1', 100)), 26); assert.equal(Math.round(65536 / P.working('attack2', 180)), 910);
  const w = P.waveSamples(u8([255, ...new Array(23).fill(0)])); assert.equal(w.length, 128); assert.ok(Math.max(...w) > 250); assert.ok(w[0] < 140);
});

test('messages: whole ones, prefixes, damaged ones', () => {
  for (const m of def.simulate().dump()) { const p = P.parse(m); assert.ok(p.whole); assert.ok(def.recognise(m)); assert.equal(hex(P.message(p.kind, p.bytes)), hex(m)); }
  const v = any(); assert.equal(P.message(2, v).length, 68); assert.equal(P.parse(P.message(2, v)).whole, false); assert.equal(hex(voice.fromSyx([voice.toSyx(v)])), hex(v));
  assert.equal(P.parse(u8([0xf0, 0x2b, 4, 0xf7])), null); assert.equal(P.parse(u8([0xf0, 0x2b, 2, 0x10, 0, 0xf7])), null); assert.equal(def.recognise(u8([0xf0, 0x43, 0, 0xf7])), false);
});

test('reading and storing voices and waveforms: from the first one on, the others stay', async () => {
  const x = open(), before = x.sim.state.memory[KIND.voices].slice(), d = any();
  assert.throws(() => voice.slots.store(0, 20, x.ctx, d), /First select Edit/); assert.equal(voice.slots.store(0, 0, x.ctx, d)[0].length, 68);
  T.unit.mem = {}; assert.equal(hex(await voice.slots.fetch(x.api('voice'), 0, 35)), hex(before.slice(35 * 32))); assert.match(x.said[0], /INSERT/); assert.equal(T.unit.software, 1);
  await x.put(voice.slots.store(0, 20, x.ctx, d)); before.set(d, 640); assert.equal(hex(x.sim.state.memory[KIND.voices]), hex(before)); assert.equal(x.sim.state.at, 20); assert.equal(x.sent[0].length, 4 + 2 * 21 * 32);
  assert.match(voice.slots.storeQuestion(0, 20), /voices -1 to 8 /);
  const w = waveform.init(), all = x.sim.state.memory[KIND.waves].slice(); await x.put(waveform.slots.store(0, 3, x.ctx, w)); all.set(w, 72); assert.equal(hex(x.sim.state.memory[KIND.waves]), hex(all)); assert.deepEqual([...x.sent.at(-1)], [0xb0, 123, 0]);
  assert.ok(!x.sim.state.broken);
});

test('a change is heard only when asked for: voice -1, and back', async () => {
  const x = open(), old = x.sim.state.memory[KIND.voices].slice(0, 32); x.data.voice = any(); const p = P.PARAMS[0];
  assert.deepEqual(voice.sendParam(p, 3, x.data.voice, x.ctx), []); assert.equal(voice.notLive, true);
  await voice.actions[0].run(x.api('voice')); assert.equal(x.sent.length, 0); assert.match(x.said[0], /nothing to put back/);
  await voice.fetch(x.api('voice')); unitPage.params[1].send(1); assert.equal(voice.notLive, false);
  await x.put(voice.sendParam(p, 3, x.data.voice, x.ctx)); assert.equal(hex(x.sim.state.memory[KIND.voices].slice(0, 32)), hex(x.data.voice)); assert.equal(x.sim.state.at, 0);
  await voice.actions[0].run(x.api('voice')); assert.equal(hex(x.sim.state.memory[KIND.voices].slice(0, 32)), hex(old)); T.unit.live = false;
});

test('sequences: every event both ways in both programs; all 22 are stored together', async () => {
  for (const sw of ['m2', 'm1a']) {
    for (let b = 0; b < 256; b++) { const [k, v] = P.eventOf(b, sw); assert.equal(P.byteOf(k, v, sw), b, `${sw} ${b}`); assert.ok(!/undefined/.test(P.eventText([k, v]))); }
    assert.equal(P.byteOf(EV.note, 24, sw) & 64, 0); assert.ok(P.byteOf(EV.note, 120, sw) < 64);
    const x = open(sw), was = P.sequencesOf(x.sim.state.memory[KIND.sequences], sw), got = await sequence.slots.fetch(x.api('sequence'), 0, 12); assert.equal(hex(got), hex(was[12])); assert.equal(T.unit.software, sw === 'm2' ? 1 : 2);
    const d = P.seqOf([[EV.voice, 5], [EV.sequence, 2], [EV.repeat, 3]]); assert.throws(() => sequence.slots.store(0, 3, x.ctx, d), /1 to 12/); checkSequence(d, 12);
    await x.put(sequence.slots.store(0, 14, x.ctx, d)); was[14] = d; assert.deepEqual(P.sequencesOf(x.sim.state.memory[KIND.sequences], sw).map(hex), was.map(hex)); assert.equal(sequence.slots.names()[14], '3 events');
    const full = P.seqOf(P.upTo(255).map(() => [EV.note, 60])); assert.throws(() => { for (let i = 0; i < 12; i++) sequence.slots.store(0, i, x.ctx, full); }, /holds 17/); assert.ok(!x.sim.state.broken);
  }
  const x = open(); x.data.sequence = P.seqOf([[EV.note, 60], [EV.note, 62], [EV.note, 64]]);
  await sequence.actions[0].run(x.api('sequence', { at: '2', n: '2' })); assert.deepEqual(P.eventsOf(x.data.sequence).map((e) => e[1]), [60, 60, 60, 62, 64]);
  await sequence.actions[1].run(x.api('sequence', { at: '2', n: '3' })); assert.deepEqual(P.eventsOf(x.data.sequence).map((e) => e[1]), [60, 64]);
  await sequence.actions[1].run(x.api('sequence', { at: '9', n: '1' })); assert.equal(x.data.sequence[0], 2);
});

test('what never goes out, what is asked first, and what follows a dump', async () => {
  const x = open(), other = def.simulate({ software: 'm1a' }).dump()[2], [w, v, s] = x.sim.dump();
  assert.match(def.skipOnSend([0xff]), /restarts/); assert.match(def.skipOnSend([0xc3, 36]), /35/); assert.equal(def.skipOnSend([0xc3, 35]), null); assert.equal(def.skipOnSend(v), null); assert.match(def.skipOnSend(v.slice(0, -3)), /damaged/);
  assert.match(def.skipOnSend(s), /select the software/); T.setSoftware(1, x.g); assert.equal(def.skipOnSend(s), null); assert.match(def.skipOnSend(other), /M1A/);
  assert.match(def.sendQuestion([w, v]).text, /all waveforms, all voices/); assert.equal(def.sendQuestion([[0xc0, 1]]), null);
  await def.afterSend(x.api('voice'), [v]); assert.deepEqual([...x.sent.at(-1)], [0xb0, 123, 0]);
  const user = P.initVoice(); writeParam(user, P.PARAMS.find((p) => p.key === 'wave1'), 12); T.unit.tr = {}; def.gapAfter(P.message(2, user)); assert.equal(def.gapAfter([0xc0, 0]), 600); def.gapAfter(P.message(2, P.initVoice())); assert.equal(def.gapAfter([0xc0, 0]), 120);
  const items = def.libraryItems([w, v, s]); assert.equal(items.length, 1 + 5 + 1 + 36 + 1 + 3); assert.equal(items.filter((i) => i.object).length, 44); assert.match(def.describe(v), /voices/);
});

test('the common format: the same settings between two OSCars, a sound of another synth both ways', () => {
  for (let i = 0; i < 40; i++) { const d = any(), r = voice.fromCommon(voice.toCommon(d), P.initVoice()); assert.equal(hex(r.data), hex(d)); }
  const d = P.initVoice(), set = (k, v) => writeParam(d, P.PARAMS.find((p) => p.key === k), v), get = (o, k) => readParam(o, P.PARAMS.find((p) => p.key === k));
  set('wave2', 3); set('shift', 3); set('interval', 0); set('detune', 160); set('oscBalance', 90); set('noiseBalance', 40); set('envFilter', 200); set('filterType', 6); set('pw', 120);
  const c = structuredClone(voice.toCommon(d)); delete c.extra; assert.equal(c.osc.length, 3); assert.equal(c.osc[1].coarse, 19); const back = voice.fromCommon(c, P.initVoice()).data;
  for (const k of ['wave1', 'wave2', 'octave', 'transpose', 'filterType', 'cutoff', 'attack1', 'release2', 'pw']) assert.equal(get(back, k), get(d, k), k);
  assert.equal(12 * get(back, 'shift') - get(back, 'interval'), 12 * 3); assert.ok(Math.abs(get(back, 'oscBalance') - 90) < 3); assert.ok(Math.abs(P.working('envFilter', get(back, 'envFilter')) - P.working('envFilter', 200)) < 2);
  const from = dw.objects[0], o = voice.fromCommon(from.toCommon(from.init()), P.initVoice()); assert.equal(o.data.length, 32); assert.ok(o.report.mapped.length > 5); for (const p of P.PARAMS) assert.ok(!/undefined|NaN/.test(String(formatParam(p, readParam(o.data, p), o.data))));
  assert.ok(from.fromCommon(c, from.init()).data);
  for (const ob of [waveform, sequence]) { const e = ob === sequence ? P.seqOf([[EV.note, 61], [EV.rest, 0]]) : ob.init(); assert.equal(hex(ob.fromCommon(ob.toCommon(e), ob.init()).data), hex(e)); }
});
