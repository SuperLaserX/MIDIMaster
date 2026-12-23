// Korg NS5R: messages, records, the demo unit, pages, files. The unit's own system: korg-ns5r-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-ns5r.js';
import x5dr from '../js/devices/defs/korg-x5dr.js';
import * as X from '../js/devices/defs/korg-ns5r-codec.js';
import * as P from '../js/devices/defs/korg-ns5r-params.js';
import * as I from '../js/devices/defs/korg-ns5r-init.js';
import { MULTISOUNDS, DRUM_SOUNDS, KITS, BANKS, EFFECT_NAMES } from '../js/devices/defs/korg-ns5r-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const { M, FN, MODE, SIZE, MULTI } = X;
const obj = (k) => def.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const ctx = { deviceId: 0, channel: 0, names: {} };

function demo() {
  Object.assign(def._unit, { mode: null, part: 0, holds: null, at: { program: [0, 0, 0], combi: [89, 0, 0], kit: [61, 0, 0] }, api: null, kits: null, from: null, said: -1e9 });
  const sim = def.simulate(); const back = []; const sent = [];
  const one = (raw) => { sent.push(X.parse(raw)); def.gapAfter(Uint8Array.from(raw)); const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const send = (o) => list(o).forEach(one);
  const objectData = {}; const loadedKeys = new Set();
  const g = { ctx, objectData, loadedKeys, setObjectData: (k, d) => { objectData[k] = d; }, client: { request: async (q, { match }) => { const r = one(q).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, st: sim.state, back, sent, send, api: { g, ctx, send, setData: () => {} } };
}
const DATA = { program: (s) => s.program, combi: (s) => s.combi, kit: (s) => s.kit, effect: (s) => s.multi.slice(MULTI.effect, MULTI.kits), multi: (s) => s.multi, global: (s) => s.global };
/** The values of a parameter as its page shows it; null: not shown. */
function valuesOf(p, d, all) {
  const v = { ...p, ...p.dynamic?.(d, ctx) };
  if (v.hidden || v.readOnly || p.name) return null;
  if (v.options) { const o = v.options.map(([x]) => x); return all ? o : [o[0], o.at(-1)]; }
  const { min, max } = paramRange(v);
  return all && max - min < 600 ? P.list(max - min + 1, (i) => min + i) : [min, max];
}
/** Every value goes out as a change that the demo unit takes; its record is compared after each. */
async function sweep(kind, { all = true, set, only = () => true, limit = SIZE[kind] } = {}) {
  const { st, api, send, back } = demo();
  const o = obj(kind);
  const d = Uint8Array.from(await (kind === 'combi' ? o.slots.fetch(api, P.bankAt('CmbU'), 0) : kind === 'kit' ? o.slots.fetch(api, 0, 0) : o.fetch(api)));
  if (set) { set(d); send(o.sendAll.build(d, ctx)); }
  let params = 0; let n = 0;
  for (const p of o.params.filter(only)) {
    const values = valuesOf(p, d, all);
    if (!values) continue;
    params++;
    for (const v of values) { if (!writeShown(d, p, v, ctx)) continue; assert.equal(readParam(d, p), v, `${p.key} takes ${v}`); send(o.sendParam(p, v, d, ctx)); n++; const got = DATA[kind](st); if (limit < 2000 || got[p.offset] !== d[p.offset]) same(got.slice(0, limit), d.slice(0, limit), `${kind} ${p.key} ${v}`); }
  }
  same(DATA[kind](st).slice(0, limit), d.slice(0, limit), kind);
  assert.deepEqual(back.filter((r) => r.fn === FN.reply && r.code), [], 'nothing refused');
  assert.ok(n > params, `${n} values`);
  return params;
}

test('identity and names', () => {
  const [id] = def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7]);
  assert.equal(def.identity(id), true); assert.equal(x5dr.identity(id), false);
  assert.deepEqual([MULTISOUNDS.length, DRUM_SOUNDS.length, KITS.length, BANKS.length, EFFECT_NAMES.length], [528, 286, 39, 80, 7]);
  const other = M.request(0, FN.program);
  assert.ok(def.recognise(other) && !x5dr.recognise(other));
  assert.ok(def.isRequest(other) && !def.isRequest(M.dump(0, FN.program, I.initProgram())));
});

test('dumps: packed with a check sum; a wrong one is refused', () => {
  for (const [k, init] of [['program', I.initProgram], ['combi', I.initCombi], ['kit', I.initKit], ['effect', I.initEffect], ['multi', I.initMulti], ['global', I.initGlobal]]) {
    const d = init(); assert.equal(d.length, SIZE[k], k);
    const raw = obj(k).toSyx(d, ctx); same(obj(k).fromSyx([raw]), d, k);
    const bad = Uint8Array.from(raw); bad[8] ^= 1; assert.equal(X.dataOf(X.parse(bad), FN[k]), null);
    assert.equal(def.simulate().handle(bad)[0][5], X.REPLY.sum);
  }
  assert.deepEqual([M.param(3, [1, 0], 300), M.param(0, [0, 2], -1)].map((r) => X.parse(r)).map((m) => [m.ch, m.no, m.value]), [[3, [1, 0], 300], [0, [0, 2], -1]]);
});

test('every bit of the records has a parameter, each key once', () => {
  for (const o of def.objects) {
    const seen = new Uint8Array(o.size);
    for (const p of o.params) for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] |= p.bits ? (2 ** p.bits - 1) << (p.shift || 0) : 255;
    // the second byte of a bank, and the ninth of the seven values of an effect: set with the first
    const partners = { program: [12], combi: [11, ...P.list(8, (t) => P.timbreAt(t) + 1)], multi: [...P.list(32, (n) => P.partAt(n) + 1), MULTI.common + 6] }[o.key] ?? [];
    const left = Array.from(seen).flatMap((x, i) => (x === 255 || partners.includes(i) ? [] : [i]));
    // of the seven values of an effect in eight bytes, the second half of the long delay times
    const fx = { effect: 0, multi: MULTI.effect }[o.key];
    assert.deepEqual(left, fx === undefined ? [] : [fx + 24, fx + 34], o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
});

test('every value goes out as a change', async () => {
  assert.equal(await sweep('program', { set: (d) => { d[10] = 1; }, only: (p) => p.key !== 'mode' }), 168);
  assert.equal(await sweep('program', { only: (p) => p.key === 'mode' }), 1);
  assert.equal(await sweep('program', { set: (d) => { d[10] = 2; }, only: (p) => p.key === 'o1p0' }), 1);
  assert.equal(await sweep('combi'), 146);
  assert.equal(await sweep('kit', { all: false }), 97 * 15);
  assert.equal(await sweep('global'), 19);
  // parts, master, effect; a new kit on a part starts its modify kit again
  assert.equal(await sweep('multi', { all: false, only: (p) => !p.sound && !p.loads }), 32 * 102 + 148 + 5432 + 27);
  assert.equal(await sweep('multi', { only: (p) => p.sound && p.part < 2, limit: MULTI.common }), 6);
  assert.equal(await sweep('multi', { only: (p) => p.part === 0 && !p.sound }), 102);
});

test('every effect type: each of its values', async () => {
  const { st, api, send } = demo();
  const o = obj('effect'); const d = Uint8Array.from(await o.fetch(api));
  let n = 0;
  for (const e of [1, 2]) for (let t = 0; t < P.EFFECT_TYPES.length; t++) {
    const type = o.params.find((p) => p.key === `fx${e}type`);
    writeShown(d, o.params.find((p) => p.key === `fx${3 - e}type`), 0, ctx); writeShown(d, type, t, ctx); send(o.sendParam(type, t, d, ctx));
    for (const p of o.params.filter((x) => x.key.startsWith(`fx${e}`) && x !== type)) for (const v of valuesOf(p, d, true) ?? []) { if (!writeShown(d, p, v, ctx)) continue; send(o.sendParam(p, v, d, ctx)); n++; same(DATA.effect(st), d, `type ${t} ${p.key} ${v}`); }
  }
  assert.ok(n > 30000, `${n}`);
});

test('the first change goes to the edit mode with the whole record, later ones alone', async () => {
  const { api, st, sent, send } = demo();
  const o = obj('program'); const p = o.params.find((x) => x.key === 'o1p3'); const d = Uint8Array.from(await o.fetch(api));
  st.mode = MODE.multi; def._unit.mode = MODE.multi; sent.length = 0;
  writeShown(d, p, 5, ctx); send(o.sendParam(p, 5, d, ctx));
  assert.deepEqual(sent.map((m) => m.fn), [FN.mode, FN.param, FN.mode, FN.program]); same(st.program, d);
  sent.length = 0; writeShown(d, p, 6, ctx); send(o.sendParam(p, 6, d, ctx)); assert.deepEqual(sent.map((m) => m.fn), [FN.param]); same(st.program, d);
  // a combination takes the same part to another kind of sound, first its mode, then the three bytes
  sent.length = 0; send(obj('combi').sendAll.build(I.initCombi(), ctx));
  assert.deepEqual(sent.map((m) => [m.fn, m.at?.[2]]), [[FN.mode, undefined], [FN.param, undefined], [FN.address, 0x23], [FN.address, 10], [FN.address, 0], [FN.address, 1], [FN.address, 2], [FN.mode, undefined], [FN.combi, undefined]]);
  same(st.combi, I.initCombi());
});

test('pages that read at the same time wait for each other', async () => {
  const { api, st, back } = demo();
  const [p, e, m, q] = await Promise.all([obj('program').fetch(api), obj('effect').fetch(api), obj('multi').fetch(api), obj('combi').slots.fetch(api, P.bankAt('CmbU'), 4)]);
  same(p, st.program); same(e, DATA.effect(st)); assert.equal(m.length, SIZE.multi); same(q, st.combis[4]);
  assert.ok(!back.some((r) => r.fn === FN.reply && r.code));
});

test('open and store in every bank', async () => {
  const { api, st, send, back } = demo();
  for (const [k, lists] of [['program', st.programs], ['combi', st.combis], ['kit', st.kits], ['effect', st.effects], ['multi', st.multis]]) {
    const s = obj(k).slots; const own = k === 'kit' || k === 'multi' ? 0 : s.banks.map(([b]) => b).find((b) => s.writable(b));
    const i = k === 'kit' ? 1 : 3;
    const d = Uint8Array.from(await s.fetch(api, own, i)); same(d, lists[i], `${k} read`);
    d[0] = d[0] === 65 ? 66 : 65; send(s.store(own, i, ctx, d)); same(lists[i], d, `${k} stored`);
    if (s.scanBank) { const seen = []; await s.scanBank(api, own, (n, t) => { seen[n] = t; }); assert.equal(seen.length, 128); assert.equal(seen[3], X.text(d, 0, k === 'effect' ? 8 : 10)); }
  }
  const fx = obj('effect').slots; await obj('effect').fetch(api); send(fx.recall(7, 9, ctx)); assert.equal(st.mode, MODE.effect); same(DATA.effect(st), st.effects[9], 'effect played');
  // all program banks and all kits can be opened
  for (const [b] of obj('program').slots.banks) { const l = obj('program').slots.names(b); const i = l ? l.findIndex((x) => x !== '-') : 0; assert.equal((await obj('program').slots.fetch(api, b, i)).length, SIZE.program); }
  for (let i = 0; i < P.USER_KITS; i++) await obj('kit').slots.fetch(api, 1, i);
  assert.ok(!back.some((r) => r.fn === FN.reply && r.code), 'nothing refused');
  st.global[3] = 1; await assert.rejects(() => obj('program').slots.fetch(api, P.bankAt('PrgU'), 0), /memory protect/);
});

test('part sound: a kit takes the part to a drum mode and back', () => {
  const o = obj('multi'); const d = I.initMulti(); const p = (l) => o.params.find((x) => x.part === 2 && x.label === l);
  writeShown(d, p('Bank'), P.bankAt('kDrm'), ctx); assert.equal(readParam(d, p('Part Mode')), 1);
  writeShown(d, p('Part Mode'), 3, ctx); assert.equal(P.bankOf(d[P.partAt(2)], d[P.partAt(2) + 1]), P.bankAt('kDrm'));
  writeShown(d, p('Bank'), P.bankAt('GM-a'), ctx); assert.equal(readParam(d, p('Part Mode')), 0);
  writeShown(d, p('Part Mode'), 1, ctx); assert.deepEqual([...d.slice(P.partAt(2), P.partAt(2) + 3)], P.GM_KIT);
});

test('the effect page and the multi show the same effect', async () => {
  const { api, send } = demo();
  const fx = Uint8Array.from(await obj('effect').fetch(api)); const mu = Uint8Array.from(await obj('multi').fetch(api));
  Object.assign(api.g.objectData, { effect: fx, multi: mu }); api.g.loadedKeys.add('effect'); api.g.loadedKeys.add('multi');
  const p = obj('effect').params.find((x) => x.key === 'fx1on'); writeShown(fx, p, 1 - readParam(fx, p), ctx); send(obj('effect').sendParam(p, 0, fx, ctx)); same(mu.slice(MULTI.effect, MULTI.kits), fx);
  const q = obj('multi').params.find((x) => x.key === 'fx2on'); writeShown(mu, q, 1 - readParam(mu, q), ctx); send(obj('multi').sendParam(q, 0, mu, ctx)); same(fx, mu.slice(MULTI.effect, MULTI.kits));
});

test('names: a text box; the record goes with it', () => {
  demo();
  for (const k of ['program', 'combi', 'effect']) {
    const o = obj(k); const d = o.init(); const before = Uint8Array.from(d);
    assert.equal(o.nameField.length, k === 'effect' ? 8 : 10); o.nameField.set(d, 'My Name'); assert.equal(o.name(d), 'My Name');
    const out = o.nameField.send(d, ctx, before); same(X.dataOf(X.parse(out.at(-1)), FN[k]), d);
  }
});

test('complete dump and library', () => {
  const { sim, st, send } = demo();
  const answers = def.fullDump.map((s) => { assert.ok(s.entry, s.label); const r = list(s.bytes(ctx)).map((b) => sim.handle(b)).at(-1); assert.ok(r && s.accept(r[0]), s.label); return Uint8Array.from(r[0]); });
  const items = def.libraryItems(answers);
  assert.equal(items.length, 1 + 129 + 129 + 3 + 129 + 5 + 1);
  for (const [label, l, n] of [['Program U 008', 'programs', 7], ['Combination U 128', 'combis', 127], ['User Kit 2', 'kits', 1], ['Effect H:003', 'effects', 2], ['Multi 4', 'multis', 3]]) {
    const it = items.find((x) => x.label === label); assert.ok(it, label); st[l][n] = new Uint8Array(st[l][n].length); send(it.msgs); same(st[l][n], it.data, label);
  }
  for (const k of ['program', 'combi', 'kit', 'effect', 'multi', 'global']) { st.mode = MODE.effect; const d = obj(k).init(); const [it] = def.libraryItems([obj(k).toSyx(d, ctx)]); send(it.msgs); same(DATA[k](st), d, `${k} alone`); }
  for (const a of answers) assert.ok(def.describe(a));
  const w = def.awaitOnSend(M.store(0, 'program', 1)); assert.ok(w.ok(X.frame(0, FN.reply, 0, 0x41)) && !w.ok(X.frame(0, FN.reply, 2, 0x41)) && !w.answer(X.frame(0, FN.reply, 0, 0)));
  assert.ok(def.awaitOnSend(M.dump(0, FN.parts, st.multi.slice(0, MULTI.common))).ok(X.frame(0, FN.reply, 0, FN.multi)));
  assert.ok(def.gapAfter(M.store(0, 'program', 1)) >= 350);
});

test('Head Library: every sound back exactly; from other instruments', () => {
  const { st } = demo();
  const kinds = { program: st.programs, combi: st.combis, kit: st.kits, effect: st.effects, multi: st.multis };
  for (const [k, all] of Object.entries(kinds)) for (const d of all) {
    const c = obj(k).toCommon(d); same(obj(k).fromCommon(c).data, d, k);
    const bare = structuredClone(c); delete bare.extra; const r = obj(k).fromCommon(bare); assert.equal(r.data.length, SIZE[k]); assert.ok(r.report.mapped.length, k);
  }
  // without its own record: waves, filter, envelopes, zones, drums and effects come back
  const bare = (k, d) => { const c = structuredClone(obj(k).toCommon(d)); delete c.extra; return obj(k).fromCommon(c).data; };
  const p = st.programs[1]; const b = bare('program', p);
  for (const n of [0, 1, 3, 5, 29, 35, 41, 47, 62, 68, 69]) for (const o of [0, 72]) assert.ok(Math.abs(b[P.OSC + o + n] - p[P.OSC + o + n]) <= 1, `byte ${n}: ${b[P.OSC + o + n]} ${p[P.OSC + o + n]}`);
  const k = bare('kit', st.kits[0]); for (let n = 12; n <= 108; n++) if (st.kits[0][P.drumAt(n) + 4] && st.kits[0][P.drumAt(n) + 6] & 1) same(k.slice(P.drumAt(n), P.drumAt(n) + 2), st.kits[0].slice(P.drumAt(n), P.drumAt(n) + 2), `key ${n}`);
  const e = I.initEffect(); P.setType(e, P.FX, 0, 5); P.setType(e, P.FX, 1, 20); const f = bare('effect', e);
  const kindsOf = (x) => Object.keys(obj('effect').toCommon(x).effects).sort(); assert.deepEqual(kindsOf(f), kindsOf(e));
  for (const o of ['program', 'combi', 'kit']) { const s = x5dr.objects.find((x) => x.key === o); if (s) { const c = s.toCommon(s.init()); assert.equal(obj(o).fromCommon(c).data.length, SIZE[o]); assert.equal(s.fromCommon(obj(o).toCommon(obj(o).init())).data.length, s.size); } }
});
