// The Kurzweil K1000 family editors in conversation with the units' own operating systems, run from their EPROM images on the
// emulated board (tools/k1000, not in the repository): reading, storing, live edits, deleting, dumps, the Master's channels.
// Skipped where the images are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../js/devices/defs/kurzweil-k1000-model.js';
import * as C from '../js/devices/defs/kurzweil-k1000-codec.js';
import { slotOf } from '../js/devices/defs/kurzweil-k1000-params.js';
import { createReader } from '../js/devices/defs/kurzweil-k1000-unit.js';
import { NAMES } from '../js/devices/defs/kurzweil-k1000-names.js';

const tools = new URL('../tools/k1000/board.mjs', import.meta.url);
const Board = fs.existsSync(tools) ? await import(tools).then((m) => (m.IMAGES.every(m.present) ? m.Board : null)) : null;
const skip = Board ? false : 'the operating systems\' images are not here';
const UNITS = [['kurzweil-1000px', 'pro1_8'], ['kurzweil-1000sx', 'pro2_8'], ['kurzweil-1000hx', 'pro3_23'], ['kurzweil-1000gx', 'gx8'], ['kurzweil-k1200', 'pro76'], ['kurzweil-k1000', 'pro76'], ['kurzweil-k1000-os2', 'k1000v21']];
const { T, MASTER_ID } = M;
const memories = {};

/** The editor of one unit, its messages going to the running OS at the editor's own pace, one after another. */
async function connect(id, image, more = {}) {
  const def = (await import(`../js/devices/defs/${id}.js`)).default, board = new Board(image, { big: true, ...more, ram: more.ram ?? memories[image] ?? null });
  board.run(2500); memories[image] ??= Uint8Array.from(board.ram);
  const ctx = { deviceId: 0, channel: 0, names: {} }, sent = [], heard = []; let read = 0, open = null;
  const listen = () => {
    for (; read < board.out.length; read++) {
      const v = board.out[read]; if (v >= 0xf8) continue;
      if (v === 0xf0) open = []; if (open) open.push(v);
      if (v === 0xf7 && open) { const raw = Uint8Array.from(open); open = null; heard.push(raw); const a = def.answer(raw, ctx); if (a) { sent.push(a); board.send(a); } }
    }
  };
  const run = (ms, until) => { for (let t = 0; t < ms; t += 4) { board.run(4); listen(); if (until?.()) return true; } return false; };
  const to = (msgs) => { const all = Array.isArray(msgs?.[0]) || ArrayBuffer.isView(msgs?.[0]) ? msgs : msgs?.length ? [msgs] : []; for (const m of all) { const b = Array.from(m); sent.push(b); board.send(b); run(Math.max(def.gapAfter(Uint8Array.from(b)), b.length * 0.32 + 1)); } };
  const client = { send: async (m) => to([m]), request: async (m, o) => { let from = heard.length; const done = () => { while (from < heard.length) if (o.match(null, heard[from++])) return true; return false; }; sent.push(Array.from(m)); board.send(Array.from(m)); if (!run(o.timeout ?? 1000, done)) throw new Error('no reply'); return { raw: heard[from - 1] }; } };
  const page = (key) => {
    const o = def.objects.find((x) => x.key === key), g = { client, objectData: {}, emit() {}, setSlotName() {} };
    const api = { ctx, data: o.init(), g, send: to, setData(d) { this.data = d; g.objectData[key] = d; }, confirm: async () => true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])) };
    return {
      o, api, badge: () => o.badge(g)?.text, action: (label) => o.actions.find((a) => a.label === label).run(api),
      fetch: async (type, n) => { api.setData(o.slots ? await o.slots.fetch(api, ...slotOf(type, n)) : await o.fetch(api)); return api.data; },
      store: (type, n) => to(o.slots.store(...slotOf(type, n), ctx, api.data)),
      set(k, v) { const p = o.params.find((x) => x.key === k), d = Uint8Array.from(api.data); p.set(d, v); api.setData(d); to(o.sendParam(p, v, d, ctx)); },
      other: () => ({ ...api, data: null, setData(d) { this.data = d; } }),
    };
  };
  const held = async (key, type, n) => { const { o, api } = page(key); return o.slots ? o.slots.fetch(api, ...slotOf(type, n)) : o.fetch(api); };
  return { def, board, ctx, sent, heard, to, run, page, client };
}
/** An object in the unit's memory now, asked for anew, and found as such in its RAM or ROM. */
async function memory(image, unit, type, id) {
  const r = createReader(); let at = unit.heard.length;
  const ask = r.start(0, type, { id }), last = ask.pop(); unit.to(ask); unit.board.send(last);
  unit.run(1500, () => { while (at < unit.heard.length) { const a = r.feed(unit.heard[at++]); if (a) unit.board.send(a); } return r.job.done; });
  assert.ok(r.job.done, `the unit answers about ${type}:${id}`);
  const d = r.job.objects[0]; if (!d) return null;
  const all = Buffer.from(d.ram ? unit.board.ram : unit.board.rom); assert.ok(all.includes(Buffer.from(d.data)), `${type}:${id} is in its memory`);
  return d.data;
}
const hex = (d) => Buffer.from(d).toString('hex'), body = (d) => hex(M.objectBytes(d)).slice(4);

for (const [id, image] of UNITS) test(`${id}: identity, reading, storing, live edits, deleting (${image})`, { skip }, async () => {
  const u = await connect(id, image), old = image === 'k1000v21';
  u.board.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); u.run(200);
  const me = u.heard.at(-1); assert.deepEqual([...me.slice(5, 6), ...me.slice(6, 10)], [7, ...u.def.identity.family, ...u.def.identity.model]);

  const p = u.page('program'), d = await p.fetch(T.PROGRAM, 1);
  assert.equal(M.nameOf(d), NAMES[image][T.PROGRAM][1]); assert.equal(p.badge(), 'Only here');
  const got = []; await p.o.slots.scanBank(p.api, 0, (i, n) => { got[i] = n; });
  for (const [n, name] of Object.entries(NAMES[image][T.PROGRAM])) if (n > 0 && n < 100) assert.equal(got[n - 1], name.trim(), `program ${n}`);

  p.store(T.PROGRAM, 200); assert.equal(p.badge(), 'Live: 200');
  assert.equal(hex(await memory(image, u, T.PROGRAM, 200)).slice(4), body(d), 'stored as sent');
  p.set('1001', -7); assert.equal(M.get(M.readObject(T.PROGRAM, await memory(image, u, T.PROGRAM, 200)), 0x1001), -7, 'a level changed live');
  p.o.nameField.set(p.api.data, 'Emulator'); u.to(p.o.nameField.send(p.api.data, u.ctx));
  await p.action('New layer'); const now = await memory(image, u, T.PROGRAM, 200);
  assert.equal(hex(now).slice(4), body(p.api.data)); assert.equal(M.nameOf(M.readObject(T.PROGRAM, now)), 'Emulator'); assert.equal(M.layerIds(M.readObject(T.PROGRAM, now)).length, M.layerIds(d).length + 1);
  if (!old) { u.to(p.o.slots.recall(2, 0, u.ctx)); u.run(100); assert.match(u.board.screen()[0], /456/); assert.match(u.board.screen()[1], /Emulator/); }
  await p.action('Delete on the unit'); assert.equal(await memory(image, u, T.PROGRAM, 200), null, 'gone');

  // a program of the factory's place, and the factory's own back again
  await p.fetch(T.PROGRAM, 2); const rom = body(p.api.data); M.set(p.api.data, 0x1001, -9); p.store(T.PROGRAM, 2);
  assert.equal(M.get(M.readObject(T.PROGRAM, await memory(image, u, T.PROGRAM, 2)), 0x1001), -9); await p.action('Delete on the unit');
  assert.equal(hex(await memory(image, u, T.PROGRAM, 2)).slice(4), rom);
});

for (const [id, image] of UNITS.filter(([x]) => x !== 'kurzweil-k1200')) test(`${id}: every kind of object is taken and given back unchanged (${image})`, { skip }, async () => {
  const u = await connect(id, image);
  for (const o of u.def.objects) {
    const type = o.init()[0]; if (type === T.MASTER || type === T.PROGRAM) continue;
    const p = u.page(o.key), first = Number(Object.keys(NAMES[image][type] ?? {}).find((n) => Number(n)) ?? 0);
    if (first) assert.equal(M.nameOf(await p.fetch(type, first)), NAMES[image][type][first].trimEnd(), `${o.key} ${first}`);
    p.api.setData(o.init()); p.store(type, 90); assert.equal(body(await p.fetch(type, 90)), body(o.init()), `${o.key}: stored`); assert.equal(p.badge(), 'Live: 90');
    const q = o.params.find((x) => !x.view && !x.dynamic?.(p.api.data, u.ctx)?.hidden), list = q.dynamic?.(p.api.data, u.ctx).options ?? q.options, v = list ? list.find(([x]) => x !== q.get(p.api.data))[0] : q.max;
    p.set(q.key, v); const want = body(p.api.data); assert.equal(body(await p.fetch(type, 90)), want, `${o.key} ${q.label}: changed live`);
  }
});

for (const [id, image] of [['kurzweil-1000px', 'pro1_8'], ['kurzweil-k1000', 'pro76'], ['kurzweil-k1000-os2', 'k1000v21']]) test(`${id}: the Master and its channels (${image})`, { skip }, async () => {
  const u = await connect(id, image), m = u.page('master'), old = image === 'k1000v21', before = body(await m.fetch());
  assert.equal(m.badge(), 'Live');
  for (const q of m.o.params) { // every value but the ones that end the conversation
    if (/SysX|Editing/.test(q.label) || q.dynamic?.(m.api.data, u.ctx)?.hidden) continue;
    const list = q.dynamic?.(m.api.data, u.ctx).options ?? q.options, had = q.get(m.api.data), v = list ? list.find(([x]) => x !== had && x !== 90)?.[0] : had === q.max ? q.min : q.max;
    if (v === undefined) continue;
    if (/^c([3-9]|1\d)\./.test(q.key)) continue; // channels 1 and 2 stand for the others
    m.set(q.key, v); const back = M.readObject(T.MASTER, await memory(image, u, T.MASTER, MASTER_ID)); assert.equal(q.get(back), v, `${q.section} ${q.label}`);
    m.set(q.key, had);
  }
  assert.equal(body(await m.fetch()), before, 'all as it was');
  if (old) return;
  // channel 5, off and on: does a note there reach the sound chips? A fresh unit each time, as a note played once keeps them busy
  for (const [what, states, more, sounds] of [['on', [], false, true], ['off', [0], false, false], ['off, then another change', [0], true, false], ['off and on', [0, 1], false, true]]) {
    const w = await connect(id, image), q = w.page('master'); await q.fetch(); q.set('mode', 3); w.to([[0xc4, 102], [0xc4, 1]]); w.run(300);
    await q.fetch(); for (const v of states) q.set('c5.on', v); if (more) q.set('b', 3);
    let n = 0; const w8 = w.board.w8.bind(w.board); w.board.w8 = (a, v) => { if (a >= 0x400000 && a < 0x500000) n++; w8(a, v); }; w.to([[0x94, 60, 100]]); w.run(300); assert.equal(n > 100, sounds, `channel 5 ${what}: ${n} writes to the sound chips`);
  }
});

test('a transfer cut off, a damaged packet and full memory do no harm', { skip }, async () => {
  const u = await connect('kurzweil-1000px', 'pro1_8'), p = u.page('program'); await p.fetch(T.PROGRAM, 3);
  const all = p.o.slots.store(...slotOf(T.PROGRAM, 210), u.ctx, p.api.data).filter((m) => m[0] === 0xf0);
  u.to(all.slice(0, 6)); u.run(3000); u.to(all); assert.equal(hex(await memory('pro1_8', u, T.PROGRAM, 210)).slice(4), body(p.api.data), 'begun again');
  const bad = Array.from(all[5]); bad[40] ^= 4; u.to([...all.slice(0, 5), bad]); assert.ok(u.heard.some((r) => r[3] === C.F.NAK), 'the unit refuses a damaged packet');
  u.to(all); assert.equal(hex(await memory('pro1_8', u, T.PROGRAM, 210)).slice(4), body(p.api.data));
  const small = await connect('kurzweil-1000px', 'pro1_8', { big: false, ram: new Uint8Array(0x20000) }), q = small.page('program'), large = await q.fetch(T.PROGRAM, 3); let full = 0;
  M.chooseEffect(large, 1, 0); for (const pg of [0x38, 0x39, 0x3d]) M.addModule(large, pg, 1); while (typeof M.copyLayer(large, 1) === 'number'); q.api.setData(large); assert.ok(M.lengthOf(large) > 380, `${M.lengthOf(large)} bytes`);
  for (let n = 100; n < 256 && !full; n++) { const from = small.heard.length; q.store(T.PROGRAM, n); for (const r of small.heard.slice(from)) { q.o.receive(r); const x = C.parse(r); if (x?.op === C.OP.NEWED && !x.size) full = n; } }
  assert.ok(full > 100, 'memory fills'); assert.equal(q.badge(), 'Only here', 'the editor says so'); assert.equal(small.board.screen().join('').length, 32);
  assert.equal(body(await q.fetch(T.PROGRAM, full - 1)).length, body(q.api.data).length, 'the one before is whole');
});

test('the complete dump, and sending it back into an empty unit', { skip }, async () => {
  for (const [id, image] of [['kurzweil-1000px', 'pro1_8'], ['kurzweil-k1000-os2', 'k1000v21']]) {
    const u = await connect(id, image), p = u.page('program'); await p.fetch(T.PROGRAM, 1); p.store(T.PROGRAM, 100); p.store(T.PROGRAM, 201); p.store(T.PROGRAM, 5);
    const v = u.page('velocity'); await v.fetch(T.VELOCITY, 1); v.store(T.VELOCITY, 120);
    const results = [];
    for (const s of u.def.fullDump.filter((x) => !x.optional)) {
      const messages = [], from = u.heard.length; const ask = Array.from(s.bytes(u.ctx)), last = ask.pop(); u.to(ask); u.sent.push(last); u.board.send(Array.from(last));
      let at = from, done = false; u.run(s.timeout, () => { while (at < u.heard.length && !done) { const r = u.heard[at++]; if (s.end(r)) { done = true; } else if (s.accept(r)) messages.push(r); if (s.expect(messages.length)) done = true; } return done; });
      assert.ok(done, `${s.label}: ends`); results.push({ step: s, messages, count: messages.length });
    }
    u.def.afterFullDump({ results }); const msgs = results.flatMap((r) => r.messages), items = u.def.libraryItems(msgs);
    assert.deepEqual(items.map((x) => x.label.replace(/ \(.*/, '')).sort(), ['Master', 'Program 100', 'Program 201', 'Program 5', ...(image === 'pro1_8' ? ['Program List 5'] : []), 'Velocity Map 120'], id);
    const e = await connect(id, image); e.to(msgs); assert.ok(!e.heard.some((r) => r[3] === C.F.NAK));
    for (const [type, n, d] of [[T.PROGRAM, 100, p], [T.PROGRAM, 201, p], [T.PROGRAM, 5, p], [T.VELOCITY, 120, v]]) assert.equal(hex(await memory(image, e, type, n)).slice(8), body(d.api.data).slice(4), `${id} ${type}:${n}`);
  }
});

test('an index full of high numbers: the unit says "stored" and keeps nothing, the editor asks and says so', { skip }, async () => {
  const u = await connect('kurzweil-1000px', 'pro1_8', { ram: new Uint8Array(0x20000) }), seen = {};
  for (const key of ['setup', 'list', 'bins', 'intonation', 'velocity', 'pressure']) { const p = u.page(key), type = p.o.init()[0], from = u.heard.length; p.api.setData(p.o.init()); p.store(type, 150); u.run(50); u.heard.slice(from).forEach((r) => p.o.receive(r)); seen[key] = p.badge(); assert.equal(!!(await memory('pro1_8', u, type, 150)), seen[key] === 'Live: 150', key); }
  assert.ok(Object.values(seen).includes('Only here') && Object.values(seen).includes('Live: 150'));
});

for (const [id, image] of UNITS.filter(([x]) => !/k1200|sx/.test(x))) test(`${id}: four hundred mixed actions at the editor's pace, nothing lost (${image})`, { skip }, async () => {
  const u = await connect(id, image), p = u.page('program'), m = u.page('master'), old = image === 'k1000v21'; let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  await m.fetch(); await p.fetch(T.PROGRAM, 1); p.store(T.PROGRAM, 90);
  const ways = [() => p.set('1001', -rnd(20)), () => p.store(T.PROGRAM, 90 + rnd(3)), () => u.to(p.o.slots.recall(rnd(3), rnd(40), u.ctx)), () => !old && m.set('c5.on', rnd(2)), () => m.set(old ? '2' : 'b', rnd(12)), () => m.set('mode', 1 + rnd(3)), () => p.fetch(T.PROGRAM, 90), () => { for (let n = 50; n < 55; n++) u.to([[0x90, n, 100]]); for (let n = 50; n < 55; n++) u.to([[0x80, n, 0]]); }];
  for (let i = 0; i < 400; i++) { const from = u.heard.length, k = rnd(ways.length); await ways[k](); assert.ok(!u.heard.slice(from).some((r) => r[3] === C.F.NAK), `action ${i} (${k}): a packet refused`); assert.doesNotMatch(u.board.screen().join(''), /JMP|ERR/, `action ${i} (${k}): the unit stopped`); if (!rnd(3)) u.run(rnd(300)); }
});
