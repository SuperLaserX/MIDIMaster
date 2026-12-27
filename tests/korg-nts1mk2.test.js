// Korg NTS-1 mkII: the tables of its MIDI implementation, and the editor against the demo unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import def, { message, _test as T } from '../js/devices/defs/korg-nts1mk2.js';
import * as D from '../js/devices/defs/korg-nts1mk2-data.js';
import { packetsOf, PACKET } from '../js/devices/defs/korg-logue-load2.js';
import { PLATFORMS, makeUnit2 } from '../js/devices/defs/korg-logue-units2.js';
import { unpack } from '../js/devices/defs/korg-ms2000.js';
import { importFiles } from '../js/core/mainlib/importers.js';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const { UNITS: U, M, program, globalObj } = T, P = PLATFORMS.nts1mkii, view = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
function connect(sim, channel = 0) {
  const settings = {}, sent = [];
  const g = { channel, client: { request: async (q, o) => { sent.push(Uint8Array.from(q)); for (const r of (await sim.handle(Uint8Array.from(q))) ?? []) if (o.match(null, r)) return { raw: r }; throw new Error('no answer'); } }, host: { device: { value: settings, update: (x) => Object.assign(settings, x) } }, error: (e) => { throw e; } };
  return { g, sent, ctx: { channel, settings, names: {} } };
}
const big = (module, name) => { const u = makeUnit2(P, module, name, [['One', 0, 100, 1]]), x = new Uint8Array(u.length + 9000); x.set(u); for (let i = u.length; i < x.length; i++) x[i] = i * 7; return x; };

test('the controllers and the lists of the implementation', () => {
  const want = { osc: 53, shape: [54, 102], alt: [55, 103], lfoRate: [24, 56], lfoDepth: [26, 58], filter: 42, cutoff: [43, 107], peak: [44, 108], sweepDepth: [45, 109], sweepRate: [46, 110], eg: 14, attack: [16, 48], release: [19, 49], tremDepth: [20, 50], tremRate: [21, 51], mod: 88, modTime: [28, 60], modDepth: [29, 61], delay: 89, delayTime: [30, 62], delayDepth: [31, 63], delayMix: [33, 113], reverb: 90, reverbTime: [34, 114], reverbDepth: [35, 115], reverbMix: [36, 116], arp: 117, chord: 118, steps: 119 };
  for (const [k, c] of Object.entries(want)) assert.deepEqual(D.BY_KEY.get(k).cc, [c].flat(), k);
  assert.deepEqual(Object.values(D.TYPES).map((l) => l.length), [6, 8, 12, 10]);
  // the values of its lists: the lowest one of each entry is read as that entry. The last of each type is the user unit that comes with it, in slot 1
  const table = { eg: [0, 25, 50, 75, 127], filter: [0, 18, 36, 54, 72, 90, 127], osc: [0, 18, 36, 54, 72, 90, 127], mod: [0, 14, 28, 42, 56, 70, 84, 98, 127], delay: [0, 9, 18, 27, 36, 45, 54, 63, 72, 81, 90, 99, 127], reverb: [0, 11, 22, 33, 44, 55, 66, 77, 88, 99, 127], arp: [0, 12, 24, 36, 48, 60, 72, 84, 96, 127], chord: [0, 21, 42, 63, 84, 127] };
  const id = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], one = { 0: { name: 'x', id } }, ctx = { settings: { logueUnits: { osc: one, mod: one, delay: one, reverb: one } } };
  const next = D.decoder(), d = D.initProgram(); for (const [k, l] of Object.entries(table)) l.forEach((v, i) => assert.equal(next(D.BY_KEY.get(k).cc[0], v, d, ctx).v, D.TYPES[k] && i === l.length - 1 ? D.userValue(id) : i, `${k} ${v}`));
  assert.equal(next(53, 20, d, {}), null, 'the slots were not read: not known'); assert.equal(D.messagesFor(D.BY_KEY.get('delayP3'), 5), null);
});
test('every setting reaches the demo unit with its exact value', () => {
  for (const channel of [0, 9]) {
    const sim = def.simulate({ channel }), ctx = { channel, settings: {} }, d = program.fromSyx(sim.handle(M.programReq(channel))); assert.ok(D.isProgram(d));
    for (const p of D.PROGRAM) {
      const v = view(p, d, ctx), lo = v.min ?? 0, hi = v.max ?? 0, values = v.options ? v.options.map(([x]) => x) : p.key === 'steps' ? [0, 8, 512, 1016] : [lo, lo + 1, (lo + hi) >> 1, hi - 1, hi];
      for (const x of values) { writeShown(d, p, x, ctx); assert.equal(readParam(d, p), x, p.key); for (const m of program.sendParam(p, x, d, ctx)) sim.handle(m); assert.equal(readParam(sim.state.program, p), x, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length); }
    }
    assert.deepEqual([...sim.state.program], [...d]);
    // and back: what the unit's own knobs send
    let mine = D.initProgram(); for (const p of D.PROGRAM) for (const m of D.messagesFor(p, readParam(d, p)) ?? []) mine = program.receive([0xb0 | channel, ...m], mine, ctx) ?? mine;
    for (const p of D.PROGRAM) if (D.messagesFor(p, 0)) assert.equal(readParam(mine, p), readParam(d, p), p.key);
    assert.equal(program.receive([0xb0 | (channel + 1), 43, 5], mine, ctx), null);
  }
});
test('types: the unit\'s own by place, user units by who made them, in any slot', async () => {
  const sim = def.simulate(), { g, ctx } = connect(sim); await U.readNames(g, 0); const l = ctx.settings.logueUnits; assert.deepEqual(Object.values(l.osc).map((x) => x.name), ['Demo Waves', 'Demo Strings']);
  const d = D.initProgram(), osc = D.BY_KEY.get('osc'), of = () => view(osc, d, ctx).options, mine = of().filter(([v]) => v >= 1000); assert.deepEqual(mine.map(([, t]) => t), ['User 1: Demo Waves', 'User 3: Demo Strings']);
  writeShown(d, osc, mine[0][0], ctx); assert.equal(readParam(d, osc), mine[0][0]); assert.equal(D.typeName(d, 'osc'), 'Demo Waves'); assert.deepEqual([...d.subarray(28, 40)], l.osc[0].id);
  assert.equal(view(D.BY_KEY.get('oscP1'), d, ctx).format(50), '50%');
  assert.deepEqual(['shape', 'alt', 'oscP1', 'oscP2'].map((k) => view(D.BY_KEY.get(k), d, ctx).label), ['Shape', 'Table', 'Fold', 'Spread']); assert.ok(view(D.BY_KEY.get('oscP3'), d, ctx).hidden);
  const other = { settings: { logueUnits: { osc: {} } } }; assert.ok(view(osc, d, other).options.some(([v, t]) => v === mine[0][0] && t === 'User: Demo Waves'), 'a unit that is not loaded stays by its name');
  writeShown(d, osc, 4, ctx); assert.deepEqual([...d.subarray(28, 43)], [255, 255, 255, 255, 4, 0, 0, 0, 255, 255, 255, 255, 86, 80, 77]);
  const menu = (k, v) => { D.setType(d, k, v); return D.upTo(8).map((i) => view(D.BY_KEY.get(`${k}P${i + 1}`), d, ctx)).filter((p) => !p.hidden).map((p) => p.label); };
  assert.deepEqual([menu('osc', 1), menu('osc', 4), menu('osc', 5), menu('mod', 1), menu('mod', 5)], [['In Mode', 'In Level'], ['In Mode', 'In Target', 'In Level'], [], [], ['In Gain']]);
  // a new type goes as the whole program, and the program is asked for again
  assert.deepEqual(program.sendParam(osc, 4, d, ctx).map((m) => m[6]), [0x40, 0x10]);
});
test('loading: checks first, keeps the old unit, asks, reads back, puts back', async () => {
  const sim = def.simulate(), { g, sent } = connect(sim), u = big(4, 'New'), kept = [], o = { keep: (x) => kept.push(x), ask: () => true }, writes = () => sent.filter((m) => m[6] === 0x4a).length;
  assert.equal(U.refused(u, 4), null); const n = packetsOf(4, 0, u).length; assert.ok(n > 4 && packetsOf(4, 0, u).every((x) => unpack(Uint8Array.from(x.slice(4))).length <= PACKET));
  for (const [x, why] of [[makeUnit2(P, 2, 'Echo'), /This is a delay/], [makeUnit2(PLATFORMS.nts3, 7, 'Pad'), /for the NTS-3/], [u.slice(0, 200), /damaged|Not a user unit/], [Uint8Array.of(0x50, 0x4b, 3, 4), /older kind/], [new Uint8Array(0), /Not a user unit/]]) await assert.rejects(U.loadUnit(g, 0, 4, 0, x, o), why); assert.equal(sent.length, 0);
  assert.equal((await U.loadUnit(g, 0, 4, 0, u, { ...o, ask: () => false })).loaded, false); assert.equal(writes(), 0); assert.equal(kept.length, 1);
  const r = await U.loadUnit(g, 0, 4, 0, u, o), old = kept[0]; assert.ok(r.loaded); assert.equal(writes(), n); assert.deepEqual(sim.state.units.get('4.0'), u); assert.equal((await U.loadUnit(g, 0, 4, 9, u, o)).old, null);
  await assert.rejects(U.loadUnit(g, 0, 2, 8, makeUnit2(P, 2, 'Echo'), o), /No such slot/);
  let once = true; const wrong = connect({ handle: (b) => { const a = sim.handle(b); if (b[6] === 0x4a && b[9] === b[10] && once) { once = false; const x = Uint8Array.from(sim.state.units.get('4.0')); x[1050] ^= 1; sim.state.units.set('4.0', x); } return a; } });
  await assert.rejects(U.loadUnit(wrong.g, 0, 4, 0, old, o), /read back.*The old unit is back/); assert.deepEqual(sim.state.units.get('4.0'), u);
  const full = connect({ handle: (b) => (b[6] === 0x4a ? [message(0, 0x2f)] : sim.handle(b)) }); await assert.rejects(U.loadUnit(full.g, 0, 4, 0, old, o), /could not write.*as it was/);
  const torn = connect({ handle: (b) => { const a = sim.handle(b); if (b[6] === 0x4a) { const k = `4.${b[8]}`, x = Uint8Array.from(sim.state.units.get(k) ?? [1]); x[60] ^= 1; sim.state.units.set(k, x); } return a; } });
  await assert.rejects(U.loadUnit(torn.g, 0, 4, 12, u, o), /Do not select/); await assert.rejects(U.loadUnit(torn.g, 0, 4, 0, old, o), /could not be put back.*Do not select/);
});
test('removing: only a slot that holds a unit, after its copy and a question', async () => {
  const sim = def.simulate(), { g, sent } = connect(sim), kept = [], keep = (x) => kept.push(x), was = sim.state.units.get('1.0'), clears = () => sent.filter((m) => m[6] === 0x1b).length;
  assert.equal((await U.clearUnit(g, 0, 1, 5, { keep, ask: () => true })).cleared, false); assert.equal((await U.clearUnit(g, 0, 1, 0, { keep, ask: () => false })).cleared, false); assert.equal(clears(), 0);
  assert.equal((await U.clearUnit(g, 0, 1, 0, { keep, ask: () => { assert.equal(kept.length, 2); return true; } })).cleared, true); assert.equal(clears(), 1); assert.deepEqual(kept[1], was); assert.ok(!sim.state.units.has('1.0'));
});
test('a unit file is the unit byte for byte; damaged on the way it is not saved', async () => {
  const sim = def.simulate(), { g } = connect(sim); for (const [k, u] of sim.state.units) { const [m, s] = k.split('.').map(Number), x = await U.readUnit(g, 0, m, s), f = U.fileOf(x); assert.deepEqual(x, u); assert.match(f.name, /\.nts1mkiiunit$/); assert.deepEqual(await U.unitOf(f.bytes), u); }
  assert.equal(await U.readUnit(g, 0, 4, 7), null); const bad = connect({ handle: (b) => sim.handle(b)?.map((r) => { const x = Uint8Array.from(r); if (x[6] === 0x4a) x[200] ^= 1; return x; }) }); await assert.rejects(U.readUnit(bad.g, 0, 4, 0), /did not arrive whole/);
});
test('nothing that loads, clears or swaps goes any other way', () => {
  for (const fn of [0x4a, 0x1b, 0x1d, 0x1e, 0x49, 0x00, 0x7f]) assert.equal(typeof def.skipOnSend(message(0, fn, 4, 0)), 'string', fn.toString(16)); assert.equal(typeof def.skipOnSend(Uint8Array.of(0xf0, 0x42, 0x30, 0, 1, 0x57, 0x4a, 0xf7)), 'string');
  assert.equal(def.skipOnSend(M.program(0, D.initProgram())), null); assert.equal(def.skipOnSend(M.global(0, D.initGlobal())), null); assert.equal(typeof def.skipOnSend(message(0, 0x40, 0, 1, 2)), 'string');
});
test('global settings: back and forth, the question names the loss of the USB connection', () => {
  const sim = def.simulate(), d = globalObj.fromSyx(sim.handle(M.globalReq(0))); for (const p of D.GLOBAL) for (const [v] of p.options) { writeShown(d, p, v); assert.equal(readParam(d, p), v); }
  assert.match(globalObj.sendAll.question(d), /USB connection/); d[D.ROUTE] = 0; assert.doesNotMatch(globalObj.sendAll.question(d), /USB connection/); sim.handle(globalObj.sendAll.build(d, { channel: 0 })[0]); assert.deepEqual([...sim.state.global], [...d]);
});
test('the Head Library: exact between two NTS-1 mkII, near for others; names', async () => {
  const d = program.fromSyx(def.simulate().handle(M.programReq(0))); assert.deepEqual(program.fromCommon(program.toCommon(d), D.initProgram()).data, d); const c = program.toCommon(d); delete c.extra; const r = program.fromCommon(c, D.initProgram());
  assert.ok(D.isProgram(r.data)); for (const k of ['osc', 'mod', 'delay', 'reverb', 'filter', 'cutoff']) assert.ok(Math.abs(D.get(r.data, k) - D.get(d, k)) < 2, k); assert.ok(D.isProgram(program.fromCommon({}, D.initProgram()).data));
  assert.equal(D.nameAt(D.setName(D.initProgram(), 'A long name with (16)')), 'A long name wit'); assert.equal((await def.readFile('x', d)).length, 1); assert.equal(await def.readFile('x', d.slice(1)), null);
});
test('a program from a real unit has every value in its range', (t) => {
  const dir = new URL('../re/korg/logue2/tools/', import.meta.url), f = existsSync(dir) && readdirSync(dir).filter((x) => /py-logue-tools-/.test(x)).map((x) => new URL(`${x}/tests/example_sdk2.json`, dir)).find((x) => existsSync(x)); if (!f) { t.skip('not on this computer'); return; }
  const b = JSON.parse(readFileSync(f)).CurrentProgramDataDump[0].match(/data=\(([\d,]+)/)[1].split(',').map(Number), d = T.programOf(Uint8Array.from([0xf0, ...b, 0xf7])); assert.ok(d);
  for (const p of D.PROGRAM) { const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([x]) => x === v), p.key); else assert.ok(v >= p.min && v <= p.max, `${p.key} ${v}`); }
  for (const [kind, name] of [['osc', 'VPM'], ['mod', 'Soft Clip'], ['delay', 'High Pass'], ['reverb', 'Room']]) assert.equal(D.TYPES[kind][D.typeOf(d, kind)], name);
});
test('the Head Library reads a .nts1mkiiprog file when it is dropped', async () => {
  const r = await importFiles([{ name: 'a.nts1mkiiprog', blob: new Blob([D.initProgram('Dropped')]) }]); assert.deepEqual(r.patches.map((p) => [p.device.id, p.name]), [['korg-nts-1-mkii', 'Dropped']]);
});
