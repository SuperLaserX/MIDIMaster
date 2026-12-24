// The Hammond GM-1000 editor (js/devices/defs/hammond-gm1000.js): parameters, messages, reading the panel's dump from the
// demo unit, files, translators. The checks against the unit's own ROM: hammond-gm1000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { TONE_OPTIONS, KIT_OPTIONS } from '../js/devices/defs/hammond-gm1000.js';
import * as M from '../js/devices/defs/hammond-gm1000-memory.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { F, S, at, upTo } = M, [parts, drums, system] = def.objects, u8 = (x) => Uint8Array.from(x);
const eq = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const param = (o, key) => o.params.find((p) => p.key === key);

function device() {
  const sim = def.simulate(), subs = { sysex: new Set(), midi: new Set() }, g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = u8(d); } }, said = [];
  g.transport = { sim, on: (e, cb) => { subs[e].add(cb); return () => subs[e].delete(cb); }, _reply: (m) => queueMicrotask(() => subs[m[0] === 0xf0 ? 'sysex' : 'midi'].forEach((cb) => cb(u8(m)))) };
  return { sim, g, subs, said, api: { g, toast: (t) => said.push(t) } };
}
const changed = () => {
  const m = M.memory();
  M.upTo(16).forEach((i) => { m.parts[at(i, F.volume)] = 20 + i; m.parts[at(i, F.coarse)] = 60 + (i % 9); m.parts[at(i, F.channel)] = i >> 1; });
  m.parts[at(2, F.bank)] = 16; m.parts[at(2, F.tone)] = 4; m.parts[at(9, F.tone)] = 40; m.system[S.reverb] = 5; m.system[S.chorusRate] = 30;
  m.drums[M.drumAt(0, 1, 40)] = 99; m.drums[M.drumAt(1, 4, 108)] = 3;
  return m;
};

test('every parameter reads back what is written; the start values are in range', () => {
  for (const o of def.objects) {
    const base = o.init(); assert.equal(base.length, o.size);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      const d = u8(base), q = p.dynamic ? { ...p, ...p.dynamic(d) } : p, r = q.options ? null : paramRange(q, d), values = q.options ? q.options.map(([v]) => v) : [r.min, r.max];
      const now = readParam(d, q); assert.ok(q.options ? values.includes(now) : now >= r.min && now <= r.max, `${o.key} ${p.key} ${now}`);
      for (const v of values) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(String(formatParam(q, v, d)).length); }
    }
  }
  assert.equal(TONE_OPTIONS.length, 266); assert.equal(KIT_OPTIONS.length, 9);
});

test('messages: a part that shares its channel moves to a free one for its controllers', () => {
  const d = M.initParts(), volume = param(parts, 'p1_volume');
  d[at(1, F.volume)] = 77; assert.deepEqual(parts.sendParam(volume, 77, d, {}), [[0xb1, 7, 77]]);
  d[at(1, F.channel)] = 0;
  const out = parts.sendParam(volume, 77, d, {});
  assert.deepEqual(out, [M.partSet(1, 2, 1), [0xb1, 7, 77], M.partSet(1, 2, 0)]);
  assert.deepEqual(M.partSet(9, 0x16, 0x40), [0xf0, 0x55, 0x10, 0x42, 0x12, 0x40, 0x10, 0x16, 0x40, 0x5a, 0xf7]); // part 10 is block 0
  assert.equal(M.partsMessages(d).filter((m) => m[0] === 0xf0 && m[7] === 0x7f).length, 0); // never a reset
});

test('another kit: all parts of the map follow and its changes go; STANDARD and JAZZ are one set of values', () => {
  const p = param(parts, 'p9_tone'), type = param(parts, 'p3_type'), d = M.initParts(), now = M.initDrums();
  const set = (q, v) => { writeParam(d, q, v); q.after?.(d, v, {}); return parts.sendParam(q, v, d, { data: { drums: now } }); };
  set(type, 1); now[M.drumAt(0, 1, 40)] = 9; now[M.drumAt(1, 1, 40)] = 9;
  set(p, 32); assert.deepEqual([d[at(3, F.tone)], d[at(9, F.tone)], now[M.drumAt(0, 1, 40)]], [0, 32, 9]);
  set(p, 40); assert.deepEqual([d[at(3, F.tone)], d[at(9, F.tone)], now[M.drumAt(0, 1, 40)], now[M.drumAt(1, 1, 40)]], [40, 40, M.KIT, 9]);
  // one setting back to the kit: the kit is loaded again and the others follow
  now[M.drumAt(0, 2, 50)] = 1;
  const out = drums.sendParam(param(drums, 'd0_1_40'), M.KIT, now, { data: { parts: d } });
  assert.ok(out.some((m) => m[0] === 0xc9 || m[0] === 0xc3)); eq(out.at(-1), M.drumMessage(0, 2, 50, 1));
});

test('Get from device: the dump of the panel fills all three pages; a part of it is refused', async () => {
  const { sim, g, api, said, subs } = device();
  for (const m of [...M.partsMessages(changed().parts), M.drumMessage(0, 1, 42, 90)]) sim.handle(m); // its kit drops the demo's changes
  eq(await parts.fetch(api), changed().parts);
  assert.match(said[0], /ALL MUTE.*DATA >/);
  assert.deepEqual(Object.keys(g.objectData).sort(), ['drums', 'parts', 'system']);
  assert.equal(g.objectData.drums[M.drumAt(0, 1, 42)], 90); assert.equal(g.objectData.system[S.chorus], 2);
  assert.equal(subs.sysex.size + subs.midi.size, 0);
  g.transport.sim = { panel: () => [M.set(0x40, 0, 0x7f, 0), M.systemMessage(S.volume, 9)] };
  await assert.rejects(system.fetch(api), /ALL PARAMETER/);
});

test('files: controllers survive a .syx file, and come out again as controllers before anything is sent', () => {
  const m = changed(), raw = M.bulkDump(m).map(u8);
  const file = [...raw.filter((x) => x[0] === 0xf0), ...def.rebuildDump(raw.filter((x) => x[0] !== 0xf0)).msgs].map(u8);
  assert.ok(file.every((x) => x[0] === 0xf0 && x.at(-1) === 0xf7 && x.slice(1, -1).every((b) => b < 128)));
  const items = def.libraryItems(file); assert.deepEqual(items.map((x) => x.object), ['parts', 'drums', 'system']);
  for (const it of items) { eq(it.data, m[it.object], it.object); const o = def.objects.find((x) => x.key === it.object); eq(o.fromSyx(it.msgs.map(u8)), m[it.object], `${it.object} again`); }
  const split = (flat) => { const out = []; let s = 0; flat.forEach((b, i) => { if (b === 0xf7) { out.push(flat.slice(s, i + 1)); s = i + 1; } }); return out; };
  for (const o of def.objects) eq(o.fromSyx(split(o.toSyx(m[o.key]))), m[o.key], o.key);
  const sim = def.simulate(), out = def.tidySend(file); assert.ok(!out.some((x) => M.isWrap(x) || (x[0] === 0xf0 && x[6] === 0 && x[7] === 0x7f)));
  out.forEach(sim.handle);
  for (const k of ['parts', 'drums', 'system']) eq(M.read(sim.panel())[k], m[k], `sent, ${k}`);
  assert.ok(file.every((x) => def.describe(x)));
});

test('translators: the same model keeps everything; another gets the parts, drums and effects', () => {
  const m = changed();
  for (const o of def.objects) { const r = o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(m[o.key]))), o.init()); eq(r.data, m[o.key], o.key); }
  const c = parts.toCommon(m.parts); delete c.extra;
  const p = parts.fromCommon(c, parts.init());
  eq([p.data[at(2, F.bank)], p.data[at(2, F.tone)], p.data[at(9, F.tone)], p.data[at(5, F.volume)], p.data[at(5, F.channel)]], [16, 4, 40, 25, 2]);
  const e = system.toCommon(m.system); delete e.extra; const s = system.fromCommon(e, system.init()).data; eq([s[S.reverb], s[S.chorus], s[S.chorusRate]], [5, 1, 30]);
  const k = drums.toCommon(m.drums); delete k.extra; assert.equal(drums.fromCommon(k, drums.init()).data[M.drumAt(0, 1, 40)], 99);
  assert.ok(def.unitSetup.every((x) => [x.where, x.need, x.more ?? ''].every((t) => t.length <= 170)));
});
