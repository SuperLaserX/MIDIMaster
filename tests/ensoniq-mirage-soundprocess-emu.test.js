// The SoundProcess editor's own messages through SoundProcess itself, booted from its System Disk in the Mirage emulator
// (tools/ensoniq/mirage/): needs the boot ROM and the disk image under re/ (git-ignored); skipped without them.
// The full run: node tools/ensoniq/mirage/check_soundprocess.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const tool = new URL('../tools/ensoniq/mirage/check_soundprocess.mjs', import.meta.url);
const T = existsSync(tool) ? await import(tool) : null;
const skip = !T?.present('soundprocess') && 'no disk image here';
const clean = (r, least) => { assert.deepEqual(r.bad, []); assert.ok(r.n >= least, `${r.n} checks`); };

test('SoundProcess: the OS takes every parameter\'s limits and refuses the values beside them; the editor makes no other message', { skip }, () => {
  clean(T.checkRanges(), 150);
});
test('SoundProcess: blocks read, stored and changed from the pages are what the unit\'s own parameters say', { skip }, async () => {
  clean(await T.checkBlocks({ quick: true }), 300);
});
test('SoundProcess: computer control, calculated waves; Save and Load bank on the disk keep what a whole send writes', { skip }, async () => {
  const r = await T.checkModes(); clean(r, 12); assert.ok(r.writes > 0);
});
test('SoundProcess: loops sent as parameters are the loop the OS plays, markers and all; loose loop values are left out', { skip }, async () => {
  clean(await T.checkLoops({ quick: true }), 80);
});
test('SoundProcess: wavesample data arrives whole at its address, nothing beside it changes, the backup goes back', { skip }, async () => {
  const r = await T.checkSampleData({ quick: true }); clean(r, 20); assert.ok(r.seconds > 5 && r.seconds < 30, 'the time on the cable');
});
test('SoundProcess: wave data arrives whole at its address; a write the OS has no room for is sent again', { skip }, async () => {
  const r = await T.checkWaveData({ quick: true }); clean(r, 30); assert.match(r.busy, /^(taken|given up) after \d tries/);
});
test('SoundProcess: a whole dump sent back arrives, with the editor\'s pauses and by waiting for each answer, also while eight notes sound', { skip }, async () => {
  clean(await T.checkPacing({ quick: true }), 60);
});
test('SoundProcess: the pause after each kind of message is longer than the OS needs with eight notes sounding', { skip }, () => {
  const r = T.checkPauses({ quick: true }); clean(r, 10); assert.ok(r.needs.length > 100);
});
test('SoundProcess: the four tables land in their own memory; a refused one is found by the read-back and sent again', { skip }, async () => {
  const r = await T.checkTables({ quick: true }); clean(r, 80); assert.match(r.tables, /0 tables refused in 6 whole dumps/);
});
test('SoundProcess: the oscillator plays a wavesample at the rate the editor resamples to', { skip }, () => {
  clean(T.checkRates(), 9);
});
test('SoundProcess: the disk function the page sets up loads what it says and writes nothing to the disk', { skip }, async () => {
  const r = await T.checkDisk(); clean(r, 15); assert.ok(r.kinds >= 5);
});
test('SoundProcess: the demo unit answers as the OS does, byte for byte', { skip }, async () => {
  clean(await T.checkSim({ count: 800 }), 800);
});
