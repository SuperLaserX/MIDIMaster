// Soundart Chameleon (soundart-chameleon*.js) against the MIDI tables of the manuals of Australis 1.21 and Amp-O-Matic 1.0.
// The programs are encrypted and were not opened: these tests prove the documents, not the unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/soundart-chameleon.js';
import { AUSTRALIS, AUSTRALIS_PLAY, AMP, AMP_PLAY, PAIRS, EFFECTS, PEDALS, POST } from '../js/devices/defs/soundart-chameleon-data.js';
import { hostOf, enginesOf } from '../js/devices/engines.js';

const { soundInit, ampInit } = def._test, ampDef = def.variant({ engine: 'amp' }), S = def.objects[0], SP = def.objects[1], A = ampDef.objects[0], AP = ampDef.objects[1];
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i), P = (o, k) => o.params.find((p) => p.key === k), at = (o, k) => P(o, k).offset, seen = (o, k, d) => { const p = P(o, k); return p.dynamic ? { ...p, ...p.dynamic(d) } : p; }, ctx = { channel: 4 };
const feed = (o, d, msgs, c = ctx) => msgs.reduce((x, m) => o.receive(m, x, c) ?? x, d);

test('Australis: every number of both MIDI tables is a setting, a pair of settings, or a pedal', () => {
  const cc = new Set([...AUSTRALIS, ...AUSTRALIS_PLAY].map((r) => r.at).concat(Object.keys(PAIRS).map(Number)));
  // the control changes of the table, without bank select (0, 32) and the two that end notes (120, 123)
  const table = [1, 3, 5, 7, ...range(9, 31), ...range(33, 64), ...range(67, 97), ...range(100, 118)];
  assert.deepEqual([...cc].filter((n) => n < 128).sort((a, b) => a - b), table); assert.deepEqual([...cc].filter((n) => n >= 128).map((n) => n - 128).sort((a, b) => a - b), range(0, 83));
  assert.equal(new Set(AUSTRALIS.map((r) => r.at)).size, AUSTRALIS.length); assert.equal(new Set(S.params.map((p) => p.key)).size, S.params.length);
});

test('Amp-O-Matic: every number of both MIDI tables is a setting', () => {
  const one = [...AMP, ...AMP_PLAY].map((r) => r.at).filter((n) => n < 128).sort((a, b) => a - b), two = AMP.map((r) => r.at - 128).filter((n) => n >= 0).sort((a, b) => a - b);
  assert.deepEqual(one, [6, 7, 11, ...range(16, 23), 29, 30, 31, ...range(33, 42), 48, 49, 60, 61, 72, 73, ...range(81, 85)]);
  assert.deepEqual(two, [...range(16, 31), ...range(33, 118)]); assert.equal(new Set(A.params.map((p) => p.key)).size, A.params.length);
});

test('a setting goes as its control change or as polyphonic pressure', () => {
  const d = soundInit(); d[at(S, 'cutoff1')] = 77; d[at(S, 'tempo')] = 55;
  assert.deepEqual(S.sendParam(P(S, 'cutoff1'), 0, d, ctx), [[0xb4, 24, 77]]); assert.deepEqual(S.sendParam(P(S, 'tempo'), 0, d, ctx), [[0xa4, 0, 55]]); assert.equal(P(S, 'tempo').options[55][1], '120');
  const p = P(S, 'pitch1'); assert.deepEqual([p.format(64), p.format(0), p.format(127), p.parse('+12'), p.parse('-64'), p.parse('99')], ['0', '-64', '+63', 76, 0, 127]);
  const s = P(S, 'send'); assert.deepEqual([s.format(0), s.format(125), s.format(126), s.parse('Dry'), s.parse('Wet')], ['Dry', '125', 'Wet', 0, 126]);
});

test('a snapshot of the unit fills the page; the common settings set both of a pair', () => {
  const want = soundInit(); for (const r of AUSTRALIS) want[r.at] = r.options ? r.options.at(-1)[0] : (r.at * 7) % 128;
  const msgs = S.sendAll.build(want, ctx); assert.equal(msgs.length, AUSTRALIS.length); assert.deepEqual([...feed(S, soundInit(), msgs)], [...want]); assert.equal(S.receive(msgs[0], want, ctx), null);
  assert.equal(S.receive([0xb5, 24, 1], want, ctx), null); assert.equal(S.receive([0xb4, 2, 1], want, ctx), null); // another channel; no such setting
  for (const [n, pair] of Object.entries(PAIRS)) { const i = Number(n), d = feed(S, soundInit(), [i < 128 ? [0xb4, i, 33] : [0xa4, i - 128, 33]]); assert.deepEqual(pair.map((x) => d[x]), [33, 33], n); }
  assert.deepEqual(PAIRS[102], [at(S, 'cutoff1'), at(S, 'cutoff2')]); assert.deepEqual(PAIRS[199], [at(S, 'v.freq1'), at(S, 'v.freq2')]);
  // a number that the list does not have is not taken; any number above 0 is On
  const d = soundInit(); assert.equal(S.receive([0xa4, 1, 90], d, ctx), null); assert.equal(feed(S, d, [[0xa4, 3, 127]])[at(S, 'sync2')], 1);
});

test('Amp-O-Matic: two channels; the effect gives its settings their names', () => {
  const d = ampInit(); assert.equal(d[at(A, 'efx')], 1); const msgs = A.sendAll.build(d, ctx); assert.deepEqual([...new Set(msgs.map((m) => m[0]))].sort(), [0xb1, 0xb4]); assert.equal(msgs.length, AMP.length);
  const want = ampInit(); for (const r of AMP) want[r.at] = r.options ? r.options.at(-1)[0] : (r.at * 5) % 128; assert.deepEqual([...feed(A, ampInit(), A.sendAll.build(want, ctx))], [...want]);
  // the choices go first
  const first = msgs.findIndex((m) => m[1] === 18 && m[0] === 0xb4); assert.ok(msgs.findIndex((m) => m[1] === 17 && m[0] === 0xb4) < first);
  // the same channel for both: the effects stay at home
  const same = ampInit(); same[at(A, 'efx')] = 4; assert.ok(A.sendAll.build(same, ctx).length < 40); assert.deepEqual(A.sendParam(P(A, 'pa.p0'), 0, same, ctx), []); assert.deepEqual(A.sendParam(P(A, 'efx'), 0, same, ctx), []);
  d[at(A, 'pa.type')] = PEDALS.indexOf('Compressor'); assert.deepEqual(range(0, 5).map((i) => { const v = seen(A, `pa.p${i}`, d); return v.hidden ? null : v.label; }), ['Threshold', 'Ratio', 'Attack', 'Release', 'Gain', null]);
  d[at(A, 'f1.type')] = POST.indexOf('Delay'); assert.equal(seen(A, 'f1.p14', d).label, 'Param 14'); assert.match(A.groupInfo['FX 1'].note(d), /which number each has/); assert.equal(A.groupInfo['FX 2'].note(d), '');
  d[at(A, 'premodel')] = 0; assert.deepEqual([seen(A, 'pre0', d).label, seen(A, 'pre1', d).hidden], ['Volume', true]); d[at(A, 'eqtype')] = 2; assert.equal(seen(A, 'eq11', d).label, 'PreBW'); assert.equal(seen(A, 'eq11', d).hidden, false);
  for (const [t, sets] of Object.entries(EFFECTS)) assert.ok(PEDALS.includes(t) || POST.includes(t), t) || assert.ok(!sets || sets.length <= 15);
});

test('programs: Australis takes a bank first, Amp-O-Matic only the number', () => {
  const d = SP.init(), p = P(SP, 'program'); d[p.offset] = 128; d[at(SP, 'bank')] = 4; assert.deepEqual(p.send(0, ctx, d), [[0xb4, 0, 16], [0xc4, 127]]); d[p.offset] = 0; assert.deepEqual(p.send(0, ctx, d), []);
  const x = feed(SP, SP.init(), [[0xb4, 32, 3], [0xc4, 9], [0xb4, 1, 50]]); assert.deepEqual([x[at(SP, 'bank')], x[p.offset], x[1]], [3, 10, 50]);
  const e = AP.init(); e[at(AP, 'program')] = 1; assert.deepEqual(P(AP, 'program').send(0, ctx, e), [[0xc4, 0]]); assert.equal(P(AP, 'bank'), undefined);
});

test('nothing the editor sends is SysEx, a reset or a bad number', () => {
  const out = []; for (const o of [S, SP, A, AP]) { const d = o.init(); for (const p of o.params) for (const v of p.options ? p.options.map(([n]) => n) : [0, 1, 64, 127]) { const x = Uint8Array.from(d); x[p.offset] = v; out.push(...(p.send ? p.send(v, ctx, x) : o.sendParam(p, v, x, ctx))); } for (const a of o.actions || []) a.run({ ctx, setData() {}, send: (m) => out.push(...m) }); }
  assert.ok(out.length > 1000); for (const m of out) { assert.ok([0xa0, 0xb0, 0xc0].includes(m[0] & 0xf0), String(m)); assert.ok(m.slice(1).every((b) => b >= 0 && b < 128)); assert.ok((m[0] & 0xf0) !== 0xb0 || ![121, 122].includes(m[1])); }
  for (const x of [def, ampDef]) assert.equal(x.noSysex, true);
});

test('one entry in the lists, two programs inside it; the demo unit takes both', () => {
  assert.equal(hostOf('soundart-chameleon'), null); assert.deepEqual([enginesOf('soundart-chameleon').own, ...enginesOf('soundart-chameleon').engines.map((e) => e.label)], ['Australis', 'Amp-O-Matic']);
  assert.equal(def.variant({}), def); assert.equal(def.variant({ engine: '' }), def); assert.equal(ampDef.id, def.id);
  for (const [x, o] of [[def, S], [ampDef, A]]) { const u = x.simulate({ channel: 4 }), d = o.init(); d[o.params[3].offset] = 1; for (const m of o.sendAll.build(d, ctx)) assert.deepEqual(u.handle(m), []); assert.deepEqual([...u.state.data[o.key]], [...d]); assert.equal(u.state.sysex, 0); }
  assert.equal(def.describe([0xa0, 1, 3]), 'Australis Osc1 Wave: Square'); assert.equal(ampDef.describe([0xb0, 17, 15]), 'Amp-O-Matic PreAmp Model: High Gain');
});

test('translator: both kinds come back exactly; another sound is described, nothing is hidden', () => {
  const d = soundInit(); d[at(S, 'wave1')] = 20; d[at(S, 'cmix')] = 40; d[at(S, 'send')] = 30; const c = S.toCommon(d); assert.equal(c.osc[0].wave, 'own:Wave17'); assert.deepEqual([...S.fromCommon(c).data], [...d]);
  const { extra, ...rest } = c, r = S.fromCommon({ ...rest, extra: { family: 'soundart-chameleon' } }); for (const k of ['wave1', 'cutoff1', 'reso1', 'a2', 's2', 'cmix', 'send', 'mix2', 'transpose']) assert.equal(r.data[at(S, k)], d[at(S, k)], k); assert.ok(extra);
  const e = ampInit(); e[at(A, 'f3.on')] = 1; e[at(A, 'f3.type')] = 1; const x = A.toCommon(e); assert.equal(x.kind, 'effect'); assert.equal(x.effects.reverb.type, 'Reverb'); assert.deepEqual([...A.fromCommon(x).data], [...e]);
  const y = A.fromCommon({ effects: { delay: { level: 1, time: 300 }, reverb: { time: 0.5, level: 0.4 } } }); assert.match(y.report.dropped.join(), /Delay/); assert.equal(y.data[at(A, 'f3.type')], 1);
});
