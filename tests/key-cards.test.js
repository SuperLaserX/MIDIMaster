// Several cards of one value for each key as one table (generic/keytable.js mergeKeyCards), and the rows of the Korg song pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { findKeyTable, mergeKeyCards, splitNames, keyTable } from '../js/devices/generic/keytable.js';
import { loadDef } from '../js/devices/registry.js';

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const scale = (k, octave = '') => NAMES.map((n) => ({ key: `${k}${n}${octave}`, label: `${n}${octave}`, min: 0, max: 127 }));

test('what names have in common', () => {
  assert.deepEqual(splitNames(['Scale tune part 1', 'Scale tune (patch mode)']), { prefix: 'Scale tune', rest: ['Part 1', 'Patch mode'] });
  assert.deepEqual(splitNames(['Scale tune Part R', 'Scale tune, patch mode']), { prefix: 'Scale tune', rest: ['Part R', 'Patch mode'] });
  assert.deepEqual(splitNames(['Octave -1', 'Octave 0']), { prefix: 'Octave', rest: ['-1', '0'] });
  assert.deepEqual(splitNames(['A', 'B']), { prefix: '', rest: ['A', 'B'] });
});

test('a scale of twelve notes is one row; cards of scales or octaves are one table', () => {
  const one = findKeyTable([{ key: 'x', label: 'Type', min: 0, max: 9 }, ...scale('a')]);
  assert.equal(one.rows.length, 1);
  assert.equal(one.used.size, 12);
  const parts = mergeKeyCards([{ name: 'Other', params: [{ key: 'q', label: 'Level', min: 0, max: 9 }] }, ...[1, 2, 3].map((n) => ({ name: `Scale tune part ${n}`, params: scale(`p${n}`) }))]);
  assert.equal(parts.length, 1);
  assert.equal(parts[0].title, 'Scale tune');
  assert.deepEqual(parts[0].rows.map((r) => [r.label, r.part]), [['1', 'Scale tune part 1'], ['2', 'Scale tune part 2'], ['3', 'Scale tune part 3']]);
  const octaves = mergeKeyCards([0, 1].map((n) => ({ name: `Octave ${n}`, params: scale('o', n) })))[0];
  assert.equal(octaves.title, null, 'the tab gives the name');
  assert.deepEqual(octaves.rows.map((r) => r.octave), [0, 1]);
  assert.deepEqual(mergeKeyCards([1, 2].map((n) => ({ name: `P ${n}`, params: scale(n), info: { pattern() {} } }))), [], 'a card with its own drawing stays');
});

test('notes that no row has are no columns', () => {
  const restore = installFakeDom();
  try {
    const ps = [...Array(24)].map((_, i) => { const n = i * 3; return { key: `k${n}`, label: `${NAMES[n % 12]}${Math.floor(n / 12)}`, min: 0, max: 255 }; });
    const el = keyTable(findKeyTable(ps), { read: () => 0, text: (_p, v) => String(v), parse: (_p, t) => Number(t), change() {}, made() {} });
    assert.deepEqual(el.findAll((e) => e.tagName === 'TH').slice(0, 5).map((e) => e.textContent), ['Octave', 'C', 'D#', 'F#', 'A']);
  } finally { restore(); }
});

test('real definitions: the scales of the parts, the rows of the Korg song and cue list', async () => {
  for (const [id, key, section, count] of [['roland-jv2080', 'system', 'scale', 17], ['roland-xv-5080', 'system', 'scale', 32], ['asm-hydrasynth-desktop', 'scale', undefined, 128], ['korg-krome', 'global', 'User Scale', 16]]) {
    const def = await loadDef(id);
    const o = def.objects.find((x) => x.key === key), G = new Map();
    for (const p of o.params) if (!p.hidden && (section === undefined || p.section === section)) (G.get(p.group) ?? G.set(p.group, []).get(p.group)).push(p);
    const m = mergeKeyCards([...G].map(([name, params]) => ({ name, params, info: o.groupInfo?.[name] })));
    assert.equal(m.length, 1, id);
    if (section) assert.equal(m[0].rows.length, count, id);
  }
  for (const [id, key, tab, count] of [['korg-triton', 'multi', 'RPPR', 72], ['korg-triton', 'multi', 'Patterns', 100], ['korg-triton', 'cuelist', 'Steps', 100], ['korg-krome', 'cue', 'Steps', 100], ['korg-m50', 'cue', 'Steps', 100], ['korg-m3', 'cue', 'Steps', 100], ['korg-m50', 'song', 'Patterns', 100]]) {
    const o = (await loadDef(id)).objects.find((x) => x.key === key), s = o.sections.find((x) => x.key === tab);
    assert.equal(new Set(o.params.filter((p) => !p.hidden && p.section === tab && s.rows.match.test(p.group)).map((p) => p.group)).size, count, `${id} ${tab}`);
  }
});
