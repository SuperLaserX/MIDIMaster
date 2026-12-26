// The H3500's "Tiliqua mode": the unit sends no MIDI back, so nothing waits for it, and the user presets live on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import h3500 from '../js/devices/defs/eventide-h3500.js';
import h3000 from '../js/devices/defs/eventide-h3000.js';
import * as F from '../js/devices/defs/eventide-h3000-format.js';
import { recordsOf, nameOf } from '../js/devices/defs/eventide-h3000-def.js';
import { OPTION, KEPT } from '../js/devices/defs/eventide-h3500-tiliqua.js';
import { canFetch, canScan, bankNames } from '../js/devices/generic/objects.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const only = h3500.variant({ tiliqua: true }), T = h3500._test, [program, presets, map, levels] = only.objects;
const ctx = (o = {}) => ({ deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set(), ...o });
const slotOf = (n) => T.own.indexOf(n), slots = program.slots;
const named = (a, t) => program.setName(T.wide(T.startOf(a)), t);

test('Tiliqua mode: a switch of the H3500 only, off at first; the usual editor stays as it was', () => {
  assert.equal(OPTION.default, false);
  assert.equal(h3500.variant({}), null);
  assert.equal(h3000.variant, undefined);
  assert.equal(h3000.connectOptions, undefined);
  assert.ok(h3500.objects.slice(0, 3).every(canFetch) && h3500.panelDump && h3500.status);
});

test('Tiliqua mode: nothing needs data of the unit', () => {
  assert.ok(only.sendOnly);
  for (const o of only.objects) assert.ok(!canFetch(o) && !o.receive && !o.autoLoad, o.key);
  for (const [bank] of slots.banks) assert.equal(canScan(program, bank, ctx()), false);
  assert.ok(!fullDumpSteps(only) && !only.panelDump && !only.completeDump && !only.status && !only.requests);
  const texts = [only.coverage, ...only.midiNotes, ...only.objects.map((o) => o.note), ...slots.banks.map(([b]) => slots.note(b, ctx())), ...only.unitSetup.flatMap(Object.values)].join(' ');
  assert.doesNotMatch(texts, /Get from device|Read names|DumpEdit|Dump Pre|Dump Map|Dumps\b/);
});

test('Tiliqua mode: every setting and Send go out as before', () => {
  assert.equal(program.params, h3500.objects[0].params);
  assert.equal(program.sendAll, h3500.objects[0].sendAll);
  assert.equal(levels.params, h3500.objects[3].params);
  assert.equal(only.skipOnSend, h3500.skipOnSend);
  assert.equal(only.gapAfter, h3500.gapAfter);
});

test('Tiliqua mode: a Store sends all presets kept here with the new one, and the list shows them', async () => {
  const c = ctx(), names = () => bankNames({ ctx: c, slotNames: {} }, program, 0);
  assert.match(slots.storeQuestion(0, slotOf(0), c, named(107, 'ONE')), /replaces all user presets .* the 1 user preset .* is lost/);
  const first = slots.store(0, slotOf(0), c, named(107, 'ONE'));
  const all = slots.store(0, slotOf(5), c, named(109, 'TWO'));
  for (const m of [...first, ...all]) assert.equal(only.skipOnSend(m), null);
  assert.deepEqual(F.parse(all[0]).records.slice(1, -1).map((r) => F.numberOf((r[0] << 8) | r[1])), [0, 5]);
  assert.equal(names().get(slotOf(0)).trim(), 'ONE'); assert.equal(names().get(slotOf(5)).trim(), 'TWO'); assert.equal(names().get(slotOf(6)), '');
  assert.match(slots.storeQuestion(0, slotOf(5), c, named(107, 'X')), /replaces preset 5 "TWO"/);
  const sent = [], d = await slots.fetch({ ctx: c, send: (m) => sent.push(...m) }, 0, slotOf(5));
  assert.equal(nameOf(d), 'TWO'); assert.equal(F.parse(sent[0]).kind, 'current');
  assert.match(slots.cannotRead(0, slotOf(6), c), /no preset/); assert.equal(slots.cannotRead(0, slotOf(5), c), null);
  assert.match(presets.sendAll.question(c), /with the 2 user presets on this page/);
  assert.ok(map.params[0].dynamic(map.init(), c).options.some(([, t]) => /TWO/.test(String(t))));
});

test('Tiliqua mode: factory presets: all can be played, those that start an algorithm can be edited', async () => {
  const n = slots.count(1); let edit = 0;
  for (let i = 0; i < n; i++) {
    const at = T.at(1, i), why = slots.cannotRead(1, i, ctx()); assert.ok(slots.recall(1, i, ctx()).length);
    if (T.M.algs.includes(at)) { assert.equal(why, null); edit++; } else assert.match(why, /sends nothing back/);
  }
  assert.equal(edit, T.M.algs.length); assert.equal(slots.readable(1), true); assert.equal(slots.readable(slots.banks.at(-1)[0]), false);
  await assert.rejects(slots.fetch({ ctx: ctx(), send() { throw new Error('sent'); } }, slots.banks.at(-1)[0], 0), /only in the H3500/);
});

test('Tiliqua mode: the user presets are kept with the settings of the device and are back when it opens', () => {
  const open = (value) => {
    const on = {}, g = { objectData: {}, offs: [], host: { device: { value, update(x) { Object.assign(value, x); } } }, on: (k, f) => { on[k] = f; return () => {}; }, setObjectData(k, d) { this.objectData[k] = d; on.object?.(k); } };
    only.opened(g); return g;
  };
  const value = {}, g = open(value), c = ctx({ data: g.objectData });
  slots.store(0, slotOf(3), c, named(101, 'KEPT')); assert.ok(value[KEPT]);
  g.offs.forEach((f) => f());
  const again = open(value); assert.equal(recordsOf(again.objectData.presets).length, 1); again.offs.forEach((f) => f());
  const bad = open({ [KEPT]: 'zzz' }); assert.equal(bad.objectData.presets, undefined); bad.offs.forEach((f) => f());
});

test('a unit that sends nothing back: only its output is opened, whatever inputs there are', async () => {
  const { MidiTransport } = await import('../js/core/midi/transport.js');
  const port = (id, name) => ({ id, name, open: async () => {}, addEventListener() {}, removeEventListener() {} });
  const t = new MidiTransport(); let opened = null;
  t.ports = () => ({ inputs: [port('i', 'Other MIDI')], outputs: [port('o', 'Synth'), port('p', 'Tiliqua MIDI')] }); t.open = (i, o) => { opened = [i, o]; };
  assert.equal(t.autoSelect({ input: 'Other MIDI', output: 'Synth', outputOnly: true }).input, null); assert.deepEqual(opened, [undefined, 'o']);
  t.autoSelect({ outputOnly: true }); assert.deepEqual(opened, [undefined, 'p']);
  t.autoSelect({ input: 'Other MIDI', output: 'Synth' }); assert.deepEqual(opened, ['i', 'o']);
});
