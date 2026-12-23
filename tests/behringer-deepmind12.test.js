// Behringer DeepMind 12 / 6 / 12D (js/devices/defs/behringer-deepmind.js, built from the maker's manual and application):
// a place for every program byte, the messages, live changes, effects, patterns, globals, simulator and translator.
// tests/behringer-deepmind12-app.test.js holds the tables to the maker's application.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, * as D from '../js/devices/defs/behringer-deepmind.js';
import { FX, L, fxText } from '../js/devices/defs/behringer-deepmind-data.js';

const [prog, pat, glob] = def.objects;
const k = (key) => prog.params.find((p) => p.key === key);
const flat = (m) => m.map((x) => Array.from(x));

test('DeepMind program: every byte 0-241 has one parameter or belongs to the name', () => {
  const owned = prog.params.map((p) => p.offset);
  assert.equal(new Set(owned).size, owned.length);
  const all = new Set(owned);
  for (let i = 223; i < 240; i++) { assert.ok(!all.has(i)); all.add(i); }
  assert.deepEqual([...all].sort((a, b) => a - b), Array.from({ length: 242 }, (_, i) => i));
  assert.equal(prog.params.every((p) => prog.layout.some((g) => g.group === p.group)), true);
});

test('DeepMind messages: the lengths units and the application use, any device ID and version', () => {
  const d = D.setName(D.initProgram(), 'Test Pad');
  d[25] = 200;
  const f = D.programFrame(d, 3, 2, 77);
  assert.equal(f.length, 291);
  assert.deepEqual(f.slice(0, 10), [0xf0, 0, 0x20, 0x32, 0x20, 3, 2, 7, 2, 77]);
  assert.ok(f.slice(1, -1).every((x) => x < 128));
  const r = D.decodeProgram(f);
  assert.deepEqual([r.bank, r.prog], [2, 77]);
  assert.deepEqual(r.data, d);
  const e = D.editFrame(d, 0);
  assert.equal(e.length, 289);
  assert.deepEqual(D.decodeProgram(e).data, d);
  assert.deepEqual(D.decodeProgram([...e.slice(0, 7), 6, ...e.slice(8, -3), 0xf7]).data, d, 'the 278 bytes of the manual');
  assert.equal(D.nameOf(d), 'Test Pad');
  assert.ok(def.recognise(f) && def.recognise(e) && !def.recognise(D.requestEdit(0)));
  assert.ok(def.isRequest(D.requestProgram(0, 1, 2)) && !def.isRequest(f));
  assert.equal(D.patternFrame(new Uint8Array(65), 0, 31).length, 90);
  assert.equal(D.globalsFrame(new Uint8Array(55), 0).length, 73);
  assert.deepEqual(flat(def.rewriteOnSend(f, { deviceId: 9 }))[0][5], 9, 'a stored dump goes to the ID set now');
  assert.match(def.skipOnSend(D.globalsFrame(new Uint8Array(55), 0)), /global/);
});

test('DeepMind live changes: NRPN = the program byte; bend ranges go 24 higher', () => {
  const ctx = { channel: 4 };
  const d = D.initProgram();
  k('p39').set(d, 200);
  assert.deepEqual(prog.sendParam(k('p39'), 200, d, ctx), [[0xb4, 0x63, 0], [0xb4, 0x62, 39], [0xb4, 0x06, 1], [0xb4, 0x26, 72]]);
  k('p36').set(d, -3);
  assert.equal(d[36], 0xfd); assert.equal(k('p36').get(d), -3);
  assert.deepEqual(k('p36').send(-3, ctx, d).map((m) => m[2]), [0, 36, 0, 21]);
  assert.equal(k('p119').format(14), '16 steps');
  assert.equal(k('p157').format(100), '120 BPM');
  assert.equal(k('p241').format(128), '0');
  assert.equal(prog.nameField.send(d, ctx).length, 17 * 4);
});

test('DeepMind effects: 35 types, each with its own parameters, values and start values', () => {
  assert.equal(FX.length, 36);
  const d = D.initProgram();
  assert.equal(k('p167').dynamic(d).hidden, true);
  k('p166').set(d, 13);
  assert.deepEqual([...d.slice(166, 171)], [13, 50, 80, 1, 4]);
  assert.equal(k('p169').dynamic(d).label, 'Mode');
  assert.equal(k('p169').dynamic(d).options[3][1], 'Ping-pong (PP)');
  assert.equal(k('p166').send(13, { channel: 0 }, d).length, 13 * 4);
  const hall = FX[1].params;
  assert.equal(fxText(hall[0], 100), '200 ms');
  assert.equal(fxText(hall[7], 50), '20.00 kHz');
  assert.equal(fxText(hall[1], 0), '0.20 s');
  assert.equal(L.modDest.length, 133); assert.equal(L.modSource.length, 25);
  const dest = D.modDestinations(d);
  assert.equal(dest[78][1], 'Effect 1 parameter 1 (Mix)');
  assert.equal(dest[89][1], 'Effect 1 parameter 12 (FeedHC)');
  assert.equal(dest[90][1], 'Effect 2 parameter 1');
  assert.equal(dest[132][1], 'Osc 2 fine');
  for (let t = 0; t < FX.length; t++) {
    k('p179').set(d, t);
    FX[t].params.forEach((p, i) => assert.ok(d[180 + i] < Math.abs(p[3]), `${FX[t].name} ${p[0]}`));
  }
  for (const f of FX) for (const p of f.params) { if (p[8]) assert.equal(p[8].length, Math.abs(p[3]), `${f.name} ${p[0]}`); }
});

test('DeepMind simulator: identity, programs, edit buffer, patterns, globals and NRPN changes', () => {
  const s = def.simulate();
  const id = s.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0];
  assert.ok(def.identity(id)); assert.match(def.describeIdentity(id), /1\.1/);
  const d = D.setName(D.initProgram(), 'Stored');
  s.handle(D.programFrame(d, 0, 7, 127));
  assert.deepEqual(D.decodeProgram(s.handle(D.requestProgram(0, 7, 127))[0]).data, d);
  assert.equal(s.handle(D.requestProgram(5, 7, 127)), null, 'another device ID');
  for (const m of prog.sendParam(k('p41'), 180, Uint8Array.from(d, (x, i) => (i === 41 ? 180 : x)), {})) s.handle(m);
  for (const m of k('p37').send(12, {}, d)) s.handle(m);
  const e = D.decodeProgram(s.handle(D.requestEdit(0))[0]).data;
  assert.equal(e[41], 180); assert.equal(e[37], 12);
  const p = pat.init(); p[0] = 7; p[33] = 255;
  s.handle(D.patternFrame(p, 0, 5));
  const pr = s.handle(D.requestPattern(0, 5))[0];
  assert.ok(D.isPattern(pr) && !D.isEditPattern(pr)); assert.deepEqual(D.decodePattern(pr), p);
  const ep = s.handle(D.requestEditPattern(0))[0];
  assert.ok(D.isEditPattern(ep)); assert.deepEqual(D.decodePattern(ep), pat.init());
  const g = glob.params.find((x) => x.key === 'g7');
  for (const m of glob.sendParam(g, 2, null, {})) s.handle(m);
  assert.equal(D.decodeGlobals(s.handle(D.requestGlobals(0))[0])[7], 2);
  assert.throws(() => D.decodeGlobals([...D.globalsFrame(new Uint8Array(45), 0).slice(0, 64), 0xf7]), /older firmware/);
});

test('DeepMind translator: exact within the family, readable from elsewhere, values in range', () => {
  const d = D.setName(D.initProgram(), 'Warm Saw'); d[39] = 120; d[26] = 200; d[27] = 217; d[20] = 1;
  const c = prog.toCommon(d);
  assert.equal(c.osc[2].coarse, 8); assert.equal(c.osc[2].sync, true);
  assert.deepEqual(prog.fromCommon(c, D.initProgram()).data, d);
  const { extra, ...plain } = c;
  const { data, report } = prog.fromCommon({ ...plain, effects: { reverb: { type: 'hall' } }, lfo: [{ wave: 'random', rate: 0.5 }] }, D.initProgram());
  assert.equal(D.nameOf(data), 'Warm Saw'); assert.equal(data[39], 120); assert.equal(data[27], 217); assert.deepEqual([data[18], data[19]], [1, 1], 'saw and pulse of oscillator 1 stay together'); assert.equal(data[166], 1); assert.equal(data[2], 5);
  assert.ok(report.mapped.length > 5);
});

test('DeepMind complete dump: 1024 programs by bank, 32 patterns, the globals', () => {
  assert.equal(def.fullDump.length, 1024 + 32 + 1);
  assert.ok(def.fullDump.every((x) => x.entry));
  const s = def.simulate();
  for (const i of [0, 500, 1023, 1024, 1055, 1056]) { const x = def.fullDump[i]; assert.ok(x.accept(s.handle(x.bytes({}))[0]), x.label); }
});
