// Casio CZ-1 (js/devices/defs/casio-cz1.js): the tone, operation and play settings bytes, the messages, the dump, the
// simulator and the translator. tests/casio-cz1-emu.test.js checks the same against the OS itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as CZ from '../js/devices/defs/casio-cz1.js';
import cz101 from '../js/devices/defs/casio-cz101.js';
import * as T from '../js/devices/defs/casio-cz-tone.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { speedPlan } from '../js/devices/generic/speedtest.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [tone, op, play] = def.objects;
const { allPlay, partAt, toneOf } = CZ._test;
const ctx = { channel: 0 };
const u8 = (x) => Uint8Array.from(x);
const by = (obj, k) => obj.params.find((p) => p.key === k);
const valuesOf = (p, d) => { const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) }; return q.options ? q.options.map((o) => o[0]) : Array.from({ length: paramRange(q).max - paramRange(q).min + 1 }, (_, i) => paramRange(q).min + i); };
const head = (cmd) => [0xf0, 0x44, 0, 0, 0x70, cmd];

test('CZ-1 tone: every parameter keeps every value and moves no other; name, level and velocity share bytes with the CZ-101 settings', () => {
  assert.equal(new Set(tone.params.map((p) => p.key)).size, tone.params.length);
  const touched = new Set();
  for (const p of tone.params) {
    const start = tone.init();
    for (const k of ['dca1', 'dcw1', 'dco1', 'dca2', 'dcw2', 'dco2']) if (p.key.startsWith(k) && !p.key.endsWith('End')) CZ.BY_KEY.get(`${k}End`).set(start, 7);
    if (/^wave\d/.test(p.key)) { CZ.BY_KEY.get(`wave${p.key[4]}a`).set(start, 1); CZ.BY_KEY.get(`wave${p.key[4]}b`).set(start, 0); }
    for (const v of valuesOf(p, start)) {
      const d = start.slice();
      writeParam(d, p, v);
      assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
      d.forEach((x, i) => { if (x !== start[i]) touched.add(i); });
      if (!/^(dc[aow]\d)(End|Sus)$/.test(p.key)) for (const q of tone.params) if (q !== p) assert.equal(readParam(d, q), readParam(start, q), `${p.key} = ${v} moves ${q.key}`);
    }
  }
  assert.deepEqual(Array.from({ length: 128 }, (_, i) => i).filter((i) => !touched.has(i)), [], 'bytes no parameter writes');
  const d = tone.init();
  tone.nameField.set(d, 'My tone 12345678'); assert.equal(tone.name(d), 'My tone 12345678'); assert.equal(tone.nameField.length, 16);
  assert.deepEqual(tone.nameField.send(d, ctx).slice(0, 7), [...head(0x21), 0x60]);
  by(tone, 'level1').set(d, 0); assert.equal(d[16] >> 4, 15); by(tone, 'velAmp2').set(d, 9); assert.equal(d[77] >> 4, 9);
});

test('CZ-1 operations: every setting keeps every value, in each mode; changing the mode keeps the tones and levels', () => {
  for (const mode of [0, 1, 2]) for (const p of op.params) {
    const start = CZ.initOp(mode);
    if (p.dynamic?.(start, ctx)?.hidden || p.key === 'mode') continue;
    for (const v of valuesOf(p, start)) {
      const d = start.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `mode ${mode} ${p.key} = ${v}`);
      for (const q of op.params) if (q !== p && !q.dynamic?.(start, ctx)?.hidden) assert.equal(readParam(d, q), readParam(start, q), `${p.key} moves ${q.key}`);
      const m = op.sendParam(p, v, d, ctx); assert.ok(m?.length, `${p.key} sends`);
    }
  }
  const d = CZ.initOp(1); writeParam(d, by(op, 'tone2'), 0x55); writeParam(d, by(op, 'level2'), 4); writeParam(d, by(op, 'solo'), 1);
  writeParam(d, by(op, 'mode'), 2);
  assert.equal(readParam(d, by(op, 'tone2')), 0x55); assert.equal(readParam(d, by(op, 'level2')), 4); assert.equal(readParam(d, by(op, 'solo')), 1);
  assert.equal(CZ.opName(d), 'Split I.A-1 / I.C-6');
  // what the unit does not do: the lower tone down, the upper one up, the pedal off for both
  assert.deepEqual(valuesOf(by(op, 'oct1'), d), [0, 1, 2]); assert.deepEqual(valuesOf(by(op, 'oct2'), d), [-2, -1, 0]); assert.deepEqual(valuesOf(by(op, 'pedal'), d), [3, 2, 1]);
  assert.equal(by(op, 'tone1').options.length, 128); assert.equal(by(op, 'tone1').options[0][1], 'A-1');
});

test('CZ-1 messages: requests, stores and answers; CZ-101 tones; storing leaves Multi channel mode first', () => {
  assert.deepEqual(CZ.requestTone(2, 0x60), [0xf0, 0x44, 0, 0, 0x72, 0x11, 0x60, 0x72, 0x31, 0xf7]);
  const d = tone.init(); by(tone, 'dcwKey1').set(d, 4);
  const m = u8(CZ.storeTone(0, 0x25, d));
  assert.equal(m.length, 296); assert.deepEqual(CZ.decode(m), { pp: 0x25, data: d });
  assert.equal(m[7 + 2 * 19] | (m[8 + 2 * 19] << 4), 0x6a, 'the key follow byte as this unit has it'); assert.equal(d[19], T.DCW_FOLLOW[4]);
  const reply = u8([...head(0x30), ...m.slice(7)]);
  assert.ok(def.recognise(m) && def.recognise(reply) && !def.recognise(m.slice(0, 200)) && !cz101.recognise(m));
  const o = u8(CZ.storeOp(0, 9, CZ.initOp(2))); assert.equal(o.length, 48); assert.ok(def.recognise(o)); assert.equal(CZ.decode(o).pp, 9);
  assert.match(def.describe(m), /Tone E-6 INIT TONE/); assert.match(def.describe(o), /operation memory B-2: Split/);
  assert.equal(def.libraryItems([m, o]).map((x) => x.object).join(), 'tone,op');
  const old = u8([...head(0x20), 0x25, ...Array.from(T.initTone()).flatMap((x) => [x & 15, x >> 4]), 0xf7]);
  assert.ok(!def.recognise(old), 'a CZ-101 file stays the CZ-101\'s'); assert.equal(toneOf(old).data.length, 144); assert.equal(def.libraryItems([old]).length, 1);
  const out = def.rewriteOnSend(m, { channel: 4 }); assert.equal(out.length, 2); assert.deepEqual(out[0].slice(4), [0x74, 0x50, 0, 0xf7]); assert.equal(out[1][4], 0x74);
  assert.equal(def.rewriteOnSend(reply, ctx)[1][6], 0x60, 'a tone without a place goes to the edit buffer');
  assert.ok(def.skipOnSend(u8([...head(0x30), ...o.slice(7)]))); assert.equal(def.skipOnSend(o), null);
  assert.ok(def.awaitOnSend(m).ok(u8([...head(0x30), 0xf7])));
  assert.ok(def.gapAfter(m) >= 50 && def.gapAfter(o) >= 100 && def.gapAfter([0xc0, 1]) >= 40);
  assert.equal(speedPlan(def).method, 'whole'); assert.ok(generatorOf(tone));
});

test('CZ-1 complete dump: 128 steps in two entries; each kept as the message that stores it', async () => {
  const steps = fullDumpSteps(def);
  assert.deepEqual(steps.map((s) => s.entry), ['Internal tones', 'Operation memories'].flatMap((e) => Array(64).fill(e)));
  const sim = def.simulate(); sim.state.multi = true;
  const results = steps.map((step) => { const list = step.bytes(ctx); let messages = []; for (const x of Array.isArray(list[0]) ? list : [list]) messages = (sim.handle(u8(x)) || messages).map(u8); assert.equal(messages.length, 1, step.label); assert.ok(step.accept(messages[0])); return { step, messages, count: 1 }; });
  await def.afterFullDump({ g: { ctx }, results });
  assert.deepEqual(results.map((r) => r.messages[0][6]), [...Array(64).keys(), ...Array(64).keys()]);
  assert.ok(results.every((r, i) => r.messages[0][5] === (i < 64 ? 0x21 : 0x22)));
});

test('CZ-1 play settings: the 16 channels share 8 voices; a message for each change', () => {
  const d = play.init();
  for (const p of play.params.filter((q) => !q.readOnly)) for (const v of valuesOf(p, d)) { const x = play.init(); writeParam(x, p, v); assert.equal(readParam(x, p), v); }
  assert.equal(play.sendParam(by(play, 'tone2'), 0x41, d, ctx), null, 'the channels play in Multi channel mode only');
  d[0] = 1; d[partAt(2, 0)] = 0x51;
  assert.deepEqual(play.sendParam(by(play, 'tone2'), 0x51, d, ctx), [0xc2, 0x11]);
  assert.equal(by(play, 'voices3').dynamic(d).max, 1, 'all eight are given out'); d[partAt(0, 1)] = 0; assert.equal(by(play, 'voices3').dynamic(d).max, 2);
  let total = 0; const now = Array(16).fill(1);
  for (const m of allPlay(d, ctx).filter((x) => x[5] === 0x51)) { now[m[4] & 15] = m[6]; total = now.slice(0, 8).reduce((a, b) => a + b, 0); assert.ok(total <= 8); }
  assert.equal(now.reduce((a, b) => a + b, 0), 7);
  assert.equal(play.multi.count, 16);
});

test('CZ-1 translator: whole within the family and to and from the CZ-101; operations and channels', () => {
  const d = tone.init();
  for (const [k, v] of [['line', 3], ['wave2a', 2], ['detNote', 7], ['level1', 9], ['velAmp1', 7], ['velWave1', 5]]) by(tone, k).set(d, v);
  tone.nameField.set(d, 'Two saws');
  const c = tone.toCommon(d);
  assert.equal(c.name, 'Two saws'); assert.ok(c.velocity.depths['amp.level'] > 0.4);
  assert.deepEqual(tone.fromCommon(c, tone.init()).data, d);
  const old = cz101.objects.find((x) => x.key === 'tone');
  const there = old.fromCommon(c, old.init()).data; assert.equal(there.length, 128); assert.deepEqual(there, T.plainTone(d));
  for (const i of T.CZ1_BYTES) assert.ok(there[i] < 16, 'no CZ-1 setting in a CZ-101 tone');
  const back = tone.fromCommon(old.toCommon(there), tone.init()).data; assert.deepEqual(T.plainTone(back), there);
  const other = tone.fromCommon({ model: 1, kind: 'patch', name: 'Pad é', osc: [{ wave: 'saw', level: 1 }], filter: { type: 'lpf', cutoff: 0.3, resonance: 0.2, envDepth: 0.5, env: { attack: 0.1, decay: 0.5, sustain: 0.4, release: 0.3 } }, amp: { level: 1, env: { attack: 0, decay: 0.4, sustain: 0.7, release: 0.2 } }, velocity: { on: true, depths: { 'amp.level': 0.6 } } }, tone.init());
  assert.equal(other.data.length, 144); assert.equal(readParam(other.data, by(tone, 'velAmp1')), 9); assert.equal(tone.name(other.data), 'Pad');
  const o = CZ.initOp(2); writeParam(o, by(op, 'solo'), 1); assert.deepEqual(op.fromCommon(op.toCommon(o), op.init()).data, o); assert.equal(op.toCommon(o).voice.mode, 'mono');
  const p = play.init(); p[0] = 1; assert.deepEqual(play.fromCommon(play.toCommon(p), play.init()).data, p);
  const from = play.fromCommon({ model: 1, kind: 'performance', parts: [{ on: true, channel: 3 }, { on: true, channel: 3 }] }, play.init()).data; assert.equal(from[partAt(3, 1)], 4); assert.equal(from[partAt(0, 1)], 4);
});

test('CZ-1 simulator and following the panel', () => {
  const s = def.simulate();
  const send = (x) => { let r = null; for (const b of Array.isArray(x[0]) ? x : [x]) r = s.handle(u8(b)) || r; return r; };
  const ask = (pp) => CZ.decode(send(CZ.requestTone(0, pp))[0]).data;
  const d = tone.init(); by(tone, 'detFine').set(d, 33);
  assert.deepEqual(send(tone.sendParam(null, 0, d, ctx)), [[...head(0x30), 0xf7]]); assert.deepEqual(ask(0x60), d);
  s.state.multi = true; send(tone.slots.store(0, 7, ctx, d)); assert.deepEqual(ask(7), d);
  send(tone.slots.recall(0, 3, ctx)); assert.notDeepEqual(ask(0x60), d); send(tone.slots.recall(0, 7, ctx)); assert.deepEqual(ask(0x60), d);
  s.state.protect = true; assert.equal(send(CZ.storeTone(0, 3, d)), null); s.state.data = false; assert.equal(send(CZ.requestTone(0, 3)), null);
  const got = {}; let hear; CZ._test.follow({ g: { setObjectData: (k, x) => { got[k] = x; }, client: { on: (e, f) => { assert.equal(e, 'unsolicited'); hear = f; } } } });
  hear(null, u8(CZ.storeTone(0, 0x60, d))); hear(null, u8(CZ.storeOp(0, 4, CZ.initOp(1)))); assert.deepEqual(got.tone, d); assert.deepEqual(got.op, CZ.initOp(1));
  assert.equal(def.unitSetup.filter((x) => x.required).length, 5);
});
