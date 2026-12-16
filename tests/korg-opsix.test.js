// Korg opsix editor (js/devices/defs/korg-opsix.js, korg-opsix-program.js): the 22 panel parameters as the unit shows
// them (the CC sweep of OS 3.1.2, re/korg/opsix/backup/sweep.json, is the source of korg-opsix-data.js), the demo unit
// read through MIDI-CI, program change, DX7 bank checks; the program editor on Korg's files (byte for byte when
// untouched, edits kept through save and open), its translators, the algorithm diagrams against the DX7's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

import def, { ccFromShown, panelFromPe, programChange, checkDx7Bank, dx7BankNames, dx7FirstProgram, tuneValue, GLOBAL_PARAMS, initPanel, PANEL_SIZE, _test } from '../js/devices/defs/korg-opsix.js';
import * as CI from '../js/devices/defs/korg-opsix-ci.js';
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

test('opsix MIDI-CI over USB and DIN: the receivable size per link, one session per port, the old MUID invalidated', async () => {
  // Discovery declares 16383 bytes on USB and 128 on DIN (longer replies were lost over DIN; the opsix chunks to fit)
  const size = (m) => m[26] | (m[27] << 7) | (m[28] << 14) | (m[29] << 21);
  assert.equal(size(CI.discovery(1)), 0x3fff);
  assert.equal(size(CI.discovery(1, CI.maxSysexFor({ key: 'din' }))), 128);
  assert.equal(CI.discovery(1, 128).length, 31);
  const sim = _test.simulate();
  const sent = [];
  const transport = { output: { name: 'opsix1' } };
  const g = {
    objectData: {}, transport,
    get link() { return _test.link({ output: transport.output.name }); },
    client: {
      async request(bytes, { collect }) { sent.push(Array.from(bytes)); return { messages: (sim.handle(Array.from(bytes)) || []).filter((r) => collect(null, r)).map((raw) => ({ raw })) }; },
      async send(bytes) { sent.push(Array.from(bytes)); sim.handle(Array.from(bytes)); },
      sendNow(bytes) { sent.push(Array.from(bytes)); },
    },
  };
  const api = { g, send: (m) => sim.handle(Array.from(m)) };
  const usb = await CI.ciSession(api);
  assert.equal(usb.max, 0x3fff);
  assert.equal(await CI.ciSession(api), usb, 'the same port keeps its session');
  transport.output = { name: 'MIDI (OCTA-CAPTURE)' };
  const din = await CI.ciSession(api);
  assert.notEqual(din.me, usb.me);
  assert.equal(din.max, 128);
  const inv = sent.find((m) => m[4] === 0x7e);
  assert.deepEqual(inv, CI.invalidateMuid(usb.me), 'the USB session ended before the DIN Discovery');
  const disc = sent.filter((m) => m[4] === 0x70).at(-1);
  assert.equal(size(disc), 128);
  // both at once: one Discovery
  transport.output = { name: 'opsix1' };
  const n = sent.filter((m) => m[4] === 0x70).length;
  const [a, b] = await Promise.all([CI.ciSession(api), CI.ciSession(api)]);
  assert.equal(a, b);
  assert.equal(sent.filter((m) => m[4] === 0x70).length, n + 1);
  await CI.endSession(g);
  assert.deepEqual(sent.at(-1), CI.invalidateMuid(a.me));
  assert.equal(CI.sessionOf(g), null);
});

test('opsix MIDI-CI: a Get with no reply is asked once more in a new session (the opsix took a new MUID)', async () => {
  const sim = _test.simulate();
  const sent = [];
  let drop = 1; // the first Get goes unanswered, as after the opsix took a new MUID
  const g = {
    objectData: {},
    client: {
      async request(bytes, { collect }) {
        const b = Array.from(bytes);
        sent.push(b);
        if (b[4] === 0x34 && drop-- > 0) throw new Error('No reply from the opsix within 6000 ms');
        return { messages: (sim.handle(b) || []).filter((r) => collect(null, r)).map((raw) => ({ raw })) };
      },
      async send(bytes) { sent.push(Array.from(bytes)); },
    },
  };
  const api = { g, send: (m) => sim.handle(Array.from(m)) };
  const first = await CI.ciSession(api);
  const got = await CI.peGet(api, { resource: 'ChannelList' });
  assert.ok(Array.isArray(got.body));
  const now = CI.sessionOf(g);
  assert.notEqual(now.me, first.me, 'a new initiator MUID');
  assert.deepEqual(sent.find((m) => m[4] === 0x7e), CI.invalidateMuid(first.me));
  assert.equal(sent.filter((m) => m[4] === 0x70).length, 2);
  // a request refused before it went out is not retried
  g.client.request = async () => { throw new Error('A dump is running'); };
  await assert.rejects(CI.peGet(api, { resource: 'ChannelList' }), /dump/);
  assert.equal(CI.sessionOf(g), now);
});

test('opsix global: Master Tune and Transpose as the OS sets them; the DX7 import page\'s first program', () => {
  // OS 3.1.2 FUN_0080b960: cents = (v - 8192) * 100 / 8192, truncated toward zero; Transpose = MSB - 64
  for (let c = -50; c <= 50; c++) {
    const v = tuneValue(c);
    assert.ok(v >= 0 && v <= 16383);
    assert.equal(Math.trunc(((v - 8192) * 100) / 8192), c, `${c} ct`);
  }
  const p = (k) => GLOBAL_PARAMS.find((x) => x.key === k);
  assert.deepEqual(p('fine').send(50), [0xf0, 0x7f, 0x7f, 0x04, 0x03, 0x00, 0x40, 0xf7]);
  assert.equal(p('fine').format(0), '-50 ct');
  assert.deepEqual(p('coarse').send(52), [0xf0, 0x7f, 0x7f, 0x04, 0x04, 0x00, 52, 0xf7]);
  assert.equal(p('coarse').format(76), '+12');
  assert.deepEqual(p('volume').send(16383), [0xf0, 0x7f, 0x7f, 0x04, 0x01, 0x7f, 0x7f, 0xf7]);
  const g = def.objects.find((o) => o.key === 'global');
  const d = g.init();
  for (const q of GLOBAL_PARAMS) assert.equal(formatParam(q, readParam(d, q)), { volume: '100%', fine: '0 ct', coarse: '0' }[q.key]);
  // OS 3.1.2 FUN_0050d6d0: the page starts at the current program, at most 469, so all 32 fit
  assert.equal(dx7FirstProgram(144), 144);
  assert.equal(dx7FirstProgram(499), 468);
  assert.equal(dx7FirstProgram(468), 468);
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
      // DEC Bit: about 100 factory programs store 100.00 (an old default); the unit's range is 2.00-24.00 and it shows them as 24.00 [unit, link]
      if (/decMix$/.test(p.key) && v === 10000) continue;
      if ((v < p.min || v > p.max || !listed) && !out.has(p.key)) out.set(p.key, `${it.name}: ${v}`);
    }
  }
  // values the factory set holds outside the manual's ranges or lists, if any, are named here (none expected)
  assert.deepEqual([...out], []);
});

test('opsix program: what a program leaves out reads as the unit shows it (skipped without the OS)', (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  const by = (name) => Uint8Array.from(items.find((x) => x.name === name).data);
  const f = (d, k) => formatParam(param('program', k), readParam(d, param('program', k)));
  // INIT (program 500): no effect operator, the arp's mode and sort without values, version 1 motion lanes; the unit
  // shows PEAK EQ, mix 50, ..., Manual, steps at 50% and saves them so [unit, link and buttons, 2026-12-16]
  const init = Uint8Array.from(items[499].data);
  assert.deepEqual(['op1fx', 'op1fxMix', 'op1phFb', 'op1dlTime', 'op1dlFb', 'op1cbFb', 'op1dist', 'op1decFreq', 'op1decMix', 'arpMode', 'sq1m1', 'sq16m6'].map((k) => f(init, k)),
    ['PEAK EQ', '50%', '+50%', '150 ms', '50%', '+50%', '50%', '8.00', '24.00', 'Manual', '50.00%', '50.00%']);
  // a wrapper without a value is 0: Funk Bass's arp (mode 0, sort on) is Up, an LFO note length without a value 1/1
  // (the unit shows Whole: Occasional 5th, LFO Grooves, Membrane Pluck), Snow Ball's OP1 effect mix 0 [unit, link]
  assert.equal(f(by('Funk Bass'), 'arpMode'), 'Up');
  assert.equal(f(by('Mono to Poly'), 'lfo1note'), '1/1');
  assert.equal(f(by('Snow Ball'), 'op1fxMix'), '0%');
  // once an effect operator exists its missing fields are 0 (the unit with only a type: mix 0, Bit 2.00), so the first
  // write gives it the unit's defaults [unit, link]
  const e = Uint8Array.from(init);
  writeParam(e, param('program', 'op2fx'), 3);
  assert.deepEqual(['op2fx', 'op2fxMix', 'op2phFb', 'op2dlTime', 'op2decMix', 'op2eqFreq'].map((k) => f(e, k)), ['PHASER', '50%', '+50%', '150 ms', '24.00', '0.0 semi']);
  // (in the kept model) an effect operator without its mix wrapper reads 0, as the unit reads it
  delete P.model(e).voice.osc.operatorProto[1].effect_operator.osc_mix;
  assert.equal(f(e, 'op2fxMix'), '0%');
  // Pattern as the unit saves it: Manual = mode 7, sort off; the others sort on
  const d = Uint8Array.from(init);
  const arpOf = (x) => P.model(x).track.arpeggiator.arpeggiator_standard;
  writeParam(d, param('program', 'arpMode'), 0);
  assert.deepEqual([arpOf(d).mode.value ?? 0, arpOf(d).sort.value], [0, 1]);
  writeParam(d, param('program', 'arpMode'), 7);
  assert.deepEqual([arpOf(d).mode.value, arpOf(d).sort.value ?? 0], [7, 0]);
  // a step value written on a version 1 lane turns it into version 2 first, the other steps kept
  writeParam(d, param('program', 'sq4m1'), 2500);
  const [back] = P.programsOf(P.programFile(d));
  const lane = P.model(back.data).prog.sequencer.sequencer_standard.motion_sequencer_params[0];
  assert.equal(lane.version, 2);
  assert.equal(lane.param_step_value_deprecated, undefined);
  assert.deepEqual(lane.param_step_value.map((s) => s.param_percentage_value.value), [50, 50, 50, 25, ...Array(12).fill(50)]);
  assert.deepEqual(['sq3m1', 'sq4m1', 'sq1m2'].map((k) => f(back.data, k)), ['50.00%', '25.00%', '50.00%']);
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
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  const it = items.find((x) => x.name === 'FM E.Piano Basic');
  const d = Uint8Array.from(it.data);
  const p = (k) => param('program', k);
  const f = (k) => formatParam(p(k), readParam(d, p(k)));
  assert.deepEqual(['sq1l1', 'sq1l1note', 'sq1l1gate', 'sq1l2start', 'sq1l5', 'sq1l2gate', 'seqRes', 'seqLength', 'seqTempo'].map(f),
    ['Vel 111', 'G4', '39%', '97%', '---', 'Tie', '1/16', '16', '86.00 bpm']);
  const o = obj('program');
  const pat = seqPattern({ data: d, params: o.params, model: P.model });
  assert.equal(pat.lanes.length, 37);
  assert.deepEqual(pat.groups.filter((g) => g.key[0] === 'm').map((g) => g.title), ['MIDI MOD WHEEL', 'OP4 LEVEL', 'OP6 LEVEL', '---', '---', '---']);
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

test('opsix motion lanes: the destination list of the OS, every stored lane reproduced, a destination set and cleared; Active Sequencer (skipped without the OS)', async (t) => {
  if (!existsSync(FACTORY)) { t.skip(`${FACTORY} not present`); return; }
  const S = await import('../js/devices/defs/korg-opsix-seq.js');
  // the list as the OS's tables hold it (Operator6 3.1.2 0x11feb98 / 0x11fda80): counts per scope
  const opts = S.motionDestOptions(null);
  const count = (lo, hi) => opts.filter(([v]) => v >= lo && v < hi).length;
  assert.deepEqual([count(101000, 102000), count(1000, 2000), count(6000, 7000), count(21000, 22000), count(11000, 12000), count(31000, 32000), count(51000, 52000), count(80000, 81000), count(71000, 72000), count(201000, 202000)],
    [18, 44, 44, 4, 4, 2, 5, 1, 6, 121]);
  assert.equal(new Set(opts.map(([v]) => v)).size, opts.length);
  // every factory lane with a destination: setting the same destination on a copy gives the stored records
  const items = def.readFile('opsixFactoryPreset.op6All', new Uint8Array(readFileSync(FACTORY)));
  const m0 = P.model(items.find((x) => x.name === 'FM E.Piano Basic').data);
  for (const [v] of opts) if (v && (v < 41000 || v >= 44000)) assert.ok(S.motionTargets(m0, Math.floor(v / 1000), v % 1000)?.length, `objects for ${v}`);
  const strip = (o) => JSON.stringify(o, (k, v) => (k.startsWith('$') ? undefined : v));
  let same = 0; let all = 0;
  for (const it of items) {
    const m = P.model(it.data);
    for (let l = 0; l < 6; l++) {
      const v = S.motionDest(m, l);
      if (!v) continue;
      all++;
      const lane = m.prog.sequencer.sequencer_standard.motion_sequencer_params[l];
      const before = strip([panelState(m).motion_sequencer_connections[l], lane.param_path, lane.param_step_value_type?.value ?? 0]);
      const c = P.model(Uint8Array.from(P.programsOf(P.programFile(Uint8Array.from(it.data)))[0].data));
      if (!S.motionTargets(c, Math.floor(v / 1000), v % 1000)) continue;
      S.setMotionDest(c, l, v);
      const lc = c.prog.sequencer.sequencer_standard.motion_sequencer_params[l];
      if (strip([panelState(c).motion_sequencer_connections[l], lc.param_path, lc.param_step_value_type?.value ?? 0]) === before) same++;
    }
  }
  assert.ok(all > 200 && same >= all - 5, `${same} of ${all}`); // 226 of 231; the rest: lanes the unit recorded twice, a delay with its other channel, an LFO lane
  // set and clear on FM E.Piano Basic: lane 4 to MIDI CC 74, lane 2 to LFO1 SPEED (both copies), then off
  const it = items.find((x) => x.name === 'FM E.Piano Basic');
  const d = Uint8Array.from(it.data);
  const p = (k) => param('program', k);
  writeParam(d, p('seqM4dest'), 201074);
  writeParam(d, p('seqM2dest'), 11003);
  let [back] = P.programsOf(P.programFile(d));
  let m = P.model(back.data);
  const conn = (l) => panelState(m).motion_sequencer_connections[l];
  const lanePaths = (l) => m.prog.sequencer.sequencer_standard.motion_sequencer_params[l].param_path.map((x) => x.value ?? '');
  assert.deepEqual([conn(3).destination_scope, conn(3).destination, conn(3).modulation_object_path], [201, 74, ['Control Change 74']]);
  assert.deepEqual(lanePaths(3), ['Control Change 74', '', '', '', '', '', '', '']);
  assert.equal(m.prog.sequencer.sequencer_standard.motion_sequencer_params[3].param_step_value_type.value, 1);
  assert.equal(conn(1).modulation_object_path.length, 1);
  assert.deepEqual(lanePaths(1).slice(0, 3), ['|Current Performance|Object|Tracks|0|Object|Program|Patches|0|Object|Voice|Modulators|3|Object|Frequency', '|Current Performance|Object|Modulators|3|Object|Frequency', '']);
  assert.deepEqual(['seqM4dest', 'seqM2dest'].map((k) => formatParam(p(k), readParam(back.data, p(k)))), ['MIDI CC 74', 'LFO1 SPEED']);
  // SYNC SPEED: the common copy first on the lane, the voice copy in the record, as the unit saved it [unit, buttons]
  {
    const d3 = Uint8Array.from(back.data);
    writeParam(d3, p('seqM5dest'), 11004);
    const m3 = P.model(P.programsOf(P.programFile(d3))[0].data);
    const NL = 'Modulators|3|Object|MIDI Sync|Note Length';
    assert.deepEqual(m3.prog.sequencer.sequencer_standard.motion_sequencer_params[4].param_path.slice(0, 2).map((x) => x.value),
      [`|Current Performance|Object|${NL}`, `|Current Performance|Object|Tracks|0|Object|Program|Patches|0|Object|Voice|${NL}`]);
    assert.deepEqual(panelState(m3).motion_sequencer_connections[4].modulation_object_path, [`|Current Performance|Object|Tracks|0|Object|Program|Patches|0|Object|Voice|${NL}`]);
  }
  const d2 = Uint8Array.from(back.data);
  writeParam(d2, p('seqM4dest'), 0);
  [back] = P.programsOf(P.programFile(d2));
  m = P.model(back.data);
  assert.deepEqual([conn(3).destination_scope, conn(3).modulation_object_path, lanePaths(3)], [undefined, undefined, ['', '', '', '', '', '', '', '']]);
  assert.equal(m.prog.sequencer.sequencer_standard.motion_sequencer_params[3].param_step_value_type.value, undefined);
  // Active Sequencer: no flags = BOTH; NOTE writes note on / motion off, as the OS's knob does
  assert.equal(readParam(d, p('seqActive')), 0);
  writeParam(d, p('seqActive'), 1);
  [back] = P.programsOf(P.programFile(d));
  const s = P.model(back.data).prog.sequencer.sequencer_standard;
  assert.deepEqual([s.note_seq_active.value, s.motion_seq_active.value, readParam(back.data, p('seqActive'))], [true, undefined, 1]);
  // both flags off is BOTH: the unit's SEQ > ACTIVE shows BOTH and plays both [unit, buttons and link]
  // (127 of the unit's programs; made here in the kept model of a NOTE program)
  const off = Uint8Array.from(back.data);
  delete P.model(off).prog.sequencer.sequencer_standard.note_seq_active.value;
  assert.equal(formatParam(p('seqActive'), readParam(off, p('seqActive'))), 'BOTH');
});

test('opsix shared hooks: an action shows only when available and says why it is disabled; the Branch Library adds an .op6all\'s programs to the Head Library', async () => {
  const { Emitter } = await import('../js/core/emitter.js');
  const { installFakeDom, settle, byText, answer } = await import('./helpers/fakedom.js');
  const { op6allFile } = await import('../js/devices/defs/korg-opsix-link.js');
  const PB = await import('../js/devices/defs/korg-opsix-pb.js');
  const restore = installFakeDom();
  try {
    // views/editor.js: action.available(g) hides an action, action.disabled(g) greys it with its reason
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const g = new Emitter();
    Object.assign(g, {
      def, entry: { model: 'opsix' }, ctx: { deviceId: 0, channel: 0 }, objectData: { program: obj('program').init() }, slotNames: {}, loadedKeys: new Set(), loading: new Set(),
      setBusy() {}, error: (e) => { throw e; }, connected: false, client: { on() {}, off() {}, sendNow() {}, send: async () => {} },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); },
    });
    const ran = [];
    const o = { ...obj('program'), actions: [
      { label: 'Plain', run: () => ran.push('plain') },
      { label: 'Hidden', available: (x) => x !== g, run: () => ran.push('hidden') },
      { label: 'Greyed', disabled: (x) => (x === g ? 'Not now: no link' : null), title: 'Its own title', run: () => ran.push('greyed') },
    ] };
    const root = document.createElement('div');
    const v = editorView(root, g, { autoFetch: false }, o);
    await settle(2);
    const labels = root.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent);
    assert.ok(labels.includes('Plain') && labels.includes('Greyed') && !labels.includes('Hidden'));
    const greyed = byText(root, 'button', 'Greyed');
    assert.deepEqual([greyed.disabled, greyed.title ?? greyed.getAttribute('title')], [true, 'Not now: no link']);
    byText(root, 'button', 'Plain').click();
    await settle(2);
    assert.deepEqual(ran, ['plain']);
    v.destroy?.();
    // without a link bridge the opsix's link actions are not offered
    assert.deepEqual(obj('program').actions.filter((a) => !a.available || a.available(g)).map((a) => a.label), ['Open file...', 'Save .op6program']);

    // views/librarian.js + mainlib-panel.js: an .op6all entry (def.files patches) is ticked for the bulk Add to Head Library
    const { librarianView } = await import('../js/devices/generic/views/librarian.js');
    const { getDevice } = await import('../js/devices/registry.js');
    const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const u = P.unpack(P.initProgram());
    const info = (n) => PB.encode(PB.create('ObjectInfo', { name: `Prog ${n}`, instrument_main_category: ['Bass'] }));
    const bytes = op6allFile({ favourites: new Uint8Array(0), global: { operator6: new Uint8Array(0), systemPreferences: new Uint8Array(0) }, programs: [1, 2, 3].map((n) => ({ data: P.pack(u.perf, info(n)) })) });
    const entries = [{ id: 1, device: 'korg-opsix', name: 'my backup', kind: 'op6all', bytes, created: 1, notes: '' }];
    const gl = new Emitter();
    Object.assign(gl, {
      entry: getDevice('korg-opsix'), def, ctx: { deviceId: 0, channel: 0, data: {} }, connected: false, cannot: () => null,
      host: { library: { list: async () => entries }, shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
      transport: { on: () => () => {} }, client: { s: { bytesPerSecond: 3125 }, send: async () => ({ at: null }) },
      loadedKeys: new Set(), objectData: {}, slotNames: {}, error: (e) => { throw e; }, setObjectData() {}, nav() {}, setBusy() {}, job: null,
    });
    const toastBox = document.createElement('div');
    document.getElementById = (id) => (id === 'toasts' ? toastBox : null);
    const lroot = document.createElement('div');
    const lv = librarianView(lroot, gl);
    await settle(10);
    const row = byText(lroot, 'tr', 'my backup');
    const rowButtons = row.findAll((e) => e.tagName === 'BUTTON').map((b) => b.textContent);
    assert.ok(rowButtons.includes('Open a program...') && !rowButtons.includes('Send to the opsix...'), 'Send only once a link bridge answered');
    const box = row.findAll((e) => e.tagName === 'INPUT')[0];
    box.checked = true;
    box.dispatchEvent(new Event('change'));
    await settle(2);
    byText(lroot, 'button', 'Add to Head Library...').click();
    await answer('Add');
    await settle(10);
    const added = await lib.allRows();
    assert.deepEqual(added.map((p) => [p.name, p.kind]), [['Prog 1', 'program'], ['Prog 2', 'program'], ['Prog 3', 'program']]);
    // a saved entry of a file kind (a link backup) is listed, not opened as SysEx
    gl.emit('library', 'my backup');
    await settle(10);
    assert.ok(!lroot.findAll((e) => e.tagName === 'BUTTON' && /^Send selected/.test(e.textContent)).length, 'no SysEx view opened');
    lv.destroy();
  } finally { restore(); }
});

test('opsix Generator: a child is written in one go (batch) with the same settings, and Play goes the definition\'s way', async () => {
  const G = await import('../js/devices/generic/generator.js');
  const prog = obj('program');
  assert.equal(G.sendMode(prog), 'custom', 'generator.play: over the USB link');
  const slow = { ...prog, generator: { progress: true } };
  const a0 = prog.init();
  const a = G.child(prog, a0, a0, 'random', { random: G.rng(7) });
  const b = G.child(prog, a0, a0, 'random', { random: G.rng(8) });
  const aBefore = P.programFile(a);
  const genes = G.genesOf(prog).genes;
  for (const [how, seed] of [['random', 1], ['mutate', 3]]) {   // each unbatched child takes about 3 s
    const t0 = Date.now();
    const x = G.child(prog, a, b, how, { random: G.rng(seed), spread: 0.3, t: 0.4 });
    const ms = Date.now() - t0;
    const y = G.child(slow, a, b, how, { random: G.rng(seed), spread: 0.3, t: 0.4 });
    assert.deepEqual(genes.map((p) => readParam(x, p)), genes.map((p) => readParam(y, p)), `${how}: the same settings`);
    assert.ok(ms < 1500, `${how}: ${ms} ms`);
  }
  assert.ok(same(P.programFile(a), aBefore), 'the mother is untouched');
  // without a link bridge Play says so once and sends nothing
  const { installFakeDom } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const g = {};
    assert.equal(await prog.generator.play(g, a), undefined);
    assert.equal(g.opsixPlayWarned, true);
  } finally { restore(); }
});
