// Samples of the Yamaha TG500 as WAV files (js/devices/defs/yamaha-tg500-samples.js), with the demo unit. With the unit's own
// software: yamaha-tg500-samples-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/yamaha-tg500.js';
import { tg500Simulator } from '../js/devices/defs/yamaha-tg500-sim.js';
import * as S from '../js/devices/defs/yamaha-tg500-samples.js';
import * as R from '../js/devices/defs/yamaha-sample-rates.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
const ramp = (n) => Array.from({ length: n }, (_, i) => ((i * 7919) % 65536) - 32768);
function desk(modules = 1) {
  const sim = tg500Simulator({ modules }), subs = new Set(), x = { sim, errors: [], notes: [], fields: [], answer: {}, sent: [] };
  x.g = { entry: { model: 'TG500' }, ctx: { deviceId: 0, channel: 0, data: {} }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.import = (name, bytes, list = null) => S.importSample(x.g, { list, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }], form: async (_t, fields, _ok, note) => { x.notes.push(note); x.fields.push(fields); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => S.readList(io, x.g.ctx) });
  return x;
}

test('TG500: rates, and the memory', () => {
  for (const hz of [48000, 44100, 32000, 24000, 22050, 16000]) { const { period, cents } = R.periodFor(hz); assert.ok(Math.abs(1e9 / period - hz) <= 2); assert.ok(Math.abs(cents) <= 3, `${hz}: ${cents}`); }
  assert.ok(R.ratesOf(20000).every((r) => r.hz !== 20000)); assert.ok(R.ratesOf(96000).every((r) => r.hz <= 48000)); assert.ok(R.ratesOf(11025).every((r) => r.hz >= 16000)); assert.match(R.ratesOf(23500, () => 'time')[0].text(4000), /^time, plays \d+ cents (high|low)$/);
  const l = (...w) => w.map((words) => ({ words })); assert.deepEqual([S.roomFor([]), S.roomFor(l(1)), S.roomFor(Array(64).fill({ words: 1 })), S.roomFor(l(262144, 262144))], [524280, 524000, 0, 0]);
  assert.deepEqual([S.pastEnd([], 256), S.pastEnd(l(1023 * 256), 256), S.pastEnd(l(1023 * 256), 240), S.pastEnd(l(1023 * 256), 241)], [0, 16, 0, 1]);
});
test('TG500: the list, saved files, and the same files as new samples', async () => {
  const x = desk(), list = await x.list(); assert.deepEqual(list, [{ n: 0, words: 9000, rate: 44100, bits: 16, loop: null }, { n: 1, words: 4000, rate: 32000, bits: 16, loop: { start: 2000, end: 3999 } }]);
  const files = await S.saveSamples(x.g, list, { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 'tg500-samples.zip'); assert.deepEqual(files.map((f) => f.name), ['tg500-sample-00.wav', 'tg500-sample-01.wav']);
  const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop], [4000, 32000, { start: 2000, end: 3999 }]);
  x.answer = { check: 'yes' }; const now = await x.import('a.wav', files[1].bytes); assert.deepEqual(x.errors, []); assert.deepEqual(x.sim.samples[2].words, x.sim.samples[1].words); assert.deepEqual(now[2], { ...list[1], n: 2 }); assert.deepEqual(await x.list(), now);
  assert.match(x.notes[1], /becomes sample 02 and replaces nothing/); assert.equal(x.g.client.hold, null);
  assert.ok(x.sent.every((m) => (m[1] === 0x7e && [1, 2, 3, 0x7d, 0x7f].includes(m[3])) || (m[1] === 0x43 && (m[2] >> 4 === 2 || (m[2] >> 4 === 1 && m[4] === 4))))); // (never message group 8, the panel's keys)
});
test('TG500: other rates, both loop directions, a full unit, no wave memory, no answer', async () => {
  const x = desk(), v = ramp(500), two = Array(2).fill({ words: 40 });
  assert.equal((await x.import('b.wav', wav(v, 44100, { start: 10, end: 400, alternate: true }), two)).length, 3); assert.deepEqual([...x.sim.samples[2].words].map((w) => w - 32768), v); assert.deepEqual([x.sim.samples[2].start, x.sim.samples[2].end, x.sim.samples[2].type], [10, 400, 1]);
  await x.import('c.wav', wav(v, 20000), Array(3).fill({ words: 40 })); assert.match(x.fields.at(-2)[0].options[0].label, /^22\.1 kHz: 551 words/);
  await assert.rejects(x.import('d.wav', wav(v, 44100), Array(64).fill({ words: 40 })), /has 64 samples/); await assert.rejects(x.import('d.wav', wav(v, 44100), [{ words: 262144 - 512 }]), /Make it 20 words shorter\. Nothing was sent/);
  const none = desk(0); assert.deepEqual(await none.list(), []); assert.equal(await none.import('e.wav', wav(v, 44100), []), null); assert.match(none.errors.at(-1), /refused the sample/);
  x.g.transport.send = () => {}; assert.equal(await x.list(), null); assert.match(x.errors.at(-1), /did not answer/);
});
test('TG500: the page draws its list', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''); assert.match(text(root), /The list was not read yet/);
  const find = (n, t) => (n.tagName?.toLowerCase() === 'button' && text(n) === t ? n : [...(n.childNodes ?? [])].map((c) => find(c, t)).find(Boolean)); await (find(root, 'Read list').onclick ?? find(root, 'Read list').click.bind(find(root, 'Read list')))();
  for (let i = 0; i < 100 && !/2 samples of 64/.test(text(root)); i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.match(text(root), /2 samples of 64, 52 blocks used/); assert.match(text(root), /2,000 to 3,999/);
});
