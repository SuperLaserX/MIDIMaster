// E-mu Proteus FX: what it has beyond the Proteus/1 (emu-proteus1.test.js): 512 presets, two sound sets, the effects. From its manual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/emu-proteusfx.js';
import one from '../js/devices/defs/emu-proteus1.js';
import { CMD } from '../js/devices/defs/emu-proteus-common.js';
import * as P from '../js/devices/defs/emu-proteus-params.js';
import { EFFECTS_A, EFFECTS_B, PRESETS } from '../js/devices/defs/emu-proteusfx-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { message, isProteus } = def._codec, obj = (d, key) => d.objects.find((o) => o.key === key), param = (o, num) => o.params.find((p) => p.num === num || p.key === num);
const ctx = (more) => ({ channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set(), ...more });
function connected(ask = (sim, b) => sim.handle(b)) {
  const sim = def.simulate(), settings = {}, names = new Map(), c = ctx({ settings });
  const client = { request: async (b, o) => { const r = ask(sim, b); if (o.collect) { const l = r.filter((m) => o.collect(m, m)); assert.ok(o.complete(l)); return { messages: l }; } const m = r.find((x) => o.match(x, x)); if (!m) throw new Error('no reply'); return m; } };
  return { sim, c, settings, names, api: { ctx: c, g: { client, emit() {}, setSlotName: (k, b, i, n) => names.set(b * 64 + i, n), host: { device: { update: (x) => Object.assign(settings, x) } } } }, send: (l) => [l].flat().forEach((m) => sim.handle(m)) };
}

test('512 presets in four banks, two of them for the user; the instruments of sets 0 and 2', async () => {
  const { api, settings, names, c } = connected(); await def.connectTasks[0].run(api);
  assert.equal(settings.proteusLayout.presets, 512); assert.equal(names.size, 512); assert.equal(PRESETS.length, 512);
  const o = obj(def, 'preset'); assert.equal(o.slots.banks(c).length, 8); assert.deepEqual([0, 3, 4, 7].map((b) => o.slots.writable(b, c)), [true, true, false, false]);
  assert.equal(o.slots.slotLabel(2, 3, c), '003 1');
  const list = param(o, P.P.pri).dynamic(o.init(), c).options; assert.equal(list.length, 205); assert.deepEqual(list[130], [517, 'I130 Quartet 1'], 'the example of the manual, p. 111');
  assert.deepEqual([...o.sendParam(param(o, P.P.pri), 517, o.init(), c)[0]], [0xf0, 0x18, 4, 0, 3, 0x17, 0, 5, 4, 0xf7]);
  assert.ok(def.fromDocs && !one.fromDocs); assert.ok(!obj(one, 'effects'));
});

test('software that answers in other ways: the layout under 0A, no list of names', async () => {
  const { api, settings, names } = connected((sim, b) => (b[4] === CMD.askNames ? [] : sim.handle(b).map((m) => { if (m[4] !== CMD.layout) return m; const x = Uint8Array.from(m); x[2] = 0x0a; return x; })));
  await def.connectTasks[0].run(api); assert.equal(settings.proteusLayout.plain, true); assert.equal(names.size, 0);
  const seen = []; await obj(def, 'preset').slots.scanBank(api, 7, (i, n) => { seen[i] = n; }); assert.equal(seen.length, 64);
});

test('mix outputs and preset changes have the unit\'s own choices', () => {
  const p = obj(def, 'preset'), m = obj(def, 'master'), names = (o, k) => param(o, k).options.map(([, n]) => n);
  assert.deepEqual(names(p, 126), ['Main', 'FxA', 'FxB']); assert.deepEqual(names(m, 'm416'), ['Main', 'FxA', 'FxB', 'P']);
  assert.deepEqual(param(m, 'm400').options, [[0, 'Off'], [-1, 'Map'], [1, 'Bank1'], [2, 'Bank2'], [3, 'Bank3'], [4, 'Bank4']]);
  assert.deepEqual(names(obj(one, 'preset'), 126), ['Main', 'Sub1', 'Sub2']); assert.deepEqual(names(obj(one, 'master'), 'm400'), ['Off', 'On']);
});

test('effects: a new one with its settings, the whole send, reading, the dump', async () => {
  const { api, c, sim, send } = connected(), o = obj(def, 'effects'), now = await o.fetch(api), type = param(o, 2381);
  for (const [list, w] of [[EFFECTS_A, 2381], [EFFECTS_B, 2392]]) for (const [id, name, settings] of list) {
    const t = param(o, w); if (readParam(now, t) === id) continue;
    const m = o.sendParam(t, id, now, c); writeParam(now, t, id); send(m); assert.equal(m.length, 1 + settings.length, name);
    assert.deepEqual(await o.fetch(api), now, name);
    settings.forEach((s, i) => { const y = param(o, w + 1 + i).dynamic(now); assert.equal(y.label, s[0]); const v = readParam(now, param(o, w + 1 + i)); assert.ok(v >= y.min && v <= y.max, `${name} ${s[0]}`); });
    if (settings.length < 10) assert.ok(param(o, w + 1 + settings.length).dynamic(now).hidden);
  }
  writeParam(now, type, 12); writeParam(now, param(o, 2385), -100); writeParam(now, param(o, 2405), 101); send(o.sendAll.build(now, c)); assert.deepEqual(await o.fetch(api), now);
  const step = def.fullDump.find((s) => s.label === 'Effects'), l = step.bytes(c).flatMap((b) => sim.handle(b)).filter(step.accept); assert.equal(l.length, step.expect);
  const [item] = def.libraryItems(l, c); assert.equal(item.object, 'effects'); assert.deepEqual(item.data, now); assert.deepEqual(o.fromSyx(o.toSyx(now, c)), now);
  assert.ok(!def.libraryItems(sim.handle(message(0, CMD.askMaster)), c).some((x) => x.key === 'effects')); assert.ok(isProteus(l[0]));
});

test('a program change goes by the bank of its channel, or the map', () => {
  const { sim, send, c } = connected(), m = obj(def, 'master'), md = m.init(), set = (v) => send(m.sendParam(param(m, 'm400'), v, md, c)), now = () => P.presetName(sim.state.edit);
  set(3); sim.handle([0xc0, 5]); assert.equal(now(), P.presetName(sim.state.presets[261])); set(0); sim.handle([0xc0, 9]); assert.equal(now(), P.presetName(sim.state.presets[261]));
  set(-1); sim.handle([0xc0, 9]); assert.equal(now(), P.presetName(sim.state.presets[9]));
});

test('sounds go between it and the Proteus/1', () => {
  const o = obj(one, 'preset'), q = obj(def, 'preset'), d = o.init(); P.setPresetName(d, 'Pad'); writeParam(d, param(o, 23), 5); writeParam(d, param(o, 126), 1);
  const r = q.fromCommon(o.toCommon(d), q.init()); assert.equal(P.word(r.data, 23), 5); assert.equal(P.word(r.data, 126), 0); assert.ok(r.report.dropped.some((x) => /Mix output/.test(x)));
  const e = q.init(); writeParam(e, param(q, 23), 517); writeParam(e, param(q, 126), 2); assert.deepEqual(q.fromCommon(q.toCommon(e), q.init()).data, e);
});
