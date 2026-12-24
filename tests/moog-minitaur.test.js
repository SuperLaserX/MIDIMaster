// Moog Minitaur: parameters, messages, live edits, settings, controllers, connections, the demo unit and the translator. The
// unit's own firmware is run in tests/moog-minitaur-emu.test.js and -emu2.
import test from 'node:test';
import assert from 'node:assert/strict';
import mini, { channelOf } from '../js/devices/defs/moog-minitaur.js';
import * as F from '../js/devices/defs/moog-mini-format.js';
import { u16, put16 } from '../js/devices/defs/moog-codebox.js';
import { formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => mini.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
/** A unit whose firmware was read. */
const unitOf = (build, more = {}) => ctx({ global: F.initGlobal(build), ...more });
const at = (p, d, c = ctx()) => ({ ...p, ...(p.dynamic ? p.dynamic(d, c) : {}) });
const whole = (m) => typeof m[0] === 'number';

test('every byte belongs to a parameter or a name; options are lists; every group and section is listed', () => {
  for (const o of mini.objects) {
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
  assert.deepEqual(m.slice(0, 35), [0xf0, 4, 8, 5, 1, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0x60, ...new Array(16).fill(0), 1, 0x40, 0, 7]);
  assert.deepEqual([m.length, M.panel(d).length, M.global(F.initGlobal()).length, M.request(3).length], [381, 381, 183, 17]);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  const back = F.decodePreset(m);
  let sum = 0; for (let i = 0; i < 116; i++) sum += u16(back, i);
  assert.equal(sum & 0xffff, 0);
  assert.deepEqual([...back.slice(2, 230)], [...d.slice(2, 230)]);
  const short = [...m.slice(0, 22), ...m.slice(31)]; // as older editors wrote them
  assert.deepEqual([...F.decodePreset(short)], [...back]);
});

test('the message of all presets becomes one for each: an unused place has the number 0 inside', () => {
  const one = (n) => M.preset(n < 3 ? n : 0, F.putName(F.initPreset(), `P${n}`));
  const all = [...one(0).slice(0, 3), 1, 1, 0, ...one(0).slice(6, 31), 1, ...Array.from({ length: 128 }, (_, n) => [...one(n).slice(32, -1), ...(n < 127 ? [0, 0, 0, 0, 0, 0, 1] : [])]).flat(), 0xf7];
  assert.equal(F.kindOf(all), F.TYPE.bank);
  const items = mini.libraryItems([all]);
  assert.equal(items.length, 128);
  assert.deepEqual([items[2].name, items[127].name, items[127].msgs[0][5]], ['P2', 'P127', 127]);
  const [g] = mini.libraryItems([M.global(F.initGlobal())]);
  assert.ok(g.msgs.every((m) => F.kindOf(m) !== F.TYPE.global), 'the unit does not take the whole message');
  const maps = mini.libraryItems(F.mapAll(F.initMap()));
  assert.deepEqual([maps.length, [...maps[0].data].join()], [1, [...F.initMap()].join()]);
});

test('a shorter message of presets, as Moog\'s factory file: empty places and a second preset of one number are left out', () => {
  const one = (n, name) => M.preset(n, F.putName(F.initPreset(), name));
  const its = [one(0, 'A'), one(1, 'B'), one(0, 'Init'), one(99, 'C'), one(99, 'D'), one(0, 'Init')];
  const file = [...its[0].slice(0, 3), 1, 1, 0, ...its[0].slice(6, 31), 1, ...its.flatMap((m, i) => [...m.slice(32, -1), ...(i < 5 ? [0, 0, 0, 0, 0, 0, 1] : [])]), 0xf7];
  assert.deepEqual(mini.libraryItems([file]).map((x) => [x.name, x.msgs[0][5]]), [['A', 0], ['B', 1], ['C', 99]]);
});

test('firmware 2.1 and 2.2: what differs is shown and sent as the unit has it', () => {
  const o = obj('preset'), old = unitOf(211), now = unitOf(221), d = F.initPreset();
  const show = (k, c) => { const p = at(param('preset', k), d, c); return formatParam(p, p.get(d)); };
  assert.deepEqual([show('p0f', old), show('p0f', now), at(param('preset', 'p0f'), d, old).label], ['1 octave', 'Off', 'Frequency range']);
  param('preset', 'p1a').set(d, 5);
  assert.deepEqual([show('p1a', old), show('p1a', now)], ['Off', 'Filter envelope']);
  assert.deepEqual([at(param('preset', 'p40'), d, old).hidden, at(param('preset', 'p40'), d, now).hidden], [true, undefined]);
  param('preset', 'p3e').set(d, 16383); assert.deepEqual([show('p3e', old), show('p3e', now)], ['127 ms', '9.77 s']);
  // velocity: 0-127, then 0-16383
  const edit = (key, v, c) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, c); };
  assert.deepEqual(edit('p15', 99, old), [[0xb0, 89, 99]]);
  assert.deepEqual(edit('p15', 99 * 128 - 1, now), [[0xb0, 89, 99]]);
  assert.ok(whole(edit('p15', 99, now)) && whole(edit('p15', 99, ctx())), 'a value no controller has, or a unit not read');
  assert.equal(at(param('preset', 'p15'), d, old).max, 127);
  param('preset', 'p15').set(d, 16383);
  const sent = (c) => param('preset', 'p15').get(F.decodePreset(o.sendAll.build(d, c).flat()));
  assert.deepEqual([sent(old), sent(now)], [127, 16383]);
  // hard sync, LFO wave: a controller of their own since 2.2
  assert.deepEqual([edit('p0f', 1, now), edit('p1a', 5, now)], [[[0xb0, 80, 64]], [[0xb0, 85, 107]]]);
  assert.ok(whole(edit('p0f', 1, old)));
  assert.deepEqual([80, 85, 112].map((cc) => [F.initMap(old)[cc], F.initMap(now)[cc]]), [[0, 0x0f], [0, 0x1a], [0, 0x40]]);
  // settings
  const g = obj('global'), count = (c) => g.sendAll.build(c.data.global, c).length;
  assert.deepEqual([count(old), count(now)], [24, 25]);
  assert.equal(formatParam(param('global', 'build'), 221), '2.2.1');
  assert.ok(!count(now) || !g.sendAll.build(now.data.global, now).some((m) => m[4] === 0x17), 'the pitch CV hardware setting is never sent');
  // a preset of 2.1 brought over: the same depth and delay
  const x = F.initPreset(); param('preset', 'p16').set(x, 127); param('preset', 'p3e').set(x, 8000);
  const y = F.upgraded(x), say = (k, z, c) => at(param('preset', k), z, c).format(param('preset', k).get(z));
  assert.equal(param('preset', 'p16').get(y), 16383); assert.equal(say('p3e', y, now), say('p3e', x, old));
});

test('its own messages only; no dangerous one is ever built or taken', () => {
  for (const m of [M.panel(F.initPreset()), M.preset(1, F.initPreset()), M.global(F.initGlobal()), ...F.mapAll(F.initMap())]) assert.ok(mini.recognise(m));
  for (const m of [M.request(3), M.mapRequest(), M.inputsRequest(), M.set(3, 1), [0xf0, 4, 8, 0, ...new Array(60).fill(0), 0xf7], [0xf0, 4, 6, 4, 0xf7], M.panel(F.initPreset()).slice(0, 100)]) assert.ok(!mini.recognise(m));
  const d = F.initPreset(), g = F.initGlobal(), c = F.initMap(), all = [];
  for (const o of ['preset', 'global', 'map']) for (const p of obj(o).params) {
    const data = { preset: d, global: g, map: c }[o], m = obj(o).sendParam(p, p.get?.(data), data, ctx());
    if (m) all.push(...(whole(m) ? [m] : m));
  }
  all.push(...mini.requests.map((r) => r.bytes()), ...mini.fullDump.filter((s) => s.bytes).map((s) => s.bytes()), ...obj('global').sendAll.build(g, ctx()), ...obj('map').sendAll.build(c));
  const own = all.filter((m) => m[0] === 0xf0), types = new Set(own.map((m) => m[3]));
  assert.ok([...types].every((t) => [4, 6, 0x18, 0x1e, 0x22, 0x23].includes(t)), [...types].join());
  assert.ok(own.every((m) => (m[3] !== 6 || [3, 4, 5].includes(m[4])) && (m[3] !== 0x22 || m[4] === 1) && (m[3] !== 0x18 || m[4] <= 1)));
});

test('live edits: controllers with the values the unit takes, else the whole panel', () => {
  const d = F.initPreset(), o = obj('preset');
  const edit = (key, v, c = ctx()) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, c); };
  assert.deepEqual(edit('p11', 16383), [[0xb3, 19, 127], [0xb3, 51, 127]]);
  assert.deepEqual(edit('p24', 7), [[0xb3, 107, 112]]);
  for (const k of ['p3c', 'p3d', 'p3e', 'p3f', 'p0f', 'p1a', 'p15']) assert.ok(whole(edit(k, 1)), `${k}: no controller carries it`);
  assert.deepEqual(edit('p1c', 9), [[0xb3, 3, 54], [0xb3, 35, 110]], 'the clock division is a place of the LFO rate');
  for (const p of o.params.filter((q) => q.cc !== undefined && F.usable(q, q.cc) && q.via !== 'velocity' && !q.since && q.key !== 'p1c')) {
    for (const v of p.options ? p.options.map(([x]) => x) : [0, 129, 8192, 16256]) {
      const x = F.initPreset(); p.set(x, v);
      let y = F.initPreset(); for (const m of o.sendParam(p, v, x, ctx())) y = F.withControl(y, null, m[1], m[2]) ?? y;
      assert.equal(p.get(y), v, `${p.key} ${v}`);
    }
  }
  // the unit's own controller numbers
  const map = F.initMap(); param('map', 'c3').set(map, 0x11); param('map', 'c30').set(map, 0x3c);
  assert.deepEqual([map[19], map[3]], [0, 0x11], 'a parameter has one controller');
  assert.deepEqual(edit('p11', 129, ctx({ map })), [[0xb3, 3, 1], [0xb3, 35, 1]]);
  assert.deepEqual(edit('p3c', 129, ctx({ map })), [[0xb3, 30, 1], [0xb3, 62, 1]]);
  assert.ok(whole(edit('p1b', 129, ctx({ map }))));
  // nothing but whole panels with the controller filter on or an input off
  for (const [key, v] of [['ccfilter', 1], ['insel', 1]]) { const g = F.initGlobal(); param('global', key).set(g, v); assert.ok(whole(edit('p11', 200, ctx({ global: g })))); }
});

test('channels come from the unit\'s settings; its own knobs are followed', () => {
  const g = F.initGlobal(), o = obj('preset');
  param('global', 'chin').set(g, 6); param('global', 'chout').set(g, 8);
  const c = ctx({ global: g }), get = (k, raw) => param('preset', k).get(o.receive(raw, F.initPreset(), c));
  assert.equal(channelOf(c), 6); assert.equal(channelOf(ctx()), 3);
  assert.deepEqual(o.slots.recall(0, 42, c), [[0xc6, 42]]);
  assert.equal(get('p11', [0xb8, 19, 5]), (5 << 7) | 127);
  assert.equal(get('p16', [0xb8, 90, 100]), 100 << 7);
  assert.equal(param('preset', 'p16').get(o.receive([0xb0, 90, 100], F.initPreset(), unitOf(211))), 99, '2.1 sends one too much');
  assert.equal(get('p27', [0xb8, 83, 2]), 1);
  assert.equal(o.receive([0xb8, 103, 5], F.initPreset(), c), null);
  assert.equal(o.receive([0xb6, 19, 5], F.initPreset(), c), null);
  // the module page has a new context for each message: the two halves of a knob still make one value
  let d = F.initPreset(); for (const m of [[0xb8, 19, 5], [0xb8, 51, 3]]) d = o.receive(m, d, ctx({ global: g })) ?? d;
  assert.equal(param('preset', 'p11').get(d), (5 << 7) | 3);
});

test('settings go one by one, trims never', () => {
  const g = F.initGlobal(), o = obj('global');
  assert.deepEqual(M.set(0x12, 5), [0xf0, 4, 8, 0x23, 0x12, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  assert.deepEqual(o.sendParam(param('global', 'transpose'), 5, (param('global', 'transpose').set(g, 5), g), ctx()), [M.set(0x12, 5)]);
  assert.equal(o.sendAll.build(g, ctx()).length, 25);
  assert.equal(o.sendParam(param('global', 'g30'), 1, g, ctx()), null);
  assert.equal(formatParam(param('global', 'transpose'), 5), '-19');
});

test('values in the unit\'s terms, and back', () => {
  const d = F.initPreset(), show = (k) => { const p = at(param('preset', k), d); return formatParam(p, p.get(d)); };
  const put = (k, v) => param('preset', k).set(d, v);
  put('p01', 0); assert.equal(show('p01'), '1.00 ms'); put('p02', 16383); assert.equal(show('p02'), '10.00 s'); put('p3c', 16383); assert.equal(show('p3c'), '127 ms');
  put('p0d', 16383); assert.equal(show('p0d'), '+12.05 st'); put('p0f', 1); assert.equal(show('p0d'), '+36.00 st');
  put16(d, 113, 0); assert.match(show('p0e'), / st$/); put('p0e', 16383); assert.equal(show('p0e'), '+3.500 Hz', 'an edit makes it hertz, as on the unit');
  for (const p of F.presetParams.filter((q) => q.parse)) for (const v of [0, 700, 8192, 16383]) {
    const q = at(p, d), back = q.parse(q.format(v));
    assert.equal(q.format(back), q.format(v), `${p.key} ${v}: ${q.format(v)}`);
  }
  for (let i = 0; i < 21; i++) { put('p1c', i); assert.equal(param('preset', 'p1c').get(d), i); assert.equal(Math.floor((param('preset', 'p1b').get(d) * 21) / 16384), i); }
});

test('the round MIDI plug carries changes only', () => {
  const usb = mini.link({ input: 'Moog Minitaur', output: 'Moog Minitaur' }), din = mini.link({ input: 'Some port', output: 'Some port' });
  assert.ok(usb.can.includes('reply')); assert.ok(!din.can.includes('reply'));
  for (const o of mini.objects.filter((x) => x.request || x.fetch)) assert.equal(o.needs, 'reply', o.key);
});

test('the demo unit answers, stores and follows', async () => {
  const unit = mini.simulate(), ask = (m) => unit.handle(m)[0];
  assert.ok(mini.identity(ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])));
  for (const s of mini.fullDump.filter((x) => x.bytes)) assert.ok(s.accept(ask(s.bytes())), s.label);
  for (const r of mini.requests) assert.ok(mini.recognise(ask(r.bytes())), r.label);
  unit.handle(M.preset(12, F.putName(F.initPreset(), 'Mine'))); unit.handle([0xc0, 12]);
  assert.equal(F.presetName(F.decodePreset(ask(M.request(3)))), 'Mine');
  unit.handle([0xb0, 71, 64]); unit.handle([0xb0, 90, 100]);
  const now = F.decodePreset(ask(M.request(3)));
  assert.deepEqual([param('preset', 'p0c').get(now), param('preset', 'p16').get(now)], [1, 100 * 128 - 1]);
  const c = F.initMap(); c[19] = 0; c[F.CV] = 0x11;
  for (const k of ['c19', 'v0']) unit.handle(obj('map').sendParam(param('map', k), 0, c));
  assert.deepEqual([...await obj('map').fetch({ request: async (m) => ask(m) })], [...c]);
});

test('the translator: its own preset exactly, and every value it knows without the exact copy', () => {
  const o = obj('preset'), unit = mini.simulate();
  const KEYS = ['p0b', 'p0c', 'p09', 'p0a', 'p11', 'p12', 'p13', 'p14', 'p1b', 'p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p26', 'p28', 'p24', 'p25', 'p22', 'p23', 'p15', 'p16', 'p1a'];
  for (let n = 0; n < 128; n++) {
    const d = F.decodePreset(unit.handle(M.request(4, n))[0]);
    const put = (k, v) => param('preset', k).set(d, v);
    if (n % 5 === 0) { put('p0f', n % 2); put('p0d', (n * 977) % 16384); }
    put('p1a', n % 5); put('p24', n % 8); put('p15', n * 129); put('p16', 16383 - n * 100); put('p23', n * 100);
    const c = o.toCommon(d);
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    delete c.extra;
    const { data } = o.fromCommon(c, o.init());
    for (const k of KEYS) { const p = param('preset', k), a = p.get(d), b = p.get(data); assert.ok(p.options ? a === b : Math.abs(a - b) <= 8, `${n} ${k} ${p.label}: ${a} ${b}`); }
    const pitch = (x) => ((param('preset', 'p0d').get(x) - 8192) / 8192) * (param('preset', 'p0f').get(x) ? 36 : 12.05);
    assert.ok(Math.abs(pitch(data) - pitch(d)) < 0.02, `${n} oscillator 2 pitch ${pitch(d)} ${pitch(data)}`);
  }
  // the filter envelope in place of the LFO is a pitch envelope in the shared model
  const d = F.initPreset(); param('preset', 'p1a').set(d, 5); param('preset', 'p23').set(d, 8192);
  const c = o.toCommon(d);
  assert.ok(c.pitch.envDepth > 0.49 && !c.pitch.lfo1); delete c.extra;
  assert.ok(o.fromCommon(c, o.init()).report.dropped.includes('Pitch envelope'));
});
