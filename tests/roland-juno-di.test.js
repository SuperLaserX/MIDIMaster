// The Roland Juno-Di editor with its simulator: tests/helpers/fantom-sim.js, and what only this unit has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import def, { _test as T } from '../js/devices/defs/roland-juno-di.js';
import { fantomSim } from './helpers/fantom-sim.js';
import ds from '../js/devices/defs/roland-juno-ds.js';
import stage, { _test as S } from '../js/devices/defs/roland-juno-stage.js';

fantomSim({
  id: 'roland-juno-di', model: 'Juno-Di', def, T, mfx: 80,
  names: { patchA2: T.BANKS.patch.find((b) => b.msb === 87 && b.lsb === 64).known[1], performance1: T.BANKS.performance.find((b) => b.lsb === 64).known[0] },
  banks: { a: 'PRST 1-128', b: 'PRST 129-256', user: 'USER', gm: 'GM', gmKit: T.BANKS.rhythm.find((b) => b.msb === 120).known[8], perf: 'PRST', card: null },
  refused: /^Nothing was stored: /,
});
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const plain = (p) => ({ ...p, dynamic: undefined, options: undefined });
const par = (o, l) => plain(o.params.find((p) => p.section === 't0' && p.label.toLowerCase() === l));

test('its banks are those of its display: USER, PRST (the patches count through) and GM', () => {
  const presets = (kind) => T.BANKS[kind].filter((b) => b.label.startsWith('PRST'));
  assert.deepEqual(['patch', 'rhythm', 'performance'].map((k) => presets(k).reduce((n, b) => n + b.count, 0)), [1082, 20, 64]);
  assert.equal(presets('patch').at(-1).label, 'PRST 1025-1082');
  assert.deepEqual(['patch', 'rhythm', 'performance'].map((k) => { const s = obj(k).slots; let n = 0; for (let b = 0; s.writable(b) !== false && s.count(b); b++) n += s.count(b); return n; }), [128, 8, 64]);
  for (const [k, n] of [['arp', 128], ['group', 24], ['pattern', 256]]) { const s = obj(k).slots; assert.deepEqual([s.count(0), s.store, s.writable(0)], [n, undefined, false], k); }
  for (const k of ['vocal', 'chord']) assert.equal(obj(k), undefined);
});

test('a rhythm group makes the unit choose a pattern and a rhythm set: those of the editor follow it', () => {
  const o = obj('system'), d = o.init(), p = (re) => o.params.find((x) => re.test(x.label));
  writeParam(d, plain(p(/^Rhythm pattern style$/i)), 201);
  const sent = (msgs) => msgs.map((m) => { const { addr, data } = parseDt1(Uint8Array.from(m), T.MODEL); return [addr[3], ...data]; });
  assert.deepEqual(sent(p(/^Rhythm pattern group number$/i).send(4, ctx, d)).map((m) => m[0]), [0x26, 0x23, 7]);
  d.set([86, 64, 5], 7); // the rhythm part's set
  assert.deepEqual(sent(o.sendAll.build(d, ctx)).slice(-2), [[0x23, 12, 9], [7, 86, 64, 5]]);
  const loaded = { ...ctx, loaded: new Set(['system']), data: { system: d } };
  assert.deepEqual(sent(obj('group').slots.recall(1, 6, loaded)).at(-1), [7, 86, 64, 5]);
});

test('the Juno-Di and the JUNO-DS have one model ID and one family number: the identity reply tells them apart', () => {
  const reply = (...b) => Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x3a, 2, ...b, 0, 3, 0, 0, 0xf7]);
  assert.deepEqual([def, ds].map((d) => [d.identity(reply(0, 0)), d.identity(reply(2, 0))]), [[true, false], [false, true]]);
});

test('a patch goes to the JUNO-STAGE and back; waves go by their names, a wave only this unit has stays behind', () => {
  const o = obj('patch'), there = obj('patch', stage), d = o.init();
  writeParam(d, par(o, 'cutoff frequency'), 77);
  const both = T.WAVES[0].findIndex((w, i) => i && S.WAVES[0].indexOf(w) >= 0 && S.WAVES[0].indexOf(w) !== i);
  for (const p of o.params) if (p.wave === 'number') writeParam(d, plain(p), both + 1);
  const far = there.fromCommon(o.toCommon(d), there.init()).data;
  assert.equal(readParam(far, par(there, 'cutoff frequency')), 77);
  const wave = there.params.find((p) => p.wave === 'number' && p.section === 't0');
  assert.equal(S.WAVES[0][readParam(far, plain(wave)) - 1], T.WAVES[0][both]);
  assert.deepEqual([...o.fromCommon(there.toCommon(far), o.init()).data], [...d]);
});
