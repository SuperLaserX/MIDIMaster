// Novation XioSynth: parameters, messages, live edits, templates, simulator and translator. The unit's own system is run in
// tests/novation-xio-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import xio from '../js/devices/defs/novation-xiosynth.js';
import ks4 from '../js/devices/defs/novation-ks4.js';
import { initProgram, M as KS } from '../js/devices/defs/novation-ks-common.js';
import { M, STEPS, controlAt, controlName, initXio, initTemplate, initXioGlobal, decodeSound, decodeXioGlobal, xioKind, XIO_USED } from '../js/devices/defs/novation-xio-common.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 15, data: {}, loaded: new Set(), names: {}, ...o });
const obj = (key) => xio.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);
const at = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });

test('every bit of a sound, a template and the settings belongs to a parameter or a name; every group and section is listed', () => {
  for (const o of xio.objects) {
    const seen = new Uint8Array(o.size);
    const keys = new Set();
    for (const p of o.params) {
      for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] |= p.bits ? ((1 << p.bits) - 1) << p.shift : 127;
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      assert.ok(o.layout.some((l) => l.group === p.group), p.group);
      if (o.sections) assert.ok(o.sections.some((s) => s.key === p.section), p.section);
      if (p.options) assert.equal(p.control, 'list', p.key);
    }
    for (const f of [].concat(o.nameField ?? [])) f.set(new Uint8Array(o.size), '~'.repeat(16)).forEach((v, i) => { if (v) seen[i] |= 127; });
    assert.deepEqual([...seen.keys()].filter((i) => seen[i] !== 127), []);
  }
});

test('messages: sounds, templates, settings; never a sound request, a synth table or the update command', () => {
  const s = obj('program').sendAll.build(initXio());
  assert.deepEqual(s.slice(0, 13), [0xf0, 0, 0x20, 0x29, 1, 0x42, 0x7f, 0, 0, 0x10, 0, 0, 0]);
  assert.equal(s.length, 270);
  assert.deepEqual([...decodeSound(s)], [...initXio()]);
  const st = obj('program').slots.store(2, 49, ctx(), initXio());
  assert.deepEqual([st[7], st[8], st[11], st[12]], [1, 1, 2, 49]);
  assert.ok(xio.gapAfter(st) > 0);
  assert.deepEqual(obj('program').slots.recall(2, 5, ctx()), [[0xbf, 32, 0x22], [0xcf, 5]]);
  const t = obj('setup').slots.store(1, 15, ctx(), initTemplate());
  assert.equal(t.length, 1808);
  assert.deepEqual([...t.slice(0, 13), ...t.slice(-3)], [0xf0, 0, 0x20, 0x29, 2, 5, 0x7f, 1, 0, 0x11, 3, 0, 15, 0x12, 0x34, 0xf7]);
  assert.equal(obj('setup').sendAll.build(initTemplate())[7], 0);
  assert.deepEqual(obj('global').request(), [0xf0, 0, 0x20, 0x29, 3, 5, 0x7f, 0, 0, 0x11, 5, 0, 0, 0, 0, 0xf7]);
  assert.deepEqual([M.global(initXioGlobal())[10], M.saveGlobal(initXioGlobal())[10], M.saveGlobal(initXioGlobal()).length], [3, 6, 272]);
  // a request for a sound overwrites the unit's memory: none anywhere in the definition
  assert.equal(obj('program').request, undefined); assert.equal(xio.fullDump, undefined);
  assert.deepEqual(xio.requests.map((r) => r.bytes(ctx())[4]), [3]);
  const table = [...ID_TABLE(), ...new Array(0x1400).fill(0), 0x12, 0x34, 0xf7];
  assert.equal(xioKind(table), 'table');
  assert.ok(xio.skipOnSend(table)); assert.equal(xio.skipOnSend(t), null);
});
const ID_TABLE = () => [0xf0, 0, 0x20, 0x29, 2, 5, 0x7f, 1, 0, 0x11, 3, 0, 0x7f];

test('the KS and Xio editors take their own sounds only', () => {
  const x = M.sound(initXio()), k = KS.program(initProgram(), ctx());
  assert.deepEqual([xio.recognise(x), ks4.recognise(x), xio.recognise(k), ks4.recognise(k)], [true, false, false, true]);
  assert.deepEqual([xio.recognise(M.template(initTemplate())), ks4.recognise(M.template(initTemplate()))], [true, false]);
});

test('live edits: controllers, X-Gator switches and steps', () => {
  const d = initXio();
  const edit = (key, v) => { const p = param('program', key); writeParam(d, p, v); return obj('program').sendParam(p, v, d, ctx()); };
  assert.deepEqual(edit('b2e', 44), [[0xbf, 105, 44]]);
  assert.deepEqual(edit('be4', 3), [[0xbf, 98, 40], [0xbf, 6, 3]]);
  assert.deepEqual(edit('be3.0', 1), [[0xbf, 98, 104], [0xbf, 6, 0x2d]]);
  assert.deepEqual(edit('be3.2', 0), [[0xbf, 98, 104], [0xbf, 6, 0x30]]);
  assert.equal(edit('step2', 5).length, 270, 'a step has no controller');
  assert.equal(d[0xea] >> 3, 5);
  assert.equal(obj('program').params.filter((p) => p.group === 'X-Gator steps').length, STEPS);
  assert.equal(param('program', 'b80').options.length, 17, 'no drum waves');
  const heard = obj('program').receive;
  heard([0xbf, 98, 104], d, ctx());
  assert.equal(heard([0xbf, 6, 0x2c], d, ctx())[0xe3] & 1, 0);
  assert.equal(heard([0xbf, 105, 9], d, ctx())[0x2e], 9);
});

test('templates: a control shows what its type has; types, button kinds and reversed ranges as the unit sets them', () => {
  const o = obj('setup');
  let d = o.init();
  const p = (k) => at(param('setup', k), d);
  const visible = (i) => o.params.filter((x) => x.key.startsWith(`c${i}`) && /^c\d+[a-z]+$/.test(x.key) && x.key.replace(/[a-z]+$/, '') === `c${i}` && !at(x, d).hidden).map((x) => x.key.replace(`c${i}`, ''));
  assert.deepEqual(visible(1), ['t'], 'no control');
  writeParam(d, p('c1t'), 1);
  assert.deepEqual(visible(1), ['t', 'n', 'l', 'h', 'd', 'k', 'v', 'ch', 'p', 'f']);
  writeParam(d, p('c1l'), 100); writeParam(d, p('c1h'), 20);
  assert.equal(d[controlAt(0) + 0x14] & 0x10, 0x10, 'reversed');
  writeParam(d, p('c23t'), 5);
  assert.deepEqual(visible(23), ['t', 'c', 'ch', 'p']);
  assert.equal(p('c23ch').label, 'Device ID');
  writeParam(d, p('c23c'), 9);
  assert.equal(formatParam(p('c23c'), 9), 'Pause'); assert.equal(d[controlAt(22) + 0x19], 9);
  writeParam(d, p('c23t'), 1); writeParam(d, p('c23b'), 3);
  assert.ok(visible(23).includes('s')); assert.equal(d[controlAt(22) + 0x14] & 0x20, 0x20);
  writeParam(d, p('c23b'), 2);
  assert.equal(d[controlAt(22) + 0x13] & 0x0c, 8); assert.equal(readParam(d, p('c23b')), 2);
  assert.ok(param('setup', 'c1t').options.every(([v]) => ![5, 6, 9].includes(v)), 'MMC, notes and program changes are for buttons');
  d = o.nameField[1].set(d, 'Cutoff');
  assert.equal(controlName(d, 0), 'Cutoff');
  assert.equal(o.nameField[1].section, 'ka');
  assert.equal(o.sendParam(param('setup', 't17'), 0, d)[7], 0);
  assert.equal(o.nameField.length, 52);
});

test('settings and demo unit: stores, Memory protect', () => {
  const sim = xio.simulate();
  const all = (list) => list.flatMap((x) => sim.handle(x) || []);
  const o = obj('program'), c = ctx();
  const d = initXio(); d[0x2e] = 11;
  all([o.slots.store(2, 7, c, d), ...o.slots.recall(2, 7, c)]);
  assert.deepEqual([...sim.state.edit], [...d]);
  all(o.sendParam(param('program', 'be3.0'), 1, (d[0xe3] |= 1, d), c));
  assert.equal(sim.state.edit[0xe3] & 1, 1);
  all([obj('setup').slots.store(1, 3, c, initTemplate())]);
  assert.deepEqual([...sim.state.templates[3]], [...initTemplate()]);
  const g = decodeXioGlobal(all([M.requestGlobal()])[0]);
  assert.deepEqual([...g], [...initXioGlobal()]);
  writeParam(g, param('global', 'g2d'), 242); writeParam(g, param('global', 'g15.4'), 0);
  assert.deepEqual([g[0x2d], g[0x2e]], [2, 42]);
  all([obj('global').sendParam(param('global', 'g2d'), 242, g)]);
  all([o.slots.store(2, 7, c, initXio())]);
  assert.equal(sim.state.mem[107][0x2e], 11, 'protected');
  const items = xio.libraryItems([M.store(1, 4, d), M.storeTemplate(2, initTemplate()), M.global(g)]);
  assert.deepEqual(items.map((i) => [i.label, i.object]), [['Sound 104', 'program'], ['Template 3', 'setup'], ['Global settings', 'global']]);
});

test('dumps from the unit\'s menu: what to do is said, a bank gives its names', async () => {
  for (const key of ['program', 'setup']) await assert.rejects(obj(key).fetch({ g: { demo: true, transport: { on() {} } } }), /Global menu > Dump > Current/);
  let heard = null;
  const g = { transport: { on: (_k, f) => { heard = f; return () => {}; } } };
  const said = [];
  const got = obj('program').fetch({ g, toast: (t) => said.push(t) });
  heard(M.template(initTemplate())); heard(M.sound(initXio()));
  assert.deepEqual([...await got], [...initXio()]);
  assert.match(said[0], /Current Sound/);
  const names = [];
  const scan = obj('program').slots.scanBank({ g, toast() {} }, 2, (i, name) => names.push([i, name]));
  for (let i = 0; i < 100; i++) { heard(M.store(1, i, initXio())); heard(M.store(2, i, initXio())); }
  await scan;
  assert.equal(names.length, 100); assert.deepEqual(names[99], [99, 'INIT PROG']);
});

test('translators: exact on the same unit, KS programs both ways, the shared model', () => {
  const o = obj('program'), k = ks4.objects[0];
  const d = decodeSound(M.sound(Uint8Array.from({ length: 256 }, (_, i) => (i === 0xd1 ? 127 : i === 0xdd ? 7 : (i * 37 + 5) & 127))));
  assert.deepEqual([...o.fromCommon(o.toCommon(d), o.init()).data], [...d]);
  const s = initProgram(); s[0x80] = 20; s[0x2e] = 33;
  const r = o.fromCommon(k.toCommon(s), o.init());
  assert.deepEqual([r.data[0x80], r.data[0x2e], r.data[0xd1]], [4, 33, 127]);
  assert.ok(r.report.approximated.length);
  const back = k.fromCommon(o.toCommon(d), k.init()).data;
  const same = (x) => [...x.slice(0, 0x97), ...x.slice(0xa7, 0xd1)];
  assert.deepEqual(same(back), same(d));
  const plain = o.toCommon(initXio()); delete plain.extra;
  const made = o.fromCommon(plain, o.init()).data;
  assert.equal(made[0x80], 2); assert.ok([...made].every((v) => v <= 127)); assert.equal(XIO_USED, 250);
});
