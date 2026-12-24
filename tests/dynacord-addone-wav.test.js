// Sounds of the Dynacord ADD-one as WAV files (js/devices/defs/dynacord-addone-samples.js), with the demo unit. With the unit's
// own software: dynacord-addone-wav-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def from '../js/devices/defs/dynacord-addone.js';
import * as S from '../js/devices/defs/dynacord-addone-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav, parseWav } from '../js/core/wav.js';

installFakeDom();
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), wav = (values, rate, loop) => new Uint8Array(writeWav([Int16Array.from(values)], rate, loop));
function desk() {
  const sim = def.simulate(), subs = new Set(), x = { sim, errors: [], notes: [], fields: [], answer: {}, sent: [] };
  x.g = { entry: { model: 'Add One' }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message),
    transport: { send: (m) => { x.sent.push([...m]); for (const r of sim.handle(m) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); }, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  x.import = (name, bytes, list = null) => S.importSound(x.g, { list, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }], form: async (_t, fields, _ok, note) => { x.notes.push(note); x.fields.push(fields); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; } });
  x.list = () => startTransfer(x.g, { title: 'list', done: () => null, run: S.readList });
  return x;
}

test('ADD-one: rates, words and loops in the form of the unit', () => {
  for (let i = 0; i < 127; i++) assert.equal(S.stepOf(S.rateOf(i)), i);
  assert.deepEqual([S.rateOf(0), S.rateOf(4), S.rateOf(126), S.stepOf(200000), S.stepOf(100)], [50000, 44545, 1314, 0, 126]);
  const eight = [0, 1, 127, 128, 129, 255], normal = eight.map((s) => (((32768 + (s - 128) * 255) >> 2) << 2) - 32768);
  assert.deepEqual([...S.wordsOf(normal, 14).values], eight); assert.equal(S.wordsOf(normal, 14).bits, 8); assert.deepEqual([...S.wordsOf(eight.map((s) => (s - 128) << 8), 8).values], eight);
  const other = S.wordsOf([4, 8, 12], 14); assert.deepEqual([other.bits, ...other.values], [14, 8193, 8194, 8195]);
  const v = Uint16Array.from([1, 2, 3, 4, 5, 6]), of = (l) => { const r = S.forUnit(v, l); return [[...r.values].join(''), r.loop && [r.loop.start, r.loop.end]]; };
  assert.deepEqual(of(null), ['123456', null]); assert.deepEqual(of({ start: 1, end: 3 }), ['1234', [1, 3]]); assert.deepEqual(of({ start: 1, end: 4, alternate: true }), ['1234543'.slice(0, 7), [1, 6]]); assert.deepEqual(of({ start: 2, end: 2 }), ['123456', null]);
});
test('ADD-one: the list, saved files, and the same file as a new sound', async () => {
  const x = desk(), list = await x.list(); assert.deepEqual(list, [{ n: 1, words: 9000, rate: 44545, loop: null }, { n: 2, words: 6000, rate: 22273, loop: { start: 5000, end: 5999 } }]);
  const files = await S.saveSounds(x.g, list, { save: (_d, name) => { x.name = name; } }); assert.equal(x.name, 'add-one-sounds.zip'); assert.deepEqual(files.map((f) => f.name), ['add-one-sound-01.wav', 'add-one-sound-02.wav']);
  const w = parseWav(buf(files[1].bytes)); assert.deepEqual([w.frames, w.sampleRate, w.loop.start, w.loop.end], [6000, 22273, 5000, 5999]);
  x.answer = { check: 'yes' }; const now = await x.import('a.wav', files[1].bytes); assert.deepEqual(x.errors, []); assert.deepEqual([...x.sim.sounds[2].words], [...x.sim.sounds[1].words]); assert.deepEqual(await x.list(), now); assert.equal(now[2].loop.start, 5000);
  assert.equal(x.g.client.hold, null); assert.ok(x.sent.every((m) => (m[1] === 0x7e && [1, 2, 3, 0x7d, 0x7f].includes(m[3])) || (m[1] === 0x30 && m[3] === 2)));
});
test('ADD-one: files of other programs are changed and told; a full unit, no answer', async () => {
  const x = desk(), tone = Array.from({ length: 3000 }, (_, i) => Math.round(9000 * Math.sin(i / 9)));
  assert.equal((await x.import('b.wav', wav(tone, 44100, { start: 100, end: 2000 }))).length, 3); assert.match(x.fields[0][0].options[0].label, /^44\.5 kHz: 3,030 words/); assert.match(x.notes[1], /channel 1 .*The part after the loop is left out/); assert.equal(x.sim.sounds[2].start, 101);
  while (x.sim.sounds.length < 24) x.sim.sounds.push(x.sim.sounds[0]);
  await assert.rejects(x.import('c.wav', wav(tone, 44100), Array(24).fill({ words: 1 })), /RAM of the Add One is full/); assert.equal(await x.import('c.wav', wav(tone, 44100), []), null); assert.match(x.errors.at(-1), /refused the sound\. Its RAM is full/);
  assert.deepEqual([S.roomFor([]), S.roomFor([{ words: 32729 }]), S.roomFor([{ words: 32730 }]), S.roomFor(Array(24).fill({ words: 1 }))], [786393, 753625, 720857, 0]);
  x.sim.sounds.length = 0; x.g.transport.send = () => {}; assert.equal(await x.list(), null); assert.match(x.errors.at(-1), /did not answer/);
});
test('ADD-one: the page draws its list', async () => {
  const { h } = await import('../js/core/ui/dom.js'), root = h('div'), x = desk(); def.pages[0].view(root, x.g);
  const text = (n) => (n.childNodes?.length ? [...n.childNodes].map(text).join(' ') : n.textContent ?? ''); assert.match(text(root), /The list was not read yet/);
  const find = (n, t) => (n.tagName?.toLowerCase() === 'button' && text(n) === t ? n : [...(n.childNodes ?? [])].map((c) => find(c, t)).find(Boolean)); await (find(root, 'Read list').onclick ?? find(root, 'Read list').click.bind(find(root, 'Read list')))();
  for (let i = 0; i < 40 && !/44\.5 kHz/.test(text(root)); i++) await new Promise((ok) => { setTimeout(ok, 50); }); assert.match(text(root), /9,000 0\.20 s 44\.5 kHz -/); assert.match(text(root), /from 5,000/);
});
