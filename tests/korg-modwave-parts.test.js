// Korg modwave (row 71): the parts mapped from the unit on 2026-12-21: the Scale List's scales and the multisamples (the
// unit's own lists, by uuid), a Sample oscillator's velocity layers, wave sequences (their lanes' steps: a grid made as
// the steps are shown), the Performance arpeggiator, the voice modulators' fixed types. The parts reading re/ (the
// unit's trees, git-ignored) and tools/ skip without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import { SCALES, MULTISAMPLES } from '../js/devices/defs/korg-modwave-lists.js';
import { STEPS } from '../js/devices/defs/korg-modwave-init.js';
import { soundObject, stepParams, _test as T } from '../js/devices/defs/korg-modwave-perf.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIVE = path.join(ROOT, 're/korg/modwave/live71');
const NP = path.join(LIVE, 'newparts');
const TOOL = path.join(ROOT, 'tools/korg/modwave_textcheck.mjs');
const PERF = soundObject('perf');
const PROG = soundObject('prog');
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
const byLeaf = (o, rx) => o.params.find((p) => rx.test(p.meta?.leaf?.key ?? ''));
const info = () => PB.encode(PB.create('ObjectInfo', { name: 'test' }));
const VZ = 'patch.0.data<DwxModel>.oscillator1.pcm_osc.multi_sample_set.velocity_zone';
const vzSegs = M.segsOf(VZ);
/** A Program whose Osc 1 is a Sample oscillator. */
function sampleProg() {
  const d = PROG.init();
  byLeaf(PROG, /^patch\.0\.data<DwxModel>\.oscillator1\.oscillator_type\.value$/).set(d, 2);
  return d;
}

test('modwave parts: the scales and multisamples are the unit\'s lists, named by their uuids', () => {
  assert.equal(SCALES.length, 25);
  assert.deepEqual(SCALES[0][1], 'Equal Temperament');
  const rows = MULTISAMPLES.split('\n');
  assert.equal(rows.length, 2355);
  // the unit's list (the link's, 2026-12-21): every factory row's uuid as the editor makes it
  const file = path.join(NP, 'multisamples.json');
  if (fs.existsSync(file)) {
    const unit = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = Array.isArray(unit) ? unit : unit.list || unit.items || [];
    const hexOf = (x) => (typeof x === 'string' && /^[0-9a-f]+$/i.test(x) ? x.toLowerCase() : Buffer.from(x, 'base64').toString('hex'));
    const names = new Map(list.map((r) => [hexOf(r.uuid ?? r[0]), String(r.name ?? r[1])]));
    let same = 0;
    for (let u = 1; u <= rows.length; u++) if (names.get(M.hex(T.MS_LIST.bytesOf(u))) === rows[u - 1].split('|')[1]) same++;
    assert.equal(same, rows.length, 'every row\'s uuid names it on the unit');
  }
  // each factory multisample's Start Offsets (the unit's descriptor, swept 2026-12-21): 1190 have some
  assert.equal(rows.filter((r) => r.split('|').length > 2).length, 1190);
  assert.ok(rows.every((r) => /^\d+\.\d+\|[^|]+(\|[1-8]+)?$/.test(r)));
  // a user's multisample (not in the list): numbered from 10000, named when the link lists it
  const x = '00112233445566778899aabbccddeeff';
  const u = T.MS_LIST.uOf(M.unhex(x));
  assert.ok(u >= 10000);
  T.MS_LIST.setNames([[x, 'My Sample']]);
  assert.ok(T.MS_LIST.options().some(([v, t]) => v === u && /My Sample$/.test(t)));
});

test('modwave parts: Scale List scale ids and the Performance arpeggiator\'s Type', () => {
  const d = PERF.init();
  const sc = byLeaf(PERF, /^scale_and_key\.0\.scale_uuid$/);
  assert.ok(sc && sc.group === 'Scale' && sc.unitPath === '|Scale List|0|Scale Id' && sc.unitValue === 'uuid');
  assert.equal(view(sc, d).options.length >= 25, true);
  sc.set(d, 3);
  assert.equal(sc.get(d), 3);
  assert.equal(M.hex(M.rawAt(M.model(d), sc.meta.leaf.segs)), SCALES[2][0]);
  assert.deepEqual(PERF.unitTarget(sc, d), { path: '|Scale List|0|Scale Id', kind: 'uuid', value: M.unhex(SCALES[2][0]) });
  const key = byLeaf(PERF, /^scale_and_key\.0\.base_key\.value$/);
  assert.ok(key && key.group === 'Scale');
  const arp = PERF.params.find((p) => p.meta?.leaf?.key === 'arpeggiator#type');
  assert.ok(arp && arp.group === 'Perf Arpeggiator');
  assert.deepEqual(arp.options.map((o) => o[1]), ['Off', 'Standard']);
  assert.ok(PERF.params.filter((p) => p.group === 'Perf Arpeggiator').length >= 17);
});

test('modwave parts: the voice modulators\' types are fixed (shown, not chosen)', () => {
  const d = PROG.init();
  const types = PROG.params.filter((p) => /common\.voice_modulator\.\d+#type$/.test(p.meta?.leaf?.key ?? ''));
  assert.equal(types.length, 12);
  for (const p of types) { assert.ok(p.readOnly, p.key); assert.match(p.help, /keeps each modulator's type/); }
  assert.deepEqual(types.map((p) => view(p, d).options.find((o) => o[0] === p.get(d))?.[1]),
    ['Key Track', 'Key Track', 'ADSR', 'ADSR', 'ADSR', 'LFO', 'LFO', 'LFO', 'LFO', 'LFO', 'Modulation Processor', 'Modulation Processor']);
});

test('modwave parts: a Sample oscillator\'s velocity layers: their count, values and multisamples', () => {
  const d = sampleProg();
  const count = PROG.params.find((p) => p.meta?.leaf?.key === `${VZ}#count`);
  assert.ok(count && count.group === 'Osc 1 Sample' && count.label === 'Velocity Layers' && count.unitPath === null);
  assert.equal(count.get(d), 1);
  const ms0 = byLeaf(PROG, new RegExp(`^${VZ.replace(/[.<>]/g, '\\$&')}\\.0\\.multisample_reference\\.uuid$`));
  assert.ok(ms0 && ms0.group === 'Osc 1 Sample');
  ms0.set(d, 769);
  assert.equal(view(ms0, d).options.find((o) => o[0] === 769)?.[1], '0769 Cym: Chinese Gong');
  count.set(d, 3);
  const m = M.model(d);
  assert.equal(M.listAt(m, vzSegs).length, 3);
  // a layer added is a copy of the last
  assert.equal(M.hex(M.rawAt(m, [...vzSegs, 2, 'multisample_reference', 'uuid'])), M.hex(T.MS_LIST.bytesOf(769)));
  const lvl2 = byLeaf(PROG, new RegExp(`${VZ.replace(/[.<>]/g, '\\$&')}\\.2\\.level_percent$`));
  assert.ok(lvl2 && lvl2.group === 'Osc 1 Layer 3' && !view(lvl2, d).hidden);
  assert.equal(lvl2.unitPath, '|Tracks|0|Object|Program|Patches|0|Object|Voice|Oscillator 1|PCM|MultiSample Set|Velocity Layers|2|Object|Level');
  const type2 = PROG.params.find((p) => p.meta?.leaf?.key === `${VZ}.2#type`);
  assert.ok(type2 && type2.group === 'Osc 1 Layer 3' && type2.label === 'Layer Type');
  count.set(d, 1);
  assert.equal(M.listAt(M.model(d), vzSegs).length, 1);
  assert.ok(view(lvl2, d).hidden, 'a layer the sound lacks is hidden');
  count.set(d, 0);
  assert.equal(count.get(d), 1, 'one layer at least');
  // a Wave Sequence layer: no sample settings; its absent Level and zone read as the unit shows them
  const t0 = PROG.params.find((p) => p.meta?.leaf?.key === `${VZ}.0#type`);
  const ws = t0.options.find((o) => /Wave Sequence/.test(o[1]));
  assert.ok(ws, 'Wave Sequence offered');
  t0.set(d, ws[0]);
  assert.equal(M.memberOf(M.messageAt(M.model(d), [...vzSegs, 0])), 'wave_sequencer');
  const off0 = byLeaf(PROG, new RegExp(`${VZ.replace(/[.<>]/g, '\\$&')}\\.0\\.sample_start_offset$`));
  assert.ok(view(off0, d).hidden, 'no Start Offset on a Wave Sequence layer');
  const lvl0 = byLeaf(PROG, new RegExp(`${VZ.replace(/[.<>]/g, '\\$&')}\\.0\\.level_percent$`));
  const bot0 = byLeaf(PROG, new RegExp(`${VZ.replace(/[.<>]/g, '\\$&')}\\.0\\.velocity_zone\\.range\\.min\\.value$`));
  assert.ok(view(lvl0, d).hidden && view(bot0, d).hidden, 'no Level or velocities on a Wave Sequence layer');
  assert.equal(lvl0.get(d), 100, 'shown by the unit as Level 100');
  const z0 = M.messageAt(M.model(d), [...vzSegs, 0]);
  assert.deepEqual(['level_percent', 'velocity_zone', 'detune_cents', 'reverse_one_shot'].filter((k) => z0[k] !== undefined), [], 'dropped, as the unit drops them');
  // back to a Multisample layer: as the unit makes one ("(Missing multisample)", Level 100, velocities 1..127)
  t0.set(d, t0.options.find((o) => /Multisample/.test(o[1]))[0]);
  const ms0b = byLeaf(PROG, new RegExp(`${VZ.replace(/[.<>]/g, '\\$&')}\\.0\\.multisample_reference\\.uuid$`));
  assert.equal(ms0b.get(d), 0);
  assert.equal(view(ms0b, d).options[0][1], '(Missing multisample)');
  assert.equal(M.hex(M.rawAt(M.model(d), [...vzSegs, 0, 'multisample_reference', 'uuid'])), '0'.repeat(32));
  assert.deepEqual([lvl0.get(d), bot0.get(d)], [100, 1]);
});

test('modwave parts: Start Offsets are the multisample\'s own, as the unit lists and keeps them', () => {
  const d = sampleProg();
  const esc = VZ.replace(/[.<>]/g, '\\$&');
  const ms = byLeaf(PROG, new RegExp(`${esc}\\.0\\.multisample_reference\\.uuid$`));
  const so = byLeaf(PROG, new RegExp(`${esc}\\.0\\.sample_start_offset$`));
  const aso = byLeaf(PROG, new RegExp(`${esc}\\.0\\.alternate_sample_start_offset$`));
  const find = (rx) => ms.options.find((o) => rx.test(o[1]))[0];
  const opts = (p) => view(p, d).options;
  // Nylon Guitar 1 p: 1..5, 7, 8 (named 1st..7th); Chinese Gong: 7, 8 (1st, 2nd); a piano: none
  ms.set(d, find(/Nylon Guitar 1 p$/));
  assert.deepEqual(opts(so), [[0, 'Off'], [1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'], [5, '5th'], [7, '6th'], [8, '7th']]);
  so.set(d, 5);
  aso.set(d, 8);
  const zone = () => M.messageAt(M.model(d), [...vzSegs, 0]);
  assert.deepEqual([zone().sample_start_offset, zone().alternate_sample_start_offset], [14, 2], 'stored 10..15, the 7 and 8 as 1 and 2');
  ms.set(d, find(/Chinese Gong$/));
  assert.deepEqual(opts(aso), [[0, 'Off'], [7, '1st'], [8, '2nd']]);
  assert.deepEqual([so.get(d), aso.get(d)], [0, 8], 'an offset the multisample lacks goes Off');
  ms.set(d, find(/^\d+ Piano: Acoustic mf$/));
  assert.deepEqual(opts(so), [[0, 'Off']]);
  assert.deepEqual([so.get(d), aso.get(d)], [0, 0]);
});

test('modwave parts: a wave sequence\'s steps: counts, Start / End steps within them, a grid made as shown', () => {
  const d = sampleProg();
  const t0 = PROG.params.find((p) => p.meta?.leaf?.key === `${VZ}.0#type`);
  t0.set(d, t0.options.find((o) => /Wave Sequence/.test(o[1]))[0]);
  const lane = `${VZ}.0.wave_sequencer.rhythmic_step_generator.value_lanes.1`;
  const count = PROG.params.find((p) => p.meta?.leaf?.key === `${lane}.pitch.steps#count`);
  assert.ok(count && count.group === 'Osc 1 Wave Seq Steps' && count.label === 'Lane 2 Steps');
  const end = PROG.params.find((p) => p.meta?.leaf?.key === `${lane}.sequence_control.end_step.value`);
  const m0 = M.model(d);
  // the unit's new wave sequence: lanes without steps, their steps "None"
  M.resizeList(m0, M.segsOf(`${lane}.pitch.steps`), 0, () => null);
  M.putAt(m0, M.segsOf(`${lane}.sequence_control.end_step.value`), -1);
  M.commit(d, m0);
  assert.equal(count.get(d), 0);
  assert.equal(end.get(d), -1);
  assert.equal(view(end, d).readOnly, true);
  assert.equal(end.format(-1), 'None');
  count.set(d, 4);
  const m = M.model(d);
  const steps = M.listAt(m, M.segsOf(`${lane}.pitch.steps`));
  assert.equal(steps.length, 4);
  assert.equal(Buffer.from(PB.encode(steps[3])).toString('base64'), STEPS.PitchStep, 'a new step as the unit fills it');
  assert.equal(end.get(d), 0, 'the first steps make the lane\'s steps 0');
  end.set(d, 9);
  assert.equal(end.get(d), 3, 'End Step within the steps');
  assert.equal(view(end, d).max, 3);
  count.set(d, 2);
  assert.equal(end.get(d), 1, 'fewer steps take End Step down');
  // the step grid: the timing lane and six value lanes, as long as the longest, the others' steps inert
  const g = 'Osc 1 Wave Seq Steps';
  const model = PROG.groupInfo[g].pattern({ data: d, params: PROG.params });
  assert.deepEqual(model.groups.map((x) => `${x.label} ${x.title}`), ['Timing Timing', 'Lane 1 Sample', 'Lane 2 Pitch', 'Lane 3 Shape', 'Lane 4 Gate', 'Lane 5 Step Sequencer', 'Lane 6 Volume']);
  assert.ok(model.lanes.every((l) => l.steps.length === model.length));
  const tr = model.lanes.find((l) => l.group === lane && l.label === 'Transpose');
  assert.equal(tr.end, 2);
  tr.steps[1].set(d, 7);
  assert.equal(tr.steps[1].get(d), 7);
  assert.equal(tr.steps[1].unitPath, '|Tracks|0|Object|Program|Patches|0|Object|Voice|Oscillator 1|PCM|MultiSample Set|Velocity Layers|0|Object|Wave Sequence|Value Lanes|1|Object|Step List|1|Transpose');
  assert.deepEqual(PROG.unitTarget(tr.steps[1], d).value, 7);
  if (model.length > 2) assert.ok(tr.steps[2].readOnly, 'a step the lane lacks is inert');
  // the steps a sound holds (the textcheck's): the same parameters
  const sp = PROG.stepParams(d);
  assert.ok(sp.includes(tr.steps[1]));
  assert.ok(stepParams('prog', d).some((p) => p.key === tr.steps[1].key));
  // a Sample lane step's multisample: none is "(Missing multisample)", 16 zero bytes
  const sample = model.lanes.find((l) => l.label === 'MultiSample');
  if (sample && sample.steps[0].meta) {
    sample.steps[0].set(d, 0);
    assert.equal(M.hex(M.rawAt(M.model(d), sample.steps[0].meta.leaf.segs)), '0'.repeat(32));
    assert.equal(view(sample.steps[0], d).options[0][1], '(Missing multisample)');
  }
});

test('modwave parts: the new parts\' trees read as the unit shows them (2026-12-21)', { skip: !(fs.existsSync(path.join(NP, 'S-raw.json')) && fs.existsSync(TOOL)) && 'the unit\'s trees (re/) or tools/ are not here' }, async () => {
  const { checkNewparts, summary } = await import(pathToFileURL(TOOL).href);
  const all = checkNewparts(LIVE);
  const s = summary(all);
  // all but the Master Mode a wave sequence just made shows for a moment (its sound keeps Master Duration, as the
  // Motion Sequence's)
  assert.ok(s.paired >= 20000, `${s.paired} paired`);
  assert.ok(s.uOk >= s.paired - 1 && s.textOk >= s.paired - 1, `${s.paired - s.uOk} integers, ${s.paired - s.textOk} texts differ`);
  assert.equal(s.unitOk, s.paired, 'the unit paths');
  assert.equal(s.notOnUnit, 0, 'nothing shown the unit does not have');
});
