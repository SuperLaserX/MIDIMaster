// Oberheim Matrix-6 / Matrix-6R: every byte a parameter, the two ways of editing, writes only after a clear choice, the
// simulator's round trips, the complete dump, translation. The checks against the unit's own OS: oberheim-matrix6-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { deviceFamily } from '../js/devices/families.js';
import { makeMatrix6, msg, initPatch, initSplit, initMaster, storedPatch, decodePatch, decodeSplit, decodeMaster } from '../js/devices/defs/oberheim-matrix6.js';
import m1000 from '../js/devices/defs/oberheim-matrix1000.js';

const make = (rack) => makeMatrix6(rack ? { name: 'Matrix-6R', id: 'oberheim-matrix6r', rack } : { name: 'Matrix-6', id: 'oberheim-matrix6', rack });
const list = (out) => (!out?.length ? [] : typeof out[0] === 'number' ? [out] : [...out]);
/** An objectApi over the simulator. */
function wire(def, data = null) {
  const sim = def.simulate(); const sent = [];
  const send = (out) => list(out).flatMap((b) => { sent.push(b); return sim.handle(Uint8Array.from(b)) || []; });
  return { sim, sent, api: { ctx: { channel: 0 }, data, send, request: async (b, match, dec) => { const r = send(b).map((x) => Uint8Array.from(x)).find(match); assert.ok(r, 'a reply'); return dec(r); } } };
}
const obj = (def, k) => def.objects.find((o) => o.key === k);

test('every byte of the patch, split and master is a parameter with a value in range', () => {
  for (const rack of [false, true]) {
    const { def } = make(rack);
    for (const [k, from] of [['patch', 8], ['performance', 8], ['master', 0]]) {
      const o = obj(def, k); const d = o.init();
      const covered = new Set(o.params.map((p) => p.offset));
      for (let i = from; i < o.size; i++) assert.ok(covered.has(i), `${k} byte ${i}`);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      for (const p of o.params) {
        const v = readParam(d, p);
        if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key}=${v}`); else assert.ok(v >= p.min && v <= p.max, `${p.key}=${v}`);
        assert.ok(formatParam(p, v));
      }
    }
  }
  assert.ok(obj(make(true).def, 'master').params.some((p) => p.group === 'Matrix-6 keyboard settings'));
  assert.ok(!obj(make(false).def, 'master').params.some((p) => p.group === 'Matrix-6 keyboard settings'));
});

test('heard only: single positive values go as quick edits; negative ones, the matrix and the name are not sent', () => {
  const { def, unit } = make(false);
  const o = obj(def, 'patch'); const d = o.init(); const by = (k) => o.params.find((p) => p.key === k);
  assert.equal(unit.write, false, 'nothing is stored unless asked');
  assert.deepEqual(by('p21').send(99, {}, d), [msg.quickEdit(), msg.quick(21, 99)]);
  assert.deepEqual(by('p1').send(-5, {}, d), []);
  assert.deepEqual(by('m0src').send(1, {}, d), []);
  assert.equal(o.nameField.send(d), null);
  assert.equal(by('p21').sendKey, undefined, 'each value keeps its own place in the queue');
  // no message of the editor uses the command that stops the unit (07)
  for (const p of o.params) for (const m of list(p.send(1, {}, d))) assert.notEqual(m[3], 7);
});

test('written into the open patch: one whole patch per change, an older one waiting is replaced', async () => {
  const { def, unit } = make(false);
  const o = obj(def, 'patch'); const { sim, api } = wire(def);
  const d = await o.slots.fetch(api, 0, 42);
  assert.equal(sim.state.patch, 42); assert.equal(unit.patch, 42);
  o.target.set('1');
  assert.match(o.warning(), /patch 42/); assert.match(o.target.options()[1][1], /42/);
  const p = o.params.find((x) => x.key === 'm3amt');
  assert.equal(p.sendKey, 'patch');
  writeParam(d, p, -20); api.send(p.send(-20, {}, d));
  assert.deepEqual([...sim.state.patches[42]], [...storedPatch(d)]);
  assert.deepEqual([...sim.state.edit], [...storedPatch(d)]);
  // switching to "written" keeps the page's sound, a later Get reads the unit
  assert.deepEqual([...await o.fetch({ ...api, data: Uint8Array.from(d) })], [...d]);
  assert.deepEqual([...await o.fetch({ ...api, data: initPatch('OTHER') })], [...storedPatch(d)]);
  assert.match(o.sendAll.question(d, {}), /patch 42/);
  assert.match(o.slots.storeQuestion(0, 7, { names: { patch: new Map([['0:7', 'BRASS']]) } }), /07 BRASS/);
});

test('a failed read opens and changes nothing', async () => {
  const { def, unit } = make(false);
  const o = obj(def, 'patch'); const sent = [];
  const api = { ctx: {}, send: (m) => sent.push(m), request: async () => { throw new Error('no answer'); } };
  await assert.rejects(o.slots.fetch(api, 0, 9));
  assert.equal(unit.patch, 0); assert.equal(sent.length, 0);
  const bad = Uint8Array.from(msg.patch(3, initPatch())); bad[30] ^= 1;
  assert.throws(() => decodePatch(bad), /Checksum/);
});

test('splits and master settings', async () => {
  const { def } = make(true); const { sim, api } = wire(def);
  const s = obj(def, 'performance');
  const d = await s.slots.fetch(api, 0, 12);
  assert.equal(sim.state.mode, 'split'); assert.equal(sim.state.split, 12);
  s.nameField.set(d, 'pads!!too long'); assert.equal(s.nameField.get(d), 'PADS!!');
  assert.deepEqual(s.params[0].send(1, {}, d), [], 'not sent unless chosen');
  api.send(s.slots.store(0, 12, {}, d));
  assert.deepEqual([...await s.slots.fetch(api, 0, 12)], [...d]);
  const names = { names: { patch: new Map([['0:9', 'STRINGS']]) } };
  assert.deepEqual(s.params.find((p) => p.key === 'LEFTprog').dynamic(d, names).options[9], [9, '09 STRINGS']);
  const m = obj(def, 'master'); const t = initMaster();
  const ch = m.params.find((p) => p.key === 'g27');
  writeParam(t, ch, 5); assert.equal(t[11], 4, 'the channel in use follows');
  const out = ch.send(5, {}, t);
  assert.equal(out.length, 2, 'the table goes twice: the OS now and then ignores one'); api.send(out);
  assert.deepEqual([...sim.state.master], [...t]);
  assert.deepEqual([...decodeMaster(Uint8Array.from(out[0]))], [...t]);
});

test('complete dump: an entry per bank; library items; what a send replaces', () => {
  const { def } = make(false); const { sim } = wire(def);
  const got = [];
  for (const x of def.fullDump) {
    const st = x.request ? { ...def.requests.find((r) => r.label === x.request), ...x } : x;
    const r = sim.handle(Uint8Array.from(st.bytes())).map((y) => Uint8Array.from(y)).filter(st.accept);
    assert.equal(r.length, st.expect, st.label); got.push({ step: st, messages: r, count: r.length });
  }
  assert.deepEqual([...new Set(def.fullDump.map((x) => x.entry).filter(Boolean))], ['Patches 00-99', 'Splits 00-49']);
  const all = got.flatMap((x) => x.messages);
  assert.equal(all.length, 151);
  assert.deepEqual(all.map((x) => def.rewriteOnSend(x)?.length ?? 1).filter((n) => n > 1), [2], 'the master table goes twice');
  const items = def.libraryItems(all);
  assert.deepEqual(['patch', 'performance', 'master'].map((k) => items.filter((i) => i.object === k).length), [100, 50, 1]);
  assert.match(def.sendQuestion(all), /100 patches, 50 splits, the master settings/);
  assert.equal(def.sendQuestion([msg.request(3)]), null);
  assert.ok(all.every((x) => def.recognise(x)));
  assert.ok(!def.recognise(Uint8Array.from([0xf0, 0x10, 0x06, 0x0d, 0, 0xf7])));
});

test('translation: exact with the Matrix-1000, key tracking by this unit\'s values', () => {
  const { def } = make(true); const o = obj(def, 'patch'); const e = getDevice('oberheim-matrix6r');
  const d = initPatch('FAMILY'); d[26] = 77; d[104] = 3; d[105] = 20; d[106] = 1;
  const p = patchFromObject(e, def, o, d);
  assert.equal(p.common.extra.model, 'oberheim-matrix6r');
  const other = objectFromPatch(getDevice('oberheim-matrix1000'), m1000, m1000.objects[0], p);
  assert.deepEqual([...other.data], [...d]);
  const sem = { ...p.common }; delete sem.extra;
  assert.equal(o.toCommon(d).filter.keyTrack, 1);
  assert.equal(o.fromCommon({ ...sem, filter: { ...sem.filter, keyTrack: 0 } }, o.init()).data[29], 0, 'OFF');
  assert.equal(o.fromCommon({ ...sem, filter: { ...sem.filter, keyTrack: 1 } }, o.init()).data[29], 2, 'KEYBD');
  for (const id of ['oberheim-matrix6', 'oberheim-matrix6r']) assert.equal(deviceFamily(getDevice(id)), 'analog');
});

test('a split is a performance of two zones: exact in the family, zones and transpose from and to another maker', async () => {
  const { def } = make(false); const o = obj(def, 'performance'); const e = getDevice('oberheim-matrix6');
  const d = initSplit('BASLED'); d[9] = 0x100 - 12; d[14] = 0x100 - 10; d[16] = 7; d[17] = 42;
  const p = patchFromObject(e, def, o, d);
  assert.equal(p.kind, 'performance');
  assert.equal(p.common.keyMode, 'split'); assert.equal(p.common.splitPoint, 60);
  assert.deepEqual(p.common.parts.map((x) => [x.on, x.program, x.transpose, x.low, x.high]), [[true, 7, -12, 0, 59], [true, 42, 0, 60, 127]]);
  assert.ok(p.common.parts[0].level > p.common.parts[1].level);
  const r = make(true).def; const other = objectFromPatch(getDevice('oberheim-matrix6r'), r, obj(r, 'performance'), p);
  assert.equal(other.mode, 'translate'); assert.deepEqual([...other.data], [...d]);
  // through the zones alone: the same but the patches and the name
  const { extra, ...sem } = p.common; const back = o.fromCommon(sem, initSplit()).data;
  assert.ok(extra); assert.deepEqual([...back.subarray(8, 16)], [...d.subarray(8, 16)]);
  // the upper part first: it goes right; a layer covers all keys; more parts are reported
  const up = o.fromCommon({ keyMode: 'split', parts: [{ low: 65, high: 127, transpose: 40 }, { low: 0, high: 64 }, { low: 0, high: 127 }] }, initSplit());
  assert.deepEqual([up.data[8], up.data[11], up.data[12]], [64, 65, 24]);
  assert.ok(up.report.dropped.some((x) => /1 part/.test(x))); assert.ok(up.report.approximated.some((x) => /Transpose limited/.test(x)));
  const lay = o.fromCommon({ keyMode: 'layer', parts: [{ level: 1 }, { level: 0.5 }] }, initSplit()).data;
  assert.deepEqual([lay[8], lay[11], (lay[14] << 24) >> 24], [127, 0, -15]);
  assert.equal(o.toCommon(lay).keyMode, 'layer');
  const one = o.fromCommon({ keyMode: 'single', parts: [{}] }, initSplit()).data; assert.equal(o.toCommon(one).keyMode, 'single');
  // from and to a JP-8080 performance
  const jd = (await import('../js/devices/defs/roland-jp8080.js')).default; const jo = jd.objects.find((x) => x.key === 'performance'); const je = getDevice('roland-jp8080');
  const toJp = objectFromPatch(je, jd, jo, p); assert.equal(toJp.mode, 'translate'); assert.equal(jo.toCommon(toJp.data).splitPoint, 60);
  const fromJp = objectFromPatch(e, def, o, patchFromObject(je, jd, jo, toJp.data));
  assert.deepEqual([fromJp.data[8], fromJp.data[11]], [59, 60]);
});

test('split names decode from the unit\'s 6-bit letters', () => {
  const d = initSplit('ABCDEF'); const raw = Uint8Array.from(d); for (let i = 0; i < 8; i++) raw[i] &= 0x3f;
  assert.deepEqual([...decodeSplit(Uint8Array.from(msg.split(1, raw)))], [...d]);
});
