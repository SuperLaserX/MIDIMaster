// Yamaha DEQ7 (v1.6): the editor's messages, texts, memory format, translator and demo-mode model. The firmware run in
// an emulator checks the same against the unit itself: tests/yamaha-deq7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import deq7, * as S from '../js/devices/defs/yamaha-deq7.js';
import * as M from '../js/devices/defs/yamaha-deq7-common.js';

const effect = deq7.objects.find((o) => o.key === 'effect');
const system = deq7.objects.find((o) => o.key === 'system');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const P = (key) => effect.params.find((p) => p.key === key);
const label = (key, d) => { const p = view(P(key), d); return formatParam(p, readParam(d, p)); };
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join(' ');
const reset = () => { Object.assign(S._test.unit, { playing: null, bank: null, target: 31 }); };

test('DEQ7: the firmware\'s types, pages and texts', () => {
  assert.equal(S.FIRMWARE.banner, 'YAMAHA V1.6 DEQ7 8907');
  assert.equal(S.TYPES.length, 30, 'types 1-31 without the utility pages (11)');
  assert.deepEqual(S.TYPES.slice(0, 3).map((t) => [t.type, t.name, t.preset]), [[1, 'GEQ 1/1oct L=R', 1], [12, 'GEQ 1/1oct L/R', 2], [22, 'GEQ 1/1oct L/R N', 3]]);
  assert.deepEqual(S.PRESET_NAMES.slice(24), ['DYN.  PEQ   FC', 'DYN.  PEQ  LEVEL', 'DYN.  PEQ  LFO', 'DYN.FILTER  FC', 'DYN.FILTER LEVEL', 'DYN.FILTER LFO'], 'the titles as the display spaces them');
  const db = S.LISTS.db;
  assert.deepEqual([db.lo, db.texts[0], db.texts[48], db.texts[49], db.texts[96]], [-48, '-18.0', '0', '+0.2', '+18.0']);
  assert.deepEqual([S.LISTS.freq.texts[0], S.LISTS.freq.texts[1], S.LISTS.freq.texts[117], S.LISTS.freq.texts[118]], ['THRU', '20 Hz', '16.0KHz', 'THRU']);
  assert.deepEqual([S.LISTS.q.texts[0], S.LISTS.q.texts[40]], ['0.10', '10']);
  assert.deepEqual(S.LISTS.control.texts, ['Ft. CNT', 'MIDI Ft', 'NOTE #']);
  assert.deepEqual(S.LISTS.ftCtrl.texts, ['OFF', 'F DEPTH', 'LFO FRQ']);
  assert.deepEqual([S.valueText(3, 0), S.valueText(3, 255), S.valueText(5, -48), S.valueText(100, 40), S.valueText(146, 3), S.valueText(169, 100)], ['0 ms', '738 ms', '-18.0 dB', '10', '24 dB/oct', '10.0 Hz']);
  assert.equal(S.DELAY_UNITS.meter.length, 256);
  assert.equal(S.CHARS.length, 147, 'the TITLE EDIT characters (151 entries, the space five times)');
  assert.ok(S.TYPES.find((t) => t.type === 30).pedal, 'Ft.CTRL of the LFO types');
  assert.deepEqual(S.TYPES.filter((t) => t.convert).map((t) => t.type), [1, 2, 3, 4, 15, 25, 27, 5, 6, 7, 8]);
  for (const t of S.TYPES) assert.equal(S.TIMES.param[t.type].length, t.records.length, `times of type ${t.type}`);
});

test('DEQ7: messages and the memory dump', () => {
  assert.deepEqual(M.param(0, 1, 3, -48), [0xf0, 0x43, 0x10, 1, 3, 0x0d, 0x00, 0xf7]);
  assert.deepEqual(M.requestMemory(2, 45), [0xf0, 0x43, 0x22, 0x7e, 0x4c, 0x4d, 0x20, 0x20, 0x38, 0x33, 0x35, 0x36, 0x4d, 45, 0xf7]);
  // a flat memory of type 1, as the unit sends it
  const dump = M.memoryDump(0, 1, S.start(1));
  assert.equal(hex(dump.slice(0, 26)), 'f0 43 00 7e 01 08 4c 4d 20 20 38 33 35 36 4d 01 04 07 04 05 05 01 02 00 03 01');
  assert.equal(dump.length, 144);
  assert.deepEqual(dump.slice(140), [1, 0, 0x63, 0xf7]);
  const x = M.parse(Uint8Array.from(dump));
  assert.equal(x.kind, 'memory');
  assert.ok(x.ok);
  assert.equal(hex(x.data), hex(S.start(1)));
  const bad = Uint8Array.from(dump); bad[20] ^= 1;
  assert.equal(M.parse(bad).ok, false, 'checksum');
  const t = Array.from({ length: 128 }, (_, i) => (i % 90) + 1);
  const bk = M.parse(Uint8Array.from(M.bankDump(0, 3, t)));
  assert.deepEqual([bk.kind, bk.b, bk.ok, Array.from(bk.table)], ['bank', 3, true, t]);
  assert.equal(M.checkByte(S.start(1)), 0x36 + 0, 'the check byte');
  assert.match(deq7.describe(M.param(0, 0, 0, 7)), /L DELAY = 7/);
  assert.match(deq7.describe(dump), /memory 1: GEQ 1\/1oct L=R/);
});

test('DEQ7: the memory page: parameters by type, texts, title, type change', () => {
  reset();
  const d = S.start(1);
  const shown = (t) => effect.params.filter((p) => p.type !== undefined && !view(p, Uint8Array.from(d.map((v, i) => (i === 62 ? t : v)))).hidden).length;
  assert.equal(shown(1), 10);
  assert.equal(shown(14), 34);
  assert.equal(label('t1p0', d), '0 dB');
  writeParam(d, P('t1p0'), -48);
  assert.equal(label('t1p0', d), '-18.0 dB');
  assert.equal(d[20], 0xd0);
  assert.equal(label('lDelay', d), '0 ms');
  effect.nameField.set(d, 'Bässe ｱｲｳ →←#9!');
  assert.equal(effect.nameField.get(d), 'Bässe ｱｲｳ →←#9!');
  assert.deepEqual(Array.from(d.subarray(0, 16)), [0x42, 0xe1, 0x73, 0x73, 0x65, 0x20, 0xb1, 0xb2, 0xb3, 0x20, 0x7e, 0x7f, 0x23, 0x39, 0x21, 0x20]);
  assert.ok(!effect.nameField.chars.includes('ß') && effect.nameField.chars.includes('ü') && effect.nameField.chars.includes('('));
  const tp = P('type');
  writeParam(d, tp, 5);
  tp.after(d, 5);
  assert.equal(hex(d.subarray(20, 62)), hex(S.start(5).subarray(20, 62)), 'a new type: neutral values');
  assert.equal(label('t5p0', d), S.valueText(98, S.start(5)[20]));
  // the foot controller note on the parameter Ft.CTRL hands to it
  const lfo = S.demoPreset(26);
  lfo[20 + 5] = 1;
  assert.match(view(P('t30p3'), lfo).help, /foot controller/);
  assert.doesNotMatch(view(P('t30p4'), lfo).help, /foot controller/);
  // every page of every type is a list of the display's texts
  for (const p of effect.params) assert.ok(p.options?.length, p.key);
});

test('DEQ7: live edits go to the memory the unit plays, of the same type', () => {
  reset();
  const ctx = { channel: 0, data: {} };
  const d = S.start(1);
  assert.deepEqual(effect.sendParam(P('t1p2'), 5, d, ctx), [M.param(0, 1, 2, 5)]);
  assert.deepEqual(effect.sendParam(P('lOut'), 50, d, ctx), [M.param(0, 0, 2, 50)]);
  assert.deepEqual(effect.sendParam(P('type'), 5, d, ctx), [], 'TYPE only with Send');
  const out = effect.sendAll.build(d, ctx);
  assert.equal(M.parse(Uint8Array.from(out[0])).m, 31);
  const other = S.start(5);
  ctx.data.effect = other;
  assert.deepEqual(effect.sendParam(P('t5p0'), 5, other, ctx), [], 'the unit plays another type');
  assert.match(effect.warning(ctx), /Send/);
  effect.sendAll.build(other, ctx);
  assert.equal(effect.warning(ctx), null);
  // the unit's own messages
  const r = effect.receive(Uint8Array.from(M.param(0, 1, 0, 9)), other, ctx);
  assert.equal(r[20], 9);
  const m = effect.receive(Uint8Array.from(M.memoryDump(0, 52, S.demoPreset(3))), other, ctx);
  assert.equal(hex(m), hex(S.demoPreset(3)));
  assert.deepEqual([S._test.unit.playing.m, effect.target.value()], [52, 52]);
});

test('DEQ7: playing a memory through the bank tables', () => {
  reset();
  const ctx = { channel: 1, data: {} };
  assert.deepEqual(S.playMessages(45, ctx), [M.selectBank(1, 1), [0xc1, 44]]);
  assert.deepEqual(S.playMessages(45, ctx), [[0xc1, 44]], 'the bank is known now');
  const sys = S.initSystem();
  sys.fill(0, 0, 256);
  sys[2 * 128 + 9] = 45;
  ctx.data.system = sys;
  assert.deepEqual(S.playMessages(45, ctx), [M.selectBank(1, 3), [0xc1, 9]]);
  sys.fill(0, 0, 512);
  assert.deepEqual(S.playMessages(45, ctx), [], 'no table holds it');
  const pb = system.params.find((p) => p.key === 'bank');
  assert.deepEqual(system.sendParam(pb, 2, sys, ctx), [M.selectBank(1, 3)]);
  const pe = system.params.find((p) => p.key === 'b3p127');
  assert.equal(pe.label, 'PGM 128');
  assert.equal(M.parse(Uint8Array.from(system.sendParam(pe, 4, sys, ctx)[0])).b, 4);
  assert.ok(pe.options.length === 91 && pe.options[0][1] === '--');
});

test('DEQ7: CONVERT', () => {
  const d = S.start(1);
  for (let p = 0; p < 10; p++) d[20 + p] = p;
  const c = S.convert(d);
  assert.equal(c[62] & 31, 12);
  assert.deepEqual(Array.from(c.subarray(20, 40)), [...Array(10).keys(), ...Array(10).keys()]);
  assert.equal(S.titleOf(c), 'GEQ 1/1oct L/R');
  const r = S.convert(S.demoPreset(9));
  assert.equal(r[62] & 31, 4, 'Rch to Lch');
  assert.equal(S.convert(S.demoPreset(1)), null);
});

test('DEQ7: demo mode answers as the unit', () => {
  const sim = deq7.simulate();
  const [rep] = sim.handle(Uint8Array.from(M.requestMemory(0, 5)));
  assert.equal(hex(rep), hex(M.memoryDump(0, 5, S.demoPreset(4))));
  const d = S.demoPreset(7);
  sim.handle(Uint8Array.from(M.memoryDump(0, 70, d)));
  assert.equal(hex(sim.state.memories[69]), hex(d));
  assert.equal(sim.state.playing, 70);
  sim.handle(Uint8Array.from(M.memoryDump(0, 7, S.start(1))));
  assert.equal(hex(sim.state.memories[6]), hex(S.demoPreset(6)), 'ROM memories are not written');
  sim.handle(Uint8Array.from(M.param(0, 1, 0, 200)));
  assert.equal(sim.state.buffer[20], 0xd0, 'kept in the page\'s range: 200 is -56 dB steps, the lower end -48');
  sim.handle(Uint8Array.from(M.selectBank(0, 2)));
  sim.handle([0xc0, 3]);
  assert.equal(sim.state.playing, 4);
  const [bk] = sim.handle(Uint8Array.from(M.requestBank(0, 2)));
  assert.equal(M.parse(Uint8Array.from(bk)).b, 2);
});

test('DEQ7: translator, library, pacing', () => {
  reset();
  const d = S.start(5);
  const c = effect.toCommon(d);
  assert.equal(c.effects.eq.bands.length, 4);
  assert.equal(hex(effect.fromCommon(c).data), hex(d), 'exact back');
  // a parametric EQ from elsewhere: the PEQ's bands
  const peq = effect.fromCommon({ name: 'Vocal', effects: { eq: { bands: [{ kind: 'peak', hz: 200, gain: -3, q: 1.4 }, { kind: 'peak', hz: 3000, gain: 4, q: 0.7 }] } } });
  const back = effect.toCommon(peq.data).effects.eq.bands;
  assert.equal(S.titleOf(peq.data), 'Vocal');
  assert.ok(Math.abs(back[0].hz - 200) / 200 < 0.05 && Math.abs(back[0].gain + 3) < 0.3 && Math.abs(back[1].hz - 3000) / 3000 < 0.05);
  // a graphic one: the GEQ's bands at the source's response
  const geq = effect.fromCommon({ effects: { eq: { bands: [{ kind: 'peak', hz: 1000, gain: 6 }, { kind: 'peak', hz: 125, gain: -6 }, ...Array.from({ length: 6 }, (_, i) => ({ kind: 'peak', hz: 4000 + i, gain: 0 }))] } } });
  const gb = effect.toCommon(geq.data).effects.eq.bands;
  assert.ok(gb.find((b) => b.hz === 1000).gain > 5 && gb.find((b) => b.hz === 125).gain < -5);
  const items = deq7.libraryItems([M.memoryDump(0, 33, d), M.bankDump(0, 1, Array(128).fill(5))].map((m) => Uint8Array.from(m)));
  assert.deepEqual(items.map((i) => [i.label, i.object]), [['Memory 33', 'effect'], ['Bank A', 'system']]);
  const ctx = { data: { effect: S.start(1) } };
  assert.ok(deq7.gapAfter(Uint8Array.from(M.param(0, 1, 0, 1)), ctx) >= 65, 'a graphic band');
  assert.ok(deq7.gapAfter(Uint8Array.from([0xc0, 1]), ctx) >= 900, 'a recall');
  assert.ok(deq7.gapAfter(Uint8Array.from(M.memoryDump(0, 31, d)), ctx) >= 400, 'a memory dump');
  assert.equal(deq7.fullDump.length, 64);
  assert.match(deq7.coverage, /its own OS v1\.6 in an emulator, not on hardware/);
});

test('DEQ7: a ROM memory is read from the unit; the editor holds its title only', async () => {
  const sim = deq7.simulate(), sent = [], rom = Uint8Array.from({ length: M.SIZE }, (_, i) => S.demoPreset(3)[i]);
  rom[17] = 77; // settings no table of the editor has
  sim.state.memories[3] = rom;
  const take = (m) => { sent.push(...m); return m.flatMap((x) => sim.handle(Uint8Array.from(x))); };
  const api = { ctx: { channel: 0, data: {}, names: {} }, send: take, g: { connected: true, client: { request: async (b, { match }) => { const raw = Uint8Array.from(take([b])[0]); assert.ok(match(null, raw)); return { raw }; } } } };
  const d = await effect.slots.fetch(api, 0, 3);
  assert.equal(hex(d), hex(rom));
  assert.equal(hex(sim.state.buffer), hex(rom), 'and played');
  assert.equal(await effect.slots.fetchName(api, 0, 3), effect.slots.names(0)[3]);
  const before = sent.length;
  await assert.rejects(effect.slots.fetch({ ...api, g: { connected: false } }, 0, 0), /Connect the DEQ7 first/);
  assert.equal(sent.length, before);
  assert.match(effect.slots.note(0), /^Edit reads the memory from the unit, which has to be connected/);
});
