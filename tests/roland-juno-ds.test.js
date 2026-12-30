// The Roland JUNO-DS editor with its simulator: tests/helpers/fantom-sim.js, and what only this unit has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1 } from '../js/core/midi/roland.js';
import fx, { _test as X } from '../js/devices/defs/roland-fantom-x.js';
import def, { _test as T } from '../js/devices/defs/roland-juno-ds.js';
import { fantomSim } from './helpers/fantom-sim.js';

const connected = fantomSim({
  id: 'roland-juno-ds', model: 'JUNO-DS', def, T, mfx: 81,
  names: { patchA2: T.BANKS.patch.find((b) => b.msb === 87 && b.lsb === 64).known[1], performance1: T.BANKS.performance.find((b) => b.lsb === 64).known[0] },
  banks: { a: 'PRST 1-128', b: 'DS 1-128', user: 'USER 629-756', gm: 'GM', gmKit: T.BANKS.rhythm.find((b) => b.msb === 120).known[8], perf: 'PRST', card: null },
  refused: /^Nothing was stored: /,
});
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

test('its banks have the numbers its display shows: user memories from 501', () => {
  const p = obj('patch').slots, k = obj('rhythm').slots, f = obj('performance').slots;
  assert.deepEqual(T.BANKS.patch.map((b) => b.label).slice(0, 4), ['USER 501-628', 'USER 629-756', 'DS 1-128', 'DS 129-184']);
  assert.equal(p.slotLabel(1, 127, ctx), 'USER 756');
  assert.equal(k.slotLabel(0, 7, ctx), 'USER 508');
  assert.equal(f.slotLabel(1, 0, ctx), 'USER 629');
  const count = (kind, label) => T.BANKS[kind].filter((b) => b.label.startsWith(label)).reduce((n, b) => n + b.count, 0);
  assert.deepEqual([count('patch', 'PRST'), count('patch', 'DS'), count('rhythm', 'PRST'), count('rhythm', 'DS'), count('performance', 'PRST'), count('performance', 'DS')], [1088, 184, 21, 9, 64, 32]);
});

test('arpeggios and rhythm patterns are presets: played and edited, never stored', () => {
  for (const [k, n] of [['arp', 128], ['group', 30], ['pattern', 256]]) {
    const s = obj(k).slots;
    assert.deepEqual([s.count(0), s.store, s.writable(0)], [n, undefined, false], k);
    assert.equal(obj(k).target, undefined);
  }
  assert.equal(obj('chord'), undefined); // the OS keeps such notes, but no form loads any and nothing names them
  assert.ok(!def.fullDump.some((s) => /User (arpeggio|chord|rhythm pattern|rhythm group)/.test(s.label ?? s)));
});

test('the vocal effect: its memories are read, played and stored; its recommended patch is a list', async () => {
  const { g, api } = await connected(connected.quick());
  const o = obj('vocal'), a = api('vocal'), d = o.init();
  o.setName(d, 'My Robot');
  const pick = o.params.find((p) => p.label === 'Recommended patch');
  assert.match(pick.dynamic(d, ctx).options[0][1], /^001 \S/);
  a.send(o.slots.store(0, 19, g.ctx, d));
  assert.equal(await o.slots.stored(a, 0, 19, d), true);
  assert.equal(o.name(await o.slots.fetch(a, 0, 19)).trim(), 'My Robot');
  await o.slots.play(a, 0, 19);
  assert.equal(o.name(await o.fetch(a)).trim(), 'My Robot');
  const { addr } = parseDt1(Uint8Array.from(o.slots.store(0, 19, ctx, d)[0]), T.MODEL);
  assert.deepEqual([...addr], [0x60, 0, 0x26, 0]);
  g.destroy();
});

test('a patch goes to the Fantom-X and back; a wave only this unit has stays behind', () => {
  const d = obj('patch').init(), par = (o, l) => ({ ...o.params.find((p) => p.section === 't0' && p.label.toLowerCase() === l), dynamic: undefined, options: undefined });
  writeParam(d, par(obj('patch'), 'cutoff frequency'), 77);
  const both = T.WAVES[0].findIndex((w, i) => X.WAVES[0].indexOf(w) >= 0 && X.WAVES[0].indexOf(w) !== i);
  for (const p of obj('patch').params) if (p.wave === 'number') writeParam(d, { ...p, dynamic: undefined, options: undefined }, both + 1);
  const there = obj('patch', fx).fromCommon(obj('patch').toCommon(d), obj('patch', fx).init()).data;
  assert.equal(readParam(there, par(obj('patch', fx), 'cutoff frequency')), 77);
  assert.deepEqual([...obj('patch').fromCommon(obj('patch', fx).toCommon(there), obj('patch').init()).data], [...d]);
  const mfx = obj('patch').params.find((p) => p.fx === 'mfx');
  writeParam(d, mfx, 80); mfx.after(d, 80); // BIT CRUSHER
  writeParam(d, par(obj('patch'), 'wave group id'), 2);
  const expansion = { ...par(obj('patch'), 'wave group type') };
  writeParam(d, { ...expansion, offset: expansion.offset + obj('patch').params.find((p) => p.section === 't1').offset - obj('patch').params.find((p) => p.section === 't0').offset }, 1);
  const far = obj('patch', fx).fromCommon(obj('patch').toCommon(d), obj('patch', fx).init());
  assert.match(far.report.dropped.join(), /not in the Fantom-X.*An effect the Fantom-X does not have/);
  assert.equal(readParam(far.data, obj('patch', fx).params.find((p) => p.fx === 'mfx')), 0);
});

test('a rhythm group selects the first of its eight patterns', () => {
  const o = obj('system'), d = o.init(), p = (l) => o.params.find((x) => x.label.toLowerCase() === l);
  const [group, pattern] = [p('rhythm pattern group number'), p('rhythm pattern style')], plain = { ...pattern, dynamic: undefined, options: undefined };
  writeParam(d, { ...group, dynamic: undefined, options: undefined }, 29);
  assert.equal(readParam(d, plain), 232);
  writeParam(d, plain, 7);
  d.set([86, 64, 5], 7);
  const last = o.sendAll.build(d, ctx).slice(-2).map((m) => parseDt1(Uint8Array.from(m), T.MODEL)); // a whole send names the pattern and the drum kit again after the group, which chose others
  assert.deepEqual(last.map((m) => [[...m.addr], [...m.data]]), [[[1, 0, 0, 0x23], [0, 7]], [[1, 0, 0, 7], [86, 64, 5]]]);
});

test('Save on the unit sends the save command alone, and says saved when the unit answers again', async () => {
  const sent = [], told = [], collected = (ok) => ({ client: { request: async (bytes, { collect }) => { if (!ok) throw new Error('no answer'); told.push('answer'); collect({ raw: Uint8Array.from(dt1(T.MODEL, 0x10, [2, 0, 0, 0], [0, 4, 0, 0])) }, Uint8Array.from(dt1(T.MODEL, 0x10, [2, 0, 0, 0], [0, 4, 0, 0]))); } } });
  const api = (ok) => ({ ctx, g: collected(ok), send: (m) => sent.push(...m), toast: (_t, kind) => told.push(kind) });
  assert.equal(await obj('system').actions[0].run(api(true)), true);
  assert.deepEqual(told.splice(0), ['info', 'answer', 'good']);
  assert.equal(await obj('system').actions[0].run(api(false)), false);
  assert.deepEqual(told, ['info', 'warn']);
  sent.length = 1;
  assert.deepEqual(sent.map((m) => [...parseDt1(Uint8Array.from(m), T.MODEL).addr, ...parseDt1(Uint8Array.from(m), T.MODEL).data]), [[0x0f, 0, 0x10, 1, 1]]);
});

test('a multisample: each key names two samples; stored, read back, and the lists show the names of the samples', async () => {
  const { g, api } = await connected(connected.quick());
  const o = obj('multi'), a = api('multi'), [set, read] = o.actions;
  assert.equal(await read.run({ ...a, refresh() {}, toast() {} }), true);
  assert.deepEqual([...g.slotNames.sample].map(([k, v]) => [k, v]), [['0:0', 'Demo Loop'], ['0:1', 'Demo Voice'], ['1:71', 'Demo Last']]);
  assert.match(set.label, /range/);
  let d = o.init(), made = null;
  const form = async (_t, fields) => { made = fields; return { l: '1', r: '200', from: '64', to: '60' }; };
  assert.equal(await set.run({ ctx: g.ctx, data: d, form, toast() {}, refresh() {}, g: { setObjectData: (_k, x) => { d = x; } } }), true);
  assert.deepEqual(made[0].options.map((x) => x.label), ['OFF', '0001 Demo Loop', '0002 Demo Voice', '0200 Demo Last']);
  const key = (k) => [...d.slice(12 + 15 * k, 12 + 15 * (k + 1))];
  assert.deepEqual([key(59), key(60), key(64), key(65)], [[0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 127, 64], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 12, 8, 0, 127, 64], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 12, 8, 0, 127, 64], [0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 127, 64]]);
  assert.equal(await set.run({ ctx, data: d, form: async () => ({ l: '257', r: '0', from: '0', to: '1' }), toast() {} }), false); // it has 256 samples
  // the OS never uses gain, level and fine tune of a key: kept, not shown
  assert.deepEqual([...new Set(o.params.filter((p) => p.hidden).map((p) => p.label))].filter((l) => !/^Name/.test(l)), ['Wave group ID', 'Gain', 'Level', 'Fine tune']);
  o.setName(d, 'My Multi');
  a.send(o.slots.store(0, 255, g.ctx, d));
  assert.equal(await o.slots.stored(a, 0, 255, d), true);
  assert.deepEqual([...await o.slots.fetch(a, 0, 255)], [...d]);
  assert.deepEqual([...parseDt1(Uint8Array.from(o.slots.store(0, 255, ctx, d)[0]), T.MODEL).addr], [0x64, 0x7e, 0, 0]);
  assert.match(o.slots.storeQuestion(0, 255), /USER 256.*loses its multisamples at power off/);
  assert.equal(o.slots.play, undefined);
  g.destroy();
});

test('the wave lists of a tone show the names of samples and multisamples', () => {
  const o = obj('patch'), d = o.init(), w = o.params.find((p) => p.section === 't0' && p.wave === 'number'), type = o.params.find((p) => p.section === 't0' && p.wave === 'type');
  const names = { sample: new Map([['0:4', 'Bell']]), multi: new Map([['0:200', 'Keys']]) }, at = (t, c) => { const v = type.options.find(([, s]) => t.test(s))[0]; writeParam(d, type, v); type.after?.(d, v, c); return w.dynamic(d, c, w); };
  assert.equal(at(/^SAMP/, { ...ctx, names }).options[1][1], '0005 Bell');
  assert.equal(at(/^SAMP/, ctx).input, 'number');
  assert.equal(at(/^MSAM/, { ...ctx, names }).options[201][1], '201 Keys');
});

test('voice reserves: 0 to 63 and FULL, at the addresses of the MIDI Implementation', async () => {
  const { default: unit } = await import('../js/devices/defs/roland-juno-ds.js');
  for (const [key, group, at] of [["performance", 16, [33554448, 33554449, 33554450, 33554451, 33554452, 33554453, 33554454, 33554455, 33554456, 33554457, 33554458, 33554459, 33554460, 33554461, 33554462, 33554463]]]) {
    const list = unit.objects.find((o) => o.key === key).params.filter((p) => p.group === 'Voice reserve' && !p.hidden);
    assert.deepEqual(list.map((p) => p.address), at);
    const p = list[0], d = unit.objects.find((o) => o.key === key).init();
    d[p.offset] = 64;
    assert.equal(p.read(d), 64);
    assert.equal(list.length, group);
    assert.deepEqual([p.min, p.max, p.format ? p.format(64) : p.options.find(([v]) => v === 64)[1]], [0, 64, 'FULL']);
  }
});

test('the expansions have the bank numbers and counts of the MIDI Implementation', async () => {
  const { _test: t } = await import('../js/devices/defs/roland-juno-ds.js');
  const total = (kind) => { const n = {}; for (const b of t.BANKS[kind].filter((x) => x.board)) n[b.board] = (n[b.board] ?? 0) + b.count; return n; };
  assert.deepEqual(total('patch'), { EXP01: 361, EXP02: 406, EXP03: 407, EXP04: 50, EXP05: 50, EXP06: 128, EXP07: 100, EXP08: 128, EXP09: 42, EXP10: 449 });
  assert.deepEqual(total('rhythm'), { EXP01: 16, EXP03: 10, EXP06: 12, EXP10: 5 });
  const place = (msb, lsb) => [...t.BANKS.patch, ...t.BANKS.rhythm].find((b) => b.msb === msb && b.lsb === lsb)?.label;
  assert.deepEqual([place(93, 17), place(93, 22), place(93, 26), place(92, 7)], ['EXP01 257-361', 'EXP03 385-407', 'EXP05', 'EXP10']);
});

test('a patch of an expansion that is not in the unit: the unit plays a GM tone instead, and the editor says that it did not load', async () => {
  const { api } = await connected(connected.quick()), s = obj('patch').slots, GM = T.BANKS.patch.find((b) => b.msb === 121 && b.lsb === 0).known;
  const n = T.BANKS.patch.findIndex((b) => b.board === 'EXP01'), a = api('patch'), said = [], names = [];
  for (const i of [0, 5, 127]) await assert.rejects(s.fetch(a, n, i), /did not load EXP01 .*Is this expansion installed\?/);
  await s.scanBank({ ...a, toast: (t) => said.push(t) }, n, (i, x) => names.push(x), null);
  assert.deepEqual([names, said.length], [[], 1]); assert.match(said[0], /Is this expansion installed/);
  assert.equal(obj('patch').name(await s.fetch(a, T.BANKS.patch.findIndex((b) => b.msb === 121 && b.lsb === 0), 5)).trim(), GM[5].trim(), 'the GM tone itself');
});
