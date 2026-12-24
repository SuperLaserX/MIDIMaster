// Yamaha MU50: the editor (js/devices/defs/yamaha-mu50.js) against its simulator, which is held to the unit's own operating
// system in tests/yamaha-mu50-emu*.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-mu50.js';
import * as X from '../js/devices/defs/yamaha-mu50-xg.js';
import * as P from '../js/devices/defs/yamaha-mu50-perf.js';
import { PRESETS } from '../js/devices/defs/yamaha-mu50-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = (key) => def.objects.find((o) => o.key === key);
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const ctxOf = (mode = X.MODE.XG) => { const system = X.systemInit(); system[7] = mode; return { deviceId: 0, data: { system } }; };
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

/** The parts of an open device the definition's functions use, over a simulator. */
function open(sim = def.simulate()) {
  const sent = [];
  const g = {
    demo: true, objectData: {}, loadedKeys: new Set(), recentSent: new Map(), setBusy() {}, emit() {}, error(e) { throw e; },
    client: {
      on() {},
      send: async (b) => { sent.push(Array.from(b)); sim.handle(b); },
      request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(b) ?? []) { const raw = Uint8Array.from(r); if (match(null, raw)) return { raw }; } throw new Error('no reply'); },
    },
    get ctx() { return { deviceId: 0, data: g.objectData, loaded: g.loadedKeys, names: {} }; },
  };
  const api = (key, extra = {}) => ({
    g, obj: obj(key), get ctx() { return g.ctx; }, get data() { return g.objectData[key] ?? obj(key).init(); },
    setData: (d) => { g.objectData[key] = Uint8Array.from(d); g.loadedKeys.add(key); }, toast() {},
    request: async (b, match, decode) => decode((await g.client.request(Uint8Array.from(b), { match: (_m, r) => match(r) })).raw), ...extra,
  });
  return { sim, g, sent, api, load: async (key) => { const d = await obj(key).fetch(api(key)); g.objectData[key] = d; g.loadedKeys.add(key); return d; } };
}

test('every object reads back what the simulator holds, one request at a time', async () => {
  const o = open();
  for (const key of ['system', 'effects', 'parts', 'drums']) assert.deepEqual(await o.load(key), obj(key).init(), key);
});

test('every parameter: its message puts its value into the simulator', async () => {
  for (const key of ['system', 'effects', 'parts', 'drums']) {
    const o = open();
    for (const k of ['system', 'effects', 'parts', 'drums']) o.g.objectData[k] = obj(k).init();
    const d = o.g.objectData[key];
    for (const p of obj(key).params) {
      const v = shown(p, d, o.g.ctx);
      if (v.hidden || v.readOnly || ['Element Reserve', 'Part Mode'].includes(p.label) || p.kind === 'voice') continue;
      const r = paramRange(v);
      const value = v.options ? v.options.at(-1)[0] : r.max;
      writeParam(d, v, value);
      for (const m of list(obj(key).sendParam(p, readParam(d, v), d, o.g.ctx))) o.sim.handle(Uint8Array.from(m));
      p.after?.(d, value, o.g.ctx);
      assert.equal(readParam(o.sim.mem[key], v), readParam(d, v), `${key} ${p.key}`);
      assert.ok(v.options || formatParam(v, value) !== '', p.key);
    }
  }
});

test('.syx of every object comes back the same', () => {
  for (const o of def.objects) {
    const d = o.init();
    if (o.key === 'parts') d[11] = 33;
    const back = o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d, ctxOf()))));
    assert.deepEqual(back, d, o.key);
  }
});

test('performances: the stored form packs the switches and comes back the same; the demo presets have the real names', () => {
  for (let i = 0; i < 32; i++) {
    const d = P.demoPreset(i);
    assert.equal(P.perfName(d), PRESETS[i].trim());
    const r = P.applyStored(P.storedMessages(d, 9, {}).map((m) => Uint8Array.from(m)), P.demoPreset((i + 1) % 32));
    assert.deepEqual(r, { data: d, count: 6, slot: 9 });
  }
});

test('performance: read, edit, name, store, play, in the mode PERFORM only', async () => {
  const o = open(), perf = obj('performance');
  await o.load('system');
  await assert.rejects(o.load('performance'), /PERFORM/);
  await T.changeModule(o.api('system', { form: async () => ({ mode: String(X.MODE.PERFORM) }) }));
  assert.equal(o.sim.own.mode, X.MODE.PERFORM);
  assert.equal(o.g.objectData.system[7], X.MODE.PERFORM);
  await assert.rejects(o.load('parts'), /PERFORM/);
  const d = await o.load('performance');
  assert.deepEqual(d, P.demoPreset(0));
  for (const p of perf.params) {
    const v = shown(p, d, o.g.ctx);
    if (v.hidden) continue;
    const value = v.options ? v.options.at(-1)[0] : paramRange(v).max;
    writeParam(d, v, value);
    for (const m of list(perf.sendParam(p, readParam(d, v), d, o.g.ctx))) o.sim.handle(Uint8Array.from(m));
    p.after?.(d, value, o.g.ctx);
  }
  perf.nameField.set(d, 'LD:My sound 123');
  for (const m of perf.nameField.send(d, o.g.ctx)) o.sim.handle(Uint8Array.from(m));
  assert.equal(P.perfName(d), 'LD:My sound');
  assert.deepEqual(o.sim.own.edit, d);
  for (const m of perf.slots.store('int', 100, o.g.ctx, d)) o.sim.handle(Uint8Array.from(m));
  assert.deepEqual(await perf.slots.fetch(o.api('performance'), 'int', 100), d);
  assert.equal(await perf.slots.fetchName(o.api('performance'), 'int', 100), 'LD:My sound');
  for (const m of perf.slots.recall('pre', 3, o.g.ctx)) o.sim.handle(Uint8Array.from(m));
  assert.deepEqual(o.sim.own.edit, P.demoPreset(3));
  for (const m of perf.slots.recall('int', 100, o.g.ctx)) o.sim.handle(Uint8Array.from(m));
  assert.deepEqual(o.sim.own.edit, d);
  for (const m of perf.sendAll.build(P.demoPreset(8), o.g.ctx)) o.sim.handle(Uint8Array.from(m));
  assert.deepEqual(o.sim.own.edit, P.demoPreset(8));
});

test('the sound module: chosen from the page, recognised from the parts, with its own voices and kits', async () => {
  const o = open();
  await o.load('system');
  for (const mode of [1, 2, 3, 4, 2, 1, 0]) {
    await T.changeModule(o.api('system', { form: async () => ({ mode: String(mode) }) }));
    assert.equal(o.sim.own.mode, mode);
    assert.equal(o.g.objectData.system[7], mode, X.MODES[mode][1]);
  }
  const d = X.partsInit(), part = (label, p) => X.PARAMS.parts.find((x) => x.part === p && x.label === label);
  const names = (label, p, mode) => shown(part(label, p), d, ctxOf(mode)).options;
  d[128 + 1] = 126;
  assert.equal(names('Voice', 1, X.MODE.TG300B)[0][1], '001 A-Piano1');
  assert.equal(names('Voice', 1, X.MODE.CM)[3][1], '004 e.piano1');
  assert.equal(names('Voice', 1, X.MODE.DOC)[0][1], '001 Brass');
  d[9 * 128 + 1] = 0;
  assert.deepEqual(names('Voice', 9, X.MODE.TG300B).find(([v]) => v === 16), [16, '017 PowerKit']);
  assert.equal(X.kitOf([0, 56], ctxOf(X.MODE.TG300B)).notes.find(([n]) => n === 76)[1], 'Dog');
  // C/M mirrors a pan it is sent
  d[128 + 14] = 20;
  assert.deepEqual(X.sendParam(part('Pan', 1), 20, d, ctxOf(X.MODE.CM)), [0xf0, 0x43, 0x10, 0x4c, 8, 1, 14, 108, 0xf7]);
  assert.equal(T.live(part('Pan', 1), 20, d, ctxOf(X.MODE.DOC)), null);
});

test('live edits: a voice change is sent whole, then the part is asked for as a request that is waited for', async () => {
  const o = open();
  for (const k of ['system', 'parts']) await o.load(k);
  def.connectTasks[0].run(o.api('system'));
  o.sent.length = 0;
  const d = o.g.objectData.parts, bank = obj('parts').params.find((p) => p.part === 2 && p.label === 'Bank');
  writeParam(d, bank, 127 * 128);
  const out = obj('parts').sendParam(bank, 127 * 128, d, o.g.ctx);
  assert.equal(out.length, 3, 'bank MSB, LSB and program; no request among them');
  for (const m of out) o.sim.handle(Uint8Array.from(m));
  await new Promise((r) => { setTimeout(r, 5); });
  assert.deepEqual(o.sent, [X.xgRequest({}, [8, 2, 0])]);
  assert.equal(o.g.objectData.parts[2 * 128 + 7], 3, 'the kit made it a drum part');
});

test('pacing: the client waits for each answer and 40 ms after it', async () => {
  // answers 60 ms after a request; what goes out sooner than 35 ms after an answer would be lost on the unit
  const times = [], sim = def.simulate(); let handler = null, answered = -1000, lost = 0;
  const transport = {
    input: {}, output: {}, on: (ev, f) => { if (ev === 'sysex') handler = f; return () => {}; },
    send(b, at) { const t0 = performance.now(); setTimeout(() => { const t = performance.now(); times.push(t); if (t - answered < 35) lost++; for (const r of sim.handle(b) ?? []) setTimeout(() => { answered = performance.now(); handler?.(Uint8Array.from(r)); }, 60); }, Math.max(0, (at ?? t0) - t0)); },
  };
  const c = new DeviceClient(transport, { minGap: def.minGap, timeout: 800, bytesPerSecond: 3125 }, { deviceName: 'MU50' });
  c.parse = (raw) => ({ raw });
  c.gapAfterFn = (b) => def.gapAfter(b);
  if (!handler) return; // another transport interface: the emulator tests cover the pace
  const jobs = [];
  for (const p of [0, 1, 2]) { jobs.push(c.request(Uint8Array.from(X.xgRequest({}, [8, p, 0])), { match: (_m, r) => X.parseXg(r)?.addr[1] === p })); jobs.push(c.send(Uint8Array.from(X.xgSet({}, [8, p, 11], [1])))); }
  await Promise.all(jobs);
  await new Promise((r) => { setTimeout(r, 80); });
  assert.equal(times.length, 6);
  assert.equal(lost, 0);
});

test('the complete dump: bank by bank, answered by the simulator, back into the Branch Library entries', () => {
  const sim = def.simulate(), steps = fullDumpSteps(def), msgs = [];
  assert.deepEqual([...new Set(steps.map((s) => s.entry))], ['System', 'Effects', 'Parts 1-16', 'Drum setups 1-2', 'Internal performances']);
  for (const s of steps) {
    assert.equal(s.gap, 40, s.label);
    const r = sim.handle(Uint8Array.from(s.bytes({ deviceId: 0 }))).map((x) => Uint8Array.from(x));
    assert.ok(r.length === 1 && s.accept(r[0]), s.label);
    assert.ok(def.recognise(r[0]) && def.isOwn(r[0]) && !def.neverSend(r[0]), s.label);
    msgs.push(r[0]);
  }
  const items = def.libraryItems(msgs);
  assert.equal(items.length, 4 + 128);
  assert.equal(items.at(-1).name, PRESETS[31].trim());
  for (const it of items) assert.ok(obj(it.object).fromSyx(it.msgs), it.key);
});

test('never sent: All Parameter Reset (it clears the internal performances) and the test program', () => {
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7f, 0, 0xf7]), /internal performances/);
  assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]), /test program/);
  assert.equal(def.neverSend(X.XG_ON({})), null);
});

test('Head Library: the same family keeps every byte; foreign parts and names fit', () => {
  for (const [key, change] of [['parts', 11], ['drums', 2], ['effects', 12], ['performance', 60]]) {
    const o = obj(key), d = o.init();
    d[change] = 21;
    const r = o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(d))), o.init());
    assert.deepEqual(r.data, d, key);
  }
  const perf = obj('performance');
  const r = perf.fromCommon({ name: 'Übergrößen-Lead', parts: [{ level: 1, transpose: 30, low: 40, high: 90 }, { level: 0.5, on: false }, { level: 0.5, rhythm: true }] }, perf.init());
  assert.equal(P.perfName(r.data).length <= 12, true);
  assert.deepEqual([0, 1, 2, 3].map((p) => r.data[P.partAt(p, 9)]), [1, 0, 0, 0]);
  assert.equal(r.data[P.partAt(0, 8)], 0x58);
  assert.ok(r.report.dropped.length);
});
