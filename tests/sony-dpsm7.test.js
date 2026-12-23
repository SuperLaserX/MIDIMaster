// Sony DPS-M7: the record format, parameters of every modulation and effect, kinds and what changing them keeps, MIDI control
// targets with their ranges, harmony, live messages, translator, demo-mode model, files. What it shares with the other units
// (frame, names, settings) is in tests/sony-dps.test.js; the OS in an emulator: tests/sony-dpsm7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import m7, * as D from '../js/devices/defs/sony-dpsm7.js';
import * as FW from '../js/devices/defs/sony-dpsm7-fw.js';
import * as M from '../js/devices/defs/sony-dps-common.js';

const { _test: T } = D, { unit, program, midi, system } = T, U8 = (m) => Uint8Array.from(m), hex = M.hex;
const reset = () => Object.assign(unit, T.fresh());
const ctx = (names = new Map()) => ({ channel: 0, data: { midi: midi.init(), system: system.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const P = (key) => program.params.find((p) => p.key === key);
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; };
const named = (d, name) => view(program.params.find((p) => p.name === name && !view(p, d).hidden), d);
const whole = (d, what) => { assert.equal(hex(D.fit(d)), hex(d), `${what}: inside the ranges`); assert.equal(hex(D.expand(D.compress(d))), hex(d), `${what}: stored whole`); };

test('DPS-M7: every preset comes back from its stored form, byte for byte, and its message', () => {
  for (let i = 0; i < D.ROM; i++) {
    const d = D.preset(i), r = D.compress(d), rom = FW.PRESETS[i]; whole(d, `P${i + 1}`);
    const o = U8(d); if ([5, 6, 7].includes(d[2]) && !d[114]) o.fill(0, 115, d[2] === 6 ? 120 : 118); // the OS sets these when it loads the program
    assert.ok([d, o].some((x) => hex(D.compress(x)).startsWith(rom)), `P${i + 1}`);
    assert.equal(T.recordLength(r, 0), r.length); assert.ok(T.genuine(r));
    const x = D.parse(U8(D.programDump(5, 130, d))); assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 130, 5, hex(d)]);
    const y = D.parse(U8(T.bufferDump(3, d))); assert.deepEqual([y.kind, y.ch, hex(y.data)], ['buffer', 3, hex(d)]);
  }
  assert.equal(D.expand(U8([0, 0, 21, 0, ...Array(200).fill(0)])), null, 'no such modulation');
  assert.equal(D.expand(D.compress(D.preset(0)).slice(0, 60)), null, 'cut short');
  assert.deepEqual(program.nameField.map((f) => f.get(D.preset(0))), ['EP Coral Suitcase', '>Elec Piano'], 'the lines as on the display');
});

test('DPS-M7: every parameter of every modulation and effect reads, shows, writes and takes its text', () => {
  reset();
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set();
  const combos = [...Array(21).keys()].map((k) => [k, k % 6, (k + 3) % 6, k % 5, k % 4, 0]).concat([[5, 1, 0, 0, 0, 1], [6, 2, 0, 0, 1, 1], [7, 3, 0, 0, 2, 1]]);
  for (const [mod, pre1, pre2, post, env, fixed] of combos) {
    const d = D.preset(0); for (const [k, v] of Object.entries({ mod, pre1, pre2, post, env })) set(d, k, v);
    if ([5, 6, 7].includes(mod)) { const p = named(d, 'pitch shifter mode'); writeParam(d, p, fixed); if (!fixed) writeParam(d, named(d, 'scale type'), 3); }
    whole(d, D.kindText(d));
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key);
      for (const mode of ['now', 'min', 'max']) {
        if (mode !== 'now' && (p.readOnly || !p.type)) continue;
        const o = U8(d), r = v.options ? { min: v.options[0][0], max: v.options.at(-1)[0] } : paramRange(v); if (mode !== 'now') writeParam(o, v, r[mode]);
        const x = readParam(o, v), t = formatParam(v, x); if (mode !== 'now') { assert.equal(x, r[mode], p.key); whole(o, p.key); }
        assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`);
        if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key} ${x}`); else { assert.ok(x >= r.min && x <= r.max, `${p.key} ${x}`); assert.equal(v.format(v.parse(t)), t, `${p.key}: ${t} typed`); }
      }
      assert.ok(p.section && p.group && p.label && p.help && program.sections.some((s) => s.key === p.section), p.key);
    }
  }
  assert.equal(seen.size, program.params.length, `never shown: ${program.params.filter((p) => !seen.has(p.key)).slice(0, 5).map((p) => p.key)}`);
});

test('DPS-M7: a phase is the sign of its level', () => {
  const d = D.preset(0), l = named(d, 'output 1 level ch1'), f = named(d, 'output 1 phase ch1');
  assert.deepEqual([M.word(d, l.offset), readParam(d, l), readParam(d, f)], [0xfc00, 1024, 1]);
  writeParam(d, l, 512); assert.deepEqual([M.word(d, l.offset), readParam(d, f)], [0xfe00, 1]);
  writeParam(d, f, 0); assert.equal(M.word(d, l.offset), 512); writeParam(d, l, 0); writeParam(d, f, 1); assert.equal(M.word(d, l.offset), 0x8000, 'as the unit writes an inverse 0');
  writeParam(d, l, 1); assert.equal(M.word(d, l.offset), 0xffff);
});

test('DPS-M7: a new modulation or effect starts from a preset and keeps the rest', () => {
  const d = D.preset(9); T.setName(d, 'Mine'); set(d, 'pre1', 1); const io = hex(d.subarray(0x10, 0x30));
  for (const k of [5, 0, 20, 8, 1]) { set(d, 'mod', k); assert.equal(D.kindsOf(d).mod, k); whole(d, `modulation ${k}`); }
  for (const [slot, n] of [['pre2', 5], ['post', 4], ['env', 3], ['pre2', 0]]) { set(d, slot, n); assert.equal(D.kindsOf(d)[slot], n); whole(d, slot); }
  assert.equal(hex(d.subarray(0x10, 0x30)), io); assert.equal(D.nameOf(d), 'Mine');
  const was = hex(d); set(d, 'mod', 1); set(d, 'post', 4); assert.equal(hex(d), was, 'the same kind changes nothing');
  assert.ok(!P('post').options.some(([v]) => v === 5), 'no compressor after the modulation');
});

test('DPS-M7: MIDI controls: targets by the unit\'s names, ranges in their own values', () => {
  const d = D.preset(78), names = D.targetsOf(d), v = (k) => { const p = view(P(k), d); return formatParam(p, readParam(d, p)); };
  assert.equal(names.get(M.word(d, 8)), 'LFO 1 frequency sync'); assert.deepEqual([v('from1'), v('upto1')], ['1.07 Hz', '8.00 Hz']); assert.equal(v('upto2'), '11.92 Hz');
  for (let i = 0; i < D.ROM; i++) { const x = D.preset(i), n = D.targetsOf(x); for (const k of [8, 10, 12, 14]) assert.ok(n.has(M.word(x, k)), `P${i + 1}`); }
  const e = D.preset(0), at = (n) => [...D.targetsOf(e)].find(([, t]) => t === n)[0];
  set(e, 'cc1', 1); set(e, 'to1', at('effect level sync')); assert.deepEqual([M.word(e, 0x160), M.word(e, 0x162)], [0, 1024], 'the whole range of what it moves');
  set(e, 'to2', at('start level')); assert.deepEqual([M.word(e, 0x164), M.word(e, 0x166)], [0xfc00, 0x400]);
  set(e, 'to3', at('output 1 phase ch1')); assert.deepEqual([M.word(e, 0x168), M.word(e, 0x16a)], [0x400, 0xfc00]);
  set(e, 'cc3', 7); set(e, 'mod', 5); assert.equal(D.targetsOf(e).get(M.word(e, 8)), 'effect level sync', 'stays with the parameter of that name'); assert.equal(e[4], 1);
  assert.deepEqual([e[6], M.word(e, 12)], [125, 0x5000], 'gone: off'); whole(e, 'controls');
});

test('DPS-M7: harmony: notes from scale, key and interval; a note set by hand leaves the scale', () => {
  const at = (n) => [0, 2, 4, 5, 7, 9, 11].map((note) => D.intervalCents(1, 1, n, note));
  assert.deepEqual(at(17), [400, 300, 300, 400, 400, 300, 300], 'a third up in C major'); assert.deepEqual(at(15), Array(7).fill(0)); assert.equal(D.intervalCents(1, 1, 17, 1), 0, 'outside the scale');
  assert.deepEqual(at(8), Array(7).fill(-1200));
  const d = D.preset(0); set(d, 'mod', 5); writeParam(d, named(d, 'pitch shifter mode'), 0); writeParam(d, named(d, 'scale type'), 0);
  assert.ok(!program.params.some((p) => p.name === 'base key' && !view(p, d).hidden), 'no key without a scale');
  writeParam(d, named(d, 'scale type'), 1); writeParam(d, named(d, 'note interval ch1'), 17); const c = named(d, 'note interval C ch1'); assert.equal(readParam(d, c), 400);
  const o = U8(d); writeParam(o, c, -50); assert.equal(readParam(o, named(o, 'scale type')), 0); whole(o, 'user');
  const msgs = program.sendParam(program.params.find((p) => p.key === c.key), -50, o, ctx()).map((x) => D.parse(U8(x))); assert.deepEqual(msgs.map((x) => [x.kind, x.at, x.data.length]), [['edit', 114, 6], ['edit', c.offset, 2]]);
});

test('DPS-M7: live: one value, or the whole program where the unit needs it; presets are never asked for', async () => {
  reset(); const d = D.preset(0), kinds = (key, v) => { const o = set(U8(d), key, v); return program.sendParam(P(key), v, o, ctx()).map((x) => D.parse(U8(x)).kind); };
  assert.deepEqual([kinds('mod', 3), kinds('cc1', 5), kinds('upto1', 7)], [['buffer'], ['buffer'], ['buffer']]);
  const l = named(d, 'output 1 level ch2'); assert.deepEqual(program.sendParam(l, 1, d, ctx()).map((x) => { const y = D.parse(U8(x)); return [y.kind, y.at, hex(y.data)]; }), [['edit', l.offset, hex(d.subarray(l.offset, l.offset + 2))]]);
  assert.deepEqual(program.nameField[1].send(d, ctx()).map((x) => D.parse(U8(x)).kind), ['buffer']);
  const sim = m7.simulate(), asked = [], c = ctx(), api = { ctx: c, send: (o) => { for (const x of o) { asked.push(x[4]); sim.handle(U8(x)); } }, g: { client: { request: async (msg, { match }) => { asked.push(msg[4]); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('timeout'); } } } };
  assert.equal(hex(await program.slots.fetch(api, 0, 55)), hex(D.preset(55))); assert.deepEqual(asked, [0x2a], 'a preset: opened here, loaded there'); assert.equal(hex(await program.fetch(api)), hex(D.preset(55)));
  const e = D.preset(66); api.send(program.slots.store(1, 40, c, e)); assert.equal(hex(sim.state.buffer), hex(e)); assert.equal(hex(await program.slots.fetch(api, 1, 40)), hex(e));
  assert.ok(m7.requests.every((r) => r.bytes(c)[4] < 0x16)); assert.deepEqual(sim.handle(U8(D.programRequest(0, 300))), []);
  assert.equal(midi.actions.length, 0);
  reset();
});

test('DPS-M7: translator: exact within the unit; modulation, pitch, delay and EQ from others', () => {
  for (const i of [0, 4, 9, 65, 92]) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); whole(data, 'translated'); return { d: data, c: program.toCommon(data).effects, report }; };
  for (const [type, k] of [['Chorus', 1], ['Stereo flanger', 11], ['Phaser', 10], ['Rotary speaker', 20], ['Tremolo', 18], ['Auto pan', 15], ['Ring modulator', 19]]) { const x = from({ modulation: { type, hz: 0.5, depth: 0.3, level: 0.5 } }); assert.equal(D.kindsOf(x.d).mod, k, type); if (![15, 19, 20].includes(k)) assert.ok(x.c.modulation.hz === 0.5 && Math.abs(x.c.modulation.depth - 0.3) < 0.01, JSON.stringify(x.c)); }
  assert.equal(D.kindsOf(from({ chorus: { hz: 1 } }).d).mod, 1);
  assert.equal(from({ pitch: { cents: -700, level: 0.5 } }).c.pitch.cents, -700);
  const b = from({ delay: { ms: 350, feedback: 0.5, level: 0.8 }, reverb: { level: 1 }, eq: { bands: [{ kind: 'peak', hz: 1000, gain: -4, q: 1 }] } });
  assert.equal(formatParam(named(b.d, 'predelay time ch1'), readParam(b.d, named(b.d, 'predelay time ch1'))), '350.00 msec'); assert.ok(b.report.dropped.some((x) => /reverb/i.test(x)));
  assert.deepEqual(b.c.eq.bands.filter((x) => x.gain).map((x) => [x.hz, x.gain]), [[1000, -4]]);
});

test('DPS-M7: demo model, files, descriptions, pacing', () => {
  reset(); const sim = m7.simulate(), raws = m7.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })))[0]); assert.ok(s.entry && s.accept(r)); assert.ok(r.length * 0.64 < s.timeout); return r; });
  assert.equal(raws[0].length, 32137);
  const items = m7.libraryItems(raws); assert.deepEqual([items.length, items.at(-1).object, items[0].name], [12, 'system', D.nameOf(D.preset(0))]);
  assert.match(m7.describe(items[0].msgs[0]), /^DPS-M7 program U1: .+ \(SCH \+ EG2\)/); assert.match(m7.describe(U8(T.loadMessage(0, 256))), /load P1$/);
  const buf = U8(T.bufferDump(0, D.preset(4))); assert.equal(hex(program.fromSyx([buf])), hex(D.preset(4))); assert.ok(m7.gapAfter(buf) > buf.length * 0.32);
  assert.ok(m7.skipOnSend(U8(D.programDump(0, 300, D.preset(0)))) && !m7.skipOnSend(buf));
});
