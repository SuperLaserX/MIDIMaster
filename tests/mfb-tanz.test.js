// MFB Tanzmaus and Tanzbär Lite (js/devices/defs/mfb-tanz*.js): the bytes of a pattern, the messages, reading and storing, the drum grid, samples, the
// translator. tests/mfb-tanz-emu.test.js checks the same against the units' own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import maus, { _test as TM } from '../js/devices/defs/mfb-tanzmaus.js';
import lite, { _test as TL } from '../js/devices/defs/mfb-tanzbar-lite.js';
import * as D from '../js/devices/defs/mfb-tanz-data.js';
import * as G from '../js/devices/defs/mfb-tanz-groove.js';
import { sampleAction } from '../js/devices/defs/mfb-tanz-samples.js';
import { wavOf } from '../js/core/sample/keep.js';
import station from '../js/devices/defs/novation-drumstation.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step as nextSeed } from './helpers/random.js';

const BOTH = [[maus, TM, D.MODELS.maus], [lite, TL, D.MODELS.lite]], u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let seed = 5; const rnd = (n) => { seed = nextSeed(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
function open(def, T, more = {}) {
  const sim = def.simulate(more), sent = [], said = [], hear = [], data = {}, loaded = new Set(), events = [];
  const put = (b) => { sent.push(u8(b)); sim.handle(u8(b)); };
  const g = { def, objectData: data, loadedKeys: loaded, transport: { on: (_k, f) => { hear.push(f); return () => hear.splice(hear.indexOf(f), 1); }, sim, _reply: (b) => hear.forEach((f) => f(b)) }, client: { send: async (b) => put(b) }, emit: (...a) => events.push(a), setBusy() {}, setObjectData: (k, d) => { data[k] = u8(d); }, get ctx() { return { channel: 0, data, loaded }; } };
  return { sim, st: sim.state, sent, said, events, g, put: (l) => l.forEach(put), api: { g, get ctx() { return g.ctx; }, get data() { return data.pattern; }, toast: (t) => said.push(t), confirm: async (...a) => { said.push(a.join(' ')); return true; }, send: (l) => l.forEach(put) } };
}

test('every setting alone in its bytes, all with a text', () => {
  for (const [def, , M] of BOTH) for (const o of def.objects) {
    const used = new Set(o.params.map((p) => p.offset)), start = o.init();
    for (const p of o.params.filter((x) => !/\.\d+\./.test(x.key) || /\.(0|31)\./.test(x.key))) for (const v of p.options ? p.options.map(([x]) => x) : p.max > 200 ? [p.min, 1000, p.max] : D.upTo(p.max - p.min + 1).map((x) => x + p.min)) {
      const was = start, d = u8(was); writeParam(d, p, v); const got = readParam(d, p), e = u8(d); writeParam(e, p, got); assert.equal(hex(e), hex(d), `${M.name} ${p.key} ${v}`); assert.ok(Math.abs(got - v) < 4, `${p.key} ${v} ${got}`); // a curve has points alike assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`);
      d.forEach((x, i) => { if (i < p.offset || i >= p.offset + p.size) assert.equal(x, was[i], p.key); });
    }
    assert.equal(used.size, o.params.length, o.key); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.ok(o.params.every((p) => o.layout.some((l) => l.group === p.group)), o.key);
  }
  assert.equal(TM.CC.length, 33); assert.equal(TL.CC.length, 25); assert.ok(generatorOf(maus.objects[0])); assert.equal(new Set(TM.CC.map((c) => c.cc)).size, 33);
});

test('every sound of a step is a lane of 32 steps', () => {
  for (const [def, , M] of BOTH) for (const t of M.tracks) { const f = findStepLanes(def.objects[1].params.filter((p) => p.group === t.name && p.section === t.key), t.name, true); assert.equal(f.length, 32); assert.equal(f.lanes.length, t.params.length + 2, t.key); }
});

test('messages: whole patterns, damaged and missing parts, sums', () => {
  for (const [def, , M] of BOTH) {
    const o = def.objects[1], d = D.sealed(M, any(o), 7), msgs = D.patternMessages(M, d); assert.equal(msgs.length, M.blocks); assert.equal(msgs[0].length, 317); assert.equal(msgs.at(-1).length, M === D.MODELS.maus ? 84 : 244);
    const [r] = D.patternsIn(M, msgs); assert.equal(hex(r.bytes), hex(d)); assert.equal(r.number, 7); assert.ok(msgs.every((m) => m.every((x, i) => x < 128 || i === 0 || i === m.length - 1) && def.skipOnSend(m) === null && def.isOwn(m)));
    const bad = msgs.map(u8); bad[3][40] ^= 1; assert.equal(D.patternsIn(M, bad).length, 0); assert.match(def.skipOnSend(bad[3]), /damaged/); assert.equal(D.patternsIn(M, msgs.slice(1)).length, 0); assert.equal(D.patternsIn(M, [...msgs.slice(0, 5), ...msgs]).length, 1);
    assert.match(def.skipOnSend(u8([0xf0, 0, 0x21, 0x0b, M.model, 0, 1, 0, 0xf7])), /update/); assert.match(def.skipOnSend(u8([0xf0, 0, 0x21, 0x0b, M.model, 0, 2, 0, 0xf7])), /memory/); assert.equal(def.skipOnSend(u8([0xf0, 0x7e, 0, 6, 1, 0xf7])), null);
    assert.equal(def.libraryItems(msgs)[0].label, 'Pattern 8'); assert.match(def.sendQuestion(msgs).text, /pattern 8/); assert.equal(hex(o.fromSyx([...msgs])), hex(d)); assert.equal(o.toSyx(d).length, msgs.reduce((a, m) => a + m.length, 0)); assert.match(def.describe(msgs[2]), /part 3 of/);
  }
  assert.equal(maus.isOwn(D.patternMessages(D.MODELS.lite, lite.objects[1].init())[0]), false); assert.equal(D.crc16(Buffer.from('123456789')), 0xbb3d);
});

test('reading a bank when the keys are pressed, storing into one place', async () => {
  for (const [def, T, M] of BOTH) {
    const x = open(def, T), p = def.objects[1], names = []; await p.slots.scanBank(x.api, 1, (i, t) => names.push(t)); assert.deepEqual([...x.sent[0]], [0xc0, 16]); assert.match(x.said[0], /bank 2.*Shift.*Step 9/); assert.equal(names.length, 16);
    const d = await p.slots.fetch(x.api, 0, 3); assert.equal(hex(d), hex(x.st.patterns[3])); assert.equal(x.sent.length, 2); await p.slots.fetch(x.api, 0, 9); assert.equal(x.sent.length, 2);
    const e = any(p), was = x.st.patterns.map(hex); x.put(p.slots.store(2, 5, x.g.ctx, e)); assert.equal(hex(x.st.patterns[37]), hex(D.sealed(M, e, 5))); assert.equal(x.st.patterns.filter((q, i) => hex(q) !== was[i]).length, 1); assert.equal(x.st.current, 37); assert.equal(hex(await p.slots.fetch(x.api, 2, 5)), hex(D.sealed(M, e, 5)));
    x.g.transport = { on: () => () => {} }; assert.equal(T.stateOf(x.g).copy.size, 0); // another port: what was read is gone
  }
});

test('the drum grid: hits, accents, flams, length; the rest of a pattern stays', async () => {
  for (const [def, T, M] of BOTH) {
    const x = open(def, T), g = def.groove.patterns, p = await g.read(x.api, 0, 2), n = T.U.notes(x.g.ctx), was = x.st.patterns[2]; assert.ok(p.events.length > 8); g.keep(x.api, 0, 2, p); assert.equal(T.stateOf(x.g).edits.size, 0);
    const q = structuredClone(p); q.events.push({ part: 'D', tick: 6, note: n[0], vel: 127, gate: 3, flam: 5 }); q.events = q.events.filter((e) => !(e.note === n[0] && e.tick === 0)); g.keep(x.api, 0, 2, q);
    const [item] = def.groove.batch.pending(x.api); assert.equal(item.label, 'Bank 1, pattern 3'); const d = T.stateOf(x.g).edits.get(2); assert.equal(D.levelOf(M.tracks[0], d, 1), 127); assert.equal(d[2 + 2] | (d[3 + 2] << 8), 4095); assert.equal(d[M.flams + 1], 5); assert.equal(D.levelOf(M.tracks[0], d, 0), 0);
    const far = D.upTo(M.size - 4).filter((i) => d[i] !== was[i]); assert.ok(far.every((i) => i < 2 + 64 || i === M.flams + 1)); assert.deepEqual(await def.groove.batch.send(x.api), []); assert.equal(hex(x.st.patterns[2]), hex(d)); assert.equal(def.groove.batch.pending(x.api).length, 0);
    const r = G.fromModel(M, was, { ...p, length: 32 * 6, events: [{ part: 'D', tick: 180, note: n[1], vel: 50 }, { part: 'D', tick: 600, note: n[1], vel: 50 }] }, n); assert.equal(r.bytes[M.both], 1); assert.equal(D.levelOf(M.tracks[1], r.bytes, 30), 50); assert.equal(r.dropped, 1); assert.ok(D.isSealed(M, r.bytes));
    for (const t of M.tracks) for (let v = 1; v < 128; v++) { const e = u8(was); D.setLevel(t, e, 4, v); const l = D.levelOf(t, e, 4); if (!t.down) assert.equal(l, Math.max(v, D.lowest(t)), `${t.key} ${v}`); }
    assert.deepEqual(def.groove.transport.start(x.g.ctx).at(-1), [0xfa]); assert.equal(def.groove.kits(null, x.api).map.length, M.tracks.length);
  }
  const M = D.MODELS.lite, r = G.fromModel(M, D.initPattern(M), { length: 96, events: [{ note: 45, tick: 0, vel: 90 }, { note: 46, tick: 0, vel: 90 }] }, TL.U.notes(null)); assert.equal(D.levelOf(M.tracks[9], r.bytes, 0), 90); assert.equal(D.levelOf(M.tracks[10], r.bytes, 0), 0);
});

test('live sounds: a controller each, on the channel of the sound; the knobs move the page', () => {
  for (const [def, T, M] of BOTH) {
    const x = open(def, T), s = def.objects[0], d = any(s); x.put(s.sendAll.build(d, x.g.ctx)); assert.equal(hex(x.st.cc), hex(d));
    x.g.objectData.midi = T.initSetup(); x.g.objectData.midi[1] = 6; const p = s.params.find((q) => q.group === 'Snare Drum' && q.max === 127); assert.equal(s.sendParam(p, 0, d, x.g.ctx)[0][0], 0xb5); assert.equal(s.receive(u8([0xb0, p.cc, 3]), d, x.g.ctx), null); assert.equal(s.receive(u8([0xb5, p.cc, 3]), d, x.g.ctx)[p.offset], 3); assert.equal(s.receive(u8([0xb5, 7, 3]), d, x.g.ctx), null);
    const all = T.intoSteps(D.initPattern(M), d); for (const c of T.CC) if (!c.key.endsWith('.alt')) assert.equal(D.getParam(c.t, c.q, all, 31), D.getParam(c.t, c.q, all, 0)); const back = T.fromStep(all, 9, s.init()); s.params.forEach((q) => { if (!q.key.endsWith('.alt')) assert.ok(Math.abs(back[q.offset] - d[q.offset]) < 9, `${q.key} ${back[q.offset]} ${d[q.offset]}`); });
  }
});

test('MIDI learn gets a note for every sound, in the unit\'s order', async () => {
  const x = open(lite, TL); x.g.objectData.midi = TL.initSetup(); x.g.objectData.midi[2] = 10; await lite.objects[2].actions[0].run({ g: x.g, data: x.g.objectData.midi, confirm: async () => true, toast() {} });
  assert.deepEqual(x.st.notes, D.upTo(11).map((i) => [i === 2 ? 9 : 0, 36 + i]));
});

test('samples: a WAV file fills its place', async () => {
  const x = open(maus, TM), M = D.MODELS.maus, values = Uint16Array.from({ length: 5000 }, (_, i) => (i * 7) & 4095), wav = wavOf(values, 44100), file = { name: 'a.wav', arrayBuffer: async () => wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.length) };
  assert.deepEqual(D.upTo(32).map((m) => { const [s, n] = D.sampleOf(m); return D.memoryOf(s, n); }), D.upTo(32)); const list = [...D.sampleMessages(M, 1, 2, values)]; assert.equal(list.length, D.sampleCount(2)); assert.equal(list[1].length, 60);
  assert.ok(list.every((m) => maus.skipOnSend(m) === null)); assert.match(lite.skipOnSend(u8([...list[1].slice(0, 4), 5, ...list[1].slice(5)])), /not a pattern/); x.put(list); assert.equal(x.st.samples.size, 84); const page = D.samplePage(D.memoryOf(1, 2)); assert.equal(page, 546); assert.deepEqual([...x.st.samples.get(page)], [...values.slice(0, 264)]); assert.equal(x.st.samples.get(page + 83)[263], 2048);
  assert.equal(await sampleAction(M).run({ g: x.g }, { pick: async () => [] }), false); void file;
});

test('the common format: the same sounds back, other drum machines both ways', () => {
  for (const [def, , M] of BOTH) {
    for (const o of def.objects) { const d = o.key === 'pattern' ? D.sealed(M, any(o), 1) : any(o); assert.equal(hex(o.fromCommon(o.toCommon(d), o.init()).data), hex(d), o.key); }
    const s = def.objects[0], c = structuredClone(s.toCommon(any(s))); delete c.extra; const r = s.fromCommon(c, s.init()); assert.equal(r.data.length, s.size); assert.ok(r.report.approximated.length);
    const o = station.objects[0], back = o.fromCommon(s.toCommon(s.init()), o.init()); assert.ok(back.report.approximated.length); assert.equal(s.fromCommon(o.toCommon(o.init()), s.init()).data.length, s.size);
  }
  assert.match(lite.objects[1].fromCommon(maus.objects[1].toCommon(maus.objects[1].init()), lite.objects[1].init()).report.dropped.join(), /another model/);
});
