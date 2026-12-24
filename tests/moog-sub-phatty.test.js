// Moog Sub Phatty: parameters, messages, live edits, settings, controllers, the demo unit and the translator. The unit's own
// firmware is run in tests/moog-sub-phatty-emu.test.js and -emu2.
import test from 'node:test';
import assert from 'node:assert/strict';
import sp, { channelOf } from '../js/devices/defs/moog-sub-phatty.js';
import * as F from '../js/devices/defs/moog-sp-format.js';
import { u16 } from '../js/devices/defs/moog-codebox.js';
import { formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => sp.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
/** A unit whose firmware was read. */
const unitOf = (build, more = {}) => ctx({ global: F.initGlobal(build), ...more });
const at = (p, d, c = ctx()) => ({ ...p, ...(p.dynamic ? p.dynamic(d, c) : {}) });

test('every byte belongs to a parameter or a name; options are lists; every group and section is listed', () => {
  for (const o of sp.objects) {
    const seen = new Uint8Array(o.size), keys = new Set(), groups = new Set(o.layout.map((l) => l.group));
    for (const p of o.params) {
      for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i]++;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group);
      if (p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    const name = o.key === 'preset' ? [2, 34] : o.key === 'tuning' ? [0, 16] : [0, 0];
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 1 && !(i >= name[0] && i < name[1])), [], o.key);
  }
});

test('messages: the unit\'s layout, read back exactly, the sum of a preset 0', () => {
  const d = F.initPreset(), m = M.preset(7, d);
  assert.deepEqual(m.slice(0, 26), [0xf0, 4, 6, 5, 7, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1, 0x40, 0, 7]);
  assert.deepEqual([m.length, M.panel(d).length, M.global(F.initGlobal()).length, M.request(0).length], [420, 420, 525, 17]);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  const back = F.decodePreset(m);
  let sum = 0; for (let i = 0; i < 132; i++) sum += u16(back, i);
  assert.equal(sum & 0xffff, 0);
  assert.deepEqual([...back.slice(2, 260)], [...d.slice(2, 260)]);
});

test('a bank message becomes one message for each preset, settings and controllers what the unit takes', () => {
  const one = (n) => M.preset(n, F.putName(F.initPreset(), `P${n}`));
  const bank = [...one(0).slice(0, 3), 1, 6, 0, ...one(0).slice(6, 22), 1, ...[0, 1, 2].flatMap((n) => [...one(n).slice(23, -1), 0, 0, 0, 0, 0, 0, 1]), 0xf7];
  assert.equal(F.kindOf(bank), F.TYPE.bank);
  const items = sp.libraryItems([bank]);
  assert.deepEqual(items.map((i) => i.name), ['P0', 'P1', 'P2']);
  assert.deepEqual(items[2].msgs, [one(2)]);
  const [g] = sp.libraryItems([M.global(F.initGlobal())]);
  assert.ok(g.msgs.every((m) => F.kindOf(m) !== F.TYPE.global), 'the unit does not take the whole message');
  assert.ok(sp.sendItems);
});

test('firmware 2.0 and 2.2: what differs is shown and sent as the unit has it', () => {
  const o = obj('preset'), g = obj('global'), old = unitOf(201), now = unitOf(220), d = F.initPreset();
  const edit = (key, v, c) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, c); };
  // delayed transpose: a word of the preset without a controller
  assert.deepEqual([at(param('preset', 'p4f'), d, old).hidden, at(param('preset', 'p4f'), d, now).hidden], [true, undefined]);
  assert.equal(edit('p4f', 1, now).length, 420);
  // the output level lost its controller
  assert.deepEqual(edit('p3e', 128, old), [[0xb0, 7, 1], [0xb0, 39, 0]]);
  assert.ok(edit('p3e', 128, now).length === 420 && edit('p3e', 128, ctx()).length === 420);
  assert.deepEqual([F.initMap(old)[0x3e], F.initMap(now)[0x3e]], [7, 0xff]);
  assert.deepEqual(edit('p3e', 128, unitOf(220, { map: F.initMap(old) })), [[0xb0, 7, 1], [0xb0, 39, 0]], 'a unit that kept it');
  // settings
  const ids = (c) => g.sendAll.build(c.data.global, c).filter((m) => m[3] === 0x23).map((m) => m[4]);
  assert.deepEqual(ids(now).filter((id) => !ids(old).includes(id)).sort((a, b) => a - b), [9, 10, 28]);
  assert.equal(formatParam(param('global', 'build'), 220), '2.2.0');
  // a preset of format 6 follows the setting, as the unit makes it
  const six = Uint8Array.from(F.box.closed(d, 0)); six[2 * 130 + 1] = 6; param('preset', 'p4f').set(six, 0);
  const raw = [...M.panel(d).slice(0, 23), ...Array.from({ length: 132 }, (_, i) => { const w = u16(six, i); return [0x40 | (w >> 12), (w >> 6) & 63, w & 63]; }).flat(), 0xf7];
  assert.deepEqual([param('preset', 'p4f').get(F.decodePreset(raw)), u16(F.decodePreset(raw), 130)], [2, 7]);
});

test('its own messages only; no dangerous one is ever built or taken', () => {
  for (const m of [M.panel(F.initPreset()), M.preset(1, F.initPreset()), M.global(F.initGlobal()), M.map(F.mapPairs(F.initMap()))]) assert.ok(sp.recognise(m));
  for (const m of [M.request(0), M.mapRequest(), M.set(3, 1), [0xf0, 4, 6, 0, ...new Array(60).fill(0), 0xf7], [0xf0, 4, 5, 4, 0xf7], M.panel(F.initPreset()).slice(0, 100)]) assert.ok(!sp.recognise(m));
  const d = F.initPreset(), g = F.initGlobal(), c = F.initMap(), all = [];
  for (const o of ['preset', 'global', 'map']) for (const p of obj(o).params) {
    const data = { preset: d, global: g, map: c }[o], m = obj(o).sendParam(p, p.get?.(data), data, ctx());
    if (m) all.push(...(typeof m[0] === 'number' ? [m] : m));
  }
  all.push(...sp.requests.map((r) => r.bytes()), ...sp.fullDump.filter((s) => s.bytes).map((s) => s.bytes()), ...obj('global').sendAll.build(g, ctx()));
  const types = new Set(all.filter((m) => m[0] === 0xf0).map((m) => m[3]));
  assert.deepEqual([...types].sort((a, b) => a - b), [4, 6, 0x18, 0x1c, 0x23].filter((t) => types.has(t)));
  assert.ok(![0, 1, 2, 7, 9].some((t) => types.has(t)));
});

test('live edits: controllers with the values the unit takes, else the whole panel', () => {
  const d = F.initPreset(), o = obj('preset');
  const edit = (key, v, c = ctx()) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, c); };
  assert.deepEqual(edit('p13', 16383), [[0xb3, 19, 127], [0xb3, 51, 127]]);
  assert.deepEqual([0, 1, 2, 3].map((v) => edit('p49', v)[0][2]), [0, 32, 48, 64]);
  assert.deepEqual(edit('p56', 1280), [[0xb3, 79, 10]]);
  assert.equal(edit('p56', 1281).length, 420, 'between two steps');
  assert.equal(edit('p60', 1)[0][2], 1);
  for (const p of o.params.filter((q) => q.cc !== undefined && !q.until)) {
    for (const v of p.options ? p.options.map(([x]) => x) : [0, 128, 8192, 16256]) {
      const x = F.initPreset(); p.set(x, v);
      let y = F.initPreset(); for (const m of o.sendParam(p, v, x, ctx())) y = F.withControl(y, null, m[1], m[2]) ?? y;
      assert.equal(p.get(y), v, `${p.key} ${v}`);
    }
  }
  // the unit's own controller numbers
  const map = F.initMap(); param('map', 'm13').set(map, 3);
  assert.equal(map[0x1e], 0xff, 'the LFO rate lost its number');
  assert.deepEqual(edit('p13', 129, ctx({ map })), [[0xb3, 3, 1], [0xb3, 35, 1]]);
  assert.equal(edit('p1e', 129, ctx({ map })).length, 420);
  map[0x13] = 90; // the firmware stores a wrong value for a knob up there
  assert.equal(edit('p13', 129, ctx({ map })).length, 420);
  assert.ok(param('map', 'm13').options.every(([v]) => v < 32 || v === 0xff)); assert.ok(param('map', 'm11').options.every(([v]) => v > 64));
});

test('channels come from the unit\'s settings', () => {
  const g = F.initGlobal(), o = obj('preset');
  param('global', 'chin').set(g, 6); param('global', 'chout').set(g, 8);
  const c = ctx({ global: g });
  assert.equal(channelOf(c), 6); assert.equal(channelOf(ctx()), 3);
  assert.deepEqual(o.slots.recall(0, 42, c), [[0xc6, 42]]);
  assert.equal(u16(o.receive([0xb8, 19, 5], F.initPreset(), c), 17 + 0x13), (5 << 7) | 127);
  assert.equal(o.receive([0xb6, 19, 5], F.initPreset(), c), null);
  // the module page has a new context for each message: the two halves of a knob still make one value
  let d = F.initPreset(); for (const m of [[0xb8, 19, 5], [0xb8, 51, 3]]) d = o.receive(m, d, ctx({ global: g })) ?? d;
  assert.equal(u16(d, 17 + 0x13), (5 << 7) | 3);
});

test('settings go one by one, a tuning scale is loaded as well, trims never', () => {
  const g = F.initGlobal(), o = obj('global');
  const p = param('global', 'tune'); p.set(g, 5);
  assert.deepEqual(o.sendParam(p, 5, g, ctx()), [M.set(22, 5), [0xb3, 101, 0], [0xb3, 100, 3], [0xb3, 6, 0], [0xb3, 38, 5]]);
  assert.deepEqual(M.set(22, 5), [0xf0, 4, 6, 0x23, 22, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  const all = o.sendAll.build(g, ctx()).filter((m) => m[3] === 0x23).map((m) => m[4]);
  assert.ok(![1, 7, 8].some((id) => all.includes(id)));
  assert.equal(o.sendParam(param('global', 'pc'), 1, g, ctx()), null);
});

test('values in the unit\'s terms, following the values they depend on', () => {
  const d = F.initPreset(), show = (k) => { const p = at(param('preset', k), d); return formatParam(p, p.get(d)); };
  const put = (k, v) => param('preset', k).set(d, v);
  put('p01', 0); assert.equal(show('p01'), '1.00 ms'); put('p01', 16383); assert.equal(show('p01'), '10.00 s');
  put('p1e', 0); assert.equal(show('p1e'), '4 whole', 'the unit starts with MIDI sync'); put('p20', 0); assert.equal(show('p1e'), '0.100 Hz'); put('p4e', 2); assert.equal(show('p1e'), '1.000 Hz'); put('p20', 1); assert.equal(show('p1e'), '4 whole');
  put('p0f', 16383); assert.equal(show('p0f'), '+7.00 st'); put('p11', 1); assert.equal(show('p0f'), '+36.00 st');
  for (const p of F.presetParams.filter((q) => q.parse)) for (const v of [0, 700, 8192, 16383]) {
    const q = at(p, d), back = q.parse(q.format(v));
    assert.equal(q.format(back), q.format(v), `${p.key} ${v}: ${q.format(v)}`);
  }
  for (let i = 0; i < 21; i++) assert.equal(F.divisionOf(at(param('preset', 'p1e'), d).parse(F.DIVISIONS[i])), i);
});

test('the demo unit answers, stores and follows', () => {
  const unit = sp.simulate();
  assert.ok(sp.identity(unit.handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]));
  for (const s of sp.fullDump.filter((x) => x.bytes)) assert.ok(s.accept(unit.handle(s.bytes())[0]), s.label);
  for (const r of sp.requests) assert.ok(sp.recognise(unit.handle(r.bytes())[0]), r.label);
  unit.handle(M.preset(12, F.putName(F.initPreset(), 'Mine'))); unit.handle([0xc0, 12]);
  assert.equal(F.presetName(F.decodePreset(unit.handle(M.request(0))[0])), 'Mine');
  unit.handle([0xb0, 74, 64]);
  assert.equal(param('preset', 'p49').get(F.decodePreset(unit.handle(M.request(0))[0])), 3);
  const c = F.initMap(); param('map', 'm1').set(c, 0xff);
  unit.handle(obj('map').sendParam(param('map', 'm1'), 0xff, c));
  assert.deepEqual([...obj('map').decode(unit.handle(M.mapRequest())[0])], [...c]);
});

test('the translator: its own preset exactly, and every value it knows without the exact copy', () => {
  const o = obj('preset'), unit = sp.simulate();
  const KEYS = ['p13', 'p14', 'p09', 'p0a', 'p0c', 'p0b', 'p49', 'p1e', 'p15', 'p16', 'p4b', 'p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p2a', 'p2c', 'p28', 'p29', 'p50', 'p3f', 'p11', 'p26', 'p45', 'p18', 'p19'];
  for (let n = 0; n < 128; n++) {
    const d = F.decodePreset(unit.handle(M.request(1, n))[0]);
    param('preset', 'p26').set(d, n % 6 === 5 ? 0 : n * 100);
    if (n % 5 === 0) param('preset', 'p0f').set(d, (n * 977) % 16384);
    if (n % 7 === 0) param('preset', 'p0b').set(d, 3000 + n);
    const c = o.toCommon(d);
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    delete c.extra;
    const { data } = o.fromCommon(c, o.init());
    for (const k of KEYS) { const p = param('preset', k), a = p.get(d), b = p.get(data); assert.ok(p.options ? a === b : Math.abs(a - b) <= 8, `${n} ${k} ${p.label}: ${a} ${b}`); }
    const pitch = (x) => 12 * param('preset', 'p4a').get(x) + ((param('preset', 'p0f').get(x) - 8192) / 8192) * (param('preset', 'p11').get(x) ? 36 : 7);
    assert.ok(Math.abs(pitch(data) - pitch(d)) < 0.02, `${n} oscillator 2 pitch ${pitch(d)} ${pitch(data)}`);
    if (d[2 * (17 + 0x1d) + 1] < 5) assert.equal(param('preset', 'p1d').get(data), param('preset', 'p1d').get(d));
  }
});
