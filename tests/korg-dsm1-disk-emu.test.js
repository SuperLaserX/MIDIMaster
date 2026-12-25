// DSM-1 disk images against the unit's own program 1.3 in the emulator with a disk drive (tools/korg/dsm1/floppy.mjs): it formats and
// writes disks we read, and it loads the disks made from WAV files. Skipped without the program.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as D from '../js/devices/defs/korg-dsm1-disk.js';
import * as P from '../js/devices/defs/korg-dsm1-params.js';
import { writeWav } from '../js/core/wav.js';
import { work, perform, values } from './helpers/dsm1-disk.js';

const tool = new URL('../tools/korg/dsm1/floppy.mjs', import.meta.url), here = fs.existsSync(tool), { DiskBoard } = here ? await import(tool) : {}, opt = { skip: !here || !(await import(new URL('board.mjs', tool))).have() };
const BANK = 1 << 18, wav = (n, period, rate, loop) => new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i) / period)))], rate, loop));
function unit(image) {
  const u = new DiskBoard(image); u.boot(12000);
  /** Buttons ('F1 2 E0'), a rest behind the last one, then line 1. */
  u.keys2 = (keys, ms = 400) => { for (const k of keys.split(' ')) { u.press(k, 45); u.run(k[0] === 'F' ? 500 : 80); } u.run(ms); return u.lcd()[0].trim(); };
  u.until = (re, limit = 120) => { for (let i = 0; i < limit; i++) { if (re.test(u.lcd().join(' '))) return; u.run(500); } assert.fail(u.lcd().join(' / ')); };
  return u;
}
/** The unit's memory holds multisound s of disk d as number slot of a bank, from word `start`. */
function holds(u, d, s, bank, slot, start) {
  const v = D.wordsOf(d, s); let wrong = 0; for (let i = 0; i < v.length; i++) if (u.wave[bank * BANK + start + i] !== v[i]) wrong++;
  assert.equal(wrong, 0, `${s.name}: words`); assert.ok(P.sameMultisound(Uint8Array.from(u.ram(0xb3fa + 301 * (bank * 8 + slot), 301)), s.d), `${s.name}: settings`);
}
const changed = async (raw) => {
  const files = await D.toFiles(D.openDisk(raw), 'Own'), put = (re, b) => { files.find((f) => re.test(f.name)).bytes = b; };
  put(/02 ALPHA/, wav(9000, 100, 48000, { start: 3000, end: 8999 })); put(/03 ALPHA/, wav(120, 12, 22050)); put(/01 BETA/, wav(300, 30, 32000, { start: 100, end: 250 })); return (await D.fromFiles(files)).bytes;
};

test('a disk the unit formats is our empty disk; HFE files have its order and gap', opt, () => {
  const u = unit(new Uint8Array(D.DISK).fill(0x55)), ids = [], put = u.command.bind(u); u.command = (v) => { const d = u.data; put(v); if (d?.format && d.ids.length === 40) ids.push(d.ids); }; u.keys2('FA 0 D1 E0', 500); u.keys2('C1'); u.until(/Formatting Completed/);
  assert.equal(Buffer.compare(Buffer.from(u.image), Buffer.from(D.emptyDisk())), 0);
  assert.equal(ids.length, 160); ids.forEach((x, i) => assert.deepEqual(x, D.LAYOUT.order.flatMap((no) => [i >> 1, i & 1, no, 3]))); assert.deepEqual(u.log765.find((a) => a[0] === 0x4d).slice(2, 5), [3, 10, D.LAYOUT.gap[1]]);
});

test('PERFORM: a changed disk loads, its pages show our values, and the unit saves the same multisounds again', opt, async () => {
  const image = await changed(perform()), u = unit(image), d = D.openDisk(image); u.keys2('F1 1 E0'); u.until(/Loading Completed/);
  for (const s of d.sets) holds(u, d, s, s.bank, s.slot, s.start);
  u.keys2('F4 1'); assert.match(u.lcd()[1], /B1-MS1:ALPHA +L=010131/); u.keys2('5 D1'); assert.match(u.lcd()[1], /S02:000000 009000 006000/); u.keys2('D1'); assert.match(u.lcd()[1], /S03:000000 000131 000001/);
  // a new disk: formatted for PERFORM, then Save SYSTEM
  u.keys2('FA 0 E0', 500); u.keys2('C1'); u.until(/Formatting Completed/); assert.equal(D.openDisk(u.image).empty, true); u.keys2('F1 2 E0'); u.until(/Saving Completed/);
  const e = D.openDisk(u.image); assert.deepEqual(e.sets.map((s) => [s.key, s.name, s.words, s.start]), d.sets.map((s) => [s.key, s.name, s.words, s.start]));
  for (const [i, s] of e.sets.entries()) { assert.ok(P.sameMultisound(s.d, d.sets[i].d)); assert.deepEqual([...D.wordsOf(e, s)], [...D.wordsOf(d, d.sets[i])]); }
});

test('WORK: a file in pieces, one across sector 800 and one of a new disk load; a multisound the unit saves is read', opt, async () => {
  const image = await changed(work()); for (let i = 0; i < 3; i++) { const v = values(200000, i), s = P.withMsName(P.initMultisound(), `BIG${i}`); s[11] = 0x41; for (const o of [8, 18]) { s[o] = v.length & 255; s[o + 1] = v.length >> 8; s[o + 2] = v.length >> 16; } D.addSet(image, `BIG${i}`, s, v); }
  const u = unit(image), d = D.openDisk(image); assert.deepEqual(d.sets.map((s) => s.name), ['ALPHA', 'BETA', 'BIG0', 'BIG1', 'BIG2']);
  // EDIT SYSTEM MODE, page F5: a multisound more in a bank
  const load = (n, bank, slot, start) => { u.keys2('F3 5 E0', 0); u.until(/Get :/); for (let i = 0; i < n; i++) u.keys2('D1', 300); assert.match(u.lcd()[0], new RegExp(`Get :${d.sets[n].name}`)); u.keys2('E0', 1500); for (let i = 0; i < bank; i++) u.keys2('D1', 300); u.keys2('E0', 0); u.until(/Loaded|Completed/); holds(u, d, d.sets[n], bank, slot, start); };
  load(0, 0, 0, 0); load(1, 0, 1, d.sets[0].words); load(4, 1, 0, 0);
  const n = await D.fromFiles([{ name: 'Pad.wav', bytes: wav(30000, 64, 24000, { start: 640, end: 29999 }) }]), x = unit(n.bytes), nd = D.openDisk(n.bytes);
  x.keys2('F9 0 1 E0', 0); x.until(/Get:Pad/); x.keys2('E0', 1500); x.keys2('E0'); x.until(/Loaded/); holds(x, nd, nd.sets[0], 0, 0, 0);
  // the unit saves it to an empty disk: the same file as ours
  x.put(D.emptyDisk()); x.keys2('F4 1 7 C0', 400); x.keys2('C1'); x.until(/Saving Completed/); const s = D.openDisk(x.image); assert.deepEqual(s.sets.map((y) => [y.name, y.words, y.key]), [['Pad', 30000, 'F5']]);
  assert.ok(P.sameMultisound(s.sets[0].d, nd.sets[0].d)); assert.deepEqual([...D.wordsOf(s, s.sets[0])], [...D.wordsOf(nd, nd.sets[0])]); assert.deepEqual([...x.image.subarray(0xc00, 0xc10)], [...n.bytes.subarray(0xc00, 0xc10)]);
});
