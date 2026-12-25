// Samples of the GEM Equinox as WAV files (js/devices/defs/gem-equinox-samples.js), with the demo unit. With the unit's own
// software: gem-equinox-samples-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/gem-equinox.js';
import * as S from '../js/devices/defs/gem-equinox-samples.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
const ramp = (n) => Array.from({ length: n }, (_, i) => (((i * 7919) % 65536) - 32768) & ~3);
function desk() {
  const sim = def.simulate(), subs = new Set(), x = { sim, places: sim.samples.places, errors: [], notes: [], answer: {}, sent: [] };
  x.g = { entry: { model: 'Equinox' }, ctx: { deviceId: 0, channel: 0, data: {} }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.import = (name, bytes, list) => S.importSample(x.g, { list, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }], form: async (_t, fields, _ok, note) => { x.notes.push(note); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  return x;
}
const TWO = () => [{ n: 0, words: 3000, rate: 44100, loop: null }, { n: 1, words: 2000, rate: 32000, loop: { start: 1000, end: 1999 } }];

test('Equinox: free places and rates', () => {
  assert.deepEqual([S.freeOf([]), S.freeOf([0, 2]), S.freeOf(Array.from({ length: 32 }, (_, n) => n))], [0, 1, -1]); assert.deepEqual(S.ratesOf(96000)[0].hz, 48000);
});
test('Equinox: the list on the page, saved files, and the same file as a new sample', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''), find = (n, t) => (n.tagName?.toLowerCase() === 'button' && text(n) === t ? n : [...(n.childNodes ?? [])].map((c) => find(c, t)).find(Boolean));
  assert.match(text(root), /The list was not read yet/); (find(root, 'Read list').onclick ?? find(root, 'Read list').click.bind(find(root, 'Read list')))();
  for (let i = 0; i < 400 && !/2,000/.test(text(root)); i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.match(text(root), /01 2,000 0\.06 s 32\.0 kHz loop/);
  const files = await S.saveSamples(x.g, TWO(), { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 'equinox-samples.zip'); const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop], [2000, 32000, { start: 1000, end: 1999 }]);
  x.answer = { check: 'yes' }; const list = await x.import('a.wav', files[1].bytes, TWO()); assert.deepEqual(x.errors, []); assert.deepEqual(x.places.get(2), x.places.get(1)); assert.deepEqual([list.length, list[2], list.places], [3, { n: 2, words: 2000, rate: 32000, loop: { start: 1000, end: 1999 } }, [0, 1, 2]]);
  assert.equal(x.g.client.hold, null); assert.ok(x.sent.every((m) => m[1] === 0x7e && [1, 2, 3, 0x7d, 0x7f].includes(m[3])));
});
test('Equinox: a loop in both directions, an old list, empty places, a stop that waits for the first packet', async () => {
  const x = desk(), v = ramp(500); const list = await x.import('b.wav', wav(v, 44100, { start: 10, end: 400, alternate: true }), TWO()); assert.deepEqual(list[2].loop, { start: 10, end: 400 }); assert.match(x.notes[1], /place 02 and replaces nothing.*plays its loop forward only/); assert.deepEqual([...x.places.get(2).words].map((w) => w - 32768), v);
  const sent = x.sent.length; assert.equal(await x.import('d.wav', wav(v, 44100), TWO()), null); assert.match(x.errors.at(-1), /have changed.*Nothing was sent/); assert.ok(x.sent.slice(sent).every((m) => m[3] !== 1));
  await assert.rejects(x.import('f.wav', wav(v, 44100), Object.assign([], { places: [0, 5, 6] })), /several empty places/); await assert.rejects(x.import('f.wav', wav(v, 44100), Object.assign([], { places: Array.from({ length: 32 }, (_, n) => n) })), /All 32 places/);
  const send = x.g.transport.send, from = x.sent.length; x.g.transport.send = (m) => { if (m[3] === 1) x.g.job.stop(); send(m); }; assert.equal(await x.import('g.wav', wav(v, 44100), list), null); assert.deepEqual(x.sent.slice(from).map((m) => m[3]).filter((s) => s < 3 || s === 0x7d).slice(-2), [1, 2]); assert.equal(x.places.size, 3);
});
