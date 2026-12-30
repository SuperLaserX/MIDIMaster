// The Casio RZ-1's samples as WAV files and back (js/devices/defs/casio-rz1-wav.js). Against the unit's own OS: casio-rz1-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/casio-rz1.js';
import * as W from '../js/devices/defs/casio-rz1-wav.js';
import * as M from '../js/devices/defs/casio-rz1-memory.js';
import * as S from '../js/devices/defs/casio-rz1-model.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { step } from './helpers/random.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), LAST = M.SAMPLE_SIZE - 1;
const memory = (link = 0) => { let s = 7 + link; const d = u8(Array.from({ length: M.SAMPLE_SIZE }, () => (s = step(s)) >> 12 & 255)); d[LAST] = link; return d; };
const file = (name, bytes) => ({ name, arrayBuffer: async () => u8(bytes).buffer });
const wav = (n, rate, ch = 1) => new Uint8Array(writeWav(Array.from({ length: ch }, () => Int16Array.from({ length: n }, (_, i) => 16384 * Math.sin(i / 7))), rate));
const action = (label) => def.objects.find((o) => o.key === 'samples').actions.find((a) => a.label.startsWith(label)).run;
function page(data, { files = [], loaded = true, connected = false, answer = {} } = {}) {
  const p = { said: [], asked: [], zip: null };
  p.api = { data, ctx: { loaded: new Set(loaded ? ['samples'] : []) }, g: { connected, setBusy() {} }, setData(d) { p.api.data = d; }, refresh() {}, toast: (t) => p.said.push(t), save: (b) => { p.zip = b; }, pick: async () => files,
    form: async (title, fields, ok, note) => { p.asked.push({ title, fields, note }); return answer && { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...answer }; } };
  return p;
}

test('RZ-1 WAV: every link saved and imported into another memory: the same bytes', async () => {
  for (const [link] of S.LINKS) {
    const d = memory(link), a = page(d); await action('Save')(a.api);
    const zip = await readZip(new BytesSource(a.zip, 'x.zip')), names = zip.entries.map((e) => e.name);
    assert.equal(names.filter((n) => n.endsWith('.wav')).length, W.groupsOf(d).length);
    const w = parseWav((await zip.read(zip.entries[0])).slice().buffer); assert.equal(w.sampleRate, 20833); assert.equal(w.channels.length, 1);
    const b = page(memory(0x40), { files: [file('rz1-samples.zip', a.zip)] }); await action('Import')(b.api);
    eq(b.api.data, d, `link ${link}`); assert.equal(b.asked.length, 0); assert.match(b.said[0], /same samples/);
  }
});

test('RZ-1 WAV: one saved file, or a changed one, goes to its own place', async () => {
  const d = memory(0x80), files = W.sampleFiles(d), other = memory(0x40), side = files.at(-1);
  assert.deepEqual(files.map((f) => f.name), ['rz1-sample-1-2.wav', 'rz1-sample-3.wav', 'rz1-sample-4.wav', 'rz1-samples.json']);
  const b = page(other, { files: [file(files[1].name, files[1].bytes), file(side.name, side.bytes)] }); await action('Import')(b.api);
  eq(b.api.data.slice(8192, 12288), d.slice(8192, 12288)); eq(b.api.data.slice(0, 8192), other.slice(0, 8192)); eq(b.api.data.slice(12288, LAST), other.slice(12288, LAST)); assert.equal(b.api.data[LAST], 0, '3 and 4 are apart');
  const loud = u8(files[2].bytes); loud[60] ^= 0x40; loud[61] ^= 0x40;
  const c = page(d, { files: [file(files[2].name, loud), file(side.name, side.bytes)] }); await action('Import')(c.api);
  assert.match(c.said[0], /1 changed/); assert.equal(c.api.data.filter((v, i) => i < W.END && v !== d[i]).length, 1); assert.equal(c.api.data[LAST], 0x80);
});

test('RZ-1 WAV: a new sound: only places it fits in, silence behind it, links as the place needs', async () => {
  const d = memory(0x80), run = async (w, o = {}, mem = d) => { const p = page(mem, { files: [file('kick.wav', w)], ...o }); await action('Import')(p.api); return p; };
  const places = (p) => p.asked[0].fields.find((f) => f.key === 'place').options.map((o) => o.label.replace(/ \(.*/, ''));
  let p = await run(wav(2000, 20833)); assert.equal(places(p).length, 7); assert.equal(p.api.data[LAST], 0); assert.match(p.said[0], /Samples 1 and 2 are no longer linked/);
  assert.ok(p.api.data.slice(2000, 4096).every((v) => v === 0)); eq(p.api.data.slice(4096, LAST), d.slice(4096, LAST));
  p = await run(wav(4093, 20833)); assert.deepEqual(places(p).slice(0, 4), ['Sample 1', 'Sample 2', 'Sample 3', 'Samples 1 and 2, linked'], 'sample 4 has 4,092');
  p = await run(wav(12000, 44100, 2), { answer: { place: '1', how: 'left' } }); assert.equal(p.api.data[LAST], 0xc0); assert.ok(p.api.data.slice(8192 + 5669, LAST).every((v) => v === 0));
  p = await run(wav(16380, 20833)); assert.deepEqual(places(p), ['Samples 1 to 4, linked']); assert.equal(p.api.data[LAST], 0x20);
  p = await run(wav(100, 20833), { answer: { place: '3' } }, memory(0x20)); assert.equal(p.api.data[LAST], 0); assert.match(p.said[0], /Samples 1 to 4 are no longer linked/);
  const quiet = u8(d); quiet[LAST] = 0; quiet.fill(0, 8192, 12288); p = await run(wav(100, 20833), {}, quiet); assert.equal(p.asked[0].fields.at(-1).value, '2', 'the silent one first');
  p = await run(wav(100, 20833), { answer: null }); eq(p.api.data, d); assert.equal(p.said.length, 0);
  for (const [[l]] of S.LINKS.map((x) => [x])) for (const g of [[0, 1], [3, 1], [0, 2], [2, 2], [0, 4]]) { const out = W.put(memory(l), g, new Uint16Array(10).fill(128)); assert.ok(M.samplesOk(out)); assert.ok(S.LINKS.some(([x]) => x === out[LAST]), 'a link the unit knows'); assert.ok(W.groupsOf(out).some(([f, n]) => f === g[0] && n === g[1])); }
});

test('RZ-1 WAV: refusals, and samples nobody read yet', async () => {
  const d = memory(), bad = async (files, re) => { const p = page(d, { files }); await assert.rejects(action('Import')(p.api), re); eq(p.api.data, d); };
  await bad([file('a.wav', wav(16400, 20833))], /at most/); await bad([file('a.wav', wav(9, 20833)), file('b.wav', wav(9, 20833))], /Select one sound/); await bad([file('a.txt', [1, 2])], /No WAV/);
  await bad([file('a.wav', wav(9, 20833)), file('x.json', new TextEncoder().encode('{"format":"casio-rz1-samples","version":2}'))], /newer version/);
  const none = page(new Uint8Array(M.SAMPLE_SIZE)); await action('Save')(none.api); assert.equal(none.zip, null); assert.match(none.said[0], /no sound/);
  const p = page(new Uint8Array(M.SAMPLE_SIZE), { files: [file('a.wav', wav(9, 20833))], loaded: false }); await action('Import')(p.api); assert.match(p.said[0], /replaces all four/);
});
