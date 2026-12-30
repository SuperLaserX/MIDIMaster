// Novation KS4 / KS5 / KS Rack: parameters, messages, live edits, simulator and translator. The unit's own system is run in
// tests/novation-ks-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import ks4 from '../js/devices/defs/novation-ks4.js';
import ks5 from '../js/devices/defs/novation-ks5.js';
import rack from '../js/devices/defs/novation-ks-rack.js';
import kst from '../js/devices/defs/novation-kstation.js';
import { M, PSIZE, USED, PARTS, kindOf, sendable, decodeProgram, decodePerf, initProgram, initPerf, initGlobal, globalChannel, loadPart, perfName, programName } from '../js/devices/defs/novation-ks-common.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {}, ...o });
const obj = (def, key) => def.objects.find((o) => o.key === key);
const param = (def, key, o = 'program') => obj(def, o).params.find((p) => p.key === key);

test('every bit of a program and of a performance belongs to one parameter or a name', () => {
  for (const def of [ks4, ks5, rack]) {
    for (const [key, size] of [['program', PSIZE], ['performance', 4 * PSIZE]]) {
      const o = obj(def, key);
      const seen = new Uint8Array(size);
      const keys = new Set();
      for (const p of o.params) {
        const m = p.bits ? ((1 << p.bits) - 1) << p.shift : 127;
        for (let i = 0; i < (p.size || 1); i++) { assert.equal(seen[p.offset + i] & m, 0, `${p.key} overlaps`); seen[p.offset + i] |= m; }
        assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
        assert.ok(o.layout.some((l) => l.group === p.group), p.group);
        assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      }
      for (const f of [].concat(o.nameField)) { const d = f.set(new Uint8Array(size), '~'.repeat(16)); d.forEach((v, i) => { if (v) seen[i] |= 127; }); }
      if (key === 'performance') seen[0x54] = 127; // the other tempo byte: written with BF, not played
      const missing = [...seen.keys()].filter((i) => i % PSIZE < USED && seen[i] !== 127);
      assert.deepEqual(missing, []);
    }
  }
  assert.ok(param(rack, 'b7e.3').readOnly, 'the rack has no keyboard');
  assert.deepEqual(paramRange(param(ks4, 'b7e.3')), { min: -3, max: 4 });
  assert.deepEqual(paramRange(param(ks5, 'b7e.3')), { min: -3, max: 3 });
});

test('values as the unit shows them', () => {
  const d = initProgram();
  const shown = (key) => { const p = param(ks4, key); return formatParam(p, readParam(d, p)); };
  assert.equal(shown('b80'), 'Sawtooth');
  assert.equal(shown('b54'), '120 BPM');
  assert.equal(shown('b7d'), '0 dB');
  assert.equal(shown('bb7'), 'G8');
  assert.equal(programName(d), 'INIT PROG');
  const pattern = param(ks4, 'b95');
  assert.equal(pattern.dynamic(d).options[1][1], 'Pattern 1');
  d[0x57] = 7;
  assert.equal(pattern.dynamic(d).options.length, 33);
  assert.equal(pattern.dynamic(d).options[2][1], 'BOSSNOVA');
  const perf = initPerf(); perf[2 * PSIZE + 0x57] = 7;
  assert.equal(param(ks4, 'p2b95', 'performance').dynamic(perf).options[32][1], 'UMMM');
  assert.equal(param(ks4, 'p1b95', 'performance').dynamic(perf).options[32][1], 'Pattern 32');
});

test('messages: edit buffers, stores, selection, requests', () => {
  const o = obj(ks4, 'program');
  const d = initProgram();
  const m = o.sendAll.build(d, ctx());
  assert.deepEqual(m.slice(0, 13), [0xf0, 0, 0x20, 0x29, 1, 0x42, 0x7f, 0, 0, 0x11, 2, 0, 0]);
  assert.equal(m.length, 270);
  assert.deepEqual([...decodeProgram(m)], [...d]);
  const live = [...m]; live[13 + 0xd5] = 99;
  assert.deepEqual([...decodeProgram(live)], [...d], 'the edit buffer\'s other values are left out');
  const s = o.slots.store(7, 49, ctx({ deviceId: 3 }), d);
  assert.deepEqual([s[6], s[7], s[8], s[11], s[12]], [3, 1, 1, 7, 49]);
  assert.ok(ks4.gapAfter(s) > 0); assert.equal(ks4.gapAfter(m), 0);
  assert.deepEqual(o.slots.recall(2, 5, ctx({ channel: 4 })), [[0xb4, 32, 0x22], [0xc4, 5]]);
  const p = obj(ks4, 'performance');
  assert.deepEqual(p.slots.recall(1, 42, ctx()), [[0xb0, 32, 0x41], [0xc0, 42]]);
  assert.equal(p.slots.store(1, 42, ctx(), initPerf()).length, 1038);
  assert.equal(kindOf(m.slice(0, -1)), null, 'cut short');
  const back = [...s]; back[8] = 0;
  assert.equal(sendable(back)[8], 1);
  for (const def of [ks4, ks5, rack]) { assert.equal(def.recognise(m), true); assert.ok(def.deviceIds.includes('novation-ks-rack')); }
  assert.equal(kst.recognise(m), false);
  assert.equal(ks4.recognise(kst.objects[0].sendAll.build(kst.objects[0].init(), ctx())), false);
});

test('performance edits: a controller on a part\'s own channel, else the whole performance', () => {
  const o = obj(ks4, 'performance');
  const d = initPerf(); d[0xbe] = 7;
  const at = (key, v) => { const p = param(ks4, key, 'performance'); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };
  assert.deepEqual(at('p1b2e', 44), [[0xb1, 105, 44]]);
  assert.deepEqual(at('p2bb8', 60), [[0xb2, 98, 89], [0xb2, 6, 60]]);
  assert.equal(at('p3b2e', 44).length, 1038, 'a part that is off takes no controllers');
  assert.equal(at('p1b5', undefined ?? 0)?.length, 1038, 'a channel change');
  assert.equal(at('p1b2e', 45).length, 1038, 'parts 1 and 2 share the channel now');
  assert.equal(at('c54', 30).length, 1038);
  assert.deepEqual([d[0x54], d[0xbf]], [30, 30]);
  assert.equal(at('p2on', 0).length, 1038);
  assert.equal(d[0xbe], 3);
});

test('performance: names, parts, a program loaded into a part', () => {
  const o = obj(ks5, 'performance');
  let d = o.nameField[0].set(initPerf(), 'My Layers');
  d = o.nameField[2].set(d, 'Second sound');
  assert.equal(perfName(d), 'My Layers');
  assert.equal(String.fromCharCode(...d.subarray(PSIZE + 0x97, PSIZE + 0xa3)), 'Second sound');
  assert.deepEqual(o.nameField.slice(1).map((f) => f.part), PARTS);
  const prog = initProgram(); prog[0x2e] = 12; prog[0x54] = 99;
  const e = loadPart(d, 0, prog, 3, 17);
  assert.equal(e[0x2e], 12); assert.equal(e[0x54], d[0x54], 'the tempo is the performance\'s'); assert.equal(perfName(e), 'My Layers');
  assert.equal(readParam(e, param(ks5, 'p0from', 'performance')), 3 * 128 + 17);
});

test('global settings: NRPN, the channel goes out on the old channel', () => {
  const g = initGlobal();
  const c = ctx({ data: { global: g }, loaded: new Set(['global']) });
  const ch = param(ks4, 'g8', 'global');
  writeParam(g, ch, 9);
  assert.deepEqual(ch.send(9, c, g), [[0xb0, 98, 113], [0xb0, 6, 9]]);
  assert.equal(globalChannel(c), 9);
  assert.deepEqual(param(ks4, 'g7', 'global').send(63, c, g), [[0xb9, 122, 63]]);
  writeParam(g, param(ks4, 'start', 'global'), 542);
  assert.deepEqual([g[2], g[3]], [5, 42]);
  assert.ok(param(ks4, 'protect', 'global').readOnly);
});

test('demo unit: programs, drum banks, performances, dump, Memory Protect', async () => {
  const sim = ks4.simulate();
  const all = (list) => list.flatMap((x) => sim.handle(x) || []);
  const o = obj(ks4, 'program');
  const c = ctx();
  const d = initProgram(); d[0x2e] = 11;
  all([o.slots.store(2, 7, c, d), o.slots.store(6, 3, c, d)]);
  all(o.slots.recall(2, 7, c));
  assert.deepEqual([...o.decode(all([o.request(c)])[0])], [...d]);
  // a complete dump without the Dump menu (the demo): every program is asked for
  const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
  const subs = new Set(), heard = [];
  const transport = { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, send: (m) => { heard.push([...m]); for (const r of sim.handle(m) || []) for (const f of [...subs]) f(Uint8Array.from(r)); } };
  const steps = fullDumpSteps(ks4);
  assert.deepEqual(steps.map((x) => x.entry ?? null), [null, 'Programs, bank 1', 'Programs, bank 2', 'Programs, bank 3', 'Programs, bank 4', 'Drum bank 5', 'Drum bank 6', 'Drum bank 7', 'Drum bank 8', 'Performances', null]);
  const { results } = await runFullDump({ transport, client: {}, ctx: c, demo: true }, [steps[0], steps[2], steps[6], steps[9]]);
  assert.deepEqual(results.map((r) => r.count), [0, 100, 50, 0]);
  assert.match(results[3].refused, /demo/);
  assert.deepEqual(heard.slice(-2), [[0xb0, 32, 0x21], [0xc0, 0]], 'back to a program bank');
  const drum = results[2].messages[3];
  assert.deepEqual([kindOf(drum), drum[11], drum[12], decodeProgram(drum)[0x2e]], [1, 6, 3, 11]);
  const [item] = ks4.libraryItems([drum]);
  assert.deepEqual([item.label, item.name, item.object], ['Program 603', 'INIT PROG', 'program']);
  assert.deepEqual(all([M.request(0x41, c, 6, 3)]), [], 'the unit does not answer for the drum banks');
  const p = obj(ks4, 'performance');
  const e = initPerf(); e[0x2e] = 5;
  all([p.slots.store(1, 9, c, e), ...p.slots.recall(1, 9, c)]);
  assert.equal(sim.state.mode, 1);
  assert.deepEqual([...sim.state.perf], [...e]);
  all([o.sendAll.build(d, c)]);
  assert.notEqual(sim.state.edit[0x2e], 99);
  assert.deepEqual([...decodePerf(M.perf(e, c))], [...e]);
  sim.state.global[5] = 0;
  all([p.slots.store(1, 9, c, initPerf())]);
  assert.equal(sim.state.perfs[9][0x2e], 5);
});

test('translators: exact within the family, K-Station programs, performances', () => {
  const o = obj(ks4, 'program'), r = obj(rack, 'program'), k = obj(kst, 'program');
  const d = initProgram().map((v, i) => (i < USED ? (i * 37 + 5) & 127 : 0));
  assert.deepEqual([...r.fromCommon(o.toCommon(d), r.init()).data], [...d]);
  const s = k.init(); s[5] = 0x40 | 0x1b; s[0x7d] = 70;
  const got = o.fromCommon(k.toCommon(s), o.init()).data;
  assert.deepEqual([got[0x80], got[0x81], got[0x82], got[5], got[0x7d], got[0x2e]], [3, 2, 1, 1, 6, s[0x2e]]);
  const x = initProgram(); x[0x80] = 13; x[0x8c] = 2; x[0x2e] = 60; x[0x84] = 4; x[0x96] = 100;
  const plain = o.toCommon(x); delete plain.extra;
  assert.equal(plain.osc[0].wave, 'rom:Rhodes tine');
  assert.equal(plain.filter.type, 'hpf');
  const back = r.fromCommon(plain, r.init()).data;
  for (const b of [0x80, 0x81, 0x8c, 0x2e, 0x84, 0x96, 0x7d]) assert.equal(back[b], x[b], b.toString(16));
  assert.equal(programName(back), 'INIT PROG');
  assert.equal(o.category(initProgram()), 'none');
  o.setCategory(back, 'strings'); assert.equal(back[0xb0], 6);

  const p = obj(ks4, 'performance');
  const e = initPerf(); e[0xbe] = 6; e[PSIZE + 0x2e] = 33; e[PSIZE + 0xb6] = 40; e[0x54] = e[0xbf] = 70;
  assert.deepEqual([...obj(ks5, 'performance').fromCommon(p.toCommon(e), initPerf()).data], [...e]);
  const c = p.toCommon(e); delete c.extra;
  const q = p.fromCommon(c, initPerf()).data;
  assert.deepEqual([q[0xbe], q[PSIZE + 0x2e], q[PSIZE + 0xb6], q[0xbf], perfName(q)], [6, 33, 40, 70, 'INIT PERF']);
  const one = p.fromCommon(k.toCommon(k.init()), initPerf());
  assert.equal(one.data[0xbe], 1, 'a single sound becomes part 1');
  assert.ok([...one.data].every((v) => v <= 127));
});

test('performance: Get from device says what to do on the unit, at once in the demo, and takes the dump', async () => {
  const o = obj(ks4, 'performance');
  await assert.rejects(o.fetch({ g: { demo: true, transport: { on() {} } } }), /Global menu > Dump > CURRENT SOUND/);
  let heard = null, off = 0;
  const said = [];
  const got = o.fetch({ g: { transport: { on: (_k, f) => { heard = f; return () => { off++; }; } } }, toast: (t) => said.push(t) });
  heard(M.program(initProgram(), ctx())); // not a performance
  heard(M.perf(initPerf(), ctx()));
  assert.deepEqual([...await got], [...initPerf()]);
  assert.equal(off, 1);
  assert.match(said[0], /Global menu > Dump > CURRENT SOUND/);
});

test('global settings: read as they are in use, not as stored; a reply that is cut off is asked for again', async () => {
  const sim = ks4.simulate();
  const o = obj(ks4, 'global');
  sim.handle([0xb0, 98, 113]); sim.handle([0xb0, 6, 4]); // global channel 5, not stored
  let lost = 2;
  const sent = [];
  const client = { request: async (bytes, { match }) => {
    sent.push(bytes[7]);
    if (lost-- > 0) throw new Error('No reply');
    const raw = Uint8Array.from(sim.handle(bytes)[0]);
    assert.ok(match(null, raw));
    return { raw };
  } };
  const api = { g: { client }, ctx: ctx() };
  assert.equal((await o.fetch(api))[8], 4);
  assert.deepEqual(sent, [0x40, 0x40, 0x40]);
  assert.equal(o.decode(sim.handle(o.request(ctx()))[0])[8], 0, 'the stored setting');
  sim.handle(o.sendAll.build(await o.fetch(api), ctx()));
  assert.equal(o.decode(sim.handle(o.request(ctx()))[0])[8], 4);
  lost = 99;
  await assert.rejects(() => o.fetch(api), /No reply/);
  assert.ok(ks4.fullDump.filter((s) => !s.run).every((s) => s.retry === 5));
});

test('Dump > ALL BANKS: one choice on the unit gives the complete dump and the names; what is damaged is asked for again', async () => {
  const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
  const { gapsOf } = await import('../js/devices/generic/dumpparts.js');
  const text = (d, at, s) => { d.set(Array.from(s.padEnd(16), (c) => c.charCodeAt(0)), at); return d; };
  const prog = (b, i) => { const d = initProgram(); d[0x2e] = (b * 7 + i) & 127; return M.store(b, i, d, ctx()); };
  const named = (i) => M.storePerf(i, text(initPerf(), 0xc0, `Perf ${i}`), ctx());
  const line = (send = () => {}) => { const subs = new Set(); return { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, send, tell: (m) => { for (const f of [...subs]) f(Uint8Array.from(m)); }, subs }; };
  const wait = () => new Promise((r) => { setImmediate(r); });
  const everything = [...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((b) => Array.from({ length: b <= 4 ? 100 : 50 }, (_, i) => prog(b, i))), ...Array.from({ length: 100 }, (_, i) => named(i))];
  assert.equal(everything.length, 700);
  const o = obj(ks4, 'performance');

  // Read names
  const t = line(), names = [], said = [], set = [];
  const g = { transport: t, setSlotName: (...a) => set.push(a) };
  const job = o.slots.scanBank({ g, toast: (x) => said.push(x) }, 1, (i, n) => names.push([i, n.trim()]));
  for (const m of everything) { t.tell(m); await wait(); }
  await job;
  assert.equal(names.length, 100); assert.deepEqual(names[57], [57, 'Perf 57']); assert.equal(set.length, 600); assert.equal(t.subs.size, 0);
  assert.match(said[0], /Global menu > Dump > ALL BANKS/);
  let stop = false; const other = o.slots.scanBank({ g: { transport: t } }, 1, () => {}, () => stop); stop = true; await other; assert.equal(t.subs.size, 0); // Stop
  await assert.rejects(o.slots.scanBank({ g: { demo: true } }, 1, () => {}), /own menu/);

  // the complete dump: two programs do not come whole
  const asked = [];
  const u = line((m) => { asked.push([...m]); if (m[7] === 0x41) setImmediate(() => u.tell(prog(m[11], m[12]))); });
  const steps = fullDumpSteps(ks4).filter((s) => s.run), signal = new AbortController().signal;
  const dump = runFullDump({ transport: u, client: {}, ctx: ctx() }, steps, { signal }); await wait();
  for (const m of everything) { u.tell((m[11] === 3 && [8, 41].includes(m[12]) && m[7] === 1) ? [...m.slice(0, 200), 0xf7] : m); await wait(); }
  const run = await dump;
  assert.deepEqual(run.results.map((r) => r.count), [0, 100, 100, 100, 100, 50, 50, 50, 50, 100]);
  assert.deepEqual(asked.map((m) => [m[7], m[11], m[12]]), [[0x41, 3, 8], [0x41, 3, 41]]);
  assert.deepEqual(run.messages.map((m) => [...m]), everything.map((m) => [...m]));
  assert.deepEqual(gapsOf(steps, run.results), []);
  set.length = 0;
  await ks4.afterFullDump({ g, results: run.results }); assert.equal(set.length, 700); assert.deepEqual(set[607].map((x) => String(x).trim()), ['performance', '1', '7', 'Perf 7']);
  // "Read the missing parts": a bank by itself is asked for
  asked.length = 0;
  const again = await runFullDump({ transport: u, client: {}, ctx: ctx() }, [steps[2]]);
  assert.equal(again.results[0].count, 100); assert.equal(asked.length, 100);
});

test('Measure speed sends requests only: in Performance mode the unit takes no change to a program', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js'), p = speedPlan(ks4);
  assert.deepEqual([p.method, p.obj.key], ['read', 'program']); assert.equal(kindOf(ks4.speedTest.read.probe.bytes(ctx())), 0x40);
});

test('performance tempo: the byte the unit plays (BF); a change writes both', () => {
  const d = initPerf(); d[0x54] = 10; d[0xbf] = 40;
  const p = param(ks4, 'c54', 'performance');
  assert.equal(readParam(d, p), 40);
  assert.equal(obj(ks4, 'performance').toCommon(d).tempo, 104);
  writeParam(d, p, 50);
  assert.deepEqual([d[0x54], d[0xbf]], [50, 50]);
});
