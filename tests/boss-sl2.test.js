// Boss SL-2: the address map, settings, messages, the editor against the demo unit, .tsl files, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, patternNumber, readTsl, writeTsl } from '../js/devices/defs/boss-sl2.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, dt1, rq1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { identityTakes } from '../js/devices/identify.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import { change } from './helpers/app-order.js';

const U8 = (l) => Uint8Array.from(l), ctx = () => ({ deviceId: 0x10, channel: 0, names: {} }), many = (m) => (typeof m[0] === 'number' ? [m] : m).map(U8), [pattern, system, play] = def.objects;
const by = (o, group, label) => { const p = o.params.find((x) => x.group === group && x.label === label); assert.ok(p, `${group} ${label}`); return p; }, at = (m) => parseDt1(m, T.MODEL).addr;
function bench() {
  const sim = def.simulate(), sent = [], c = ctx();
  const client = { send: async (b) => { sent.push(U8(b)); sim.handle(U8(b)); }, request: async (b, o) => { const r = sim.handle(U8(b)).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; } };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

test('every byte has a setting that holds and shows its range', () => {
  for (const o of [pattern, system]) {
    const keys = new Set(), d = o.init(), used = new Uint8Array(o.size); assert.equal(d.length, o.size);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); used.fill(1, p.offset, p.offset + (p.nibbles || 1));
      for (const v of [p.min, p.max, p.default]) { const e = U8(d); writeParam(e, p, v); assert.equal(readParam(e, p), v, p.key); assert.ok(e.every((b) => b < 128)); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} ${v}`); if (p.format) { const t = p.format(v); assert.ok(t && !/undefined|NaN/.test(t), p.key); if (p.parse) assert.equal(p.parse(t), v, `${p.key} ${t}`); } }
      if (p.options) assert.equal(p.options.length, p.max - p.min + 1, p.key);
    }
    assert.ok(used.every(Boolean), o.key);
  }
  const text = (group, label, v) => { const p = by(pattern, group, label), x = v ?? p.default; return p.options ? p.options.find(([y]) => y === x)[1] : p.format(x); };
  assert.deepEqual([text('Slicer 1', 'Pattern'), text('Slicer 1', 'Pattern', 0), text('Slicer 1', 'Pattern', 30), text('Slicer 1', 'Number of steps')], ['USER', 'P1', 'H1', '16']);
  assert.deepEqual([text('EQ', 'Low-mid frequency'), text('EQ', 'High-mid frequency'), text('EQ', 'Low cut'), text('EQ', 'High cut'), text('EQ', 'High cut', 28), text('Divider', 'Cutoff'), text('Compressor', 'Ratio')], ['500Hz', '4.00kHz', 'FLAT', 'FLAT', '12.5kHz', '800Hz', '6:1']);
  assert.deepEqual([text('Phaser 1', 'Rate', 101), text('Phaser 1', 'Rate', 113), text('Phaser 1', 'Step rate', 0), text('Phaser 1', 'Step rate', 101), text('Phaser 1', 'Step rate', 114)], ['BPM 1/1', 'BPM 1/16', 'OFF', '100', 'BPM 1/16']);
  assert.deepEqual([text('Slicer 1 steps', 'Step 24 pitch', 0), text('Slicer 1 steps', 'Step 24 pitch', 24), text('EQ', 'Level', 40)], ['-12', '+12', '+20 dB']);
});

test('a list with the texts of another Boss unit says so', () => {
  const own = new Set(['ONOFF', 'DIVIDE', 'BEAT', 'OUTPUT', 'CTL', 'EXP', 'CHANNEL'].map((l) => T.D.L[l])), rows = T.D.PATTERN_BLOCKS.flatMap(([id, , , , l], i) => l.map((r) => [r, T.PATTERN.parts[i].offset + r[0]])); let n = 0;
  for (const [r, offset] of rows) if (typeof r[6] === 'number' && !own.has(r[6])) { assert.match(pattern.params.find((p) => p.offset === offset).help, /as on the (MD-500|GT)/, `${r[7]} ${r[5]}`); n++; }
  assert.equal(n, 79); for (const [g, l] of [['Phaser 1', 'Start phase'], ['Divider', 'Mode'], ['Beat', 'Beat']]) assert.match(by(pattern, g, l).help, /only the numbers/);
});

test('a setting goes to its own address', () => {
  const where = (o, group, label) => { const [m] = many(by(o, group, label).send(0, ctx(), o.init())); return at(m); };
  assert.deepEqual(where(pattern, 'Slicer 1', 'Pattern'), [0x20, 0, 0x10, 0]); assert.deepEqual(where(pattern, 'Slicer 2 steps', 'Step 24 pitch'), [0x20, 0, 0x20, 0x7b]);
  assert.deepEqual(where(pattern, 'Flanger 2', 'Rate'), [0x20, 1, 0, 1]); assert.deepEqual(where(pattern, 'Tremolo 1', 'On'), [0x20, 1, 0x10, 0]); assert.deepEqual(where(pattern, 'Beat', 'Beat'), [0x20, 2, 0, 0]);
  assert.deepEqual(where(system, 'Play', 'Output mode'), [0x10, 0, 0, 5]); assert.deepEqual(where(system, 'Pedals and MIDI', 'MIDI receive channel'), [0x10, 0, 0, 8]);
  const sent = [], d = system.init(); assert.ok(change(system, by(system, 'Play', 'Tempo (BPM)'), 1405, d, ctx(), (m) => sent.push(m))); assert.deepEqual(sent, [[0xf0, 0x41, 0x10, 0, 0, 0, 0, 0x1d, 0x12, 0x10, 0, 0, 0, 0, 5, 7, 13, 0x57, 0xf7]]); assert.equal(by(system, 'Play', 'Tempo (BPM)').format(1405), '140.5');
  // pattern 1-1, 1-8 (the address goes on after 7F) and 8-11
  assert.deepEqual([0, 7, 87].map((n) => intToAddr(0x20 * 2 ** 21 + T.moveOf(n))), [[0x20, 0x10, 0, 0], [0x21, 0, 0, 0], [0x2b, 0, 0, 0]]); assert.deepEqual([patternNumber(0), patternNumber(10), patternNumber(87)], ['1-1', '1-11', '8-11']);
});

test('the pedal shows the two ends of what it moves', () => {
  const d = system.init(), moves = by(system, 'Expression pedal', 'Pedal moves'), ends = () => system.params.filter((p) => /down$/.test(p.label) && !p.dynamic(d).hidden).map((p) => p.offset);
  assert.deepEqual([0, 1, 2, 3, 4].map((v) => { writeParam(d, moves, v); return ends(); }), [[9, 10], [11, 12], [17, 21], [13, 14], [15, 16]]);
});

test('the steps are lanes of 24, and as many as the pattern uses', () => {
  for (const n of [1, 2]) {
    const g = `Slicer ${n} steps`, f = findStepLanes(pattern.params.filter((p) => p.group === g), g, true); assert.deepEqual(f.lanes.map((l) => l.rest), ['length', 'level', 'band', 'effect', 'pitch']); assert.equal(f.length, 24);
    const d = pattern.init(), count = by(pattern, `Slicer ${n}`, 'Number of steps'); assert.deepEqual([0, 1, 2, 3].map((v) => { writeParam(d, count, v); return pattern.groupInfo[g].steps.end(d); }), [8, 12, 16, 24]);
  }
});

test('reads, selects, stores and edits the demo unit', async () => {
  const { sim, api, sent } = bench(), d = await pattern.fetch(api); assert.equal(pattern.name(d), 'DEMO 1-1');
  const e = pattern.nameField.set(U8(d), 'My pattern'), store = many(pattern.slots.store(7, 10, ctx(), e)); assert.equal(store.length, 17); assert.ok(store.every((m) => m.length <= 124 + 15)); assert.equal(store.filter((m) => def.gapAfter(m)).length, 1);
  for (const m of store) sim.handle(m);
  assert.ok(await pattern.slots.stored(api, 7, 10, e)); assert.ok(!(await pattern.slots.stored(api, 7, 9, e))); assert.equal(await pattern.slots.fetchName(api, 7, 10), 'My pattern');
  await pattern.slots.play(api, 7, 10); assert.deepEqual([...sent[0]], [0xf0, 0x41, 0x10, 0, 0, 0, 0, 0x1d, 0x12, 0x7f, 0, 1, 0, 0, 87, 0x29, 0xf7]); assert.deepEqual([...await pattern.fetch(api)], [...e]);
  for (const m of many(pattern.sendAll.build(pattern.init(), ctx()))) { assert.ok(!def.gapAfter(m)); sim.handle(m); } assert.equal(pattern.name(await pattern.fetch(api)), 'INIT PATTERN'); assert.equal(await pattern.slots.fetchName(api, 7, 10), 'My pattern');
  assert.deepEqual([...await system.fetch(api)], [...system.init()]);
  assert.deepEqual(def.requests[0].bytes(ctx()).map((r) => r.slice(9, 13)), T.PATTERN.parts.map((p) => intToAddr(p.address))); // one request for each block
});

test('a complete dump reads 88 patterns and gives them back', () => {
  const sim = def.simulate(), got = []; assert.equal(def.fullDump.length, 90);
  for (const s of def.fullDump) { const r = s.bytes(ctx()).flatMap((b) => sim.handle(U8(b))); assert.ok(r.every(s.accept) && s.expect(r), s.label); assert.ok(!s.expect(r.slice(1))); got.push(...r); }
  const items = def.libraryItems(got); assert.equal(items.length, 90); assert.deepEqual([items[2].label, items[2].name, items[89].label, items[89].name], ['Pattern 1-1', 'DEMO 1-1', 'Pattern 8-11', 'DEMO 8-11']);
  const d = pattern.fromSyx(items[89].msgs); assert.deepEqual([...d], [...sim.state.mem.get('user:87')]); assert.ok(items.every((x) => x.msgs.every((m) => def.recognise(m) && !def.skipOnSend(m))));
});

test('what a file may not send, and the identity', () => {
  const say = (a, ...b) => dt1(T.MODEL, 0x10, a, b), stop = (m) => def.skipOnSend(U8(m));
  assert.equal(stop(say([0x20, 0, 0x10, 0], 1)), null); assert.equal(stop(rq1(T.MODEL, 0x10, [0x20, 0, 0x10, 0], 4)), null);
  for (const m of [say([0x7f, 0, 1, 4], 0, 3), say([0x7f, 0, 1, 0], 0, 3), say([0x7f, 0, 0, 1], 1), say([0, 0, 0, 0], 0, 1), say([0x20, 0, 0x40, 2], 1), say([0x20, 0, 0x40, 1], 1, 1), say([0x2b, 0x10, 0, 0], 65), rq1(T.MODEL, 0x10, [0x30, 0, 0, 0], 4)]) assert.ok(stop(m), m.join(' '));
  const bad = say([0x20, 0, 0x10, 0], 1); bad[14] ^= 1; assert.match(stop(bad), /checksum/); assert.equal(stop([0xf0, 0x41, 0x10, 0, 0, 0, 0x1d, 0x12, 0, 0, 0, 0, 0, 0xf7]), null); // not this unit's: left to the page
  assert.ok(identityTakes({ id: 'boss-sl2', sysex: '41' }, def, def.simulate().handle(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])); assert.ok(!identityTakes({ id: 'boss-sl2', sysex: '41' }, def, U8([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x4d, 3, 0, 0, 0, 0, 0, 0, 0xf7])));
  assert.deepEqual([def.link({ output: 'SL-2' }).key, def.link({ output: 'OCTA-CAPTURE' }).can], ['usb', ['cc']]);
});

test('.tsl files of BOSS TONE STUDIO', () => {
  const d = pattern.nameField.set(pattern.init(), 'Own file'), enc = (t) => new TextEncoder().encode(t), [kind] = def.files; d[20] = 99; d[366] = 0;
  const f = enc(writeTsl(d)), j = JSON.parse(writeTsl(d)); assert.equal(Object.keys(j.data[0][0].paramSet).length, 17); assert.equal(j.data[0][0].paramSet['PATCH%COM'][0], '4F');
  assert.deepEqual(kind.identify(f), { name: 'Own file', notes: '1 pattern, a file of BOSS TONE STUDIO' }); assert.deepEqual([...kind.patches(f)[0].data], [...d]);
  delete j.data[0][0].paramSet['PATCH%BEAT']; j.data[0].push(j.data[0][0]); const old = readTsl(enc(JSON.stringify(j))); assert.equal(old.patterns.length, 2); assert.equal(old.patterns[0].data[366], 1); // files before the Beat setting
  assert.equal(kind.identify(enc('{"device":"GT-1000","data":[]}')), null); assert.equal(kind.identify(enc('no')), null);
});

test('the shared model: exact to another SL-2, effects to other units', () => {
  const d = pattern.init(), put = (g, l, v) => writeParam(d, by(pattern, g, l), v); d.set(new TextEncoder().encode('Travel'), 0); put('Phaser 1', 'On', 1); put('Phaser 1', 'Rate', 40); put('EQ', 'On', 1); put('EQ', 'Low gain', 26); put('Compressor', 'On', 1); put('Slicer 1', 'On', 0);
  const c = pattern.toCommon(d); assert.deepEqual([...pattern.fromCommon(c).data], [...d]); assert.equal(c.effects.modulation.rate, 0.4); assert.equal(c.effects.eq.bands[0].gain, 6);
  const { data, report } = pattern.fromCommon({ ...c, extra: undefined }); for (const [g, l] of [['Phaser 1', 'On'], ['Phaser 1', 'Rate'], ['EQ', 'Low gain'], ['Compressor', 'On'], ['Slicer 1', 'On']]) assert.equal(readParam(data, by(pattern, g, l)), readParam(d, by(pattern, g, l)), `${g} ${l}`); assert.ok(report.mapped.length >= 3);
  assert.match(pattern.toCommon(pattern.init()).effects.modulation.type, /slicer/); assert.equal(pattern.fromCommon({ kind: 'effect', effects: { reverb: { type: 'Hall', level: 0.5 } } }).report.dropped.length > 0, true);
});

test('controllers for the MIDI IN jack', () => {
  const d = play.init(), sent = [], api = { ctx: { ...ctx(), channel: 2 }, send: (m) => sent.push(m) }; play.actions[0].run(api);
  assert.deepEqual([sent[0], play.params[0].send(0, api.ctx, d), play.params[1].send(64, api.ctx, d)], [[0xb2, 81, 127], [0xb2, 80, 0], [0xb2, 16, 64]]);
});
