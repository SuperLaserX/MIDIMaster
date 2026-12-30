// Jomox MoonWind and MoonWind Mk II editors (js/devices/defs/jomox-moonwind*.js): settings, messages, what must not go out, the
// demo unit and the translators. The checks against the units' own programs: jomox-moonwind-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import mk1 from '../js/devices/defs/jomox-moonwind.js';
import mk2 from '../js/devices/defs/jomox-moonwind-mk2.js';
import * as F from '../js/devices/defs/jomox-moonwind-format.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const DEFS = { mk1, mk2 }, eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const obj = (def, key) => def.objects.find((o) => o.key === key), par = (def, k, o = 'preset') => obj(def, o).params.find((p) => p.key === k);
const made = (def, name, v = {}) => { const d = obj(def, 'preset').init(); for (const [k, x] of Object.entries(v)) writeParam(d, par(def, k), x); return F.writeName(d, name); };
const flat = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m.flatMap(flat) : [m]);

function device(def, { panel = true } = {}) {
  const sim = def.simulate(), live = [], said = [], subs = new Set();
  const g = { objectData: {}, loadedKeys: new Set(), ctx: { channel: 0 }, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.ctx.loaded = g.loadedKeys;
  g.transport = { on: (_e, cb) => { subs.add(cb); if (panel) queueMicrotask(() => { for (const w of ['singles', 'seqs']) sim.panel(w).forEach((m) => [...subs].forEach((f) => f(m))); }); return () => subs.delete(cb); } };
  const api = { g, ctx: g.ctx, data: null, setData(d) { this.data = d; }, send: (m) => { for (const x of flat(m)) { live.push(x); sim.handle(x); } }, toast: (t) => said.push(t) };
  return { sim, g, api, live, said, st: def._test.stateOf(g) };
}

test('MoonWind: every setting reads back what is written and touches no other', () => {
  for (const def of Object.values(DEFS)) for (const o of def.objects) {
    const ps = o.params; assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    for (const p of ps) {
      const d = o.init(), before = ps.map((q) => readParam(d, q)), r = { ...paramRange(p), ...p.dynamic?.(d) }, steps = p.key.startsWith('t') && o.key === 'sequence';
      const cut = /^(fil|vca)\.|^nvol/.test(p.key) ? 31 : p.key === 'noise' ? 511 : p.key === 'preset' ? 31 : Infinity; // what MIDI can carry
      for (const v of p.options ? p.options.map(([x]) => x) : [r.min, Math.min(r.max, cut)]) { if (v > cut) continue; writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); if (p.parse && !p.options) assert.equal(p.parse(formatParam(p, v)), v, `${p.key} "${formatParam(p, v)}"`); }
      if (cut < Infinity) { writeParam(d, p, r.max); assert.ok(readParam(d, p) <= cut, `${p.key} stays within what can be sent`); }
      if (!steps || p.key.endsWith('s1')) ps.forEach((q, i) => { if (q !== p && !(p.key === 'last' && q.key === 'bars')) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
    }
    const groups = new Set(ps.map((p) => p.group)); assert.deepEqual(new Set(o.layout.map((l) => l.group)), groups);
    for (const p of ps) assert.ok(o.sections.some((s) => s.key === p.section), p.key);
  }
});

test('MoonWind: messages out and in, places, lengths, products', () => {
  for (const [k, def] of Object.entries(DEFS)) {
    const m = def._test.model, d = made(def, 'Name 123', { 'cut.l': 300, 'env.l': -20, noise: 200 }), raw = F.message(m, m.singles - 1, d), x = F.parse(m, raw);
    assert.equal(raw.length, 80); eq(x.data, d); assert.equal(x.n, m.singles - 1); assert.ok(def.recognise(raw)); assert.match(def.describe(raw), /preset \d+: Name 123/);
    const s = obj(def, 'sequence').init(), rs = F.message(m, 31, s); assert.equal(rs.length, 856); eq(F.parse(m, rs).data, s); assert.ok(F.parse(m, rs).seq);
    const other = DEFS[k === 'mk1' ? 'mk2' : 'mk1']; assert.ok(!other.recognise(raw)); assert.equal(other.neverSend(raw), null); assert.equal(def.neverSend(raw), null); assert.equal(def.neverSend(rs), null);
    assert.ok(def.neverSend(F.message(m, m.singles, d))); assert.ok(def.neverSend(F.message(m, 32, s))); assert.ok(def.neverSend(raw.slice(0, 40)), 'a short one would be stored');
    for (const b of [[0xf0, 0x31, 0x7f, m.product, 0x10, 0xf7], [0xf0, 0x31, 0x3f, m.product, 0x55, 0xf7]]) assert.ok(def.neverSend(Uint8Array.from(b)));
    assert.equal(def.neverSend([0xb0, 1, 2]), null); assert.match(def.sendQuestion([raw, rs]).text, /1 preset and 1 sequence/); assert.equal(def.sendQuestion([[0xb0, 1, 2]]), null);
    const items = def.libraryItems([raw, rs]); assert.deepEqual(items.map((i) => i.object), ['preset', 'sequence']); eq(items[0].data, d);
    assert.equal(def.gapAfter(raw), 500); assert.equal(def.gapAfter([0xb0, 14, 3]), 0);
  }
});

test('MoonWind Mk II: what its messages cannot carry is said, limited and not sent', () => {
  const m = F.MODELS.mk2, d = made(mk2, 'Cut'), S = obj(mk2, 'preset');
  F.setWord(d, 8, 64 | 100 << 8); F.setWord(d, 20, 3 | 700 << 4); // as the unit holds them
  const got = F.parse(m, F.message(m, 3, d)).data;
  assert.equal(formatParam(par(mk2, 'fil.a'), readParam(got, par(mk2, 'fil.a'))), '36 or 100');
  assert.deepEqual(F.broken(m, got), ['FIL attack', 'Noise']); assert.ok(mk2.neverSend(F.message(m, 3, d)));
  assert.match(S.slots.storeQuestion(0, 3, {}, got), /FIL attack, Noise/);
  const x = device(mk2), out = F.parse(m, S.slots.store(0, 3, x.g.ctx, got)); assert.deepEqual(F.broken(m, out.data), []); assert.equal(readParam(out.data, par(mk2, 'fil.a')), 31); assert.equal(out.data[16], 64);
  assert.deepEqual(F.broken(F.MODELS.mk1, got), []);
});

test('MoonWind Mk II: a backup is not exact, and every place that saves, stores or puts back says so', async () => {
  const S = obj(mk2, 'preset'), Q = obj(mk2, 'sequence'), says = /sends some values only in part, so a backup is not exact/, first = (t) => t.match(/^[\s\S]{20,170}?[.!?](?=\s)/)[0];
  for (const t of [S.slots.note, Q.slots.note]) assert.match(first(t), says, 'in the visible sentence');
  assert.match(mk2.panelDump.text, says); assert.match(mk2.sendQuestion([F.message(F.MODELS.mk2, 0, S.init())]).text, says);
  assert.match(S.slots.storeQuestion(0, 1, {}, S.init()), says); assert.match(S.slots.storeQuestion(0, 1, {}, S.init()), /If this came from a dump/);
  const x = device(mk2), d = await S.slots.fetch(x.api, 0, 2), ask = () => S.slots.storeQuestion(0, 5, x.g.ctx, d);
  assert.match(ask(), /read from the unit.*can change: FIL envelope, VCA envelope, noise volume, noise, CV1 amount, .*CV6 target\./);
  for (const k of ['a', 'd', 's', 'r']) writeParam(d, par(mk2, `fil.${k}`), readParam(d, par(mk2, `fil.${k}`)) ? 0 : 9);
  assert.ok(!ask().includes('FIL envelope')); assert.match(ask(), /change: VCA envelope/); // (what the person has set here is exact)
  const own = made(mk2, 'My own'); assert.ok(!S.slots.storeQuestion(0, 5, x.g.ctx, own).includes('was read'));
  x.api.send(S.slots.store(0, 9, x.g.ctx, own)); assert.match(S.slots.storeQuestion(0, 5, x.g.ctx, own), /If this came/); // (stored from here, not read)
  const s = await Q.slots.fetch(x.api, 0, 0); assert.match(Q.slots.storeQuestion(0, 3, x.g.ctx, s), /can change: linked preset\./);
  writeParam(s, par(mk2, 'preset', 'sequence'), readParam(s, par(mk2, 'preset', 'sequence')) + 1); assert.ok(!/can change/.test(Q.slots.storeQuestion(0, 3, x.g.ctx, s)));
  for (const t of [obj(mk1, 'preset').slots.note ?? '', obj(mk1, 'sequence').slots.note, mk1.panelDump.text, obj(mk1, 'preset').slots.storeQuestion(0, 1, {}, obj(mk1, 'preset').init())]) assert.ok(!/in part/.test(t));
});

test('MoonWind: controllers go out only where they clear nothing', () => {
  const send = (def, k, v, more = {}) => { const p = par(def, k), d = made(def, 'x', { [k]: v, ...more }); return flat(p.send(readParam(d, p), { channel: 2 }, d)); };
  assert.deepEqual(send(mk1, 'cut.l', 300), [[0xb2, 16, 2], [0xb2, 17, 44]]); assert.deepEqual(send(mk1, 'q.l', 300), [[0xb2, 1, 75]]); assert.deepEqual(send(mk2, 'q.r', 300), [[0xb2, 24, 75]]);
  assert.deepEqual(send(mk1, 'env.l', -5), [[0xb2, 106, 0], [0xb2, 107, 122]]); assert.deepEqual(send(mk2, 'env.r', 127), [[0xb2, 108, 1], [0xb2, 109, 126]]);
  assert.deepEqual(send(mk1, 'fx', 4), [[0xb2, 110, 4]]); assert.deepEqual(send(mk1, 'fx', 4, { noise: 1 }), []);
  assert.deepEqual(send(mk2, 'routing', 2), [[0xb2, 117, 2]]); assert.deepEqual(send(mk2, 'routing', 2, { nvol: 3 }), []);
  assert.deepEqual(send(mk2, 'rate.l', 20, { 'vca.a': 1 }), []); assert.deepEqual(send(mk2, 'shape.r', 1, { 'cv4.amt': 9 }), []); assert.deepEqual(send(mk1, 'rate.l', 130), []);
  for (const def of [mk1, mk2]) assert.equal(par(def, 'offset').send, undefined);
});

test('MoonWind: read all, choose, edit and store with the demo unit', async () => {
  for (const def of Object.values(DEFS)) {
    const x = device(def), S = obj(def, 'preset'), Q = obj(def, 'sequence'), names = [];
    await S.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 128); assert.equal(names[1], 'SlowWave');
    const d = await S.slots.fetch(x.api, 0, 2); eq(d, x.sim.state.singles[2]); assert.equal(x.sim.state.number, 2);
    const p = par(def, 'cut.l'); writeParam(d, p, 401); x.api.send(p.send(401, x.g.ctx, d)); eq(x.sim.state.edit, d);
    F.writeName(d, 'Changed'); x.api.send(S.slots.store(1, 7, x.g.ctx, d)); eq(x.sim.state.singles[135], d); assert.equal(S.slots.names(1, x.g.ctx)[7], 'Changed');
    const s = await Q.slots.fetch(x.api, 0, 0); assert.ok(Q.slots.slotLabel(0, 0)); writeParam(s, par(def, 't5s64', 'sequence'), 99); x.api.send(Q.slots.store(0, 31, x.g.ctx, s)); eq(x.sim.state.seqs[31], s);
    await assert.rejects(async () => { const y = device(def); await Q.slots.fetch(y.api, 0, 31); }, /never sends sequence 31/);
    const all = def._test.live(d, x.g.ctx); assert.ok(all.length > 15); x.api.send(all);
  }
  assert.match(obj(mk1, 'sequence').note, /own sound/); assert.equal(par(mk2, 's.fx', 'sequence'), undefined);
});

test('MoonWind: controllers from the unit move the editor', () => {
  const S = obj(mk2, 'preset'), ctx = { channel: 0 }, d = S.receive([0xb0, 22, 50], S.init(), ctx); assert.equal(readParam(d, par(mk2, 'q.l')), 200);
  assert.equal(S.receive([0xb1, 22, 50], S.init(), ctx), null); assert.equal(S.receive([0xb0, 119, 50], S.init(), ctx), null);
  const n = made(mk2, 'x', { nvol: 9 }); assert.equal(readParam(S.receive([0xb0, 117, 3], n, ctx), par(mk2, 'nvol')), 9, 'only the unit that receives it clears the rest');
});

test('MoonWind: the bars of a sequence stay within 64 steps', () => {
  const d = obj(mk1, 'sequence').init(), set = (k, v) => writeParam(d, par(mk1, k, 'sequence'), v), get = (k) => readParam(d, par(mk1, k, 'sequence'));
  set('bars', 4); set('last', 31); assert.equal(get('bars'), 2); set('last', 7); assert.equal(par(mk1, 'bars', 'sequence').dynamic(d).max, 8);
});

test('MoonWind: translators', () => {
  for (const def of [mk1, mk2]) {
    const S = obj(def, 'preset'), d = made(def, 'Mine', { 'cut.l': 100, fx: 8, p1: 60, fb: 30, 'wave.l': 3 }), c = S.toCommon(d);
    assert.equal(c.kind, 'effect'); assert.equal(c.effects.delay.type, 'Stereo Delay'); eq(S.fromCommon(c, S.init()).data, d);
    const to = def === mk1 ? mk2 : mk1, r = obj(to, 'preset').fromCommon(c), v = (k) => readParam(r.data, par(to, k)); assert.equal(v('cut.l'), 100); assert.equal(v('fx'), 8); assert.equal(v('fb'), def === mk1 ? 15 : 60); assert.equal(F.readName(r.data), 'Mine');
    const f = S.fromCommon({ kind: 'patch', name: 'Other sound', filter: { type: 'bpf', cutoff: 0.5, resonance: 1 }, effects: { reverb: { type: 'Hall', time: 0.5 } }, osc: [{ wave: 'saw' }] });
    assert.equal(readParam(f.data, par(def, 'shape.r')), 2); assert.equal(readParam(f.data, par(def, 'fx')), 6); assert.ok(f.report.dropped.some((t) => /oscillators/.test(t)));
    const Q = obj(def, 'sequence'), q = def.simulate().state.seqs[0]; eq(Q.fromCommon(Q.toCommon(q)).data, q); assert.equal(Q.fromCommon({}).data.length, F.SEQ);
  }
});
