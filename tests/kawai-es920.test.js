// Kawai ES920 (kawai-es920.js): messages, session, files and translator, without the unit's program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kawai-es920.js';
import * as F from '../js/devices/defs/kawai-es920-data.js';
import * as P from '../js/devices/defs/kawai-es920-params.js';
import { by, differ, dice, own, put, shown, valuesOf } from './helpers/kawai-es920.js';

const [sound, system] = def.objects, hex = (m) => [...m].map((v) => v.toString(16).padStart(2, '0')).join(' '), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const any = (seed) => { const r = dice(seed), d = F.init(); for (const p of P.PARAMS) { const v = valuesOf(p, d); put(p, d, v[r(v.length)]); } return d; };
function bench() {
  const sim = def.simulate(), ctx = { channel: 0, data: {} }, sent = [];
  const talk = (m) => { sent.push(hex(m)); const got = []; let out = sim.handle(Uint8Array.from(m)) ?? []; while (out.length) { got.push(...out); out = out.flatMap((x) => { const a = def.answer(Uint8Array.from(x), ctx); return a ? sim.handle(a) ?? [] : []; }); } return got; };
  const client = { send: async (m) => talk(m), request: async (m, { collect, match }) => { const all = talk(m), messages = all.filter((x) => collect({ raw: x }, x)), end = all.find((x) => match({ raw: x }, x)); if (!end) throw new Error('no answer'); return { messages, end }; } };
  const api = { ctx, g: { client, set: {}, setObjectData(k, d) { this.set[k] = d; }, emit() {} }, toast() {}, saved: [], download: (b, n) => api.saved.push([n, b]), files: [], pickFiles: async () => api.files }; return { sim, ctx, sent, talk, api };
}
const act = (label, api) => sound.actions.find((a) => a.label === label).run(api), file = (name, bytes) => ({ name, arrayBuffer: async () => bytes.slice().buffer });

test('es920: every setting has its own place and shows every value', () => {
  const keys = new Set(); for (const p of P.PARAMS) { assert.ok(!keys.has(p.key), p.key); keys.add(p.key); const d = F.init(); for (const v of valuesOf(p, d)) { put(p, d, v); assert.equal(own(p, d), v, `${p.key} ${v}`); assert.notEqual(shown(p, d), 'undefined'); const m = P.message(p, d); if (m) assert.ok(m.every((x, i) => (x >= 0 && x < 128) || !i || i === m.length - 1), p.key); } }
});
test('es920: messages', () => {
  const d = F.init(), m = (key, v) => { put(by(key), d, v); return hex(P.message(by(key), d)); };
  assert.equal(m('main', 1), 'f0 40 7f 10 08 02 55 00 00 5f 1b 00 f7'); assert.equal(m('tuning', -2), 'f0 40 7f 10 08 02 51 03 7f 3e f7'); assert.equal(m('tempo', 200), 'f0 40 7f 10 08 02 56 01 7f 01 48 f7'); assert.equal(m('topboard', 4), 'f0 40 7f 10 08 02 50 08 00 7f f7');
  put(by('transposeOn'), d, 0); put(by('transpose'), d, 3); assert.equal(own(by('transposeOn'), d), 1, 'as on the unit'); put(by('stretch'), d, 2); assert.equal(P.message(by('stretch'), d), null); for (const key of ['style', 'fillIn', 'triplePedal']) assert.equal(P.message(by(key), d), null);
  const kinds = [P.OPEN, P.CLOSE, P.READ, ...P.all(any(1)), ...P.all(P.initSystem(), P.SYSTEM)]; assert.ok(kinds.every((x) => [0x10, 0x7e, 2].includes(x[3]) && ![0x52, 0x57, 0x5a, 0x71].includes(x[6])), 'no function, recorder or service message');
});
test('es920: a session is opened once, and again when a button ended it or no answer came; a new type brings the values shown', () => {
  const { ctx } = bench(), d = F.init(), p = by('halfPedal'); const a = sound.sendParam(p, 5, d, ctx); assert.equal(a.length, 2); assert.equal(hex(a[0]), hex(P.OPEN)); assert.ok(a.sendKey); assert.equal(sound.sendParam(p, 5, d, ctx).length, 1);
  const s = def._test.stateOf(ctx); s.sent -= def._test.WAIT + 1; assert.equal(sound.sendParam(p, 5, d, ctx).length, 2, 'no answer'); def.answer(Uint8Array.from([0xf0, 0x40, 0x7f, 7, 4, 0x21, 0x50, 0x11, 0, 0xf7]), ctx); s.sent -= 1e5; s.heard = s.sent + 5; assert.equal(sound.sendParam(p, 5, d, ctx).length, 1, 'answered, long ago');
  put(by('channel'), d, 4); put(by('multi'), d, 1); put(by('local'), d, 0); sound.sendParam(by('local'), 0, d, ctx); def.answer(Uint8Array.from([0xf0, 0x40, 0x7f, 0x7e, 4, 0x21, 1, 0, 0xf7]), ctx); assert.deepEqual(system.sendParam(by('speaker'), 0, P.initSystem(), ctx).map((m) => m.slice(6, 8)), [[1, 1], [0x58, 0], [0x58, 16], [0x58, 1], [0x51, 11]], 'a button ended it');
  put(by('reverbType'), d, 3); assert.deepEqual(sound.sendParam(by('reverbType'), 3, d, ctx).map((m) => m[7]), [8, 7, 3, 9]); put(by('fxType'), d, 6); assert.deepEqual([...d.slice(0x1a, 0x1c)], [5, 5]);
});
test('es920: the demo unit: written, read back, and nothing without a connection', async () => {
  const { sim, ctx, talk, api } = bench(), d = any(5); if (d[0xc0] === 2) d[0xc0] = 1; if (!d[0xc0]) d[0x44] = 0; assert.deepEqual(talk(P.READ), []); for (const m of sound.sendAll.build(d, ctx)) talk(m); assert.deepEqual(differ(d, sim.mem.d, P.PARAMS.filter((p) => p.msg && p.key !== 'transposeOn')), []);
  const s = P.initSystem(); s[0] = 5; s[4] = 1; s[6] = 60; for (const m of system.sendAll.build(s, ctx)) talk(m); assert.deepEqual(sim.mem.s, s); assert.deepEqual(await system.fetch(api), s);
  const got = await sound.fetch(api); assert.deepEqual(differ(got, d, P.PARAMS.filter((p) => p.msg && !p.quiet && !['transposeOn', 'stretch'].includes(p.key))), []); await sound.fetch(api);
  const one = Uint8Array.from([0xf0, 0x40, 0x7f, 0x10, 4, 0x21, 0x50, 0x11, 0, 127, 0xf7]); assert.equal(sound.receive(one, d, ctx)[by('halfPedal').offset], 10); assert.equal(system.receive(one, s, ctx), null);
});
test('es920: what the unit never reports is "?" and not sent until it is set', async () => {
  const quiet = P.PARAMS.filter((p) => p.quiet), d = sound.init(), sent = (x) => P.all(x).map((m) => hex(m.slice(6, 9))), at = (key) => hex(by(key).msg.at); assert.equal(quiet.length, 17);
  for (const p of quiet) { assert.equal(P.message(p, d), null, p.key); if (!p.dynamic(d).hidden) assert.equal(shown(p, d), '?', p.key); const was = d.slice(); p.set(d, own(p, d)); assert.deepEqual(d, was, p.key); } assert.ok(quiet.every((p) => !sent(d).includes(hex(p.msg.at))));
  const { ctx, api, talk } = bench(); assert.deepEqual(sound.sendParam(by('main'), 9, d, ctx).map((m) => hex(m.slice(6, 9))), ['01 01 f7', at('main'), at('reverbOn'), at('reverbType')], 'a new sound brings its own effects');
  put(by('reverbDepth'), d, 4); assert.ok(sent(d).includes(at('reverbDepth')) && !sent(d).includes(at('reverbTime'))); put(by('fxType'), d, 3); assert.equal(sent(d).filter((x) => /^55 1[1-5]/.test(x)).length, 5); assert.ok(!sent(d).includes(at('fxOn'))); put(by('tempo'), d, 300); assert.equal(own(by('tempo'), d), 300);
  api.data = d; def._test.stateOf(ctx).open = false; for (const m of sound.sendAll.build(d, ctx)) talk(m); assert.equal(own(by('reverbDepth'), await sound.fetch(api)), 4, 'connected: as set here'); def._test.stateOf(ctx).open = false; const again = await sound.fetch(api); assert.ok(quiet.every((p) => P.message(p, again) === null), 'connected again: the panel may have changed them');
  assert.ok(P.filled(sound.init()).every((v, i) => v === F.init()[i])); await act('Save file', api); assert.equal(F.readFile(api.saved.pop()[1]).list[0][0x16], 4); assert.deepEqual(sound.fromCommon(JSON.parse(JSON.stringify(sound.toCommon(d)))).data, d); assert.equal(sound.toCommon(sound.init()).effects.reverb.level, undefined);
});
test('es920: nothing connects by itself, and the Connect page says what connecting does', () => {
  for (const o of def.objects) assert.equal(o.fetchOnOpen, false, o.key); assert.equal(def.identity, false); assert.equal(def.answer(Uint8Array.from(P.OPEN), {}), null); assert.deepEqual(def.speedTest, { only: true });
  assert.match(def.unitSetup[0].where, /ends Registration mode, sets channel 1, multi-timbral off/); assert.equal(def.unitSetup[0].required, true);
});
test('es920: files, their order and the list of an opened file', async () => {
  const list = upTo(28).map((i) => any(i)), all = F.writeFile(3, list), { api, ctx } = bench(); assert.equal(all.length, 6640); assert.deepEqual(F.readFile(all), { kind: 3, list }); assert.deepEqual(all.slice(32 + 7 * 236, 32 + 8 * 236), list[1], 'number 1 of the seven banks comes first');
  assert.deepEqual(F.readFile(F.writeFile(6, [list[3]], 4)), { kind: 6, list: [list[3]] }); const bad = all.slice(); bad[7] = 0x38; assert.equal(F.readFile(bad), null); assert.equal(F.readFile(all.slice(0, 6000)), null); assert.equal(F.readFile(new Uint8Array(4)), null);
  assert.equal(sound.slots.writable(0, ctx), false); assert.throws(() => sound.slots.store(0, 0, ctx, list[0]), /Open a file/); await assert.rejects(act('Save all', api), /Open a file/); api.files = [file('A.KM3', all)]; await act('Open file', api);
  assert.equal(sound.slots.names(1, ctx).length, 4); assert.deepEqual(await sound.slots.fetch(api, 1, 2), list[6]); const d = any(77); assert.deepEqual(sound.slots.store(1, 2, ctx, d), []); await act('Save all', api); assert.deepEqual(F.readFile(api.saved.pop()[1]).list, list.map((x, i) => (i === 6 ? d : x)));
  api.data = d; await act('Save file', api); const [name, one] = api.saved.pop(); assert.match(name, /\.KM6$/); api.files = [file(name, one)]; await act('Open file', api); assert.deepEqual(api.g.set.sound, d); api.files = [file('x.km6', bad)]; await assert.rejects(act('Open file', api), /no registration file/);
  assert.equal(def.files[0].identify(all, 'My set.KM3').name, 'My set'); assert.equal(def.files[0].patches(all).length, 28); assert.equal(def.readFile('a', all)[4].name.slice(0, 3), '2-1'); assert.equal(def.readFile('a', bad), null);
});
test('es920: translator', () => {
  for (const i of upTo(30)) { const d = any(i), c = JSON.parse(JSON.stringify(sound.toCommon(d))); assert.deepEqual(sound.fromCommon(c).data, d); delete c.extra; const x = sound.fromCommon(c).data; assert.equal(x[1], d[1] === 3 ? 2 : d[1]); if (d[1] < 2) assert.equal(x[2], d[2]); if (d[1] === 1) assert.deepEqual([own(by('layerBalance'), x), x[7]], [own(by('layerBalance'), d), d[7]]); if (d[1] === 2) assert.deepEqual([x[13], x[10], x[4]], [d[13], d[10] || x[10], d[4]]); }
  const { data, report } = sound.fromCommon({ model: 1, name: 'Other', parts: [{ on: true, name: 'Church Organ', low: 60, high: 127, level: 1 }, { on: true, name: 'Wood Bass', low: 0, high: 59, level: 0.5, transpose: 12 }], effects: { reverb: { type: 'Cathedral', level: 0.7 }, chorus: { type: 'Chorus', level: 0.4 } } });
  assert.deepEqual([data[1], F.NAMES[data[2]], F.NAMES[data[4]], data[10], data[11], data[0x15], data[0x16], data[0x18], data[0x19]], [2, 'Church Organ', 'Wood Bass', 60, 1, 5, 7, 1, 3]); assert.ok(report.approximated.length);
});
