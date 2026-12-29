// Roland Atelier AT-300 and AT-900 (roland-atelier.js): their GS sound source, one way. What their OS does with the messages:
// tests/roland-at300-emu.test.js, tests/roland-at900-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { writeParam } = await import('../js/core/model/memmap.js');

const ctx = { deviceId: 0x10 }, u8 = (x) => Uint8Array.from(x), hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x), MAP = 908;
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));
let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
const random = (o, d, skip = () => false) => { for (const p of o.params) if (!p.readOnly && !skip(p)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
const host = (errors) => ({
  demo: true, transport: null, useTransport(tr) { this.transport = tr; }, settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
  device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} }, setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
});

for (const [id, name, tones] of [['roland-at300', 'AT-300', 1857], ['roland-at900', 'AT-900', 1705]]) {
  const { default: def, _test: T } = await import(`../js/devices/defs/${id}.js`), { EFFECTS, EFX_TEXTS, MIDI_TONES } = await import(`../js/devices/defs/${id}-data.js`);
  const obj = (key) => def.objects.find((o) => o.key === key);

  test(`${name}: only GS settings go out: no update, format or reset of the organ`, () => {
    const all = def.objects.filter((o) => o.key !== 'keys').flatMap((o) => list(o.sendAll.build(o.init(), ctx))).concat(T.resetMessages(ctx)).filter((m) => m[0] === 0xf0);
    for (const m of all) assert.ok(m[3] === 0x42 && m[4] === 0x12 && [0x40, 0x41].includes(m[5]) && (!(m[5] === 0x40 && !m[6] && m[7] > 6) || m[7] === 0x7f), hex(m));
    assert.ok(def.objects.every((o) => o.sendAll.memory === false)); assert.ok(!def.objects.some((o) => o.fetch));
  });

  test(`${name}: Keyboards: model 62 only, the example of the MIDI Implementation, every setting there and back`, () => {
    const o = obj('keys'), K = T.KEYS, d = random(o, o.init()), sim = def.simulate(), out = o.sendAll.build(d, ctx), small = id === 'roland-at300';
    for (const m of out) { assert.ok(m[3] === 0x62 && m[4] === 0x12 && m[5] < 3, hex(m)); assert.ok(m.every((x, i) => !i || i === m.length - 1 || x < 128)); assert.doesNotMatch(def.describe(u8(m)), /not on the page/); sim.handle(u8(m)); }
    assert.equal(hex(sim.state.keys), hex(d)); assert.equal(hex(K.fromMessages(out.map(u8))), hex(d));
    assert.deepEqual(def.libraryItems(out.map(u8)).map((i) => i.object), ['keys']);
    // "With Grand Piano set as the tone for the Upper Orchestral part"
    const p = o.params.find((x) => x.key === 'uOrchVoice'); writeParam(d, p, p.options.find(([, n]) => n === 'Piano: Grand Piano')[0]);
    assert.deepEqual(o.sendParam(p, 0, d).map(hex), ['f04110621201030138020041f7']);
    assert.equal(o.params.some((x) => ['percSet', 'vSet', 'vVibrato', 'vp0'].includes(x.key)), !small, 'what the small organs do not have');
    const reply = (family, nn) => u8([0xf0, 0x7e, 0x10, 6, 2, 0x41, family, 0, 0, nn, 1, 1, 0, 0, 0xf7]);
    assert.ok(def.identity(reply(0x42, small ? 0x18 : 0x17)) && def.identity(reply(0x62, small ? 5 : 4))); assert.ok(!def.identity(reply(0x42, small ? 0x17 : 0x18)) && !def.identity(reply(0x62, small ? 4 : 5)));
  });

  test(`${name}: whole sends arrive in the demo unit, and files come back`, () => {
    for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system'], ['gsEffect', 'effect']]) {
      const sim = def.simulate(), o = obj(key), d = random(o, o.init(), (p) => p.group === 'Voice reserve' || ['Tone', 'Drum part'].includes(p.label) && key === 'gsParts' || /Macro/.test(p.key));
      for (const m of list(o.sendAll.build(d, ctx))) sim.handle(u8(m));
      assert.equal(hex(key === 'gsEffect' ? sim.state.effect : sim.state.gs[area]), hex(d), key);
      const flat = o.toSyx(d, ctx), msgs = []; let from = 0; flat.forEach((x, i) => { if (x === 0xf7) { msgs.push(u8(flat.slice(from, i + 1))); from = i + 1; } });
      assert.ok(msgs.every((m) => m[0] === 0xf0), `${key}: only SysEx in a file`); const back = o.fromSyx(msgs), named = (x) => (key === 'gsDrums' ? [...x].filter((_, i) => i % MAP < 896) : x); // (a map's name is on no message)
      assert.equal(hex(named(back)), hex(named(d)), `${key} file`);
      assert.deepEqual(def.libraryItems(msgs).map((i) => i.object), [key]); assert.ok(msgs.some(def.recognise)); assert.ok(msgs.every((m) => def.describe(m)));
    }
  });

  test(`${name}: the starting values of the effects fit their parameters, and every tone has a name`, () => {
    assert.equal(EFFECTS.length, 65); assert.equal(new Set(EFFECTS.map((e) => e.name)).size, 65);
    for (const e of EFFECTS) {
      for (const [n, label, t] of e.params) { const x = EFX_TEXTS[t], [lo, hi] = typeof x === 'number' ? [0, x] : [x[0], x[0] + x.length - 2]; assert.ok(e.start[n - 1] >= lo && e.start[n - 1] <= hi, `${e.name}: ${label}`); }
      assert.ok(e.start.every((v, i) => !v || e.params.some(([n]) => n === i + 1)), `${e.name}: a value without a parameter`);
    }
    assert.equal(MIDI_TONES.length, tones); assert.ok(MIDI_TONES.every(([pc, m, l, name]) => pc < 128 && m < 128 && l < 128 && /^[ -~]+$/.test(name)));
  });

  test(`${name}: the pages follow the GS reset button, a drum map that is given back, and the whole send`, async () => {
    const { GenericContext } = await import('../js/devices/generic/module.js'), { objectApi } = await import('../js/devices/generic/objects.js'), errors = [];
    const g = new GenericContext(host(errors), { id, maker: 'Roland', model: `Atelier ${name}`, sysex: '41' }, def);
    g.client.setSettings({ minGap: 1 }); await g.connect(); await settle(); def.status(g); await settle(300);
    const api = (key) => objectApi(g, obj(key), { confirm: async () => true, toast() {}, form: async () => ({ ch: '2', tone: '3' }) }), sim = g.transport.sim, act = (key, label) => obj(key).actions.find((a) => a.label === label).run(api(key));
    const d = u8(g.objectData.gsParts); d[112 + 8] = 5; g.setObjectData('gsParts', d); const fx = u8(obj('gsEffect').init()); fx.set([1, 0x10]); fx.set(EFFECTS.find((e) => hex(e.type) === '0110').start, 3); fx[33] = 1; g.setObjectData('gsEffect', fx);
    const sys = u8(g.objectData.gsSystem); sys.set([4, 9], 0); sys[5] = 70; sys[6] = 20; g.setObjectData('gsSystem', sys);
    assert.equal(await act('gsParts', 'Send everything'), true); await settle(2500); assert.equal(hex(sim.state.gs.parts), hex(d)); assert.equal(hex(sim.state.effect), hex(fx)); assert.equal(hex(sim.state.gs.system), hex(sys));
    // part 1 takes map 2 and gives it back: the map goes to the organ's first kit
    const drumPart = obj('gsParts').params.find((p) => p.block === 1 && p.a === 0x15), bytes = (d) => hex(d.subarray(MAP, MAP + 896)), free = obj('gsDrums').init();
    g.setParam(obj('gsParts'), drumPart, 2); await settle(300); assert.notEqual(bytes(g.objectData.gsDrums), bytes(free)); assert.equal(hex(sim.state.gs.drums), hex(g.objectData.gsDrums));
    g.setParam(obj('gsParts'), drumPart, 0); await settle(300); assert.equal(bytes(g.objectData.gsDrums), bytes(free)); assert.equal(hex(sim.state.gs.drums), hex(g.objectData.gsDrums));
    assert.equal(await act('gsParts', 'GS reset'), true); await settle(600);
    for (const [key, area] of [['gsParts', 'parts'], ['gsDrums', 'drums'], ['gsSystem', 'system'], ['gsEffect', 'effect']]) { assert.equal(hex(g.objectData[key]), hex(obj(key).init()), `page ${key}`); assert.equal(hex(key === 'gsEffect' ? sim.state.effect : sim.state.gs[area]), hex(obj(key).init()), `unit ${key}`); }
    await act('gsParts', 'All tones'); assert.deepEqual(errors, []); g.disconnect?.();
  });
}
