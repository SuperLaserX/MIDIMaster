// U-220 and U-20 (js/devices/defs/roland-u220*.js, roland-u20.js): settings and their bytes, messages, reading and storing in demo
// mode, files, the translator. tests/roland-u220-emu.test.js checks the same against the units' own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../js/devices/defs/roland-u220-data.js';
import u220 from '../js/devices/defs/roland-u220.js';
import u20 from '../js/devices/defs/roland-u20.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readBankNames } from '../js/devices/generic/objects.js';
import { step } from './helpers/random.js';

const UNITS = [['U-220', u220], ['U-20', u20]];
const obj = (def, key) => def.objects.find((o) => o.key === key);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const byKey = (o, k) => o.params.find((p) => p.key === k);
let seed = 3; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } return o.key === 'chord' ? o.fromSyx(o.toSyx(d, {}).map((m) => Uint8Array.from(m))) : d; };
const bytes = (ms) => list(ms).map((m) => Uint8Array.from(m));

function open(def) {
  const t = new LoopbackTransport({ sysex: '41', model: 'U-220' }, def), client = new DeviceClient(t, { minGap: 0, timeout: 500, bytesPerSecond: 1e6 }), said = [];
  const names = {}, g = {
    client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 16, slotNames: names, setSlotName(k, b, i, n) { (names[k] ??= new Map()).set(`${b}:${i}`, n); }, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); },
    get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names, settings: {} }; },
  };
  const send = (out) => { for (const m of list(out)) client.send(Uint8Array.from(m)).catch(() => {}); };
  const api = { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) };
  const load = async (key) => { const d = await obj(def, key).fetch(api); g.setObjectData(key, d); return d; };
  return { g, st: t.sim.state, send, api, said, load };
}

for (const [name, def] of UNITS) {
  const ctx = { deviceId: 3, data: {}, loaded: new Set() };
  test(`${name} settings: every value fits its bits and leaves the others alone`, () => {
    for (const o of def.objects) {
      const base = o.init(), one = o.params.length > 300 ? o.params.filter((_, i) => i < 60 || i % 97 === 0) : o.params, whole = base.slice();
      for (const p of one) for (const v of values(p)) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`);
        for (const q of one) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${o.key} ${p.key} ${v} moves ${q.key}`);
      }
      for (const p of o.params) writeParam(whole, p, values(p).at(-1)); for (const p of o.params) assert.equal(readParam(whole, p), values(p).at(-1), `${o.key} ${p.key}`);
    }
    assert.equal(U.TONES.length, 128); assert.equal(U.toneLabel(0, 1), 'I-002 A.PIANO 2'); assert.equal(U.toneLabel(8, 0), '08-001 FANTASIA');
    const t = obj(def, 'patch'), d = t.init(), tone = byKey(t, 'tone'); assert.equal(tone.dynamic(d).options[127][1], '128 DRUMS'); writeParam(d, byKey(t, 'media'), 5); writeParam(d, tone, 60); assert.match(tone.dynamic(d).options.at(-1)[1], /not on this card/);
  });

  test(`${name} messages: one setting, whole objects, files`, () => {
    for (const o of def.objects) {
      const d = random(o), out = bytes(o.toSyx(d, ctx)); assert.ok(out.every((m) => def.isOwn(m) && m[2] === (o.key === 'system' ? 3 : 3)));
      const back = o.fromSyx(out), want = d.slice(); if (o.key === 'system') want[5] |= 0x20; assert.deepEqual(back, want, o.key);
      if (['map', 'system', 'chord'].includes(o.key)) continue;
      for (const p of o.params.filter((_, i) => i < 130 || i % 53 === 0)) { const before = d.slice(); writeParam(before, p, values(p)[0]); assert.deepEqual(o.receive(Uint8Array.from(o.sendParam(p, 0, d, ctx)), before), d, `${o.key} ${p.key}`); }
      const e = o.nameField.set(d, 'Hello <1>'); assert.equal(o.name(o.receive(Uint8Array.from(o.nameField.send(e, ctx)), d)), 'Hello <1>');
    }
    const p = obj(def, 'performance'), d = p.init(); writeParam(d, byKey(p, 'p4_level'), 99);
    assert.deepEqual(p.sendParam(byKey(p, 'p4_level'), 99, d, ctx).slice(0, 9), [0xf0, 0x41, 3, 0x2b, 0x12, 0x10, 5, 0x47, 99]);
    assert.equal(def.describe(Uint8Array.from(p.sendParam(byKey(p, 'p4_level'), 99, d, ctx))), `${name} Part 5 Level 99 (device ID 4)`);
    assert.match(def.describe(Uint8Array.from(def.requests[0].bytes(ctx))), /request: setup \(device ID 4\)/);
    const bad = bytes(p.toSyx(d, ctx))[0]; bad[20] ^= 1; assert.equal(def.describe(bad), `${name} message (device ID 4)`); assert.ok(def.skipOnSend(bad));
    // never sent: the service, panel and memory areas of the OS, the raw card, a drum key past the set
    for (const a of [[8, 0, 0], [0x60, 0, 0], [0x70, 0, 0], [0x78, 0, 0], [0x7f, 0x7f, 0], [0x11, 99, 4], [0x11, 34, 4]]) assert.ok(def.skipOnSend(Uint8Array.from(U.write(3, a, [1, 0]))), a.join(' '));
    // a setup from elsewhere keeps the ID in use and Rx SysEx On
    const s = obj(def, 'system'), off = s.init(); off[5] = 9; const [m] = def.rewriteOnSend(Uint8Array.from(U.write(7, [0, 0, 0], U.nib(off))), ctx); assert.equal(m[2], 3); assert.equal(s.fromSyx([Uint8Array.from(m)])[5] & 0x3f, 0x23);
  });

  test(`${name} connects: finds the device ID, reads what is played, names the memory`, async () => {
    const x = open(def), P = obj(def, 'performance'), T = obj(def, 'patch'); x.st.setup()[5] = 0x20 | 4;
    const d = await x.load('performance'); assert.equal(x.g.deviceId, 4); assert.match(x.said[0], /Device ID 5/); assert.deepEqual(d, x.st.at('performance', true, 0));
    T.target.set('3'); assert.deepEqual(await x.load('patch'), x.st.at('patch', true, 3)); T.target.set('0');
    await readBankNames(x.g, T, 0); await readBankNames(x.g, obj(def, 'rhythm'), 0); const lists = byKey(P, 'p0_timbre').dynamic(d, x.g.ctx).options; assert.equal(lists[127][1], name === 'U-220' ? 'T-128 DRUMS' : 'B88 DRUMS'); assert.match(byKey(P, 'r_set').dynamic(d, x.g.ctx).options[2][1], /3 Demo kit 3$/);
    // a new timbre number: the unit loads it, the Timbre page reads it again when it is that part's
    const p = byKey(P, 'p0_timbre'); await x.load('patch'); writeParam(d, p, 77); x.send(P.sendParam(p, 77, d, x.g.ctx)); await x.g.client.drain(); assert.ok(!x.g.loadedKeys.has('patch')); assert.deepEqual(x.st.at('patch', true, 0), x.st.get('patch', 0, 77));
    await x.load('patch'); const q = byKey(P, 'p1_timbre'); P.sendParam(q, 77, d, x.g.ctx); assert.ok(x.g.loadedKeys.has('patch'));
    // the unit keeps its device ID whatever a setup says: the page only shows it
    const S = obj(def, 'system'), id = byKey(S, 'dev'), s = await x.load('system'), other = s.slice(); assert.equal(id.readOnly, true); writeParam(other, id, 30); writeParam(other, byKey(S, 'tune'), 99); x.send(S.sendAll.build(other, x.g.ctx)); await x.g.client.drain();
    writeParam(s, byKey(S, 'tune'), 99); assert.equal(x.g.deviceId, 4); assert.deepEqual(await x.load('system'), s);
    x.st.setup()[5] &= ~0x20; await assert.rejects(() => S.fetch(x.api), /Set Rx SysEx to On/);
  });

  test(`${name} memory: a place read, played, stored and read back`, async () => {
    const x = open(def); await x.load('performance');
    for (const o of def.objects.filter((y) => y.slots)) for (const [bank] of o.slots.banks) {
      const n = o.slots.count - 1, d = random(o), area = x.st.at(o.key, false, bank), before = area.slice();
      x.send(o.slots.store(bank, n, x.g.ctx, d)); assert.equal(await o.slots.stored(x.api, bank, n, d), true, o.key); before.set(d, n * o.size); assert.deepEqual(area, before, 'only that place'); assert.deepEqual(await o.slots.fetch(x.api, bank, n), d);
      await o.slots.play(x.api, bank, n); await x.g.client.drain(); assert.deepEqual(x.st.at(o.key, true, 0), d); assert.ok(o.slots.storeQuestion(bank, n, x.g.ctx).startsWith('Replace '));
      if (o.key === 'performance') for (const p of U.PARTS) assert.deepEqual(x.st.at('patch', true, p), x.st.get('patch', bank, readParam(d, byKey(o, `p${p}_timbre`))), `timbre ${p} of bank ${bank}`);
    }
    if (def === u20) { x.st.noCard = true; const o = obj(def, 'patch'); x.g.transport.sim.state.noCard = true; await assert.rejects(() => o.slots.fetch(x.api, 1, 0), /RAM card does not answer/); }
  });

  test(`${name} files: a whole dump as its items, sent back`, () => {
    const x = open(def), sim = x.g.transport.sim, c = x.g.ctx, msgs = def.requests.flatMap((r) => sim.handle(Uint8Array.from(r.bytes(c)))).map((m) => Uint8Array.from(m));
    assert.equal(msgs.length, def.fullDump.reduce((n, s) => n + s.expect, 0)); for (const s of def.fullDump) assert.equal(msgs.filter((m) => s.accept(m)).length, s.expect, s.request);
    const items = def.libraryItems(msgs), banks = def === u20 ? 2 : 1; assert.equal(items.length, banks * (64 + 128 + 4 + (def === u20 ? 72 : 0)) + 1 + 1 + 6 + 1 + (def === u20 ? 3 : 1)); assert.ok(items.every((i) => i.object));
    assert.match(def.sendQuestion(msgs), /This replaces .*timbres/); assert.equal(def.sendQuestion(items.find((i) => /^Timbre [TI]-/.test(i.label)).msgs), null);
    const y = open(def); for (const o of def.objects) for (const d of [y.st.at(o.key, true, 0)]) d?.fill(0); y.st.setup().set(obj(def, 'system').init());
    for (const m of msgs) for (const z of def.rewriteOnSend(m, c)) y.g.transport.sim.handle(Uint8Array.from(z)); assert.deepEqual(y.st.area, x.st.area);
    assert.equal(def.libraryItems([msgs.find((m) => /patch being played/.test(def.describe(m)) && !/keyboard/.test(def.describe(m)))]).at(-1).key, 'other');
  });

  test(`${name} translator: exact between the units' sounds, the nearest tone for others`, () => {
    for (const key of ['performance', 'patch', 'rhythm']) { const o = obj(def, key), d = random(o); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d, key); }
    const T = obj(def, 'patch'), t = T.fromCommon({ model: 1, kind: 'patch', name: 'Warm Rhodes', osc: [{ on: true, wave: 'saw', coarse: -12 }], filter: { cutoff: 0.5 }, amp: { env: { attack: 1, release: 0 } } }, T.init());
    assert.equal(U.TONES[readParam(t.data, byKey(T, 'tone'))], 'E.PIANO 1'); assert.equal(t.choices.length, 1); assert.ok(t.report.dropped.some((x) => /Filter/.test(x))); assert.deepEqual(['coarse', 'envA', 'envR'].map((k) => readParam(t.data, byKey(T, k))), [-12, -7, 7]);
    const R = obj(def, 'rhythm'), r = R.toCommon(random(R)); delete r.extra; const back = R.fromCommon(r, R.init()).data; assert.deepEqual(R.toCommon(back).notes.map((n) => n.note), r.notes.map((n) => n.note));
    const P = obj(def, 'performance'), c = P.toCommon(random(P)); delete c.extra; const p = P.fromCommon(c, P.init()).data; for (const k of ['p0_level', 'p3_pan', 'r_ch']) if (readParam(p, byKey(P, k)) !== undefined) assert.ok(values(byKey(P, k)).includes(readParam(p, byKey(P, k))));
  });
}

test('patches between a U-220 and a U-20: threshold and velocity range, outputs', () => {
  const A = obj(u220, 'performance'), B = obj(u20, 'performance'), d = A.init(), set = (o, x, k, v) => writeParam(x, byKey(o, k), v), get = (o, x, k) => readParam(x, byKey(o, k));
  set(A, d, 'p0_above', 0); set(A, d, 'p0_thresh', 70); set(A, d, 'p1_above', 1); set(A, d, 'p1_thresh', 69); set(A, d, 'p2_out', 4);
  const t = B.fromCommon(A.toCommon(d), B.init()), e = t.data;
  assert.deepEqual(['p0_vLo', 'p0_vHi', 'p1_vLo', 'p1_vHi', 'p2_vLo', 'p2_vHi', 'p2_out'].map((k) => get(B, e, k)), [70, 127, 1, 69, 1, 127, 3]); assert.ok(t.report.approximated.some((x) => /Dir2/.test(x)));
  // the same from a file, in messages that cut the patches anywhere
  const all = Array.from({ length: 64 }, () => Array.from(d)).flat(), out = U.blocks(3, [3, 0, 0], all).flatMap((m) => u20.rewriteOnSend(Uint8Array.from(m), { deviceId: 16 })).map((m) => Uint8Array.from(m));
  for (const x of u20.libraryItems(out)) assert.deepEqual(x.data, e); assert.equal(u20.libraryItems(out).length, 64);
  const back = A.fromCommon(B.toCommon(e), A.init()).data; assert.deepEqual(['p0_above', 'p0_thresh', 'p1_above', 'p1_thresh'].map((k) => get(A, back, k)), [0, 70, 1, 69]);
  set(B, e, 'p0_vHi', 100); assert.ok(A.fromCommon(B.toCommon(e), A.init()).report.approximated.some((x) => /70-100/.test(x)));
  // timbres and rhythm sets are the same bytes
  for (const k of ['patch', 'rhythm']) { const x = random(obj(u20, k)); assert.deepEqual(obj(u220, k).fromCommon(obj(u20, k).toCommon(x), obj(u220, k).init()).data, x); }
});

test('U-20 chords: notes from the front, a key\'s notes sent together', () => {
  const C = obj(u20, 'chord'), ctx = { deviceId: 16, data: {}, loaded: new Set() }, d = C.init(), p = byKey(C, 'n4_3'); writeParam(d, p, 7);
  const out = C.sendParam(p, 7, d, ctx); assert.equal(out.length, 8); assert.equal(readParam(d, byKey(C, 'n4_0')), 7); assert.equal(readParam(d, p), -128); let e = C.init(); for (const m of out) e = C.receive(Uint8Array.from(m), e) ?? e; assert.deepEqual(e, d);
  C.target.set('1'); assert.equal(C.receive(Uint8Array.from(out[0]), d), null); assert.equal(C.toSyx(d, ctx)[0][6], 4); C.target.set('0');
});

test('U-220 program maps: one entry changed alone', () => {
  const M = obj(u220, 'map'), x = open(u220), d = M.init(), p = byKey(M, 't300'); writeParam(d, p, 5); x.send(M.sendParam(p, 5, d, x.g.ctx));
  return x.g.client.drain().then(() => { assert.deepEqual(x.st.at('map', true, 0), d); assert.equal(p.dynamic(d, { names: { patch: new Map([['0:5', 'Mine']]) } }).options[5][1], 'T-006 Mine'); });
});
