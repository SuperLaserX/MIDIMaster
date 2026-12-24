// The shared wavetable tools on the Evolver, the Prophet VS and the Pro 3 (queue row 72): each def's def.wavetables,
// from its own send / receive code; the Pro 3 byte-exact on Sequential's 32 add-on tables when they are in re/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import evolver, { requestWave, waveFrame, decodeWave, isWave } from '../js/devices/defs/dsi-evolver.js';
import vs from '../js/devices/defs/sequential-prophet-vs.js';
import pro3, { wavetableFrame, decodeWavetables, WT_SIZE } from '../js/devices/defs/seq-pro3.js';
import { requestFrame, WAVES, wavesFrame, wavesOf, waveSamples, isWaves, sdsWave, isSdsHeader } from '../js/devices/defs/sequential-prophet-vs-format.js';
import * as EV from '../js/devices/defs/dsi-evolver-wavetable.js';
import * as VS from '../js/devices/defs/sequential-prophet-vs-wavetable.js';
import * as P3 from '../js/devices/defs/seq-pro3-wavetable.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { harmonics } from '../js/core/wavetable/fft.js';

const ADDON = 're/sequential/pro3/sounds/Pro-3-Add-on-Wavetables-33-64/Pro 3 Add-on Wavetables 33-64/';
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
/** A device context that records what is sent and answers requests from `reply(bytes)`. */
function fakeG(reply = () => null) {
  const sent = [];
  return {
    sent,
    error: (e) => { throw e; },
    client: { send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)), request: async (bytes) => ({ raw: reply(Array.from(bytes)) }), pending: 0 },
  };
}
const table = (n, L, name = 'T') => fitTable({ name, frameLength: L, frames: generate('harmonics', { from: 1, to: 20 }, { frames: n, frameLength: L }) },
  { frameLength: L, frames: { min: 1, max: 999 }, depth: 16, float: false, names: null }).table;

test('the three defs opt in: a Wavetable tools page each, with their limits', () => {
  const lim = (def) => { const h = wavetableHook(def); return [h.page, h.frameLength, h.frames.min, h.frames.max, h.depth, h.names?.length ?? null, !!h.read, !!h.send]; };
  assert.deepEqual(lim(evolver), ['Wavetable tools', 128, 1, 32, 16, null, true, true]);
  assert.deepEqual(lim(vs), ['Wavetable tools', 128, 1, 32, 12, null, true, true]);
  assert.deepEqual(lim(pro3), ['Wavetable tools', 1024, 16, 16, 16, 8, false, true]);
});

test('Evolver: waveshapes from the chosen one, read and sent with its own messages; the Waveshapes page sees them', async () => {
  const hook = wavetableHook(evolver);
  const t = table(3, 128);
  const msgs = hook.toDevice(t, { slot: 100 });
  assert.equal(msgs.length, 3);
  assert.ok(msgs.every(isWave));
  assert.deepEqual(msgs.map((m) => m[5]), [100, 101, 102]);
  const back = hook.fromDevice(msgs);
  back.frames.forEach((f, k) => assert.ok(eq(f, t.frames[k]), `shape ${k} exact at 16 bits`));
  assert.throws(() => hook.toDevice(table(5, 128), { slot: 125 }), /pass shape 128/);
  // read: shapes 126-128 (n 125-127) answered from a fake unit
  const unit = new Map([[125, t.frames[0]], [126, t.frames[1]], [127, t.frames[2]]].map(([n, f]) => [n, waveFrame(n, Int16Array.from(f, (v) => Math.round(v * 32768)))]));
  const g = fakeG((req) => { assert.deepEqual(req.slice(0, -2), requestWave(0).slice(0, -2)); return unit.get(req[5]); });
  const read = await hook.read(g, 125);
  assert.equal(read.frames.length, 3);
  assert.ok(eq(read.frames[2], t.frames[2]));
  assert.ok(g.evolver.waves.has(127), 'the Waveshapes page\'s state has them');
  await hook.send(g, t, 96);
  assert.deepEqual(g.sent.map((m) => m[5]), [96, 97, 98]);
  assert.deepEqual(Array.from(decodeWave(g.sent[0]).samples), Array.from(g.evolver.waves.get(96)));
  const file = hook.files[0].write(t, { slot: 96 });
  assert.equal(hook.files[0].read(file.buffer)[0].frames.length, 3);
});

test('Prophet VS: 12-bit user waves, read from the waves dump, sent by sample dump; the Waves page sees them', async () => {
  const hook = wavetableHook(vs);
  const t = fitTable(table(4, 128), hook).table;
  const mem = VS.tableIntoMemory(t, 28);
  t.frames.forEach((f, k) => assert.deepEqual(Array.from(waveSamples(mem, 28 + k)), Array.from(f, (v) => Math.round(v * 2048) + 0), `wave ${28 + k}`));
  const dumps = hook.fromDevice(hook.toDevice(t, { slot: 5 }));
  assert.equal(dumps.frames.length, 4);
  dumps.frames.forEach((f, k) => assert.ok(eq(f, t.frames[k]), `sample dump ${k} reads back`));
  assert.throws(() => VS.tableToWaves(t, 29), /pass wave 31/);
  const dump = wavesFrame(mem);
  assert.ok(isWaves(dump));
  const g = fakeG((req) => { assert.deepEqual(req, requestFrame(WAVES)); return dump; });
  const read = await hook.read(g, 28);
  assert.equal(read.frames.length, 4);
  read.frames.forEach((f, k) => assert.ok(eq(f, t.frames[k])));
  assert.ok(eq(g.vs.waves, mem), 'the Waves page\'s memory');
  await hook.send(g, t, 0);
  assert.equal(g.sent.length, 4 * 4, 'a header and three packets a wave');
  assert.ok(isSdsHeader(g.sent[0]));
  assert.deepEqual(g.sent.slice(0, 4), sdsWave(0, Array.from(t.frames[0], (v) => Math.round(v * 2048))));
  assert.deepEqual(Array.from(waveSamples(g.vs.waves, 3)), Array.from(t.frames[3], (v) => Math.round(v * 2048) + 0));
  const file = hook.files[0].write(t, { slot: 0 });
  assert.equal(hook.files[0].read(file.buffer)[0].frames.length, 32);
  assert.ok(eq(wavesOf(Array.from(file)), VS.tableIntoMemory(t, 0)));
});

test('Pro 3: 16 waves of 1024 with band-limited copies for higher notes; send only', async () => {
  const hook = wavetableHook(pro3);
  const t = fitTable({ name: 'My table long', frameLength: 2048, frames: generate('shapes', {}, { frames: 64, frameLength: 2048 }) }, hook).table;
  assert.deepEqual([t.frames.length, t.frameLength, t.name], [16, 1024, 'My table']);
  const d = P3.tableToData(t, 40);
  assert.equal(d.length, WT_SIZE);
  assert.equal(d[0], 40);
  const msg = hook.toDevice(t, { slot: 40 });
  const [dec] = decodeWavetables(msg);
  assert.ok(eq(dec, d), 'the 6A message carries it (checksum right)');
  const back = P3.dataToTable(d);
  back.frames.forEach((f, k) => assert.ok(eq(f, t.frames[k]), `wave ${k}`));
  const w = (k, i) => ((d[9 + 2 * (k * 3072 + i)] << 8) | d[10 + 2 * (k * 3072 + i)]) << 16 >> 16;
  const lvl = (k, at, len) => Float64Array.from({ length: len }, (_, i) => w(k, at + i) / 32768);
  assert.ok(harmonics(lvl(15, 1024, 512), 257).mag.slice(256).every((m) => m < 1e-3), 'the 512 copy below its Nyquist');
  assert.ok(eq(lvl(15, 1536, 256), lvl(15, 1792, 256)), 'the 256 copy twice');
  assert.ok(eq(lvl(15, 2048, 128), lvl(15, 2944, 128)), 'the 128 copy eight times');
  const g = fakeG();
  await hook.send(g, t, 33);
  assert.equal(g.sent.length, 1);
  assert.equal(decodeWavetables(g.sent[0])[0][0], 33);
  assert.equal(hook.read, null);
});

test('Pro 3: Sequential\'s add-on tables go back byte for byte; a changed wave gets new copies, the rest stay', { skip: !fs.existsSync(ADDON) && 'no add-on tables in re/' }, () => {
  const hook = wavetableHook(pro3);
  const files = fs.readdirSync(ADDON).filter((f) => f.endsWith('.syx'));
  assert.ok(files.length >= 32);
  for (const f of files) {
    const buf = fs.readFileSync(ADDON + f);
    const [t] = hook.files[0].read(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
    const fitted = fitTable(t, hook);
    assert.deepEqual(fitted.notes, [], `${f}: nothing to fit`);
    const orig = decodeWavetables(Array.from(buf))[0];
    assert.ok(eq(P3.tableToData(fitted.table), orig), `${f}: byte-exact`);
  }
  const buf = fs.readFileSync(ADDON + files[8]);
  const [t] = hook.files[0].read(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  const orig = decodeWavetables(Array.from(buf))[0];
  const changed = { ...t, frames: t.frames.map((f, k) => (k === 3 ? Float32Array.from(f, (v) => v * 0.5) : f)) };
  const d = P3.tableToData(fitTable(changed, hook).table);
  for (let k = 0; k < 16; k++) {
    const a = orig.subarray(9 + k * 6144, 9 + (k + 1) * 6144), b = d.subarray(9 + k * 6144, 9 + (k + 1) * 6144);
    assert.equal(eq(a, b), k !== 3, `wave ${k}`);
  }
});
