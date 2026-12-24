// Samples of the Dynacord ADD-two, ADS and ADS-K as WAV files (js/devices/defs/dynacord-wav.js), with the demo unit. With the
// units' own software: dynacord-wav-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import addtwo from '../js/devices/defs/dynacord-addtwo.js';
import ads from '../js/devices/defs/dynacord-ads.js';
import adsk from '../js/devices/defs/dynacord-ads-k.js';
import { stepOf, rateOf, setRate, loopOf, settingsFor, sampleFiles, readSide, freeName } from '../js/devices/defs/dynacord-wav.js';
import { initSample, sampleName, sampleNumber, sampleLength } from '../js/devices/defs/dynacord-common.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';

const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), tone = (rate, n, loop, channels = 1) => new Uint8Array(writeWav(Array.from({ length: channels }, () => Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin(i / 9)))), rate, loop));
function desk(def) {
  const sim = def.simulate(), subs = new Set(), x = { said: [], asked: [], errors: [], files: [], answer: {}, sent: [], sim }, o = def.objects.find((q) => q.key === 'sample');
  const go = (m) => { x.sent.push([...m]); for (const r of sim.handle(Uint8Array.from(m)) ?? []) setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); };
  const g = { entry: { model: 'unit' }, objectData: {}, loadedKeys: new Set(), emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, transport: { send: go, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } }, client: { drain: async () => {}, send: async (m) => go(m) } };
  const api = {
    g, get data() { return g.objectData.sample ?? o.init(); }, setData: (d) => g.setObjectData('sample', d), toast: (t) => x.said.push(t), confirm: async (_t, text) => { x.asked.push(text); return true; },
    form: async (title, fields, _ok, note) => { x.asked.push(note); x.fields = fields; return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; },
    request: (m, match, map) => new Promise((ok, no) => { const f = (r) => { if (match(r)) { subs.delete(f); clearTimeout(t); ok(map(r)); } }, t = setTimeout(() => { subs.delete(f); no(new Error('no reply')); }, 300); subs.add(f); go(m); }),
    pick: async () => x.files.map(([name, d]) => ({ name, arrayBuffer: async () => buf(d) })), save: (d) => { x.zip = d; },
  };
  return Object.assign(x, { api, g, o, act: (label) => o.actions.find((a) => a.label.startsWith(label)).run(api), read: async (i) => { api.setData(await o.slots.fetch(api, 0, i)); return api.data; } });
}

test('rates as the unit counts them, loops, names', () => {
  // [Hz, the step the unit's program makes of its period (measured in the emulator)]
  for (const [hz, step] of [[3000, 250], [11025, 3134], [12345, 3385], [24000, 4858], [31250, 5443], [32000, 5496], [44100, 6206], [48000, 6394], [50000, 6485], [88200, 7742], [96000, 7930]]) assert.equal(stepOf(hz), step, `${hz} Hz`);
  for (const [hz, step] of [[2700, 16], [8000, 2423], [16000, 3959], [22050, 4670]]) assert.ok(Math.abs(stepOf(hz) - step) <= 1); // (at the edge of two steps)
  const d = initSample(0, 'A', 1000); for (const hz of [8000, 11025, 16000, 22050, 32000, 44100, 48000]) assert.equal(rateOf(setRate(d, hz)), hz);
  assert.equal(rateOf(initSample()), 44100);
  const l = { start: 0, end: 999, alternate: true }; assert.deepEqual(loopOf(settingsFor('A', 1000, 8000, l)), l); assert.equal(loopOf(settingsFor('A', 1000, 8000, null)), null);
  assert.equal(freeName('Kick', ['Kick      ', 'Kick2']), 'Kick3'); assert.equal(freeName('ABCDEFGHIJKL', ['ABCDEFGHIJ']), 'ABCDEFGHI2'); assert.equal(freeName('\u4e00', []), 'SAMPLE');
  const s = settingsFor('A', 50, 8000, null), [, j] = sampleFiles(new Uint16Array(50), s, { model: 'ADS', name: 'a' }); assert.deepEqual([...readSide(j.bytes).settings], [...s]);
  const bad = JSON.parse(new TextDecoder().decode(j.bytes)); bad.words = 60; assert.throws(() => readSide(new TextEncoder().encode(JSON.stringify(bad))), /damaged/); assert.equal(readSide(new TextEncoder().encode('{}')), null);
});

for (const [name, def] of [['ADD-two', addtwo], ['ADS', ads], ['ADS-K', adsk]]) test(`${name}: saved and imported again, a file of another program, too long, nothing read`, async () => {
  assert.equal(def.sds, false);
  const x = desk(def), n = x.sim.state.samples.length; assert.ok(x.o.actions[0].disabled(x.g));
  const d = await x.read(1); assert.equal(x.o.actions[0].disabled(x.g), null);
  await x.act('Save'); const z = await readZip(new BytesSource(x.zip, 'a')), wav = parseWav(buf(await z.read(z.entries[0]))); assert.deepEqual([wav.frames, wav.sampleRate, z.entries.length], [13000, 44100, 2]);
  x.files = [['a.zip', x.zip]]; await x.act('Import'); assert.deepEqual(x.errors, []); assert.equal(x.sim.state.samples.length, n + 1);
  const got = await x.read(n), want = Uint8Array.from(d); want[1] = n; sampleName.set(want, 'SNARE 12'); assert.deepEqual([...got], [...want]); assert.match(x.said.at(-1), /"SNARE 12" is sample 6 .*The same sample/); assert.equal(sampleNumber(x.api.data), n);
  x.files = [['Bell.wav', tone(96000, 2000, { start: 0, end: 1999 }, 2)]]; await x.act('Import'); const bell = await x.read(n + 1);
  assert.deepEqual([sampleName.get(bell).trim(), sampleLength(bell), rateOf(bell), loopOf(bell)], ['Bell', 1000, 48000, { start: 0, end: 999 }]); assert.match(x.said.at(-1), /96.0 kHz changed to 48.0 kHz, 16 bits, 2 channels mixed to one/);
  assert.ok(x.sent.filter((m) => m[1] === 0x7e && m[3] === 1).every((m) => m[19] === 0x7f || m[13] + m[14] + m[15] > 0), 'never a loop at 0');
  x.files = [['short loop.wav', tone(8000, 100, { start: 4, end: 6 })]]; await x.act('Import'); assert.match(x.said.at(-1), /too short for the unit/); assert.equal(loopOf(x.api.data), null);
  x.files = [['long.wav', tone(44100, 1100000)]]; await x.act('Import').catch((e) => assert.fail(e)); // (offered at the rates it fits in)
  assert.deepEqual(x.errors, []); assert.equal(rateOf(x.api.data), 32000);
  x.files = [['longer.wav', tone(8000, 1100000)]]; await assert.rejects(x.act('Import'), /holds 125\.\d+ s at most/);
  // nothing it sends is on the list of what is never sent
  assert.ok(x.sent.every((m) => m[1] === 0x7e || ![7, 8, 17, 20, 21, 22, 23, 24].includes(m[4])));
});
