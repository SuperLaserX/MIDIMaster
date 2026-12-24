// Samples of the Akai S612, S700 and X7000 as WAV files and back (js/devices/defs/akai-wav.js, js/core/sample/keep.js), with the
// demo units. Against the units' own code: the WAV steps of tools/akai/check_s612.mjs and check_s700.mjs (the -emu tests).
import test from 'node:test';
import assert from 'node:assert/strict';
import s612, * as A from '../js/devices/defs/akai-s612.js';
import s700 from '../js/devices/defs/akai-s700.js';
import * as B from '../js/devices/defs/akai-s700-common.js';
import x7000 from '../js/devices/defs/akai-x7000.js';
import { sampleFiles, openSample, ratesFor } from '../js/devices/defs/akai-wav.js';
import { wavOf, exactValues, readSound, toValues, checkOf } from '../js/core/sample/keep.js';
import { parseWav, writeWav, aiffToWav } from '../js/core/wav.js';
import { wavBytes } from '../js/core/sample/file.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.ok(a.length === b.length && a.every((v, i) => v === b[i]), m ?? 'the bytes differ');
const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), pcm = (b) => parseWav(buf(b));
const noise = (words, seed = 1) => { let x = seed; const d = new Uint8Array(2 * words); for (let i = 0; i < words; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; const v = (x >>> 12) & 0xfff; d[2 * i] = (v & 31) << 2; d[2 * i + 1] = v >> 5; } return d; };
const tone = (rate, seconds, { channels = 1, loop = null } = {}) => new Uint8Array(writeWav(Array.from({ length: channels }, (_, k) => Int16Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.round(15000 * Math.sin((i * 2 * Math.PI * 300 * (k + 1)) / rate)))), rate, loop));
const par = (o, k) => o.params.find((p) => p.key === k);
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
function device(def) {
  const T = def._test, sim = def.simulate(), subs = new Set(), said = [], asked = [], forms = [], o = Object.fromEntries(def.objects.map((x) => [x.key, x])); if (T.cur) Object.assign(T.cur, { sound: 0, program: 0, quick: false, extra: null });
  const g = { objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); } }, go = (b) => { for (const m of sim.handle(u8(b))) [...subs].forEach((f) => f(m)); };
  g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const x = { sim, g, o, T, said, asked, forms, zip: null, files: [], answer: {} };
  const api = (k) => ({ g, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), toast: (t) => said.push(t), confirm: async (_t, text) => { asked.push(text); return true; },
    form: async (title, fields, _ok, note) => { forms.push({ title, fields, note }); return x.answer && { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; },
    save: (b, name) => { x.zip = b; x.zipName = name; }, pick: async () => x.files.map(([name, b]) => ({ name, arrayBuffer: async () => buf(b) })) });
  x.read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; };
  x.act = (k, label) => o[k].actions.find((a) => a.label === label).run(api(k));
  x.set = (k, key, v) => { const d = g.objectData[k]; writeParam(d, par(o[k], key), v); for (const m of [].concat(o[k].sendParam(par(o[k], key), v, d, { loaded: g.loadedKeys }))) go(m); };
  x.unzip = async () => { const z = await readZip(new BytesSource(x.zip, 'a')); return Promise.all(z.entries.map(async (e) => [e.name, await z.read(e)])); };
  return x;
}

test('values and WAV files: every 12-bit value comes back; loops of WAV and AIFF, both directions', async () => {
  const all = Uint16Array.from({ length: 4096 }, (_, i) => i), w = wavOf(all, 15698, { start: 10, end: 99, alternate: true });
  eq(exactValues(w, 15698), all); assert.equal(exactValues(w, 15699), null); assert.equal(exactValues(tone(15698, 0.1, { channels: 2 }), 15698), null);
  assert.deepEqual(pcm(w).loop, { start: 10, end: 99, alternate: true }); assert.deepEqual(pcm(wavOf(all, 8000, { start: 10, end: 99 })).loop, { start: 10, end: 99 });
  assert.notEqual(checkOf(all), checkOf(all.map((v) => v ^ 1)));
  // an AIFF file with a back and forth loop
  const chunk = (id, b) => [...id].map((c) => c.charCodeAt(0)).concat([0, 0, b.length >> 8, b.length & 255], b), rate = [0x40, 0x0c, 0xfa, 0, 0, 0, 0, 0, 0, 0]; // 16000 Hz
  const body = [...[...'AIFF'].map((c) => c.charCodeAt(0)), ...chunk('COMM', [0, 1, 0, 0, 0, 100, 0, 16, ...rate]), ...chunk('MARK', [0, 2, 0, 1, 0, 0, 0, 20, 1, 65, 0, 2, 0, 0, 0, 80, 1, 66]), ...chunk('INST', [60, 0, 0, 127, 1, 127, 0, 0, 0, 2, 0, 1, 0, 2, 0, 0, 0, 0, 0, 0]), ...chunk('SSND', [...Array(8).fill(0), ...Array.from({ length: 200 }, (_, i) => i)])];
  const aiff = u8([...chunk('FORM', body)]); assert.deepEqual(pcm(aiffToWav(aiff)).loop, { start: 20, end: 79, alternate: true });
  const s = await readSound(aiff); assert.deepEqual([s.rate, s.frames, s.loop], [16000, 100, { start: 20, end: 79, alternate: true }]);
  assert.deepEqual((await toValues(s, { rate: 32000 })).loop, { start: 40, end: 159, alternate: true });
  // too loud for whole numbers: lowered, and said
  const loud = await toValues(await readSound(wavBytes({ channels: [Float32Array.from({ length: 50 }, (_, i) => (i & 1 ? 2 : -2))], rate: 8000, bits: 32, float: true })), { rate: 8000 });
  assert.ok(Math.abs(loud.lowered - 6.02) < 0.01); assert.deepEqual([...loud.samples.slice(0, 2)], [0, 4095]);
  await assert.rejects(readSound(u8([1, 2, 3])), /empty/); const packed = tone(8000, 0.1); packed[20] = 7; await assert.rejects(readSound(packed), /not read here/);
});

test('the two files: the same bytes again, also bits below the 12; changed, renamed and other files', async () => {
  const d = noise(5000), unit = { family: 'f', words: 6000 }; d[8] |= 3;
  const [w, j] = sampleFiles(d, { family: 'f', model: 'M', name: 'a', rate: 8000, keep: { x: 1 } }), open = (l, u = unit) => openSample(l, u);
  let r = await open([w, j]); eq(r.d, d); assert.deepEqual([r.changed, r.keep, r.name], [false, { x: 1 }, 'a']);
  r = await open([{ name: 'a.zip', bytes: zipBytes([w, j, { name: 'read.txt', bytes: u8([1]) }]) }]); eq(r.d, d); assert.deepEqual(r.ignored, ['read.txt']);
  r = await open([{ ...w, name: 'b.wav' }, j]); eq(r.d, d, 'renamed');
  const other = wavOf(new Uint16Array(5000).fill(7), 8000); r = await open([{ name: 'A.WAV', bytes: other }, j]); assert.equal(r.changed, true); assert.deepEqual([...r.d.slice(0, 2)], [7 << 2, 0]);
  for (const l of [[{ name: 'b.wav', bytes: other }, j], [{ name: 'a.wav', bytes: wavOf(new Uint16Array(4999), 8000) }, j]]) { r = await open(l); assert.ok(r.sound && r.apart && !r.d); }
  r = await open([w, j], { family: 'g', words: 6000 }); assert.ok(r.sound && r.apart, 'the file of another unit is a sound like any other');
  await assert.rejects(open([j]), /No WAV/); await assert.rejects(open([w, w]), /Select one sound. 2/);
  await assert.rejects(open([w, { name: 'a.json', bytes: new TextEncoder().encode('{"format":"akai-sample","version":2}') }]), /newer version/);
});

test('the rates offered: the nearest above the file\'s first, only those it fits in; too long is refused', () => {
  const unit = { rates: B.RATES, words: B.MAX_WORDS, model: 'S700' }, of = (rate, s) => ratesFor({ rate, frames: Math.round(rate * s) }, unit);
  assert.equal(of(44100, 0.5).list[0].hz, B.RATES.at(-1).hz); const l = of(22050, 0.5); assert.ok(l.list[0].hz >= 22050 && l.list[0].hz < 23400); assert.equal(of(15698, 1).list[0].hz, 15698);
  const long = of(44100, 2); assert.ok(long.list[0].hz < long.first.hz && long.list[0].words <= B.MAX_WORDS); assert.throws(() => of(44100, 9), /9\.00 s long\. The S700 holds 8\.3\d s at most/);
  assert.deepEqual([A.RATES[0], A.RATES.at(-1)].map((r) => [r.hz, r.key]), [[4000, 'C2'], [32000, 'C5']]);
});

test('S612: saved with its settings, sent back to a unit with others', () => fast(async () => {
  const x = device(s612); x.sim.state.sample = noise(A.WORDS); A.setPoints(x.sim.state.sound, { start: 100, end: 20000, loop: 5000 }, 'end'); const was = u8(x.sim.state.sound), d = await x.read('sample');
  assert.equal(s612.objects[1].actions.at(-1).disabled({ loadedKeys: new Set() }) !== null, true);
  x.answer = { name: 'My snare', rate: '22627' }; await x.act('sample', 'Save as WAV'); assert.equal(x.zipName, 'My_snare.zip');
  const [w] = (await x.unzip()).map((f) => f[1]), p = pcm(w); assert.deepEqual([p.frames, p.sampleRate, p.loop], [A.WORDS, 22627, { start: 5000, end: 19999 }]);
  const y = device(s612), before = u8(y.sim.state.sample), set = u8(y.sim.state.sound); y.sim.state.knob = 3; y.files = [['a.zip', x.zip]]; await y.act('sample', 'Import WAV');
  assert.equal(y.forms.length, 0, 'nothing to ask'); eq(y.g.objectData.sample, d); await y.act('sample', 'Send sample'); assert.match(y.asked[0], /saved with the WAV file/);
  eq(y.sim.state.sample, d); eq(y.sim.state.sound, was); await y.act('sample', 'Put back'); eq(y.sim.state.sample, before);
  const back = u8(y.sim.state.sound); assert.ok(back.every((v, i) => v === set[i] || i === A.PARAMS.find((q) => q.key === 'tune').offset));
}));

test('S612: another file: the rest of the memory is silence, the points are the file\'s, a short loop is told', () => fast(async () => {
  const x = device(s612); x.files = [['kick.wav', tone(44100, 0.5, { channels: 2, loop: { start: 4410, end: 13229 } })]]; await x.act('sample', 'Import WAV');
  const f = x.forms[0]; assert.match(f.note, /44\.1 kHz 16-bit stereo, 0\.50 s/); assert.deepEqual(f.fields.map((q) => q.key), ['rate', 'how']); assert.match(f.fields[0].options[0].label, /^32\.0 kHz: 16,000 words, own pitch at key C5$/);
  assert.match(x.said[0], /44\.1 kHz changed to 32\.0 kHz, 12 bits, 2 channels mixed to one\. It loops: the part after the loop is stored and does not sound\. The rest of the memory becomes silence/);
  const d = x.g.objectData.sample; assert.equal(d.length, A.SAMPLE_SIZE); assert.deepEqual([...d.slice(-2)], [0, 64]); const cut = readParam(x.sim.state.sound, par(s612.objects[0], 'filter'));
  await x.act('sample', 'Send sample'); eq(x.sim.state.sample, d); assert.deepEqual(A.points(x.sim.state.sound), { start: 0, end: 9600, loop: 3200, back: false }); assert.equal(readParam(x.sim.state.sound, par(s612.objects[0], 'filter')), cut, 'the rest stays');
  assert.deepEqual(A.pointsFor(500, { start: 0, end: 98 }).points, { scan: 2, end: 500, loop: 0 }); assert.match(A.pointsFor(500, { start: 0, end: 98 }).tell[0], /shorter than 100/); assert.equal(A.pointsFor(500, { start: 0, end: 99, alternate: true }).points.scan, 1);
  x.answer = null; const n = x.said.length; await x.act('sample', 'Import WAV'); assert.equal(x.said.length, n, 'stopped: nothing changes'); x.files = [['long.wav', tone(8000, 9)]]; await assert.rejects(x.act('sample', 'Import WAV'), /9\.00 s long/);
  // saved before it is sent, it comes back with its points
  x.files = [['kick.wav', tone(16000, 0.5)]]; x.answer = {}; await x.act('sample', 'Import WAV'); await x.act('sample', 'Save as WAV'); const side = JSON.parse(new TextDecoder().decode((await x.unzip())[1][1])); assert.deepEqual(side.keep, { hz: 16000, points: { scan: 2, end: 8000, loop: 0 } });
  x.answer = { with: 'no' }; await x.act('sample', 'Save as WAV'); x.files = [['s.zip', x.zip]]; await x.act('sample', 'Import WAV'); await x.act('sample', 'Send sample'); assert.doesNotMatch(x.asked.at(-1), /settings|points/);
}));

test('S700: saved from Start to End with its settings, sent back to another sound; the X7000 takes the same files', () => fast(async () => {
  const x = device(s700); await x.read('sound'); for (const [k, v] of [['mode', 4], ['filter', 31], ['tune', -3], ['start', 1000], ['loop', 9000]]) x.set('sound', k, v);
  const d = await x.read('wave'); await x.act('wave', 'Save as WAV'); const p = pcm((await x.unzip())[0][1]); assert.deepEqual([p.sampleRate, p.frames, p.loop], [15698, 15000, { start: 8000, end: 14999, alternate: true }]);
  for (const def of [s700, x7000]) {
    const y = device(def); y.T.cur.sound = 4; y.files = [['a.zip', x.zip]]; await y.act('wave', 'Import WAV'); eq(y.g.objectData.wave, d); const keys = u8(y.sim.state.sounds[4].subarray(0, 128));
    await y.act('wave', 'Send sample'); const s = y.sim.state.sounds[4]; eq(y.sim.state.waves[4].subarray(0, 30000), d.subarray(9)); eq(s.subarray(0, 128), keys, 'its key ranges stay');
    assert.deepEqual(D(s), { start: 0, end: 15000, loop: 8000 }); assert.deepEqual(['mode', 'filter', 'tune'].map((k) => readParam(s, par(y.o.sound, k))), [4, 31, -3]); assert.equal(s[128], 4);
    // changed on the unit since: a new save holds the values as they are now
    await y.read('sound'); y.set('sound', 'filter', 70); await y.act('wave', 'Save as WAV'); const k = JSON.parse(new TextDecoder().decode((await y.unzip())[1][1])).keep; assert.equal(u8(atob(k.sound).split('').map((c) => c.charCodeAt(0)))[15], 70);
  }
}));
const D = B.points;

test('S700: another file: a rate of the unit, its loop, silence up to 200 words; the read before the points are set', () => fast(async () => {
  const x = device(s700); x.T.cur.sound = 2; x.files = [['pad.wav', tone(22050, 0.5, { loop: { start: 2205, end: 6614 } })]]; await x.act('wave', 'Import WAV');
  const hz = B.RATES.find((r) => r.hz >= 22050).hz, w = Math.round(11025 * hz / 22050), at = (n) => Math.round(n * hz / 22050); assert.equal(B.wordsOf(x.g.objectData.wave), w);
  await x.act('wave', 'Send sample'); assert.deepEqual(D(x.sim.state.sounds[2]), { start: 0, end: at(6615), loop: at(2205) }); assert.match(x.asked[0], /Its mode becomes Looping/); assert.match(x.said.at(-1), /took every/); eq(x.sim.state.waves[2].subarray(0, 2 * w), x.g.objectData.wave.subarray(9));
  x.files = [['tick.wav', tone(15698, 0.005)]]; await x.act('wave', 'Import WAV'); assert.equal(B.wordsOf(x.g.objectData.wave), 200); assert.match(x.said.at(-1), /Silence was added/); assert.match(x.said.at(-1), /78 words|79 words/);
  assert.deepEqual(B.pointsFor(5000, { start: 100, end: 250, alternate: true }).points, { mode: 1, end: 5000, loop: 0 }); assert.deepEqual(B.pointsFor(5000, { start: 100, end: 250 }).points, { mode: 2, end: 251, loop: 100 });
}));
