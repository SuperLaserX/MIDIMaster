// Oberheim OB-X8 (js/devices/defs/oberheim-obx8.js, data oberheim-obx8-data.js generated from its Main OS 2.0.0.1): every
// parameter has one owner, the messages, what the OS does with what it receives (held to the OS in unicorn by
// tools/oberheim/check_obx8.mjs), splits and doubles, the unit's own knobs by NRPN, the translator and the demo unit.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, * as X8 from '../js/devices/defs/oberheim-obx8.js';
import { packMS } from '../js/devices/defs/dsi-common.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const prog = obj('program'), split = obj('split'), shared = obj('shared'), tune = obj('tuning'), glob = obj('global');
const k = (o, offset) => o.params.find((p) => p.offset === offset);
const ctx = { channel: 0 }, { unit } = X8._test;
const HEAD = [0xf0, 0x10, 0x58];
const single = () => Object.assign(unit, { layer: 0, channel: 0, kind: 0 });

test('OB-X8 program: each of the 136 parameters has one place', () => {
  const owners = new Map();
  for (const p of prog.params) owners.set(p.offset, (owners.get(p.offset) || 0) + 1);
  for (const [b, n] of owners) assert.equal(n, 1, `byte ${b}`);
  for (let b = 0; b < X8.PROGRAM_SIZE; b++) assert.ok(owners.has(b) || (b >= 102 && b < 122), `parameter ${b} has no place`);
  assert.deepEqual(k(prog, 5).options.map((o) => o[1]).length, 7);
  for (const p of prog.params.filter((x) => x.group === 'Kept as read')) assert.ok(p.readOnly && p.help);
});

test('OB-X8 messages: program 599 bytes, edit buffer, split, F0 10 58', () => {
  const d = X8.initProgram(), f = X8.programFrame(d, 5, 127);
  assert.equal(f.length, 599);
  assert.deepEqual(f.slice(0, 6), [...HEAD, 0x02, 5, 127]);
  const back = X8.decodeProgram(f);
  assert.deepEqual([back.bank, back.prog, X8.nameOf(back.data)], [5, 127, 'Basic Program']);
  assert.deepEqual(back.data, d);
  assert.ok(!X8.isProgram([0xf0, 0x10, 0x5a, ...f.slice(3)]));
  const g = glob.init(), gf = X8.globalsFrame(g);
  assert.ok(X8.isGlobals(gf));
  assert.deepEqual(X8.decodeGlobals(gf), g);
  const id = (b) => [0xf0, 0x7e, 15, 6, 2, 0x10, b, 1, 0, 0, 2, 0, 0, 0xf7];
  assert.equal(def.describeIdentity(id(0x58)), 'OB-X8 (main OS 2.0.0)');
  assert.equal(def.describeIdentity(id(0x59)), 'OB-X8 Module (main OS 2.0.0)');
  assert.ok(!def.describeIdentity(id(0x5a)));
});

test('OB-X8 receive: a loaded program is brought up to date as the OS does it', () => {
  const l = X8.loadProgram(Object.assign(X8.initProgram(), { 0: 0, 10: 1, 5: 200 }));
  assert.equal(l[0], 3);
  assert.equal(l[10], 0, 'format 0 inverts parameter 10');
  assert.equal(l[5], X8._test.RANGE[5].def);
});

test('OB-X8 Play and Store: the slot that plays is reloaded, and 0B (which stores) is never sent', () => {
  assert.deepEqual(X8.recallProgram(2, 9, { channel: 3 }), [[0xb3, 119, 0], [0xb3, 0x20, 2], [0xc3, 8], [0xc3, 9]]);
  assert.deepEqual(X8.recallSplit(3, 0, ctx), [[0xb0, 119, 3], [0xb0, 0x20, 1], [0xc0, 1], [0xc0, 0]]);
  const d = X8.initProgram();
  assert.deepEqual(prog.slots.store(1, 2, ctx, d), [X8.programFrame(d, 1, 2), X8.editFrame(d, 0)]);
  const s = split.slots.store(2, 7, ctx, X8.initSplit(null, 1, 2));
  assert.deepEqual(s[0].slice(0, 6), [...HEAD, 0x07, 0, 7]);
  assert.equal(X8.decodeSplit(s[0]).data[1], 3, 'a bank of doubles stores a double');
  assert.throws(() => split.slots.store(1, 0, ctx, X8.initSplit()), /two programs/);
  assert.ok(prog.slots.writable(5) && !prog.slots.writable(6) && split.slots.writable(4) && !split.slots.writable(5));
  const all = [];
  for (let b = 0; b < 5; b++) all.push(...X8.recallSplit(b, 4, ctx));
  assert.ok(!all.some((m) => m[0] === 0xf0));
});

test('OB-X8 NRPN: where the upper program\'s changes go', () => {
  const d = X8.initProgram(), p = k(prog, 23);
  const send = (layer, channel, kind) => { Object.assign(unit, { layer, channel, kind }); return prog.sendParam(p, d[23], d, { channel: channel ? channel - 1 : 0 }).slice(0, 2); };
  assert.deepEqual(send(0, 0, 0), [[0xb0, 99, 0], [0xb0, 98, 23]]);
  assert.deepEqual(send(1, 0, 2), [[0xb0, 99, 4], [0xb0, 98, 23]]);
  assert.deepEqual(send(1, 5, 2), [[0xb5, 99, 0], [0xb5, 98, 23]], 'a split on one channel: the next channel');
  assert.deepEqual(send(1, 5, 3), [[0xb4, 99, 4], [0xb4, 98, 23]]);
  single();
});

test('OB-X8: a knob turned on the unit (NRPN) shows on the page', () => {
  single();
  const play = (o, d, msgs) => { let out = d; for (const m of msgs) out = o.receive(m, out) ?? out; return out; };
  const d = X8.initProgram(), c = Object.assign(X8.initProgram(), { 23: 77 });
  assert.equal(play(prog, d, prog.sendParam(k(prog, 23), 77, c, ctx))[23], 77);
  const g = glob.init(); g[2] = 4;
  assert.equal(play(glob, glob.init(), glob.sendParam(k(glob, 2), 4, g, ctx))[2], 4);
  assert.equal(prog.receive([0xb0, 7, 100], d), null);
});

test('OB-X8 published bulk messages become single programs and splits', () => {
  const p = (i) => packMS(X8.setName(X8.initProgram(), `Bulk ${i}`));
  const pad = (b, n) => [...b, ...Array(n - b.length).fill(0)];
  const body = Array.from({ length: 8 }, (_, i) => [0x02, 1, 40 + i, ...pad(p(i), 592)]).flat();
  const bulk = [...HEAD, 0x15, ...body, 0xf7];
  assert.ok(X8.isBulk(bulk));
  const parts = X8.expandBulk(bulk);
  assert.equal(parts.length, 8);
  assert.deepEqual(parts.map((m) => X8.nameOf(X8.decodeProgram(m).data)), Array.from({ length: 8 }, (_, i) => `Bulk ${i}`));
  assert.deepEqual([parts[7][4], parts[7][5]], [1, 47]);
  assert.equal(def.libraryItems([bulk]).length, 8);
});

test('OB-X8 global actions and the unused shared items stay out', () => {
  for (const g of [12, 27, 28, 30, 31, 32, 33, 34]) assert.ok(!k(glob, g), `global ${g}`);
  assert.equal(glob.params.length, 28);
  assert.equal(shared.params.length, 28);
});

test('OB-X8 tunings: slots 1-63, sent twice', () => {
  const t = tune.init(); t[0] = 12;
  const m = tune.sendAll.build(t);
  assert.equal(m.length, 2);
  assert.deepEqual([m[0].length, m[0][5]], [408, 12]);
  assert.deepEqual(m[0], m[1]);
});

test('OB-X8 translator', () => {
  const d = X8.initProgram(), c = prog.toCommon(d);
  assert.deepEqual([c.name, c.osc[0].wave, c.filter.type], ['Basic Program', 'saw', 'lpf']);
  assert.deepEqual(prog.fromCommon(c, X8.initProgram()).data, d);
  const { data: o, report } = prog.fromCommon({ name: 'Square Lead', osc: [{ wave: 'square', coarse: 12 }, { wave: 'saw', level: 0.5 }],
    filter: { type: 'hpf', cutoff: 0.5, resonance: 0.25 }, amp: { env: { attack: 0.1, release: 0.5 } }, voice: { mode: 'mono' } }, X8.initProgram());
  const b = prog.toCommon(o);
  assert.deepEqual([X8.nameOf(o), b.osc[0].wave, b.osc[0].coarse, b.osc[1].wave, b.filter.type, b.voice.mode], ['Square Lead', 'square', 12, 'saw', 'hpf', 'unison']);
  assert.ok(report.mapped.length > 5);
});

test('OB-X8 split translator: exact within the family, key ranges from another model', () => {
  const d = X8.initSplit(null, 1, 2); d[68] = 47; d[99] = 48; d[101] = 24;
  d.set(X8.setName(X8.initProgram(), 'Bass'), 128); d.set(X8.setName(X8.initProgram(), 'Lead'), 264);
  const c = split.toCommon(d);
  assert.deepEqual([c.kind, c.keyMode, c.splitPoint, c.parts.map((p) => [p.name, p.low, p.high, p.transpose])], ['performance', 'split', 48, [['Bass', 0, 47, 0], ['Lead', 48, 127, -12]]]);
  assert.deepEqual(split.fromCommon(c, split.init()).data, d);
  const { data, report } = split.fromCommon({ name: 'Two', parts: [{ low: 60, high: 127, transpose: 12 }, { low: 0, high: 59 }, {}] }, split.init());
  assert.deepEqual([data[1], data[68], data[99], data[69], data[101], split.nameField.get(data).trim()], [2, 59, 60, 36, 48, 'Two']);
  assert.match(report.dropped.join(), /1 more part/);
  const both = split.fromCommon({ parts: [{}, {}] }, split.init()).data;
  assert.deepEqual([both[1], split.toCommon(both).keyMode], [3, 'layer']);
  assert.equal(shared.mainlib, false);
});

test('OB-X8 demo unit answers the requests', () => {
  single();
  const sim = def.simulate(), all = (msgs) => msgs.flatMap((m) => sim.handle(m) ?? []);
  assert.equal(X8.nameOf(X8.decodeProgram(all([X8.requestProgram(3, 4)])[0]).data), 'Basic Program');
  const a = X8.setName(X8.initProgram(), 'Stored'), b = X8.setName(X8.initProgram(), 'Edited');
  all(prog.slots.store(0, 9, ctx, a)); all([X8.editFrame(b, 0)]);
  const now = () => X8.nameOf(X8.decodeProgram(all([X8.requestLayer(0)])[0]).data);
  assert.equal(now(), 'Edited');
  all(X8.recallProgram(0, 9, ctx));
  assert.equal(now(), 'Stored');
  const s = X8.initSplit(null, 1, 3); s.set(split.nameField.set(s, 'Twins'));
  all(split.slots.store(2, 3, ctx, s)); all(X8.recallSplit(2, 3, ctx));
  assert.equal(split.nameField.get(X8.decodeSplit(all([X8.requestSplit()])[0]).data).trim(), 'Twins');
  assert.ok(X8.isGlobals(all([X8.requestGlobals()])[0]));
});
