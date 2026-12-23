// Waldorf STVC: messages, sound and settings, simulator, panel dumps and translator. The unit's own OS is run in
// tests/waldorf-stvc-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { PARAMS, SIZE, COUNT, FACTORY_SETTINGS, initSound, kindOf, check, clean, ccOf, editMsgs, decodeSound, decodeSettings, msg, _test } from '../js/devices/defs/waldorf-stvc.js';
import sf from '../js/devices/defs/waldorf-streichfett.js';
import { writeParam, readParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const settings = (channel) => { const g = Uint8Array.from(FACTORY_SETTINGS); g[0] = channel; return g; };
const withGlobal = (channel, o = {}) => ctx({ data: { global: settings(channel) }, loaded: new Set(['global']), ...o });
const sound = def.objects.find((o) => o.key === 'sound');
const global = def.objects.find((o) => o.key === 'global');
const par = (k) => PARAMS.find((p) => p.key === k);
const shown = (p, d) => { const v = readParam(d, p); return formatParam({ ...p, ...(p.dynamic?.(d) || {}) }, v); };
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };

test('every byte the OS keeps has one parameter and one controller, all laid out', () => {
  // 21: format mark, 23 and 25: read by nothing in the OS, 26 and 42-47: unused
  assert.deepEqual(PARAMS.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: 42 }, (_, i) => i).filter((i) => ![21, 23, 25, 26].includes(i)));
  assert.equal(new Set(PARAMS.map((p) => p.cc)).size, PARAMS.length);
  const groups = new Set(sound.layout.map((l) => l.group));
  for (const p of PARAMS) assert.ok(groups.has(p.group), p.key);
  assert.equal(_test.SOURCES.length, 25); assert.equal(_test.DESTS.length, 41);
});

test('messages: sound, settings, checksum, what is never sent', () => {
  const d = random();
  const m = sound.slots.store(2, 41, ctx(), d);
  assert.equal(m.length, 72); assert.deepEqual(m.slice(0, 6), [0xf0, 0x3e, 0x1e, 0x7f, 0x10, 125]);
  assert.equal(m.slice(1, -1).reduce((a, b) => a + b, 0) & 127, 0);
  assert.equal(kindOf(m), 0x10); assert.deepEqual([...sound.decode(m)], [...d]);
  m[10] ^= 1; assert.equal(kindOf(m), null, 'damaged');
  assert.equal(kindOf(msg.sound(126, d, ctx())), null, 'no such place');
  assert.ok(def.gapAfter(m, ctx({ link: { key: 'din' } })) >= 800); assert.ok(def.gapAfter(m, ctx({ link: { key: 'usb' } })) < 50);
  assert.equal(def.gapAfter(editMsgs(d, ctx())[0], ctx()), 0);
  for (const f of [0x70, 0x76, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x1e, 0x7f, f, 0, 0x2e, 0xf7]));
  assert.equal(def.neverSend(m), null);
  const block = [0x3e, 0x1e, 0x7f, 0x30, 0, 0, 1, 5, 6]; const frozen = [0xf0, ...block, check(block), 0xf7];
  assert.equal(kindOf(frozen), 0x30); assert.ok(def.skipOnSend(frozen)); assert.match(def.describe(frozen), /Freezer block 2/);
  // the unit's own dump of its settings has 15 zeros more
  const g = [0x3e, 0x1e, 0x7f, 0x11, 2, 70, 66, 7, 9, 1, 0, 1, 0, 1, 3, 2, 9, 1, 1, 4, 3, ...Array(15).fill(0)];
  const raw = [0xf0, ...g, check(g), 0xf7];
  assert.equal(kindOf(raw), 0x11); assert.deepEqual([...decodeSettings(raw)], [2, 70, 66, 7, 9, 1, 0, 1, 0, 1, 3, 2, 9, 1, 1, 4, 0]);
});

test('live edits: controllers on the unit\'s own channel, the whole sound until it is known', () => {
  const d = initSound(); writeParam(d, par('balance'), 100);
  assert.deepEqual(sound.sendParam(par('balance'), 100, d, withGlobal(3)), [0xb3, 82, 27], 'balance counts the other way');
  assert.deepEqual(sound.sendParam(par('balance'), 100, d, withGlobal(16)), [0xb0, 82, 27]);
  const whole = sound.sendParam(par('balance'), 100, d, ctx({ channel: 5 }));
  assert.equal(whole[0].length, 72); assert.deepEqual(whole.slice(1), [[0xb5, 76, d[6]], [0xb5, 80, d[11]]]);
  assert.deepEqual(sound.slots.recall(1, 2, withGlobal(3)), [0xc3, 44]);
  assert.equal(sound.receive([0xb3, 82, 27], initSound(), withGlobal(3))[13], 100);
  assert.equal(sound.receive([0xb4, 82, 27], d, withGlobal(3)), null);
  assert.equal(sound.receive([0xb3, 71, 3], d, withGlobal(3)), null, 'above the range');
  assert.equal(sound.receive([0xb3, 7, 3], d, withGlobal(3)), null, 'volume is no value of the sound');
});

test('texts: tone, registration with and without vocoder, tweaks, settings', () => {
  const d = initSound();
  for (const [v, t] of [[0, 'Bass'], [23, 'E-Piano'], [46, 'Clavi'], [69, 'Synth'], [96, 'Pluto'], [97, 'Mono'], [127, 'Full']]) { d[6] = v; assert.equal(shown(par('tone'), d), `${v} ${t}`); }
  d[0] = 127; assert.equal(shown(par('registration'), d), '127 Choir'); d[22] = 1; assert.equal(shown(par('registration'), d), '127 F+');
  assert.ok(par('tweak1Amount').dynamic(d).hidden); d[27] = 6; assert.ok(!par('tweak1Amount').dynamic(d).hidden);
  assert.match(shown(par('tweak1Source'), d), /^MODW\+/);
  const f = (k, v) => formatParam(_test.SETTINGS.find((p) => p.key === k), v);
  // the unit's own texts, read from its display routine in the emulator
  for (const [v, t] of [[1, '415.6'], [52, '435.2'], [63, '439.6'], [64, '440.0'], [65, '440.3'], [76, '444.7'], [127, '465.7']]) assert.equal(f('tuning', v), `${t} Hz`);
  assert.match(f('channel', 16), /Omni/); assert.match(f('solo', 0), /Channel 2/); assert.match(f('solo', 15), /Not available/); assert.match(f('transpose', 52), /^-12/);
});

test('name: 16 characters the unit can show', () => {
  const d = initSound(); assert.equal(sound.name(d), 'FREE');
  sound.nameField.set(d, 'LFO->GENDER VOC.'); assert.equal(sound.name(d), 'LFO->GENDER VOC.'); assert.equal(sound.name(decodeSound(msg.sound(3, d, ctx()))), 'LFO->GENDER VOC.');
  assert.ok(!sound.nameField.allow(0x7b)); assert.equal(sound.nameField.send(d, ctx()).length, 3);
});

/** An api as the generic pages give one, on the demo unit: panel dumps arrive by themselves. */
function demo() {
  const sim = def.simulate(); const hear = new Set(); const sent = [];
  const transport = { sim, on: (_t, f) => { hear.add(f); return () => hear.delete(f); }, _reply: (m) => setTimeout(() => hear.forEach((f) => f(Uint8Array.from(m))), 1) };
  return { sim, sent, hear, api: { ctx: ctx(), g: { transport, can: () => true }, toast: () => {}, send: (m) => { sent.push(m); sim.handle(m); } } };
}

test('reading waits for the unit\'s own dumps: sound, settings, a place, the names of a bank', async () => {
  const { sim, api, hear, sent } = demo();
  assert.deepEqual([...await sound.fetch(api)], [...sim.state.edit]);
  assert.deepEqual([...await global.fetch(api)], [...sim.state.global]);
  assert.match(sound.slots.scanNote(0), /Dump all sounds/);
  const names = [];
  await sound.slots.scanBank(api, 1, (i, n) => { names[i] = n; });
  assert.equal(names.length, 42); assert.equal(names[0], 'VOCODER CHOIR'); assert.equal(names[41], 'FREE');
  api.g.transport.sim = null; // kept: nothing is asked again
  assert.deepEqual([...await sound.slots.fetch(api, 0, 4)], [...sim.state.mem[4]]);
  assert.deepEqual(sent.at(-1), [0xc0, 4]);
  const d = random(); sim.handle(sound.slots.store(0, 4, ctx(), d));
  assert.deepEqual([...await sound.slots.fetch(api, 0, 4)], [...d], 'a store is in what is kept');
  assert.equal(hear.size, 0);
  _test.unit.sounds = null;
});

test('simulator: edits, stores, settings and a complete dump sent back', () => {
  const sim = def.simulate();
  const d = random(); editMsgs(d, ctx()).forEach((m) => sim.handle(m));
  for (const c of [ctx(), withGlobal(16)]) for (const p of PARAMS.filter((x) => !x.readOnly)) {
    const { min, max } = paramRange(p);
    for (const v of [min, max, (min + max) >> 1]) if (writeParam(d, p, v)) [sound.sendParam(p, readParam(d, p), d, c)].flatMap((m) => (Array.isArray(m[0]) ? m : [m])).forEach((m) => sim.handle(m));
  }
  assert.deepEqual([...sim.state.edit], [...clean(d)]);
  sim.handle(sound.slots.store(1, 3, ctx(), d));
  assert.deepEqual([...sim.state.mem[45]], [...d]);
  const all = [...sim.panel('all'), ...sim.panel('global')].map((m) => Uint8Array.from(m));
  assert.equal(all.length, def.panelDump.expect); assert.ok(all.every(def.recognise));
  const items = def.libraryItems(all);
  assert.equal(items.filter((i) => i.object === 'sound').length, COUNT); assert.equal(items[0].name, 'LUSH LEAD & PAD'); assert.equal(items[42].label, 'Sound B1');
  assert.match(def.sendQuestion(all).text, /all 126/);
  const two = def.simulate(); two.state.mem.forEach((x) => x.fill(0));
  for (const i of items) for (const m of i.msgs) two.handle(m);
  assert.deepEqual(two.state.mem.map((x) => [...x]), sim.state.mem.map((x) => [...x]));
});

test('controllers: every parameter there and back', () => {
  for (let i = 0; i < 50; i++) {
    const d = random(); let o = initSound();
    for (const p of PARAMS) o = sound.receive([0xb0, ...ccOf(p, d)], o, ctx()) || o;
    assert.deepEqual([...o.slice(0, 48)], [...d.slice(0, 48)]);
  }
});

test('translator: the same sound comes back; the Streichfett\'s bytes land where the OS\'s own copies have them', () => {
  const sfSound = sf.objects[0];
  for (let i = 0; i < 200; i++) {
    const d = random(); sound.nameField.set(d, `TEST ${i}`);
    const c = JSON.parse(JSON.stringify(sound.toCommon(d)));
    assert.deepEqual([...sound.fromCommon(c, sound.init()).data], [...d]);
    delete c.extra;
    const o = sound.fromCommon(c, sound.init()).data;
    assert.equal(o.length, SIZE); assert.deepEqual([...clean(o)], [...o]);
    assert.ok(Math.abs(o[13] - d[13]) <= 1, `balance ${d[13]} -> ${o[13]}`);
    if (d[13] > 0) assert.equal(o[1], d[1]);
    if (d[13] < 127) assert.ok(Math.abs(o[6] - d[6]) <= 13 || (o[6] >= 97 && d[6] >= 97), `tone ${d[6]} -> ${o[6]}`);
    assert.deepEqual([o[3], o[16], o[18]], [d[3], d[16], d[18]]);
    const other = sfSound.fromCommon(sound.toCommon(d), sfSound.init()); // to a Streichfett and back
    assert.ok(Math.abs(127 - other.data[13] - d[13]) <= 1);
  }
  // OS 1.30 holds the Streichfett's 12 sounds as LEGACY A1-C4: strings, Solo and the octaves the same, tone on the longer knob
  sf.simulate().state.mem.forEach((s, i) => {
    const o = sound.fromCommon(sfSound.toCommon(s), sound.init()).data; const theirs = _test.FACTORY[31 + i];
    for (const b of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12]) assert.equal(o[b], theirs[b], `LEGACY ${i} byte ${b}`);
    assert.ok(Math.abs(o[6] - theirs[6]) <= 1, `LEGACY ${i} tone ${o[6]} ${theirs[6]}`);
  });
  const r = sound.fromCommon({ model: 1, name: 'My Lead', voice: { mode: 'mono' }, osc: [{ wave: 'saw' }], filter: { cutoff: 0.4 }, amp: { env: { attack: 0, decay: 0.5, sustain: 0, release: 0.2 } }, velocity: { on: true, depths: { level: 0.5 } } }, sound.init());
  assert.equal(r.data[13], 0); assert.ok(r.data[6] >= 97); assert.deepEqual([...r.data.slice(27, 30)], [12, 64, 8]); assert.equal(sound.name(r.data), 'My Lead');
  assert.ok(r.report.dropped.some((x) => /Filter/.test(x)));
});
