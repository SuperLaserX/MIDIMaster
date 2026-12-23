// Roland CM-32P editor with its simulator: values, parts, patch memory, files, translation. What the unit's own OS does with the
// editor's messages: roland-cm32p-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const M = await import('../js/devices/defs/roland-cm32p.js');
const def = M.default, T = def._test;
const { TONES, CARDS } = await import('../js/devices/defs/roland-cm32p-tones.js');
const gr50 = (await import('../js/devices/defs/roland-gr50.js')).default;
const mt32 = (await import('../js/devices/defs/roland-mt32.js')).default;
const { readParam, writeParam, formatParam } = await import('../js/core/model/memmap.js');
const { splitSysex } = await import('../js/core/midi/describe.js');
const { parseDt1 } = await import('../js/core/midi/roland.js');
const obj = (k) => def.objects.find((o) => o.key === k);
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } }, library: { put: async () => {} },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-cm32p', maker: 'Roland', model: 'CM-32P', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); const failed = await Promise.race([done, settle(1500)]);
  return { g, errors, failed, api: (key, more) => objectApi(g, obj(key), { confirm: async () => true, toast() {}, ...more }), sim: g.transport.sim };
}

test('values: one parameter for every byte, start values inside the ranges, texts read back', () => {
  for (const o of def.objects) {
    const d = o.init(), used = new Set();
    assert.equal(d.length, o.size, o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      for (let i = 0; i < (p.size || 1); i++) used.add(p.offset + i);
      const v = readParam(d, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${o.key} ${p.label}: ${v}`);
      if (p.parse) for (const x of [p.min, v, p.max]) assert.equal(p.parse(formatParam(p, x)), x, `${p.label} ${formatParam(p, x)}`);
    }
    assert.equal(used.size, o.size, `${o.key}: every byte`);
  }
  const tune = obj('system').params[0];
  assert.deepEqual([0, 64, 127].map((v) => tune.options[v][1]), ['424.0 Hz', '440.0 Hz', '456.3 Hz']);
  assert.equal(TONES.length, 84); assert.equal(CARDS.length, 18);
});

test('card tones carry the names of the card that was chosen; Detune depth shows for Detune tones only', () => {
  const p = obj('patch').params.find((x) => x.key === 't0'), depth = obj('patch').params.find((x) => x.key === 't18');
  const [card, , tones] = CARDS[0], ctx = { settings: { card } }, d = M.initPatch();
  writeParam(d, p, 128); assert.deepEqual(Array.from(d.slice(0, 2)), [1, 0]);
  assert.equal(obj('patch').name(d, ctx), `Card 1 ${tones[0][0]}`); assert.equal(obj('patch').name(d, {}), 'Card 1');
  assert.equal(p.dynamic(d, ctx).options.find(([v]) => v === 128)[1], `Card 1 ${tones[0][0]}`); assert.equal(depth.dynamic(d, {}).hidden, false);
  const single = TONES.findIndex((t) => t[1] === 0), detune = TONES.findIndex((t) => t[1] === 2);
  writeParam(d, p, single); assert.equal(depth.dynamic(d, {}).hidden, true); writeParam(d, p, detune); assert.equal(depth.dynamic(d, {}).hidden, false);
});

test('connect, edit, store, whole send and reset: the demo unit ends with what the pages show', async () => {
  const { g, errors, api, sim } = await connect();
  assert.deepEqual(errors.map(String), []); assert.ok(g.loadedKeys.has('performance'));
  const st = sim.state, setup = () => g.objectData.performance, patch = obj('patch'), parts = obj('performance'), mem = obj('memory');
  const agree = (what) => {
    assert.deepEqual(Array.from(st.parts), Array.from(setup().slice(0, 126)), `${what}: parts`);
    const s = Array.from(setup().slice(126)); s.fill(0, 4, 9); const u = Array.from(st.system.slice(1, 16)); u.fill(0, 4, 9);
    assert.deepEqual(u, s, `${what}: system`);
  };
  agree('after switching on');
  g.setParam(patch, patch.params.find((p) => p.key === 't0'), 11); await settle();
  assert.equal(st.parts[1], 11); assert.equal(st.parts[19], 64); agree('tone');
  patch.target.options(g.ctx); patch.target.set('2'); g.setParam(patch, patch.params.find((p) => p.key === 't10'), 90); await settle();
  assert.equal(st.parts[2 * 21 + 10], 90); assert.equal(st.parts[2 * 21 + 1], 0, 'the tone of part 3 stays'); agree('part 3');
  g.setParam(parts, parts.params.find((p) => p.key === 'part2_2'), 24); g.setParam(parts, parts.params.find((p) => p.key === 'chan5'), 0); await settle();
  assert.equal(g.objectData.patch[2], 24, 'the Patch page follows'); assert.equal(st.system[15], 0); agree('part fields');
  // a store writes one patch and, the first time, the 64 the OS would spoil
  const d = patch.init(); d[1] = 60; d[12] = 99; api('patch').send(patch.slots.store(0, 5, g.ctx, d)); await settle();
  assert.deepEqual(Array.from(st.patches), Array.from(g.objectData.memory)); assert.equal(st.patches[5 * 19 + 12], 99);
  assert.equal(patch.slots.names(0, g.ctx)[5], patch.name(d, g.ctx)); const again = patch.slots.store(0, 6, g.ctx, d); assert.equal(again.length, 1); api('patch').send(again);
  await patch.slots.play(api('patch'), 0, 5); await settle(); assert.equal(st.parts[2 * 21 + 12], 99);
  assert.deepEqual(Array.from(await patch.slots.fetch(api('patch'), 0, 5)), Array.from(d));
  g.setParam(mem, mem.params.find((p) => p.key === 'm127_12'), 3); await settle(); assert.deepEqual(Array.from(st.patches), Array.from(g.objectData.memory));
  // switched off and on: Send everything brings it all back
  const fresh = def.simulate(); for (const m of T.everything(g.ctx)) fresh.handle(Uint8Array.from(m));
  assert.deepEqual(Array.from(fresh.state.patches), Array.from(st.patches)); assert.deepEqual(Array.from(fresh.state.parts), Array.from(st.parts));
  const reset = obj('system').actions.find((a) => /Reset/.test(a.label)); await reset.run(api('system')); await settle();
  agree('after a reset'); assert.deepEqual(Array.from(setup()), Array.from(M.factorySetup())); assert.deepEqual(Array.from(g.objectData.patch), Array.from(M.factorySetup().slice(42, 61)));
  patch.target.set('0'); g.disconnect?.();
});

test('partial reserves: 31 in all, and the page says what the unit does with those of parts 2-6', () => {
  const o = obj('performance'), d = o.init(), p = o.params.find((x) => x.key === 'reserve2');
  assert.equal(p.dynamic(d).max, 21); d[126 + 3] = 0; assert.equal(p.dynamic(d).max, 23);
  assert.match(p.after(d, 1), /to 0/); assert.equal(o.params.find((x) => x.key === 'reserve0').after, undefined);
});

test('files: each page round, items of a whole file, whose file it is', () => {
  for (const o of def.objects) {
    const d = o.init(); for (const p of o.params) if (!p.options) writeParam(d, p, p.max - 1 < p.min ? p.max : p.max - 1);
    assert.deepEqual(Array.from(o.fromSyx(splitSysex(Uint8Array.from(o.toSyx(d))))), Array.from(d), o.key);
  }
  const all = T.everything({ data: {}, loaded: new Set() });
  assert.ok(all.every((m) => def.recognise(m) && parseDt1(Uint8Array.from(m), M.MODEL, 3).ok)); assert.equal(def.prefer(all), 2);
  assert.ok(all.every((m) => !mt32.recognise(Uint8Array.from(m))), 'not an MT-32 file');
  const items = def.libraryItems(all.map((m) => Uint8Array.from(m)));
  assert.deepEqual(items.map((i) => i.key), ['setup', 'sys', 'memory']);
  const o = gr50.objects.find((x) => x.key === 'gr50patch'), gp = o.init(); o.nameField.set(gp, 'Lead');
  const theirs = splitSysex(Uint8Array.from(o.toSyx(gp, { deviceId: 0x10 })));
  assert.ok(gr50.prefer(theirs) > def.prefer(theirs), 'a GR-50 patch is not a CM-32P part'); assert.equal(def.recognise(theirs[0]), false);
  assert.equal(def.recognise(Uint8Array.from(mt32.objects[0].toSyx(mt32.objects[0].init(), { deviceId: 0x10 }))), false);
});

test('translation: exact back; plain sounds of others find a tone and say what is lost', () => {
  const o = obj('patch'), d = o.init(); d.set([0, 77, 13, 40, 7, 3, 99, 2, 0, 9, 40, 30, 77, 3, 4, 5, 6, 7, 33]);
  assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d));
  const plain = o.toCommon(d); delete plain.extra; const back = o.fromCommon(plain, o.init()).data;
  for (const i of [0, 1, 2, 3, 4, 10, 11, 12, 13, 15]) assert.ok(Math.abs(back[i] - d[i]) <= 1, `byte ${i}: ${back[i]} / ${d[i]}`);
  const tone = (name, wave = 'saw') => TONES[o.fromCommon({ kind: 'patch', name, osc: [{ on: true, wave }], filter: { cutoff: 0.5 } }, o.init()).data[1]][0];
  assert.deepEqual(['Warm Strings', 'Slap Bass', 'Rhodes', 'Tenor Sax', 'FRETLESS 2', 'Big Brass', 'Nylon Gtr'].map((n) => tone(n)), ['STRINGS 1', 'SLAP 3', 'E.PIANO 1', 'SAX 1', 'FRETLESS 2', 'BRASS 1', 'A.GUITAR 1']);
  const r = o.fromCommon({ kind: 'patch', name: 'Zzz', osc: [{ on: true, wave: 'saw' }], filter: { cutoff: 0.5 } }, o.init());
  assert.match(r.report.dropped.join(), /Filter/); assert.equal(r.choices.length, 1);
});

test('translation of real sounds: MT-32 tones and parts, GR-50 tones', () => {
  const lib = mt32.objects.find((o) => o.key === 'patch'), o = obj('patch');
  for (const n of ['Slap Bass1', 'Elec Pno 1', 'Trumpet 1', 'Str Sect 1']) {
    const d = lib.init(); lib.nameField.set(d, n);
    const r = o.fromCommon(lib.toCommon(d), o.init()); assert.ok(r.data.every((v, i) => v <= 127 && !Number.isNaN(v)) && r.data[1] < 84, n); assert.ok(r.report.approximated.length || r.report.mapped.length, n);
  }
  const theirs = mt32.objects.find((x) => x.key === 'performance'), p = obj('performance');
  const r = p.fromCommon(theirs.toCommon(theirs.init()), p.init());
  assert.equal(r.data.length, 141); assert.match(r.report.dropped.join(), /rhythm|six parts/);
  const own = p.toCommon(p.init()); assert.deepEqual(Array.from(p.fromCommon(own, p.init()).data), Array.from(p.init())); delete own.extra;
  const plain = p.fromCommon(own, p.init()).data; assert.deepEqual(Array.from(plain), Array.from(p.init()));
  const mt = theirs.fromCommon(own, theirs.init()); assert.equal(mt.data.length, theirs.size);
});
