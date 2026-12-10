// Prophet-600 with GliGli's firmware 2.0 (js/devices/defs/sequential-prophet-600-gligli.js): the preset page of
// storage.c (version 3), the F0 00 61 16 01 messages of midi.c, the controllers, the keypad's screen texts, the import
// of the original programs (import.c as the 2.0 hex runs it), the translator, the demo and the Head Library hooks; the
// firmware itself on the AVR emulator (tools/sequential/p600g_board.mjs) when the zip's hex is present.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, {
  PARAMS, BY_KEY, KEYPAD, STEP_BITS, PRESET_SIZE, MAGIC, pack7, unpack7, presetFrame, decodePreset, isPreset, initPreset, blankPreset,
  contCCs, stepCC, allCCs, unitImport, convertOriginal, factoryPrograms, _test,
} from '../js/devices/defs/sequential-prophet-600-gligli.js';
import { programFrame as originalFrame, decodeProgram as decodeOriginal, PARAMS as ORIG_PARAMS } from '../js/devices/defs/sequential-prophet-600.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const obj = def.objects[0];
const P = (k) => BY_KEY.get(k);
const { CP_AT, SP_AT } = _test;
const HEX = 're/sequential/prophet-600/gligli-fw/x/p600firmware_stable_2_0.hex';
const SRC = 're/sequential/prophet-600/p600fw-2.0/common';
const FACTORY = 're/sequential/prophet-600/gligli-fw/x/Prophet600OriginalFactoryPatches.syx';
const bytes = (s) => Uint8Array.from(s.trim().split(/\s+/).map((x) => parseInt(x, 16)));
// the page the 2.0 hex stores for SCI factory program 0 sent as F0 01 02 00 ..., the basic patch playing (check_p600g.mjs)
const OS_IMPORT_0 = bytes(`a5 16 61 00 03 00 30 ff 7b 00 66 00 30 00 84 00 58 ff 7f 00 42 00 78 00 88 00 00 00 00 00 00 00 00 00 00 00 a0 00 37 00 00 00
  80 00 00 00 34 00 00 00 00 00 00 00 00 00 00 01 00 00 01 01 00 00 01 00 02 02 00 01 00 01 00 00 03 01 02 01 00 00 ff 7f 00 00 00 00 ff 7f 00 00 ff ff ff ff ff ff`);

test('GliGli preset: storage.c\'s page (version 3): mark, version, 25 continuous, 23 stepped, version 2\'s 5 + 2, the chord: 96 bytes', () => {
  assert.equal(PRESET_SIZE, 96);
  assert.deepEqual([CP_AT(0), CP_AT(24), SP_AT(0), SP_AT(22), CP_AT(25), CP_AT(29), SP_AT(23), SP_AT(24)], [5, 53, 55, 77, 78, 86, 88, 89]);
  // every byte belongs to a parameter (the bit fields and the two-byte shapes share theirs)
  const covered = new Set();
  for (const p of PARAMS) {
    if (p.key.endsWith('Shape') && p.get) { covered.add(p.offset); covered.add(p.offset + 1); continue; }
    for (let i = 0; i < (p.size || 1); i++) covered.add(p.offset + i);
  }
  assert.deepEqual([...covered].sort((a, b) => a - b), Array.from({ length: 96 }, (_, i) => i));
  assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length, 'unique keys');
  assert.deepEqual(STEP_BITS, [1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 2, 6, 2, 1, 1, 1, 1, 1, 2, 4, 2, 3, 2, 1, 2]);
  if (fs.existsSync(`${SRC}/storage.c`)) {
    const src = fs.readFileSync(`${SRC}/storage.c`, 'utf8');
    const table = src.slice(src.indexOf('steppedParametersBits[spCount]'), src.indexOf('};', src.indexOf('steppedParametersBits[spCount]')));
    assert.deepEqual([...table.matchAll(/\*\/(\d+)/g)].map((m) => +m[1]), STEP_BITS, 'storage.c steppedParametersBits');
    assert.match(src, /#define STORAGE_VERSION 3/);
  }
  const d = initPreset();
  assert.deepEqual(Array.from(d.subarray(0, 5)), [...MAGIC, 3]);
  assert.equal(readParam(d, P('cutoff')), 0xffff);
  assert.equal(readParam(d, P('aSaw')), 1);
  assert.equal(readParam(d, P('bendRange')), 5);
  assert.equal(readParam(d, P('ampShape')), 0, 'fast-exp');
  assert.equal(readParam(d, P('pitchMode')), 2, 'octave');
  assert.equal(P('cutoff').format(0x9c40), '156.25', 'the display number (value / 256)');
  assert.equal(P('cutoff').parse('156.25'), 0x9c40);
});

test('GliGli messages: F0 00 61 16 01 + (number, page) in chunks of 4 + top bits; trailing zeros left out; decoded back', () => {
  assert.deepEqual(pack7([0x80, 0x01, 0xff, 0x7f]), [0x00, 0x01, 0x7f, 0x7f, 0x05]);
  assert.deepEqual(unpack7([0x00, 0x01, 0x7f, 0x7f, 0x05]), [0x80, 0x01, 0xff, 0x7f]);
  const d = initPreset();
  const f = presetFrame(7, d);
  assert.deepEqual(f.slice(0, 11), [0xf0, 0x00, 0x61, 0x16, 0x01, 7, 0x25, 0x16, 0x61, 0x02, 0x00]);
  assert.equal(f.length, 6 + 5 * 25, '97 bytes (the chord ends in 0xFF): 25 chunks');
  const x = decodePreset(f);
  assert.equal(x.n, 7);
  assert.deepEqual(Array.from(x.data), Array.from(d));
  const z = blankPreset(); z[20] = 9;
  assert.equal(presetFrame(1, z).length, 6 + 5 * 6, 'up to the last byte that is not zero (as storage_export sends them)');
  assert.deepEqual(Array.from(decodePreset(presetFrame(1, z)).data), Array.from(z), 'the rest zero, as storage_import fills it');
  assert.ok(isPreset(f));
  assert.match(def.describe(f), /preset 07/);
  assert.equal(def.isRequest(f), false);
  assert.ok(def.isOwn([0xf0, 0x00, 0x61, 0x16, 0x6b, 0xf7]));
  assert.match(def.describe([0xf0, 0x00, 0x61, 0x16, 0x6b, 0x02, 0x00, 0xf7]), /firmware/);
});

test('GliGli controllers: CC 16-45 coarse, 80-109 fine, 48-72 stepped (value << (7 - bits)); bit fields send their byte', () => {
  assert.deepEqual(contCCs(7, 0x81fc, 2), [[0xb2, 23, 0x40], [0xb2, 87, 0x7f]]);
  assert.deepEqual(stepCC(9, 5), [0xb0, 57, 0x50], 'LFO shape 5: 3 bits');
  assert.deepEqual(stepCC(11, 63), [0xb0, 59, 0x7e], 'LFO targets: 6 bits');
  assert.deepEqual(stepCC(17, 1), [0xb0, 65, 0x40], 'unison: 1 bit');
  const d = initPreset();
  writeParam(d, P('lfoToPW'), 1);
  writeParam(d, P('lfoAB'), 2);
  assert.equal(d[SP_AT(11)], 8 | 32);
  assert.deepEqual(P('lfoAB').send(2, {}, d), [[0xb0, 59, (8 | 32) << 1]]);
  writeParam(d, P('ampShape'), 3);
  assert.deepEqual([d[SP_AT(15)], d[SP_AT(16)]], [0, 1], 'slo-lin: linear (exponential 0), slow 1');
  assert.deepEqual(P('ampShape').send(3, {}, d), [[0xb0, 63, 0], [0xb0, 64, 0x40]]);
  writeParam(d, P('trackHalf'), 1); writeParam(d, P('trackFull'), 1);
  assert.equal(d[SP_AT(12)], 3);
  const all = allCCs(initPreset());
  assert.equal(all.length, 30 * 2 + 25, 'Send: every continuous (2 CCs) and stepped parameter');
  assert.ok(!all.some((m) => m[1] === 0), 'no mode change in Send (the unit saves its settings then and loses what follows)');
  assert.deepEqual(obj.sendAll.build(initPreset(), { channel: 3 })[0][0], 0xb3);
});

test('GliGli keypad: the screen texts of ui.c (as in the 2.0 hex) name the editor\'s options', () => {
  assert.equal(KEYPAD.length, 20);
  for (const [name, key, values] of KEYPAD) {
    const p = P(key);
    assert.ok(p, key);
    assert.ok(p.help.includes(`"${name}"`), `${key} help quotes "${name}"`);
    if (!values) { assert.equal(p.size, 2, `${name}: a knob value`); continue; }
    for (const [v, text] of Object.entries(values)) {
      const label = p.options.find((o) => o[0] === +v)?.[1].toLowerCase();
      const words = text.toLowerCase().split('-');
      assert.ok(label && (label.includes(text.toLowerCase()) || words.some((w) => label.startsWith(w))), `${name} ${v}: "${text}" vs "${label}"`);
      assert.ok(p.help.includes(`"${text}"`), `${key} help quotes "${text}"`);
    }
  }
  if (fs.existsSync(`${SRC}/ui.c`)) {
    const ui = fs.readFileSync(`${SRC}/ui.c`, 'utf8');
    const names = [...ui.matchAll(/\.name="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(names, KEYPAD.map((k) => k[0]), 'uiParameters, in order');
  }
});

test('GliGli import of original programs: the unit\'s importer (2.0 hex) and the editor\'s conversion; the factory set', () => {
  const fac = factoryPrograms();
  assert.equal(fac.length, 100);
  assert.equal(OS_IMPORT_0.length, 96);
  assert.deepEqual(Array.from(unitImport(fac[0], initPreset())), Array.from(OS_IMPORT_0), 'the page the 2.0 hex stores for factory program 0');
  // the version 2 fields come from the sound playing
  const playing = initPreset(); writeParam(playing, P('vibAmt'), 0x6600); writeParam(playing, P('modTarget'), 1);
  const u = unitImport(fac[0], playing);
  assert.deepEqual([readParam(u, P('vibAmt')), readParam(u, P('modTarget'))], [0x6600, 1]);
  // the unit's quirks: LFO > PW on the filter bit, LFO > Filter on the unused VCA bit, the LFO amount << 4
  const prog = Uint8Array.from(fac[0]);
  for (const [k, v] of [['lfoPW', 1], ['lfoFil', 1], ['lfoPitch', 0], ['lfoAmt', 20]]) ORIG_PARAMS.find((x) => x.key === k).set(prog, v);
  {
    const a = unitImport(prog), c = convertOriginal(prog);
    assert.deepEqual([readParam(a, P('lfoToFil')), readParam(a, P('lfoVCA')), readParam(a, P('lfoToPW'))], [1, 1, 0], 'the unit: PW -> filter bit, Filter -> VCA bit');
    assert.deepEqual([readParam(c, P('lfoToFil')), readParam(c, P('lfoVCA')), readParam(c, P('lfoToPW'))], [1, 0, 1], 'the editor: each on its own');
    assert.equal(readParam(a, P('lfoAmt')), 20 << 4, 'under the dead zone (512): no LFO');
    assert.ok(readParam(c, P('lfoAmt')) > 512);
    if (fs.existsSync(FACTORY)) {
      const b = fs.readFileSync(FACTORY);
      for (let i = 0; i < 100; i++) assert.deepEqual(Array.from(decodeOriginal(Array.from(b.subarray(37 * i, 37 * i + 37))).data), Array.from(fac[i]), `factory ${i} = the zip's`);
    }
  }
});

test('GliGli translator: exact within the family; original Prophet-600 programs converted; another synth mapped', async () => {
  const d = initPreset();
  writeParam(d, P('vibAmt'), 0x4321); writeParam(d, P('lfoShape'), 3); writeParam(d, P('chord2'), 7);
  assert.deepEqual(Array.from(obj.fromCommon(obj.toCommon(d), initPreset()).data), Array.from(d));
  const orig = await import('../js/devices/defs/sequential-prophet-600.js');
  const prog = factoryPrograms()[12];
  const c = orig.default.objects[0].toCommon(Uint8Array.from(prog));
  const r = obj.fromCommon(c, initPreset());
  assert.deepEqual(Array.from(r.data), Array.from(convertOriginal(prog, initPreset())));
  const x = obj.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'square', pulseWidth: 0.25, level: 1, coarse: 12 }, { wave: 'saw', level: 0.5 }, { wave: 'noise' }],
    filter: { cutoff: 0.5, keyTrack: 1, envDepth: -0.5, env: { attack: 1 } }, voice: { mode: 'unison' }, lfo: [{ wave: 'sine', rate: 0.5, targets: { pitch: true } }] }, initPreset());
  const g = (k) => readParam(x.data, P(k));
  assert.deepEqual([g('aSqr'), g('aSaw'), g('bSaw'), g('freqA') >> 10, g('volA'), g('volB')], [1, 0, 1, 12, 0x8000, 0x4000]);
  assert.deepEqual([g('trackFull'), g('trackHalf'), g('unison'), g('lfoShape'), g('lfoToFreq')], [1, 0, 1, 3, 1]);
  assert.ok(g('filEnvAmt') < 0x8000, 'a negative envelope amount below the centre');
  assert.ok(x.report.dropped.some((t) => /noise/.test(t)));
  const cm = obj.toCommon(convertOriginal(prog));
  assert.equal(cm.filter.type, 'lpf');
  assert.equal(cm.extra.family, 'sequential-prophet-600-gligli');
});

test('GliGli editor: slots, the panel dump, pacing, the demo, the Head Library hooks', () => {
  assert.equal(fullDumpSteps(def), null, 'no requests: the complete dump is started on the unit (panelDump)');
  assert.match(def.panelDump.text, /From Tape/);
  assert.deepEqual(obj.slots.recall(0, 12, { channel: 1 }), [0xc1, 12]);
  assert.deepEqual(obj.slots.store(0, 12, {}, initPreset()), presetFrame(12, initPreset()));
  assert.ok(def.gapAfter(presetFrame(0, initPreset())) >= 12 + 42, 'a store: its time on the wire + the flash write');
  assert.ok(def.gapAfter([0xc0, 3]) >= 20 && def.gapAfter([0xb0, 0, 1]) >= 20, 'program and mode changes save the settings');
  assert.equal(def.gapAfter([0xb0, 23, 1]), 0);
  const sim = def.simulate();
  const d = initPreset(); writeParam(d, P('resonance'), 0x5000);
  sim.handle(Uint8Array.from(presetFrame(55, d)));
  sim.handle(Uint8Array.from([0xc0, 55]));
  sim.handle(Uint8Array.from(contCCs(7, 0x1230)[0]));
  assert.equal(readParam(sim.state.current, P('resonance')), 0x5000);
  assert.equal(readParam(sim.state.current, P('cutoff')), (0x1230 & 0xfe00) | (0xffff & 0x01fc));
  const dump = sim.dump();
  assert.ok(dump.some((m) => decodePreset(m).n === 55));
  sim.handle(Uint8Array.from(originalFrame(factoryPrograms()[3], 61)));
  assert.ok(sim.state.slots[61]);
  const items = def.libraryItems(dump.slice(0, 3));
  assert.equal(items.length, 3);
  assert.equal(items[0].object, 'preset');
  assert.ok(def.recognise(dump[0]));
  assert.deepEqual(Array.from(obj.fromSyx([originalFrame(factoryPrograms()[3], 1)])), Array.from(convertOriginal(factoryPrograms()[3])));
});

test('GliGli firmware 2.0 (the zip\'s hex on the AVR emulator): stores, loads and takes controllers as the editor says, when present',
  { skip: !fs.existsSync(HEX) }, async () => {
    const { P600G } = await import('../tools/sequential/p600g_board.mjs');
    const b = new P600G(fs.readFileSync(HEX, 'utf8'), { settings: { presetMode: 1 } });
    b.boot(1500);
    const d = convertOriginal(factoryPrograms()[5]);
    writeParam(d, P('chord2'), 4); writeParam(d, P('vibFreq'), 0x3333);
    b.send(presetFrame(9, d)); b.settle(60);
    assert.deepEqual(Array.from(b.page(9).subarray(0, 96)), Array.from(d), 'the flash page');
    b.send([0xc0, 9]); b.settle(60);
    const ram = Array.from(b.cpu.data.subarray(0xb88, 0xb88 + 91));
    const want = [];
    for (let sp = 0; sp < 25; sp++) want.push(d[SP_AT(sp)]);
    for (let cp = 0; cp < 30; cp++) want.push(d[CP_AT(cp)], d[CP_AT(cp) + 1]);
    want.push(...d.subarray(90, 96));
    assert.deepEqual(ram, want, 'the edit buffer (struct preset_s at 0x0B88)');
    b.send(P('resonance').send(0x7654, { channel: 0 }).flat()); b.settle(100);
    assert.equal(b.cpu.data[0xb88 + 25 + 16] | (b.cpu.data[0xb88 + 25 + 17] << 8), 0x7654 & 0xfffc, 'resonance by controllers');
    b.send(originalFrame(factoryPrograms()[0], 2)); b.settle(60);
    const playing = Uint8Array.from(d); writeParam(playing, P('resonance'), 0x7654 & 0xfffc);
    assert.deepEqual(Array.from(b.page(2).subarray(0, 96)), Array.from(unitImport(factoryPrograms()[0], playing)), 'an original program imported over the sound playing');
  });
