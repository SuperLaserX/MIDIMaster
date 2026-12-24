// The Kawai R-100 editor against the R-100's own OS (rev. C, and B where it is there) in an emulator (tools/kawai/r100_board.mjs).
// Skipped without the EPROM images (re/tmp/kawai-gem/r100/r100c.bin, r100b.bin: docs/devices/kawai-r100.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-r100.js';
import * as M from '../js/devices/defs/kawai-r100-memory.js';
import * as S from '../js/devices/defs/kawai-r100-model.js';
const { Board, copy, hasRom = () => false } = await import('../tools/kawai/r100_board.mjs').catch(() => ({})); // tools/ is not in the repository

const { sounds, keys } = def._test, skip = hasRom('c') ? false : 'no EPROM images here';
let first = null;
/** A unit after a reset, with an empty memory, switched on. */
const unit = () => copy(first ??= new Board().boot({ cold: true }).blank().again());
const press = (b, list, after = 120) => { for (const k of list.split(' ')) b.key(+k[0], +k[1], { after }); return b; };
const page = (b) => press(b, '62 62 62 30'); // GROUP SELECT to OVERDUB, COMMAND SELECT 5
const load = (b, m) => { press(page(b), '53'); assert.match(b.screen()[0], /SYSTEM +ON/); b.overruns = 0; b.send([...M.buildDump(m)], 800); return b; };
const dump = (b) => { press(b, '56 56'); assert.match(b.screen()[1], /READY/); b.out = []; b.key(5, 6, { after: 0 }); for (let i = 0; i < 700 && b.out.at(-1) !== 0xf7; i++) b.run(20); return Uint8Array.from(b.out.filter((v) => v < 0xf8)); };
let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const step = (pattern, levelBy = 0, tempoBy = 0) => ({ pattern, levelBy, tempoBy });

test('R-100 OS: what the editor starts from is what a reset leaves', { skip }, () => {
  const r = unit().ram, s = S.initSounds(), k = S.initKeys();
  for (let i = 0; i < 24; i++) { assert.deepEqual([r[0x7ca + i] >> 4, r[0x7ca + i] & 15, r[0x7b2 + i] >> 4, r[0x7b2 + i] & 15], [...s.slice(4 * i, 4 * i + 4)]); assert.equal(r[0x7fe + i], S.NOTE[i]); }
  for (let n = 0; n < 128; n++) assert.equal(r[0x71a + n], k[n] === 24 ? 0xff : k[n], `key ${n}`);
});

test('R-100 OS: a full memory goes in at the speed of the cable and comes back the same', { skip }, () => {
  const m = M.emptyMemory();
  const songOf = (n, max, overdub) => M.encodeSong({ name: `NO ${n} →`, tempo: n % 2 ? 0 : 99 + n, repeats: [{ from: 1, to: 3, times: 99 }, { from: 2, to: 2, times: 1 }], jumps: [{ from: 3, to: 1, times: 2 }], steps: Array.from({ length: 3 + rnd(9) }, () => step(rnd(max), rnd(199) - 99, rnd(101) - 50)), overdub });
  for (let i = 0; i < 90; i++) { const beats = [4, 3, 5, 7, 12, 1][rnd(6)], unit = M.UNITS[rnd(3)], bars = 1 + rnd(4); m.patterns[i] = M.encodePattern({ bars, beats, unit, hits: Array.from({ length: rnd(36) }, () => ({ tick: rnd(bars * M.barTicks(beats, unit)), vel: rnd(128), inst: rnd(24), tune: rnd(16), pan: 1 + rnd(15) })) }); }
  for (const n of [0, 3, 50, 99]) m.songs[n] = songOf(n, 100, n === 3 ? { inst: 9, hits: [{ step: 0, bar: 0, whole: 0, tick: 3, vel: 4, tune: 5, pan: 6 }, { step: 2, bar: 0, whole: 0, tick: 0, vel: 127, tune: 0, pan: 1 }] } : null);
  for (const n of [0, 9]) m.chains[n] = songOf(n, 100, null);
  m.patterns[99] = M.encodePattern({ bars: 1, beats: 4, unit: 4, hits: Array.from({ length: M.freeBytes(m) >> 2 }, () => ({ tick: 0, vel: 1, inst: 0, tune: 8, pan: 8 })) });
  assert.ok(M.freeBytes(m) < 4 && M.freeBytes(m) >= 0);
  const b = load(unit(), m); assert.match(b.screen()[1], /RECEIVED/); assert.equal(b.overruns, 0);
  press(b, '56', 4000); assert.deepEqual(M.differences(m, M.parseDump(dump(b))), []);
});

test('R-100 OS: a message that breaks off erases, one page away nothing is taken', { skip }, () => {
  const m = M.emptyMemory(); m.patterns[5] = M.encodePattern({ bars: 2, beats: 5, unit: 8, hits: [{ tick: 9, vel: 9, inst: 9, tune: 9, pan: 9 }] });
  const b = load(unit(), m), end = b.ram[0x9e6];
  // while RECEIVED shows it takes nothing
  { const c = copy(b); c.send([...M.buildDump(M.emptyMemory())], 800); assert.equal(c.ram[0x9e6], end); }
  press(b, '56', 4000);
  const c = copy(b); c.send([...M.buildDump(m).slice(0, 1500), 0xf7], 800); assert.match(c.screen()[1], /ERROR/); press(c, '56', 4000); assert.ok(M.erased(M.parseDump(dump(c)), m).includes('patterns'));
  const d = press(copy(b), '62'); d.send([...M.buildDump(M.emptyMemory())], 800); assert.equal(d.ram[0x9e6], end);
});

test('R-100 OS: the live messages, both ways', { skip }, () => {
  const b = press(page(unit()), '53');
  const want = S.initSounds().map((_v, i) => (i % 4 === 3 ? 1 + rnd(15) : rnd(16)));
  for (const p of sounds.params) b.send([...sounds.sendParam(p, want[p.offset])], 0);
  const map = Uint8Array.from({ length: 128 }, () => rnd(25)); keys.sendAll.build(map).forEach((x) => b.send([...x], 0)); b.run(50);
  for (let i = 0; i < 24; i++) assert.deepEqual([b.ram[0x7ca + i] >> 4, b.ram[0x7ca + i] & 15, b.ram[0x7b2 + i] >> 4, b.ram[0x7b2 + i] & 15], [...want.slice(4 * i, 4 * i + 4)]);
  for (let n = 0; n < 128; n++) { assert.equal(b.ram[0x71a + n], map[n] === 24 ? 0xff : map[n]); if (map[n] < 24) assert.equal(b.ram[0x69a + n], want[4 * map[n] + 2] << 4 | want[4 * map[n] + 3], 'a key takes the tune and pan of its instrument'); }
  // a change on the panel is sent and followed
  press(b, '62 63'); let d = sounds.init();
  for (const [k, field] of [['20', 0], ['63', 1], ['63', 2], ['63', 3]]) {
    if (field) press(b, k); d.fill(5); b.out = []; press(b, b.ram[[0x7ca, 0x7ca, 0x7b2, 0x7b2][field]] & (field % 2 ? 15 : 240) ? '20' : '24', 200);
    const raw = b.out.filter((v) => v < 0xf8); d = sounds.receive(raw, d) ?? d; const now = [b.ram[0x7ca] >> 4, b.ram[0x7ca] & 15, b.ram[0x7b2] >> 4, b.ram[0x7b2] & 15][field];
    if (raw.length) assert.equal(d[field], now); else assert.fail(`nothing sent for ${S.FIELDS[field][0]}`);
  }
  // switched off and on: OFF again
  const c = page(b.again()); assert.match(c.screen()[0], /OFF/);
});

test('R-100 OS: repeats and jumps play in the order the editor says', { skip }, () => {
  const m = M.emptyMemory(), lp = (from, to, times) => ({ from, to, times });
  for (let i = 0; i < 6; i++) m.patterns[i] = M.encodePattern({ bars: 1, beats: 1, unit: 16, hits: [{ tick: 0, vel: 60 + i, inst: i, tune: 8, pan: 8 }] });
  const songs = [{ repeats: [lp(2, 3, 2)] }, { repeats: [lp(2, 3, 1), lp(1, 4, 1)] }, { repeats: [lp(1, 4, 1), lp(2, 3, 2)] }, { jumps: [lp(1, 3, 1)] }, { jumps: [lp(3, 1, 1)] }, { repeats: [lp(2, 3, 2)], jumps: [lp(2, 4, 2)] }, { repeats: [lp(2, 2, 3), lp(1, 2, 1)] }, { repeats: [lp(1, 3, 1), lp(2, 4, 1)] }, { repeats: [lp(1, 3, 1)], jumps: [lp(3, 6, 2)] },
    { repeats: [lp(1, 2, 1), lp(2, 2, 3)] }, { repeats: [lp(1, 5, 1), lp(2, 4, 1), lp(3, 3, 1)] }, { repeats: [lp(3, 3, 1), lp(2, 4, 2)], jumps: [lp(5, 2, 1)] }, { jumps: [lp(4, 1, 1), lp(4, 6, 2)] }, { jumps: [lp(2, 5, 1), lp(5, 3, 1)] },
    { repeats: [lp(1, 3, 2)], jumps: [lp(3, 2, 1)] }, { repeats: [lp(1, 3, 2)], jumps: [lp(3, 1, 2)] }, { repeats: [lp(2, 4, 1), lp(3, 4, 3)], jumps: [lp(4, 1, 2)] }];
  songs.forEach((s, n) => { m.songs[n] = M.encodeSong({ name: '', tempo: 0, repeats: [], jumps: [], steps: [0, 1, 2, 3, 4, 5].map((p) => step(p)), ...s }); });
  const b = load(unit(), m).again();
  const wrong = [];
  songs.forEach((_s, n) => {
    const c = copy(b); press(c, '62'); c.send([0xc0, n], 100); assert.match(c.screen()[0], new RegExp(`SONG ${String(n).padStart(2, '0')}`)); c.out = []; press(c, '60'); c.run(6500);
    const played = []; for (let i = 0; i < c.out.length; i++) if (c.out[i] === 0x90 && c.out[i + 2]) { played.push(S.NOTE.indexOf(c.out[i + 1])); i += 2; }
    const said = S.playOrder(M.decodeSong(m.songs[n])); if (String(said) !== String(played)) wrong.push(`song ${n}: played ${played}, the editor says ${said}`);
  });
  assert.deepEqual(wrong, []);
});

test('R-100 OS, revision B: the same messages', { skip: hasRom('b') && hasRom('c') ? false : 'no EPROM images here' }, () => {
  const m = def.simulate().state.memory, b = load(new Board({ rev: 'b', ram: unit().ram }).boot(), m); assert.match(b.screen()[1], /RECEIVED/);
  press(b, '56', 4000); b.send([...M.setMessage(0, 'tune', 4, 2)], 20); assert.equal(b.ram[0x7b2 + 4] >> 4, 2);
  assert.deepEqual(M.differences(m, M.parseDump(dump(b))), []);
});
