// Dreadbox Nymphes (js/devices/defs/dreadbox-nymphes*.js): the preset frame and its protobuf body, the CCs against
// the firmware's own CC tables (2.1 image: FUN_080345fc, FUN_08034ba4, the loader FUN_0801d160), the play mode
// numbering, the simulator as the unit (dump, load, store, CCs), the slots, the Branch Library, the translator and
// the fader panel. The firmware's receiver, pb_decode and pb_encode run against the editor's frames in
// tools/dreadbox/nymphes_check.py (re/nymphes/check).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as N from '../js/devices/defs/dreadbox-nymphes-preset.js';
import def, { initPreset, readAll, DUMP_REQUEST, FACTORY_NAMES, slotName, _test } from '../js/devices/defs/dreadbox-nymphes.js';
import { readParam, writeParam, controlKind } from '../js/core/model/memmap.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle } from './helpers/fakedom.js';

const obj = def.objects[0];
const P = (key) => obj.params.find((p) => p.key === key);

// CC -> preset field as the firmware sends them on preset load (FUN_080345fc: CC, parameter object; the objects
// joined to the protobuf fields through the loader FUN_0801d160 / FUN_0801c3b8)
const FIRMWARE_CC = {
  'main.cut_eg': 3, 'main.track': 4, 'main.glide': 5, amp_level: 7, 'main.cut_lfo': 8, 'main.lvl': 9, 'main.sub': 10, 'main.noise': 11,
  'main.pw': 12, 'main.osc_lfo': 13, 'main.osc_eg': 14, 'main.dtune': 15, 'main.chord': 16, voice_mode: 17, 'main.lfo_rate': 18,
  'main.lfo_wave': 19, 'main.lfo_delay': 20, 'main.lfo_fade': 21, 'lfo_settings.lfo_1_speed_mode': 22, 'lfo_settings.lfo_1_sync_mode': 23,
  'lfo_2.lfo_rate': 24, 'lfo_2.lfo_wave': 25, 'lfo_2.lfo_delay': 26, 'lfo_2.lfo_fade': 27, 'lfo_settings.lfo_2_speed_mode': 28,
  'lfo_settings.lfo_2_sync_mode': 29, legato: 68, 'main.wave': 70, 'main.reson': 71, 'main.r2': 72, 'main.a2': 73, 'main.cut': 74,
  'reverb.size': 75, 'reverb.decay': 76, 'reverb.filter': 77, 'reverb.mix': 78, 'main.a1': 79, 'main.d1': 80, 'main.hpf': 81,
  'main.s1': 82, 'main.r1': 83, 'main.d2': 84, 'main.s2': 85,
};
// the depth CCs of the selected modulation source (FUN_08034ba4), by slider field; 56-59 come from extra_lfo_2 when
// the source is LFO 2; 60-63 and 86-89 from the source's extra block
const FIRMWARE_DEPTH = {
  wave: 31, lvl: 32, sub: 33, noise: 34, osc_lfo: 35, pw: 36, glide: 37, dtune: 39, chord: 40, osc_eg: 41, cut: 42, reson: 43, cut_eg: 44,
  hpf: 45, track: 46, cut_lfo: 47, a1: 48, d1: 49, s1: 50, r1: 51, a2: 52, d2: 53, s2: 54, r2: 55, lfo_rate: 56, lfo_wave: 57, lfo_delay: 58, lfo_fade: 59,
};

test('Nymphes preset: the protobuf body round trips, 1048 bytes as Dreadbox\'s own frames, optional fields kept', () => {
  assert.equal(N.FIELDS.size, 235);
  assert.equal(N.PRESENT.size, 16, 'the reverb depths of the four sources are optional');
  const d = initPreset();
  assert.equal(N.encodePayload(d).length, 1048, 'a frame of 2109 bytes, as the unit sends');
  assert.equal(N.encodeFrame(d).length, 2109);
  N.setI(d, 'chord_3.semi_2', -7);
  N.setF(d, 'extra_velo.reverb_mix', 0.5);
  const p = N.encodePayload(d);
  assert.equal(p.length, 1048 + 9 + 5, 'a negative int32 takes ten bytes; one optional float five');
  assert.deepEqual(Array.from(N.encodePayload(N.decodePayload(p))), Array.from(p));
  assert.equal(N.getI(N.decodePayload(p), 'chord_3.semi_2'), -7);
  assert.throws(() => N.decodePayload(p.subarray(0, 100)), /missing|ends/);
});

test('Nymphes frame: header, flag / page / bank / preset, CRC-8 (0x31) and nibbles low first', () => {
  const d = initPreset();
  const f = N.encodeFrame(d, { flag: 1, page: 0, bank: 3, preset: 5 });
  assert.deepEqual(Array.from(f.slice(0, 10)), [0xf0, 0x00, 0x21, 0x35, 0x00, 0x06, 1, 0, 3, 5]);
  const payload = N.encodePayload(d);
  assert.equal((f[10] | (f[11] << 4)), N.crc8(payload));
  assert.deepEqual([f[12], f[13]], [payload[0] & 15, payload[0] >> 4], 'low nibble first');
  assert.equal(N.crc8([0x01]), 0x31, 'the table of polynomial 0x31 (0x080A7B88)');
  const back = N.decodeFrame(f);
  assert.deepEqual([back.flag, back.page, back.bank, back.preset, back.crcOk], [1, 0, 3, 5, true]);
  const bad = Uint8Array.from(f); bad[12] ^= 1;
  assert.equal(N.decodeFrame(bad).crcOk, false);
  assert.deepEqual(DUMP_REQUEST, [0xf0, 0x00, 0x21, 0x35, 0x00, 0x06, 0x02, 0xf7], 'the 02 where the flag goes (receiver state 2)');
});

test('Nymphes CCs: every live edit uses the CC the firmware sends for that field', () => {
  for (const [key, cc] of Object.entries(FIRMWARE_CC)) assert.equal(P(key)?.cc, cc, key);
  for (const [src, no] of [['mod_w', 1], ['velo', 2], ['after', 3]]) {
    for (const [f, cc] of Object.entries(FIRMWARE_DEPTH)) {
      assert.deepEqual([P(`${src}.${f}`).cc, P(`${src}.${f}`).src], [cc, no], `${src}.${f}`);
    }
    ['rate', 'wave', 'delay', 'fade'].forEach((x, k) => assert.equal(P(`extra_${src}.lfo_2_${x}`).cc, 60 + k));
    ['size', 'decay', 'filter', 'mix'].forEach((x, k) => assert.equal(P(`extra_${src}.reverb_${x}`).cc, 86 + k));
  }
  // LFO 2: its own four controls are CC 24-27; its depth on LFO 1 is extra_lfo_2 (56-59 with source 0)
  for (const [f, cc] of Object.entries(FIRMWARE_DEPTH)) {
    if (['lfo_rate', 'lfo_wave', 'lfo_delay', 'lfo_fade'].includes(f)) assert.deepEqual([P(`extra_lfo_2.lfo_1_${f.slice(4)}`).cc, P(`extra_lfo_2.lfo_1_${f.slice(4)}`).src], [cc, 0]);
    else assert.deepEqual([P(`lfo_2.${f}`).cc, P(`lfo_2.${f}`).src], [cc, 0], `lfo_2.${f}`);
  }
  const d = initPreset();
  writeParam(d, P('velo.cut'), 90);
  assert.deepEqual(obj.sendParam(P('velo.cut'), 90, d, { channel: 4 }), [[0xb4, 30, 2], [0xb4, 42, 90]], 'the source first, then the depth');
  assert.deepEqual(obj.sendParam(P('main.cut'), 64, d, { channel: 0 }), [0xb0, 74, 64]);
  assert.equal(obj.sendParam(P('chord_2.root'), 62, d, {}).length, 2109, 'a chord has no CC: the whole preset as a load frame');
  // a value set here is what the CC sets on the unit (value / 127)
  writeParam(d, P('main.cut'), 64);
  assert.equal(N.getF(d, 'main.cut'), Math.fround(64 / 127));
  assert.equal(readParam(d, P('main.cut')), 64);
});

test('Nymphes play mode: the preset keeps DUO as 3 and TRI as 4; CC 17 counts as the panel', () => {
  const vm = P('voice_mode');
  assert.deepEqual(vm.options.map(([v]) => v), [0, 1, 2, 4, 3, 5], 'listed in the panel order');
  assert.match(vm.options.find(([v]) => v === 4)[1], /^TRI/);
  assert.deepEqual(obj.sendParam(vm, 4, initPreset(), { channel: 0 }), [0xb0, 17, 3]);
  assert.deepEqual(obj.sendParam(vm, 3, initPreset(), { channel: 0 }), [0xb0, 17, 4]);
  assert.equal(_test.panelMode(5), 5);
});

/** An editor context whose device is the simulator (answers at once; a request may collect several replies). */
function simEditor() {
  const sim = def.simulate();
  const g = new Emitter();
  const toSim = (b) => (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x));
  Object.assign(g, {
    def, sim, objectData: { preset: initPreset() }, slotNames: {}, loadedKeys: new Set(), connected: true, host: { shell: null },
    get ctx() { return { deviceId: 0, channel: 0 }; },
    client: {
      pending: 0, s: { timeout: 1000, minGap: 0 },
      send: async (b) => { toSim(b); }, sendNow: (b) => { toSim(b); },
      request: async (b, opts) => {
        const out = toSim(b);
        if (opts.collect) return { messages: out.filter((r) => opts.collect(null, r)).map((raw) => ({ raw })) };
        const hit = out.find((x) => opts.match(null, x));
        if (!hit) throw new Error('No reply');
        return { raw: hit };
      },
    },
    setBusy() {}, error: (err) => { throw err; },
  });
  return g;
}

test('Nymphes memory: one dump gives all 98 presets (user, then factory); Edit loads one; Store writes a user slot', async () => {
  const g = simEditor();
  const api = objectApi(g, obj);
  const all = await readAll(api);
  assert.equal(all[0].length, 49);
  assert.equal(all[1].length, 49);
  const sim = g.sim.state;
  assert.deepEqual(Array.from(all[1][9]), Array.from(sim.slots[1][9]));
  const d = await obj.slots.fetch(api, 1, 9);
  assert.deepEqual(Array.from(sim.current), Array.from(d), 'Edit: the preset is loaded on the unit (a load frame)');
  assert.equal(obj.slots.names(1)[9], FACTORY_NAMES[9]);
  assert.equal(slotName(9), 'B3');
  assert.equal(obj.slots.names(0), null, 'user presets have no names');
  assert.equal(obj.slots.writable(0), true);
  assert.equal(obj.slots.writable(1), false, 'factory presets are not written from here');
  // Store: a write frame to user G7
  const changed = Uint8Array.from(d);
  writeParam(changed, P('main.cut'), 3);
  g.sim.handle(obj.slots.store(0, 48, {}, changed));
  assert.equal(readParam(sim.slots[0][48], P('main.cut')), 3);
  assert.notEqual(readParam(sim.current, P('main.cut')), 3, 'a write frame does not load (FUN_08033024)');
  // CCs reach the simulator's current sound
  g.sim.handle(Uint8Array.of(0xb0, 30, 3));
  g.sim.handle(Uint8Array.of(0xb0, 44, 77));
  assert.equal(readParam(sim.current, P('after.cut_eg')), 77);
});

test('Nymphes Branch Library: the dump is one entry of 98 presets, each named and recognised', () => {
  const frames = def.simulate().handle(Uint8Array.from(DUMP_REQUEST));
  const items = def.libraryItems(frames);
  assert.equal(items.length, 98);
  assert.deepEqual([items[0].label, items[48].label, items[49].label, items[97].name], ['User A1', 'User G7', 'Factory A1', 'INITIAL (UNISON)']);
  assert.ok(items.every((it) => it.object === 'preset' && it.data.length === N.MODEL_SIZE));
  assert.ok(def.recognise(frames[3]));
  const [step] = fullDumpSteps(def);
  assert.equal(step.expect, 98);
  assert.ok(step.accept(frames[0]) && !step.accept(Uint8Array.of(0xf0, 0x43, 0xf7)));
  assert.deepEqual(Array.from(obj.fromSyx([frames[5]])), Array.from(items[5].data));
  assert.deepEqual(Array.from(obj.receive(frames[7])), Array.from(items[7].data), 'a preset the unit sends on LOAD is taken');
});

test('Nymphes translator: exact within the family, the panel mapped from another synth', () => {
  const d = initPreset();
  writeParam(d, P('mod_w.reson'), 50);
  N.setI(d, 'chord_4.semi_3', 7);
  const c = obj.toCommon(d);
  assert.equal(c.filter.type, 'lpf');
  assert.equal(c.osc[0].wave, 'saw');
  assert.deepEqual(Array.from(obj.fromCommon(c, initPreset()).data), Array.from(d));
  const other = { model: 1, kind: 'patch', osc: [{ wave: 'triangle', level: 0.8 }, { wave: 'square', coarse: -12, level: 0.5 }, { wave: 'saw', coarse: 7 }],
    filter: { type: 'hpf', cutoff: 0.25, resonance: 0.5, env: { attack: 0.1, decay: 0.2, sustain: 0.3, release: 0.4 } },
    amp: { env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } }, voice: { mode: 'unison' }, lfo: [{ wave: 'square', rate: 0.3 }], effects: { delay: { level: 0.5 } } };
  const r = obj.fromCommon(other, initPreset());
  assert.equal(readParam(r.data, P('main.wave')), 127);
  assert.equal(readParam(r.data, P('main.sub')), 64);
  assert.equal(readParam(r.data, P('main.cut')), 32);
  assert.equal(N.getI(r.data, 'voice_mode'), 1);
  assert.equal(Math.floor(N.getF(r.data, 'main.lfo_wave') * 5), 3, 'square: the fourth LFO wave');
  assert.ok(r.report.approximated.some((x) => /hpf/.test(x)));
  assert.ok(r.report.dropped.some((x) => /oscillator/.test(x)) && r.report.dropped.some((x) => /delay/.test(x)));
});

test('Nymphes panel: faders laid out as the panel, SHIFT row above; settings as lists', async () => {
  assert.equal(controlKind(P('main.cut')), 'fader');
  assert.equal(controlKind(P('voice_mode')), 'select');
  const osc = obj.layout.find((l) => l.group === 'Oscillator');
  assert.deepEqual(osc.rows.map((r) => r.label), ['SHIFT', '']);
  assert.deepEqual(osc.rows[0].keys.slice(0, 5), ['main.pw', 'main.glide', 'main.dtune', 'main.chord', 'main.osc_eg']);
  const env = obj.layout.find((l) => l.group === 'Envelope');
  assert.deepEqual(env.rows.map((r) => r.label), ['VCA', 'VCF']);
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const g = new Emitter();
    Object.assign(g, {
      def, entry: { model: 'Nymphes' }, ctx: { deviceId: 0, channel: 0 }, objectData: { preset: initPreset() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
      setBusy() {}, error: (e) => { throw e; }, connected: false,
      client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    });
    const root = document.createElement('div');
    const view = editorView(root, g, { autoFetch: false }, obj);
    await settle(2);
    const faders = root.findAll((e) => e.classList?.contains('fader'));
    assert.equal(faders.length, 28 + 4 + 1, 'the 28 sliders, the reverb and the level');
    const labels = faders.map((f) => f.findAll((e) => e.classList?.contains('f-label'))[0]?.textContent);
    assert.ok(['WAVE', 'LVL', 'PW', 'CUT', 'HPF', 'A', 'RATE', 'FADE', 'SIZE', 'MIX'].every((l) => labels.includes(l)), labels.join(' '));
    view.destroy?.();
  } finally { restore(); }
});

test('Nymphes connection: USB both ways; the 3.5 mm MIDI IN cannot answer', () => {
  assert.ok(_test.link({ output: 'Nymphes' }).can.includes('reply'));
  const din = _test.link({ output: 'MIDI (OCTA-CAPTURE)' });
  assert.ok(!din.can.includes('reply') && din.can.includes('cc'));
  assert.equal(obj.slots.needs, 'reply');
});

test('Nymphes: Play and Edit select the preset: CC 0 the page, then the program (all 98)', async () => {
  const g = simEditor(), st = g.sim.state;
  assert.deepEqual(obj.slots.recall(1, 9, { channel: 2 }), [[0xb2, 0, 1], [0xc2, 9]]);
  for (const b of [0, 1]) for (let i = 0; i < 49; i++) { for (const m of obj.slots.recall(b, i, g.ctx)) g.sim.handle(m); assert.deepEqual(st.selected, [b, i]); }
  await obj.slots.fetch(objectApi(g, obj), 0, 12);
  assert.deepEqual(st.selected, [0, 12]);
  assert.match(obj.slots.note(0), /^User presets have no names/);
  assert.match(obj.note, /CC In to On/);
  assert.equal(def.unitSetup[0].name, 'CC In'); assert.equal(def.unitSetup[0].required, true);
});

test('Nymphes device tests: the dump with its count, and what to check when nothing answers', async () => {
  const { TEST_TIMES } = await import('../js/devices/defs/dreadbox-tests.js'); Object.assign(TEST_TIMES, { note: 0, gap: 0, knob: 5, step: 1 });
  assert.deepEqual(def.selfTests.map((x) => [x.key, x.writes]), [['dump', false], ['note', false], ['knob', false], ['cutoff', true], ['program', true], ['load', true]]);
  assert.ok(def.selfTests.every((x) => !x.writes || x.effect));
  const g = simEditor(); g.transport = new Emitter();
  const run = (key, yes = true) => def.selfTests.find((x) => x.key === key).run({ g, ctx: g.ctx, api: objectApi(g, obj), stop: () => false, ask: async () => yes });
  const all = await run('dump'); assert.equal(all.status, 'pass'); assert.equal(all.data.presets, 98);
  const p = g.client.request; g.client.request = async () => { throw new Error('No reply'); };
  assert.match((await run('dump')).detail, /USB cable.*firmware 2\.1/); g.client.request = p;
  assert.match((await run('cutoff', false)).detail, /MENU, 7.*LFO RATE/);
  assert.equal((await run('load')).status, 'pass');
  assert.deepEqual(Array.from(g.sim.state.current), Array.from(initPreset()));
});
