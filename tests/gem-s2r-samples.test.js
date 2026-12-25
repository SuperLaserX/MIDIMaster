// Samples of the Generalmusic S2R as WAV files (js/devices/defs/gem-s2r-samples.js), with the demo unit. With the unit's own
// software: gem-s2r-samples-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/gem-s2r.js';
import { demoUnit } from '../js/devices/defs/gem-s2r-demo.js';
import * as S from '../js/devices/defs/gem-s2r-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
const ramp = (n) => Array.from({ length: n }, (_, i) => (((i * 7919) % 16384) - 8192) & ~3);
function desk() {
  const sim = demoUnit(), subs = new Set(), x = { sim, places: sim.samples.places, errors: [], notes: [], fields: [], answer: {}, sent: [] };
  x.g = { entry: { model: 'S2R' }, ctx: { deviceId: 0, channel: 0, data: {} }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.import = (name, bytes, list) => S.importSample(x.g, { list, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }], form: async (_t, fields, _ok, note) => { x.notes.push(note); x.fields.push(fields); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => S.readList(io, 0) });
  return x;
}

test('S2R: free places, memory, rates, level', () => {
  assert.deepEqual([S.freeOf([]).length, S.freeOf([{ n: 0 }, { n: 2 }])[0], S.freeOf(Array.from({ length: 16 }, (_, n) => ({ n })))], [16, 1, []]);
  assert.deepEqual([S.roomFor([]), S.roomFor([{ words: 0xfffff }])], [500000, 0]); assert.deepEqual(S.ratesOf(96000).map((r) => r.hz), [48000, 44100, 32000, 22050, 16000, 11025, 8000]); assert.equal(S.ratesOf(37000)[0].hz, 37000);
  assert.equal(S.levelOf([8192, 16383, 8193]), 1); assert.equal(S.levelOf([0, 16382]), 0.5);
});
test('S2R: the list, saved files, and the same file as a new sample', async () => {
  const x = desk(); let list = await x.list(); assert.deepEqual(list, [{ n: 0, words: 3000, rate: 44100, loop: null }, { n: 1, words: 2000, rate: 32000, loop: { start: 1000, end: 1999 } }]);
  const files = await S.saveSamples(x.g, list, { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 's2r-samples.zip'); assert.deepEqual(files.map((f) => f.name), ['s2r-sample-00.wav', 's2r-sample-01.wav']);
  const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop], [2000, 32000, { start: 1000, end: 1999 }]);
  x.answer = { check: 'yes', place: '9' }; list = await x.import('a.wav', files[1].bytes, list); assert.deepEqual(x.errors, []); assert.deepEqual(x.places.get(9), x.places.get(1)); assert.deepEqual(list.at(-1), { n: 9, words: 2000, rate: 32000, loop: { start: 1000, end: 1999 } });
  assert.match(x.notes[1], /Select a place that the S2R shows as empty/); assert.deepEqual(x.fields[1][0].options.map((o) => o.value)[0], '2'); assert.equal(x.g.client.hold, null); assert.ok(x.sent.every((m) => m[1] === 0x7e && [1, 2, 3, 0x7d, 0x7f].includes(m[3])));
});
test('S2R: both loop directions, a fitted first word, a used place, a message on its display', async () => {
  const x = desk(), v = ramp(500); let list = [{ n: 0, words: 3000, rate: 44100, loop: null }, { n: 1, words: 2000, rate: 32000, loop: { start: 1000, end: 1999 } }];
  list = await x.import('b.wav', wav(v, 44100, { start: 10, end: 400, alternate: true }), list); assert.equal(list[2].loop.alternate, true); assert.deepEqual([...x.places.get(2).words].map((w) => (w - 8192) * 4), v);
  const far = [...v]; far[0] = 0; far[10] = 24000; x.answer = {}; list = await x.import('c.wav', wav(far.map((q, i) => (i > 8 && i < 12 ? 24000 : q)), 44100, { start: 10, end: 400 }), list); assert.equal(x.places.get(3).words[0], x.places.get(3).words[10]); assert.match(x.notes.at(-1), /Detune works only if/);
  const sent = x.sent.length; assert.equal(await x.import('d.wav', wav(v, 44100), list.slice(0, 2)), null); assert.match(x.errors.at(-1), /Place 02 has a sample now.*Nothing was sent/); assert.ok(x.sent.slice(sent).every((m) => m[3] !== 1));
  x.sim.samples.deaf = true; assert.equal(await x.import('e.wav', wav(v, 44100), list), null); assert.match(x.errors.at(-1), /did not answer\. Nothing was sent/); x.sim.samples.deaf = false; assert.equal(x.places.size, 4);
  await assert.rejects(x.import('f.wav', wav(v, 44100), Array.from({ length: 16 }, (_, n) => ({ n, words: 9 }))), /All 16 places/);
  const send = x.g.transport.send, from = x.sent.length; x.g.transport.send = (m) => { if (m[3] === 1) x.g.job.stop(); send(m); }; assert.equal(await x.import('g.wav', wav(v, 44100), list), null); assert.equal(x.sent.slice(from).some((m) => m[3] === 2), false); assert.equal(x.sent.at(-1)[3], 0x7d); assert.equal(x.places.size, 4);
});
test('S2R: the page draws its list', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''); assert.match(text(root), /The list was not read yet/);
  const find = (n, t) => (n.tagName?.toLowerCase() === 'button' && text(n) === t ? n : [...(n.childNodes ?? [])].map((c) => find(c, t)).find(Boolean)); (find(root, 'Read list').onclick ?? find(root, 'Read list').click.bind(find(root, 'Read list')))();
  for (let i = 0; i < 400 && !/2,000/.test(text(root)); i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.match(text(root), /01 2,000 0\.06 s 32\.0 kHz loop/);
});
