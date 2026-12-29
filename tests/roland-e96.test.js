// Roland E-96, E-86, RA-95 (docs/devices/roland-e96.md), EM-15 and EM-10 (roland-em15.md) against the MIDI Implementations of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import e96 from '../js/devices/defs/roland-e96.js';
import e86 from '../js/devices/defs/roland-e86.js';
import ra95 from '../js/devices/defs/roland-ra95.js';
import em15 from '../js/devices/defs/roland-em15.js';
import em10 from '../js/devices/defs/roland-em10.js';
import { EM10_STYLES, EM10_TONES, EM15_STYLES, EM15_TONES, ORIENT_NOTES } from '../js/devices/defs/roland-em15-data.js';
import { E96_STYLES, E86_STYLES, RA95_TONES, TONES } from '../js/devices/defs/roland-e96-data.js';
import { PART_SWITCHES } from '../js/devices/defs/roland-e96-arranger.js';

const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const page = (def) => def.objects.find((o) => o.key === 'arranger'), par = (def, k) => { const p = page(def).params.find((x) => x.key === k); assert.ok(p, k); return p; };
const styleOf = (list, name) => list.find(([n]) => n === name)?.slice(1);

test('styles as the charts print them', () => {
  assert.equal(E86_STYLES.length, 64); assert.equal(E96_STYLES.filter(([n]) => !/USA/.test(n)).length, 64);
  assert.deepEqual(['A11 Metal', 'A27 16Beat3', 'A48 Dixie', 'A61 SambaRio', 'A88 S Boogie', 'A74 Foxtrot (USA)', 'A88 B\'Grass (USA)', 'A13 PopRap (USA)'].map((n) => styleOf(E96_STYLES, n)), [[1, 18], [7, 23], [11, 3], [27, 6], [10, 15], [34, 3], [16, 7], [33, 4]]);
  assert.deepEqual(['11 Rock1', '28 16Beat4', '48 Charlest', '58 Tango', '72 Sw Waltz', '78 Country', 'U8 User style'].map((n) => styleOf(E86_STYLES, n)), [[1, 9], [7, 13], [11, 4], [26, 4], [17, 11], [16, 5], [0x78, 7]]);
  assert.equal(TONES.length, 128); assert.equal(TONES.reduce((n, t) => n + t.length, 0), 241);
});

test('style, section, user program and part switch go out on their channels', () => {
  const d = page(e96).init(); assert.deepEqual([...d.slice(0, 2)], [9, 13]);
  d[2] = 1; d[3] = 4; assert.deepEqual(par(e96, 'style').send(1, {}, d).map(hex), ['b9 00 01', 'b9 20 14', 'c9 40']); d[3] = 12; assert.deepEqual(par(e96, 'section').send(12, {}, d).map(hex), ['c9 70']);
  assert.equal(PART_SWITCHES.length, 17); assert.deepEqual(par(e96, 'sw14').send(0, {}, d).map(hex), ['bd 63 4f', 'bd 62 14', 'bd 06 00', 'bd 63 7f', 'bd 62 7f']);
  const p = page(e86).init(); p[4] = 65; assert.deepEqual(par(e86, 'program').send(65, {}, p).map(hex), ['bd 00 78', 'bd 20 00', 'cd 40']); assert.equal(par(e86, 'program').options[65][1], 'B11'); p[4] = 0; assert.deepEqual(par(e86, 'program').send(0, {}, p).map(hex), ['bd 00 7f', 'bd 20 00', 'cd 00']);
  assert.ok(!page(e86).params.some((x) => /^sw/.test(x.key))); assert.ok(!page(e96).params.some((x) => x.key === 'program'));
});

test('the page follows the unit, and the demo unit follows the page', () => {
  for (const def of [e96, e86]) {
    const o = page(def); let d = o.init(); const from = o.init(); from[2] = 20; from[3] = 6; if (def === e86) from[4] = 100;
    const all = [...o._style(from), ...(def === e86 ? o._program(from) : [])], sim = def.simulate(); for (const m of all) { d = o.receive(m, d) ?? d; sim.handle(Uint8Array.from(m)); }
    assert.deepEqual(d, from, def === e96 ? 'E-96' : 'E-86'); assert.deepEqual(sim.state.arranger, from);
  }
  let d = page(e96).init(); for (const m of par(e96, 'sw10').send(0, {}, d)) d = page(e96).receive(m, d) ?? d; assert.equal(d[5], 0); assert.equal(d.filter((x, i) => i > 5 && x === 0).length, 0);
});

test('the GS module: kits, no version request, leaving GS mode', async () => {
  for (const def of [e96, e86]) { assert.equal(def.fromDocs, true); assert.equal(def.probe, undefined); assert.equal(def.identity, false); }
  const kits = (def) => def._test.GS.memory && JSON.stringify(def.objects.flatMap((o) => (typeof o.params === 'function' ? [] : o.params ?? [])).flatMap((p) => (Array.isArray(p.options) ? p.options.map((x) => x[1]) : [])));
  assert.match(kits(e86), /JAZZ/i); assert.doesNotMatch(kits(e96), /"[^"]*JAZZ"/);
  const sent = [], leave = e96.objects[1].actions.find((a) => a.label === 'Leave GS mode'); await leave.run({ ctx: {}, confirm: async () => true, send: (m) => sent.push(hex(m)) }); assert.deepEqual(sent, ['f0 41 10 42 12 40 00 7f 7f 42 f7']);
  assert.equal(await leave.run({ ctx: {}, confirm: async () => false, send: () => assert.fail('sent') }), false);
});

test('RA-95, EM-15 and EM-10: their tones, styles and drum sets', () => {
  const tone = (list, pc, bank) => list[pc].find(([b]) => b === bank)?.[1], count = (l) => l.reduce((n, t) => n + t.length, 0);
  assert.equal(count(RA95_TONES), 240); assert.equal(tone(RA95_TONES, 0x18, 0x18), undefined); assert.equal(tone(RA95_TONES, 0x7d, 9), 'Burst Noise');
  assert.equal(count(EM15_TONES), 248); assert.equal(count(EM10_TONES), 226); assert.deepEqual([tone(EM15_TONES, 85, 116), tone(EM15_TONES, 125, 116), tone(EM15_TONES, 118, 8), tone(EM10_TONES, 85, 116)], ['JVAccord', 'MizmarDu', '808 Tom', undefined]);
  assert.deepEqual([EM15_STYLES.length, EM10_STYLES.length], [64, 64]); assert.deepEqual([EM15_STYLES[0], EM15_STYLES[63], EM10_STYLES[45], EM10_STYLES[63]], [['11 Maks-Mlf', 50, 28], ['88 Reggae', 8, 9], ['66 PopRock', 39, 14], ['88 P Jazz', 12, 19]]);
  assert.deepEqual([ORIENT_NOTES[0], ORIENT_NOTES.find(([n]) => n === 65), ORIENT_NOTES.at(-1)], [[28, 'Zaghruta Loop'], [65, 'Tabla Dom'], [87, 'Jingle Bell']]);
  for (const def of [ra95, em15, em10]) { assert.ok(!page(def).params.some((p) => p.key === 'basicCh' || /^sw/.test(p.key))); const d = page(def).init(); assert.equal(par(def, 'style').send(0, {}, d).length, 3); assert.ok(def.simulate().handle(Uint8Array.from([0xf0, 0x41, 0x10, 0x42, 0x11, 0x40, 0x01, 0x30, 0, 0, 1, 0x0e, 0xf7]))?.length, def.deviceIds[0]); }
});
