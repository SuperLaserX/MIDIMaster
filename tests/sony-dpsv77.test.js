// Sony DPS-V77: messages, every parameter of every type, a change of the type, controllers and PLAY page, note intervals, live
// messages, reading what plays, memories, system settings, translator, demo mode, files. The OS in an emulator:
// tests/sony-dpsv77-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import v77, * as D from '../js/devices/defs/sony-dpsv77.js';

const { _test: T } = D, { unit, program, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex');
let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const range = (n) => Array.from({ length: n }, (_, i) => i), reset = () => Object.assign(unit, T.fresh());
/** What the messages say, without the tune request that goes before them. */
const said = (out) => out.filter((x) => { if (x[0] === 0xf0) return true; assert.deepEqual(Array.from(x), [0xf6]); return false; }).map((x) => D.parse(U8(x)));
const ctx = (names = new Map()) => ({ channel: 0, data: { system: system.init() }, names: { program: names } });
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p), P = (key) => program.params.find((p) => p.key === key);
const set = (d, key, v) => { writeParam(d, view(P(key), d), v); return d; }, show = (d, key) => { const v = view(P(key), d); return formatParam(v, readParam(d, v)); };
const options = (d, key) => view(P(key), d).options.map(([, t]) => t);
const rig = (c = ctx()) => {
  const sim = v77.simulate(), asked = [];
  const api = { ctx: c, toast() {}, send: (o) => { for (const x of o) { asked.push(...said([x])); sim.handle(U8(x)); } }, g: { objectData: {}, client: { request: async (msg, { match }) => { asked.push(D.parse(U8(msg))); for (const x of sim.handle(U8(msg))) if (match(null, U8(x))) return { raw: U8(x) }; throw new Error('timeout'); } } } };
  return { sim, asked, api };
};

test('DPS-V77: every program of the unit comes back from its message; what its pages do not reach is known', () => {
  assert.deepEqual([D.ROM, D.FACTORIES, D.TYPES.size, T.ICON_NAMES.length], [198, 67, 69, 63]);
  let outside = 0; const all = [...range(D.ROM).map(D.preset), ...range(D.FACTORIES).map(D.factory)];
  for (const d of all) {
    const x = D.parse(U8(D.programDump(3, 207, d))); assert.deepEqual([x.kind, x.n, x.ch, hex(x.data)], ['program', 207, 3, hex(d)]);
    assert.ok(T.genuine(d)); if (hex(D.fit(d)) !== hex(d)) outside++; assert.equal(hex(D.fit(D.fit(d))), hex(D.fit(d)));
    assert.equal(hex(program.fromSyx([U8(program.toSyx(d, ctx()))]).subarray(0, 16)), hex(d.subarray(0, 16)));
  }
  assert.ok(outside < all.length / 2, `${outside} hold values outside their pages`); assert.equal(D.nameText(D.preset(0)), 'Crystal Plate');
  assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x15, 1, 0x70, 0, 1, 2, 0xf7])), null, 'cut short'); assert.equal(D.parse(U8([0xf0, 0x4c, 0, 0x23, 1, 0x77, 0xf7])), null, 'another Sony unit');
});

test('DPS-V77: every parameter of every type reads, shows, writes and takes its text', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const seen = new Set();
  for (const type of D.TYPES.keys()) {
    const d = T.started([16, 38, 17, 62, 0]); if (type < 5) D.setType(d, 5, type); else if (type < 19) for (const b of [1, 3]) D.setType(d, b, type); else for (const b of [2, 4]) D.setType(d, b, type);
    for (const [i, b] of [2, 1, 5, 4, 3, 2].entries()) { set(d, `rtc${i + 1}_block`, b); set(d, `play${i + 1}_block`, b); }
    const cards = new Set();
    for (const p of program.params) {
      const v = view(p, d); if (v.hidden) continue; seen.add(p.key);
      assert.ok(p.section && p.group && p.label && p.help && program.sections.some((s) => s.key === p.section), p.key); assert.match(p.label, /^[A-Z0-9]/, p.label);
      const spot = `${p.section} ${p.group} ${p.label}`; assert.ok(!cards.has(spot), `twice: ${spot} (${type})`); cards.add(spot);
      if (p.readOnly || p.relayout) continue;
      const vals = v.options ? v.options.map(([x]) => x) : (({ min, max }) => [min, max, (min + max) >> 1])(paramRange(v));
      for (const x of vals) {
        const o = U8(d); writeParam(o, v, x); assert.equal(readParam(o, v), x, `${p.key} ${x}`);
        const t = formatParam(v, x); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`);
        if (!v.options && v.parse) assert.equal(v.format(v.parse(t)), t, `${p.key}: ${t} typed`);
      }
    }
  }
  assert.deepEqual(program.params.filter((p) => !seen.has(p.key)).map((p) => p.key), [], 'never shown');
});

test('DPS-V77: another type starts as on the unit; controllers and PLAY keys of the old one get the new one\'s', () => {
  const d = D.preset(0); set(d, 'rtc1_block', 2); set(d, 'rtc1_from', 10); set(d, 'rtc2_block', 4); const other = hex(d.subarray(0x80, 0xbc)), kept = hex(d.subarray(0xc4, 0xcc));
  set(d, 'type2', 66); assert.equal(hex(d.subarray(0x80, 0xbc)), other); assert.equal(hex(d.subarray(0xc4, 0xcc)), kept); assert.deepEqual([D.kindText(d).split(', ')[0], readParam(d, P('rtc1_from'))], ['Stereo Flanger', 10]);
  const was = hex(d); set(d, 'type2', 66); assert.equal(hex(d), was);
  // two values of the OS's own table lie outside their pages: it brings them inside
  assert.equal(D.valueOf(T.started([16, 52, 16, 32, 0]), 2, 6), 1); assert.equal(D.valueOf(T.started([16, 72, 16, 32, 0]), 2, 4), 9);
});

test('DPS-V77: controllers offer what the unit lets them move, over the whole range at first; the PLAY page offers all', () => {
  const d = T.started([16, 32, 16, 38, 0]); set(d, 'rtc1_block', 2); const names = options(d, 'rtc1_param'); assert.ok(names.includes('Reverb time') && names.includes('On') && !names.includes('Size'), names.join());
  set(d, 'rtc1_param', 2); assert.deepEqual([show(d, 'rtc1_min'), show(d, 'rtc1_max')], ['0.3 s', '99.0 s']); set(d, 'play1_block', 2); assert.ok(options(d, 'play1_param').includes('Size'));
  set(d, 'rtc1_block', 0); assert.equal(hex(d.subarray(0xbd, 0xc4)), '01007fffff0000'); assert.ok(view(P('rtc1_param'), d).hidden);
  assert.deepEqual(T.SOURCES.map(([v]) => v).filter((v) => v > 86), [87, 89, 90, 91, 92, 93, 94, 95]);
});

test('DPS-V77: Intelligent Pitch Shifter: scale and pitch set the note intervals', () => {
  assert.deepEqual([D.intervals(2, 0), D.intervals(2, 6), D.intervals(-3, 1), D.intervals(0, 3)], [[3, 3, 4, 4, 3, 3], [4, 3, 3, 4, 4, 3], [-6, -5, -5, -5, -5, -5], [0, 0, 0, 0, 0, 0]]);
  const d = T.started([16, 77, 16, 32, 0]), k = (n) => D.keyOf(2, 77, n), notes = () => range(12).map((i) => D.valueOf(d, 2, 18 + i)); set(d, k(6), 4); assert.deepEqual(notes(), [...D.intervals(4, 0), ...D.intervals(2, 0)]);
  set(d, k(18), -5); set(d, k(6), 4); assert.equal(notes()[0], -5, 'the same pitch again changes nothing'); assert.equal(D.valueOf(D.asLoaded(d), 2, 18), D.intervals(4, 0)[0], 'a memory does not keep it');
});

test('DPS-V77: live: one message a value; types, order and EQ position with the pause the unit needs', async () => {
  reset(); const { sim, api } = rig(), d = await program.slots.fetch(api, 0, 5); assert.equal(hex(sim.state.edit), hex(d));
  const p = P('level6'); writeParam(d, p, 3); assert.deepEqual(said(program.sendParam(p, 3, d, api.ctx)).map((x) => [x.kind, x.block, x.place, x.value]), [['value', 5, 6, 3]]);
  set(d, 'type2', 88); for (const key of ['type2', D.keyOf(2, 88, 2), D.keyOf(1, D.typeOf(d, 1), 14)]) assert.deepEqual(said(program.sendParam(P(key), 0, d, api.ctx)).map((x) => x.what ?? x.kind), ['value', 'bypass'], key);
  for (const key of ['icon', 'protect', 'rtc1_source', 'play1_param']) assert.deepEqual(program.sendParam(P(key), 0, d, api.ctx), [], `${key} goes with Store`);
  const whole = T.playMessages(0, d); assert.deepEqual(said(whole).slice(0, 10).map((x) => x.what ?? x.place), [0, 'out', 0, 'out', 0, 'out', 0, 'out', 0, 'out'], 'one type at a time');
  assert.ok(said(T.playMessages(0, d, [1, 2, 3, 4, 5].map((b) => D.typeOf(d, b)))).every((x) => x.place !== 0), 'types the unit has are not sent');
  assert.ok(whole.reduce((n, x) => n + v77.gapAfter(U8(x)), 0) < 20000);
});

test('DPS-V77: what plays is read by its values; name, picture and controllers from the program they fit, else a word of warning', async () => {
  reset(); const { sim, asked, api } = rig(); api.g.demo = true; sim.state.edit = D.factory(12); let d = await program.fetch(api); assert.equal(hex(d), hex(D.factory(12))); assert.equal(program.warning(), null);
  assert.ok(asked.every((x) => x.kind === 'request' && x.what === 'value'), 'nothing is written'); assert.ok(asked.length < 130, String(asked.length));
  sim.state.edit[D.BLOCKS[5].at + 6] = 0xf0; d = await program.fetch(api); assert.equal(hex(d.subarray(0x14, 0x20)), hex(sim.state.edit.subarray(0x14, 0x20))); assert.ok(program.warning());
  sim.state.edit = new Uint8Array(D.SIZE).fill(0x20); await assert.rejects(program.fetch(api), /empty memory/); reset();
  const dead = rig(); dead.api.g.client.request = async () => { throw new Error('No reply'); }; await assert.rejects(program.fetch(dead.api), /EXCLV/);
});

test('DPS-V77: memories: names, Edit, Store, an empty one, the programs of a new unit', async () => {
  reset(); const { sim, asked, api } = rig(), d = D.preset(9); api.g.demo = true; D.setName(d, 'Mine 5°'); set(d, 'icon', 3);
  api.send(program.slots.store(3, 40, api.ctx, d)); assert.equal(hex(sim.state.users[139].subarray(20)), hex(d.subarray(20))); assert.match(show(sim.state.users[139], 'date'), /^20\d\d-\d\d-\d\d \d\d:\d\d$/); assert.equal(D.nameOf(sim.state.edit), 'Mine 5°');
  const names = []; await program.slots.scanBank(api, 3, (i, t) => { names[i] = t; }); assert.deepEqual([names[40], names[90], names.length], ['Mine 5°', '', 99]);
  for (const f of ['fetch', 'play']) { const n = asked.length; await assert.rejects(program.slots[f](api, 3, 90), /U2-91 is empty/); assert.ok(asked.slice(n).every((x) => x.kind === 'request'), 'not loaded'); }
  assert.equal(hex(await program.slots.fetch(api, 4, 20)), hex(D.asLoaded(D.factory(20)))); for (const b of [1, 2, 3, 4, 5]) assert.equal(D.typeOf(sim.state.edit, b), D.typeOf(D.factory(20), b));
  assert.match(program.slots.storeQuestion(3, 40, ctx(new Map([['3:40', 'Mine 5°']])), d), /U2-41 .*holds "Mine 5°"/); assert.deepEqual([0, 1, 2, 3, 4].map((b) => [program.slots.count(b), program.slots.writable(b)]), [[99, false], [99, false], [99, true], [99, true], [67, false]]);
  assert.deepEqual([program.slots.slotLabel(1, 0), program.slots.slotLabel(2, 98)], ['P2-01', 'U1-99']); reset();
});

test('DPS-V77: Swap and Protect: read, asked, sent, read back', async () => {
  reset(); const { sim, asked, api } = rig(), names = new Map(), said_ = [], d = D.setName(D.preset(9), 'Mine'), e = D.setName(D.preset(4), 'Yours'); let form, yes = true, asks = 0;
  Object.assign(api, { toast: (t) => said_.push(t), form: async (_t, fields) => { for (const f of fields) assert.ok(f.options.some((o) => o.value === String(form[f.key])), f.key); return form; }, confirm: async () => { asks++; return yes; } });
  api.g.demo = true; api.g.setSlotName = (_k, b, i, t) => names.set(`${b}:${i}`, t); sim.state.users[2] = Uint8Array.from(d); sim.state.users[139] = Uint8Array.from(e); sim.state.users[190] = new Uint8Array(D.SIZE); const edit = hex(sim.state.edit);
  const sent = () => asked.splice(0).filter((x) => x.kind !== 'request').map((x) => x.kind), U = (i) => hex(sim.state.users[i]);
  assert.equal(hex(D.swapMessage(3, 200, 337)), 'f04c0315016402030329f7'); assert.equal(hex(D.protectMessage(0, 200, true)), 'f04c001501680203' + '01f7');
  form = { a: '200', b: '337' }; yes = false; await T.SWAP.run(api); assert.deepEqual([sent(), U(2)], [[], hex(d)], 'No: nothing sent');
  yes = true; await T.SWAP.run(api); assert.deepEqual([sent(), U(2), U(139), names.get('2:2'), names.get('3:40')], [['swap'], hex(e), hex(d), 'Yours', 'Mine']); assert.match(said_.pop(), /U1-03 and U2-41 changed places/);
  form = { a: '337', b: '388' }; await T.SWAP.run(api); assert.deepEqual([U(190), names.get('3:40'), sim.state.users[139][0]], [hex(d), '', 0], 'an empty one: the program moves'); sent(); asks = 0;
  form = { a: '337', b: '337' }; await assert.rejects(T.SWAP.run(api), /two different/); sim.state.users[5] = new Uint8Array(D.SIZE); form = { a: '337', b: '203' }; await assert.rejects(T.SWAP.run(api), /Both memories are empty/); assert.deepEqual([sent(), asks], [[], 0]);
  form = { n: '388', on: '1' }; await T.PROTECT.run(api); assert.equal(sim.state.users[190][0], d[0] | 0x40); form.on = '0'; await T.PROTECT.run(api); assert.equal(U(190), hex(d)); assert.deepEqual(sent(), ['protect', 'protect']);
  form = { n: '337', on: '1' }; await assert.rejects(T.PROTECT.run(api), /U2-41 is empty/); assert.deepEqual(sent(), []); assert.equal(hex(sim.state.edit), edit, 'what plays stays');
  // a unit that refuses, or does not answer: said, and nothing taken for done
  const req = api.g.client.request; for (const r of [async () => ({ raw: U8(D.message(0, 0x52, 1)) }), async () => { throw new Error('timeout'); }]) { api.g.client.request = async (m, o) => (['swap', 'protect'].includes(D.parse(U8(m)).kind) ? r() : req(m, o)); form = { a: '200', b: '388' }; await assert.rejects(T.SWAP.run(api), /did not swap/); form = { n: '388', on: '1' }; await assert.rejects(T.PROTECT.run(api), /did not change/); }
  assert.match(v77.describe(U8(D.swapMessage(0, 200, 337))), /swap U1-03 and U2-41/); for (const bad of [0x60, 0x62, 0x66]) assert.equal(D.parse(U8(D.message(0, bad, 2, 1, 2, 2))), null, 'copy, move and delete are not used');
  reset();
});

test('DPS-V77: a factory program is read while its memory holds it, else it comes from the firmware; what plays is known by its mark', async () => {
  reset(); D.firmware.clear(); const { sim, asked, api } = rig();
  // the demo unit's programs are not the real ones: the marks say so
  let n = asked.length; await assert.rejects(program.slots.fetch(api, 4, 20), /no longer holds "[^"]+"\. Load from firmware/); assert.ok(asked.slice(n).every((x) => x.kind === 'request'), 'nothing is loaded');
  const image = new Uint8Array(0x40000); T.FACTORY.forEach(([at], i) => image.set(D.factory(i), 0x2345 + at * D.SIZE));
  D.firmware.use(await D.firmware.read([{ name: 'v77.bin', bytes: image }])); assert.equal(hex(await program.slots.fetch(api, 4, 20)), hex(D.factory(20)));
  sim.state.edit = D.factory(12); unit.last = null; const d = await program.fetch(api); assert.ok(unit.unsure && T.sameSound(d, D.factory(12)), 'an unknown program: its values, and the warning');
  assert.equal(D.soundMark(D.preset(3)), D.soundMark(D.setName(D.preset(3), 'Other'))); assert.notEqual(D.wholeMark(D.preset(3)), D.wholeMark(D.setName(D.preset(3), 'Other'))); assert.notEqual(D.soundMark(D.preset(3)), D.soundMark(D.preset(4)));
  await assert.rejects(program.slots.fetch({ ...api, g: { ...api.g, connected: false } }, 0, 3), /Connect the DPS-V77 first/); D.firmware.clear(); reset();
});

test('DPS-V77: system settings: from the unit\'s own page only, not written before they are read, every one in its place', async () => {
  reset(); const s = system.init(); assert.equal(s.length, 312); assert.equal(system.fetchOnOpen, false); assert.ok(system.readNeedsButton); assert.deepEqual(system.sendParam(system.params[0], 0, s, ctx()), []); assert.ok(system.warning());
  let hear = null; const g = { client: { on: (_e, f) => { hear = f; return () => { hear = null; }; } } }, d0 = U8(s); d0[267] = 3; const wait = system.fetch({ g, toast() {} }); hear(null, U8(D.programRequest(0, 1))); hear(null, U8(D.systemDump(0, d0))); assert.equal(hex(await wait), hex(d0)); assert.equal(hear, null); assert.equal(system.warning(), null);
  const { sim, api } = rig(); for (const p of system.params) { if (p.key === 'channel') continue; const v = p.dynamic ? { ...p, ...p.dynamic(s, ctx()) } : p, x = v.options ? v.options.at(-1)[0] : v.max; writeParam(s, v, x); assert.equal(readParam(s, v), x, p.key); api.send(system.sendParam(p, x, s, api.ctx)); assert.equal(hex(sim.state.system), hex(s), p.key); assert.ok(p.help && !/undefined|NaN/.test(formatParam(v, x)), p.key); }
  assert.ok(s.every((x) => x < 128)); const Q = (k) => system.params.find((p) => p.key === k); assert.deepEqual([Q('p0').options[0][1], Q('p0').options.at(-1)[1], Q('step1').options.at(-1)[1]], ['P1-01 Crystal Plate', 'BYPASS', 'Skip']); assert.equal(Q('gate').format(Q('gate').parse('-61')), '-61.0 dB');
  assert.deepEqual(D.parse(U8(D.clockMessage(0, new Date(2026, 11, 23, 14, 5, 9)))).data, [26, 12, 23, 14, 5]); reset();
});

test('DPS-V77: translator: exact within the unit, the nearest effects from others', () => {
  for (let i = 0; i < D.ROM; i++) assert.equal(hex(program.fromCommon(program.toCommon(D.preset(i)), program.init()).data), hex(D.preset(i)));
  const from = (effects) => { const { data, report } = program.fromCommon({ kind: 'effect', name: 'X', effects }, program.init()); assert.equal(hex(D.fit(data)), hex(data)); return { d: data, c: program.toCommon(data).effects, report }; };
  const a = from({ modulation: { type: 'Flanger', hz: 0.5, depth: 0.4, level: 1 }, reverb: { type: 'Plate', seconds: 2, preDelayMs: 20, level: 0.6 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 4 }] } });
  assert.equal(D.kindText(a.d), 'Stereo Flanger, Plate Reverb'); assert.ok(Math.abs(a.c.modulation.hz - 0.5) < 0.02 && Math.abs(a.c.reverb.seconds - 2) < 0.1, JSON.stringify(a.c)); assert.equal(a.c.eq.bands[0].gain, 4); assert.equal(D.nameOf(a.d), 'X');
  const b = from({ delay: { ms: 300, feedback: 0.3, level: 1 }, dynamics: { stages: [{ type: 'compressor', threshold: -20, ratio: 4, attack: 10, release: 200 }] } });
  assert.equal(D.kindText(b.d), 'Limiter, Stereo Delay'); assert.ok(Math.abs(b.c.delay.ms - 300) < 1 && b.c.dynamics.stages[0].ratio === 4 && b.c.dynamics.stages[0].threshold === -20, JSON.stringify(b.c));
  const c = from({ chorus: { rate: 0.05, depth: 0.5 }, delay: { ms: 250, level: 0.5 }, reverb: { type: 'Hall', seconds: 3 } }); assert.equal(D.kindText(c.d), 'Stereo Chorus, Delay + Reverb'); assert.ok(c.c.modulation && Math.abs(c.c.delay.ms - 250) < 1 && Math.abs(c.c.reverb.seconds - 3) < 0.2, JSON.stringify(c.c)); assert.deepEqual(c.report.dropped, []);
  const e = from({ eq: { bands: range(4).map((i) => ({ kind: 'peak', hz: 200 * 2 ** i, gain: i - 5, q: 1 })) } }); assert.equal(e.c.eq.bands.filter((x) => x.gain).length, 4);
});

test('DPS-V77: pictures, demo mode, dump by banks, descriptions, pacing', () => {
  reset(); const d = D.preset(0); for (let v = 0; v < 5; v++) assert.ok(D.drawStructure(v, d).childNodes.length > 4); for (const v of range(63)) assert.ok(D.drawIcon(v).childNodes.length);
  const sim = v77.simulate(), raws = v77.fullDump.map((s) => { const r = U8(sim.handle(U8(s.bytes({ channel: 0 })[1]))[0]); assert.ok(s.entry && s.accept(r) && r.length * 0.32 < s.timeout); return r; });
  assert.deepEqual([raws.length, new Set(v77.fullDump.map((s) => s.entry)).size], [198, 2]); assert.equal(v77.libraryItems(raws).length, D.FACTORIES, 'empty memories left out');
  assert.match(v77.describe(raws[0]), /^DPS-V77 program U1-01: /); assert.ok(raws.every((r) => v77.recognise(r) && v77.isOwn(r))); assert.ok(!v77.recognise(U8(D.programRequest(0, 1))));
  for (const m of [[0x10, 0, 0x7f], [0x10, 5, 0], [0x12, 1], [0x76, 1], [0x52, 0], [0x40, 2, 1], [0, 2, 0, 0, 0, 2, 6], [0, 9, 0, 0, 0, 2, 6], [1, 2, 3], [0x74, 26, 1, 1, 1, 1]]) assert.match(v77.describe(U8(D.message(0, ...m))), /^DPS-V77 (?!.*undefined)/);
  assert.equal(v77.gapAfter(U8([0xf6])) < 3, true); assert.ok(v77.gapAfter(raws[0]) > raws[0].length * 0.32); assert.ok(v77.unitSetup.every((x) => x.required)); reset();
});
