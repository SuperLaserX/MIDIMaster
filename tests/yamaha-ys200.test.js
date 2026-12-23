// Yamaha YS200 and TQ5 (js/devices/defs/yamaha-ys200*.js, yamaha-tq5.js): messages, parameters, slots, songs, dump, demo
// unit and translators. What their own OS does with them: tests/yamaha-ys200-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import ys200 from '../js/devices/defs/yamaha-ys200.js';
import tq5 from '../js/devices/defs/yamaha-tq5.js';
import dx11 from '../js/devices/defs/yamaha-dx11.js';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import fb01 from '../js/devices/defs/yamaha-fb01.js';
import { FX, SIZE, KEY, INIT, USER, press, sys, groupRange } from '../js/devices/defs/yamaha-ys200-base.js';
import * as P from '../js/devices/defs/yamaha-ys200-params.js';
import { seqMessage, parseSeqMessage, decodeTracks, toPattern, fromPattern, BEATS } from '../js/devices/defs/yamaha-ys200-seq.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { DEF_IDS } from '../js/devices/registry.js';

const asList = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const mk = () => ({ channel: 0, deviceId: 0, names: {}, data: {}, loaded: new Set() });
const range = (p, d) => { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.options) return q.options.map(([v]) => v); const { min, max } = paramRange(q); return Array.from({ length: max - min + 1 }, (_, i) => min + i); };
const valid = (o, d) => { for (const p of o.params) { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (!q.hidden) assert.ok(range(p, d).includes(readParam(d, p)), `${p.key} = ${readParam(d, p)}`); } };
let x = 11;
const rnd = (m) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % m; };
const some = (o) => { const d = o.init(); for (const p of o.params) { if (p.readOnly || p.hidden) continue; const v = range(p, d); writeParam(d, p, v[rnd(v.length)]); } return d; };
const objects = (def) => Object.fromEntries(def.objects.map((o) => [o.key, o]));

test('YS200, TQ5: registered; every byte of the four objects is a parameter; the initial data is valid', () => {
  for (const [id, def] of [['yamaha-ys200', ys200], ['yamaha-tq5', tq5]]) {
    assert.ok(DEF_IDS.includes(id));
    for (const o of def.objects) {
      const seen = new Set();
      for (const p of o.params) seen.add(p.offset);
      assert.equal(seen.size, o.size, `${o.key} bytes`);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
      valid(o, o.init());
    }
    for (const s of def.unitSetup) { assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.')); assert.ok((s.when ?? '').length <= 30 && (s.more ?? '').length <= 170); }
  }
  assert.equal(objects(ys200).voice.name(objects(ys200).voice.init()), 'INIT VOICE');
  assert.equal(INIT.length, 128);
});

test('YS200: the effect: a type brings its time and balance, Through hides the rest, the time in the unit\'s words', () => {
  const { voice } = objects(ys200);
  const p = (k) => voice.params.find((q) => q.key === k);
  const d = voice.init();
  writeParam(d, p('fx_type'), 5); assert.deepEqual([...d.subarray(FX)], [5, 64, 50]);
  assert.deepEqual(voice.sendParam(p('fx_type'), 5, d, mk()), sys(0, 4, 5));
  assert.deepEqual(voice.sendParam(p('fx_bal'), 50, d, mk()), sys(0, 6, 50));
  writeParam(d, p('fx_type'), 0); assert.deepEqual([...d.subarray(FX)], [0, 0, 0]);
  assert.ok(p('fx_time').dynamic(d).hidden && p('fx_bal').dynamic(d).hidden);
  assert.deepEqual([[1, 0], [1, 17], [1, 36], [4, 0], [4, 75], [9, 27]].map(([t, v]) => P.timeText(t, v)), ['0.3sec', '2.0sec', '10.0sec', '0.1msec', '300msec', '3.2']);
  d[FX] = 9; assert.equal(p('fx_time').dynamic(d).label, 'Room size');
});

test('YS200: the demo unit reads, stores one place, and its complete dump goes back in', async () => {
  for (const def of [ys200, tq5]) {
    const sim = def.simulate();
    const ctx = mk();
    const send = (m, s = sim) => asList(m).flatMap((b) => s.handle(Uint8Array.from(b)) || []).map((b) => Uint8Array.from(b));
    const g = { objectData: ctx.data, loadedKeys: ctx.loaded, client: { s: { timeout: 1 }, request: async (b, { match }) => { const r = send([b]).find((m) => match(null, m)); if (!r) throw new Error('No reply from the unit within 1 ms'); return { raw: r }; } } };
    const api = { g, ctx, send };
    const { voice, multi, system, song } = objects(def);
    const d = await voice.slots.fetch(api, 0, 7);
    assert.equal(voice.name(d), voice.slots.names(0)[7].trim());
    const mine = voice.setName(some(voice), 'Mine'); mine[93] = 15;
    const before = sim.unit.banks[1].map((m) => m.join());
    send(voice.slots.store(1, 42, ctx, mine));
    sim.unit.banks[1].forEach((m, i) => assert.equal(m.join() === before[i], i !== 42, `place ${i}`));
    const got = await voice.slots.fetch(api, 1, 42);
    mine[69] = mine[68] ? 0 : 1; // the demo unit keeps voices as the bulk carries them
    assert.deepEqual(got, mine);
    const names = []; await voice.slots.scanBank(api, 1, (i, n) => { names[i] = n; });
    assert.equal(names[42].trim(), 'Mine'); assert.equal(names.length, 100); assert.ok(ctx.loaded.has(USER));
    const w = P.shareNotes(some(multi)); send(multi.sendAll.build(w, ctx)); w.forEach((_, i) => { if (i % 12 === 7) w[i] = sim.unit.multi[i]; });
    assert.deepEqual((await multi.fetch(api)).filter((_, i) => i % 12 !== 7), w.filter((_, i) => i % 12 !== 7));
    assert.equal(system.decode(send(system.request(ctx)).find((r) => system.match(r)))[3], 0, 'Store switched Memory Protect off');
    if (def === ys200) assert.equal(song.name(song.decode(send(song.request(ctx)).find((r) => song.match(r)))), 'DEMO'); else assert.equal(song.request, undefined);

    const read = (s) => def.fullDump.map((st) => { const r = def.requests.find((q) => q.label === st.request); const messages = send(r.bytes(ctx), s).filter((m) => st.accept(m)); assert.equal(messages.length, st.expect, st.request); return { step: { ...r, ...st }, messages }; });
    const results = read(); const was = JSON.stringify(results.map((r) => r.messages.map((m) => [...m])));
    def.afterFullDump({ results });
    const all = results.flatMap((r) => r.messages);
    const other = def.simulate();
    for (const m of all) other.handle(m);
    send(voice.sendAll.build(got, ctx), other);
    other.unit.system.set(sim.unit.system);
    assert.equal(JSON.stringify(read(other).map((r) => r.messages.map((m) => [...m])).slice(1)), JSON.stringify(JSON.parse(was).slice(1)));
    const items = def.libraryItems(all);
    assert.deepEqual(['voice', 'multi', 'song', undefined].map((k) => items.filter((it) => it.object === k).length), [101, 1, def === ys200 ? 1 : 0, 1]);
    assert.deepEqual(items.filter((it) => it.name === 'Mine').map((it) => it.label), ['Voice "Mine"', '42 Mine']);
    for (const m of all) assert.ok(def.describe(m).startsWith(def === ys200 ? 'YS200' : 'TQ5'), def.describe(m));
  }
});

test('YS200: Store works the STORE page: user place 42, memory protect off, the voice selected again', () => {
  const { voice } = objects(ys200);
  const m = voice.slots.store(1, 42, mk(), voice.init()).map((b) => [...b]);
  const tail = [sys(0, 3, 0), ...press(0, KEY.STORE, KEY.TO_USER, 0x5e, 0x5c, KEY.YES, KEY.YES), ...press(0, KEY.USER), [0xc0, 42]];
  assert.deepEqual(m.slice(-tail.length), tail);
  assert.deepEqual(m.slice(0, 2), press(0, KEY.USER));
  assert.ok(!m.some((b) => b[3] === 4), 'no whole-bank message');
  assert.deepEqual(voice.slots.store(2, 10, mk(), voice.init()).filter((b) => b[3] === 0x24).map((b) => b[4]).filter((k, i, a) => a[i - 1] !== k).slice(1, 6), [3, KEY.STORE, KEY.TO_CARD, 0x5b, KEY.ZERO]);
  assert.deepEqual([0, 1, 4].map(groupRange), [[0, 32], [0, 25], [75, 25]]);
  // the panel key to the sequencer locks the editor out: nothing sends it
  for (const def of [ys200, tq5]) { const src = JSON.stringify([def.requests.map((r) => r.bytes(mk())), m]); assert.ok(!src.includes('[240,67,16,36,123,')); }
});

test('YS200: MULTI and song setup share out the 8 notes; voices are named by bank', () => {
  const { multi, song } = objects(ys200);
  const d = multi.init();
  const set = (o, data, k, v) => { const p = o.params.find((q) => q.key === k); writeParam(data, p, v); p.after?.(data, v, mk()); };
  set(multi, d, 'p1_notes', 3); set(multi, d, 'p2_notes', 8); assert.equal(d[12], 5);
  set(multi, d, 'p3_notes', 1); assert.equal(d[24], 0);
  const s = song.init(); set(song, s, 't1_notes', 6); set(song, s, 't2_notes', 6); assert.deepEqual([s[0], s[3]], [6, 2]);
  const v = multi.params.find((p) => p.key === 'p1_voice');
  assert.equal(v.dynamic(d, {}).options[0][1], 'P00 Elegant');
  d[1] = 1; assert.equal(v.dynamic(d, { names: { voice: new Map([['1:4', 'Mine']]) } }).options[4][1], 'U04 Mine');
});

test('YS200 sequences: tracks to events and back; the message; time signatures', async () => {
  const ev = [{ part: 't1', tick: 0, note: 60, vel: 100, gate: 24 }, { part: 't1', tick: 0, note: 110, vel: 64, gate: 2000 }, { part: 't1', tick: 300, ctl: 1, value: 5 }, { part: 't3', tick: 700, ctl: 'bend', value: 9000 },
    { part: 't3', tick: 701, ctl: 'press', value: 9 }, { part: 't3', tick: 702, ctl: 'prog', value: 12 }];
  const p = { ...toPattern([], { timeSig: [3, 4], tempo: 96 }), length: 3 * 288, events: ev };
  const bytes = fromPattern(p);
  const m = seqMessage(2, bytes);
  assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.equal((m.length - 5) % 525, 0);
  const back = parseSeqMessage(m); assert.ok(back.ok); assert.equal(back.channel, 2);
  const q = toPattern(back.bytes, { timeSig: [3, 4], tempo: 96 });
  assert.deepEqual(q.events, ev); assert.equal(q.length, p.length);
  assert.deepEqual(decodeTracks(back.bytes).map((t) => [t.track, t.bars, t.length]), [[0, 3, 864], [2, 3, 864]]);
  m[40] ^= 1; assert.equal(parseSeqMessage(m).ok, false);
  assert.deepEqual(fromPattern({ ...p, events: [...ev, { part: 't1', tick: 5, ctl: 'poly', note: 60, value: 1 }] }), bytes, 'poly pressure is left out');
  assert.deepEqual([BEATS[3], BEATS[11]], [[4, 4], [8, 8]]);
  assert.ok(ys200.recognise(Uint8Array.from(seqMessage(0, bytes))) && ys200.isOwn(Uint8Array.from(seqMessage(0, bytes))));
  // the song page
  const sim = ys200.simulate(); const data = {};
  const api = { ctx: mk(), data: (k) => data[k] ?? objects(ys200)[k].init(), setData: (k, v) => { data[k] = v; }, g: { client: { s: { timeout: 1 }, request: async (b, { match }) => ({ raw: sim.handle(Uint8Array.from(b)).find((r) => match(null, r)) }) } } };
  const song = await ys200.groove.patterns.read(api, 's', 0);
  assert.equal(song.name, 'DEMO'); assert.equal(song.events.length, 12); assert.equal(song.tempo, 120);
  await assert.rejects(() => ys200.groove.patterns.write(api, 's', 0, { ...song, timeSig: [7, 4] }), /no 7\/4/);
});

test('YS200: recognises its own files, not the family\'s', () => {
  const { voice, multi } = objects(ys200);
  const v = voice.toSyx(voice.init(), mk()).map((m) => Uint8Array.from(m));
  assert.equal(ys200.prefer(v), 3); assert.ok(ys200.prefer(dx11.objects[0].toSyx(dx11.objects[0].init(), mk())) < 1);
  const d = some(voice); assert.deepEqual(voice.fromSyx(voice.toSyx(d, mk()).map((m) => Uint8Array.from(m))).filter((_, i) => i !== 93), d.filter((_, i) => i !== 93));
  const w = P.shareNotes(some(multi)); assert.deepEqual(multi.fromSyx([Uint8Array.from(multi.toSyx(w, mk()))]), w);
});

test('YS200 translators: its own sounds come back whole on both; other FM voices and multis become valid', () => {
  for (const [a, b] of [[ys200, tq5], [tq5, ys200]]) {
    const o = objects(a), t = objects(b);
    for (let k = 0; k < 10; k++) {
      const d = some(o.voice); d[93] = 15;
      assert.deepEqual(t.voice.fromCommon(o.voice.toCommon(d), t.voice.init()).data, d);
      const w = P.shareNotes(some(o.multi)); assert.deepEqual(t.multi.fromCommon(o.multi.toCommon(w), t.multi.init()).data, w);
    }
    for (const src of [dx11, dx7, fb01]) { const s = src.objects[0]; const r = t.voice.fromCommon(s.toCommon(s.init()), t.voice.init()); assert.equal(r.data.length, SIZE); valid(t.voice, r.data); }
    const c = o.voice.toCommon(some(o.voice)); delete c.extra; c.effects = { reverb: { level: 0.4, time: 0.5 } };
    const r = t.voice.fromCommon(c, t.voice.init()); valid(t.voice, r.data); assert.deepEqual([r.data[FX], r.data[FX + 2]], [1, 40]);
    const back = dx11.objects[0].fromCommon(o.voice.toCommon(some(o.voice)), dx11.objects[0].init()); assert.equal(back.data.length, dx11.objects[0].size);
    const sg = P.shareNotes(some(o.song), 3); assert.deepEqual(t.song.fromCommon(o.song.toCommon(sg), t.song.init()).data, sg);
    const mm = P.shareNotes(some(o.multi)); const st = t.song.fromCommon(o.multi.toCommon(mm), t.song.init()).data; valid(t.song, st); assert.deepEqual([...st.subarray(3, 6)], [...mm.subarray(12, 15)]);
    assert.deepEqual([...t.multi.fromCommon(o.song.toCommon(sg), t.multi.init()).data.subarray(12, 15)], [...sg.subarray(3, 6)]);
    valid(t.song, t.song.fromCommon(fb01.objects[1].toCommon(fb01.objects[1].init()), t.song.init()).data);
    const f = fb01.objects[1]; valid(t.multi, t.multi.fromCommon(f.toCommon(f.init()), t.multi.init()).data);
    const many = t.multi.fromCommon({ kind: 'performance', parts: Array.from({ length: 10 }, (_, i) => ({ on: true, channel: i, level: 0.5, pan: i % 3 - 1, transpose: 30, low: 30, high: 90 })) }, t.multi.init());
    valid(t.multi, many.data); assert.equal(many.data[7 * 12], 1); assert.ok(many.report.dropped.length);
  }
});
