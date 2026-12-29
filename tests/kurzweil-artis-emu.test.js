// Kurzweil Artis and Artis SE: the editors' messages in the units' own operating systems (OS 1.31 and 1.11; tools/kurzweil/artis_unit.mjs).
// Skipped where re/kurzweil/artis or artisse is not there. ARTIS_FULL=1 runs everything; without it identity, reads, a store and wrong headers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import artis, { unit as A } from '../js/devices/defs/kurzweil-artis.js';
import se, { unit as B } from '../js/devices/defs/kurzweil-artis-se.js';
import { ARTIS, ARTIS_SE } from '../js/devices/defs/kurzweil-sp4-model.js';
import { UNITS, ask, press } from '../tools/kurzweil/artis_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

// MULTI: the panel's way into Multi mode; NOTE: where the OS takes an event for its own sounds (port and status, key, velocity)
for (const { def, unit, M, at, product, MULTI, NOTE, name } of [
  { def: artis, unit: A, M: ARTIS, at: UNITS.artis, product: 0x13, MULTI: [0x31, 0x0b], NOTE: 0x0c1c55a0, name: 'Artis' },
  { def: se, unit: B, M: ARTIS_SE, at: UNITS.artisse, product: 0x17, MULTI: [0x33], NOTE: 0x0c1c50c0, name: 'Artis SE' },
]) {
const boot = at.boot, multiMode = (b) => MULTI.forEach((k) => press(b, k));
const { T, P, S, G, HEAD } = M, { newKb3 } = unit, { view, channelAt } = unit.X, skip = at.present() ? false : 'the images in re/kurzweil are not here', long = skip || (process.env.ARTIS_FULL ? false : 'the long part: ARTIS_FULL=1');
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const SLOW = { quiet: 10000, limit: 60000 };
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

test(`${name}: identity, a factory program, and messages of other units, makers and device IDs, and damaged ones, change nothing`, { skip }, async () => {
  const b = boot(), [id] = ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), p = page(b, 'program'), say = (m) => ask(b, m, { quiet: m[1] === 7 && m[2] === product && m[3] === 127 ? 30000 : 150, limit: 60000, done: (x) => x[1] === 7 });
  assert.deepEqual([...id], [0xf0, 0x7e, 0x7f, 6, 2, 7, 0, 0x40, 0, product, 0x32, 0x2e, 0x35, 0x30, 0xf7]); assert.equal(def.describeIdentity(id), `${name} (OS 2.50)`);
  const first = await p.o.slots.fetch(p.api, 0, 0); assert.equal(M.nameOf(first).trim(), 'Concert Piano'); assert.ok(M.vpsOf(first).length);
  await checkVastHeaders(def, M, { ways: wrongWays({ device: 3, model: 2, models: [0x40, 0x0b, product ^ 4, 0x46] }), writeWays: process.env.ARTIS_FULL ? undefined : wrongWays({ device: 3, model: 2, models: [0x40] }).slice(3, 5), ask: say, fetch: (bank, i) => p.o.slots.fetch(p.api, bank, i), slot: [2, 50], own: M.build, each: !!process.env.ARTIS_FULL });
});

test(`${name}: every type of object is stored, read back equal and replaced`, { skip: long }, async () => {
  const b = boot();
  for (const o of def.objects.filter((x) => x.slots)) {
    const p = page(b, o.key), d = o.setName(o.init(), 'Test One');
    for (const [bank, i] of ['program', 'setup'].includes(o.key) ? [[2, 0], [3, 127], [8, 3]] : [[8, 100]]) {
      p.to(o.slots.store(bank, i, p.ctx, d));
      const back = await o.slots.fetch(p.api, bank, i);
      assert.equal(o.slots.name(back).trim(), 'Test One', `${o.key} ${bank}:${i}`);
      assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD), `${o.key} ${bank}:${i}`);
    }
    assert.deepEqual(p.refused, [], o.key);
  }
  const p = page(b, 'program'); p.to(p.o.slots.store(2, 3, p.ctx, newKb3()));
  assert.deepEqual((await p.o.slots.fetch(p.api, 2, 3)).subarray(HEAD), newKb3().subarray(HEAD)); assert.deepEqual(p.refused, []);
});

test(`${name}: programs and KB3 organs take every kind of edit live, and come back as they play`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'program');
  const own = (i) => (i - M.layerAt(0) >= 0x122 && i < M.layerAt(M.layersOf(p.api.data)) && (i - M.layerAt(0)) % P.LAYER >= 0x122 && (i - M.layerAt(0)) % P.LAYER <= 0x135); // the keymap's name, put there by the unit
  p.api.setData(await p.o.slots.fetch(p.api, 0, 5)); assert.equal(p.badge(), 'Live: 6');
  assert.ok(sweep(b, p, 'program', 7, own) > 20);
  const act = (label) => p.o.actions.find((a) => a.label === label).run(p.api);
  await act('Add layer'); await act('Delete layer'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  // one more control: the unit makes its table from the program's list of controls and the effects chains
  p.api.form = async () => ({ to: '31', name: 'Mine', start: '77', by: '20' }); await act('Add entry value'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  const edited = Uint8Array.from(p.api.data), entries = [...M.vpsOf(edited)].join(); assert.match(entries, /1,31,77,20/); await act('Read what plays'); assert.equal([...M.vpsOf(p.api.data)].join(), entries); assert.equal(p.badge(), 'Live: 6');
  p.to(p.o.slots.store(2, 4, p.ctx, edited)); await act('Read what plays'); assert.equal([...M.vpsOf(p.api.data)].join(), entries); assert.deepEqual(M.infoOf(p.api.data), M.infoOf(edited));
  p.api.form = async () => ({ to: '31' }); await act('Delete entry value'); assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)), []);
  // a program without a table, as the PC3's: the unit makes one from the program's list of controls, the same as this editor
  const bare = M.setInfo(p.o.setName(p.o.init(), 'Bare'), [{ cc: 6, start: 33, text: 'One' }, { cc: 1, start: null, text: 'Two' }, { cc: 31, start: 34, text: 'Three' }, { cc: 93, start: null, text: 'Four' }]);
  p.api.setData(bare); p.to(p.o.slots.store(2, 5, p.ctx, bare));
  const made = segment(b, 2, 5); assert.deepEqual([...made.slice(8)], [1, 6, 33, 12, 1, 1, 255, 1, 1, 31, 34, 31, 1, 93, 255, 83]); p.to(p.o.sendAll.build(bare, p.ctx)); assert.deepEqual(segment(b, 2, 5), made); assert.deepEqual(p.refused, []);
});

test(`${name}: an organ from the editor plays over a plain program and over another organ`, { skip }, async () => { // (without a factory organ first, the OS stops: kurzweil-pc3-def.js, organ)
  const b = boot(), p = page(b, 'program'), own = (i) => i - M.layerAt(0) >= 0x122 && i - M.layerAt(0) <= 0x135; // the keymap's name, put there by the unit
  for (const over of ['a plain program', 'another organ']) {
    p.api.setData(p.o.setName(newKb3(), 'Organ')); p.to(p.o.sendAll.build(p.api.data, p.ctx)); assert.deepEqual(p.refused, [], over);
    assert.deepEqual(differences(b, 'program', p.api.data).filter((i) => !own(i)).map((i) => i.toString(16)), [], over);
  }
});

test(`${name}: multis take edits live`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'); multiMode(b); p.api.setData(await p.o.slots.fetch(p.api, 0, 6));
  // the unit's own: the Aux FX channel (only a zone's), which channels have insert effects, and one byte of each foot switch
  // what a control last sent, inside its record: 8 bytes of a wheel, slider or pedal, twice 8 of a switch
  const running = new Set([...unit.X.tools.CONTROLLERS.map(([, o]) => o), ...[0x285, 0x2a0, 0x2bb, 0x2d6, 0x2f1, 0x378, 0x393, 0x3ae, 0x3c9, 0x3e4].flatMap((o) => [o, o + 10])].flatMap((o) => Array.from({ length: 8 }, (_, k) => o + 2 + k)));
  // (programmable switches 1-4 are the panel's zone buttons: the unit gives each zone its own, whatever is sent)
  const own = (i) => { const z = i < M.zoneAt(0) ? -1 : (i - M.zoneAt(0)) % S.ZONE; return i === HEAD + 0x1a || (i >= HEAD + 0x20 && i < HEAD + 0x40) || running.has(z) || (z >= 0x30c && z < 0x378); };
  for (const label of ['Delete zone', 'Add zone']) { await p.o.actions.find((a) => a.label === label).run(p.api); assert.deepEqual(differences(b, 'setup', p.api.data).filter((i) => !own(i)), [], label); }
  const put = (k, v) => p.set(p.o.params.find((x) => x.key === k), v); // volume and pan are one value with the controls assigned to them, both ways
  put('zone@sliders', 0); for (const [k, v] of [['Slider A.to', 7], ['Slider B.to', 10], ['Slider C.to', 7], ['z1.vol', 50], ['z1.pan', 52], ['Slider C.entry', 60], ['Slider B.entry', 61], ['Slider A.entry', -1], ['z1.vol', -1], ['z1.vol', 90]]) { put(k, v); assert.deepEqual(differences(b, 'setup', p.api.data).filter((i) => !own(i)).map((i) => i.toString(16)), [], `${k} ${v}`); }
  assert.ok(sweep(b, p, 'setup', 5, own) > 20);
  await p.o.actions.find((a) => a.label === 'Read what plays').run(p.api); assert.deepEqual(differences(b, 'setup', p.api.data), []);
});

test(`${name}: a multi's arpeggiator, edited here, plays at the unit's MIDI output`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'), g = page(b, 'master'), put = (q, k, v) => q.set(q.o.params.find((x) => x.key === k), v);
  g.to(g.o.sendAll.build(g.api.data, g.ctx)); put(g, 'localkbd', 1); put(g, 'dest', 7); multiMode(b); b.run(1500);
  put(p, 'z1.dest', 7); p.to(p.o.slots.store(2, 70, p.ctx, p.api.data)); p.to([[0xb0, 0, 0], [0xb0, 32, 2], [0xc0, 71]]); b.run(2500); p.to(p.o.sendAll.build(p.api.data, p.ctx));
  const notes = () => { b.mout.length = 0; b.scif[2].rx.push(0x90, 60, 100, 64, 100); b.run(1500); const x = [...b.mout]; b.scif[2].rx.push(0x80, 60, 0, 64, 0); b.run(400); const on = []; for (let i = 0, s = 0; i < x.length;) { if (x[i] >= 0x80) s = x[i++]; if (s >> 4 === 9 && x[i + 1]) on.push(x[i]); i += 2; } return on; };
  assert.deepEqual(notes(), [60, 64]);
  for (const [k, v] of [['z1.arpeg', 1], ['arp.beats', 16], ['arp.dur', 50], ['arp.on', 1]]) put(p, k, v);
  const run = notes(); assert.ok(run.length > 8 && run.every((n) => n === 60 || n === 64), run.join());
  put(p, 'arp.shift', 12); assert.ok(notes().some((n) => n >= 72)); put(p, 'arp.on', 0); assert.deepEqual(notes(), [60, 64]); assert.deepEqual(p.refused, []);
});

test(`${name}: a riff of a multi's zone plays its song in the unit's sound engine`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'setup'), put = (k, v) => p.set(p.o.params.find((x) => x.key === k), v);
  const g = page(b, 'master'); g.to(g.o.sendAll.build(g.api.data, g.ctx)); g.set(g.o.params.find((x) => x.key === 'localkbd'), 1); // what comes in plays the setup
  multiMode(b); p.to(p.o.slots.store(2, 70, p.ctx, p.api.data)); p.to([[0xb0, 0, 0], [0xb0, 32, 2], [0xc0, 71]]); b.run(2500); p.to(p.o.sendAll.build(p.api.data, p.ctx));
  const heard = (ms = 1000) => { const on = []; b.hooks.set(NOTE, (_, c) => { const e = c.r[4] >>> 0; if ((e >>> 20 & 15) === 9 && e & 0x7f) on.push(e >>> 8 & 127); return false; }); b.scif[2].rx.push(0x90, 60, 100); b.run(ms); b.hooks.delete(NOTE); b.scif[2].rx.push(0x80, 60, 0, 0x90, 59, 100, 0x80, 59, 0); b.run(600); return on; };
  assert.deepEqual(heard(), [60]);
  for (const [k, v] of [['riff.on', 1], ['riff.song', 100], ['riff.lo', 60], ['riff.hi', 60], ['riff.rlo', 59], ['riff.rhi', 59], ['riff.loop', 1], ['riff.rechannel', 1], ['riff.bpm', 30000]]) put(k, v);
  const song = heard(7000); assert.ok(song.length > 8 && new Set(song).size > 2, song.join()); put('riff.on', 0); assert.deepEqual(heard(), [60]); assert.deepEqual(p.refused, []);
});

test(`${name}: the global settings are live; a channel's volume and pan reach it as controllers, locked or not`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'master'), read = await p.o.fetch(p.api), at = (c, o) => channelAt(c) + o; p.api.setData(read);
  const param = (key) => p.o.params.find((q) => q.key === key), own = (i) => i >= HEAD + G.AT[1] + 2 && i < HEAD + G.AT[1] + 0x22, // which channels have their insert effects: the unit's own
    agrees = (why) => assert.deepEqual(differences(b, 'master', p.api.data).filter((i) => !own(i)).map((i) => i.toString(16)), [], why);
  for (const [key, v] of [['c2.vol', 50], ['c2.pan', 20], ['c2.lockpan', 1], ['c2.pan', 90], ['c2.lockv', 1], ['c2.vol', 34], ['c3.program', 30], ['tune', -5], ['velmap', 3], ['xtrans', 2], ['bank', 2], ['keyaction', 1], ['kb3trig', 1], ['fxmode', 1]]) { p.set(param(key), v); agrees(key); }
  const all = Uint8Array.from(read);
  for (let c = 0; c < 16; c++) { all[at(c, 3)] = c * 7; all[at(c, 4)] = 127 - c * 5; all[at(c, 6)] = c % 3 ? 0 : 1; all[at(c, 7)] = c % 4 ? 0 : 1; }
  p.api.setData(all); p.to(p.o.sendAll.build(all, p.ctx)); agrees('sent whole');
  p.api.setData(read); for (const m of p.o.toSyx(read, p.ctx)) p.to(def.rewriteOnSend(m, p.ctx) ?? [m]); agrees('sent from the library');
  assert.deepEqual(p.refused, []);
});

test(`${name}: the complete dump finds and reads the unit's own objects`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'program'), one = p.o.setName(p.o.init(), 'Mine'), got = [];
  p.to(p.o.slots.store(2, 60, p.ctx, one));
  for (const s of def.fullDump.filter((x) => /^Programs 257/.test(x.entry))) {
    const mine = []; let over = false;
    for (const m of flat(s.bytes(p.ctx))) b.scif[2].rx.push(...m);
    ask(b, [], { quiet: 3000, limit: 60000, done: (r) => { if (s.accept(r)) { mine.push(r); got.push(r); } over ||= typeof s.end === 'function' ? !!s.end(r) : false; return over || (typeof s.expect === 'function' && !!s.expect(mine)); } });
    assert.ok(over || (typeof s.expect === 'function' && s.expect(mine)), s.label);
  }
  const items = def.libraryItems(got); assert.deepEqual(items.map((x) => x.name), ['Mine']); assert.deepEqual(items[0].data.subarray(HEAD), one.subarray(HEAD));
});
}
