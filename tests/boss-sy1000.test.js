// Boss SY-1000 and its GT effects module: parameters, the chain, assignments, variations, messages, the editor against a
// demo unit, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/boss-sy1000.js';
import * as P from '../js/devices/defs/boss-sy1000-params.js';
import * as S from '../js/devices/defs/boss-sy1000-data.js';
import * as G from '../js/devices/defs/boss-gt-fx-data.js';
import { FX_TYPES, effectParams, fxSlotParams, rowParam, gtValues } from '../js/devices/defs/boss-gt-fx.js';
import { nameOf, setName, variationName, setVariationName } from '../js/devices/defs/boss-sy1000-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, names: {} };
const byKey = (o) => Object.fromEntries(obj(o).params.map((p) => [p.key, p]));
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p));
const set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v));
const list = (m) => (m[0] === 0xf0 ? [m] : m);
const split = (b) => { const out = []; for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.slice(i, j + 1))); i = j + 1; } return out; };
const hidden = (p, d) => !!(p.dynamic?.(d, ctx)?.hidden ?? p.hidden);
const MODE = [['patch', 'variation', 'system'], ['patchBass', 'variationBass', 'setup']];
function bench() {
  const sim = def.simulate(), sent = [], c = { ...ctx };
  const client = {
    send: async (b) => { sent.push(b); sim.handle(b); },
    request: async (b, o) => { const r = sim.handle(Uint8Array.from(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; },
  };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

test('every parameter holds and shows its whole range, and keys are unique', () => {
  let n = 0;
  for (const o of def.objects) {
    const keys = new Set(), d = o.init(ctx);
    assert.equal(d.length, o.size, o.key);
    assert.ok(d.every((b) => b < 128), 'SysEx bytes');
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); n++;
      if (p.get) continue;
      const lo = p.options ? p.options[0][0] : p.min, hi = p.options ? p.options.at(-1)[0] : p.max;
      for (const v of [lo, hi, p.default ?? lo]) {
        const e = Uint8Array.from(d); writeParam(e, p, v);
        assert.equal(readParam(e, p), v, `${o.key} ${p.key} ${v}`);
        assert.ok(e.every((b) => b < 128), p.key);
        if (p.options) assert.ok(p.options.some(([x]) => x === v), `${o.key} ${p.key} ${v}`);
        else if (p.format) { assert.ok(p.format(v), p.key); if (p.parse) assert.equal(p.format(p.parse(p.format(v))), p.format(v), `${p.key} ${v}`); }
      }
    }
  }
  assert.ok(n > 10000);
});

test('parameters cover every byte of the documented blocks', () => {
  for (const m of [0, 1]) for (const [k, L] of [[MODE[m][0], P.PATCH[m]], [MODE[m][2], P.SYSTEM[m]]]) {
    const used = new Uint8Array(L.size);
    for (const p of obj(k).params) for (let i = 0; i < (p.key.startsWith('chain_') ? 30 : p.nibbles || 1); i++) used[p.offset + i] = 1;
    const left = [];
    for (const b of L.parts) for (let i = 0; i < b.size; i++) if (!used[b.offset + i]) left.push(`${b.name}:${i}`);
    assert.deepEqual(left, [], k);
  }
});

test('a parameter goes to its own address', () => {
  for (const m of [0, 1]) for (const k of [MODE[m][0], MODE[m][2]]) {
    const L = k === MODE[m][0] ? P.PATCH[m] : P.SYSTEM[m], d = obj(k).init(ctx);
    for (const p of obj(k).params) {
      if (p.readOnly || p.key.startsWith('chain_') || p.key.startsWith('order_')) continue;
      const x = parseDt1(Uint8Array.from(list(p.send(0, ctx, d))[0]), P.MODEL), part = L.parts.find((b) => p.offset >= b.offset && p.offset < b.offset + b.size), at = part.address + p.offset - part.offset;
      assert.ok(x.ok && addrToInt(x.addr) <= at && addrToInt(x.addr) + x.data.length > at, `${k} ${p.key}`);
    }
  }
  assert.deepEqual(intToAddr(P.TEMP[1]), [0x10, 2, 0, 0]);
  assert.deepEqual(intToAddr(P.userPatch(0, 1)), [0x20, 2, 0, 0]);
  assert.deepEqual(intToAddr(P.userPatch(0, 199)), [0x23, 0xe, 0, 0]);
  assert.deepEqual(intToAddr(P.userPatch(1, 0)), [0x28, 0, 0, 0]);
});

test('the chain always stays complete, and linked outputs stay side by side', () => {
  for (const m of [0, 1]) {
    const p = byKey(MODE[m][0]), d = obj(MODE[m][0]).init(ctx), at = P.PATCH[m].at('efct'), ids = Object.keys(p).filter((k) => /^chain_\d/.test(k));
    assert.equal(ids.length, 26 - 5); assert.ok(P.validChain(d, at));
    for (let n = 0; n < 600; n++) {
      const key = ids[(n * 7) % ids.length], v = (n * 3) % 10;
      if (n % 5 === 0) { p.chain_div.set(d, (n * 11) % 7); assert.equal(p.chain_div.get(d), (n * 11) % 7); }
      if (!hidden(p[key], d)) {
        p[key].set(d, v); assert.equal(p[key].get(d), v);
        const o = p[key.replace('chain', 'order')], last = o.dynamic(d).options.length;
        if (!hidden(o, d)) { o.set(d, 1); assert.equal(o.get(d), 1); o.set(d, last); }
      }
      assert.ok(P.validChain(d, at), `${n} ${key}`);
      assert.equal(P.chainPlaces(P.readChain(d, at)).length, 10);
      if (d[at + 54]) { const c = Array.from(d.slice(at + 73, at + 103)); assert.equal(c.indexOf(23), c.indexOf(22) + 1); }
    }
    p.input_0.set(d, 3); assert.deepEqual([0, 1, 2, 3].map((i) => d[at + 69 + i]).sort(), [0, 1, 2, 3]);
  }
});

test('only the chosen INST type and effect show', () => {
  for (const m of [0, 1]) {
    const ps = obj(MODE[m][0]).params, p = byKey(MODE[m][0]), d = obj(MODE[m][0]).init(ctx), shown = (s) => ps.filter((q) => q.section === s && !hidden(q, d));
    const type = ps.find((q) => q.section === 'inst1' && q.key === 'inst1c_1');
    for (const [t, name] of type.options) {
      set(type, d, t);
      const own = new Set(shown('inst1').map((q) => q.key.match(/^inst1t(\d+)/)?.[1]).filter(Boolean));
      assert.deepEqual([...own], [String(t)], name);
    }
    for (let t = 0; t < FX_TYPES.length; t++) {
      set(p.fx1_1 ?? ps.find((q) => q.section === 'fx1' && /TYPE/.test(q.label)), d, t);
      const l = shown('fx1'); assert.ok(l.length > 2 && l.length < 70, `${FX_TYPES[t][0]} ${l.length}`);
    }
  }
});

test('assignments: every target with its own range', () => {
  const total = [];
  for (const m of [0, 1]) {
    const p = byKey(MODE[m][0]), d = obj(MODE[m][0]).init(ctx), ps = obj(MODE[m][0]).params.filter((q) => q.group === 'Assign 3'), by = (l) => ps.find((q) => q.label === l);
    const target = by('Target'), lo = by('Target min'), hi = by('Target max');
    for (const t of P.TARGETS[m].keys()) {
      target.set(d, t); assert.equal(target.get(d), t);
      const r = lo.dynamic(d), v = [readParam(d, lo), readParam(d, hi)];
      assert.deepEqual(v, [r.min, r.max]); assert.ok(target.dynamic(d).options.some(([x]) => x === t));
      for (const x of v) assert.ok(r.options ? r.options.some(([y]) => y === x) : r.format(x), `${t}`);
    }
    total.push(P.TARGETS[m].size);
    assert.ok(p && by('Target group').options.length > 10);
    const cc = [...P.TARGETS[m]].find(([, x]) => x.label === 'MIDI CC#')[0];
    target.set(d, cc); assert.ok(!hidden(ps.find((q) => q.label === 'Controller'), d));
  }
  assert.deepEqual(total, [2000, 1943]);
});

test('the GT effects module stands on its own', () => {
  assert.equal(FX_TYPES.length, 37);
  const send = () => undefined, slots = [0, 1].map((i) => fxSlotParams({ at: (b) => 1000 * i + Object.keys(G.BLOCKS).indexOf(b) * 4, key: `a${i}`, section: 's', group: 'g', send }));
  assert.equal(slots[0].length, slots[1].length);
  assert.equal(new Set(slots.flat().map((p) => p.key)).size, slots.flat().length);
  for (const block of Object.keys(G.BLOCKS)) {
    const l = effectParams(block, { at: 10, key: 'x', section: 's', group: 'g', send });
    assert.ok(l.length && l.every((p) => p.offset >= 10 && (p.options?.length || p.max >= p.min)), block);
    for (const row of G.BLOCKS[block]) assert.ok(rowParam(gtValues, row, { at: 0, key: 'k', section: 's', group: 'g', send }).label, block);
  }
});

test('the editor reads, selects, stores and edits a demo unit', async () => {
  for (const m of [0, 1]) {
    const { sim, api, sent } = bench(), key = MODE[m][0], o = obj(key), ps = o.params;
    const d = await o.fetch(api), up = P.MODES[m].toUpperCase();
    assert.equal(nameOf(d), `${up} DEMO 1`);
    assert.equal(nameOf(await o.slots.fetch(api, 0, 41)), `${up} DEMO 42`);
    assert.equal(await o.slots.fetchName(api, 0, 41), `${up} DEMO 42`);
    assert.equal(await o.slots.fetchName(api, 1, 3), 'PRESET 4');
    sim.state.mode = 1 - m;
    await assert.rejects(o.slots.play(api, 0, 5), new RegExp(`set it to ${P.MODES[m]} mode`));
    assert.ok(!sent.some((b) => b[8] === 0x7f), 'nothing selected in the other mode');
    sim.state.mode = m;
    assert.equal(nameOf(await o.slots.fetch(api, 1, 3)), 'PRESET 4');
    await o.slots.play(api, 0, 199); assert.equal(nameOf(await o.fetch(api)), `${up} DEMO 200`);
    const e = setName(Uint8Array.from(d), 'My sound');
    for (const x of o.slots.store(0, 98, ctx, e)) { assert.ok(x.length <= 256); sim.handle(Uint8Array.from(x)); }
    assert.deepEqual(await o.slots.fetch(api, 0, 98), e);
    for (const q of ps.filter((_, i) => i % 23 === 0)) {
      if (q.readOnly || q.name === 'name') continue;
      const opts = q.dynamic?.(d, ctx)?.options ?? q.options, last = opts ? opts.at(-1)[0] : q.max;
      set(q, d, last); for (const x of list(q.send(last, ctx, d))) sim.handle(Uint8Array.from(x));
    }
    const back = await o.fetch(api); d.set(back.slice(0, 16)); assert.deepEqual(back, d);
    const s = obj(MODE[m][2]), sd = await s.fetch(api); assert.equal(sd.length, s.size);
    const at = P.SYSTEM[m].at('common'); assert.deepEqual(Array.from(sd.slice(at, at + 4)), [0, 0, 12, 7], 'patch 200 selected');
    assert.ok(s.sendAll.build(sd, ctx).every((x) => { const a = addrToInt(parseDt1(Uint8Array.from(x), P.MODEL).addr); return a !== P.SYSTEM[m].parts.find((q) => q.name === 'common').address; }), 'the patch number is not sent');
    const name = s.nameField[0]; assert.equal(name.set(Uint8Array.from(sd), 'Strat').length, s.size);
  }
  const { api, sent } = bench(), o = obj('patch');
  assert.equal((await obj('utility').fetch(api)).length, 137);
  await o.actions[0].run(api); assert.deepEqual(Array.from(sent.at(-1).slice(8, 13)), [0x7f, 0, 0, 1, 1]);
  assert.ok(!o.actions[0].available(api.g) && o.actions[1].available(api.g));
});

test('variations: each kind is read and stored in its own list', async () => {
  for (const m of [0, 1]) {
    const { sim, api } = bench(), o = obj(MODE[m][1]), seen = new Set();
    for (const [k, kind] of P.KINDS[m].entries()) {
      const i = kind.count - 1, d = await o.slots.fetch(api, k, i);
      assert.equal(variationName(d), `VARIATION ${i + 1}`); assert.equal(d[0], k);
      setVariationName(d, `K${k}`);
      for (const x of o.slots.store(k, i, ctx, d)) { const a = addrToInt(parseDt1(Uint8Array.from(x), P.MODEL).addr); assert.equal(T.place(a).label, `${P.MODES[m]} variation, ${kind.label} ${i + 1}`); assert.ok(!seen.has(a)); seen.add(a); sim.handle(Uint8Array.from(x)); }
      assert.equal(await o.slots.fetchName(api, k, i), `K${k}`);
      assert.deepEqual(o.fromSyx(split(o.toSyx(d, ctx))), d);
      assert.throws(() => o.slots.store((k + 1) % P.KINDS[m].length, 0, ctx, d), /choose that list/);
      assert.ok(o.params.filter((p) => !hidden(p, d)).length > 2, kind.label);
    }
  }
});

test('.syx, complete dump and library', () => {
  const { sim } = bench(), all = [];
  for (const m of [0, 1]) for (const k of [MODE[m][0], MODE[m][2]]) { const o = obj(k), d = o.init(ctx); d[P.PATCH[m].at('efct')] = 1; assert.deepEqual(o.fromSyx(split(o.toSyx(d, ctx))), d, k); assert.equal(obj(MODE[1 - m][0]).fromSyx(split(o.toSyx(d, ctx))), null); }
  for (const s of def.fullDump) {
    const got = list(s.bytes(ctx)).flatMap((x) => sim.handle(Uint8Array.from(x)));
    assert.ok(got.every(s.accept) && s.expect(got) && !s.expect(got.slice(1)), s.label);
    all.push(...got);
  }
  const items = def.libraryItems(all), n = (o) => items.filter((x) => x.object === o).length;
  assert.deepEqual([n('patch'), n('patchBass'), n('variation'), n('variationBass'), n('system'), n('setup'), n(null)], [201, 201, ...[0, 1].map((m) => P.KINDS[m].reduce((a, k) => a + k.count, 0)), 1, 1, 0]);
  const last = items.filter((x) => x.object === 'patchBass').at(-1);
  assert.equal(last.name, 'BASS DEMO 200'); assert.equal(nameOf(obj('patchBass').fromSyx(last.msgs)), 'BASS DEMO 200');
  assert.ok(all.every((x) => def.recognise(x)));
  assert.ok(!def.recognise(Uint8Array.from(dt1([0, 0, 0, 0x5c], 0x10, [0x20, 0, 0, 0], [1])))); // another model
});

test('shared model: exact between SY-1000s, sensible from another synth', () => {
  for (const m of [0, 1]) for (const k of [0, 1]) {
    const o = obj(MODE[m][k]), d = o.init(ctx), c = o.toCommon(d);
    assert.deepEqual(o.fromCommon(c).data, d);
    const { extra, ...rest } = c; assert.ok(extra);
    const e = o.fromCommon({ ...rest, name: 'From else', osc: [{ wave: 'triangle', coarse: -12, fine: 7, level: 0.5 }, { wave: 'rom:Piano', coarse: 5 }], filter: { type: 'hpf', slope: 24, cutoff: 0.5 }, amp: { env: { attack: 0.5 } }, effects: {} });
    assert.equal(o.name(e.data), 'From else');
    assert.ok(e.data.every((b) => b < 128) && e.report.approximated.some((x) => /Piano/.test(x)));
    const at = k ? P.VARI.data : P.PATCH[m].at('inst(1)%instOscSynth'), b = (i) => e.data[at + i];
    assert.deepEqual([b(0), b(1), b(2), b(3), b(9), b(27), b(28), b(29), b(39)], [1, 2, 20, 71, 50, 1, 1, 50, 50]);
  }
  assert.equal(S.LISTS.length > 10, true);
});
