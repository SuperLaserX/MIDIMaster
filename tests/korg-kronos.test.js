// Korg KRONOS: the pages, what they send and store, the demo unit, names, translators. All from Korg's documents: its system is encrypted, so
// nothing here compares the editor with the unit's own program. The demo unit reads change messages with the editor's own table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/korg-kronos.js';
import { change } from './helpers/app-order.js';
import { formatParam, readParam, writeShown, paramRange, byteLength } from '../js/core/model/memmap.js';

const { M, P, talk, unit, init, have } = _test, KINDS = ['program', 'exi', 'combi', 'global', 'setlist'];
const obj = (k) => def.objects.find((o) => o.key === k), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), bytes = (x) => Uint8Array.from(x);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 8).join(', ')}`); };
const find = (k, group, label) => { const p = obj(k).params.find((q) => q.group === group && q.label === label); assert.ok(p, `${k} ${group} ${label}`); return p; };

function demo({ protect = 0, link = 'usb' } = {}) {
  Object.assign(unit, { mode: null, protect: null, protect2: null, setlist: 0, api: null }); for (const k of KINDS) have[k] = null; P.learned.types.clear();
  const sim = def.simulate(); sim.state.protect = protect;
  const ctx = { deviceId: 0, channel: 0, names: {}, data: {}, link: { key: link } }, back = [], sent = [], said = [], library = [], asked = [];
  const send = (raw) => { assert.equal(def.neverSend(bytes(raw)), null); sent.push(bytes(raw)); const r = (sim.handle(bytes(raw)) || []).map(bytes); for (const x of r) back.push(M.parse(x)); return r; };
  const request = async (b, { match = () => false, collect, complete }) => { const all = send(b), got = all.filter((x) => collect?.(null, x)), r = all.find((x) => match(null, x)); if (got.length && complete?.(got)) return { messages: got, complete: true }; if (!r) throw new Error('timeout'); return { raw: r }; };
  const g = { ctx, set deviceId(c) { ctx.deviceId = c; }, def, entry: { id: 'korg-kronos' }, objectData: ctx.data, setObjectData: (k, d) => { ctx.data[k] = d; }, client: { request }, host: { library: { put: async (e) => library.push(e) } }, setBusy() {}, emit() {}, nav() {} };
  const api = { g, ctx, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => said.push(t), confirm: async (...a) => { asked.push(a); return true; } };
  return { sim, ctx, back, sent, said, library, asked, api, send: (o) => list(o).forEach(send), state: sim.state };
}
const now = (u, k) => (k === 'global' ? u.state.items.get('global:0:0') ?? init.global() : u.state.edit[k === 'exi' ? 'program' : k]);
/** A program with both instruments and an effect in each place. */
function filled(kind, a = 2, b = 3) { const d = init[kind](); if (kind === 'exi') { P.loadEngine(d, 0, a); P.loadEngine(d, 1, b); } P.BLOCKS.forEach((x, i) => P.loadEffect(d, x, 20 + 9 * i)); return d; }

test('every value of the starting data is in range and has a text', () => {
  const start = [...['program', 'combi'].map((k) => [k, filled(k)]), ['global', init.global()], ['setlist', obj('setlist').init()], ...P.ENGINES.map((_, e) => e).slice(2).map((e) => ['exi', filled('exi', e, e)])];
  for (const [kind, d] of start) {
    const { params, size } = obj(kind), ctx = { names: {}, data: {} }; assert.equal(d.length, size, kind); assert.equal(new Set(params.map((p) => p.key)).size, params.length, kind);
    let shown = 0;
    for (const p of params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }; if (q.hidden) continue; shown++;
      assert.ok(p.offset + byteLength(p) <= size, `${kind} ${p.key}`); const { min, max } = paramRange(q), v = readParam(d, p);
      assert.ok(v >= min && v <= max, `${kind} ${p.key} ${p.group} ${p.label} ${v} in ${min}..${max}`);
      for (const x of q.options ? q.options.slice(0, 200).map(([o]) => o) : [min, max, Math.round((min + max) / 2)]) { const t = formatParam(q, x); assert.ok(t && !/undefined|NaN/.test(t), `${kind} ${p.key} ${x}: ${t}`); }
    }
    assert.ok(shown > 100, `${kind} ${shown}`);
  }
});

/** Sets every step-th shown setting; the unit then has what the page shows. */
async function walk(kind, d, step) {
  const u = demo(), o = obj(kind); u.state.mode = 0; u.ctx.data[kind] = d; u.send(kind === 'global' ? o.sendAll.build(d, u.ctx) : o.sendAll.build(d, u.ctx)); same(now(u, kind), d, kind);
  let n = 0, single = 0; const ps = o.params;
  for (let i = 0; i < ps.length; i += step) {
    const p = ps[i], v = { ...p, ...p.dynamic?.(d, u.ctx) }; if (v.hidden || v.readOnly || p.view || p.ge || p.channel) continue;
    const { min, max } = paramRange(v), x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max, was = u.sent.length;
    if (!change(o, p, x, d, u.ctx, u.send)) continue;
    n++; const mine = u.sent.slice(was);
    if (!mine.length && kind === 'global') { u.send(o.sendAll.build(d, u.ctx)); } else assert.ok(mine.length, `${kind} ${p.key}`);
    if (mine.length === 1 && [0x43, 0x44, 0x6d, 0x6e].includes(mine[0][4])) single++;
    if (kind === 'setlist') { if (mine.at(-1)[4] === 0x75) same(now(u, kind), d, `${kind} ${p.key}`); } else same(now(u, kind), d, `${kind} ${p.key} ${p.group} ${p.label} = ${x}`);
  }
  assert.ok(u.back.every((m) => !(m?.fn === 0x24 && m.code)), `${kind}: refused ${JSON.stringify(u.back.find((m) => m?.fn === 0x24 && m.code))}`);
  return [n, single];
}
test('changes: each one leaves the unit with what the page shows', async () => {
  for (const [k, d, step, least] of [['program', filled('program'), 1, 0.8], ['combi', filled('combi'), 3, 0.8], ['global', init.global(), 1, 0], ['setlist', obj('setlist').init(), 7, 0.5]]) { const [n, single] = await walk(k, d, step); assert.ok(n > 60 && single >= n * least, `${k}: ${n} changes, ${single} alone`); }
});
test('changes: the nine instruments, each in both places', async () => {
  for (let e = 2; e < P.ENGINES.length; e++) { const [n, single] = await walk('exi', filled('exi', e, e), 5); assert.ok(n > 40 && single > n / 2, `${P.ENGINES[e]}: ${n} changes, ${single} alone`); }
});

test('messages as Korg writes them', () => {
  const c = { deviceId: 2 };
  assert.deepEqual(M.editRequest(c, 'program'), [0xf0, 0x42, 0x32, 0x68, 0x74, 0, 0xf7]); assert.deepEqual(M.request(c, 'program', 18, 127), [0xf0, 0x42, 0x32, 0x68, 0x72, 0, 0x41, 0, 127, 0xf7]);
  assert.deepEqual(M.param(c, 0x43, [1, 2, 3, 4, 5], -1), [0xf0, 0x42, 0x32, 0x68, 0x43, 1, 2, 3, 4, 5, 127, 127, 127, 0xf7]); assert.equal(M.parse(bytes(M.param(c, 0x43, [1, 2, 3, 4, 5], -300))).value, -300);
  assert.deepEqual(M.select(c, 'program', 17, 5), [[0xb2, 0, 0], [0xb2, 32, 8], [0xc2, 5]]); assert.deepEqual(M.select(c, 'program', 6, 5)[0], [0xb2, 0, 121]);
  assert.equal(M.parse(bytes([0xf0, 0x42, 0x30, 0x75, 0x72, 0, 0, 0, 0, 0xf7])), null); assert.equal(def.identity(bytes([0xf0, 0x7e, 0, 6, 2, 0x42, 0x68, 0, 1, 0, 3, 2, 1, 0, 0xf7])), true);
});
test('never sent: the erase message, other lengths, read-only and unknown places', () => {
  const c = { deviceId: 0 }, d = init.program(), no = (m) => assert.ok(def.neverSend(bytes(m)), M.describe(bytes(m))), yes = (m) => assert.equal(def.neverSend(bytes(m)), null);
  no([0xf0, 0x42, 0x30, 0x68, 0x7c, 0, 0, 0xf7]); no(M.data(c, 'program', 6, 0, d)); no(M.keep(c, 'program', 6, 0)); no(M.data(c, 'program', 0, 0, d.slice(1))); no(M.data(c, 'program', 99, 0, d)); no(M.data(c, 'kit', 0, 155, new Uint8Array(38424))); no(M.data(c, 'ge', 0, 0, new Uint8Array(1952)));
  yes(M.data(c, 'program', 0, 0, d)); yes(M.data(c, 'program', 18, 127, init.exi())); yes(M.data(c, 'combi', 13, 127, init.combi())); yes(M.data(c, 'global', 0, 0, init.global())); yes(M.data(c, 'kit', 0, 41, new Uint8Array(38424))); for (const r of def.requests) yes(r.bytes(c));
});

test('store: a copy first, the bank kept, read back; the wrong kind of bank and Memory Protect', async () => {
  const u = demo(), o = obj('program'), d = P.putText(filled('program'), 0, 'Mine');
  const msgs = o.slots.store(0, 9, u.ctx, d); assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.library.length, 1); const copy = M.parse(u.library[0].bytes); assert.deepEqual([copy.kind, copy.bank, copy.n], ['program', 0, 9]);
  u.send(msgs); assert.equal(await o.slots.stored(u.api, 0, 9, d), true); assert.deepEqual(u.state.kept, [['program', 0]]); assert.match(o.slots.storeQuestion(0, 9, u.ctx, d), /Store "Mine" as program I-A009\? .*bank I-A/);
  assert.equal(await def.beforeWrite(u.api, o.slots.store(1, 3, u.ctx, d)), false); assert.match(u.asked.at(-1)[1], /I-B holds EXi programs only/);
  const x = init.exi(); assert.equal(await def.beforeWrite(u.api, obj('exi').slots.store(1, 3, u.ctx, x)), true); u.send(obj('exi').slots.store(1, 3, u.ctx, x)); assert.equal(await obj('exi').slots.stored(u.api, 1, 3, x), true);
  const q = demo({ protect: 1 }); q.send(o.slots.store(0, 9, q.ctx, d)); assert.equal(q.back[0].code, 65); assert.equal(await o.slots.stored(q.api, 0, 9, d), false); assert.match(q.said[0], /Memory Protect/);
});
test('memories: names of a bank, a program of the other kind, combinations, set lists', async () => {
  const u = demo();
  for (const k of ['program', 'exi', 'combi', 'setlist']) { const s = obj(k).slots, got = new Map(); await s.scanBank(u.api, k === 'exi' ? 1 : 0, (i, t) => got.set(i, t)); assert.equal(got.size, 128); assert.ok([...got.values()].every(Boolean)); assert.equal(await s.fetchName(u.api, k === 'exi' ? 1 : 0, 5), got.get(5)); const d = await s.fetch(u.api, k === 'exi' ? 1 : 0, 5); assert.equal(P.text(d), got.get(5)); same(now(u, k), d, k); }
  await assert.rejects(obj('program').slots.fetch(u.api, 1, 3), /is an EXi program/); await assert.rejects(obj('exi').slots.fetch(u.api, 0, 3), /is an HD-1 program/); assert.equal(P.learned.types.get(1), 1); assert.equal(P.learned.types.get(0), 0);
  u.send(obj('combi').slots.recall(3, 7, u.ctx)); assert.deepEqual(u.state.current.combi, [3, 7]); assert.equal(u.state.mode, 0);
});
test('comments of a set list slot: several lines, sent and stored in their place', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js'); installFakeDom();
  const u = demo(), o = obj('setlist'), d = await o.fetch(u.api); u.ctx.data.setlist = d; Object.assign(u.api.g, { connected: true }); u.api.g.client.send = async (b) => { u.send(b); return { sent: true }; };
  const { draw } = o.groupInfo['Slot 003'], el = draw({ data: d, g: u.api.g }); el.box.value = 'Verse: soft\r\nChorus: loud \u2713'; el.box.dispatchEvent(new Event('change'));
  const got = u.ctx.data.setlist; same(now(u, 'setlist'), got); assert.equal(draw({ data: got, g: u.api.g, prev: el }).box.value, 'Verse: soft\nChorus: loud');
  assert.ok(got.some((x, i) => x !== d[i]) && got.every((x, i) => x === d[i] || (i >= 24 + 542 * 3 + 30 && i < 24 + 542 * 3 + 30 + 512)));
});
test('sample names come from the unit', async () => {
  const u = demo(), o = obj('program'); u.api.g.objectData.program = init.program(); await o.actions[0].run(u.api); assert.match(u.said.at(-1), /sample names read/); assert.ok([...P.learned.samples.values()].some((x) => x.lists?.mono?.get(1) === 'Demo Strings'));
});
test('a new GE: its parameters are read again', async () => {
  const u = demo(), o = obj('program'), d = await o.fetch(u.api); u.ctx.data.program = d; const p = o.params.find((x) => x.ge); assert.ok(p, 'the GE');
  change(o, p, 700, d, u.ctx, u.send); await new Promise((ok) => setTimeout(ok, 700)); assert.equal(readParam(u.ctx.data.program, p), 700); same(u.ctx.data.program, u.state.edit.program);
});
test('the global channel: the messages after the change go to the new one', async () => {
  const u = demo(), o = obj('global'), d = await o.fetch(u.api); u.ctx.data.global = d; const p = o.params.find((x) => x.channel);
  writeShown(d, p, 4, u.ctx); u.send(o.sendAll.build(d, u.ctx)); await new Promise((ok) => setTimeout(ok, 5)); assert.equal(u.ctx.deviceId, 4); assert.equal(await talk.readMode(u.api), 2);
});
test('a change made on the unit shows on the page', () => {
  for (const [k, g, l, x] of [['program', 'OSC1 Filter A', 'Cutoff', 33], ['exi', 'AL-1: Filter A', 'Cutoff', 33]]) { demo(); const d = init[k](), p = find(k, g, l), out = obj(k).receive(bytes(M.param({ deviceId: 0 }, 0x43, p.ids, x)), d, {}); assert.equal(readParam(out, p), x); }
});

test('library and complete dump', () => {
  const u = demo(), dump = def.fullDump.slice(0, 2).concat(def.fullDump.at(-1)); for (const s of dump) { const r = u.sim.handle(bytes(s.bytes(u.ctx))).filter((x) => s.accept(bytes(x))); assert.equal(r.length, s.expect, s.label); const items = def.libraryItems(r.slice(0, 3).map(bytes)); assert.ok(items.every((i) => i.object && i.data && (i.name || i.object === 'global')), s.label); }
  assert.equal(def.fullDump.length, 1 + 20 + 14 + 15 + 15 + 1);
});

test('translators: the whole way back, and through the shared model', () => {
  for (const [k, d] of [['program', filled('program')], ['exi', filled('exi')], ['exi', filled('exi', 5, 7)], ['combi', filled('combi')]]) {
    const o = obj(k); writeShown(d, o.params.find((p) => !p.options && p.max > 90 && /Cutoff|Volume|Level/.test(p.label)), 55, {}); const c = o.toCommon(d); same(o.fromCommon(c, o.init()).data, d, k);
    const r = o.fromCommon({ ...c, extra: undefined }, o.init()); assert.equal(r.data.length, d.length);
    const walkAll = o.params.filter((p) => !p.dynamic?.(r.data, {})?.hidden); for (const p of walkAll) { const { min, max } = paramRange({ ...p, ...p.dynamic?.(r.data, {}) }), v = readParam(r.data, p); assert.ok(v >= min && v <= max, `${k} ${p.group} ${p.label} ${v}`); }
  }
  const lead = { model: 'mm-synth-1', kind: 'patch', voice: { mode: 'legato', bendUp: 7, bendDown: 7, portamento: { on: true, time: 0.5 } }, osc: [{ on: true, wave: 'pulse', coarse: -12, fine: 5, level: 1 }, { on: true, wave: 'saw', coarse: 7, fine: 0, level: 0.5 }], mix: { balance: 0 }, pitch: { lfo1: 0.1 }, filter: { type: 'lpf', slope: 24, cutoff: 0.4, resonance: 0.3, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.3 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.4 } }, lfo: [{ wave: 'triangle', rate: 0.5, fade: 0 }], effects: { delay: { type: 'Delay', level: 0.4 }, reverb: { type: 'Hall', level: 0.3 } } };
  const near = (a, b, w) => assert.ok(Math.abs(a - b) < 0.02, `${w}: ${a} not ${b}`);
  for (const k of ['program', 'exi']) {
    const o = obj(k), { data, report } = o.fromCommon(lead, o.init()), c = o.toCommon(data); assert.ok(report.mapped.length > 8);
    assert.deepEqual([c.voice.mode, c.voice.bendUp, c.voice.bendDown, c.voice.portamento.on, c.filter.type, c.filter.slope], ['legato', 7, 7, true, 'lpf', 24], k); near(c.filter.cutoff, 0.4, `${k} cutoff`); near(c.filter.env.sustain, 0.2, `${k} sustain`); near(c.amp.env.release, 0.4, `${k} release`);
    assert.deepEqual(c.osc.map((x) => [x.coarse, x.fine]), [[-12, 5], [7, 0]], k); near(c.osc[1].level, 0.5, `${k} level`); assert.match(c.effects.delay.type, /Delay/); assert.match(c.effects.reverb.type, /Reverb/);
  }
  assert.deepEqual(obj('exi').toCommon(obj('exi').fromCommon(lead, init.exi()).data).osc.map((x) => x.wave), ['pulse', 'saw']);
});

test('a list with numbers only says so in its help', () => {
  for (const o of def.objects) for (const p of o.params) {
    if (!Array.isArray(p.options) || !p.options.some(([, l]) => /^(Assignment|Common source|Bus|Type|Preset|Output|Source|Table|Mode) \d+$/.test(l))) continue;
    assert.match(p.help ?? '', /only the numbers/, `${o.key} ${p.group} ${p.label}`);
  }
});

test('what the unit keeps is replaced only after a question that names it', () => {
  for (const o of def.objects) {
    const d = o.init(), s = o.slots?.storeQuestion?.(0, 3, { names: {} }, d);
    if (o.key === 'global') { assert.equal(o.sendAll.memory, true); assert.match(o.sendAll.question(d, {}), /Store all global settings\? They replace/); } else { assert.equal(o.sendAll.memory, false); assert.match(s, /^Store ".*" as .*\? It replaces /, o.key); }
  }
});

test('global: each special function has its own channel and controller, next to each other in the data', async () => {
  const d = (await import('../js/devices/defs/korg-kronos.js')).default, by = new Map();
  for (const p of d.objects.find((o) => o.key === 'global').params.filter((x) => x.section === 'Assignments' && x.group !== 'External mode')) by.set(p.group, { ...by.get(p.group), [p.label]: p });
  assert.equal(by.size, 39);
  for (const [name, x] of by) { assert.deepEqual(Object.keys(x).sort(), ['CC#', 'Channel'], name); assert.equal(x['CC#'].offset, x.Channel.offset + 1, name); assert.equal(x['CC#'].options.length, 121, name); }
  assert.equal(by.get('RT Knob 8')['CC#'].ids, undefined);
});
