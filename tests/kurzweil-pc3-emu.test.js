// Kurzweil PC3: the editor's messages in the unit's own operating system (OS 2.21, tools/kurzweil/pc3_unit.mjs).
// Skipped where re/kurzweil/pc3 is not there. About a minute.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-pc3.js';
import * as M from '../js/devices/defs/kurzweil-pc3-model.js';
import { view, channelAt } from '../js/devices/defs/kurzweil-pc3-params.js';
import { present, boot, ask } from '../tools/kurzweil/pc3_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

const { T, P, S, G, HEAD } = M, { newKb3 } = unit, skip = present() ? false : 're/kurzweil/pc3 is not here';
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
/** An editor page connected to the emulated unit. */
function page(b, key) {
  const o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, refused = [];
  const to = (msgs) => flat(msgs).flatMap((m) => {
    if (m[0] !== 0xf0) { b.scif[0].rx.push(...m); b.run(m[0] >= 0xc0 ? 800 : 3); return []; }
    const r = ask(b, m, { done: (x) => x[1] === 7, quiet: 4000 });
    if (!r.length) refused.push(`no answer: ${def.describe(Uint8Array.from(m))}`);
    for (const x of r) if (x[4] === 0x5a && x[5] === M.IO.NACK) refused.push(`${def.describe(Uint8Array.from(m))}: ${def.describe(x)}`);
    return r;
  });
  const client = { request: async (m, opt) => { let hit = null; ask(b, m, { quiet: 3000, done: (r) => { if (opt.match(null, r)) hit = r; return !!hit; } }); if (!hit) throw new Error(`no answer to ${def.describe(m)}`); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: to, setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  Object.assign(view, { layer: 0, zone: 0, box: 0 });
  const set = (p, v) => { p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { o, ctx, api, to, refused, set, badge: () => o.badge?.(api.g)?.text };
}
const segment = (b, cmd, seg, inst = 0) => M.parseSegment(ask(b, M.build.segment(127, cmd, 0, seg, inst, 0), { done: (x) => x[4] === cmd && x[8] === seg && x[9] === inst, quiet: 4000 }).at(-1)).data;
/** Where what plays differs from what the editor shows: the places in the object. */
function differences(b, key, d) {
  const out = [], cmp = (data, at, len) => { for (let i = 0; i < len; i++) if (data[i] !== d[at + i]) out.push(at + i); };
  if (key === 'program') {
    cmp(segment(b, 2, 0), HEAD + 5, 132);
    for (let n = 0; n < M.layersOf(d); n++) cmp(segment(b, 2, 1, n), M.layerAt(n), P.LAYER);
    if (M.isKb3(d)) cmp(segment(b, 2, 2), HEAD + P.KB3, P.KB3_SIZE);
  }
  if (key === 'setup') { cmp(segment(b, 11, 0), HEAD + S.SEG0, S.SEG1 - S.SEG0); cmp(segment(b, 11, 1), HEAD + S.SEG1, S.COMMON - S.SEG1); for (let z = 0; z < M.zonesOf(d); z++) cmp(segment(b, 11, 2, z), M.zoneAt(z), S.ZONE); }
  if (key === 'master') for (let s = 0; s < 4; s++) cmp(segment(b, 4, s), HEAD + G.AT[s], G.SIZES[s]);
  return out;
}
/** Moves every n-th parameter to its last value, live, and compares after each few. own: places the unit settles itself. */
function sweep(b, p, key, n, own) {
  const settled = new Set(differences(b, key, p.api.data)); let moved = 0, names = [];
  const check = () => { const d = differences(b, key, p.api.data).filter((i) => !settled.has(i) && !own(i)); assert.deepEqual(d.map((i) => i.toString(16)), [], `after ${names.join(', ')}`); names = []; };
  for (const q of p.o.params.filter((_, k) => k % n === 0)) {
    const now = q.dynamic?.(p.api.data, p.ctx) ?? {}, list = 'options' in now ? now.options : q.options;
    if (q.view || q.readOnly || now.hidden) continue;
    p.set(q, list ? list.at(-1)[0] : now.max ?? q.max); names.push(q.key);
    if (++moved % 20 === 0) check();
  }
  check(); assert.deepEqual(p.refused, []); assert.match(p.badge(), /^Live/);
  return moved;
}

test('every type of object is stored, read back equal and replaced', { skip }, async () => {
  const b = await boot();
  assert.deepEqual([...ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]], [0xf0, 0x7e, 0x7f, 6, 2, 7, 0, 0x40, 0, 0x40, 0x32, 0x2e, 0x32, 0x31, 0xf7]);
  for (const o of def.objects.filter((x) => x.slots)) {
    const p = page(b, o.key), d = o.setName(o.init(), 'Test One');
    for (const [bank, i] of [[8, 100], ...(o.key === 'program' || o.key === 'setup' ? [[15, 127], [17, 3]] : [])]) {
      p.to(o.slots.store(bank, i, p.ctx, d));
      const back = await o.slots.fetch(p.api, bank, i);
      assert.equal(o.slots.name(back).trim(), 'Test One', `${o.key} ${bank}:${i}`);
      assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD), `${o.key} ${bank}:${i}`);
    }
    assert.deepEqual(p.refused, [], o.key);
  }
  const p = page(b, 'program'); p.to(p.o.slots.store(8, 101, p.ctx, newKb3()));
  assert.deepEqual((await p.o.slots.fetch(p.api, 8, 101)).subarray(HEAD), newKb3().subarray(HEAD)); assert.deepEqual(p.refused, []);
});

test('programs and KB3 organs take every kind of edit live, and come back as they play', { skip }, async () => {
  const b = await boot(), p = page(b, 'program');
  const own = (i) => (i - M.layerAt(0) >= 0x122 && i < M.layerAt(M.layersOf(p.api.data)) && (i - M.layerAt(0)) % P.LAYER >= 0x122 && (i - M.layerAt(0)) % P.LAYER <= 0x135); // the keymap's name, put there by the unit
  p.api.setData(await p.o.slots.fetch(p.api, 0, 5)); assert.equal(p.badge(), 'Live: 5');
  assert.ok(sweep(b, p, 'program', 7, own) > 20);
  const act = (label) => p.o.actions.find((a) => a.label === label).run(p.api);
  await act('Add layer'); await act('Delete layer'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  const edited = Uint8Array.from(p.api.data); await act('Read what plays');
  assert.deepEqual(M.objectForm(T.PROGRAM, p.api.data).length, M.objectForm(T.PROGRAM, edited).length); assert.equal(p.badge(), 'Live: 5');
});

test('setups take edits live', { skip }, async () => {
  const b = await boot(), p = page(b, 'setup'); p.api.setData(await p.o.slots.fetch(p.api, 0, 6));
  assert.ok(sweep(b, p, 'setup', 13, (i) => i >= HEAD + S.SEG1 + 2 && i < HEAD + S.SEG1 + 18) > 20);
});

test('an organ from the editor plays over a plain program and over another organ', { skip }, async () => { // (without a factory organ first, the OS stops: kurzweil-pc3-def.js, organ)
  const b = await boot(), p = page(b, 'program'), own = (i) => i - M.layerAt(0) >= 0x122 && i - M.layerAt(0) <= 0x135; // the keymap's name, put there by the unit
  for (const over of ['a plain program', 'another organ']) {
    p.api.setData(p.o.setName(newKb3(), 'Organ')); p.to(p.o.sendAll.build(p.api.data, p.ctx)); assert.deepEqual(p.refused, [], over);
    assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)).map((i) => i.toString(16)), [], over);
  }
});

test('the global settings are live; a channel\'s volume and pan reach it as controllers, locked or not', { skip }, async () => {
  const b = await boot(), p = page(b, 'master'), read = await p.o.fetch(p.api), at = (c, o) => channelAt(c) + o; p.api.setData(read);
  const param = (key) => p.o.params.find((q) => q.key === key), agrees = (why) => assert.deepEqual(differences(b, 'master', p.api.data).filter((i) => i >= channelAt(0)), [], why);
  for (const [key, v] of [['c2.vol', 50], ['c2.pan', 20], ['c2.lockpan', 2], ['c2.pan', 90], ['c2.lockv', 1], ['c2.vol', 34], ['c3.program', 30]]) { p.set(param(key), v); agrees(key); }
  const all = Uint8Array.from(read);
  for (let c = 0; c < 16; c++) { all[at(c, 3)] = c * 7; all[at(c, 4)] = 127 - c * 5; all[at(c, 6)] = c % 3 ? 0 : 2; all[at(c, 7)] = c % 4 ? 0 : 1; }
  p.api.setData(all); p.to(p.o.sendAll.build(all, p.ctx)); agrees('sent whole');
  p.api.setData(read); for (const m of p.o.toSyx(read, p.ctx)) p.to(def.rewriteOnSend(m, p.ctx) ?? [m]); agrees('sent from the library');
  assert.deepEqual(p.refused, []);
});

test('the complete dump finds and reads the unit\'s own objects', { skip }, async () => {
  const b = await boot(), p = page(b, 'program'), one = p.o.setName(p.o.init(), 'Mine'), got = [];
  p.to(p.o.slots.store(9, 77, p.ctx, one));
  for (const s of def.fullDump.filter((x) => /^Programs 1152/.test(x.entry))) {
    const mine = []; let over = false;
    for (const m of flat(s.bytes(p.ctx))) b.scif[0].rx.push(...m);
    ask(b, [], { quiet: 3000, limit: 60000, done: (r) => { if (s.accept(r)) { mine.push(r); got.push(r); } over ||= typeof s.end === 'function' ? !!s.end(r) : false; return over || (typeof s.expect === 'function' && !!s.expect(mine)); } });
    assert.ok(over || (typeof s.expect === 'function' && s.expect(mine)), s.label);
  }
  const items = def.libraryItems(got); assert.deepEqual(items.map((x) => x.name), ['Mine']); assert.deepEqual(items[0].data.subarray(HEAD), one.subarray(HEAD));
});

test('messages of other units, makers and device IDs, and damaged ones, change nothing', { skip }, async () => {
  const b = await boot(), p = page(b, 'program'), say = (m) => ask(b, m, { quiet: 400 });
  await checkVastHeaders(def, M, { ways: wrongWays({ device: 3, model: 2, models: [0x41, 0x46, 0x78] }), ask: say, fetch: (bank, i) => p.o.slots.fetch(p.api, bank, i), slot: [8, 110], own: M.build });
  for (const c of [1, 0x59, 0x7e]) { const m = M.build.ask(127, M.IO.DIR, T.PROGRAM, 1); m[4] = c; assert.deepEqual(say(m).map((r) => [r[4], r.at(-2)]), [[c, 0x20]], 'an unknown command is refused'); }
});
