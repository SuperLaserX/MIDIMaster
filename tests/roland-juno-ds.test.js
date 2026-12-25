// The Roland JUNO-DS editor with its simulator: tests/helpers/fantom-sim.js, and what only this unit has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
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

test('Save on the unit sends the save command alone', () => {
  const sent = [];
  obj('system').actions[0].run({ ctx, send: (m) => sent.push(...m), toast: () => {} });
  assert.deepEqual(sent.map((m) => [...parseDt1(Uint8Array.from(m), T.MODEL).addr, ...parseDt1(Uint8Array.from(m), T.MODEL).data]), [[0x0f, 0, 0x10, 1, 1]]);
});
