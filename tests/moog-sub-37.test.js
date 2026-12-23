// Moog Sub 37 / Subsequent 37: parameters, messages, older presets, live edits, the unit's own controllers, settings, the
// demo unit and the translator. The unit's own firmware is run in tests/moog-sub-37-emu.test.js to -emu5.
import test from 'node:test';
import assert from 'node:assert/strict';
import sub37, { channelOf } from '../js/devices/defs/moog-sub-37.js';
import * as F from '../js/devices/defs/moog-s37-format.js';
import { u16, put16 } from '../js/devices/defs/moog-codebox.js';
import { formatParam } from '../js/core/model/memmap.js';

const { M } = F;
const obj = (key) => sub37.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const ctx = (data = {}) => ({ channel: 3, data, loaded: new Set(Object.keys(data)), names: {} });
const at = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d) : {}) });
const whole = (m) => typeof m[0] === 'number';
const list = (m) => (whole(m) ? [m] : m);
const sum = (d) => { let s = 0; for (let i = 0; i < 244; i++) s += u16(d, i); return s & 0xffff; };

test('every bit of a preset belongs to one parameter or the name; options are lists; every group and section is listed', () => {
  for (const o of sub37.objects) {
    const keys = new Set(), groups = new Set(o.layout.map((l) => l.group)), bits = new Uint8Array(o.size * 8);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group);
      if (p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
      if (o.key !== 'preset') { for (let i = 0; i < (p.size || 1) * 8; i++) bits[p.offset * 8 + i]++; continue; }
      const d = new Uint8Array(o.size); p.set(d, 0xffff);
      d.forEach((x, i) => { for (let b = 0; b < 8; b++) if (x >> b & 1) bits[i * 8 + b]++; });
    }
    if (o.key === 'preset') {
      const empty = {}; bits.forEach((n, i) => { assert.ok(n < 2, `bit ${i} twice`); if (!n && i >= 192) empty[(i >> 4).toString(16)] = (empty[(i >> 4).toString(16)] ?? 0) + 1; });
      assert.deepEqual(empty, { 10: 3, 13: 1, 14: 1, 15: 1, '1a': 2, '1b': 8, '9c': 4, f2: 7 }, 'the bits the unit itself leaves empty');
    } else assert.deepEqual([...bits.keys()].filter((i) => bits[i] !== 1 && !(o.key === 'tuning' && i < 128)), [], o.key);
  }
});

test('messages: the unit\'s layout, read back exactly, the sum of a preset 0', () => {
  const d = F.initPreset(), m = M.preset(200, d);
  assert.deepEqual(m.slice(0, 26), [0xf0, 4, 0x0c, 5, 7, 1, 72, 0, 0, 0, 0, 0, 0, 0, 0x60, 0, 0, 0, 0, 0, 0, 0, 1, 0x44, 0x25, 0x2e]);
  assert.deepEqual([m.length, M.panel(d).length, M.global(F.initGlobal()).length, M.request(0).length], [756, 756, 828, 17]);
  assert.ok(m.slice(1, -1).every((v) => v < 128));
  assert.deepEqual([...F.decodePreset(m)], [...d]);
  assert.equal(sum(d), 0); assert.equal(u16(d, 243), 0x6857, 'Moog\'s own Init Preset, to the sum');
  const answer = [...m]; answer[3] = 2; // 1.2 answers a request for a preset with type 02
  assert.equal(F.kindOf(answer), F.TYPE.preset);
  assert.ok(sub37.libraryItems([answer])[0].msgs.every((x) => x[3] === 5), 'type 02 is never sent back: it stores over the preset in use');
  assert.deepEqual([...F.decodeGlobal(M.global(F.initGlobal()))], [...F.initGlobal()]);
});

test('the message of all presets becomes one for each', () => {
  const all = [...M.preset(0, F.initPreset()).slice(0, 23)]; all[3] = 1;
  for (let n = 0; n < 256; n++) all.push(...M.preset(0, F.putName(F.initPreset(), `P${n}`)).slice(23, -1), ...(n < 255 ? [...new Array(63).fill(0), 1] : []));
  all.push(0xf7);
  assert.equal(F.kindOf(all), F.TYPE.bank);
  const items = sub37.libraryItems([all]);
  assert.deepEqual([items.length, items[2].name, items[255].name, F.numberOf(items[255].msgs[0]), items[255].label], [256, 'P2', 'P255', 255, 'Preset 16.16']);
  const [g] = sub37.libraryItems([M.global(F.initGlobal())]);
  assert.ok(g.msgs.every((m) => F.kindOf(m) === F.TYPE.set), 'the unit does not take the whole message');
  assert.deepEqual([...sub37.libraryItems([F.mapAll(F.initMap())])[0].data], [...F.initMap()]);
});

test('its own messages only; no dangerous one is ever built or taken', () => {
  for (const m of [M.panel(F.initPreset()), M.preset(1, F.initPreset()), M.global(F.initGlobal()), F.mapAll(F.initMap())]) assert.ok(sub37.recognise(m));
  for (const m of [M.request(0), M.mapRequest(), M.set(3, 1), [0xf0, 4, 0x0c, 0, ...new Array(60).fill(0), 0xf7], [0xf0, 4, 6, 4, 0xf7], M.panel(F.initPreset()).slice(0, 100)]) assert.ok(!sub37.recognise(m));
  const d = F.initPreset(), g = F.initGlobal(), c = F.initMap(), all = [];
  for (const o of ['preset', 'global', 'map']) for (const p of obj(o).params) { const data = { preset: d, global: g, map: c }[o], m = obj(o).sendParam(p, p.get?.(data), data, ctx()); if (m) all.push(...list(m)); }
  all.push(...sub37.requests.map((r) => r.bytes()), ...sub37.fullDump.filter((s) => s.bytes).map((s) => s.bytes()), ...obj('global').sendAll.build(g, ctx()), ...list(obj('map').sendAll.build(c)), ...list(obj('preset').sendAll.build(d, ctx())), obj('preset').slots.store(3, 3, ctx(), d));
  const own = all.filter((m) => m[0] === 0xf0);
  assert.ok(own.every((m) => [4, 5, 6, 0x18, 0x23].includes(m[3])), [...new Set(own.map((m) => m[3]))].join());
  assert.ok(own.every((m) => (m[3] !== 6 || [0, 1, 4].includes(m[4])) && (m[3] !== 0x18 || m[4] <= 1)));
});

test('older presets are brought to this format', () => {
  const old = (v, f) => { const d = F.initPreset(); F.setAt(d, 0x18, v); f(d); return F.migrate(d); };
  let d = old(2, (x) => { put16(x, 0x10, u16(x, 0x10) | (3 << 10)); F.setAt(x, 0x51, 0); F.setAt(x, 0x50, 2); });
  assert.deepEqual([0xb5, 0xb6, 0x56, 0x51, 0x50, 0x41, 0x18].map((i) => F.getAt(d, i)), [16383, 0x2000, 3, 2, 1, 1, 7]);
  assert.equal(sum(d), 0);
  d = old(5, (x) => { F.setAt(x, 0x57, 4); put16(x, 0x1c, 0x80bc); put16(x, 0x5c, 0x4030); put16(x, 0x9c, 0x0f00); });
  assert.deepEqual([F.getAt(d, 0x5d), F.getAt(d, 0x5a), param('preset', 's0c').get(d), param('preset', 's0n').get(d), param('preset', 's0t').get(d), F.first(d), F.last(d)], [1, 3, 0, 60, 1, 0, 15]);
  assert.deepEqual([...F.migrate(F.initPreset())], [...F.initPreset()]);
});

test('live edits: NRPN 400 + parameter with every bit; the whole panel for the rest', () => {
  const d = F.initPreset(), o = obj('preset');
  const edit = (key, v, c = ctx()) => { const p = param('preset', key); p.set(d, v); return o.sendParam(p, v, d, c); };
  assert.deepEqual(edit('p63', 16383), [[0xb3, 99, 3], [0xb3, 98, 115], [0xb3, 6, 127], [0xb3, 38, 127]]);
  assert.deepEqual(edit('pa7', 1).map((m) => m[2]), [4, 55, 0, 1]);
  for (const k of ['s0n', 's63x', 'sstart', 'cat', 'cvc8']) assert.ok(whole(edit(k, 1)), k);
  for (const p of o.params.filter((q) => q.id !== undefined)) for (const v of p.options ? p.options.map(([x]) => x) : [0, 129, 8192, 16383]) {
    const x = F.initPreset(); p.set(x, v);
    const c = ctx(); let y = F.initPreset(); for (const m of o.sendParam(p, v, x, c)) y = o.receive(m, y, c) ?? y;
    assert.deepEqual([...y], [...x], `${p.key} ${v}`);
  }
  // only whole presets with an input off; RLEAS ON goes after the preset
  const g = F.initGlobal(); param('global', 'inports').set(g, 1);
  assert.ok(whole(edit('p63', 200, ctx({ global: g }))));
  param('preset', 'p99').set(d, 0);
  const m = o.sendAll.build(d, ctx());
  assert.deepEqual([m.length, m[0][3], m[2][2] + (m[1][2] << 7)], [5, 4, 400 + 0x99]);
});

test('channels come from the unit\'s settings; its own knobs are followed', () => {
  const g = F.initGlobal(), o = obj('preset');
  assert.equal(channelOf(ctx({ global: g })), 0);
  param('global', 'chin').set(g, 16); param('global', 'chout').set(g, 8);
  const c = ctx({ global: g }), get = (k, ...raws) => { let d = F.initPreset(); for (const r of raws) d = o.receive(r, d, c) ?? d; return param('preset', k).get(d); };
  assert.equal(channelOf(c), 3, 'ALL: the module\'s channel');
  assert.deepEqual(o.slots.recall(8, 5, c), [[0xb3, 0, 0], [0xb3, 32, 1], [0xc3, 5]]);
  assert.equal(get('p63', [0xb8, 19, 5], [0xb8, 51, 3]), (5 << 7) | 3);
  assert.equal(get('p18', [0xb8, 76, 64]), 2);
  assert.equal(get('p63', [0xb3, 19, 5]), param('preset', 'p63').get(F.initPreset()), 'another channel');
  const map = F.initMap(); param('map', 'c20').set(map, 0x63);
  assert.deepEqual([map[19], map[20]], [0, 0x63], 'a parameter has one controller');
});

test('a knob the unit sends as NRPN is followed when every message comes with a context of its own', () => {
  // the module page builds a new context for each message; only its `data` stays the same object
  const o = obj('preset'), page = () => { const data = {}; return () => ({ channel: 0, data, loaded: new Set(Object.keys(data)), names: {} }); };
  const turn = (fresh, d, msgs) => { for (const m of msgs) d = o.receive(m, d, fresh()) ?? d; return d; };
  const one = page(), cut = param('preset', 'p63'), res = param('preset', 'p64');
  let d = turn(one, F.initPreset(), F.nrpn(0, 400 + 0x63, 777));
  assert.equal(cut.get(d), 777);
  // the unit leaves out what has not changed: the low part alone, then another parameter
  d = turn(one, d, [[0xb0, 38, 10]]); assert.equal(cut.get(d), (777 & ~127) | 10);
  d = turn(one, d, [[0xb0, 98, (400 + 0x64) & 127], [0xb0, 6, 40], [0xb0, 38, 5]]);
  assert.deepEqual([cut.get(d), res.get(d)], [(777 & ~127) | 10, (40 << 7) | 5]);
  // a second unit's page does not take over the first one's number
  const e = turn(page(), F.initPreset(), [[0xb0, 6, 1], [0xb0, 38, 1]]);
  assert.deepEqual([...e], [...F.initPreset()]);
});

test('settings go one by one, high values too, trims never', () => {
  const g = F.initGlobal(), o = obj('global');
  assert.deepEqual(M.set(0x37, 0xfe), [0xf0, 4, 0x0c, 0x23, 0x37, 1, 126, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  const sent = o.sendAll.build(g, ctx());
  assert.equal(sent.length, 40); assert.ok(sent.every((m) => ![0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2c, 0x2d, 0x2e].includes(m[4])));
  assert.equal(o.sendParam(param('global', 'g37'), 1, g, ctx()), null);
  assert.equal(formatParam(param('global', 'variance'), 125), '12.5 c');
});

test('values in the unit\'s terms, and back', () => {
  const d = F.initPreset(), show = (k) => { const p = at(param('preset', k), d); return formatParam(p, p.get(d)); };
  const put = (k, v) => param('preset', k).set(d, v);
  put('p7f', 0); assert.equal(show('p7f'), '1.00 ms'); put('p6a', 16383); assert.equal(show('p6a'), '10.00 s');
  put('p56', 0); put('p57', 16383); assert.equal(show('p57'), '+7.00 st'); put('p51', 1); assert.equal(show('p57'), '+36.00 st');
  put('p17', 0); put('p18', 0); assert.equal(show('p17'), '0.010 Hz'); put('p18', 2); assert.equal(show('p17'), '1.000 Hz');
  put('p0f', 8192); assert.equal(show('p0f'), '50.0 %'); put('p03', 4096 * 2); assert.equal(show('p03'), '120.0 BPM');
  put('p2d', 16383); assert.equal(show('p2d'), '+60.00 st');
  put('s4x', 0); assert.equal(show('s4x'), '-128'); put('s4v', 63); assert.equal(show('s4v'), '126');
  for (const p of F.presetParams.filter((q) => q.parse)) for (const v of p.max > 1000 ? [0, 700, 8192, 16383] : [0, 1, p.max]) {
    const q = at(p, d), back = q.parse(q.format(v));
    assert.equal(q.format(back), q.format(v), `${p.key} ${v}: ${q.format(v)}`);
  }
});

test('the steps: a grid of 64 with every lane, dim after the last', () => {
  const d = F.initPreset(), pat = F.stepGrid.pattern({ data: d });
  param('preset', 'send').set(d, 15);
  assert.equal(F.stepGrid.pattern({ data: d }).end, 16);
  assert.equal(pat.lanes.length, 8);
  for (const l of pat.lanes) { assert.equal(l.steps.length, 64); assert.ok(l.steps.every((p) => p && p.max === l.max), l.label); }
  const used = new Set(pat.lanes.flatMap((l) => l.steps.map((p) => p.key)));
  assert.equal(used.size, 512); assert.ok(F.presetParams.filter((p) => p.group === F.G.steps).every((p) => used.has(p.key)));
});

test('the demo unit answers, stores and follows', () => {
  const unit = sub37.simulate(), ask = (m) => unit.handle(m)[0];
  assert.ok(sub37.identity(ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])));
  assert.equal(sub37.describeIdentity(ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), 'Sub 37 / Subsequent 37, firmware 1.2.0');
  for (const s of sub37.fullDump.filter((x) => x.bytes)) assert.ok(s.accept(ask(s.bytes())), s.label);
  for (const r of sub37.requests) assert.ok(sub37.recognise(ask(r.bytes())), r.label);
  unit.handle(obj('preset').slots.store(12, 3, ctx(), F.putName(F.initPreset(), 'Mine')));
  for (const m of obj('preset').slots.recall(12, 3, { channel: 0 })) unit.handle(m);
  assert.equal(F.presetName(F.decodePreset(ask(M.request(0)))), 'Mine');
  for (const m of F.nrpn(0, 400 + 0x64, 5001)) unit.handle(m);
  assert.equal(param('preset', 'p64').get(F.decodePreset(ask(M.request(0)))), 5001);
  const c = F.initMap(); param('map', 'c102').set(c, 0x9f); unit.handle(obj('map').sendParam(param('map', 'c102'), 0x9f, c));
  assert.deepEqual([...F.decodeMap(ask(M.mapRequest()))], [...c]);
  unit.handle(M.set(0x37, 0xfe)); assert.equal(param('global', 'cvpitch').get(F.decodeGlobal(ask(M.request(4)))), 0xfe);
});

test('the translator: its own preset exactly, and every value it knows without the exact copy', () => {
  const o = obj('preset'), unit = sub37.simulate();
  const KEYS = ['p50', 'p54', 'p4f', 'p63', 'p64', 'p66', 'p67', 'p68', 'p69', 'p6a', 'p6b', 'p6c', 'p7f', 'p80', 'p81', 'p82', 'p16', 'p11', 'p9a', 'p9b', 'p97', 'p9d', 'p51', 'p6f', 'p85', 'p28', 'p41', 'p2d', 'p46', 'p2e', 'p47', 'p5e'];
  for (let n = 0; n < 256; n++) {
    const d = F.decodePreset(unit.handle(M.request(1, n))[0]), put = (k, v) => param('preset', k).set(d, v);
    if (n % 5 === 0) { put('p57', (n * 977) % 16384); put('p51', n % 2); }
    put('p28', n % 5); put('p41', (n + 2) % 5); put('p9a', n % 25); put('p97', n % 5); put('p85', (n * 61) % 16384); put('p2d', 8192 + n * 9);
    // amounts that stand by themselves, not on the wheel
    for (const k of ['p23', 'p24', 'p25', 'p26', 'p3c', 'p3d', 'p3e', 'p3f']) put(k, 8192);
    if (n % 7 === 0) { put('p5f', 1); put('p60', 3000 + n); }
    const c = o.toCommon(d);
    assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
    delete c.extra;
    const { data } = o.fromCommon(c, o.init());
    // waves come back as the nearest of the four named ones
    for (const k of KEYS.filter((x) => !['p50', 'p54', 'p5e'].includes(x))) { const p = param('preset', k), a = p.get(d), b = p.get(data); assert.ok(p.options ? a === b : Math.abs(a - b) <= 8, `${n} ${k} ${p.label}: ${a} ${b}`); }
    const level = (x, on, l) => (param('preset', on).get(x) ? param('preset', l).get(x) : 0);
    for (const [on, l] of [['p5a', 'p59'], ['p5e', 'p5d'], ['p5b', 'p5c'], ['p5f', 'p60']]) assert.ok(Math.abs(level(d, on, l) - level(data, on, l)) <= 8, `${n} ${l}`);
    const pitch = (x) => 12 * param('preset', 'p53').get(x) + ((param('preset', 'p57').get(x) - 8192) / 8191) * F.osc2Span(x);
    if (!param('preset', 'p56').get(d)) assert.ok(Math.abs(pitch(data) - pitch(d)) < 0.02, `${n} oscillator 2 pitch ${pitch(d)} ${pitch(data)}`);
    const rate = (x, r, g) => param('preset', r).get(x) + 5486 * param('preset', g).get(x);
    for (const [r, g] of [['p17', 'p18'], ['p30', 'p31']]) assert.ok(Math.abs(rate(d, r, g) - rate(data, r, g)) < 12, `${n} LFO rate`);
    assert.equal(o.toCommon(data).osc[0].wave, c.osc[0].wave);
  }
  // an amount the wheel brings in is not constant; the filter envelope on a modulation is a pitch envelope
  const d = F.initPreset(), put = (k, v) => param('preset', k).set(d, v);
  put('p23', 16383); put('p2d', 12000); assert.equal(o.toCommon(d).pitch.lfo1, 0);
  put('p23', 8192); put('p28', 5); put('p29', 0); assert.ok(o.toCommon(d).pitch.envDepth > 0.4);
});
