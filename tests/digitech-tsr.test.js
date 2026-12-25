// DigiTech TSR-24S, TSR-24, TSR-12 and RP-10 (js/devices/defs/digitech-tsr-*.js): the program record, the messages, the editor's
// pages, settings and translators, against the simulator. The check against each unit's own OS: digitech-tsr-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import { MODULES } from '../js/devices/defs/digitech-tsr-fw.js';
import { M as S } from '../js/devices/defs/digitech-tsr24s.js';
import { M as T } from '../js/devices/defs/digitech-tsr24.js';
import { M as U } from '../js/devices/defs/digitech-tsr12.js';
import { M as R } from '../js/devices/defs/digitech-rp10.js';

const ALL = [['TSR-24S', S, 32, 0x40], ['TSR-24', T, 21, 0x40], ['TSR-12', U, 32, 0x42], ['RP-10', R, 33, 0x43]];
/** An api on the simulator, as the app calls an object's functions. */
function apiOf(M, sim = M.def.simulate(), ctx = { channel: 0 }) {
  const sent = [];
  const client = { send: async (m) => { sent.push(Array.from(m)); sim.handle(m); }, request: async (m, { match }) => { sent.push(Array.from(m)); const r = (sim.handle(m) || []).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } };
  return { sim, sent, ctx, g: { client }, send: (l) => l.forEach((m) => { sent.push(Array.from(m)); sim.handle(m); }), toast() {}, confirm: async () => true };
}
const view = (p, d, ctx = {}) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const shown = (M, d) => M.programParams.filter((p) => !view(p, d).hidden);

for (const [name, M, algs, id] of ALL) {
  const { P, def, N } = M, [prog, sett] = def.objects;
  test(`${name}: every algorithm makes a program that packs, unpacks and shows a card for each value`, () => {
    assert.equal(P.ALG.size, algs);
    for (const v of P.ALG.keys()) {
      const d = P.make(v, 'A test'), rec = P.encode(d), r = P.decode(rec);
      assert.equal(r.end, rec.length); assert.deepEqual(r.d, d, P.algName(d));
      assert.deepEqual(P.fromBody([...rec, ...P.tailOf(d)]), d);
      assert.match(P.algName(d), /^[A-Z0-9.][ -~]{4,15}$/); assert.equal(M.loose(d).length, 0, 'no value without its card');
      for (const p of shown(M, d)) { const q = view(p, d), x = readParam(d, p); if (q.options) assert.ok(q.options.some(([a]) => a === x), `${P.algName(d)} ${p.group} ${p.label} ${x}`); else assert.ok(x >= q.min && x <= q.max); assert.ok(!/undefined|NaN/.test(p.label + p.group)); }
    }
  });

  test(`${name}: messages`, () => {
    const d = P.make([...P.ALG.keys()][3], 'Hello'), m = M.programMessage(9, d, 2);
    assert.deepEqual(Array.from(m.slice(0, 9)), [0xf0, 0, 0, 0x10, 2, id, 0x42, 0, 9]);
    assert.ok(Array.from(m.slice(1, -1)).every((x) => x < 128)); assert.equal(m.at(-1), 0xf7);
    const r = M.parse(m); assert.equal(r.n, 9); assert.deepEqual(r.data, d);
    // the TSR-24's OS counts two word lists that its own dumps leave out: without the zeros it takes 1 KB more
    if (name === 'TSR-24') { assert.deepEqual(Array.from(m.slice(-5, -1)), [0, 0, 0, 0]); assert.deepEqual(P.fromBody(P.encode(d).slice(0, -2)), d); }
    assert.deepEqual(Array.from(M.readMessage(0x8577a, 16, 0)), [0xf0, 0, 0, 0x10, 0, id, 6, 8, 0, 0x57, 0, 0x7a, 16, 0xf7]);
    assert.equal(def.gapAfter(m), name === 'RP-10' ? 4300 : 2000); assert.equal(def.gapAfter(Uint8Array.of(0xc0, 1)), /12|RP/.test(name) ? 100 : 1200);
    // a file can hold what stops, restarts or clears the unit: only programs go back
    assert.equal(def.skipOnSend(m), null);
    for (const c of [0x20, 0x21, 0x22, 0x41, 0x47, 0x48]) assert.match(def.skipOnSend(Uint8Array.of(0xf0, 0, 0, 0x10, 0, id, c, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7)), /no program/);
    const other = Uint8Array.from(m); other[5] ^= 2; assert.equal(def.recognise(other), false);
  });

  test(`${name}: reads, stores, plays through the unit's program map`, async () => {
    const api = apiOf(M); M.unit.target = 4; M.unit.loaded = null; M.unit.map = null;
    const fac = await M.readProgram(api, 6), direct = await M.readProgram(api, N + 6);
    assert.deepEqual(fac.slice(0, P.AT.tail), direct.slice(0, P.AT.tail), 'an empty user place is the factory program of its number');
    const d = P.make([...P.ALG.keys()][1], 'Mine'); api.send(prog.sendAll.build(d, api.ctx));
    assert.deepEqual(await M.readProgram(api, 4), d);
    // live changes: off after a read, a selection or at the start; on only after a backup of the program is kept
    assert.equal(prog.sendParam(null, 0, d, api.ctx), null); assert.equal(prog.nameField.send(d, api.ctx), null); assert.equal(prog.notLive, true); assert.match(prog.warning(), /^Live changes are off/);
    const kept = [], [start, stop] = prog.actions; api.g.entry = { id: 'x' };
    await assert.rejects(start.run(api), /no Branch Library/); assert.equal(M.isLive(), false);
    api.g.host = { library: { put: async (e) => { throw new Error('disk full'); } } }; await assert.rejects(start.run(api), /disk full/); assert.equal(M.isLive(), false);
    api.g.host.library.put = async (e) => { kept.push(e); }; api.confirm = async () => false; await start.run(api); assert.equal(kept.length + Number(M.isLive()), 0);
    api.confirm = async () => true; await start.run(api);
    assert.deepEqual(M.parse(kept[0].bytes).data, d); assert.equal(M.parse(kept[0].bytes).n, 4); assert.equal(prog.notLive, false); assert.match(prog.warning(), /each change overwrites user program 5/);
    assert.deepEqual(prog.sendParam(null, 0, d, api.ctx).map((m) => m[0]), [0xf0], 'loaded already: no program change');
    await prog.slots.fetch(api, 1, 3); assert.equal(prog.sendParam(null, 0, d, api.ctx), null, 'another program read: off');
    await start.run(api); prog.target.set(6); assert.equal(M.isLive(), false); prog.target.set(4); assert.equal(M.isLive(), false);
    await start.run(api); await prog.fetch(api); assert.equal(M.isLive(), false); await start.run(api); stop.run(api); assert.equal(prog.sendParam(null, 0, d, api.ctx), null); assert.equal(kept.length, 4);
    assert.match(prog.sendAll.question(d, api.ctx), /Write "Mine" into user program 5\? It replaces/);
    const names = []; await prog.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, N); assert.equal(names[4], 'Mine');
    // another program map: program 5 is loaded by program change 11, a factory program by none
    api.sim.handle(M.writeMessage(M.unit.info.map + 4, [100], 0)); api.sim.handle(M.writeMessage(M.unit.info.map + 10, [4], 0));
    await prog.slots.play(api, 0, 4); assert.deepEqual(api.sent.at(-1), [0xc0, 10]);
    M.unit.loaded = null; assert.deepEqual(Array.from(prog.sendAll.build(d, api.ctx)[0]), [0xc0, 10]);
    await assert.rejects(prog.slots.play(api, 1, 40), /program map/); // 5 is in the reset map of the RP-10 (100 user programs, 128 places)
    M.unit.map = null; M.unit.target = 0;
  });

  test(`${name}: live changes end with the connection`, async () => {
    const open = () => { // a device opened in the app: a new ctx at each use, one loaded set, events of the port and the device
      const on = {}, bus = (o) => Object.assign(o, { on: (k, f) => { (on[k] ||= []).push(f); return () => { on[k] = on[k].filter((x) => x !== f); }; } });
      const a = apiOf(M), loaded = new Set(); Object.defineProperty(a, 'ctx', { get: () => ({ channel: 0, loaded }) });
      Object.assign(a.g, { entry: { id: 'x' }, host: { library: { put: async () => {} } }, transport: bus({}), emit() {} }); bus(a.g);
      return { a, fire: (k) => (on[k] || []).slice().forEach((f) => f()), left: () => (on.connection || []).length };
    };
    const [start] = prog.actions, d = P.make([...P.ALG.keys()][1], 'Mine'), live = (a) => prog.sendParam(null, 0, d, a.ctx) !== null;
    prog.target.set(2);
    const x = open(), y = open();
    await start.run(x.a); assert.equal(live(x.a), true);
    assert.equal(live(y.a), false, 'another unit: off without a new backup'); assert.equal(prog.nameField.send(d, y.a.ctx), null); assert.match(prog.warning(y.a.ctx), /^Live changes are off/);
    await start.run(y.a); assert.equal(live(y.a), true); assert.equal(M.unit.loaded, 2);
    y.fire('connection'); assert.equal(live(y.a), false, 'the port was opened again'); assert.equal(M.unit.loaded, null); assert.equal(M.unit.map, null);
    const put = y.a.g.host.library.put; y.a.g.host.library.put = async () => y.fire('connection');
    await assert.rejects(start.run(y.a), /connection changed/); assert.equal(live(y.a), false); y.a.g.host.library.put = put;
    await start.run(y.a); assert.equal(y.left(), 1, 'one listener'); y.fire('destroyed'); assert.equal(live(y.a), false, 'the device was closed'); assert.equal(y.left(), 0);
    M.unit.target = 0;
  });

  test(`${name}: a unit with another OS is refused before anything else is read or written`, async () => {
    const api = apiOf(M), handle = api.sim.handle; let n = 0;
    api.sim.handle = (m) => { n++; return m[6] === 0 ? [Uint8Array.from([0xf0, 0, 0, 0x10, 0, id, 0x41, 0, 0x11, 1, 0x20, 0xf7])] : handle(m); };
    await assert.rejects(M.readSettings(api), /does not have/); assert.equal(n, 1);
    await assert.rejects(M.sendSettings({ ...api, data: M.initSettings() }), /does not have/); assert.equal(n, 2);
  });

  test(`${name}: algorithm change, links, linked pages`, () => {
    const keys = [...P.ALG.keys()], d = P.make(keys[0], 'X'), alg = prog.params.find((p) => p.key === 'alg');
    const kept = M.valueParams.find((p) => !view(p, d).hidden && p.section === 'effects' && p.options?.length > 60), v = kept.get(d) + 1; kept.set(d, v);
    const other = keys.find((k) => k !== d[0] && P.placeOf(P.make(k, ''), kept.key) >= 0);
    if (other) { writeParam(d, alg, other); assert.equal(kept.get(d), v, 'a module both have keeps its values'); }
    assert.equal(P.nameOf(d), 'X');
    const get = (k) => prog.params.find((p) => p.key === k); get('l1_cc').set(d, 7);
    assert.ok(d[P.AT.nl] >= (name === 'RP-10' ? 1 : 2)); assert.deepEqual(P.decode(P.encode(d)).d, d); assert.equal(view(get('l1_max'), d).hidden, false); assert.equal(view(get('l2_max'), d).hidden, true);
    const time = M.valueParams.find((p) => p.format && !view(p, P.make(keys.find((k) => M.valueParams.some((q) => q.format && P.placeOf(P.make(k, ''), q.key) >= 0)), '')).hidden) || null;
    if (time) { const k = keys.find((q) => P.placeOf(P.make(q, ''), time.key) >= 0), e = P.make(k, 'T'); time.set(e, 123); assert.equal(time.get(e), 123); assert.match(time.format(123), /^0\.123 s/); get('l0_cc').set(e, 1); get('l0_par').set(e, P.placeOf(e, time.key)); assert.equal(view(get('l0_max'), e).max, time.max); assert.equal(get('l0_max').get(e), time.max); }
    const rt = M.valueParams.find((p) => /RT60/.test(p.label)), k = keys.find((q) => P.placeOf(P.make(q, ''), rt.key) >= 0), e = P.make(k, 'R'), size = M.valueParams.find((p) => p.group === rt.group && /Size/.test(p.label));
    size.set(e, 0); const one = view(rt, e).options[15][1]; size.set(e, 1); assert.notEqual(view(rt, e).options[15][1], one, 'the times follow the Size');
  });

  test(`${name}: settings are read first, only what differs is written`, async () => {
    const api = apiOf(M), d = await sett.fetch(api), s = Uint8Array.from(d);
    for (const p of sett.params) { const q = view(p, s), x = readParam(s, p); if (!q.hidden && q.options) assert.ok(q.options.some(([a]) => a === x), `${p.key} ${x}`); }
    assert.equal(await M.sendSettings({ ...api, data: s }), 0);
    const set = (k, v) => writeParam(s, sett.params.find((p) => p.key === k), v);
    set('map7', 150); set('dev0', 3); set('send5', 128); set('merge', 1);
    assert.equal(await M.sendSettings({ ...api, data: s }), 4); assert.deepEqual(await M.readSettings(api), s);
    const smp = [...P.ALG.keys()].map((v) => P.make(v, '')).find((x) => P.placesOf(x).list.some((q) => /^S(ample|mpl) Stop/.test(q.p?.name))), lk = (k) => prog.params.find((p) => p.key === k); lk('l0_cc').set(smp, 1);
    lk('l0_par').set(smp, P.placesOf(smp).list.findIndex((q) => /^S(ample|mpl) Stop/.test(q.p?.name))); assert.equal(lk('l0_max').get(smp), { 'TSR-24S': 5000, 'TSR-24': 50, 'TSR-12': 15, 'RP-10': 1500 }[name], 'sampler links: ms on OS 2 and the RP-10, 0.1 s else');
    if (name !== 'TSR-12' && name !== 'RP-10') {
      set('g0_cc', 9); const p = sett.params.find((x) => x.key === 'g0_par'); p.set(s, p.options[40][0]); set('g1_cc', 3); // sorted by controller
      assert.deepEqual(M.globals(s).map((x) => x.cc), [3, 9]); set('g0_cc', 0x81); assert.deepEqual(M.globals(s).map((x) => x.cc), [9]);
      for (let i = 1; i < 20; i++) set(`g${i}_cc`, 9 + i); assert.equal(M.globals(s).length, 20);
      await M.sendSettings({ ...api, data: s }); assert.deepEqual(M.globals(await M.readSettings(api)), M.globals(s));
    }
    set('channel', 5); await M.sendSettings({ ...api, data: s }); assert.deepEqual(api.sim.handle(M.askHeader(0)), []); assert.equal(api.sim.handle(M.askHeader(5)).length, 1);
  });

  test(`${name}: translator, library, Init`, () => {
    const d = P.make([...P.ALG.keys()][5], 'Trans'), c = M.toCommon(d);
    assert.deepEqual(M.fromCommon(JSON.parse(JSON.stringify(c))).data, d);
    const r = M.fromCommon({ name: 'Other', effects: { reverb: { type: 'HALL', time: 0.8, level: 0.5 }, chorus: { rate: 0.5, depth: 0.5, level: 0.5 } } });
    assert.match(P.algName(r.data), /./); assert.ok(r.report.approximated.length > 1); assert.equal(P.nameOf(r.data), 'Other'); assert.ok(M.toCommon(r.data).effects.reverb);
    for (const [, O] of ALL) { const x = O.fromCommon(c); assert.ok(x.data.length === O.P.SIZE && O.P.ALG.has(x.data[0])); }
    const items = def.libraryItems([M.programMessage(2, d, 0), Uint8Array.of(0xf0, 0, 0, 0x10, 0, id, 0x22, 0, 0xf7)]);
    assert.deepEqual([items[0].name, items[0].object, items[1].object], ['Trans', 'program', null]);
    assert.ok(P.ALG.has(prog.init()[0]));
  });
}

for (const [name, M] of [['TSR-24S', S], ['TSR-24', T]]) test(`${name}: a program with an algorithm made on the unit brings that algorithm along`, async () => {
  const { P, def } = M, prog = def.objects[0], { AT } = P, alg = [...P.ALG.values()][3];
  // a record of our own with the modules of a factory algorithm: 11 offsets, the modules, then nothing the editor reads
  const record = (letter) => { const mods = alg.mods, n = 23 + 23 * mods.length, u = new Uint8Array(n + 40); for (let i = 0; i < 11; i++) { u[2 * i] = n + i & 255; u[2 * i + 1] = (n + i) >> 8; } u[22] = mods.length; mods.forEach((m, i) => { u[23 + 23 * i] = m.id; u[25 + 23 * i] = i ? m.letter : letter; u[26 + 23 * i] = m.n; }); return u; };
  const own = (title, letter) => { const d = P.make(alg.v, title); d[0] = 0; assert.ok(P.setOwn(d, record(letter))); return d; }, api = apiOf(M), { ctx, sim } = api, a = own('Mine', 65), c = own('Yours', 66), kinds = (l) => l.map((m) => M.parse(m).kind);
  assert.equal(shown(M, a).length, shown(M, P.make(alg.v, 'x')).length); assert.deepEqual(kinds(prog.slots.store(0, 2, ctx, a)), ['program', 'algorithm']); assert.equal(def.gapAfter(M.algorithmMessage(record(65), 0)), 4500);
  api.send(prog.slots.store(0, 2, ctx, a)); api.send(prog.slots.store(0, 5, ctx, c)); api.send(prog.slots.store(0, 6, ctx, a)); assert.equal(sim.state.algs.length, 2, 'each algorithm once');
  const r = await prog.slots.fetch(api, 0, 5); assert.equal(r[0], 1); assert.deepEqual(P.ownOf(r), record(66)); assert.deepEqual(r.slice(1), c.slice(1)); assert.deepEqual((await prog.slots.fetch(api, 0, 6)).slice(1), a.slice(1));
  // files: the two messages are one item; a program without its algorithm is asked about
  const syx = prog.toSyx(r, ctx), msgs = def.libraryItems([syx.slice(0, syx.indexOf(0xf7) + 1), syx.slice(syx.indexOf(0xf7) + 1)]); assert.equal(msgs.length, 1); assert.equal(msgs[0].msgs.length, 2); assert.deepEqual(msgs[0].data, r); assert.deepEqual(prog.fromSyx(msgs[0].msgs), r);
  assert.equal(def.sendQuestion(msgs[0].msgs), null); assert.match(def.sendQuestion([msgs[0].msgs[0]]).text, /"Yours".*not in this file.*waits/); assert.ok(msgs[0].msgs.every((m) => def.skipOnSend(m) === null));
  const bad = record(65); bad[0] = 0xff; bad[1] = 0xff; assert.match(def.skipOnSend(M.algorithmMessage(bad, 0)), /no program/);
  assert.deepEqual(M.fromCommon(JSON.parse(JSON.stringify(M.toCommon(r)))).data, r); // through the Head Library too; an entry kept without the algorithm is not sent
  const old = M.toCommon(r); old.extra.data.length = AT.own; const o = M.fromCommon(old).data; assert.equal(o.length, P.SIZE); assert.throws(() => prog.sendAll.build(o, ctx), /does not have it/);
  writeParam(r, prog.params[0], alg.v); assert.equal(P.ownOf(r), null); assert.deepEqual(kinds(prog.slots.store(0, 1, ctx, r)), ['program']);
});

test('RP-10: preamp, numbered links, pedals', () => {
  const { P, def } = R, [prog, sett] = def.objects, d = P.make(0x40, 'Rig'), get = (k) => prog.params.find((p) => p.key === k);
  // a link keeps its number: the third alone is link number 2 of the record, seven bytes
  get('l2_cc').set(d, 21); get('l2_par').set(d, 3); const rec = P.encode(d), at = rec.indexOf(0, 1) + 1;
  assert.deepEqual(rec.slice(at, at + 8), [1, 2, 21, 3, 1, 0, 0, 0]); assert.deepEqual(P.decode(rec).d, d); assert.match(view(get('l2_par'), d).options[3][1], /^Distortion: Dist On/);
  const front = shown(R, d).filter((p) => p.section === 'preamp'); assert.equal(front.length, 30); assert.deepEqual([...new Set(front.map((p) => p.group))], ['Compressor', 'Distortion', 'Noise Gate', 'Output', 'Parametric EQ', 'Cabinet']);
  const dist = front.find((p) => p.label === 'Dist Type'); dist.set(d, 2); writeParam(d, get('alg'), 0x60); assert.equal(dist.get(d), 2, 'the preamp stays with another algorithm'); assert.equal(d[P.AT.nv], 32);
  const c = R.fromCommon({ name: 'Drive', effects: { distortion: { type: 'Overdrive', drive: 1, level: 1 } } }); assert.deepEqual(Array.from(c.data.slice(P.AT.values + 3, P.AT.values + 6)), [1, 2, 22]); assert.equal(c.data[0], 0x60); assert.equal(R.toCommon(c.data).effects.distortion.type, 'Overdrive');
  const s = R.initSettings(), pedal = (k) => sett.params.find((p) => p.key === k), text = (k) => view(pedal(k), s).options.find(([v]) => v === pedal(k).get(s))[1];
  assert.deepEqual([text('pedal1'), text('pedal6')], ['1', 'Toggle CC 21']); pedal('bank').set(s, 24); assert.deepEqual([text('pedal1'), text('pedal3'), text('pedal5')], ['Program Down', '1', 'List Up']);
  pedal('pedal2').set(s, 256 + 7); assert.deepEqual(Array.from(s.slice(R.S.pedals + 2 * 74, R.S.pedals + 2 * 75)), [1, 7]); pedal('bank').set(s, 0); assert.equal(text('pedal2'), '2');
});

test('TSR modules: every parameter has its texts', () => {
  for (const [, { P }] of ALL) for (const m of P.MODULE.values()) for (const p of m.params) if (p.t !== 'F' && !P.isTime(p.t)) { const L = P.listOf(p.t); assert.ok(L?.length > 1 && L.every(([, t]) => t && !/undefined/.test(t)), `${m.name} ${p.name} ${p.t}`); }
  assert.ok(MODULES.s2.length > 60);
});

test('TSR-12: the complete dump keeps the stored user programs in the Branch Library', async () => {
  const { installFakeDom, settle } = await import('./helpers/fakedom.js'); const restore = installFakeDom();
  try {
    const { GenericContext } = await import('../js/devices/generic/module.js'), kept = [], errors = [];
    const host = { demo: true, _t: null, get transport() { return this._t; }, useTransport(t) { this._t = t; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 800, bytesPerSecond: 3125 } } },
      device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { async put(e) { kept.push(e); return 1; }, async list() { return []; } }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, shell: { real: {} } };
    const g = new GenericContext(host, { id: 'digitech-tsr12', model: 'TSR-12' }, U.def); g.client.gapAfterFn = null;
    const a = U.P.make(70, 'First'), b = U.P.make(75, 'Second');
    for (const [n, d] of [[2, a], [90, b]]) g.transport.sim.handle(U.programMessage(n, d, 0));
    g.def.completeDump(g); for (let i = 0; i < 3000 && !kept.length && !errors.length; i++) await settle(1);
    assert.deepEqual(errors, []); assert.equal(kept.length, 1);
    const msgs = []; let m = []; for (const x of kept[0].bytes) { m.push(x); if (x === 0xf7) { msgs.push(Uint8Array.from(m)); m = []; } }
    assert.deepEqual(U.def.libraryItems(msgs).map((x) => x.label + ' ' + x.name), ['Program 3 First', 'Program 91 Second']);
    assert.deepEqual(U.parse(msgs[1]).data, b);
  } finally { restore(); }
});
