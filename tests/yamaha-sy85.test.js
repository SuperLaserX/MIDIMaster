// Yamaha SY85: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-sy85.md). Its own program: yamaha-sy85-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-sy85.js';
import tg500 from '../js/devices/defs/yamaha-tg500.js';
import * as F from '../js/devices/defs/yamaha-sy85-format.js';
import * as D from '../js/devices/defs/yamaha-tg500-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, R, P, M, S, Q] = def.objects, SOUNDS = [V, R, P, M];
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
const seq = (a, n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(a + i));
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  const api = { g, ctx, data: V.init(), send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }) };
  return { sim, handle, sent, api, ctx };
}
function full(o) {
  const d = o.init();
  if (o === V) d[0x84] = 1;
  if (o === P) for (let n = 0; n < 4; n++) d[F.layerAt(n) + 1] = 0x80;
  if (o === M) for (let n = 0; n < 16; n++) d[F.partAt(n) + 1] = n & 1 ? 0x80 : 0xc0;
  return d;
}

test('the messages: checked and taken apart', () => {
  const ctx = { deviceId: 2 };
  for (const [kind, length] of [['voice', 239], ['drum', 709], ['performance', 290], ['multi', 288], ['system', 258], ['sequencer', 68]]) {
    const d = Uint8Array.from({ length: F.SIZE[kind] }, (_, i) => (i * 37) & (i === 0x3a ? 63 : 127)), m = F.dumpMsg(ctx, kind, 0, 3, d);
    if (kind === 'voice') d[F.LAST_OFFSET] = 128;
    assert.equal(m.length, length, kind);
    assert.deepEqual(F.parseDump(m).data, d, kind);
    assert.ok(def.recognise(Uint8Array.from(m)) && def.isRequest(F.askDump(ctx, kind)));
    m[40] ^= 1;
    assert.equal(F.parseDump(m), null);
    for (let i = 0; i < F.SIZE[kind]; i++) { const a = F.addressOf(kind, i); if (a) assert.deepEqual(F.placeOf({ group: a[0], sub: a[1], param: a[2] }), { kind, at: i }, `${kind} ${i}`); else assert.ok(i >= 0x0a && i < 0x24); }
  }
  const eight = F.INIT.voice(); eight[0x58] = 244; eight[0x9e] = 200; eight[0x82] = 0x9b; eight[F.LAST_OFFSET] = 70;
  assert.deepEqual(F.parseDump(F.dumpMsg(ctx, 'voice', 0, 0, eight)).data, F.asDumped('voice', eight));
  assert.deepEqual(F.afterDump(ctx, 'voice', eight).map((m) => (m[6] << 7) | m[7]), [0x82, F.LAST_OFFSET], 'what the dump leaves out follows as settings');
  assert.ok(!def.recognise([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7]));
});

test('its dumps and a TG500\'s are told apart where they differ', () => {
  const ctx = { deviceId: 0 }, T = tg500.objects, own = F.INIT.voice(), theirs = T[0].toSyx(own, ctx);
  assert.ok(!def.recognise(theirs) && !tg500.recognise(V.toSyx(own, ctx)) && !def.recognise(T[4].toSyx(T[4].init(), ctx)) && !tg500.recognise(S.toSyx(S.init(), ctx)));
  assert.equal(def.prefer([F.dumpMsg(ctx, 'performance', 3, 0, P.init())]), 2);
  assert.equal(def.prefer([F.dumpMsg(ctx, 'performance', 0, 0, P.init())]), 1);
  const preset = P.init(); preset[F.layerAt(0)] = 9; assert.equal(def.prefer([F.dumpMsg(ctx, 'performance', 0, 0, preset)]), 0);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const name = seq(F.NAME_AT, F.NAME_LEN);
  const left = {
    voice: [0, ...name, 0x39, 0x3a, 0x3b, 0x67, 0x71, 0x83, 0x87, 0x89], drum: [0, ...name, 0x39, 0x3a, 0x3b],
    performance: [0, ...name, 0x39, 0x3a, ...seq(0, 4).map((n) => F.layerAt(n) + 0x1a)], multi: [0, ...name, ...seq(0x39, 13)], system: [...seq(10, 11), ...seq(23, 9)], sequencer: [4, 5, 6, ...seq(10, 9), 0x14, ...seq(0x19, 7)],
  };
  for (const o of def.objects) {
    const has = new Set(o.params.map((p) => p.offset)), fx = !SOUNDS.includes(o) ? () => false : (i) => (i >= 0x0a && i < 0x16) || (i >= 0x18 && i < 0x24);
    assert.deepEqual(seq(0, o.size).filter((i) => !has.has(i) && !fx(i)), left[o.key], o.key);
    if (o.layout) { const groups = new Set(o.layout.map((l) => l.group)); assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), []); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    const sections = new Set(o.sections.map((s) => s.key)); assert.ok(o.params.every((p) => sections.has(p.section)), o.key);
  }
});

test('every setting goes into the unit, in every effect type', () => {
  const o = open();
  for (const obj of SOUNDS) {
    const d = full(obj), now = () => o.sim.buffer(obj.key);
    if (obj === M) o.sim.song();
    o.api.send(obj.sendAll.build(d, o.ctx));
    assert.deepEqual(now(), d, obj.key);
    for (let t = 0; t <= 90; t++) {
      for (const k of ['fx1type', 'fx2type']) { writeShown(d, by(obj, k), t, o.ctx); o.api.send(obj.sendParam(by(obj, k), t, d, o.ctx)); }
      for (const end of ['max', 'min']) for (const p of obj.params) {
        const v = view(p, d, o.ctx);
        if (v.hidden || /^(mode|fxmode|fx[12]type)$|on$|_plays$|bp\d$|bank/.test(p.key) || (t && p.setting === undefined)) continue;
        const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
        writeShown(d, p, value, o.ctx); o.api.send(obj.sendParam(p, value, d, o.ctx));
        assert.equal(readParam(now(), p), value, `${obj.key} ${p.key} ${v.label} ${end}`);
        assert.ok(String(formatParam(v, value)).length);
        if (p.key === 'ftype') { writeShown(d, p, 1, o.ctx); o.api.send(obj.sendParam(p, 1, d, o.ctx)); }
      }
      assert.deepEqual(now(), d, `${obj.key} type ${t}`);
    }
  }
  for (const obj of [S, Q]) {
    const d = obj.init(), at = o.sim.mem[obj.key]; at.set(d);
    for (const p of obj.params) { if (p.readOnly) continue; const q = view(p, d, o.ctx), v = q.options ? q.options.at(-1)[0] : paramRange(q).max; writeShown(d, p, v, o.ctx); o.api.send(obj.sendParam(p, v, d, o.ctx)); }
    assert.deepEqual(o.sim.mem[obj.key], d);
  }
});

test('read, store, choose; what plays decides what is sent', async () => {
  const o = open(), { api, ctx, sent, sim } = o;
  const v = await V.fetch(api);
  api.send(V.sendAll.build(v, ctx));
  writeShown(v, by(V, 'volume'), 90, ctx);
  assert.equal(list(V.sendParam(by(V, 'volume'), 90, v, ctx)).length, 1);
  const p = P.init(); writeShown(p, by(P, 'Avol'), 12, ctx);
  api.send(P.sendParam(by(P, 'Avol'), 12, p, ctx)); // a voice plays: the whole performance goes
  assert.deepEqual([sim.mem.playing, sim.mem.performance], ['performance', p]);
  // a multi: no message chooses it; its dump goes into the edit buffer, no memory changes
  const m = await M.fetch(api), before = sim.mem.multis.map((x) => Array.from(x));
  sim.song(); writeShown(m, by(M, 'p1_vol'), 12, ctx);
  const first = list(M.sendParam(by(M, 'p1_vol'), 12, m, ctx)); assert.ok(first.every((b) => b[0] === 0xf0)); api.send(first);
  writeShown(m, by(M, 'p1_vol'), 13, ctx); api.send(M.sendParam(by(M, 'p1_vol'), 13, m, ctx));
  assert.deepEqual(sim.mem.multi, m); assert.deepEqual(sim.mem.multis.map((x) => Array.from(x)), before);
  assert.equal(M.slots.recall, undefined);
  for (const [obj, bank, slot] of [[V, 0, 61], [V, 3, 0], [R, 2, 0], [P, 1, 63], [M, 0, 9]]) {
    const d = obj.setName(obj.init(), `Mine ${slot}`);
    if (obj === V) { d[0x82] = 0x9b; d[F.LAST_OFFSET] = 10; }
    sim.mem.system[F.PROTECT_AT] = 1;
    api.send(obj.slots.store(bank, slot, ctx, d));
    assert.ok(await obj.slots.stored(api, bank, slot, d), obj.key);
    if (obj === M) { assert.deepEqual(await obj.slots.fetch(api, bank, slot), d); continue; }
    sim.mem.playing = 'voice';
    api.send(obj.slots.recall(bank, slot, ctx));
    assert.deepEqual(await obj.fetch(api), F.asDumped(obj.key, d));
  }
  ctx.data.system = await S.fetch(api); // the unit's own device number stays when the system settings are sent
  const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[1] = 80;
  api.send(S.sendAll.build(sys, ctx));
  assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[1]], [1, 80]);
  // what is moved on the panel comes to the page
  assert.equal(V.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x55, 7)), v, ctx)[0x55], 7);
  assert.equal(readParam(V.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x0a, 3)), v, ctx), by(V, 'fx1_1')), 3);
  assert.equal(Q.receive(Uint8Array.from(F.change(ctx, 4, 2, 5, 99)), Q.init(), ctx)[0x15], 99);
  assert.equal(P.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x55, 7)), p, ctx), null);
  // nothing that erases, formats or tests: only dumps, their requests and settings of the known groups
  assert.ok(sent.every((x) => x[0] < 0xf0 || (x[3] === 0x7a ? x.length > 60 || x[2] >> 4 === 2 : (x[3] === 0x29 && x[4] <= 5) || x[3] === 4)));
});

test('lists, names, the kit table', () => {
  const ctx = { deviceId: 0, data: {}, names: { voice: new Map([['0:3', 'My Pad'], ['3:3', 'Other']]), drum: new Map([['0:0', 'My Kit']]), performance: new Map([['1:2', 'My Stack']]) } }, d = M.init();
  const text = (plays, bank, no) => { writeShown(d, by(M, 'p1_plays'), plays, ctx); writeShown(d, by(M, 'p1_bank'), bank, ctx); return view(by(M, 'p1_sound'), d, ctx).options.find(([x]) => x === no)[1]; };
  assert.deepEqual([text(2, 0, 3), text(2, 3, 3), text(2, 0, 63), text(1, 1, 2), text(2, 0, 9)], ['A4 My Pad', 'A4 Other', 'H8 My Kit', 'A3 My Stack', 'B2']);
  assert.ok(view(by(M, 'p2_vol'), d, ctx).hidden && !view(by(M, 'p1_vol'), d, ctx).hidden);
  const r = R.init(), [map] = R.kit.maps(r);
  assert.equal(map.kit.notes.length, 49);
  for (const c of R.kit.columns) assert.ok(R.kit.param('set', c.key, 36), c.key);
  for (const o of SOUNDS) { const x = o.init(); o.nameField.set(x, 'Long name \\ here'); assert.ok(o.name(x).length <= 8); }
  for (const c of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === c.params[0]), c.label);
  for (const o of def.objects) for (const p of o.params) assert.ok(!/\bMC\d/.test(p.label), p.label); // those are the TG500's names
  const v = V.init(), shown = () => V.params.filter((p) => p.setting !== undefined && !view(p, v, ctx).hidden).map((p) => view(p, v, ctx).label);
  writeShown(v, by(V, 'fx1type'), 1, ctx); writeShown(v, by(V, 'fx2type'), 0, ctx); assert.deepEqual(shown(), D.EFFECTS[1][1].filter(Boolean).map((s) => s[0]));
});

test('the complete dump comes back as library items', () => {
  const o = open(), msgs = [], steps = fullDumpSteps(def, { ...o.ctx, entry: {} });
  for (const s of steps) { assert.ok(s.entry); const [r] = o.handle(s.bytes(o.ctx)); assert.ok(s.accept(r), s.label); assert.ok(!steps.some((x) => x !== s && x.accept(r)), s.label); msgs.push(r); }
  const items = def.libraryItems(msgs);
  assert.deepEqual(['voice', 'drum', 'performance', 'multi', 'system', 'sequencer'].map((k) => items.filter((x) => x.object === k).length), [252, 4, 128, 10, 1, 1]);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  for (const x of items) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
});

test('translation: exact here, voices and drum sets exact to and from a TG500, sensible outside', () => {
  const o = open(), T = tg500.objects;
  for (const [obj, d] of [[V, o.sim.mem.banks[0].voices[1]], [R, o.sim.mem.banks[0].drum], [P, o.sim.mem.performances[0][3]], [M, o.sim.mem.multis[1]]]) {
    const c = obj.toCommon(d);
    assert.deepEqual(obj.fromCommon(c, obj.init()).data, d);
    const there = T.find((x) => x.key === obj.key).fromCommon(c, T.find((x) => x.key === obj.key).init()).data;
    if (obj === V || obj === R) assert.deepEqual(there, d, obj.key); else assert.equal(obj.name(there), obj.name(d));
    delete c.extra;
    const r = obj.fromCommon(c, obj.init());
    assert.equal(obj.name(r.data), obj.name(d));
    for (const p of obj.params) { const v = view(p, r.data, o.ctx); if (v.hidden) continue; const x = readParam(r.data, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${obj.key} ${p.key} ${x}`); }
    if (obj === P || obj === M) { // a TG500's names preset sounds this unit has not: translated, never taken over blindly
      const t = T.find((x) => x.key === obj.key), y = t.init(); y[obj === P ? F.layerAt(0) : F.partAt(0)] = 9; if (obj === P) y[F.layerAt(0) + 1] = 0x80;
      const z = obj.fromCommon(t.toCommon(y), obj.init()).data; assert.ok((z[obj === P ? F.layerAt(0) : F.partAt(0)] & 15) < 4);
    }
  }
  // a voice with a wave of the TG500's second bank: the nearest wave here
  const y = T[0].init(); y[0x57] = 1; y[0x58] = 10; const z = V.fromCommon(T[0].toCommon(y), V.init()); assert.equal(z.data[0x57] & 3, 0); assert.ok(z.data[0x58] >= 1 && z.data[0x58] <= 244);
});
