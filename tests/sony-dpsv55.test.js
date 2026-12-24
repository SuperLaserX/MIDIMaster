// Sony DPS-V55: messages, every parameter of every type, a change of the type, live messages, reading what plays, memories, system
// settings, translator, demo mode, files. The OS in an emulator: tests/sony-dpsv55-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import v55, * as D from '../js/devices/defs/sony-dpsv55.js';

const { _test: T } = D, { unit, program, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const range = (n) => Array.from({ length: n }, (_, i) => i), reset = () => Object.assign(unit, T.fresh()), said = (out) => out.map((x) => D.parse(U8(x)));
const ctx = (names = new Map()) => ({ channel: 0, data: { system: system.init() }, names: { program: names } });
const view = (p, d, c = ctx()) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p), P = (key) => program.params.find((p) => p.key === key), Q = (key) => system.params.find((p) => p.key === key);
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; }, show = (d, key) => { const v = view(P(key), d); return formatParam(v, readParam(d, v)); };
const rig = (c = ctx()) => {
  const sim = v55.simulate(), asked = [];
  const api = { ctx: c, toast() {}, send: (o) => { for (const x of o) { asked.push(D.parse(U8(x))); sim.handle(U8(x)); } }, g: { objectData: {}, client: { request: async (msg, { match }) => { asked.push(D.parse(U8(msg))); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('timeout'); } } } };
  return { sim, asked, api };
};

// D.preset: the demo unit's presets, made up; the unit's own are compared in the emulator
test('DPS-V55: every program comes back from its message; a value outside its page is kept, and shown inside', () => {
  assert.deepEqual([D.ROM, D.USERS, D.TYPES.size, Object.keys(D.PARAMS).length, D.SIZE, D.SYSTEM], [200, 200, 45, 169, 48, 258]);
  for (const i of range(D.ROM)) {
    const d = D.preset(i), x = D.parse(U8(D.programDump(3, 207, d))); assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 207, 3, hex(d)]); assert.ok(T.genuine(d));
    assert.equal(hex(D.fit(d)), hex(d)); assert.equal(hex(program.fromSyx([U8(program.toSyx(d, ctx()))])), hex(d)); assert.ok(D.nameText(d));
  }
  assert.equal(D.nameText(D.preset(0)), 'Power Plate');
  const odd = T.blank(); D.setType(odd, 1, 29); const k = T.placesOf(odd, 1).find(([, id]) => /^Exciter/.test(D.PARAMS[id][0]))?.[0] ?? 0; odd[32 + 2 * k] = 0; odd[33 + 2 * k] = 32; // 8192
  assert.equal(hex(D.parse(U8(D.programDump(0, 207, odd))).data), hex(odd)); assert.notEqual(hex(D.fit(odd)), hex(odd)); assert.equal(hex(D.fit(D.fit(odd))), hex(D.fit(odd))); assert.doesNotMatch(show(odd, D.keyOf(1, 29, k)), /undefined|NaN/);
  const whole = D.programDump(0, 207, D.preset(3)); assert.equal(D.parse(U8([...whole.slice(0, 60), 0xf7])), null, 'cut short'); assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x15, 1, 0, 0, 0, 0xf7])), null, 'another Sony unit');
  for (const v of [-32768, -1500, -1, 0, 1, 300, 32767]) assert.equal(D.parse(U8(D.valueMessage(0, 1, 7, v))).value, v);
});

test('DPS-V55: every parameter of every type reads, shows, writes and takes its text; only those of the type show', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set();
  for (const type of D.TYPES.keys()) for (const b of [0, 1]) {
    if (b && type < 10) continue; const d = T.blank(); D.setType(d, b, type); const cards = new Set(), hold = D.TYPES.get(type).ids.filter(Boolean).length;
    assert.equal(program.params.filter((p) => p.block === b && !view(p, d).hidden).length, hold, `type ${type}`);
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key); assert.ok(p.group && p.label && p.help && p.help !== p.label, p.key); assert.match(p.label, /^[A-Z0-9]/, p.label);
      const spot = `${p.group} ${p.label}`; assert.ok(!cards.has(spot), `twice: ${spot} (${type})`); cards.add(spot); if (p.relayout) continue;
      for (const x of v.options ? v.options.map(([y]) => y) : (({ min, max }) => [min, max, (min + max) >> 1])(paramRange(v))) {
        const o = U8(d); writeParam(o, v, x); assert.equal(readParam(o, v), x, `${p.key} ${x}`); const t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`);
        if (!v.options && v.parse) assert.equal(v.format(v.parse(t)), t, `${p.key}: ${t} typed`);
      }
    }
  }
  assert.deepEqual(program.params.filter((p) => !seen.has(p.key)).map((p) => p.key), [], 'never shown');
});

test('DPS-V55: another type starts as on the unit; types 1-9 hide effect B and keep it', () => {
  const d = T.blank(), a = hex(d.subarray(16, 32)); set(d, 'type1', 25); assert.equal(hex(d.subarray(16, 32)), a); for (const [k] of T.placesOf(d, 1)) assert.equal(D.valueOf(d, 1, k), D.TYPES.get(25).init[k]); assert.ok(!T.isOn(d, 1), 'on or off stays');
  const was = hex(d); set(d, 'type1', 25); assert.equal(hex(d), was); set(d, D.keyOf(1, 25, 0), 6); assert.match(show(d, D.keyOf(1, 25, 0)), /^\+3\.0 dB$/);
  const b = hex(d.subarray(32)); set(d, 'type0', 5); assert.equal(hex(d.subarray(32)), b); assert.ok(['type1', 'on1', 'serial', D.keyOf(1, 25, 0)].every((k) => view(P(k), d).hidden)); assert.ok(!D.kindText(d).includes('>'));
});

test('DPS-V55: a name takes the 12 characters the unit has', () => {
  const d = D.preset(0), f = program.nameField; f.set(d, 'Mine → ¥é longer'); assert.equal(f.get(d), 'Mine → ¥  lo'); assert.equal(d[1 + 5], 0x7e); assert.deepEqual([f.length, f.send(d, ctx()).length], [12, 12]); assert.ok(f.help); f.set(d, ''); assert.equal(D.nameOf(d), D.kindText(d));
});

test('DPS-V55: live: one message a value; a whole program sends its types first', async () => {
  reset(); const { sim, api } = rig(), d = await program.slots.fetch(api, 0, 5); assert.equal(hex(sim.state.edit), hex(d));
  for (const [k, [b, i]] of Object.entries({ type0: [2, 1], on0: [2, 2], level: [2, 5], serial: [2, 0] })) assert.deepEqual(said(program.sendParam(P(k), 0, d, api.ctx)).map((x) => [x.kind, x.block, x.place]), [['value', b, i]], k);
  const p = program.params.find((x) => x.block === 0 && !view(x, d).hidden); assert.deepEqual(said(program.sendParam(p, 0, d, api.ctx)).map((x) => [x.block, x.place, x.value]), [[0, p.index, D.valueOf(d, 0, p.index)]]);
  const whole = D.playMessages(0, D.preset(77)); api.send(whole); assert.equal(hex(sim.state.edit), hex(D.preset(77))); assert.ok(said(whole)[0].block === 2 && said(whole)[0].place === 1); assert.ok(whole.reduce((n, x) => n + v55.gapAfter(U8(x)), 0) < 2500);
});

test('DPS-V55: what plays is read value by value and nothing is written; a silent unit gets a word of advice', async () => {
  reset(); const { sim, asked, api } = rig(); for (const i of [0, 12, 40, 181]) { sim.state.edit = D.preset(i); assert.equal(hex(await program.fetch(api)), hex(D.preset(i))); } assert.ok(asked.every((x) => x.kind === 'request' && x.what === 'value'));
  sim.state.edit = new Uint8Array(D.SIZE); await assert.rejects(program.fetch(api), /not a program/);
  api.g.client.request = async () => { throw new Error('No reply'); }; await assert.rejects(program.fetch(api), /PLAY page/); await assert.rejects(system.fetch(api), /PLAY page/); reset();
});

test('DPS-V55: memories: names, Edit, Store', async () => {
  reset(); const { sim, asked, api } = rig(), d = D.preset(9); D.setName(d, 'Mine 5'); api.send(program.slots.store(3, 40, api.ctx, d)); assert.equal(hex(sim.state.users[140]), hex(d)); assert.equal(hex(sim.state.edit), hex(d));
  const names = []; await program.slots.scanBank(api, 3, (i, t) => { names[i] = t; }); assert.deepEqual([names[40], names[0], names.length], ['Mine 5', D.nameOf(D.preset(100)), 100]);
  const n = asked.length; assert.equal(hex(await program.slots.fetch(api, 3, 40)), hex(d)); assert.deepEqual(asked.slice(n).map((x) => x.what ?? x.kind), ['program', 'load']);
  assert.equal(hex(await program.slots.fetch(api, 1, 7)), hex(D.preset(107))); assert.deepEqual(asked.slice(-2).map((x) => [x.what ?? x.kind, x.n]), [['program', 107], ['load', 107]], 'a preset is read from the unit too'); assert.match(program.slots.note(0), /^Edit reads the preset from the unit, which has to be connected\. /);
  sim.state.users[5] = new Uint8Array(D.SIZE); await assert.rejects(program.slots.fetch(api, 2, 5), /206 holds no program/);
  api.g.connected = false; await assert.rejects(program.slots.fetch(api, 0, 0), /Connect the DPS-V55 first/); delete api.g.connected;
  assert.match(program.slots.storeQuestion(3, 40, ctx(new Map([['3:40', 'Mine 5']])), d), /memory 341 .*holds "Mine 5"/); assert.deepEqual([0, 1, 2, 3].map((b) => program.slots.writable(b)), [false, false, true, true]); assert.deepEqual([program.slots.slotLabel(1, 0), program.slots.slotLabel(3, 99)], ['101', '400']); reset();
});

test('DPS-V55: system settings: not written before they are read, every one in its place', async () => {
  reset(); const { sim, api } = rig(), s = system.init(); assert.deepEqual(system.sendParam(Q('omni'), 0, s, api.ctx), []); assert.ok(system.warning()); assert.equal(hex(await system.fetch(api)), hex(s)); assert.equal(system.warning(), null);
  for (const p of system.params) { if (['channel', 'out'].includes(p.key)) continue; const v = view(p, s), x = v.options.at(-1)[0]; writeParam(s, v, x); assert.equal(readParam(s, v), x, p.key); api.send(system.sendParam(p, x, s, api.ctx)); assert.equal(hex(sim.state.system), hex(s), p.key); assert.ok(p.help); }
  assert.deepEqual([Q('p0').options.length, Q('p0').options[0][1], view(Q('p0'), s, ctx(new Map([['2:0', 'Mine']]))).options[200][1]], [400, '001 Power Plate', '201 Mine']);
  s.set([0, 0], 2); assert.equal(readParam(s, view(Q('p0'), s)), 0); assert.equal(hex(system.fromSyx([U8(system.toSyx(s, ctx()))])), hex(s)); reset();
});

test('DPS-V55: translator: exact within the unit, the nearest effects from others', () => {
  for (const i of range(D.ROM)) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); assert.equal(hex(D.fit(data)), hex(data)); return { d: data, c: program.toCommon(data).effects, report }; };
  const a = from({ modulation: { type: 'Flanger', rate: 0.5, depth: 0.4, level: 1 }, reverb: { type: 'Plate', seconds: 2, preDelayMs: 20, level: 0.6 } });
  assert.match(D.kindText(a.d), /Flanger.* > .*Plate/); assert.ok(Math.abs(a.c.modulation.rate - 0.5) < 0.02 && Math.abs(a.c.reverb.seconds - 2) < 0.11 && Math.abs(a.c.reverb.preDelayMs - 20) < 2 && Math.abs(a.c.reverb.level - 0.6) < 0.02, JSON.stringify(a.c)); assert.equal(D.nameOf(a.d), 'X');
  const b = from({ delay: { ms: 300, feedback: 0.3, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }, { kind: 'peak', hz: 1000, gain: -3, q: 1 }] } }); assert.ok(Math.abs(b.c.delay.ms - 300) < 2 && Math.abs(b.c.delay.feedback - 0.3) < 0.02, JSON.stringify(b.c)); assert.deepEqual(b.c.eq.bands.map((x) => x.gain), [4, -3, 0]);
  const c = from({ distortion: { drive: 0.5, level: 1 }, delay: { ms: 250, level: 0.5 }, reverb: { type: 'Hall', seconds: 3 } }); assert.ok(c.c.distortion && Math.abs(c.c.delay.ms - 250) < 5 && Math.abs(c.c.reverb.seconds - 3) < 0.3, JSON.stringify(c.c)); assert.deepEqual(c.report.dropped, []);
  const e = from({ dynamics: { stages: [{ type: 'compressor', ratio: 4 }] }, pitch: { cents: -700 } }); assert.ok(e.c.dynamics.stages[0].ratio === 4 && e.c.pitch.cents === -700, JSON.stringify(e.c));
});

test('DPS-V55: demo mode, dump by banks, descriptions, pacing', () => {
  reset(); const sim = v55.simulate(), raws = v55.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })))[0]); assert.ok(s.entry && s.accept(r) && r.length * 0.32 < s.timeout); return r; });
  assert.deepEqual([raws.length, new Set(v55.fullDump.map((s) => s.entry)).size, v55.libraryItems(raws).length], [201, 3, 201]); assert.match(v55.describe(raws[0]), /^DPS-V55 program 201: Power Plate/); assert.ok(raws.every((r) => v55.recognise(r) && v55.isOwn(r) && !v55.skipOnSend(r))); assert.ok(v55.skipOnSend(U8(D.programDump(0, 3, D.preset(3)))));
  for (const m of [D.programRequest(0, 1), D.recall(0, 399), D.systemRequest(0), D.askValue(0, 1, 7), ...range(T.OTHERS).map((i) => D.valueMessage(0, 2, i, 20))]) { assert.match(v55.describe(U8(m)), /^DPS-V55 (?!.*undefined)/); assert.ok(!v55.recognise(U8(m)) && v55.gapAfter(U8(m)) > m.length * 0.32); }
  sim.state.system[0] |= 0x20; assert.deepEqual(sim.handle(U8(D.programRequest(0, 1))), [], 'Thru answers nothing'); assert.ok(v55.unitSetup.every((x) => x.required)); reset();
});
