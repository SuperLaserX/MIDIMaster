// The MS-6 editor against its OS 8 in the emulator (tools/cheetah/ms6_board.mjs). Skipped without the firmware or tools.
// All values of all settings: node tools/cheetah/check_ms6.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def from '../js/devices/defs/cheetah-ms6.js';
import * as M from '../js/devices/defs/cheetah-ms6-memory.js';
import { step } from './helpers/random.js';

const url = (n) => new URL(`../tools/cheetah/${n}`, import.meta.url);
const B = fs.existsSync(url('ms6_board.mjs')) ? await import(url('ms6_board.mjs').href) : null;
const opts = { skip: B?.present() ? false : 'no MS-6 firmware here' };
const [tone, perf] = def.objects, ctx = { channel: 0 };
const onBank = (n) => { const b = B.boot(); b.mem[0x663e] = b.mem[0x667e] = n; return b; };
const go = (b, list) => { for (const m of list) B.send(b, [...m]); b.ms(150); };
const memory = (kind, f) => Uint8Array.from(Array.from({ length: M.KINDS[kind].count }, (_, i) => [...M.tidy[kind](f(i))]).flat());
let seed = 7; const rnd = () => { seed = step(seed); return (seed >> 8) & 255; };
const noise = (n) => Uint8Array.from({ length: n }, rnd);

test('MS-6 OS 8: every setting as the panel shows it (ends and middle)', opts, async () => {
  const { check } = await import(url('check_ms6.mjs').href), r = check({ all: false });
  assert.deepEqual(r.wrong, []); assert.ok(r.values > 280, String(r.values));
});

test('MS-6 OS 8: the panel\'s dumps are read, whole memories and the first k places are stored', opts, () => {
  const b = onBank(8), tones = memory('tones', () => noise(45)), perfs = memory('perfs', () => noise(30));
  go(b, [M.message('tones', tones), M.message('perfs', perfs)]);
  assert.deepEqual(b.mem.slice(B.TONES, B.TONES + tones.length), tones); assert.deepEqual(b.mem.slice(B.PERFS, B.PERFS + perfs.length), perfs);
  const few = M.message('tones', memory('tones', () => noise(45)).subarray(0, 45 * 7)); go(b, [few]);
  const want = tones.slice(); want.set(M.bytesOf(few)); assert.deepEqual(b.mem.slice(B.TONES, B.TONES + tones.length), want);
  B.send(b, [0xc0, 0]); b.ms(150); b.press('edit');
  for (const [keys, kind, d] of [['71', 'tones', want], ['72', 'perfs', perfs]]) {
    b.type(keys); const from = b.cpu.tx.length; b.press('up'); b.ms(5000);
    const raw = Uint8Array.from(b.cpu.sent(from)); assert.ok(M.isFull(raw, kind), `${kind}: ${raw.length} bytes`); assert.deepEqual(M.bytesOf(raw), d); assert.match(B.display(b), /dn$/);
  }
});

test('MS-6 OS 8: what it plays of any bytes is what the editor makes of them', opts, () => {
  let b = onBank(6);
  for (let k = 0; k < 60; k++) { const d = noise(45); go(b, [M.message('tones', d), [0xc0, 0]]); assert.deepEqual(b.mem.slice(B.EDIT, B.EDIT + 45), M.tidyTone(d)); }
  b = onBank(8);
  for (let k = 0; k < 60; k++) {
    const d = M.tidyPerf(noise(30)); go(b, [M.message('perfs', d), [0xc0, 0]]);
    const got = Array.from({ length: 6 }, (_, n) => { const x = b.mem.slice(B.PERF_EDIT + 8 * n, B.PERF_EDIT + 8 * n + 8); return [x[1], x[0] << 4 | x[2], x[3], x[4], x[6] << 4 | x[5]]; }).flat();
    assert.deepEqual(got, [...d]);
  }
});

test('MS-6 OS 8: Store, Play and Hear edits reach the sound', opts, () => {
  const b = onBank(6), c = { ...ctx, loaded: new Set() }, s = def._test.stateOf(c).tones, tones = memory('tones', (i) => { const d = tone.init(); d[18] = i; return d; });
  go(b, [M.message('tones', tones)]); M.take(s, 'tones', tones);
  const d = tone.init(); d[18] = 98; d[19] = 33;
  go(b, [tone.slots.store(1, 31, c, d), tone.slots.recall(1, 31, c)]); assert.deepEqual(b.mem.slice(B.EDIT, B.EDIT + 45), d);
  go(b, [tone.slots.recall(0, 63, c)]); assert.equal(b.mem[B.EDIT + 18], 63);
  s.hear = true; d[18] = 97; go(b, tone.sendParam(null, 0, d, c)); assert.deepEqual(b.mem.slice(B.EDIT, B.EDIT + 45), d);
  const p = onBank(8); go(p, [M.message('perfs', perf.init()), perf.slots.recall(0, 0, c)]);
  assert.equal(p.mem[B.PERF_EDIT + 2], 6);
});

test('MS-6 firmware: its presets are found, all valid but for two settings the OS itself corrects', opts, () => {
  const img = B.image(), t = M.findRomTones(img); assert.equal(t.length, 14400);
  assert.deepEqual(t, img.slice(B.ROM_TONES - 0x8000, B.ROM_TONES - 0x8000 + 14400));
  for (let i = 0; i < 320; i++) { const d = t.slice(45 * i, 45 * i + 45), x = M.tidyTone(d); d.forEach((v, k) => { if (k !== 12 && k !== 13) assert.equal(x[k], v, `tone ${i} byte ${k}`); }); }
});
