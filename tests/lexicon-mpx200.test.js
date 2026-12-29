// Lexicon MPX 200 (lexicon-mpx200*.js) against the tables of Lexicon's MIDI supplement (070-14979) and the user guide (070-14738).
// There is no program of the unit here: these tests prove the documents, not the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/lexicon-mpx200.js';
import mpx500 from '../js/devices/defs/lexicon-mpx500.js';
import mpx100 from '../js/devices/defs/lexicon-mpx100.js';
import * as M from '../js/devices/defs/lexicon-mpx500-format.js';
import { PRESETS, told } from '../js/devices/defs/lexicon-mpx200-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

/** The highest value of every effect setting in the supplement, by path; a gap: a place that it does not name. */
const TOP = {
  '4.0': [9,63,60,60,599,25,25,599,599,599,599,30,30,144,100,50,255,100,255,60,25],
  '4.1': [9,63,60,60,599,25,25,599,599,599,599,30,30,144,100,50,255,255,255,60,25],
  '4.2': [112,31,31,60,60,599,25,500,25,500,100,255,255,60,25],
  '4.3': [55,60,50,144,100,50,255,25,60,25],
  '4.4.0': [,,,200,60,60],
  '4.4.1': [16,200,100,100,,60,,,,,25,25,25,25,25,25,2690,2690,2690,2690,2690,2690,200,200,200,200,100,100,100,100],
  '4.4.2.0': [5000,5000,100,,100,100,200,200,60,100],
  '4.4.2.1': [5000,,100,200,,3,200],
  '4.4.2.2': [100,100,25],
  '4.5.0': [,,,200,60,60],
  '4.5.1': [16,200,100,100,,60,,,,,25,25,25,25,25,25,2760,2760,2760,2760,2760,2760,200,200,200,200,100,100,100,100],
  '4.5.2.0': [,200,50,5000,36,200,50,5000,36],
  '4.5.2.1': [1000,1000,0,100,100,100,200,200,100,200,200,200,25,200,200,100],
  '4.5.2.2': [5000,25,100,3,4],
  '4.6.0': [,,,200,60,60],
  '4.6.1': [5000,5000,100,,100,100,200,200,60,100],
  '4.6.2': [9,63,60,60,599,144,100,50,255,255,255],
  '4.7.0': [,,,200,60,60],
  '4.7.1': [,200,50,5000,36,200,50,5000,36],
  '4.7.2': [9,63,60,60,599,144,100,50,255,255,255],
  '4.8.0': [,,,200,60,60],
  '4.8.1': [9,63,60,60,100,144,100,50,255,255,255],
  '4.8.2.0': [16,200,100,100,,60,,,,,25,25,25,25,25,25,2000,2000,2000,2000,2000,2000,200,200,200,200,100,100,100,100],
  '4.8.2.1': [5000,,100,200,,3,200],
  '4.8.2.2': [100,100,100],
};
const doc = new Map(Object.entries(TOP).flatMap(([k, l]) => l.map((m, i) => [`${k}.${i}`, m])).filter(([, m]) => m !== undefined));
const { sound, system, unit } = T, { S, rd, wr } = M, hex = (l) => [...l].map((x) => x.toString(16).padStart(2, '0')).join(' '), by = (o, k) => o.params.find((p) => p.key === k), same = (a, b, what) => assert.deepEqual([...a], [...b], what);
const val = (path, v, size = 2) => M.setValue(0x15, 0, path, v, size);
/** A unit of the demo mode behind the calls that an editor page has. */
function bench(o = {}, answers = true) {
  Object.assign(unit, { alg: null, kind: 0, base: null, loads: false, undo: [], told: false }); unit.sizes.clear();
  const sim = def.simulate(o), ctx = { channel: o.channel ?? 0, names: {} }, said = [], out = [], put = [], send = (l) => (typeof l[0] === 'number' || l instanceof Uint8Array ? [l] : l).flatMap((m) => { out.push([...m]); return sim.handle(Uint8Array.from(m)) ?? []; });
  const request = async (b, match, decode) => { const r = answers && send(b).find((x) => match(x)); if (!r) throw new Error('No answer'); return decode(r); };
  return { sim, st: sim.state, out, said, put, api: { ctx, g: { demo: true, entry: { id: 'lexicon-mpx200' }, host: { library: { put: async (x) => put.push(x) } } }, send, request, needsConnection: () => true, form: async () => ({ to: '20' }), confirm: async () => true, toast: (t) => said.push(t) } };
}
const live = (b, k, v, d) => { const p = by(sound, k); writeParam(d, p, v); const m = p.send(v, b.api.ctx, d); b.api.send(m); return m; };

test('the settings are those of the supplement: 261 places with their highest values', () => {
  assert.equal(doc.size, 261); let n = 0;
  M.PLACE.forEach((p, id) => { if (!p) return; const k = p.path.join('.'); assert.equal(told(id), doc.has(k), k); if (!told(id)) return; n += 1; assert.equal(M.infoOf(id, false).max, doc.get(k), k); assert.equal(T.topOf(p.path), doc.get(k)); });
  assert.equal(n, 261); for (const p of [[4, 4, 0, 0], [4, 8, 0, 1], [4, 4, 1, 4], [0, 13], [0, 18], [1, 3], [1, 4], [2, 8]]) assert.equal(T.topOf(p), -1, p.join('.'));
});
test('240 presets with their structure', () => {
  assert.equal(PRESETS.length, 240); for (const p of PRESETS) assert.ok(p.name && p.alg < 9 && (p.alg < 4 || M.PAIRS[p.alg][1][p.fx >> 1]), p.name);
  assert.deepEqual([104, 105, 109, 110, 118].map((i) => PRESETS[i].name), ['3:1 Compression', '10:1 Compression', 'Infinite Reverb', 'The Abyss', 'Infinite Delay']); PRESETS.forEach((p, i) => { const d = T.startOf(i); assert.equal(T.presetFor(d), i); same(d, T.tidy(d)); });
});
test('messages of the supplement', () => {
  assert.equal(hex(val([4, 5, 1, 19], 0x9e2)), 'f0 06 15 00 01 02 00 00 00 02 0e 09 00 04 00 00 00 04 00 00 00 05 00 00 00 01 00 00 00 03 01 00 00 f7');
  assert.equal(hex(M.askValue(0x15, 3, [0, 18])), 'f0 06 15 03 06 01 00 02 00 00 00 00 00 00 00 02 01 00 00 f7'); assert.match(def.describe(val([0, 18], 4, 1)), /algorithm: 4/);
});
test('a program change per preset and user program', () => {
  const l = (b, i) => T.loadMessages(b, i, { channel: 2 }).map((m) => m.join(' ')); assert.deepEqual(l(1, 0), ['178 32 0', '194 1']); assert.deepEqual(l(1, 98), ['178 32 0', '194 99']); assert.deepEqual(l(1, 99), ['178 32 1', '194 0']); assert.deepEqual(l(1, 239), ['178 32 2', '194 40']); assert.deepEqual(l(0, 63), ['178 32 3', '194 64']);
});
test('reads every preset as the unit plays it, counted from 0 or from 1', async () => {
  for (const base of [0, 1]) for (let i = base; i < 240; i += 7) { const b = bench({ base, channel: 4 }), d = await sound.slots.fetch(b.api, 1, i); assert.equal(d[S.preset], i); assert.equal(M.algOf(d), PRESETS[i].alg); for (const id of T.idsOf(d)) assert.equal(rd(d, M.valAt(id)), b.st.v.get(M.PLACE[id].path.join())[0]); assert.equal(b.st.crashed, undefined); }
});
test('only documented values go out, for each algorithm', async () => {
  for (const i of [0, 40, 70, 105, 110, 150, 200, 239]) { const b = bench({ preset: i }), d = await sound.fetch(b.api); b.out.length = 0;
    for (const p of sound.params) { if (p.readOnly || !p.send || p.key === 'kind' || (p.dynamic && p.dynamic(d).hidden)) continue; const m = live(b, p.key, p.options ? p.options.at(-1)[0] : p.max, d); assert.ok(m.length, p.key); }
    assert.equal(b.st.crashed, undefined); for (const m of b.out.filter((x) => x[4] === 1)) { const v = M.valueOf(M.parse(0x15, m).bytes); assert.ok(v.value <= T.topOf(v.path), v.path.join('.')); } same(await sound.fetch(b.api), d, 'read back'); }
});
test('no edit goes to a program that is not the one read', async () => {
  const b = bench(), first = by(sound, 'mix'), d = sound.init(); assert.deepEqual(first.send(5, b.api.ctx, d), [], 'nothing was read yet'); assert.match(first.after(d), /Get from device/); assert.equal(first.after(d), '', 'said once');
  const now = await sound.fetch(b.api); assert.equal(first.send(5, b.api.ctx, now).length, 2); b.sim.load(150); for (const r of b.api.send(first.send(5, b.api.ctx, now))) sound.receive(r, now); assert.deepEqual(first.send(6, b.api.ctx, now), [], 'the unit said another algorithm'); assert.match(def.neverSend(val([4, 0, 1], 3)), /does not play/);
});
test('a change of program during the read, an unknown algorithm, no answer', async () => {
  const b = bench(), ask = b.api.request; let n = 0; b.api.request = async (...a) => { if (++n === 9) b.sim.load(200); return ask(...a); }; await assert.rejects(() => sound.fetch(b.api), /changed its program/); assert.equal(unit.alg, null);
  const c = bench(); c.st.v.set('0,18', [9, 1]); await assert.rejects(() => sound.fetch(c.api), /does not know/); await assert.rejects(() => sound.fetch(bench({}, false).api), /No answer/);
});
test('Send: the preset first, looked at, then every value', async () => {
  const d = T.startOf(200), b = bench({ base: 1 }); d[S.mix] = 33; d[S.cfg] = 12; const id = T.idsOf(d)[2]; wr(d, M.valAt(id), 17);
  const one = sound.sendAll.build(d, b.api.ctx); assert.equal(one.length, 2, 'before the unit loaded a preset: only the preset'); assert.equal(await def.beforeWrite(b.api, one), true); b.api.send(sound.sendAll.build(d, b.api.ctx)); assert.equal(b.st.crashed, undefined); same(await sound.fetch(b.api), T.tidy(d));
  const off = bench({ pc: false }); await assert.rejects(() => def.beforeWrite(off.api, sound.sendAll.build(d, off.api.ctx)), /MIDI Program Change/); assert.equal(sound.sendAll.build(d, off.api.ctx).length, 2);
});
test('a user program: the second effect is the user\'s word', async () => {
  const b = bench(), d = await sound.slots.fetch(b.api, 0, 3); assert.equal(d[S.preset], 120); b.st.v.set('0,20', [250, 2]); const x = await sound.fetch(b.api); assert.equal(x[S.preset], 255); if (M.PAIRS[M.algOf(x)]?.[1].length > 1) assert.ok(!by(sound, 'kind').dynamic(x).readOnly);
  b.sim.load(24 + 90); b.st.v.set('0,20', [250, 2]); const alg = b.st.v.get('0,18')[0]; if ([4, 5, 8].includes(alg)) { const y = await sound.fetch(b.api), k = by(sound, 'kind'); writeParam(y, k, k.dynamic(y).options[1][0]); assert.match(k.after(y), /Get from device/); assert.equal(M.fxOf(await sound.fetch(b.api)) >> 1, 1); }
});
test('Store keeps the group first, Put back returns it as it came', async () => {
  const b = bench(); await T.storeAs.run(b.api); assert.deepEqual(b.st.stored, [20]); const dump = b.put[0].bytes; assert.equal(M.parse(0x15, dump).bytes[0], 1, 'programs 17-32'); assert.ok(b.out.findIndex((m) => m.join() === val([1, 0], 1, 1).join()) < b.out.findIndex((m) => m.join() === val([1, 5], 20, 1).join())); assert.equal(await T.putBack.run(b.api), true); same(b.st.got[0], dump);
  const no = bench({}, false); await assert.rejects(() => T.storeAs.run(no.api)); assert.deepEqual(no.st.stored, []);
});
test('settings: read, changed and never the two dangerous events', async () => {
  const b = bench(), d = await system.fetch(b.api); assert.deepEqual([...d], [...system.init()]); for (const p of system.params) for (const [v] of p.options) assert.equal(def.neverSend(p.send(v, b.api.ctx)), null, p.key);
  assert.equal(system.sendAll.build(d, b.api.ctx).length, system.params.length - 2); assert.match(def.neverSend(val([1, 3], 1, 1)), /erases/); assert.match(def.neverSend(val([1, 4], 1, 1)), /factory/); assert.match(def.neverSend(val([2, 4], 5, 1)), /range/); assert.match(def.neverSend(val([4, 4, 0, 0], 1)), /./);
});
test('dumps stay as they are, only the channel changes', async () => {
  const b = bench(), l = def.requests.map((r) => b.api.send(r.bytes(b.api.ctx))[0]); assert.equal(l.length, 6); for (const x of l) { assert.ok(def.recognise(x)); assert.equal(def.skipOnSend(x), null); assert.equal(def.rewriteOnSend(x, { channel: 0 }), null); const [y] = def.rewriteOnSend(Uint8Array.from(x), { channel: 5 }); assert.equal(y[3], 5); same([...y].toSpliced(3, 1), x.toSpliced(3, 1)); }
  assert.match(def.sendQuestion(l).text, /6 dumps/); assert.equal(def.libraryItems(l).length, 6); assert.equal(typeof def.skipOnSend(val([2, 0], 1, 1)), 'string');
});
test('files and translators', () => {
  const json = (x) => JSON.parse(JSON.stringify(x));
  for (let i = 0; i < 240; i += 11) {
    const d = T.startOf(i); d[S.comp] = 4; d[S.cfg] = 20; d[S.level] = 40; same(sound.fromSyx(sound.toSyx(d, {})), d, `file ${i}`); const c = json(sound.toCommon(d)); same(sound.fromCommon(c).data, d);
    const s500 = mpx500.objects.find((o) => o.key === 'sound'), x = s500.fromCommon(c).data; assert.equal(M.algOf(x), PRESETS[i].alg); assert.equal(x[S.level], 40); assert.equal(x[S.comp], 5, '10:1'); for (const id of T.idsOf(d)) if (M.uses(x, id)) assert.equal(rd(x, M.valAt(id)), rd(d, M.valAt(id)));
    const y = sound.fromCommon(json(s500.toCommon(x))).data; for (const id of T.idsOf(d)) assert.equal(rd(y, M.valAt(id)), rd(d, M.valAt(id))); assert.equal(y[S.comp], 4); assert.equal(M.algOf(mpx100.objects.find((o) => o.key === 'sound').fromCommon(c).data), PRESETS[i].alg);
  }
  const r = sound.fromCommon({ model: 1, kind: 'effect', name: 'Hall', effects: { reverb: { seconds: 3, level: 1 } } }); assert.equal(M.algOf(r.data), 1); assert.ok(r.report.mapped.length);
});
