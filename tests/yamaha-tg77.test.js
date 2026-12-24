// Yamaha TG77: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-tg77.md). Its own program: yamaha-tg77-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-tg77.js';
import sy99 from '../js/devices/defs/yamaha-sy99.js';
import sy55 from '../js/devices/defs/yamaha-sy55.js';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import * as F from '../js/devices/defs/yamaha-tg77-format.js';
import * as F9 from '../js/devices/defs/yamaha-sy99-format.js';
import * as D from '../js/devices/defs/yamaha-tg77-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, R, M, P, T, S] = def.objects;
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : out.length ? [out] : []);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
const run = (at, n) => Array.from({ length: n }, (_, i) => at + i);
const used = (kind, d) => F.dumpMsg({}, kind, 0, 0, d);
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  sim.mem.system[F.DEVICE_AT] = 1;
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request: async (b, { match }) => { const raw = handle(b).find((x) => match(null, x)); if (!raw) throw new Error('no reply'); return { raw }; } } };
  const api = { g, ctx, data: V.init(), send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }), toast: (s) => { api.said = s; } };
  return { sim, handle, sent, api, ctx };
}

test('the messages: checked and taken apart', () => {
  const ctx = { deviceId: 2 };
  assert.equal(F.askDump(ctx, 'voice', 0, 5).length, 31);
  assert.ok(def.isRequest(F.askDump(ctx, 'pan', 0, 5)));
  const voices = run(0, 10).map((mode) => { const d = F.voiceInit(); d[F.MODE] = mode; return ['voice', d]; });
  for (const [kind, d] of [...voices, ['drum', F.drumInit()], ['multi', F.multiInit()], ['pan', F.panInit()], ['tuning', F.tuningInit()], ['system', F.systemInit()]]) {
    const m = F.dumpMsg(ctx, kind, 0, 3, d), x = F.open(m);
    assert.deepEqual([x.kind, x.no, x.from], [kind, 3, 0]);
    assert.deepEqual(x.data, d, kind);
    assert.ok(m.slice(1, -1).every((b) => b >= 0 && b < 128)); assert.ok(def.recognise(Uint8Array.from(m)));
    m[40] ^= 1; assert.equal(F.open(m), null);
  }
  for (const [kind, n] of [['voice', F.VOICE_SIZE], ['drum', F.DRUM_SIZE], ['multi', F.MULTI_SIZE]]) {
    const seen = new Set();
    for (let i = 0; i < n; i++) { const a = F.ADDRESS[kind](i), unused = kind !== 'multi' && i >= F.EFFECT + F.FX_SIZE && i < 0x49; if (!a || unused) continue; const [group, sub, param] = a; assert.equal(F.byteAt(kind, { group, sub, param }), i, `${kind} ${i}`); assert.ok(group !== 0x0d && group !== 0x0e); seen.add(a.join()); }
    assert.ok(seen.size > 100);
  }
  assert.deepEqual([D.WAVES.length, D.MODS.length, D.REVERBS.length, F.ALGORITHMS.length, F.TUNINGS.length, F.DRUM_SIZE, F.MULTI_SIZE], [112, 5, 41, 45, 64, 528, 170]);
  // no message ever goes to its buttons
  const o = open(); o.api.send(V.sendAll.build(V.init(), o.ctx)); o.api.send(V.slots.store(0, 1, o.ctx, V.init())); o.api.send(S.sendAll.build(S.init(), o.ctx));
  assert.ok(o.sent.every((m) => m[3] !== 0x34 || (m[4] !== 0x0d && m[4] !== 0x0e)));
  assert.ok(o.sent.every((m) => m[3] !== 0x34 || m[4] !== 0x0f || m[7] !== F.DEVICE_AT), 'never the device number');
  for (const m of o.sent) assert.ok(def.gapAfter(m) > 0);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const elements = [0, 1, 2, 3].flatMap((e) => [...run(F.mixAt(e) + 9, 4), ...[1, 2, 3, 4, 5, 6].flatMap((op) => [F.opAt(e, op) + 18, F.opAt(e, op) + 0x16, ...(op < 6 ? [F.opAt(e, op) + 0x14] : [])]), F.afmAt(e) + F.COMMON5 + 20, F.awmAt(e) + 25]);
  const none = run(F.EFFECT + F.FX_SIZE, 0x49 - F.EFFECT - F.FX_SIZE); // the SY99's effects: nothing here
  const left = {
    voice: [...run(1, 10), ...none, 0x61, 0x62, 0x63, 0x64, ...elements], drum: [...run(0, 11), ...none, ...run(0x49, 16), ...run(0x5b, 5), ...run(0x61, 4)], multi: [...run(0, 20), ...run(49, 9)], pan: run(17, 10), tuning: [...run(0, 128).map((i) => 2 * i + 1), ...run(256, 10)],
    system: [...run(0, 40), 0x2a, 0x2c, 0x2d, 0x2f, 0x31, ...run(0x36, 10)],
  };
  for (const o of def.objects) {
    const has = new Set(o.params.map((p) => p.offset));
    assert.deepEqual(run(0, o.size).filter((i) => !has.has(i)), left[o.key].sort((a, b) => a - b), o.key);
    if (o.layout) { const groups = new Set(o.layout.map((l) => l.group)); assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), []); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    if (o.sections) assert.deepEqual([...new Set(o.params.map((p) => p.section))].filter((s) => !o.sections.some((x) => x.key === s)), []);
  }
  for (const gal of V.galleries) assert.ok(by(V, gal.param) && V.sections.some((s) => s.key === gal.after));
});

test('every setting goes into the unit, in every voice mode and effect type', () => {
  const o = open();
  const sweep = (obj, kind, d, more = () => true) => {
    const now = () => (kind === 'multi' ? o.sim.mem.multi : o.sim.mem.voice);
    for (const end of ['max', 'min']) for (const p of obj.params) {
      const v = view(p, d, o.ctx);
      if (v.hidden || v.readOnly || !more(p) || /^(mode|fxmode|fx\dtype)$|_on$|_src$|_alg$|_fb\d$|type$/.test(p.key)) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
      writeShown(d, p, value, o.ctx); o.api.send(obj.sendParam(p, value, d, o.ctx));
      assert.equal(readParam(now(), p), readParam(d, p), `${p.key} ${v.label}`);
      assert.ok(String(formatParam(v, value)).length);
    }
    assert.deepEqual(used(kind, now()), used(kind, d));
  };
  for (let mode = 0; mode < 10; mode++) {
    const d = V.init(); d[F.MODE] = mode;
    for (let e = 0; e < 4; e++) for (const at of [F.afmAt(e) + F.FILTER, F.awmAt(e) + F.AWM_FILTER]) d[at] = d[at + 25] = 1;
    o.api.send(V.sendAll.build(d, o.ctx)); sweep(V, 'voice', d);
  }
  const drum = R.init(); o.api.send(R.sendAll.build(drum, o.ctx)); sweep(R, 'drum', drum);
  const multi = M.init(); for (let i = 0; i < 16; i++) multi[F.PART_AT + F.PART_SIZE * i] |= F.PART_ON;
  o.api.send(M.sendAll.build(multi, o.ctx)); sweep(M, 'multi', multi);
  const d = V.init(); o.api.send(V.sendAll.build(d, o.ctx));
  for (let n = 1; n <= 4; n++) for (const [t] of by(V, `fx${n}type`).options) {
    const p = by(V, `fx${n}type`);
    writeShown(d, p, t, o.ctx); o.api.send(V.sendParam(p, t, d, o.ctx));
    assert.deepEqual(used('voice', o.sim.mem.voice), used('voice', d), `effect ${n} type ${t}`);
    for (const q of V.params.filter((x) => new RegExp(`^fx${n}p`).test(x.key))) { const v = view(q, d, o.ctx); if (!v.hidden) { const { min, max } = paramRange(v), x = readParam(d, q); assert.ok(x >= min && x <= max, `${q.key} starts in its range`); } }
    sweep(V, 'voice', d, (q) => q.key.startsWith(`fx${n}`));
  }
  const s = S.init();
  for (const p of S.params) { if (p.readOnly) continue; const v = p.options ? p.options.at(-1)[0] : paramRange(p).max; writeShown(s, p, v, o.ctx); o.api.send(S.sendParam(p, v, s, o.ctx)); }
  for (const p of S.params) if (!p.readOnly) assert.equal(o.sim.mem.system[p.offset], s[p.offset], p.key);
});

test('read, store; what plays decides what is sent', async () => {
  const o = open(), { api, ctx, sim } = o, v = await V.fetch(api);
  assert.deepEqual(v, sim.mem.voices[0]);
  writeShown(v, by(V, 'volume'), 90, ctx);
  const first = list(V.sendParam(by(V, 'volume'), 90, v, ctx)); // the unit doesn't tell what plays: the whole voice first
  assert.deepEqual(first.map((m) => m[3]), [0x7a]); api.send(first); assert.deepEqual(sim.mem.voice, v);
  assert.deepEqual(list(V.sendParam(by(V, 'volume'), 90, v, ctx)).map((m) => m[3]), [0x34]);
  const m = M.init(); writeShown(m, by(M, 'p1_vol'), 12, ctx);
  api.send(M.sendParam(by(M, 'p1_vol'), 12, m, ctx));
  assert.deepEqual([sim.mem.playing, sim.mem.multi[F.PART_AT + 3]], ['multi', 12]);
  // a part that is off keeps its settings back until it is switched on
  writeShown(m, by(M, 'p2_vol'), 33, ctx); assert.deepEqual(list(M.sendParam(by(M, 'p2_vol'), 33, m, ctx)), []);
  writeShown(m, by(M, 'p2_on'), 1, ctx); api.send(M.sendParam(by(M, 'p2_on'), 1, m, ctx)); assert.deepEqual(sim.mem.multi, m);
  for (const [obj, slot] of [[V, 40], [R, 15], [M, 15]]) {
    const d = obj.setName(obj.init(), `Mine ${slot}`);
    sim.mem.system[F.PROTECT_AT] = 1;
    api.send(obj.slots.store(0, slot, ctx, d));
    assert.ok(await obj.slots.stored(api, 0, slot, d));
    assert.deepEqual(await obj.slots.fetch(api, 0, slot), d);
    assert.deepEqual(await obj.fetch(api), d); // Get: the memory read last here
    assert.equal(obj.slots.writable(1), false);
    assert.ok(!obj.slots.recall, 'no message that chooses a sound is known');
  }
  await assert.rejects(V.slots.fetch(api, 0, 62), /holds a drum set/);
  const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[0x29] = 80;
  api.send(S.sendAll.build(sys, ctx));
  assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[0x29]], [1, 80]);
});

test('pan tables and micro tunings: live only while the page shows a table of the unit', async () => {
  const o = open(), { api, ctx, sim } = o;
  for (const [obj, key, value, mem] of [[P, 'l2', 20, 'pans'], [T, 'n60', 62, 'tunings']]) {
    const d = await obj.slots.fetch(api, 0, 1), p = by(obj, key);
    assert.equal(obj.sendParam(p, value, obj.setName(obj.init(), 'Other'), ctx), null);
    await obj.slots.fetch(api, 0, 1);
    writeShown(d, p, value, ctx); const out = obj.sendParam(p, value, d, ctx); assert.equal(out.length, 1); api.send(out);
    assert.deepEqual(sim.mem[mem][1], d);
    const before = Uint8Array.from(d); obj.nameField.set(d, 'Mine'); api.send(obj.nameField.send(d, ctx, before)); assert.deepEqual(sim.mem[mem][1], d);
    const other = obj.init(); api.send(obj.slots.store(0, 0, ctx, other)); assert.ok(await obj.slots.stored(api, 0, 0, other));
  }
});

test('lists, names, the kit table, what the unit sends', () => {
  const ctx = { deviceId: 0, data: {}, names: { voice: new Map([['0:3', 'My Pad']]), drum: new Map([['0:15', 'My Kit']]), pan: new Map([['0:2', 'My Pan']]) } }, d = M.init();
  const text = (bank, voice) => { d[F.PART_AT + 1] = bank; return view(by(M, 'p1_voice'), d, ctx).options.find(([x]) => x === voice)[1]; };
  assert.deepEqual([text(0, 3), text(0, 63), text(1, 0), text(2, 16), text(0, 5)], ['IA04 My Pad', 'ID16 My Kit', 'P1-A01', 'P2-B01', 'IA06']);
  assert.ok(view(by(M, 'p2_vol'), d, ctx).hidden && !view(by(M, 'p1_vol'), d, ctx).hidden);
  const v = V.init(), r = R.init(), [map] = R.kit.maps(r);
  assert.equal(view(by(V, 'e1_pan'), v, ctx).options[2][1], 'I03 My Pan');
  assert.ok(map.kit.notes.length > 15 && map.kit.notes.some((n) => n.note === 36 && n.label === 'BD 1'));
  for (const c of R.kit.columns) assert.ok(R.kit.param('set', c.key, 36), c.key);
  for (const c of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === c.params[0]), c.label);
  // a wave beyond the stock ones stays what it is
  v[F.MODE] = 5; v.set([0, 200], F.awmAt(0)); assert.deepEqual(view(by(V, 'w1_wave'), v, ctx).options.at(-1), [200, 'Preset 201']);
  // a setting moved on the panel reaches the page of what plays only
  const moved = F.byteMsg(ctx, 'voice', Uint8Array.from(v, (x, i) => (i === 0x49 ? 7 : x)), 0x49), fx = F.byteMsg(ctx, 'voice', Uint8Array.from(v, (x, i) => (i === F.EFFECT + 2 ? 9 : x)), F.EFFECT + 2);
  assert.equal(V.receive(moved, v, ctx), null);
  V.sendAll.build(v, ctx);
  assert.equal(V.receive(moved, v, ctx)[0x49], 7); assert.equal(V.receive(fx, v, ctx)[F.EFFECT + 2], 9);
  assert.equal(M.receive(moved, d, ctx), null);
});

test('the complete dump comes back as library items', () => {
  const o = open(), msgs = [], steps = fullDumpSteps(def, { ...o.ctx, entry: {} });
  for (const s of steps) { assert.ok(s.entry); const r = o.handle(s.bytes(o.ctx)); assert.equal(r.length, s.expect); for (const x of r) { assert.ok(s.accept(x), s.label); assert.ok(!steps.some((y) => y !== s && y.accept(x)), s.label); msgs.push(x); } }
  const items = def.libraryItems(msgs);
  assert.deepEqual(['voice', 'drum', 'multi', 'pan', 'tuning', 'system'].map((k) => items.filter((x) => x.object === k).length), [61, 3, 16, 32, 2, 1]);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  for (const x of items) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
});

test('translation: exact here, to and from an SY99, a DX voice and an SY55 voice, sensible outside', () => {
  const o = open(), at = (dev, k) => dev.objects.find((x) => x.key === k);
  const valid = (obj, d) => { for (const p of obj.params) { const v = view(p, d, o.ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${obj.key} ${p.key} ${x}`); } };
  const plain = (c) => { const x = structuredClone(c); delete x.extra; return x; };
  for (const [obj, d] of [[V, o.sim.mem.voices[2]], [R, o.sim.mem.voices[61]], [M, o.sim.mem.multis[1]]]) {
    assert.deepEqual(obj.fromCommon(obj.toCommon(d), obj.init()).data, d);
    const r = obj.fromCommon(plain(obj.toCommon(d)), obj.init()); valid(obj, r.data); assert.equal(obj.name(r.data), obj.name(d));
  }
  // to the SY99 and back: all but the effects (another processor) is the same
  const nine = sy99.objects[0], elements = (d) => Array.from(d.subarray(F.mixAt(0)));
  for (let i = 0; i < 12; i++) {
    const d = o.sim.mem.voices[i], r = nine.fromCommon(V.toCommon(d), nine.init());
    valid(nine, r.data); assert.equal(r.data[0], d[0]); assert.equal(nine.name(r.data), V.name(d));
    [...F.kinds(d)].forEach((k, e) => { if (k === 'F') assert.deepEqual(r.data.subarray(F9.afmAt(e), F9.afmAt(e) + 313), d.subarray(F.afmAt(e), F.afmAt(e) + 313)); });
    const back = V.fromCommon(nine.toCommon(r.data), V.init()); valid(V, back.data); assert.deepEqual(elements(back.data), elements(d), V.name(d));
    assert.ok(back.data[F.EFFECT], 'the reverb is there');
  }
  const kit = sy99.objects[1].fromCommon(R.toCommon(R.init()), sy99.objects[1].init()).data; valid(sy99.objects[1], kit);
  const kitBack = R.fromCommon(sy99.objects[1].toCommon(kit), R.init()).data; assert.deepEqual([...kitBack.subarray(F.KEY_AT)].filter((_, i) => i % 7 === 2), [...R.init().subarray(F.KEY_AT)].filter((_, i) => i % 7 === 2));
  const s99 = sy99.simulate();
  for (let i = 0; i < 61; i += 5) { const r = V.fromCommon(nine.toCommon(s99.mem.voices[i]), V.init()); valid(V, r.data); assert.equal(r.data[0], s99.mem.voices[i][0]); }
  const dx = at(dx7, 'voice'), d = dx.init(); d[134] = 4; const x = V.fromCommon(dx.toCommon(d), V.init()); valid(V, x.data); assert.deepEqual([x.data[F.MODE], x.report.dropped.length], [3, 0]);
  const old = sy55.objects[0], y = V.fromCommon(old.toCommon(sy55.simulate().mem.voices[0]), V.init()); valid(V, y.data); assert.equal(F.kinds(y.data), 'WWWW');
  const lead = V.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', level: 1 }, { wave: 'supersaw', coarse: 12, level: 0.5 }], filter: { type: 'bpf', cutoff: 0.5 }, effects: { delay: { type: 'Delay', level: 0.4 }, reverb: { type: 'Hall', level: 0.6 } } }, V.init());
  valid(V, lead.data); assert.match(F.waveText(lead.data[F.awmAt(0)], lead.data[F.awmAt(0) + 1]), /Pulse 50/); assert.deepEqual([D.REVERBS[lead.data[F.EFFECT + 15]][0], D.REVERBS[lead.data[F.EFFECT + 21]][0]], ['Delay L,R', 'Rev. Hall']);
});

test('a sound too large for a memory is never sent there', () => {
  const o = open(), d = V.init(); d[F.MODE] = 7;
  assert.deepEqual(V.slots.store(0, 47, o.ctx, d), []);
  assert.match(V.slots.storeQuestion(0, 0, o.ctx, d), /ID01 to ID16/);
  assert.equal(V.slots.store(0, 48, o.ctx, d).length, 2); assert.equal(V.slots.storeQuestion(0, 48, o.ctx, d), null);
  assert.equal(F.open(V.toSyx(d, o.ctx)[0]).no, 48);
  assert.equal(def.sendQuestion(V.toSyx(d, o.ctx)), null);
  assert.match(def.sendQuestion([F.dumpMsg(o.ctx, 'voice', F.INTERNAL, 3, d)]).text, /^IA04/);
});
