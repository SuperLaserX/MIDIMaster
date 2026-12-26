// Numbered steps are drawn as a step grid (js/devices/generic/step-lanes.js), and the card says what they do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { testByDefs } from './helpers/bydefs.js';
import { loadDef } from '../js/devices/registry.js';
import { stepOf, findStepLanes, lengthParam, stepModel } from '../js/devices/generic/step-lanes.js';
import { readParam } from '../js/core/model/memmap.js';

test('labels that name a step', () => {
  assert.deepEqual(stepOf('Step12'), { step: 12, rest: '' });
  assert.deepEqual(stepOf('PITCH STEP3 MIN'), { step: 3, rest: 'PITCH MIN' });
  assert.deepEqual(stepOf('Step 4 Note 2'), { step: 4, rest: 'Note 2' });
  assert.deepEqual(stepOf('Step Curve7', 'LFO 1 steps'), { step: 7, rest: 'Step Curve' });
  assert.equal(stepOf('Track 2 Destination', 'Sequencer'), null);
  assert.equal(stepOf('Seq A Track 1 Steps 1-8', 'Kept as read'), null);
});

test('songs, single settings and gaps stay controls', () => {
  const P = (label, more = {}) => ({ key: label, label, min: 0, max: 48, ...more });
  const row = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));
  assert.equal(findStepLanes(row(16, (i) => P(`Step ${i}`)), 'Song 01'), null);
  assert.equal(findStepLanes(row(4, (i) => P(`Step ${i}`))), null);
  assert.equal(findStepLanes(row(16, (i) => P(`Step ${i === 9 ? 40 : i}`))), null);
  assert.equal(findStepLanes(row(16, (i) => P(`Step ${i}`, { readOnly: true }))), null);
  assert.equal(findStepLanes(row(16, (i) => P(`Step ${i}`))).length, 16);
});

test('SY-300: 16 pitch shifts from their zero line, typed as shown, dimmed after the loop length', async () => {
  const o = (await loadDef('boss-sy300')).objects.find((x) => x.key === 'patch');
  const ps = o.params.filter((p) => p.section === 'osc1' && p.group === 'Sequencer');
  const f = findStepLanes(ps, 'Sequencer');
  assert.equal(f.length, 16);
  assert.equal(lengthParam(ps, f).label, 'Loop length');
  const data = o.init();
  const m = stepModel(ps, f, { steps: o.groupInfo.Sequencer.steps, value: (p) => readParam(data, p), group: 'Sequencer', all: o.params });
  const [lane] = m.lanes;
  assert.equal(lane.label, 'Pitch shift');
  assert.equal(lane.zero, 24);
  assert.equal(lane.shortNames[24 + 7], '+7');
  assert.equal(lane.parse('-12', 24, 0), 12);
  assert.equal(lane.parse('+7', 24, 0), 31);
  assert.equal(m.end(), 16);
});

test('an "on" stored as 0 is drawn as the filled step', async () => {
  const o = (await loadDef('korg-microkorg')).objects[0];
  const ps = o.params.filter((p) => p.group === 'Arpeggio Steps');
  const [lane] = stepModel(ps, findStepLanes(ps, 'Arpeggio Steps'), { value: () => 0 }).lanes;
  assert.equal(lane.zero, 1);
});

testByDefs(import.meta.url, 'every card drawn as steps says what they do', async (t, DEF_IDS) => {
  const missing = [];
  for (const id of DEF_IDS) {
    const def = await loadDef(id);
    for (const o of def.objects || []) {
      const groups = new Map();
      for (const p of Array.isArray(o.params) ? o.params : []) {
        if (p.hidden) continue;
        const k = `${p.section ?? ''}\u0001${p.group || ''}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(p);
      }
      for (const [k, ps] of groups) {
        const name = k.split('\u0001')[1];
        const info = o.groupInfo?.[name];
        if (info?.pattern || info?.table || info?.draw || info?.steps === false) continue;
        if (!info?.steps && Array.isArray(o.layout) && o.layout.some((l) => l.group === name && l.rows)) continue;
        if (!findStepLanes(ps, name, !!info?.steps)) continue;
        // a row of numbered cards of one kind (Step line 1, 2 ...) explains itself on the first
        const first = o.groupInfo?.[name.replace(/\d+/, '1')];
        if (!info?.note && !first?.note) missing.push(`${id} / ${o.label}: ${name}`);
        const end = info?.steps?.end;
        if (typeof end === 'string' && !o.params.some((p) => p.key === end || p.label === end)) missing.push(`${id}: no setting "${end}" for the end of ${name}`);
      }
    }
  }
  assert.deepEqual(missing, [], 'groupInfo.<card>.note must say what a step sets and in which unit');
});

const grid = async (id, key, group, edit = () => {}) => {
  const o = (await loadDef(id)).objects.find((x) => x.key === key), data = o.init();
  edit(data);
  const view = (p) => ({ ...p, ...(p.dynamic?.(data, { names: {}, settings: {} }) ?? {}) });
  const info = o.groupInfo[group], ps = o.params.filter((p) => p.group === group);
  const m = stepModel(ps, findStepLanes(ps, group, !!info.steps), { steps: info.steps, view, value: (p) => readParam(data, view(p)), group, all: o.params, data: () => data });
  return { m, lane: (label) => m.lanes.find((l) => l.label === label), data };
};

test('Waldorf patterns: what plays, accents from *1, steps past the length are empty cells', async () => {
  for (const [id, first, len] of [['waldorf-blofeld', 'Step', 'Length'], ['waldorf-microq', 'Note', 'Length'], ['waldorf-q', 'Note', 'Length']]) {
    const { m, lane } = await grid(id, 'sound', 'User pattern');
    assert.deepEqual(m.lanes.map((l) => l.label), [first, 'Accent', 'Glide', 'Timing', len], id);
    assert.equal(lane(first).zero, 0);
    assert.equal(lane('Accent').zero, 4);
    assert.equal(lane('Timing').zero, 4);
    for (let i = 0; i < 16; i++) assert.equal(lane('Accent').blank(i), i >= m.end(), `${id} step ${i + 1}`);
  }
  const q = await grid('waldorf-q', 'pattern', 'Notes 17-32', (d) => { d[1] = 19; });
  assert.equal(q.m.lanes.length, 8);
  assert.equal(q.m.end(), 4);
  assert.equal(q.lane('Note 1').blank(3), false);
  assert.equal(q.lane('Note 1').blank(4), true);
});

test('Proteus 2000 pattern: semitones from 0, a rest has no velocity, the pattern stops at "end"', async () => {
  const { m, lane } = await grid('emu-proteus2000', 'pattern', 'Steps 01-16', (d) => { const w = (i, v) => { const x = v & 16383; d[20 + 8 * i] = x & 127; d[21 + 8 * i] = x >> 7; }; w(0, 7); w(1, -50); w(2, 0); });
  assert.deepEqual(m.lanes.map((l) => l.label), ['Key', 'Velocity', 'Duration', 'Repeat']);
  assert.equal(lane('Key').zero, 0);
  assert.equal(m.end(), 3);
  assert.equal(lane('Velocity').blank(0), false);
  assert.equal(lane('Velocity').blank(1), true);
  assert.equal(lane('Duration').blank(1), false);
  assert.equal(lane('Duration').blank(3), true);
  assert.equal(lane('Key').blank?.(3) ?? false, false);
});
