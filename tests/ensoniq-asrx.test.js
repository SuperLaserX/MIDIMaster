// Ensoniq ASR-X (js/devices/defs/ensoniq-asrx*.js): sounds, drum kits, the track setup, the system, live edits, the simulator, the
// translator. What the unit's own software makes of the messages: ensoniq-asrx-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../js/devices/defs/ensoniq-asrx.js'), def = mod.default, { KIND, ask, dump, change, parse, initSystem } = mod;
const P = await import('../js/devices/defs/ensoniq-asrx-params.js');
const { EFFECTS } = await import('../js/devices/defs/ensoniq-mr-fw.js');
const { unpack } = await import('../js/devices/defs/ensoniq-mr-common.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const ctx = { deviceId: 0, channel: 0, names: {} }, [sound, kit, tracks, system] = def.objects, NOW = 0x3fff;
const by = (o, k) => o.params.find((p) => p.key === k), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), put = (o, d, k, v) => writeShown(d, by(o, k), v, ctx), get = (o, d, k) => readParam(d, view(by(o, k), d));
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max, Math.floor((min + max) / 2) || 0]; };

test('every parameter reads what it writes and shows a text', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: unique keys`);
    const groups = new Set(o.layout.map((l) => l.group)), seen = new Set(), bases = [o.init()];
    if (o === sound) { const d = o.init(); P.setLayers(d, 16); P.setSoundInsert(d, 0); bases.push(d); }
    if (by(o, 'insert')) for (let e = 0; e < 40; e++) { const d = o.init(); put(o, d, 'insert', e); bases.push(d); }
    for (const base of bases) for (const p of o.params) {
      if (seen.has(p.key) || p.readOnly || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && (!o.sections || o.sections.some((s) => s.key === p.section)), p.key);
      seen.add(p.key);
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base);
        writeShown(d, p, v, ctx);
        if (p.key !== 'insert' || v >= 0) assert.equal(readParam(d, view(p, d)), v, `${o.key} ${p.group} ${p.label} ${v}`);
        assert.notEqual(formatParam(view(p, d), v), '', p.label);
      }
    }
    assert.deepEqual(o.params.filter((p) => !p.readOnly && !seen.has(p.key)).map((p) => p.key), [], o.key);
  }
});

test('only the chosen effect\'s settings show', () => {
  const d = tracks.init();
  for (let e = 0; e < 40; e++) {
    put(tracks, d, 'insert', e);
    const shown = tracks.params.filter((p) => /^fx\d/.test(p.key) && !view(p, d).hidden);
    assert.deepEqual(shown.map((p) => view(p, d).label), EFFECTS[e][4].map((i) => EFFECTS[e][3][i][0]));
  }
});

test('dumps come back the same; damaged ones are refused', () => {
  for (const [n, e] of [[1, -1], [3, 5], [16, 39]]) {
    const d = sound.init(); P.setLayers(d, n); P.setSoundInsert(d, e);
    const m = sound.toSyx(d, ctx);
    assert.deepEqual(sound.fromSyx([m]), d);
    const bad = Uint8Array.from(m); bad[40] ^= 1;
    assert.equal(parse(bad), null); assert.equal(parse(m.slice(0, 200)), null);
  }
  for (const o of [kit, tracks, system]) assert.deepEqual(o.fromSyx([o.toSyx(o.init(), ctx)]), o.init(), o.key);
  // software 1.12: a shorter system block is shown in the size of 2.67 and goes back in its own
  const short = initSystem(64), m = system.toSyx(short, ctx);
  assert.equal(parse(m).data.length, 64);
  assert.deepEqual(system.fromSyx([m]), short);
  assert.ok(system.params.some((p) => view(p, short).hidden) && !system.params.some((p) => view(p, system.init()).hidden));
});

test('live messages: bytes of the track setup, a layer only while edits are heard, pauses', () => {
  const d = tracks.init(); put(tracks, d, 'p2vol', 99);
  const [m, again] = asList(tracks.sendParam(by(tracks, 'p2vol'), 99, d, ctx));
  assert.deepEqual(again, m, 'sent twice: the unit loses one now and then');
  assert.deepEqual([...m.subarray(0, 12)], [0xf0, 0x0f, 0x10, 1, 0, 5, KIND.tracks, 127, 127, 0, 0, 0]);
  assert.equal(unpack(m.subarray(22, 27))[0], 99);
  assert.equal(sound.sendParam(by(sound, 'bus'), 0, sound.init(), ctx), null);
  const { st } = def._test;
  st.hear = { key: 'sound', slot: 5, was: null };
  const s = sound.init(); P.setLayers(s, 2); put(sound, s, 'l2fc1', 33);
  const [c] = asList(sound.sendParam(by(sound, 'l2fc1'), 33, s, ctx));
  st.hear = null;
  assert.deepEqual([...c.subarray(5, 12)], [5, KIND.sound, 5, 0, 2, 1, 0]);
  assert.ok(def.gapAfter(m) >= 350 && def.gapAfter(c) >= 75);
});

test('nothing erases memory or writes to raw memory', () => {
  const all = [...def.fullDump, ...def.requests].map((x) => x.bytes(ctx));
  for (const m of all) assert.ok(m[5] === 1 && m[6] <= 3);
  for (const o of def.objects) assert.ok([2, 5].includes(o.toSyx(o.init(), ctx)[5]));
  assert.equal(def.fullDump.length, 2 + 256);
  assert.ok(def.fullDump.every((s) => s.entry));
  assert.ok(sound.slots.writable(0) && sound.slots.writable(1) && !sound.slots.writable(9));
});

function client() {
  const sim = def.simulate(), sent = [], hear = (msg) => { sent.push(Uint8Array.from(msg)); return (sim.handle(Uint8Array.from(msg)) ?? []).map((m) => Uint8Array.from(m)); };
  const g = { ctx: { ...ctx, names: {} }, demo: true, slotNames: {}, setSlotName() {}, setBusy() {}, leaveGuards: new Map(), client: { send: async (m) => { hear(m); }, drain: async () => {}, request: async (msg, { match }) => { for (const raw of hear(msg)) if (match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  return { sim, sent, g, api: { g, confirm: async () => true, toast() {}, refresh() {}, data: null } };
}
test('the simulator answers the editor: reads, names, Store, Hear edits puts the program back, the complete dump, the library', async () => {
  const { sim, sent, g, api } = client(), names = [];
  await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.deepEqual([names[0], names[16], names[60]], ['Demo 000', '', '']);
  await assert.rejects(sound.slots.fetch(api, 0, 16), /drum kit/);
  await assert.rejects(sound.slots.fetch(api, 0, 60), /empty/);
  assert.equal(kit.name(await kit.slots.fetch(api, 0, 16)), 'Demo Kit');
  for (const m of sound.slots.store(1, 60, g.ctx, sound.setName(sound.init(), 'Mine'))) await g.client.send(m);
  assert.equal(sound.name(await sound.slots.fetch(api, 1, 60)), 'Mine');
  for (const s of def.fullDump) { const r = (sim.handle(s.bytes(g.ctx)) ?? []).map((m) => Uint8Array.from(m)); assert.ok(r.length && r.every((m) => s.accept(m) || s.end?.(m)), s.label); }
  const act = (l) => sound.actions.find((a) => a.label === l), before = await sound.slots.fetch(api, 0, 5);
  sound.target.set(5); api.data = sound.init();
  await act('Hear edits').run(api);
  assert.ok(g.leaveGuards.size === 1 && act('Stop hearing edits').available());
  put(sound, api.data, 'l1fc1', 33);
  for (const m of asList(sound.sendParam(by(sound, 'l1fc1'), 33, api.data, g.ctx))) await g.client.send(m);
  assert.deepEqual(await sound.slots.fetch(api, 0, 5), api.data);
  await act('Stop hearing edits').run(api);
  assert.deepEqual(await sound.slots.fetch(api, 0, 5), before);
  assert.ok(!g.leaveGuards.size && sent.every((m) => m[0] !== 0xf0 || [1, 2, 5].includes(m[5])));
  sound.target.set(127);
  const items = def.libraryItems([dump(0, KIND.sound, 3, def._test.encodeSound(sound.init())), dump(0, KIND.kit, 1300, kit.init()), dump(0, KIND.tracks, NOW, tracks.init()), dump(0, KIND.system, 0, system.init())]);
  assert.deepEqual(items.map((x) => x.object), ['sound', 'kit', 'tracks', 'system']);
  assert.ok(items.every((x) => x.msgs.length === 1 && parse(x.msgs[0])));
  assert.equal(parse(items[1].msgs[0]).n, 126, 'a ROM kit goes to a place that can be written');
  assert.ok(def.recognise(ask(0, 0)) && !def.recognise(Uint8Array.from([0xf0, 0x0f, 0x11, 1, 0, 1, 0, 0, 0xf7])));
  assert.match(def.describe(change(0, KIND.sound, 0, 2, 0, 1, [1])), /change: sound/);
});

test('Hear edits writes nothing when the program cannot be read first', async () => {
  const { sent, g, api } = client();
  g.client.request = async (m) => { sent.push(m); throw new Error('no answer'); };
  api.data = sound.init();
  await assert.rejects(sound.actions.find((a) => a.label === 'Hear edits').run(api));
  assert.ok(sent.every((m) => m[5] === 1));
});

test('translator: the same bytes back, sense from another instrument, sounds of the MR units', async () => {
  const d = sound.init(); P.setLayers(d, 2); put(sound, d, 'l2fc1', 44); P.setSoundInsert(d, 12);
  assert.deepEqual(sound.fromCommon(sound.toCommon(d), sound.init()).data, d);
  const c = { model: 1, kind: 'patch', name: 'Bright Sweep Pad', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', coarse: 12, fine: 7, level: 0.5 }], filter: { cutoff: 0.5, slope: 24, envDepth: 0.3, resonance: 0.4, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0, decay: 0.2, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'sine', rate: 0.5 }] };
  const { data } = sound.fromCommon(c, sound.init()), q = (k) => get(sound, data, k);
  assert.deepEqual([data[P.COUNT], q('l1fc1'), q('l2semi'), sound.name(data)], [2, 64, 12, 'Bright Swee']);
  assert.ok(q('l1q1') > 0, 'this unit has a resonance');
  assert.match(P.waveName(q('l1wave')), /SAW/i);
  const back = sound.toCommon(data);
  assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.01 && back.osc.length === 2);
  const rack = (await import('../js/devices/defs/ensoniq-mrrack.js')).default.objects.find((o) => o.key === 'sound'), r = rack.init();
  writeShown(r, by(rack, 'l1fc1'), 55, ctx);
  const from = sound.fromCommon(rack.toCommon(r), sound.init()).data;
  assert.equal(get(sound, from, 'l1fc1'), 55);
  assert.match(P.waveName(get(sound, from, 'l1wave')), /SAW/i);
  for (const o of [kit, tracks]) assert.deepEqual(o.fromCommon(o.toCommon(o.init()), o.init()).data, o.init(), o.key);
  const k = kit.toCommon(kit.init()); delete k.extra;
  assert.deepEqual(kit.toCommon(kit.fromCommon(k, kit.init()).data).notes.map((n) => n.name), k.notes.map((n) => n.name));
});
