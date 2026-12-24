// Sony DPS-D7: the frame and its packing, the record format, value texts, parameters of every structure, names, the program
// change that plays a memory, room, translator, demo-mode model, files, pacing.
// The OS run in an emulator checks the same against the unit itself: tests/sony-dps-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import d7, * as D from '../js/devices/defs/sony-dpsd7.js';
import * as M from '../js/devices/defs/sony-dps-common.js';

const { _test: T } = D, { unit, program, midi, system } = T, U8 = (m) => Uint8Array.from(m), hex = M.hex;
const reset = () => Object.assign(unit, T.fresh());
const ctx = (names = new Map()) => ({ channel: 0, data: { midi: midi.init(), system: system.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const P = (key) => program.params.find((p) => p.key === key);

test('DPS: bytes as 7-bit characters, whole groups and cut ones', () => {
  for (let n = 0; n < 30; n++) { const b = U8(Array.from({ length: n }, (_, i) => (i * 73 + n * 31) & 255)), c = M.pack(b); assert.ok(c.every((x) => x < 128)); assert.equal(c.length, Math.ceil((n * 8) / 7)); assert.equal(hex(M.unpack(c)), hex(b)); }
  assert.deepEqual(D.programRequest(2, 300), [0xf0, 0x4c, 2, 0x11, 0x16, 0x2c, 0xf7]);
  assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x12, 0x10, 0xf7])), null, 'a DPS-R7 message');
  assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x11, 0x20, 1, 0xf7])), null);
});

// D.preset: the demo unit's presets, made up; the unit's own are compared in the emulator
test('DPS-D7: every program comes back from its stored form; the parts at their default are left out', () => {
  for (let i = 0; i < D.ROM; i++) {
    const d = D.preset(i), r = D.compress(d);
    assert.equal(hex(D.expand(r)), hex(d), `P${i + 1}`);
    assert.equal(T.recordLength(r, 0), r.length);
    assert.equal(hex(D.fit(d)), hex(d), `P${i + 1} is inside the ranges`);
    const x = D.parse(U8(D.programDump(5, 130, d)));
    assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 130, 5, hex(d)]);
  }
  assert.equal(D.expand(U8([0, 0, 0, 0])), null, 'no such structure');
  assert.equal(D.expand(D.compress(D.preset(0)).slice(0, 40)), null, 'cut short');
});

test('DPS-D7: every parameter of every structure reads, shows and writes its values', () => {
  reset();
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  for (let s = 1; s <= 7; s++) {
    const d = D.start(s); let shown = 0;
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; shown++;
      const x = readParam(d, v);
      if (v.options) assert.ok(v.options.some(([y]) => y === x) && v.options.every(([, t]) => t && !/undefined|NaN/.test(t)), `${s} ${p.key} ${x}`);
      else { const r = paramRange(v); assert.ok(x >= r.min && x <= r.max, `${p.key} ${x}`); }
      assert.ok(formatParam(v, x), p.key);
      if (!p.readOnly) { const was = hex(d); writeParam(d, v, x); assert.equal(hex(d), was, p.key); }
      assert.ok(p.section && p.group && p.label && p.help, p.key);
    }
    assert.ok(shown > 50, `${s}: ${shown}`);
    assert.equal(new Set(D.TARGETS[s - 1]).size, D.TARGETS[s - 1].length, 'names of the MIDI controls');
  }
});

test('DPS-D7: times, levels and their units, shown and typed', () => {
  assert.deepEqual([0, 1, 479, 480, 48000].map((v) => M.timeText(v)), ['0 msec', '0.021 msec', '9.979 msec', '10.00 msec', '1000.00 msec']);
  assert.deepEqual([M.timeText(1, 0), M.timeText(2, 0), M.timeText(4800, 2)], ['1 word', '2 words', '34.000 m']);
  assert.match(M.timeText(24000, 3), /^♩ = 120\.0*$/);
  assert.deepEqual(['250', '0.25 s', '120 bpm', '34 m', '9600 words'].map((t) => Math.round(M.parseTime(t))), [12000, 12000, 24000, 4800, 9600]);
  const p = program.params.find((x) => x.type === 4 && !x.s);
  for (const u of [0, 1]) { unit.level = u; for (let v = 0; v <= 2048; v++) { const t = D.levelText(v); assert.equal(D.levelText(p.parse(t)), t, `${u} ${v}`); } }
  assert.deepEqual([D.levelText(2048), D.levelText(0)], ['0.000 dB', '-- dB']);
  reset(); assert.equal(D.levelText(2048), '100.00 %'); assert.equal(p.parse('-6.00 dB'), 1026);
});

test('DPS-D7: an autopan speed over the end of the dial, as preset P85 has: kept, shown as the unit does', () => {
  const p = program.params.find((x) => x.type === 16), d = D.start(3); M.setWord(d, p.offset, 390); const v = readParam(d, p);
  assert.deepEqual([v, p.max, formatParam(p, v), formatParam(p, 290), readParam(D.fit(d), p)], [390, 290, '4.40 Hz', '20.00 Hz', 390]);
});

test('DPS-D7: a new structure starts with neutral values and keeps the shared part', () => {
  const d = D.preset(0), p = P('structure'), eq = hex(d.subarray(0x12, 0x32));
  setNameTo(d, 'My delay');
  for (const s of [4, 7, 1]) { writeParam(d, p, s); p.after(d, s); assert.equal(D.structOf(d), s); assert.equal(hex(D.fit(d)), hex(d)); assert.equal(hex(D.expand(D.compress(d))), hex(d)); assert.equal(hex(d.subarray(0x12, 0x32)), eq); assert.equal(D.nameOf(d), 'My delay'); }
});
const setNameTo = T.setName, [line1, line2] = program.nameField;

test('DPS-D7: names keep the characters only the display has', () => {
  const d = D.preset(0); d[D.DATA + 3] = 0xb1;
  assert.equal(line1.get(d)[3], M.SIGN);
  const t = line1.get(d); line1.set(d, `X${t.slice(1)}`); assert.equal(d[D.DATA + 3], 0xb1);
  setNameTo(d, 'a'.repeat(60)); line1.set(d, 'Two'); assert.deepEqual([line1.get(d), line2.get(d), D.nameOf(d)], ['Two', 'a'.repeat(23), `Two ${'a'.repeat(23)}`]);
  setNameTo(d, ''); assert.equal(line1.get(d) + line2.get(d), ''); assert.equal(D.nameOf(d), D.STRUCTS[D.structOf(d) - 1][0]);
  const s = system.init(); system.nameField.set(s, 'Studio B'); assert.equal(system.nameField.get(s), 'Studio B');
});

test('DPS-D7: Send writes the memory and plays it by the program change that holds it, or sets 128 to it', () => {
  reset();
  const c = ctx(), d = D.preset(4); unit.target = 7;
  assert.deepEqual(program.sendAll.build(d, c).length, 1, 'program changes not read: nothing of them is changed');
  assert.match(program.sendAll.question(d, c), /will not be played/);
  unit.midiRead = true; assert.match(program.sendAll.question(d, c), /Program change 128, now .+ will be set/);
  const out = program.sendAll.build(d, c);
  assert.deepEqual([D.parse(U8(out[0])).n, D.parse(U8(out[1])).kind, out[2]], [6, 'midi', [0xc0, 127]]);
  assert.equal(M.word(D.parse(U8(out[1])).data, 2 + 2 * 127), 6);
  assert.deepEqual(program.slots.recall(1, 6, c), [[0xc0, 127]]);
  // the old entry is kept through further sends and put back
  assert.match(midi.note(c), /it was P28|it was BYPASS/); const old = M.word(midi.init(), 2 + 2 * 127);
  assert.match(program.sendAll.question(d, ctx()), /128, now (P\d+ ".+"|BYPASS), will be set/);
  program.slots.store(1, 40, c, d); assert.equal(M.word(c.data.midi, 2 + 2 * 127), 40);
  const back = midi.actions[0]; assert.ok(back.available({ ctx: c })); let sent;
  back.run({ ctx: c, data: c.data.midi, setData: (x) => { c.data.midi = x; }, send: (x) => { sent = x; } });
  assert.deepEqual([M.word(D.parse(U8(sent[0])).data, 2 + 2 * 127), hex(c.data.midi), back.available({ ctx: c })], [old, hex(midi.init()), false]);
  program.sendAll.build(d, c); M.setWord(c.data.midi, 2 + 2 * 127, 300); assert.equal(back.available({ ctx: c }), false, 'changed since');
  assert.deepEqual(program.slots.recall(0, 9, c), [[0xc0, 9]], 'preset 10 in the factory table');
  reset();
});

test('DPS-D7: the room left counts once the memories are read', () => {
  reset(); const c = ctx(), big = D.start(5); for (let i = 0x68; i < 0x130; i++) big[i] = 2; T.setName(big, 'The longest there is');
  assert.doesNotMatch(T.storeQuestion(1, big, c), /too full/);
  unit.used = Array(256).fill(0); assert.doesNotMatch(T.storeQuestion(1, big, c), /too full/);
  const n = D.compress(big).length; unit.used.fill(n, 0, Math.floor((0x6600 - 0x200) / n));
  assert.match(T.storeQuestion(200, big, c), /too full/); assert.doesNotMatch(T.storeQuestion(1, big, c), /too full/, 'in place of one as long');
  reset();
});

test('DPS-D7: settings go out only once read; a system change sets the clock', () => {
  reset(); const c = ctx(), s = system.init(), p = system.params.find((x) => x.key === 'timeUnit');
  writeParam(s, p, 3); assert.deepEqual(system.sendParam(p, 3, s, c), []); assert.equal(unit.time, 3);
  assert.deepEqual(midi.sendParam(midi.params[0], 1, midi.init(), c), []);
  unit.sysRead = true; const x = D.parse(U8(system.sendParam(p, 3, s, c)[0]));
  assert.deepEqual([x.kind, x.data[4], x.data[10]], ['system', 3, new Date().getFullYear() % 100]);
  assert.deepEqual(Array.from(T.withClock(s, new Date(2026, 4, 6, 7, 8, 9)).slice(10, 16)), [26, 5, 6, 7, 8, 9]);
  reset();
});

test('DPS-D7: the demo model acts as the OS', () => {
  const sim = d7.simulate(), one = (m) => sim.handle(U8(m)), d = setNameTo(D.preset(20), 'Demo');
  assert.deepEqual(one(D.programRequest(0, 100)), [], 'empty');
  one(D.programDump(0, 100, d)); const back = D.parse(U8(one(D.programRequest(0, 100))[0]));
  assert.deepEqual([back.n, hex(back.data)], [100, hex(d)]);
  assert.notEqual(sim.state.playing, 100);
  assert.deepEqual(one(D.programRequest(1, 100)), [], 'another channel');
  one([0xc0, 4]); assert.equal(hex(sim.state.buffer), hex(D.preset(4)));
  sim.state.receive = false; one(D.programDump(0, 100, D.preset(0))); assert.equal(hex(sim.state.records[100]), hex(D.compress(d)));
  const all = one(M.message('d7', 0, 0x11))[0]; assert.equal(all.length, 29851); assert.equal(hex(D.parse(U8(all)).records[100]), hex(D.compress(d)));
});

test('DPS-D7: translator: exact within the unit; delay, autopan and EQ from others', () => {
  for (const i of [0, 36, 77]) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const { data: d, report } = program.fromCommon({ kind: 'effect', name: 'Echo', effects: { delay: { ms: 350, feedback: 0.5, level: 0.8 }, modulation: { type: 'Autopan', hz: 2, depth: 0.5 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 3 }, { kind: 'peak', hz: 1000, gain: -4, q: 1 }] }, reverb: { level: 0.5 } } }, program.init());
  const c = program.toCommon(d).effects;
  assert.equal(D.nameOf(d), 'Echo'); assert.equal(hex(D.fit(d)), hex(d));
  assert.ok(Math.abs(c.delay.ms - 350) < 1 && Math.abs(c.delay.feedback - 0.5) < 0.01 && c.modulation.hz === 2, JSON.stringify(c.delay));
  assert.deepEqual(c.eq.bands.map((b) => b.gain), [3, -4, 0]);
  assert.ok(report.dropped.some((x) => /reverb/i.test(x)));
});

test('DPS-D7: files, descriptions, pacing, Set on the unit first', () => {
  const sim = d7.simulate(), raws = d7.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })))[0]); assert.ok(s.entry && s.seconds > 0 && s.accept(r)); return r; });
  const items = d7.libraryItems(raws);
  assert.deepEqual([items.length, items.at(-1).object, items.at(-2).object], [9, 'system', 'midi']);
  assert.equal(items[0].name, D.nameOf(D.preset(1)));
  assert.equal(items[0].msgs[0].length, D.programDump(0, 0, D.preset(1)).length);
  assert.match(d7.describe(items[0].msgs[0]), /^DPS-D7 program U1: /);
  const dump = U8(D.programDump(0, 0, D.preset(36)));
  assert.ok(d7.gapAfter(dump) >= dump.length * 0.32 + 20 && d7.gapAfter(U8([0xc0, 1])) >= 20);
  assert.deepEqual([d7.recognise(dump), d7.recognise(U8(D.programRequest(0, 1))), d7.isOwn(U8(D.programRequest(0, 1)))], [true, false, true]);
  assert.ok(d7.skipOnSend(U8(D.programDump(0, 300, D.preset(0)))) && !d7.skipOnSend(dump));
  assert.ok(d7.unitSetup.every((x) => x.where && x.need));
  assert.ok(raws[0].length * 0.64 < d7.fullDump[0].timeout, 'also when the unit leaves every second byte out');
});

test('DPS-D7: a preset is asked from the unit and played by its program change; without a unit the page says so', async () => {
  reset(); const sim = d7.simulate(), sent = [], c = ctx(), api = { ctx: c, send: (o) => sent.push(...o), g: { client: { request: async (msg, { match }) => { sent.push(msg); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('no answer'); } } } };
  assert.equal(hex(await program.slots.fetch(api, 0, 44)), hex(D.preset(44)));
  assert.deepEqual(sent.map((m) => Array.from(m)), [D.programRequest(0, 300), [0xc0, 44]]);
  assert.match(program.slots.note(0), /^Edit reads the preset from the unit, which has to be connected\. /);
  api.g.connected = false; await assert.rejects(() => program.slots.fetch(api, 0, 44), /Connect the DPS-D7 first/);
  assert.equal(program.slots.names(0).length, 100); reset();
});

test('DPS-D7: no direct memory command (20h, 40h, 7Fh) is ever sent', () => {
  reset(); unit.midiRead = unit.sysRead = true; const c = ctx();
  const out = [...program.sendAll.build(D.preset(1), c), ...midi.sendAll.build(midi.init(), c), ...system.sendAll.build(system.init(), c), ...d7.requests.map((r) => r.bytes(c)), ...d7.fullDump.map((s) => s.bytes(c))].filter((m) => m[0] === 0xf0);
  assert.ok(out.every((m) => m[4] >= 0x10 && m[4] <= 0x1d)); reset();
});
