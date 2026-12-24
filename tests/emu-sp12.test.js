// E-mu SP-12 / SP-1200: the app as the MidiDisk drive (js/devices/defs/emu-mididisk.js). The rules of the drive, with
// the stand-in unit (emu-mididisk-unit.js) at the other end and a browser's MIDI rules in between. The units' own
// programs are in tests/emu-sp12-emu.test.js (skipped where they are not at hand).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK, PACKED, CMD, REFUSED, frame, isFrame, isClean, cleanAt, packBlock, unpackBlock, statusByte, describeDisk, jumps, soundBlocks, MidiDiskDrive,
} from '../js/devices/defs/emu-mididisk.js';
import { StandInUnit, browserPasses, makeSequences, makeSounds, demoMemory, functionsOf, RESULTS } from '../js/devices/defs/emu-mididisk-unit.js';
import { describe } from '../js/devices/defs/emu-mididisk-def.js';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const tone = (n, k = 37) => Array.from({ length: n }, (_, i) => (i * k + (i >> 3)) & 0xfff);
const SOUNDS = () => makeSounds([
  { number: 24, samples: tone(9000) }, { number: 25, samples: tone(14000, 11) }, { number: 26, samples: tone(20000, 53) }, { number: 27, samples: tone(12000, 7) },
  { number: 28, samples: tone(30000, 91), part: 1 }, { number: 29, samples: tone(25000, 3), part: 1 },
]);
const SEQUENCES = () => makeSequences([
  { number: 1, bytes: [0, 0, 1] }, { number: 12, bytes: [0, 4, 0, 1] },
  { number: 50, at: 0xf000, bytes: [0, 2, 0, 0, 1] }, { number: 60, at: 0xf400, bytes: [0, 6, 1] }, { number: 61, at: 0xf440, bytes: [0, 8, 1] }, { number: 70, at: 0xf800, bytes: [0, 0, 0, 0, 0, 1] },
]);

/** The drive and the stand-in unit joined; timers run when no message is on its way. pass: what the interface does. */
function rig({ memory, model = 'sp12', pass = browserPasses, pick } = {}) {
  const q = [], timers = [], sent = [], asks = [], commits = [];
  const drive = new MidiDiskDrive({ send: (m) => { sent.push(m); q.push(['unit', m]); }, timer: (fn) => { const t = { fn, on: true }; timers.push(t); return () => { t.on = false; }; } });
  const unit = new StandInUnit({ model, memory, send: (m) => { for (const x of pass(m)) if (x[0] === 0xf0) q.push(['drive', x]); } });
  drive.on('ask', (a) => { asks.push(a); const v = pick ? pick(a) : undefined; if (v !== undefined) a.answer(v); });
  drive.on('commit', (c) => commits.push(c));
  const run = (max = 400000) => {
    for (let i = 0; i < max; i++) {
      if (q.length) { const [to, m] = q.shift(); if (to === 'unit') unit.receive(m); else drive.receive(m); continue; }
      const t = timers.find((x) => x.on); if (!t) return; t.on = false; t.fn();
    }
    throw new Error('the two never came to rest');
  };
  const go = (fn, arg) => { assert.ok(unit.press(fn, arg), `${fn} starts`); run(); return unit.result; };
  return { drive, unit, run, go, sent, asks, commits, q };
}
const whole = (m) => [m];

test('a block: 256 bytes as 293 of 7 bits, most significant bit first, and back', () => {
  const block = Uint8Array.from({ length: BLOCK }, (_, i) => (i * 151 + 13) & 0xff);
  const p = packBlock(block);
  assert.equal(p.length, PACKED); assert.equal(PACKED, 293);
  assert.ok(p.every((b) => b < 0x80));
  assert.equal(p[0], block[0] >> 1); assert.equal(p[1], ((block[0] & 1) << 6) | (block[1] >> 2));
  assert.equal(p[292] & 7, 0, 'the last byte holds 4 bits and 3 zeros');
  assert.ok(same(unpackBlock(p), block));
  const noisy = Uint8Array.from(p); noisy[292] |= 5; // a unit leaves those 3 bits as they fall
  assert.ok(same(unpackBlock(noisy), block));
  assert.ok(same(unpackBlock(frame(CMD.DATA, ...p), 4), block));
});

test('messages: the frame, the status byte, and which block numbers arrive whole', () => {
  assert.deepEqual(Array.from(frame(CMD.DONE)), [0xf0, 0x18, 0x01, 0x20, 0xf7]);
  assert.ok(isFrame(frame(0))); assert.ok(!isFrame([0xf0, 0x18, 0x02, 0, 0xf7])); assert.ok(!isFrame([0xf0, 0x18, 0x01, 0xf7]));
  assert.equal(statusByte(), 0x41); assert.equal(statusByte({ disk: false }), 0x40); assert.equal(statusByte({ protect: true }), 0x43);
  assert.ok(isClean(frame(CMD.READ, 0, 0x7f, 24))); assert.ok(!isClean(frame(CMD.READ, 0, 0x90, 24)));
  assert.ok(cleanAt(0) && cleanAt(127) && cleanAt(256) && cleanAt(383)); assert.ok(!cleanAt(128) && !cleanAt(255) && !cleanAt(503));
  // what a browser hands to a page
  const lost = browserPasses(frame(CMD.READ, 0, 0x90, 24));
  assert.equal(lost.filter((m) => m[0] === 0xf0).length, 0, 'a block number with a high byte: no SysEx message arrives');
  assert.deepEqual(browserPasses(frame(CMD.READ, 0, 0x10, 24)).map((m) => Array.from(m)), [[0xf0, 0x18, 1, 4, 0, 0x10, 24, 0xf7]]);
  assert.deepEqual(browserPasses(frame(CMD.READ, 1, 0xfc, 24)).map((m) => Array.from(m)), [[0xfc], [0xf0, 0x18, 1, 4, 1, 24, 0xf7]], 'a real-time byte arrives by itself and leaves a hole');
  assert.deepEqual(browserPasses(frame(CMD.READ, 1, 0xf7, 24)).map((m) => Array.from(m)), [[0xf0, 0x18, 1, 4, 1, 0xf7]], 'F7 as a block number ends the message early');
  assert.deepEqual(browserPasses(frame(CMD.READ, 0, 0xc1, 24)).map((m) => Array.from(m)), [[0xc1, 24]], 'the rest can even arrive as another message');
});

test('what is on a disk: sequences, sounds, empty, something else, a file cut short', () => {
  assert.deepEqual([describeDisk(null).type, describeDisk(new Uint8Array(0)).summary], ['empty', 'Empty']);
  const seq = SEQUENCES(), s = describeDisk(seq);
  assert.deepEqual([s.type, s.turbo, s.complete, s.blocks, s.need], ['sequences', true, true, seq.length / BLOCK, seq.length / BLOCK]);
  assert.deepEqual(s.items.map((x) => [x.kind, x.number, x.at]), [['segment', 1, 0x7194], ['segment', 12, 0x7197], ['segment', 50, 0xf000], ['segment', 60, 0xf400], ['segment', 61, 0xf440], ['segment', 70, 0xf800]]);
  assert.equal(s.summary, 'Sequences: 6 segments, 0 songs');
  assert.equal(describeDisk(makeSequences([{ number: 3, bytes: [1] }], { turbo: false })).turbo, false);
  const snd = SOUNDS(), d = describeDisk(snd);
  assert.deepEqual([d.type, d.turbo, d.complete, d.blocks, d.sizeA, d.sizeB], ['sounds', true, true, 652, 55000, 55000]);
  assert.deepEqual(d.items.map((x) => [x.label, x.start, x.samples, x.part]), [['User 1', 0, 9000, 0], ['User 2', 9000, 14000, 0], ['User 3', 23000, 20000, 0], ['User 4', 43000, 12000, 0], ['User 5', 0, 30000, 1], ['User 6', 30000, 25000, 1]]);
  assert.equal(soundBlocks(55000), 324); assert.equal(soundBlocks(0), 0); assert.equal(soundBlocks(256), 3); assert.equal(soundBlocks(513), 6);
  const cut = describeDisk(snd.subarray(0, 100 * BLOCK));
  assert.deepEqual([cut.complete, cut.blocks, cut.need], [false, 100, 652]);
  assert.equal(describeDisk(new Uint8Array(BLOCK).fill(0x55)).type, 'other');
});

test('where the unit reads one sound or one segment (the numbers its own program asked for in the emulator)', () => {
  // SP-12 OS 2.6, function 36 on this layout: R4/24.., R56.., R138/24.., R255/24.., R328/24.., R503/24.. with these counts
  assert.deepEqual(jumps(SOUNDS()).map((j) => [j.item.label, j.block, j.count]), [['User 1', 4, 53], ['User 2', 56, 83], ['User 3', 138, 118], ['User 4', 255, 72], ['User 5', 328, 176], ['User 6', 503, 148]]);
  // function 34: a segment at 71xxh is in block 2; at F000h in 129, F400h in 133, F800h in 137; then to the file's end
  const seq = SEQUENCES(), end = describeDisk(seq).size >> 8;
  assert.deepEqual(jumps(seq).map((j) => [j.item.number, j.block, j.count]), [[1, 2, end - 1], [12, 2, end - 1], [50, 129, end - 128], [60, 133, end - 132], [61, 133, end - 132], [70, 137, end - 136]]);
});

test('a save: the stored disk changes once, when the whole file has arrived and the unit has ended the work', () => {
  const memory = { sequences: SEQUENCES(), sounds: SOUNDS() }, r = rig({ memory });
  const empty = new Uint8Array(0);
  r.drive.insert({ bytes: empty });
  assert.equal(r.go('save-sequences'), 'Complete');
  assert.equal(r.commits.length, 1); assert.equal(r.commits[0].why, 'save'); assert.ok(same(r.drive.disk.bytes, memory.sequences));
  assert.equal(r.go('save-sounds'), 'Complete');
  assert.equal(r.commits.length, 2); assert.ok(same(r.drive.disk.bytes, memory.sounds)); assert.match(r.drive.note, /^Saved: sounds: 6 sounds, 110000 samples \(652 blocks\)/);
  assert.ok(r.unit.wire.some((m) => m[3] === CMD.WRITE && !isClean(m)), 'some of the unit\'s block numbers cannot arrive');
  // everything the drive ever sent: its status, "done", or one block. Never a format, never a write
  for (const m of r.sent) assert.ok(isFrame(m) && ((m.length === 5 && (m[3] === CMD.DONE || (m[3] & 0x40))) || (m.length === 5 + PACKED && m[3] === CMD.DATA)), `the drive sent ${Array.from(m.slice(0, 6))}`);
});

test('a save that stops halfway, or is not a whole file, leaves the disk as it was', () => {
  const old = SEQUENCES(), memory = { sequences: SEQUENCES(), sounds: SOUNDS() };
  // NO on the unit in the middle
  let r = rig({ memory }); r.drive.insert({ bytes: old });
  r.unit.press('save-sounds');
  for (let i = 0; i < 12; i++) { const [to, m] = r.q.shift(); if (to === 'unit') r.unit.receive(m); else r.drive.receive(m); }
  assert.equal(r.drive.work, 'write'); assert.ok(r.drive.written.size > 20);
  r.unit.no(); r.run();
  assert.equal(r.unit.result, 'Aborted'); assert.equal(r.commits.length, 0); assert.equal(r.drive.disk.bytes, old); assert.match(r.drive.note, /as it was/);
  // the cable comes off: no end of the work ever arrives; the next status request finds the old disk
  r = rig({ memory }); r.drive.insert({ bytes: old });
  r.unit.press('save-sounds');
  for (let i = 0; i < 12; i++) { const [to, m] = r.q.shift(); if (to === 'unit') r.unit.receive(m); else r.drive.receive(m); }
  r.q.length = 0;
  r.drive.receive(frame(CMD.STATUS));
  assert.equal(r.commits.length, 0); assert.equal(r.drive.disk.bytes, old); assert.match(r.drive.note, /as it was/);
  // the first blocks never arrived
  r = rig({ memory, pass: (() => { let n = 0; return (m) => (m[3] === CMD.DATA && n++ === 0 ? [] : browserPasses(m)); })() }); r.drive.insert({ bytes: old });
  r.unit.press('save-sounds'); r.run();
  r.unit.no(); r.run();
  assert.equal(r.commits.length, 0); assert.equal(r.drive.disk.bytes, old);
  // blocks that are no file of these units
  const d = new MidiDiskDrive({ send() {} }); d.insert({ bytes: old });
  d.receive(frame(CMD.STATUS)); d.receive(frame(CMD.DATA, ...packBlock(new Uint8Array(BLOCK).fill(0x33)))); d.receive(frame(CMD.WRITE, 0, 1, 1)); d.receive(frame(CMD.STOP));
  assert.equal(d.disk.bytes, old); assert.match(d.note, /not a sequence or sound file/);
});

test('no disk, a protected disk', () => {
  const r = rig({ memory: { sequences: SEQUENCES(), sounds: SOUNDS() } });
  for (const fn of ['save-sounds', 'load-sounds', 'format', 'catalog']) assert.equal(r.go(fn), 'Drive Not Ready', fn);
  const disk = SEQUENCES();
  r.drive.insert({ bytes: disk, protect: true });
  for (const fn of ['save-sounds', 'save-sequences', 'format']) assert.equal(r.go(fn), 'Write Protected', fn);
  assert.equal(r.asks.length, 0); assert.equal(r.commits.length, 0); assert.equal(r.drive.disk.bytes, disk);
  assert.equal(r.go('load-sequences'), 'Complete');
  // even when a unit sent blocks or a format all the same: nothing is taken, nothing is asked
  r.drive.receive(frame(CMD.STATUS)); r.sent.length = 0;
  r.drive.receive(frame(CMD.DATA, ...packBlock(new Uint8Array(BLOCK)))); r.drive.receive(frame(CMD.FORMAT)); r.drive.receive(frame(CMD.STOP));
  assert.equal(r.sent.length, 0); assert.equal(r.asks.length, 0); assert.equal(r.drive.disk.bytes, disk);
});

test('format: nothing happens before the answer; Yes clears our disk; No refuses; the app sends no format', () => {
  const disk = SOUNDS();
  let r = rig({ memory: demoMemory() }); r.drive.insert({ bytes: disk });
  r.unit.press('format'); r.run();
  assert.equal(r.asks.length, 1); assert.equal(r.asks[0].kind, 'format'); assert.equal(r.drive.asking, r.asks[0]);
  assert.ok(r.unit.busy, 'the unit waits');
  assert.deepEqual(r.sent.map((m) => m[3]), [0x41], 'only the status went out: no "done"');
  assert.equal(r.drive.disk.bytes, disk); assert.equal(r.commits.length, 0);
  r.asks[0].answer(true); r.run();
  assert.equal(r.unit.result, 'Complete'); assert.equal(r.drive.disk.bytes.length, 0); assert.deepEqual(r.commits.map((c) => c.why), ['format']);
  r.asks[0].answer(true); assert.equal(r.commits.length, 1, 'an answer counts once');
  // No
  r = rig({ memory: demoMemory() }); r.drive.insert({ bytes: disk });
  r.unit.press('format'); r.run(); r.asks[0].answer(false); r.run();
  assert.equal(r.unit.result, 'Data Read Error'); assert.equal(r.sent.at(-1)[3], REFUSED); assert.equal(r.drive.disk.bytes, disk); assert.equal(r.commits.length, 0);
  // the unit gives up first: the question closes, a late Yes clears nothing
  r = rig({ memory: demoMemory() }); r.drive.insert({ bytes: disk });
  r.unit.press('format'); r.run(); r.unit.no(); r.run();
  assert.equal(r.drive.asking, null);
  r.asks[0].answer(true); r.run();
  assert.equal(r.drive.disk.bytes, disk); assert.equal(r.commits.length, 0);
  // a second format request while the question is open asks nothing new
  r = rig({ memory: demoMemory() }); r.drive.insert({ bytes: disk });
  r.drive.receive(frame(CMD.STATUS)); r.drive.receive(frame(CMD.FORMAT)); r.drive.receive(frame(CMD.FORMAT));
  assert.equal(r.asks.length, 1);
});

test('reading in order: requests that cannot arrive are made up for after a silence, and only those', () => {
  const disk = SOUNDS();
  let r = rig({ memory: demoMemory() }); r.drive.insert({ bytes: disk });
  assert.equal(r.go('load-sounds'), 'Complete');
  assert.ok(same(r.unit.memory.sounds, disk), 'the unit has the whole file, every block in its place');
  const lost = r.unit.wire.filter((m) => m[3] === CMD.READ && !isClean(m)).length;
  assert.equal(lost, 11); assert.equal(r.drive.counts.guessed, 11); assert.equal(r.drive.counts.wrong, 0); assert.equal(r.asks.length, 0);
  assert.equal(r.go('verify-sounds'), 'Verify OK');
  // every byte arrives (a drive on the cable): nothing is made up
  r = rig({ memory: demoMemory(), pass: whole }); r.drive.insert({ bytes: disk });
  assert.equal(r.go('load-sounds'), 'Complete'); assert.ok(same(r.unit.memory.sounds, disk)); assert.equal(r.drive.counts.guessed, 0);
  // the SP-1200's ROM reads the same way
  r = rig({ memory: demoMemory(), model: 'sp1200' }); r.drive.insert({ bytes: disk });
  assert.equal(r.go('load-sounds'), 'Complete'); assert.ok(same(r.unit.memory.sounds, disk));
  r.drive.insert({ bytes: SEQUENCES() });
  assert.equal(r.go('load-sequences'), 'Complete'); assert.ok(same(r.unit.memory.sequences, SEQUENCES()));
  assert.deepEqual(functionsOf('sp1200').map((f) => f.key), ['load-sequences', 'load-sounds']); assert.equal(r.unit.press('save-sounds'), false);
  // wrong kind of file, empty disk
  assert.equal(r.go('load-sounds'), 'Wrong File Type');
  r.drive.insert({ bytes: new Uint8Array(0) });
  assert.equal(r.go('load-sequences'), 'Wrong File Type');
});

test('a "done" that went out early is not sent twice when the request arrives after all', () => {
  const sent = [], timers = [];
  const d = new MidiDiskDrive({ send: (m) => sent.push(m), timer: (fn) => { timers.push(fn); return () => { const i = timers.indexOf(fn); if (i >= 0) timers.splice(i, 1); }; } });
  const disk = SOUNDS(); d.insert({ bytes: disk });
  d.receive(frame(CMD.STATUS)); d.receive(frame(CMD.READ, 0, 124, 24));
  for (let i = 0; i < 24; i++) d.receive(frame(CMD.READY));
  assert.equal(sent.filter((m) => m[3] === CMD.DONE).length, 1); assert.equal(d.pos, 148); assert.equal(timers.length, 1);
  timers.shift()(); // silence: the next block is 148, whose request cannot arrive
  assert.equal(sent.filter((m) => m[3] === CMD.DONE).length, 2); assert.equal(d.counts.guessed, 1);
  d.receive(frame(CMD.READ, 0, 148, 24)); // some MIDI software passes it whole after all
  assert.equal(sent.filter((m) => m[3] === CMD.DONE).length, 2, 'no second "done" for the same request');
  d.receive(frame(CMD.READY));
  assert.ok(same(unpackBlock(sent.at(-1), 4), disk.subarray(148 * BLOCK, 149 * BLOCK)));
  // a silence where the next request would arrive whole: the unit is done, nothing goes out
  const e = new MidiDiskDrive({ send: (m) => sent.push(m), timer: (fn) => { timers.push(fn); return () => {}; } });
  e.insert({ bytes: disk }); sent.length = 0; timers.length = 0;
  e.receive(frame(CMD.STATUS)); e.receive(frame(CMD.READ, 0, 0, 1)); e.receive(frame(CMD.READY));
  timers.shift()();
  assert.deepEqual(sent.map((m) => m[3]), [0x41, CMD.DONE, CMD.DATA]);
});

test('one sound (36): a request that arrives is followed; a lost one is worked out or asked for', () => {
  const disk = SOUNDS(), blocksOf = (j) => disk.subarray(j.block * BLOCK, (j.block + j.count) * BLOCK), all = jumps(disk);
  let want = null;
  const r = rig({ memory: demoMemory(), pick: (a) => (a.kind === 'item' ? (want === null ? null : want) : true) }); r.drive.insert({ bytes: disk });
  for (const j of all) {
    want = j.item.number; r.asks.length = 0;
    assert.equal(r.go('load-sound', j.item.number), 'Complete', j.item.label);
    assert.deepEqual([r.unit.loaded.kind, r.unit.loaded.number, r.unit.loaded.at], ['sound', j.item.number, j.block]);
    assert.ok(same(r.unit.loaded.bytes, blocksOf(j)), `${j.item.label}: the unit got the sound's own blocks`);
    assert.equal(r.asks.length, cleanAt(j.block) ? 0 : 1, `${j.item.label}: ${cleanAt(j.block) ? 'no question' : 'one question'}`);
    if (r.asks.length) assert.deepEqual([r.asks[0].what, r.asks[0].choices.map((c) => c.label)], ['sound', ['User 3', 'User 4', 'User 6']]);
  }
  assert.equal(r.drive.counts.wrong, 0);
  // a wrong answer is found out: the unit reads another number of blocks, or goes on from another place
  want = 26;
  assert.equal(r.go('load-sound', 27), 'Complete');
  assert.equal(r.drive.counts.wrong, 1); assert.match(r.drive.note, /can be wrong/);
  // no answer: nothing more goes out
  want = null; const before = r.sent.length;
  r.unit.press('load-sound', 29); r.run();
  assert.ok(r.unit.busy); assert.equal(r.sent.length - before, 1 + 2 + 4, 'the status, two "done" and the four settings blocks'); assert.match(r.drive.note, /Nothing was sent/);
  r.unit.no(); r.run();
  // one sound alone can be meant: no question
  const one = makeSounds([{ number: 24, samples: tone(9000) }, { number: 30, samples: tone(30000, 5) }]);
  const s = rig({ memory: demoMemory() }); s.drive.insert({ bytes: one });
  assert.deepEqual(jumps(one).map((j) => [j.block, cleanAt(j.block)]), [[4, true], [56, true]]);
  const far = makeSounds([{ number: 24, samples: tone(24000) }, { number: 30, samples: tone(8000, 5) }]);
  s.drive.insert({ bytes: far });
  assert.deepEqual(jumps(far).map((j) => cleanAt(j.block)), [true, false]);
  assert.equal(s.go('load-sound', 30), 'Complete'); assert.equal(s.asks.length, 0); assert.equal(s.drive.counts.wrong, 0);
  assert.ok(same(s.unit.loaded.bytes, far.subarray(jumps(far)[1].block * BLOCK, (jumps(far)[1].block + jumps(far)[1].count) * BLOCK)));
  // a sound that is not on the disk: the unit says so and ends without a word to the drive
  assert.equal(s.go('load-sound', 27), 'Non-existant');
});

test('one segment (34): the same for segments far up in the memory', () => {
  const disk = SEQUENCES(), all = jumps(disk);
  let want = null;
  const r = rig({ memory: demoMemory(), pick: (a) => (a.kind === 'item' ? want : true) }); r.drive.insert({ bytes: disk });
  for (const j of all) {
    want = j.item.number; r.asks.length = 0;
    assert.equal(r.go('load-segment', j.item.number), 'Complete');
    assert.equal(r.unit.loaded.at, j.block);
    assert.ok(same(r.unit.loaded.bytes.subarray(0, (describeDisk(disk).need - j.block) * BLOCK), disk.subarray(j.block * BLOCK)), `segment ${j.item.number}: its blocks, to the end of the file`);
    assert.equal(r.asks.length, cleanAt(j.block) ? 0 : 1);
    if (r.asks.length) assert.deepEqual([r.asks[0].what, r.asks[0].choices.map((c) => c.number)], ['segment', [50, 60, 61, 70]]);
  }
  assert.equal(r.drive.counts.wrong, 0);
  want = 50;
  assert.equal(r.go('load-segment', 70), 'Complete');
  assert.equal(r.drive.counts.wrong, 1);
  assert.equal(r.go('load-segment', 7), 'Non-existant');
  assert.equal(r.go('catalog'), 'Complete');
});

test('the stand-in unit and the definitions', async () => {
  assert.equal(RESULTS[8], 'NoDisk Connected');
  const demo = demoMemory();
  assert.deepEqual([describeDisk(demo.sequences).summary, describeDisk(demo.sounds).summary], ['Sequences: 3 segments, 0 songs', 'Sounds: 2 sounds, 15000 samples']);
  assert.equal(describe(frame(CMD.READ, 0, 0x90, 24)), 'MidiDisk unit: read 24 blocks from block 144');
  assert.equal(describe(frame(0x43)), 'MidiDisk drive: a protected disk is in'); assert.equal(describe(frame(CMD.DONE)), 'MidiDisk drive: done'); assert.equal(describe([0xf0, 0x7e, 0, 6, 1, 0xf7]), null);
  for (const id of ['emu-sp12', 'emu-sp1200']) {
    const def = (await import(`../js/devices/defs/${id}.js`)).default;
    assert.equal(def.identity, false); assert.equal(def.deviceId, false); assert.deepEqual(def.objects, []);
    assert.deepEqual(def.pages.map((p) => [p.key, p.label, p.first]), [['mididisk', 'MidiDisk', true]]);
    assert.ok(def.coverage.split(/\s+/).length <= 48, 'a short coverage text'); assert.match(def.coverage, /in an emulator, not on hardware\.$/);
    assert.ok(def.isOwn(frame(CMD.STATUS))); assert.equal(def.recognise(frame(CMD.STATUS)), false);
    // the demo's unit: behind a browser's rules, and silent to an identity request
    const sim = def.simulate();
    assert.deepEqual(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)), []);
    const first = sim.press('load-sounds');
    assert.deepEqual(first.map((m) => Array.from(m)), [[0xf0, 0x18, 1, 0, 0xf7]]);
    assert.deepEqual(sim.handle(frame(0x40)).map((m) => m[3]), [CMD.STOP]); assert.equal(sim.unit.result, 'Drive Not Ready');
  }
});
