// Kurzweil SP4-7 and SP76II: the editor's messages in the units' own operating system (OS 2.41, one file for both; tools/kurzweil/sp4_unit.mjs).
// Skipped where re/kurzweil/sp4 is not there. The unit answers a store after ten seconds of its time: SP4_FULL=1 runs everything, without it
// identity, one read, one store and wrong headers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { unit } from '../js/devices/defs/kurzweil-sp4-7.js';
import { SP4 as M } from '../js/devices/defs/kurzweil-sp4-model.js';
import { present, boot, ask, press, SETUP } from '../tools/kurzweil/sp4_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

const { T, P, S, G, HEAD } = M, { newKb3 } = unit, { view, channelAt } = unit.X, skip = present() ? false : 're/kurzweil/sp4 is not here', long = skip || (process.env.SP4_FULL ? false : 'the long part: SP4_FULL=1');
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const SLOW = { quiet: 30000, limit: 60000 };
/** An editor page connected to the emulated unit. */
function page(b, key) {
  const o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, refused = [];
  const to = (msgs) => flat(msgs).flatMap((m) => {
    if (m[0] !== 0xf0) { b.scif[2].rx.push(...m); b.run(m[0] >= 0xc0 ? 800 : 3); return []; }
    const r = ask(b, m, { done: (x) => x[1] === 7, ...SLOW });
    if (!r.length) refused.push(`no answer: ${def.describe(Uint8Array.from(m))}`);
    for (const x of r) if (x[4] === 0x5a && x[5] === M.IO.NACK) refused.push(`${def.describe(Uint8Array.from(m))}: ${def.describe(x)}`);
    return r;
  });
  const client = { request: async (m, opt) => { let hit = null; ask(b, m, { ...SLOW, done: (r) => { if (opt.match(null, r)) hit = r; return !!hit; } }); if (!hit) throw new Error(`no answer to ${def.describe(m)}`); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: to, setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  Object.assign(view, { layer: 0, zone: 0, box: 0 });
  const set = (p, v) => { p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { o, ctx, api, to, refused, set, badge: () => o.badge?.(api.g)?.text };
}
const segment = (b, cmd, seg, inst = 0) => M.parseSegment(ask(b, M.build.segment(127, cmd, 0, seg, inst, 0), { done: (x) => x[4] === cmd && x[8] === seg && x[9] === inst, ...SLOW }).at(-1)).data;
/** Where what plays differs from what the editor shows: the places in the object. */
function differences(b, key, d) {
  const out = [], cmp = (data, at, len) => { for (let i = 0; i < len; i++) if (data[i] !== d[at + i]) out.push(at + i); };
  if (key === 'program') {
    cmp(segment(b, 2, 0), HEAD + 5, 132);
    for (let n = 0; n < M.layersOf(d); n++) cmp(segment(b, 2, 1, n), M.layerAt(n), P.LAYER);
    if (M.isKb3(d)) cmp(segment(b, 2, 2), HEAD + P.KB3, P.KB3_SIZE);
    const v = segment(b, 2, 5); if (M.vpsOf(d).length) cmp(v.slice(6), HEAD + P.VPS, 2 + M.vpsOf(d).length);
  }
  if (key === 'setup') { cmp(segment(b, 11, 0), HEAD + S.SEG0, S.SEG1 - S.SEG0); cmp(segment(b, 11, 1), HEAD + S.SEG1, S.COMMON - S.SEG1); for (let z = 0; z < M.zonesOf(d); z++) { const x = Uint8Array.from(d); assert.ok(M.takeZone(segment(b, 11, 2, z), 0, x, z) > 0, 'a zone is laid out as known'); cmp(x.subarray(M.zoneAt(z)), M.zoneAt(z), S.ZONE); } }
  if (key === 'master') for (let s = 0; s < G.SIZES.length; s++) cmp(segment(b, 4, s), HEAD + G.AT[s], G.SIZES[s]);
  return out;
}
/** Moves every n-th parameter to its last value, live, and compares after each few. own: places the unit settles itself. */
function sweep(b, p, key, n, own, skipKeys = /^$/) {
  const settled = new Set(differences(b, key, p.api.data)); let moved = 0, names = [];
  const check = () => { const d = differences(b, key, p.api.data).filter((i) => !settled.has(i) && !own(i)); assert.deepEqual(d.map((i) => i.toString(16)), [], `after ${names.join(', ')}`); names = []; };
  for (const q of p.o.params.filter((x, k) => k % n === 0 && !skipKeys.test(x.key))) {
    const now = q.dynamic?.(p.api.data, p.ctx) ?? {}, list = 'options' in now ? now.options : q.options;
    if (q.view || q.readOnly || now.hidden) continue;
    p.set(q, list ? list.at(-1)[0] : now.max ?? q.max); names.push(q.key);
    if (++moved % 20 === 0) check();
  }
  check(); assert.deepEqual(p.refused, []); assert.match(p.badge(), /^Live/);
  return moved;
}

test('identity, a factory program, and messages of other units, makers and device IDs, and damaged ones, change nothing', { skip }, async () => {
  const b = boot(), [id] = ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), p = page(b, 'program'), say = (m) => ask(b, m, { quiet: m[1] === 7 && m[2] === 0x0b && m[3] === 127 ? 30000 : 1500, limit: 60000, done: (x) => x[1] === 7 });
  assert.deepEqual([...id], [0xf0, 0x7e, 0x7f, 6, 2, 7, 0, 0x40, 0, 0x0b, 0x32, 0x2e, 0x34, 0x30, 0xf7]); assert.equal(def.describeIdentity(id), 'SP4-7 (OS 2.40)');
  const first = await p.o.slots.fetch(p.api, 0, 0); assert.equal(M.nameOf(first).trim(), 'Standard Grand'); assert.ok(M.vpsOf(first).length);
  await checkVastHeaders(def, M, { ways: wrongWays({ device: 3, model: 2, models: [0x40, 0x41, 0x46] }), writeWays: process.env.SP4_FULL ? undefined : wrongWays({ device: 3, model: 2, models: [0x40] }).slice(3, 5), ask: say, fetch: (bank, i) => p.o.slots.fetch(p.api, bank, i), slot: [1, 50], own: M.build, each: !!process.env.SP4_FULL });
});

test('every type of object is stored, read back equal and replaced', { skip: long }, async () => {
  const b = boot();
  for (const o of def.objects.filter((x) => x.slots)) {
    const p = page(b, o.key), d = o.setName(o.init(), 'Test One');
    for (const [bank, i] of o.key === 'program' ? [[1, 0], [1, 63], [8, 3]] : o.key === 'setup' ? [[0, 64], [0, 125], [8, 3]] : [[8, 100]]) {
      p.to(o.slots.store(bank, i, p.ctx, d));
      const back = await o.slots.fetch(p.api, bank, i);
      assert.equal(o.slots.name(back).trim(), 'Test One', `${o.key} ${bank}:${i}`);
      assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD), `${o.key} ${bank}:${i}`);
    }
    assert.deepEqual(p.refused, [], o.key);
  }
  const p = page(b, 'program'); p.to(p.o.slots.store(1, 1, p.ctx, newKb3()));
  assert.deepEqual((await p.o.slots.fetch(p.api, 1, 1)).subarray(HEAD), newKb3().subarray(HEAD)); assert.deepEqual(p.refused, []);
});

test('programs and KB3 organs take every kind of edit live, and come back as they play', { skip: long }, async () => {
  const b = boot(), p = page(b, 'program');
  const own = (i) => (i - M.layerAt(0) >= 0x122 && i < M.layerAt(M.layersOf(p.api.data)) && (i - M.layerAt(0)) % P.LAYER >= 0x122 && (i - M.layerAt(0)) % P.LAYER <= 0x135); // the keymap's name, put there by the unit
  p.api.setData(await p.o.slots.fetch(p.api, 0, 5)); assert.equal(p.badge(), 'Live: 5');
  assert.ok(sweep(b, p, 'program', 7, own) > 20);
  const act = (label) => p.o.actions.find((a) => a.label === label).run(p.api);
  await act('Add layer'); await act('Delete layer'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  // one more control: the unit makes its table from the program's list of controls and the effects chains
  p.api.form = async () => ({ to: '31', name: 'Mine', start: '77', by: '20' }); await act('Add entry value'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  const edited = Uint8Array.from(p.api.data), entries = [...M.vpsOf(edited)].join(); assert.match(entries, /1,31,77,20/); await act('Read what plays'); assert.equal([...M.vpsOf(p.api.data)].join(), entries); assert.equal(p.badge(), 'Live: 5');
  p.to(p.o.slots.store(1, 4, p.ctx, edited)); await act('Read what plays'); assert.equal([...M.vpsOf(p.api.data)].join(), entries); assert.deepEqual(M.infoOf(p.api.data), M.infoOf(edited));
  p.api.form = async () => ({ to: '31' }); await act('Delete entry value'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  // a program without a table, as the PC3's: the unit makes one from the program's list of controls, the same as this editor
  const bare = M.setInfo(p.o.setName(p.o.init(), 'Bare'), [{ cc: 6, start: 33, text: 'One' }, { cc: 1, start: null, text: 'Two' }, { cc: 31, start: 34, text: 'Three' }, { cc: 29, start: null, text: 'Four' }]);
  p.api.setData(bare); p.to(p.o.slots.store(1, 5, p.ctx, bare));
  const made = segment(b, 2, 5); assert.deepEqual([...made.slice(8)], [1, 6, 33, 14, 1, 1, 255, 1, 1, 31, 34, 31, 1, 29, 255, 80]); p.to(p.o.sendAll.build(bare, p.ctx)); assert.deepEqual(segment(b, 2, 5), made); assert.deepEqual(p.refused, []);
});

test('an organ from the editor plays over a plain program and over another organ', { skip }, async () => { // (without a factory organ first, the OS stops: kurzweil-pc3-def.js, organ)
  const b = boot(), p = page(b, 'program'), own = (i) => i - M.layerAt(0) >= 0x122 && i - M.layerAt(0) <= 0x135; // the keymap's name, put there by the unit
  for (const over of ['a plain program', 'another organ']) {
    p.api.setData(p.o.setName(newKb3(), 'Organ')); p.to(p.o.sendAll.build(p.api.data, p.ctx)); assert.deepEqual(p.refused, [], over);
    assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)).map((i) => i.toString(16)), [], over);
  }
});

test('setups take edits live', { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'); press(b, SETUP); p.api.setData(await p.o.slots.fetch(p.api, 0, 6));
  // the unit's own: the Aux FX channel (only a zone's), which channels have insert effects, and one byte of each foot switch
  const own = (i) => i === HEAD + 0x1a || (i >= HEAD + 0x20 && i < HEAD + 0x40) || (i >= M.zoneAt(0) && [0x2c4, 0x2ce, 0x2df, 0x2e9].includes((i - M.zoneAt(0)) % S.ZONE));
  for (const label of ['Delete zone', 'Add zone']) { await p.o.actions.find((a) => a.label === label).run(p.api); assert.deepEqual(differences(b, 'setup', p.api.data).filter((i) => !own(i)), [], label); }
  assert.ok(sweep(b, p, 'setup', 5, own) > 20);
  await p.o.actions.find((a) => a.label === 'Read what plays').run(p.api); assert.deepEqual(differences(b, 'setup', p.api.data), []);
});

test('a setup\'s arpeggiator, edited here, plays at the unit\'s MIDI output', { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'), g = page(b, 'master'), put = (q, k, v) => q.set(q.o.params.find((x) => x.key === k), v);
  g.to(g.o.sendAll.build(g.api.data, g.ctx)); put(g, 'localkbd', 1); put(g, 'dest', 7); press(b, SETUP); b.run(1500);
  put(p, 'z1.dest', 7); p.to(p.o.slots.store(0, 70, p.ctx, p.api.data)); p.to([[0xc0, 70]]); b.run(2500); p.to(p.o.sendAll.build(p.api.data, p.ctx));
  const notes = () => { b.mout.length = 0; b.scif[2].rx.push(0x90, 60, 100, 64, 100); b.run(1500); const x = [...b.mout]; b.scif[2].rx.push(0x80, 60, 0, 64, 0); b.run(400); const on = []; for (let i = 0, s = 0; i < x.length;) { if (x[i] >= 0x80) s = x[i++]; if (s >> 4 === 9 && x[i + 1]) on.push(x[i]); i += 2; } return on; };
  assert.deepEqual(notes(), [60, 64]);
  for (const [k, v] of [['z1.arpeg', 1], ['arp.beats', 16], ['arp.dur', 50], ['arp.on', 1]]) put(p, k, v);
  const run = notes(); assert.ok(run.length > 8 && run.every((n) => n === 60 || n === 64), run.join());
  put(p, 'arp.shift', 12); assert.ok(notes().some((n) => n >= 72)); put(p, 'arp.on', 0); assert.deepEqual(notes(), [60, 64]); assert.deepEqual(p.refused, []);
});

test('a riff of a setup\'s zone plays its song in the unit\'s sound engine', { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'), put = (k, v) => p.set(p.o.params.find((x) => x.key === k), v), NOTE = 0x0c1c3800; // where the OS takes an event for its own sounds: port and status, key, velocity
  const g = page(b, 'master'); g.to(g.o.sendAll.build(g.api.data, g.ctx)); g.set(g.o.params.find((x) => x.key === 'localkbd'), 1); // what comes in plays the setup
  press(b, SETUP); p.to(p.o.slots.store(0, 70, p.ctx, p.api.data)); p.to([[0xc0, 70]]); b.run(2500); p.to(p.o.sendAll.build(p.api.data, p.ctx));
  const heard = (ms = 1000) => { const on = []; b.hooks.set(NOTE, (_, c) => { const e = c.r[4] >>> 0; if ((e >>> 20 & 15) === 9 && e & 0x7f) on.push(e >>> 8 & 127); return false; }); b.scif[2].rx.push(0x90, 60, 100); b.run(ms); b.hooks.delete(NOTE); b.scif[2].rx.push(0x80, 60, 0, 0x90, 59, 100, 0x80, 59, 0); b.run(600); return on; };
  assert.deepEqual(heard(), [60]);
  for (const [k, v] of [['riff.on', 1], ['riff.song', 100], ['riff.lo', 60], ['riff.hi', 60], ['riff.rlo', 59], ['riff.rhi', 59], ['riff.loop', 1], ['riff.rechannel', 1], ['riff.bpm', 30000]]) put(k, v);
  const song = heard(7000); assert.ok(song.length > 8 && new Set(song).size > 2, song.join()); put('riff.on', 0); assert.deepEqual(heard(), [60]); assert.deepEqual(p.refused, []);
});

test('the global settings are live; a channel\'s volume and pan reach it as controllers, locked or not', { skip: long }, async () => {
  const b = boot(), p = page(b, 'master'), read = await p.o.fetch(p.api), at = (c, o) => channelAt(c) + o; p.api.setData(read);
  const param = (key) => p.o.params.find((q) => q.key === key), agrees = (why) => assert.deepEqual(differences(b, 'master', p.api.data).map((i) => i.toString(16)), [], why);
  for (const [key, v] of [['c2.vol', 50], ['c2.pan', 20], ['c2.lockpan', 2], ['c2.pan', 90], ['c2.lockv', 1], ['c2.vol', 34], ['c3.program', 30], ['tune', -5], ['velmap', 3], ['xtrans', 2], ['bank', 2], ['keyaction', 1]]) { p.set(param(key), v); agrees(key); }
  const all = Uint8Array.from(read);
  for (let c = 0; c < 16; c++) { all[at(c, 3)] = c * 7; all[at(c, 4)] = 127 - c * 5; all[at(c, 6)] = c % 3 ? 0 : 2; all[at(c, 7)] = c % 4 ? 0 : 1; }
  p.api.setData(all); p.to(p.o.sendAll.build(all, p.ctx)); agrees('sent whole');
  p.api.setData(read); for (const m of p.o.toSyx(read, p.ctx)) p.to(def.rewriteOnSend(m, p.ctx) ?? [m]); agrees('sent from the library');
  assert.deepEqual(p.refused, []);
});

test('the complete dump finds and reads the unit\'s own objects', { skip: long }, async () => {
  const b = boot(), p = page(b, 'program'), one = p.o.setName(p.o.init(), 'Mine'), got = [];
  p.to(p.o.slots.store(1, 60, p.ctx, one));
  for (const s of def.fullDump.filter((x) => /^Programs 128/.test(x.entry))) {
    const mine = []; let over = false;
    for (const m of flat(s.bytes(p.ctx))) b.scif[2].rx.push(...m);
    ask(b, [], { quiet: 3000, limit: 60000, done: (r) => { if (s.accept(r)) { mine.push(r); got.push(r); } over ||= typeof s.end === 'function' ? !!s.end(r) : false; return over || (typeof s.expect === 'function' && !!s.expect(mine)); } });
    assert.ok(over || (typeof s.expect === 'function' && s.expect(mine)), s.label);
  }
  const items = def.libraryItems(got); assert.deepEqual(items.map((x) => x.name), ['Mine']); assert.deepEqual(items[0].data.subarray(HEAD), one.subarray(HEAD));
});
