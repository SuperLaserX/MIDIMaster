// Oberheim DPX-1: its messages, the Samples page and the demo unit. Its own program runs in oberheim-dpx1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { PARAMS, init, simulate, paramMsgs, loadBank, mirageText, _test } from '../js/devices/defs/oberheim-dpx1.js';
import * as S from '../js/devices/defs/oberheim-dpx1-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const { sound, B } = _test, ctx = { channel: 2 };
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
function desk() {
  const sim = simulate(), subs = new Set(), x = { sim, samples: sim.state.samples, errors: [], notes: [], fields: [], answer: {} };
  x.g = { entry: { model: 'DPX-1' }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { for (const r of sim.handle(m)) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.send = (files, st = S.stateOf(x.g)) => S.importSamples(x.g, st, { pick: async () => files.map(([name, b]) => ({ name, arrayBuffer: async () => buf(b) })), form: async (_t, fields, _ok, note) => { x.notes.push(note); x.fields.push(fields); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => S.readList(io, 15) });
  return x;
}

test('DPX-1: presets and controllers; presets of the hard disk range are never sent when it is connected', () => {
  const d = init(); d[B.preset] = 60; assert.deepEqual(paramMsgs('preset', d, ctx), [[0xc2, 60], [0xb2, 7, 127]]); assert.equal(def.gapAfter([0xc2, 60]), 100); d[B.hdx] = 1; assert.deepEqual(paramMsgs('preset', d, ctx), []);
  const p = PARAMS[0]; assert.equal(p.dynamic(d).options.length, 52); d[B.hdx] = 0; assert.equal(p.dynamic(d).options.length, 100);
  assert.deepEqual([0, 10, 12, 27, 31, 39, 44].map(mirageText), ['Upper + lower sound 1, program 1', 'Upper + lower sound 2, program 4', 'Upper + lower to program 1', 'Lower sound 3, program 4', 'Lower to program 4', 'Upper sound 2, program 3', 'Upper to program 1']);
  d[B.disk] = 1; assert.equal(p.dynamic(d).options.length, 48); d[B.disk] = 2; assert.deepEqual(p.dynamic(d).options.at(-1), [11, '11 (12 on the sampler)']); d[B.disk] = 0;
  d[B.number] = 21; d[B.value] = 9; assert.deepEqual(['value', 'number', 'hdx', 'volume', 'vibrato', 'sustain'].map((k) => paramMsgs(k, d, ctx)), [[[0xb2, 21, 9]], [], [], [[0xb2, 7, 127]], [[0xb2, 1, 0]], [[0xb2, 64, 0]]]);
  assert.ok(!PARAMS[B.number].options.some(([n]) => [1, 7, 31, 64].includes(n) || n > 121)); assert.equal(sound.sendAll.build(d, ctx).length, 4);
});
test('DPX-1: the page follows the panel, on its channel and on channel 1 (omni)', () => {
  let hear = null; const g = { ctx, objectData: { sound: init() }, transport: { on: (_e, f) => { hear = f; return () => {}; } } }, at = () => g.objectData.sound[B.preset];
  def.status(g); hear([0xc2, 5]); assert.equal(at(), 5); hear([0xc0, 6]); assert.equal(at(), 6); hear([0xc3, 7]); hear([0xb2, 7, 8]); assert.equal(at(), 6);
});
test('DPX-1: loading a bank asks, and only with the hard disk', async () => {
  const sent = [], said = [], api = { data: init(), ctx, needsConnection: () => true, send: (l) => sent.push(...l), toast: (t) => said.push(t) }, form = (bank) => async () => bank && { bank };
  await loadBank(api, form('3')); assert.deepEqual([sent, said.length], [[], 1]); api.data[B.hdx] = 1; await loadBank(api, form(null)); await loadBank(api, form('19')); await loadBank(api, form('0')); assert.deepEqual(sent, [[0xc2, 71], [0xc2, 52]]);
});
test('DPX-1: the demo unit takes channel, omni and bank messages as the unit', () => {
  const u = simulate({ channel: 2, hdx: true }), s = u.state; u.handle([0xc0, 5]); assert.equal(s.preset, 0); u.handle([0xc2, 5]); assert.equal(s.preset, 5); u.handle([0xc2, 55]); assert.deepEqual([s.preset, s.loaded], [5, 3]);
  u.handle([0xb2, 31, 64]); u.handle([0xc2, 7]); assert.deepEqual([s.preset, s.loaded, s.cc[31]], [5, 7, 0]);
  u.handle([0x92, 60, 1]); u.handle([0xb2, 125, 0]); u.handle([0xb2, 123, 0]); u.handle([0xb2, 124, 0]); assert.deepEqual([s.held.size, s.channel], [1, 16]);
});
test('DPX-1: a header, a packet, free words and numbers', () => {
  assert.deepEqual(S.sampleOf(S.headerMsg(5, 200, 22700, { start: 10, end: 150, alternate: true })), { n: 5, words: 200, rate: 44053, loop: { start: 10, end: 150, alternate: true }, added: false }); assert.equal(S.sampleOf(S.headerMsg(5, 200, 22700, null)).loop, null);
  const p = S.packetMsg(130, Uint16Array.from({ length: 7830 }, (_, i) => i & 4095)); assert.equal(p.length, 127); assert.deepEqual([p[4], (p[5] << 7 | p[6]) >> 2, p.slice(1, -1).reduce((a, b) => a ^ b, 0)], [2, 7800 & 4095, 0]);
  assert.deepEqual([S.periodOf(44100), S.periodOf(44053), S.periodOf(8000)], [22700, 22700, 125000]); assert.deepEqual([S.roomFor([]), S.roomFor([{ words: 524288 }])], [524287, 0]);
  assert.deepEqual([S.numbersFor(['a', 'b'], '3', new Set([4])), S.numbersFor(['a', 'b'], '127', new Set()), S.numbersFor(['x-sample-07.wav', 'sample-120.wav'], 'names', new Set([1])), S.numbersFor(['sample-07.wav'], 'names', new Set([7])), S.numbersFor(['sample-300.wav'], 'names', new Set())], [[3, 5], null, [7, 120], null, null]);
});
test('DPX-1: the list, saved files, and the same files back as the same samples', async () => {
  const x = desk(), before = new Map([...x.samples.samples].map(([n, s]) => [n, [...s.words]])), list = await x.list(); assert.deepEqual(list.map((s) => [s.n, s.words, s.rate, s.loop?.start]), [[0, 9001, 31250, undefined], [1, 6001, 31250, 5000], [2, 4001, 15625, undefined]]);
  const files = await S.saveSamples(x.g, list, { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 'dpx-1-samples.zip'); const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop.start, w.loop.end], [6000, 31250, 5000, 5999]);
  x.answer = { check: 'yes' }; const st = await x.send(files.map((f) => [f.name, f.bytes])); assert.deepEqual(x.errors, []); assert.equal(x.fields[0][0].value, 'names'); assert.match(x.notes[0], /clears the memory/);
  assert.deepEqual(new Map([...x.samples.samples].map(([n, s]) => [n, [...s.words]])), before); assert.deepEqual(await x.list(), st.list); assert.ok(st.adds); assert.equal(x.g.client.hold, null);
  const more = await x.send([['a.wav', wav([1, 2, 3, 4], 22050, { start: 1, end: 3, alternate: true })]], st); assert.match(x.notes[1], /words are free/); assert.ok(!x.fields[1][0].options.some((o) => ['0', '1', '2'].includes(o.value))); assert.deepEqual([...x.samples.samples.keys()], [0, 1, 2, 3]); assert.deepEqual(more.list[3], { n: 3, words: 5, rate: 22026, loop: { start: 1, end: 3, alternate: true }, added: true }); assert.deepEqual(await x.list(), more.list);
});
test('DPX-1: too long, no answer, a damaged packet, a transfer that breaks off', async () => {
  const x = desk(), tone = Array.from({ length: 200 }, (_, i) => i * 90); await assert.rejects(x.send([['a.wav', wav(tone, 44100)]], { adds: true, list: [{ n: 0, words: 524260 }] }), /too long: 27 words are free/);
  const send = x.g.transport.send; let n = 0; x.g.transport.send = (m) => { const b = Uint8Array.from(m); if (b[3] === 2 && n++ === 1) b[9] ^= 1; send(b); };
  x.answer = { check: 'yes' }; assert.ok((await x.send([['a.wav', wav(tone, 44100)]])).adds); assert.deepEqual(x.errors, []);
  x.g.transport.send = (m) => { if (m[3] === 2 && m[4] === 2) { send(Uint8Array.from([0xf0, 0x7e, 0, 2, 9, ...m.slice(5, -2), (m.at(-2) ^ 2 ^ 9), 0xf7])); } else send(m); };
  assert.deepEqual(await x.send([['a.wav', wav(tone, 44100)]]), { list: null, adds: false }); assert.match(x.errors.at(-1), /did not arrive\. The next sample you send clears/);
  x.g.transport.send = () => {}; assert.deepEqual(await x.send([['a.wav', wav(tone, 44100)]]), { list: null, adds: false }); assert.match(x.errors.at(-1), /did not answer/);
});
test('DPX-1: the page draws its list', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); S.stateOf(x.g).list = [{ n: 7, words: 4001, rate: 15625, loop: { start: 10, end: 300, alternate: true } }]; def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''); assert.match(text(root), /07 4,001 0\.26 s 15\.6 kHz 10 to 300, back and forth/); assert.match(text(root), /520,286 of 524,288 words free/);
});
