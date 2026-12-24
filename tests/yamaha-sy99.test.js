// Yamaha SY99: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-sy99.md). Its own OS: yamaha-sy99-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-sy99.js';
import sy55 from '../js/devices/defs/yamaha-sy55.js';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import * as F from '../js/devices/defs/yamaha-sy99-format.js';
import * as D from '../js/devices/defs/yamaha-sy99-data.js';
import { likeDx } from '../js/devices/defs/yamaha-sy99-translate.js';
import { ALGORITHMS as DX_ALGORITHMS } from '../js/devices/defs/yamaha-dx-voice.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, R, M, P, T, S] = def.objects;
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : out.length ? [out] : []);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
/** What of a voice its mode uses: what a dump holds. */
const used = (kind, d) => F.dumpMsgs({}, kind, 0, 0, d);
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  sim.mem.system[F.DEVICE_AT] = 1;
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request: async (b, { collect, complete }) => { const r = handle(b).filter((x) => collect(null, x)).map((raw) => ({ raw })); if (!complete(r)) throw new Error('no reply'); return { messages: r }; } } };
  const api = { g, ctx, data: V.init(), send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }), toast: (s) => { api.said = s; } };
  return { sim, handle, sent, api, ctx };
}

test('the messages: checked and taken apart', () => {
  const ctx = { deviceId: 2 };
  assert.deepEqual(F.change(ctx, 8, 0, 0x22, 200), [0xf0, 0x43, 0x12, 0x34, 8, 0, 0, 0x22, 1, 72, 0xf7]);
  assert.equal(F.askDump(ctx, 'voice', 0, 5).length, 31);
  assert.ok(def.isRequest(F.askDump(ctx, 'pan', 0, 5)));
  const voices = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((mode) => { const d = F.voiceInit(); d[F.MODE] = mode; return ['voice', d]; });
  for (const [kind, d] of [...voices, ['drum', F.drumInit()], ['multi', F.multiInit()], ['pan', F.panInit()], ['tuning', F.tuningInit()], ['system', F.systemInit()]]) {
    const msgs = F.dumpMsgs(ctx, kind, 0, 3, d), [x] = F.things(msgs);
    assert.deepEqual([x.kind, x.no, x.from, msgs.length], [kind, 3, 0, ['voice', 'drum', 'multi'].includes(kind) ? 2 : 1]);
    assert.deepEqual(x.data, d, kind);
    for (const m of msgs) { assert.ok(def.recognise(Uint8Array.from(m))); m[40] ^= 1; assert.equal(F.parseMsg(m), null); }
  }
  assert.deepEqual(F.dumpMsgs(ctx, 'multi', 0, 0, F.multiInit()).map((m) => m.length - 34), [170, 110]);
  // every byte's place in the messages, there and back; a word has the place of its first byte; filters go by the mode
  for (const mode of [2, 7]) for (let i = 0; i < F.VOICE_SIZE; i++) {
    const d = F.voiceInit(), [group, sub, param] = F.ADDRESS.voice(i); d[F.MODE] = mode;
    if (group === 9 && (i >= F.AWM) !== (mode === 7)) continue;
    const at = F.AT.voice({ group, sub, param }, d);
    assert.ok(at === i || (group === 8 && at === i - 1), `${i} ${at}`);
  }
  for (const [k, n] of [['drum', F.DRUM_SIZE], ['multi', F.MULTI_SIZE]]) for (let i = 0; i < n; i++) { const [group, sub, param] = F.ADDRESS[k](i), at = F.AT[k]({ group, sub, param }); assert.ok(at === i || (group === 8 && at === i - 1)); }
  assert.deepEqual([D.WAVES.length, D.WAVES2.length, D.EFFECTS.length, F.ALGORITHMS.length, D.PRESET_VOICES.flat().length, D.PRESET_MULTIS.length, D.PANS.length, D.TUNINGS.length], [155, 112, 63, 45, 128, 16, 64, 64]);
});

test('a voice of the older units, without the second message, takes their waves', () => {
  const d = F.voiceInit(); d[F.MODE] = 5; d[F.awmAt(0) + 1] = 4;
  const [old] = F.dumpMsgs({}, 'voice', 0, 0, d), [x] = F.things([old]);
  assert.equal(x.kind, 'voice'); assert.equal(x.older, true);
  assert.deepEqual([...x.data.subarray(F.awmAt(0), F.awmAt(0) + 2)], [0, 4]);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const run = (at, n) => Array.from({ length: n }, (_, i) => at + i), words = (b) => [2, 0x19].flatMap((o) => run(0, 10).map((i) => b + o + 2 * i + 1));
  const left = {
    voice: [...run(1, 10), ...words(F.EFFECT), 0x5f, 0x61, 0x62, ...[0, 1, 2, 3].flatMap((e) => [...[1, 2, 3, 4, 5, 6].flatMap((op) => [F.opAt(e, op) + 18, F.opAt(e, op) + 0x16, ...(op < 6 ? [F.opAt(e, op) + 0x14] : [])]), F.afmAt(e) + F.COMMON5 + 20, F.awmAt(e) + 25])],
    drum: [...run(0, 11), ...words(F.EFFECT), ...run(0x49, 16), ...run(0x5b, 5), ...run(0x61, 4)], multi: [...run(0, 20), ...words(F.MULTI_FX)], pan: run(17, 10), tuning: [...run(0, 128).map((i) => 2 * i + 1), ...run(256, 10)], system: [...run(0, 40), 0x36, ...run(0x39, 7)],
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
  const run = (obj, kind, d, more = () => true) => {
    const now = () => (kind === 'multi' ? o.sim.mem.multi : o.sim.mem.voice);
    for (const end of ['max', 'min']) for (const p of obj.params) {
      const v = view(p, d, o.ctx);
      if (v.hidden || v.readOnly || !more(p) || /^(mode|fxmode|fx[12]type)$|_on$|_src$|_alg$|_fb\d$|type$/.test(p.key)) continue;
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
    o.api.send(V.sendAll.build(d, o.ctx));
    run(V, 'voice', d);
  }
  const drum = R.init(); o.api.send(R.sendAll.build(drum, o.ctx)); run(R, 'drum', drum);
  const multi = M.init(); for (let i = 0; i < 16; i++) { multi[F.PART_AT + 10 * i] |= F.PART_ON; multi[F.PART_AT + 10 * i + 7] = 1; }
  o.api.send(M.sendAll.build(multi, o.ctx)); run(M, 'multi', multi);
  const d = V.init(); o.api.send(V.sendAll.build(d, o.ctx));
  for (const key of ['fx1type', 'fx2type']) for (let t = 0; t < 63; t++) {
    writeShown(d, by(V, key), t, o.ctx); o.api.send(V.sendParam(by(V, key), t, d, o.ctx));
    assert.deepEqual(used('voice', o.sim.mem.voice), used('voice', d));
    run(V, 'voice', d, (p) => p.key.startsWith(key.slice(0, 3)));
  }
  const s = S.init();
  for (const p of S.params) { if (p.readOnly) continue; const v = p.options ? p.options.at(-1)[0] : paramRange(p).max; writeShown(s, p, v, o.ctx); o.api.send(S.sendParam(p, v, s, o.ctx)); }
  assert.deepEqual(o.sim.mem.system, s);
});

test('Aftertouch Pitch Bend is a sign and a size (its OS: 17 shows as -1, 28 as -12)', () => {
  const d = V.init(), p = by(V, 'atb');
  assert.equal(d[p.offset], 0);
  for (const [value, byte] of [[0, 0], [12, 12], [-1, 17], [-12, 28]]) { writeShown(d, p, value, {}); assert.equal(d[p.offset], byte); assert.equal(readParam(d, p), value); }
});

test('algorithms: the connections, the feedback paths, the free inputs', () => {
  const o = open(), d = V.init(), ctx = o.ctx;
  for (const [i, alg] of F.ALGORITHMS.entries()) { assert.ok(alg.carriers.length >= 1 && alg.carriers.length <= 6, String(i)); assert.ok(alg.mods.every(([a, b]) => a > b && b >= 1 && a <= 6)); }
  assert.deepEqual([F.ALGORITHMS[0].carriers, F.ALGORITHMS[44].carriers.length], [[1], 6]);
  o.api.send(V.sendAll.build(d, ctx));
  for (let a = 44; a >= 0; a--) {
    writeShown(d, by(V, 'a1_alg'), a, ctx); const out = list(V.sendParam(by(V, 'a1_alg'), a, d, ctx)); assert.equal(out.length, 1); o.api.send(out);
    assert.deepEqual(o.sim.mem.voice, d, `algorithm ${a + 1}`); // the unit sets the connections itself
    for (const k of [1, 2, 3]) {
      const p = by(V, `a1_fb${k}`), other = view(p, d, ctx).options.find(([v]) => v !== readParam(d, p));
      if (!other) continue;
      writeShown(d, p, other[0], ctx); o.api.send(V.sendParam(p, other[0], d, ctx));
      assert.equal(F.feedbackFrom(d, 0, k), other[0]); assert.equal(F.feedbackFrom(o.sim.mem.voice, 0, k), other[0]);
    }
    for (let op = 1; op <= 6; op++) for (const n of [1, 2]) { const v = view(by(V, `a1_${op}in${n}`), d, ctx); assert.equal(v.options.length === 1, !!v.readOnly); assert.ok(v.options.every(([, t]) => t && !/undefined|OP0\b/.test(t)), JSON.stringify(v.options)); }
  }
});

test('read, store, choose; what plays decides what is sent', async () => {
  const o = open(), { api, ctx, sim } = o, v = await V.fetch(api);
  assert.deepEqual(v, sim.mem.voices[0]);
  writeShown(v, by(V, 'volume'), 90, ctx);
  const first = V.sendParam(by(V, 'volume'), 90, v, ctx); // the unit doesn't tell what plays: the whole voice first
  assert.equal(first.length, 8); api.send(first); assert.deepEqual(sim.mem.voice, v);
  assert.ok(!first.some((m) => m[4] === 0x0d && m[7] === 0x17), 'never the Store button');
  assert.equal(list(V.sendParam(by(V, 'volume'), 90, v, ctx)).length, 1);
  const m = M.init(); writeShown(m, by(M, 'p1_vol'), 12, ctx);
  api.send(M.sendParam(by(M, 'p1_vol'), 12, m, ctx));
  assert.deepEqual([sim.mem.playing, sim.mem.multi[F.PART_AT + 3]], ['multi', 12]);
  for (const [obj, slot] of [[V, 40], [R, 15], [M, 15]]) {
    const d = obj.setName(obj.init(), `Mine ${slot}`);
    sim.mem.system[F.PROTECT_AT] = 1;
    api.send(obj.slots.store(0, slot, ctx, d));
    assert.ok(await obj.slots.stored(api, 0, slot, d));
    api.send(obj.slots.recall(0, slot, ctx));
    assert.deepEqual(await obj.fetch(api), d);
    assert.deepEqual(obj === M ? sim.mem.multi : sim.mem.voice, d);
    api.send(obj.slots.recall(1, 2, ctx));
    assert.equal(obj.name(await obj.fetch(api)), obj.name(obj === M ? sim.mem.multi : sim.mem.voice));
  }
  await assert.rejects(V.slots.fetch(api, 0, 63), /holds a drum set/);
  assert.equal(R.slots.names(1).length, R.slots.count(1));
  // a drum set where a voice is asked for
  api.data = V.init(); api.send(V.slots.recall(0, 63, ctx)); assert.deepEqual(await V.fetch(api), V.init()); assert.match(api.said, /drum set/);
  ctx.data.system = await S.fetch(api);
  const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[0x29] = 80;
  api.send(S.sendAll.build(sys, ctx));
  assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[0x29], sim.mem.system[F.PROTECT_AT]], [1, 80, 0]);
});

test('pan tables and micro tunings: live only while the page shows a table of the unit', async () => {
  const o = open(), { api, ctx, sim } = o;
  for (const [obj, key, value, mem] of [[P, 'l2', 20, 'pans'], [T, 'n60', 62, 'tunings']]) {
    const d = await obj.slots.fetch(api, 0, 1), p = by(obj, key);
    writeShown(d, p, value, ctx); const out = obj.sendParam(p, value, d, ctx); assert.equal(out.length, 1); api.send(out);
    assert.deepEqual(sim.mem[mem][1], d);
    const before = Uint8Array.from(d); obj.nameField.set(d, 'Mine'); api.send(obj.nameField.send(d, ctx, before)); assert.deepEqual(sim.mem[mem][1], d);
    const other = obj.init(); writeShown(other, p, value, ctx); assert.equal(obj.sendParam(p, value, other, ctx), null); // something else was loaded
    writeShown(other, p, value - 1, ctx); assert.equal(obj.sendParam(p, value - 1, other, ctx), null);
    api.send(obj.slots.store(0, 0, ctx, other)); assert.ok(await obj.slots.stored(api, 0, 0, other));
    writeShown(other, p, value, ctx); api.send(obj.sendParam(p, value, other, ctx)); assert.deepEqual(sim.mem[mem][0], other);
  }
  // every key's note and fine tune, and the ends
  const d = T.init();
  for (let i = 0; i < 128; i += 9) for (const [n, f] of [[1, 0], [60, -42], [100, 43], [127, 42]]) { writeShown(d, by(T, `n${i}`), n, ctx); writeShown(d, by(T, `f${i}`), 0, ctx); assert.equal(readParam(d, by(T, `n${i}`)), n); if (Math.abs(f) < 43) { writeShown(d, by(T, `f${i}`), f, ctx); assert.equal(readParam(d, by(T, `f${i}`)), f); } }
});

test('lists, names, the kit table, what the unit sends', () => {
  const ctx = { deviceId: 0, data: {}, names: { voice: new Map([['0:3', 'My Pad']]), drum: new Map([['0:15', 'My Kit']]), pan: new Map([['0:2', 'My Pan']]) } }, d = M.init();
  const text = (bank, voice) => { d[F.PART_AT + 1] = bank; return view(by(M, 'p1_voice'), d, ctx).options.find(([x]) => x === voice)[1]; };
  assert.deepEqual([text(0, 3), text(0, 63), text(1, 0), text(2, 16), text(0, 5)], ['IA04 My Pad', 'ID16 My Kit', `P1-A01 ${D.PRESET_VOICES[0][0]}`, `P2-B01 ${D.PRESET_VOICES[1][16]}`, 'IA06']);
  assert.ok(view(by(M, 'p2_vol'), d, ctx).hidden && !view(by(M, 'p1_vol'), d, ctx).hidden);
  const v = V.init(), r = R.init(), [map] = R.kit.maps(r);
  assert.equal(view(by(V, 'e1_pan'), v, ctx).options[2][1], 'I03 My Pan');
  assert.ok(map.kit.notes.length > 20 && map.kit.notes.some((n) => n.note === 36 && n.label === 'BD 1'));
  for (const c of R.kit.columns) assert.ok(R.kit.param('set', c.key, 36), c.key);
  for (const c of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === c.params[0]), c.label);
  V.nameField.set(v, 'Long name here'); assert.equal(V.name(v), 'Long name');
  assert.equal(F.operatorTune(Uint8Array.from({ length: 39 }, (_, i) => ({ 0x25: 2, 0x26: 50 })[i] ?? 0), 0), 'x 3.00');
  // a setting moved on the panel reaches the page of what plays only
  assert.equal(V.receive(F.change(ctx, 2, 0, 0x49 - 0x21, 7), v, ctx), null);
  V.sendAll.build(v, ctx);
  assert.equal(V.receive(F.change(ctx, 2, 0, 0x49 - 0x21, 7), v, ctx)[0x49], 7);
  assert.deepEqual([...V.receive(F.change(ctx, 8, 0, 0x22, 300), v, ctx).subarray(0x0d, 0x0f)], [2, 44]);
  assert.equal(M.receive(F.change(ctx, 1, 0, 3, 7), d, ctx), null);
});

test('the complete dump comes back as library items', () => {
  const o = open(), msgs = [], steps = fullDumpSteps(def, { ...o.ctx, entry: {} });
  for (const s of steps) { assert.ok(s.entry); const r = o.handle(s.bytes(o.ctx)); assert.equal(r.length, s.expect); for (const x of r) { assert.ok(s.accept(x), s.label); assert.ok(!steps.some((y) => y !== s && y.accept(x)), s.label); msgs.push(x); } }
  const items = def.libraryItems(msgs);
  assert.deepEqual(['voice', 'drum', 'multi', 'pan', 'tuning', 'system'].map((k) => items.filter((x) => x.object === k).length), [61, 3, 16, 32, 2, 1]);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  for (const x of items) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
  const body = [...'LM  0040MS'].map((c) => c.charCodeAt(0)).concat(new Array(40).fill(0)), other = [0xf0, 0x43, 0, 0x7a, 0, body.length, ...body, -body.reduce((a, b) => a + b, 0) & 127, 0xf7];
  assert.deepEqual(def.libraryItems([other]).map((x) => [x.label, x.object]), [['Master control', null]]);
});

test('translation: exact in the family, a DX voice and an SY55 voice, sensible outside', () => {
  const o = open();
  const valid = (obj, d) => { for (const p of obj.params) { const v = view(p, d, o.ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${p.key} ${x}`); } };
  const outside = (obj, d) => { const c = obj.toCommon(d); delete c.extra; const r = obj.fromCommon(c, obj.init()); valid(obj, r.data); return r; };
  for (const [obj, d] of [[V, o.sim.mem.voices[2]], [R, o.sim.mem.voices[61]], [M, o.sim.mem.multis[1]]]) assert.deepEqual(obj.fromCommon(obj.toCommon(d), obj.init()).data, d);
  for (let i = 0; i < 12; i++) { const r = outside(V, o.sim.mem.voices[i]); assert.equal(F.kinds(r.data).length === F.kinds(o.sim.mem.voices[i]).length, true); assert.equal(V.name(r.data), V.name(o.sim.mem.voices[i])); }
  const pad = o.sim.mem.voices[1], same = outside(V, pad).data;
  for (const e of [0, 1]) assert.deepEqual([...same.subarray(F.awmAt(e), F.awmAt(e) + 2)], [...pad.subarray(F.awmAt(e), F.awmAt(e) + 2)]);
  const kit = outside(R, o.sim.mem.voices[61]).data; assert.deepEqual([...kit.subarray(F.KEY_AT, F.KEY_AT + 3)], [3, 0, 85]);
  assert.equal(outside(M, o.sim.mem.multis[0]).data[F.PART_AT + 90], 0x43);
  // the 32 DX algorithms: the same carriers, and every connection made once
  for (let n = 0; n < 32; n++) {
    const x = likeDx(n), dx = DX_ALGORITHMS[n];
    assert.deepEqual(dx.carriers.map(x.op).sort(), F.ALGORITHMS[x.number].carriers, `DX algorithm ${n + 1}`);
    assert.ok(new Set(x.more.map((m) => m[0])).size + x.fixed.length <= 3);
  }
  const dxVoice = dx7.objects.find((q) => q.key === 'voice');
  for (let n = 0; n < 32; n++) {
    const d = dxVoice.init(); d[134] = n; d[135] = 5;
    const r = V.fromCommon(dxVoice.toCommon(d), V.init()); valid(V, r.data);
    assert.deepEqual([r.data[F.MODE], F.kinds(r.data)], [3, 'F']); assert.equal(r.report.dropped.length, 0, `${n + 1} ${r.report.dropped}`);
    const level = (e) => [0, 1].filter((k) => { const b = r.data[F.opAt(0, e) + 0x13], l = r.data[F.opAt(0, e) + 0x15]; return ((k ? b >> 4 : b & 15) && (k ? (l >> 3) & 7 : l & 7)); }).length;
    assert.ok([1, 2, 3, 4, 5, 6].some((op) => level(op)), `algorithm ${n + 1}`);
  }
  const old = sy55.objects[0], s = sy55.simulate().mem.voices[0], r = V.fromCommon(old.toCommon(s), V.init());
  valid(V, r.data); assert.equal(F.kinds(r.data), 'WWWW'); assert.deepEqual(r.data.subarray(F.awmAt(1) + 2, F.awmAt(1) + 99), s.subarray(73 + 99 + 2, 73 + 198));
  const lead = V.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', level: 1 }, { wave: 'supersaw', coarse: 12, level: 0.5 }], filter: { type: 'bpf', cutoff: 0.5 }, effects: { delay: { type: 'Delay', level: 0.4 }, reverb: { type: 'Hall', level: 0.6 } } }, V.init());
  assert.equal(F.waveText(lead.data[F.awmAt(0)], lead.data[F.awmAt(0) + 1]), '63 Pulse 50'); assert.ok(lead.choices.length && lead.report.approximated.length); assert.deepEqual([lead.data[F.EFFECT], D.EFFECTS[lead.data[F.EFFECT + 0x18]][0]], [1, 'Rev. Hall']);
});

test('a sound too large for a memory is never sent there', () => {
  const o = open(), d = V.init(); d[F.MODE] = 7;
  assert.deepEqual(V.slots.store(0, 47, o.ctx, d), []);
  assert.match(V.slots.storeQuestion(0, 0, o.ctx, d), /ID01 to ID16/);
  assert.equal(V.slots.store(0, 48, o.ctx, d).length, 3); assert.equal(V.slots.storeQuestion(0, 48, o.ctx, d), null);
  assert.equal(F.parseMsg(V.toSyx(d, o.ctx)[0]).no, 48);
  assert.equal(def.sendQuestion(V.toSyx(d, o.ctx)), null);
  assert.match(def.sendQuestion(F.dumpMsgs(o.ctx, 'voice', F.INTERNAL, 3, d)).text, /^IA04/);
  assert.equal(def.sendQuestion(F.dumpMsgs(o.ctx, 'voice', F.INTERNAL, 3, V.init())), null);
});
