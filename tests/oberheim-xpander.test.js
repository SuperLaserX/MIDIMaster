// Oberheim Xpander / Matrix-12: every byte a parameter, the two ways of editing, the modulation changes, the simulator's round
// trips, the complete dump, the two multis, translation. The checks against the units' own OS: oberheim-xpander-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { deviceFamily } from '../js/devices/families.js';
import { makeXpander, msg, initSingle, initMulti, storedSingle, modChanges, toMatrix12, toXpander } from '../js/devices/defs/oberheim-xpander.js';

const make = (m12) => makeXpander(m12 ? { name: 'Matrix-12', id: 'oberheim-matrix12', m12 } : { name: 'Xpander', id: 'oberheim-xpander', m12 });
const list = (out) => (!out?.length ? [] : typeof out[0] === 'number' ? [out] : [...out]);
function wire(def) {
  const sim = def.simulate(); const sent = [];
  const send = (out) => list(out).flatMap((b) => { sent.push(Array.from(b)); return sim.handle(Uint8Array.from(b)) || []; });
  return { sim, sent, api: { ctx: { channel: 0 }, data: null, send, request: async (b, match, dec) => { const r = send(b).map((x) => Uint8Array.from(x)).find(match); assert.ok(r, 'a reply'); return dec(r); } } };
}
const obj = (def, k) => def.objects.find((o) => o.key === k);
const param = (o, k) => o.params.find((p) => p.key === k);

test('every byte of the single and the multi is a parameter with a value in range', () => {
  for (const m12 of [false, true]) {
    const { def } = make(m12);
    for (const o of def.objects) {
      const d = o.init(); const covered = new Set(o.params.map((p) => p.offset));
      for (let i = 0; i < o.size - 8; i++) assert.ok(covered.has(i), `${o.key} byte ${i}`);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      for (const p of o.params) {
        const v = readParam(d, p);
        if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key}=${v}`); else assert.ok(v >= p.min && v <= p.max, `${p.key}=${v}`);
        assert.ok(formatParam(p, v));
      }
    }
  }
});

test('nothing is stored unless asked; a live change shows its page first; more than five changes are split', async () => {
  const { def, unit } = make(false); const o = obj(def, 'patch'); const { sim, sent, api } = wire(def);
  const d = await o.slots.fetch(api, 0, 7); sent.length = 0;
  const f = param(o, 'ffreq'); writeParam(d, f, 99); api.send(f.send(99, {}, d));
  assert.deepEqual(sent, [msg.page(0x22, 0), [0xf0, 0x10, 2, 0x0a, 0, 8, 0, 0, 0, 99, 0, 0xf7]]);
  const t = param(o, 'o1det'); writeParam(d, t, -3); api.send(t.send(-3, {}, d));
  assert.equal(sim.state.edit[1], 253); assert.equal(f.sendKey, 'o1det', 'the key of the message just built');
  await o.actions[0].run({ ...api, data: d });
  assert.ok(sent.every((m) => m[3] !== 0x0a || (m.length - 5) / 7 <= 5));
  assert.ok(sent.every((m) => m[0] !== 0xf0 || m[3] !== 0x01), 'no store');
  assert.equal(o.nameField.send(d, {}), null);
  unit.write = true; const out = f.send(99, {}, d); assert.equal(out[0][3], 1); assert.equal(f.sendKey, 'patch');
});

test('modulations: every change leaves the unit with the page\'s set, whatever its order', () => {
  let seed = 5; const r = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 4294967296) * n); };
  const set = (l) => l.map((m) => `${m.src}/${m.amt}/${m.dst}`).sort().join();
  let slots = Array(20).fill(null);
  for (let k = 0; k < 300; k++) {
    const want = Array.from({ length: r(21) }, (_, i) => ({ src: r(27), amt: r(64) | (r(4) << 6), dst: (i * 7 + r(3)) % 47 }));
    const c = modChanges(slots, want);
    assert.equal(set(c.slots.filter(Boolean)), set(want)); assert.equal(c.slots.length, 20); slots = c.slots;
  }
  assert.deepEqual(modChanges(slots, slots.filter(Boolean)).msgs, []);
  const one = [{ src: 1, amt: 5, dst: 0 }, ...Array(19).fill(null)];
  assert.equal(modChanges(one, [{ src: 1, amt: 9, dst: 0 }]).amountsOnly, true, 'may be replaced by a later one in the queue');
  assert.equal(modChanges(one, [{ src: 2, amt: 5, dst: 0 }]).amountsOnly, false, 'must go out');
});

test('changes that must go out have a queue key of their own', async () => {
  const { def } = make(true); const o = obj(def, 'patch'), u = obj(def, 'performance'); const { sim, api } = wire(def);
  const p = param(o, 'm0src'); assert.deepEqual(p.send(3, {}, o.init()), [], 'no sound opened: the unit\'s modulations are not known');
  const d = await o.slots.fetch(api, 0, 1); const keys = [];
  for (const v of [3, 4]) { writeParam(d, p, v); api.send(p.send(v, {}, d)); keys.push(p.sendKey); }
  assert.notEqual(keys[0], keys[1]);
  const x = await u.slots.fetch(api, 0, 2); const q = param(u, 'v9patch'); writeParam(x, q, 42); api.send(q.send(42, { channel: 0 }, x));
  assert.equal(sim.state.editMulti[98 + 9], 42); assert.equal(sim.state.mode, 'multi');
  writeParam(d, p, 5); api.send(p.send(5, {}, d)); assert.equal(sim.state.mode, 'single'); assert.match(p.sendKey, /^step/);
});

test('written into the open memory; a failed read opens and changes nothing', async () => {
  for (const m12 of [false, true]) {
    const { def, unit } = make(m12); const { sim, api } = wire(def); const o = obj(def, 'patch'), u = obj(def, 'performance');
    const d = await o.slots.fetch(api, 0, 42); o.target.set('1');
    assert.match(o.warning(), /single 42/);
    const p = param(o, 'm3amt'); for (const [k, v] of [['m3src', 12], ['m3dst', 6], ['m3amt', -20]]) writeParam(d, param(o, k), v);
    api.send(p.send(-20, { channel: 0 }, d));
    assert.deepEqual([...sim.state.singles[42]], [...storedSingle(d)]); assert.deepEqual([...sim.state.edit], [...storedSingle(d)]);
    assert.match(o.slots.storeQuestion(0, 7, { names: { patch: new Map([['0:7', 'BRASS']]) } }), /07 BRASS/);
    const x = await u.slots.fetch(api, 0, 9); api.send(u.slots.store(0, 9, {}, x)); assert.deepEqual([...await u.slots.fetch(api, 0, 9)], [...x]);
    const sent = []; const dead = { ctx: {}, send: (m) => sent.push(m), request: async () => { throw new Error('no answer'); } };
    await assert.rejects(o.slots.fetch(dead, 0, 8)); await assert.rejects(u.slots.fetch(dead, 0, 8));
    assert.deepEqual([unit.patch, unit.multi, sent.length], [42, 9, 0]);
  }
});

test('complete dump: an entry per bank; library items; what a send replaces', () => {
  for (const m12 of [false, true]) {
    const { def } = make(m12); const { sim } = wire(def); const all = [];
    for (const st of def.fullDump) { const r = sim.handle(Uint8Array.from(st.bytes())).map((y) => Uint8Array.from(y)).filter(st.accept); assert.equal(r.length, st.expect, st.label); all.push(...r); }
    assert.deepEqual([...new Set(def.fullDump.map((x) => x.entry))], ['Singles 00-99', 'Multis 00-99']);
    assert.deepEqual(['patch', 'performance'].map((k) => def.libraryItems(all).filter((i) => i.object === k).length), [100, 100]);
    assert.match(def.sendQuestion(all), /100 singles and 100 multis/); assert.equal(def.sendQuestion([msg.request(0, 1)]), null);
    assert.ok(all.every((x) => def.recognise(x) && !def.isRequest(x) && def.rewriteOnSend(x) === null));
    assert.match(def.describe(all[3]), /single 03 "INIT 03"/);
  }
});

test('zone limits stay in order, a key range by itself', () => {
  const { def } = make(true); const o = obj(def, 'performance'); const d = o.init();
  writeParam(d, param(o, 'z2high'), 60); writeParam(d, param(o, 'z2low'), 90); assert.equal(readParam(d, param(o, 'z2low')), 60);
});

test('singles are the same on both; multis convert, one way exact', () => {
  const X = make(false).def, M = make(true).def; const [ex, em] = ['oberheim-xpander', 'oberheim-matrix12'].map(getDevice);
  const d = initSingle('FAMILY'); d[14] = 9; d[128] = 20; d[129] = 0xc5;
  assert.deepEqual([...objectFromPatch(em, M, obj(M, 'patch'), patchFromObject(ex, X, obj(X, 'patch'), d)).data], [...d]);
  const x = initMulti(false, 'LAYERS'); x[26] = 2; x[27] = 9 + 4; x[34] = 3; x[44] = 7; x[39] = 40;
  const p = patchFromObject(ex, X, obj(X, 'performance'), x);
  const big = objectFromPatch(em, M, obj(M, 'performance'), p);
  assert.deepEqual([...big.data], [...toMatrix12(x)]);
  assert.equal(big.data[24], 2); assert.equal(big.data[25], 6 + 4, 'CH 5');
  const back = toXpander(big.data); assert.deepEqual([...back.data], [...x]); assert.deepEqual(back.lost, []);
  const y = initMulti(true); y[27] = 4; y[18] = 5; y[104] = 9;
  assert.deepEqual(toXpander(y).lost, ['Voice detune', 'voice 4 in zone 5 → zone 1', 'Voices 7 to 12']);
  // sent from the library, the other model's multi goes in this unit's form and into its own number
  const [out] = M.rewriteOnSend(Uint8Array.from(msg.multi(37, x))); assert.deepEqual(out, msg.multi(37, toMatrix12(x)));
  assert.deepEqual([...obj(X, 'performance').fromSyx([Uint8Array.from(msg.multi(1, toMatrix12(x)))])], [...x]);
  for (const id of ['oberheim-xpander', 'oberheim-matrix12']) assert.equal(deviceFamily(getDevice(id)), 'analog');
});

test('translation: a single through the shared model alone keeps the sound', () => {
  const { def } = make(false); const o = obj(def, 'patch'); const d = o.init();
  for (const [k, v] of [['o1saw', 0], ['o1pul', 1], ['o1pw', 20], ['o2freq', 19], ['o2det', 4], ['o2vol', 40], ['ffreq', 70], ['fres', 30], ['fmode', 7], ['fkbd', 0], ['e1a1', 9], ['e1d2', 33], ['e1s3', 12], ['e2r4', 25], ['l1speed', 44], ['l1wave', 3], ['m0amt', -40], ['m2src', 19], ['m2amt', 10], ['m2dst', 6]]) writeParam(d, param(o, k), v);
  const { extra, ...sem } = o.toCommon(d); assert.equal(extra.family, 'oberheim-xpander');
  assert.deepEqual([sem.filter.type, sem.filter.slope, sem.osc[1].coarse, sem.osc[0].wave], ['bpf', 12, 7, 'square']);
  const { data, report } = o.fromCommon(sem, initSingle('BACK')); const g = (k) => readParam(data, param(o, k));
  for (const k of ['o1pul', 'o1pw', 'o2freq', 'o2det', 'o2vol', 'ffreq', 'fres', 'fmode', 'fkbd', 'e1a1', 'e1d2', 'e1s3', 'e2r4', 'l1speed', 'l1wave', 'm0amt']) assert.equal(g(k), readParam(d, param(o, k)), k);
  assert.ok(Array.from({ length: 20 }, (_, i) => [g(`m${i}src`), g(`m${i}amt`), g(`m${i}dst`)].join()).includes('19,10,6'));
  assert.deepEqual(report.dropped, []); assert.equal(o.name(data).trim(), 'BACK');
});

test('performances of other makers: a zone and a share of the voices for each part', async () => {
  const { def } = make(true); const o = obj(def, 'performance'); const e = getDevice('oberheim-matrix12');
  const c = { kind: 'performance', keyMode: 'split', splitPoint: 60, parts: [{ low: 0, high: 59, channel: 2, transpose: -12, level: 1, pan: -1 }, { low: 60, high: 127, transpose: 40, level: 0.5 }] };
  const { data, report } = o.fromCommon(c, o.init());
  const g = (k) => readParam(data, param(o, k));
  assert.deepEqual([g('z0ch'), g('z0low'), g('z0high'), g('z1ch'), g('z1low'), g('z1high')], [2, 0, 59, 16, 60, 127]);
  assert.deepEqual([g('v0in'), g('v5in'), g('v6in'), g('v11in'), g('v0trans'), g('v6trans'), g('v0pan'), g('v6vol')], [0, 0, 1, 1, -12, 24, 0, 32]);
  assert.ok(report.approximated.some((x) => /Transpose limited/.test(x)));
  const back = o.toCommon(data); assert.equal(back.keyMode, 'split'); assert.equal(back.splitPoint, 60); assert.equal(back.parts.length, 2); assert.equal(back.parts[0].channel, 2);
  const jd = (await import('../js/devices/defs/roland-jp8080.js')).default; const jo = jd.objects.find((x) => x.key === 'performance');
  const toJp = objectFromPatch(getDevice('roland-jp8080'), jd, jo, patchFromObject(e, def, o, data)); assert.equal(toJp.mode, 'translate'); assert.equal(jo.toCommon(toJp.data).splitPoint, 60);
});
