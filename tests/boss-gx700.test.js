// Boss GX-700: parameters, the chain, harmonist scales, assigns, messages, memories, system settings, translator, demo unit.
// Against the unit's own OS in an emulator: tests/boss-gx700-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import gx, { _test as T, playMessages, simulate } from '../js/devices/defs/boss-gx700.js';
import * as P from '../js/devices/defs/boss-gx700-params.js';

let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
const { patch, system } = T, U8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), ctx = () => ({ deviceId: 0, names: {} });
const K = (key) => P.PARAMS.find((p) => p.key === key), S = (key) => P.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d, c = ctx()) => ({ ...p, ...(p.dynamic?.(d, c) ?? {}) });
const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
function rig(opt) {
  const sim = simulate(opt), told = [], c = ctx();
  const client = { send: async (m) => { sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); if (!complete()) throw new Error('Incomplete'); } };
  return { sim, told, api: { ctx: c, g: { client }, toast: (t) => told.push(t), data: null } };
}

test('GX-700: every byte of a patch has a parameter, and every parameter shows, writes and takes its text', () => {
  assert.equal(P.BLOCKS.at(-1).offset + P.BLOCKS.at(-1).size, P.SIZE);
  const bytes = new Set(Array.from({ length: P.CHARS }, (_, i) => P.NAME + i));
  for (const p of P.PARAMS) for (let i = 0; i < (p.nibbles ?? p.size ?? 1); i++) bytes.add(p.offset + i);
  assert.equal(bytes.size, P.SIZE); assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  for (const p of [...P.PARAMS, ...P.SYSTEM_PARAMS]) {
    const d = P.SYSTEM_PARAMS.includes(p) ? P.initSystem() : P.blank(), { min, max } = paramRange(p);
    for (const v of p.options ? p.options.map(([x]) => x).filter((x) => !(x === 29 && /^mod_3[012]$/.test(p.key))) : [min, max, (min + max) >> 1]) { writeParam(d, p, v); if (/^ctl.*_(group|min|max)$/.test(p.key)) continue; assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} "${t}"`); }
  }
  assert.equal(hex(P.fit(P.blank())), hex(P.blank()));
});

test('GX-700: only the settings of the chosen kind show', () => {
  const shown = (mode, more = {}) => { const d = set(P.blank(), 'mod_1', mode); for (const [k, v] of Object.entries(more)) set(d, k, v); return P.PARAMS.filter((p) => p.key.startsWith('mod_') && !view(p, d).hidden && !/^User/.test(p.group)).map((p) => p.label); };
  assert.deepEqual(shown(0), ['Effect', 'Mode', 'Rate', 'Depth', 'Manual', 'Resonance', 'Separation', 'Gate']);
  assert.deepEqual(shown(5), ['Effect', 'Mode', 'Frequency', 'Effect level', 'Direct level']);
  assert.deepEqual(shown(6, { mod_5: 1 }), ['Effect', 'Mode', 'Type', 'Vowel 1', 'Vowel 2', 'Pedal']);
  const d = P.blank(); set(d, 'pre_6', 30); assert.equal(show(d, 'pre_6'), '30'); set(d, 'pre_1', 2); assert.equal(show(d, 'pre_6'), '-30'); assert.ok(view(K('pre_8'), d).hidden);
  set(d, 'delay_1', 1); assert.ok(view(K('delay_5'), d).hidden && !view(K('delay_3'), d).hidden); set(d, 'delay_2', 5); assert.ok(view(K('delay_3'), d).hidden);
});

test('GX-700: the chain holds every effect once', () => {
  const d = P.blank(); set(d, 'chain1', 13); assert.deepEqual(P.chainOf(d), [13, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 1]);
  assert.equal(hex(K('chain1').send(13, ctx(), d)), hex([0xf0, 0x41, 0, 0x79, 0x12, 8, 0, 0, 1, ...P.chainOf(d), 28, 0xf7]));
  d.fill(3, 1, 14); assert.deepEqual(P.chainOf(P.fit(d)), Array.from({ length: 13 }, (_, i) => i + 1)); assert.ok(patch.groupInfo.Chain.draw({ data: d }));
});

test('GX-700: harmonist: the interval sets its notes, a note of your own makes it USER', () => {
  const d = set(P.blank(), 'mod_1', 3); assert.equal(show(d, 'mod_30'), '+3rd'); assert.equal(get(d, 'mod_41'), 28); set(d, 'mod_29', 2); assert.deepEqual(P.scaleOf(2, 16)[2], 28);
  set(d, 'mod_41', 5); assert.equal(show(d, 'mod_30'), 'USER'); const own = d[K('mod_41').offset + 3]; set(d, 'mod_29', 9); assert.equal(d[K('mod_41').offset + 3], own, 'the key leaves a voice of your own');
  assert.equal(show(d, 'mod_31'), '+5th'); set(d, 'mod_30', 14); assert.equal(show(d, 'mod_30'), 'Unison'); assert.equal(get(d, 'mod_41'), 24); assert.equal(K('mod_30').send(14, ctx(), d).length, 13);
});

test('GX-700: assigns: targets by effect, whole range at the start, the travel in order', () => {
  assert.equal(P.TARGETS.length, 134); const d = P.blank(); assert.ok(view(K('ctl1_min'), d).hidden);
  set(d, 'ctl1_target', 93); assert.equal(show(d, 'ctl1_min'), '1ms'); assert.equal(show(d, 'ctl1_max'), '2000ms'); assert.deepEqual(view(K('ctl1_target'), d).options.map((o) => o[1]).slice(0, 3), ['On/Off', 'Mode', 'Time C']);
  set(d, 'ctl1_target', 27); assert.equal(show(d, 'ctl1_max'), 'METAL 5150'); set(d, 'ctl1_target', 67); assert.equal(show(d, 'ctl1_min'), '-2400'); set(d, 'ctl1_target', 133); assert.equal(show(d, 'ctl1_max'), 'ON');
  set(d, 'ctl1_lo', 90); set(d, 'ctl1_hi', 40); assert.deepEqual([get(d, 'ctl1_lo'), get(d, 'ctl1_hi')], [40, 40]);
});

test('GX-700: names keep the display\'s own symbols', () => {
  const d = P.blank(); patch.nameField.set(d, 'MS1959(Ⅱ)→␙ too long'); assert.equal(patch.nameField.get(d), 'MS1959(Ⅱ)→␙'); assert.equal(d[P.NAME + 7], 0x1a); assert.equal(patch.nameField.send(d, ctx()).length, 5 + 4 + 12 + 2);
});

test('GX-700: messages: a patch is fifteen, the program map goes whole, files come back', () => {
  const d = T.demoPatch(6), m = playMessages(d, ctx()); assert.deepEqual([m.length, m.at(-1).slice(5, 9)], [15, [4, 127, 127, 127]]);
  assert.equal(hex(patch.fromSyx([m.flat().slice(0, 77), ...m.slice(1)].map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete');
  const s = P.initSystem(); assert.deepEqual(T.systemMessages(s, ctx()).map((x) => x.length - 11), [19, 128, 128]); assert.equal(hex(system.fromSyx(T.systemMessages(s, ctx()).map(U8))), hex(s));
  assert.ok(m.slice(0, 14).every((x) => gx.recognise(U8(x)))); assert.ok(!gx.recognise(U8(K('level').send(0, ctx(), d)))); const bad = U8(m[0]); bad[12] ^= 1; assert.ok(!gx.recognise(bad));
  for (const x of [...m, ...T.systemMessages(s, ctx()), ...gx.requests.map((r) => r.bytes(ctx()))]) assert.match(gx.describe(U8(x)), /^GX-700(?!.*undefined)/);
});

test('GX-700: memories: names, Edit plays, Store is read back and refused without MIDI BULK LOAD', async () => {
  const { sim, api, told } = rig(), d = T.demoPatch(2); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHORUS');
  assert.equal(hex(await patch.slots.fetch(api, 1, 4)), hex(sim.state.preset[4])); assert.equal(hex(sim.state.temp), hex(sim.state.preset[4])); assert.equal(hex(await patch.fetch(api)), hex(sim.state.temp));
  for (const m of patch.slots.store(0, 40, api.ctx, d)) sim.handle(U8(m)); assert.equal(hex(sim.state.user[40]), hex(d)); assert.equal(await patch.slots.stored(api, 0, 40, d), true);
  sim.state.bulkLoad = false; const other = T.demoPatch(3); for (const m of patch.slots.store(0, 40, api.ctx, other)) sim.handle(U8(m)); assert.equal(await patch.slots.stored(api, 0, 40, other), false); assert.match(told[0], /MIDI BULK LOAD/);
  assert.match(patch.slots.storeQuestion(0, 40, api.ctx, d), /user patch 41.*MIDI BULK LOAD/); assert.deepEqual([0, 1].map(patch.slots.writable), [true, false]);
});

test('GX-700: system settings: read first, sent whole, checked', async () => {
  const { sim, api, told } = rig(), d = await system.fetch(api); writeParam(d, S('map3'), 150); writeParam(d, S('from'), 10); writeParam(d, S('reverb'), 187); api.data = d;
  await T.sendSystem(api); assert.equal(hex(sim.state.system), hex(d)); assert.equal(told.length, 1); assert.equal(formatParam(S('map3'), readParam(d, S('map3'))), '151 (preset)');
  sim.state.bulkLoad = false; writeParam(d, S('pitch'), 1); await assert.rejects(T.sendSystem(api), /MIDI BULK LOAD/);
  api.g.client.request = async () => { throw new Error('No reply'); }; let sent = 0; api.g.client.send = async () => { sent++; }; await assert.rejects(T.sendSystem(api)); assert.equal(sent, 0);
  assert.ok(system.notLive && !system.sendParam);
});

test('GX-700: translator: exact within the unit, the nearest effects from others', () => {
  for (let i = 0; i < 7; i++) assert.equal(hex(patch.fromCommon(patch.toCommon(T.demoPatch(i))).data), hex(T.demoPatch(i)));
  const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { d: data, c: patch.toCommon(data).effects, report }; };
  const a = from({ distortion: { type: 'Fuzz', drive: 0.7, level: 1 }, delay: { ms: 350, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 }, modulation: { type: 'Phaser', rate: 0.3, depth: 0.6, level: 1 }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 1200, gain: -4, q: 2 }] } });
  assert.deepEqual([a.c.distortion.type, a.c.distortion.drive, a.c.delay.ms, a.c.delay.feedback, a.c.reverb.type, a.c.reverb.seconds, a.c.modulation.type, a.c.eq.bands[1]], ['FUZZ', 0.7, 350, 0.4, 'PLATE', 2.5, 'Phaser', { name: 'Mid', kind: 'peak', hz: 1250, gain: -4, q: 2 }]);
  const b = from({ pitch: { cents: -730, level: 0.5 }, chorus: { rate: 0.2, level: 0.8 }, dynamics: { stages: [{ type: 'compressor' }, { type: 'gate' }] } }); assert.equal(b.c.pitch.cents, -730); assert.equal(b.c.modulation.type, 'Chorus'); assert.match(T.summary(b.d), /COMP > NS > MOD > CHORUS/);
  assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/);
});

test('GX-700: demo unit and complete dump by banks', () => {
  const sim = simulate(), got = gx.fullDump.flatMap((s) => { const r = sim.handle(U8(s.bytes(ctx()))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
  const items = gx.libraryItems(got); assert.equal(items.length, 201); assert.deepEqual([items[0].object, items[2].name, items[200].label], ['system', 'CLEAN CHORUS', 'Preset 200']);
  sim.state.bulkLoad = false; sim.handle(U8([0xc0, 4])); assert.equal(patch.name(sim.state.temp), 'WIDE DELAY');
});
