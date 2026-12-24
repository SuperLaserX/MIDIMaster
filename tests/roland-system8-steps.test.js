// Roland SYSTEM-8: the step sequencer as a step grid (voices with notes, velocities, gates, ties), the
// high-resolution words on the panel value's scale, the plugin's notes and rating (week of 11/30, U5 / U6).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import S8, * as M from '../js/devices/defs/roland-system8.js';
import * as MEM from '../js/devices/defs/roland-system8-mem.js';
import { engineDef } from '../js/devices/defs/roland-system8-engines.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const hex = (a) => Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(' ');
const patchObj = S8.objects.find((o) => o.key === 'patch');
const P = (key) => patchObj.params.find((p) => p.key === key);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const word = (d, o) => { let v = 0; for (let i = 0; i < 8; i++) v = v * 16 + d[o + i]; return v; };
const stepAt = (s) => MEM.S_PATCH3.compact(0x800 + s * 0x800); // compact offset of step s (0-63)

function simClient(sim) {
  return {
    request: (bytes, opts) => new Promise((resolve) => {
      const got = [];
      for (const r of sim.handle(Array.from(bytes)) || []) if (opts.collect({}, r)) { got.push(r); if (opts.complete?.(got)) break; }
      resolve({ messages: got });
    }),
  };
}
const api = (sim) => ({ g: { client: simClient(sim) }, ctx: { deviceId: 0x10, channel: 0 } });
/** What the editor does on a change: write the value, then send what sendParam builds. */
const change = (d, key, v) => { const p = P(key); assert.ok(writeParam(d, p, v), `${key} changed`); return patchObj.sendParam(p, readParam(d, p), d, {}); };

test('step sequencer: one Step sequencer page, the Step 1-64 pages are gone, DUMMY1 / DUMMY2 hidden', () => {
  assert.deepEqual(patchObj.sections.map((s) => s.label), ['Panel', 'Effects / more', 'Chord memory', 'Step sequencer']);
  assert.ok(patchObj.params.every((p) => !/^step\d/.test(p.section ?? '')));
  for (const k of ['dummy1', 'dummy2']) { assert.ok(P(k).hidden); assert.match(P(k).help, /placeholders/); }
  assert.ok(P('s5_note_voice_3').hidden && P('s5_gate_voice_3').hidden && P('s5_note_flag').hidden, 'step bytes are drawn by the grid');
  assert.ok(patchObj.groupInfo.Steps.pattern && patchObj.groupInfo.Steps.wide);
});

test('step grid: voice lanes switch notes on, tie them and rest, one DT1 of the step velocities and flags', () => {
  const d = patchObj.init();
  const c = stepAt(2);
  // step 3, voice 2: a note with velocity 90 into the temporary patch (06 00 ..): step leaf 3 = packed 0x1800, bytes 8-39
  const out = change(d, 'seq_s3_v2', 90);
  assert.equal(hex(out.slice(0, 11)), hex([0xf0, 0x41, 0x10, 0x00, 0x00, 0x7e, 0x12, 0x06, 0x00, 0x30, 0x08]));
  assert.equal(out.length, 7 + 4 + 32 + 2);
  assert.equal(d[c + 8 + 1], 90, 'velocity of voice 2');
  assert.equal(word(d, c + 24), 0b10, 'NOTE FLAG bit 1');
  assert.equal(word(d, c + 32), 0, 'no SLIDE FLAG');
  assert.equal(readParam(d, P('seq_s3_v2')), 90);
  // tie into the next step: NOTE FLAG and SLIDE FLAG bits; the velocity stays
  change(d, 'seq_s3_v2', 128);
  assert.equal(word(d, c + 32), 0b10);
  assert.equal(d[c + 9], 90);
  assert.equal(formatParam(P('seq_s3_v2'), 128), 'tie into the next step');
  // rest: both bits cleared
  change(d, 'seq_s3_v2', 0);
  assert.equal(word(d, c + 24), 0);
  assert.equal(word(d, c + 32), 0);
  // the target area follows the page's choice (performance upper part = 06 20 ..)
  M._test.unit.target = 1;
  assert.equal(hex(change(d, 'seq_s1_v1', 100).slice(7, 11)), '06 20 10 08');
  M._test.unit.target = 0;
});

test('step grid: a chord in one step, a voice switched on takes the note it played in an earlier step', () => {
  const d = patchObj.init();
  writeParam(d, P('s1_note_voice_1'), 60);
  writeParam(d, P('s1_note_voice_2'), 64);
  writeParam(d, P('s1_note_voice_3'), 67);
  for (const v of [1, 2, 3]) writeParam(d, P(`seq_s1_v${v}`), 100);
  assert.equal(word(d, stepAt(0) + 24), 0b111, 'C E G in step 1');
  writeParam(d, P('seq_s5_v2'), 80);
  assert.equal(readParam(d, P('s5_note_voice_2')), 64, 'voice 2 of step 5 plays E 4 as in step 1');
  assert.equal(formatParam(P('s5_note_voice_2'), 64), 'E 4');
  // the grid shows the voices in use and one more, the steps up to LENGTH in pages of 16
  const model = patchObj.groupInfo.Steps.pattern({ data: d });
  assert.deepEqual(model.lanes.map((l) => l.label).filter((l) => /^Voice \d$/.test(l)), ['Voice 1', 'Voice 2', 'Voice 3', 'Voice 4']);
  assert.equal(model.lanes.length, 4 * 3 + 1, 'voice, note and gate lanes, then the mute flag');
  assert.equal(model.length, 16);
  assert.equal(model.end, 16);
  writeParam(d, P('step_seq_length'), 31);
  assert.equal(patchObj.groupInfo.Steps.pattern({ data: d }).length, 32);
  writeParam(d, P('step_seq_last_step'), 40);
  assert.equal(patchObj.groupInfo.Steps.pattern({ data: d }).length, 48);
  const lane = model.lanes.find((l) => l.label === 'Voice 1 note');
  assert.equal(lane.names[60], 'C 4');
  assert.equal(lane.steps[0], P('s1_note_voice_1'));
});

test('step grid edits reach the simulated unit and read back', async () => {
  const sim = S8.simulate();
  const a = api(sim);
  const d = patchObj.init();
  for (const [k, v] of [['s2_note_voice_1', 48], ['seq_s2_v1', 70], ['s2_gate_voice_1', 80], ['seq_s2_v2', 128]]) {
    const p = P(k);
    writeParam(d, p, v);
    for (const m of [patchObj.sendParam(p, readParam(d, p), d, a.ctx)]) sim.handle(m);
  }
  const back = await patchObj.fetch(a);
  for (const k of ['s2_note_voice_1', 'seq_s2_v1', 's2_gate_voice_1', 'seq_s2_v2', 's2_note_flag', 's2_slide_flag']) assert.equal(readParam(back, P(k)), readParam(d, P(k)), k);
  assert.equal(readParam(back, P('seq_s2_v2')), 128);
});

test('recorded knobs: shown only for the steps that hold one, the parameter named as on the unit', () => {
  const d = patchObj.init();
  assert.ok(view(P('s4_assign_1_target'), d).hidden);
  writeParam(d, P('s4_assign_flag'), 1);
  writeParam(d, P('s4_assign_1_target'), 1770);
  assert.ok(!view(P('s4_assign_1_target'), d).hidden);
  assert.ok(view(P('s4_assign_2_target'), d).hidden, 'slot 2 holds nothing');
  assert.equal(formatParam(P('s4_assign_1_target'), 1770), 'FILTER:Cutoff');
  assert.equal(P('s4_assign_1_target').group, 'Recorded knobs');
  assert.ok(patchObj.groupInfo['Recorded knobs'].table);
});

test('high resolution: LFO RATE / FILTER CUTOFF words on the panel scale, even over the knob, typed values exact', () => {
  const d = patchObj.init();
  const p = P('lfo_rate_h');
  assert.deepEqual([p.min, p.max], [0, 25500]);
  assert.equal(p.label, 'LFO RATE (fine)');
  writeParam(d, p, 4000);
  assert.equal(p.format(readParam(d, p)), '40.00');
  writeParam(d, p, 12750);
  const at = p.offset;
  assert.equal(word(d, at), 0x3f000000, 'IEEE float 0.5 = 127.50 / 255');
  // half the knob's turn is half the float range (the raw word made it 99 % of the turn)
  assert.equal(hex(patchObj.sendParam(p, 12750, d, {}).slice(7, 19)), hex([0x05, 0, 0, 0, 3, 0xf, 0, 0, 0, 0, 0, 0]));
  writeParam(d, p, 25500);
  assert.equal(word(d, at), 0x3f800000);
  // a word finer than a hundredth is kept when the same value is written back
  for (let i = 0; i < 8; i++) d[at + i] = [3, 0xe, 2, 0x0, 0xa, 0x0, 0xa, 0x1][i];
  const v = readParam(d, p);
  assert.equal(writeParam(d, p, v), null);
  assert.equal(readParam(d, P('filter_cutoff_h')), 25500, 'OS default 1.0');
});

test('notes and rating: the plugin\'s NOTES text and RATING, labelled as such', () => {
  const d = patchObj.init();
  assert.equal(P('rating').group, 'Notes and rating');
  assert.deepEqual(P('rating').options.map(([, t]) => t), ['None', '1 star', '2 stars', '3 stars']);
  assert.ok(P('comment0').hidden);
  assert.equal(typeof patchObj.groupInfo['Notes and rating'].draw, 'function');
  for (const [i, ch] of [...'Pad for the intro'].entries()) writeParam(d, P(`comment${i}`), ch.charCodeAt(0));
  assert.equal(M.commentOf(d), 'Pad for the intro');
});

test('PLUG-OUT engines share the step grid and the cards after the panel', () => {
  const o = engineDef('JUNO-106').objects[0];
  assert.ok(o.groupInfo.Steps.pattern);
  assert.ok(o.groupInfo['Notes and rating'].draw);
  for (const g of ['Steps', 'Recorded knobs', 'Notes and rating']) assert.ok(o.layout.some((l) => l.group === g), g);
  assert.ok(o.params.some((p) => p.key === 'seq_s64_v8'));
  assert.deepEqual(o.sections.map((s) => s.key), ['panel', 'offpanel', 'effects', 'chord', 'seq']);
});

test('PLUG-OUT "Off the panel" (U14, U16): a page of controls; values the plugin fixes are not shown; 0-255 values are knobs', () => {
  const sys100 = engineDef('SYSTEM-100').objects[0];
  const own = (o) => o.params.filter((p) => p.section === 'offpanel');
  assert.ok(own(sys100).length >= 3 && own(sys100).every((p) => p.hidden), 'FILTER LPF TYPE, PORTA MODE, MOD ASIGN: 0-0 in the plugin');
  assert.ok(!sys100.sections.some((s) => s.key === 'offpanel'), 'no Off the panel page for the SYSTEM-100');
  const SP = (k) => sys100.params.find((p) => p.key === k);
  for (const k of ['phaser', 's_h_lag', 's_h_sample_time']) assert.equal(SP(k).options, undefined, `${k} is a knob`);
  assert.equal(SP('phaser').format(0), 'OFF');
  assert.equal(SP('s_h_lag').format?.(200) ?? '200', '200');
  const juno = engineDef('JUNO-106').objects[0];
  const JP = (k) => juno.params.find((p) => p.key === k);
  assert.equal(JP('effect_depth').options, undefined, 'JUNO-106 Effect Depth: a knob');
  assert.equal(JP('effect_depth').format(0), 'OFF');
  assert.ok(juno.sections.some((s) => s.key === 'offpanel'));
  assert.ok(!juno.groupInfo['Off the panel'].table, 'controls, not a table');
  assert.equal(JP('pitch_attack').input, undefined, 'a 0-255 value off the panel is a knob too');
  assert.equal(JP('input_jack_using').input, 'number', 'a 16-bit word stays a typed number');
  assert.ok(JP('lfo_cv_in').options.length > 1, 'patch cords stay lists');
});

/** The simulated unit's PATCH or PERFORM byte (setup block 01 50 00 07). */
const performByte = (sim) => MEM.parse(sim.handle(MEM.rq1(MEM.SYSTEM_BASE, 0x18))[0]).data[7];

test('Play (U13): bank select and program change, then the loaded sound is written back once the unit shows it', async () => {
  const sim = S8.simulate();
  const sent = [];
  const toasts = [];
  const a = {
    g: { client: simClient(sim), can: () => true }, ctx: { deviceId: 0x10, channel: 0 },
    send: (out) => { for (const m of out) { sent.push(m); sim.handle(m); } },
    toast: (t, kind) => toasts.push([kind, t]),
  };
  M._test.setPlaySettle(0, { tries: 5, ms: 1 });
  assert.equal(performByte(sim), 0, 'PATCH at the start');
  await M._test.playSlot(a, 1, 5);
  assert.deepEqual(sent.slice(0, 3).map(hex), ['b0 00 55', 'b0 20 01', 'c0 05']);
  // the unit flips PATCH or PERFORM at every program change and plays no note while it shows 1 (measured 2026-12-24):
  // the same program change once more, and the unit is back at 0
  assert.deepEqual(sent.slice(3, 6).map(hex), ['b0 00 55', 'b0 20 01', 'c0 05'], 'the program change again');
  assert.equal(sim.state.programChanges, 2);
  assert.equal(performByte(sim), 0, 'Play leaves the unit where it plays notes');
  const back = sent.slice(6).map((m) => M.parse(m)).filter(Boolean);
  assert.equal(back.length, 13 + 17 + 66, 'the three structs of the temporary patch, one DT1 per leaf');
  assert.ok(back.every((p) => p.cmd === 0x12 && MEM.locate(p.addr)?.kind === 'temp' && MEM.locate(p.addr).temp === 0), 'into the temporary patch of patch mode');
  const name = back.find((p) => p.addr === M.A(0x03, 0, 1, 0));
  assert.equal(String.fromCharCode(...Array.from({ length: 8 }, (_, k) => (name.data[2 * k] << 4) | name.data[2 * k + 1])), 'PLG1 A-6', 'the slot\'s sound, unchanged');
  assert.equal(toasts.length, 0);
  // a unit that shows 1 before Play (a program change from elsewhere): one program change is enough
  sim.handle([0xc0, 0x07]);
  assert.equal(performByte(sim), 1);
  sent.length = 0;
  await M._test.playSlot(a, 1, 6);
  assert.equal(sent.filter((m) => (m[0] & 0xf0) === 0xc0).length, 1, 'one program change');
  assert.equal(performByte(sim), 0);
  assert.equal(sent.length, 3 + 96);
  // every Play after that ends at 0 too
  for (const i of [0, 1, 2]) { await M._test.playSlot(a, 2, i); assert.equal(performByte(sim), 0, `Play ${i + 1}`); }
  // a unit that stays at 1 (it does not take the second program change): a warning, nothing written
  sent.length = 0;
  let n = 0;
  const once = { ...a, send: (out) => { for (const m of out) { sent.push(m); if ((m[0] & 0xf0) !== 0xc0 || n++ === 0) sim.handle(m); } } };
  await M._test.playSlot(once, 3, 4);
  assert.equal(performByte(sim), 1);
  assert.match(toasts[0][1], /plays no note/);
  assert.equal(sent.length, 6, 'no sound written back');
  toasts.length = 0;
  sim.handle([0xc0, 0x04]);
  // the unit does not switch (another channel, or performance mode): a warning, nothing written
  sent.length = 0;
  const deaf = { ...a, send: (out) => { for (const m of out) sent.push(m); } };
  await M._test.playSlot(deaf, 2, 9);
  assert.equal(sent.length, 3);
  assert.match(toasts[0][1], /Patch Ch/);
  // over a port without SysEx (USB SYSTEM-8, DIN): the program change only
  sent.length = 0;
  await M._test.playSlot({ ...a, g: { ...a.g, can: (n) => n !== 'sysex' } }, 0, 3);
  assert.equal(sent.length, 3);
  M._test.setPlaySettle(400, { tries: 20, ms: 200 });
  assert.equal(typeof S8.objects.find((o) => o.key === 'plugoutpatch').slots.play, 'function');
  assert.equal(typeof engineDef('JUNO-106').objects[0].slots.play, 'function');
});
