// The Evolution EVS-1 definition without the firmware: messages, limits, what is live and what is not, the demo unit,
// library sends, translators. Against the unit's own OS: evolution-evs1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { initSound, initGroup, initUtil, tidySend } from '../js/devices/defs/evolution-evs1.js';
import * as X from '../js/devices/defs/evolution-evs1-protocol.js';
import { ALGORITHMS, WAVES } from '../js/devices/defs/evolution-evs1-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { D, U } = X;
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (m) => (!m?.length ? [] : Array.isArray(m[0]) ? m : [m]);
const values = (p) => { if (p.options) return p.options.map(([v]) => v); const { min, max } = paramRange(p); return [min, max, (min + max) >> 1]; };
/** The demo unit behind an api. */
function demo() {
  const sim = def.simulate();
  const ctx = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set() };
  const send = (m) => list(m).flatMap((b) => sim.handle(b));
  return { sim, ctx, send, api: { ctx, send, request: async (b, match, decode) => decode(send([b]).find(match)) } };
}

test('EVS-1: parameters fit their data, keep what they are given and cover every byte used', () => {
  for (const o of def.objects) {
    assert.equal(o.init().length, o.size);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      const d = o.init();
      for (const v of values(p.dynamic && /sus$/.test(p.key) ? { ...p, ...p.dynamic(d) } : p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} = ${v}`); }
    }
  }
  const used = (o) => { const s = new Set(); for (const p of o.params) for (const b of p.bytes || [p.offset]) s.add(b); return s; };
  const s = used(obj('sound')), g = used(obj('group'));
  assert.deepEqual(Array.from({ length: 128 }, (_, i) => i).filter((i) => !s.has(D + i)), []);
  assert.deepEqual(Array.from({ length: 72 }, (_, i) => i).filter((i) => !g.has(i)), []);
  assert.equal(new Set(WAVES).size, 32);
  for (const a of ALGORITHMS) { const ids = a.ops.map(([id]) => id); for (const [f, t] of a.links) assert.ok(ids.includes(f) && ids.includes(t), a.name); for (const x of a.outs) assert.ok(ids.includes(x)); }
});

test('EVS-1: an envelope\'s hold and end', () => {
  const o = obj('sound'), p = (k) => o.params.find((x) => x.key === k), d = initSound();
  assert.deepEqual([readParam(d, p('e1sus')), readParam(d, p('e1end'))], [2, 3]);
  writeParam(d, p('e1end'), 5);
  assert.deepEqual([readParam(d, p('e1sus')), readParam(d, p('e1end'))], [2, 5]);
  assert.deepEqual([...d.slice(D, D + 12)], [120, 127, 128 | 60, 100, 70, 0, 127, 0, 127, 128, 255, 127]);
  writeParam(d, p('e1l3'), 33); writeParam(d, p('e1end'), 2); writeParam(d, p('e1end'), 3);
  assert.equal(readParam(d, p('e1l3')), 33, 'steps cut off come back as they were');
  writeParam(d, p('e1end'), 1);
  assert.equal(readParam(d, p('e1sus')), 0);
  assert.ok(p('e1r2').dynamic(d).hidden && !p('e1r1').dynamic(d).hidden);
});

test('EVS-1: messages', () => {
  const ctx = { deviceId: 2 };
  assert.deepEqual(X.poke(40, 2, 55, ctx), [0xf0, 0, 0x20, 8, 1, 0x02, 40, 2, 3, 7, 0xf7]);
  assert.deepEqual(X.request(0, 97, ctx), [0xf0, 0, 0x20, 8, 1, 0x22, 0, 97, 0xf7]);
  const b = X.dump(0, initSound(), 5, ctx);
  assert.equal(b.length, 288); assert.deepEqual(b.slice(5, 10), [0x12, 0, 2, 0x14, 5]);
  assert.deepEqual(X.decode(b).items[0], { object: 'sound', slot: 5, data: initSound() });
  b[40] ^= 1; assert.equal(X.decode(b), null);
  assert.equal(def.skipOnSend(b), 'dump the EVS-1 would refuse');
  assert.equal(def.skipOnSend([0xf0, 0, 0x20, 8, 1, 0x30, 0, 0xf7]), 'panel key');
  assert.match(def.describe([0xf0, 0, 0x20, 8, 1, 0x40, 0, 0xf7]), /refused/);
});

test('EVS-1: nothing out of range leaves the editor', () => {
  const wild = Uint8Array.from({ length: 138 }, () => 0x7f);
  const s = X.tidySound(wild);
  assert.equal(s[D + 0x6a], 27); assert.ok(s[D + 11] & 0x80, 'an envelope has an end'); assert.equal(s[D + 12], 0); assert.equal(s[D + 0x40], 8);
  for (const fill of [0x7f, 0xff, 0x80, 0]) {
    const g = X.tidyGroup(new Uint8Array(82).fill(fill)), o = obj('group');
    for (const p of o.params) { const v = readParam(g, p), r = paramRange(p); assert.ok(v >= r.min && v <= r.max, `${p.key} ${v}`); }
    const u = X.tidyUtil(new Uint8Array(7).fill(fill));
    for (const p of obj('util').params) { const v = readParam(u, p), r = paramRange(p); assert.ok(v >= r.min && v <= r.max, `${p.key} ${v}`); }
    assert.ok(u[U.filter] & X.SYSEX_BIT);
  }
  assert.deepEqual([...X.tidyTable([5, 120, 0x85, 0xff])], [5, 20, 0x85, 0x80 | 7]);
});

test('EVS-1: a sound is live only while the unit holds the same', async () => {
  const { sim, ctx, send, api } = demo(), o = obj('sound'), alg = o.params.find((p) => p.key === 'alg');
  const change = (p, v) => { writeParam(ctx.data.sound, p, v); return list(o.sendParam(p, v, ctx.data.sound, ctx)); };
  ctx.data.sound = initSound();
  assert.deepEqual(change(alg, 3), []);
  assert.match(o.warning(ctx), /Store/);
  ctx.data.sound = await o.slots.fetch(api, 0, 1);
  assert.equal(o.warning(ctx), null);
  assert.deepEqual(change(alg, 3), [X.poke(21, 0x6a, 3, ctx)]);
  const { mem } = { mem: sim.state.sounds };
  send(X.poke(21, 0x6a, 3, ctx));
  assert.deepEqual(mem[1], ctx.data.sound);
  ctx.data.sound = await o.slots.fetch(api, 1, 4); // a preset
  assert.deepEqual(change(alg, 5), []);
  // an import over an open user sound does not trickle into it
  await o.slots.fetch(api, 0, 1);
  ctx.data.sound = initSound();
  assert.deepEqual(change(alg, 9), []);
  // Store: by single bytes while the utilities are not known, by a dump once they are
  assert.equal(list(o.slots.store(0, 6, ctx, ctx.data.sound)).length, 139);
  const u = obj('util');
  ctx.data.util = await api.request(u.request(ctx), u.match, u.decode); ctx.loaded.add('util');
  const put = list(o.slots.store(0, 6, ctx, ctx.data.sound));
  assert.deepEqual(put.map((b) => b[6]).slice(0, 2), [5, 0]);
  assert.equal(sim.state.util[U.protect], 0xff);
  send(put);
  assert.equal(sim.state.util[U.protect], 0);
  assert.ok(await o.slots.stored(api, 0, 6, ctx.data.sound));
  assert.equal(change(alg, 10).length, 1, 'live from here');
});

test('EVS-1: groups', async () => {
  const { sim, ctx, send, api } = demo(), o = obj('group'), p = (k) => o.params.find((x) => x.key === k);
  ctx.data.group = await o.fetch(api);
  assert.deepEqual(o.slots.store(0, 1, ctx, ctx.data.group), [], 'no store without the utilities');
  ctx.data.util = initUtil(); ctx.loaded.add('util');
  writeParam(ctx.data.group, p('g2lo'), 110);
  assert.equal(ctx.data.group[57], 102);
  writeParam(ctx.data.group, p('g3hi'), 24);
  writeParam(ctx.data.group, p('g3lo'), 60);
  assert.deepEqual([ctx.data.group[58], ctx.data.group[66]], [60, 60], 'the highest key follows');
  send(o.sendParam(p('g3lo'), 60, ctx.data.group, ctx));
  assert.deepEqual(sim.state.current, ctx.data.group);
  send(o.slots.store(0, 9, ctx, ctx.data.group));
  assert.deepEqual(sim.state.groups[9], ctx.data.group);
  assert.equal(sim.state.group, 9);
  // a program change from here is followed
  send(obj('sound').slots.recall(1, 10, ctx));
  assert.equal(ctx.data.group[0], 30); assert.deepEqual(sim.state.current, ctx.data.group);
});

test('EVS-1: a library entry goes out piece by piece, protection off first, each read back', async () => {
  const { sim, ctx, send, api } = demo();
  const kept = def.fullDump.map((s) => send([s.bytes(ctx)])[0]);
  kept.forEach((b, i) => assert.ok(def.fullDump[i].accept(b)));
  assert.equal(def.libraryItems(kept, ctx).length, 42);
  assert.deepEqual(tidySend(kept.slice(0, 1), ctx), [], 'not without the utilities');
  const out = tidySend(kept, ctx);
  assert.equal(out.length, 1 + 2 * 41);
  assert.equal(X.decode(out[0]).items[0].data[U.protect], 0);
  const want = sim.state.sounds.map((d) => Uint8Array.from(d));
  sim.state.sounds.forEach((d) => d.fill(0));
  for (const b of out) { const w = def.awaitOnSend(b, ctx), a = send([b]); if (w) { assert.ok(w.answer(a[0])); assert.ok(w.ok(a[0])); } }
  assert.deepEqual(sim.state.sounds, want);
  assert.match(def.sendQuestion(out, ctx).text, /20 sounds, 20 groups, the program change table/);
  assert.equal(def.sendQuestion([X.request(1, 0, ctx)], ctx), null);
  assert.ok(out.every((b) => X.opOf(b) !== 3));
  await obj('sound').slots.scanBank(api, 0, () => {});
});

test('EVS-1: translators', () => {
  const s = obj('sound'), g = obj('group');
  for (let a = 0; a < 28; a++) {
    const d = initSound(); d[D + 0x6a] = a; X.setName(d, 0, `Alg ${a}`);
    const c = JSON.parse(JSON.stringify(s.toCommon(d)));
    assert.ok(c.osc.length >= 1 && c.osc.length <= 4);
    assert.deepEqual(s.fromCommon(c).data, d);
  }
  const made = s.fromCommon({ model: 1, kind: 'patch', name: 'From Afar Away', osc: [{ wave: 'saw', coarse: 12 }, { wave: 'square', fine: 10 }], filter: { type: 'lpf', cutoff: 0.2 }, amp: { env: { attack: 0.5, decay: 0.5, sustain: 0.5, release: 0.5 } }, lfo: [{ wave: 'sine', rate: 0.5 }], pitch: { lfo1: 0.3 }, velocity: { depths: { amp: 0.5 } } });
  assert.equal(X.nameOf(made.data, 0), 'From Afar');
  assert.equal(made.data[D + 0x6a], 12);
  assert.equal(WAVES[made.data[D + 0x78]], 'Smooth sawtooth');
  assert.deepEqual(X.tidySound(made.data), made.data);
  const back = s.toCommon(made.data);
  assert.equal(back.osc[0].coarse, 12); assert.ok(Math.abs(back.amp.env.sustain - 0.5) < 0.01);
  const group = initGroup(); group[16] = 40;
  assert.deepEqual(g.fromCommon(JSON.parse(JSON.stringify(g.toCommon(group)))).data, group);
  const two = g.fromCommon({ model: 1, kind: 'performance', name: 'Two', parts: [{ channel: 3, level: 1, low: 0, high: 59 }, { channel: 3, low: 60, high: 127 }] }).data;
  assert.deepEqual([...two.slice(8, 16)], [4, 4, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([two[56], two[64], two[57], two[65]], [24, 59, 60, 102]);
});
