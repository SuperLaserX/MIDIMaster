// Kurzweil Forte SE, Forte and SP6: the editor's messages in each unit's own operating system (OS 2.20, 4.12, 1.52; tools/kurzweil/forte_unit.mjs).
// Skipped where the unit's folder in re/kurzweil is not there. FORTE_FULL=1 runs everything; without it identity, reads, a store and wrong headers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../js/devices/defs/kurzweil-pc4-model.js';
import { unit as SE } from '../js/devices/defs/kurzweil-forte-se.js';
import { unit as FORTE } from '../js/devices/defs/kurzweil-forte.js';
import { unit as SP6 } from '../js/devices/defs/kurzweil-sp6.js';
import { UNITS, ask, press } from '../tools/kurzweil/forte_unit.mjs';
import { wrongWays, checkVastHeaders } from './helpers/kurzweil-header.js';

const { PROGRAM_PARTS, SETUP_PARTS, TYPE, Z } = K;
for (const { unit, at, name, version, model, gone, first, multi, sound, organ } of [
  { unit: SE, at: UNITS.fortese, name: 'Forte SE', version: '4.37', model: [0x42, 1], gone: ['notes', 'more', 'name', 'gen', 'ctl', 'sw'], first: 'RecitalGrand 9ft', multi: 0x0b, sound: 5, organ: 49 },
  { unit: FORTE, at: UNITS.forte, name: 'Forte', version: '4.42', model: [0x41, 1], gone: ['name'], first: 'Rich 9ft Grand', multi: 38, sound: 58, organ: 89 },
  { unit: SP6, at: UNITS.sp6, name: 'SP6', version: '4.36', model: [0x44, 3], gone: ['notes', 'more', 'name', 'gen', 'ctl', 'sw'], first: 'Dyn 9ft Grand', multi: 35, sound: 169, organ: 49 },
]) {
const { def, M, X } = unit, { T, S, P, G, HEAD, LIVE } = M, skip = at.present() ? false : 'the images in re/kurzweil are not here', long = skip || (process.env.FORTE_FULL ? false : 'the long part: FORTE_FULL=1');
const boot = at.boot, multiMode = (b) => { press(b, multi); b.run(1500); };
const flat = (x) => (Array.isArray(x) && Array.isArray(x[0]) || ArrayBuffer.isView(x?.[0]) ? x : x?.length ? [x] : []);
const SLOW = { quiet: 10000, limit: 60000 };
/** An editor page connected to the emulated unit. */
function page(b, key) {
  const o = def.objects.find((x) => x.key === key), ctx = { deviceId: 127, channel: 0, names: {} }, refused = [];
  const to = (msgs) => flat(msgs).flatMap((m) => {
    if (m[0] !== 0xf0) { b.scif[2].rx.push(...m); b.run(m[0] >= 0xc0 ? 1500 : 5); return []; }
    const cmd = M.commandOf(Uint8Array.from(m)), r = ask(b, m, { done: (x) => x[1] === 7 && (cmd === null || cmd === undefined || M.commandOf(x) === cmd), ...SLOW });
    if (!r.length) refused.push(`no answer: ${def.describe(Uint8Array.from(m))}`);
    for (const x of r) if (M.ioOf(x) === M.IO.NACK) refused.push(`${def.describe(Uint8Array.from(m))}: ${def.describe(x)}`);
    return r;
  });
  const client = { request: async (m, opt) => { let hit = null; ask(b, m, { ...SLOW, done: (r) => { if (opt.match(null, r)) hit = r; return !!hit; } }); if (!hit) throw new Error(`no answer to ${def.describe(m)}`); return { raw: hit }; } };
  const api = { ctx, data: o.init(), g: { client, objectData: {}, emit() {} }, send: to, setData(d) { this.data = d; this.g.objectData[key] = d; }, confirm: async () => true };
  Object.assign(X.view, { layer: 0, zone: 0, box: 0 });
  const set = (k, v) => { const p = typeof k === 'string' ? o.params.find((x) => x.key === k) : k; assert.ok(p, k); p.set(api.data, v); return to(o.sendParam(p, v, api.data, ctx)); };
  return { o, ctx, api, to, refused, set, act: (label) => o.actions.find((a) => a.label === label).run(api), badge: () => o.badge?.(api.g)?.text };
}
const segment = (b, cmd, seg, inst = 0) => { let hit = null; ask(b, M.build.segment(127, cmd, 0, seg, inst, 0), { ...SLOW, done: (r) => { const m = M.commandOf(r) === cmd ? M.parseSegment(r) : null; if (m?.op === 1 && m.seg === seg && m.inst === inst) hit = m.data; return !!hit; } }); assert.ok(hit, `part ${cmd}/${seg}/${inst}`); return hit; };
/** Bytes of a zone's controllers and switches that the unit works out: which of the program's own parameters a destination is. */
const theirs = (i) => { const [at, size] = i < Z.SW ? [Z.CTL, K.CTL] : [Z.SW, K.SW], k = (i - at - 8) % size; return i >= at + 8 && (i < Z.SW ? k > 4 && k < 13 : k > 5 && k < 24 && k !== 14 && k !== 15); };
/** A program's entry values without the pan (10Ah) that the SP6 adds to what it plays, where the editor has none. */
const entries = (x) => Array.from({ length: x[6] << 8 | x[7] }, (_, i) => [...x.subarray(8 + 4 * i, 12 + 4 * i)]), isPan = (e) => e[0] === 1 && e[1] === 10;
const noPan = (got, shown) => { const l = entries(got); if (!l.some(isPan) || entries(shown).some(isPan)) return got; const x = Uint8Array.from([...got.subarray(0, 8), ...l.filter((e) => !isPan(e)).flat(), ...got.subarray(8 + 4 * l.length)]); x[3] -= 4; x[7] -= 1; return x; };
/** Where what plays differs from what the editor shows, by part. */
function differences(b, key, d) {
  const out = [], cmp = (what, want, got) => { for (let i = 0; i < want.length; i++) if (want[i] !== got[i]) out.push(`${what} +${i.toString(16)}: ${want[i]} is ${got[i]}`); };
  if (key === 'master') { for (let s = 0; s < G.SIZES.length; s++) cmp(`global ${s}`, d.subarray(HEAD + G.AT[s], HEAD + G.AT[s] + G.SIZES[s]), segment(b, LIVE.MASTER, s)); return out; }
  const setup = key === 'setup';
  for (const [part, [seg, takes, f]] of Object.entries(setup ? SETUP_PARTS : PROGRAM_PARTS)) {
    if (!takes || gone.includes(part) || (part === 'kb3' && !M.isKb3(d))) continue;
    const many = setup ? (['setup', 'fx'].includes(part) ? 1 : M.zonesOf(d)) : part === 'layer' ? M.layersOf(d) : 1;
    for (let n = 0; n < many; n++) {
      let got = segment(b, setup ? LIVE.SETUP : LIVE.PROGRAM, seg, n); if (part === 'vps') got = noPan(got, f.get(d, n));
      if (['zone', 'ctl', 'sw'].includes(part)) { const x = Uint8Array.from(d), at = M.zoneAt(n), known = Uint8Array.from(d.subarray(at, at + Z.CC)); assert.ok(f.set(x, n, got), 'a zone is laid out as known'); for (let i = Z.CTL; i < Z.PADS; i++) if (theirs(i)) known[i] = x[at + i]; cmp(`${part} ${n}`, known, x.subarray(at, at + Z.CC)); } else cmp(`${part} ${n}`, f.get(d, n), got);
    }
  }
  return out;
}
/** Moves every n-th parameter to its last value, live, and compares after each few. own: what the unit settles itself. */
function sweep(b, p, key, n, own, skipKeys = /^$/) {
  const settled = new Set(differences(b, key, p.api.data)); let moved = 0, names = [];
  const check = () => { const d = differences(b, key, p.api.data).filter((x) => !settled.has(x) && !own.test(x)); assert.deepEqual(d, [], `after ${names.join(', ')}`); names = []; };
  for (const q of p.o.params.filter((x, k) => k % n === 0 && !skipKeys.test(x.key))) {
    const now = q.dynamic?.(p.api.data, p.ctx) ?? {}, list = 'options' in now ? now.options : q.options;
    if (q.view || q.readOnly || now.hidden) continue;
    p.set(q, list ? list.at(-1)[0] : now.max ?? q.max); names.push(q.key);
    if (++moved % 15 === 0) check();
  }
  check(); assert.deepEqual(p.refused, []); assert.match(p.badge(), /^Live/);
  return moved;
}

test(`${name}: identity, a factory program, and messages of other units, makers and device IDs, and damaged ones, change nothing`, { skip }, async () => {
  const b = boot(), [id] = ask(b, [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { quiet: 500 }), p = page(b, 'program'), mine = (m) => m[1] === 7 && m[2] === model[0] && m[3] === model[1] && m[4] === 127;
  assert.deepEqual([...id], [0xf0, 0x7e, 0x7f, 6, 2, 7, model[0], 0, model[1], 0, ...[...version].map((c) => c.charCodeAt(0)), 0xf7]); assert.equal(def.describeIdentity(id), `${name} (OS ${version})`);
  assert.equal(M.nameOf(await p.o.slots.fetch(p.api, 0, 1)).trim(), first);
  const say = (m) => ask(b, m, { quiet: mine(m) ? 30000 : 400, limit: 60000, done: (x) => x[1] === 7 });
  await checkVastHeaders(def, M, { ways: wrongWays({ device: 4, model: 3, models: [2, 0x7f] }).concat([['the PC4\'s number', (m) => Uint8Array.from(m).fill(0x46, 2, 3)], ['the PC3\'s number', (m) => Uint8Array.from(m).fill(0x40, 2, 3)]]), ask: say, fetch: (bank, i) => p.o.slots.fetch(p.api, bank, i), slot: [8, 50], own: M.build, each: !!process.env.FORTE_FULL });
});

test(`${name}: every type of object is stored, read back equal and replaced`, { skip: long }, async () => {
  const b = boot();
  for (const o of def.objects.filter((x) => x.slots)) {
    const p = page(b, o.key), d = o.setName(o.init(), 'Test One');
    for (const [bank, i] of o.key === 'program' || o.key === 'setup' ? [[8, 1], [15, 127]] : [[8, 100]]) {
      p.to(o.slots.store(bank, i, p.ctx, d));
      const back = await o.slots.fetch(p.api, bank, i);
      assert.equal(o.slots.name(back).trim(), 'Test One', `${o.key} ${bank}:${i}`); assert.deepEqual(back.subarray(HEAD), d.subarray(HEAD), `${o.key} ${bank}:${i}`);
    }
    assert.deepEqual(p.refused, [], o.key);
  }
  const p = page(b, 'program'); for (const make of [unit.newKb3, unit.newFmProgram]) { const d = make(); p.to(p.o.slots.store(8, 3, p.ctx, d)); assert.deepEqual((await p.o.slots.fetch(p.api, 8, 3)).subarray(HEAD), d.subarray(HEAD)); } assert.deepEqual(p.refused, []);
});

test(`${name}: programs and KB3 organs take every kind of edit live, and come back as they play`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'program'), skip = /^(arp\.on|entryctl)/, own = /^layer \d+ \+1(2[2-9a-f]|3[0-5]):/; // two entry values for one controller: the unit keeps one
  // the keymap's name, put there by the unit
  p.api.setData(await p.o.slots.fetch(p.api, 0, sound)); assert.equal(p.badge(), `Live: ${sound}`);
  assert.ok(sweep(b, p, 'program', 7, own, skip) > 20);
  await p.act('Add layer'); await p.act('Delete layer'); assert.deepEqual(differences(b, 'program', p.api.data).filter((x) => !own.test(x)), []);
  const layers = M.layersOf(p.api.data); await p.act('Read what plays'); assert.equal(M.layersOf(p.api.data), layers); assert.equal(p.badge(), `Live: ${sound}`);
  p.api.setData(await p.o.slots.fetch(p.api, 0, organ)); assert.ok(M.isKb3(p.api.data), 'an organ'); assert.ok(sweep(b, p, 'program', 9, own, skip) > 10); assert.deepEqual(p.refused, []);
});

test(`${name}: multis take edits live`, { skip: long }, async () => {
  // the unit's own: the Aux FX channel (only a zone's) and which channels have their insert effects
  const b = boot(), p = page(b, 'setup'), own = /^(setup 0 \+17|fx 0 \+([2-9a-f]|1[0-9a-f]|2[01])):/; multiMode(b); p.api.setData(await p.o.slots.fetch(p.api, 0, 5));
  for (const label of ['Delete zone', 'Add zone']) { await p.act(label); assert.deepEqual(differences(b, 'setup', p.api.data).filter((x) => !own.test(x)), [], label); }
  assert.ok(sweep(b, p, 'setup', 5, own) > 20);
  await p.act('Read what plays'); assert.deepEqual(differences(b, 'setup', p.api.data).filter((x) => !own.test(x)), []);
});

test(`${name}: the global settings are live; a channel's volume and pan reach it as controllers`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'master'), read = await p.o.fetch(p.api); p.api.setData(read);
  // the unit's own: as in a multi, which channels have their insert effects now; and two bytes that it makes 5 and 10 whenever part 5 is written
  const own = /^global (1 \+([2-9a-f]|1[0-9a-f]|2[01])|5 \+4[89]):/, agrees = (why) => assert.deepEqual(differences(b, 'master', p.api.data).filter((x) => !own.test(x)), [], why);
  agrees('read'); for (const [key, v] of [['c2.vol', 50], ['c2.pan', 20], ['c2.lockv', 1], ['c2.vol', 34], ['c3.program', 30], ['tune', -5], ['velmap', 3], ['xtrans', 2], ['bank', 2], ['kb3trig', 1], ['fxmode', 1], ['usertype', 1], ['ingate', 0], ['keyvelmap', 1], ['stereo', 2], ['aux3over', 1]].filter(([k]) => p.o.params.some((x) => x.key === k))) { p.set(key, v); agrees(`${key} ${v}`); }
  p.to(p.o.sendAll.build(p.api.data, p.ctx)); agrees('sent whole'); assert.deepEqual(p.refused, []);
});

test(`${name}: the complete dump finds and reads the unit's own objects`, { skip: long }, async () => {
  const b = boot(), p = page(b, 'program'), one = p.o.setName(p.o.init(), 'Mine'), got = [];
  p.to(p.o.slots.store(8, 60, p.ctx, one));
  for (const s of def.fullDump.filter((x) => /^Programs 1024/.test(x.entry))) {
    let over = false; for (const m of flat(s.bytes(p.ctx))) b.scif[2].rx.push(...m);
    ask(b, [], { quiet: 6000, limit: 120000, done: (r) => { if (s.accept(r)) got.push(r); over ||= !!s.end(r); return over; } }); assert.ok(over, s.label);
  }
  const items = def.libraryItems(got); assert.deepEqual(items.map((x) => x.name), ['Mine']); assert.deepEqual(items[0].data.subarray(HEAD), one.subarray(HEAD));
});
}
