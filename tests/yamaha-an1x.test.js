// Yamaha AN1x: messages, parameters, simulator, Free EG, scenes, dumps, translation (docs/devices/yamaha-an1x.md). Its own OS: yamaha-an1x-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-an1x.js';
import * as F from '../js/devices/defs/yamaha-an1x-format.js';
import * as D from '../js/devices/defs/yamaha-an1x-data.js';
import { sampleShape } from '../js/devices/defs/yamaha-an1x-shapes.js';
import { readParam, writeParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const [V, P, S] = def.objects;
const ctx = { deviceId: 0, channel: 0, data: {} };
const by = (o, key) => o.params.find((p) => p.key === key);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const list = (out) => (Array.isArray(out[0]) ? out : [out]);
function open() {
  const sim = def.simulate(), sent = [];
  const handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const g = { objectData: {}, client: { request: async (b, { match }) => { const r = handle(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; } } };
  const api = { g, ctx, data: null, send: (b) => list(b).forEach((x) => { sent.push(Array.from(x)); handle(x); }), setData: (d) => { api.data = d; } };
  return { sim, handle, sent, api };
}

test('the messages: as in Yamaha\'s document, checked and taken apart', () => {
  assert.deepEqual(F.askDump(ctx, [0x11, 5, 0]), [0xf0, 0x43, 0x20, 0x5c, 0x11, 5, 0, 0xf7]);
  assert.deepEqual(F.change({ deviceId: 2 }, [0x10, 0x10, 0x33], [90]), [0xf0, 0x43, 0x12, 0x5c, 0x10, 0x10, 0x33, 90, 0xf7]);
  const m = F.dumpMsg(ctx, [0, 0, 0], F.systemInit());
  assert.equal(m.length, 28 + 11);
  assert.equal(m.slice(4, -1).reduce((a, b) => a + b, 0) & 127, 0);
  assert.equal(F.parseDump(m).kind, 'system');
  m[12] ^= 1;
  assert.equal(F.parseDump(m), null); // a wrong checksum
  assert.deepEqual([F.HEAD_SIZE, F.VOICE_SIZE], [1640, 1942]);
  assert.deepEqual([F.addressAt(0x1a), F.addressAt(F.SCENE[1] + 3), F.addressAt(F.SEQ + 6)], [[0x10, 0, 0x1a], [0x10, 0x11, 3], [0x10, 0x0e, 6]]);
  assert.ok(def.recognise(Uint8Array.from(F.dumpMsg(ctx, [0x11, 0, 0], V.init()))));
  assert.ok(!def.recognise(Uint8Array.from([0xf0, 0x43, 0, 0x7a, 1, 2, 0xf7])) && !def.recognise(Uint8Array.from(F.askDump(ctx, [0, 0, 0]))));
  assert.ok(def.neverSend([0xf0, 0x43, 0x10, 0x18, 0x5a, 0, 0xf7]) && !def.neverSend(F.askDump(ctx, [0, 0, 0])));
});

test('every byte has a setting or a reason; every setting is drawn', () => {
  for (const [o, left] of [[V, [...Array(10).keys(), 0x1b, F.SCENE[0] + 0x43, F.SCENE[1] + 0x43, F.SEQ + 4, F.SEQ + 5]], [P, [4, 5]], [S, [27]]]) {
    const has = new Set(o.params.flatMap((p) => Array.from({ length: p.size }, (_, i) => p.offset + i)));
    assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !has.has(i)), left, o.key);
    const groups = new Set(o.layout.map((l) => l.group));
    assert.deepEqual(o.params.filter((p) => !groups.has(p.group)).map((p) => p.key), []);
  }
  const rows = V.layout.filter((l) => l.group.startsWith('Control matrix')).flatMap((l) => l.rows).flatMap((r) => r.keys);
  assert.deepEqual(V.params.filter((p) => p.group.startsWith('Control matrix')).map((p) => p.key).filter((k) => !rows.includes(k)), []);
  assert.deepEqual([D.MATRIX.length, D.TRACKS.length, D.LFO_WAVES.length, D.ARPEGGIOS.length, D.CATEGORIES.length], [46, 57, 21, 30, 23]);
});

test('every setting goes into the unit in every effect type; its start contents are kept as they are', () => {
  let n = 0;
  for (let k = 0; k < 14; k++) {
    const o = open(), d = V.init();
    d[F.VARI] = k; d[F.DELAY] = k % 5; d[F.REVERB] = k % 8; [F.VARI, F.DELAY, F.REVERB].forEach((t) => F.effectStart(d, t));
    d[F.ARP_SEQ] = k & 1; d[F.KBD_MODE] = k & 1 ? k % 4 : 0; d[F.SCENE[0]] = k % 3; d[F.SCENE[0] + F.ALGORITHM] = k % 4;
    list(V.sendAll.build(d, ctx)).forEach(o.handle);
    assert.deepEqual(o.sim.mem.edit, d, `type ${k}`);
    for (const end of ['max', 'min']) for (const p of V.params) {
      if (p.curve !== undefined || ['vtype', 'dtype', 'rtype', 'asel', 'amode'].includes(p.key) || (k && /^q|^s2/.test(p.key))) continue;
      const v = shown(p, d);
      if (v.hidden) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
      writeShown(d, p, value, ctx);
      list(V.sendParam(p, value, d, ctx)).forEach((m) => { assert.ok(m.length <= 10); o.handle(m); });
      assert.equal(readParam(o.sim.mem.edit, p), value, `${p.key} ${v.label}`);
      assert.ok(String(formatParam(v, value)).length, p.key);
      n++;
    }
    assert.deepEqual(o.sim.mem.edit, d);
  }
  assert.ok(n > 4000, String(n));
  const o = open(), d = S.init();
  for (const p of S.params) { if (p.readOnly) continue; const v = p.options ? p.options.at(-1)[0] : paramRange(p).max; writeParam(d, p, v); o.handle(S.sendParam(p, v, d, ctx)); }
  assert.deepEqual(o.sim.mem.system, d);
});

test('settings that follow others', () => {
  const d = V.init(), text = (key) => { const p = shown(by(V, key), d); return p.hidden ? null : formatParam(p, readParam(d, p)); };
  assert.equal(shown(by(V, 's1_17'), d).options.length, 4);
  writeParam(d, by(V, 's1_0f'), 2); writeShown(d, by(V, 's1_17'), 4, ctx);
  assert.equal(text('s1_17'), 'inner3');
  writeParam(d, by(V, 's1_0f'), 0);
  assert.equal(text('s1_17'), 'mix'); // as the unit does
  assert.deepEqual([shown(by(V, 'v1'), d).label, text('v1'), text('v5')], ['Mod Freq', '0.51 Hz', null]);
  d[F.SCENE[0] + 0x42] = 1;
  assert.equal(text('s1wet'), 'D63>W');
  d[F.VARI] = 11; d[F.SCENE[0] + 0x42] = 64;
  assert.equal(text('s1wet'), 'both');
  // the arpeggio's types, the patterns a key chooses, and what is left when it goes back
  assert.equal(text('atype'), 'UpOct1');
  writeParam(d, by(V, 'asel'), 1);
  assert.equal(text('atype'), null);
  writeParam(d, by(V, 'amode'), 3); writeShown(d, by(V, 'atype'), 100, ctx); writeShown(d, by(V, 'ahold'), 2, ctx);
  assert.equal(text('atype'), 'Usr101');
  writeParam(d, by(V, 'asel'), 0);
  assert.deepEqual([d[F.KBD_MODE], d[F.ARP_TYPE], d[F.HOLD]], [1, 29, 1]);
  assert.equal(list(V.sendParam(by(V, 'asel'), 0, d, ctx)).length, 2);
  // depth 0 of the matrix
  assert.equal(text('s1_49'), '0');
  d[F.SCENE[0] + 0x48] = 34;
  assert.equal(text('s1_49'), 'direct');
  d[F.SCENE[0] + 0x49] = 0; writeParam(d, by(V, 's1_48'), 2);
  assert.equal(text('s1_49'), '-24');
  assert.deepEqual([2, 9, 10, 80, 81, 96].map((v) => { d[0x5e] = v; return text('flen'); }), ['1/2 bar', '8 bar', '1.0 s', '8.0 s', '8.5 s', '16.0 s']);
});

test('Free EG: a drawn curve goes as one dump, a track is switched with its copy bits', () => {
  const o = open(), d = V.init(), p = by(V, 'f1c');
  list(V.sendAll.build(d, ctx)).forEach(o.handle);
  const up = sampleShape('up', new Array(192).fill(128));
  F.DRAWN.set(d, { track: 1, points: up });
  assert.ok(writeShown(d, p, 0, ctx));
  assert.deepEqual([F.getPoint(d, 1, 0), F.getPoint(d, 1, 191), F.getPoint(d, 0, 5), F.getPoint(d, 2, 5)], [0, 255, 128, 128]);
  const m = V.sendParam(p, 0, d, ctx);
  assert.equal(m.length, 1640 + 11);
  o.handle(m);
  assert.deepEqual(o.sim.mem.edit, d);
  assert.ok(!writeShown(d, p, 0, ctx)); // nothing drawn, nothing sent
  const s = by(V, 'f1s');
  writeParam(d, s, 2);
  assert.equal(V.sendParam(s, 2, d, ctx)[7], 10);
  assert.equal(readParam(d, s), 2);
  const flat = new Array(192).fill(128);
  for (const k of ['flat', 'up', 'down', 'tri', 'sine', 'square', 'random', 'invert', 'back', 'smooth']) { const c = sampleShape(k, flat, 3); assert.ok(c.length === 192 && c.every((v) => v >= 0 && v <= 255), k); }
  assert.deepEqual(sampleShape('back', [1, 2, 3]), [3, 2, 1]);
});

test('scenes: copy, swap, the mix of Scene Control', async () => {
  const o = open(), act = (label) => V.actions.find((a) => a.label === label);
  o.api.data = await V.fetch(o.api);
  const one = o.api.data.slice(F.SCENE[0], F.SCENE[1]), two = o.api.data.slice(F.SCENE[1], F.SEQ);
  assert.notDeepEqual(one, two);
  o.sent.length = 0;
  await act('Swap scenes').run(o.api);
  assert.deepEqual([o.api.data.slice(F.SCENE[0], F.SCENE[1]), o.sent.length], [two, 2]);
  await act('Scene 1 → 2').run(o.api);
  assert.deepEqual(o.sim.mem.edit, o.api.data);
  assert.deepEqual([o.sent.length, o.sent.at(-1)[7]], [3, 0x11]);
  assert.ok(act('Mix → scene 1').disabled({ objectData: { voice: o.api.data } }));
  o.api.data[F.SCENE_SELECT] = 3;
  assert.equal(act('Mix → scene 1').disabled({ objectData: { voice: o.api.data } }), null);
  const mix = new Uint8Array(68).fill(9), ask = o.api.g.client.request;
  o.api.g.client.request = async (b, x) => (b[5] === 0x12 ? { raw: Uint8Array.from(F.dumpMsg(ctx, [0x10, 0x12, 0], mix)) } : ask(b, x));
  await act('Mix → scene 2').run(o.api);
  assert.deepEqual(o.api.data.slice(F.SCENE[1], F.SCENE[1] + 68), mix);
  assert.equal(o.api.data[F.SCENE[1] + 70], two[70]);
});

test('what the unit sends, memories, dumps by bank, files', async () => {
  const o = open(), d = V.init();
  assert.equal(V.receive(F.change(ctx, [0x10, 0x11, 0x33], [12]), d)[F.SCENE[1] + 0x33], 12);
  assert.equal(V.receive(F.change(ctx, [0x10, 0x12, 0x33], [12]), d), null); // the live mix
  assert.equal(V.receive(F.change(ctx, [0, 0, 5], [1]), d), null);
  assert.equal(S.receive(F.change(ctx, [0, 0, 5], [1]), S.init())[5], 1);
  for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size);
  F.setName(d, 'Kept');
  o.handle(V.slots.store(0, 127, ctx, d));
  assert.equal(await V.slots.stored(o.api, 0, 127, d), true);
  assert.deepEqual(V.slots.recall(0, 127, ctx), [0xc0, 127]);
  o.handle([0xc0, 127]);
  assert.equal(F.nameOf(await V.fetch(o.api)), 'Kept');
  const pat = F.patternInit(); pat[6] = 1;
  o.handle(P.slots.store(0, 9, ctx, pat));
  assert.equal(await P.slots.stored(o.api, 0, 9, pat), true);
  const steps = fullDumpSteps(def, ctx), msgs = steps.map((s) => { const [r] = o.handle(s.bytes(ctx)); assert.ok(s.accept(r), s.label); assert.ok(s.entry); return r; });
  assert.equal(msgs.length, 1 + 256);
  const items = def.libraryItems(msgs);
  assert.deepEqual([items.length, items[128].name], [257, 'Kept']);
  const edit = def.libraryItems(V.toSyx(d, ctx).map((m) => Uint8Array.from(m)));
  assert.deepEqual([edit.length, edit[0].label, edit[0].msgs.length, edit[0].name], [1, 'Current voice', 4, 'Kept']);
  assert.ok(items.every((x) => x.object));
  for (const x of def.objects) { const own = x === V ? d : x === P ? pat : S.init(); assert.deepEqual(x.fromSyx(list(x.toSyx(own, ctx)).map((m) => Uint8Array.from(m))), own); }
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  const sys = S.init(); sys[F.DEVICE_AT] = 3;
  assert.equal(F.parseDump(S.sendAll.build(sys, ctx)).data[F.DEVICE_AT], 16); // never another device number than the unit's own
  assert.ok(F.gapAfter(F.askDump(ctx, [0x11, 0, 0])) > 665 && F.gapAfter([0xc0, 1]) > 50 && F.gapAfter(F.change(ctx, [0x10, 0, 0x1a], [3])) >= 100);
});

test('translation: to the shared model and back', () => {
  const d = F.setName(V.init(), 'Big Lead'), set = (k, v) => writeParam(d, by(V, k), v);
  set('s1_17', 1); set('s1_1b', 32); set('s1_33', 90); set('s1_34', 51); set('s1_35', 64); set('s1_3a', 20); set('s1_3d', 60); set('s1_32', 2); set('s1_29', 127); set('s1_2a', 64); set('s1_21', 12); set('s1_00', 1); set('s1_1e', 40); set('dret', 64);
  const c = V.toCommon(d);
  assert.deepEqual([c.name, c.voice.mode, c.osc[0].wave, c.osc[0].pulseWidth, c.osc[1].coarse, c.filter.type, c.filter.slope], ['Big Lead', 'mono', 'square', 0.25, 12, 'lpf', 12]);
  assert.deepEqual(V.fromCommon(c).data, d); // to another AN1x: the whole voice
  const { extra, ...plain } = c, back = V.fromCommon(plain);
  const g = (k) => readParam(back.data, by(V, k)), was = (k) => readParam(d, by(V, k));
  for (const k of ['s1_00', 's1_17', 's1_1b', 's1_21', 's1_29', 's1_2a', 's1_32', 's1_33', 's1_34', 's1_35', 's1_3a', 's1_3b', 's1_3c', 's1_3d', 's1_1e', 's1_0a', 's1_3f', 'dret']) assert.equal(g(k), was(k), k);
  assert.equal(F.nameOf(back.data), 'Big Lead');
  assert.equal(D.CATEGORIES[back.data[F.CATEGORY]][0], 'Ld');
  assert.deepEqual(back.data.slice(F.SCENE[0], F.SCENE[1]), back.data.slice(F.SCENE[1], F.SEQ));
  // whatever comes in, the values are ones the unit keeps
  for (const x of [{}, { osc: [{ wave: 'supersaw', sync: true, fine: 80 }, { wave: 'noise' }, { wave: 'sine' }], filter: { type: 'hpf', cutoff: 2 }, voice: { mode: 'unison', bendUp: 48 }, effects: { reverb: { type: 'Plate', level: 1 }, modulation: { type: 'Phaser', level: 0.5 } }, lfo: [{ wave: 'saw', rate: 1 }] }]) {
    const o = open(), y = V.fromCommon(x).data;
    list(V.sendAll.build(y, ctx)).forEach(o.handle);
    assert.deepEqual(o.sim.mem.edit, y);
  }
});
