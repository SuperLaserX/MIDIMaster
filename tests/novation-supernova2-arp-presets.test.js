// SuperNova II / Nova II Mono and Poly preset arpeggio patterns (week of 11/30): the OS's records
// (js/devices/defs/novation-supernova2-arp.js, from tools/novation/h8/arp_presets.mjs) shown read only
// on the Arp patterns page, and named in the Pattern no. lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { writeParam } from '../js/core/model/memmap.js';
import sn2, * as SN from '../js/devices/defs/novation-supernova2.js';
import nova2 from '../js/devices/defs/novation-nova2.js';
import nova from '../js/devices/defs/novation-nova.js';
import sn1 from '../js/devices/defs/novation-supernova.js';
import { MONO_NAMES, POLY_NAMES } from '../js/devices/defs/novation-supernova2-arp.js';
import { firmware as presets } from '../js/devices/defs/novation-supernova2-presets.js';
import { firmware, member, NO_FIRMWARE } from './helpers/firmware.js';

const obj = (def, key) => def.objects.find((o) => o.key === key);
const P = (o, label) => obj(sn2, o).params.find((p) => p.label === label);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const step = (d, s) => [d[3 + 3 * s], (d[4 + 3 * s] << 4) | d[5 + 3 * s]];

test('the tables: 117 mono records (M 011-127), 128 poly records, 128 names each', () => {
  assert.equal(presets.tables().length, 130 * (117 + 128));
  assert.equal(MONO_NAMES.length, 128);
  assert.equal(POLY_NAMES.length, 128);
  assert.equal(MONO_NAMES[0], 'UP');
  assert.equal(MONO_NAMES[127], 'HARM DN3');
  assert.equal(POLY_NAMES[104], 'BD');
});

for (const [zip, one] of [['supernova-ii-keyboard-os-2.zip'], ['nova-ii-keyboard-os2.zip'], ['nova-laptop-os3.zip'], ['supernova-os2.zip'], ['Novation Supernova II EPROM Pack.zip', 'Supernova II Rack OS V2.0 0x03CEE713.BIN']]) {
  const files = firmware(`Novation/${zip}`);
  test(`the tables here are those of ${one ?? zip}`, { skip: !files && NO_FIRMWARE }, async () => {
    assert.deepEqual(await presets.read(one ? await member(files, one) : files), presets.tables());
  });
}
test('Load from firmware is on the Arp patterns page of all four, once; init is no preset', () => {
  for (const def of [sn2, nova2, nova, sn1]) {
    assert.equal(obj(def, 'pattern').actions.filter((a) => a === presets.action).length, 1);
    assert.equal(def.files.filter((f) => f === presets.file).length, 1); assert.equal(typeof def.restore, 'function');
    const init = obj(def, 'pattern').init().slice(1).join();
    for (let n = 11; n < 128; n++) assert.notEqual(SN.presetPattern(13, n).slice(1).join(), init);
  }
});

test('a mono preset: the OS converter 1D840 (highest note, steps, the n-th held note)', () => {
  const d = SN.presetPattern(13, 11); // TB1, record 0
  assert.equal(d[0], 0, 'a mono pattern number');
  assert.equal(d[1], 4, 'highest note');
  assert.equal(d[2], 16, 'No of steps');
  assert.deepEqual(step(d, 0), [1, 127]);
  assert.deepEqual(step(d, 1), [1, 0x80], 'a tie');
  assert.deepEqual(step(d, 2), [3, 37]);
  assert.equal(SN.patternFixup(d)[1], d[1], 'the header is the highest sounding note, as the OS keeps it');
  for (let n = 11; n < 128; n++) { const x = SN.presetPattern(13, n); assert.equal(SN.patternFixup(x)[1], x[1], `M${n}`); }
  assert.equal(SN.presetPattern(13, 10), null, 'RANDOM3 has no record');
  assert.equal(SN.presetPattern(13, 20, 7)[0], 7, 'the editor\'s pattern number is kept when it is mono');
  assert.equal(SN.presetPattern(13, 20, 70)[0], 0, '... and a mono one chosen when it is poly');
});

test('a poly preset: the OS converter 1D8B6 (0, steps, semitones + 64)', () => {
  const d = SN.presetPattern(14, 38); // Bass Trance 3
  assert.equal(d[0], 64);
  assert.equal(d[1], 0);
  assert.equal(d[2], 32);
  assert.deepEqual([0, 1, 2, 7, 30].map((s) => step(d, s)[0] - 64), [0, 0, 12, 13, 24]);
  assert.deepEqual(step(d, 0), [64, 127]);
  assert.deepEqual(step(d, 1), [64, 91]);
  assert.equal(SN.presetPattern(14, 0, 100)[0], 100);
});

test('the Arp patterns page: preset banks with fixed names, Edit without MIDI, no Store', async () => {
  const pat = obj(sn2, 'pattern');
  const banks = pat.slots.banks.map(([b]) => b);
  assert.deepEqual(banks, [15, 16, 17, 13, 14]);
  assert.equal(pat.slots.names(13)[22], 'TB10 UP');
  assert.equal(pat.slots.names(14)[1], '303 Trance 1');
  assert.equal(pat.slots.names(15), null, 'user banks keep their read names');
  assert.equal(pat.slots.writable(13), false);
  assert.equal(pat.slots.writable(14), false);
  assert.equal(pat.slots.writable(15), true);
  assert.equal(pat.slots.slotLabel(13, 5), 'M005');
  const api = { data: pat.init(), ctx: {} }; // no client: presets are not read over MIDI
  const d = await pat.slots.fetch(api, 14, 104);
  assert.deepEqual(d, SN.presetPattern(14, 104, api.data[0]));
  await assert.rejects(pat.slots.fetch(api, 13, 0), /works it out/);
  assert.match(pat.slots.note(13), /built into the SuperNova/);
  // the Nova II has the same tables in its OS and user banks U-V
  assert.deepEqual(obj(nova2, 'pattern').slots.banks.map(([b]) => b), [15, 16, 13, 14]);
});

test('Pattern no.: the preset names for the Mono and Poly banks, the user lists otherwise', () => {
  const prog = obj(sn2, 'program');
  const d = prog.init();
  const bank = P('program', 'Pattern bank');
  const no = P('program', 'Pattern no.');
  assert.ok(bank.relayout);
  writeParam(d, bank, 76);
  assert.equal(view(no, d).options[22][1], '022 TB10 UP');
  writeParam(d, bank, 77);
  assert.equal(view(no, d).options[100][1], '100 DADADADA');
  writeParam(d, bank, 78);
  assert.equal(view(no, d).options[64][1], '064 (poly)');
  const perf = obj(sn2, 'performance');
  const pd = perf.init();
  const pb = P('performance', 'Part arp pattern bank');
  writeParam(pd, pb, 77);
  assert.equal(view(P('performance', 'Part arp pattern no.'), pd).options[0][1], '000 Bass Trance 1');
});
