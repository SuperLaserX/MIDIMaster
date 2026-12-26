// K2000 objects as SysEx (WRITE messages: a RAM backup, a K2000 Branch Library recording) into the Head Library:
// the same programs, keymaps and objects as the .krz path makes from the same objects, without the sample audio
// (the user, 2026-12-07: the K2000 Branch Library should work as every other editor's).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { importSysex, importFiles } from '../js/core/mainlib/importers.js';
import { buildDemoKrz } from '../js/devices/defs/kurzweil-k2000-demo.js';
import { readKrz } from '../js/devices/defs/kurzweil-k2000-krz.js';
import { build } from '../js/devices/defs/kurzweil-k2000-protocol.js';
import { BlobSource } from '../js/core/disk/source.js';

test('K2000 WRITE messages become the programs (with their keymaps and soundblocks) a .krz of the same objects gives', async () => {
  const file = buildDemoKrz();
  const krz = await readKrz(new BlobSource(file, file.name));
  const msgs = krz.objects.map((o) => Array.from(build.write(0, o.type, o.id, 0, o.name, o.data)));
  msgs.push([0xf0, 0x7d, 0x01, 0x02, 0x03, 0xf7]); // someone else's message: still handled as before (kept as data)
  const r = await importSysex(msgs, { file: 'K2000_All_RAM.syx', device: 'kurzweil-k2000' });
  const fromKrz = await importFiles([{ name: 'DEMO.KRZ', bytes: new Uint8Array(await file.arrayBuffer()) }]);
  const k2 = r.patches.filter((p) => p.device.id === 'kurzweil-k2000');
  const shape = (ps) => ps.map((p) => `${p.kind}:${p.name}:${(p.native?.objects || []).map((o) => `${o.type}/${o.id}`).join(',')}`).sort();
  assert.deepEqual(shape(k2), shape(fromKrz.patches.filter((p) => p.device.id === 'kurzweil-k2000')), 'the same patches and objects');
  const prog = k2.find((p) => p.kind === 'program');
  assert.equal(prog.name, 'Demo Import Pad');
  assert.deepEqual(prog.native.objects.map((o) => o.type).sort(), [132, 133, 134, 134], 'the program, its keymap and both soundblocks');
  assert.equal(prog.samples.length, 0, 'no audio in SysEx');
  const rep = r.report.find((x) => x.device === 'K2000');
  assert.ok(rep && rep.counts.program === 1, JSON.stringify(r.report));
  assert.match(rep.note, /Sample Dump/);
  assert.ok(r.patches.some((p) => p.device.id !== 'kurzweil-k2000'), 'the other message is still imported');
});

test('a damaged K2000 message is left out and reported', async () => {
  const file = buildDemoKrz();
  const krz = await readKrz(new BlobSource(file, file.name));
  const prog = krz.objects.find((o) => o.type === 132);
  const m = Array.from(build.write(0, prog.type, prog.id, 0, prog.name, prog.data));
  m[m.length - 2] ^= 0x01; // the checksum
  const r = await importSysex([m], { file: 'bad.syx', device: 'kurzweil-k2000' });
  assert.equal(r.patches.length, 0);
  assert.match(r.report[0].note, /1 damaged message/);
});
