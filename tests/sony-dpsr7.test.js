// Sony DPS-R7: the record format, parameters of every reverb and effect, kinds and what changing them keeps, MIDI control
// targets, reading memories without harm, translator, demo-mode model, files, pacing. What it shares with the DPS-D7 (frame,
// names, program change 128, settings) is in tests/sony-dps.test.js; the OS in an emulator: tests/sony-dps-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import r7, * as D from '../js/devices/defs/sony-dpsr7.js';
import * as M from '../js/devices/defs/sony-dps-common.js';

const { _test: T } = D, { unit, program, midi, system } = T, U8 = (m) => Uint8Array.from(m), hex = M.hex;
const reset = () => Object.assign(unit, T.fresh());
const ctx = (names = new Map()) => ({ channel: 0, data: { midi: midi.init(), system: system.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
const P = (key) => program.params.find((p) => p.key === key);
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; };
const whole = (d, what) => { assert.equal(hex(D.fit(d)), hex(d), `${what}: inside the ranges`); assert.equal(hex(D.expand(D.compress(d))), hex(d), `${what}: stored whole`); };

test('DPS-R7: every demo preset comes back from its stored form and its message', () => {
  for (let i = 0; i < D.ROM; i++) {
    const d = D.preset(i), r = D.compress(d); whole(d, `P${i + 1}`);
    assert.equal(T.recordLength(r, 0), r.length);
    assert.equal(hex(D.expand(T.stored(d))), hex(d));
    const x = D.parse(U8(D.programDump(5, 130, d))); assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 130, 5, hex(d)]);
  }
  assert.equal(D.expand(U8([0, 6, 0, 0, ...Array(200).fill(0)])), null, 'no such reverb');
  assert.equal(D.expand(U8([3, 9, 0, 0, ...Array(200).fill(0)])), null, 'a whole reverb as the second of two');
  assert.equal(D.expand(D.compress(D.preset(0)).slice(0, 60)), null, 'cut short');
});

test('DPS-R7: every parameter of every reverb and effect reads, shows, writes and takes its text', () => {
  reset();
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set();
  const combos = [...D.KINDS.rev.map(([k], i) => [k, k > 8 ? 9 + ((k - 8) % 5) : 0, i % 7, i % 8]), [0, 0, 0, 7]];
  for (const [r1, r2, pre, post] of combos) {
    const d = set(D.preset(0), 'rev1', r1); if (r2) set(d, 'rev2', r2); set(d, 'pre', pre); set(d, 'post', post); whole(d, D.kindText(d));
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key);
      for (const mode of ['now', 'min', 'max']) {
        if (p.readOnly && mode !== 'now') continue;
        if (mode !== 'now' && !p.type) continue;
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

test('DPS-R7: a new reverb or effect starts with plain settings and keeps the rest', () => {
  const d = D.preset(1); T.setName(d, 'Mine'); set(d, 'pre', 1);
  const io = hex(d.subarray(0x10, 0x20)) + hex(d.subarray(0x38, 0x48)), eq = hex(d.subarray(0x20, 0x30));
  for (const r of [3, 1, 12, 9, 5, 0, 10, 4]) { set(d, 'rev1', r); assert.equal(D.kindsOf(d).rev1, r); assert.equal(D.kindsOf(d).rev2 > 8, r > 8, `${r}`); whole(d, `reverb ${r}`); }
  assert.equal(hex(d.subarray(0x10, 0x20)) + hex(d.subarray(0x38, 0x48)), io); assert.equal(hex(d.subarray(0x20, 0x30)), eq); assert.equal(D.nameOf(d), 'Mine');
  set(d, 'rev1', 9); const first = hex(d.subarray(0x60, 0x130)); set(d, 'rev2', 13); assert.equal(hex(d.subarray(0x60, 0x130)), first); whole(d, 'second of two');
  const was = hex(d); set(d, 'rev2', 13); set(d, 'rev1', 9); set(d, 'pre', 1); assert.equal(hex(d), was, 'the same kind changes nothing');
  assert.equal(view(P('rev2'), D.preset(0)).hidden, true);
});

test('DPS-R7: MIDI controls name the unit\'s parameters; one whose block goes away is switched off', () => {
  const d = D.start([2, 4, 1]); M.setWord(d, 14, [...D.targetsOf(d)].find(([, t]) => t === 'exciter level sync')[0]); const names = D.targetsOf(d);
  assert.deepEqual([names.get(0x6000), names.get(0x1000), names.get(M.word(d, 14))], ['input level sync', 'time scale', 'exciter level sync']);
  set(d, 'cc4', 11); set(d, 'pre', 0); assert.deepEqual([d[7], M.word(d, 14)], [125, 0x6000]);
  for (let i = 0; i < D.ROM; i++) { const x = D.preset(i), n = D.targetsOf(x); for (const k of [8, 10, 12, 14]) assert.ok(n.has(M.word(x, k)), `P${i + 1}`); }
  assert.ok([...D.targetsOf(D.preset(4)).keys()].every((v) => (v & 0xfff) < 256));
});

test('DPS-R7: times at 40 kHz, feet, levels in both units', () => {
  reset(); const t = program.params.find((p) => p.type === 0), l = program.params.find((p) => p.type === 4 && p.max === 1024);
  assert.deepEqual([t.format(1), t.format(16384), t.parse('100 ms'), t.parse('34 m')], ['0.025 msec', '409.60 msec', 4000, 4000]);
  unit.time = 4; assert.deepEqual([36, 239, 3586].map(t.format), ['1\' 2/32"', '6\' 7 32/32"', '100\' 0 0/8"'], 'as the display writes them');
  for (let v = 1; v < 32767; v += 97) assert.equal(t.format(t.parse(t.format(v))), t.format(v));
  for (const u of [0, 1]) { unit.level = u; for (let v = 0; v <= 1024; v++) assert.equal(l.format(l.parse(l.format(v))), l.format(v)); }
  assert.equal(l.format(1024), '0.000 dB'); reset(); assert.equal(l.format(512), '50.00 %');
});

test('DPS-R7: a memory is asked for by itself only where the OS does no harm with it', async () => {
  reset(); const sim = r7.simulate(), c = ctx(), asked = [];
  const client = { request: async (msg, { match }) => { asked.push(msg[4]); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('timeout'); } };
  const api = { ctx: c, send: (o) => { for (const x of o) sim.handle(U8(x)); }, g: { client } };
  assert.equal(hex(await program.slots.fetch(api, 1, 0)), hex(D.preset(0))); assert.deepEqual(asked, [0x11, 0x14], 'all memories first');
  asked.length = 0; await assert.rejects(program.slots.fetch(api, 1, 200), /U201 is empty/); assert.deepEqual(asked, []);
  const big = D.preset(4); for (let i = 20; i < 160; i++) api.send(program.slots.store(1, i, c, big));
  asked.length = 0; assert.equal(hex(await program.slots.fetch(api, 1, 30)), hex(big)); assert.deepEqual(asked, [], 'more than half full: from the last dump and what was sent since');
  assert.ok(!r7.requests.some((r) => r.bytes(c)[4] === 0x14));
  reset();
});

test('DPS-R7: presets come from the user\'s firmware only; no message asks the unit for one', async () => {
  reset(); D.firmware.clear(); const sent = [], api = { ctx: ctx(), send: (o) => sent.push(...o), g: { client: { request: async (m) => { sent.push(m); throw new Error('timeout'); } } } };
  await assert.rejects(program.slots.fetch(api, 0, 3), /Load from firmware/); assert.deepEqual(sent, []);
  // an image of our own: the places of the 100 programs, then the programs without the zero and the sum at their end
  const mine = Array.from({ length: 100 }, (_, i) => D.start([1 + (i % 5), i % 7, i % 8], i)).map((d, i) => { T.setName(d, T.PRESET_NAMES[i]); [...T.PRESET_NAMES[i]].forEach((c, k) => { if (c === M.SIGN) d[D.DATA + k] = 0xb1; }); return d; }), image = new Uint8Array(0x20000); let at = 200;
  mine.forEach((d, i) => { const r = D.compress(d).slice(0, -2); M.setWord(image, 0x10000 + 2 * i, at); image.set(r, 0x10000 + at); at += r.length + 1; });
  assert.deepEqual(mine.map(D.nameOf), T.PRESET_NAMES);
  D.firmware.use(await D.firmware.read([{ name: 'r7.bin', bytes: image }])); assert.equal(hex(await program.slots.fetch(api, 0, 42)), hex(mine[42]));
  image[0x10000 + 2 * 50] ^= 1; await assert.rejects(D.firmware.read([{ name: 'other.bin', bytes: image }]), /no DPS-R7 presets/);
  assert.ok(sent.every((m) => m[0] !== 0xf0 || m[4] < 0x14 || m[4] > 0x16)); D.firmware.clear(); reset();
});

test('DPS-R7: what an empty memory answers is not taken for a program', () => {
  const junk = new Uint8Array(200); for (let i = 0; i < 100; i++) M.setWord(junk, 2 * i, i ? 0x100 + 77 * i : 0);
  for (const r of [new Uint8Array(98), junk]) { const x = D.parse(U8(M.message('r7', 0, 0x1c, [5, ...M.pack(r)]))); assert.equal(x.kind, 'empty'); assert.equal(r7.recognise(U8(M.message('r7', 0, 0x1c, [5, ...M.pack(r)]))), false); }
});

test('DPS-R7: translator: exact within the unit; reverb, delay, modulation and EQ from others', () => {
  for (const i of [0, 5, 9, 92]) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); whole(data, 'translated'); return { d: data, c: program.toCommon(data).effects, report }; };
  const a = from({ reverb: { type: 'Large plate', seconds: 2.5, preDelayMs: 30, level: 0.5 }, modulation: { type: 'Chorus', hz: 0.5, depth: 0.3 }, eq: { bands: [{ kind: 'peak', hz: 1000, gain: -4, q: 1 }] } });
  assert.equal(D.kindText(a.d), 'SEQ + PLR + FLG'); assert.ok(Math.abs(a.c.reverb.seconds - 2.5) < 0.05 && Math.abs(a.c.reverb.preDelayMs - 30) < 0.1 && Math.abs(a.c.reverb.level - 0.5) < 0.01 && a.c.modulation.hz === 0.5, JSON.stringify(a.c));
  assert.deepEqual(a.c.eq.bands.filter((b) => b.gain).map((b) => [b.hz, b.gain]), [[1000, -4]]);
  const b = from({ reverb: { type: 'Hall', time: 0.3, level: 0.4 }, delay: { ms: 350, feedback: 0.5, level: 0.8 }, pitch: { level: 1 } });
  assert.equal(D.kindText(b.d), 'DL1 + PLR'); assert.ok(Math.abs(b.c.delay.ms - 350) < 0.1 && Math.abs(b.c.delay.feedback - 0.5) < 0.02 && Math.abs(b.c.reverb.level - 0.4) < 0.01 && Math.abs(b.c.reverb.seconds - 3) < 0.06, JSON.stringify(b.c));
  assert.ok(b.report.dropped.some((x) => /pitch/i.test(x)));
});

test('DPS-R7: demo model, files, descriptions, pacing', () => {
  reset(); const sim = r7.simulate(), raws = r7.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })))[0]); assert.ok(s.entry && s.accept(r)); assert.ok(r.length * 0.64 < s.timeout); return r; });
  assert.equal(raws[0].length, 138688);
  const items = r7.libraryItems(raws); assert.deepEqual([items.length, items.at(-1).object, items[0].name], [11, 'system', D.nameOf(D.preset(0))]);
  assert.match(r7.describe(items[1].msgs[0]), /^DPS-R7 program U2: .+ \(SEQ \+ RMR \+ SEQ\)/);
  const dump = U8(D.programDump(0, 0, D.preset(4))), wire = dump.length * 0.32;
  assert.ok(r7.gapAfter(dump) > wire + 515, 'memories not read: as if they were full'); unit.used = Array(256).fill(0); assert.ok(r7.gapAfter(dump) < wire + 60); reset();
  assert.ok(r7.skipOnSend(U8(D.programDump(0, 300, D.preset(0)))) && !r7.skipOnSend(dump));
});
