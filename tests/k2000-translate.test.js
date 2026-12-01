// Kurzweil K2000 programs <-> the shared synth model (js/devices/kurzweil-k2000/model/translate.js) and the
// Head Library settings listed by the Program Editor's pages (model/programpages.js).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { programToCommon, programFromCommon, templateProgram, K2000_PROGRAM, patchContext } from '../js/devices/kurzweil-k2000/model/translate.js';
import { programSettings } from '../js/devices/kurzweil-k2000/model/programpages.js';
import { k2000Patch, translatedK2000Patch, krzFromPatches } from '../js/devices/kurzweil-k2000/disk/mainlib.js';
import { Program } from '../js/devices/kurzweil-k2000/model/program.js';
import { ProgramMap, pageEntries, formatParam } from '../js/devices/kurzweil-k2000/model/fwmodel.js';
import { readKrz } from '../js/devices/kurzweil-k2000/disk/krz.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';
import { setUserEquivalents } from '../js/core/mainlib/aliases.js';

const K2 = getDevice('kurzweil-k2000');
const FARM = 'D:/midi/K2000/K2KFARM/ANALEADS.KRZ';

/** The displayed text of a Program Editor field (page, location, offset) in layer L / block. */
function shown(data, page, loc, off, L = 0, block = null) {
  const prog = new Program(data);
  const map = new ProgramMap(prog);
  const e = pageEntries(page).find((x) => x.p.loc === loc && x.p.off === off);
  return formatParam(e.p, map.read(e.p, L, block));
}
const blockText = (data, L, block, off) => {
  const map = new ProgramMap(new Program(data));
  const b = map.dspBlocks(L).find((x) => x.block === block);
  const e = pageEntries(b.page, b.group).find((x) => x.p.off === off);
  return formatParam(e.p, map.read(e.p, L, block));
};

/** A JP-8080 patch: SAW + SQUARE an octave up, filter, mono (as tests/translators.test.js). */
async function jpPatch(osc1 = 5) {
  const def = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const obj = def.objects.find((o) => o.key === 'patch');
  const raw = obj.init();
  raw.set([...'BA Translate    '].map((c) => c.charCodeAt(0)));
  raw[0x1e] = osc1; raw[0x21] = 0; raw[0x22] = 1; raw[0x23] = 37;
  raw[0x29] = 70; raw[0x2a] = 90; raw[0x2e] = 100;
  raw[0x47] = 1;
  return { def, obj, patch: patchFromObject(getDevice('roland-jp8080'), def, obj, raw) };
}

test('K2000 programs: settings listed by the Program Editor\'s pages, with the K2000\'s texts', () => {
  const data = templateProgram();
  const s = programSettings(data);
  assert.equal(s.Program['Pitch Bend Range'], '200ct');
  assert.equal(s['Layer 1 / Keymap'].KeyMap, '1 Grand Piano', 'ROM keymap named from the base ROM list');
  assert.equal(s['Layer 1 / Pitch'].Coarse, '0ST');
  assert.equal(s['Layer 1 / AMPENV'].Mode, 'Natural');
  assert.equal(s['Layer 1 / Algorithm'].Algorithm, '1 3-A');
  assert.equal(s['Layer 1 / Layer']['Enable sense'], 'Norm', 'the editor\'s names for unnamed rows');
  assert.ok(s['Layer 1 / LFOs']['LFO1 Shape'].endsWith('Sine'));
  // a K2000 patch carries them (objects named from the patch: a RAM keymap)
  const prog = Uint8Array.from(data);
  const p0 = new Program(prog);
  const cal = p0.segment(0, 0x40);
  prog[cal.offset + 12] = 0; prog[cal.offset + 13] = 200; // keymap 200 (RAM)
  const patch = k2000Patch(K2, { name: 'Test', kind: 'program', objs: [{ type: 132, id: 200, name: 'Test', data: prog }, { type: 133, id: 200, name: 'My Map', data: new Uint8Array(8) }] });
  assert.equal(patch.settings['Layer 1 / Keymap'].KeyMap, '200 My Map');
  assert.equal(patch.settings.Program.Name, 'Test');
  assert.equal(patch.settings.Keymaps['Keymap 1'], '200 My Map');
  assert.equal(patch.common.osc[0].wave, 'k2000-keymap:200', 'a RAM keymap without audio in the patch');
  assert.equal(patch.common.extra.family, 'kurzweil-k2000');
});

test('K2000 program -> shared model: keymap, filter, envelopes and LFOs from the displayed values', () => {
  // the default program with keymap 151 Sawtooth, a 4-pole low pass at 440 Hz, AMPENV in User mode
  const d = templateProgram();
  const r = programFromCommon({ osc: [{ wave: 'saw' }], filter: { type: 'lpf', slope: 24, cutoff: 57 / 127, resonance: 0.5, keyTrack: 0.5, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.3 } }, amp: { env: { attack: 0.2, decay: 0.4, sustain: 0.8, release: 0.5 } }, lfo: [{ wave: 'triangle', rate: 0.5 }] });
  assert.deepEqual(r.choices, []);
  assert.equal(r.report.approximated.length, 0, r.report.approximated.join());
  assert.equal(shown(r.data, 0x53, 0x11f, 12), '151');
  assert.equal(new ProgramMap(new Program(r.data)).dspBlocks(0)[0].name, '4POLE LOPASS W/SEP');
  assert.equal(blockText(r.data, 0, 1, 2), 'A 4 440Hz', 'cutoff on the K2000\'s own scale');
  assert.equal(blockText(r.data, 0, 1, 4), '50ct/key');
  assert.equal(blockText(r.data, 0, 1, 6), 'ENV2', 'ENV2 on the filter frequency');
  assert.equal(blockText(r.data, 0, 1, 7), '5400ct');
  assert.equal(shown(r.data, 0x56, 0x112, 2), 'User', 'AMPENV used, not the natural envelope');
  assert.equal(shown(r.data, 0x56, 0x10f, 8), '80%', 'sustain = Dec1 level');
  const c = programToCommon(r.data);
  assert.equal(c.osc[0].wave, 'saw', 'keymap 151 Sawtooth is the alias table\'s saw');
  assert.equal(c.filter.type, 'lpf');
  assert.equal(c.filter.slope, 24);
  assert.ok(Math.abs(c.filter.cutoff - 57 / 127) < 1e-9);
  assert.ok(Math.abs(c.filter.resonance - 0.5) < 0.05);
  assert.ok(Math.abs(c.filter.envDepth - 0.5) < 0.01);
  for (const k of ['attack', 'decay', 'sustain', 'release']) assert.ok(Math.abs(c.amp.env[k] - { attack: 0.2, decay: 0.4, sustain: 0.8, release: 0.5 }[k]) < 0.03, `amp ${k}`);
  assert.equal(c.lfo[0].wave, 'triangle');
  assert.ok(Math.abs(c.lfo[0].rate - 0.5) < 0.03);
  void d;
});

test('K2000 <-> K2000 through the Head Library is exact; other instruments translate both ways', async () => {
  const d = programFromCommon({ osc: [{ wave: 'saw' }, { wave: 'square', coarse: 12 }], filter: { type: 'lpf', cutoff: 0.5 } }).data;
  const patch = k2000Patch(K2, { name: 'K2 Saw', kind: 'program', objs: [{ type: 132, id: 201, name: 'K2 Saw', data: d }] });
  const same = objectFromPatch(K2, { deviceIds: [] }, K2000_PROGRAM, { ...patch, device: { ...patch.device, id: 'other' } });
  assert.deepEqual(Array.from(same.data), Array.from(d), 'family data restored byte for byte');

  // two oscillators -> two layers with their keymaps and pitch
  const p = new Program(d);
  assert.equal(p.layers.length, 2);
  assert.equal(shown(d, 0x53, 0x11f, 12, 1), '154');
  assert.equal(shown(d, 0x55, 0x11f, 18, 1), '12ST');
  assert.equal(p.data[p.common.find((s) => s.tag === 0x08).offset + 2], 2, 'the header counts the layers');

  // a JP-8080 patch into a K2000 program
  const { patch: jp } = await jpPatch();
  const res = objectFromPatch(K2, { deviceIds: [] }, K2000_PROGRAM, jp);
  assert.equal(res.mode, 'translate');
  const c = programToCommon(res.data);
  assert.deepEqual(c.osc.map((o) => o.wave), ['saw', 'square']);
  assert.equal(c.osc[1].coarse, 12, 'OSC2 an octave up');
  assert.equal(c.voice.mode, 'mono');
  assert.equal(c.filter.type, 'lpf');
  assert.ok(res.report.dropped.some((x) => /sync/.test(x)));
  // the packed program goes to Disk Import like a file's
  const kp = translatedK2000Patch(K2, jp, res.data, 200);
  assert.equal(kp.native.objects[0].name, 'BA Translate');
  const krz = await krzFromPatches([kp], async () => null);
  assert.deepEqual(krz.objects.map((o) => `${o.type}:${o.id}`), ['132:200']);

  // and the K2000 program into a JP-8080
  const { def, obj } = await jpPatch();
  const back = objectFromPatch(getDevice('roland-jp8080'), def, obj, patch);
  assert.equal(back.mode, 'translate');
  assert.equal(back.data[0x1e], 5, 'OSC1 SAW');
  assert.equal(back.data[0x21], 0, 'OSC2 SQUARE');
});

test('K2000 translation: open choices for waves the base ROM has no keymap of', async () => {
  const sup = programFromCommon({ osc: [{ wave: 'supersaw' }], lfo: [{ wave: 'sample-hold' }] });
  const ks = sup.choices.find((x) => x.what === 'Keymap');
  assert.equal(ks.suggested, 151, 'super saw -> Sawtooth (near)');
  assert.ok(ks.options.some(([v, l]) => v === 154 && l === '154 Square Wave'));
  assert.ok(sup.choices.some((x) => x.what === 'LFO 1 shape'));
  // the answer goes through apply(): Square Wave
  ks.apply(sup.data, 154, templateProgram());
  assert.equal(shown(sup.data, 0x53, 0x11f, 12), '154');
  // the user's equivalents decide it
  setUserEquivalents([{ kind: 'osc-wave', names: ['SUPER SAW', 'Square Wave'] }]);
  try {
    const { patch } = await jpPatch(0);
    assert.equal(patch.common.osc[0].wave, 'supersaw');
    const r = objectFromPatch(K2, { deviceIds: [] }, K2000_PROGRAM, patch);
    assert.ok(!r.choices.some((x) => x.what === 'Layer 1 keymap'), 'the equivalent makes Square Wave exact');
    assert.equal(shown(r.data, 0x53, 0x11f, 12), '154');
  } finally { setUserEquivalents([]); }
});

test('K2000 programs from a .KRZ file translate (D:/midi, skipped when absent)', { skip: !fs.existsSync(FARM) }, async () => {
  const b = fs.readFileSync(FARM);
  const krz = await readKrz({ name: FARM, size: b.length, read: async (o, n) => new Uint8Array(b.subarray(o, o + n)) });
  const progs = krz.objects.filter((o) => o.type === 132);
  for (const o of progs) {
    const c = programToCommon(o.data, patchContext([o]));
    assert.ok(c.osc.length >= 1, o.name);
    const sem = { ...c };
    delete sem.extra;
    const r = programFromCommon(sem);
    const again = programToCommon(r.data);
    assert.deepEqual(again.osc.map((x) => x.wave), c.osc.slice(0, 3).map((x) => (/^(sample|k2000-keymap):/.test(x.wave) ? again.osc[0].wave : x.wave)), `${o.name}: waves`);
    if (c.filter.type) assert.equal(again.filter.type, c.filter.type, `${o.name}: filter type`);
  }
  // Duke Lead 1: keymap 151, a 4-pole low pass at A 4
  const duke = programToCommon(progs.find((o) => o.name === 'Duke Lead 1').data);
  assert.equal(duke.osc[0].wave, 'saw');
  assert.equal(duke.filter.slope, 24);
  assert.ok(Math.abs(duke.filter.cutoff - 57 / 127) < 1e-9, 'A 4 is step 57 from C 0');
});
