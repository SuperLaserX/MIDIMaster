// Yamaha reface CS, DX, CP and YC: messages, simulator, libraries, translators.
import test from 'node:test';
import assert from 'node:assert/strict';
import cs from '../js/devices/defs/yamaha-reface-cs.js';
import dx from '../js/devices/defs/yamaha-reface-dx.js';
import cp from '../js/devices/defs/yamaha-reface-cp.js';
import yc from '../js/devices/defs/yamaha-reface-yc.js';
import { TONE as CP } from '../js/devices/defs/yamaha-reface-cp-tone.js';
import { TONE as YC } from '../js/devices/defs/yamaha-reface-yc-tone.js';
import * as K from '../js/devices/defs/yamaha-reface-keys-translate.js';
import * as R from '../js/devices/defs/yamaha-reface-common.js';
import * as C from '../js/devices/defs/yamaha-reface-cs-tone.js';
import * as V from '../js/devices/defs/yamaha-reface-dx-voice.js';
import * as TR from '../js/devices/defs/yamaha-reface-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { ALGORITHMS } from '../js/devices/defs/yamaha-dx-voice.js';

const ctx = { deviceId: 0, channel: 0, data: {} };
const obj = (def, key) => def.objects.find((o) => o.key === key);
const sendAll = (sim, msgs) => msgs.flatMap((m) => sim.handle(m));

test('blocks carry a count and a sum, and are read back', () => {
  const m = R.bulk(5, [0x30, 0, 0], new Array(200).fill(3), ctx);
  assert.deepEqual([m[5], m[6]], [204 >> 7, 204 & 127]);
  assert.equal(R.parse(m).ok, true);
  m[20] ^= 1;
  assert.equal(R.parse(m).ok, false);
});

test('service messages never go out', () => {
  for (const at of [[0x11, 0, 0], [0x10, 0, 0], [0x70, 0, 0], [0x7f, 1, 2]]) for (const def of [cs, dx, cp, yc]) {
    const raw = R.bulk(def.sysex.model[2], at, []);
    assert.ok(def.neverSend(raw)); assert.ok(def.skipOnSend(raw)); assert.equal(def.recognise(raw), false);
  }
  assert.ok(cs.neverSend([0xf0, 0x43, 0x73, 1, 0x52, 0x18, 0, 0xf7]));
  for (const [def, d] of [[cs, C.toneMessages(C.toneInit(), ctx)], [dx, V.voiceMessages(V.init(), ctx, 31)]]) for (const m of d) assert.equal(def.neverSend(m), null);
});

test('every control of each page changes the simulated unit as the page shows', () => {
  for (const [def, key, at] of [[cs, 'tone', (s) => s.tone], [dx, 'voice', (s) => s.edit], [cs, 'system', (s) => s.system], [dx, 'system', (s) => s.system], ...[cp, yc].flatMap((def) => [[def, 'tone', (s) => s.tone], [def, 'system', (s) => s.system]])]) {
    const o = obj(def, key), sim = def.simulate(), d = Uint8Array.from(at(sim));
    for (const p of o.params) {
      if (p.readOnly) continue;
      const values = p.options ? p.options.map(([v]) => v) : [p.min, p.max, Math.floor((p.min + p.max) / 2)];
      for (const v of values) {
        writeParam(d, p, v);
        const c = { ...ctx, data: { [key]: d } }, m = p.send ? p.send(v, c, d) : o.sendParam(p, v, d, c);
        sim.handle(m);
        assert.equal(readParam(at(sim), p), v, `${def.sysex.model[2]} ${key} ${p.key} = ${v}`);
      }
    }
    assert.deepEqual(Array.from(at(sim)), Array.from(d));
  }
});

test('a whole sound goes to the unit and comes back', () => {
  const s = cs.simulate(), t = C.toneInit(); t.set([1, 64, 4, 5, 6, 7, 2]);
  sendAll(s, C.toneMessages(t, ctx));
  assert.deepEqual(C.toneOf(s.handle(R.soundRequest(3, R.EDIT, ctx))), t);
  assert.notDeepEqual(C.toneOf(s.handle(R.soundRequest(3, [0x0f, 1], ctx))), t); // the sliders stand elsewhere
  const x = dx.simulate(), v = V.init('Mine'); v[V.ALG] = 5;
  sendAll(x, V.voiceMessages(v, ctx, 17));
  assert.deepEqual(x.voices[17], v);
  assert.notDeepEqual(x.edit, v);
  assert.deepEqual(V.voiceOf(x.handle(R.soundRequest(5, [0, 17], ctx))), v);
  x.handle([0xc0, 17]);
  assert.deepEqual(x.edit, v);
});

test('the panel moves the page: control changes as the unit reads them', () => {
  const t = C.toneInit();
  for (const [v, want] of [[0, 0], [25, 0], [26, 1], [51, 1], [52, 2], [76, 2], [77, 3], [102, 3], [103, 4], [127, 4]]) { C.takeController([0xb0, 80, v], t); assert.equal(t[6], want); }
  assert.equal(C.takeController([0xb0, 74, 33], t), true); assert.equal(t[9], 33);
  const d = V.init();
  for (const [v, want] of [[11, 0], [12, 1], [21, 1], [22, 2], [116, 10], [117, 11]]) { V.takeController([0xb0, 80, v], d); assert.equal(d[V.ALG], want); }
  V.takeController([0xb0, 119, 40], d); assert.equal(d[V.opBase(4) + 23], 40);
  V.takeController([0xb0, 89, 50], d); assert.equal(d[V.opBase(1) + 22], 31);
});

test('libraries: a complete dump gives the 32 voices by memory, and the CS sound', () => {
  const x = dx.simulate(), msgs = dx.fullDump.flatMap((s) => { const got = x.handle(s.bytes(ctx)); assert.equal(got.length, s.expect); assert.ok(got.every(s.accept)); return got; });
  const items = dx.libraryItems(msgs);
  assert.equal(items.filter((i) => i.object === 'voice').length, 32);
  assert.deepEqual([items[9].bank, items[9].slot, items[9].name], [1, 1, V.nameOf(x.voices[9])]);
  assert.ok(items.some((i) => i.object === 'system'));
  assert.equal(new Set(dx.fullDump.map((s) => s.entry)).size, 5);
  const c = cs.simulate(), own = cs.fullDump.flatMap((s) => c.handle(s.bytes(ctx)));
  assert.deepEqual(cs.libraryItems(own).map((i) => i.object), ['tone', 'system']);
});

test('the frequencies as the display of the DX shows them', () => {
  assert.equal(V.freqText(0, 0, 0), '0.500'); assert.equal(V.freqText(0, 3, 33), '3.33');
  assert.equal(V.freqText(1, 16, 50), '316.2 Hz');
  assert.equal(R.tuneHz(1024), 440); assert.equal(R.tuneOf(414.8), 1024 - 1021);
});

test('sounds translate: exactly at home, as FM to and from the DX family, from other kinds', () => {
  const t = C.toneInit(); t.set([90, 64, 2, 44, 55, 30, 1, 60, 70, 80, 90, 20, 1, 2, 3, 4, 3, 50, 60]);
  assert.deepEqual(TR.csFromCommon(TR.csToCommon(t)).data, t);
  const plain = TR.csToCommon(t); delete plain.extra;
  const back = TR.csFromCommon(plain).data;
  for (const o of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]) assert.ok(Math.abs(back[o] - t[o]) <= (o === 7 ? 6 : 0), `CS byte ${o}: ${back[o]} for ${t[o]}`);
  for (let alg = 0; alg < 12; alg++) {
    const v = dx.simulate().voices[alg]; v[V.ALG] = alg;
    const c = TR.dxToCommon(v);
    assert.deepEqual(TR.dxFromCommon(c).data, v);
    delete c.extra.reface;
    const six = TR.dxFromCommon(c).data, a = V.ALGORITHMS[six[V.ALG]];
    // back from the DX7 voice: the same number of carriers, the same frequencies
    if (![3, 6].includes(alg)) assert.equal(a.carriers.length, V.ALGORITHMS[alg].carriers.length, `algorithm ${alg + 1}`);
    const ratios = (d) => [1, 2, 3, 4].map((n) => V.ratioOf(d[V.opBase(n) + 22], d[V.opBase(n) + 23]).toFixed(1)).sort();
    if (![3, 6].includes(alg)) assert.deepEqual(ratios(six), ratios(v));
  }
  assert.equal(ALGORITHMS.length, 32);
  for (const wave of ['saw', 'square', 'sine', 'rom:Piano']) for (const f of [TR.csFromCommon, TR.dxFromCommon]) {
    const r = f({ model: 1, kind: 'patch', osc: [{ wave, coarse: -12 }], filter: { cutoff: 0.5, resonance: 0.4 }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.6, release: 0.3 } }, effects: { reverb: { type: 'reverb', level: 0.4 } } });
    assert.ok(r.report.mapped.length && r.data.every((v) => v < 128));
  }
});

test('reface CP and YC: the sound goes both ways, and the panel moves the page as the tables of the unit say', () => {
  for (const [def, T] of [[cp, CP], [yc, YC]]) {
    const s = def.simulate(), t = T.init(); t[0] = 9; t[2] = 3; t[4] = 2;
    sendAll(s, T.messages(t, ctx));
    assert.deepEqual(T.of(s.handle(R.soundRequest(T.model, R.EDIT, ctx))), t);
    assert.notDeepEqual(T.of(s.handle(R.soundRequest(T.model, [0x0f, 1], ctx))), t);
    const msgs = def.fullDump.flatMap((x) => { const got = s.handle(x.bytes(ctx)); assert.equal(got.length, x.expect); assert.ok(got.every(x.accept)); return got; });
    assert.deepEqual(def.libraryItems(msgs).map((i) => i.object), ['tone', 'system']);
    assert.deepEqual(s.handle([0xf0, 0x43, 0x21, 0x7f, 0x1c, T.model, 0, 0, 0, 0xf7]), []); // device number 0 only
  }
  const c = CP.init(), y = YC.init(), turn = (T, d, cc, v) => { T.take([0xb0, cc, v], d); return d; };
  for (const [v, want] of [[0, 0], [21, 0], [22, 1], [43, 2], [64, 2], [65, 3], [85, 3], [86, 4], [107, 5], [127, 5]]) assert.equal(turn(CP, c, 80, v)[2], want, `type ${v}`);
  for (const [v, want] of [[42, 0], [43, 1], [85, 1], [86, 2]]) assert.deepEqual([turn(CP, c, 17, v)[4], turn(CP, c, 85, v)[7], turn(CP, c, 88, v)[10]], [want, want, want]);
  for (const [v, want] of [[18, 0], [19, 1], [36, 1], [37, 2], [55, 3], [74, 4], [92, 5], [109, 5], [110, 6]]) assert.equal(turn(YC, y, 110, v)[11], want, `1' ${v}`);
  for (const [v, want] of [[32, 0], [33, 1], [64, 1], [65, 2], [95, 2], [96, 3]]) assert.equal(turn(YC, y, 19, v)[17], want, `rotary ${v}`);
  assert.equal(turn(YC, y, 1, 63)[17], 2); assert.equal(turn(YC, y, 1, 64)[17], 3); assert.equal(turn(YC, y, 121, 0)[17], 2);
  assert.equal(turn(YC, y, 79, 64)[12], 1); assert.equal(turn(YC, y, 77, 103)[13], 4);
});

test('reface CP and YC translate: exactly at home, and by name or by drawbars without it', () => {
  const t = CP.init(); t.set([90, 65, 3, 20, 2, 40, 50, 1, 60, 70, 2, 30, 80, 10]);
  assert.deepEqual(K.cpFromCommon(K.cpToCommon(t)).data, t);
  for (let type = 0; type < 6; type++) { t[2] = type; t[4] = 1 + (type & 1); const c = K.cpToCommon(t); delete c.extra; assert.deepEqual(K.cpFromCommon(c).data, t, `type ${type}`); }
  const y = YC.init(); y.set([90, 63, 0, 6, 1, 5, 0, 2, 3, 0, 4, 6, 1, 3, 0, 0, 2, 3, 40, 50]);
  assert.deepEqual(K.ycFromCommon(K.ycToCommon(y)).data, y);
  for (const wave of [0, 1, 2]) { y[2] = wave; const c = K.ycToCommon(y); delete c.extra; assert.deepEqual(K.ycFromCommon(c).data, y); }
  for (const wave of ['saw', 'noise', 'rom:Grand Piano', 'rom:Jazz Organ', 'rom:Strings']) for (const [f, T] of [[K.cpFromCommon, CP], [K.ycFromCommon, YC]]) {
    const r = f({ model: 1, kind: 'patch', osc: [{ wave, coarse: -12 }, { wave: 'square', coarse: 5 }], filter: { cutoff: 0.5 }, amp: { env: { attack: 0.4, sustain: 0.6, release: 0.3 } }, effects: { reverb: { type: 'hall', level: 0.4 }, delay: { type: 'delay', level: 0.2 }, modulation: { type: 'flanger', level: 0.5 } } });
    assert.deepEqual(T.of(T.messages(r.data, ctx)), r.data);
    assert.ok(r.report.approximated.length + r.report.mapped.length && r.report.dropped.length);
  }
});
