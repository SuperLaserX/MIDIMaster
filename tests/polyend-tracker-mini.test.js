// Polyend Tracker Mini and Tracker+: what they have more than the Tracker: 16 tracks, the synthesizers with their patches, the settings of the
// unit. What the units' own programs make of all this: polyend-tracker-emu.test.js. The rest: polyend-tracker.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-tracker-protocol.js';
import * as C from '../js/devices/defs/polyend-tracker-card.js';
import * as P from '../js/devices/defs/polyend-play-card.js';
import * as F from '../js/devices/defs/polyend-card.js';
import { inProject } from '../js/devices/defs/polyend-tracker-synths.js';
import { readConfig, initConfig } from '../js/devices/defs/polyend-tracker-config.js';
import Y from '../js/devices/defs/polyend-tracker-patch.js';
import PLAY from '../js/devices/defs/polyend-play-patch.js';
import { toCommon as fromPlay } from '../js/devices/defs/polyend-play-patch-translate.js';
import mini from '../js/devices/defs/polyend-tracker-mini.js';
import plus from '../js/devices/defs/polyend-tracker-plus.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), of = (def) => Object.fromEntries(def.objects.map((o) => [o.key, o])), by = of(mini), engines = [1, 2, 4, 5, 6];
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }
const set = (o, d, k, v) => writeShown(d, by[o].params.find((p) => p.key === k), v, {}), get = (o, d, k) => readParam(d, by[o].params.find((p) => p.key === k)), demo = (def) => C.memoryCard(Object.fromEntries(Object.entries(cardOf(def).files).map(([n, b]) => [n, Uint8Array.from(b)])));
const cardOf = (def) => { const g = new Editor(); g.demo = true; def.status(g); return C.cardOf(g); };

test('every control reads, writes back and shows its value, on both units, for every track and engine', () => {
  for (const def of [mini, plus]) for (const o of def.objects) for (const d of o.key === 'pattern' ? [0, 9, 15].map((t) => { const x = o.init(); X.show(x, 0, t); x[X.stepAt(t, 0)] = 48; x[X.stepAt(t, 0) + 1] = 66; x[X.stepAt(t, 0) + 2] = 8; return x; }) : o.key === 'patch' ? engines.map((e) => Y.initPatch(e)) : [o.init()]) {
    assert.equal(d.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      assert.ok(o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: ${p.group}`); const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden || q.readOnly) continue; if (p.section) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
      const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(readParam(y, p) === v, `${o.key} ${p.key}`);
      const t = formatParam(q, v); assert.doesNotMatch(String(t), /undefined|NaN|object/, p.key); if (q.options) assert.ok(q.options.some((x) => x[0] === v), `${o.key} ${p.key} ${v}`); else if (q.parse) assert.equal(formatParam(q, parseParam(q, t)), t, `${o.key} ${p.key}: ${t}`);
    }
  }
});
test('patterns: 16 tracks, a pattern of the Tracker with its 12, one of 8 tracks', () => {
  const d = X.initPattern(16); assert.equal(X.tracksOf(d), 16); d[X.stepAt(15, 127)] = 60; X.setPatternName(d, 'Sixteen'); const f = X.writePattern(d); assert.equal(f.length, 0x3030); const r = X.readPattern(f, 16); assert.ok(same(X.writePattern(r), f)); assert.equal(X.readPattern(f.subarray(0, 0x3000), 16), null);
  const k = X.initPattern(); k[X.stepAt(11, 0)] = 50; k[X.trackAt(0)] = 63; const w = X.readPattern(X.writePattern(k), 16); assert.equal(X.tracksOf(w), 16); assert.equal(w[X.stepAt(11, 0)], 50); assert.equal(w[X.trackAt(12)], 63); assert.equal(X.stepUsed(w, 12, 0), false);
  set('pattern', d, 'track', 15); set('pattern', d, 'part', 1); assert.equal(get('pattern', d, 's63note'), 60); set('pattern', d, 's63ins', 65); const p = by.pattern.params.find((q) => q.key === 's63ins'); assert.equal(formatParam(p, 65), 'Synth 2');
});
test('patches: those of the Play+ fit, but for DIRT; into the shared model and back', () => {
  for (const id of engines) { const d = PLAY.setName(PLAY.initPatch(id), 'One'), mine = Y.readPatch(PLAY.writePatch(d), 'One'); assert.ok(mine, String(id)); assert.ok(same(Y.writePatch(mine), PLAY.writePatch(d))); const r = by.patch.fromCommon(fromPlay(d)).data; assert.ok(same(Y.writePatch(r), PLAY.writePatch(d)), 'the exact copy'); assert.ok(same(by.patch.fromCommon(by.patch.toCommon(mine)).data, mine)); }
  assert.equal(Y.readPatch(PLAY.writePatch(PLAY.initPatch(7))), null); assert.ok(by.patch.fromCommon(fromPlay(PLAY.setName(PLAY.initPatch(7), 'Bent'))).data.length === by.patch.size, 'another engine takes its place');
  const kit = by.patch.toCommon(Y.initPatch(6)); assert.equal(kit.kind, 'rhythm'); assert.equal(kit.notes.length, 6);
});
test('a patch in a project: its file, engine, name and macros; one question; put back', async () => {
  const g = new Editor(), c = demo(mini), one = 'Demo song/1.patch', file = 'Demo song/project.mt'; C.setCard(g, c); const before = [one, file].map((p) => Uint8Array.from(c.files[p])), d = Y.setName(Y.initPatch(6), 'My kit'); let asked = 0; Y.setBipolar(d, 0, true); Y.setBipolar(d, 1, false);
  await C.openProject(g, c.projects[0]); const t = await mini._parts.patches.useInProject(g, d, { form: async () => ({ project: 'Demo song', synth: '1' }), confirm: async () => { asked++; return true; } }); assert.equal(t, 'Synth 2 of Demo song'); assert.equal(asked, 1); assert.ok(same(c.files[one], Y.writePatch(d)));
  const p = X.readProject(c.files[file]), a = X.synthAt(1); assert.equal(X.u32(p, a + X.Y.model), 4); assert.equal(X.textAt(p, a + X.Y.name, 32), 'My kit'); assert.deepEqual([...p.subarray(a + X.Y.macros, a + X.Y.macros + 2)], [63, 0]); assert.equal(X.u32(g.objectData.project, a + X.Y.model), 4); assert.equal(get('project', p, 'syn1model'), 4);
  await C.putBack(g); assert.ok(same(c.files[one], before[0]) && same(c.files[file], before[1])); const none = Uint8Array.from(p); X.set32(none, a + X.Y.voices, 0); assert.equal(X.u32(inProject(none, 1, d), a + X.Y.voices), 1, 'a synth that was off plays');
  const rows = mini._parts.patches.rows(c, c.projects[0]); assert.deepEqual(rows.map((r) => r.name), ['Synth 1', 'Synth 2', 'Synth 3']); assert.ok(rows[0].read(c.files[rows[0].path]));
});
test('the settings of the unit: beside the Projects folder; other files refused; a page has one Fn button', async () => {
  const file = (b) => ({ kind: 'file', b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer }; }, async createWritable() { return { write: async (x) => { this.b = x; }, close: async () => {} }; } }), folder = (all, name = '') => ({ kind: 'directory', name, async* entries() { yield* Object.entries(all); } });
  const own = initConfig(true), all = { Projects: folder({ Song: folder({ 'project.mt': file([1]) }) }), trackerConfig: file(own), other: file([]) }, c = await P.openFolder(folder(all, 'CARD'), C.sorted, ['trackerConfig']); assert.deepEqual(c.projects.map((p) => p.name), ['Song']); assert.ok(c.has('../trackerConfig')); assert.ok(!c.has('../other'));
  const g = new Editor(); C.setCard(g, c); const d = await P.open(g, '../trackerConfig', readConfig, 'global', { global: true }); set('global', d, 'fn0', 3); assert.deepEqual([...d.subarray(0xdb, 0xe0)], [3, 1, 2, 0, 4]); set('global', d, 'ccIn', 1);
  await by.global.actions[0].run({ g, data: d, dialogs: { confirm: async () => true }, toast() {} }); assert.ok(same(all.trackerConfig.b, d)); await C.putBack(g); assert.ok(same(all.trackerConfig.b, own));
  assert.equal(readConfig(own.subarray(1)), null); const odd = Uint8Array.from(own); odd[0x24] = 9; assert.equal(readConfig(odd), null); assert.ok(!of(plus).global.params.some((p) => p.key === 'fn0')); assert.ok(of(plus).global.params.some((p) => p.key === 'pads'));
});
test('controllers of the synth; the demo card opens on both', async () => {
  const l = by.live, d = l.init(), sent = []; await l.actions.find((a) => a.label === 'Send the synth').run({ data: d, ctx: { channel: 3 }, send: (m) => sent.push(...m) }); assert.deepEqual(sent.map((m) => [m[0], m[1]]), Array.from({ length: 10 }, (_, k) => [0xb3, 110 + k]));
  assert.deepEqual([...l.sendParam({ key: 'synth9' }, 0, d, { channel: 0 })], [0xb0, 119, 102]); assert.match(mini.describe([0xb0, 112, 5]), /synth, Macro 3: 5/); assert.equal(l.sendAll.build(d, {}).length, 12);
  for (const def of [mini, plus]) { const g = new Editor(), c = demo(def), p = c.projects[0]; C.setCard(g, c); assert.equal(X.tracksOf(await C.openPattern(g, p, 1, 16)), 16); await C.openProject(g, p); const f = async () => ({ project: 'Demo song', pattern: '3' }); assert.ok(await C.savePattern(g, g.objectData.pattern, { form: f })); assert.equal(c.files['Demo song/patterns/pattern_03.mtp'].length, 0x3030); }
  assert.ok(mini.ports.input.test('Tracker Mini MIDI') && !plus.ports.input.test('Tracker Mini MIDI') && plus.ports.input.test('Tracker Plus MIDI') && plus.ports.input.test('Tracker+')); const gl = new Editor(); await mini._parts.patches.also(gl, { async* entries() {} }); assert.equal(F.cardOf(gl), null);
});
