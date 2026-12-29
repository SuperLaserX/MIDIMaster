// Polyend Tracker: the pages, instruments, patterns and projects as files, samples as WAV, the card in memory and in a pretend folder, the
// controllers. What the unit's own program makes of all this: polyend-tracker-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import * as X from '../js/devices/defs/polyend-tracker-protocol.js';
import * as S from '../js/devices/defs/polyend-tracker-instrument.js';
import * as V from '../js/devices/defs/polyend-tracker-live.js';
import * as C from '../js/devices/defs/polyend-tracker-card.js';
import * as P from '../js/devices/defs/polyend-play-card.js';
import { toCommon, fromCommon } from '../js/devices/defs/polyend-tracker-translate.js';
import def, { demoCard, loadSound, saveSound, slicesAtHits } from '../js/devices/defs/polyend-tracker.js';

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]), by = Object.fromEntries(def.objects.map((o) => [o.key, o])), yes = { confirm: async () => true };
class Editor extends Emitter { constructor() { super(); this.objectData = {}; } setObjectData(k, d) { this.objectData[k] = d; } setBusy() {} }
const set = (o, d, k, v) => writeShown(d, by[o].params.find((p) => p.key === k), v, {}), get = (o, d, k) => readParam(d, by[o].params.find((p) => p.key === k)), wave = (n = 8820) => new Int16Array(n).map((_, i) => ((i * 7919) % 65536) - 32768);

test('every control reads, writes back and shows its value, in every play mode, kind of automation and track', () => {
  const variants = { instrument: Array.from({ length: 8 }, (_, m) => (d) => { X.setSound(d, wave()); S.setMode(d, m); S.setSlices(d, m > 3 ? 5 : 0); for (let k = 0; k < 6; k++) set('instrument', d, `a${k}type`, (m + k) % 3); }), pattern: [0, 9].map((t) => (d) => { set('pattern', d, 'track', t); d[X.stepAt(t, 0)] = 48; d[X.stepAt(t, 0) + 2] = 3; d[X.stepAt(t, 0) + 4] = 14; }) };
  for (const o of def.objects) for (const change of variants[o.key] ?? [() => {}]) {
    const d = o.init(); change(d); assert.equal(d.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    for (const p of o.params) {
      assert.ok(o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: ${p.group}`); const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden || q.readOnly) continue;
      const v = readParam(d, p), y = Uint8Array.from(d); writeShown(y, p, v, {}); assert.ok(o.key === 'instrument' ? readParam(y, p) === v : same(d, y), `${o.key} ${p.key}`);
      const t = formatParam(q, v); assert.doesNotMatch(String(t), /undefined|NaN|object/, p.key); if (q.options) assert.ok(q.options.some((x) => x[0] === v), `${o.key} ${p.key} ${v}`); else if (q.parse) assert.equal(formatParam(q, parseParam(q, t)), t, `${o.key} ${p.key}: ${t}`);
    }
  }
});
test('files: written and read again; damaged, cut-off and too old ones refused', () => {
  const d = X.setInstrumentName(X.initInstrument(), 'Pluck'); X.setSound(d, wave()); const f = X.writeInstrument(d); assert.equal(X.instrumentName(X.readInstrument(f)), 'Pluck'); assert.ok(same(X.writeInstrument(X.readInstrument(f)), f)); assert.equal(X.readInstrument(f.subarray(0, f.length - 2)), null); assert.equal(X.readInstrument(new Uint8Array(500)), null);
  const lost = Uint8Array.from(d); X.set32(lost, X.SOUND, 12345); assert.equal(X.writeInstrument(lost), null, 'no file without its sample');
  const p = X.writePattern(X.initPattern()); assert.ok(same(X.writePattern(X.readPattern(p)), p)); assert.equal(X.readPattern(p.subarray(0, 900)), null); const old = Uint8Array.from(p); old[8] = 2; assert.throws(() => X.readPattern(old), /early version/);
  const j = X.writeProject(by.project.init()); assert.ok(same(X.writeProject(X.readProject(j)), j)); const before = Uint8Array.from(j); before[8] = 9; assert.throws(() => X.readProject(before), /earlier version/);
});
test('samples as WAV: out and in again bit for bit, with the loop; other rates and stereo are converted', async () => {
  const d = X.initInstrument(); X.setSound(d, wave()); set('instrument', d, 'mode', 3); set('instrument', d, 'loopStart', 20000); set('instrument', d, 'loopEnd', 50000); const w = saveSound(d), r = (await loadSound(X.initInstrument(), w, 'My loop.wav')).data;
  assert.ok(same(X.soundOf(r), X.soundOf(d))); assert.equal(X.instrumentName(r), 'My loop'); assert.equal(r[X.I.mode], 3); assert.ok(Math.abs(X.u16(r, X.I.loopStart) - 20000) < 9 && Math.abs(X.u16(r, X.I.loopEnd) - 50000) < 9);
  const half = (await loadSound(X.initInstrument(), w, 'x.wav', { half: true })).data; assert.equal(X.lengthOf(half), 4410); assert.equal(S.rateOf(half), 22050); assert.equal(get('instrument', half, 'rate'), -12);
  const clicks = new Int16Array(44100); for (const at of [0, 11025, 22050]) for (let i = 0; i < 2000; i++) clicks[at + i] = Math.round(30000 * Math.sin(i / 3) * (1 - i / 2000)); const c = X.initInstrument(); X.setSound(c, clicks); assert.equal(slicesAtHits(c, 50)[X.I.sliceCount], 3);
});
test('slices, wavetable and the mode: what depends on them follows', () => {
  const d = X.initInstrument(); X.setSound(d, wave(8192)); S.setMode(d, 6); assert.equal(X.u32(d, X.I.windows), 4); set('instrument', d, 'position', 3); set('instrument', d, 'window', 1024); assert.equal(X.u32(d, X.I.windows), 8); set('instrument', d, 'window', 2048); set('instrument', d, 'mode', 4); assert.equal(d[X.I.wavetable], 0);
  S.equalSlices(d, 4); assert.deepEqual([0, 1, 2, 3].map((k) => X.u16(d, X.I.slices + 2 * k)), [0, 16384, 32768, 49151]); set('instrument', d, 'sliceCount', 5); assert.ok(X.u16(d, X.I.slices + 8) > 49151);
});
test('a step: notes, effects and their values, as text and with lists', () => {
  const d = X.initPattern(); assert.equal(get('pattern', d, 's3note'), -1); set('pattern', d, 's3note', 48); assert.equal(X.usedSteps(d, 0), 1); set('pattern', d, 's3leftfx', 1); assert.notEqual(d[X.stepAt(0, 3) + 4], 0);
  set('pattern', d, 'part', 1); set('pattern', d, 's0note', 129); assert.equal(d[X.stepAt(0, 64)], X.CUT); set('pattern', d, 'track', 9); assert.equal(get('pattern', d, 's0note'), -1, 'each track has steps of its own'); set('pattern', d, 'length', 100); assert.equal(d[X.trackAt(9)], 99);
});
test('the card: an instrument, a pattern and the settings saved, asked about, read back and put back', async () => {
  const g = new Editor(); C.setCard(g, demoCard()); const c = C.cardOf(g), p = c.projects[0], file = 'Demo song/project.mt', kick = 'Demo song/instruments/1 Kick.pti', was = Uint8Array.from(c.files[kick]);
  const d = await C.openPattern(g, p, 1); assert.equal(X.patternName(d), 'First'); X.setPatternName(d, 'New one'); const form = async () => ({ project: 'Demo song', pattern: '7' });
  assert.equal(await C.savePattern(g, d, { form, confirm: async () => assert.fail('nothing to replace') }), 'Pattern 7 of Demo song'); assert.equal(X.readProject(c.files[file])[X.usedAt(7)], 1, 'the project counts it now'); assert.equal((await C.patternNames(c, p)).get(7), 'New one'); assert.equal((await C.patternNames(c, p)).get(1), 'First');
  const i = await C.openInstrument(g, p, 4); assert.equal(await C.saveInstrument(g, i, { form: async () => ({ project: 'Demo song', number: '1' }), confirm: async () => false }), null); assert.ok(same(c.files[kick], was));
  assert.ok(await C.saveInstrument(g, i, { form: async () => ({ project: 'Demo song', number: '1' }), ...yes })); assert.equal(X.instrumentName(X.readInstrument(c.files[kick])), 'Bass', 'the file keeps its name, so no number is there twice'); await C.putBack(g); assert.ok(same(c.files[kick], was));
  assert.ok(await C.saveInstrument(g, i, { form: async () => ({ project: 'Demo song', number: '9' }), ...yes })); assert.ok('Demo song/instruments/9 Bass.pti' in c.files);
  const s = await C.openProject(g, p); set('project', s, 'tempo', 900); s[X.usedAt(7)] = 0; assert.ok(await C.saveProject(g, s, yes)); const now = X.readProject(c.files[file]); assert.equal(X.float(now, X.P.tempo), 90); assert.equal(now[X.usedAt(7)], 1, 'a pattern on the card stays counted');
  const lost = Uint8Array.from(i); X.set32(lost, X.SOUND, 1); await assert.rejects(C.saveInstrument(g, lost, {}), /not here/);
});
test('a real folder: projects sorted out, the working copy and hidden files left alone', async () => {
  const file = (b) => ({ kind: 'file', b, async getFile() { return { arrayBuffer: async () => Uint8Array.from(this.b).buffer }; } }), folder = (all, name = '') => ({ kind: 'directory', name, async* entries() { yield* Object.entries(all); } });
  const c = await P.openFolder(folder({ Projects: folder({ recents: file([]), Song: folder({ 'project.mt': file([1]), patterns: folder({ 'pattern_02.mtp': file([1]), 'pattern_10.mtp': file([2]), patternsMetadata: file([3]) }), instruments: folder({ '3 Kick 2.pti': file([]), '07 Snare.pti': file([]), 'instrument_04.mti': file([]) }) }) }), Workspace: folder({ 'project.mt': file([]) }) }, 'CARD'), C.sorted);
  assert.deepEqual(c.projects.map((p) => p.name), ['Song']); const p = c.projects[0]; assert.deepEqual([...p.patterns.keys()], [2, 10]); assert.deepEqual([...p.instruments].map(([n, x]) => [n, x.name]), [[3, 'Kick 2'], [7, 'Snare']]); assert.equal(p.old, 1); assert.deepEqual([...await c.read('Song/patterns/pattern_10.mtp')], [2]);
});
test('controllers: on the chosen channel, only for what the unit takes, and the filter from its start', () => {
  const o = by.instrument, d = o.init(), send = (k) => o.sendParam(o.params.find((p) => p.key === k), 0, d, { channel: 2 }); set('instrument', d, 'volume', 100); assert.deepEqual([...send('volume')[0]], [0xb2, 7, 127]); assert.equal(send('start'), null); assert.equal(send('cutoff'), null, 'only while the filter is on');
  set('instrument', d, 'filter', 2); assert.deepEqual(send('filter').slice(0, 2).map((m) => [...m]), [[0xb2, 9, 0], [0xb2, 9, 64]]); assert.equal(o.sendAll.memory, false); assert.ok(o.sendAll.build(d, { channel: 0 }).every((m) => m.length === 3 && m[0] === 0xb0));
  const l = by.live, e = l.init(); e[0] = 0; assert.deepEqual([...l.sendParam({ key: 'level0' }, 0, e, { channel: 0 })], [0xb0, 71, 0]); assert.equal(l.sendParam({ key: 'effect0' }, 0, e, {}), null); assert.equal(l.sendAll.build(e, {}).length, 12); assert.match(def.describe([0xb0, 74, 9]), /Track 4: 9/); assert.match(def.describe([0xb0, 26, 9]), /Panning, Type/);
  const p = by.project.init(); set('project', p, 'reverbLevel', 40); const x = V.fromProject(e, p); assert.equal(readParam(x, l.params.find((q) => q.label === 'Reverb')), 40); assert.ok(same(V.toProject(x, p), p));
});
test('into the shared model and back', () => {
  const d = X.setInstrumentName(X.initInstrument(), 'Lead'); X.setSound(d, wave()); for (const [k, v] of [['filter', 2], ['cutoff', 60], ['a0type', 1], ['a0attack', 250], ['a2type', 2], ['a2depth', 40], ['a5type', 2], ['a5shape', 3]]) set('instrument', d, k, v); const c = toCommon(d); assert.ok(same(fromCommon(c).data, d)); assert.doesNotMatch(JSON.stringify(c), /null/);
  const { extra, ...other } = c; assert.ok(extra); const r = fromCommon(other, d); assert.ok(same(r.data, d), 'the same sound without the exact copy'); assert.ok(r.report.dropped.length); const env = fromCommon({ model: 1, osc: [{ wave: 'saw', coarse: 12 }], filter: { cutoff: 0.5, envDepth: 0.5, env: { attack: 0.2, decay: 0.3, sustain: 0.4, release: 0.5 } } }).data; assert.equal(get('instrument', env, 'a2amount'), 50); assert.equal(get('instrument', env, 'tune'), 12);
});
