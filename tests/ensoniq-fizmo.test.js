// Ensoniq Fizmo (js/devices/defs/ensoniq-fizmo*.js): presets, sounds, the system, live edits, the simulator, the translator. What the
// unit's own software makes of the messages: ensoniq-fizmo-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const mod = await import('../js/devices/defs/ensoniq-fizmo.js'), def = mod.default, { KIND, parse, dump, change, ask } = mod;
const P = await import('../js/devices/defs/ensoniq-fizmo-params.js');
const { EFFECTS, REVERB } = await import('../js/devices/defs/ensoniq-fizmo-fw.js');
const { unpack } = await import('../js/devices/defs/ensoniq-mr-common.js');
const { readParam, writeShown, paramRange, formatParam } = await import('../js/core/model/memmap.js');
const { asList } = await import('../js/devices/generic/objects.js');
const ctx = { deviceId: 0, channel: 0, names: {} }, [preset, sound, system] = def.objects;
const by = (o, k) => o.params.find((p) => p.key === k), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), put = (o, d, k, v) => writeShown(d, by(o, k), v, ctx), get = (o, d, k) => readParam(d, view(by(o, k), d));
const ends = (p) => { const { min, max } = paramRange(p); return p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max, Math.floor((min + max) / 2) || 0]; };

test('every parameter reads what it writes and shows a text', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: unique keys`);
    const groups = new Set(o.layout.map((l) => l.group)), seen = new Set(), bases = [o.init()];
    if (o === preset) for (let e = 0; e < EFFECTS.length; e++) { const d = o.init(); P.setInsert(d, e); bases.push(d); const own = Uint8Array.from(d); P.setVariation(own, -1); P.setReverbVariation(own, -1); own[P.ARP + 4] = 1; for (let n = 0; n < 4; n++) own[P.PART_AT + 8 * n + 2] = 3; bases.push(own); }
    for (const base of bases) for (const p of o.params) {
      if (seen.has(p.key) || p.readOnly || view(p, base).hidden) continue;
      assert.ok(groups.has(p.group) && (!o.sections || o.sections.some((s) => s.key === p.section)), p.key);
      seen.add(p.key);
      for (const v of ends(view(p, base))) {
        const d = Uint8Array.from(base);
        writeShown(d, p, v, ctx);
        assert.equal(readParam(d, view(p, d)), v, `${o.key} ${p.group} ${p.label} ${v}`);
        assert.notEqual(formatParam(view(p, d), v), '', p.label);
      }
    }
    assert.deepEqual(o.params.filter((p) => !p.readOnly && !seen.has(p.key)).map((p) => p.key), [], o.key);
  }
});

test('the effect chosen shows its own settings; a variation of the unit needs none', () => {
  for (let e = 0; e < EFFECTS.length; e++) {
    const d = preset.init();
    P.setInsert(d, e);
    const shown = () => preset.params.filter((p) => p.group === 'Insert effect' && /^fx\d/.test(p.key) && !view(p, d).hidden);
    assert.equal(shown().length, 0, 'a variation: the settings lie in the unit');
    P.setVariation(d, -1);
    assert.equal(shown().length, EFFECTS[e][4].filter(([t]) => t !== 'Reserved').length, EFFECTS[e][0]);
    assert.ok(P.ownInsert(d) && P.insertOf(d) === e);
  }
  assert.equal(REVERB[1].length, 8);
});

test('own values of another effect than the one chosen never leave the editor: the unit would crash', () => {
  const d = preset.init(), other = preset.init();
  P.setInsert(d, 9); P.setVariation(d, -1); P.setInsert(other, 5); P.setVariation(other, -1);
  const wrong = Uint8Array.from(d);
  wrong.set(other.subarray(0x14a, 0x14c), 0x14a); // effect 6 chosen, the values of effect 10
  const out = parse(preset.toSyx(wrong, ctx)).data;
  assert.equal(P.insertOf(out), 5);
  assert.deepEqual(out.subarray(0xae, 0xb2), other.subarray(0xae, 0xb2));
  assert.notDeepEqual(wrong.subarray(0xae, 0xb2), out.subarray(0xae, 0xb2));
  assert.deepEqual(P.safe(d), d, 'what fits is not touched');
});

test('messages: whole dumps, changes of a layer, effects as a preset dump', () => {
  const d = preset.init(), m = preset.toSyx(d, ctx), x = parse(m);
  assert.deepEqual([x.kind, x.n, x.data.length], [KIND.whole, 0, P.PRESET_SIZE]);
  assert.deepEqual(preset.fromSyx([m]), d);
  const bad = Uint8Array.from(m); bad[60] ^= 1;
  assert.equal(parse(bad), null); assert.equal(parse(m.slice(0, 300)), null);
  put(preset, d, 's2l1fc1', 33);
  const [c] = asList(preset.sendParam(by(preset, 's2l1fc1'), 33, d, ctx));
  assert.deepEqual([...c.subarray(0, 12)], [0xf0, 0x0f, 0x11, 1, 0, 5, KIND.sound, 1, 0, 2, 0, 0]);
  assert.deepEqual([...unpack(c.subarray(12, 17)), ...unpack(c.subarray(17, 22)), unpack(c.subarray(22, 27))[0]], [0, 0, 0, 0x39, 0, 0, 0, 1, 33]);
  put(preset, d, 'insert', 5);
  assert.deepEqual(asList(preset.sendParam(by(preset, 'insert'), 5, d, ctx)).map((q) => [parse(q).kind, parse(q).n]), [[KIND.preset, 0]]);
  assert.ok(def.gapAfter(m) >= 400 && def.gapAfter(dump(0, KIND.whole, 64, d)) >= 1000);
});

test('nothing erases memory, and the first settings play', () => {
  for (const s of def.fullDump) assert.equal(s.bytes(ctx)[5], 1);
  const d = preset.init();
  assert.equal(get(preset, d, 'aorder'), 89, 'without an order pattern the arpeggiator plays nothing');
  assert.equal(get(preset, d, 's1bus'), 255);
  assert.equal(def.unitSetup.find((x) => x.name === 'SysEx').required, true);
  assert.equal(def.fullDump.length, 1 + 64 + 64 + 256);
  assert.ok(def.fullDump.every((s) => s.entry));
});

function client() {
  const sim = def.simulate(), sent = [], hear = (msg) => { sent.push(Uint8Array.from(msg)); return (sim.handle(Uint8Array.from(msg)) ?? []).map((m) => Uint8Array.from(m)); };
  const g = { ctx: { ...ctx, names: {} }, demo: true, slotNames: {}, setSlotName() {}, setBusy() {}, leaveGuards: new Map(), client: { send: async (m) => { hear(m); }, drain: async () => {}, request: async (msg, { match }) => { for (const raw of hear(msg)) if (match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  return { sim, sent, g, api: { g, confirm: async () => true, toast() {}, refresh() {}, data: null } };
}
test('the simulator answers the editor: reads, the factory\'s where nothing is stored, Store, the complete dump, the library', async () => {
  const { sim, g, api } = client(), slots = preset.slots, d = preset.setName(preset.init(), 'Mine');
  assert.equal((await slots.fetch(api, 1, 3)).length, P.PRESET_SIZE);
  for (const m of slots.store(0, 60, g.ctx, d)) await g.client.send(m);
  const back = await slots.fetch(api, 0, 60);
  assert.equal(preset.name(back), 'Mine');
  assert.equal(sound.name(await sound.slots.fetch(api, 0, 240)), sound.name(back.subarray(P.soundAt(0))));
  for (const s of def.fullDump) { const r = (sim.handle(s.bytes(g.ctx)) ?? []).map((m) => Uint8Array.from(m)); assert.ok(r.length && r.every((m) => s.accept(m) || s.end?.(m)), s.label); }
  const items = def.libraryItems([dump(0, KIND.whole, 64, d), dump(0, KIND.sound, 300, sound.init()), dump(0, KIND.system, 0, system.init())]);
  assert.deepEqual(items.map((x) => x.object), ['preset', 'sound', 'system']);
  assert.ok(items.every((x) => x.msgs.length));
  assert.ok(def.recognise(ask(0, 0)) && !def.recognise(Uint8Array.from([0xf0, 0x0f, 9, 1, 0, 1, 0, 0, 0xf7])));
  assert.match(def.describe(change(0, KIND.sound, 0, 2, 0, 1, [1])), /change: sound/);
});

test('translator: the same bytes back, and sense from another instrument', () => {
  const d = sound.init(); put(sound, d, 'l1fc1', 44); put(sound, d, 'l2on', 1);
  assert.deepEqual(sound.fromCommon(sound.toCommon(d), sound.init()).data, d);
  const c = { model: 1, kind: 'patch', name: 'Bright Sweep Pad', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', coarse: 12, fine: 7, level: 0.5 }], filter: { cutoff: 0.5, slope: 24, envDepth: 0.3, resonance: 0.4, env: { attack: 0.1, decay: 0.4, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0, decay: 0.2, sustain: 1, release: 0.2 } }, lfo: [{ wave: 'sine', rate: 0.5 }] };
  const { data } = sound.fromCommon(c, sound.init()), q = (k) => get(sound, data, k);
  assert.deepEqual([q('l1on'), q('l2on'), q('l1fc1'), q('l2semi'), sound.name(data)], [1, 1, 64, 12, 'Bright Sweep Pad']);
  assert.ok(q('l1q1') > 0);
  const back = sound.toCommon(data);
  assert.ok(Math.abs(back.filter.cutoff - 0.5) < 0.01 && back.osc.length === 2);
  const p = preset.init();
  assert.deepEqual(preset.fromCommon(preset.toCommon(p), preset.init()).data, p);
});
