// Casio CZ-101 / CZ-1000 (js/devices/defs/casio-cz101.js, casio-cz-tone.js): the tone bytes, the messages, the settings,
// the simulator, the dump and the translator. tests/casio-cz101-emu.test.js checks the same against the OS itself.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as CZ from '../js/devices/defs/casio-cz101.js';
import def1000 from '../js/devices/defs/casio-cz1000.js';
import * as T from '../js/devices/defs/casio-cz-tone.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { speedPlan } from '../js/devices/generic/speedtest.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const tone = def.objects.find((o) => o.key === 'tone');
const play = def.objects.find((o) => o.key === 'play');
const { B, initPlay, allSettings } = CZ._test;
const valuesOf = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: paramRange(p).max - paramRange(p).min + 1 }, (_, i) => paramRange(p).min + i));

test('CZ tone: every parameter keeps every value, and touches only its own bytes', () => {
  assert.equal(new Set(tone.params.map((p) => p.key)).size, tone.params.length);
  const touched = new Set();
  for (const p of tone.params) {
    for (const v of valuesOf(p)) {
      const d = tone.init();
      for (const k of ['dca1', 'dcw1', 'dco1', 'dca2', 'dcw2', 'dco2']) if (p.key.startsWith(k) && !p.key.endsWith('End')) T.BY_KEY.get(`${k}End`).set(d, 7);
      if (/^wave\d/.test(p.key)) { T.BY_KEY.get(`wave${p.key[4]}a`).set(d, 1); T.BY_KEY.get(`wave${p.key[4]}b`).set(d, 0); }
      const before = d.slice();
      writeParam(d, p, v);
      assert.equal(readParam(d, p), v, `${p.key} = ${v}`);
      d.forEach((x, i) => { if (x !== before[i]) touched.add(i); });
      for (const q of tone.params) if (q !== p && !/^(dc[aow]\d)(End|Sus)$/.test(p.key + '')) assert.equal(readParam(d, q), readParam(before, q), `${p.key} = ${v} moves ${q.key}`);
    }
  }
  // the whole tone is reached: all 128 bytes
  const missing = Array.from({ length: 128 }, (_, i) => i).filter((i) => !touched.has(i));
  assert.deepEqual(missing, [], 'bytes no parameter writes');
});

test('CZ tone: the envelope flags (direction, sustain, end) and the wave windows', () => {
  const d = tone.init();
  T.setEnvelope(d, 'dca1', [[99, 90], [50, 40], [50, 60], [30, 0]], 3);
  assert.deepEqual(Array.from(d.slice(20, 29)), [3, 119, 118, 60 | 0x80, 68, 60, 88 | 0x80, 36 | 0x80, 0]);
  T.BY_KEY.get('dca1End').set(d, 1); // the second step is the end now, going down
  assert.equal(d[23] & 0x80, 0x80);
  assert.equal(T.sustainOf(d, 20), 0, 'the sustain step lies past the end');
  const w = (a, b) => { const x = tone.init(); T.BY_KEY.get('wave1b').set(x, 0); T.BY_KEY.get('wave1a').set(x, a); T.BY_KEY.get('wave1b').set(x, b); return [x[14], x[15]]; };
  assert.deepEqual(w(1, 0), [0, 0]); assert.deepEqual(w(5, 8), [0xba, 0xc0]); assert.deepEqual(w(8, 5), [0xd6, 0xc0]); assert.deepEqual(w(4, 1), [0x82, 0]);
  const x = tone.init(); T.BY_KEY.get('wave1a').set(x, 7);
  assert.ok(!T.BY_KEY.get('wave1b').dynamic(x).options.some(([v]) => v > 5), 'one resonance wave only, as on the panel');
  const spec = tone.groupInfo['DCA 1 envelope'].envelope([], d);
  assert.deepEqual(spec.rates, ['dca1R1', 'dca1R2']); assert.deepEqual(spec.levels, ['dca1L1', 0]);
});

test('CZ messages: request, store, reply, status; the dump keeps each tone with its place', async () => {
  assert.deepEqual(CZ.requestTone(2, 0x60), [0xf0, 0x44, 0, 0, 0x72, 0x10, 0x60, 0x72, 0x31, 0xf7]);
  const d = tone.init();
  const m = Uint8Array.from(CZ.storeTone(0, 0x25, d));
  assert.equal(m.length, 264);
  assert.deepEqual(CZ.decodeTone(m), { pp: 0x25, data: d });
  const reply = Uint8Array.from([0xf0, 0x44, 0, 0, 0x70, 0x30, ...m.slice(7)]);
  assert.ok(def.recognise(reply) && def.recognise(m) && !def.recognise(m.slice(0, 100)));
  assert.deepEqual(CZ.decodeTone(reply).data, d);
  assert.match(def.describe(m), /Internal 06/);
  assert.match(def.describe(Uint8Array.from([0xf0, 0x44, 0, 0, 0x70, 0x30, 0x02, 0x30, 0xf7])), /Preset 03 VIOLIN, portamento on, vibrato on/);
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 48);
  assert.deepEqual(steps.map((s) => s.entry), ['Internal tones', 'Preset tones', 'Cartridge tones'].flatMap((e) => Array(16).fill(e)), 'one entry a bank');
  const results = [{ step: steps[5], messages: [reply], count: 1 }, { step: steps[40], messages: [Uint8Array.from([0xf0, 0x44, 0, 0, 0x70, 0x30, ...Array(256).fill(15), 0xf7])], count: 1 }];
  await def.afterFullDump({ g: { ctx: { channel: 0 } }, results });
  assert.deepEqual(results[0].messages[0], m);
  assert.equal(results[1].count, 0, 'an empty cartridge socket is not kept');
  assert.equal(def.libraryItems([m])[0].label, 'Internal 06');
  // sent back on another channel; presets are left out
  assert.equal(def.rewriteOnSend(m, { channel: 4 })[0][4], 0x74);
  assert.ok(def.skipOnSend(Uint8Array.from(CZ.storeTone(0, 3, d))));
  assert.equal(def.skipOnSend(m), null);
  const wait = def.awaitOnSend(m);
  assert.ok(wait.ok(Uint8Array.from([0xf0, 0x44, 0, 0, 0x70, 0x30, 0xf7])));
  assert.ok(def.gapAfter(m) >= 100);
  assert.equal(speedPlan(def).method, 'whole');
  assert.equal(speedPlan(def).obj.key, 'tone');
});

test('CZ simulator: slots, edit buffer, protect, programs, status, settings', () => {
  const s = def.simulate();
  const ask = (pp) => CZ.decodeTone(s.handle(Uint8Array.from(CZ.requestTone(0, pp)))[0]).data;
  const d = tone.init();
  T.BY_KEY.get('detFine').set(d, 33);
  assert.deepEqual(s.handle(Uint8Array.from(tone.sendParam(null, 0, d, { channel: 0 }))), [[0xf0, 0x44, 0, 0, 0x70, 0x30, 0xf7]]);
  assert.deepEqual(ask(0x60), d);
  s.handle(Uint8Array.from(tone.slots.store(0x20, 7, { channel: 0 }, d)));
  assert.deepEqual(ask(0x27), d);
  assert.equal(s.handle(Uint8Array.from(CZ.storeTone(0, 3, d))), null, 'presets');
  s.state.protect = true;
  assert.equal(s.handle(Uint8Array.from(CZ.storeTone(0, 0x60, d))), null, 'protected');
  assert.equal(s.handle(Uint8Array.from(CZ.requestTone(1, 0x60))), null, 'another channel');
  s.handle(Uint8Array.from(tone.slots.recall(0x20, 7, { channel: 0 })));
  assert.deepEqual(ask(0x60), d);
});

test('CZ play settings: messages per value, the parts on the MIDI channels page', () => {
  const p = initPlay();
  const ctx = { channel: 2 };
  assert.deepEqual(play.sendParam({ key: 'bend' }, 3, p, ctx), [0xf0, 0x44, 0, 0, 0x72, 0x40, 3, 0xf7]);
  p[B.key] = 8; assert.deepEqual(play.sendParam({ key: 'key' }, 8, p, ctx).slice(5, 7), [0x41, 3]);
  p[B.key] = 0; assert.deepEqual(play.sendParam({ key: 'key' }, 0, p, ctx).slice(5, 7), [0x41, 0x45]);
  assert.equal(play.sendParam({ key: 'prog2' }, 0x21, p, ctx), null, 'parts 2-4 sound in Solo only');
  p[B.mode] = 2;
  assert.deepEqual(play.sendParam({ key: 'prog2' }, 0x22, p, ctx), [0xc4, 0x22]);
  assert.equal(CZ.modeMessages(p, 14).filter((m) => (m[0] & 0xf0) === 0xc0).length, 2, 'no part past channel 16');
  const ch = play.params.find((x) => x.key === 'ch3');
  assert.equal(ch.dynamic(p, ctx).options[0][1], '6');
  assert.equal(allSettings(p, ctx).every((m) => m), true);
  for (const x of play.params) if (/^(prog\d|mixTone)$/.test(x.key)) { assert.equal(x.options.length, 48); assert.ok(x.options.some((o) => o[1] === 'Preset 02 TRUMPET')); }
  for (const x of play.params.filter((q) => !q.readOnly)) for (const v of valuesOf(x)) { const d = initPlay(); writeParam(d, x, v); assert.equal(readParam(d, x), v); }
});

test('CZ translator: same family whole; a plain subtractive sound and back', () => {
  const d = tone.init();
  T.BY_KEY.get('line').set(d, 3); T.BY_KEY.get('wave2a').set(d, 2); T.BY_KEY.get('detNote').set(d, 7);
  const c = tone.toCommon(d);
  assert.equal(c.osc.length, 2); assert.equal(c.osc[1].coarse, 7);
  assert.deepEqual(tone.fromCommon(c, tone.init()).data, d);
  const other = { model: 1, kind: 'patch', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', coarse: -12, fine: 0, level: 1 }], filter: { type: 'lpf', cutoff: 0.3, resonance: 0.8, envDepth: 0.5, env: { attack: 0.1, decay: 0.5, sustain: 0.4, release: 0.3 } }, amp: { level: 1, env: { attack: 0, decay: 0.4, sustain: 0.7, release: 0.2 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] };
  const { data, report } = tone.fromCommon(other, tone.init());
  assert.equal(data.length, 128);
  assert.ok(report.approximated.length && report.mapped.length);
  const back = tone.toCommon(data);
  assert.equal(back.osc[1].coarse, -12);
  for (const [k, v] of Object.entries(other.amp.env)) assert.ok(Math.abs(back.amp.env[k] - v) < 0.02, `amp ${k}`);
  assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.02, 'cutoff + depth x sustain');
  const pl = initPlay(); pl[B.mode] = 1; pl[B.mixTone] = 3;
  assert.deepEqual(play.fromCommon(play.toCommon(pl), initPlay()).data, pl);
});

test('CZ definitions: the CZ-1000 is the same editor; the generator has its genes', () => {
  assert.deepEqual(def1000.objects.map((o) => o.key), def.objects.map((o) => o.key));
  assert.ok(generatorOf(tone));
  assert.equal(def.unitSetup.filter((x) => x.required).length, 2);
});
