// Casio CZ-5000 (js/devices/defs/casio-cz5000.js): messages, settings, the sequence backup, the simulator, the translators.
// tests/casio-cz5000-emu.test.js checks the same messages against the MIDI code of the unit's program ROM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as C from '../js/devices/defs/casio-cz5000.js';
import { decodeTone, storeTone, requestTone, isToneReply } from '../js/devices/defs/casio-cz101.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const { B, partAt, initPlay, PLAY_PARAMS, usedBlocks } = C._test;
const P = (k) => PLAY_PARAMS.find((p) => p.key === k);
const ctx = { channel: 2 };
const u8 = (a) => Uint8Array.from(a);

test('CZ-5000 settings: every value kept, each on its own byte, as the messages the ROM takes', () => {
  for (const p of PLAY_PARAMS.filter((x) => !x.readOnly)) {
    const r = paramRange(p); const vals = p.options ? p.options.map((o) => o[0]) : Array.from({ length: r.max - r.min + 1 }, (_, i) => r.min + i);
    for (const v of vals) { const d = initPlay(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); d.forEach((x, i) => { if (i !== p.offset) assert.equal(x, initPlay()[i]); }); }
  }
  const msg = (k, v, mono = 0) => { const d = initPlay(); d[B.mono] = mono; writeParam(d, P(k), v); return C.playMessage(P(k), d, ctx); };
  const cz = (...b) => [0xf0, 0x44, 0, 0, 0x72, ...b, 0xf7];
  assert.deepEqual(msg('bend', 12), cz(0x40, 12));
  assert.deepEqual([msg('key', 0), msg('key', 5), msg('key', 11)], [cz(0x41, 0x45), cz(0x41, 0), cz(0x41, 6)]);
  assert.deepEqual([msg('glideNote', 0), msg('glideNote', 24), msg('glideNote', 48)], [cz(0x43, 0x58), cz(0x43, 0), cz(0x43, 24)]);
  assert.deepEqual(msg('level3', 7, 1), cz(0x46, 7, 5));
  assert.equal(msg('level0', 7), null, 'levels are for M.MODE');
  assert.equal(msg('tone3', 7), null, 'one channel in P.MODE');
  assert.deepEqual(msg('tone3', 0x3f, 1), [0xc5, 0x3f]);
  assert.deepEqual(msg('slide1', 2, 1), [[0xb3, 65, 0], cz(0x47, 0x43)]);
  assert.deepEqual([msg('solo', 1), msg('solo', 0), msg('solo', 1, 1)], [[0xb2, 126, 1], [0xb2, 127, 0], null]);
  assert.deepEqual(msg('channels', 4, 1), [0xb2, 126, 4]);
  assert.equal(msg('mono', 1), null, 'only the panel switches P.MODE / M.MODE');
  // channels past 16 are left alone
  const d = initPlay(); d[B.mono] = 1;
  assert.equal(C.allSettings(d, { channel: 12 }).filter((m) => (m[0] & 0xf0) === 0xc0).length, 4);
});

test('CZ-5000 sequence: the reply, its blocks, the track list, back to the same bytes', () => {
  const sim = def.simulate();
  const req = u8(C.requestSequence(0));
  assert.equal(req.length, 232);
  const one = def.simulate(); one.state.sequence = C.initSequence();
  assert.equal(one.handle(req)[0].length, 263, 'an empty unit sends one block');
  const raw = u8(sim.handle(req)[0]);
  assert.equal(raw.length, 5 + 258 * 3);
  assert.ok(C.isSequenceReply(raw) && !isToneReply(raw));
  const d = C.decodeSequence(raw);
  assert.deepEqual(d, sim.state.sequence);
  assert.deepEqual(C.trackInfo(d, 0), { recorded: true, poly: 4, bytes: 90, end: 104 + 90 });
  assert.equal(readParam(d, C._test.SEQ_PARAMS.find((p) => p.key === 'bytes1')), 60);
  const file = u8(C.storeSequence(3, d));
  assert.ok(C.isSequenceStore(file));
  assert.deepEqual(C.decodeSequence(file), d);
  assert.match(def.describe(file), /2 tracks/);
  assert.ok(def.skipOnSend(file), 'never sent back');
  assert.equal(def.libraryItems([file])[0].object, 'sequence');
  // a full memory
  const full = new Uint8Array(C.SEQ_SIZE).fill(7);
  assert.equal(usedBlocks(full), 112);
  assert.deepEqual(C.decodeSequence(u8(C.storeSequence(0, full))), full);
  const o = obj('sequence');
  assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
  assert.ok(!C.isSequenceReply(raw.slice(0, 500)) && !C.isSequenceStore(file.slice(0, 600)));
});

test('CZ-5000 tones: places, presets left out, the dump keeps each tone with its place', async () => {
  assert.equal(C.PRESET_NAMES.length, 32);
  assert.equal(C.toneLabel(0x3f), 'Memory D-8');
  assert.equal(C.toneLabel(0x19), 'Preset D-2 VIOLIN');
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 65);
  const sim = def.simulate();
  const results = steps.map((step) => ({ step, messages: sim.handle(u8(step.bytes({ channel: 0 }))).map(u8), count: 1 }));
  for (const r of results) assert.ok(r.step.accept(r.messages[0]), r.step.label);
  await def.afterFullDump({ g: { ctx: { channel: 0 } }, results });
  assert.equal(results[5].messages[0][6], 0x25);
  assert.deepEqual(decodeTone(results[5].messages[0]).data, sim.state.tones.get(0x25));
  assert.ok(C.isSequenceStore(results[64].messages[0]));
  for (const r of results) assert.ok(def.recognise(r.messages[0]));
  assert.ok(def.skipOnSend(u8(storeTone(0, 0x1f, obj('tone').init()))));
  assert.equal(def.skipOnSend(u8(storeTone(0, 0x20, obj('tone').init()))), null);
  assert.equal(def.rewriteOnSend(results[5].messages[0], { channel: 4 })[0][4], 0x74);
  // a store does not change what sounds; choosing the tone does
  const t = obj('tone').init(); t[0] = 2;
  sim.handle(storeTone(0, 0x21, t));
  assert.notDeepEqual(decodeTone(u8(sim.handle(requestTone(0, 0x60))[0])).data, t);
  sim.handle([0xc0, 0x21]);
  assert.deepEqual(decodeTone(u8(sim.handle(requestTone(0, 0x60))[0])).data, t);
});

test('CZ-5000 play settings: into and out of the Head Library', () => {
  const o = obj('play');
  const d = initPlay(); d[B.mono] = 1; d[B.channels] = 5; d[partAt(4, 1)] = 3;
  assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
  const r = o.fromCommon({ kind: 'performance', keyMode: 'multi', parts: Array.from({ length: 10 }, () => ({ on: true, level: 0.5 })) }, o.init());
  assert.equal(r.data[B.channels], 8); assert.equal(r.data[partAt(0, 1)], 8);
  assert.ok(r.report.dropped.length);
  assert.equal(o.multi.count(d), 5); assert.equal(o.multi.count(initPlay()), 1);
});
