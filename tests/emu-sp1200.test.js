// E-mu SP-1200: its definition and the stand-in for what its ROM does with a MidiDisk (two loads, nothing written).
// The drive itself: tests/emu-sp12.test.js. The ROM's own program: tests/emu-sp1200-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CMD, frame, isFrame, MidiDiskDrive } from '../js/devices/defs/emu-mididisk.js';
import { StandInUnit, browserPasses, makeSounds, makeSequences, functionsOf } from '../js/devices/defs/emu-mididisk-unit.js';
import def from '../js/devices/defs/emu-sp1200.js';

test('SP-1200: the definition says what the ROM can do, and how to start it', () => {
  assert.match(def.coverage, /ROM loads an SP-12's sequences and sounds/); assert.match(def.coverage, /Not covered: the unit's own disks/);
  assert.deepEqual(def.unitSetup.map((x) => [x.name, x.value, !!x.required]), [['The ROM\'s menu', '2 = MidiDisk', true], ['MIDI IN and MIDI OUT', 'both connected', true]]);
  assert.match(def.unitSetup[0].where, /\{power\} Switch on holding DISK, then press 2/);
  assert.deepEqual(functionsOf('sp1200').map((f) => f.label), ['Load sequences (33)', 'Load sounds (35)']);
  assert.equal(typeof def.restore, 'function'); assert.equal(def.pages[0].key, 'mididisk');
});

test('SP-1200: its loads never write, and a save or format from the app is impossible', () => {
  const sent = [], q = [];
  const drive = new MidiDiskDrive({ send: (m) => { sent.push(m); q.push(['unit', m]); }, timer: () => () => {} });
  const disk = makeSounds([{ number: 24, samples: Array.from({ length: 3000 }, (_, i) => (i * 5) & 0xfff) }]);
  const unit = new StandInUnit({ model: 'sp1200', memory: { sequences: makeSequences(), sounds: makeSounds() }, send: (m) => { for (const x of browserPasses(m)) if (x[0] === 0xf0) q.push(['drive', x]); } });
  let commits = 0; drive.on('commit', () => commits++);
  drive.insert({ bytes: disk });
  for (const fn of ['format', 'save-sounds', 'save-sequences', 'verify-sounds', 'load-sound', 'load-segment', 'catalog']) assert.equal(unit.press(fn, 24), false, `${fn}: not a function of the ROM`);
  assert.ok(unit.press('load-sounds'));
  while (q.length) { const [to, m] = q.shift(); if (to === 'unit') unit.receive(m); else drive.receive(m); }
  assert.equal(unit.result, 'Complete'); assert.equal(commits, 0); assert.equal(drive.disk.bytes, disk);
  assert.deepEqual(Array.from(unit.memory.sounds), Array.from(disk));
  assert.ok(sent.every((m) => isFrame(m) && m[3] !== CMD.FORMAT && m[3] !== CMD.WRITE && !(m[3] === CMD.DATA && m.length !== 298)), 'the app only answered');
  assert.ok(unit.wire.every((m) => [CMD.STATUS, CMD.READ, CMD.READY, CMD.STOP].includes(m[3])), 'the unit only read');
  assert.deepEqual(Array.from(frame(CMD.READY)), [0xf0, 0x18, 1, 5, 0xf7]);
});
