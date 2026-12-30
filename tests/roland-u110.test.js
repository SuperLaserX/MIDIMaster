// U-110 (js/devices/defs/roland-u110*.js): settings and their bytes, messages, reading and storing in demo mode, files, the
// translator. tests/roland-u110-emu.test.js checks the same against the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../js/devices/defs/roland-u110-data.js';
import def from '../js/devices/defs/roland-u110.js';
import { partToCommon, partFromCommon, patchToCommon, patchFromCommon } from '../js/devices/defs/roland-u110-translate.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { step } from './helpers/random.js';

const connect = async (api) => api.g.setObjectData('performance', await def.objects[0].fetch(api));
const [patch, part, maps, system] = def.objects, T = def._test;
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const byKey = (params, k) => params.find((p) => p.key === k);
let seed = 3; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = (o) => { const d = o.init(); for (const p of o.params) { const v = values(p); writeParam(d, p, v[rnd(v.length)]); } return d; };

function open(set) {
  const t = new LoopbackTransport({ sysex: '41', model: 'U-110' }, def), client = new DeviceClient(t, { minGap: 0, timeout: 500, bytesPerSecond: 1e6 }), said = [];
  if (set) t.sim.state.setup.set(set.setup ?? [], 0);
  const g = { client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 15, names: {}, setSlotName(k, _b, i, n) { g.names[`${k}${i}`] = n; }, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); }, get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names: {}, settings: {} }; } };
  t.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) t.send(a); });
  const send = (out) => { for (const m of list(out)) client.send(Uint8Array.from(m)).catch(() => {}); };
  return { g, st: t.sim.state, send, api: { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) }, said };
}

test('U-110 settings: every value fits its bits and leaves the others alone', () => {
  assert.deepEqual([patch.params.length, part.params.length, maps.params.length, system.params.length], [5 + 6 * 26, 26, 1536, 9]);
  for (const o of [patch, part, system]) {
    const base = o.init();
    for (const p of o.params) for (const v of values(p)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
      for (const q of o.params) if (q !== p) assert.equal(readParam(d, q), readParam(base, q), `${p.key} ${v} moves ${q.key}`);
    }
  }
  assert.equal(U.TONES.length, 99); assert.equal(U.MODES.length, 50); assert.ok(U.MODES.every((m) => m.length <= 6));
  assert.deepEqual([...U.CARDS.keys()].sort((a, b) => a - b), [...Array.from({ length: 15 }, (_, i) => i + 1), 30, 31]);
  assert.deepEqual([U.MODES[0], U.MODES[21], U.MODES[24], U.MODES[49]].map((m) => m.join(' ')), ['31', 'M31 M31', 'L16 R16 11 4', 'M8 M8 7 8 4 4']);
  assert.equal(U.toneLabel(0, 1), 'I-02:A.PIANO 2'); assert.equal(U.toneLabel(8, 0), '08-01:FANTASIA'); assert.equal(U.toneLabel(20, 4), '20-05');
  assert.deepEqual(new Set(U.mapLayout.flatMap((c) => c.rows.flatMap((r) => r.keys))), new Set(U.mapParams.map((p) => p.key)));
});

test('U-110 lists follow the card and the output mode', () => {
  const d = part.init(), tone = byKey(U.partParams, 'tone'), out = byKey(U.patchParams, 'p2_out'), det = byKey(U.partParams, 'detune');
  assert.equal(tone.dynamic(d).options[98][1], '99 DRUMS'); d[0] = 5; d[1] = 60; assert.equal(tone.dynamic(d).options.length, 12); assert.match(tone.dynamic(d).options.at(-1)[1], /not on this card/); d[0] = 21; assert.equal(tone.dynamic(d).options.length, 99);
  d[0] = 0; d[1] = 5; assert.equal(det.dynamic(d).hidden, false); d[1] = 4; assert.equal(det.dynamic(d).hidden, true);
  const p = patch.init(); p[14] = 24; assert.deepEqual(out.dynamic(p).options.map(([, l]) => l), ['1 (L16)', '2 (R16)', '3 (11)', '4 (4)', '5 (not in this mode)', '6 (not in this mode)', 'OFF']);
});

test('U-110 messages', () => {
  const ctx = { deviceId: 3, data: {}, loaded: new Set() }, d = patch.init(), p = byKey(U.patchParams, 'p4_attack'); writeParam(d, p, -7);
  assert.deepEqual(patch.sendParam(p, -7, d, ctx).slice(0, 9), [0xf0, 0x41, 3, 0x23, 0x12, 0, 0x14, 0x0a, 1]);
  const all = patch.toSyx(d, ctx); assert.deepEqual(all.map((m) => m.length), [138, 114]); assert.deepEqual(patch.fromSyx(all.map((m) => Uint8Array.from(m))), d);
  for (const q of U.patchParams) { const e = random(patch); assert.deepEqual(U.applyPatch(U.parse(patch.sendParam(q, 0, e, ctx)), (() => { const f = e.slice(); writeParam(f, q, values(q)[0]); return f; })()), e, q.key); }
  const one = random(part); assert.deepEqual(part.fromSyx(part.toSyx(one, ctx)), one);
  const m = random(maps); assert.deepEqual(maps.fromSyx(maps.toSyx(m, ctx)), U.cleanMaps(m));
  assert.equal(def.describe(patch.sendParam(p, -7, d, ctx)), 'U-110 Part 5 Env Attack -7 (device 3)'); assert.equal(def.describe(U.REQUEST.memory(3)), 'U-110 request: patch memory (device 3)');
  const bad = Uint8Array.from(all[0]); bad[20] ^= 1; assert.equal(U.parse(bad), null); assert.equal(def.skipOnSend(bad), 'not a U-110 setting');
  // never sent: Roland's unlock and its tone area, output modes above 50, Exclusive off
  assert.ok(def.skipOnSend(U.write(3, [7, 0, 0x70], [0x41, 0x52, 0x43]))); assert.ok(def.skipOnSend(U.write(3, [0, 0x20, 0], [0]))); assert.deepEqual(def.rewriteOnSend(U.write(3, [0, 1, 0x18], [50]), ctx), []);
  const over = d.slice(); over[14] = 77; assert.equal(U.parse(def.rewriteOnSend(U.patchMsgs(3, over)[0], ctx)[0]).data[14], 0); assert.ok(U.cleanPatch(over)[14] < 50);
  const off = system.init(); off[0] = 0x81; const x = U.parse(def.rewriteOnSend(U.setupMsg(9, off), ctx)[0]); assert.equal(x.dev, 3); assert.equal(x.data[1], 3); assert.equal(x.data[0] & 0xa1, 0x20);
  assert.equal(U.parse(system.sendParam(null, 0, off, ctx)).data[0] & 0xa0, 0x20);
});

test('U-110 connects: finds the Ctrl Channel, reads setup and patch', async () => {
  const x = open(); x.st.setup[1] = 4;
  await connect(x.api); assert.equal(x.g.deviceId, 4); assert.match(x.said[0], /CTRL CHANNEL 5/);
  assert.deepEqual(x.g.objectData.performance, x.st.temp.slice(0, U.PATCH)); assert.deepEqual(x.g.objectData.patch, U.cleanPart(x.st.temp.slice(20, 36)));
  // a new Ctrl Channel: the change goes to the old number, what follows to the new one
  const ctrl = byKey(system.params, 'ctrl'), d = x.g.objectData.system.slice(); writeParam(d, ctrl, 8); x.send(system.sendParam(ctrl, 8, d, x.g.ctx)); ctrl.after(d, 8); await x.g.client.drain(); assert.equal(x.g.deviceId, 8); assert.equal(x.st.setup[1], 8); assert.equal((await T.readSetup(x.api))[1], 8);
  // Exclusive off: says where to look
  x.st.setup[0] &= ~0x20; await assert.rejects(() => T.readSetup(x.api), /EXCLUSIVE to ON/);
});

test('U-110 memory: read whole, one place stored, MEM. PROTECT switched off first', async () => {
  const x = open(); x.st.setup[0] |= 1; await connect(x.api);
  assert.deepEqual(await patch.slots.fetch(x.api, 0, 40), x.st.places[40].slice(0, U.PATCH)); assert.equal(x.g.names.performance9, 'Demo 10');
  await patch.slots.play(x.api, 0, 7); await x.g.client.drain(); assert.deepEqual(x.st.temp, x.st.places[7]);
  const d = random(patch), before = x.st.places.map((p) => p.slice()); before[63].fill(0x5a, U.PATCH); x.st.places[63].set(before[63]);
  assert.match(patch.slots.storeQuestion(0, 63, x.g.ctx), /MEM\. PROTECT is ON/); const out = patch.slots.store(0, 63, x.g.ctx, d); assert.equal(out.length, 3); x.send(out); assert.equal(await patch.slots.stored(x.api), true);
  before[63].set(d); assert.deepEqual(x.st.places, before, 'the bytes after the patch are left alone'); assert.equal(patch.slots.store(0, 63, x.g.ctx, d).length, 2);
  x.st.setup[0] |= 1; assert.equal(await patch.slots.stored(x.api), false, 'protected on the panel meanwhile');
  assert.equal(patch.slots.store(0, 63, x.g.ctx, d).length, 3, 'the second try switches it off');
});

test('U-110 pages share the patch: a part changed on one is changed on the other, the unit\'s own messages too', async () => {
  const x = open(); await connect(x.api); const ctx = x.g.ctx;
  part.target.set('2'); const d = ctx.data.patch.slice(), p = byKey(U.partParams, 'rate'); assert.deepEqual(d, U.cleanPart(ctx.data.performance.slice(52, 68)));
  writeParam(d, p, 99); part.sendParam(p, 99, d, ctx); assert.equal(ctx.data.performance[52 + 12], 99);
  def.answer(U.write(15, [0, 0x12, 0x0e], [44]), ctx); assert.equal(ctx.data.performance[64], 44); assert.equal(ctx.data.patch[12], 44); assert.equal(part.receive(U.write(15, [0, 0x11, 0x0e], [44]), d), null);
  def.answer(U.nameMsg(15, U.withName(patch.init(), 'Hello')), ctx); assert.equal(U.getName(ctx.data.performance), 'Hello');
  part.target.set('0');
});

test('U-110 files: a whole dump as its items, sent back in the right order', () => {
  const x = open(), ask = (b) => x.g.transport.sim.handle(Uint8Array.from(b)), ctx = x.g.ctx, msgs = def.requests.flatMap((r) => ask(r.bytes(ctx))).map((m) => Uint8Array.from(m));
  assert.equal(msgs.length, 1 + 24 + 2 + 128); const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object).filter((o, i, a) => a.indexOf(o) === i), ['system', 'performance', 'map']); assert.equal(items.length, 67); assert.equal(items.at(-2).label, 'Patch P-64');
  assert.match(def.sendQuestion(msgs, ctx), /all 64 patches/); assert.equal(def.sendQuestion(patch.slots.store(0, 1, ctx, patch.init()), ctx), null);
  const back = def.tidySend([...msgs].reverse().flatMap((m) => def.rewriteOnSend(m, ctx)), ctx); assert.equal(U.parse(back[0]).kind, 'setup'); assert.equal(U.parse(back[0]).data[0] & 1, 0); assert.equal(back.length, msgs.length);
  ctx.data.system = system.init(); ctx.data.system[0] |= 1; ctx.loaded.add('system'); assert.equal(U.parse(def.tidySend(msgs.slice(-2), ctx)[0]).kind, 'setup');
  assert.equal(def.libraryItems([msgs[0], U.REQUEST.setup(1)]).at(-1).key, 'other');
});

test('U-110 translator: exact between U-110s, nearest tone for others', () => {
  const d = random(part), q = random(patch);
  assert.deepEqual(partFromCommon(partToCommon(d), part.init()).data, d); assert.deepEqual(patchFromCommon(patchToCommon(q), patch.init()).data, q);
  const other = { model: 1, kind: 'patch', name: 'Warm Rhodes', osc: [{ on: true, wave: 'saw', coarse: -12 }], filter: { cutoff: 0.5 }, amp: { env: { attack: 1, release: 0 } } }, t = partFromCommon(other, part.init());
  assert.equal(U.TONES[t.data[1]][0], 'E.PIANO 1'); assert.equal(t.choices.length, 1); assert.ok(t.report.dropped.some((x) => /Filter/.test(x))); assert.deepEqual(['coarse', 'attack', 'release'].map((k) => readParam(t.data, byKey(U.partParams, k))), [-12, -7, 7]);
  const c = patchToCommon(q); delete c.extra; const back = patchFromCommon({ ...c, parts: [{ on: true, channel: 9, name: 'Room Kit', rhythm: true }, { on: true, channel: 1, name: 'Slap Bass', level: 1, low: 0, high: 59 }] }, patch.init());
  assert.equal(U.TONES[back.data[21]][0], 'DRUMS'); assert.equal(U.TONES[back.data[37]][0], 'SLAP 1'); assert.equal(back.data[37 + 3], 59); assert.equal(back.data[20 + 32 + 11] >> 5, 6);
});
