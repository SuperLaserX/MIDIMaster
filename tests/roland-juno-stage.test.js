// The Roland JUNO-STAGE editor with its simulator: tests/helpers/fantom-sim.js, and what only this unit has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import fx, { _test as X } from '../js/devices/defs/roland-fantom-x.js';
import def, { _test as T } from '../js/devices/defs/roland-juno-stage.js';
import { fantomSim } from './helpers/fantom-sim.js';

fantomSim({
  id: 'roland-juno-stage', model: 'JUNO-STAGE', def, T, mfx: 80,
  names: { patchA2: T.BANKS.patch.find((b) => b.msb === 87 && b.lsb === 64).known[1], performance1: T.BANKS.performance.find((b) => b.lsb === 64).known[0] },
  banks: { a: 'PRST 1-128', b: 'PRST 129-256', gm: 'GM', gmKit: T.BANKS.rhythm.find((b) => b.msb === 120).known[8], perf: 'PRST', card: null },
  refused: /^Nothing was stored: /,
});
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const plain = (p) => ({ ...p, dynamic: undefined, options: undefined });
const par = (o, l) => plain(o.params.find((p) => p.section === 't0' && p.label.toLowerCase() === l));

test('its banks are those of its display: USER, PRST (the patches count through) and GM', () => {
  const presets = (kind) => T.BANKS[kind].filter((b) => b.label.startsWith('PRST'));
  assert.deepEqual(['patch', 'rhythm', 'performance'].map((k) => presets(k).reduce((n, b) => n + b.count, 0)), [1027, 32, 64]);
  assert.equal(presets('patch').at(-1).label, 'PRST 1025-1027');
  assert.deepEqual(['patch', 'rhythm', 'performance', 'arp', 'group', 'pattern', 'chord'].map((k) => { const s = obj(k).slots; let n = 0; for (let b = 0; s.writable(b) !== false && s.count(b); b++) n += s.count(b); return n; }), [256, 32, 64, 128, 32, 256, 64]);
  assert.equal(obj('vocal'), undefined);
});

test('a patch goes to the Fantom-X and back; the built-in piano board stays behind', () => {
  const o = obj('patch'), onX = obj('patch', fx), d = o.init();
  writeParam(d, par(o, 'cutoff frequency'), 77);
  const both = T.WAVES[0].findIndex((w, i) => X.WAVES[0].indexOf(w) >= 0 && X.WAVES[0].indexOf(w) !== i);
  for (const p of o.params) if (p.wave === 'number') writeParam(d, plain(p), both + 1);
  const there = onX.fromCommon(o.toCommon(d), onX.init()).data;
  assert.equal(readParam(there, par(onX, 'cutoff frequency')), 77);
  assert.deepEqual([...o.fromCommon(onX.toCommon(there), o.init()).data], [...d]);
  const id = par(o, 'wave group id'), type = par(o, 'wave group type');
  writeParam(d, type, 1); writeParam(d, id, 7); // an SRX board both can have
  assert.deepEqual(['wave group id', 'wave group type'].map((l) => readParam(onX.fromCommon(o.toCommon(d), onX.init()).data, par(onX, l))), [7, 1]);
  writeParam(d, id, 47);
  const far = onX.fromCommon(o.toCommon(d), onX.init());
  assert.notEqual(readParam(far.data, par(onX, 'wave group id')), 47);
  assert.ok(far.report.dropped.length);
});

test('a rhythm group makes the unit choose a pattern and a rhythm set: those of the editor follow it', () => {
  const o = obj('system'), d = o.init(), p = (re) => o.params.find((x) => re.test(x.label));
  writeParam(d, plain(p(/^Rhythm pattern style$/i)), 201);
  const sent = (msgs) => msgs.map((m) => { const { addr, data } = parseDt1(Uint8Array.from(m), T.MODEL); return [addr[3], ...data]; });
  assert.deepEqual(sent(p(/^Rhythm pattern group number$/i).send(4, ctx, d)).map((m) => m[0]), [0x26, 0x22, 0x23, 7]);
  d.set([86, 64, 5], 7); // the rhythm part's set
  assert.deepEqual(sent(o.sendAll.build(d, ctx)).slice(-2), [[0x23, 12, 9], [7, 86, 64, 5]]);
  const perf = obj('performance'), all = perf.init(), group = perf.params.find((x) => /^Rhythm pattern group number$/i.test(x.label));
  writeParam(all, plain(group), 4);
  assert.deepEqual(sent(group.send(4, ctx, all)), [[27, 4], [4, 86, 64, 0]]); // part 10
  assert.deepEqual(sent(perf.sendAll.build(all, ctx)).at(-1), [4, 86, 64, 0]);
  const pad = perf.params.find((x) => x.address === group.address + 8); // Pad Transmit Channel: reserved here, and the OS still looks at it
  all[pad.offset] = 4;
  assert.deepEqual(parseDt1(Uint8Array.from(group.send(4, ctx, all)[1]), T.MODEL).addr.join(), [0x10, 0, 0x24, 4].join());
  const loaded = { ...ctx, loaded: new Set(['system']), data: { system: d } };
  assert.deepEqual(sent(obj('group').slots.recall(1, 6, loaded)).at(-1), [7, 86, 64, 5]);
});

test('zones: program numbers count from 1, as on the display', () => {
  const p = obj('performance').params.find((x) => x.block === 'zone' && /program number/i.test(x.label));
  assert.deepEqual([p.options[0], p.options[127], p.options[128]], [[0, '1'], [127, '128'], [128, 'NO-SEND']]);
});

test('voice reserves: 0 to 63 and FULL, at the addresses of the MIDI Implementation', async () => {
  const { default: unit } = await import('../js/devices/defs/roland-juno-stage.js');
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
