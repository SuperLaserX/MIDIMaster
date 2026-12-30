// Nord C1 and C2: controls, messages, reads through the simulator, files, translators. The units' own programs are run in
// tests/clavia-nordc-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import c1 from '../js/devices/defs/clavia-nordc1.js';
import c2 from '../js/devices/defs/clavia-nordc2.js';
import * as D from '../js/devices/defs/clavia-nordc-data.js';
import * as S from '../js/devices/defs/clavia-nord-sysex.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const ctx = { channel: 0, data: {} }, UNITS = [[c1, D.F1, D.DATA1], [c2, D.F2, D.DATA2]];
const par = (o, k) => o.params.find((p) => p.key === k);
const shown = (o, k, d) => { const p0 = par(o, k), p = { ...p0, ...(p0.dynamic?.(d) || {}) }; return p.hidden ? null : p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : formatParam(p, readParam(d, p)); };
function open(def) {
  const sim = def.simulate(), c = { channel: 0, data: {} };
  const api = { ctx: c, send: (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) sim.handle(Array.from(m)); },
    request: async (bytes, match, take) => { const r = (sim.handle(Array.from(bytes)) || []).find(match); if (!r) throw new Error('No reply'); return take(r); } };
  return { sim, api };
}

test('every value of a program has a control, and no two fields share a bit', () => {
  for (const [def, F, data] of UNITS) {
    const o = def.objects[0], used = new Set();
    for (const f of Object.values(F)) for (let i = f.at; i < f.at + f.bits; i++) { assert.ok(!used.has(i), `${f.id} bit ${i}`); used.add(i); assert.ok(i < data.SIZE * 8); }
    assert.deepEqual(o.params.map((p) => p.key).sort(), Object.keys(F).filter((k) => !/^(fixed\d|fine)$/.test(k)).sort());
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) { const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.deepEqual(D.clean(F, d.slice()), d); }
    const groups = new Set(o.layout.map((l) => l.group)), secs = new Set(o.sections.map((s) => s.key)); for (const p of o.params) { assert.ok(groups.has(p.group), p.group); assert.ok(secs.has(p.section), p.section); }
    for (const f of Object.values(F)) if (f.cc != null && f.id !== 'rotary') for (const v of f.max > 200 ? [0, 127, 12700, 16129] : D.range(f.max + 1)) assert.equal(D.fromCc(f, D.toCc(f, v)), v, `${f.id} ${v}`);
  }
});

test('shown values, and only what the chosen organ has', () => {
  const a = c1.objects[0], d = a.init(), w = (k, v) => writeParam(d, par(a, k), v);
  assert.equal(shown(a, 'organ', d), 'Tonewheel'); assert.equal(shown(a, 'bU11', d), '8'); assert.equal(shown(a, 'vU11', d), null); assert.equal(shown(a, 'syn1', d), null); assert.equal(shown(a, 'bass1', d), '8'); assert.equal(shown(a, 'treble', d), '0.0 dB'); assert.equal(shown(a, 'verb', d), 'Room');
  w('synth', 1); assert.equal(shown(a, 'bass1', d), null); assert.equal(shown(a, 'pluck', d), '0'); w('synth', 0); w('organ', 1); assert.equal(shown(a, 'syn1', d), '8'); assert.equal(shown(a, 'bU11', d), null); assert.equal(shown(a, 'vU14', d), '0'); assert.equal(a.params.filter((p) => /^vU1/.test(p.key)).length, 7);
  w('organ', 2); w('vibF', 1); assert.equal(shown(a, 'vibF', d), 'C1: heavy, slow'); assert.equal(shown(a, 'perc1', d), null); w('speaker', 3); assert.equal(shown(a, 'speaker', d), 'Amp 2');
  const b = c2.objects[0], e = b.init(), x = (k, v) => writeParam(e, par(b, k), v);
  assert.equal(shown(b, 'speaker', e), 'Off'); x('speaker', 2); assert.equal(shown(b, 'speaker', e), 'JC'); assert.equal(shown(b, 'pU11', e), null); x('organ', 3); x('selP', 4); assert.equal(shown(b, 'pU11', e), null); assert.equal(shown(b, 'pU51', e), 'On'); assert.equal(shown(b, 'sub5', e), 'Sub'); assert.equal(shown(b, 'bass1', e), null); assert.equal(shown(b, 'syn1', e), null); assert.equal(shown(b, 'pluck', e), null);
  x('swGr5', 1); assert.match(shown(b, 'swGr5', e), /octave down/); assert.equal(shown(b, 'delayOnB', e), null); assert.equal(shown(b, 'delayOnP', e), 'Off'); x('tempo', 127); assert.equal(shown(b, 'tempo', e), '10.0'); assert.equal(D.get(e, D.F2.tempo), 16129);
});

test('messages: a controller on the manual\'s channel where the panel reaches the value, else the whole program', () => {
  for (const [def, F] of UNITS) {
    const o = def.objects[0], c = { channel: 14, data: {} }, d = o.init(), set = (k, v) => { writeParam(d, par(o, k), v); return o.sendParam(par(o, k), v, d, c); };
    assert.deepEqual(set('bU11', 5), [0xbe, 16, 80]); assert.deepEqual(set('bL12', 3), [0xbf, 17, 48]); assert.deepEqual(set('bass2', 8), [0xb0, 17, 127]); assert.ok(S.crcOk(set('bU21', 5))); assert.deepEqual(set('selBU', 1), [0xbe, 3, 64]); assert.deepEqual(set('bU21', 1), [0xbe, 16, 16]); assert.ok(S.crcOk(set('bU11', 1)));
    assert.deepEqual(set('tempo', 100), [0xbe, 77, 100]); assert.deepEqual(set('speaker', 1), [0xbe, 81, 43]); assert.deepEqual(set('organ', 1), [0xbe, 9, def === c1 ? 64 : 43]); assert.deepEqual(set('vL11', 8), [0xbf, 16, 127]);
    const back = o.receive([0xbf, 17, 127], d, c); assert.equal(D.get(back, F.vL12), 8); assert.equal(o.receive([0xb1, 17, 127], d, c), null); assert.equal(o.receive([0xbe, 1, 9], d, c), null);
  }
  const o = c2.objects[0], d = o.init(), set = (v) => { writeParam(d, par(o, 'rotary'), v); return o.sendParam(par(o, 'rotary'), v, d, ctx); };
  assert.deepEqual(set(0), [0xb0, 82, 0]); assert.deepEqual(set(5), [0xb0, 82, 64]); assert.deepEqual(set(2), [[0xb0, 82, 0], [0xb0, 82, 127]]); assert.deepEqual(set(6), [[0xb0, 82, 64], [0xb0, 82, 127]]);
  const sent = []; for (const a of c1.objects[0].actions.slice(1)) a.run({ ctx: { channel: 2 }, send: (m) => sent.push(m) }); assert.deepEqual(sent, [[0xb2, 82, 0], [0xb2, 82, 64], [0xb2, 82, 127]]); assert.equal(o.actions.length, 1);
});

test('dumps: length, checksum, what is not a program', () => {
  for (const [def, , data] of UNITS) {
    const o = def.objects[0], d = o.init(), all = o.sendAll.build(d), st = o.slots.store(0, 125, ctx, d); assert.ok([...all.slice(1, -1), ...st.slice(1, -1)].every((x) => x < 128)); assert.equal(all.length, def === c1 ? 137 : 352); assert.equal(st.length, def === c1 ? 137 : 354);
    assert.deepEqual(o.fromSyx([all]), d); assert.deepEqual(o.fromSyx([st]), d); assert.ok(def.recognise(all) && def.recognise(st)); const bad = all.slice(); bad[30] ^= 1; assert.ok(!def.recognise(bad)); assert.ok(!def.recognise(def === c1 ? c2.objects[0].sendAll.build(c2.objects[0].init()) : c1.objects[0].sendAll.build(c1.objects[0].init())));
    assert.match(def.describe(st), /program 126$/); assert.equal(def.sendQuestion([st, st]).text, 'This replaces 1 program in the unit\'s memory.'); assert.equal(def.sendQuestion([all]), null); assert.equal(def.libraryItems([st])[0].label, 'Program 126'); assert.equal(data.SIZE, d.length);
  }
  assert.ok(!c1.objects[0].nameField); assert.equal(c1.objects[0].name(c1.objects[0].init()), 'Tonewheel 888000000'); assert.equal(D.DATA2.nameOf(D.DATA2.withName(c2.objects[0].init(), '\u00c9t\u00e9 0123456789abcdef')), 'Ete 0123456789ab');
});

test('nothing but requests, programs and controllers is ever sent; of the service class only the version request', () => {
  for (const [def] of UNITS) {
    const o = def.objects[0], out = [...def.fullDump.map((s) => s.bytes()), ...def.requests.map((r) => r.bytes()), o.request(), o.sendAll.build(o.init()), o.slots.store(0, 3, ctx, o.init())];
    for (const m of out) { assert.equal(m[1], 0x33); assert.ok(S.crcOk(m)); assert.ok(m[4] === 7 ? m[6] === 0 : m[4] === 8 && m[6] >= 1 && m[6] <= 4, m.slice(0, 8).join()); }
    assert.equal(def.fullDump.length, 127);
  }
});

test('reading, storing and playing through the simulator; empty places', async () => {
  for (const [def, F, data] of UNITS) {
    const u = open(def), P = def.objects[0], d = data.withName(P.init(), 'Mine'); writeParam(d, par(P, 'drive'), 33);
    assert.equal(D.get(await u.api.request(P.request(), P.match, P.decode), F.drive), 30);
    u.api.send(P.slots.store(0, 125, {}, d)); assert.equal(await P.slots.fetchName(u.api, 0, 125), data.nameOf(d)); assert.deepEqual(await P.slots.fetch(u.api, 0, 125), d); assert.equal(await P.slots.fetchName(u.api, 0, 124), '(empty)'); await assert.rejects(P.slots.fetch(u.api, 0, 124), /125 is empty/);
    u.api.send(P.slots.recall(0, 125, u.api.ctx)); assert.deepEqual(u.sim.state.edit, d); assert.equal(P.slots.slotLabel(0, 0), '1');
    for (let n = 0; n < 124; n++) { const x = u.sim.state.program(n); assert.deepEqual(D.clean(F, x.slice()), x); }
  }
});

test('translators: exact between the same models, drawbars and effects across them', () => {
  for (const [def, F] of UNITS) {
    const P = def.objects[0], sim = def.simulate();
    for (let n = 0; n < 20; n++) { const d = sim.state.program(n), c = P.toCommon(d); assert.deepEqual(P.fromCommon(JSON.parse(JSON.stringify(c))).data, d); assert.equal(P.category(d), 'organ'); assert.ok(c.osc.length >= 5); }
    const other = def === c1 ? c2 : c1, d = other.simulate().state.program(1), c = other.objects[0].toCommon(d), r = P.fromCommon(c); assert.deepEqual(D.range(9).map((i) => D.get(r.data, F[`bU1${i + 1}`])), [8, 8, 8, 8, 0, 0, 0, 0, 0]);
    assert.equal(D.get(r.data, F.speaker), 1); assert.equal(D.get(r.data, F.vibBOnU), 1); assert.equal(D.get(r.data, F.vibB), D.get(d, (def === c1 ? D.F2 : D.F1).vibB)); assert.equal(D.get(r.data, F.wet), 21); assert.equal(r.report.dropped.length, 0, r.report.dropped.join());
  }
});
