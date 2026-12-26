// The Measure speed card's fallbacks for editors without an edit buffer the standard test can use (queue row 65,
// js/devices/generic/speedtest.js, def.speedTest): a declared safe target (changes read back and put back), whole
// writes, a user slot (kept and put back, also after a test cut short) and requests only; which editor uses which; the
// Branch Library's send pace from a measured intake.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';

import { loadDef, getDevice } from '../js/devices/registry.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { parseDt1, addrToInt, dt1Chunks, intToAddr } from '../js/core/midi/roland.js';
import { measureSpeed, speedPlan, speedObject, speedSummary, sendPaceBps, putBackBackup, pendingBackup, planTitle } from '../js/devices/generic/speedtest.js';

const host = () => ({
  demo: true, transport: null, useTransport(tr) { this.transport = tr; },
  settings: { on: () => () => {}, value: { midi: { sysexGap: 150, replyTimeout: 1500, bytesPerSecond: 2900 } } },
  device: { value: {}, update(v) { Object.assign(this.value, v); } },
  setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
});

/** A device module on the definition's simulator (demo transport), connected and done with its connect-time reads. */
async function demo(id) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const def = await loadDef(id);
  const h = host();
  const g = new GenericContext(h, getDevice(id), def);
  g.renderStatus = () => {};
  // connect() returns before its identity request and connect-time reads: wait for those (a JV-2080's board search
  // puts its temporary patch back at the end)
  const loaded = new Promise((r) => { const off = g.on('standard-loaded', () => { off(); r(); }); setTimeout(r, 20000); });
  await g.connect();
  await loaded;
  return { g, h, def, sim: g.transport.sim };
}

// ------------------------------------------------------------------ which editor uses which method
const EXPECTED = {
  'roland-vsynth-xt': 'target', 'roland-vsynth-xt-vc1': 'target', 'roland-vsynth-xt-vc2': 'target', 'roland-jv2080': 'target',
  'roland-jp8080': 'target', 'roland-jp8000': 'target', 'oberheim-matrix1000': 'target', 'sequential-fourm': 'whole',
  'korg-m1': 'whole', 'korg-m1r': 'whole', 'korg-microkorg': 'whole', 'korg-microkorg-s': 'whole', 'korg-microkorg-2': 'whole',
  'novation-supernova': 'whole', 'novation-supernova2': 'whole', 'novation-nova': 'whole', 'novation-nova2': 'whole',
  'sequential-sixtrak': 'slot', 'sequential-max': 'slot', 'sequential-multitrak': 'slot', 'sequential-prophet600': 'slot',
  'sequential-prophet5': 'slot', 'sequential-prophetvs': 'slot', 'sequential-prophett8': 'slot',
  'dreadbox-typhon': 'read',
  // nothing the test can use: no request at all (DX7, DX9), a preset read that loads it and reads every preset (Nymphes),
  // a dump started on the unit (GliGli, Tempest sound), requests that select what they ask for (Prophet 2000 / 2002)
  'yamaha-dx7': null, 'yamaha-dx9': null, 'dreadbox-nymphes': null, 'sequential-prophet600-gligli': null, 'sequential-tempest': null,
  'sequential-prophet2000': null, 'sequential-prophet2002': null,
  // editors with an edit buffer keep the standard test
  'access-virus-ti2': 'edit', 'korg-ms2000': 'edit', 'roland-tr-8s': 'edit', 'yamaha-ex5': 'edit', 'roland-system8': 'edit',
};

test('speed test plans: each editor its method, the edit buffer first', async () => {
  for (const [id, method] of Object.entries(EXPECTED)) {
    const plan = speedPlan(await loadDef(id));
    assert.equal(plan?.method ?? null, method, id);
    if (plan) assert.ok(planTitle(plan).length > 20, `${id}: the button says what it does`);
  }
});

testByDefs(import.meta.url, 'def.speedTest: every declaration names what the definition has', async (t, DEF_IDS) => {
  const redundant = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    const st = def.speedTest;
    if (!st) continue;
    if (speedObject(def)) { redundant.push(id); continue; }
    const obj = (key) => def.objects.find((o) => o.key === key);
    if (st.target) {
      const o = obj(st.target.object);
      assert.ok(o, `${id}: target object ${st.target.object}`);
      assert.ok(st.target.read || o.fetch || o.request, `${id}: the target can be read`);
      assert.ok(st.target.write || o.sendAll, `${id}: the target can be written back`);
      assert.ok(!o.notLive, `${id}: a target is not memory`);
    }
    if (st.slot) {
      const o = obj(st.slot.object);
      assert.ok(o?.slots?.fetch && (o.slots.store || st.slot.write), `${id}: the slot is read and written`);
      assert.notEqual(o.slots.writable?.(st.slot.bank, {}), false, `${id}: a writable slot`);
      const count = typeof o.slots.count === 'function' ? o.slots.count(st.slot.bank) : o.slots.count;
      assert.ok(st.slot.index >= 0 && st.slot.index < count, `${id}: the slot exists`);
    }
    if (st.read && st.read !== true && st.read.probe) assert.equal(typeof st.read.probe.match, 'function', `${id}: probe match`);
  }
  assert.deepEqual(redundant, [], 'declared, but the standard test already works');
});

test('def.speedTest.only: the MV-1 is measured by reading, never by writing into the loaded project', async () => {
  const def = await loadDef('roland-mv1');
  assert.equal(speedPlan(def).method, 'read');
  assert.equal(speedPlan({ ...def, speedTest: null }).method, 'edit', 'the edit method would have been chosen without it');
});

// ------------------------------------------------------------------ a declared target on simulators
test('safe target (JV-2080 temporary patch): changes read back, put back byte for byte', async () => {
  const { g, sim } = await demo('roland-jv2080');
  const before = new Map(sim.mem);
  const r = await measureSpeed(g);
  assert.equal(r.method, 'target');
  assert.equal(r.sendGap, 0);
  assert.equal(r.bulkGap, 0);
  assert.equal(r.restored, true);
  assert.deepEqual(r.diff, []);
  for (const [a, v] of before) assert.equal(sim.mem.get(a), v, `byte at ${a.toString(16)}`);
  g.destroy();
});

/** A Roland unit stand-in (the V-Synth XT engines have no simulator): memory for one model (RQ1 answered in DT1s of 128
 *  bytes, DT1 stored), alen-byte addresses, an identity reply. */
function fakeRoland(model, alen, seed) {
  const m = model.length;
  const tr = Object.assign(new Emitter(), { mem: new Map(seed), input: { name: 'XT' }, output: { name: 'XT' }, writes: 0 });
  tr.send = (bytes, at) => {
    const go = () => {
      const d = Array.from(bytes);
      if (d[1] === 0x7e && d[3] === 0x06) { setTimeout(() => tr.emit('sysex', Uint8Array.from([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0, 0, 1, 0, 0, 0, 0xf7])), 2); return; }
      if (d[1] !== 0x41 || model.some((x, i) => d[3 + i] !== x)) return;
      const cmd = d[3 + m];
      if (cmd === 0x12) { const p = parseDt1(Uint8Array.from(d), model, alen); const a = addrToInt(p.addr); p.data.forEach((b, i) => tr.mem.set(a + i, b)); tr.writes++; return; }
      if (cmd === 0x11) {
        const a = addrToInt(d.slice(4 + m, 4 + m + alen));
        const size = Math.min(addrToInt(d.slice(4 + m + alen, 4 + m + 2 * alen)), 1024);
        const out = dt1Chunks(model, 0x10, intToAddr(a, alen), Array.from({ length: size }, (_, i) => tr.mem.get(a + i) ?? 0));
        out.forEach((x, i) => setTimeout(() => tr.emit('sysex', Uint8Array.from(x)), 2 + i));
      }
    };
    const wait = at === undefined ? 0 : at - performance.now();
    if (wait > 1) setTimeout(go, wait); else go();
  };
  return tr;
}

/** Measure an XT engine on its stand-in seeded with `seed`; the memory must read back as seeded. */
async function measureOnFake(id, model, alen, seed) {
  const def = await loadDef(id);
  const transport = fakeRoland(model, alen, seed);
  const client = new DeviceClient(transport, { minGap: 0, timeout: 800, deviceId: 0x10 });
  const g = {
    def, entry: { model: id }, client, transport, connected: true, objectData: {}, loadedKeys: new Set(), identityReply: [0xf0],
    host: host(), get ctx() { return { deviceId: 0x10, channel: 0, data: this.objectData }; }, setObjectData(k, x) { this.objectData[k] = x; }, can: () => true,
  };
  const r = await measureSpeed(g);
  assert.equal(r.method, 'target', id);
  assert.equal(r.sendGap, 0, id);
  assert.equal(r.restored, true, id);
  assert.deepEqual(r.diff, [], id);
  assert.ok(transport.writes > 20, `${id}: changes went out`);
  for (const [a, v] of seed) assert.equal(transport.mem.get(a), v, `${id}: byte at ${a.toString(16)}`);
  return r;
}

test('safe target (V-Synth XT temporary patch common block): read alone, changed by DT1, put back', async () => {
  const { _test } = await import('../js/devices/defs/roland-vsynthxt.js');
  const seed = new Map();
  const d = _test.defaults(_test.patchBuilt);
  for (const part of _test.patchBuilt.parts) for (let i = 0; i < part.size; i++) seed.set(_test.PATCH + part.at + i, d[part.offset + i]);
  const r = await measureOnFake('roland-vsynth-xt', [0x00, 0x53], 4, seed);
  assert.equal(r.object, 'Temporary patch (common)');
  // the reply speed from the whole patch (read when the XT connects anyway), not the 114-byte block alone
  assert.ok(r.bytes > 5000, `reply speed timed on ${r.bytes} bytes`);
});

test('safe target (VC-1 and VC-2 temporary patches)', async () => {
  const vc1 = await loadDef('roland-vsynth-xt-vc1');
  const init1 = vc1.objects.find((o) => o.key === 'patch').init();
  await measureOnFake('roland-vsynth-xt-vc1', [0x14], 3, new Map(Array.from(init1, (v, i) => [i, v])));
  const { patchBuilt, PATCH } = await import('../js/devices/defs/roland-vsynthxt-vc2.js');
  const vc2 = await loadDef('roland-vsynth-xt-vc2');
  const init2 = vc2.objects.find((o) => o.key === 'patch').init();
  const seed = new Map();
  for (const part of patchBuilt.parts) for (let i = 0; i < part.size; i++) seed.set(PATCH + part.at + i, init2[part.offset + i]);
  await measureOnFake('roland-vsynth-xt-vc2', [0x00, 0x00, 0x0d], 4, seed);
});

// ------------------------------------------------------------------ whole writes
test('whole writes (M1 program edit buffer): back to back, read back, put back', async () => {
  const { g, sim } = await demo('korg-m1');
  const before = Uint8Array.from(sim.state.prog);
  const programs = sim.programs.map((p) => Uint8Array.from(p));
  const r = await measureSpeed(g);
  assert.equal(r.method, 'whole');
  assert.equal(r.sendGap, 0, 'a whole write is every change: its gap is the send gap');
  assert.equal(r.bulkGap, 0);
  assert.ok(r.intakeBps > 0, 'timed with the read right behind');
  assert.equal(r.restored, true);
  assert.deepEqual(Array.from(sim.state.prog), Array.from(before));
  sim.programs.forEach((p, i) => assert.deepEqual(Array.from(p), Array.from(programs[i]), `memory program ${i} untouched`));
  g.destroy();
});

test('whole writes (SuperNova II current program)', async () => {
  const { g } = await demo('novation-supernova2');
  const r = await measureSpeed(g);
  assert.equal(r.method, 'whole');
  assert.equal(r.restored, true);
  assert.deepEqual(r.diff, []);
  g.destroy();
});

// ------------------------------------------------------------------ a user slot
test('user slot (Prophet-600 program 99): kept, written, put back; only that slot changes', async () => {
  const { g, h, sim } = await demo('sequential-prophet600');
  const slots = sim.state.slots.map((s) => Uint8Array.from(s));
  const r = await measureSpeed(g);
  assert.equal(r.method, 'slot');
  assert.deepEqual(r.slot, { bank: 0, index: 99 });
  assert.equal(r.sendGap, 0);
  assert.equal(r.restored, true);
  assert.deepEqual(r.diff, []);
  sim.state.slots.forEach((s, i) => assert.deepEqual(Array.from(s), Array.from(slots[i]), `program ${i}`));
  assert.equal(h.device.value.speedBackup ?? null, null, 'no copy left once it is back');
  g.destroy();
});

test('user slot: a test cut short is put back from the kept copy', async () => {
  const { g, h, sim } = await demo('sequential-prophet600');
  const was = Uint8Array.from(sim.state.slots[99]);
  h.device.update({ speedBackup: { object: 'program', bank: 0, index: 99, label: 'program 99', data: Array.from(was), at: Date.now() } });
  sim.state.slots[99] = Uint8Array.from(was).map((x, i) => (i === 3 ? x ^ 1 : x)); // as a test left it
  assert.ok(pendingBackup(g));
  assert.equal(await putBackBackup(g), true);
  assert.deepEqual(Array.from(sim.state.slots[99]), Array.from(was));
  assert.equal(h.device.value.speedBackup, null);
  g.destroy();
});

// ------------------------------------------------------------------ requests only
test('requests only (Typhon): nothing but requests goes out', async () => {
  const { g } = await demo('dreadbox-typhon');
  const r = await measureSpeed(g);
  assert.equal(r.method, 'read');
  assert.equal(r.sendGap, 0);
  assert.ok(r.receiveBps > 0, 'a preset answer times the reply speed');
  assert.deepEqual(r.runs.map((x) => x.ok), r.runs.map((x) => x.total));
  const out = g.transport.log.filter((e) => e.dir === 'out').map((e) => Array.from(e.data));
  const isRequest = (m) => (m[1] === 0x7e && m[3] === 0x06 && m[4] === 0x01) || g.def.isRequest?.(m) || m.length < 16;
  assert.ok(out.length > 6 && out.every(isRequest), 'requests only');
  g.destroy();
});

test('requests only: the smallest gap with no answer lost', async () => {
  // a unit that drops a request arriving within 15 ms of the one before
  const tr = Object.assign(new Emitter(), { last: -Infinity, input: { name: 'u' }, output: { name: 'u' } });
  tr.send = (bytes, at) => {
    const go = () => {
      // judged by the time the message was scheduled for, when it has one: timer jitter under a loaded test run
      // must not move a 10 ms gap past 15 ms, or squeeze a 20 ms one under it
      const now = at ?? performance.now();
      const ok = now - tr.last >= 15;
      tr.last = now;
      if (ok && bytes[1] === 0x7e && bytes[3] === 0x06) setTimeout(() => tr.emit('sysex', Uint8Array.from([0xf0, 0x7e, 0, 0x06, 0x02, 0x7d, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7])), 1);
    };
    const wait = at === undefined ? 0 : at - performance.now();
    if (wait > 1) setTimeout(go, wait); else go();
  };
  const def = { speedTest: { read: true }, objects: [] };
  const g = { def, entry: { model: 'Unit' }, client: new DeviceClient(tr, { minGap: 0 }), transport: tr, connected: true, identityReply: [0xf0], ctx: {}, can: () => true };
  const r = await measureSpeed(g);
  assert.equal(r.sendGap, 20, `runs: ${JSON.stringify(r.runs)}`);
  assert.equal(r.runs.at(-1).gap, 10);
  assert.ok(r.runs.at(-1).ok < 6);
});

// ------------------------------------------------------------------ the card's line and the Branch Library's pace
test('the card says the method and what it measured', () => {
  assert.equal(speedSummary({ method: 'read', sendGap: 0, receiveBps: 3004 }).line, 'By requests only, nothing written: requests 0 ms apart all answered, replies 3004 B/s.');
  assert.equal(speedSummary({ method: 'slot', object: 'Program A58', sendGap: 20, receiveBps: 2400, bulkGap: 20 }).line, 'By writes to program A58, kept and put back: 20 ms between messages, replies 2400 B/s.');
  assert.match(speedSummary({ method: 'target', object: 'Temporary patch', sendGap: 0, receiveBps: 3000, bulkGap: 0, intakeBps: 3700 }).line, /whole sounds back to back, long messages 3700 B\/s/);
  assert.match(speedSummary({ method: 'whole', object: 'Program edit buffer', sendGap: 0 }).title, /Method: whole writes/);
});

test('Branch Library pace: the measured intake when it is faster than the reply speed, else as before', () => {
  const g = (sp) => ({ client: { s: { bytesPerSecond: 3550 } }, measuredSpeed: () => sp });
  assert.equal(sendPaceBps(g(null)), 3550);
  assert.equal(sendPaceBps(g({ sendGap: 0, receiveBps: 3550 })), 3550, 'a reply speed alone: unchanged');
  assert.equal(sendPaceBps(g({ sendGap: 0, receiveBps: 3550, intakeBps: 30000 })), 30000);
  assert.equal(sendPaceBps(g({ sendGap: 0, receiveBps: 3550, intakeBps: 1200 })), 3550, 'never slower than before');
});
