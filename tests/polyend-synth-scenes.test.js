// Polyend Synth: scenes, sequences, chord packs, effects and the settings of the unit, on a card in memory. What the unit itself makes of the
// files: polyend-synth-emu.test.js. The scenes of the maker's package are read when it is there; nothing of them is in this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-synth-protocol.js';
import * as Q from '../js/devices/defs/polyend-synth-scene-protocol.js';
import * as D from '../js/devices/defs/polyend-synth-scene.js';
import * as F from '../js/devices/defs/polyend-synth-scenes.js';
import * as C from '../js/devices/defs/polyend-card.js';
import def, { _parts } from '../js/devices/defs/polyend-synth.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), obj = (k) => def.objects.find((o) => o.key === k);
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }
const editor = () => { const g = new Editor(); g.demo = true; _parts.ready(g); return g; };
const at = Q.SETTINGS.at, demo = { name: 'Demo scene', path: 'Scenes/Demo scene' }, yes = { confirm: async () => true };
const setting = (params, k, d, v) => writeShown(d, params.find((p) => p.key === k), v, {}), value = (params, k, d) => readParam(d, params.find((p) => p.key === k));

test('every control of the scene pages reads, writes back and shows its value', () => {
  for (const key of ['scene', 'seq', 'chords', 'effects', 'unit']) {
    const o = obj(key), d = o.init(); assert.equal(d.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, key);
    for (const p of o.params) {
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue; const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(same(d, y), `${key} ${p.key}`);
      const t = formatParam(q, v); assert.doesNotMatch(String(t), /undefined|NaN/, p.key); if (q.options) assert.ok(q.options.some((x) => x[0] === v), `${key} ${p.key}`); else if (q.parse) assert.equal(formatParam(q, parseParam(q, t)), t, `${key} ${p.key}: ${t}`);
      assert.ok(o.layout.some((l) => l.group === p.group), `${key} ${p.key}: ${p.group}`);
    }
  }
});
test('files: written and read again, and cut-off ones refused', () => {
  for (const [w, r, d] of [[Q.SETTINGS.write, Q.readSettings, Q.initSettings()], [Q.writeSeq, Q.readSeq, Q.initSeq()], [Q.writePack, Q.readPack, Q.initPack()], [Q.GLOBALS.write, Q.readGlobals, Q.initGlobals()]]) { const b = w(d); assert.ok(same(w(r(b)), b)); assert.equal(r(b.subarray(0, b.length - 1)), null); assert.equal(r(Uint8Array.of(7, 7, 7)), null); }
  const old = Q.initSettings(); Q.setAt(old, at('layout'), 1); Q.setAt(old, at('old', 1, 'zone', 2, 'base'), 77); old[at('zones').flags[0]] = 0; assert.equal(Q.valueAt(Q.readSettings(Q.SETTINGS.write(old)), at('zones', 'zone', 2, 'base')), 77, 'an older file: the pads of the other place');
});
test('a chord: named by its notes, moved as a whole, its notes one by one', () => {
  const n = (l, b = l[0]) => Q.chordText(Q.bitsOf(l, b), b); assert.equal(n([60, 64, 67]), 'Major'); assert.equal(n([57, 60, 64, 67]), 'Min7'); assert.equal(n([60, 72]), 'None'); assert.equal(n([64, 67, 72], 60), 'Major'); assert.equal(n([60, 61, 62]), 'C4 C#4 D4');
  const c = { base: 60, bits: Q.bitsOf([60, 64, 67], 60) }; assert.deepEqual(Q.notesOf(D.moveChord(c, 125).bits, D.moveChord(c, 125).base), [120, 124, 127]);
  const m = D.setNote(c, 1, 63); assert.equal(Q.chordText(m.bits, m.base), 'Minor'); assert.deepEqual(Q.notesOf(D.setNote(c, 2, -1).bits, 60), [60, 64]);
  assert.deepEqual(Q.notesOf(D.setChord({ base: 0, bits: new Uint8Array(16) }, 5).bits, 60), [60, 64, 67]);
});
test('sequences: a note makes the step and the sequence longer, one taken out leaves a rest', () => {
  const d = D.initSequences(), P = D.SEQ_PARAMS; setting(P, 'synth', d, 1); setting(P, 's4base', d, 40); assert.equal(value(P, 'count', d), 5); assert.equal(value(P, 's4velocity', d), 100); assert.equal(value(P, 's4length', d), 23); assert.equal(value(P, 's3base', d), -1);
  setting(P, 's4chord', d, 4); assert.equal(value(P, 's4base', d), 40); setting(P, 'step', d, 4); assert.equal(value(P, 'oneNote1', d), 43); setting(P, 'oneNote1', d, 44); assert.equal(value(P, 's4chord', d), 5);
  setting(P, 's4base', d, -1); assert.equal(value(P, 'count', d), 5); assert.equal(value(P, 's4velocity', d), -1); setting(P, 'synth', d, 0); assert.equal(value(P, 'count', d), 0, 'the other synths stay');
  setting(P, 'groove', d, 6); assert.equal(value(P, 'rows', d), Q.GROOVES[6].length); setting(P, 'row0velocity', d, 33); assert.equal(value(P, 'groove', d), 100);
  assert.equal(new Set(P.find((p) => p.key === 'groove').options.map((o) => o[1])).size, 11);
});
test('voices: eight for all three, two for PMD', () => {
  const d = Q.initSettings(), P = D.SCENE_PARAMS; setting(P, 'voices0', d, 8); assert.equal(value(P, 'voices0', d), 3); Q.setAt(d, at('slot', 1, 'engine'), 6); setting(P, 'voices0', d, 1); setting(P, 'voices1', d, 8); assert.equal(value(P, 'voices1', d), 2);
});
test('a scene: opened, changed, saved, put back, saved as new', async () => {
  const g = editor(), files = C.cardOf(g).more, before = structuredClone(files); await F.openScene(g, demo); assert.deepEqual(F.changedFiles(g), [], 'nothing changed by opening');
  assert.equal(D.sceneName(g.objectData.scene), 'Demo scene'); assert.equal((await F.saveScene(g, yes)).count, 0);
  setting(D.SCENE_PARAMS, 'swing', g.objectData.scene, 60); assert.deepEqual(F.changedFiles(g).map(([f]) => f), ['settings', '0.seq', '1.seq', '2.seq'], 'the swing stands in the sequences too');
  assert.equal(await F.saveScene(g, { confirm: async () => false }), null); assert.ok(same(files['Scenes/Demo scene/settings'], before['Scenes/Demo scene/settings']), 'not without a yes');
  assert.equal((await F.saveScene(g, yes)).count, 4); assert.equal(Q.valueAt(Q.readSeq(files['Scenes/Demo scene/1.seq']), Q.SEQ.at('head', 'swing')), 60);
  assert.equal((await C.putBack(g)).name, 'Demo scene'); assert.deepEqual(files, before);
  files['Scenes/Demo scene/pads.grid'] = Uint8Array.of(1, 2, 3); const r = await F.saveNew(g, { form: async () => ({ name: 'Second: one' }) }); assert.equal(r.name, 'Second one'); assert.ok(same(files['Scenes/Second one/pads.grid'], [1, 2, 3]), 'a file no page shows comes along');
  assert.equal(D.sceneName(Q.readSettings(files['Scenes/Second one/settings'])), 'Second one'); await assert.rejects(F.saveNew(g, { form: async () => ({ name: 'second ONE' }) }), /already on the card/);
  assert.deepEqual((await F.scan(C.cardOf(g))).scenes.map((x) => x.name), ['Demo scene', 'Second one']);
});
test('a patch goes into the scene with its name and engine; a program change takes one of the card', async () => {
  const g = editor(); await F.openScene(g, demo); const d = X.setName(X.initPatch(6), 'Strings'); assert.equal(await F.useInScene(g, d, { form: async () => ({ synth: '0' }) }), 0);
  const s = g.objectData.scene; assert.equal(Q.valueAt(s, at('slot', 0, 'name')), 'Strings'); assert.equal(Q.valueAt(s, at('slot', 0, 'voices')), 2, 'PMD: two voices'); assert.deepEqual(F.changedFiles(g).map(([f]) => f), ['settings', '0.patch']);
  assert.equal(F.openSound(g, 0), 'Strings'); assert.equal(X.engineOf(g.objectData.patch).id, 6);
  const p = D.SCENE_PARAMS.find((x) => x.key === 'program5'), l = p.dynamic(s).options; writeShown(s, p, 2, {}); assert.match(l[2][1], /\[\w+\]$/); assert.equal(Q.valueAt(s, at('program', 5, 'name')), l[2][1].replace(/ \[.*/, '')); const w = Uint8Array.from(s); writeShown(s, p, 0, {}); assert.equal(Q.isThere(s, at('program', 5, 'engine')), false); assert.ok(!same(w, s));
});
test('chord packs and the settings of the unit', async () => {
  const g = editor(), d = D.initChords(), P = D.PACK_PARAMS, files = C.cardOf(g).more; D.setPackName(d, 'Mine'); setting(P, 'count', d, 3); setting(P, 'chord', d, 1); setting(P, 'oneChord', d, 10); assert.equal(value(P, 'c1chord', d), 10);
  setting(P, 'bit1', d, 1); await assert.rejects(F.savePack(g, d, yes), /same number of notes/); setting(P, 'bit1', d, 0); assert.equal(await F.savePack(g, d, yes), 'Mine'); assert.equal(Q.valueAt(Q.readPack(files['ChordPacks/Mine.palette']), Q.PACK.at('count')), 3);
  await F.openPack(g, { name: 'Mine', path: 'ChordPacks/Mine.palette' }); assert.equal(D.packName(g.objectData.chords), 'Mine');
  await F.openGlobals(g); const u = g.objectData.unit; setting(D.UNIT_PARAMS, 'port1', u, 20); Q.setAt(u, Q.GLOBALS.at('unused'), 0); setting(D.UNIT_PARAMS, 'volume', u, -12); setting(D.UNIT_PARAMS, 'layout', u, 2); assert.equal(await F.saveGlobals(g, u, yes), true); const now = Q.readGlobals(files.globalSettings); assert.equal(Q.valueAt(now, Q.GLOBALS.at('midi', 'synth', 1, 'port')), 20); assert.equal(Q.valueAt(now, Q.GLOBALS.at('unused')), 0, 'what the unit does not use stays'); assert.equal(Q.valueAt(now, Q.GLOBALS.at('volume')), -12); assert.equal(Q.valueAt(now, Q.GLOBALS.at('layout')), 2);
});
test('the order of the scenes: names of the card, two change places, one that is not there stays until it is changed', () => {
  D.setScenes(['A', 'B', 'x'.repeat(33)]); const d = Q.initGlobals(), P = D.UNIT_PARAMS, name = (k) => Q.valueAt(d, Q.GLOBALS.at('order', k)), options = (k) => P.find((p) => p.key === `order${k}`).dynamic(d).options.map(([, n]) => n);
  Q.setAt(d, Q.GLOBALS.at('order', 5), 'Gone'); assert.deepEqual(options(0), ['None', 'A', 'B']); assert.deepEqual(options(5), ['None', 'A', 'B', 'Gone (not on this card)']); assert.equal(value(P, 'order5', d), 3); setting(P, 'order5', d, 3); assert.equal(name(5), 'Gone');
  setting(P, 'order0', d, 1); setting(P, 'order1', d, 2); setting(P, 'order0', d, 2); assert.deepEqual([name(0), name(1)], ['B', 'A']); setting(P, 'order0', d, 0); assert.equal(name(0), ''); assert.equal(Q.readGlobals(Q.GLOBALS.write(d)) != null, true); D.setScenes([]);
});
test('a real folder: files found whatever their case, new folders made', async () => {
  const file = (b) => ({ kind: 'file', b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer, b: this.b }; }, async createWritable() { const f = this; return { write: async (x) => { f.b = Uint8Array.from(x); }, close: async () => {} }; } });
  const folder = (all) => ({ kind: 'directory', name: 'CARD', all, async* entries() { yield* Object.entries(all); }, async getDirectoryHandle(n) { return all[n] ??= folder({}); }, async getFileHandle(n) { return all[n] ??= file([]); } });
  for (const f of [1]) assert.ok(f); const root = folder({ Patches: folder({}), scenes: folder({ One: folder({ Settings: file(Q.SETTINGS.write(Q.initSettings('One'))) }) }) }), c = await C.openFolder(root, { unit: 'Synth', folder: 'Patches', samples: 'Samples', ext: '.patch' });
  assert.deepEqual((await F.scan(c)).scenes.map((x) => x.name), ['One']); assert.ok(await c.tree.read('Scenes/One/settings')); assert.equal(await c.tree.read('Scenes/One/0.seq'), null);
  await c.tree.write('Scenes/Two/settings', Uint8Array.of(1)); assert.deepEqual(Object.keys(root.all.scenes.all), ['One', 'Two']);
});
test('the scenes of the package open, and only the memory rests in them change', async (t) => {
  const dir = new URL('../re/polyend/synth/Synth-2.0.1-Update/scenes/', import.meta.url); if (!existsSync(dir)) return t.skip('the package is not here');
  const names = readdirSync(dir).filter((n) => !n.startsWith('.')), g = editor(), files = C.cardOf(g).more; assert.ok(names.length);
  for (const n of names) for (const f of readdirSync(new URL(`${encodeURIComponent(n)}/`, dir))) files[`Scenes/${n}/${f}`] = Uint8Array.from(readFileSync(new URL(`${encodeURIComponent(n)}/${f}`, dir)));
  for (const n of names) { const p = `Scenes/${n}`; await F.openScene(g, { name: n, path: p }); assert.deepEqual(F.changedFiles(g).map(([f]) => f), [], n); const all = F.sceneFiles(g); for (const f of ['settings', '3.patch', '4.patch', '5.patch']) assert.ok(same(all.get(f), files[`${p}/${f}`]), `${n} ${f}`); }
});
