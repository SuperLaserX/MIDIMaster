// Korg volca nubass (korg-volca-nubass*.js): the MIDI IN only link, the knobs' CCs and PITCH's cents, the pattern
// format and its 4C dump, the simulator, the Head Library translators, and the messages checked against the 1.07
// firmware in an emulator (tests/korg-volca-nubass.vectors.json, re/korg/nubass/tools: Unicorn running the receiver).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T, SOUND_PARAMS, initSound } from '../js/devices/defs/korg-volca-nubass.js';
import * as P from '../js/devices/defs/korg-volca-nubass-pattern.js';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { pitchCents, ccForCents, FAMILY } from '../js/devices/defs/korg-volca-nubass-translate.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const sound = obj('sound');
const pattern = obj('pattern');
const U = (m) => Uint8Array.from(m);
const hex = (m) => Buffer.from(m).toString('hex');
const VECTORS = JSON.parse(readFileSync(new URL('./korg-volca-nubass.vectors.json', import.meta.url), 'utf8'));

test('nubass: MIDI IN only, the port, what it cannot do', () => {
  const l = def.link({ output: 'NuBass 9', input: '' });
  assert.equal(l.short, 'MIDI IN');
  assert.ok(!l.can.includes('reply'), 'nothing comes back: no MIDI OUT');
  assert.ok(!l.can.includes('pc'), 'no program change');
  assert.ok(l.can.includes('cc') && l.can.includes('notes') && l.can.includes('sysex'));
  assert.ok(def.ports.output.test('NuBass 9'));
  assert.ok(!def.identity, 'it has no identity reply');
  assert.ok(!def.requests?.length && !def.fullDump, 'no dumps to ask for');
  for (const o of def.objects) assert.ok(!o.fetch && !o.request && !o.slots?.fetch, `${o.key}: nothing to read`);
  assert.equal(pattern.needs, 'sysex');
});

test('nubass: PITCH as the firmware turns a CC into cents (0x0800E708, table 0x080194B4)', () => {
  assert.equal(pitchCents(64), 0);
  for (let v = 58; v <= 70; v++) assert.equal(pitchCents(v), 0, `${v}: the dead zone either side of the middle`);
  assert.equal(pitchCents(71), 0);
  assert.equal(pitchCents(72), 8);
  assert.equal(pitchCents(80), 72);
  assert.equal(pitchCents(81), 90);
  assert.equal(pitchCents(100), 525);
  assert.equal(pitchCents(126), 1175);
  assert.equal(pitchCents(127), 1200);
  assert.equal(pitchCents(1), -1200);
  assert.equal(pitchCents(0), -1200);
  assert.equal(pitchCents(28), -525);
  for (let v = 0; v < 128; v++) assert.equal(pitchCents(ccForCents(pitchCents(v))), pitchCents(v));
  const p = SOUND_PARAMS[0];
  assert.equal(p.format(100), '+525 cents');
  assert.equal(p.parse('+525 cents'), 100);
  assert.equal(p.parse('-1200'), 0);
});

test('nubass: the knobs go as CC 40-50 on the channel', () => {
  assert.deepEqual(SOUND_PARAMS.map((p) => p.cc), [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50]);
  assert.deepEqual(SOUND_PARAMS.map((p) => p.label), ['PITCH', 'SATURATION', 'LEVEL', 'CUTOFF', 'PEAK', 'ATTACK', 'DECAY', 'EG INT', 'ACCENT', 'LFO RATE', 'LFO INT']);
  assert.deepEqual(sound.sendParam(SOUND_PARAMS[3], 99, null, { channel: 5 }), [0xb5, 43, 99]);
  const all = sound.sendAll.build(initSound(), { channel: 0 });
  assert.equal(all.length, 11);
  assert.deepEqual(all[0], [0xb0, 40, 64]);
  const sent = sound.actions.map((a) => { const out = []; a.run({ send: (m) => out.push(m) }); return out[0]; });
  assert.deepEqual(sent, [[0xfa], [0xfb], [0xfc]]);
  assert.match(def.describe(U([0xb0, 40, 100])), /VTO PITCH \+525 cents/);
  assert.match(def.describe(U([0xb0, 43, 7])), /VCF CUTOFF 7/);
});

test('nubass: the pattern dump packs 960 bytes Korg\'s way and back', () => {
  const d = P.factoryPattern(4);
  const m = P.msg.pattern(3, 15, d);
  assert.equal(m.length, 10 + P.PACKED);
  assert.equal(P.PACKED, 1098);
  assert.deepEqual(m.slice(0, 9), [0xf0, 0x42, 0x33, 0x00, 0x01, 0x4f, 0x4c, 15, 0]);
  const x = P.parse(m);
  assert.equal(x.fn, 0x4c); assert.equal(x.ch, 3); assert.equal(x.n, 15);
  assert.deepEqual(x.data, d);
  assert.deepEqual(P.parse(P.msg.current(0, d)).data, d);
  assert.deepEqual(P.unpack(P.pack(Uint8Array.from({ length: 960 }, (_, i) => (i * 37) & 255))), Uint8Array.from({ length: 960 }, (_, i) => (i * 37) & 255));
  assert.match(def.describe(U(m)), /memory 16 \(written and saved\)/);
  assert.match(def.describe(U(P.msg.current(0, d))), /does not use it/);
  assert.match(def.describe(U(P.msg.patternRequest(0, 2))), /no MIDI OUT/);
});

const files = firmware('korg/volca nubass/volca_nubass_updater_0107.zip');
test('nubass factory patterns: the tables here are those of the 1.07 update', { skip: !files && NO_FIRMWARE }, async () => {
  assert.deepEqual(await P.firmware.read(files), P.firmware.tables());
});
test('nubass: init and demo hold no factory pattern', () => {
  const rom = new Set(Array.from({ length: 10 }, (_, n) => P.factoryPattern(n).join()));
  for (const d of [pattern.init(), def.simulate().state.current, ...def.simulate().state.patterns]) assert.ok(P.isPattern(d) && !rom.has(d.join()));
});

test('nubass: factory patterns and CLEAR ALL', () => {
  for (let n = 0; n < 16; n++) assert.ok(P.isPattern(P.factoryPattern(n)), `factory ${n + 1}`);
  assert.deepEqual(P.factoryEmpty(), [10, 11, 12, 13, 14, 15]);
  const c = P.initPattern();
  assert.equal(readParam(c, pattern.params.find((p) => p.key === 's1on')), 0);
  assert.equal(readParam(c, pattern.params.find((p) => p.key === 's1act')), 1);
  assert.equal(readParam(c, pattern.params.find((p) => p.key === 's1note')), 128);
  const f = P.initPattern(); P.setStepOn(f, 0, true); P.setSlide(f, 0, 1);
  assert.equal(readParam(f, pattern.params.find((p) => p.key === 's1note')), 0x28);
  assert.equal(readParam(f, pattern.params.find((p) => p.key === 's1slide')), 1);
  const m = P.initPattern(); m[P.O.motionOn] = 1; P.setMotion(m, 0, 6, 0, 0x7b);
  assert.equal(readParam(m, pattern.params.find((p) => p.key === 'motion')), 1);
  assert.equal(P.getMotion(m, 0, 6, 0), 0x7b);
  assert.equal(P.KNOBS[P.SLOT_CC[6]][0], 'ATTACK');
  assert.equal(P.getMotion(m, 0, 0, 0), P.NO_MOTION);
});

test('nubass: editing a pattern as the panel does', () => {
  const d = P.initPattern();
  const p = (k) => pattern.params.find((x) => x.key === k);
  writeParam(d, p('s3on'), 1);
  assert.deepEqual([...d.slice(0x3c + 16, 0x3c + 20)], P.NOTE_ON_EMPTY, 'an empty step switched on gets E2 (0x080166DC)');
  assert.equal(d[P.O.on], 0b100);
  writeParam(d, p('s3note'), 0x2b);
  assert.equal(d[0x3c + 16], 0x2b); assert.equal(d[0x3c + 18], 0x2b - 0x21, 'the button lit: a key A1-C3');
  writeParam(d, p('s3note'), 60);
  assert.equal(d[0x3c + 18], (60 % 12 + 3) % 12, 'a note outside the keys: its place from A');
  writeParam(d, p('s3slide'), 2);
  assert.equal(d[P.O.slide + 2], 2); assert.equal(d[P.O.slideMask], 0b100); assert.equal(d[0x3c + 17], 0xd8);
  writeParam(d, p('s3slide'), 0);
  assert.equal(d[P.O.slideMask], 0); assert.equal(d[0x3c + 17], 0);
  writeParam(d, p('s16act'), 0);
  assert.equal(d[P.O.active + 1], 0x7f);
  // motion: a step new to motion takes the value in all four samples; — clears the step
  writeParam(d, p('m3s5j2'), 90);
  assert.deepEqual([0, 1, 2, 3].map((j) => P.getMotion(d, 4, 3, j)), [90, 90, 90, 90]);
  writeParam(d, p('m3s5j0'), 10);
  assert.deepEqual([0, 1, 2, 3].map((j) => P.getMotion(d, 4, 3, j)), [10, 90, 90, 90]);
  assert.equal(d[P.O.mFlags + 3], 1); assert.equal(d[P.O.mMasks + 6], 0b10000);
  writeParam(d, p('m3s5j1'), P.NO_MOTION);
  assert.equal(d[P.O.mFlags + 3], 0); assert.equal(P.getMotion(d, 4, 3, 0), P.NO_MOTION);
  // the panel memory is shown, not edited
  for (const x of pattern.params.filter((q) => q.group === 'Panel memory')) assert.equal(x.readOnly, true, x.key);
  // every byte of the pattern has a parameter, or is the PTHD mark, or is set with one: the slide mask (0x0A, SLIDE),
  // the motion flags and step masks (0x37C, 0x388: the motion values)
  const seen = new Set([0, 1, 2, 3, 0x0a, 0x0b, ...Array.from({ length: 11 }, (_, k) => P.O.mFlags + k), ...Array.from({ length: 22 }, (_, k) => P.O.mMasks + k)]);
  for (const x of pattern.params) for (let i = 0; i < (x.size || 1); i++) seen.add(x.offset + i);
  for (let i = 0; i < P.SIZE; i++) assert.ok(seen.has(i), `byte ${i} (${i.toString(16)}h) has no parameter`);
  // the grids
  const g = P.stepsGrid({ params: pattern.params });
  assert.equal(g.lanes.length, 6);
  for (const l of g.lanes) assert.equal(l.steps.filter(Boolean).length, 16, l.label);
  const mg = P.motionGrid({ params: pattern.params, data: P.demoPattern(1) });
  assert.equal(mg.length, 64);
  for (const l of mg.lanes) assert.equal(l.steps.filter(Boolean).length, 64, l.label);
  assert.equal(mg.groups.filter((x) => !x.folded).map((x) => x.label).join(), 'CUTOFF');
});

test('nubass: the pattern page sends to the memory chosen, asking first', async () => {
  T.unit.memory = 4;
  const m = pattern.sendAll.build(P.factoryPattern(2), { channel: 1 });
  assert.deepEqual(m.slice(0, 9), [0xf0, 0x42, 0x31, 0x00, 0x01, 0x4f, 0x4c, 4, 0]);
  assert.match(pattern.sendAll.question(), /memory 5/);
  assert.deepEqual(pattern.fromSyx([U(pattern.toSyx(P.factoryPattern(2), { channel: 0 }))]), P.factoryPattern(2));
  T.unit.memory = 0;
  let got = null;
  await pattern.actions[0].run({ form: async () => ({ n: '6' }), setData: (d) => { got = d; } });
  assert.deepEqual(got, P.factoryPattern(6));
  assert.match(def.sendQuestion([U(P.msg.pattern(0, 2, P.initPattern()))]), /memory 3/);
  assert.equal(def.sendQuestion([U([0xb0, 40, 1])]), null);
  const items = def.libraryItems([U(P.msg.pattern(0, 7, P.factoryPattern(1))), U([0xb0, 40, 1])]);
  assert.equal(items[0].object, 'pattern'); assert.equal(items[0].label, 'Pattern 8');
  assert.equal(items[1].object, undefined);
});

test('nubass: the editor\'s messages, as the 1.07 receiver took them in the emulator', () => {
  assert.equal(VECTORS.firmware, 'volca nubass 1.07');
  for (const v of VECTORS.vectors) assert.ok(v.ok, v.name);
  const by = new Map(VECTORS.vectors.map((v) => [v.name, v.msgs]));
  const same = (name, msgs) => { assert.ok(by.has(name), name); assert.deepEqual(by.get(name), msgs.map(hex), name); };
  // the same messages built again with the editor (re/korg/nubass/tools/vectors.mjs)
  for (const channel of [0, 9]) for (const p of sound.params) for (const v of [0, 1, 63, 64, 100, 127]) same(`ch${channel + 1} ${p.label} ${v}`, [sound.sendParam(p, v, null, { channel })]);
  for (let v = 0; v < 128; v++) same(`PITCH ${v} = ${pitchCents(v)} cents`, [[0xb0, 40, v]]);
  same('Send the knobs', sound.sendAll.build(Uint8Array.from([3, 17, 29, 41, 53, 65, 77, 89, 101, 113, 125]), { channel: 0 }));
  for (const a of sound.actions) { const out = []; a.run({ send: (m) => out.push(m) }); same(`action ${a.label}`, out); }
  const edited = P.initPattern();
  P.setStepOn(edited, 0, true); P.setStepOn(edited, 5, true);
  P.setNote(edited, 5, 0x24); P.setNote(edited, 7, 0x50);
  P.setSlide(edited, 0, 2); P.setSlide(edited, 5, 1);
  edited[P.O.trps + 3] = 2; edited[P.O.acc + 4] = 1; edited[P.O.acc + 9] = 2;
  P.setMotion(edited, 2, 0, 1, 99); P.setMotion(edited, 2, 6, 0, 5); P.setMotion(edited, 15, 10, 3, 127);
  edited[P.O.motionOn] = 1;
  const pats = [...Array.from({ length: 10 }, (_, n) => [`demo ${n + 1}`, P.demoPattern(n)]), ['edited', edited]];
  for (const [label, d] of pats) {
    for (const mem of label === 'edited' ? [0, 1, 15] : [0, 15]) {
      T.unit.memory = mem;
      same(`pattern ${label} -> memory ${mem + 1}`, [pattern.sendAll.build(d, { channel: 0 })]);
    }
  }
  T.unit.memory = 0;
  same('current pattern (40) is not used', [P.msg.current(0, edited)]);
  same('pattern 17 (no such memory)', [P.msg.pattern(0, 16, edited)]);
});

test('nubass: the simulator acts as the receiver does', () => {
  const sim = def.simulate();
  const st = sim.state;
  for (const v of VECTORS.vectors) for (const m of v.msgs) assert.equal(sim.handle(U(Buffer.from(m, 'hex'))), null, 'it never answers');
  const s2 = def.simulate().state;
  const h = def.simulate();
  for (const m of sound.sendAll.build(Uint8Array.from([3, 17, 29, 41, 53, 65, 77, 89, 101, 113, 125]), { channel: 0 })) h.handle(U(m));
  assert.deepEqual([...h.state.knobs], [3, 17, 29, 41, 53, 65, 77, 89, 101, 113, 125]);
  h.handle(U([0xb1, 40, 5]));
  assert.equal(h.state.knobs[0], 3, 'another channel');
  const off = def.simulate({ rxShort: false });
  off.handle(U([0xb0, 40, 5]));
  assert.equal(off.state.knobs[0], 64, 'RX Short Message off');
  h.handle(U([0xe0, 0x7f, 0x7f])); assert.equal(h.state.bend, 512);
  h.handle(U([0xe0, 0, 0])); assert.equal(h.state.bend, -512);
  h.handle(U([0x90, 45, 100])); assert.deepEqual(h.state.held, [45]);
  h.handle(U([0x90, 45, 0])); assert.deepEqual(h.state.held, []);
  // a pattern into memory 1 keeps the panel's own memory; memory 2 takes the bytes as sent
  const d = P.factoryPattern(3); d.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], P.O.panel);
  h.handle(U(P.msg.pattern(0, 0, d)));
  h.handle(U(P.msg.pattern(0, 1, d)));
  assert.deepEqual([...h.state.patterns[0].slice(P.O.panel, P.O.panel + 10)], [0xf0, 0x0a, 0, 0, 5, 6, 0, 0, 0x10, 0]);
  assert.deepEqual(h.state.patterns[1], d);
  const before = h.state.current;
  h.handle(U(P.msg.current(0, d)));
  assert.equal(h.state.current, before, 'the current pattern dump is not used');
  h.handle(U([0xfa])); assert.equal(h.state.playing, true);
  h.handle(U([0xfc])); assert.equal(h.state.playing, false);
  assert.ok(st && s2);
});

test('nubass: Head Library translators', () => {
  const d = Uint8Array.from([100, 20, 90, 70, 30, 10, 80, 60, 50, 40, 25]);
  const c = sound.toCommon(d);
  assert.equal(c.extra.family, FAMILY);
  assert.equal(c.osc[0].coarse, 5); assert.equal(c.osc[0].fine, 25);
  assert.deepEqual(sound.fromCommon(c, initSound()).data, d, 'a nubass sound comes back whole');
  const other = { model: 1, kind: 'patch', osc: [{ wave: 'saw', coarse: -3, fine: 0, level: 0.5 }], filter: { type: 'lpf', cutoff: 0.25, resonance: 1, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.8 } }, lfo: [{ rate: 0.5 }], effects: { delay: { level: 0.3 } } };
  const r = sound.fromCommon(other, initSound());
  assert.equal(pitchCents(r.data[0]), -300);
  assert.equal(r.data[3], 32); assert.equal(r.data[4], 127);
  assert.ok(r.report.dropped.some((x) => /sustain/.test(x)));
  assert.ok(r.report.dropped.some((x) => /effects/.test(x)));
  const pc = pattern.toCommon(P.factoryPattern(5));
  assert.equal(pc.kind, 'sequence');
  assert.deepEqual(pattern.fromCommon(pc, P.initPattern()).data, P.factoryPattern(5));
  const dropped = pattern.fromCommon({ model: 1, kind: 'sequence', extra: { family: 'roland-tr-8s-pattern', memory: 'AAAA' } }, P.initPattern());
  assert.deepEqual(dropped.data, P.initPattern());
  assert.ok(dropped.report.dropped.length);
});
