// Waldorf Microwave (1): messages, parameters, the demo unit, wavetables and translators. The unit's own program:
// waldorf-microwave-emu.test.js. The display's texts and the real sound files are read when they are on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { _test, soundName, multiName } from '../js/devices/defs/waldorf-microwave.js';
import * as X from '../js/devices/defs/waldorf-microwave-codec.js';
import * as P from '../js/devices/defs/waldorf-microwave-params.js';
import * as W from '../js/devices/defs/waldorf-microwave-wavetable.js';
import { soundToCommon, soundFromCommon, multiToCommon, multiFromCommon } from '../js/devices/defs/waldorf-microwave-translate.js';
import { WAVETABLE_NAMES } from '../js/devices/defs/waldorf-protein-data.js';
import { formatParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { harmonics } from '../js/core/wavetable/fft.js';

const TEXTS = 're/waldorf/mw1/scripts/texts2.json';
const FILES = 're/waldorf/mw1/syx';
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);

/** The demo unit behind an api as the editor's. */
function demo() {
  const sim = def.simulate();
  const sent = [];
  const send = (raw) => { sent.push(Uint8Array.from(raw)); return sim.handle(Uint8Array.from(raw)) || []; };
  const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
  const loaded = new Set();
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded, names: {} };
  const g = {
    ctx, loadedKeys: loaded, can: () => true,
    client: { pending: 0, send: async (b) => { send(b); }, sendNow: send, request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } },
    error: (e) => { throw e; },
  };
  return { sim, sent, g, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {} } };
}

test('every byte has one parameter, the unit\'s own ranges, and the starting data is inside them', () => {
  for (const [params, size, check, init] of [[P.SOUND_PARAMS, X.SOUND, X.soundCheck, X.initSound()], [P.MULTI_PARAMS, X.MULTI, X.multiCheck, X.initMulti()], [P.GLOBAL_PARAMS.slice(0, 18), 18, X.globalCheck, X.initGlobal()]]) {
    same(params.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: size }, (_, i) => i));
    for (const p of params) {
      const c = check(p.offset);
      const range = Array.from({ length: 128 }, (_, v) => v).filter((v) => v >= c[0] && v <= c[1] && !(v % c[2]));
      if (!p.hidden) same(p.options ? p.options.map((o) => o[0] ?? o.value) : [p.min, p.max], p.options ? range : [range[0], range.at(-1)], `${p.key} ${p.label}`);
      if (init[p.offset] !== X.VALID) assert.equal(X.kept(init[p.offset], c), init[p.offset], p.key);
    }
  }
  same(X.cleanSound(X.initSound()), X.initSound());
  same(X.cleanMulti(X.initMulti()), X.initMulti());
});

test('every value reads as on the unit\'s display', { skip: !fs.existsSync(TEXTS) }, () => {
  const texts = JSON.parse(fs.readFileSync(TEXTS, 'utf8'));
  const S = P.SCREEN;
  const named = { Shape: ['sin', 'tri', 'pulse', 'random', 's&h'], Temperament: S.temperaments, 'Velocity curve': S.curves, Allocation: S.alloc };
  const num = (s) => { const x = s.trim().toLowerCase(); const m = /^([+-]?)\s*0*(\d+)$/.exec(x); return m ? String(Number(m[1] + m[2])) : x.replace(/^([lr])0/, '$1'); };
  let n = 0;
  for (const [k, e] of Object.entries(texts)) {
    const [id, at] = k.split(':').map(Number);
    if (k === '61:10') continue; // the name
    const p = { 60: P.SOUND_PARAMS, 61: P.MULTI_PARAMS, 62: P.GLOBAL_PARAMS }[id].find((x) => x.offset === at);
    for (const [r, text] of Object.entries(e.values)) {
      const raw = Number(r);
      const shown = text.slice(text.indexOf(':') + 1).trim();
      const mine = formatParam(p, raw).replace(/( st|°| oct)$/, '');
      n++;
      if (k === '60:23') { assert.equal(shown.replace(/\s+/g, ' '), `${WAVETABLE_NAMES[raw].replace(/\s+/g, ' ').trim()} ${mine.slice(0, 3)}`); continue; }
      if (id === 61 && at > 25 && (at - 26) % 25 === 2) { assert.ok(text.startsWith(mine)); continue; }
      const list = id === 60 && /(source|control)$/.test(p.label) ? S.sources : p.group === 'Glide' && p.label === 'Mode' ? S.glide : named[p.label];
      const want = list?.[raw]
        ?? { Startwave: { 61: 'tri', 62: 'sqr', 63: 'saw' }, Delay: at === 132 ? { 1: 'retrig' } : {}, Type: { 1: 'dist' }, Panning: { 64: 'm00' }, 'Pan modulation': { 2: 'inv' } }[p.label]?.[raw]
        ?? (k === '61:5' ? ['mul', 'ind', 'cmb'][raw] : mine);
      assert.equal(num(shown), num(want), `${k} ${p.label} = ${raw}`);
    }
  }
  assert.ok(n > 13000, `${n} values`);
});

test('messages: lengths, checksums, splitting', () => {
  same(X.M.soundParam(0, 2, 0x17, 5), [0xf0, 0x3e, 0, 0, 0x60, 2, 1, 7, 5, 15, 0xf7]);
  same(X.M.request(0x7f, 0x10), [0xf0, 0x3e, 0, 0x7f, 0x10, 0, 0xf7]);
  const bad = X.M.sound(0, X.initSound()); bad[20] ^= 1;
  assert.equal(X.parse(bad), null);
  const list = Array.from({ length: 61 }, (_, i) => (i % 7 ? X.NO_WAVE : 246 + i));
  same(X.positionsFrom(X.parse(X.M.positions(0, 33, list)).data.slice(1)), list);
  assert.equal(X.slotName(0) + X.slotName(63) + X.slotName(127), 'A01B32D32');
  assert.equal(X.kindOf([0xf0, 0x3e, 0x0b, 0, 0, 0, 0xf7]), null, 'a Pulse message is not one of these');
});

test('Sound mode: get, edit, open by number, store, names', async () => {
  const { sim, api, send } = demo();
  const s = obj('sound');
  let d = await s.fetch(api);
  same(d, sim.state.sounds[0]);
  const p = P.SOUND_PARAMS.find((x) => x.key === 's60');
  d[60] = 33; send(s.sendParam(p, 33, d, api.ctx));
  assert.equal(sim.state.sound[60], 33);
  d = await s.slots.fetch(api, 0, 40);
  same(d, sim.state.sounds[40]);
  const names = [];
  await s.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 64);
  assert.equal(names[40], soundName(d));
  send(s.slots.store(0, 5, api.ctx, X.initSound()));
  same(sim.state.sounds[5], X.initSound());
  await assert.rejects(s.slots.fetch(api, 1, 0), /C01.*card/);
  sim.state.global[8] = 0;
  await assert.rejects(s.slots.fetch(api, 0, 1), /Program change is off/);
  sim.state.global[8] = 1; sim.state.global[16] = 1;
  await assert.rejects(s.slots.fetch(api, 0, 1), /maps are on/);
  sim.state.global[16] = 0; sim.state.global[3] = 6;
  same(await s.slots.fetch(api, 0, 9), sim.state.sounds[9]);
});

test('OS 1.25 is refused: nothing read, nothing stored', async () => {
  const { sim, api, g, sent } = demo();
  sim.state.version = '0125910502';
  await assert.rejects(obj('sound').fetch(api), /OS 1\.25.*needs OS 2\.0/);
  await assert.rejects(def.wavetables.send(g, null, 32), /OS 1\.25/);
  assert.throws(() => obj('sound').slots.store(0, 1, api.ctx, X.initSound()), /OS 1\.25/);
  assert.throws(() => obj('multi').slots.store(0, 1, api.ctx, X.initMulti()), /OS 1\.25/);
  // live edits, names, whole sends, Init, tables, library sends and raw requests: nothing goes out either
  for (const o of def.objects) {
    const d = o.init();
    for (const p of o.params) if (!p.hidden) assert.ok(!o.sendParam(p, 1, d, api.ctx), `${o.key} ${p.key}`);
    if (o.nameField) assert.equal(o.nameField.send(d, api.ctx, null), null);
    assert.throws(() => o.sendAll.build(d, api.ctx), /OS 1\.25/, o.key);
    assert.equal(o.slots?.recall(0, 1, api.ctx) ?? null, null);
    for (const a of o.actions || []) {
      let filled = null;
      try { await a.run({ ...api, setData: (x) => { filled = x; } }); } catch (e) { assert.match(e.message, /OS 1\.25/); }
      if (/Init|Equal|Linear|Straight/.test(a.label)) assert.ok(filled, `${a.label} still fills the page`);
    }
  }
  assert.ok(def.skipOnSend(X.M.sound(0, X.initSound())));
  for (const r of def.requests) if (r.label !== 'OS version') assert.throws(() => r.bytes(api.ctx), /OS 1\.25/, r.label);
  assert.ok(sent.length && sent.every((m) => m[4] === 0));
  sim.state.version = undefined; // the user puts OS 2.0 in
  same(await obj('sound').fetch(api), sim.state.sounds[0]);
  assert.equal(obj('sound').slots.store(0, 1, api.ctx, X.initSound()).length, 2);
  assert.ok(obj('sound').sendParam(P.SOUND_PARAMS[0], 1, X.initSound(), api.ctx));
  assert.equal(def.skipOnSend(X.M.sound(0, X.initSound())), null);
});

test('Multi mode: each instrument\'s sound, the multi, storing', async () => {
  const { sim, api, send } = demo();
  const [s, m] = [obj('sound'), obj('multi')];
  const d = await m.slots.fetch(api, 0, 7);
  assert.equal(sim.state.mode, 'multi');
  same(d, sim.state.multi);
  try {
    s.target.set('2');
    same(await s.fetch(api), sim.state.parts[2]);
    same(await s.slots.fetch(api, 0, 50), sim.state.sounds[50]);
    assert.equal(sim.state.multi[X.instAt(2) + 2], 50);
    const x = X.initSound(); x[60] = 9;
    send(s.sendAll.build(x, api.ctx));
    assert.equal(sim.state.parts[2][60], 9);
    assert.equal(s.receive(X.M.soundParam(0, 1, 60, 5), x), null, 'another instrument\'s change');
    assert.equal(s.receive(X.M.soundParam(0, 2, 60, 5), x)[60], 5);
    s.target.set('6');
    await assert.rejects(s.fetch(api), /uses 4 instruments/);
    await assert.rejects(s.slots.fetch(api, 0, 1), /uses 4 instruments/);
  } finally { s.target.set('-1'); }
  assert.equal(_test.unit.part, -1);
  d[0] = 100; send(m.sendParam(m.params.find((p) => p.key === 'm0'), 100, d, api.ctx));
  assert.equal(sim.state.multi[0], 100);
  send(m.slots.store(0, 3, api.ctx, d));
  same(sim.state.multis[3], d);
  await assert.rejects(m.slots.fetch(api, 1, 0), /card/);
  assert.equal(multiName(m.setName(X.initMulti(), 'Hello')), 'Hello');
});

test('settings, tables, maps and wave positions: read, changed, written whole', async () => {
  const { sim, api, send } = demo();
  const st = sim.state;
  const change = async (key, param, v, where) => {
    const o = obj(key);
    const d = await o.fetch(api);
    const p = o.params.find((x) => x.key === param);
    if (p.set) p.set(d, v); else d[p.offset] = v;
    send(o.sendParam(p, v, d, api.ctx));
    assert.equal(where(), v, `${key} ${param}`);
    const sy = o.toSyx(d, api.ctx);
    same(o.fromSyx(typeof sy[0] === 'number' ? [Uint8Array.from(sy)] : sy.map((x) => Uint8Array.from(x))), d, key);
    send(o.sendAll.build(d, api.ctx));
    same(await o.fetch(api), d, key);
  };
  await change('global', 'g3', 5, () => st.global[3]);
  await change('global', 'g19', 1, () => st.global[19]);
  await change('system', 'd60', 70, () => st.tuning[0][121]);
  await change('utility', 'v64', 90, () => st.velocity[0][64]);
  await change('master', 's9', 60, () => st.soundMap[9]);
  await change('master', 'm9', 61, () => st.multiMap[9]);
  await change('setup', 'p30', 299, () => P.getPosition(st.positions[0], 30));
});

test('complete dump: every request answered; the library finds every part with the messages that restore it', () => {
  const { sim } = demo();
  const raws = def.fullDump.map((s) => {
    const r = def.requests.find((x) => x.label === s.request);
    const out = sim.handle(Uint8Array.from(r.bytes({ deviceId: 0x7f })));
    assert.equal(out.length, 1); assert.ok(s.accept(Uint8Array.from(out[0])), s.request); assert.ok(s.entry);
    return Uint8Array.from(out[0]);
  });
  const items = def.libraryItems(raws);
  const count = (o) => items.filter((i) => i.object === o).length;
  same([count('sound'), count('multi'), count('setup'), count('system'), count('utility'), count('master'), count('global')], [64, 64, 12, 2, 2, 1, 1]);
  same(items.find((i) => i.object === 'setup').msgs.map((m) => X.parse(Uint8Array.from(m)).id), [0x44, 0x44, 0x45]);
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  for (const r of raws) { assert.ok(def.recognise(r)); assert.ok(def.describe(r)); }
  assert.ok(def.requests.every((r) => def.isRequest(Uint8Array.from(r.bytes({ deviceId: 1 })))));
});

const shapes = (n, hook) => fitTable({ name: 't', frameLength: 128, frames: generate('harmonics', { from: 1, to: 30 }, { frames: n, frameLength: 128 }) }, hook).table;

test('wavetables: shapes the unit can play come back exactly, others keep their harmonics', () => {
  const hook = wavetableHook(def);
  const bytes = Uint8Array.from({ length: 64 }, (_, i) => (37 * i + 11) % 251);
  const one = W.fromUnit([5, ...Array(59).fill(X.NO_WAVE), 5], new Map([[5, bytes]]), 'x');
  assert.equal(one.frames.length, 2);
  same(W.toUnit(one).waves[0], bytes, 'a unit wave is exact both ways');
  assert.equal(W.toUnit(one).waves.length, 1, 'equal waves once');
  const u = hook.toDevice(shapes(5, hook));
  assert.equal(u.list[0], 0); assert.equal(u.list[60], u.waves.length - 1);
  same(u.list.map((n, i) => (n >= 0 ? i : -1)).filter((i) => i >= 0), [0, 15, 30, 45, 60]);
  // a cosine and its octave: nothing in it is odd, its harmonics stay
  const cos = Float32Array.from({ length: 128 }, (_, i) => 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / 128) + 0.25 * Math.cos((4 * Math.PI * (i + 0.5)) / 128));
  const { mag } = harmonics(W.cycleOf(W.halvesOf([cos])[0]), 6);
  assert.ok(Math.abs(mag[1] / mag[2] - 2) < 0.05, `${mag[1]} ${mag[2]}`);
  assert.ok(mag[3] < 0.02 && mag[1] > 0.3);
});

test('wavetables: send writes only waves the other tables do not use, or nothing', async () => {
  const hook = wavetableHook(def);
  const { sim, g } = demo();
  const before = new Map(sim.state.waves);
  await hook.send(g, shapes(20, hook), 32);
  await new Promise((r) => setTimeout(r, 5));
  const now = [...sim.state.waves].filter(([n, w]) => w !== before.get(n)).map(([n]) => n);
  assert.equal(now.length, 20);
  assert.ok(now.every((n) => n < 248 || n > 269), now.join());
  const read = await hook.read(g, 32);
  assert.equal(read.frames.length, 20);
  same(W.toUnit(read).waves.flatMap((w) => Array.from(w)), W.toUnit(shapes(20, hook)).waves.flatMap((w) => Array.from(w)));
  const was = JSON.stringify(sim.state.positions.map((p) => Array.from(p)));
  await assert.rejects(hook.send(g, shapes(50, hook), 33), /50 different waves; the unit has \d+/);
  assert.equal(JSON.stringify(sim.state.positions.map((p) => Array.from(p))), was);
  const [again] = hook.files[0].read(hook.files[0].write(read, { slot: 40 }).buffer);
  assert.equal(again.frames.length, 20);
  again.frames.forEach((f, i) => same(f, read.frames[i]));
});

test('translators: exact between Microwaves, the shared model otherwise', () => {
  const { sim } = demo();
  const d = sim.state.sounds[17];
  same(soundFromCommon(soundToCommon(d)).data, d);
  const c = soundToCommon(d); delete c.extra;
  const r = soundFromCommon(c);
  for (const b of [0, 1, 2, 23, 24, 48, 49, 60, 61, 62, 72, 73, 74, 75]) assert.equal(r.data[b], d[b], `byte ${b}`);
  const plain = soundFromCommon({ kind: 'patch', osc: [{ on: true, wave: 'saw', coarse: -7, fine: 10, level: 1 }, { on: true, wave: 'pulse', coarse: 12 }, { on: true, wave: 'noise', level: 0.5 }], filter: { type: 'hpf', slope: 12, cutoff: 0.5 }, lfo: [{ wave: 'saw', rate: 0.4 }], effects: { fx1: { type: 'Chorus', level: 0.5 } } });
  same(X.cleanSound(plain.data), plain.data);
  same([plain.data[0], plain.data[1], plain.data[24], plain.data[36], plain.data[50]], [16, 40, 63, 62, 64]);
  assert.ok(plain.report.dropped.some((x) => /Chorus/.test(x)));
  const m = sim.state.multis[2];
  same(multiFromCommon(multiToCommon(m)).data, m);
  const p = multiToCommon(m); delete p.extra;
  const mm = multiFromCommon(p).data;
  for (const o of [1, 3, 4, 5, 6, 8, 9, 11, 12]) assert.equal(mm[X.instAt(1) + o], m[X.instAt(1) + o]);
});

test('real sound files: every message read, every part back from its own messages', { skip: !fs.existsSync(FILES) }, () => {
  let sounds = 0; let files = 0;
  for (const f of fs.readdirSync(FILES).filter((x) => /\.syx$/i.test(x))) {
    const msgs = [];
    let at = -1;
    fs.readFileSync(`${FILES}/${f}`).forEach((x, i, b) => { if (x === 0xf0) at = i; else if (x === 0xf7 && at >= 0) { msgs.push(Uint8Array.from(b.subarray(at, i + 1))); at = -1; } });
    const items = def.libraryItems(msgs.filter((m) => def.recognise(m)));
    for (const i of items.filter((x) => x.object)) same(obj(i.object).fromSyx(i.msgs.map((m) => Uint8Array.from(m))), i.data, `${f} ${i.label}`);
    sounds += items.filter((i) => i.object === 'sound').length; files++;
  }
  assert.ok(files > 20 && sounds > 500, `${files} files, ${sounds} sounds`);
});
