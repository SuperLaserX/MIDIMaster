// Yamaha SU700 against its own operating system 1.03 in the project's H8/3002 emulator (tools/yamaha/su700_emu.mjs). Needs the firmware image and
// a saved state of the started unit in re/yamaha/qy, which are not in git; without them the tests are skipped. docs/devices/yamaha-su700.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import v8 from 'node:v8';
import { existsSync, readFileSync } from 'node:fs';
import * as F from '../js/devices/defs/yamaha-su700-files.js';
import * as L from '../js/devices/defs/yamaha-su700-live.js';
import * as W from '../js/devices/defs/yamaha-su700-work.js';
import * as HD from '../js/devices/defs/yamaha-su700-hard.js';
import { openDisk, newDisk } from '../js/devices/defs/yamaha-sfs.js';
import { buildFloppy } from '../js/core/disk/fatwrite.js';
import { tone, volume, sameSample, filesOf } from './helpers/yamaha-su700-volume.js';

const TOOL = new URL('../tools/yamaha/su700_emu.mjs', import.meta.url), BOOT = new URL('../re/yamaha/qy/su/boot.v8', import.meta.url);
const { Su700, HERE } = existsSync(TOOL) ? await import(TOOL.href) : { HERE: false };
const opt = { skip: HERE && existsSync(BOOT) ? false : 'no firmware image', timeout: 900000 };
const TRACKS_AT = 0x632c84, TRACK_SIZE = 0x1a4, EFFECTS_AT = 0x63a4db;

/** The started unit with its keys: [group, bit] as the panel's processor names them. */
function unit(hd = null) {
  const m = new Su700();
  if (hd) { m.hd = { id: 0, bytes: hd }; m.reset(); m.ms(2000); m.mem[0x632c3d] = 0; m.touch(0xef, 0, 0); m.ms(8000); } // (its battery memory: SCSI CONFIG, DRIVE=0)
  else m.back(v8.deserialize(readFileSync(BOOT)));
  m.key = (g, b, ms = 900) => { m.touch(0xea, 0, ((0x40 | g) << 8) | (1 << b)); m.ms(80); m.touch(0xea, 0, (g << 8) | (1 << b)); m.ms(ms); };
  m.dial = (n) => { for (let i = 0; i < n; i++) { m.touch(0xed, 0, (12 << 8) | 1); m.ms(120); } };
  /** The text the screen shows most of the time: it blinks. */
  m.shows = () => { const c = {}; for (let i = 0; i < 30; i++) { m.ms(7); const t = m.text(); c[t] = (c[t] ?? 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0].trim(); };
  m.until = (re, s = 90) => { for (let i = 0; i < s; i++) { m.ms(1000); const t = m.shows(); if (re.test(t)) return t; if (/ERR|NOT FOUND/.test(t)) throw new Error(t); } throw new Error(`the screen stays at ${m.shows()}`); };
  const disk = (what) => { m.key(0, 6); m.key(1, what); m.key(2, 5); m.dial(4); m.key(2, 5); m.key(2, 5); };
  m.load = (images) => { m.insert(images[0]); disk(0); for (let i = 1; i < images.length; i++) { m.until(/INSERT FD|CHANGE DISK/); m.insert(images[i]); m.ms(500); m.key(2, 5, 500); } m.until(/^0\d /); };
  m.store = () => { const out = []; m.insert(buildFloppy([])); disk(1); while (!/^0\d /.test(m.until(/^0\d |CHANGE DISK/, 150))) { out.push(m.fd.disk.slice()); m.insert(buildFloppy([])); m.ms(500); m.key(2, 5, 500); } out.push(m.fd.disk.slice()); return out; };
  return m;
}
const images = (ws) => W.images(ws).map((x) => x.bytes);

test('SU700: the OS loads a disk made here, takes the controllers of its song, and saves the same song again', opt, async () => {
  const ws = volume(), item = ws.songs[2], m = unit();
  item.song.common.set(Array.from({ length: L.COUNT }, (_, i) => 20 + i), F.C.controls[0]);
  m.load(images(ws));
  const kept = m.keep(), [saved] = [W.readDisk(await filesOf(m.store()))];
  assert.deepEqual(saved.report, []);
  const got = saved.ws.songs[2], plain = (x) => x.song.seq.filter((s) => s.events.length).map((s) => [s.type, s.track, s.events.map((e) => [e.pos, e.tick, e.fn, e.value])]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  assert.equal(got.name, item.name); assert.deepEqual(got.song.used.map(Boolean), item.song.used.map(Boolean)); assert.deepEqual(plain(got), plain(item));
  assert.deepEqual(Array.from(got.song.common), Array.from(item.song.common));
  for (const s of [0, 3]) { assert.deepEqual(Array.from(got.song.scenes[s]), Array.from(item.song.scenes[s])); assert.deepEqual(Array.from(got.song.effects[s]), Array.from(item.song.effects[s])); }
  for (const t of W.usedTracks(item)) {
    sameSample(got.samples[t], item.samples[t]);
    for (const k of Object.keys(F.T)) assert.equal(F.get(got.song.tracks[t], F.T[k]), F.get(item.song.tracks[t], F.T[k]), `${F.trackName(t)} ${k}`);
  }
  // track CL01 receives on channel 5: every value of the Channels page, as the unit keeps it
  m.back(kept);
  const t = TRACKS_AT + TRACK_SIZE * 8, fx = EFFECTS_AT + F.FX_TRACK * 11, s8 = (a) => (m.mem[a] << 24) >> 24;
  const place = [t, t + 1, t + 0xe, t + 6, t + 7, null, t + 0x26, t + 0x27, t + 0x28, t + 0x29, t + 4, t + 5, t + 2, t + 3, fx + 1, fx + 2, fx + 3];
  for (const v of [100, 0, 64, 127]) {
    const d = L.init(); d.set(Array.from({ length: L.COUNT }, (_, i) => 20 + i)); d.fill(v, L.at(4, 0), L.at(4, 0) + L.COUNT);
    for (const x of L.messages(d, 4)) { m.send(x); m.ms(30); }
    m.ms(200);
    place.forEach((a, i) => { if (a) assert.equal(s8(a), i === 2 ? (v === 127 ? 127 : (v - 64) * 2) : s8(a) < 0 ? (v << 24) >> 24 : v, `${F.CONTROLS[i]} ${v}`); });
  }
});

test('SU700: the OS loads a set of floppies made here, and saves the same samples as a set', opt, async () => {
  const ws = volume('GROOVE1'), item = ws.songs[2];
  W.putSample(ws, item, 30, { ...tone(600001, { hz: 100 }), name: 'LONG1' }); W.putSample(ws, item, 31, { ...tone(301000, { hz: 200, ch: 2 }), name: 'LONG2' });
  const mine = images(ws), m = unit();
  assert.equal(mine.length, 3);
  m.load(mine);
  const { ws: back, report } = W.readDisk(await filesOf(m.store()));
  assert.deepEqual(report, []); assert.equal(back.songs[2].name, 'GROOVE1');
  for (const t of W.usedTracks(item)) sameSample(back.songs[2].samples[t], item.samples[t]);
});

test('SU700: the OS loads volumes from a hard disk made here, saves one on it, and formats it the same way', opt, async () => {
  const blank = newDisk(24 * 1048576, ['One', 'Two'], { cluster: 4096 }), hd = await openDisk(blank), [one, two] = hd.partitions; let k = 0;
  for (let c = one.first + 40; c < one.clusters; c += 4) if (++k % 3 === 0) one.mark(c, 1, true); // full of holes: the samples of "Second" go in many pieces
  for (const p of [one, two]) await p.flush();
  const put = async (blob, part, song, name) => (await HD.save(volume(song), name, { hard: { blob, part } })).blob, image = await put(await put(await put(hd.source.toBlob(), 0, 'GROOVE1', 'First'), 0, 'GROOVE2', 'Second'), 1, 'GROOVE3', 'Other');
  const m = unit(new Uint8Array(await image.arrayBuffer())), drive = (what, n) => { // (n: how far to turn, the unit keeps the drive)
     m.key(0, 6); m.key(1, what); m.key(2, 5); m.dial(n); m.key(2, 5); };
  const check = async (song, name, part) => {
    const d = await HD.open(new Blob([m.hd.bytes])), o = (await HD.choices(d)).find((x) => x.label.startsWith(name) && x.value.startsWith(`${part}:`)), { ws, report } = W.readDisk((await HD.read(d, o.value, null)).files); assert.deepEqual(report, []);
    const got = ws.songs[2], want = volume(song).songs[2]; assert.equal(got.name, song); for (const t of W.usedTracks(want)) sameSample(got.samples[t], want.samples[t]); assert.deepEqual(Array.from(got.song.common), Array.from(want.song.common));
  };
  const load = (song, n, at) => { drive(0, n); m.dial(at); m.key(2, 5); m.key(2, 5); m.ms(3000); assert.match(m.until(/^0\d /), new RegExp(song)); }, save = () => { drive(1, 0); m.dial(4); m.key(2, 5); m.key(2, 5); m.ms(3000); m.until(/^0\d /); }; // (dial(4): on to NEW VOLM)
  load('GROOVE1', 1, 0); load('GROOVE2', 0, 1); save(); load('GROOVE3', 1, 0); save();
  const vols = (await HD.choices(await HD.open(new Blob([m.hd.bytes])))).map((x) => x.label); assert.deepEqual(vols, ['First (partition 1)', 'Second (partition 1)', 'VOLUME00 (partition 1)', 'Other (partition 2)', 'VOLUME00 (partition 2)']);
  for (const [song, name, part] of [['GROOVE1', 'First', 0], ['GROOVE2', 'Second', 0], ['GROOVE2', 'VOLUME00', 0], ['GROOVE3', 'VOLUME00', 1]]) await check(song, name, part);
  // DISK, DISK INFO, turned to DISK FORMAT, SCSI QUICK FMT: the same as newDisk but for the disk's date and what its memory held
  m.key(0, 6); m.key(1, 3); m.dial(1); m.key(2, 5); m.dial(1); m.key(2, 5); const shown = m.shows(); m.key(2, 5); m.key(2, 5); m.ms(5000); assert.match(shown, /PARTITIONS=1/);
  const mine = new Uint8Array(await newDisk(24 * 1048576, ['SU700 HD'], { cluster: 4096 }).arrayBuffer()), P = 3 * 512, C = 4096, same = (at, n) => assert.equal(Buffer.compare(Buffer.from(m.hd.bytes.subarray(at, at + n)), Buffer.from(mine.subarray(at, at + n))), 0, `at ${at}`);
  same(0xa0, 0x18); same(P, 512); same(P + C, 512); same(P + 2 * C, 2 * C); assert.deepEqual((await (await openDisk(new Blob([m.hd.bytes]))).partitions[0].list(1)).map((e) => [e.name, e.node]), [['sfserrlog', 2], ['sfserram', 0]]);
});
