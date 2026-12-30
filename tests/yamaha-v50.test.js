// Yamaha V50 (js/devices/defs/yamaha-v50*.js): parameters, slots, songs, rhythm, dump, demo unit and translators. What
// its own OS does with the messages: tests/yamaha-v50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import v50, { FX, SIZE, KEY, press, selectSong, init, toMem, fromMem, seqBytes, writeSetup } from '../js/devices/defs/yamaha-v50.js';
import * as P from '../js/devices/defs/yamaha-v50-params.js';
import * as R from '../js/devices/defs/yamaha-v50-rhythm.js';
import dx11 from '../js/devices/defs/yamaha-dx11.js';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import ys200 from '../js/devices/defs/yamaha-ys200.js';
import fb01 from '../js/devices/defs/yamaha-fb01.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { DEF_IDS } from '../js/devices/registry.js';
import { step } from './helpers/random.js';

const obj = Object.fromEntries(v50.objects.map((o) => [o.key, o]));
const asList = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const mk = () => ({ channel: 0, deviceId: 0, names: {}, data: {}, loaded: new Set() });
const range = (p, d) => { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.options) return q.options.map(([v]) => v); const { min, max } = paramRange(q); return Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const valid = (o, d) => { for (const p of o.params) { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (!q.hidden) assert.ok(range(p, d).includes(readParam(d, p)), `${o.key} ${p.key} = ${readParam(d, p)}`); } };
let x = 5;
const rnd = (m) => { x = step(x); return (x >> 8) % m; };
const some = (o) => { const d = o.init(); for (const p of o.params) { if (p.readOnly || p.hidden || p.dynamic?.(d, {})?.hidden) continue; const v = range(p, d); writeParam(d, p, v[rnd(v.length)]); p.after?.(d, 0, mk()); } return d; };

/** A page's api over a demo unit. */
function page(sim = v50.simulate()) {
  const ctx = mk();
  const send = (m) => asList(m).filter((b) => b.length).flatMap((b) => sim.handle(Uint8Array.from(b)) || []).map((b) => Uint8Array.from(b));
  const g = { objectData: ctx.data, loadedKeys: ctx.loaded, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { s: { timeout: 1 }, drain: async () => {}, request: async (b, { match }) => { const r = send([b]).find((m) => match(null, m)); if (!r) throw new Error('No reply from the unit within 1 ms'); return { raw: r }; } } };
  return { sim, ctx, send, api: { g, ctx, send, data: (k) => ctx.data[k] ?? obj[k].init(), setData: (k, d) => { ctx.data[k] = d; }, confirm: async () => true } };
}

test('V50: registered; every byte of its objects is a parameter; the initial data is valid', () => {
  assert.ok(DEF_IDS.includes('yamaha-v50'));
  for (const o of v50.objects) {
    const seen = new Set(o.params.map((p) => p.offset));
    assert.equal(seen.size, o.size, `${o.key} bytes`);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
    valid(o, o.init());
    for (let k = 0; k < 5; k++) valid(o, some(o));
  }
  assert.equal(P.EFFECTS.length, 33); assert.equal(R.INSTRUMENTS.length, 61);
});

test('V50: a voice in the memory layout and back; effects hide what they do not have', () => {
  const { voice } = obj;
  for (let k = 0; k < 20; k++) { const d = some(voice); const once = fromMem(toMem(d)); assert.deepEqual(fromMem(toMem(once)), once); assert.equal(once.length, SIZE); }
  const p = (k) => voice.params.find((q) => q.key === k), d = init();
  writeParam(d, p('fx_no'), 0); assert.ok(p('fx_p1').dynamic(d).hidden);
  writeParam(d, p('fx_no'), 1); assert.equal(p('fx_p1').dynamic(d).label, 'Time'); assert.equal(d[FX + 2], 100, 'the level stays');
});

test('V50: a song\'s tempo and rhythm number come in two bytes each', () => {
  const { song } = obj, d = song.init(), p = (k) => song.params.find((q) => q.key === k);
  writeParam(d, p('tempo'), 150); assert.deepEqual([...d.subarray(2, 4)], [1, 22]);
  d[0] = 1; writeParam(d, p('rnumber'), 145); assert.deepEqual([...d.subarray(24)], [17, 1]);
  assert.deepEqual([readParam(d, p('tempo')), readParam(d, p('rnumber'))], [150, 145]);
  assert.equal(song.sendAll, null); assert.equal(song.slots.store, undefined);
});

test('V50: the pauses it needs: clearing a song, choosing one, the VelCurve, the settings', () => {
  const gaps = (l) => l.map((m) => v50.gapAfter(m)).filter(Boolean);
  assert.deepEqual(gaps(selectSong(0, 2)), [250]);
  assert.deepEqual(gaps(press(0, KEY.JOB, KEY.P1 + 2, KEY.P1 + 5, KEY.YES)), [2500]);
  assert.deepEqual(gaps(obj.voice.slots.store(0, 5, mk(), init())), [], 'Store\'s YES needs none');
  assert.deepEqual(gaps(obj.system.sendAll.build(obj.system.init(), mk()).filter((m) => m.length === 45)), [500]);
  // the keys that restart the unit or start its test program are never sent
  const all = JSON.stringify([v50.requests.map((r) => r.bytes(mk())), v50.objects.map((o) => o.sendAll?.build(o.init(), mk()))]);
  assert.ok(!all.includes('[240,67,16,16,118,56,') && !all.includes('[240,67,16,24,'));
});

test('V50: the demo unit reads, stores one place; songs and rhythm patterns go in and back', async () => {
  const { sim, ctx, send, api } = page();
  for (const [key, list, n] of [['voice', 'voices', 42], ['performance', 'perfs', 7]]) {
    const o = obj[key], d = o.setName(some(o), 'Mine');
    const before = sim.unit[list][0].map((m) => m.join());
    send(o.slots.store(0, n, ctx, d));
    sim.unit[list][0].forEach((m, i) => assert.equal(m.join() === before[i], i !== n, `${key} ${i}`));
    assert.equal(o.name(await o.slots.fetch(api, 0, n)).trim(), 'Mine');
    const names = []; await o.slots.scanBank(api, 0, (i, s) => { names[i] = s; }); assert.equal(names.length, 100); assert.equal(names[n].trim(), 'Mine');
  }
  const gr = v50.groove.patterns, song = await gr.read(api, 's', 0);
  assert.equal(song.name, 'DEMO'); assert.equal(song.events.length, 12); assert.equal(song.tempo, 120);
  await assert.rejects(() => gr.write(api, 's', 0, { ...song, timeSig: [7, 3] }), /no 7\/3/);
  await assert.rejects(() => gr.write({ ...api, confirm: async () => false }, 's', 0, song), /Not sent/);
  assert.equal((await gr.read(api, 's', 0)).events.length, 12);
  await gr.write(api, 's', 0, { ...song, tempo: 200, timeSig: [3, 4], events: song.events.slice(0, 5) });
  const back = await gr.read(api, 's', 0); assert.deepEqual([back.tempo, back.timeSig, back.events.length], [200, [3, 4], 5]);
  const d = obj.song.setName(some(obj.song), 'NewName'); await writeSetup(api, 0, d);
  assert.deepEqual(await obj.song.slots.fetch(api, 0, 0), d); assert.equal((await gr.read(api, 's', 0)).events.length, 5, 'its notes stay');
  const ev = [{ part: 'r', tick: 0, note: 36, vel: R.LEVEL_VEL[7], gate: 6 }, { part: 'r', tick: 50, note: 96, vel: R.LEVEL_VEL[2], gate: 6 }];
  const other = sim.unit.rhythm; await gr.write(api, 'r', 9, { ...gr.empty('r', 9), events: ev });
  assert.notDeepEqual(sim.unit.rhythm, other); assert.deepEqual((await gr.read(api, 'r', 9)).events, ev); assert.equal((await gr.read(api, 'r', 0)).events.length, 24);
});

test('V50: the dialogs: song setup, rhythm song names, pattern time, the message on the display', async () => {
  const { sim, api } = page();
  const run = async (o, label, answer) => { let asked; const a = obj[o].actions.find((q) => q.label === label); const data = await obj[o].slots?.fetch(api, 0, 0) ?? obj[o].init(); await a.run({ ...api, data, setData: (d) => { api.g.objectData[o] = d; }, toast: () => {}, form: async (_t, fields) => { asked = fields; for (const f of fields) if (f.type === 'select') assert.ok(f.options.some((q) => q.value === f.value), f.key); return answer; } }); return asked; };
  await run('song', 'Write to a song…', { n: '4' }); assert.equal(obj.song.name(sim.unit.songs[4]), 'DEMO');
  const names = await run('setup', 'Rhythm song names…', { s0: 'Mine', s1: 'Two' }); assert.equal(names[0].value, 'DemoSong');
  const area = () => R.openArea(sim.unit.rhythm); assert.equal(String.fromCharCode(...area().songs[1].name).trim(), 'Two');
  await run('setup', 'Pattern time…', { n: '0', b: '2' }); assert.deepEqual(R.toPattern(area().patterns[0]).timeSig, [3, 4]);
});

test('V50: its complete dump goes back in, bank by bank in the library', async () => {
  const a = page(), b = page();
  a.send(obj.voice.slots.store(0, 3, a.ctx, obj.voice.setName(some(obj.voice), 'Mine')));
  const read = (u) => v50.fullDump.map((st) => { const r = v50.requests.find((q) => q.label === st.request); const m = u.send(r.bytes(u.ctx)).filter((q) => !st.accept || st.accept(q)); assert.equal(m.length, st.expect, st.request); return m; });
  const one = read(a), all = one.flat();
  b.send(all);
  const two = read(b);
  assert.deepEqual(two.slice(2, 5), one.slice(2, 5));
  const items = v50.libraryItems(all);
  assert.deepEqual(['voice', 'performance', 'song'].map((k) => items.filter((it) => it.object === k).length), [101, 101, 8]);
  assert.ok(items.some((it) => it.name.trim() === 'Mine'));
  for (const it of items) if (it.data) assert.equal(it.data.length, obj[it.object].size, it.label);
  for (const m of all) { assert.ok(v50.describe(m).startsWith('V50'), v50.describe(m)); }
  assert.match(v50.sendQuestion(all).text, /empty/); assert.equal(v50.sendQuestion(one[2]), null);
  assert.equal(v50.prefer(one[0]), 3); assert.ok(v50.prefer(asList(dx11.objects[0].toSyx(dx11.objects[0].init(), mk()))) < 1);
});

test('V50 translators: its own data comes back whole; other FM sounds become valid', () => {
  for (const o of v50.objects) {
    if (!o.toCommon) { assert.match(o.key, /^(system|setup)$/); continue; }
    for (let k = 0; k < 5; k++) { const d = some(o); if (o.key === 'voice') d[93] = 15; assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d, o.key); }
  }
  const { voice, performance } = obj;
  for (const src of [dx11, dx7, ys200, fb01]) { const s = src.objects[0]; const r = voice.fromCommon(s.toCommon(s.init()), voice.init()); assert.equal(r.data.length, SIZE); valid(voice, r.data); }
  for (const s of [ys200.objects.find((o) => o.key === 'multi'), fb01.objects[1]]) valid(performance, performance.fromCommon(s.toCommon(s.init()), performance.init()).data);
  for (const t of [dx11.objects[0], ys200.objects[0]]) assert.equal(t.fromCommon(voice.toCommon(some(voice)), t.init()).data.length, t.size);
});

test('V50: the rhythm memory: patterns and songs into the packed area and back', () => {
  const a = R.openArea(R.emptyArea());
  const p = { ppq: R.PPQ, timeSig: [3, 4], length: 288, events: [{ part: 'r', tick: 287, note: 40, vel: R.LEVEL_VEL[1], gate: 6 }] };
  a.patterns[99] = R.fromPattern(p);
  const m = R.rhythmMessage(3, R.closeArea(a)); const back = R.parseRhythm(m); assert.ok(back.ok);
  assert.deepEqual(R.toPattern(R.openArea(back.bytes).patterns[99]).events, p.events);
  m[40] ^= 1; assert.equal(R.parseRhythm(m).ok, false);
  assert.ok(seqBytes({ ...v50.groove.patterns.empty('s', 0), events: [] }).length < 40);
});
