// The sampler tools without a page (js/core/sample/): files, edits, slices, conversion, the folder. All sounds are made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { probe, readAudio, wavBytes, timeText, formatText } from '../js/core/sample/file.js';
import * as E from '../js/core/sample/edit.js';
import { SampleFolder, memoryDir, findFolder, safeName } from '../js/core/sample/folder.js';
import { refusal, target, convert, convertFile, memorySeconds, sampleName, partName } from '../js/core/sample/convert.js';

const sine = (n, rate, f, a = 0.5) => Float32Array.from({ length: n }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / rate));
const blob = (b) => new Blob([b]);
const rms = (x, a = 0, b = x.length) => Math.sqrt(x.subarray(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
const db = (x) => 20 * Math.log10(x);

/** An AIFF file by its published layout (big-endian, the rate an 80-bit float). */
function aiff(rate, bits, frames, channels) {
  const width = bits / 8; const n = frames[0].length; const data = Buffer.alloc(n * channels * width);
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) data.writeIntBE(frames[c][i], (i * channels + c) * width, width);
  const comm = Buffer.alloc(18); comm.writeInt16BE(channels, 0); comm.writeUInt32BE(n, 2); comm.writeInt16BE(bits, 6);
  const e = Math.floor(Math.log2(rate)); comm.writeUInt16BE(16383 + e, 8); comm.writeBigUInt64BE(BigInt(rate) << BigInt(63 - e), 10);
  const chunk = (id, b) => { const h = Buffer.alloc(8); h.write(id); h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b, Buffer.alloc(b.length & 1)]); };
  const body = Buffer.concat([Buffer.from('AIFF'), chunk('NAME', Buffer.from('abc')), chunk('COMM', comm), chunk('SSND', Buffer.concat([Buffer.alloc(8), data]))]);
  return new Uint8Array(chunk('FORM', body));
}

test('WAV files: written in every format, told from their first bytes, read back exactly', async () => {
  for (const [bits, float, full] of [[16, false, 32768], [24, false, 8388608], [32, false, 2147483648], [32, true, 1]]) {
    const a = float ? [0, 1.5, -0.25, 1e-9] : [0, full - (bits === 32 ? 128 : 1), -full, 1 * (bits === 32 ? 128 : 1)].map((x) => x / full);
    const ch = [Float32Array.from(a), Float32Array.from([...a].reverse())];
    const b = wavBytes({ channels: ch, rate: 48000, bits, float });
    const i = await probe(blob(b));
    assert.deepEqual([i.kind, i.rate, i.bits, i.float, i.channels, i.frames, i.problem], ['wav', 48000, bits, float, 2, 4, null]);
    const r = readAudio(b); assert.deepEqual([r.bits, r.float, r.rate, r.frames], [bits, float, 48000, 4]); assert.deepEqual(r.channels.map((x) => [...x]), ch.map((x) => [...x]));
  }
  const odd = wavBytes({ channels: [new Float32Array(3)], rate: 44100, bits: 24 }); assert.equal(odd.length % 2, 0);
});

test('other files: AIFF, extended headers, cut short, compressed, empty', async () => {
  const a = aiff(44100, 24, [[0, 8388607, -8388608]], 1); const i = await probe(blob(a));
  assert.deepEqual([i.kind, i.rate, i.bits, i.channels, i.frames, i.problem], ['aiff', 44100, 24, 1, 3, null]);
  assert.deepEqual([...readAudio(a).channels[0]], [0, Math.fround(8388607 / 8388608), -1]);
  const w = wavBytes({ channels: [sine(100, 44100, 440)], rate: 44100 });
  const x = new Uint8Array(w.length + 24); x.set(w.subarray(0, 36)); x.set(w.subarray(36), 60); const v = new DataView(x.buffer);
  v.setUint32(4, x.length - 8, true); v.setUint32(16, 40, true); v.setUint16(20, 0xfffe, true); v.setUint16(36, 22, true); v.setUint16(44, 1, true);
  const e = await probe(blob(x)); assert.deepEqual([e.extended, e.float, e.frames, e.problem], [true, false, 100, null]); assert.equal(readAudio(x).frames, 100);
  assert.equal((await probe(blob(w.slice(0, 144)))).frames, 50, 'what is there counts');
  const adpcm = w.slice(); new DataView(adpcm.buffer).setUint16(20, 17, true); assert.match((await probe(blob(adpcm))).problem, /Compressed/);
  assert.match((await probe(blob(new Uint8Array(50)))).problem, /Not a WAV/); assert.match((await probe(blob(new Uint8Array(0)))).problem, /empty/);
  assert.match((await probe(blob(wavBytes({ channels: [new Float32Array(0)], rate: 44100 })))).problem, /no sound/);
  assert.equal(timeText(63.25), '1:03.250'); assert.equal(timeText(59.9999), '1:00.000'); assert.equal(formatText({ rate: 44100, bits: 32, float: true, channels: 2 }), '44.1 kHz 32-bit float stereo');
});

test('edits: exact results, and the sound they start from stays as it is', () => {
  const x = [Float32Array.from([0.1, -0.5, 0.25, 0, 0.2, -0.1])]; const before = [...x[0]]; const f = (c) => [...c[0]].map((v) => Math.round(v * 1e4) / 1e4);
  assert.deepEqual(f(E.crop(x, 1, 3)), [-0.5, 0.25]); assert.deepEqual(f(E.cut(x, 1, 4)), [0.1, 0.2, -0.1]);
  assert.deepEqual(f(E.reverse(x, 1, 4)), [0.1, 0, 0.25, -0.5, 0.2, -0.1]); assert.deepEqual(f(E.reverse(x)), [-0.1, 0.2, 0, 0.25, -0.5, 0.1]);
  assert.deepEqual(f(E.normalize(x, 0)), [0.2, -1, 0.5, 0, 0.4, -0.2]); assert.deepEqual(f(E.gain(x, -20, 0, 2)), [0.01, -0.05, 0.25, 0, 0.2, -0.1]);
  assert.ok(Math.abs(E.toDb(E.peak(E.normalize(x, -6))) + 6) < 1e-4);
  const one = [new Float32Array(5).fill(1)]; assert.deepEqual(f(E.fade(one, 3, 'in')), [0, 0.5, 1, 1, 1]); assert.deepEqual(f(E.fade(one, 3, 'out')), [1, 1, 1, 0.5, 0]); assert.deepEqual(f(E.fade(one, 3, 'in', 'smooth')), [0, 0.7071, 1, 1, 1]);
  const two = [Float32Array.of(1, 0), Float32Array.of(0, -1)]; assert.deepEqual(f(E.mono(two)), [0.5, -0.5]); assert.deepEqual(f(E.mono(two, 'right')), [0, -1]); assert.deepEqual(f(E.mono(two, 'left')), [1, 0]);
  const quiet = new Float32Array(100); quiet[20] = 0.1; quiet[70] = -0.2; assert.deepEqual(E.soundRange([quiet]), [20, 71]); assert.deepEqual(E.soundRange([new Float32Array(9)]), [0, 9]);
  const silent = [new Float32Array(3)]; assert.equal(E.normalize(silent, 0), silent);
  assert.deepEqual([...x[0]], before);
});

test('zero crossings: the nearest, before, after, and none', () => {
  const s = [sine(4410, 44100, 100, 1)]; // crossings every 220.5 frames
  for (const at of [300, 441, 1000, 2000]) { const z = E.zeroCrossing(s, at); assert.ok(Math.abs(s[0][z]) < 0.02, `${at}: ${z}`); assert.ok(Math.abs(z - at) <= 111); assert.ok(E.zeroCrossing(s, at, 1) > at); assert.ok(E.zeroCrossing(s, at, -1) < at); }
  const flat = [new Float32Array(1000).fill(0.5)]; assert.equal(E.zeroCrossing(flat, 500, 0, 100), 500); assert.equal(E.zeroCrossing(flat, 0), 0); assert.equal(E.zeroCrossing(flat, 1000), 1000);
});

test('slices: equal parts, and the hits of a drum loop at the places they were put', () => {
  assert.deepEqual(E.equalParts(10, 3), [0, 3, 7, 10]);
  const rate = 44100; const at = [0, 11025, 16537, 22050, 33075, 38587]; const x = new Float32Array(44100); let seed = 3;
  at.forEach((p, k) => { for (let i = 0; i < 9000 && p + i < x.length; i++) { seed = (seed * 16807) % 2147483647; x[p + i] += (k % 2 ? 0.25 : 0.7) * Math.exp(-i / 1500) * (0.6 * Math.sin((2 * Math.PI * 80 * i) / rate) + 0.4 * (seed / 1073741823.5 - 1)); } });
  const h = E.hits([x], rate, { sensitivity: 60 });
  assert.equal(h.length, at.length + 1); at.forEach((p, i) => assert.ok(Math.abs(h[i] - p) <= rate * 0.006, `hit ${i}: ${h[i]} for ${p}`)); assert.equal(h.at(-1), x.length);
  assert.deepEqual(E.hits([sine(44100, rate, 220)], rate, { sensitivity: 60 }), [0, 44100], 'a steady tone has none');
  assert.equal(E.hits([x], rate, { sensitivity: 60, max: 3 }).length, 4);
});

test('tempo: a bar of four beats at 120 BPM is two seconds', () => { assert.equal(E.framesOf(4, 120, 44100), 88200); assert.equal(E.tempoOf(127008, 44100, 4).toFixed(2), '83.33'); });

test('another sample rate: the tone stays what it was, what does not fit is gone', async () => {
  for (const [from, to] of [[48000, 44100], [22050, 44100], [96000, 44100], [44100, 48000], [11025, 32000]]) {
    const [y] = await E.resample([sine(from, from, 1000)], from, to); assert.equal(y.length, to);
    const want = sine(to, to, 1000); let worst = 0; for (let i = 500; i < y.length - 500; i++) worst = Math.max(worst, Math.abs(y[i] - want[i]));
    assert.ok(db(worst / 0.5) < -80, `${from} to ${to}: ${db(worst / 0.5).toFixed(1)} dB`);
  }
  const [y] = await E.resample([sine(48000, 96000, 30000)], 96000, 44100); assert.ok(db(rms(y, 500, y.length - 500) / rms(sine(48000, 96000, 30000))) < -80, 'no alias of 30 kHz');
  assert.equal(await E.resample([new Float32Array(500000)], 48000, 44100, () => false), null, 'stopped');
});

const USE = { key: 'u', label: 'U', rates: { min: 32000, max: 96000 }, choices: [32000, 44100, 48000, 88200, 96000], bits: [16, 24], float: false, channels: 2 };
const info = (o) => ({ kind: 'wav', rate: 44100, bits: 16, float: false, channels: 1, frames: 100, extended: false, problem: null, ...o });
test('what a unit takes, and what a file becomes for it', async () => {
  assert.equal(refusal(info(), USE), null);
  assert.equal(refusal(info({ rate: 22050 }), USE), '22.05 kHz'); assert.equal(refusal(info({ bits: 32, float: true }), USE), '32-bit float'); assert.equal(refusal(info({ bits: 8 }), USE), '8-bit'); assert.equal(refusal(info({ channels: 6 }), USE), '6 channels'); assert.match(refusal(info({ kind: 'aiff' }), USE), /Not a WAV/);
  const t = (o, opts) => { const x = target(info(o), USE, opts); return [x.rate, x.bits, x.channels, x.same]; };
  assert.deepEqual(t({}), [44100, 16, 1, true]); assert.deepEqual(t({ extended: true }), [44100, 16, 1, false]); assert.deepEqual(t({ kind: 'aiff', bits: 24 }), [44100, 24, 1, false]);
  assert.deepEqual(t({ rate: 22050, bits: 8 }), [44100, 16, 1, false]); assert.deepEqual(t({ rate: 192000, bits: 32, float: true, channels: 2 }), [96000, 24, 2, false]); assert.deepEqual(t({ rate: 176400 }), [88200, 16, 1, false]); assert.deepEqual(t({ rate: 24000 }), [48000, 16, 1, false]);
  assert.deepEqual(t({ channels: 2 }, { mono: 'left', bits: 24, rate: 48000 }), [48000, 24, 1, false]); assert.deepEqual(t({}, { normalize: 0 }), [44100, 16, 1, false]);
  const b = wavBytes({ channels: [sine(100, 44100, 440)], rate: 44100 }); const same = await convertFile(b, await probe(blob(b)), USE, {}); assert.equal(same.bytes, b, 'untouched');
  const c = await convert({ rate: 48000, bits: 24, float: false, channels: [sine(4800, 48000, 440), new Float32Array(4800)] }, { rate: 44100, bits: 16, float: false, channels: 1 }, { normalize: -1 });
  const i = await probe(blob(c)); assert.deepEqual([i.rate, i.bits, i.channels, i.frames], [44100, 16, 1, 4410]); assert.ok(Math.abs(E.toDb(E.peak(readAudio(c).channels)) + 1) < 0.01);
  const L = [{ frames: 44100, rate: 44100, channels: 2 }, { frames: 96000, rate: 96000, channels: 1 }];
  assert.equal(memorySeconds(L, { per: 'length' }), 2); assert.ok(Math.abs(memorySeconds(L, { per: 'channel', rate: 44100 }) - (2 + 96 / 44.1)) < 1e-9);
});

test('names: the unit\'s characters and length, never twice', () => {
  const rule = { length: 16, chars: (c) => c >= 32 && c < 127 && !'"*/:<>?\\|'.includes(String.fromCharCode(c)) };
  assert.equal(sampleName('Größe: kick?.wav', rule), 'Gro_e_ kick_'); assert.equal(sampleName('A very long name for a kick.wav', rule), 'A very long name');
  assert.equal(sampleName('A very long name for a kick.wav', rule, new Set(['a very long name', 'a very long na 2'])), 'A very long na 3'); assert.equal(sampleName('....wav', rule), 'Sample'); assert.equal(sampleName('日本.wav', rule), '__');
  assert.equal(partName('A very long name', 0, 8, rule), 'A very long n 01'); assert.equal(partName('Beat', 99, 128, rule), 'Beat 100');
  for (const [n, ok] of [['a.wav', true], ['..', false], ['a/b', false], ['con.wav', false], ['x.', false], ['a\u0001', false], ['P01_Drum&FX', true]]) assert.equal(safeName(n), ok, n);
});

const W = (k) => wavBytes({ channels: [Float32Array.of(k / 10, 0)], rate: 44100 });
const card = () => memoryDir('SD', { 'ROLAND/MV/PROJECT/a.mvp': W(9), 'ROLAND/MV/SAMPLE/Kick.wav': W(1), 'ROLAND/MV/SAMPLE/P01/Bank.svz': new Uint8Array(40), 'ROLAND/MV/SAMPLE/Own/Snare.wav': W(2), 'ROLAND/MV/SAMPLE/.hidden': W(3) });
test('the folder: found from the card or any folder on the way, and only that folder', async () => {
  const path = ['ROLAND', 'MV', 'SAMPLE']; const c = card(); const mv = c.sub('ROLAND').sub('MV');
  for (const d of [c, c.sub('ROLAND'), mv, mv.sub('SAMPLE')]) assert.equal(await findFolder(d, path), mv.sub('SAMPLE'), d.name);
  assert.equal(await findFolder(mv.sub('PROJECT'), path), null); assert.equal(await findFolder(memoryDir('X'), path), null);
  const f = new SampleFolder(mv.sub('SAMPLE')); const l = await f.list();
  assert.deepEqual(l.files.map((x) => x.path), ['Kick.wav', 'Own/Snare.wav', 'P01/Bank.svz']); assert.deepEqual(l.folders, ['Own', 'P01']);
  for (const p of ['../PROJECT/x.wav', '..\\x.wav', 'Own/../../x.wav']) await assert.rejects(f.write(p, W(1)), /cannot be/, p);
  await assert.rejects(f.read('../PROJECT/a.mvp'), /cannot be/);
});
test('the folder: writing never replaces unasked, names in any case, moves compare before the old file goes', async () => {
  const c = card(); const f = new SampleFolder(c.sub('ROLAND').sub('MV').sub('SAMPLE'));
  await assert.rejects(f.write('kick.WAV', W(5)), /already there/); await f.write('Kick.wav', W(5), { replace: true }); assert.deepEqual(await f.read('Kick.wav'), W(5));
  await assert.rejects(f.move('Kick.wav', 'Own/Snare.wav'), /already there/); assert.deepEqual(await f.read('Kick.wav'), W(5));
  await f.move('Kick.wav', 'Own/Boom.wav'); assert.equal(await f.exists('Kick.wav'), false); assert.deepEqual(await f.read('Own/Boom.wav'), W(5));
  await f.move('Own/Boom.wav', 'Own/BOOM.wav'); assert.deepEqual((await f.list()).files.map((x) => x.path), ['Own/BOOM.wav', 'Own/Snare.wav', 'P01/Bank.svz']);
  for (const go of [() => f.remove('P01/Bank.svz'), () => f.move('P01/Bank.svz', 'x.wav'), () => f.write('P01/Bank.svz', W(1), { replace: true }), () => f.move('Own/BOOM.wav', 'Own/x.svz')]) await assert.rejects(go(), /left alone/);
  await assert.rejects(f.removeFolder('Own'), /not empty/); await assert.rejects(f.removeFolder(''), /kept/); await assert.rejects(f.makeFolder('own'), /already there/);
  await f.remove('Own/BOOM.wav'); await f.remove('Own/Snare.wav'); await f.removeFolder('Own'); await f.makeFolder('New'); assert.deepEqual((await f.list()).folders, ['New', 'P01']);
  const ro = new SampleFolder(c.sub('ROLAND').sub('MV').sub('SAMPLE'), { readOnly: true }); await assert.rejects(ro.write('a.wav', W(1)), /reading only/); await assert.rejects(ro.makeFolder('a'), /reading only/);
});
test('the folder: a copy that comes back different is reported, a new broken file is taken away', async () => {
  const root = memoryDir('SAMPLE', { 'a.wav': W(1) }); const make = root.getFileHandle;
  root.getFileHandle = async (n, o) => { const x = await make(n, o); if (n === 'b.wav') x.getFile = async () => new File([W(7)], n); return x; };
  const f = new SampleFolder(root); await assert.rejects(f.write('b.wav', W(1)), /not copied right/); assert.deepEqual((await f.list()).files.map((x) => x.name), ['a.wav']);
  await assert.rejects(f.move('a.wav', 'b.wav'), /not copied right/); assert.deepEqual(await f.read('a.wav'), W(1), 'the old one is still there');
});

test('a unit with fixed rates (exact) takes only those, and a rate between them goes up to the next one', () => {
  const use = { rates: { min: 11025, max: 48000 }, exact: true, choices: [11025, 22050, 44100, 48000], bits: [16], channels: 2 };
  const file = (rate) => ({ kind: 'wav', channels: 1, rate, bits: 16, float: false });
  for (const r of use.choices) assert.equal(refusal(file(r), use), null);
  for (const r of [8000, 16000, 24000, 32000, 40000, 96000]) assert.ok(refusal(file(r), use), `${r}`);
  const to = (rate, opts) => target(file(rate), use, opts).rate;
  assert.deepEqual([16000, 24000, 32000, 40000, 88200, 96000].map((r) => to(r)), [48000, 48000, 44100, 44100, 44100, 48000]);
  assert.equal(to(44100, { rate: 16000 }), 44100, 'a rate the unit does not take is not used');
  assert.equal(target(file(44100), use).same, true);
});
