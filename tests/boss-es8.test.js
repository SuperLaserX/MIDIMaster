// Boss ES-8: settings, the loop structure and its picture, messages, the editor against its demo unit. Against its OS: boss-es8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as X, patchName, nameOf, setName, get, put, pack, unpack, request, live, blockOf } from '../js/devices/defs/boss-es8.js';
import * as PATH from '../js/devices/defs/boss-es8-path.js';
import { paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const ctx = { names: {} }, U = (m) => Uint8Array.from(m), many = (m) => (typeof m[0] === 'number' ? [m] : m).map(U), obj = (k) => def.objects.find((o) => o.key === k), key = (o, k) => o.params.find((p) => p.key === k);
function bench() {
  const sim = def.simulate(), sent = [], client = { send: async (b) => { sent.push(U(b)); sim.handle(U(b)); }, request: async (b, o) => { const r = sim.handle(U(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return r; } };
  return { sim, sent, api: { g: { client, ctx }, ctx, toast() {}, confirm: async () => true } };
}
const split = (raw) => { const out = []; let s = 0; raw.forEach((b, i) => { if (b === 0xf0) s = i; if (b === 0xf7) out.push(U(raw.slice(s, i + 1))); }); return out; };

test('ES-8: keys are unique and every shown setting holds its whole range', () => {
  for (const o of def.objects) {
    const keys = new Set(), d = o.init(); assert.equal(d.length, o.size);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); assert.ok(!/undefined|NaN/.test(`${p.label} ${p.group} ${p.section ?? ''}`), p.key); if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), p.key); if (p.key === 'path') continue;
      const q = { ...p, ...p.dynamic?.(d, ctx) }, r = paramRange(q); for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [r.min, r.max]) { const e = Uint8Array.from(d); if (p.set) { p.set(e, v); assert.equal(p.get(e), v, `${o.key} ${p.key}`); } }
      if (o.key === 'now' && p.key === 'now_13') continue; const now = p.get ? p.get(d) : d[p.offset]; if (q.options && !q.hidden) assert.ok(q.options.some(([v]) => v === now), `${o.key} ${p.key} ${now}`);
    }
  }
});

test('ES-8: assigns: a target takes its own range, the internal and wave pedal only what the unit allows', () => {
  const o = obj('patch'), d = o.init(), P = (id, i = 3) => key(o, `s${id}_${i}`); assert.equal(X.T.length, 46);
  X.T.forEach((t, n) => { P('93').set(d, n); assert.deepEqual([P('96').get(d), P('97').get(d)], [t[2], t[3]]); const r = P('97').dynamic(d); assert.deepEqual([r.min, r.max], [t[2], t[3]]); assert.ok(P('93').dynamic(d).options.some(([v]) => v === n)); });
  P('93').set(d, 0); P('91').set(d, 20); assert.equal(P('93').get(d), 9); assert.ok(!P('9e').dynamic(d).hidden && P('9a').dynamic(d).hidden); P('98').set(d, 126); assert.equal(P('99').get(d), 127); P('98').set(d, 0);
});

test('ES-8: the loop structure moves, runs in parallel and splits by the unit\'s rules', () => {
  const s = { 7: true, 8: true }, m = { 7: false, 8: false }, go = (c, l, op, carry = [], st = s) => PATH.step(c, l, op, carry, st), START = PATH.START;
  assert.equal(PATH.words(START), 'IN > V > L1 > L2 > L3 > L4 > L5 > L6 > L7 > L8 > OUT');
  assert.equal(PATH.words(go(START, 3, 'in').path), 'IN > V > L1 > L3 > L2 > L4 > L5 > L6 > L7 > L8 > OUT'); assert.ok(go(START, 0, 'in').why && go(START, 8, 'out').why);
  const par = go(START, 3, 'parallel').path; assert.equal(PATH.words(par), 'IN > V > L1 > L2 > (direct | L3) > L4 > L5 > L6 > L7 > L8 > OUT'); assert.equal(PATH.mixers(par, [], s), 1);
  const two = go(go(par, 2, 'out').path, 2, 'out').path; assert.match(PATH.words(two), /\((L3 \| L2|direct \| L2 > L3|direct \| L3 > L2|L2 \| L3)\)/); assert.equal(PATH.words(go(par, 3, 'parallel').path), PATH.words(START));
  const wide = go(START, 8, 'parallel').path; assert.equal(PATH.mixers(wide, [], s), 2); assert.equal(PATH.mixers(wide, [], m), 1); assert.equal(go(wide, 1, 'parallel').why, PATH.FULL); assert.equal(go(START, 3, 'parallel', [1, 2]).why, PATH.FULL); assert.equal(PATH.mixers(START, [8], s), 2);
  const lr = go(START, 6, 'split').path; assert.match(PATH.words(lr), /L: direct \| R: L6 > L7\) > L8 > OUT$/); assert.equal(PATH.words(go(lr, 6, 'split').path), PATH.words(START));
});

test('ES-8: the picture has a button per loop and its steps change the patch', () => {
  assert.ok(obj('patch').params.some((p) => p.group === 'Loops' && !p.hidden), 'the card with the picture is shown (one with hidden settings only is not)');
  const o = obj('patch'), d = o.init(), draw = o.groupInfo.Loops.draw, set = (k, v) => key(o, k).set(d, v), buttons = (el) => { const out = []; const walk = (e) => { if (e?.tagName === 'BUTTON' || e?.nodeName === 'BUTTON') out.push(e); for (const c of e?.childNodes ?? e?.children ?? []) walk(c); }; walk(el); return out; };
  const b = buttons(draw({ data: d, set })); assert.equal(b.length, 9 + 4); assert.ok(key(o, 'path').hidden && key(o, 'path').generator === false);
  const p = key(o, 'path'), was = p.get(d), next = PATH.step(X.pathOf(d), 5, 'out', [], X.stereo()).path; let token; PATH.picture({ path: next, carry: [], stereo: X.stereo(), on: () => false, chosen: 5, choose() {}, change() {} }); X.setPath(d, next); token = p.get(d); assert.notEqual(token, was); p.set(d, was); assert.deepEqual(X.pathOf(d), PATH.START); p.set(d, token); assert.deepEqual(X.pathOf(d), next);
  const c = ['s67_0', 's67_1', 's67_2'].map((k) => key(o, k)); c.forEach((x) => x.set(d, 1)); assert.deepEqual(c.map((x) => x.get(d)), [1, 1, 0]); // two mixers, no third
});

test('ES-8: 8 bits in 7, names, slots', () => {
  const b = Array.from({ length: 125 }, (_, i) => (i * 37) & 255); assert.deepEqual(unpack(pack(b)), b); assert.equal(pack(b).length, 143); assert.ok(pack(b).every((x) => x < 128));
  const d = setName(obj('patch').init(), 'Solo #2 verylongname'); assert.equal(nameOf(d), 'Solo #2 verylong'); assert.deepEqual([patchName(0), patchName(7), patchName(8), patchName(799)], ['00-1', '00-8', '01-1', '99-8']);
});

test('ES-8: the editor reads, selects, stores and switches a demo unit', async () => {
  const { sim, api, sent } = bench(), o = obj('patch'); X.known.system = null;
  const d = await o.fetch(api); assert.equal(nameOf(d), 'DEMO CLEAN'); assert.ok(X.known.system); const e = o.nameField.set(Uint8Array.from(d), 'My rig'), store = many(o.slots.store(9, 79, ctx, e)); assert.deepEqual(store.map((m) => def.gapAfter(Array.from(m))), [50, 50]);
  store.forEach((m) => sim.handle(m)); assert.deepEqual([...await o.slots.fetch(api, 9, 79)], [...e]); await o.slots.play(api, 9, 79); assert.equal(nameOf(await o.fetch(api)), 'My rig');
  const now = obj('now'); let n = await now.fetch(api); assert.equal(now.params[0].get(n), 799); await api.g.client.send(now.params.find((p) => p.label === 'Loop 2').send(1)); await api.g.client.send(now.params.find((p) => p.label === 'Mode').send(1)); n = await now.fetch(api); assert.deepEqual([n[X.N.LOOPS + 1], n[X.N.MODE]], [1, 1]);
  assert.deepEqual([...now.receive(U([0xf0, 0x41, 0, 0, 0, 0, 0x14, 0x12, 0x7f, 1, 0, 9, 0x77, 0xf7]), now.init())].slice(0, 2), [0, 9]); await now.actions.at(-1).run(api); assert.deepEqual([...sent.at(-1).slice(8, 12)], [0x7f, 2, 6, 31]);
  for (const k of ['system', 'maps']) { const q = obj(k), x = await q.fetch(api); assert.equal(x.length, q.size); q.params.at(-1).set(x, 1); for (const m of q.sendAll.build(x, ctx)) sim.handle(U(m)); assert.deepEqual([...await q.fetch(api)], [...x]); assert.ok(q.sendAll.question()); }
});

test('ES-8: complete dump, .syx, library, messages of others, the shared model', () => {
  const { sim } = bench(), all = []; assert.equal(def.fullDump.length, 101);
  for (const s of def.fullDump) { const got = sim.handle(U(s.bytes)); assert.ok(got.every((m) => s.accept(m)), s.label); assert.ok(s.expect(got) && !s.expect(got.slice(1)), s.label); all.push(...got); }
  const items = def.libraryItems(all); assert.equal(items.filter((x) => x.object === 'patch' && x.name).length, 800); assert.deepEqual(items.filter((x) => x.object !== 'patch').map((x) => x.label), ['System settings', 'Program maps']);
  for (const k of ['patch', 'system', 'maps']) { const q = obj(k), d = q.init(); q.params.at(-1).set(d, 1); const msgs = split(q.toSyx(d, ctx)); assert.deepEqual([...q.fromSyx(msgs)], [...d], k); assert.equal(q.fromSyx([]), null); assert.ok(msgs.every((m) => def.recognise(m) && /^ES-8 /.test(def.describe(m)))); }
  const other = Uint8Array.from(all[0]); other[6] ^= 1; assert.ok(!def.recognise(other) && def.describe(other) === null); const broken = Uint8Array.from(all[0]); broken[20] ^= 1; assert.equal(blockOf(broken), null); assert.ok(def.isRequest(U(request(0))) && !def.recognise(U(live(1, 3))));
  const o = obj('patch'), d = setName(o.init(), 'Round trip'); put(d, 0x62, 1, 4); const c = o.toCommon(d); assert.deepEqual([...o.fromCommon(structuredClone(c)).data], [...d]); const far = o.fromCommon({ model: 1, kind: 'effect', name: 'Far', effects: { delay: {} } }); assert.equal(nameOf(far.data), 'Far'); assert.equal(far.report.dropped.length, 2); assert.equal(get(far.data, 0x75), 120);
});
