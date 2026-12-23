// Nord Electro 2: controls, messages, the reads that wait for the unit's Dump menu (through the simulator), files,
// translators. The unit's own OS is run in tests/clavia-nordelectro2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordelectro2.js';
import * as D from '../js/devices/defs/clavia-nordelectro2-data.js';
import { UNUSED, clavinet, describeProgram } from '../js/devices/defs/clavia-nordelectro2-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const O = def.objects[0], ctx = { channel: 2, data: {} };
const P = (k) => O.params.find((p) => p.key === k);
function open() {
  const sim = def.simulate(), subs = new Set(), sent = []; sim.state.channel = 2;
  const transport = { sim, on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, _reply: (m) => setTimeout(() => subs.forEach((f) => f(m)), 0) };
  const api = { ctx, g: { transport }, toast: (t) => sent.push(t) };
  return { api, sim, subs, sent, play: (msgs) => msgs.forEach((m) => sim.handle(Array.from(m))) };
}

test('every value has a control but the ones the OS never reads', () => {
  const seen = new Set(O.params.map((p) => p.at));
  for (let i = 0; i < D.SIZE; i++) assert.equal(seen.has(i), !UNUSED.includes(i), `value ${i}`);
  assert.equal(new Set(O.params.map((p) => p.key)).size, O.params.length);
  for (const p of O.params) for (const v of [paramRange(p).min, paramRange(p).max]) { const d = O.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); }
  const d = O.init(); assert.equal(P('modOnOrgan').dynamic(d).hidden, undefined); assert.equal(P('modOnPiano').dynamic(d).hidden, true);
});

test('shown values: presence, tone, split, Clavinet', () => {
  const d = O.init(), show = (k, v) => formatParam(P(k), v);
  assert.equal(show('presenceFreq', 0), '200 Hz'); assert.equal(show('presenceFreq', 127), '4.00 kHz'); assert.equal(show('presenceAmount', 0), '-18.0 dB'); assert.equal(show('treble', 64), '0.0 dB');
  const split = P('splitPoint').options; assert.equal(split.length, 73); assert.deepEqual(split[1], [1, 'G1 up']); assert.deepEqual(split[30], [30, 'C4 up']); assert.deepEqual(split[72], [72, 'F#7 up']);
  d[0] = 0; d[D.PIANO] = 4; d[D.SUBTYPE] = 0; assert.ok(clavinet(d));
  const f = P('presenceFreq').dynamic(d).options; assert.equal(f.length, 16); assert.equal(f[2][1], '3: Soft + Medium'); assert.equal(f[15][1], 'by: Bypass'); d[D.PRES_FREQ] = 127; assert.equal(readParam(d, P('presenceFreq')), 120);
});

test('messages: controllers on the unit\'s channel, both piano controllers together, program dumps', () => {
  const d = O.init(), set = (k, v) => { writeParam(d, P(k), v); return O.sendParam(P(k), v, d, ctx); };
  assert.deepEqual(set('up1', 8), [[0xb2, 16, 127]]); assert.deepEqual(set('fxType', 3), [[0xb2, 107, 77]]); assert.deepEqual(set('pianoSub', 5), [[0xb2, 12, 2], [0xb2, 44, 5]]);
  const m = O.sendAll.build(d); assert.equal(m.length, 46); assert.deepEqual(m.slice(0, 5), [0xf0, 0x33, 0x7f, 8, 0x20]); assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.deepEqual(O.fromSyx([m]), d);
  assert.equal(O.receive([0xb2, 13, 0], d, ctx)[0], 0); assert.equal(O.receive([0xb0, 13, 0], d, ctx), null); assert.equal(O.receive([0xb2, 11, 5], d, ctx), null); assert.deepEqual(O.receive(m, O.init(), ctx), d);
  assert.ok(def.gapAfter(m) >= 200 && def.gapAfter(D.encodeProgram(D.STORE, 0, d)) >= 50 && def.gapAfter([0xc0, 1]) >= 210);
});

test('reads wait for the unit\'s Dump menu; stores and Play reach the memory', async () => {
  const u = open(), d = O.init(); d[D.LEVEL] = 9;
  u.play([O.slots.store(0, 11, ctx, d)]); u.play(O.slots.recall(0, 11, ctx)); assert.equal(u.sim.state.program, 11);
  assert.deepEqual(await O.fetch(u.api), d); assert.match(u.sent[0], /SHIFT.*DUMP.*Pr.*STORE/); assert.deepEqual(await O.slots.fetch(u.api, 0, 11), d);
  u.play([[0xb2, 7, 100]]); u.play(O.slots.recall(0, 11, ctx)); assert.equal(u.sim.state.edit[D.LEVEL], 9);
  await new Promise((r) => setTimeout(r, 20)); // the rest of that dump
  const names = []; await O.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 48); assert.equal(names[11], 'Organ 888000000'); assert.match(names[2], /E\.Piano/); assert.equal(u.subs.size, 0, 'nothing left listening');
  delete u.sim.panel; await O.slots.scanBank(u.api, 0, () => {}, () => true); assert.equal(u.subs.size, 0, 'Stop');
  assert.equal(O.slots.slotLabel(0, 0), 'A1'); assert.equal(O.slots.slotLabel(0, 47), 'F8');
});

test('files: a dump of everything, what it replaces', () => {
  const all = def.simulate().panel(); assert.equal(all.length, def.panelDump.expect); assert.match(def.sendQuestion(all).text, /all 48/); assert.equal(def.sendQuestion([O.sendAll.build(O.init())]), null);
  const items = def.libraryItems(all); assert.equal(items.length, 48); assert.equal(items[47].label, 'Program F8'); assert.match(def.describe(all[8]), /B1/);
  const bad = all[0].slice(); bad[20] ^= 1; assert.deepEqual(def.libraryItems([bad]), []); assert.equal(def.recognise(bad), false);
  assert.equal(def.describe(def.requests[0].bytes()), 'Nord Electro 2 version request'); assert.match(def.describe(def.simulate().handle(D.askVersion())[0]), /3\.04/);
});

test('translators: exact for its own programs, close through the shared model', () => {
  const d = O.init(); [8, 0, 8, 6, 0, 0, 0, 0, 4].forEach((v, n) => { d[D.drawbar(n)] = v; }); d[D.LEVEL] = 90; d[D.OCT_UP] = 3; d[D.ON.fx[0]] = 1; d[D.FX] = 2; d[D.ON.eq[0]] = 1; d[D.BASS] = 80; d[D.ON.rotary[0]] = 1; d[D.ON.drive[0]] = 1; d[D.DRIVE] = 30;
  const c = O.toCommon(d); assert.deepEqual(O.fromCommon(c, O.init()).data, d); assert.equal(O.category(d), 'organ'); delete c.extra;
  const t = O.fromCommon(c, O.init()); for (const i of [0, ...D.range(9).map((n) => D.drawbar(n)), D.LEVEL, D.OCT_UP, D.FX, D.BASS, D.DRIVE, ...Object.values(D.ON).map((x) => x[0])]) assert.equal(t.data[i], d[i], `value ${i}`);
  const p = O.init(); p[0] = 0; p[D.PIANO] = 3; const q = O.toCommon(p); assert.equal(O.category(p), 'el-piano'); assert.equal(q.osc[0].wave, 'rom:Wurlitzer (Wur)'); delete q.extra; assert.equal(O.fromCommon(q, O.init()).data[D.PIANO], 3);
  const s = O.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'saw', coarse: 5 }], filter: { cutoff: 0.5 }, effects: { delay: { level: 0.5 } } }, O.init());
  assert.match(s.report.dropped.join(), /Filter.*|delay/); assert.match(s.report.approximated.join(), /drawbars/); assert.equal(describeProgram(s.data), 'Organ 080000000');
});
