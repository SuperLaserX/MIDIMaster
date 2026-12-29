// The Kawai MP7, MP7SE, MP11 and MP11SE editors without a unit and without firmware: messages both ways, files, the demo unit and the Head Library.
// Against the units' own programs: tests/kawai-mp7*-emu.test.js, kawai-mp11*-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as D from '../js/devices/defs/kawai-mp7-data.js';
import * as P from '../js/devices/defs/kawai-mp7-params.js';
import * as M from '../js/devices/defs/kawai-mp7-protocol.js';
import { any, differ } from './helpers/kawai-mp7.js';

const KINDS = ['mp7', 'mp7se', 'mp11', 'mp11se'], DEFS = Object.fromEntries(await Promise.all(KINDS.map(async (k) => [k, (await import(`../js/devices/defs/kawai-${k}.js`)).default])));
const { upTo } = M, ctx = () => ({ channel: 0, data: {} }), dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }, by = (o, k) => o.params.find((p) => p.key === k);

test('names, ranges and first values fit', () => {
  for (const k of KINDS) {
    const o = DEFS[k].objects[0], d = o.init(); assert.equal(d.length, P.KINDS[k].size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p0 of o.params) { const p = { ...p0, ...p0.dynamic?.(d) }, v = readParam(d, p); if (p.hidden) continue; if (p.options) assert.ok(p.options.some((x) => x[0] === v), `${k} ${p.key} = ${v}`); else assert.ok(v >= p.min && v <= p.max, `${k} ${p.key} = ${v}`); }
    assert.equal(o.name(o.nameField.set(d, 'A name of fourteen and more')), 'A name of four'); assert.equal(D.TONES[k].length > 30, true);
  }
});

test('messages hold what the page shows, and come back', () => {
  for (const k of KINDS) for (const s of [1, 2, 3]) { const def = DEFS[k], o = def.objects[0], d = any(k, def, dice(s)), back = o.fromSyx(o.toSyx(d, ctx())); assert.deepEqual(differ(k, def, back, d), [], `${k} ${s}`); }
});

test('the messages of the manuals', () => {
  const one = (k, key, v) => { const o = DEFS[k].objects[0], d = o.init(); writeParam(d, by(o, key), v); return o.sendParam(by(o, key), v, d, { channel: 2, data: {} }).map((m) => m.map((x) => x.toString(16).padStart(2, '0')).join(' ')); };
  assert.deepEqual(one('mp7se', 'p2.volume', 99), ['f0 40 02 10 00 13 55 01 01 63 f7']); assert.deepEqual(one('mp11se', 'z1.volume', 99), ['f0 40 02 10 00 14 55 01 03 63 f7']); assert.deepEqual(one('mp7', 'p1.volume', 99), ['f0 40 02 10 00 11 40 01 70 01 63 f7']); assert.deepEqual(one('mp11', 'p1.volume', 99), ['f0 40 02 10 00 12 40 01 70 01 63 f7']);
});

test('no message but settings: nothing that stores, resets or loads', () => {
  for (const k of KINDS) for (const o of DEFS[k].objects) for (const m of o.sendAll.build(o.init(), ctx())) { assert.equal(m[3], 0x10); assert.equal(m[5], P.KINDS[k].id); if (P.KINDS[k].se) assert.ok(m[6] >= 0x50 && m[6] <= 0x59); else assert.equal(m[6], 0x40); }
});

test('files: one setup, all setups, a backup, and files of another model', () => {
  for (const k of KINDS) {
    const def = DEFS[k], o = def.objects[0], r = dice(6), n = M.COUNT(k), one = P.putName(any(k, def, r), 'One'), list = upTo(n).map((i) => P.putName(o.init(), `Nr ${i}`)); list[7] = one;
    assert.deepEqual(M.setupsIn(k, M.setupFile(k, one)), [one]); const all = M.allFile(k, list); assert.equal(all.length, 16 + n * P.KINDS[k].size); assert.deepEqual(M.setupsIn(k, all).map(P.nameOf), list.map(P.nameOf)); assert.deepEqual(M.setupsIn(k, all)[7], one);
    for (const j of KINDS) if (j !== k) assert.equal(M.setupsIn(j, all), null); assert.equal(M.setupsIn(k, all.subarray(0, 5000)), null); assert.equal(def.readFile('x', all).length, n); assert.equal(def.files[0].patches(M.setupFile(k, one))[0].name, 'One');
  }
});

/** The page's side of the app, with the demo unit at the other end. */
function app(def) { const u = def.simulate(), hear = new Set(), c = ctx(), g = { ctx: c, transport: { on: (_k, f) => { hear.add(f); return () => hear.delete(f); } }, client: { send: async (m) => { for (const x of u.handle(m) ?? []) queueMicrotask(() => { for (const f of [...hear]) f(Uint8Array.from(x)); }); } } }; return { u, api: { g, ctx: c, send: (m) => g.client.send(m) } }; }
test('the demo unit takes a setup and the SE models give it back', async () => {
  for (const k of KINDS) {
    const def = DEFS[k], o = def.objects[0], d = any(k, def, dice(8)), { u, api } = app(def); for (const m of o.sendAll.build(d, ctx())) u.handle(Uint8Array.from(m)); assert.deepEqual(differ(k, def, u.st.now, d), [], k);
    if (P.KINDS[k].se) { const got = await def._test.readSetup(api); assert.deepEqual(differ(k, def, got, d), [], `${k} read`); const sys = await def._test.readSystem(api); assert.deepEqual([...sys], [...u.st.sys]); }
    const s = o.slots, n = 9; for (const m of s.recall(s.banks[1][0], n % s.count, ctx())) u.handle(Uint8Array.from(m)); assert.equal(P.nameOf(u.st.now), P.nameOf(u.mem[s.count + (n % s.count)]));
  }
});

test('what is changed on the panel is seen here', () => {
  for (const k of KINDS) { const def = DEFS[k], o = def.objects[0], d = o.init(), e = Uint8Array.from(d); writeParam(e, by(o, 'p1.volume'), 33); const m = o.sendParam(by(o, 'p1.volume'), 33, e, ctx())[0]; const got = o.receive(Uint8Array.from(m), d, ctx()); assert.equal(readParam(got, by(o, 'p1.volume')), 33); assert.match(def.describe(m), /volume/i); }
});

test('Head Library: own setups come back whole, others by name', () => {
  for (const k of KINDS) {
    const def = DEFS[k], o = def.objects[0], d = P.putName(any(k, def, dice(3)), 'Whole'), c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.deepEqual(o.fromCommon(c).data, d);
    for (const j of KINDS) if (j !== k) { const x = DEFS[j].objects[0], got = x.fromCommon(o.toCommon(o.init())); assert.equal(P.nameOf(got.data), 'New setup'); assert.equal(readParam(got.data, by(x, 'p1.volume')), 100); assert.ok(got.report.mapped.length); }
    const parts = [{ on: true, name: 'Concert Grand', level: 1, pan: 0, low: 60, high: 108, transpose: 12 }, { on: true, name: 'Warm Strings', level: 0.5, pan: 0.5, low: 21, high: 59 }], got = o.fromCommon({ name: 'From elsewhere', parts, effects: { reverb: { type: 'Hall', time: 0.4, level: 0.5 } } }), e = got.data; assert.equal(P.nameOf(e), 'From elsewhere'); const on = upTo(P.KINDS[k].parts.length).filter((p) => e[P.INT(k, p)] === 1);
    assert.equal(on.length, 2, k); assert.ok(on.some((p) => /string/i.test(D.TONES[k][P.toneOf(k, e, p)])), `${k} strings`); assert.deepEqual(on.map((p) => readParam(e, by(o, `p${p + 1}.low`))).sort((a, b) => a - b), [21, 60]);
  }
});
