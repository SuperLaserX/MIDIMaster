// Roland E-600 (roland-e600.js): send only, built from its manuals (docs/devices/roland-e600.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: def, _test: T } = await import('../js/devices/defs/roland-e600.js');
const { MIDI_TONES, MORE_KITS, EFFECTS, EFX_TEXTS } = await import('../js/devices/defs/roland-e600-data.js');
const { writeParam } = await import('../js/core/model/memmap.js');

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), obj = (key) => def.objects.find((o) => o.key === key);
const KEYS = { gsParts: 'parts', gsDrums: 'drums', gsSystem: 'system', gsEffect: 'effect', gsOrgan: 'organ' }, at = (sim, key) => (key === 'gsEffect' || key === 'gsOrgan' ? sim.state[KEYS[key]] : sim.state.gs[KEYS[key]]);
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

test('nothing asks the unit for data, every setting is a message of its own', () => {
  assert.ok(def.fromDocs && def.objects.every((o) => !o.fetch && !o.request && !o.autoLoad)); assert.deepEqual([def.fullDump, def.requests, def.probe, def.identity], [[], [], undefined, false]);
  const d = Object.fromEntries(def.objects.map((o) => [o.key, o.init()])), all = T.everything({ objectData: d, ctx });
  for (const m of all) { if (m[0] !== 0xf0) { assert.deepEqual([m[0] & 0xf0, m[1], m[2]], [0xb0, 32, 0]); continue; } assert.equal(m[4], 0x12); assert.ok(m[5] === 0x40 || m[5] === 0x41, 'no bulk block'); assert.ok([1, 2, 4, 11, 12, 16].includes(m.length - 10), hex(m)); }
  // the name of the Sound Canvas is not in the manual; the drum maps have the keys 24-88
  assert.ok(!all.some((m) => m[5] === 0x40 && m[6] === 1 && m[7] === 0)); const keys = all.filter((m) => m[5] === 0x41).map((m) => m[7]); assert.deepEqual([Math.min(...keys), Math.max(...keys)], [24, 88]);
});

test('whole sends arrive in the demo unit, and files come back', () => {
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (const key of Object.keys(KEYS)) {
    const sim = def.simulate(), o = obj(key), d = o.init();
    if (key === 'gsEffect') { const e = EFFECTS[20]; d.set(e.type); d.set(e.start, 3); }
    for (const p of o.params) if (!p.readOnly && p.offset !== undefined && p.key !== 'fx0' && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key) && !(p.note !== undefined && (p.note < 24 || p.note > 88))) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1));
    const msgs = list(o.sendAll.build(d, ctx)); for (const m of msgs) sim.handle(u8(m));
    assert.equal(hex(at(sim, key)), hex(d), key); assert.equal(hex(o.fromSyx(msgs.map(u8).filter((m) => m[0] === 0xf0))), hex(d), key);
  }
});

test('the insertion effect', () => {
  const o = obj('gsEffect'), d = o.init(), p = (k) => o.params.find((x) => x.offset === k), hexes = (m) => list(m).map(hex);
  assert.equal(hex(d.slice(0, 2)), '0001'); assert.equal(o.name(d), 'Thru');
  d[32 + 1] = 1; const e = EFFECTS.find((x) => x.name === 'Rotary') ?? EFFECTS[5], v = e.type[0] * 256 + e.type[1]; writeParam(d, p(0), v); p(0).after(d, v);
  assert.equal(hex(d.slice(3, 3 + e.start.length)), hex(e.start)); assert.deepEqual([d[0x17], d[0x18]], [0, 0]);
  const m = hexes(p(0).send(v, ctx, d)); assert.equal(m.length, 2); assert.ok(m[0].startsWith(`f04110421240 0300${hex(e.type)}`.replace(' ', ''))); assert.ok(m[1].startsWith(`f041104212404123${hex(e.type)}`));
  for (const x of EFFECTS) for (const [n, , t, , top] of x.params) { const text = EFX_TEXTS[t], val = x.start[n - 1], [lo, hi] = typeof text === 'number' ? [0, text] : [text[0], top ?? text[0] + text.length - 2]; assert.ok(val >= Math.min(lo, 0) && val <= hi, `${x.name} ${n}: ${val}`); }
  assert.equal(new Set(EFFECTS.map((x) => hex(x.type))).size, EFFECTS.length);
});

test('organ footages go as the whole block of 11 bytes', () => {
  const o = obj('gsOrgan'), d = o.init(), foot = o.params.find((p) => p.key === 'p1.f0'), part10 = o.params.find((p) => p.key === 'p10.perc');
  writeParam(d, foot, 15); writeParam(d, part10, 0x41); assert.equal(hex(foot.send(15, ctx, d)).slice(0, 38), 'f0411042124041510000 0f0000000000000000'.replace(' ', '')); assert.equal(hex(part10.send(0x41, ctx, d)).slice(0, 20), 'f0411042124040510041');
});

test('tones and drum sets', () => {
  assert.equal(new Set(MIDI_TONES.map(([pc, a, b]) => [pc, a, b].join())).size, MIDI_TONES.length); assert.ok(MIDI_TONES.every(([pc, a, b, n]) => pc < 128 && a < 128 && [0, 2].includes(b) | (b >= 0x40 && b <= 0x48) && n));
  assert.match(def.coverage, new RegExp(`\\b${MIDI_TONES.length} tones`)); assert.equal(MORE_KITS.length + T.GS.KIT_OPTIONS.length, 13);
  assert.equal(T.GS.toneName(0, 0), MIDI_TONES.find(([pc, a, b]) => !pc && !a && !b)[3]);
});

test('the pages follow a GS reset; Send everything sends all five', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 1e6 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-e600', maker: 'Roland', model: 'E-600', sysex: '41' }, { ...def, gapAfter: undefined }); g.client.setSettings({ minGap: 0 }); await g.connect(); await settle(); def.status?.(g); await settle();
  const api = (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {} }), sim = g.transport.sim, act = (label) => obj('gsEffect').actions.find((a) => a.label === label);
  assert.deepEqual(errors, []);
  const fx = obj('gsEffect').init(); fx.set(EFFECTS[9].type); fx.set(EFFECTS[9].start, 3); fx[34] = 1; g.setObjectData('gsEffect', fx); const organ = obj('gsOrgan').init(); organ[14] = 15; g.setObjectData('gsOrgan', organ);
  await act('Send everything').run(api('gsEffect')); for (let i = 0; i < 40 && hex(sim.state.organ) !== hex(organ); i++) await settle(500);
  assert.equal(hex(sim.state.effect), hex(fx)); assert.equal(hex(sim.state.organ), hex(organ));
  // a list outside 40H-43H needs Receive bank LSB on, which a GS reset switches off
  const all = obj('gsParts').actions.find((a) => a.label === 'All tones'), sentBy = async (lsb) => { const out = []; await all.run({ ...api('gsParts'), g, ctx, form: async () => ({ ch: '0', tone: String(MIDI_TONES.findIndex((x) => x[2] === lsb)) }), send: (m) => out.push(...m) }); return out.map(hex); };
  assert.equal((await sentBy(0x41)).length, 3); assert.ok((await sentBy(0x48))[0].startsWith('f041104212401124' + '01')); assert.equal((await sentBy(0x48)).length, 3);
  await act('GS reset').run(api('gsEffect')); for (let i = 0; i < 20 && hex(sim.state.organ) === hex(organ); i++) await settle(300); await settle(300);
  for (const o of def.objects) { assert.equal(hex(g.objectData[o.key]), hex(o.init()), o.key); assert.equal(hex(at(sim, o.key)), hex(o.init()), o.key); }
  g.disconnect?.();
});

test('library: effect and organ pages are recognised, the translator keeps an effect', () => {
  const o = obj('gsEffect'), d = o.init(); d.set(EFFECTS[12].type); d.set(EFFECTS[12].start, 3); d[33] = 1; const msgs = [...o.sendAll.build(d, ctx), ...T.organMessages(T.firstOrgan(), ctx)].map(u8);
  assert.ok(msgs.every((m) => def.recognise(m))); const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.key), ['gsEffect', 'gsOrgan']); assert.equal(hex(items[0].data), hex(d)); assert.equal(items[0].name, EFFECTS[12].name);
  assert.equal(hex(o.fromCommon(o.toCommon(d), o.init()).data), hex(d)); const far = o.fromCommon({ model: 1, kind: 'effect', effects: { modulation: { type: 'Phaser' } } }, o.init()); assert.equal(o.name(far.data), 'Phaser');
});
