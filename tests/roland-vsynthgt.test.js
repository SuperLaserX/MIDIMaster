// Roland V-Synth GT, OS 2.00: the map, the pages, the lists, files, translators, the Generator and the demo unit. What the
// unit's own OS does with these messages is in tests/roland-vsynthgt-emu.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, { _test } from '../js/devices/defs/roland-vsynthgt.js';
import * as C from '../js/devices/defs/roland-vsynthgt-core.js';
import { edit } from '../js/devices/defs/roland-vsynthgt-ui.js';
import { initTone, initPatch, setName } from '../js/devices/defs/roland-vsynthgt-init.js';
import { TONE_FILE, PATCH_FILE, readFile, writeFile, fileName } from '../js/devices/defs/roland-vsynthgt-files.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { getDevice, loadDef } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';

const [system, patch, tone] = def.objects;
const { toneBuilt, patchBuilt, sysBuilt } = C;
const ctx = (names = {}) => ({ deviceId: 0x10, names, loaded: new Set(['system', 'patch', 'tone']), data: {} });
const bytes = (msgs) => msgs.map((m) => Uint8Array.from(m));
const place = (m) => C.placeOf(addrToInt(parseDt1(Uint8Array.from(m), C.MODEL).addr));

test('V-Synth GT: registered, a virtual analog synthesizer', async () => {
  assert.equal(await loadDef('roland-vsynth-gt'), def);
  assert.equal(getDevice('roland-vsynth-gt').model, 'V-Synth GT');
  assert.equal(deviceFamily(getDevice('roland-vsynth-gt')), 'va');
  assert.deepEqual(def.objects.map((o) => o.key), ['system', 'patch', 'tone']);
  assert.equal(def.describeIdentity([0xf0, 0x7e, 0x10, 0x06, 0x02, ..._test.IDENTITY, 0xf7]), 'V-Synth GT');
  assert.equal(def.describeIdentity([0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x53, 0x01, 0, 0, 0, 1, 0, 0, 0xf7]), null);
});

test('V-Synth GT: every parameter shows once, in a section of its page; what the OS does not use is hidden', () => {
  for (const o of def.objects) {
    const keys = new Set(o.params.map((p) => p.key)), sections = new Set(o.sections.map((s) => s.key));
    assert.equal(keys.size, o.params.length, `${o.key}: keys`);
    for (const p of o.params) {
      assert.ok(sections.has(p.section), `${p.key} in section ${p.section}`);
      assert.ok(p.unused ? p.hidden : true, p.key);
      assert.ok(typeof p.send === 'function', `${p.key} sends`);
      if (!p.hidden) assert.ok(!/reserved|dummy|not used/i.test(p.label), p.label);
    }
  }
  // every byte belongs to a parameter, but byte 121 of the zones' structure blocks: the OS's table has no name for it
  for (const built of [toneBuilt, patchBuilt, sysBuilt]) {
    const have = new Uint8Array(built.size);
    for (const p of built.params) if (!p.get) have.fill(1, p.offset, p.offset + (p.nibbles || 1));
    assert.deepEqual([...have.keys()].filter((i) => !have[i]), built === toneBuilt ? Array.from({ length: 16 }, (_, z) => toneBuilt.parts.find((p) => p.key === `t${z}`).offset + 121) : []);
  }
});

test('V-Synth GT: a whole send stays in the temporary memory; one DT1 a block, none too long', () => {
  for (const [o, built] of [[patch, patchBuilt], [tone, toneBuilt]]) {
    assert.equal(o.sendAll.memory, false);
    for (const part of [0, 1]) {
      edit.part = part;
      const msgs = o.sendAll.build(o.init(), ctx());
      assert.equal(msgs.length, built.parts.length);
      for (const m of msgs) { const w = place(m); assert.ok(w.temp && w.kind === o.key && (o !== tone || w.n === part)); assert.ok(m.length <= 0x200); }
      assert.deepEqual(o.fromSyx(bytes(msgs)), o.init());
    }
    const n = o === tone ? 895 : 511, stored = o.slots.store(n >> 7, n & 127, ctx(), o.init());
    for (const m of stored) assert.deepEqual([place(m).kind, place(m).n, !!place(m).temp], [o.key, n, false]);
    assert.deepEqual(o.fromSyx(bytes(stored)), o.init());
  }
  edit.part = 0;
  const sys = system.sendAll.build(system.init(), ctx());
  assert.deepEqual(sys.map((m) => addrToInt(parseDt1(Uint8Array.from(m), C.MODEL).addr)), [C.SETUP + 3, C.SYSTEM, C.SYSTEM + 0x2000], 'not the patch number');
});

test('V-Synth GT: patch and tone numbers as lists of names', () => {
  const c = ctx({ patch: new Map([['3:127', 'Last patch']]), tone: new Map([['1:2', 'A tone  ']]) });
  const pick = system.params.find((p) => p.key === 's0_patch'), s = system.init();
  assert.equal(pick.options.length, 512);
  assert.equal(pick.dynamic(s, c).options.at(-1)[1], '512 Last patch');
  writeParam(s, pick, pick.options[511][0]);
  assert.deepEqual(Array.from(parseDt1(Uint8Array.from(pick.send(0, c, s)), C.MODEL).data), [87, 3, 127]);
  assert.equal(pick.after(s, 0, c), null);
  assert.deepEqual([...c.loaded], ['system'], 'the patch and tone are read again');
  const list = patch.params.find((p) => p.key === 'p1_tone'), d = patch.init();
  assert.equal(list.options.length, 896);
  writeParam(d, list, list.options[130][0]);
  assert.match(list.dynamic(d, c).options[130][1], /^131 A tone/);
  const m = parseDt1(Uint8Array.from(list.send(0, c, d)), C.MODEL);
  assert.deepEqual([addrToInt(m.addr), ...m.data], [C.TEMP_PATCH + patchBuilt.parts.find((p) => p.key === 'p1').at + 1, 87, 1, 2]);
  assert.deepEqual(system.params.filter((p) => /Bank Select (M|L)SB|Program Number/.test(p.name)).map((p) => !!p.hidden), [true, true, true]);
});

test('V-Synth GT: a new effect type brings its own values; only its parameters show', () => {
  const d = tone.init(), type = tone.params.find((p) => p.name === 'T-FX Type'), block = C.TONE_SLOTS.find((b) => b.key === 'm');
  writeParam(d, type, 10);
  const shown = block.slots.filter((p) => !p.dynamic(d).hidden);
  assert.ok(shown.length > 3 && shown.length < 32);
  assert.ok(shown.every((p) => !/:/.test(p.dynamic(d).label) && readParam(d, p) === p.dynamic(d).default));
  const msgs = type.send(10, ctx(), d);
  assert.equal(msgs.length, 1);
  const p = parseDt1(Uint8Array.from(msgs[0]), C.MODEL);
  assert.deepEqual(Array.from(p.data), Array.from(d.slice(type.offset, type.offset + p.data.length)));
  assert.equal(type.offset + p.data.length, block.slots.at(-1).offset + 4);
  // with the sound before given (the Generator's morph), a value is sent on its own
  assert.ok(type.send(10, ctx(), d, tone.init()));
});

test('V-Synth GT: AP-Synthesis as the unit shows it, a source waveform and a phrase model', () => {
  const [wave, model] = ['ap_wave', 'ap_model'].map((k) => tone.params.find((p) => p.key === k)), d = tone.init();
  assert.deepEqual([wave.get(d), model.get(d)], [1, 1]);
  writeParam(d, wave, 19);
  assert.equal(C.AP_WAVES[19], 'Violin');
  assert.deepEqual(model.dynamic(d).options, [[1, 'Sax'], [2, 'Erhu'], [4, 'Violin']]);
  assert.equal(model.get(d), 1, 'the model stays where the waveform has it');
  writeParam(d, model, 4);
  writeParam(d, model, 3);
  assert.equal(model.get(d), 4, 'a pair the unit does not have is not made');
  writeParam(d, wave, 0);
  assert.deepEqual([wave.get(d), model.get(d)], [0, 0]);
  const numbers = C.AP_NUMBER.flat().filter(Boolean);
  assert.equal(new Set(numbers).size, numbers.length);
  // controller targets only for the models that have them
  const target = (l) => tone.params.find((p) => p.section === 'aps' && p.label === `${l} Source`);
  writeParam(d, wave, 19);
  assert.equal(target('Pizzicato').dynamic(d).hidden, false);
  assert.equal(target('Fade 1').dynamic(d).hidden, true);
});

test('V-Synth GT: the factory waves by name, other numbers as user samples', () => {
  const w = tone.params.find((p) => p.key.startsWith('t0_') && p.name === 'OSC 1 Wave Number'), d = tone.init();
  writeParam(d, tone.params.find((p) => p.key.startsWith('t0_') && p.name === 'OSC 1 Type'), 1);
  const { options } = w.dynamic(d, ctx());
  assert.equal(options.length, 1000);
  assert.match(options[1][1], /^001 \S/);
  assert.match(options[313][1], /user sample/);
});

test('V-Synth GT: .p00 and .d00 files', () => {
  for (const [F, o, name] of [[TONE_FILE, tone, '007 A_B.p00'], [PATCH_FILE, patch, '007 A_B.d00']]) {
    const d = setName(o.init(), 'A/B');
    const file = writeFile(F, d);
    assert.equal(file.length, F === TONE_FILE ? 5560 : 714);
    assert.deepEqual(readFile(F, file), d);
    assert.equal(fileName(F, 7, o.name(d)), name);
    const [item] = def.readFile(`x/${name}`, file);
    assert.deepEqual([item.object, item.label], [o.key, '007 A_B']);
    assert.equal(def.readFile(name, file.slice(0, 200)), null);
  }
});

test('V-Synth GT: tones and patches to the shared models and back', () => {
  const c = tone.toCommon(tone.init());
  assert.equal(c.extra.model, 'roland-vsynth-gt');
  assert.equal(c.osc[0].on, true);
  assert.equal(c.filter?.type, 'lpf', 'COSM 1 is a TVF');
  const jp = { ...c, extra: undefined, osc: [{ on: true, wave: 'square', coarse: 0, level: 1, pulseWidth: 0.3 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.4 }, effects: { modulation: { type: 'FLANGER', level: 0.5 } } };
  const { data, report } = tone.fromCommon(jp, tone.init());
  const at = (k, n) => readParam(data, C.pOf(toneBuilt, k, n));
  assert.ok(report.mapped.length > 10);
  const again = tone.toCommon(data);
  assert.deepEqual([again.osc[0].wave, again.filter.type, again.filter.slope, again.effects.modulation.type], ['square', 'hpf', 12, 'FLANGER']);
  assert.ok(Math.abs(again.filter.cutoff - 0.5) < 0.02);
  assert.deepEqual([at('sw', 'AP-Synthesis Switch'), at('sw', 'Vocal Designer Switch')], [0, 0]);
  // a patch: its own bytes come back; another model's performance fills the two parts
  const p = setName(initPatch(), 'Layered'), own = patch.fromCommon(patch.toCommon(p), patch.init());
  assert.deepEqual(own.data, p);
  const other = patch.fromCommon({ kind: 'performance', name: 'Two', parts: [{ on: true, level: 0.5, pan: -1, low: 0, high: 59, channel: 0 }, { on: true, level: 1, pan: 0, low: 60, high: 127, channel: 1 }, { on: true }] }, patch.init());
  const back = patch.toCommon(other.data);
  assert.equal(back.name, 'Two');
  assert.deepEqual(back.parts.map((x) => [x.on, x.low, x.high, Math.round(x.pan)]), [[true, 0, 59, -1], [true, 60, 127, 0]]);
  assert.equal(other.report.dropped.length, 2);
  for (const id of ['bass', 'soft-pad', 'drums']) { const d = tone.init(); tone.setCategory(d, id); assert.equal(tone.category(d), id); }
});

test('V-Synth GT: the demo unit: selecting, storing, reading every dump', async () => {
  const sim = def.simulate(), told = (m) => sim.handle(Uint8Array.from(m)) || [];
  const read = (obj, built, base) => { const msgs = told(C.rq(0x10, base, C.SPAN)); assert.equal(msgs.length, built.parts.length); return obj.fromSyx(bytes(msgs)); };
  told(patch.slots.recall(0, 2, ctx()));
  assert.equal(patch.name(read(patch, patchBuilt, C.TEMP_PATCH)).trim(), 'Demo 3');
  assert.equal(tone.name(read(tone, toneBuilt, C.tempTone(0))).trim(), 'Demo tone 3');
  edit.part = 1; told(tone.slots.recall(0, 6, ctx())); edit.part = 0;
  assert.equal(tone.name(read(tone, toneBuilt, C.tempTone(1))).trim(), 'Demo tone 7');
  assert.equal(def.fullDump.every((l) => def.requests.some((r) => r.label === l)), true);
  const want = { System: 3, 'Temporary patch': 22, 'Temporary tones': 212 };
  for (const r of def.requests) {
    if (/^User tones/.test(r.label) && r.label !== 'User tones 769-896') continue;
    const made = r.bytes(ctx()), msgs = Array.isArray(made[0]) ? made : [made], got = msgs.flatMap(told);
    assert.equal(got.length, want[r.label] ?? (/names/.test(r.label) ? 128 : /tones/.test(r.label) ? 128 * 106 : 128 * 22), r.label);
    if (/^User patches 1-|^User patches 001/.test(r.label)) {
      const items = def.libraryItems(bytes(got));
      assert.deepEqual([items.length, items[0].label, items[0].object, items[0].name.trim()], [128, 'User patch 001', 'patch', 'Demo 1']);
    }
  }
  assert.deepEqual(told([0xf0, 0x41, 0x11, 0, 0, 0x21, 0x11, 0x30, 0, 0, 0, 0, 0, 0, 1, 0x4f, 0xf7]), [], 'another Device ID');
  assert.equal(sim.handle(Uint8Array.from([0x90, 60, 100])), null);
});

test('V-Synth GT: changes made on the unit arrive in the page they belong to', () => {
  const m = (a, v) => Uint8Array.from(C.writeAt(0x10, a, v)), d = tone.init();
  edit.part = 1;
  assert.equal(tone.receive(m(C.tempTone(0) + 14, [70]), d), null, 'the other part');
  assert.equal(tone.receive(m(C.tempTone(1) + 14, [70]), d)[14], 70);
  edit.part = 0;
  assert.equal(patch.receive(m(C.TEMP_PATCH + 13, [5]), patch.init())[13], 5);
  assert.equal(patch.receive(m(C.userPatch(0) + 13, [5]), patch.init()), null);
  assert.equal(def.recognise(m(C.TEMP_PATCH, [65])), true);
  assert.match(def.describe(m(C.userTone(895), [65])), /user tone 896/);
});
