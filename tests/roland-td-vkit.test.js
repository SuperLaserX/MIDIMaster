// Roland TD-17, TD-07 and TD-02 (js/devices/defs/roland-td17.js, -td07.js, -td02.js over roland-td-vkit.js and -vdef.js): addresses, the kit in use, pads, effects, triggers, setup, complete dump, files,
// undo and the translator, in the simulator; expected bytes are written out from the MIDI Implementations. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import d17, { _test as T17 } from '../js/devices/defs/roland-td17.js';
import d07, { _test as T07 } from '../js/devices/defs/roland-td07.js';
import d02, { _test as T02 } from '../js/devices/defs/roland-td02.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { changeMessages } from '../js/devices/generic/generator.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' '), bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const shown = (p, d, c) => ({ ...p, ...(p.dynamic ? p.dynamic(d, c) : {}) }), ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const change = (o, d, key, v, c) => { const p = par(o, key); writeShown(d, p, v, c); return o.sendParam(p, readParam(d, p), d, c); };
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
function unit(def, T, name) {
  const MODEL = def.sysex.model, { P } = T;
  const apiOn = (S, c, sent) => ({ ctx: c, toast() {}, g: { demo: true, loadedKeys: c.loaded, client: {
    async send(b) { sent.push(b); S.handle(Uint8Array.from(b)); },
    async request(b, { collect, complete }) { sent.push(b); for (const x of S.handle(Uint8Array.from(b))) collect({ raw: x }, Uint8Array.from(x)); if (complete && !complete()) throw new Error('No answer'); },
  } } });
  const obj = (k) => def.objects.find((o) => o.key === k);
  return {
    def, T, P, MODEL, obj, name,
    one: (m) => { const p = parseDt1(m, MODEL); assert.ok(p?.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; },
    on: async (key) => { const S = def.simulate(), c = ctx(), sent = [], api = apiOn(S, c, sent), o = obj(key); Object.assign(P.view, { head: 0, input: 0, page: null }); return { S, c, sent, api, o, d: await o.fetch(api) }; },
  };
}
const A = unit(d17, T17, 'TD-17'), B = unit(d07, T07, 'TD-07'), C = unit(d02, T02, 'TD-02'), ALL = [A, B, C], KITS = [A, B];
const blockAt = (L) => ([k, i = null]) => { const b = L.blocks.find((x) => x.key === k && x.part === i); return [k, hex(b.addr), b.size]; };

test('the messages that Roland prints as examples', async () => {
  const a = await A.on('kit'); A.P.view.head = 1;
  assert.equal(bytes(change(a.o, a.d, 'pad.v.snare.tuning', 5, a.c)[0]), 'f0 41 10 00 00 00 4b 12 03 01 01 01 00 00 00 05 75 f7');
  const eq = A.P.KIT.blocks.find((b) => b.key === 'sound' && b.part === 1);
  assert.equal(bytes(rq1(A.MODEL, 0x10, intToAddr(A.T.A.address('kits', 0) + eq.addr + 5), 1)), 'f0 41 10 00 00 00 4b 11 03 00 21 05 00 00 00 01 56 f7');
  const b = await B.on('kit'); B.P.view.head = 1;
  assert.equal(bytes(change(b.o, b.d, 'pad.v.snare_tom.tuning', 5, b.c)[0]), 'f0 41 10 00 00 00 75 12 03 00 61 01 00 05 16 f7');
  assert.equal(bytes(rq1(B.MODEL, 0x10, intToAddr(B.T.A.address('kits', 0) + B.P.KIT.blocks.find((x) => x.key === 'sound' && x.part === 1).addr + 14), 1)), 'f0 41 10 00 00 00 75 11 03 00 21 0e 00 00 00 01 4d f7');
  const c = await C.on('trigger'); C.P.view.input = 1;
  const type = par(c.o, 'i.type').options.find((x) => x[1] === 'PDX12')[0];
  assert.equal(bytes(change(c.o, c.d, 'i.type', type, c.c)[0]), 'f0 41 10 00 00 00 00 1e 12 02 00 02 00 15 67 f7');
  assert.equal(bytes(rq1(C.MODEL, 0x10, [1, 0, 0, 1], 2)), 'f0 41 10 00 00 00 00 1e 11 01 00 00 01 00 00 00 02 7c f7', 'the metronome\'s pan');
});

test('the address map: blocks, sizes, first and last places', () => {
  assert.deepEqual([['common'], ['midi'], ['room'], ['reverb'], ['comp'], ['mfx'], ['sound', 0], ['sound', 19], ['main', 19], ['sub', 0], ['sub', 19], ['vmain', 0], ['vmain', 19], ['vsub', 0], ['vsub', 19]].map(blockAt(A.P.KIT)), [
    ['common', '00 00 00 00', 43], ['midi', '00 00 01 00', 96], ['room', '00 00 03 00', 10], ['reverb', '00 00 04 00', 14], ['comp', '00 00 05 00', 23], ['mfx', '00 00 10 00', 134], ['sound', '00 00 20 00', 28], ['sound', '00 00 33 00', 28],
    ['main', '00 00 53 00', 9], ['sub', '00 00 60 00', 9], ['sub', '00 00 73 00', 9], ['vmain', '00 01 00 00', 65], ['vmain', '00 01 13 00', 65], ['vsub', '00 01 20 00', 65], ['vsub', '00 01 33 00', 65]]);
  assert.deepEqual([['common'], ['midi'], ['mfx'], ['sound', 14], ['main', 0], ['main', 14], ['vmain', 0], ['vmain', 14], ['room'], ['overhead']].map(blockAt(B.P.KIT)), [
    ['common', '00 00 00 00', 27], ['midi', '00 00 01 00', 76], ['mfx', '00 00 10 00', 134], ['sound', '00 00 2e 00', 25], ['main', '00 00 40 00', 16], ['main', '00 00 4e 00', 16], ['vmain', '00 00 60 00', 33], ['vmain', '00 00 6e 00', 33], ['room', '00 01 10 00', 17], ['overhead', '00 01 20 00', 7]]);
  assert.deepEqual([A.T.A.address('kits', 0), A.T.A.address('kits', 99), B.T.A.address('kits', 49)].map(hex), ['03 00 00 00', '04 46 00 00', '03 62 00 00']);
  for (const [u, inputs, size, setup] of [[A, 10, 45, [['click', '00 00 02 00', 7], ['usb', '00 00 03 00', 4]]], [B, 9, 13, [['click', '00 00 00 00', 7], ['usb', '00 00 01 00', 4]]], [C, 9, 13, [['current', '00 00 00 00', 1], ['click', '01 00 00 00', 7]]]]) {
    assert.deepEqual([['misc'], ['input', 0], ['input', inputs - 1]].map(blockAt(u.P.TRIGGER)), [['misc', '00 00 00 00', size], ['input', '00 00 01 00', 10], ['input', `00 00 0${inputs.toString(16)} 00`, 10]]);
    assert.deepEqual([hex(u.T.A.address('trigger')), ...setup.map(([k]) => blockAt(u.P.SETUP)([k]))], ['02 00 00 00', ...setup]); assert.equal(hex(u.T.A.address('setup')), u === C ? '00 00 00 00' : '01 00 00 00');
  }
  assert.deepEqual(ALL.map(({ def }) => [...def.identity.family, ...def.identity.model]), [[0x4b, 3, 0, 0], [0x75, 3, 0, 0], [0x1e, 4, 0, 0]]);
  // every byte of a row belongs to one setting, and no two settings of a block overlap
  for (const u of ALL) for (const [n, [size, rows]] of Object.entries(u.P.BLOCKS)) { const used = new Uint8Array(size); for (const [o, k] of rows) for (let i = 0; i < k; i++) { assert.ok(o + i < size && !used[o + i], `${u.name} ${n} ${o}`); used[o + i] = 1; } }
});

test('each unit takes only messages of its own model', () => {
  for (const u of ALL) {
    const S = u.def.simulate(), a = [2, 0, 1, 0], m = dt1(u.MODEL, 0x10, a, [7]); S.handle(Uint8Array.from(rq1(u.MODEL, 0x10, a, 10)));
    S.handle(Uint8Array.from(m)); assert.equal(S.state.mem.get(addrToInt(a))[0], 7); assert.ok(u.def.recognise(m));
    for (const o of ALL) if (o !== u) { S.handle(Uint8Array.from(dt1(o.MODEL, 0x10, a, [9]))); assert.equal(o.def.recognise(m), false); }
    assert.equal(S.state.mem.get(addrToInt(a))[0], 7);
  }
});

test('every setting starts inside its range or list and has a card; every sound, input, group and effect type too', () => {
  for (const u of ALL) for (const o of u.def.objects) {
    const c = ctx(), view = u.P.view, look = (d, only = () => true) => { let n = 0; for (const p0 of o.params) if (only(p0)) {
      const p = shown(p0, d, c); if (p.hidden) continue; n++;
      const v = readParam(d, p), r = paramRange(p), t = `${u.name} ${o.key} ${p.key}`;
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${t} = ${v}`);
      if (p.others) continue;
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${t}: section ${p.section}`); assert.ok(o.layout.some((l) => l.group === p.group), `${t}: card ${p.group}`);
      for (const x of p.options ? [v] : [r.min, r.max]) assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, x)}`, /undefined|NaN|[Uu]nknown/, t);
    } return n; };
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); Object.assign(view, { head: 0, input: 0, page: null });
    const d = o.init(); look(d);
    if (o.key === 'kit') {
      for (view.head = 0; view.head < u.P.S; view.head++) assert.ok(look(d, (p) => p.group === 'V-Edit') >= 2, `V-Edit of ${u.P.heads[view.head]}`), look(d, (p) => p.section !== 'pads');
      view.head = 0;
      for (const [v] of par(o, 'fx.type').options) { writeParam(d, par(o, 'fx.type'), v); assert.ok(look(d, (x) => x.section === 'fx') >= 5, `effect ${v}`); }
      for (let i = 1; i < u.P.KNOWN; i++) { writeParam(d, par(o, 'pad.inst'), i); assert.ok(look(d, (x) => x.group === 'V-Edit') >= 2, `instrument ${i}`); }
    }
    if (o.key === 'trigger') for (; view.input < u.P.M.trigger.inputs.length; view.input++) look(d);
    view.input = 0;
  }
});

test('changes go into the kit that was read, nothing before one was; a change on every tab arrives', async () => {
  const more = { 'TD-17': [['room.room_type', 24], ['room.level', -30], ['reverb.time', 99], ['reverb.level', 60], ['comp.split_freq', 1600], ['comp.lo_threshold', -20], ['comp.lo_gain', -120], ['comp.balance', 1], ['pad.layer', 1], ['pad.fade', 90], ['pad.reverb', -601], ['sub.inst', 208], ['sub.level', -5], ['xstick', 1]], 'TD-07': [['room.type', 19], ['room.time', -64], ['overhead.level', 120], ['overhead.type', 11], ['pad.trans.release', -100], ['pad.trans.gain', -120], ['pad.overhead', -601]] };
  for (const u of KITS) {
    const o = u.obj('kit'), cold = ctx(), last = u.P.S - 1, w = u === A ? 3 : 2, n = (x) => String(x).padStart(w, '0');
    assert.equal(change(o, o.init(), 'volume', -30, cold), null); assert.equal(o.nameField[0].send(o.init(), cold), null); assert.match(o.warning(cold), /changes stay in the editor/);
    const { S, c, api, sent } = await u.on('kit'); sent.length = 0;
    const d = await o.slots.fetch(api, 0, 41);
    assert.equal(o.name(d), 'Kit 42'); assert.deepEqual(u.one(sent[0]), ['00 00 00 00', [41]], 'Edit selects the kit first'); assert.match(o.note(c), new RegExp(`into kit ${n(42)}`)); assert.equal(o.warning(c), ''); assert.equal(o.badge(api.g).text, `Kit ${n(42)}`);
    assert.deepEqual(u.one(change(o, d, 'volume', -100, c)[0]), [u === A ? '03 52 00 1c' : '03 52 00 0c', [15, 15, 9, 12]], '-10.0 dB');
    u.P.view.head = last;
    for (const [k, v] of [['volume', 60], ['hhbal', -5], ['pad.pan', -30], ['pad.eq.lg', -15], ['pad.inst', 5], ['p5.level', -601], [`p${last}.pan`, 7], ['midi.kick', 128], ['midi.hi_hat_pedal', 9], ['fx.type', 5], ['fx.5.6', 100], ['fx.level', -1], ...more[u.name]]) { const l = change(o, d, k, v, c); assert.ok(l?.length, k); for (const m of l) S.handle(Uint8Array.from(m)); assert.equal(readParam(d, par(o, k)), v, k); }
    const now = await o.slots.fetch(api, 0, 41); for (const p of o.params) if (!p.local && !shown(p, d, c).hidden) assert.equal(readParam(now, p), readParam(d, p), p.key); assert.deepEqual(now, d);
    assert.ok(o.receive(dt1(u.MODEL, 0x10, [0, 0, 0, 0], [6]), d, c)); assert.match(o.note(c), new RegExp(`into kit ${n(42)}.*plays kit ${n(7)}`));
    assert.equal(o.receive(dt1(u.MODEL, 0x10, [3, 0, 0, 0], [65]), d, c), null, 'another kit\'s data'); assert.equal(o.receive(dt1(u.MODEL, 0x10, [3, 0x52, 0, 0], [65]), d, c)[0], 65);
    o.nameField[0].set(d, 'Test kit'); assert.deepEqual(u.one(o.nameField[0].send(d, c)[0]), ['03 52 00 00', [...'Test kit    '].map((x) => x.charCodeAt(0))]);
    assert.deepEqual(S.handle(Uint8Array.of(0xc9, 3)), []); assert.equal(o.name(await o.fetch(api)), 'Kit 4', 'a program change selects a kit');
  }
});

test('instrument, effect, compressor and pad type: only the choice is sent, then the unit is asked for what it set', async () => {
  const { c, o, d } = await A.on('kit'); A.P.view.head = 1;
  const ask = (a, n) => bytes(rq1(A.MODEL, 0x10, a, n)), names = () => o.params.filter((p) => p.group === 'V-Edit' && !shown(p, d, c).hidden).map((p) => p.label);
  const m = change(o, d, 'pad.inst', 52, c); assert.deepEqual(A.one(m[0]), ['03 00 41 00', [0, 0, 3, 4, 0, 0, 0, 0, 0]]); assert.deepEqual(m.slice(1).map(bytes), [ask([3, 0, 0x41, 0], 9), ask([3, 1, 1, 0], 65)]);
  assert.deepEqual(names(), ['Tuning', 'Muffling']);
  for (const [v, l] of [[36, ['Tuning', 'Muffling', 'Strainer adjust']], [1, ['Tuning', 'Muffling', 'Snare Buzz']], [138, ['Size (inch)', 'Fixed']], [175, ['Size (inch)', 'Muffling']], [300, ['Pitch', 'Decay']], [20, ['Pitch', 'Decay']]]) { change(o, d, 'pad.inst', v, c); assert.deepEqual(names().map((x) => x.toLowerCase()), l.map((x) => x.toLowerCase()), String(v)); }
  assert.deepEqual(A.one(change(o, d, 'pad.group', A.P.GROUPS?.length ?? 17, c)[0])[1].length, 9); assert.equal(readParam(d, par(o, 'pad.inst')), A.P.instOf(d, 'main', 1)); assert.ok(d[A.P.KIT.at('main', 1) + 8] === 1, 'the group of user samples');
  const f = change(o, d, 'fx.type', 27, c); assert.deepEqual([A.one(f[0]), bytes(f[1])], [['03 00 10 00', [27]], ask([3, 0, 0x10, 0], 134)]);
  assert.deepEqual(change(o, d, 'comp.type', 4, c).map(bytes), [bytes(dt1(A.MODEL, 0x10, [3, 0, 5, 1], [4])), ask([3, 0, 5, 0], 23)]);
  const lo = () => !!shown(par(o, 'comp.lo_gain'), d, c).hidden; change(o, d, 'comp.split_freq', 0, c); assert.equal(lo(), true); change(o, d, 'comp.split_freq', 20, c); assert.equal(lo(), false);
  for (const u of ALL) { const t = await u.on('trigger'); u.P.view.input = 8; const x = change(t.o, t.d, 'i.type', 3, t.c); assert.deepEqual([u.one(x[0]), bytes(x[1])], [['02 00 09 00', [3]], bytes(rq1(u.MODEL, 0x10, [2, 0, 9, 0], 10))], u.name); }
  const s = await B.on('kit'), sees = () => s.o.params.filter((p) => p.group === 'V-Edit' && !p.local && !shown(p, s.d, s.c).hidden).map((p) => p.label);
  assert.deepEqual(sees(), ['Tuning', 'Muffling', 'Head', 'Beater']); assert.equal(change(s.o, s.d, 'pad.as', 5, s.c), null, 'the choice of settings stays in the editor'); assert.deepEqual(sees(), ['Pitch', 'Decay']); B.P.view.page = null;
  const n = change(s.o, s.d, 'pad.inst', 143, s.c); assert.deepEqual(n.map(bytes), [bytes(dt1(B.MODEL, 0x10, [3, 0, 0x40, 0], [0, 0, 8, 15])), bytes(rq1(B.MODEL, 0x10, [3, 0, 0x40, 0], 16)), bytes(rq1(B.MODEL, 0x10, [3, 0, 0x60, 0], 33))]);
});

test('instrument lists of the Data Lists', () => {
  assert.equal(A.P.KNOWN, 311); assert.equal(A.P.groups.reduce((n, g) => n + g[2], 0), 310); assert.equal(B.P.KNOWN, 144); assert.deepEqual([A.P.MFX.length, B.P.MFX.length], [41, 30]);
  assert.deepEqual([1, 36, 52, 310].map((i) => A.P.groupOf(i)), ['KICK', 'SNARE', 'CROSS STICK', 'SOUND FX']); assert.deepEqual([B.P.insts[1], B.P.insts[143]], ['Hard 1 K', '727 Quijada']);
  assert.deepEqual(par(C.obj('setup'), 'kit.kitnum').options.at(-1), [15, '16 Percussion']);
});

test('undo reaches pads that no tab shows any more', async () => {
  for (const u of KITS) {
    const { S, c, api, o, d } = await u.on('kit'), was = Uint8Array.from(d), send = (l) => { for (const m of l) S.handle(Uint8Array.from(m)); };
    u.P.view.head = 1; for (const [k, v] of [[u === A ? 'pad.v.snare.tuning' : 'pad.v.snare_tom.tuning', 40], ['pad.eq.lg', -7], ['pad.level', -20], ['pad.pan', 5]]) send(change(o, d, k, v, c)); u.P.view.head = 6;
    const report = {}, l = changeMessages(o, d, was, c, { report }); assert.ok(report.complete); assert.ok(l.length < 10, `${l.length} messages`); for (const x of l) send(x.out); assert.deepEqual(await o.fetch(api), was, u.name);
  }
});

test('TD-02: the kit list selects a kit at once; the metronome', async () => {
  const { S, c, o, d, api } = await C.on('setup');
  assert.deepEqual(C.one(change(o, d, 'kit.kitnum', 9, c)[0]), ['00 00 00 00', [9]]); assert.deepEqual(C.one(change(o, d, 'click.level', -601, c)[0]), ['01 00 00 03', [15, 13, 10, 7]]);
  S.handle(Uint8Array.of(0xc9, 12)); assert.equal(readParam(await o.fetch(api), par(o, 'kit.kitnum')), 12); assert.equal(readParam(o.receive(dt1(C.MODEL, 0x10, [0, 0, 0, 0], [3]), d, c), par(o, 'kit.kitnum')), 3);
  assert.ok(C.def.objects.every((x) => x.mainlib === false), 'no sound to translate');
});

test('a whole send and a store name the place and ask first', async () => {
  for (const u of KITS) {
    const { S, c, api, o } = await u.on('kit'), d = await o.slots.fetch(api, 0, 9); o.setName(d, 'New kit');
    assert.match(o.sendAll.question(d, c), /"New kit" into kit 0?10 /); assert.match(o.sendAll.question(d, ctx()), /No kit was read/); assert.match(o.slots.storeQuestion(0, 49, { ...c, names: { kit: new Map([['0:49', 'Old']]) } }, d), /as kit 0?50\? It holds "Old"/);
    const m = o.sendAll.build(d, c); assert.equal(m.length, u.P.KIT.blocks.length); m.forEach((x) => S.handle(Uint8Array.from(x)));
    assert.deepEqual(await o.slots.fetch(api, 0, 9), d); assert.equal(await o.slots.fetchName(api, 0, 9), 'New kit'); assert.equal(await o.slots.fetchName(api, 0, 8), 'Kit 9');
  }
  for (const u of ALL) for (const k of ['trigger', 'setup']) { const { c, o, d, sent } = await u.on(k); assert.match(o.sendAll.question(d, c), new RegExp(`the ${u.name}, over its own\\?`)); assert.equal(o.sendAll.memory, undefined); assert.ok(sent.every((m) => parseDt1(m, u.MODEL)?.ok !== true), 'reading writes nothing'); }
});

test('complete dump and files: every object once, named; a cut one is refused', () => {
  for (const [u, n] of [[A, 102], [B, 52], [C, 2]]) {
    const R = u.def.requests, S = u.def.simulate(), c = ctx(); assert.equal(R.length, n);
    const got = [0, 1, n - 1].slice(0, n).filter((x, i, a) => a.indexOf(x) === i).flatMap((i) => { const l = R[i].bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(R[i].expect(l), R[i].label); assert.ok(!R[i].expect(l.slice(1))); return l; });
    assert.deepEqual(u.def.libraryItems(got).map((i) => [i.object, i.name]), [['setup', ''], ['trigger', ''], ...(u === C ? [] : [['kit', `Kit ${n - 2}`]])]);
    for (const o of u.def.objects) { const d = o.init(); o.setName?.(d, 'File'); const m = o.toSyx(d, c); assert.deepEqual(o.fromSyx(m), d, o.key); assert.equal(o.fromSyx(m.slice(1)), null, o.key); assert.ok(m.every((x) => parseDt1(x, u.MODEL).data.length <= 256)); }
  }
});

test('translator: the same kit whole; without the bytes notes, instruments, volume, pan and send; another unit\'s kit', () => {
  for (const u of KITS) {
    const o = u.obj('kit'), d = o.init(), io = (x, k, v) => (v === undefined ? readParam(x, par(o, k)) : writeParam(x, par(o, k), v)), last = u.P.S - 1; o.setName(d, 'Whole'); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
    io(d, 'p3.inst', 100); io(d, 'p3.level', -100); io(d, 'p3.pan', -15); io(d, u === A ? 'p3.reverb' : 'p3.room', -200); io(d, `p${last}.inst`, 0);
    const c = o.toCommon(d); delete c.extra; assert.equal(c.notes.length, last); const { data, report } = o.fromCommon(c, o.init());
    assert.deepEqual(['p3.inst', 'p3.level', 'p3.pan', u === A ? 'p3.reverb' : 'p3.room', `p${last}.inst`].map((k) => io(data, k)), [100, -100, -15, -200, 0]); assert.match(report.mapped.join(), new RegExp(`${last} instrument\\(s\\) by name`));
    for (let i = 0; i < last; i++) assert.equal(io(data, `p${i}.inst`), io(d, `p${i}.inst`), `sound ${i}`);
    const gm = o.fromCommon({ kind: 'rhythm', name: 'GM', notes: [{ note: 35 }, { note: 38, level: 1, pan: 0 }, { note: 42 }] }, o.init()).data; assert.deepEqual(['p0.inst', 'p1.inst', 'p1.level', 'p2.inst'].map((k) => io(gm, k)), u === A ? [1, 36, 0, 0] : [1, 20, 0, 0]);
    assert.match(o.fromCommon({ kind: 'rhythm', notes: [] }, o.init()).report.dropped.join(), /no drum notes/);
  }
});
