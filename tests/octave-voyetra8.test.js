// Voyetra Eight (js/devices/defs/octave-voyetra8*.js): the bytes of programs and steps, both ways of packing, reading, storing, what is never sent, the
// translator. tests/octave-voyetra8-emu.test.js checks the same against the unit's own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/octave-voyetra8.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/octave-voyetra8-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const [program, step, touch, unitPage] = def.objects, u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let seed = 9; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
function open(rev = 4, more = {}) {
  const sim = def.simulate({ rev, ...more }), sent = [], said = [], data = {};
  const put = (b) => { sent.push(u8(b)); return sim.handle(u8(b)) || []; };
  const client = { send: async (b) => { put(b); }, request: async (b, o) => { const r = put(b).filter((m) => o.collect(null, m)); if (!r.length) throw new Error('No reply'); return { messages: r.map((raw) => ({ raw })) }; } };
  const g = { objectData: data, setObjectData: (k, d) => { data[k] = d; }, client }, ctx = { channel: 0 };
  T.setRev(0, g); T.unit.left = 0;
  return { sim, st: sim.state, sent, said, data, g, ctx, put: (l) => l.forEach(put), api: (key, form) => ({ g, ctx, get data() { return data[key]; }, toast: (t) => said.push(t), form: async () => form, send: (l) => l.forEach(put) }) };
}

test('programs, steps, velocity: every setting alone in its bits, all with a text', () => {
  for (const o of [program, step, touch]) {
    const used = new Uint8Array(o.size);
    for (const p of o.params) {
      const list = p.options ? p.options.map(([v]) => v) : P.upTo(p.max - p.min + 1).map((v) => v + p.min);
      for (const v of list) {
        const d = any(o), was = o.params.map((q) => readParam(d, q)), a = new Uint8Array(o.size), b = new Uint8Array(o.size).fill(255); writeParam(a, p, v); writeParam(b, p, v); a.forEach((x, i) => { used[i] |= x | (b[i] ^ 255); });
        const old = u8(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), was[i], `${p.key} moved ${q.key}`); });
        d.forEach((x, i) => { if (x !== old[i]) assert.ok((p.bytes ?? [p.offset]).includes(i), `${p.key} byte ${i}`); });
      }
      assert.ok(o.layout.some((l) => l.group === p.group), p.group);
    }
    if (o !== touch) assert.equal(used.filter((x) => x === 0).length, 0, o.key);
  }
  assert.equal(program.params.length, 111); assert.ok(generatorOf(program)); assert.equal(P.splitNote(36), 'C4');
});

test('messages of both revisions, there and back; damaged ones are known', () => {
  for (const rev of [3, 4]) for (const [kind, o] of [['program', program], ['step', step]]) {
    const d = any(o), m = P.dump(kind, 42, d, rev), p = P.parse(m); assert.deepEqual([p.kind, p.slot, p.rev, hex(p.bytes)], [kind, 42, rev, hex(d)]); assert.equal(m.length, kind === 'program' ? (rev === 3 ? 56 : 96) : rev === 3 ? 40 : 66);
    assert.ok(def.recognise(m)); assert.match(def.skipOnSend(m.slice(0, -4)), /damaged/); assert.equal(def.skipOnSend(m), null); assert.equal(hex(o.fromSyx([m])), hex(d));
  }
  const t = any(touch); assert.equal(hex(P.parseTouch(touch.toSyx(t))), hex(t)); assert.equal(touch.toSyx(t).length, 118); assert.equal(def.recognise(u8([0xf0, 0x43, 0, 0xf7])), false); assert.match(def.describe(P.button(26)), /Tape Load with A440/);
});

test('reading finds the revision; changes go as that revision takes them', async () => {
  for (const rev of [3, 4]) {
    const x = open(rev), p = program.params.find((q) => q.key === 'cTouch'); assert.equal(program.notLive, true); assert.deepEqual(program.sendParam(p, 1, program.init()), []); assert.throws(() => program.slots.store(0, 1, x.ctx, program.init()), /Get from device/);
    const d = u8(await program.fetch(x.api('program'))); assert.equal(hex(d), hex(x.st.buffers[0])); assert.equal(T.unit.rev, rev); assert.equal(program.notLive, false);
    writeParam(d, p, 2); x.put(program.sendParam(p, 2, d)); assert.equal(hex(x.st.buffers[0]), hex(d)); assert.equal(x.sent.at(-1).length, rev === 3 ? 56 : 9);
    T.unit.left = 1; x.put(program.sendAll.build(d)); assert.equal(hex(x.st.buffers[1]), hex(d)); T.unit.left = 0;
    T.setRev(0); assert.equal(await T.find(x.api('unit')), rev); assert.ok(!x.st.broken);
  }
});

test('stores are read back; a protected memory is noticed; programs and steps are called', async () => {
  for (const rev of [3, 4]) {
    const x = open(rev), d = any(program), s = any(step), api = x.api('program'); await program.fetch(api);
    x.put(program.slots.store(0, 42, x.ctx, d)); assert.equal(hex(x.st.programs[42]), hex(d)); assert.equal(await program.slots.stored(api, 0, 42, d), true); assert.equal(hex(await program.slots.fetch(api, 0, 42)), hex(d));
    x.put(program.slots.recall(0, 42, x.ctx)); assert.equal(hex(x.st.buffers[0]), hex(d));
    x.put(step.slots.store(0, 7, x.ctx, s)); assert.equal(await step.slots.stored(api, 0, 7, s), true); writeParam(s, step.params.find((p) => p.key === 'lProgram'), 42); x.put([...step.slots.store(0, 7, x.ctx, s), ...step.slots.recall(0, 7)]); assert.equal(hex(x.st.buffers[1]), hex(d));
    x.st.protect = true; x.put(program.slots.store(0, 3, x.ctx, d)); assert.equal(await program.slots.stored(api, 0, 3, d), false); assert.ok(!x.st.broken);
  }
});

test('velocity and pedals, the buttons, what never goes out', async () => {
  const x = open(4), api = x.api('unit', { b: '30' }), t = any(touch); await program.fetch(api); x.put(touch.sendAll.build(t)); assert.equal(hex(x.st.touch), hex(t)); T.setRev(3); assert.throws(() => touch.sendAll.build(t), /Revision 3/); assert.match(def.skipOnSend(P.touchMsg(t)), /revision 4/); T.setRev(4);
  for (const a of unitPage.actions) await a.run(api); assert.ok(x.st.pressed.includes(94)); assert.ok(x.st.pressed.includes(32)); assert.equal(x.st.keyboard, false); assert.ok(!x.st.broken); for (const m of x.sent) assert.equal(def.skipOnSend(m), null, hex(m));
  assert.match(def.skipOnSend([0xff]), /restarts/); assert.match(def.skipOnSend(P.change(5, 7, 1)), /first byte/); assert.equal(def.skipOnSend(P.change(P.RIGHT, 7, 1)), null); for (const c of [26, 27, 28, 35]) assert.match(def.skipOnSend(P.button(64 + c)), /button/); assert.ok(!P.BUTTONS.some(([c]) => P.NEVER.has(c)));
  assert.match(def.skipOnSend([0xf0, 3, 0x41, 0, 5, 0xf7]), /damaged/); assert.equal(def.skipOnSend([0x90, 60, 1]), null);
});

test('a dump goes back to either revision, and asks first', () => {
  const x = open(3), msgs = def.fullDump.map((s) => x.sim.handle(s.bytes())[0]); assert.equal(msgs.length, 200); assert.ok(msgs.every((m, i) => def.fullDump[i].accept(m))); assert.equal(msgs[0][2], 1); assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['Programs', 'Steps']);
  assert.match(def.sendQuestion(msgs).text, /100 programs and 100 steps/); assert.equal(def.sendQuestion([P.dump('program', 126, program.init(), 4)]), null);
  const y = open(4); T.setRev(4); for (const m of msgs) y.put(def.rewriteOnSend(m)); assert.ok(!y.st.broken); y.st.programs.forEach((p, i) => assert.equal(hex(p), hex(x.st.programs[i]))); assert.equal(def.libraryItems(msgs).length, 200);
  assert.ok(def.gapAfter(P.dump('program', 126, program.init(), 3)) >= 90); assert.equal(def.gapAfter(P.change(126, 1, 1)), 60);
});

test('the common format: the same settings between two units, a sound of another synth both ways', () => {
  for (let i = 0; i < 40; i++) { const d = any(program); assert.equal(hex(program.fromCommon(program.toCommon(d), program.init()).data), hex(d)); }
  const d = program.init(), set = (k, v) => writeParam(d, P.PARAMS.find((p) => p.key === k), v), get = (o, k) => readParam(o, P.PARAMS.find((p) => p.key === k));
  set('freq2', 84); set('sub1', 1); set('pulse2', 1); set('saw2', 0); set('pw2', 30); set('sync', 1); set('detune', 80); set('noise', 20); set('bSource', 1); set('bDepth', 90); set('bCutoff', 1); set('cSource', 6); set('cInvert', 1); set('cDepth', 40); set('cVco1', 1);
  const c = structuredClone(program.toCommon(d)); delete c.extra; assert.equal(c.osc.length, 4); assert.ok(c.pitch.envDepth < 0); assert.ok(c.filter.lfo2 > 0.3); const { data: back } = program.fromCommon(c, program.init());
  for (const k of ['freq1', 'freq2', 'sub1', 'saw1', 'pulse2', 'saw2', 'pw2', 'sync', 'detune', 'noise', 'vol1', 'cutoff', 'q', 'attack1', 'release2', 'envDepth', 'rate1', 'wave2', 'volume']) assert.equal(get(back, k), get(d, k), k);
  const c2 = program.toCommon(back); assert.ok(Math.abs(c2.pitch.envDepth - c.pitch.envDepth) < 0.01); assert.ok(Math.abs(c2.filter.lfo2 - c.filter.lfo2) < 0.01);
  const from = dw.objects[0], o = program.fromCommon(from.toCommon(from.init()), program.init()); assert.equal(o.data.length, 40); assert.ok(o.report.mapped.length > 5); assert.ok(from.fromCommon(c, from.init()).data);
  for (const ob of [step, touch]) { const e = any(ob); assert.equal(hex(ob.fromCommon(ob.toCommon(e), ob.init()).data), hex(e)); }
});
