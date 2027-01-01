// Dreadbox Typhon (js/devices/defs/dreadbox-typhon*.js): the preset frame and its protobuf body against the 4.2.1
// firmware's nanopb descriptors, the CCs of the 4.2.1 CC list, the simulator as the unit (request, import), the
// slots, the complete dump, the Branch Library, the translator and the panel (knobs and faders). The firmware's
// pb_decode and pb_encode run against the editor's presets in tools/dreadbox/typhon_check.py (re/typhon).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../js/devices/defs/dreadbox-typhon-preset.js';
import def, { initPreset, FACTORY_NAMES, slotName, _test } from '../js/devices/defs/dreadbox-typhon.js';
import { readParam, writeParam, controlKind } from '../js/core/model/memmap.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, settle } from './helpers/fakedom.js';

const obj = def.objects[0];
const P = (key) => obj.params.find((p) => p.key === key);

// the 4.2.1 firmware's descriptors (tools/dreadbox/typhon_desc.py on typhon1.syx): message -> field count
const FIRMWARE_FIELDS = { '': 22, vca_eg: 5, modulator1: 23, 'modulator1.destination_inputs': 13, mod_wheel: 1, 'mod_wheel.destination_levels': 40,
  key_track: 2, 'key_track.old_destination_levels': 9, pitch_wheel: 1, fx1: 12, fx2: 21, fx3: 26, sequencer: 14, settings: 5, vcos: 3, vcf: 2 };

// the 4.2.1 CC list (MENU 7, CC LIST): CC -> preset field
const CC_LIST = {
  4: 'settings.input_ffm', 5: 'settings.input_glide', 6: 'vcf.input_envelope_level', 7: 'settings.input_vca_level',
  8: 'vcf_eg.input_attack', 9: 'vcf_eg.input_decay', 10: 'vcf_eg.input_sustain', 11: 'vcf_eg.input_release', 12: 'vcf_eg.input_time',
  16: 'modulator1.mode', 17: 'modulator1.destination_inputs.vco_pitch', 29: 'modulator1.destination_inputs.custom3',
  34: 'modulator2.mode', 35: 'modulator2.destination_inputs.vco_pitch', 47: 'modulator2.destination_inputs.custom3',
  51: 'modulator3.mode', 52: 'modulator3.destination_inputs.vco_pitch', 63: 'modulator3.destination_inputs.custom2', 65: 'modulator3.destination_inputs.custom3',
  67: 'glide_mode', 68: 'legato', 70: 'vcos.input_waveform', 71: 'vcos.input_resonance', 72: 'vca_eg.input_release', 73: 'vca_eg.input_attack',
  74: 'vcf.input_cutoff', 75: 'settings.input_filter_key_track', 76: 'settings.input_vco_levels', 77: 'vcos.input_offset', 78: 'vca_eg.input_time',
  79: 'vca_eg.input_sustain', 80: 'vca_eg.input_decay', 81: 'fx1.input_cut', 82: 'fx1.input_res', 85: 'fx1.input_mix', 86: 'fx1.algorithm',
  91: 'fx2.input_mix', 92: 'fx2.type', 97: 'fx3.input_mix', 98: 'fx3.type', 100: 'sequencer.input_divisions',
  101: 'sequencer.input_probability', 102: 'sequencer.input_swing',
};

test('Typhon preset: the schema is the firmware\'s (22 fields; 64 step levels and notes; a 20-byte name)', () => {
  const count = (fields) => fields.length;
  const find = (path) => path.split('.').filter(Boolean).reduce((fs, n) => fs.find((f) => f[1] === n)[3], T.PRESET);
  for (const [path, n] of Object.entries(FIRMWARE_FIELDS)) assert.equal(count(path ? find(path) : T.PRESET), n, path || 'Preset');
  assert.equal(T.MAX_REPEATED, 64);
  assert.equal(T.NAME_SIZE, 20);
  assert.equal(T.MODEL_SIZE, 4134);
});

test('Typhon preset: protobuf in tag order, packed step levels, defaults for absent fields, exact round trip', () => {
  const d = T.emptyModel(17);
  T.setName(d, 'INITIAL');
  assert.deepEqual(Array.from(T.encodePayload(d)), [0x08, 17, 0x12, 7, ...Buffer.from('INITIAL')], 'only the id and the name');
  assert.equal(T.get(d, 'fx2.input_phaser_feedback'), 1, 'proto default');
  assert.equal(T.get(d, 'modulator1.custom1_destination'), 6, 'proto default vcf_lp_res');
  assert.equal(T.has(d, 'fx2.input_phaser_feedback'), false);
  T.set(d, 'modulator2.step_sequencer_levels[2]', 0.5);
  T.set(d, 'pitch_wheel.semitones', -2);
  T.set(d, 'sequencer.note_settings[1].semitone_index', 4);
  const p = T.encodePayload(d);
  // modulator2 (tag 6): { tag 15 packed: 3 floats }
  const at = p.indexOf(0x32);
  assert.deepEqual(Array.from(p.slice(at, at + 4)), [0x32, 14, 0x7a, 12], 'step levels packed (wire type 2)');
  assert.deepEqual(Array.from(T.encodePayload(T.decodePayload(p))), Array.from(p));
  const back = T.decodePayload(p);
  assert.equal(T.get(back, 'pitch_wheel.semitones'), -2);
  assert.equal(T.count(back, 'modulator2.step_sequencer_levels'), 3);
  assert.equal(T.count(back, 'sequencer.note_settings'), 2);
  // an unpacked repeated float (protobuf allows it) is read as well
  const unpacked = T.decodePayload([0x08, 1, 0x2a, 5, 0x7d, 0, 0, 0x80, 0x3f]);
  assert.equal(T.get(unpacked, 'modulator1.step_sequencer_levels[0]'), 1);
  assert.throws(() => T.decodePayload(p.subarray(0, p.length - 3)), /ends|past/);
});

test('Typhon import rules: the unit takes complete presets only (FUN_0804f3ec); new presets and Store are complete', () => {
  const empty = T.emptyModel(3);
  assert.ok(T.importIssues(empty).length > 100);
  const d = initPreset(3);
  assert.deepEqual(T.importIssues(d), []);
  assert.equal(T.count(d, 'modulator1.step_sequencer_levels'), 32);
  assert.equal(T.count(d, 'sequencer.note_settings'), 32);
  assert.equal(T.has(d, 'modulator1.input_lfo_rate_old'), false, "old fields left out, as the unit's own presets");
  const n = T.encodePayload(d).length;
  assert.ok(n * 2 + 8 > 1600 && n * 2 + 8 < 15000, "the size Dreadbox's preset manager expects of a preset file");
  // an older preset: the old key track list and an old LFO rate are carried into the current fields
  const old = T.emptyModel(9);
  T.set(old, 'key_track.old_destination_levels.cut_level', 0.75);
  T.set(old, 'modulator2.input_lfo_rate_old', 0.25);
  const c = T.complete(old);
  assert.deepEqual(T.importIssues(c), []);
  assert.equal(T.get(c, 'key_track.destination_levels.vcf_lp_cut'), 0.75);
  assert.equal(T.has(c, 'key_track.old_destination_levels.cut_level'), false, 'both lists together are refused');
  // the old key track list with the new one is refused
  const both = initPreset(1);
  T.set(both, 'key_track.old_destination_levels.cut_level', 0.5);
  assert.ok(T.importIssues(both).some((x) => /old_destination_levels/.test(x)));
  // Store completes a preset the unit would refuse; the simulator refuses it as the unit does
  const sim = def.simulate();
  assert.deepEqual(sim.handle(T.encodeFrame(empty)), [[0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x0d, 0xf7]]);
  assert.deepEqual(sim.handle(obj.slots.store(0, 3, {}, empty)), [[0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x0c, 0xf7]]);
});

test('Typhon frame: header, 0A / 0B, nibbles low first; the request carries the slot as four nibbles', () => {
  const d = initPreset(200);
  const f = T.encodeFrame(d);
  assert.deepEqual(Array.from(f.slice(0, 9)), [0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x0b, 0x08 & 15, 0x08 >> 4]);
  assert.equal(T.frameSlot(f), 200);
  assert.deepEqual(T.requestFrame(200), [0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x08, 8, 12, 0, 0, 0xf7], 'as Dreadbox\'s preset manager sends');
  const back = T.decodeFrame(f);
  assert.equal(back.cmd, 0x0b);
  assert.deepEqual(Array.from(back.data), Array.from(d));
  assert.equal(T.replyOf([0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x0c, 0xf7]), 0x0c);
  assert.equal(slotName(0), 'A1');
  assert.equal(slotName(255), 'D64');
  assert.deepEqual([FACTORY_NAMES[0], FACTORY_NAMES[128], FACTORY_NAMES[255]], ['ATHENA', 'EXT IN', 'SEE-YOU']);
});

test('Typhon CCs: every live edit uses the 4.2.1 CC list', () => {
  for (const [cc, key] of Object.entries(CC_LIST)) assert.equal(P(key)?.cc, Number(cc), key);
  // the three modulator parameters: CC 13-15 / 30, 31, 33 / 48-50 for the mode's three sliders
  assert.deepEqual(['input_lfo_rate', 'input_lfo_wave', 'input_lfo_fade'].map((x) => P(`modulator2.${x}`).cc), [30, 31, 33]);
  assert.deepEqual(['input_envelope_attack', 'input_random_lag', 'input_step_sequencer_level'].map((x, k) => P(`modulator3.${x}`).cc), [48, 49, 50]);
  const d = initPreset();
  writeParam(d, P('vcf.input_cutoff'), 64);
  assert.equal(T.get(d, 'vcf.input_cutoff'), Math.fround(64 / 127));
  assert.deepEqual(obj.sendParam(P('vcf.input_cutoff'), 64, d, { channel: 2 }), [0xb2, 74, 64]);
  assert.equal(obj.sendParam(P('modulator1.custom2_destination'), 9, d, {}), null, 'no CC: goes with the whole preset');
  assert.equal(P('sequencer.step_count').cc, undefined, 'CC 99 moves the LENG slider, not a length');
  // the switch values of the CC handler FUN_0805114c: modes 0 LFO, 1 ENV, 2 RANDOM, 3 STEP; FX1 0 hard clip ... 5 bit crusher
  const mode = P('modulator1.mode');
  assert.deepEqual(mode.options.map(([v, t]) => [mode.ccValue(v), t]), [[0, 'LFO'], [1, 'ENV'], [2, 'RANDOM'], [3, 'STEP']]);
  assert.deepEqual(obj.sendParam(mode, 0, d, { channel: 0 }), [0xb0, 16, 1], 'ENV (preset 0) is CC value 1');
  const fx1 = P('fx1.algorithm');
  assert.deepEqual(fx1.options.map(([v]) => fx1.ccValue(v)), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(fx1.options.map(([, t]) => t), ['HARD CLIP', 'FOLDBACK', 'S-CURVE', 'TRIANGLE CLIP', 'SHRED', 'BIT CRUSHER']);
  assert.deepEqual(obj.sendParam(P('fx3.type'), 4, d, { channel: 0 }), [0xb0, 98, 4]);
  assert.deepEqual(obj.sendParam(P('legato'), 1, d, { channel: 0 }), [0xb0, 68, 127], 'on above 63');
  // the CC numbers are unique (13-15 etc. are shared only by the modes' sliders of one modulator, and FX type pages)
  const owners = new Map();
  for (const p of obj.params) if (p.cc != null && !p.dynamic) { assert.ok(!owners.has(p.cc), `CC ${p.cc}: ${owners.get(p.cc)} and ${p.key}`); owners.set(p.cc, p.key); }
});

test('Typhon preset: every stored field is a named parameter', () => {
  const keys = new Set(obj.params.map((p) => p.key));
  // the firmware's arrays hold 64 step levels and notes; the unit stores and sends exactly 32 (its import refuses others)
  const beyond = (k) => { const m = k.match(/\[(\d+)\]/); return m && +m[1] >= T.STEPS; };
  const unnamed = [...T.FIELDS.keys()].filter((k) => !keys.has(k) && !beyond(k) && !['name', 'fx1.type', 'fx1.distortion_type'].includes(k));
  assert.deepEqual(unnamed, [], 'the name is the name box; FX1 type and distortion type are the TYPE list');
  assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length, 'no key twice');
});

test('Typhon modulators: the mode shows its three sliders; custom targets name the next modulator', () => {
  const d = initPreset();
  T.set(d, 'modulator2.mode', 1);
  assert.equal(P('modulator2.input_lfo_rate').dynamic(d).hidden, false);
  assert.equal(P('modulator2.input_envelope_attack').dynamic(d).hidden, true);
  const t1 = _test.customTargets(1), t3 = _test.customTargets(3);
  assert.equal(t1.length, 32);
  assert.deepEqual(t1.map(([v]) => v).sort((a, b) => a - b), Array.from({ length: 32 }, (_, i) => i + 1), 'every ModulatorDestination value once');
  assert.equal(t1.find(([v]) => v === 18)[1], 'M2 CUST1 LVL - M21');
  assert.equal(t3.find(([v]) => v === 21)[1], 'M1 RATE - M1R');
  // each modulator's step grid edits its own 32 levels (a pattern is handed every parameter of the object)
  for (const m of [1, 2, 3]) {
    const lanes = obj.groupInfo[`M${m} step levels`].pattern({ data: d, params: obj.params }).lanes;
    assert.deepEqual([lanes[0].steps.length, lanes[0].steps[0].key], [32, `modulator${m}.step_sequencer_levels[0]`]);
  }
  // FX1: five distortions and the bit crusher in two preset fields
  const fx1 = P('fx1.algorithm');
  writeParam(d, fx1, 5);
  assert.deepEqual([T.get(d, 'fx1.type'), readParam(d, fx1)], [1, 5]);
  writeParam(d, fx1, 2);
  assert.deepEqual([T.get(d, 'fx1.type'), T.get(d, 'fx1.distortion_type')], [0, 2]);
});

/** An editor context whose device is the simulator. */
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
        const hit = toSim(b).find((x) => opts.match(null, x));
        if (!hit) throw new Error('No reply');
        return { raw: hit };
      },
    },
    setBusy() {}, error: (err) => { throw err; },
  });
  return g;
}

test('Typhon memory: Edit reads a slot (08 / 0A); Store writes it (0B with the slot as id); the unit answers 0C', async () => {
  const g = simEditor();
  const api = objectApi(g, obj);
  const d = await obj.slots.fetch(api, 1, 4);
  assert.equal(obj.slots.name(d), FACTORY_NAMES[68]);
  assert.equal(T.get(d, 'id'), 68);
  const changed = Uint8Array.from(d);
  writeParam(changed, P('vcf.input_cutoff'), 3);
  const reply = g.sim.handle(obj.slots.store(3, 63, {}, changed));
  assert.deepEqual(reply[0], [0xf0, 0x00, 0x21, 0x35, 0x00, 0x04, 0x0c, 0xf7]);
  assert.equal(readParam(g.sim.state.slots[255], P('vcf.input_cutoff')), 3);
  assert.equal(T.get(g.sim.state.slots[255], 'id'), 255, 'the slot comes from the store, not from where the preset was read');
  assert.equal(obj.slots.writable(0), true);
});

test('Typhon complete dump: 256 requests, one per slot, in four bank entries; each reply recognised and named', () => {
  const steps = fullDumpSteps(def);
  assert.equal(steps.length, 256);
  assert.deepEqual([steps[0].entry, steps[64].entry, steps[1].entry], ['Bank A', 'Bank B', 'Bank A']);
  const sim = def.simulate();
  const r = sim.handle(Uint8Array.from(steps[70].bytes()));
  assert.ok(steps[70].accept(r[0]) && !steps[71].accept(r[0]), 'a reply belongs to its own slot');
  const items = def.libraryItems(r);
  assert.deepEqual([items[0].label, items[0].name, items[0].object], ['B7', FACTORY_NAMES[70], 'preset']);
  assert.ok(def.recognise(r[0]));
  assert.match(def.describe(r[0]), /B7/);
  assert.deepEqual(Array.from(obj.fromSyx(r)), Array.from(items[0].data));
});

test('Typhon translator: exact within the family, the main sections mapped from another synth', () => {
  const d = initPreset();
  writeParam(d, P('vcf.input_cutoff'), 50);
  T.set(d, 'sequencer.note_settings[3].gate', 0.25);
  const c = obj.toCommon(d);
  assert.equal(c.filter.type, 'lpf');
  assert.deepEqual(Array.from(obj.fromCommon(c, initPreset()).data), Array.from(d));
  const other = { model: 1, kind: 'patch', name: 'Brass 1', osc: [{ wave: 'saw', level: 0.8 }, { wave: 'noise' }],
    filter: { type: 'hpf', cutoff: 0.25, resonance: 0.5, env: { attack: 0.1, decay: 0.2, sustain: 0.3, release: 0.4 } },
    amp: { env: { attack: 0, decay: 0.5, sustain: 1, release: 0.2 } }, voice: { mode: 'poly' }, lfo: [{ wave: 'square', rate: 0.3 }],
    effects: { delay: { level: 0.5, time: 0.4 }, reverb: { level: 0.3 } } };
  const r = obj.fromCommon(other, initPreset());
  assert.equal(T.getName(r.data), 'BRASS 1');
  assert.equal(readParam(r.data, P('vcf.input_cutoff')), 32);
  assert.equal(T.get(r.data, 'modulator1.mode'), 1);
  assert.equal(T.get(r.data, 'fx3.type'), 2, 'the reverb takes FX3');
  assert.ok(r.report.approximated.some((x) => /hpf/.test(x)) && r.report.approximated.some((x) => /mono/.test(x)));
  assert.ok(r.report.dropped.some((x) => /noise/.test(x)) && r.report.dropped.some((x) => /delay/.test(x)));
});

test('Typhon panel: knobs on the left, the sliders as faders, lists for modes and types', async () => {
  assert.equal(controlKind(P('vcf.input_cutoff')), 'knob');
  assert.equal(controlKind(P('vcf_eg.input_attack')), 'fader');
  assert.equal(controlKind(P('fx3.type')), 'select');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const g = new Emitter();
    Object.assign(g, {
      def, entry: { model: 'Typhon' }, ctx: { deviceId: 0, channel: 0 }, objectData: { preset: initPreset() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
      setBusy() {}, error: (e) => { throw e; }, connected: false,
      client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    });
    const root = document.createElement('div');
    const view = editorView(root, g, { autoFetch: false }, obj);
    await settle(2);
    const faders = root.findAll((e) => e.classList?.contains('fader'));
    const knobs = root.findAll((e) => e.classList?.contains('knob'));
    assert.equal(faders.length, 8 + 5, 'both envelopes and the SET page');
    assert.ok(knobs.length >= 7, 'the seven stored knobs');
    view.destroy?.();
  } finally { restore(); }
});

test('Typhon connection: USB and DIN both answer', () => {
  assert.ok(_test.link({ output: 'Typhon' }).can.includes('reply'));
  assert.ok(_test.link({ output: 'MIDI (OCTA-CAPTURE)' }).can.includes('reply'));
  assert.equal(obj.slots.needs, 'reply');
});

test('Typhon: Edit and Play select the preset on the unit: CC 0 the bank, then the program (all 256)', async () => {
  const g = simEditor(), api = objectApi(g, obj), st = g.sim.state;
  assert.deepEqual(obj.slots.recall(2, 5, { channel: 3 }), [[0xb3, 0, 2], [0xc3, 5]]);
  const seen = new Set();
  for (let b = 0; b < 4; b++) for (let i = 0; i < 64; i++) { for (const m of obj.slots.recall(b, i, g.ctx)) g.sim.handle(m); seen.add(st.selected); assert.equal(st.selected, b * 64 + i); }
  assert.equal(seen.size, 256);
  await obj.slots.fetch(api, 1, 7);
  assert.equal(st.selected, 71, 'Edit: the unit goes to the preset');
  await obj.slots.fetchName(api, 3, 1);
  assert.equal(st.selected, 71, 'reading names does not');
  g.sim.handle([0xc0, 64]);
  assert.equal(st.selected, 71, 'a program above 63 is ignored');
});

test('Typhon device tests: a double read, and the questions to the person', async () => {
  const { TEST_TIMES } = await import('../js/devices/defs/dreadbox-tests.js'); Object.assign(TEST_TIMES, { note: 0, gap: 0, knob: 5, step: 1 });
  assert.deepEqual(def.selfTests.map((x) => [x.key, x.writes, !!x.effect]), [['read', false, false], ['note', false, false], ['knob', false, false], ['cutoff', true, true], ['program', true, true]]);
  const g = simEditor(); g.transport = new Emitter();
  const run = (key, yes = true) => def.selfTests.find((x) => x.key === key).run({ g, ctx: g.ctx, api: objectApi(g, obj), stop: () => false, ask: async () => yes });
  assert.match((await run('read')).detail, /read twice, the same.*in range/);
  assert.equal((await run('program')).status, 'pass'); assert.equal(g.sim.state.selected, 1);
  assert.match((await run('program', false)).detail, /PC IN ENABLED/);
  assert.match((await run('cutoff', false)).detail, /CC IN ENABLED/);
  assert.match((await run('knob')).detail, /CC OUT ENABLED/);
});
