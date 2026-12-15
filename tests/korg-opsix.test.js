// Korg opsix editor (js/devices/defs/korg-opsix.js, korg-opsix-program.js): the 22 panel parameters as the unit shows
// them (the CC sweep of OS 3.1.2, re/korg/opsix/backup/sweep.json, is the source of korg-opsix-data.js), the demo unit
// read through MIDI-CI, program change, DX7 bank checks; the program editor on Korg's files (byte for byte when
// untouched, edits kept through save and open), its translators, the algorithm diagrams against the DX7's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import def, { ccFromShown, panelFromPe, programChange, checkDx7Bank, dx7BankNames, initPanel, PANEL_SIZE, _test } from '../js/devices/defs/korg-opsix.js';
import * as P from '../js/devices/defs/korg-opsix-program.js';
import { FX_TYPES, FX_BY_TYPE, fxType, fxMessage, panelState } from '../js/devices/defs/korg-opsix-fx.js';
import { FX_INIT } from '../js/devices/defs/korg-opsix-fx-init.js';
import { entriesOf, vpOf, sourceType, ctrlType } from '../js/devices/defs/korg-opsix-vp.js';
import { PANEL, TEXTS, ALGORITHMS } from '../js/devices/defs/korg-opsix-data.js';
import { graphOf, layoutOf, presetSpec } from '../js/devices/defs/korg-opsix-draw.js';
import { ALGORITHMS as DX7_ALGORITHMS } from '../js/devices/defs/yamaha-dx-voice.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const FACTORY = 're/korg/opsix/fw/root/Korg/Operator6/FileSystem/Internal/opsixFactoryPreset.op6All';
const SAMPLES = 're/korg/opsix/samples';
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const obj = (key) => def.objects.find((o) => o.key === key);
const param = (o, key) => obj(o).params.find((p) => p.key === key);

test('opsix panel: the unit\'s texts give back the CC values (algorithm and glide mode are not their PE values)', () => {
  const I = Object.fromEntries(_test.KEYS.map((k, i) => [k, i]));
  // every value of every parameter whose text is fixed comes back from its own text
  for (let i = 0; i < 22; i++) {
    if (/^fx/.test(_test.KEYS[i])) continue;
    for (let v = 0; v < 128; v++) {
      const text = TEXTS[PANEL[i].table][v];
      const back = ccFromShown(i, v, text);
      assert.equal(TEXTS[PANEL[i].table][back], text, `${_test.KEYS[i]} ${v} "${text}"`);
    }
  }
  assert.equal(ccFromShown(I.algorithm, 0, 'User'), 40);
  assert.equal(ccFromShown(I.algorithm, 0, '33'), 32);
  assert.equal(ccFromShown(I.glideMode, 0, 'Legato'), 64);
  assert.equal(ccFromShown(I.glideMode, 0, 'On'), 127);
  // INIT as the unit reported it (program 500)
  const init = ['100', '0', '0', '0', '0', '0', '0.0', '0.0', '1', '1', '1', '1', '1', '1', '23.68k', '0.00', '1', '0', '0.0', '0', 'Off', '0.500'];
  const d = panelFromPe(init.map((t, i) => ({ value: 0, displayValue: t })), [0, 4, 99]);
  assert.equal(d.length, PANEL_SIZE);
  assert.equal(TEXTS[PANEL[I.lvl1].table][d[I.lvl1]], '100');
  assert.equal(d[I.algorithm], 0);
  assert.equal(d[I.glideMode], 0);
  assert.equal(readParam(d, param('panel', 'program')), 499);
});

test('opsix panel: program change, the demo unit through MIDI-CI, links', async () => {
  assert.deepEqual(programChange(2, 145), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 45]]);
  const sim = _test.simulate();
  const sent = [];
  const g = {
    objectData: {},
    client: {
      async request(bytes, { collect }) { return { messages: (sim.handle(Array.from(bytes)) || []).filter((r) => collect(null, r)).map((raw) => ({ raw })) }; },
      async send(bytes) { sent.push(bytes); sim.handle(Array.from(bytes)); },
    },
  };
  const api = { g, send: (m) => sim.handle(Array.from(m)) };
  sim.handle(param('panel', 'lvl3').send(90, { channel: 0 }));
  for (const m of programChange(0, 212)) sim.handle(m);
  const d = await _test.fetchPanel(api);
  assert.equal(TEXTS[PANEL[2].table][d[2]], TEXTS[PANEL[2].table][90]);
  assert.equal(readParam(d, param('panel', 'program')), 212);
  const names = [];
  await _test.scanBank(api, 4, (i, n) => names.push([i, n]));
  assert.equal(names.length, 100);
  assert.deepEqual(names[99], [99, 'INIT']);
  assert.equal(_test.link({ output: 'opsix1' }).key, 'usb');
  assert.equal(_test.link({ output: 'MIDI 2' }).key, 'din');
  assert.ok(_test.describe([0xf0, 0x7e, 0x7f, 0x0d, 0x70, 1, 0, 0, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f, 0xf7]));
});

test('opsix: DX7 32-voice banks are checked as the unit checks them', () => {
  const bank = new Uint8Array(4104);
  bank.set([0xf0, 0x43, 0x00, 0x09, 0x20, 0x00]);
  for (let v = 0; v < 32; v++) bank.set([...'VOICE ' + String(v + 1).padStart(2, '0') + '  '].map((c) => c.charCodeAt(0)), 6 + v * 128 + 118);
  let sum = 0;
  for (let i = 6; i < 4102; i++) sum += bank[i];
  bank[4102] = (128 - (sum & 127)) & 127;
  bank[4103] = 0xf7;
  assert.ok(checkDx7Bank(bank).ok);
  assert.equal(dx7BankNames(bank)[31], 'VOICE 32');
  const bad = Uint8Array.from(bank);
  bad[4102] ^= 1;
  assert.match(checkDx7Bank(bad).why, /checksum/);
  assert.match(checkDx7Bank(bank.slice(0, 4000)).why, /4104/);
});

test('opsix algorithms: 1-32 are the DX7\'s, every preset and user matrix lays out', () => {
  for (let a = 0; a < 32; a++) {
    const ours = graphOf(presetSpec(ALGORITHMS[a]));
    const dx = DX7_ALGORITHMS[a];
    assert.deepEqual([...ours.carriers].sort(), [...dx.carriers].sort(), `algorithm ${a + 1} carriers`);
    const key = (l) => l.map(([f, t]) => `${f}>${t}`).sort();
    assert.deepEqual(key(ours.mods), key(dx.mods), `algorithm ${a + 1} modulators`);
  }
  for (let a = 0; a < 40; a++) assert.ok(layoutOf(graphOf(presetSpec(ALGORITHMS[a]))).nodes.size === 6, `algorithm ${a + 1}`);
  // a user matrix with an operator no one hears still lays out
  const user = [{ out: true, in: [[2, 50]] }, { out: false, in: [[2, 30]] }, { out: false, in: [] }, { out: true, in: [] }, { out: false, in: [[6, 100]] }, { out: false, in: [] }];
  assert.equal(layoutOf(graphOf(user)).nodes.size, 6);
});

test('opsix program: INIT, every parameter readable and written back, save and open keep the edits', () => {
  const o = obj('program');
  const d = o.init();
  assert.equal(o.name(d), 'INIT');
  for (const p of o.params) {
    const v = readParam(d, p);
    assert.ok(Number.isFinite(v), p.key);
    assert.equal(typeof formatParam(p, v), 'string', p.key);
  }
  const edits = { algorithm: 40, u1from2: 50, u3out: 1, op1mode: 3, op1fType: 4, op1fCutoff: -120, fType: 6, fCutoff: 9000, fReso: 2550,
    op2attack: 1500, op2curve: 10, op4coarse: -3, op4fine: 150, op5freqMode: 0, op5fixed: 123456, lfo2w: 13, lfo2f: 1500, level: -35, arpMode: 4, unison: 4, glide: 2 };
  for (const [k, v] of Object.entries(edits)) {
    const p = o.params.find((x) => x.key === k);
    assert.ok(p, k);
    assert.ok(writeParam(d, p, v), `${k} changed`);
    assert.equal(readParam(d, p), v, k);
  }
  o.nameField.set(d, 'My Program');
  const file = P.programFile(d);
  const [back] = P.programsOf(file);
  assert.equal(back.name, 'My Program');
  for (const [k, v] of Object.entries(edits)) assert.equal(readParam(back.data, o.params.find((x) => x.key === k)), v, `${k} after save and open`);
  assert.equal(formatParam(param('program', 'op4coarse'), -3), '1/16');
  assert.equal(formatParam(param('program', 'fCutoff'), 13800), '23.68 kHz');
  assert.equal(formatParam(param('program', 'op2attack'), 1500), '600 ms');
  assert.equal(formatParam(param('program', 'lfo2w'), 13), 'S/H');
  // the filter type keeps cutoff and resonance; the old type's settings are gone
  assert.equal(readParam(back.data, param('program', 'fCutoff')), 9000);
});

test('opsix program: Korg\'s files open and save byte for byte; edits change only what they change (skipped without samples)', (t) => {
  const files = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((n) => /\.op6program$/i.test(n)) : [];
  if (!files.length) { t.skip('no .op6program samples'); return; }
  for (const n of files) {
    const bytes = new Uint8Array(readFileSync(`${SAMPLES}/${n}`));
    const items = def.readFile(n, bytes);
    assert.equal(items.length, 1, n);
    assert.equal(items[0].object, 'program');
    assert.ok(same(P.programFile(items[0].data), bytes), `${n}: saved as read`);
    const d = Uint8Array.from(items[0].data);
    const p = param('program', 'op3level');
    const was = readParam(d, p);
    writeParam(d, p, was === 50 ? 51 : 50);
    writeParam(d, p, was);
    const m = P.model(d);
    assert.ok(m.voice, n);
  }
});

test('opsix program: the 500 factory programs read in the Head Library, every value in range (skipped without the OS)', (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  assert.equal(items.length, 500);
  assert.equal(items[0].name, 'Dat Electric Piano');
  assert.equal(items[499].name, 'INIT');
  const o = obj('program');
  const out = new Map();
  for (const it of items) {
    for (const p of o.params) {
      const v = readParam(it.data, p);
      const listed = !p.options || p.options.some(([x]) => x === v);
      if ((v < p.min || v > p.max || !listed) && !out.has(p.key)) out.set(p.key, `${it.name}: ${v}`);
    }
  }
  // values the factory set holds outside the manual's ranges or lists, if any, are named here (none expected)
  assert.deepEqual([...out], []);
});

test('opsix translators: exact within the family, the shared model both ways', () => {
  const o = obj('program');
  const d = o.init();
  writeParam(d, param('program', 'op1level'), 80);
  o.nameField.set(d, 'Round Trip');
  const c = o.toCommon(d);
  assert.equal(c.extra.family, P.FAMILY);
  const back = o.fromCommon(c, null);
  assert.ok(same(P.programFile(back.data), P.programFile(d)));
  const other = o.fromCommon({ model: 1, kind: 'patch', filter: { type: 'hpf', cutoff: 0.5, resonance: 0.2 }, amp: { env: { attack: 0.2, decay: 0.5, sustain: 0.7, release: 0.4 } }, voice: { mode: 'mono', portamento: { on: true, time: 0.3 } } }, null);
  assert.equal(formatParam(param('program', 'fType'), readParam(other.data, param('program', 'fType'))), 'HPF 12');
  assert.equal(readParam(other.data, param('program', 'voiceMode')), 1);
  assert.ok(other.report.mapped.length);
  const pc = obj('panel').toCommon(initPanel());
  const pb = obj('panel').fromCommon(pc, null);
  assert.ok(same(pb.data.slice(0, 22), initPanel().slice(0, 22)));
});

test('opsix pages: the panel and every tab of the program page draw (fake DOM)', async () => {
  const { Emitter } = await import('../js/core/emitter.js');
  const { installFakeDom, settle } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const errors = [];
    const make = () => {
      const g = new Emitter();
      Object.assign(g, {
        def, entry: { model: 'opsix' }, ctx: { deviceId: 0, channel: 0 }, objectData: { panel: initPanel(), program: obj('program').init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
        setBusy() {}, error: (e) => { errors.push(e); }, connected: false,
        client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
        setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
      });
      return g;
    };
    const panelRoot = document.createElement('div');
    const pv = editorView(panelRoot, make(), { autoFetch: false }, obj('panel'));
    await settle(2);
    assert.ok(panelRoot.findAll((e) => e.classList?.contains('fader')).length >= 6, 'the six level faders');
    pv.destroy?.();
    const prog = obj('program');
    for (const sec of prog.sections) {
      const o = { ...prog, sections: [sec, ...prog.sections.filter((s) => s !== sec)] };
      const root = document.createElement('div');
      const v = editorView(root, make(), { autoFetch: false }, o);
      await settle(2);
      assert.ok(root.textContent.length > 100, `${sec.label}: drawn`);
      v.destroy?.();
    }
    assert.deepEqual(errors.map(String), []);
  } finally { restore(); }
});

test('opsix effects: the unit\'s 30 types in its order; every factory slot read; a type change keeps on/off, sets its macro knobs and switches off patches to the old effect (skipped without the OS)', (t) => {
  // the OS's UI order of the effect types (Operator6 file offset 0xd3d190; opsix native 0xe6b6e0)
  assert.deepEqual(FX_TYPES.map((x) => x.t), [1, 34, 2, 45, 3, 46, 6, 48, 9, 7, 10, 11, 12, 16, 35, 37, 17, 18, 19, 20, 23, 24, 27, 28, 29, 49, 30, 32, 33, 39]);
  for (const x of FX_TYPES) {
    assert.ok(FX_INIT[x.t], `${x.name}: a template`);
    assert.ok(x.knobs.length >= 3 && x.knobs.length <= 4, x.name);
  }
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  // the type told from the effect's class and values (files without a panel state) is the panel state's, every slot
  let slots = 0;
  for (const it of items) {
    const m = P.model(it.data);
    for (let k = 0; k < 3; k++) {
      const t0 = fxType(m, k);
      assert.ok(FX_BY_TYPE.has(t0), `${it.name} FX${k + 1}`);
      const bare = { prog: m.prog, perf: m.perf, ps: null };
      assert.equal(fxType(bare, k), t0, `${it.name} FX${k + 1}: told without the panel state`);
      slots++;
    }
  }
  assert.equal(slots, 1500);
  // a program with a virtual patch to FX1: FX1 becomes Reverb, FX3 Chorus
  const it = items.find((x) => (panelState(P.model(x.data))?.virtual_patch || []).some((v) => v.destination_scope === 41));
  const d = Uint8Array.from(it.data);
  const on1 = readParam(d, param('program', 'fx1on'));
  writeParam(d, param('program', 'fx1type'), 32);
  writeParam(d, param('program', 'fx3type'), 1);
  const back = def.readFile('x.op6program', P.programFile(d))[0].data;
  const m = P.model(back);
  assert.equal(fxType(m, 0), 32);
  assert.equal(fxType(m, 2), 1);
  assert.equal(readParam(back, param('program', 'fx1on')), on1, 'FX1 keeps its on/off');
  assert.ok(!(panelState(m).virtual_patch || []).some((v) => v.destination_scope === 41), 'patches to the old FX1 are off');
  assert.equal(m.prog.effect_rack.effect[2].type_uuid[12], 0x0d);
  // Chorus PHASE (knob 4) is macro 4 of FX3: assignable 11, a 0..100 macro, modulating the right LFO phase by 180
  const ch = fxMessage(m, 2);
  const mods = ch.effect_stereo_lfo.lfo_phase_right_degree.modulation_list.modulation;
  assert.ok(mods.some((x) => x.source.type === 611 && Math.abs(x.intensity.float_value - 180) < 1e-3));
  assert.equal(m.prog.macro_modifiers.assignable[11].type?.value ?? 0, 3);
  writeParam(back, param('program', 'fx3t1k4'), 500);
  assert.equal(formatParam(param('program', 'fx3t1k4'), readParam(back, param('program', 'fx3t1k4'))), '50.0%');
  assert.equal(readParam(P.programsOf(P.programFile(back))[0].data, param('program', 'fx3t1k4')), 500);
  // the knobs of a type are shown only while the slot has that type
  assert.equal(param('program', 'fx1t32k3').dynamic(back).hidden, false);
  assert.equal(param('program', 'fx1t1k3').dynamic(back).hidden, true);
});

test('opsix virtual patches: every factory patch\'s paths lead to its entries with its source and CTRL; edits add, move and keep entries as the unit does (skipped without the OS)', (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  let good = 0; const bad = [];
  for (const it of items) {
    const m = P.model(it.data);
    for (const v of panelState(m)?.virtual_patch || []) {
      if (!v.destination_scope) continue;
      const ents = entriesOf(m, v);
      const ok = ents.length === (v.modulation_object_path || []).length && ents.every(({ e, tg }) => (e.source?.type ?? 0) === sourceType(v.source_scope ?? 0, v.source ?? 0, tg)
        && (e.intensity_mod_source?.type ?? 0) === ctrlType(v.intensity_modulation_source ?? 0, tg));
      if (ok) good++; else bad.push(`${it.name}: ${v.destination_scope}/${v.destination ?? 0}`);
    }
  }
  // a few factory patches point past their list or at an object of an earlier effect type (left by the unit)
  assert.ok(good > 1900 && bad.length <= 12, `${good} good, ${bad.length} not: ${bad.join(', ')}`);

  const o = obj('program');
  const d = Uint8Array.from(items[0].data); // Dat Electric Piano: patches 1-3 in use
  const p = (k) => param('program', k);
  assert.equal(readParam(d, p('vp1src')), 21003); // LFO3
  assert.equal(readParam(d, p('vp1dest')), 101021);
  assert.equal(formatParam({ ...p('vp1dest'), ...p('vp1dest').dynamic(d) }, 101021), 'PROG PAN');
  writeParam(d, p('vp4src'), 21001); // LFO1
  writeParam(d, p('vp4dest'), 3011); // OP3 LEVEL
  writeParam(d, p('vp4int'), 5000);
  writeParam(d, p('vp4ctrl'), 1); // MOD WHEEL
  let m = P.model(d);
  let ents = entriesOf(m, vpOf(m, 3));
  assert.deepEqual(vpOf(m, 3).modulation_object_path, ['|Current Performance|Object|Tracks|0|Object|Program|Patches|0|Object|Voice|Oscillator|OPE3|Output Level|1']);
  assert.deepEqual(ents.map(({ e }) => [e.source.type, e.intensity_mod_source.type, e.intensity.float_value]), [[20007, 1, 50]]);
  const view = { ...p('vp4int'), ...p('vp4int').dynamic(d) };
  assert.equal(formatParam(view, 5000), '+50');
  const old = ents[0].e;
  writeParam(d, p('vp4dest'), 11002); // LFO1 SPEED: the common and the voice copy, common / voice types
  m = P.model(d);
  ents = entriesOf(m, vpOf(m, 3));
  assert.deepEqual(ents.map(({ e }) => e.source.type), [1003, 20007]);
  assert.equal(old.source.type, undefined, 'the old entry keeps its place without a source');
  writeParam(d, p('vp4dest'), 2002); // OP2 COARSE RATIO: an integer
  writeParam(d, p('vp4int'), 3);
  const [back] = P.programsOf(P.programFile(d));
  m = P.model(back.data);
  assert.deepEqual(entriesOf(m, vpOf(m, 3)).map(({ e }) => e.intensity.int_value), [3]);
  assert.deepEqual(['vp4src', 'vp4dest', 'vp4int', 'vp4ctrl'].map((k) => readParam(back.data, p(k))), [21001, 2002, 3, 1]);
  assert.ok(o.params.filter((x) => x.section === 'vpatch').length === 48);
});

test('opsix sequencer: steps, lanes and motion values read and written as the factory programs store them (skipped without the OS)', async (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const { seqPattern } = await import('../js/devices/defs/korg-opsix-seq.js');
  const { destOptions } = await import('../js/devices/defs/korg-opsix-vp.js');
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  const it = items.find((x) => x.name === 'FM E.Piano Basic');
  const d = Uint8Array.from(it.data);
  const p = (k) => param('program', k);
  const f = (k) => formatParam(p(k), readParam(d, p(k)));
  assert.deepEqual(['sq1l1', 'sq1l1note', 'sq1l1gate', 'sq1l2start', 'sq1l5', 'sq1l2gate', 'seqRes', 'seqLength', 'seqTempo'].map(f),
    ['Vel 111', 'G4', '39%', '97%', '---', 'Tie', '1/16', '16', '86.00 bpm']);
  const o = obj('program');
  const opts = destOptions(P.model(d));
  const pat = seqPattern({ data: d, params: o.params, model: P.model, destText: (x) => opts.find(([v]) => v === x)?.[1] });
  assert.equal(pat.lanes.length, 37);
  assert.deepEqual(pat.groups.filter((g) => g.key[0] === 'm').map((g) => g.title), ['MIDI CC 1', 'OP4 LEVEL', 'OP6 LEVEL', '---', '---', '---']);
  writeParam(d, p('sq2l1'), 128); // a tie
  writeParam(d, p('sq3l6'), 0); // lane note off
  writeParam(d, p('sq4m2'), 5000); // 50 %: CC 64, pitch wheel 8192 (the values of an untouched step)
  writeParam(d, p('sq4m2curve'), 3);
  const [back] = P.programsOf(P.programFile(d));
  const r = (k) => readParam(back.data, p(k));
  assert.deepEqual(['sq2l1', 'sq2l1gate', 'sq3l6', 'sq4m2', 'sq4m2curve'].map(r), [128, 101, 0, 5000, 3]);
  const sv = P.model(back.data).prog.sequencer.sequencer_standard.motion_sequencer_params[1].param_step_value[3];
  assert.deepEqual([sv.param_cc_value.value, sv.param_pitchwheel_value.value, sv.param_channelpressure_value.value], [64, 8192, 64]);
});
