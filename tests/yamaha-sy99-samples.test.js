// Samples of the Yamaha SY99 as WAV files (js/devices/defs/yamaha-sy99-samples.js), with the demo unit. With the unit's own
// software: yamaha-sy99-samples-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/yamaha-sy99.js';
import { sy99Simulator } from '../js/devices/defs/yamaha-sy99-sim.js';
import * as F from '../js/devices/defs/yamaha-sy99-format.js';
import * as S from '../js/devices/defs/yamaha-sy99-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
const ramp = (n) => Array.from({ length: n }, (_, i) => ((i * 7919) % 65536) - 32768);
function desk(kb = 512) {
  const sim = sy99Simulator({ kb }), subs = new Set(), x = { sim, errors: [], notes: [], fields: [], answer: {}, sent: [] };
  x.g = { entry: { model: 'SY99' }, ctx: { deviceId: 0, channel: 0, data: {} }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.import = (name, bytes, list = null) => S.importSample(x.g, { list, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }], form: async (_t, fields, _ok, note) => { x.notes.push(note); x.fields.push(fields); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: (io) => S.readList(io, x.g.ctx, (e, f) => x.g.transport.on(e, f)) });
  return x;
}

test('SY99: the unit\'s message about a sample, and free numbers', () => {
  // (as OS 1.57 sent it: sample 06 with a period of 31250 ns, without a loop)
  const body = [0x2d, 0x4d, 0x49, 0x44, 0x49, 0x2d, 0x30, 0x37, 1, 0x2a, 0, 0, 0x3c, 0, 0x16, 0, 2, 0, 0, 0, 0, 0, 0, 0], data = [...'LM  0040SA'].map((c) => c.charCodeAt(0)).concat(Array(14).fill(0), [0, 6], body);
  assert.deepEqual(S.infoOf(Uint8Array.from([0xf0, 0x43, 0, 0x7a, 0, data.length, ...data, 0x66, 0xf7])), { n: 6, name: '-MIDI-07', pitch: 599, rate: 32000, loop: '' });
  assert.equal(S.infoOf(Uint8Array.from([0xf0, 0x43, 0x10, 0x34, 0, 0, 0, 0, 0, 0, 0xf7])), null);
  assert.deepEqual([S.freeOf([]), S.freeOf([{ n: 0 }, { n: 2 }]), S.freeOf(Array.from({ length: 99 }, (_, n) => ({ n })))], [0, 1, -1]);
});
test('SY99: the list, saved files, and the same file as a new sample', async () => {
  const x = desk(); let list = await x.list(); assert.deepEqual(list.map((s) => [s.n, s.name, Math.round(s.rate / 100), s.loop, s.words]), [[0, 'DemoBell', 441, '', undefined], [1, 'DemoTone', 320, 'loop', undefined]]);
  const files = await S.saveSamples(x.g, list, { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 'sy99-samples.zip'); assert.deepEqual(files.map((f) => f.name), ['sy99-sample-01 DemoBell.wav', 'sy99-sample-02 DemoTone.wav']); assert.deepEqual(list.map((s) => s.words), [3000, 2000]);
  const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop], [2000, 32000, { start: 1000, end: 1999 }]);
  x.sim.mem.system[F.PROTECT_AT] = 1; x.answer = { check: 'yes' }; list = await x.import('a.wav', files[1].bytes, list); assert.deepEqual(x.errors, []); assert.deepEqual(x.sim.samples.get(2).words, x.sim.samples.get(1).words); assert.deepEqual([list[2].n, list[2].name, list[2].rate, list[2].words], [2, '-MIDI-03', 32000, 2000]);
  assert.match(x.notes[1], /becomes sample 03 and replaces nothing\. It needs 4 KB/); assert.equal(x.g.client.hold, null);
  assert.ok(x.sent.every((m) => (m[1] === 0x7e && [1, 2, 3, 0x7d, 0x7f].includes(m[3])) || (m[1] === 0x43 && (m[2] >> 4 === 2 || m.join() === [...F.protectOff({ deviceId: 0 })].join())))); // (never a panel key)
});
test('SY99: both loop directions, a full memory, an old list, a stop before the first packet, no answer', async () => {
  const x = desk(4), v = ramp(500), two = [{ n: 0 }, { n: 1 }]; for (const n of [0, 1]) x.sim.samples.get(n).words = new Uint16Array(200);
  let list = await x.import('b.wav', wav(v, 44100, { start: 10, end: 400, alternate: true }), two); assert.equal(list.length, 3); assert.deepEqual([...x.sim.samples.get(2).words].map((w) => w - 32768), v); assert.equal(list[2].loop, 'both ways');
  assert.equal(await x.import('c.wav', wav(ramp(1100), 44100), list), null); assert.match(x.errors.at(-1), /refused the sample.*Nothing was stored/); assert.equal(x.sim.samples.size, 3);
  assert.equal(await x.import('d.wav', wav(v, 44100), two), null); assert.match(x.errors.at(-1), /have changed.*Nothing was sent/); assert.equal(x.sim.samples.size, 3);
  // a stop at the header: one packet still goes out, then the cancel
  const send = x.g.transport.send, from = x.sent.length; x.g.transport.send = (m) => { if (m[1] === 0x7e && m[3] === 1) x.g.job.stop(); send(m); }; assert.equal(await x.import('e.wav', wav(v, 44100), list), null); assert.deepEqual(x.sent.slice(from).filter((m) => m[1] === 0x7e).map((m) => m[3]), [1, 2, 0x7d]);
  await assert.rejects(x.import('f.wav', wav(v, 44100), Array.from({ length: 99 }, (_, n) => ({ n }))), /has 99 samples/);
  x.g.transport.send = () => {}; assert.equal(await x.list(), null); assert.match(x.errors.at(-1), /did not answer/);
});
test('SY99: the page draws its list', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''); assert.match(text(root), /The list was not read yet/);
  const find = (n, t) => (n.tagName?.toLowerCase() === 'button' && text(n) === t ? n : [...(n.childNodes ?? [])].map((c) => find(c, t)).find(Boolean)); await (find(root, 'Read list').onclick ?? find(root, 'Read list').click.bind(find(root, 'Read list')))();
  for (let i = 0; i < 300 && !/DemoTone/.test(text(root)); i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.match(text(root), /01 DemoBell - 44\.1 kHz -/); assert.match(text(root), /02 DemoTone - 32\.0 kHz loop/);
});
