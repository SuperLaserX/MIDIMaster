// Yamaha QY100: the editor (js/devices/defs/yamaha-qy100*.js) against its simulator and the numbers of its Data List.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-qy100.js';
import * as B from '../js/devices/defs/yamaha-qy100-bulk.js';
import * as D from '../js/devices/defs/yamaha-qy100-data.js';
import * as X from '../js/devices/defs/yamaha-qy100-xg.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const ctx = () => ({ deviceId: 0, data: {}, loaded: new Set() }), bytes = (x) => Array.from(x);
const obj = (key) => def.objects.find((o) => o.key === key);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
function unit() {
  const sim = def.simulate(), g = { ctx: ctx(), objectData: {} };
  return { sim, api: { g, ctx: g.ctx, request: async (m, match, decode) => decode((sim.handle(Uint8Array.from(m)) ?? []).map((x) => Uint8Array.from(x)).find(match)) } };
}

test('lists: the counts of the specifications, banks and kits of the Data List', () => {
  const more = Object.values(D.BANKS).reduce((n, s) => n + s.split('|').length, 0);
  assert.deepEqual([D.VOICES.length + more, D.SFX_VOICES.split('|').length], [480, 45]);
  assert.equal(480 + 45, 525, 'normal voices (manual p. 270)');
  assert.equal(X.KITS.length, 22, 'drum voices (manual p. 270)');
  assert.equal(X.voiceName(0, 112, 33), 'FW EBass');
  assert.equal(X.voiceName(0, 73, 55), 'EuroHit+');
  const kit = (msb, pgm) => new Map(X.kitNotes(msb, pgm));
  assert.deepEqual([kit(127, 112).get(36), kit(127, 113).get(84), kit(127, 113).get(42), kit(127, 32).get(41), kit(126, 1).get(36)], ['Kick R&B 3', kit(127, 0).get(84), 'Hi-Hat Closed 5', 'Floor Tom L', 'Phone Call']);
  assert.deepEqual(['reverb', 'chorus', 'variation'].map((k) => X.EFFECT_TYPES[k].filter((t) => t[3]).length), [12, 12, 44], '11, 11 and 43 types, and No Effect');
});

test('start values are those of tables 1-2, 1-4 and 1-6', () => {
  const p = X.partsInit(), at = (part, a) => p[part * X.PART_SIZE + a];
  assert.deepEqual([at(0, 0), at(9, 0), at(9, 1), at(3, 4), at(0, 5), at(0, 6), at(0, 0x0b), at(0, 0x11), at(0, 0x13), at(0, 0x1d), at(0, 0x20), at(0, 0x23)], [2, 0, 127, 3, 1, 1, 100, 127, 40, 0x40, 10, 0x42]);
  assert.deepEqual(bytes(X.systemInit()), [0, 4, 0, 0, 127, 127, 64]);
  const e = X.effectsInit();
  assert.deepEqual([e[0], e[0x20], e[0x40], e[0x0d], e[0x5a], e[0x5b]], [1, 0x41, 5, 0x40, 0, 127]);
});

test('live objects: read, send, .syx and back, equal; every value has its text', async () => {
  for (const o of def.objects) {
    const { api, sim } = unit(), d = await o.fetch(api);
    assert.deepEqual(bytes(d), bytes(o.init()), o.key);
    assert.deepEqual(bytes(o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d, ctx()))))), bytes(d), `${o.key} .syx`);
    for (const p of o.params) {
      const v = view(p, d);
      if (v.hidden) continue;
      const x = readParam(d, v);
      if (v.options) assert.ok(v.options.some(([y]) => y === x), `${p.key}: ${x}`);
      else { const r = paramRange(v); assert.ok(x >= r.min && x <= r.max && formatParam(v, x), p.key); }
    }
    if (o.key === 'drums') d.forEach((_, i) => { d[i] = (i * 7) % 2; });
    for (const m of o.sendAll.build(d, ctx())) sim.handle(m);
    assert.deepEqual(bytes(await o.fetch(api)), bytes(d), `${o.key}: sent whole, read back`);
  }
});

test('a live change is the message of table 1-6; a new kit goes with its bank', async () => {
  const parts = X.partsInit(), o = obj('parts'), p = (k) => o.params.find((x) => x.key === k);
  writeParam(parts, p('p2_0b'), 77);
  assert.deepEqual(bytes(o.sendParam(p('p2_0b'), 77, parts, ctx())), [0xf0, 0x43, 0x10, 0x4c, 8, 2, 0x0b, 77, 0xf7]);
  parts.set([127, 0, 112], 9 * X.PART_SIZE + 1);
  const { sim } = unit();
  for (const m of o.sendParam(p('p9_voice'), 112, parts, ctx())) sim.handle(Uint8Array.from(m));
  assert.deepEqual(bytes(sim.mem.parts.subarray(9 * X.PART_SIZE + 1, 9 * X.PART_SIZE + 4)), [127, 0, 112]);
});

test('sequencer messages: the addresses of table 1-9', () => {
  assert.deepEqual(B.enterBulk(), [0xf0, 0x43, 0x10, 0x5f, 0x10, 0, 0, 1, 0xf7]);
  assert.deepEqual([['song', 19], ['style', 63], ['settings', 0], ['effect', 22]].map(([k, n]) => B.ask(k, n).slice(2, 7)), [[0x20, 0x5f, 0x11, 19, 0], [0x20, 0x5f, 0x12, 63, 0], [0x20, 0x5f, 0x13, 0, 0], [0x20, 0x5f, 0x16, 22, 0]]);
  const m = B.blockMessage('song', 3, 5, new Uint8Array(147).fill(9)), b = B.parseBlock(m);
  assert.deepEqual([bytes(m.slice(3, 9)), b.kind, b.no, b.track, b.size, b.qy70], [[0x5f, 1, 0x13, 0x11, 3, 5], 'song', 3, 5, 147, false], 'count 01 13 as on p. 56');
  m[20] ^= 1;
  assert.equal(B.parseBlock(m), null, 'damaged');
  assert.deepEqual([0, 17, 18, 22].map(B.effectName), ['G01', 'G18', 'M01', 'M05']);
});

test('never sent: clear and init commands; not sent back: lists, the XG name, damaged and QY70 blocks', () => {
  for (const [h, m] of [[0x18, 0], [0x18, 1], [8, 0], [8, 1], [8, 2], [0x18, 2], [0x18, 3]]) assert.match(def.neverSend([0xf0, 0x43, 0x10, 0x5f, h, m, 0, 0x7f, 0xf7]), /clears/);
  for (const m of [B.enterBulk(), B.leaveBulk(), B.askStatus(), B.blockMessage('song', 0, 0, [1])]) assert.equal(def.skipOnSend(m), null);
  assert.match(def.skipOnSend(X.xgBulk(ctx(), [1, 0, 0], Array(12).fill(32))), /read only/);
  assert.match(def.skipOnSend(B.blockMessage('list', 0, 0, Array(320).fill(1))), /read only/);
  const old = B.blockMessage('song', 0, 0, [1, 2, 3]); old[6] -= 0x10; old[old.length - 2] = (old[old.length - 2] + 0x10) & 127;
  assert.match(def.skipOnSend(old), /QY70/);
  assert.equal(def.recognise(old), false);
  const bad = B.blockMessage('song', 0, 0, [1, 2]); bad[9] = 5;
  assert.match(def.skipOnSend(bad), /damaged/);
});

test('the complete dump holds everything, opens as items and goes back in one bulk mode', async () => {
  const { sim } = unit(), results = [], steps = fullDumpSteps(def);
  assert.deepEqual([steps.filter((s) => s.group === 'Songs').length, steps.filter((s) => s.group === 'User styles').length, steps.filter((s) => s.group === 'Amp setups').length], [20, 64, 23]);
  for (const s of steps) {
    const b = s.bytes(ctx()), got = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(Uint8Array.from(m)) ?? []).map((m) => Uint8Array.from(m));
    for (const m of got) assert.ok(s.accept(m), s.label);
    results.push({ label: s.label, step: s, messages: got, count: got.length });
  }
  const out = [];
  await def.afterFullDump({ results, send: async (m) => { out.push(bytes(m)); } });
  assert.deepEqual(out, [B.leaveBulk()]);
  const msgs = results.flatMap((r) => r.messages);
  assert.ok(msgs.every((m) => def.recognise(m) && !def.skipOnSend(m)));
  const items = def.libraryItems(msgs).map((x) => x.label);
  assert.equal(items.length, 4 + 1 + 23 + 2);
  for (const t of ['System', 'Drum setups 1-2', 'Utility settings', 'Amp setup G01', 'Amp setup M05', 'Song 01', 'Style U01']) assert.ok(items.includes(t), t);
  const back = def.tidySend(msgs), leave = back.findIndex((m) => bytes(m).join() === B.leaveBulk().join());
  assert.deepEqual(bytes(back[0]), B.enterBulk());
  assert.ok(leave > 2 && back.slice(leave + 1).every(X.isXg) && back.slice(2, leave).every((m) => B.parseBlock(m)));
  assert.ok(def.awaitOnSend(back[1]).ok([0xf0, 0x43, 0x10, 0x5f, 0x10, 0, 0, 1, 0xf7]));
  assert.match(def.sendQuestion(back).text, /Utility settings, Amp setup G01.*more/);
  assert.equal(def.sendQuestion(X.objectMessages('system', X.systemInit(), ctx())), null);
  const other = unit().sim; other.seq.places.clear();
  for (const m of back) other.handle(m);
  assert.deepEqual([...other.seq.places].map(([k, v]) => [k, v.map(bytes)]).sort(), [...sim.seq.places].map(([k, v]) => [k, v.map(bytes)]).sort());
});

test('Head Library: parts, effects and drums to the common format and back', () => {
  for (const key of ['parts', 'effects', 'drums']) {
    const o = obj(key), d = o.init(), common = o.toCommon(d, ctx());
    assert.ok(common, key);
    assert.ok(o.fromCommon(Array.isArray(common) ? common[0] : common, d, ctx()), key);
  }
});
