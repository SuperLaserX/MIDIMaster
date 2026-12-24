import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import lxp, * as L from '../js/devices/defs/lexicon-lxp15.js';
import { NO_FIRMWARE } from './helpers/firmware.js';
import { lexiconRom } from './helpers/lexicon.js';

const V = JSON.parse(fs.readFileSync(new URL('./lexicon-lxp15.vectors.json', import.meta.url), 'utf8'));
/** Register i as the vectors were made with (own() in tools/lexicon/lxp15_fw.py), and setups of our own the editor can show. */
const vec = (i) => {
  const d = new Uint8Array(L.SIZE);
  d[0] = 1 + (i % 5);
  for (let p = 1; p < 27; p++) d[p] = (i + p) % (p === 9 ? 2 : 8);
  for (let k = 0; k < 4; k++) d.set([0x7f, 0, 0x7f, 0, 2, 0, 0], 27 + 7 * k);
  L.setName(d, `OWN ${i + 1}`);
  return d;
};
const START = Uint8Array.from([...vec(0), ...L.SETUP0.slice(L.SIZE)]);
const own = (i) => L.demoPreset(i);
const rom = await lexiconRom('lxp15');
const eff = lxp.objects.find((o) => o.key === 'effect');
const sys = lxp.objects.find((o) => o.key === 'system');
const map = lxp.objects.find((o) => o.key === 'global');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const visible = (obj, d) => obj.params.filter((p) => !(p.hidden || view(p, d).hidden));
const textOf = (p, d) => { const v = view(p, d); const x = readParam(d, v); return v.options ? v.options.find(([o]) => o === x)?.[1] : v.format ? v.format(x) : String(x); };
const hexOf = (a) => Buffer.from(Uint8Array.from(a)).toString('hex');
const item = (a, name) => L.findItem(a, name);
const texts = (it) => Array.from({ length: it.max - it.min + 1 }, (_, i) => L.itemText(it, it.min + i));

test('LXP-15: algorithms, pages and value texts from the v2.00 display routines', () => {
  assert.deepEqual(L.ALGS.map((a) => [a.v, a.name]), [[1, 'Dly/Rvb'], [2, 'Pch/Dly'], [3, 'Gate'], [4, 'Plate'], [5, 'ChorDly']]);
  const p3 = L.ALGS[0].pages.find((p) => p.page === 3);
  assert.deepEqual(p3.names, ['Decay', 'Treble', 'BassMpy', 'Size', 'Diffus']);
  const decay = item(1, 'Decay Time');
  assert.deepEqual([decay.p, decay.min, decay.max, L.itemText(decay, 7), L.itemText(decay, 8), L.itemText(decay, 15)], [12, 0, 15, '1.5s', '1.7s', 'Infinit']);
  const d2 = item(1, 'Delay 2');
  assert.deepEqual([d2.p, d2.form, d2.min, d2.max], [4, 2, 0, 8959]);
  assert.deepEqual([L.itemText(d2, 0), L.itemText(d2, 840), L.itemText(d2, 4743), L.itemText(d2, 5000), L.itemText(d2, 8959)], ['0us', '16.8ms', '94.7ms', '100ms', '179ms']);
  const size = item(1, 'Room Size');
  assert.deepEqual([size.p, size.max, L.itemText(size, 59)], [15, 63, '67Meter']);
  const pan = item(1, 'Wet Pan');
  assert.deepEqual([L.itemText(pan, 0), L.itemText(pan, 63), L.itemText(pan, 126)].map((t) => t.replace(/\s+/g, ' ')), ['100%L', 'Center', '100%R'].map((t) => t));
  // patches: Src (sources), Dest (the algorithm's parameters), Scale 9 bits, Offset signed 14 bits
  const src = item(1, 'Patch Src 1');
  assert.deepEqual([src.p, src.min, src.max, L.valuesOf(src).length, L.valuesOf(src).at(-2)], [27, 0, 127, 79, 77]);
  assert.deepEqual([L.itemText(src, 0), L.itemText(src, 1), L.itemText(src, 77), L.itemText(src, 127)], ['0', 'Mod Whl', 'InLevel', 'Off']);
  const dest = item(1, 'Patch Dest 1');
  assert.deepEqual([dest.p, L.valuesOf(dest).at(-1), L.itemText(dest, 1), L.itemText(dest, 25), L.itemText(dest, 127)], [29, 127, 'Glidely', 'LFO Rat', '-']);
  const off = item(1, 'Offset Pch 1');
  assert.deepEqual([off.p, off.form, off.signed, off.min, off.max], [32, 2, 1, -8192, 8191]);
  assert.equal(L.ALGS.length, 5);
  for (const a of L.ALGS) for (const pg of a.pages) for (const it of pg.items) if (!it.none) {
    assert.ok(it.t != null, `${a.name} page ${pg.page} ${it.name}: no texts`);
    assert.ok(texts(it).every((t) => t != null && t.length), `${a.name} ${it.name}: a value without text`);
  }
});

test('LXP-15: ROM presets, first power-up setup, program map values', () => {
  assert.equal(L.PRESETS.length, 128);
  assert.deepEqual([L.PRESET_NAMES[0], L.PRESET_NAMES[1], L.PRESET_NAMES[127]], ['Large Hall', 'Bright Hall', 'Bypass']);
  assert.equal(L.SETUP0.length, 129);
  assert.deepEqual(Array.from(L.SETUP0.slice(0, L.SIZE)), Array.from(L.startSetup(1, 'DEMO')));
  assert.deepEqual([L.MAPVALS.length, L.MAPVALS[0], L.MAPVALS[127], L.MAPVALS[128], L.MAPVALS[255], L.MAPVALS[256]], [257, 'Reg  1', 'Reg128', 'Pre  1', 'Pre128', 'OFF']);
  const m = new Uint8Array(L.MAP_SIZE);
  L.setMapEntry(m, 2, 129);
  assert.deepEqual([m[4], m[5], L.mapEntry(m, 2), L.mapEntry(m, 3)], [1, 0x10, 129, 256]);
  L.setMapEntry(m, 3, 5);
  assert.deepEqual([m[6], m[7]], [5, 0x20]);
});

test('LXP-15 messages: byte for byte what the firmware sends (emulator vectors)', () => {
  const setup = START;
  assert.equal(hexOf(L.setupDumpMessage(setup)), V.setup);
  assert.equal(hexOf(L.registerMessage(0, vec(0))), V.register0);
  assert.equal(hexOf(L.registerMessage(127, vec(127))), V.register127);
  assert.equal(hexOf(L.mapMessage(new Uint8Array(256))), V.map);
  assert.equal(hexOf(L.paramMessage(12, setup[12])), V.param12);
  assert.equal(hexOf(L.paramMessage(4, setup[4] | (setup[5] << 7), 2)), V.param4w);
  const all = L.allRegistersMessage(L.PRESETS.flatMap((_, i) => Array.from(vec(i))));
  assert.equal(all.length, V.all_len);
  assert.equal(crypto.createHash('sha1').update(Uint8Array.from(all)).digest('hex'), V.all_sha1);
  // parsing
  const r = L.parse(Buffer.from(V.register0, 'hex'));
  assert.deepEqual([r.kind, r.n, r.ok, L.nameOf(r.data)], ['register', 0, true, 'OWN 1']);
  const s = L.parse(Buffer.from(V.setup, 'hex'));
  assert.deepEqual([s.kind, s.count, s.ok], ['setup', 125, true]);
  assert.deepEqual(L.parse(Uint8Array.from(L.requestMessage(L.REQ.register, 9))), { kind: 'request', ch: 0, req: 0x61, arg: 9 });
  assert.deepEqual(L.parse(Uint8Array.from(L.paramMessage(32, -961, 2))), { kind: 'param', ch: 0, p: 32, v: 16384 - 961, form: 2 });
  assert.deepEqual(L.storeMessage(9, 2), [0xf0, 6, 6, 0x62, 0x70, 9, 0xf7]);
  assert.deepEqual(L.loadMessage(9), [0xf0, 6, 6, 0x60, 0x71, 9, 0xf7]);
  assert.equal(lxp.isRequest(Uint8Array.from(L.requestMessage(L.REQ.setup))), true);
  assert.match(lxp.describe(Buffer.from(V.register0, 'hex')), /register 1 "OWN 1" \(Dly\/Rvb\)/);
  // the receiver as the emulator showed it
  assert.equal(V.other_channel, '');
  assert.equal(V.reg_rx_ok, true);
  assert.equal(V.reg_rx_protected_kept, true);
  assert.deepEqual([V.setup_rx_7d, V.setup_rx_81], ['OWN 1       ', 'OWN 1       ']);
});

test('LXP-15 setup editor: parameters per algorithm, values outside the panel have a text', () => {
  const d = own(0);
  const groups = [...new Set(visible(eff, d).map((p) => p.group))];
  assert.deepEqual(groups, ['Algorithm', 'Page 1', 'Page 2', 'Page 3', 'Page 4', 'Page 5', 'Patch 1', 'Patch 2', 'Patch 3', 'Patch 4']);
  assert.equal(textOf(eff.params.find((p) => p.key === 'alg'), d), '1 Dly/Rvb');
  // Room Size of Pch/Dly ends at 33 m; a register may hold more (some ROM presets do): shown while it is there
  const big = L.startSetup(2), room = L.paramOf(2, item(2, 'Room Size').p);
  const n = view(room, big).options.length;
  big[item(2, 'Room Size').p] = 59;
  assert.equal(view(room, big).options.length, n + 1);
  assert.match(textOf(room, big), /not on the panel/);
  let missing = 0;
  for (let i = 0; i < 128; i++) {
    const x = own(i);
    for (const p of visible(eff, x)) if (textOf(p, x) == null) { missing++; if (missing < 5) console.log('no text', i, L.PRESET_NAMES[i], p.label, readParam(x, p)); }
  }
  assert.equal(missing, 0);
  // 14-bit values: low 7 bits first; the signed offset
  const dl = L.paramOf(1, 4);
  const x = Uint8Array.from(d);
  writeParam(x, dl, 5000);
  assert.deepEqual([x[4], x[5], readParam(x, dl)], [5000 & 0x7f, 5000 >> 7, 5000]);
  const off = L.paramOf(1, 32);
  writeParam(x, off, -961);
  assert.deepEqual([x[32], x[33], readParam(x, off)], [(16384 - 961) & 0x7f, (16384 - 961) >> 7, -961]);
  assert.deepEqual(eff.sendParam(dl, 5000, x, { channel: 3 }), [0xf0, 6, 6, 0x53, 4, 5000 & 0x7f, 5000 >> 7, 0xf7]);
  assert.deepEqual(eff.sendParam(L.paramOf(1, 12), 9, x, {}), [0xf0, 6, 6, 0x20, 12, 9, 0xf7]);
  // the whole register as parameter messages, the algorithm first, 14-bit pairs as 5n
  const msgs = L.editMessages(x);
  assert.deepEqual(msgs[0], [0xf0, 6, 6, 0x20, 0, 1, 0xf7]);
  assert.ok(msgs.some((m) => m[3] === 0x50 && m[4] === 4));
  assert.ok(!msgs.some((m) => m[4] === 5));
  // settings and map pages
  assert.ok(sys.params.some((p) => p.label === 'MIDI Channel'));
  assert.equal(map.params.length, 128);
});

test('LXP-15 against its simulator: requests, parameters, dumps, store and load', async () => {
  const t = new LoopbackTransport({ id: 'lexicon-lxp15', model: 'LXP-15', sysex: '06' }, lxp);
  const c = new DeviceClient(t, { minGap: 1, timeout: 800 });
  const sim = t.sim;
  const ask = async (bytes, match) => (await c.request(Uint8Array.from(bytes), { match: (_m, r) => match(r) })).raw;
  // the replies are the firmware's own (vectors)
  sim.state.setup.set(START); sim.state.registers = Array.from({ length: 128 }, (_, i) => vec(i));
  assert.equal(hexOf(await ask(L.requestMessage(L.REQ.setup), (r) => L.parse(r)?.kind === 'setup')), V.setup);
  assert.equal(hexOf(await ask(L.requestMessage(L.REQ.register, 127), (r) => L.parse(r)?.kind === 'register')), V.register127);
  assert.equal(hexOf(await ask(L.requestMessage(L.REQ.param, 12), (r) => L.parse(r)?.kind === 'param')), V.param12);
  // the objects fetch through their requests
  const setupData = eff.decode(await ask(eff.request({}), eff.match));
  assert.equal(L.nameOf(setupData), 'OWN 1');
  // a parameter message changes the active setup
  await c.send(Uint8Array.from(L.paramMessage(4, 1234, 2)));
  await c.drain();
  assert.equal(sim.state.setup[4] | (sim.state.setup[5] << 7), 1234);
  // register dump stored (Memory Protect Off), refused when On
  const d = own(40);
  L.setName(d, 'SENT');
  for (const m of eff.slots.store(0, 7, {}, d)) await c.send(Uint8Array.from(m));
  await c.drain();
  assert.equal(L.nameOf(sim.state.registers[7]), 'SENT');
  sim.state.setup[L.P.memProt] = 1;
  L.setName(d, 'REFUSED');
  for (const m of eff.slots.store(0, 8, {}, d)) await c.send(Uint8Array.from(m));
  await c.drain();
  assert.notEqual(L.nameOf(sim.state.registers[8]), 'REFUSED');
  sim.state.setup[L.P.memProt] = 0;
  // the setup sent as parameter messages, then stored and loaded
  const e = own(90);
  for (const m of L.editMessages(e)) await c.send(Uint8Array.from(m));
  await c.send(Uint8Array.from(L.storeMessage(20)));
  await c.drain();
  assert.deepEqual(Array.from(sim.state.registers[20]), Array.from(e));
  for (const m of eff.slots.recall(0, 7, {})) await c.send(Uint8Array.from(m));
  await c.drain();
  assert.equal(L.nameOf(sim.state.setup), 'SENT');
  for (const m of eff.slots.recall(1, 5, {})) await c.send(Uint8Array.from(m));
  await c.drain();
  assert.equal(L.nameOf(sim.state.setup), L.PRESET_NAMES[5]);
  // a setup dump is not taken (count 7D refused, 81 cannot arrive)
  await c.send(Uint8Array.from(L.setupDumpMessage(own(3))));
  await c.drain();
  assert.equal(L.nameOf(sim.state.setup), L.PRESET_NAMES[5]);
  // program map
  const m = new Uint8Array(256);
  L.setMapEntry(m, 0, 130);
  await c.send(Uint8Array.from(L.mapMessage(m)));
  await c.drain();
  assert.equal(L.mapEntry(sim.state.map, 0), 130);
  // another channel is ignored
  await c.send(Uint8Array.from(L.paramMessage(12, 3, 1, 5)));
  await c.drain();
  assert.notEqual(sim.state.setup[12], 3);
});

test('LXP-15 translator: exact within the family, effects to an algorithm that has them', () => {
  for (let n = 0; n < 128; n += 11) {
    const d = own(n);
    assert.deepEqual(Array.from(eff.fromCommon(eff.toCommon(d), null).data), Array.from(d));
    assert.equal(eff.toCommon(d).kind, 'effect');
  }
  assert.equal(L.pickAlgorithm({ reverb: { type: 'Plate', level: 1 } }), 4);
  assert.equal(L.pickAlgorithm({ chorus: { level: 1 } }), 5);
  assert.equal(L.pickAlgorithm({ modulation: { type: 'PITCH SHIFT' } }), 2);
  assert.equal(L.pickAlgorithm({}), -1);
  const r = eff.fromCommon({ model: 1, kind: 'effect', effects: { reverb: { type: 'Plate', time: 1, level: 0.5 } } }, L.startSetup(1, 'MINE'));
  assert.equal(L.algOf(r.data), 4);
  assert.equal(L.nameOf(r.data), 'MINE');
  const c = eff.toCommon(own(0));
  assert.deepEqual([Object.keys(c.effects).sort(), c.extra.family], [['delay', 'reverb'], 'lexicon-lxp15']);
});

test('LXP-15: what the v2.00 unit does itself (found in the emulator, tools/lexicon/emu) and how the editor follows it', () => {
  // the algorithm and the name are sent live
  const alg = eff.params.find((p) => p.key === 'alg');
  assert.equal(hexOf(eff.sendParam(alg, 3, own(0), {})), 'f0060620000' + '3f7');
  assert.equal(L.nameMessages(own(0)).length, 12);
  // the patch Scale / Offset in the units of the Dest (the unit's display routines 2155 / 2352)
  assert.deepEqual([L.patchText(1, 1, 0, 0), L.patchText(1, 1, 0, 511), L.patchText(1, 127, 0, 0), L.patchText(1, 127, 1, -8192), L.patchText(5, 4, 1, 8191), L.patchText(1, 20, 0, 0)],
    ['-16.4ms', '16.1ms', '-200%', '-202%', '2.06s', '200%L']);
  const scale = eff.params.find((q) => q.lxp?.a === 1 && q.lxp.p === 30);
  const d = own(0); d[29] = 1;
  assert.equal(scale.dynamic(d).format(0), '-16.4ms');
  // the patch edits read the Offset back; receive takes parameter messages
  const src = eff.params.find((q) => q.lxp?.a === 1 && q.lxp.p === 27);
  assert.deepEqual(src.send(5, {}).map(hexOf), ['f00606201b05f7', 'f00606306520f7']);
  assert.equal(eff.receive(Uint8Array.from(L.paramMessage(32, 1000, 2)), own(0))[33], 1000 >> 7);
  // ROM presets are played with Preset (76), another number first; registers are stored after Store into the same register
  assert.deepEqual(eff.slots.recall(1, 6, {}).map(hexOf), ['f00606204c07f7', 'f00606204c06f7']);
  assert.deepEqual(eff.slots.store(0, 9, {}, own(1)).map((m) => hexOf(m).slice(0, 12)), ['f00606607009', 'f00606100943']);
  // pauses the unit needs
  assert.deepEqual([L.gapAfter(Uint8Array.from(L.paramMessage(76, 3))), L.gapAfter(Uint8Array.from(L.paramMessage(0, 2))), L.gapAfter(Uint8Array.from(L.loadMessage(3))), L.gapAfter(Uint8Array.from(L.paramMessage(12, 3)))], [1000, 600, 650, 0]);
  assert.ok(L.gapAfter(Uint8Array.from(L.registerMessage(0, own(0)))) > 40);
  // the global Dest list follows the algorithm; the settings side effects
  assert.equal(L.globalDests(2)[1][1], 'Predely');
  const st = { setup: Uint8Array.from(L.SETUP0), registers: L.PRESETS.map((_, i) => own(i)), map: new Uint8Array(256) };
  L.unitParam(st, 74, 9); assert.deepEqual([st.setup[71], st.setup[72]], [9, 1]);
  L.unitParam(st, 87, 129, 2); assert.deepEqual([st.setup[89], st.setup[90]], [1, 2]);
  L.unitParam(st, 84, 3); L.unitParam(st, 85, 12); assert.equal(st.setup[98 + 3], 12);
  L.unitParam(st, 76, 20); assert.equal(L.nameOf(st.setup), L.PRESET_NAMES[20]);
  // complete dump: all registers, map, setup; the setup goes back as parameter messages, a register dump after Store
  assert.deepEqual(lxp.fullDump.map((s) => s.request), ['All registers', 'Program map', 'Active setup and settings']);
  const back = lxp.rewriteOnSend(Uint8Array.from(L.setupDumpMessage(L.SETUP0)), {});
  assert.ok(back.length > 60 && back.every((m) => L.parse(m)?.kind === 'param'));
  assert.equal(L.parse(back.at(-1)).p, L.P.midiChannel);
  assert.equal(L.parse(lxp.rewriteOnSend(Uint8Array.from(L.registerMessage(4, own(4))), {})[0]).kind, 'store');
});

test('LXP-15 simulator: the global patch and the patch Offset as the unit does them', async () => {
  const sim = lxp.simulate();
  const s = sim.state.setup;
  for (const m of [L.paramMessage(80, 1), L.paramMessage(84, 3), L.paramMessage(85, 9)]) sim.handle(Uint8Array.from(m));
  sim.handle(Uint8Array.from([0xb0, 9, 50]));
  assert.equal(s[3], 50);
  // a patch with a Src and a Dest writes (source - Thresh) x (Scale - 256) / 4 into its Offset
  for (const m of [L.paramMessage(29, 1), L.paramMessage(27, 1), L.paramMessage(28, 10), L.paramMessage(30, 300, 2)]) sim.handle(Uint8Array.from(m));
  const off = (s[32] | (s[33] << 7)) - 16384;
  assert.equal(off, ((0 - 10) * 44) >> 2);
  sim.handle(Uint8Array.from(L.paramMessage(27, 127)));
  assert.equal(s[32] | (s[33] << 7), 0);
});

test('LXP-15: registry, catalog and doc', () => {
  assert.ok(fs.readFileSync('z:/MIDIMaster/js/devices/registry.js', 'utf8').includes("'lexicon-lxp15'"));
  assert.ok(fs.readFileSync('z:/MIDIMaster/js/devices/catalog-data.js', 'utf8').includes('"id": "lexicon-lxp15"'));
  const doc = fs.readFileSync('z:/MIDIMaster/docs/devices/lexicon-lxp15.md', 'utf8');
  assert.match(doc, /not checked on hardware/i);
  const items = lxp.libraryItems([Buffer.from(V.register0, 'hex'), Buffer.from(V.setup, 'hex'), Buffer.from(V.map, 'hex')]);
  assert.deepEqual(items.map((i) => i.object), ['effect', 'effect', 'system', 'global']);
});

test('LXP-15: a ROM preset is read from the unit once and kept', async () => {
  const sim = lxp.simulate(); let sent = [];
  const h = (m) => sim.handle(Uint8Array.from(m)) ?? [];
  const api = { ctx: { channel: 0 }, send: (list) => { for (const m of list) { sent.push(m); h(m); } }, request: async (bytes, match, decode) => decode(h(bytes).find(match)) };
  L.kept.clear();
  try {
    for (const i of [0, 21, 127]) assert.deepEqual(await eff.slots.fetch(api, 1, i), own(i));
    sent = [];
    await eff.slots.fetch(api, 1, 21); assert.equal(sent.length, 0);
    await assert.rejects(eff.slots.fetch({ ...api, g: { connected: false } }, 1, 7), /Connect the LXP-15 first/);
    await assert.rejects(eff.slots.fetch({ ...api, send() {} }, 1, 7), /not preset 8/);
    // Preset on the Settings page: the unit loads it, the setup is read back
    const p = sys.params.find((x) => x.key === 's76');
    assert.deepEqual(p.send(4, {}).map((m) => L.parse(m).kind), ['param', 'request']);
  } finally { L.kept.clear(); }
});

test('LXP-15: every value of the ROM presets has a text', { skip: !rom && NO_FIRMWARE }, () => {
  for (let i = 0; i < 128; i++) {
    const x = rom(i);
    assert.deepEqual([L.nameOf(x), x[0]], L.PRESETS[i]);
    for (const p of visible(eff, x)) assert.ok(textOf(p, x) != null, `${L.PRESET_NAMES[i]} ${p.label}`);
  }
});
