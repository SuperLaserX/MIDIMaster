// Novation X-Station: parameters, messages, live edits, templates, simulator and translator. The unit's own system is run
// in tests/novation-x-station-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import xs from '../js/devices/defs/novation-x-station.js';
import xio from '../js/devices/defs/novation-xiosynth.js';
import ks4 from '../js/devices/defs/novation-ks4.js';
import { initProgram, M as KS } from '../js/devices/defs/novation-ks-common.js';
import { initXio, M as XIO, initTemplate as xioTemplate } from '../js/devices/defs/novation-xio-common.js';
import { M, CONTROLS, TSIZE, controlAt, controlName, placeOf, isButton, initXs, initTemplate, decodeSound, decodeTemplate, xsKind, XS_USED } from '../js/devices/defs/novation-xs-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 15, data: {}, loaded: new Set(), names: {}, ...o });
const obj = (key) => xs.objects.find((o) => o.key === key);
const maps = new Map(xs.objects.map((o) => [o.key, new Map(o.params.map((p) => [p.key, p]))]));
const param = (o, key) => maps.get(o).get(key);
const at = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });

test('every bit of a sound and a template belongs to a parameter or a name; every group and section is listed', () => {
  for (const o of xs.objects) {
    const seen = new Uint8Array(o.size), keys = new Set(), groups = new Set(o.layout.map((l) => l.group)), sections = new Set(o.sections.map((s) => s.key));
    for (const p of o.params) {
      for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] |= p.bits ? ((1 << p.bits) - 1) << p.shift : 127;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(groups.has(p.group), p.group); assert.ok(sections.has(p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    for (const f of [].concat(o.nameField)) f.set(new Uint8Array(o.size), '~'.repeat(16)).forEach((v, i) => { if (v) seen[i] |= 127; });
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 127), []);
  }
  assert.equal(obj('program').params.filter((p) => /X-Gator|Touchpad/.test(p.group)).length, 0, 'the X-Station has neither in its sounds');
});

test('messages: sounds and templates; never a sound request or the unit\'s own synth layout', () => {
  const s = obj('program').sendAll.build(initXs());
  assert.deepEqual(s.slice(0, 13), [0xf0, 0, 0x20, 0x29, 1, 0x42, 0x7f, 0, 0, 0x10, 0, 0, 0]);
  assert.deepEqual([...decodeSound(s)], [...initXs()]);
  assert.deepEqual(obj('program').slots.recall(2, 5, ctx()), [[0xbf, 32, 0x22], [0xcf, 5]]);
  const t = obj('setup').slots.store(1, 39, ctx(), initTemplate());
  assert.equal(t.length, 8208);
  assert.deepEqual([...t.slice(0, 13), ...t.slice(-3)], [0xf0, 0, 0x20, 0x29, 2, 0, 0x7f, 1, 0, 0x18, 3, 0, 39, 0x12, 0x34, 0xf7]);
  assert.equal(decodeTemplate(t)[0x10], 39, 'its own number is in the data');
  assert.equal(obj('setup').sendAll.build(initTemplate())[7], 0);
  assert.ok(xs.gapAfter(t) > xs.gapAfter(s));
  for (const o of xs.objects) assert.equal(o.request, undefined);
  assert.equal(xs.fullDump, undefined); assert.equal(xs.requests, undefined);
  for (const n of [0x28, 0x29]) { const own = t.slice(); own[12] = n; assert.equal(xsKind(own), 'table'); assert.ok(xs.skipOnSend(own)); }
  assert.equal(xs.skipOnSend(t), null);
});

test('the KS, Xio and X-Station editors take their own sounds and templates only', () => {
  const msgs = [M.sound(initXs()), XIO.sound(initXio()), KS.program(initProgram(), ctx()), M.template(initTemplate()), XIO.template(xioTemplate())];
  assert.deepEqual(msgs.map((m) => [xs, xio, ks4].findIndex((d) => d.recognise(m))), [0, 1, 2, 0, 1]);
  for (const m of msgs) assert.equal([xs, xio, ks4].filter((d) => d.recognise(m)).length, 1);
});

test('live edits: controllers; the EQ, output level and compressor have none and send the whole sound', () => {
  const d = initXs(), o = obj('program');
  const edit = (key, v) => { const p = param('program', key); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };
  assert.deepEqual(edit('b2e', 44), [[0xbf, 105, 44]]);
  for (const b of ['bd2', 'bd6', 'bdc']) assert.equal(edit(b, 7).length, 270, b);
  assert.equal(formatParam(param('program', 'bd6'), 0), '1.0 : 1'); assert.equal(formatParam(param('program', 'bd7'), 44), '-20 dB');
  assert.equal(o.receive([0xbf, 105, 9], d, ctx())[0x2e], 9);
  assert.equal(o.receive([0xbe, 105, 9], d, ctx()), null, 'another channel');
});

test('templates: a control shows what its type has', () => {
  const o = obj('setup');
  let d = o.init();
  const p = (k) => at(param('setup', k), d);
  const visible = (i) => o.params.filter((x) => new RegExp(`^c${i}[a-z]`).test(x.key) && !at(x, d).hidden).map((x) => x.key.replace(`c${i}`, ''));
  assert.deepEqual(visible(3), ['t'], 'no control');
  writeParam(d, p('c3t'), 1);
  assert.deepEqual(visible(3), ['t', 'n', 'l', 'h', 'd', 'k', 'v', 'ch', 'p', 'f']);
  writeParam(d, p('c3l'), 100); writeParam(d, p('c3h'), 20);
  assert.equal(d[controlAt(2) + 0x14] & 0x10, 0x10, 'reversed');
  // SysEx: only the bytes in use, not the one the value goes to
  writeParam(d, p('c3t'), 4);
  assert.equal(readParam(d, p('c3x')), 0);
  writeParam(d, p('c3x'), 3); writeParam(d, p('c3y'), 2);
  assert.deepEqual(visible(3), ['t', 'l', 'h', 'd', 'k', 'v', 'x', 'y', 'x1', 'x3', 'p']);
  assert.equal(p('c3y').options.length, 4);
  writeParam(d, p('c3x'), 1);
  assert.equal(readParam(d, p('c3y')), 0, 'the value has no byte any more');
  // a button
  assert.ok(isButton(1) && !isButton(2)); assert.equal(placeOf(1), 'Unison');
  writeParam(d, p('c2t'), 5);
  assert.deepEqual(visible(2), ['t', 'c', 'ch', 'p']); assert.equal(p('c2ch').label, 'Device ID');
  writeParam(d, p('c2t'), 12); writeParam(d, p('c2g'), 40);
  assert.deepEqual(visible(2), ['t', 'g']); assert.equal(d[controlAt(1) + 0x19], 40);
  writeParam(d, p('c2t'), 1); writeParam(d, p('c2b'), 3); writeParam(d, p('c2s'), 4);
  assert.equal(d[controlAt(1) + 0x2f], 4); assert.ok(visible(2).includes('s'));
  d = o.nameField[2].set(d, 'Glide');
  assert.equal(controlName(d, 0), 'Glide'); assert.equal(o.nameField.length, CONTROLS + 2);
  d = o.nameField[1].set(d, 'My own synths'); assert.equal(o.nameField[1].get(d), 'My own synths'); assert.equal(o.nameField[0].get(d), 'New Template');
});

test('templates: inputs, effects and zones', () => {
  const d = initTemplate();
  const p = (k) => at(param('setup', k), d);
  assert.ok(!p('i32g').hidden && p('i2ag').hidden && p('fx201').hidden, 'stereo: one pair of settings, the effects of input 1');
  writeParam(d, p('t28'), 1);
  assert.ok(p('i32g').hidden && !p('i2eg').hidden && !p('fx201').hidden);
  // a template without zones gets the unit's own first ones before a change
  d.fill(0, 0xb8, 0xe2);
  writeParam(d, p('tb9.0'), 1); writeParam(d, p('z13'), 59);
  assert.deepEqual([...d.slice(0xb8, 0xc0)], [1, 1, 0x70, 2, 0, 59, 64, 7]);
});

test('demo unit, library', () => {
  const sim = xs.simulate();
  const all = (list) => list.flatMap((x) => sim.handle(x) || []);
  const o = obj('program'), c = ctx(), d = initXs();
  d[0x2e] = 11;
  all([o.slots.store(2, 7, c, d), ...o.slots.recall(2, 7, c)]);
  assert.deepEqual([...sim.state.edit], [...d]);
  all([obj('setup').slots.store(1, 3, c, initTemplate())]);
  assert.equal(sim.state.templates[3].length, TSIZE); assert.equal(sim.state.templates[3][0x10], 3);
  const items = xs.libraryItems([M.store(1, 4, d), M.storeTemplate(2, initTemplate())]);
  assert.deepEqual(items.map((i) => [i.label, i.object]), [['Sound 104', 'program'], ['Template 3', 'setup']]);
});

test('dumps from the unit\'s menu: what to do is said', async () => {
  await assert.rejects(obj('program').fetch({ g: { demo: true, transport: { on() {} } } }), /In Synth mode.*Dump > Current Sound and press WRITE/);
  await assert.rejects(obj('setup').fetch({ g: { demo: true, transport: { on() {} } } }), /Not in Synth mode.*Current Template/);
});

test('translators: exact on the same unit, KS and XioSynth sounds both ways, the shared model', () => {
  const o = obj('program'), k = ks4.objects[0], x = xio.objects[0];
  const d = decodeSound(M.sound(Uint8Array.from({ length: 256 }, (_, i) => (i === 0xd1 ? 127 : i >= 0x97 && i < 0xa7 ? 65 + (i % 26) : (i * 37 + 5) & 127))));
  assert.deepEqual([...o.fromCommon(o.toCommon(d), o.init()).data], [...d]);
  const body = (v) => [...v.slice(0, 0xd1)];
  const onXio = x.fromCommon(o.toCommon(d), x.init()).data;
  assert.deepEqual(body(onXio), body(d)); assert.equal(onXio[0xdd] & 7, 7);
  const g = initXio(); g[0xe3] = 1; g[0x2e] = 50;
  const r = o.fromCommon(x.toCommon(g), o.init());
  assert.equal(r.data[0x2e], 50); assert.ok([...r.data.slice(XS_USED)].every((v) => v === 0)); assert.ok(r.report.dropped.includes('X-Gator'));
  const s = initProgram(); s[0x80] = 20;
  assert.equal(o.fromCommon(k.toCommon(s), o.init()).data[0x80], 4, 'a drum wave becomes noise');
  assert.deepEqual(body(k.fromCommon(o.toCommon(d), k.init()).data), body(d));
  const plain = o.toCommon(initXs()); delete plain.extra;
  assert.ok([...o.fromCommon(plain, o.init()).data].every((v) => v <= 127));
});
