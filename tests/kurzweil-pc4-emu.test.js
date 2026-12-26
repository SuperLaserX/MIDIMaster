// Kurzweil PC4, K2700, K2088: the editor's messages in the units' own operating systems (tools/kurzweil/pc4_unit.mjs).
// Skipped where re/kurzweil/<unit> is not there. The OS starts slowly in the emulator: by default one PC4 is
// started for one short check (under five minutes). PC4_FULL=1 runs everything on all three (about an hour).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../js/devices/defs/kurzweil-pc4-model.js';
import { unit as PC4 } from '../js/devices/defs/kurzweil-pc4.js';
import { unit as K2700 } from '../js/devices/defs/kurzweil-k2700.js';
import { unit as K2088 } from '../js/devices/defs/kurzweil-k2088.js';
import { present, boot } from '../tools/kurzweil/pc4_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

const { M, PROGRAM_PARTS, SETUP_PARTS } = K, PRODUCT = { pc4: 1, k2700: 2, k2088: 7 }, { T, HEAD, G, LIVE } = M, UNITS = { pc4: PC4, k2700: K2700, k2088: K2088 };
const skipped = (id) => (present(id) ? false : `re/kurzweil/${id} is not here`), long = (id) => skipped(id) || (process.env.PC4_FULL ? false : 'PC4_FULL=1 runs it');
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
/** An editor page connected to the emulated unit. */
function page(b, unit, key) {
  const { def } = unit, o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, refused = [];
  const one = async (m, ms = 8000, count = 1) => b.ask(Uint8Array.from(m), { ms, count, port: 'usb' });
  const to = async (msgs) => {
    const all = [];
    for (const m of flat(msgs)) {
      const r = await one(m, m[0] === 0xf0 ? 8000 : 60, m[0] === 0xf0 ? 1 : 99);
      if (m[0] === 0xf0 && !r.length) refused.push(`no answer: ${def.describe(Uint8Array.from(m))}`);
      for (const x of r) if (M.ioOf(x) === M.IO.NACK) refused.push(`${def.describe(Uint8Array.from(m))}: ${def.describe(x)}`);
      all.push(...r);
    }
    return all;
  };
  const client = { request: async (m, opt) => { const hit = (await one(m)).find((r) => !opt.match || opt.match(null, r)); if (!hit) throw new Error(`no answer to ${def.describe(m)}`); return { raw: hit }; } };
  let sending = Promise.resolve(); // what the page sends without waiting
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: (m) => (sending = sending.then(() => to(m))), setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  Object.assign(unit.X.view, { layer: 0, zone: 0, box: 0 });
  const param = (k) => { const p = o.params.find((q) => q.key === k); assert.ok(p, k); return p; };
  const set = async (k, v) => { const p = param(k); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { o, ctx, api, to, refused, set, param, done: () => sending, badge: () => o.badge?.(api.g)?.text };
}
const segment = async (b, cmd, seg, inst = 0) => { for (const r of await b.ask(M.build.segment(127, cmd, 0, seg, inst, 0), { ms: 8000, port: 'usb' })) { const p = M.parseSegment(r); if (p?.seg === seg) return p.data; } throw new Error(`no part ${cmd}/${seg}/${inst}`); };
/** What the unit settles itself: the keymap's name in a layer. */
const OWN = { layer: (i) => i >= 0x122 && i <= 0x131 };
/** Where what plays differs from what the editor shows. FM voices and CC sequences are not taken live, and
 *  the unit keeps entry values only for the controllers in use (docs/devices/kurzweil-pc4.md). */
async function differences(b, key, d) {
  const out = [], setup = key === 'setup';
  for (const [name, [seg, takes, f]] of Object.entries(setup ? SETUP_PARTS : PROGRAM_PARTS)) {
    if (!takes || name === 'vps' || (name === 'kb3' && !M.isKb3(d)) || (setup && name === 'zone')) continue; // a zone's parts are compared one by one
    const each = setup ? !['setup', 'fx'].includes(name) : name === 'layer', n = each ? (setup ? M.zonesOf(d) : M.layersOf(d)) : 1;
    for (let i = 0; i < n; i++) { const want = f.get(d, i), got = await segment(b, setup ? LIVE.SETUP : LIVE.PROGRAM, seg, i); want.forEach((v, j) => { if (got[j] !== v && !OWN[name]?.(j)) out.push(`${name} ${i} +${j.toString(16)}: ${v} is ${got[j]}`); }); }
  }
  return out;
}
const HELLO = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], reply = (product) => [0xf0, 0x7e, 0x7f, 6, 2, 7, 0x46, 0, product, 0, 0x34, 0x2e, 0x35, 0x33, 0xf7];

test('pc4, in short: identity, a request, a stored object, a wrong header', { skip: skipped('pc4') }, async () => {
  const b = await boot('pc4');
  try {
    assert.deepEqual([...(await b.ask(Uint8Array.from(HELLO), { ms: 3000, port: 'usb' }))[0]], reply(1));
    const own = K.modelFor(1), request = own.build.ask(127, own.IO.DIR, T.PROGRAM, 5), say = async (m) => (await b.ask(Uint8Array.from(m), { ms: 80, port: 'usb' })).map((r) => own.parse(r));
    assert.equal((await say(request))[0]?.name.trim(), PC4.X.FACTORY[T.PROGRAM].get(5));
    for (const at of [1, 3, 4]) assert.deepEqual(await say(request.map((v, i) => (i === at ? v ^ 2 : v))), [], `byte ${at} of the header wrong`);
    const p = page(b, PC4, 'velocity'), d = p.o.setName(p.o.init(), 'Test One'), store = p.o.slots.store(24, 100, p.ctx, d), held = async () => (await say(own.build.ask(127, own.IO.DIR, T.VELOCITY, own.slotId(24, 100))))[0]?.name;
    for (const m of flat(store)) assert.deepEqual(await say(m.map((v, i) => (i === 1 ? 6 : v))), [], 'a store of another maker');
    assert.equal(await held(), undefined, 'nothing stored');
    await p.to(store); const back = await p.o.slots.fetch(p.api, 24, 100); await p.done();
    assert.equal(p.o.slots.name(back).trim(), 'Test One'); assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD)); assert.deepEqual(p.refused, []);
  } finally { await b.end(); }
});

for (const [id, unit] of Object.entries(UNITS)) test(`${unit.def.name ?? id}: every type of object is stored, read back equal and replaced`, { skip: long(id) }, async () => {
  const b = await boot(id);
  try {
    assert.deepEqual([...(await b.ask(Uint8Array.from(HELLO), { ms: 3000, port: 'usb' }))[0]], reply(PRODUCT[id]));
    for (const o of unit.def.objects.filter((x) => x.slots)) {
      const p = page(b, unit, o.key), d = o.setName(o.init(), 'Test One');
      for (const again of [false, ...(o.key === 'program' ? [true] : [])]) {
        await p.to(o.slots.store(24, 100, p.ctx, d));
        const back = await o.slots.fetch(p.api, 24, 100); await p.done();
        assert.equal(o.slots.name(back).trim(), 'Test One', o.key);
        const off = [...d.subarray(HEAD).entries()].filter(([i, v]) => back[HEAD + i] !== v).map(([i, v]) => `+${i.toString(16)}: ${v} is ${back[HEAD + i]}`); assert.deepEqual(off, [], `${o.key} ${again}`);
      }
      assert.deepEqual(p.refused, [], o.key);
    }
    // a factory object under its number and name
    const p = page(b, unit, 'program'); for (const make of [unit.newKb3, unit.newFmProgram]) { const d = make(); await p.to(p.o.slots.store(16, 3, p.ctx, d)); assert.deepEqual((await p.o.slots.fetch(p.api, 16, 3)).subarray(HEAD), d.subarray(HEAD)); await p.done(); }
    assert.deepEqual(p.refused, []);
    const d = await p.o.slots.fetch(p.api, 0, 5); await p.done(); assert.equal(p.o.slots.name(d).trim(), unit.X.FACTORY[T.PROGRAM].get(5));
  } finally { await b.end(); }
});
/** Moves every n-th parameter live to its last value and compares what plays. skip: settings that make the unit play, which needs its sound chips. */
async function sweep(b, p, key, n, skip) {
  let moved = 0;
  for (const q of p.o.params.filter((x, k) => k % n === 0 && !skip.test(x.key))) {
    const now = q.dynamic?.(p.api.data, p.ctx) ?? {}, list = 'options' in now ? now.options : q.options;
    if (q.view || q.readOnly || now.hidden) continue;
    await p.set(q.key, list ? list.at(-1)[0] : now.max ?? q.max); moved++;
  }
  assert.deepEqual(p.refused, []); assert.match(p.badge(), /^Live/);
  return moved;
}

test('a program takes edits live, layers come and go, and it is read back as it plays', { skip: long('pc4') }, async () => {
  const b = await boot('pc4');
  try {
    const p = page(b, PC4, 'program'); p.api.setData(await p.o.slots.fetch(p.api, 0, 99)); await p.done(); assert.equal(p.badge(), 'Live: 99');
    assert.ok(await sweep(b, p, 'program', 11, /^arp\.(on|latch|limit)|^cc|^fm|^op\d|^view|^entry/) > 20); assert.deepEqual(await differences(b, 'program', p.api.data), []);
    const act = async (label) => { await p.o.actions.find((a) => a.label === label).run(p.api); await p.done(); };
    await act('Add layer'); assert.deepEqual(await differences(b, 'program', p.api.data), []); await act('Delete layer');
    const layers = M.layersOf(p.api.data); await act('Read what plays'); assert.equal(M.layersOf(p.api.data), layers); assert.deepEqual(await differences(b, 'program', p.api.data), []); assert.deepEqual(p.refused, []);
  } finally { await b.end(); }
});

test('a multi takes edits live, and is read back as it plays', { skip: long('pc4') }, async () => {
  const b = await boot('pc4');
  try {
    await b.page(11);
    const p = page(b, PC4, 'setup'); p.api.setData(await p.o.slots.fetch(p.api, 0, 5)); await p.done(); const settled = new Set(await differences(b, 'setup', p.api.data));
    for (const [k, v] of [['z1.status', 3], ['z1.transpose', -12], ['Slider 9.mode', 0], ['Slider 9.to', 7], ['Slider 9.entry', 64], ['Knob 1.scale', 50], ['sw.mode', 1]]) await p.set(k, v);
    assert.deepEqual((await differences(b, 'setup', p.api.data)).filter((x) => !settled.has(x)), []);
    const act = async (label) => { await p.o.actions.find((a) => a.label === label).run(p.api); await p.done(); }, zones = M.zonesOf(p.api.data);
    await act('Add zone'); assert.deepEqual((await differences(b, 'setup', p.api.data)).filter((x) => !settled.has(x)), []); await act('Read what plays'); assert.equal(M.zonesOf(p.api.data), zones + 1); assert.deepEqual(p.refused, []);
  } finally { await b.end(); }
});

test('the global settings are live, channel volume and pan too; the complete dump reads the unit\'s own objects', { skip: long('pc4') }, async () => {
  const b = await boot('pc4');
  try {
    const p = page(b, PC4, 'master'); p.api.setData(await p.o.fetch(p.api));
    const agrees = async (why) => { for (let s = 0; s < G.SIZES.length; s++) { const got = await segment(b, LIVE.MASTER, s), off = []; for (let i = 0; i < G.SIZES[s]; i++) if (got[i] !== p.api.data[HEAD + G.AT[s] + i]) off.push(`${s} +${i.toString(16)}: ${p.api.data[HEAD + G.AT[s] + i]} is ${got[i]}`); assert.deepEqual(off, [], why); } };
    await agrees('read'); for (const [k, v] of [['c2.vol', 50], ['c2.pan', 20], ['c2.lockv', 1], ['c2.vol', 34], ['c3.program', 30]]) { await p.set(k, v); await agrees(`${k} ${v}`); }
    await p.to(p.o.sendAll.build(p.api.data, p.ctx)); await agrees('sent whole'); assert.deepEqual(p.refused, []);
    const q = page(b, PC4, 'program'), one = q.o.setName(q.o.init(), 'Mine'), got = []; await q.to(q.o.slots.store(16, 77, q.ctx, one));
    for (const s of PC4.def.fullDump.filter((x) => /^Programs 2048/.test(x.entry))) { let over = false; for (const m of flat(s.bytes(q.ctx))) for (const r of await b.ask(Uint8Array.from(m), { ms: 8000, port: 'usb' })) { if (s.accept(r)) got.push(r); over ||= !!s.end?.(r); } assert.ok(over, s.label); }
    const items = PC4.def.libraryItems(got); assert.deepEqual(items.map((x) => x.name), ['Mine']); assert.deepEqual(items[0].data.subarray(HEAD), one.subarray(HEAD));
  } finally { await b.end(); }
});

// a second of the unit takes over a minute here: the right request is answered within the 80 ms the wrong ones get, and a wrong LOAD of 1.5 KB
// gets 1500 ms, which the unit needs to read past it. Stored with four of the wrong ways; the PC4 was seen to ignore all ten (2026-12-25)
for (const [id, unit] of Object.entries(UNITS)) test(`${id}: messages of other units, makers and device IDs, and damaged ones, change nothing`, { skip: long(id) }, async () => {
  const b = await boot(id), own = K.modelFor(PRODUCT[id]), p = page(b, unit, 'program');
  try {
    const ways = [...wrongWays({ device: 4, model: 3, models: [...Object.values(PRODUCT).filter((n) => n !== PRODUCT[id]), 0x7f] }), ['the PC3\'s product number', (m) => { const x = Uint8Array.from(m); x[2] = 0x40; return x; }]];
    let right = false; const ask = (m) => b.ask(Uint8Array.from(m), { ms: right ? 8000 : m.length > 500 ? 1500 : 80, port: 'usb' });
    const request = own.build.ask(127, own.IO.DIR, own.T.PROGRAM, 1); assert.equal((await ask(request)).length, 1, 'answered in time');
    const say = (m) => { right = own.ioOf(m) !== null && m[1] === 7 && m[2] === 0x46 && m[3] === PRODUCT[id] && m[4] === 127; return ask(m); };
    await checkVastHeaders(unit.def, own, { ways, writeWays: ways.filter(([why]) => /^another|PC3|number 7f/.test(why)), ask: say, fetch: async (bank, i) => { try { return await p.o.slots.fetch(p.api, bank, i); } finally { await p.done(); } }, slot: [24, 101], own: own.build, each: false });
  } finally { await b.end(); }
});
