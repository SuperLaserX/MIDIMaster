// E-mu Orbit 9090, Planet Phatt, Carnaval: what they add to the Vintage Keys (tempo, beats and songs, MIDI banks), and the first
// Orbit software, which has less. The checks through the units' own OS are in emu-orbit-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import orbit from '../js/devices/defs/emu-orbit.js';
import phatt from '../js/devices/defs/emu-planetphatt.js';
import carnaval from '../js/devices/defs/emu-carnaval.js';
import keys from '../js/devices/defs/emu-vintagekeys.js';
import { pairsOf, CMD } from '../js/devices/defs/emu-proteus-common.js';
import * as P from '../js/devices/defs/emu-proteus-params.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const ALL = [orbit, phatt, carnaval], { message } = orbit._codec;
const obj = (def, key) => def.objects.find((o) => o.key === key), by = (o, key) => o.params.find((p) => p.key === key);
const FIRST = { proteusLayout: { ...orbit._model.layout, presets: 512 } };
const ctx = (more) => ({ channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set(['beats', 'songs']), ...more });
const view = (p, d, c) => ({ ...p, ...(p.dynamic?.(d, c) ?? {}) });
const api = (def) => { const sim = def.simulate(); return { sim, ctx: ctx(), g: { client: { request: async (m, o) => { const l = sim.handle(m); return o.match ? { raw: l.find((x) => o.match(x, x)) } : { messages: l.filter((x) => o.collect(x, x)) }; } } } }; };

test('beats and songs: read one by one, a change sends its own beat or song', async () => {
  for (const def of ALL) {
    const a = api(def), beats = obj(def, 'beats'), songs = obj(def, 'songs'), b = await beats.fetch(a), s = await songs.fetch(a);
    assert.deepEqual(b, beats.init()); assert.deepEqual(s, songs.init()); assert.equal(b.length, 600); assert.equal(s.length, 2240);
    writeParam(b, by(beats, 'b42x'), -7); const m = beats.sendParam(by(beats, 'b42x'), -7, b, ctx()); assert.equal(m[4], 0x31); assert.equal(m[5], 42); a.sim.handle(m); assert.deepEqual(await beats.fetch(a), b);
    writeParam(s, by(songs, 's3.2a'), 129); a.sim.handle(songs.sendParam(by(songs, 's3.2a'), 129, s, ctx())); assert.deepEqual(await songs.fetch(a), s);
    assert.deepEqual(songs.fromSyx(songs.toSyx(s, ctx())), s); assert.deepEqual(def.libraryItems([...beats.toSyx(b, ctx()), ...songs.toSyx(s, ctx())], ctx()).map((x) => x.key), ['beats', 'songs']);
    for (const o of [beats, songs]) for (const p of o.params) { const v = readParam(o.init(), p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${def._model.id} ${p.key}: ${v}`); }
    assert.deepEqual(songs.sendParam(by(songs, 's3.2a'), 129, s, ctx({ loaded: new Set() })), [], 'not before it was read'); assert.match(songs.warning(ctx({ loaded: new Set() })), /first/);
    const master = await obj(def, 'master').fetch(a); assert.equal(master.length, P.masterSize(def._model));
  }
});

test('a song step: only what the unit takes there', () => {
  const o = obj(orbit, 'songs'), d = o.init(), opts = (i) => by(o, `s0.${i}a`).options.map(([v]) => v);
  assert.equal(Math.max(...opts(0)), 99); assert.equal(Math.max(...opts(1)), 129); assert.equal(Math.max(...opts(9)), 137);
  const hidden = (k) => !!view(by(o, `s0.1${k}`), d, ctx()).hidden; writeParam(d, by(o, 's0.1a'), 128); assert.ok(hidden('r') && hidden('t')); writeParam(d, by(o, 's0.1a'), 101); assert.ok(hidden('r') && !hidden('t')); writeParam(d, by(o, 's0.1a'), 129); assert.ok(!hidden('r'));
});

test('the first Orbit software: fewer settings, no beats or songs', async () => {
  const c = ctx({ settings: FIRST }), m = obj(orbit, 'master'), d = m.init(), v = (n) => view(by(m, `m${n}`), d, c);
  assert.ok(v(343).hidden && !v(340).hidden); assert.equal(v(340).options.length, 3); assert.equal(v(338).options.length, 60); assert.equal(v(367).options.length, 4);
  const nums = m.sendAll.build(d, c).flatMap(pairsOf).map(([n]) => n); assert.ok(nums.includes(340) && !nums.includes(341) && nums.includes(382));
  await assert.rejects(obj(orbit, 'songs').fetch({ ...api(orbit), ctx: c }), /1\.x/); assert.match(obj(orbit, 'beats').warning(c), /1\.x/);
  assert.equal(P.presetNumberLabel(orbit._model, FIRST.proteusLayout, 130), '130'); assert.equal(P.presetNumberLabel(orbit._model, orbit._model.layout, 130), '002\u00b9'); assert.equal(P.presetNumberLabel(keys._model, keys._model.layout, 130), '130');
});

test('the channels\' message leaves the unit time; units of one product number are told apart', () => {
  const m = obj(orbit, 'master'), l = m.sendAll.build(m.init(), ctx()); assert.ok(orbit.gapAfter(l[0]) >= 880); assert.ok(orbit.gapAfter(l[1]) < 50);
  for (const a of ALL) for (const b of ALL) { const o = obj(a, 'preset'); assert.equal(b.recognise(a._codec.presetMessage(0, 1, o.init())), a === b); assert.equal(b.recognise(message(0, CMD.version, a._model.number, 50, 48, 48)), a === b); }
});

test('MIDI bank: program changes in banks 1-4 skip the program map', () => {
  const sim = orbit.simulate(), say = (...p) => sim.handle(orbit._codec.setMessages(0, p)[0]), preset = () => P.word(sim.state.master, P.masterAt(259, 0));
  say([367, 2]); sim.handle([0xc0, 9]); assert.equal(preset(), 265); say([367, 0], [521, 300]); sim.handle([0xc0, 9]); assert.equal(preset(), 300);
});

test('the translator between them: tempo shapes, filters and instruments', () => {
  const o = obj(orbit, 'preset'), q = obj(phatt, 'preset'), v = obj(keys, 'preset'), d = o.init(), put = (n, x) => writeParam(d, by(o, `p${n}`), x);
  put(64, 7); put(130, 5); put(131, 90); const c = o.toCommon(d); assert.equal(c.lfo[0].wave, 'saw'); assert.equal(c.filter.type, 'hpf');
  const p = q.fromCommon(c, q.init()).data; assert.equal(P.word(p, 64), 7); assert.equal(P.word(p, 130), 5); assert.ok([13, 14].includes(P.word(p, 23) >> 8));
  const k = v.fromCommon(c, v.init()).data; assert.equal(P.word(k, 64), 3); assert.equal(P.word(k, 130), 2);
  for (const def of ALL) { const x = obj(def, 'preset'), r = x.fromCommon({ model: 1, kind: 'patch', name: 'New', osc: [{ on: true, wave: 'saw' }], filter: { type: 'bpf', slope: 24, cutoff: 0.5 } }, x.init()); assert.equal(def._model.plain[P.instrumentName(def._model.layout, P.word(r.data, 23))], 'saw'); assert.equal(P.word(r.data, 130), 7); }
});
