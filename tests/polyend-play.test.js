// Polyend Play and Play+: the pages, patterns, projects and global settings as files, the card in memory and in a pretend folder. What the
// units' own programs make of the files: polyend-play-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-play-protocol.js';
import * as S from '../js/devices/defs/polyend-play-pattern.js';
import * as C from '../js/devices/defs/polyend-play-card.js';
import play from '../js/devices/defs/polyend-play.js';
import plus from '../js/devices/defs/polyend-play-plus.js';
import Y from '../js/devices/defs/polyend-play-patch.js';
import * as K from '../js/devices/defs/polyend-play-patches.js';
import * as F from '../js/devices/defs/polyend-card.js';
import { toCommon, fromCommon } from '../js/devices/defs/polyend-play-patch-translate.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), yes = { confirm: async () => true };
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }
const par = (k) => S.PARAMS.find((p) => p.key === k), set = (d, k, v) => writeShown(d, par(k), v, {}), get = (d, k) => readParam(d, par(k));

test('every control reads, writes back and shows its value, on both units and both kinds of track', () => {
  for (const def of [play, plus]) for (const o of def.objects) for (const track of o.key === 'pattern' ? [0, 9] : [0]) {
    const d = o.init(); assert.equal(d.length, o.size); if (o.key === 'pattern') { X.showTrack(d, track); X.turnOn(d, track, 0); }
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue; const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(same(d, y), `${o.key} ${p.key}`);
      const t = formatParam(q, v); assert.doesNotMatch(String(t), /undefined|NaN/, p.key); if (q.options) assert.ok(q.options.some((x) => x[0] === v), `${o.key} ${p.key}`); else if (q.parse) assert.equal(formatParam(q, parseParam(q, t)), t, `${o.key} ${p.key}: ${t}`);
      assert.ok(o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: ${p.group}`);
    }
  }
});
test('files: written and read again, and cut-off ones refused', () => {
  for (const isPlus of [false, true]) {
    const p = X.initPattern(isPlus); X.turnOn(p, 0, 3); X.setValue(p, 0, 3, 2, -900); X.turnOn(p, 12, 5); X.setValue(p, 12, 5, 6, 61); X.setTempo(p, 97.5); const b = X.writePattern(p), r = X.readPattern(b, isPlus); assert.ok(same(X.writePattern(r), b)); assert.equal(X.valueOf(r, 0, 3, 2), -900); assert.equal(X.valueOf(r, 12, 5, 6), 61); assert.equal(X.tempoOf(r), 97.5);
    assert.equal(X.readPattern(b.subarray(0, b.length - 1), isPlus), null); const j = X.writeProject(X.initProject(isPlus)); assert.ok(same(X.writeProject(X.readProject(j, isPlus)), j));
  }
  const g = X.writeGlobal(X.initGlobal()); assert.ok(same(X.writeGlobal(X.readGlobal(g)), g));
});
test('a step: turned on with the unit\'s start values, a value not set is left out, turned off it is empty', () => {
  const d = X.initPattern(false); set(d, 's7on', 1); assert.equal(X.valueOf(d, 0, 7, 0), X.startOf(d, 0, 0)); set(d, 's7v2', -1); assert.equal(X.valueOf(d, 0, 7, 2), null); assert.equal(get(d, 's7v2'), -1);
  set(d, 's9v0', 100); assert.ok(X.stepOn(d, 0, 9), 'a value in an empty step turns it on'); set(d, 'step', 9); assert.equal(get(d, 'one0'), 100); set(d, 's9on', 0); assert.equal(X.usedSteps(d, 0), 1);
  set(d, 'track', 8); assert.equal(get(d, 's7on'), 0, 'each track has steps of its own');
});
test('a single track goes from one pattern into another', () => {
  const a = X.initPattern(false), b = X.initPattern(false); X.turnOn(a, 2, 1); X.setValue(a, 2, 1, 6, 40); assert.ok(X.putTrack(b, 5, X.writeTrack(a, 2))); assert.equal(X.valueOf(b, 5, 1, 6), 40); assert.equal(X.putTrack(b, 5, Uint8Array.of(7)), false);
});
test('the card: a pattern saved with a question, read back and put back', async () => {
  const g = new Editor(); C.setCard(g, play._parts.demoCard()); const c = C.cardOf(g), before = Uint8Array.from(c.files['Demo song/patterns/0.pattern']); assert.deepEqual(c.projects.map((p) => p.name), ['Demo song']);
  const b = X.writePattern(X.initPattern(false)), form = async () => ({ project: 'Demo song', pattern: '0' }); assert.equal(await C.savePattern(g, b, { form, confirm: async () => false }), null); assert.ok(same(c.files['Demo song/patterns/0.pattern'], before));
  assert.equal(await C.savePattern(g, b, { form, ...yes }), 'Pattern 1 of Demo song'); assert.ok(same(c.files['Demo song/patterns/0.pattern'], b)); await C.putBack(g); assert.ok(same(c.files['Demo song/patterns/0.pattern'], before));
  await C.savePattern(g, b, { form: async () => ({ project: 'Demo song', pattern: '5' }), confirm: async () => assert.fail('nothing to replace') }); assert.ok(c.projects[0].patterns.includes(5));
});
test('a real folder: projects sorted out, the working copy and hidden files left alone', async () => {
  const file = (b) => ({ kind: 'file', b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer }; }, async createWritable() { const f = this; return { write: async (x) => { f.b = Uint8Array.from(x); }, close: async () => {} }; } });
  const folder = (all, name = '') => ({ kind: 'directory', name, async* entries() { yield* Object.entries(all); }, async getDirectoryHandle(n) { return all[n] ??= folder({}, n); }, async getFileHandle(n) { return all[n] ??= file([]); } });
  const root = folder({ projects: folder({ Song: folder({ settings: file([1]), patterns: folder({ '10.pattern': file([1]), '2.pattern': file([2]), '2-0-1.track': file([3]) }), samples: folder({ '004 Kick.wav': file([]) }) }), Workspace: folder({ settings: file([1]) }) }) }, 'CARD');
  const c = await C.openFolder(root); assert.deepEqual(c.projects.map((p) => p.name), ['Song']); const p = c.projects[0]; assert.deepEqual(p.patterns, [2, 10]); assert.equal(p.variations.get(2), 1); assert.equal(p.samples.get(4), 'Kick');
  await c.write('Song/patterns/3.pattern', Uint8Array.of(9)); assert.deepEqual([...await c.read('Song/patterns/3.pattern')], [9]);
});
test('nothing goes out over MIDI', () => { for (const def of [play, plus]) for (const o of def.objects) { assert.equal(o.sendParam, undefined); assert.equal(o.sendAll, undefined); assert.equal(o.notLive, true); } });

const patchPage = plus.objects.find((o) => o.key === 'patch'), engines = Y.ENGINES.map((e) => e.id);
test('Play+ patches: every engine\'s controls read, write back and show their value, and are in the layout', () => {
  assert.equal(play.objects.some((o) => o.key === 'patch'), false, 'the Play has no synthesizers');
  for (const id of engines) {
    const d = Y.initPatch(id); let n = 0;
    for (const p of patchPage.params) {
      const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue; n++; const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(same(d, y), p.key); const t = formatParam(q, v); assert.doesNotMatch(String(t), /undefined|NaN/, p.key);
      if (q.options) assert.ok(q.options.some((x) => x[0] === v), p.key); else if (q.parse) assert.equal(formatParam(q, parseParam(q, t)), t, `${p.key}: ${t}`); assert.ok(patchPage.layout.some((l) => l.group === p.group), `${p.key}: ${p.group}`);
    }
    assert.ok(n > Y.engineOf(d).specs.filter((s) => s.name).length, 'a control for each setting');
  }
});
test('Play+ patches: a file is written and read again; a macro row without a parameter stays; a ratio before its Sync', () => {
  for (const id of engines) { const d = Y.initPatch(id), b = Y.writePatch(d); assert.ok(same(Y.writePatch(Y.readPatch(b)), b)); assert.equal(Y.readPatch(b.subarray(0, b.length - 1)), null); }
  const d = Y.initPatch(4), e = Y.engineOf(d), ratio = e.specs.findIndex((s) => s.other), sync = e.specs[ratio].by; Y.setMacroEntries(d, 0, [[Y.OPEN, 0.5], [3, -0.5]]); Y.setValue(d, ratio, 50); Y.setValue(d, sync, 1);
  const r = Y.readPatch(Y.writePatch(d)); assert.equal(Y.targetOf(r, 0, 0), Y.OPEN); assert.equal(Y.targetOf(r, 0, 1), 3); assert.equal(Y.valueOf(r, ratio), 50, 'as the unit keeps it');
  const shown = patchPage.params.find((p) => p.engine === 4 && p.spec.index === ratio); assert.ok({ ...shown, ...shown.dynamic(r) }.options.some((o) => o[0] === readParam(r, shown)), 'the list still shows a value of its own');
});
test('Play+ patches: into the shared model and back; PERC is a rhythm set', () => {
  for (const id of engines) { const d = Y.setName(Y.initPatch(id), 'One'), c = toCommon(d); assert.ok(same(Y.writePatch(fromCommon(c).data), Y.writePatch(d))); assert.equal(c.kind, id === 6 ? 'rhythm' : 'patch'); assert.doesNotMatch(JSON.stringify(c), /null/); }
  const { extra, ...kit } = toCommon(Y.initPatch(6)); assert.ok(extra); kit.notes[1].level = 0.25; const r = fromCommon(kit); assert.equal(r.data[0], 6); assert.equal(toCommon(r.data).notes[1].level, 0.25);
  const gm = { model: 1, kind: 'rhythm', name: 'GM', notes: [{ note: 36, level: 0.2, sound: { osc: [{ wave: 'sine', coarse: -24, level: 1 }], amp: { env: { decay: 0.5 } } } }, { note: 42, level: 0.3 }, { note: 39, name: 'Clap', level: 0.4 }, { note: 90, level: 1 }] }, k = fromCommon(gm), n = toCommon(k.data).notes;
  assert.deepEqual(['Kick', 'Hihat', 'Percussion'].map((l) => Number(n.find((x) => x.label === l).level.toFixed(2))), [0.2, 0.3, 0.4]); assert.equal(n[0].sound.osc[0].coarse, -24); assert.equal(k.report.dropped.length, 1);
});
test('Play+ patches: into a project with its settings, one question, both files put back', async () => {
  const g = new Editor(); C.setCard(g, plus._parts.demoCard()); const c = C.cardOf(g), one = 'Demo song/1.patch', set = 'Demo song/settings', before = [one, set].map((p) => Uint8Array.from(c.files[p])), d = Y.setName(Y.initPatch(7), 'Bent'); let asked = 0;
  c.open = { settings: 'Demo song' }; g.objectData.project = X.readProject(before[1], true);
  const t = await K.useInProject(g, d, { form: async () => ({ project: 'Demo song', synth: '1' }), confirm: async () => { asked++; return true; } }); assert.equal(t, 'Synth 2 of Demo song'); assert.equal(asked, 1);
  assert.ok(same(c.files[one], Y.writePatch(d))); const p = X.readProject(c.files[set], true), at = X.P.synths + 48; assert.equal(new DataView(p.buffer).getInt32(at + 8, true), 5); assert.equal(X.textAt(p, at + 16, 32), 'Bent'); assert.equal(X.textAt(g.objectData.project, at + 16, 32), 'Bent');
  await C.putBack(g); assert.ok(same(c.files[one], before[0]) && same(c.files[set], before[1]));
});
test('Play+ patches: the Patches folder comes with the card, and a card without one still opens', async () => {
  const file = (b) => ({ kind: 'file', b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer }; } }), folder = (all, name = '') => ({ kind: 'directory', name, async* entries() { yield* Object.entries(all); } });
  const g = new Editor(), more = K.plusPatches, d = Y.initPatch(7); await more.also(g, folder({ Patches: folder({ DIRT: folder({ 'A.patch': file(Y.writePatch(d)) }) }) }, 'CARD')); const c = F.cardOf(g); assert.deepEqual(c.items.map((k) => `${k.folder}/${k.name}`), ['DIRT/A']);
  await F.openItem(g, c.items[0], K.cardOpts); assert.equal(Y.nameOf(g.objectData.patch), 'A'); await more.also(g, folder({ Projects: folder({}) })); assert.equal(F.cardOf(g), null);
});
