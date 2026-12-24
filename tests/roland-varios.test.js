// Roland VariOS-8 and VariOS 303: the definitions, the pages, reading and storing patches in demo mode, dumps. What the
// programs themselves do with the messages is in tests/roland-varios-emu.test.js.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import eight from '../js/devices/defs/roland-varios8.js';
import three, { copied } from '../js/devices/defs/roland-varios303.js';
import vsynth from '../js/devices/defs/roland-vsynth.js';
import { NOT_READ, MODEL } from '../js/devices/defs/roland-varios.js';
import { parseDt1, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam, parseParam } from '../js/core/model/memmap.js';
import { DEF_IDS, loadDef, getDevice } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const KINDS = [['VariOS-8', 'roland-varios-8', eight, 217, 0], ['VariOS 303', 'roland-varios-303', three, 560, 0x10]];
const ctx = { deviceId: 0x10, data: {} };
const bytes = (m) => Uint8Array.from(m);
const list = (x) => (typeof x[0] === 'number' ? [x] : x);
let seed = 3;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
function mixed(def, name = 'Mixed') {
  const o = def.objects[1], d = o.init();
  for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
  return o.setName(d, name);
}
/** An api whose client is the definition's own demo unit. */
function demo(def) {
  const sim = def.simulate(), sent = [];
  const client = {
    send: async (m) => { sent.push(Array.from(m)); return sim.handle(bytes(m)) || []; },
    request: async (m, { collect }) => { sent.push(Array.from(m)); const out = sim.handle(bytes(m)) || []; if (!out.length) throw new Error('No reply'); for (const r of out) collect({ raw: bytes(r) }, bytes(r)); },
  };
  return { api: { g: { client }, ctx }, sim, sent };
}

for (const [model, id, def, size, first] of KINDS) {
  const [setup, patch] = def.objects;

  test(`${model}: registered, a virtual analog synthesizer, every byte of its blocks accounted for`, async () => {
    assert.ok(DEF_IDS.includes(id));
    assert.equal(await loadDef(id), def);
    assert.equal(getDevice(id).model, model);
    assert.equal(deviceFamily(getDevice(id)), 'va');
    assert.equal(patch.size, size);
    const seen = new Uint8Array(size);
    for (const p of patch.params) for (let i = 0; i < (p.nibbles || 1); i++) { assert.equal(seen[p.offset + i], 0, p.key); seen[p.offset + i] = 1; }
    // the bytes without a parameter are the ones the manual calls reserved
    const reserved = def._test.lay.parts.flatMap((p) => Array.from({ length: p.size }, (_, i) => i).filter((i) => !seen[p.offset + i]).map((i) => `${p.id.toString(16)}.${i.toString(16)}`));
    const RESERVED = model === 'VariOS-8'
      ? ['0.c', '0.23', '0.24', ...span(1, 2, 15), ...span(1, 0x26, 0x2f), ...span(1, 0x35, 0x3f), ...span(1, 0x49, 0x4f)]
      : ['10.c', '10.15', '10.16', '10.17', ...span(0x11, 1, 15), ...span(0x11, 0x24, 0x29), ...span(0x11, 0x2d, 0x2f)];
    assert.deepEqual(reserved, RESERVED);
    assert.equal(new Set(patch.params.map((p) => p.key)).size, patch.params.length);
  });

  test(`${model}: which program to start is the first thing the Connect page says`, () => {
    const [program, mode] = def.unitSetup;
    assert.equal(program.required, true);
    assert.equal(program.value, model === 'VariOS-8' ? 'VPD-01 (VariOS-8)' : 'VPD-02 (VariOS 303)');
    assert.match(program.where, /\[MENU\] and \[<CURSOR\]/);
    assert.match(program.more, model === 'VariOS-8' ? /VA\.prj/ : /VB\.prj/);
    assert.equal(mode.value, 'Internal');
  });

  test(`${model}: values are typed and shown the same way`, () => {
    for (const p of patch.params) {
      const { min, max } = paramRange(p), step = Math.max(1, Math.floor((max - min) / 9));
      for (let v = min; v <= max; v += step) assert.equal(formatParam(p, parseParam(p, formatParam(p, v), v)), formatParam(p, v), `${p.key} ${v}`);
    }
    const tune = setup.params.find((p) => p.key === 'tune');
    assert.deepEqual([24, 1024, 2024].map((v) => formatParam(tune, v)), ['415.30 Hz', '440.00 Hz', '466.16 Hz']);
    assert.equal(parseParam(tune, '440'), 1024);
    const time = patch.params.find((p) => p.key === 'dlyTime');
    assert.deepEqual([0, 80, 81, 105].map((v) => formatParam(time, v)), ['0 ms', '800 ms', '820 ms', '1300 ms']);
  });

  test(`${model}: a user patch is read by selecting it; a store goes through the temporary patch`, async () => {
    const { api, sent } = demo(def);
    const d = mixed(def, 'Stored one');
    for (const m of patch.slots.store(0, 41, ctx, d)) await api.g.client.send(m);
    const last = sent.at(-1);
    assert.deepEqual(last.slice(6, -2), [0x7f, 0, 0, 0, 87, 0, 41, first]);
    assert.equal(def.gapAfter(bytes(last)), 1500, 'time to write the file');
    assert.ok(sent.every((m) => m[6] !== 0x20), 'nothing is written to the user patches directly');
    assert.equal(await patch.slots.stored(api, 0, 41, d), true);
    const other = mixed(def, 'Another');
    assert.equal(await patch.slots.stored(api, 0, 41, other), false);
    assert.equal(await patch.slots.fetchName(api, 0, 41), 'Stored one');
    sent.length = 0;
    const got = await patch.slots.fetch(api, 0, 41);
    const want = def._test.keptBy(d);
    if (model === 'VariOS-8') want[def._test.lay.unread] = NOT_READ;
    assert.deepEqual([...got], [...want]);
    assert.ok(sent.some((m) => m[5] === 0x12 && m.slice(6, 13).join() === '1,0,0,0,87,0,41'), 'selected first');
    assert.deepEqual(patch.slots.recall(0, 7, { data: { system: setup.fromSyx([bytes(dt1(MODEL, 0x10, [1, 0, 0, 0], [87, 0, 0, 0, 4, 0, 0, 0, 5]))]) } }), [[0xb5, 0, 87], [0xb5, 32, 0], [0xc5, 7]]);
  });

  test(`${model}: a complete dump: each user patch with its number, and the unit put back`, async () => {
    const { api, sim } = demo(def);
    const mine = mixed(def, 'Being edited');
    for (const m of patch.sendAll.build(mine, ctx)) sim.handle(bytes(m));
    const steps = fullDumpSteps(def);
    assert.equal(steps.length, 130);
    const results = [];
    for (const step of steps) {
      const replies = list(step.bytes(ctx)).flatMap((m) => sim.handle(bytes(m)) || []).filter((r) => !step.accept || step.accept(bytes(r)));
      if (step.expect) assert.equal(replies.length, step.expect, step.label);
      results.push({ step, label: step.label, messages: replies.map((r) => bytes(r)), count: replies.length });
    }
    // one patch did not load in time: the blocks are another patch's, so it is left out, never saved under a wrong number
    results[2].messages = [...results[2].messages.slice(0, 1), ...results[3].messages.slice(1)];
    await def.afterFullDump({ g: api.g, ctx, results, messages: [], send: (m) => sim.handle(bytes(m)) });
    assert.equal(results[2].count, 0);
    const items = def.libraryItems(results.flatMap((r) => r.messages));
    assert.deepEqual(items.slice(0, 4).map((x) => [x.label, x.object]), [['Setup', 'system'], ['Temporary patch', 'patch'], ['User patch 002', 'patch'], ['User patch 003', 'patch']]);
    assert.equal(items.length, 129);
    assert.match(items[2].name, /^Demo /);
    assert.ok(items.every((x) => x.msgs.every((m) => def.recognise(m) && def.isOwn(m))));
    // sent back, a patch stores itself
    const fresh = demo(def);
    for (const m of items[2].msgs) fresh.sim.handle(m);
    assert.equal(await patch.slots.stored(fresh.api, 0, 1, patch.fromSyx(items[2].msgs)), true);
    // the patch that played, with its changes
    const now = await patch.fetch(api);
    assert.equal(patch.name(now), 'Being edited');
  });

  test(`${model}: tells itself from the other program and from the V-Synth`, () => {
    const other = def === eight ? three : eight;
    for (const m of patch.slots.store(0, 3, ctx, patch.init())) { assert.equal(def.recognise(bytes(m)), true); assert.equal(other.recognise(bytes(m)), false); assert.equal(vsynth.recognise(bytes(m)), false); }
    assert.equal(def.requests[0].label, 'Temporary patch');
    for (const m of def.requests[0].bytes(ctx)) assert.deepEqual(other.simulate().handle(bytes(m)), []);
    const id = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0, 0, 0, 1, 0, 0, 0xf7];
    assert.match(def.describeIdentity(bytes(id)), /VariOS-8.*V-Synth/);
    id[10] = 1; id[11] = 0;
    assert.equal(def.describeIdentity(bytes(id)), null);
    assert.match(def.describe(bytes(patch.slots.store(0, 3, ctx, patch.init()).at(-1))), /store the temporary patch/);
  });

  test(`${model}: .syx and Head Library round trips`, () => {
    for (let i = 0; i < 20; i++) {
      const d = mixed(def), back = patch.fromSyx(list(patch.sendAll.build(d, ctx)).map(bytes));
      assert.deepEqual([...back], [...d]);
      const c = patch.toCommon(d), r = patch.fromCommon(c);
      const filter = patch.toCommon(r.data).filter;
      if (c.filter && !c.filter.slope) delete filter.slope; // the filter type was not known
      if (c.filter) assert.deepEqual(filter, c.filter, 'the filter comes back as it was');
      for (const p of patch.params) { const v = readParam(r.data, p), { min, max } = paramRange(p); assert.ok(v >= min && v <= max, p.key); }
      assert.ok(r.report.mapped.length > 3);
    }
  });

  test(`${model}: other instruments' sounds come over`, async () => {
    for (const from of ['roland-jp8000', 'roland-vsynth', 'roland-juno106']) {
      if (!DEF_IDS.includes(from)) continue;
      const o = (await loadDef(from)).objects.find((x) => x.toCommon);
      const r = patch.fromCommon(o.toCommon(o.init()));
      assert.equal(r.data.length, size, from);
      assert.equal(patch.name(r.data), 'INIT PATCH');
    }
  });
}
function span(block, a, b) { return Array.from({ length: b - a + 1 }, (_, i) => `${block.toString(16)}.${(a + i).toString(16)}`); }

test('VariOS-8: the filter type: sent when chosen, left alone while it is not known', () => {
  const patch = eight.objects[1], p = patch.params.find((x) => x.key === 'slope'), d = patch.init(), at = [0x10, 0, 2, 0x4b];
  const sends = (msgs) => list(msgs).filter((m) => m.slice(6, 10).join() === at.join());
  writeParam(d, p, 0);
  assert.deepEqual(sends(patch.sendAll.build(d, ctx)).map((m) => m[10]), [0]);
  writeParam(d, p, NOT_READ);
  assert.equal(sends(patch.sendAll.build(d, ctx)).length, 0);
  assert.deepEqual(p.send(NOT_READ, ctx, d), []);
  // a whole Tone block from the unit always says 0 there
  const block = new Uint8Array(100);
  assert.equal(readParam(patch.fromSyx([bytes(dt1(MODEL, 0x10, [0x10, 0, 2, 0], block))]), p), NOT_READ);
  assert.equal(readParam(patch.fromSyx([bytes(dt1(MODEL, 0x10, at, [1]))]), p), 1);
  assert.equal(patch.toCommon(d).filter.slope, undefined);
});

test('VariOS 303: six patterns on the step grid, and Copy pattern', () => {
  const patch = three.objects[1];
  for (let n = 1; n <= 6; n++) {
    const ps = patch.params.filter((p) => p.section === `p${n}`), found = findStepLanes(ps, `Pattern ${n}`, true);
    assert.equal(ps.length, 80);
    assert.deepEqual(found.lanes.map((l) => l.rest), ['Note', 'Slide', 'Octave', 'Accent', 'Mute']);
    assert.equal(found.length, 16);
    assert.equal(found.used.size, 80, 'nothing of a pattern is left as a knob');
    assert.match(patch.groupInfo[`Pattern ${n}`].note, /sixteenth/);
  }
  const d = mixed(three), c = copied(d, 0, 4), at = (n) => three._test.lay.part(0x13 + n).offset;
  assert.deepEqual([...c.slice(at(4), at(4) + 80)], [...d.slice(at(0), at(0) + 80)]);
  assert.deepEqual([...c.slice(0, at(4))], [...d.slice(0, at(4))]);
  assert.deepEqual([...c.slice(at(5))], [...d.slice(at(5))]);
});

test('VariOS: a dump of one program that holds user patch addresses is read too', () => {
  const patch = eight.objects[1], d = patch.setName(patch.init(), 'From a file');
  const msgs = eight._test.write(d, 0x10, 0x20 * 2 ** 21 + 6 * 2 ** 14).map(bytes);
  assert.deepEqual(eight.libraryItems(msgs).map((x) => [x.label, x.name]), [['User patch 007', 'From a file']]);
  assert.deepEqual([...patch.fromSyx(msgs)], [...d]);
  assert.equal(parseDt1(msgs[0], MODEL).ok, true);
});
