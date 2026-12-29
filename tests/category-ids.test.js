// The Head Library category an editor gives a sound is an id of core/mainlib/categories.js: a word of its own ("piano", "keys") falls outside the
// filter. Checked on the start sound, on the simulator's sounds, and with every value of each byte that the category comes from.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES, CATEGORY_LABEL, storedCategory } from '../js/core/mainlib/categories.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { PATCH_FORMAT, VERSION } from '../js/core/mainlib/format.js';
import { loadDef, DEF_IDS } from '../js/devices/registry.js';

/** The category of data, with the places of the bytes it was made from. */
function traced(category, data) {
  const at = new Set();
  const see = new Proxy(data, { get(t, k) {
    if (typeof k === 'string' && /^\d+$/.test(k)) { at.add(+k); return t[k]; }
    const v = t[k];
    if (typeof v !== 'function') return v;
    if (k === 'slice' || k === 'subarray') return (from = 0, to = t.length) => { for (let i = from; i < to && i < from + 64; i++) at.add(i); return v.call(t, from, to); };
    return v.bind(t);
  } });
  return [category(see), at];
}

const parts = 4;
for (let part = 0; part < parts; part++) test(`categories are ids of the list, editors ${part + 1} of ${parts}`, async () => {
  const bad = new Map();
  for (const id of DEF_IDS.filter((_, i) => i % parts === part)) {
    const def = await loadDef(id), objects = (def.objects ?? []).filter((o) => typeof o.category === 'function');
    if (!objects.length) continue;
    let state = [];
    try { state = Object.values(def.simulate?.()?.state ?? {}).flat().filter((x) => x instanceof Uint8Array); } catch { /* a simulator that needs more */ }
    for (const o of objects) {
      const check = (c) => { if (c && !CATEGORY_LABEL[c]) { const k = `${id}/${o.key}`; bad.set(k, (bad.get(k) ?? new Set()).add(String(c).slice(0, 30))); } };
      let first = null;
      try { first = o.init?.() ?? null; } catch { /* no start sound */ }
      for (const d of state.filter((x) => x.length === (first?.length ?? o.size))) { try { check(o.category(d)); } catch { /* another kind of data */ } }
      if (!(first instanceof Uint8Array)) continue;
      let at = new Set();
      try { const [c, seen] = traced(o.category, first); check(c); at = seen; } catch { continue; }
      for (const i of [...at].slice(0, 64)) for (let v = 0, d = Uint8Array.from(first); v < 256; v++) { d[i] = v; try { check(o.category(d)); } catch { /* a value the unit does not have */ } }
    }
  }
  assert.deepEqual([...bad].map(([k, s]) => `${k}: ${[...s].join(', ')}`), []);
});

test('every tone of the stage pianos has a category', async () => {
  const expected = {
    'roland-rd700': [['Suitcase', 'el-piano'], ['Mute Clav', 'keyboards'], ['Marimba', 'mallet'], ['Slap Bass', 'bass'], ['101 Bass', 'synth-bass'], ['Alto Sax', 'sax'], ['Doo Dat Sw', 'vox'], ['MG Lead', 'hard-lead']],
    'roland-rd700sx': [['E.Grand', 'el-piano'], ['Celesta', 'keyboards'], ['12str Gtr', 'ac-guitar'], ['Punker', 'dist-guitar']], 'roland-rd300sx': [['Marimba', 'mallet']], 'roland-rd300gx': [['Funky D', 'keyboards'], ['EP Belle', 'el-piano'], ['Soft Pad', 'soft-pad']], 'roland-rd700gx': [['Vibraphone', 'mallet']],
    'roland-rd300nx': [['TINE EP', 'el-piano'], ['Clav 2', 'keyboards'], ['Vibraphone 2', 'mallet'], ['Violin 2', 'strings'], ['Wet Nyln Gtr', 'ac-guitar'], ['Juno SQR', 'hard-lead'], ['Trumpet', 'ac-brass']], 'roland-rd700nx': [['Harmonica 2', 'harmonica'], ['Dream Trance', 'other-synth'], ['Standard 1', 'drums']],
    'roland-rd800': [['Tine E.Piano', 'el-piano'], ['Honky-tonk Pno 1', 'ac-piano'], ['Large Choir', 'vox'], ['Timpani', 'percussion']], 'roland-rd2000': [['Tine E.Piano', 'el-piano']], 'roland-rd2000ex': [['Concert Grand', 'ac-piano']],
  };
  for (const [id, some] of Object.entries(expected)) {
    const T = (await loadDef(id))._test, of = T.categoryOf, named = new Map();
    for (const [label, list] of T.GROUPS) for (const [v, text] of list) {
      const c = of(v), name = text.replace(/^\S+ /, '');
      assert.ok(CATEGORY_LABEL[c], `${id} ${text}: ${c}`);
      if (!/^SRX/.test(label)) assert.notEqual(c, 'none', `${id} ${label} ${text}`);
      if (!named.has(name)) named.set(name, c);
    }
    for (const [name, c] of some) assert.equal(named.get(name), c, `${id} ${name}`);
    for (const v of T.WHEELS ?? []) assert.equal(of(v), 'organ', id);
  }
  const P = await import('../js/devices/defs/korg-sv2-params.js'), sv2 = (await loadDef('korg-sv2')).objects.find((o) => o.key === 'sound'), d = sv2.init(), kinds = new Map();
  for (const [, list] of P.GROUPS) for (const [v, name] of list) { P.by('mainProgram').set(d, v); const c = sv2.category(d); assert.ok(CATEGORY_LABEL[c] && c !== 'none', `SV-2 ${name}: ${c}`); kinds.set(name, c); }
  assert.deepEqual(['Mk I Suitcase', 'Hamburg Grand', 'Full Choir', 'Marimba', 'Real Strings', 'Jump Brass', 'Dark Pad', 'Saw Solo', 'Upright Bass', 'Nylon Guitar'].map((s) => kinds.get(s)), ['el-piano', 'ac-piano', 'vox', 'mallet', 'strings', 'synth-brass', 'soft-pad', 'hard-lead', 'bass', 'ac-guitar']);
  const { kindOf, TONES } = await import('../js/devices/defs/roland-rd600-data.js');
  assert.ok(TONES.every((_, i) => CATEGORY_LABEL[kindOf(i)]));
  assert.deepEqual(['St.Concert 1', 'Suitcase', 'SA E.Grand 1', 'Comp Clav', 'Rubber Bass', 'Vibe'].map((s) => kindOf(TONES.indexOf(s))), ['ac-piano', 'el-piano', 'el-piano', 'keyboards', 'synth-bass', 'mallet']);
});

test('old words in library files are read as ids, the files stay as they are', async () => {
  for (const [id] of CATEGORIES) assert.equal(storedCategory(id, 'Anything'), id);
  for (const [word, name, id] of [['piano', 'Big Grand', 'ac-piano'], ['piano', 'Stage Rhodes', 'el-piano'], ['keys', 'My Setup', 'keyboards'], ['keys', 'E.Piano 2', 'el-piano'], ['pad', 'Warm', 'soft-pad'], ['guitar', 'Slap Bass', 'bass'], ['brass', 'Alto Sax', 'sax'], ['vocal', 'Aah', 'vox'], ['synth', 'Saw Lead', 'hard-lead'], ['fx', 'Wind', 'synth-fx'], ['Rythm1', 'Crunch', 'none'], [undefined, 'x', 'none'], ['constructor', 'x', 'none']]) assert.equal(storedCategory(word, name), id, `${word} ${name}`);
  const folder = new MemoryFolder(), lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => folder }).load();
  await lib.chooseFolder();
  const sub = await lib.createSub('Old entries'), patch = (id, name, category, more = {}) => ({ format: PATCH_FORMAT, version: VERSION, id, name, kind: 'sound', device: { id: 'roland-rd700', maker: 'Roland', model: 'RD-700', types: [] }, category, tags: [], samples: [], ...more });
  await lib.addPatches(sub, [patch('a', 'Stage Rhodes', { id: 'piano', label: 'piano', source: 'device' }), patch('b', 'Warm', { id: 'soft-pad', label: 'Soft Pad', source: 'device' }), patch('c', 'Osc', { id: 'logue-unit', label: 'Logue unit', source: 'none' }, { unit: { kind: 'osc', platforms: [], params: [] } })]);
  const files = JSON.stringify([...folder.files]);
  assert.deepEqual((await lib.allRows()).map((r) => r.category), ['el-piano', 'soft-pad', 'logue-unit']);
  assert.deepEqual((await lib.getPatch(sub, 'a')).category, { id: 'el-piano', label: 'El. Piano', source: 'device' });
  assert.equal((await lib.getPatch(sub, 'c')).category.id, 'logue-unit');
  assert.equal(JSON.stringify([...folder.files]), files);
});
