// Korg RK-100S (korg-rk100s.js over korg-microkorg-xl.js), without the unit's OS: messages, parameter places, global,
// simulator, translator. The same editor against the OS itself in the emulator: korg-rk100s-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeShown } from '../js/core/model/memmap.js';
import def, * as RK from '../js/devices/defs/korg-rk100s.js';
import xl, * as XL from '../js/devices/defs/korg-microkorg-xl.js';
import plus from '../js/devices/defs/korg-microkorg-xl-plus.js';
import { deviceFamily } from '../js/devices/families.js';
import { getDevice } from '../js/devices/registry.js';

const ctx = { deviceId: 0, channel: 0, names: {} };
const u8 = (m) => Uint8Array.from(m);
const prog = def.objects.find((o) => o.key === 'program'), glob = def.objects.find((o) => o.key === 'global');
const xlProg = xl.objects.find((o) => o.key === 'program'), plusProg = plus.objects.find((o) => o.key === 'program');
const P = (key) => RK.PROGRAM.find((p) => p.key === key), G = (key) => RK.GLOBAL.find((p) => p.key === key);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const HEAD = [0xf0, 0x42, 0x30, 0x00, 0x01, 0x22];

test('RK-100S: identity, messages with two-byte program numbers, sizes', () => {
  const id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x22, 0x01, 0x01, 0x00, 0x02, 0x01, 0x01, 0x00, 0xf7]); // the OS's own answer
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Korg RK-100S (OS 1.02)');
  assert.ok(!xl.identity(id) && !plus.identity(id));
  assert.deepEqual(RK.msg.oneProgramRequest(ctx, 199), [...HEAD, 0x1c, 0x47, 1, 0xf7]);
  assert.deepEqual(RK.msg.writeProgram(ctx, 127), [...HEAD, 0x11, 0x7f, 0, 0xf7]);
  assert.equal(RK.msg.program(ctx, RK.initProgram()).length, 7 + 403 + 1);
  assert.equal(RK.msg.global(ctx, RK.initGlobal()).length, 7 + 188 + 1);
  assert.equal(def.describe(u8(RK.msg.oneProgramRequest(ctx, 199))), 'RK-100S program request 200');
  assert.deepEqual(RK.programChange({ deviceId: 2 }, 128), [[0xb2, 0, 0], [0xb2, 0x20, 1], [0xc2, 0]]);
  const own = u8(RK.msg.program(ctx, RK.initProgram()));
  assert.ok(def.recognise(own) && !xl.recognise(own) && !plus.recognise(own));
  assert.ok(!def.recognise(u8(XL.msg.program(ctx, XL.initProgram()))));
  assert.equal(def.fullDump.filter((f) => f.bytes).length, 200);
  assert.equal(new Set(def.fullDump.filter((f) => f.bytes).map((f) => f.entry)).size, 1);
  assert.equal(deviceFamily({ id: 'korg-rk100s' }), 'va');
  assert.ok(getDevice('korg-rk100s')?.hasDef);
});

test('RK-100S: every bit of program and global has at most one parameter; the rest is what the OS has no record for', () => {
  const owners = (list, size) => {
    const o = new Uint8Array(size);
    for (const p of list) {
      if ([56, 57].includes(p.rec) || p.key === 'name') continue; // Control 1 / 2 follow the wave
      const m = p.bits && p.bits < 8 ? ((1 << p.bits) - 1) << p.shift : 0xff;
      for (let i = 0; i < (p.size || 1); i++) { assert.equal(o[p.offset + i] & m, 0, `${p.key} overlaps`); o[p.offset + i] |= m; }
    }
    return o;
  };
  const free = (o, from = 0) => [...o].map((m, i) => (i >= from && m !== 0xff ? `${i}:${(~m & 0xff).toString(16)}` : '')).filter(Boolean);
  const program = owners(RK.PROGRAM, 352);
  for (const i of [9, 10, 11, 15]) assert.equal(program[i], 0, `reserved byte ${i}`);
  for (const i of [16, 17, 18, 112, 113, 114]) assert.equal(program[i], 0, 'the XL\'s knob assigns');
  assert.deepEqual(free(program, 346), ['347:40', '351:f0']);
  const global = owners(RK.GLOBAL, 164);
  assert.deepEqual(free(global).filter((s) => +s.split(':')[0] < 140), ['2:eb', '3:f0', '5:73', '9:c6', '10:ff', '11:ff', '12:ff', '13:ff', '14:ff', '15:ff', '30:ff', '31:ff', '96:ff', '97:ff', '98:fe', '99:fe']);
});

test('RK-100S: what differs from the XL: places, waves, sources, effect assigns, ribbons', () => {
  assert.equal(RK.PCM_NAMES.length, 85);
  assert.equal(P('t1_58').options[84][1], '85 Noise 4');
  assert.deepEqual([P('p28').offset, P('p29').offset, P('p29').shift], [351, 8, 0]);
  assert.equal(RK.RIBBON_SCALES.length, 36);
  assert.deepEqual(RK.RIBBON_SCALES.slice(20, 23), ['Arabic', 'Spanish', 'Gypsy']); // the notes of the OS's table, not the numbers of Korg's document
  assert.deepEqual(P('t2_202').options.at(-1), [12, 'Long Ribbon (Filter)']);
  assert.equal(P('t1_203').options[39][1], 'Long Ribbon (Filter) Int');
  assert.ok(!P('t1_31') && !P('fx1_knob1'));
  for (const p of RK.PROGRAM) assert.ok(!/EG[123]\b/.test(`${p.label} ${p.group}`), p.key);
  const d = RK.initProgram();
  writeShown(d, P('fx1_type'), 6, ctx);
  assert.deepEqual([d[286], d[288] & 31, d[289] & 1], [6, 31, 0], 'a new type switches the assign off');
  assert.equal(view(P('fx1_ribbon'), d).options[0][1], 'Off');
  writeShown(d, P('fx1_ribbon'), 3, ctx); writeShown(d, P('fx1_polarity'), 1, ctx); for (const v of [0, 1]) writeShown(d, P('fx1_p3'), v, ctx);
  assert.deepEqual([d[288] & 31, d[289] & 1], [6, 1], 'tempo sync moves the assign, not the polarity');
  assert.equal(prog.sendParam(P('fx1_ribbon'), 3, d, ctx)[0][6], 0x40, 'an assign goes as the whole program');
  const before = Uint8Array.from(d); writeShown(d, P('fx1_type'), 6, ctx); assert.deepEqual(d, before, 'the same type again changes nothing');
  for (const p of RK.PROGRAM) { const v = readParam(RK.initProgram(), p), q = view(p, RK.initProgram()); if (!q.hidden) assert.ok(v >= q.min && v <= q.max, `${p.key} = ${v}`); }
  assert.equal(readParam(RK.OS_INIT, P('p431')), -8); // out of range in the OS's own INIT
});

test('RK-100S: global: the unit keeps its own, favorites as program lists', () => {
  const g = RK.initGlobal();
  for (const p of RK.GLOBAL) { const v = readParam(g, p); assert.ok(v >= p.min && v <= p.max, `${p.key} = ${v}`); }
  assert.equal(readParam(g, G('g18')), 1, 'SysEx is on in the OS\'s own settings');
  for (const k of ['g8', 'g18', 'gApo']) assert.ok(G(k).readOnly, k);
  assert.equal(RK.CC_MAP.length, 64);
  assert.deepEqual([G('gCc45').offset, G('gCc45').label], [77, 'Long Ribbon (Filter) Int']);
  assert.deepEqual([G('gFav39').offset, G('gFav39').group, G('gFav39').options[199][1]], [139, 'Favorites Bank 5', '200']);
  const names = new Map([['2:28', 'My Bass']]);
  assert.equal(G('gFav0').dynamic(g, { names: { program: names } }).options[128][1], '129 My Bass');
  const kept = RK.unitGlobal(new Uint8Array(164).fill(0xff), new Uint8Array(164));
  assert.deepEqual([kept[2], kept[4], kept[5], kept[9], kept[99], kept[98]], [0x7f, 0, 0xcf, 0xdf, 0, 0xff]);
});

function simApi(sim) {
  return { g: { client: { s: { timeout: 50, bytesPerSecond: 1e9 }, request: async (bytes, { match }) => { const r = (sim.handle(u8(bytes)) || []).map(u8).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } }, ctx };
}
test('RK-100S: the simulator: edits, Store above 128, program change, names, refusals', async () => {
  const sim = def.simulate(), api = simApi(sim), one = (m) => sim.handle(u8(m)).map((r) => r[6]);
  const d = await prog.fetch(api);
  assert.equal(d.length, 352);
  for (const [k, v] of [['p25', 1], ['p29', -2], ['p28', 9], ['t1_202', 12], ['fx1_type', 6], ['fx1_ribbon', 3], ['p430', 22], ['p436', -12], ['p431', 8], ['p437', 74], ['t1_54', 6], ['t1_58', 84]]) {
    writeShown(d, P(k), v, ctx);
    for (const m of prog.sendParam(P(k), v, d, ctx)) sim.handle(u8(m));
    assert.equal(readParam(sim.state.edit, P(k)), v, k);
  }
  assert.deepEqual(sim.state.edit, d);
  prog.setName(d, 'Keytar');
  for (const m of prog.slots.store(3, 49, ctx, d)) sim.handle(u8(m));
  assert.deepEqual(await prog.slots.fetch(api, 3, 49), d);
  assert.equal(prog.slots.slotLabel(3, 49), '200');
  for (const m of prog.slots.recall(0, 0, ctx)) sim.handle(u8(m));
  assert.equal(RK.nameOf(sim.state.edit), 'Prog 001');
  for (const m of prog.slots.recall(3, 49, ctx)) sim.handle(u8(m));
  assert.equal(RK.nameOf(sim.state.edit).trim(), 'Keytar');
  const names = []; await prog.slots.scanBank(api, 3, (i, n) => { names[i] = n.trim(); });
  assert.deepEqual([names.length, names[48], names[49]], [50, 'Prog 199', 'Keytar']);
  assert.deepEqual(one(RK.msg.oneProgramRequest(ctx, 200)), [0x26]); // as the OS answers
  assert.deepEqual(one(RK.msg.program(ctx, d.slice(0, 346))), [0x24]);
  const g = await glob.fetch(api); assert.equal(g.length, 164);
  g[100] = 199; g[99] = 0; assert.deepEqual(one(glob.sendAll.build(g, ctx)), [0x23]);
  assert.deepEqual([sim.glob[100], sim.glob[99]], [199, 1]);
});

test('RK-100S: Branch Library items', () => {
  const d = prog.setName(RK.initProgram(), 'Lead');
  const items = def.libraryItems([u8(RK.msg.oneProgram(ctx, 170, d)), u8(RK.msg.global(ctx, RK.initGlobal())), u8(RK.msg.program(ctx, d))]);
  assert.deepEqual(items.map((i) => i.label), ['Program 171', 'RK-100S global dump', 'Program (edit buffer)']);
  assert.deepEqual(items[0].single, d);
  assert.equal(def.skipOnSend(u8([...HEAD, 0x23, 0xf7])), 'answers of the RK-100S (not data it takes)');
});

test('RK-100S: translator: whole to another RK-100S, whole to the XL and XL+ but for what they lack, and back', () => {
  const d = RK.initProgram();
  prog.setName(d, 'Shared');
  for (const [k, v] of [['p25', 1], ['p29', 2], ['p28', 5], ['t1_81', 33], ['t1_54', 6], ['t1_58', 45], ['t2_54', 6], ['t2_58', 0], ['t1_206', 12], ['t1_208', 40], ['p430', 12], ['fx1_type', 11], ['fx1_ribbon', 2], ['fx1_polarity', 1]]) writeShown(d, P(k), v, ctx);
  assert.deepEqual(prog.fromCommon(prog.toCommon(d)).data, d);
  const { data: x, report } = xlProg.fromCommon(prog.toCommon(d));
  assert.equal(x.length, 346);
  for (const p of XL.PROGRAM) { const v = readParam(x, p), q = p.dynamic ? { ...p, ...p.dynamic(x) } : p; if (!q.hidden && !p.readOnly) assert.ok(v >= q.min && v <= q.max, `${p.key} = ${v}`); }
  const X = (k) => readParam(x, XL.PROGRAM.find((p) => p.key === k));
  assert.deepEqual([X('p29'), X('p28'), X('t1_81'), X('fx1_type'), X('fx1_knob1')], [2, 5, 33, 11, 2]);
  assert.equal(XL.PCM_NAMES[X('t1_58')], 'SYNSINE1');
  assert.equal(XL.PCM_NAMES[X('t2_58')], 'APIANO');
  assert.equal(X('t1_208'), 0, 'a patch from the long ribbon is switched off');
  for (const what of [/timbre 1 patch 3/, /reversed ribbon/, /ribbon settings/, /M1 Piano: APIANO/]) assert.ok(report.approximated.some((s) => what.test(s)), `${what}: ${report.approximated.join('; ')}`);
  // from the XL: the same sound, the wave by name, ribbons from the program in the editor
  const base = RK.initProgram(); writeShown(base, P('p430'), 7, ctx);
  const back = prog.fromCommon(xlProg.toCommon(x), base).data;
  assert.equal(back.length, 352);
  assert.deepEqual([readParam(back, P('p29')), readParam(back, P('p28')), readParam(back, P('t1_81')), RK.PCM_NAMES[readParam(back, P('t1_58'))], readParam(back, P('p430')), back[288] & 31], [2, 5, 33, 'SynSine1', 7, 31]);
  assert.equal(plusProg.fromCommon(prog.toCommon(d)).data.length, 346);
  // another synthesizer: only the shared parameters; the patches and assigns of the program in the editor stay
  writeShown(base, P('t1_206'), 12, ctx); writeShown(base, P('fx1_ribbon'), 4, ctx);
  const f = prog.fromCommon({ ...xlProg.toCommon(x), extra: undefined }, base).data;
  assert.deepEqual([readParam(f, P('t1_206')), f[288] & 31, readParam(f, P('t1_81')), RK.nameOf(f).trim()], [12, 4, 33, 'Shared']);
});

test('RK-100S: an effect shows only the settings in use, in plain text', () => {
  const d = RK.initProgram();
  const seen = () => RK.PROGRAM.filter((p) => p.key.startsWith('fx1_')).map((p) => ({ ...p, ...(p.dynamic?.(d, {}) || {}) })).filter((p) => !p.hidden);
  P('fx1_type').set(d, 0);
  assert.deepEqual(seen().map((p) => p.label), ['Type']);
  for (let t = 1; t < 18; t++) {
    P('fx1_type').set(d, t);
    for (const on of [0, 1]) {
      for (const p of seen()) if (/^(BPM|LFO) Sync$/.test(p.label)) p.set(d, on);
      const now = seen().slice(1), names = now.map((p) => p.label);
      assert.equal(new Set(names).size, names.length, `type ${t}: ${names}`);
      for (const p of now) for (const [, text] of p.options || []) assert.match(text, /^[ -~°]+$/);
      if (names.includes('LFO Sync')) assert.ok(names.includes(on ? 'Sync Note' : 'LFO Freq') && !names.includes(on ? 'LFO Freq' : 'Sync Note'), names.join());
    }
  }
});
