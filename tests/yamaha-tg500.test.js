// Yamaha TG500: messages, parameters, simulator, dumps, translation (docs/devices/yamaha-tg500.md). Its own OS: yamaha-tg500-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-tg500.js';
import * as F from '../js/devices/defs/yamaha-tg500-format.js';
import * as D from '../js/devices/defs/yamaha-tg500-data.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, R, P, M, S] = def.objects, SOUNDS = [V, R, P, M];
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, key) => o.params.find((p) => p.key === key);
function open() {
  const sim = def.simulate(), sent = [], ctx = { deviceId: 0, channel: 0, data: {} };
  sim.mem.system[F.DEVICE_AT] = 1;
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
  assert.deepEqual(F.change(ctx, 2, 0, 0x8b, 200), [0xf0, 0x43, 0x12, 0x29, 2, 0, 1, 0x0b, 1, 72, 0xf7]);
  assert.equal(F.askDump(ctx, 'voice', 0, 5).length, 31);
  assert.equal(F.askDump(ctx, 'drum')[29], 63, 'the only number a drum set answers');
  for (const [kind, length] of [['voice', 240], ['drum', 709], ['performance', 290], ['multi', 288], ['system', 322]]) {
    const d = Uint8Array.from({ length: F.SIZE[kind] }, (_, i) => (i * 37) & (i === 0x3a ? 63 : 127)), m = F.dumpMsg(ctx, kind, 0, 3, d);
    assert.equal(m.length, length, kind);
    assert.deepEqual(F.parseDump(m).data, d, kind);
    assert.ok(def.recognise(Uint8Array.from(m)));
    m[40] ^= 1;
    assert.equal(F.parseDump(m), null);
    // every byte's place in the messages, there and back
    for (let i = 0; i < F.SIZE[kind]; i++) { const a = F.addressOf(kind, i); if (a) assert.deepEqual(F.placeOf({ group: a[0], sub: a[1], param: a[2] }), { kind, at: i }, `${kind} ${i}`); else assert.ok(i >= 0x0a && i < 0x24); }
  }
  const eight = F.voiceInit(); eight[0x58] = 244; eight[0x3f] = 255; eight[0x3b] = 200; assert.deepEqual(F.parseDump(F.dumpMsg(ctx, 'voice', 0, 0, eight)).data, eight);
  const keys = F.drumInit(); keys[F.keyAt(48) + 1] = 244; keys[F.keyAt(0) + 2] = 128; assert.deepEqual(F.parseDump(F.dumpMsg(ctx, 'drum', 0, 0, keys)).data, keys);
  assert.ok(!def.recognise([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7]) && def.isRequest(F.askDump(ctx, 'multi')));
  assert.deepEqual([D.EFFECTS.length, D.WAVES.map((w) => w.length), D.PRESET_VOICES.map((b) => b.length), D.PRESET_DRUMS.length, D.PRESET_PERFORMANCES.map((b) => b.length)], [91, [244, 50], [63, 63, 63, 63], 4, [64, 64]]);
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  const seq = (a, n) => Array.from({ length: n }, (_, i) => a + i), name = seq(F.NAME_AT, F.NAME_LEN);
  // the effects' second bytes (two make one value) and what no page of the unit shows
  const left = {
    voice: [0, ...name, 0x3a, 0x3b, 0x67, 0x71, 0x83, 0x87, 0x89], drum: [0, ...name, 0x39, 0x3a, 0x3b],
    performance: [0, ...name, 0x39, 0x3a, ...seq(0, 4).map((n) => F.layerAt(n) + 0x1a)], multi: [0, ...name, ...seq(0x39, 13), ...seq(0, 16).map((n) => F.partAt(n) + 6)], system: [2, 4, 13, ...seq(21, 11)],
  };
  for (const o of def.objects) {
    const has = new Set(o.params.map((p) => p.offset)), fx = o === S ? () => false : (i) => (i >= 0x0a && i < 0x16) || (i >= 0x18 && i < 0x24);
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
    o.api.send(obj.sendAll.build(d, o.ctx));
    assert.deepEqual(now(), d);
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
  const d = S.init();
  for (const p of S.params) { if (p.readOnly) continue; const q = view(p, d, o.ctx), v = q.options ? q.options.at(-1)[0] : paramRange(q).max; writeShown(d, p, v, o.ctx); o.api.send(S.sendParam(p, v, d, o.ctx)); }
  assert.deepEqual(o.sim.mem.system, d);
});

test('read, store, choose; what plays decides what is sent', async () => {
  const o = open(), { api, ctx, sent, sim } = o;
  const v = await V.fetch(api);
  assert.deepEqual(v, sim.mem.voice);
  api.send(V.sendAll.build(v, ctx));
  writeShown(v, by(V, 'volume'), 90, ctx);
  assert.equal(list(V.sendParam(by(V, 'volume'), 90, v, ctx)).length, 1);
  const p = P.init(); writeShown(p, by(P, 'Avol'), 12, ctx);
  const out = P.sendParam(by(P, 'Avol'), 12, p, ctx); // a voice plays: the whole performance goes
  assert.equal(out.length, 6); api.send(out);
  assert.deepEqual([sim.mem.playing, sim.mem.performance], ['performance', p]);
  const m = await M.fetch(api); // a multi has no edit buffer: only the setting goes, never another page over the memory
  writeShown(m, by(M, 'p1_vol'), 12, ctx);
  const one = list(M.sendParam(by(M, 'p1_vol'), 12, m, ctx)); assert.equal(one.length, 5); assert.ok(one.every((b) => b.length <= 11)); api.send(one);
  assert.deepEqual(sim.mem.multis[0], m);
  assert.match(M.sendAll.question(m, ctx), /replaces multi 00/);
  for (const [obj, bank, slot] of [[V, 0, 61], [V, 1, 0], [R, 1, 0], [P, 0, 63], [M, 0, 15]]) {
    const d = obj.setName(obj.init(), `Mine ${slot}`);
    sim.mem.system[F.PROTECT_AT] = 1;
    api.send(obj.slots.store(bank, slot, ctx, d));
    assert.ok(await obj.slots.stored(api, bank, slot, d));
    api.send(obj.slots.recall(bank, slot, ctx));
    assert.deepEqual(await obj.fetch(api), d);
    assert.equal(obj.slots.names(0), null);
    const last = obj.slots.banks.length - 1;
    assert.equal(obj.slots.writable(last), obj === M);
    if (obj !== M) { assert.equal(obj.slots.names(last).length, obj.slots.count); assert.deepEqual(await obj.slots.fetch(api, last, 0), sim.mem[obj.key]); }
  }
  // a new effect type after a burst of effect settings waits for the unit; without a burst it goes at once
  const q = V.init(), fresh = { ...ctx, data: {} }, type = () => list(V.sendParam(by(V, 'fx1type'), 5, q, fresh));
  api.send(V.sendAll.build(q, fresh));
  assert.equal(type()[0][3], F.MODEL);
  for (let i = 0; i < 10; i++) V.sendParam(by(V, 'fx1_1'), i, q, fresh);
  assert.equal(def.gapAfter(type()[0]), 400); assert.equal(type()[1][3], F.MODEL);
  // the unit's own device number stays when the system settings are sent
  ctx.data.system = await S.fetch(api);
  const sys = S.init(); sys[F.DEVICE_AT] = 0; sys[1] = 80;
  api.send(S.sendAll.build(sys, ctx));
  assert.deepEqual([sim.mem.system[F.DEVICE_AT], sim.mem.system[1]], [1, 80]);
  // what is moved on the panel comes to the page, an effect setting too
  const a = V.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x55, 7)), v, ctx); assert.equal(a[0x55], 7);
  const wide = by(V, 'fx1_1'), b = V.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x0a, 3)), v, ctx); assert.equal(readParam(b, wide), 3);
  assert.equal(P.receive(Uint8Array.from(F.change(ctx, 2, 0, 0x55, 7)), p, ctx), null);
  // nothing that erases, formats or changes a memory unasked
  assert.ok(sent.every((x) => x[0] < 0xf0 || (x[3] === 0x7a ? x.length > 200 || x[2] >> 4 === 2 : (x[3] === 0x29 && (x[4] <= 4 || x[4] === 7)) || x[3] === 4)));
});

test('lists, names, the kit table', () => {
  const ctx = { deviceId: 0, data: {}, names: { voice: new Map([['0:3', 'My Pad']]), drum: new Map([['0:0', 'My Kit']]), performance: new Map([['0:2', 'My Stack']]) } }, d = M.init();
  const text = (plays, bank, no) => { writeShown(d, by(M, 'p1_plays'), plays, ctx); writeShown(d, by(M, 'p1_bank'), bank, ctx); return view(by(M, 'p1_sound'), d, ctx).options.find(([x]) => x === no)[1]; };
  assert.deepEqual([text(2, 0, 3), text(2, 0, 63), text(2, 2, 0), text(1, 0, 2), text(1, 2, 5), text(2, 5, 63)], ['03 My Pad', '63 My Kit', `00 ${D.PRESET_VOICES[0][0]}`, '02 My Stack', `05 ${D.PRESET_PERFORMANCES[1][5]}`, `63 ${D.PRESET_DRUMS[3]}`]);
  assert.ok(view(by(M, 'p2_vol'), d, ctx).hidden && !view(by(M, 'p1_vol'), d, ctx).hidden);
  const r = R.init(), [map] = R.kit.maps(r);
  assert.equal(map.kit.notes.length, 49); assert.equal(map.kit.notes[0].note, 36);
  for (const c of R.kit.columns) assert.ok(R.kit.param('set', c.key ?? c[0], 36), String(c.key ?? c));
  for (const o of SOUNDS) { const x = o.init(); o.nameField.set(x, 'Long name \\ here'); assert.ok(o.name(x).length <= 8); }
  for (const c of M.multi.columns) assert.ok(M.params.some((p) => p.section === 'p16' && p.label === c.params[0]), c.label);
  const bp = view(by(V, 'abp2'), V.init(), ctx).options; assert.deepEqual([bp[0][0], bp.at(-1)[0]], [25, 71]); // break points keep their order
  // an effect shows its own settings only; off shows none
  const v = V.init(), shown = () => V.params.filter((p) => p.setting !== undefined && !view(p, v, ctx).hidden).map((p) => view(p, v, ctx).label);
  writeShown(v, by(V, 'fx1type'), 0, ctx); writeShown(v, by(V, 'fx2type'), 0, ctx); assert.deepEqual(shown(), []);
  writeShown(v, by(V, 'fx1type'), 1, ctx); assert.deepEqual(shown(), D.EFFECTS[1][1].filter(Boolean).map((s) => s[0]));
  writeShown(v, by(V, 'fxmode'), 0, ctx); assert.deepEqual(shown(), []);
});

test('the complete dump comes back as library items', () => {
  const o = open(), msgs = [], steps = fullDumpSteps(def, { ...o.ctx, entry: {} });
  for (const s of steps) { assert.ok(s.entry); const [r] = o.handle(s.bytes(o.ctx)); assert.ok(s.accept(r), s.label); assert.ok(!steps.some((x) => x !== s && x.accept(r)), s.label); msgs.push(r); }
  const items = def.libraryItems(msgs);
  assert.deepEqual(['voice', 'drum', 'performance', 'multi', 'system'].map((k) => items.filter((x) => x.object === k).length), [126, 2, 64, 16, 1]);
  assert.equal(new Set(items.map((x) => x.key)).size, items.length);
  for (const x of items) assert.ok(def.objects.find((q) => q.key === x.object).fromSyx(x.msgs));
});

test('translation: exact in the family, sensible outside it', () => {
  const o = open();
  for (const [obj, d] of [[V, o.sim.mem.banks[0].voices[1]], [R, o.sim.mem.banks[0].drum], [P, o.sim.mem.performances[0][3]], [M, o.sim.mem.multis[1]]]) {
    assert.deepEqual(obj.fromCommon(obj.toCommon(d), obj.init()).data, d);
    const c = obj.toCommon(d); delete c.extra;
    const r = obj.fromCommon(c, obj.init());
    assert.equal(obj.name(r.data), obj.name(d));
    for (const p of obj.params) { const v = view(p, r.data, o.ctx); if (v.hidden) continue; const x = readParam(r.data, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${obj.key} ${p.key} ${x}`); }
    if (obj === V) assert.deepEqual([r.data[0x57], r.data[0x58], r.data[0x73], r.data[0x8b]], [d[0x57], d[0x58], d[0x73], d[0x8b]]);
    if (obj === R) assert.deepEqual(r.data[F.keyAt(0) + 1], d[F.keyAt(0) + 1]);
  }
  const lead = V.fromCommon({ model: 1, kind: 'patch', name: 'Lead', osc: [{ wave: 'square', level: 0.5 }, { wave: 'saw', coarse: 12, level: 1 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.4 }, amp: { env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, effects: { delay: { type: 'delay', level: 0.4 } } }, V.init());
  assert.deepEqual([lead.data[0x58], lead.data[0x59], lead.data[0x84] & 7], [220, 76, 1]);
  assert.ok(lead.report.dropped.length); assert.match(D.EFFECTS[lead.data[2]][0], /Delay|Dly|Echo/);
});
