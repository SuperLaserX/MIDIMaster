// Roland E-28 against its MIDI Implementation (docs/devices/roland-e28.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { SONG } from '../js/devices/defs/roland-e28.js';
import { E28_STYLES, E28_TONES } from '../js/devices/defs/roland-e28-data.js';

const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const tone = (pc, bank) => E28_TONES[pc - 1].find(([b]) => b === bank)?.[1];

test('tones: 224 with the one that is only for MIDI', () => {
  assert.equal(E28_TONES.length, 128); assert.equal(E28_TONES.reduce((n, t) => n + t.length, 0), 224);
  assert.deepEqual([tone(5, 24), tone(17, 16), tone(17, 32), tone(18, 32), tone(39, 1), tone(58, 1), tone(120, 0), tone(126, 9), tone(127, 5), tone(128, 3)], ["60's E.Piano", "60's Organ 1", 'Organ 4', 'Organ 5', 'SynthBass101', 'Trombone 2', 'Reverse Cym.', 'Burst Noise', 'Footsteps', 'Explosion']);
  assert.deepEqual([tone(17, 1), tone(17, 33), tone(18, 1), tone(23, 1), tone(40, 1), tone(57, 1), tone(66, 8), tone(127, 1)], Array(8).fill(undefined));
});
test('styles and sections', () => {
  const of = (n) => E28_STYLES.find(([x]) => x === n)?.slice(1); assert.equal(E28_STYLES.length, 64);
  assert.deepEqual(['11 Rock', '13 Rap', '28 16 Beat 4', '37 Ballad 1', '45 R&B', '55 PopRock', '62 Samba 2', '78 Schlager', '88 S Boogie'].map(of), [[1, 21], [33, 6], [7, 28], [4, 15], [44, 9], [39, 11], [27, 8], [39, 10], [10, 15]]);
  const o = def.objects.find((x) => x.key === 'arranger'), d = o.init(); assert.deepEqual(o._style(d).map(hex), ['b9 00 01', 'b9 20 15', 'c9 00']);
  assert.ok(!o.params.some((p) => p.key === 'basicCh'));
});
test('drum sets, polyphony and the complete dump with the song', () => {
  const kits = def._test.GS.KIT_OPTIONS.map(([, n]) => n).join(' '); for (const k of ['STANDARD', 'JAZZ', 'SFX']) assert.match(kits, new RegExp(k)); assert.doesNotMatch(kits, /CM-64/);
  const sim = def.simulate(), song = def.fullDump.at(-1), req = song.bytes({}); assert.equal(hex(req.slice(0, 11)), 'f0 41 10 78 11 20 00 00 00 30 00');
  const back = sim.handle(Uint8Array.from(req)); assert.equal(back.length, SONG.messages); assert.ok(back.every(song.accept)); assert.equal(def.describe(back[0]), 'E-28 recorder song');
  assert.equal(back.reduce((n, m) => n + m.length - 10, 0), 6796);
  for (const step of def.fullDump) { const r = sim.handle(Uint8Array.from(step.bytes({}))); assert.equal(r?.filter(step.accept).length, step.expect, step.label); }
  assert.equal(def.fromDocs, true); assert.equal(def.probe, undefined);
});
