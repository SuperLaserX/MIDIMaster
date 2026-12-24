import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import wedge, * as W from '../js/devices/defs/alesis-wedge.js';
import { firmwareFiles, findRecords } from '../js/devices/defs/firmware-presets.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';

const obj = (k) => wedge.objects.find((o) => o.key === k);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const ctx = { channel: 0 };
/** The demo unit's presets: made up. */
const demo = W._test.simulate().state.presets, preset = (n) => Uint8Array.from(demo[n]);

test('Wedge: 28 configurations, starting values and demo programs within their maxima (W1 v1.02 tables)', () => {
  assert.equal(W.ALGORITHMS.length, 28);
  assert.deepEqual(W.ALGORITHMS.slice(0, 4).map((a) => a.name), ['ROOM+CHORUS', 'ROOM+HALL', 'PLATE', 'HALL REVERB']);
  assert.deepEqual([demo.length, W.PRESET_NAMES.length], [128, 128]);
  assert.deepEqual(demo.map(W.nameOf), W.PRESET_NAMES);
  W.ALGORITHMS.forEach((_, c) => assert.deepEqual([W.startProgram(c)[1], W.fitProgram(W.startProgram(c))], [c, 0]));
  for (const d of demo) assert.equal(W.fitProgram(Uint8Array.from(d)), 0, W.nameOf(d));
  assert.equal(W.PRESET_NAMES[0], 'Concert Hall');
  // every parameter in use has a display text for each value 0..max
  for (const a of W.ALGORITHMS) {
    for (let i = 0; i < 24; i++) {
      const p = W.paramInfo(a, i);
      if (p) assert.ok(p.texts.length >= p.max + 1 && p.texts.every((t) => t && !/\?/.test(t)), `${a.name} ${i}`);
    }
  }
});

test('Wedge: program parameters read as the LCD shows them', () => {
  const eff = obj('effect');
  const d = eff.init(); // neutral settings of LARGE HALL
  d[14] = 60; d[17] = 30; d[18] = 60; d[20] = 67;
  const p = (label) => view(eff.params.find((x) => view(x, d).label === label), d);
  assert.equal(W.ALGORITHMS[d[1]].name, 'LARGE HALL');
  const show = (label) => { const q = p(label); return q.options.find((o) => o[0] === readParam(d, q))[1]; };
  assert.equal(show('Decay'), '4.17 s');
  assert.equal(show('LPF'), '963 Hz');
  assert.equal(show('PDly'), '067 ms');
  assert.equal(show('Dens'), '060%');
  assert.equal(show('LDamp'), 'OFF');
  // a two-effect configuration names each effect's parameters after it
  const rc = Uint8Array.from(d);
  rc[1] = 0;
  W.fitProgram(rc);
  const labels = eff.params.map((x) => view(x, rc)).filter((x) => !x.hidden).map((x) => x.label);
  assert.ok(labels.includes('ROOM Decay') && labels.includes('CHORUS CMix'), labels.join());
  // unused bytes of a configuration are hidden
  const nl = Uint8Array.from(d); nl[1] = 6; W.fitProgram(nl);
  assert.equal(eff.params.filter((x) => /^p\d+$/.test(x.key) && !view(x, nl).hidden).length, 8, 'NONLINEAR: two pages');
  // Mod sources and amounts from the Util page routines
  const sys = obj('global');
  const sp = (k) => sys.params.find((x) => x.key === k);
  assert.equal(sp('modX').options[0][1], 'Pitch bend (bnd)');
  assert.equal(sp('modX').options[5][1], 'Controller 001');
  assert.equal(sp('ampX').options[99][1], '00');
  assert.equal(sp('ampX').options[0][1], '-99');
});

test('Wedge: message formats (receiver 194D, transmitters 1B07-1C8B)', () => {
  const d = preset(3);
  const e = W.msg.edit(ctx, d);
  assert.equal(e.length, 70);
  assert.deepEqual(e.slice(0, 7), [0xf0, 0x00, 0x00, 0x0e, 0x15, 0x00, 0x02]);
  assert.deepEqual(Array.from(W.decodeProgram(e, 7)), Array.from(d));
  assert.equal(W.msg.global(ctx, W.initSystem()).length, 19);
  assert.equal(W.msg.table(ctx, W.initSystem()).length, 264);
  assert.equal(W.msg.bank(ctx, Array.from({ length: 128 }, () => d)).length, 7 + 128 * 62 + 1);
  assert.deepEqual(W.msg.param({ channel: 2 }, 20, 5, 0xab), [0xf0, 0, 0, 0x0e, 0x15, 2, 6, 20, 5, 0x0a, 0x0b, 0xf7]);
  assert.match(wedge.describe(Uint8Array.from(W.msg.param(ctx, 20, 0, 50))), /LARGE HALL: Decay = /);
  assert.ok(wedge.isRequest(Uint8Array.from(W.msg.request(ctx, 0x7f))));
});

test('Wedge against its simulator: read, live edit, configuration change, store, user bank and system', async () => {
  const entry = { id: 'alesis-wedge', model: 'Wedge', sysex: '00 00 0E' };
  const t = new LoopbackTransport(entry, wedge);
  const c = new DeviceClient(t, { minGap: 1, timeout: 600 });
  const eff = obj('effect');
  const api = {
    ctx,
    get data() { return eff.init(); },
    send: (out) => { for (const b of (Array.isArray(out[0]) ? out : [out])) c.send(Uint8Array.from(b)); },
    request: async (bytes, match, decode) => decode((await c.request(Uint8Array.from(bytes), { match: (_m, r) => match(r) })).raw, ctx),
  };
  // the W1 v1.02 answers the identity request only with one byte more before F7 (its receiver reads one at 19A0;
  // found by running the firmware in an emulator, tests/alesis-emu.test.js)
  await assert.rejects(c.identity(0x7f, 300));
  const id = (await c.request(Uint8Array.from([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0x00, 0xf7]), { match: (_m, r) => r[3] === 0x06 && r[4] === 0x02, timeout: 400 })).raw;
  assert.deepEqual([...id.slice(5, 16)], [0x00, 0x00, 0x0e, 0x00, 0x00, 0x15, 0x00, 0x01, 0x00, 0x02, 0x00]);

  const data = eff.decode((await c.request(Uint8Array.from(eff.request(ctx)), { match: (_m, r) => eff.match(r) })).raw);
  assert.equal(W.nameOf(data), 'Concert Hall');
  // live edit: Decay (parameter 0) through the definition's own send and after
  const decay = eff.params.find((p) => p.key === 'p0');
  writeParam(data, decay, 77);
  await c.send(Uint8Array.from(decay.send(77, ctx, data)));
  decay.after(data, 77, ctx);
  const mix = eff.params.find((p) => p.key === 'p15');
  writeParam(data, mix, 40);
  await c.send(Uint8Array.from(mix.send(40, ctx, data)));
  mix.after(data, 40, ctx);
  await c.drain();
  const sim = t.sim.state;
  assert.equal(sim.edit[14], 77);
  assert.equal(sim.edit[29], 40);
  assert.equal(sim.edit[0], 15, 'the Wedge moves its edit position to the changed parameter');
  assert.deepEqual(Array.from(sim.edit), Array.from(data));

  // configuration change: the whole program goes out, limited to the new maxima
  const cfg = eff.params.find((p) => p.key === 'config');
  writeParam(data, cfg, 8); // MONO DELAY
  await c.send(Uint8Array.from(cfg.send(8, ctx, data)));
  cfg.after(data, 8, ctx);
  await c.drain();
  assert.equal(sim.edit[1], 8, 'refused if any value were above the MONO DELAY maxima');
  assert.deepEqual(Array.from(sim.edit), Array.from(data));

  // store into user 5, then read the user bank back through the slot browser
  await c.send(Uint8Array.from(eff.slots.store(0, 5, ctx, data)));
  await c.drain();
  const fetched = await eff.slots.fetch(api, 0, 5);
  assert.deepEqual(Array.from(fetched), Array.from(data));
  assert.equal(W.nameOf(await eff.slots.fetch(api, 1, 0)), 'Concert Hall');
  // a preset is recalled on the unit: with PChg On, or through the table (tbL), which is as before afterwards; OFF: an error, nothing changed
  const table = Uint8Array.from(sim.system);
  for (const mode of [1, 2]) { sim.pchg = mode; for (const n of [3, 127]) assert.deepEqual((await eff.slots.fetch(api, 1, n)).slice(1), demo[n].slice(1), `PChg ${mode}, preset ${n}`); }
  await c.drain();
  assert.deepEqual(sim.system, table);
  sim.pchg = 0; const held = Uint8Array.from(sim.edit);
  await assert.rejects(eff.slots.fetch(api, 1, 5), /PChg/); await c.drain(); assert.deepEqual(sim.edit, held);
  await assert.rejects(eff.slots.fetch({ ...api, g: { connected: false } }, 1, 5), /Connect the/);
  sim.pchg = 2;
  const names = [];
  await eff.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names[0], 'User 000');
  assert.equal(names[127], 'User 127');
  assert.deepEqual(eff.slots.recall(1, 33, ctx), [[0xb0, 0, 0], [0xc0, 33]]);

  // system: read, change a level, the table, and the flags
  const sys = obj('global');
  const s = await sys.fetch({ ...api, get data() { return sys.init(); } });
  assert.equal(s[0], 90);
  const lvl = sys.params.find((p) => p.key === 'lvl2');
  writeParam(s, lvl, 64);
  await c.send(Uint8Array.from(lvl.send(64, ctx, s)));
  const t5 = sys.params.find((p) => p.key === 't5');
  writeParam(s, t5, 0x21); // MIDI 005 -> Preset 033
  await c.send(Uint8Array.from(t5.send(0x21, ctx, s)));
  const omni = sys.params.find((p) => p.key === 'omni');
  writeParam(s, omni, 1);
  await c.send(Uint8Array.from(omni.send(1, ctx, s)));
  await c.drain();
  assert.equal(sim.system[2], 64);
  assert.equal(sim.system[W._test.TABLE_AT + 5], 0x21);
  assert.equal(sim.system[8] & 2, 2);
  assert.equal(t5.options[0x21][1], 'Pset 033');
  c.dispose();
});

test('Wedge: complete dump splits into the Head Library items', () => {
  const sim = W._test.simulate();
  const all = sim.handle(Uint8Array.from(W.msg.request(ctx, 0x7f)));
  assert.equal(all.length, 4);
  const items = wedge.libraryItems(all.map((m) => Uint8Array.from(m)), ctx);
  assert.equal(items.filter((i) => i.object === 'effect').length, 129, '128 user programs and the edit buffer');
  assert.equal(items.filter((i) => i.object === 'global').length, 2);
  const one = items.find((i) => i.key === 'u7');
  assert.equal(one.name, 'User 007');
  assert.deepEqual(Array.from(obj('effect').fromSyx(one.msgs)), Array.from(one.data));
  const s = obj('global').fromSyx(all.slice(0, 2).map((m) => Uint8Array.from(m)));
  assert.equal(s[W._test.TABLE_AT + 3], 0x83);
});

test('Wedge programs through the shared model: exact for the Wedge, a matching configuration otherwise', () => {
  const eff = obj('effect');
  for (const n of [0, 40, 60, 91, 127]) {
    const d = preset(n);
    const back = eff.fromCommon(eff.toCommon(d), d);
    assert.deepEqual(Array.from(back.data), Array.from(d), W.nameOf(d));
  }
  const hall = eff.toCommon(W.startProgram(20));
  assert.equal(hall.effects.reverb.type, 'LARGE HALL');
  assert.ok(hall.effects.reverb.time > 0 && hall.effects.reverb.level > 0);
  const valid = (d) => W.ALGORITHMS[d[1]].max.every((m, i) => d[14 + i] <= m);
  const cases = [
    [{ reverb: { type: 'PLATE', time: 0.7, level: 0.5 } }, 'PLATE'],
    [{ reverb: { type: 'Hall 1', time: 0.5, level: 0.4 }, chorus: { type: 'Chorus', rate: 0.3, depth: 0.6, level: 0.5 } }, 'ROOM+CHORUS'],
    [{ reverb: { type: 'Room', level: 0.3 }, delay: { type: 'mono-long', time: 0.2, feedback: 0.4, level: 0.3 } }, 'ROOM+DELAY'],
    [{ delay: { type: 'delay', time: 0.1, feedback: 0.5, level: 0.5 } }, 'MONO DELAY'],
    [{ modulation: { type: 'FLANGER', level: 0.6, rate: 0.2 } }, 'CHRS/FLANGE'],
  ];
  for (const [effects, name] of cases) {
    const r = eff.fromCommon({ model: 1, kind: 'patch', effects });
    assert.equal(W.ALGORITHMS[r.data[1]].name, name);
    assert.ok(valid(r.data), name);
    assert.ok(r.report.approximated.length > 0);
  }
  const dly = eff.fromCommon({ effects: { delay: { time: 0.1, level: 1 } } }).data;
  assert.equal(dly[14] * 100 + dly[15] * 10 + dly[16], 250, 'MONO DELAY 100mS/10mS/1mS digits');
});

const rom = firmware('Alesis/Alesis Wedge (W1 v1.02 2-31-0077 06-30-97) [TMS27C512].zip');
test('the preset names are those of the EPROM', { skip: rom ? false : NO_FIRMWARE }, async () => {
  assert.ok((await firmwareFiles(rom)).some((f) => findRecords(f.bytes, W.PRESET_NAMES.map((n) => n.padEnd(12)), W.SIZE, 2) >= 0));
});
