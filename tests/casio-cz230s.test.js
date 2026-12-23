// Casio CZ-230S (js/devices/defs/casio-cz230s.js): messages, the place edits go to, settings, simulator, translators.
// tests/casio-cz230s-emu.test.js checks the same messages against the MIDI code of the unit's program ROM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as C from '../js/devices/defs/casio-cz230s.js';
import { decodeTone, storeTone, requestTone } from '../js/devices/defs/casio-cz101.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const { B, partAt, initPlay, PLAY_PARAMS } = C._test;
const P = (k) => PLAY_PARAMS.find((p) => p.key === k);
const u8 = (a) => Uint8Array.from(a);

test('CZ-230S settings: every value kept on its own byte, as the messages the ROM takes', () => {
  for (const p of PLAY_PARAMS.filter((x) => !x.readOnly)) {
    const r = paramRange(p); const vals = p.options ? p.options.map((o) => o[0]) : Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i);
    for (const v of vals) { const d = initPlay(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); d.forEach((x, i) => { if (i !== p.offset) assert.equal(x, initPlay()[i]); }); }
  }
  const msg = (k, v, mono = 0) => { const d = initPlay(); d[B.mono] = mono; writeParam(d, P(k), v); return C.playMessage(P(k), d, { channel: 1 }); };
  assert.deepEqual(msg('bend', 7), [0xf0, 0x44, 0, 0, 0x71, 0x40, 7, 0xf7]);
  assert.deepEqual(msg('key', 3), [0xf0, 0x44, 0, 0, 0x71, 0x41, 0x42, 0xf7]);
  assert.deepEqual(msg('tone0', 99), [0xc1, 99]);
  assert.equal(msg('tone2', 5), null); assert.deepEqual(msg('tone2', 5, 1), [0xc3, 5]);
  assert.deepEqual(msg('port1', 1, 1), [0xb2, 65, 127]);
  assert.equal(msg('place', 97), null); assert.equal(msg('mono', 1), null);
});

test('CZ-230S tones: edits go to 96-99, the others are never written', async () => {
  assert.equal(C.TONE_NAMES.length, 100);
  assert.deepEqual([C.TONE_NAMES[33], C.TONE_NAMES[78], C.TONE_NAMES[99]], ['VIOLIN', 'SLAP BASS', 'SWEEP']);
  const tone = obj('tone'); const d = tone.init();
  const play = initPlay();
  assert.equal(tone.sendParam(null, 0, d, { channel: 0 })[6], 99, '99 until chosen otherwise');
  play[B.place] = 97;
  const ctx = { channel: 0, data: { play } };
  assert.equal(tone.sendParam(null, 0, d, ctx)[6], 97);
  assert.equal(def.rewriteOnSend(u8(storeTone(0, 0x60, d)), ctx)[0][6], 96);
  assert.equal(def.rewriteOnSend(u8([0xf0, 0x44, 0, 0, 0x70, 0x30, ...storeTone(0, 0, d).slice(7)]), ctx)[0][6], 97, 'an answer has no place');
  assert.ok(def.skipOnSend(u8(storeTone(0, 95, d)))); assert.equal(def.skipOnSend(u8(storeTone(0, 96, d))), null);
  assert.deepEqual([tone.slots.count(96), tone.slots.count(0), tone.slots.writable(0)], [4, 96, false]);
  const steps = fullDumpSteps(def); assert.equal(steps.length, 100);
  const sim = def.simulate();
  const results = steps.map((step) => ({ step, messages: sim.handle(u8(step.bytes({ channel: 0 }))).map(u8), count: 1 }));
  await def.afterFullDump({ g: { ctx: { channel: 0 } }, results });
  assert.deepEqual(results.slice(0, 5).map((r) => r.messages[0][6]), [96, 97, 98, 99, 0]);
  assert.equal(def.libraryItems([results[4].messages[0]])[0].name, 'BRASS ENS.1');
  assert.equal(sim.handle(storeTone(0, 95, d)), null); assert.equal(sim.handle(requestTone(0, 100)), null);
  assert.ok(sim.handle(storeTone(0, 98, d))); assert.deepEqual(sim.state.tones[98], d);
  assert.deepEqual(decodeTone(u8(sim.handle(requestTone(0, 98))[0])).data, d);
});

test('CZ-230S play settings: into and out of the Head Library', () => {
  const o = obj('play');
  const d = initPlay(); d[B.mono] = 1; d[partAt(3, 0)] = 42;
  assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
  const r = o.fromCommon({ kind: 'performance', keyMode: 'multi', parts: Array.from({ length: 6 }, () => ({ on: true })) }, o.init());
  assert.equal(r.data[B.mono], 1); assert.ok(r.report.dropped.length);
});
