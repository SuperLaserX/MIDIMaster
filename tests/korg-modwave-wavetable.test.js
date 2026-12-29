// Korg modwave wavetables <-> the shared wavetable tools (queue row 72): the WaveTable item (the unit's database
// record and the link's payload), .mwwavetable, .mwbundle, .mwbackup; byte-exact on the user's files when they are
// there (D:/midi/modwave), and the def.wavetables hook row 71 wires.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as K from '../js/devices/defs/korg-modwave-wavetable.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { createTable } from '../js/core/wavetable/table.js';
import { generate } from '../js/core/wavetable/generate.js';

const ROOT = 'D:/midi/modwave';
const have = fs.existsSync(ROOT);
const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const table = (n, name = 'Test table') => ({ name, frameLength: 2048, frames: generate('harmonics', { from: 1, to: 40 }, { frames: n, frameLength: 2048 }) });

test('a new table: item and .mwwavetable written and read back (floats exact, name, size, uuid)', () => {
  const t = table(5);
  const item = K.writeItem(t, { now: 1700000000 });
  assert.equal(String.fromCharCode(...item.subarray(0, 4)), 'Korg');
  assert.ok(K.isWavetableItem(item));
  const back = K.readItem(item);
  assert.equal(back.name, 'Test table');
  assert.equal(back.frames.length, 5);
  back.frames.forEach((f, k) => assert.ok(eq(f, t.frames[k]), `frame ${k} exact`));
  const info = K.readInfo(back.device.info);
  assert.equal(info.size, 5 * K.FRAME_BYTES, 'field 18: what the frames take');
  assert.match(info.uuid, /^[0-9a-f]{12}1[0-9a-f]{3}[89ab][0-9a-f]{15}$/, 'a time-based uuid, 32 hex digits as Korg stores them');
  assert.ok(eq(K.writeItem(back), item), 'unchanged: the same bytes');
  const file = K.writeFile(t, { now: 1700000000 });
  const [ft] = K.readFile(file);
  assert.equal(ft.frames.length, 5);
  assert.ok(eq(K.writeFile(ft), file), 'a file read and written unchanged: the same bytes');
  const bundle = K.writeBundle([t, table(2, 'Two')], { now: 1700000000 });
  assert.deepEqual(K.readFile(bundle).map((x) => [x.name, x.frames.length]), [['Test table', 5], ['Two', 2]]);
});

test('an edit keeps the record: rename, frame count, uuid and other fields stay', () => {
  const back = K.readItem(K.writeItem(table(3), { now: 1700000000 }));
  const uuid = K.readInfo(back.device.info).uuid;
  const renamed = K.readItem(K.writeItem({ ...back, name: 'New name' }, { now: 1700000100 }));
  assert.equal(renamed.name, 'New name');
  assert.equal(K.readInfo(renamed.device.info).uuid, uuid);
  const fewer = K.readItem(K.writeItem({ ...back, frames: back.frames.slice(0, 2) }));
  assert.equal(K.readInfo(fewer.device.info).size, 2 * K.FRAME_BYTES, 'the size follows the frames');
  assert.throws(() => K.writeItem({ name: 'x', frameLength: 256, frames: [new Float32Array(256)] }), /2048/);
  assert.throws(() => K.writeItem({ name: 'x', frameLength: 2048, frames: Array.from({ length: 65 }, () => new Float32Array(2048)) }), /64/);
  assert.throws(() => K.readItem(Uint8Array.of(1, 2, 3)), /Korg/);
});

test('the hook: limits, fitting (float: no quantizing), read / send wrappers, files', async () => {
  const sent = [];
  const def = { wavetables: K.modwaveWavetables({ read: async (g, slot) => K.writeItem(table(2, `Row ${slot}`)), send: async (g, bytes, slot, t) => sent.push({ bytes, slot, t }), slots: [{ id: 7, label: 'Wavetable 7' }] }) };
  const hook = wavetableHook(def);
  assert.deepEqual([hook.frameLength, hook.frames.min, hook.frames.max, hook.depth, hook.float], [2048, 1, 64, 32, true]);
  const big = createTable({ name: 'x'.repeat(80), frameLength: 512, frames: 100, fill: (k) => Float32Array.from({ length: 512 }, (_, i) => Math.sin((2 * Math.PI * i) / 512) * (k / 99) * 1.3) });
  const { table: fitted, notes } = fitTable(big, hook);
  assert.deepEqual([fitted.frameLength, fitted.frames.length, fitted.name.length], [2048, 64, 24], 'a new name: 24 characters, as the unit\'s entry');
  const long = K.readItem(K.writeItem(table(2, 'A library name of thirty-five chars')));
  assert.equal(fitTable(long, hook).table.name.length, 35, 'a longer name the record holds is kept');
  assert.ok(eq(K.writeItem(fitTable(long, hook).table), K.writeItem(long)), 'unchanged on a round trip');
  assert.equal(fitTable({ ...long, name: 'Renamed to something much longer than that' }, hook).table.name, 'Renamed to something muc', 'a typed name: 24');
  assert.equal(notes.length, 3, notes.join('; '));
  assert.ok(Math.abs(Math.max(...fitted.frames[63]) - 1.3) < 1e-3, 'floats over 1 kept (the modwave keeps floats)');
  const got = await hook.read({}, 7);
  assert.equal(got.name, 'Row 7');
  await hook.send({}, fitted, 7);
  assert.equal(sent[0].slot, 7);
  assert.equal(K.readItem(sent[0].bytes).frames.length, 64, 'sent as a WaveTable item');
  assert.deepEqual(hook.files.map((f) => f.ext), ['.mwwavetable', '.korgwavetable', '.mwbundle', '.mwbackup']);
  assert.equal(hook.files[0].read(K.writeFile(table(1)).buffer)[0].frames.length, 1);
  assert.ok(hook.toDevice(fitted) instanceof Uint8Array);
});

test('the user\'s database records: byte-exact', { skip: !have && 'no D:/midi/modwave' }, () => {
  const dir = `${ROOT}/database/Data`;
  let n = 0, ok = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else { const b = new Uint8Array(fs.readFileSync(p)); if (b.length > 80 && Buffer.from(b.subarray(0, 80)).toString('latin1').includes('WaveTable')) { n++; if (eq(K.writeItem(K.readItem(b)), b)) ok++; } } } };
  if (fs.existsSync(dir)) walk(dir);
  assert.ok(n > 0, 'records found');
  assert.equal(ok, n, `${ok} of ${n} records byte-exact`);
});

test('the user\'s .mwwavetable files and bundles: byte-exact', { skip: !have && 'no D:/midi/modwave' }, () => {
  for (const f of ['Thevon - WT can 01wav.mwwavetable', 'Thevon - WT omni bell harmonicswav.mwwavetable', 'base/Silence.mwwavetable']) {
    const p = `${ROOT}/${f}`;
    if (!fs.existsSync(p)) continue;
    const b = new Uint8Array(fs.readFileSync(p));
    const ts = K.readFile(b);
    assert.equal(ts.length, 1);
    assert.ok(eq(K.writeFile(ts[0]), b), `${f}: the same bytes`);
  }
  for (const f of ['New/ID-Wavetables.mwbundle', 'New2/idppgwithwaves.mwbundle']) {
    const p = `${ROOT}/${f}`;
    if (!fs.existsSync(p)) continue;
    const items = K.wavetableItems(new Uint8Array(fs.readFileSync(p)));
    assert.ok(items.length > 0, `${f}: wavetables found`);
    for (const it of items) assert.ok(eq(K.writeItem(K.readItem(it)), it), `${f}: an item byte-exact`);
  }
});
