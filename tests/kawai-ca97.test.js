// Kawai CA97 and CA67 (kawai-ca97.js): settings, messages, files, translator and demo unit, without the units' programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ca97 from '../js/devices/defs/kawai-ca97.js';
import ca67 from '../js/devices/defs/kawai-ca67.js';
import * as F from '../js/devices/defs/kawai-ca97-data.js';
import * as P from '../js/devices/defs/kawai-ca97-params.js';
import { any, differ, hidden, own, places, put, shown, upTo, valuesOf } from './helpers/kawai-ca97.js';

const DEFS = { ca97, ca67 }, hex = (m) => [...m].map((v) => v.toString(16).padStart(2, '0')).join(' '), each = (what, f) => { for (const key of ['ca97', 'ca67']) test(`${key}: ${what}`, () => { const def = DEFS[key], list = def._test.PARAMS; return f({ key, def, list, M: F.MODELS[key], sound: def.objects[0], by: (k) => list.find((p) => p.key === k) }); }); };
function bench(def) {
  const sim = def.simulate(), ctx = { channel: 0, data: {} }, talk = (m) => sim.handle(Uint8Array.from(m)) ?? [];
  const client = { request: async (m, { collect, match }) => { const out = talk(m), messages = out.filter((x) => collect({ raw: x }, x)); if (!out.some((x) => match({ raw: x }, x))) throw new Error('no answer'); return { messages }; } };
  const api = { ctx, g: { client, set: {}, setObjectData(k, d) { this.set[k] = d; }, emit() {} }, toast() {}, saved: [], download: (b, n) => api.saved.push([n, b]), files: [], pickFiles: async () => api.files }; return { sim, ctx, talk, api };
}
const file = (name, bytes) => ({ name, arrayBuffer: async () => bytes.slice().buffer });

each('every setting has its own place and shows every value', ({ list, M }) => {
  const seen = new Map(); for (const p of list) { const k = `${p.offset}`; assert.ok(!seen.has(p.key)); seen.set(p.key, k); for (const v of valuesOf(p, F.init(M))) { const d = F.init(M); put(p, d, v); assert.equal(own(p, d), v, `${p.key} ${v}`); assert.ok(!/undefined|\?/.test(shown(p, d)), p.key); if (!['mode', 'main', 'reverbType', 'fxType'].includes(p.key)) assert.ok(places(F.init(M), d).length <= 1, p.key); } }
  const offsets = list.filter((p) => !['lowerBalance'].includes(p.key)).map((p) => p.offset); assert.equal(new Set(offsets).size, offsets.length); assert.equal(list.length, 350 + (seen.has('smart') ? 1 : 0)); assert.equal(M.sounds.length, M.id === 'kawai-ca97' ? 80 : 60); assert.equal(new Set(M.sounds).size, M.sounds.length);
});
each('messages', ({ list, M, by }) => {
  const d = F.init(M), m = (key, v) => { put(by(key), d, v); return P.messagesFor(list, by(key), d, 2).map(hex); };
  assert.deepEqual(m('damperReso', 7), ['f0 40 7f 10 08 02 50 02 7f 07 f7']); assert.deepEqual(m('temperKey', 3), ['f0 40 7f 10 08 02 50 0d 7f 00 03 f7']); assert.deepEqual(m('tuning', 0), ['f0 40 7f 10 04 02 16 40 f7']); assert.deepEqual(m('local', 0), ['b2 7a 00']); assert.deepEqual(m('multi', 2), ['f0 40 7f 30 04 02 00 02 f7']); assert.deepEqual(m('multi', 0), ['f0 40 7f 30 04 02 00 00 f7']);
  assert.deepEqual(m('main', 9).slice(0, 2), ['f0 40 7f 10 04 02 20 09 09 f7', 'c2 09']); assert.equal(m('mode', 2)[0], `f0 40 7f 10 04 02 21 09 ${hex([M.lower])} f7`); assert.deepEqual(m('splitPoint', 48), ['f0 40 7f 10 04 02 0f 30 f7']); for (const key of ['reverbDepth', 'transpose', 'tone', 'channel', 'fx0']) assert.deepEqual(P.messagesFor(list, by(key), d), [], key);
  assert.deepEqual(m('voicing60', -5), ['f0 40 7f 10 08 02 50 17 7f 00 05 3b 40 40 40 40 40 40 40 40 40 40 40 f7']); assert.deepEqual(m('minTouch', 20), []); assert.deepEqual([[0xc0, 1], P.READ, P.all(list, d).find((b) => b[7] === 2), P.all(list, d).find((b) => b[7] === 0x1b)].map(P.pause), [200, 1200, 70, 1200]);
  const all = P.all(list, any(list, M, 3)); assert.ok(all.every((b) => b[0] !== 0xf0 || (b[4] === 4 && [0, 0x0f, 0x14, 0x16, 0x17, 0x19, 0x20, 0x21, 0x22, 0x26].includes(b[6])) || (b[4] === 8 && b[6] === 0x50 && b[7] < 0x1c)), 'no other message'); assert.equal(new Set(all.map(hex)).size, all.length);
});
each('what the unit does not report is "?" and is not sent', ({ list, sound, by }) => {
  const d = sound.init(), quiet = list.filter((p) => p.quiet); assert.equal(quiet.length, 33); for (const p of quiet) { assert.deepEqual(p.msg(d), [], p.key); if (!hidden(p, d)) assert.equal(shown(p, d), '?', p.key); const was = d.slice(); p.set(d, own(p, d)); assert.deepEqual(d, was); }
  assert.ok(sound.sendAll.build(d, {}).every((b) => b[4] === 8)); put(by('tuning'), d, 4); assert.equal(sound.sendAll.build(d, {}).length, 1 + sound.sendAll.build(sound.init(), {}).length); put(by('mode'), d, 1); assert.ok(d[F.S + 1] !== F.UNKNOWN && d[F.S + 2] !== F.UNKNOWN && d[F.S + 3] === F.UNKNOWN);
});
each('the demo unit: sent, read back, and a sound chosen there', async ({ def, list, M, sound }) => {
  const { sim, ctx, talk, api } = bench(def), d = any(list, M, 9); d[F.S + 0x1e] = 0; for (const m of sound.sendAll.build(d, ctx)) talk(m); assert.deepEqual(differ(sim.mem.d, d, list.filter((p) => p.msg && !hidden(p, d) && p.key !== 'minTouch')), []);
  const got = await sound.fetch(api); assert.deepEqual(differ(got, d, list.filter((p) => p.item !== undefined && p.key !== 'minTouch' || p.block)), []); assert.equal(got[F.S], F.UNKNOWN);
  const o = sound.receive(Uint8Array.from([0xc0, 3]), got, ctx); assert.deepEqual([o[F.S], o[F.S + 1]], [0, 3]); assert.equal(sound.receive(Uint8Array.from([0xb0, 0, 0]), got, ctx), null); assert.equal(sound.receive(Uint8Array.from([0xc0, 3]), got, ctx), null, 'with a bank: of the four hands mode');
  assert.equal(sound.receive(Uint8Array.from([0xf0, 0x40, 0, 0x10, 4, 2, 0x20, 5, 6, 0xf7]), got, ctx)[F.S + 2], 6); assert.equal(sound.receive(Uint8Array.from([0xf0, 0x41, 0, 0x10, 4, 2, 0x20, 5, 6, 0xf7]), got, ctx), null); const rep = Uint8Array.from([0xf0, 0x40, 0, 0x10, 4, 0x0e, 0x50, 0x1b, 0x7f, 2, 0xf7]); assert.equal(sound.receive(rep, sim.mem.d, ctx)[F.S], sim.mem.d[F.S], 'asked for'); assert.equal(sound.receive(rep, sim.mem.d, { data: {} })[F.S], F.UNKNOWN, 'a sound chosen on the panel'); assert.equal(sound.fetchOnOpen, false); assert.match(def.unitSetup[0].where, /until it is switched off/); assert.ok(def.unitSetup.every((s) => s.name.length <= 50 && s.where.length <= 90));
});
each('files of both models, and the list of an opened file', async ({ key, def, list, M, sound }) => {
  const { api, ctx } = bench(def), all = upTo(16).map((i) => any(list, M, i)), bytes = F.writeFile(3, all, M), act = (label) => sound.actions.find((a) => a.label === label).run(api), other = F.MODELS[key === 'ca97' ? 'ca67' : 'ca97'];
  assert.equal(bytes.length, 10000); assert.deepEqual(F.readFile(bytes, M).list, all); assert.equal(F.readFile(bytes.slice(0, 9999), M), null); assert.equal(F.readFile(new Uint8Array(40), M), null); assert.throws(() => sound.slots.store(0, 0, ctx, all[0]), /Open a file/); await assert.rejects(act('Save all'), /Open a file/);
  api.files = [file('a.KM3', bytes)]; await act('Open file'); assert.equal(sound.slots.names(1, ctx)[2], F.nameOf(all[10])); assert.deepEqual(await sound.slots.fetch(api, 1, 2), all[10]); assert.deepEqual(sound.slots.store(0, 1, ctx, sound.init()), []); await act('Save all'); const [, saved] = api.saved.pop(); assert.deepEqual(F.readFile(saved, M).list[1], P.filled(sound.init(), M)); assert.ok(F.readFile(saved, M).list[1].every((v, i) => i < F.S || v !== F.UNKNOWN));
  api.data = all[3]; await act('Save file'); const [name, one] = api.saved.pop(); assert.equal(name, 'No 3.KM6'); api.files = [file(name, one)]; await act('Open file'); assert.deepEqual(api.g.set.sound, all[3]); api.files = [file('x', new Uint8Array(20))]; await assert.rejects(act('Open file'), /no registration file/);
  const theirs = F.writeFile(6, [F.setName(F.init(other), 'Hers')], other), read = F.readFile(theirs, M); assert.equal(read.model, other); assert.ok(read.list[0][F.S + 3] < M.sounds.length); assert.equal(def.files[0].identify(theirs, 'x.KM6'), null, 'the other model offers it'); assert.equal(def.files[0].identify(one, 'x.KM6').name, 'x'); assert.equal(def.files[0].patches(bytes).length, 16); assert.equal(def.readFile('a', bytes)[8].name, 'B-1 No 8');
});
each('translator', ({ key, list, M, sound }) => {
  for (const i of upTo(24)) { const d = any(list, M, i), c = JSON.parse(JSON.stringify(sound.toCommon(d))), o = DEFS[key === 'ca97' ? 'ca67' : 'ca97'].objects[0]; assert.deepEqual(sound.fromCommon(c).data, d); assert.deepEqual(o.fromCommon(c).data, F.convert(d, M, F.MODELS[key === 'ca97' ? 'ca67' : 'ca97'])); delete c.extra; const x = sound.fromCommon(c).data; assert.equal(x[F.S], d[F.S] === 3 ? 2 : d[F.S]); if (d[F.S] < 2) assert.equal(x[F.S + 1], d[F.S + 1]); }
  const { data, report } = sound.fromCommon({ model: 1, name: 'Other', parts: [{ on: true, name: 'Church Organ', low: 60, high: 127, level: 1 }, { on: true, name: 'Wood Bass', low: 0, high: 59, level: 0.5, transpose: 12 }], effects: { reverb: { type: 'Cathedral', level: 0.7, time: 0.3 }, chorus: { type: 'Chorus', level: 0.4 } } });
  assert.deepEqual([data[F.S], M.sounds[data[F.S + 1]], M.sounds[data[F.S + 3]], data[F.S + 4], data[F.S + 0x0a], data[F.R + 5], data[F.R + 6], data[F.R + 7], data[F.R + 1]], [2, 'Church Organ', 'Wood Bass', 60, 1, 5, 7, 3, 3]); assert.ok(report.approximated.length); assert.ok(sound.fromCommon({}).data);
});
