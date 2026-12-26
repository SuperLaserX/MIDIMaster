// Waldorf Wave: messages, parameters, the demo unit, wavetables and translators. The unit's own program:
// waldorf-wave-emu.test.js. The display's texts are read when they are on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test, soundName, perfName } from '../js/devices/defs/waldorf-wave.js';
import * as X from '../js/devices/defs/waldorf-wave-codec.js';
import * as P from '../js/devices/defs/waldorf-wave-params.js';
import * as W from '../js/devices/defs/waldorf-wave-wavetable.js';
import { soundToCommon, soundFromCommon, perfToCommon, perfFromCommon } from '../js/devices/defs/waldorf-wave-translate.js';
import { soundToCommon as mwToCommon } from '../js/devices/defs/waldorf-microwave-translate.js';
import { initSound as mwInit } from '../js/devices/defs/waldorf-microwave-codec.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';

const TEXTS = 're/tmp/waldorf-wave/texts.json';
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = 'the same') => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const u8 = (m) => list(m).map((x) => Uint8Array.from(x));

/** The demo unit behind an api as the editor's. */
function demo() {
  Object.assign(_test.unit, { inst: 0, perf: null, sounds: [], tuning: 0, velocity: 0, table: 64 });
  const sim = def.simulate();
  const sent = [];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const loaded = new Set();
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded, names: {} };
  const g = {
    ctx, loadedKeys: loaded, can: () => true,
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
    error: (e) => { throw e; },
  };
  const all = (o) => list(o).forEach(send);
  return { sim, st: sim.state, sent, g, ctx, send: all, api: { g, ctx, send: all, setData: () => {} } };
}
const load = async (d, key) => { const x = await obj(key).fetch(d.api); d.ctx.data[key] = x; d.ctx.loaded.add(key); return x; };

test('every byte has a parameter, with the unit\'s own range, and the starting data is inside it', () => {
  for (const [params, size, check, init, clean] of [[P.SOUND_PARAMS, X.SOUND, X.soundCheck, X.initSound(), X.cleanSound], [P.PERF_PARAMS, X.PERF, X.perfCheck, X.initPerf(), X.cleanPerf], [P.GLOBAL_PARAMS, 64, X.globalCheck, X.initGlobal(), X.cleanGlobal]]) {
    const covered = new Set(params.map((p) => p.offset));
    if (size === X.PERF) for (let i = 0; i < 8; i++) covered.add(X.instAt(i) + 1); // the bank, with the number
    same(Array.from({ length: size }, (_, i) => i).filter((i) => !covered.has(i)), [], 'bytes without a parameter');
    assert.equal(new Set(params.map((p) => p.key)).size, params.length);
    for (const p of params) {
      if (p.hidden || p.bits || p.get) continue;
      const c = check(p.offset);
      const range = Array.from({ length: 128 }, (_, v) => v).filter((v) => v >= c[0] && v <= c[1] && !((v - c[0]) % c[2]));
      same(p.options ? p.options.map((o) => o[0]).sort((a, b) => a - b) : [p.min, p.max], p.options ? range : [range[0], range.at(-1)], `${p.key} ${p.label}`);
    }
    same(clean(init), init);
  }
  const d = X.initPerf();
  const p = P.PERF_PARAMS.find((x) => x.key === 'i3_00');
  writeParam(d, p, 200);
  same([d[X.instAt(3)], d[X.instAt(3) + 1], readParam(d, p)], [72, 1, 200]);
});

test('every value reads as on the unit\'s display', { skip: !fs.existsSync(TEXTS) }, () => {
  const t = JSON.parse(fs.readFileSync(TEXTS, 'utf8'));
  const S = P.SCREEN;
  const norm = (s) => { const x = String(s).trim().toLowerCase().replace(/ st$|°$/, ''); const m = /^([+-]?)\s*0*(\d+)(%?)$/.exec(x); return m ? `${m[1] === '-' ? '-' : ''}${Number(m[2])}${m[3]}`.replace(/^-0/, '0') : x.replace(/\s+/g, ' '); };
  const words = { // where the page writes a word out
    'amplifier': 'amp. env', 'filter': 'filtrenv', 'wave': 'wave env', 'free': 'free env', center: '0',
    portamento: 'porta', glissando: 'glissando', 'midi portamento': 'midiporta', 'midi glissando': 'midigliss', 'fingered portamento': 'fingporta', 'fingered glissando': 'finggliss',
    triangle: '61', square: '62', sawtooth: '63', 'keys & midi': 'keys&midi', 'aux only (0)': 'aux only',
  };
  const lists = { 'Velocity curve': S.curves, 'Tuning table': S.tunings };
  let n = 0;
  const check = (p, raw, text, where) => {
    let shown = norm(text);
    let mine = norm(formatParam(p, raw));
    if (p.options && p.options.length === 39) mine = norm(S.sources[raw]);
    else if (lists[p.label]) mine = norm(lists[p.label][raw]);
    else if (p.label === 'Wavetable') mine = raw < 64 ? mine.replace(/^\d+ /, '') : 'init wtbl';
    else if (p.label === 'Panning' && p.format) shown = shown.replace(/ 0(\d)$/, ' $1');
    else if (p.label === 'Voices') mine = mine.replace(' note', '').replace('retrigger', 'retr').replace('single', 'sngl');
    else if (p.control === 'cc') mine = norm(S.controllers[raw] ?? `Ct ${String(raw).padStart(3, '0')}`);
    else if (p.key === 'g1e') mine = mine.replaceAll('♭', '\x10');
    else if (p.key === 'g24') mine = ['multi', 'individ.', 'combined'][raw];
    else if (p.key === 'g05') mine = ['ring', 'shut'][raw];
    else if (p.key === 'g09') mine = ['off', 'sys-ex'][raw];
    else if (words[mine] !== undefined && shown !== mine) mine = words[mine];
    assert.equal(shown, mine, `${where} ${p.group} ${p.label} = ${raw}`);
    n++;
  };
  const numbers = new Set([0x4e, 0xad, 0xb7, 0xb5, 0xbf]); // shown by lamps: filter type, LFO shape and sync
  for (const [k, e] of Object.entries(t.sound)) {
    const p = P.SOUND_PARAMS.find((x) => x.offset === Number(k));
    if (p.hidden || numbers.has(p.offset)) continue;
    same(Object.keys(e.texts).map(Number).sort((a, b) => a - b).filter((v) => v < e.range[0] || v > e.range[1]), []);
    for (const [v, text] of Object.entries(e.texts)) check(p, Number(v), text, `sound ${k}`);
  }
  for (const [part, prefix] of [['inst', 'i2'], ['ext', 'e5']]) {
    for (const [k, e] of Object.entries(t[part])) {
      const p = P.PERF_PARAMS.find((x) => x.key === `${prefix}_${Number(k).toString(16).padStart(2, '0')}`);
      if (!p || p.hidden || p.picks) continue;
      for (const [v, text] of Object.entries(e.texts)) if (!p.options || p.options.some((o) => o[0] === Number(v))) check(p, Number(v), text, `${part} ${k}`);
    }
  }
  for (const [name, params] of [['perf', P.PERF_PARAMS], ['global', P.GLOBAL_PARAMS]]) {
    for (const [k, e] of Object.entries(t[name])) { const p = params.find((x) => x.offset === Number(k)); assert.ok(p, `${name} ${k}`); for (const [v, text] of Object.entries(e.texts)) check(p, Number(v), text, `${name} ${k}`); }
  }
  const fader = P.PERF_PARAMS.find((p) => p.key === 'f0_1');
  t.assign[0].forEach((text, v) => {
    const want = v < 117 ? S.controllers[v + 1] ?? `Ct ${String(v + 1).padStart(3, '0')}` : ['Ct X', 'Ct Y', 'Volume', 'Detune', 'Pan', 'Bend\x11', 'Bend+', 'Bend-', 'Aftert', 'AuxVol'][v - 117];
    assert.equal(text.replace(/^I1\s+/, '').trim(), want); assert.ok(fader.options[v][1]); n++;
  });
  assert.ok(n > 23000, `${n} values`);
});

test('messages: lengths, checksums, marks', () => {
  same(X.M.soundParam(0, 2, 0xb7, 5), [0xf0, 0x3e, 3, 0, 9, 2, 11, 7, 5, 25, 0xf7]);
  same(X.M.request(0x7f, 0x46), [0xf0, 0x3e, 3, 0x7f, 0x46, 0, 0, 0xf7]);
  const bad = X.M.sound(0, 3, X.initSound()); bad[20] ^= 1;
  assert.equal(X.parse(bad), null);
  const [whole, back] = u8(X.M.editSound(0, 3, X.initSound()));
  assert.equal(X.parse(whole).data[3 + 0xe7], 0x55, 'the software looks here for the mark');
  same(X.parse(back).data, [3, 14, 7, 0]);
  assert.throws(() => X.M.storeSound(0, 128, X.initSound()), /bank B/);
  const l = Array.from({ length: 61 }, (_, i) => (i % 7 ? X.NO_WAVE : 300 + i));
  const t = X.tableOf(X.parse(Uint8Array.from(X.M.table(0, 70, 'My table', l))).data);
  assert.deepEqual([t.table, t.name, t.list], [70, 'My table', l]);
  assert.equal([X.soundSlot(0), X.soundSlot(255), X.perfSlot(247)].join(), 'a001,b128,B120');
  assert.equal(X.parse([0xf0, 0x3e, 0, 0, 0x0a, 0, 0xf7]), null, 'a Microwave message is not one of these');
});

test('sounds: opened by number, edited, stored; what the unit cannot do is said', async () => {
  const d = demo();
  const s = obj('sound');
  await assert.rejects(s.fetch(d.api), /not known yet.*Dump|not known yet.*SysEx Transfer/);
  const x = await s.slots.fetch(d.api, 0, 5);
  same(x, X.cleanSound(d.st.sounds.get(5)));
  const p = P.SOUND_PARAMS.find((q) => q.key === 's4f');
  x[0x4f] = 33; d.send(s.sendParam(p, 33, x, d.ctx));
  assert.equal(d.st.sound(5)[0x4f], 33);
  same(await s.fetch(d.api), x);
  await assert.rejects(s.slots.fetch(d.api, 1, 40), /b041 is now on instrument 1.*does not send/);
  assert.equal(d.st.soundOf(0), 168);
  await assert.rejects(s.fetch(d.api), /does not send b041/);
  d.send(s.sendAll.build(x, d.ctx));
  same(X.cleanSound(d.st.sound(168)), x);
  assert.equal(d.st.sound(168)[0xe7], 0, 'the mark is taken out again');
  d.send(s.slots.store(0, 99, d.ctx, x));
  same(d.st.sounds.get(99), x);
  assert.equal(d.st.bulk, false);
  assert.equal(s.slots.writable(1), false);
  const names = [];
  await s.slots.scanBank(d.api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 8); assert.equal(names[5], soundName(x));
  // a dump from the unit's panel for this instrument, and one for another
  const y = X.initSound(); y[0x4f] = 7;
  assert.equal(s.receive(Uint8Array.from(X.M.sound(0, 200, y, 0)), x)[0x4f], 7);
  assert.equal(_test.unit.sounds[0], 200);
  assert.equal(s.receive(Uint8Array.from(X.M.sound(0, 200, y, 3)), x), null);
  assert.equal(s.receive(Uint8Array.from(X.M.soundParam(0, 0, 0xb6, 99)), x)[0xb6], 99);
  assert.equal(soundName(s.setName(X.initSound(), 'Hello')), 'Hello');
});

test('performances: B120 read and opened, parts edited, any slot stored', async () => {
  const d = demo();
  const m = obj('multi');
  const x = await load(d, 'multi');
  assert.equal(d.st.perf, 247, 'the unit plays what the page shows');
  same(x, X.cleanPerf(d.st.perfs.get(247)));
  assert.equal(_test.unit.sounds[0], 247 & 7);
  const set = (key, v) => { const p = m.params.find((q) => q.key === key); writeParam(x, p, v); d.send(m.sendParam(p, v, x, d.ctx)); };
  set('i2_00', 130); set('e7_10', 9); set('p1c', 74); set('i1_18b6', 0); set('f3_1', 119);
  same(d.st.current(), x);
  assert.equal(_test.unit.sounds[2], 130);
  assert.throws(() => m.slots.store(1, 9, d.ctx, x), /Read the Global page first/);
  assert.match(def.skipOnSend(Uint8Array.from(X.M.perf(0, 3, x)), d.ctx), /Global page first/);
  await load(d, 'global');
  d.send(m.slots.store(1, 9, d.ctx, x));
  same(d.st.perfs.get(137), x);
  assert.equal(d.st.perf, 137);
  // over performances whose external parts play, with the program change settings that stand in the way; as they were after it
  Object.assign(d.st.global, { 0x24: 1, 0x06: 1 }); d.st.perfMap.fill(50);
  await load(d, 'global');
  for (let i = 0; i < 3; i++) {
    const y = X.initPerf(); for (let e = 0; e < 8; e++) { y[X.extAt(e)] = 10 * i + e; y[X.extAt(e) + 9] = 3; }
    const stores = [20, 21, 137].map((n) => m.slots.store(n >> 7, n & 127, d.ctx, y));
    d.send(i < 2 ? stores.flat() : def.tidySend(stores.flatMap(u8), d.ctx)); // the Head Library stores tidied
    for (const n of [20, 21, 137]) same(d.st.perfs.get(n), y, `${n}`);
    same(d.st.playing, y); same([d.st.global[0x24], d.st.global[0x06], d.st.bulk], [1, 1, false]);
  }
  Object.assign(d.st.global, { 0x24: 0, 0x06: 0 });
  await load(d, 'global');
  await assert.rejects(m.slots.fetch(d.api, 0, 3), /A004 is open on the unit/);
  assert.equal(d.st.perf, 3);
  same(await m.slots.fetch(d.api, 1, 119), d.st.perfNow(247));
  d.st.global[0x24] = 1;
  await assert.rejects(m.slots.play(d.api, 0, 3), /program changes for sounds only/);
  d.st.global[0x24] = 0; d.st.global[6] = 1;
  await assert.rejects(m.slots.play(d.api, 0, 3), /map is on/);
  assert.equal(m.receive(Uint8Array.from(X.M.partParam(0, 9, 3, 11)), x)[X.extAt(1) + 3], 11);
  assert.equal(m.receive(Uint8Array.from(X.M.perfParam(0, 0x1e, 12)), x)[0x1e], 12);
  assert.equal(perfName(m.receive(Uint8Array.from(X.M.perf(0, 20, X.initPerf())), x)), 'MULTI INIT');
  assert.equal(_test.unit.perf, 20);
});

test('settings and tables: nothing goes out before they were read; then whole', async () => {
  const d = demo();
  for (const [key, k, v, where] of [['global', 'g0d', 5, () => d.st.global[0x0d]], ['system', 'd60', 70, () => d.st.tuning[0][121]], ['utility', 'v64', 90, () => d.st.velocity[0][64]]]) {
    const o = obj(key);
    const p = o.params.find((x) => x.key === k);
    const blank = o.init(); blank[p.offset] = v;
    assert.equal(o.sendParam(p, v, blank, d.ctx), null, `${key}: not read yet`);
    const x = await load(d, key);
    x[p.offset] = v; d.send(o.sendParam(p, v, x, d.ctx));
    assert.equal(where(), v);
    same(o.fromSyx(u8(o.toSyx(x, d.ctx))), x, key);
  }
  d.st.global[0x0f] = 5; // a device number of its own: the standard dump has to carry it
  const t = obj('system'), own = Uint8Array.from(d.st.tuning[0]), tune = t.init(); tune.set([60, 15, 61, 114, 62, 127, 0, 20], 120);
  await t.actions.find((a) => a.label === 'Send as MIDI Tune').run({ ...d.api, data: tune });
  same(d.st.midiTune.slice(120, 128), [60, 15, 61, 114, 63, 27, 0, 64], 'above 50 cents the next key, never below key 0');
  same(d.st.midiTune.slice(0, 120), tune.slice(0, 120)); same(d.st.tuning[0], own, 'User 1 stays');
  d.st.global[0x0f] = 0;
  const names = obj('global').nameField;
  assert.equal(names.length, 29);
  const g = d.ctx.data.global;
  names[17].set(g, 'Drums'); d.send(names[17].send(g, d.ctx));
  assert.equal(names[17].get(d.st.global), 'Drums');
  assert.equal(names[17].label, 'B 2');
  const maps = obj('master');
  const x = maps.init(); x[3] = 200; x[130] = 9;
  d.send(maps.sendAll.build(x, d.ctx));
  assert.equal(d.st.perfMap[3], 200); assert.equal(d.st.soundMap[2], 9);
  same(maps.fromSyx(u8(maps.toSyx(x, d.ctx))), x);
  const pos = obj('setup');
  const w = pos.init(); P.setPosition(w, 30, 1299); pos.setName(w, 'Nine char');
  d.send(pos.sendAll.build(w, d.ctx));
  same(d.st.tables[0], w);
  same(pos.receive(Uint8Array.from(X.M.table(0, 99, 'Other', P.positionList(w)))).slice(0, 122), w.slice(0, 122));
  assert.equal(_test.unit.table, 99, 'a dump from the panel chooses its table');
});

test('complete dump and bulk dumps: sent back to their own numbers, the rest left out with a reason', () => {
  const d = demo();
  const raws = def.fullDump.map((s) => {
    const r = def.requests.find((x) => x.label === s.request);
    const out = d.sim.handle(Uint8Array.from(r.bytes({ deviceId: 0x7f })));
    assert.equal(out.length, 1); assert.ok(s.accept(Uint8Array.from(out[0])), s.request); assert.ok(s.entry);
    return Uint8Array.from(out[0]);
  });
  const items = def.libraryItems(raws);
  const count = (o) => items.filter((i) => i.object === o).length;
  same([count('sound'), count('multi'), count('system'), count('utility'), count('global')], [8, 1, 4, 4, 1]);
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  for (const i of items) same(obj(i.object).fromSyx(u8(i.msgs)), i.data, i.label);
  for (const r of raws) { assert.ok(def.recognise(r)); assert.ok(def.describe(r)); }
  assert.ok(def.requests.every((r) => def.isRequest(Uint8Array.from(r.bytes({ deviceId: 1 })))));
  // a bulk dump of the panel: two sounds of a, one of b, two performances
  const [a, b] = [X.initSound(), X.initSound()]; a[0x4f] = 1; b[0x4f] = 2;
  const [p, q] = [X.initPerf(), X.initPerf()]; p[0] = 3; q[0] = 4;
  const bulk = [X.M.bulk(0, 1), X.M.sound(0, 11, a), X.M.sound(0, 12, b), X.M.sound(0, 140, a), X.M.bulk(0, 0), X.M.bulk(0, 1), X.M.perf(0, 17, p), X.M.perf(0, 218, q), X.M.bulk(0, 0)].map((x) => Uint8Array.from(x));
  const before = X.cleanSound(d.st.sounds.get(13));
  const why = bulk.map((m) => def.skipOnSend(m)).filter(Boolean);
  assert.equal(why.length, 1); assert.match(why[0], /bank b/);
  const go = def.tidySend(bulk.filter((m) => !def.skipOnSend(m)));
  assert.match(def.sendQuestion(go), /2 sounds of bank a and 2 performances/);
  d.send(go);
  same([d.st.sounds.get(11)[0x4f], d.st.sounds.get(12)[0x4f], d.st.perfs.get(17)[0], d.st.perfs.get(218)[0]], [1, 2, 3, 4]);
  same(X.cleanSound(d.st.sounds.get(13)), before);
  assert.equal(d.st.bulk, false);
  // one part opened from a library goes to the edit buffers and stores nothing
  const one = def.libraryItems(bulk).filter((i) => i.object === 'sound' || i.object === 'multi').flatMap((i) => u8(i.msgs));
  assert.equal(def.sendQuestion(one), null);
  same(def.tidySend(one).map((m) => m.length), one.map((m) => m.length));
  assert.equal(def.skipOnSend(Uint8Array.from(X.M.table(0, 5, 'x', []))), 'a wavetable that cannot be changed');
  const map = Uint8Array.from(X.M.soundMap(X.mapWords(new Uint8Array(128)))); assert.equal(def.skipOnSend(map), null);
  const junk = X.frame(0, 7, [...X.parse(map).data.slice(0, 500), 0x7f, ...X.parse(map).data.slice(501)]);
  assert.match(def.skipOnSend(Uint8Array.from(junk)), /not send whole/);
});

const shapes = (n, hook) => fitTable({ name: 'My shapes', frameLength: 128, frames: generate('harmonics', { from: 1, to: 30 }, { frames: n, frameLength: 128 }) }, hook).table;
test('wavetables: sent with their own block of waves, files read back', async () => {
  const hook = wavetableHook(def);
  const { st, g } = demo();
  await hook.send(g, shapes(20, hook), 65);
  await new Promise((r) => setTimeout(r, 5));
  const numbers = [...st.waves.keys()].sort((a, b) => a - b);
  same([numbers.length, numbers[0], numbers.at(-1)], [20, 361, 380]);
  const list = P.positionList(st.tables[1]);
  assert.equal(list[0], 361); assert.equal(list[60], 380);
  assert.equal(hook.slots.length, 64);
  assert.ok(P.USER_TABLES.every((t) => W.firstWave(t) >= 300 && W.firstWave(t) + 60 <= X.LAST_WAVE));
  const [again] = hook.files[0].read(hook.files[0].write(shapes(20, hook), { slot: 80 }).buffer);
  assert.equal(again.name, 'My shapes');
  assert.equal(again.frames.length, 20);
  same(hook.toDevice(again).waves.flatMap((w) => Array.from(w)), hook.toDevice(shapes(20, hook)).waves.flatMap((w) => Array.from(w)));
  assert.throws(() => hook.files[0].read(Uint8Array.from(X.M.table(0, 64, 'x', [0, 1])).buffer), /waves of the unit/);
  const item = def.libraryItems(W.tableMessages(0, 64, 'T', W.waveWavetables().toDevice(shapes(5, hook))).map((m) => Uint8Array.from(m)));
  assert.equal(item.length, 1); assert.equal(item[0].msgs.length, 6);
});

test('translators: exact between Waves, the shared model otherwise', () => {
  const { st } = demo();
  const d = X.cleanSound(st.sounds.get(41));
  same(soundFromCommon(soundToCommon(d)).data, d);
  const c = soundToCommon(d); delete c.extra;
  const r = soundFromCommon(c);
  for (const b of [0, 1, 2, 0x19, 0x1a, 0x3b, 0x3c, 0x3d, 0x4e, 0x4f, 0x50, 0x51, 0x6a, 0x6b, 0x6c, 0x6d, 0xac, 0xad, 0xb6]) assert.equal(r.data[b], d[b], `byte ${b.toString(16)}`);
  const mw = mwInit(); mw[23] = 60; mw[24] = 20; mw[60] = 44; // SinSync 1 on the Microwave
  const over = soundFromCommon(mwToCommon(mw)).data;
  same([P.WAVETABLE_NAMES[over[0x19]], over[0x1a], over[0x4f]], ['PulSync 2', 20, 44]);
  const plain = soundFromCommon({ kind: 'patch', osc: [{ on: true, wave: 'saw', coarse: -7, fine: 10, level: 1 }, { on: true, wave: 'pulse', coarse: 30 }, { on: true, wave: 'noise', level: 0.5 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5 }, lfo: [{ wave: 'saw', rate: 0.4 }], effects: { fx1: { type: 'Chorus', level: 0.5 } } });
  same(X.cleanSound(plain.data), plain.data);
  same([plain.data[0], plain.data[1], plain.data[2], plain.data[0x0c], plain.data[0x0d], plain.data[0x1a], plain.data[0x2a], plain.data[0x3d], plain.data[0x4e], plain.data[0xad]], [32, 36, 74, 64, 88, 63, 62, 64, 1, 2]);
  assert.ok(plain.report.dropped.some((x) => /Chorus/.test(x)));
  const m = X.cleanPerf(st.perfs.get(2));
  same(perfFromCommon(perfToCommon(m)).data, m);
  const p = perfToCommon(m); delete p.extra;
  const mm = perfFromCommon(p).data;
  for (const o of [2, 4, 5, 9, 0x0a, 0x11, 0x12, 0x13, 0x14]) assert.equal(mm[X.instAt(1) + o], m[X.instAt(1) + o]);
});
