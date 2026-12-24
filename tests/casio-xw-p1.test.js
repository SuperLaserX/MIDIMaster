// Casio XW-P1: messages, parameters, the demo unit behind the app's own client, dumps, library and translators.
// The unit's own OS: casio-xw-p1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/casio-xw-p1.js';
import * as X from '../js/devices/defs/casio-xw-p1-codec.js';
import * as P from '../js/devices/defs/casio-xw-p1-params.js';
import * as Q from '../js/devices/defs/casio-xw-p1-seq.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { CAT, CMD, MEM } = X;
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const KINDS = P.KINDS.map((k) => k.key);

function demo() {
  const sim = def.simulate(), t = new Emitter(), log = [];
  let tail = Promise.resolve();
  t.output = {};
  t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  t.on('sysex', (raw) => { const a = def.answer(raw); if (a) t.send(a); });
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), ctx = { channel: 0, names: {} };
  const send = async (o) => { for (const m of list(o)) await client.send(m); await new Promise((r) => { setTimeout(r, 2); }); await tail; };
  return { st: sim.state, log, send, api: { g: { client, ctx, transport: t, objectData: {} }, ctx, send: (o) => { for (const m of list(o)) client.send(m); } } };
}

test('messages: packing, checksum, sets', () => {
  const d = Uint8Array.from({ length: 460 }, (_, i) => (i * 37) & 255);
  same(X.unpack(X.pack(d), 460), d);
  const w = X.writeSet(CAT.solo, MEM.user, 7, d); assert.equal(w.length, 4 + 3);
  const [s] = X.sets(w); assert.ok(s.complete && s.good); same(s.data, d); assert.equal(s.number, 7);
  const bad = w.map((m) => Uint8Array.from(m)); bad[1][40] ^= 1; assert.equal(X.sets(bad)[0].good, false, 'a changed byte');
  same(X.answer(bad[1]), X.frame(CMD.error, [2])); assert.equal(X.parse(X.answer(w[1])).cmd, CMD.ack); assert.equal(X.answer(w[0]), null);
  const p = X.readParamMessage(X.setParam({ cat: 9, param: 9, blocks: [3], index: 0 }, 12288, 16));
  assert.deepEqual([p.cat, p.param, p.blocks, p.values(16)], [9, 9, [3, 0, 0, 0], [12288]]);
});

test('parameters: keys, texts, ranges, and each writes only its own place', () => {
  for (const o of def.objects) {
    const init = o.init(); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, `${o.key}: keys`);
    if (o.size) assert.equal(init.length, o.size, o.key);
    for (const p0 of o.params) {
      const p = { ...p0, ...(p0.dynamic?.(init, { names: {} }) ?? {}) }; if (p.hidden) continue;
      const v = readParam(init, p), { min, max } = paramRange(p), what = `${o.key} ${p.key} ${p.group} ${p.label}`;
      assert.ok(v >= min && v <= max, `${what}: ${v} is outside ${min}..${max}`);
      if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${v} is no option`);
      assert.ok(!/undefined|NaN/.test(`${p.label} ${formatParam(p, v)}`), what);
      for (const x of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max]) {
        const d = Uint8Array.from(init); writeParam(d, p, x);
        const q = { ...p0, ...(p0.dynamic?.(d, { names: {} }) ?? {}) }; if (q.hidden) continue;
        if (/^(Lowest|Highest)|To velocity/.test(p.label)) assert.ok(Math.abs(readParam(d, q) - x) < 5 || /To velocity/.test(p.label), what); else assert.equal(readParam(d, q), x, `${what} = ${x}`);
      }
    }
  }
});

test('single parameters: address and value of each kind', () => {
  const one = (o, label, group, v) => { const x = obj(o), d = x.init(), p = x.params.find((q) => q.label === label && (!group || q.group === group)); assert.ok(p, `${o} ${label}`); writeParam(d, p, v); return list(x.sendParam(p, v, d)).map((m) => { const r = X.readParamMessage(m); return [r.cat, r.param, r.blocks[0], r.blocks[1], r.index, r.values(p.fields[0].bits)[0]]; }); };
  assert.deepEqual(one('solo', 'Pitch', 'Synth 2: Oscillator', -256), [[9, 9, 1, 0, 0, 65536 - 12288]]);
  assert.deepEqual(one('solo', 'Pitch', 'Synth 2: Oscillator', 255), [[9, 9, 1, 0, 0, 12288]]);
  assert.deepEqual(one('solo', 'LFO 2 depth', 'Noise: Filter', 5), [[9, 0x1e, 5, 0, 1, 69]]);
  assert.deepEqual(one('solo', 'Destination', 'Controller 8', 8 * 24 + 5), [[9, 0x65, 7, 0, 0, 5], [9, 0x64, 7, 0, 0, 24]]);
  assert.deepEqual(one('drums', 'C2 Instrument 3', null, 81), [[6, 8, 36, 2, 0, 81]]);
  assert.deepEqual(one('hex', 'Pan', 'Layer 6', -64), [[8, 3, 5, 0, 0, 0]]);
  assert.deepEqual(one('performance', 'Fine tune', 'Part', -99), [[2, 0x6a, 0, 0, 0, 5]]);
  assert.equal(one('performance', 'Tone', 'Part', 631).length, 4, 'a new tone keeps the part\'s sends');
  assert.deepEqual(one('setup', 'Device ID', null, 3), [[0x2a, 0x44, 0, 0, 0, 3]]);
});

test('tones: numbers, places, contents', () => {
  assert.equal(P.toneLabel(0), 'SOL:P00'); assert.equal(P.toneLabel(559), 'VAR:P19'); assert.equal(P.toneLabel(619), 'VAR:P79'); assert.equal(P.toneLabel(629), 'SOL:U00'); assert.equal(P.toneLabel(909), 'VAR:U00'); assert.equal(P.toneLabel(919), 'VAR:U10'); assert.equal(P.toneLabel(621), null);
  assert.deepEqual([0, 100, 150, 200, 279, 280, 290, 309].map(P.contentOf), [101, 51, 52, 451, 530, 22, 531, 550]);
  assert.deepEqual([Q.selectOf(7), Q.selectOf(633), Q.selectOf(559), Q.selectOf(380)], [[98, 7], [106, 4], [120, 50], [2, 24]]);
  assert.equal(new Set(P.toneChoices(null).map(([n]) => Q.selectOf(n).join())).size, 930);
  assert.ok(P.PERFORMANCE.filter((p) => p.tone)[1].options.every(([n]) => (n >= 200 && n < 620) || n >= 829), 'part 2: PCM tones and drum kits');
});

test('reading, storing and reading back every kind of data', async () => {
  const { api, st, send, log } = demo();
  for (const o of def.objects) {
    if (!o.slots) continue;
    const names = []; await o.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, o.slots.count instanceof Function ? o.slots.count(0) : 100, o.key); assert.match(names[0], /\w/);
    const d = await o.slots.fetch(api, 0, 0); assert.equal(o.name(d), names[0], o.key);
    const e = o.setName(Uint8Array.from(d), 'Changed') ?? d; o.setName(e, 'Changed');
    log.length = 0; await send(o.slots.store(0, 3, api.ctx, e)); assert.ok(await o.slots.stored(api, 0, 3, e), `${o.key}: stored`);
    assert.ok(log.filter((m) => X.parse(m).mem === MEM.user && X.isData(X.parse(m))).length, o.key);
    if (o.slots.banks.length > 1 && o.key !== 'performance') { const b = o.slots.banks.at(-1)[0]; assert.equal(o.slots.writable(b), false); await o.slots.fetch(api, b, 1); }
  }
  await send(obj('solo').slots.recall(0, 3)); assert.equal(obj('solo').name(await obj('solo').fetch(api)), 'Changed');
  await assert.rejects(obj('hex').fetch(api), /another kind of tone on: Solo Synth/);
  const s = await obj('setup').fetch(api); same(s, st.edit.get(CAT.setup));
  await assert.rejects(obj('hex').slots.fetch(api, 0, 3).then(() => { st.user.delete('3:101'); return obj('hex').slots.fetch(api, 0, 1); }), /holds nothing/);
});

test('live changes reach the edit memory of the unit', async () => {
  const { api, st, send } = demo();
  for (const key of [...KINDS, 'performance', 'dsp', 'setup']) {
    const o = obj(key); let d;
    if (KINDS.includes(key)) { d = await o.slots.fetch(api, 0, 0); await send([]); } else d = await o.fetch(api);
    const list2 = o.params.filter((_p, i) => o.params.length < 500 || i % 17 === 0);
    for (const p0 of list2) {
      if (p0.tone) continue;
      const p = { ...p0, ...(p0.dynamic?.(d, { names: {} }) ?? {}) }; if (p.hidden) continue;
      const { max } = paramRange(p); writeParam(d, p, max); await send(o.sendParam(p0, max, d, api.ctx));
    }
    const k = P.KINDS.find((x) => x.key === key);
    const got = k ? [...st.edit.get(CAT.tone), ...st.edit.get(k.cat)] : st.edit.get({ performance: CAT.performance, dsp: CAT.dsp, setup: CAT.setup }[key]);
    // of a wave the unit works out the first number and the kind itself
    const skip = new Set(o.params.filter((p) => /^(PCM w|W)ave$/.test(p.label)).flatMap((p) => { const f = p.fields[0].offset; return key === 'solo' ? [f - 2, f - 1, f + 3] : [f - 2, f - 1]; }));
    assert.deepEqual([...d].map((v, i) => (v === got[i] || skip.has(i) ? null : i)).filter((v) => v !== null), [], key);
  }
});

test('step sequences: steps, ties, control tracks, mixer', () => {
  const o = obj('sequence'), d = o.init(), g = o.groupInfo['Pattern 1'].pattern({ data: d }), lane = (group, label) => g.lanes.find((l) => l.group === group && l.label === label);
  assert.equal(g.groups.filter((x) => /^t/.test(x.key)).length, 13);
  const s = lane('t0', 'Step').steps; writeParam(d, s[2], 99); assert.equal(d[2], 99); writeParam(d, s[3], 128); assert.equal(d[19] & 128, 128); assert.equal(readParam(d, s[3]), 128); writeParam(d, s[3], 0); assert.equal(readParam(d, s[3]), 0); assert.equal(d[19] & 128, 0);
  const n = lane('t8', 'Note 3').steps[1]; writeParam(d, n, 128); assert.equal(d[0x800 + 48 + 1] >> 7, 1); writeParam(d, n, 60); assert.equal(d[0x831], 60);
  writeParam(d, o.params.find((p) => p.key === 't9p0to'), 104); const v = lane('t9', 'Value').steps[0], t = { ...v, ...v.dynamic(d) }; writeParam(d, t, 140); assert.equal(d[0xa00], 10); assert.equal(readParam(d, t), 140);
  writeParam(d, o.params.find((p) => p.key === 'm0tone'), 98 * 128 + 5); same(d.slice(0xe78, 0xe7a), [5, 98]);
  for (const p of o.params) assert.ok(p.offset >= 0 && p.offset + (p.size ?? 1) <= 4144, p.key);
});

test('chains: length and end mark', () => {
  const o = obj('chain'), d = o.init(), p = (k) => o.params.find((x) => x.key === k);
  writeParam(d, p('links'), 5); assert.equal(d[15], 255); writeParam(d, p('c4seq'), 120); writeParam(d, p('c4pat'), 7); writeParam(d, p('c4bars'), 8); assert.equal(d[13], 0x78);
  writeParam(d, p('after'), 0xfe); writeParam(d, p('links'), 99); assert.equal(d[297], 0xfe); assert.equal(readParam(d, p('links')), 99); assert.equal(d[299], 1, 'the byte behind stays');
  writeParam(d, p('links'), 2); assert.equal(d[6], 0xfe); assert.equal(p('c1seq').dynamic(d, null).hidden, false); assert.equal(p('c2seq').dynamic(d, null).hidden, true);
});

test('whole dump: every place asked for, put together, sent back', async () => {
  const { st } = demo(), sim = def.simulate(), got = [];
  assert.equal(def.fullDump.length, 2 * 310 + 600 + 1); assert.ok(def.fullDump.every((s) => s.entry && s.seconds));
  for (const s of def.fullDump) {
    const l = []; for (const m of s.bytes({})) l.push(...(sim.handle(m) ?? []).filter(s.accept)); assert.ok(s.expect(l), s.label); got.push(...l);
  }
  const items = def.libraryItems(got); assert.equal(items.length, 310 + 600 + 1); assert.ok(items.every((x) => x.object && x.msgs.length));
  assert.equal(items.filter((x) => KINDS.includes(x.object)).length, 310);
  const back = def.tidySend(got.filter((m) => !def.skipOnSend(m))); const other = def.simulate(); other.state.user.clear(); for (const m of back) other.handle(m);
  assert.equal(other.state.user.size, st.user.size); for (const [k, v] of other.state.user) same(v, st.user.get(k), k);
  assert.ok(back.every((m) => ![CMD.askBulk, CMD.ask, CMD.request].includes(X.parse(m).cmd)));
  assert.deepEqual(def.tidySend(X.writeSet(CAT.performance, MEM.user, 100, obj('performance').init())), [], 'a place that does not exist');
  assert.deepEqual(def.tidySend(X.writeSet(0x21, MEM.user, 0, new Uint8Array(10))), [], 'data the editor does not know');
  const cut = X.writeSet(CAT.dsp, MEM.user, 1, obj('dsp').init()); cut.splice(1, 1); assert.deepEqual(def.tidySend(cut), [], 'a set without its data');
});

test('library: files of one object, translators both ways', () => {
  for (const o of def.objects) { const d = o.init(); if (o.setName) o.setName(d, 'Tryout'); const m = list(o.toSyx(d)); assert.ok(m.every((x) => def.recognise(x) || [CMD.session, CMD.end].includes(X.parse(x).cmd)), o.key); if (o.key !== 'setup') same(o.fromSyx(m), d, o.key); const it = def.libraryItems(m); assert.equal(it.length, 1, o.key); assert.equal(it[0].object, o.key); }
  const plain = { model: 1, kind: 'patch', name: 'From Afar', voice: { mode: 'legato', portamento: { on: true, time: 0.4 } }, osc: [{ wave: 'saw', coarse: 0, fine: 7, level: 1 }, { wave: 'square', coarse: 12, fine: 0, level: 0.5 }, { wave: 'noise', level: 0.2 }],
    filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, envDepth: 0.5, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.3 } }, amp: { level: 0.9, env: { attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.4 } }, lfo: [{ wave: 'triangle', rate: 0.6 }], effects: { delay: { type: 'delay', level: 0.4 } } };
  for (const key of [...KINDS, 'performance']) {
    const o = obj(key), d = o.init(); o.setName(d, 'Mine'); const c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.equal(c.name, 'Mine'); same(o.fromCommon(c).data, d, key);
    const x = o.fromCommon(plain); assert.equal(o.name(x.data), 'From Afar'); assert.ok(x.report.mapped);
    delete c.extra; o.fromCommon(c, o.init());
    for (const p0 of o.params) { const p = { ...p0, ...(p0.dynamic?.(x.data, { names: {} }) ?? {}) }; if (!p.hidden) { const v = readParam(x.data, p), { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${key} ${p.key} ${v}`); } }
  }
  const solo = obj('solo'), s = solo.toCommon(solo.fromCommon(plain).data);
  assert.deepEqual(s.osc.slice(0, 2).map((x) => [x.on, x.wave, x.coarse]), [[true, 'saw', 0], [true, 'square', 12]]); assert.equal(s.osc.at(-1).on, true); assert.ok(Math.abs(s.filter.cutoff - 0.5) < 0.01); assert.ok(Math.abs(s.osc[0].fine - 7) < 5); assert.equal(s.effects.delay.type, 'delay'); assert.equal(s.voice.mode, 'legato');
});
