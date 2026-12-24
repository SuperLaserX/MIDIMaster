// Boss VF-1: algorithms and their settings, effects that move, assigns, messages, memories, presets from a firmware file, utility
// settings, translator, demo unit. Against the unit's own OS in an emulator: tests/boss-vf1-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import vf, { _test as T, simulate, findPresets } from '../js/devices/defs/boss-vf1.js';
import * as P from '../js/devices/defs/boss-vf1-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, utility } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, channel: 0, names: {} });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) }), find = (a, group, label) => P.PARAMS.find((p) => p.algo === a && p.group === group && p.label === label), K = (key) => P.PARAMS.find((p) => p.key === key), M = (key) => P.UTILITY_PARAMS.find((p) => p.key === key);
function rig(opt) {
  const sim = simulate(opt), told = [], c = ctx();
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, api: { ctx: c, g: { client }, toast: (t) => told.push(t), data: null } };
}
const samePlayed = (a, b, what) => assert.ok(T.sameUsed(a, b), `${what}: ${P.inUse(b).filter((i) => a[i] !== b[i]).map((i) => `${i}: ${a[i]} not ${b[i]}`)}`);

test('VF-1: 37 algorithms: every start is in range, every setting shows, writes and takes its text', () => {
  assert.equal(P.ALGOS.length, 37); assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  for (const a of P.ALGOS) { const d = P.blank(a.n); assert.equal(hex(P.fit(d)), hex(d), a.name); assert.equal(patch.name(d), 'INIT'); assert.ok(P.inUse(d).length > 80); assert.ok(P.PARAMS.filter((p) => p.algo === a.n && !view(p, d).hidden).length > 8, a.name); }
  for (const p of P.PARAMS) {
    if (p.algo === undefined) continue; const { min, max } = paramRange(p); assert.ok(p.label && p.group && !/undefined/.test(p.group + p.label), p.key);
    for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  const t = find(0, 'Delay', 'Delay Time'); assert.deepEqual([0, 90, 91, 103].map((v) => formatParam(t, v)), ['0ms', '1800ms', 'BPM ♩×1/4', 'BPM ♩×4.0']); assert.equal(t.parse('410'), 20); assert.equal(formatParam(find(0, 'Reverb', 'Reverb Time'), 1), '0.1s');
});

test('VF-1: only the settings of the algorithm and of the chosen kind show; a kind brings its own settings', () => {
  const d = P.blank(0), kind = K('a0_127'), counts = kind.options.map(([v]) => { writeParam(d, kind, v); assert.equal(hex(P.fit(d)), hex(d), `kind ${v}`); return P.PARAMS.filter((p) => p.algo === 0 && p.group === 'Modulation' && !view(p, d).hidden).length; });
  assert.ok(new Set(counts).size > 4 && counts.every((n) => n > 3), counts.join()); assert.ok(P.PARAMS.filter((p) => p.algo === 1).every((p) => view(p, d).hidden));
  const fine = find(0, 'Delay', 'Fine Time'), time = find(0, 'Delay', 'Delay Time'); writeParam(d, time, 95); assert.ok(view(fine, d).hidden, 'no fine time with a note length'); writeParam(d, time, 5); assert.ok(!view(fine, d).hidden);
  const mic = P.blank(22), input = find(22, 'Left: Mic Converter', 'Input'), output = find(22, 'Left: Mic Converter', 'Output'); writeParam(mic, output, 2); writeParam(mic, input, 3); assert.equal(readParam(mic, output), 4); assert.deepEqual(view(output, mic).options.map(([v]) => v), [0, 4]);
});

test('VF-1: the two effects that move: every order is reached from every other, COMP and OCTAVE stay together', () => {
  for (const alg of [0, 1, 2]) {
    const [[a], [b]] = P.MOVED[alg]; let states = 0;
    for (let x = 0; x < 9; x++) for (let y = 0; y < 9; y++) {
      const w = P.blank(alg); w[a] = x; w[b] = y; const f = P.fit(w); if (f[a] === x && f[b] === y && x !== y) states++; assert.notEqual(f[a], f[b]);
      const d = P.blank(alg); d[a] = 4; d[b] = 7; for (const [o, v] of P.placeSteps(f)) P.move(d, o, v); assert.deepEqual([d[a], d[b]], [f[a], f[b]]); assert.equal(new Set(P.chainOf(f)).size, 9);
    }
    assert.equal(states, alg === 2 ? 70 : 72);
  }
  assert.ok(patch.groupInfo.Algorithm.draw({ data: P.blank(1) })); assert.ok(patch.groupInfo['4-Band Equalizer'].draw({ data: P.blank(0), set() {} })); for (let v = 0; v < 37; v++) assert.ok(patch.galleries[0].draw({ value: v }));
});

test('VF-1: assigns: ends inside the target, a target that goes away is left', () => {
  const d = P.blank(0), kind = K('a0_127'); writeParam(d, kind, 1); const t = P.ALGOS[0].targets.findIndex((x, i) => i > 1 && P.reachable(d, i) && /FLANGER/.test(P.targetName(d, i)[0])); assert.ok(t > 1);
  writeParam(d, K('as1_target'), t); const v = P.targetValues(d, t); assert.deepEqual([readParam(d, K('as1_min')), readParam(d, K('as1_max'))], [v.min, v.max]); writeParam(d, kind, 2); assert.ok(P.reachable(d, readParam(d, K('as1_target')))); assert.notEqual(readParam(d, K('as1_target')), t);
  for (const a of P.ALGOS) { const e = P.blank(a.n); for (let i = 0; i < P.targetCount(e); i++) { const [g, l] = P.targetName(e, i); assert.ok(g && l && !/undefined/.test(g + l), `${a.name} ${i}`); } const g = view(K('as2_group'), e).options; assert.ok(g.length > 2); writeParam(e, K('as2_group'), g.at(-1)[0]); assert.equal(readParam(e, K('as2_group')), g.at(-1)[0]); assert.ok(view(K('as2_target'), e).options.length); }
});

test('VF-1: messages: bytes in halves, files come back, pauses, one request to write for many stores', () => {
  const d = T.demoPatch(5), m = T.fileMessages(d, ctx()); assert.deepEqual([m[0].length, m[1].length, m[2].slice(5, 9)], [255, 155, [0x12, 0x60, 0, 0]]); assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null);
  const u = P.initUtility(), um = T.utilityMessages(u, ctx()); assert.equal(hex(utility.fromSyx(um.map(U8))), hex(u)); assert.equal(hex(P.fitUtility(u)), hex(u));
  assert.ok(vf.recognise(U8(m[0])) && vf.recognise(U8(um[0])) && !vf.recognise(U8(K('category').send(0, ctx(), d)))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!vf.recognise(bad));
  for (const x of [...m, ...um, ...P.playMessages(d, ctx()), T.writeRequest(ctx()), ...vf.requests.map((r) => r.bytes(ctx()))]) assert.match(vf.describe(U8(x)), /^VF-1 (?!.*(undefined|data at))/);
  assert.ok(vf.gapAfter(T.writeRequest(ctx())) >= 2000 && vf.gapAfter(P.change(ctx(), d, 0, 2)) >= 100); assert.equal(vf.gapAfter(P.change(ctx(), d, 175)), 0);
  const list = [0, 1, 2].flatMap((i) => patch.slots.store(0, i, ctx(), d)), one = vf.tidySend(list, ctx()); assert.equal(one.filter((x) => x[6] === 0x70).length, 1); assert.equal(one.at(-1)[6], 0x70); assert.equal(one.length, list.length - 2);
  const dump = [3, 4].flatMap((i) => T.patchMessages(d, ctx(), T.userAt(1, i))), sent = vf.tidySend(dump, ctx()); assert.equal(sent.length, 4 + 2 * P.finish(d, ctx()).length + 1); assert.deepEqual(vf.tidySend(m, ctx()), m);
});

test('VF-1: memories: Edit reads and plays, Store is read back and refused without MIDI BULK LOAD, assign ends above 100', async () => {
  const { sim, api, told } = rig(), d = T.demoPatch(4); assert.equal(await patch.slots.fetchName(api, 0, 2), 'STAGE BASS'); samePlayed(await patch.slots.fetch(api, 0, 2), sim.state.temp, 'Edit'); assert.equal(patch.name(await patch.fetch(api)), 'STAGE BASS');
  assert.deepEqual([[0, 0], [1, 100], [2, 0], [3, 9]].map(([b, i]) => patch.slots.slotLabel(b, i)), ['UA1', 'UB101', 'PA1', 'PB10']); assert.deepEqual([0, 1, 2, 3].map(patch.slots.writable), [true, true, false, false]);
  for (const m of patch.slots.store(1, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(sim.state.writes, 1); samePlayed(sim.state.user[141], d, 'Store'); assert.equal(await patch.slots.stored(api, 1, 40, d), true);
  sim.state.bulkLoad = false; await assert.rejects(patch.fetch(api), /MIDI BULK LOAD/); sim.state.bulkLoad = true; assert.equal(await patch.slots.stored(api, 1, 41, d), false); assert.match(told.at(-1), /MIDI BULK LOAD/);
  const far = P.blank(0), t = P.ALGOS[0].targets.findIndex((_, i) => i > 1 && P.reachable(far, i) && P.targetValues(far, i).max > 100); writeParam(far, K('as1_target'), t); assert.match(patch.slots.storeQuestion(0, 3, api.ctx, far), /press WRITE/); assert.doesNotMatch(patch.slots.storeQuestion(0, 3, api.ctx, d), /press WRITE/); assert.equal(readParam(T.kept(far), K('as1_max')), 100);
});

test('VF-1: presets: names only, their settings from a firmware file', async () => {
  assert.equal(P.PRESETS.length, 202); const { api } = rig(); await assert.rejects(patch.slots.fetch(api, 2, 5), /Load from firmware/); assert.deepEqual(vf.restore && vf.files.length, 1); assert.ok(patch.actions.some((a) => /firmware/i.test(a.label)));
  const all = P.PRESETS.map((n, i) => { const d = P.blank(i % 37); patch.setName(d, n); return d; }), image = new Uint8Array(1000 + 202 * 200).fill(255); all.forEach((d, i) => image.set(d, 500 + 200 * i)); const got = findPresets(image); all.forEach((d, i) => assert.equal(hex(got.slice(194 * i, 194 * i + 194)), hex(d)));
  assert.equal(findPresets(image.subarray(0, 20000)), null);
  const body = Array.from(image).flatMap((v) => [v >> 4, v & 15]), file = [0x4d, 0x54, 0x68, 0x64, 0, 0]; for (let i = 0; i < body.length; i += 256) file.push(0xf0, 0x82, 0x0b, 0x41, 0, 0, 0x23, 0x12, 1, 0, 0, 0, ...body.slice(i, i + 256), 0, 0xf7); assert.equal(hex(findPresets(U8(file))), hex(got), 'as an update file');
});

test('VF-1: utility settings are sent as they change, the program map with the rest', async () => {
  const { sim, api, told } = rig(), d = await utility.fetch(api); for (const [k, v] of [['level', 77], ['output', 2], ['scale3_4', 31]]) { writeParam(d, M(k), v); sim.handle(U8(M(k).send(v, api.ctx, d))); } assert.equal(hex(sim.state.utility), hex(d));
  assert.equal(M('map_5').send, undefined); writeParam(d, M('map_5'), 303); assert.equal(readParam(d, M('map_5')), 303); assert.match(formatParam(view(M('map_5'), d), 303), /^UB1/); api.data = d; await T.sendUtility(api); assert.equal(hex(sim.state.utility), hex(d)); assert.equal(sim.state.writes, 1); assert.equal(told.length, 1);
  assert.equal(new Set(P.UTILITY_PARAMS.flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i))).size, P.UTILITY_SIZE);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendUtility(api)); assert.equal(sent, 0);
});

test('VF-1: names', () => { const d = P.blank(); patch.nameField.set(d, 'My ~ patch, which is long'); assert.equal(patch.nameField.get(d), 'My   patch, w'); assert.equal(patch.nameField.send(d, ctx()).length, 11 + 26); });

test('VF-1: translator: exact within the unit, the nearest effects from others', () => {
  for (let a = 0; a < 37; a++) { const d = P.blank(a), c = patch.toCommon(d); assert.equal(hex(patch.fromCommon(c).data), hex(d)); assert.doesNotMatch(JSON.stringify(c.effects), /null/); }
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 353, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1200, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.distortion.type, a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.type, a.c.reverb.seconds, a.c.modulation.type, a.c.eq.bands[2].gain, a.c.eq.bands[2].q], ['FUZZ', 0.7, 353, 0.4, 'PLATE', 2.5, 'Phaser', -4, 2]);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.match(T.summary(b.d), /COMP > NS > HR > CHORUS/);
  assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/);
});

test('VF-1: demo unit and complete dump by banks', () => {
  const sim = simulate(), got = vf.fullDump.flatMap((s) => { const r = sim.handle(U8(s.bytes(ctx()))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; }); const items = vf.libraryItems(got); assert.equal(items.length, 1 + 202); assert.equal(items[1].name, 'INIT'); assert.equal(items.at(-1).label, 'User patch UB101');
  sim.state.bulkLoad = false; for (let i = 0; i < 10; i++) { const d = T.demoPatch(i); for (const m of P.playMessages(d, ctx())) sim.handle(U8(m)); samePlayed(sim.state.temp, d, `demo ${i}`); }
});
