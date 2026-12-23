// Boss SY-300: parameters, the chain, control assignments, messages, the editor against a demo unit, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/boss-sy300.js';
import * as P from '../js/devices/defs/boss-sy300-params.js';
import * as D from '../js/devices/defs/boss-sy300-data.js';
import { toCommon, fromCommon, nameOf } from '../js/devices/defs/boss-sy300-translate.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, names: {} };
const byKey = (o) => Object.fromEntries(obj(o).params.map((p) => [p.key, p]));
const get = (p, d) => (p.get ? p.get(d) : readParam(d, p));
const set = (p, d, v) => (p.set ? p.set(d, v) : writeParam(d, p, v));
const list = (m) => (m[0] === 0xf0 ? [m] : m);
/** An editor's api on a demo unit. */
function bench() {
  const sim = def.simulate(), sent = [], c = { ...ctx };
  const client = {
    send: async (b) => { sent.push(b); sim.handle(b); },
    request: async (b, o) => { const r = sim.handle(b).map((raw) => ({ raw })).filter((x) => o.collect(x, x.raw)); if (!r.length) throw new Error('timeout'); return { messages: r }; },
  };
  return { sim, sent, api: { g: { client, ctx: c }, ctx: c, refresh() {}, toast() {} } };
}

test('every parameter holds and shows its whole range, and keys are unique', () => {
  for (const o of def.objects) {
    const keys = new Set(), d = o.init(ctx);
    assert.equal(d.length, o.size, o.key);
    assert.ok(d.every((b) => b < 128), 'SysEx bytes');
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
      if (p.get) continue;
      for (const v of [p.min, p.max, p.default]) {
        const e = Uint8Array.from(d); writeParam(e, p, v);
        assert.equal(readParam(e, p), v, p.key);
        assert.ok(e.every((b) => b < 128), p.key);
        if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} ${v}`);
        else if (p.format) { assert.ok(p.format(v), p.key); if (p.parse) assert.equal(p.format(p.parse(p.format(v))), p.format(v), p.key); }
      }
    }
  }
});

test('the patch covers every byte but the reserved ones', () => {
  for (const [k, L] of [['patch', P.PATCH], ['system', P.SYSTEM]]) {
    const used = new Uint8Array(L.size);
    for (const p of obj(k).params) for (let i = 0; i < (p.offset === P.PATCH.parts[2].offset && k === 'patch' ? 12 : p.nibbles || 1); i++) used[p.offset + i] = 1;
    const left = [];
    L.parts.forEach((b, n) => {
      for (let i = 0, s = -1; i <= b.size; i++) {
        const free = i < b.size && !used[b.offset + i];
        if (free && s < 0) s = i;
        if (!free && s >= 0) { left.push(`${n}:${s}${i - 1 > s ? `-${i - 1}` : ''}`); s = -1; }
      }
    });
    assert.equal(left.join(' '), LEFT[k], k);
  }
});
const LEFT = { // the reserved bytes: 0-0 in the unit's own tables
  patch: '0:43-50 1:663-665 1:714-719 1:723-725 1:786-791 1:918-959 3:6-13 4:22 4:65-72 5:22 5:65-72 6:22 6:65-72 7:218-225 8:218-225 9:218-225 10:218-225',
  system: '0:15 0:43-44 0:107-114 1:666-668 1:717-722 1:726-728 1:789-794 1:963-1004',
};

test('a parameter goes to its own address', () => {
  const p = byKey('patch'), d = obj('patch').init(ctx);
  const at = (q) => list(q.send(0, ctx, d)).map((m) => { const x = parseDt1(Uint8Array.from(m), P.MODEL); assert.ok(x.ok); return [x.addr.map((b) => b.toString(16)).join(' '), x.data.length]; });
  assert.deepEqual(at(p.com_17), [['20 0 0 11', 2]]);
  assert.deepEqual(at(p.osc2_1), [['20 0 28 1', 1]]);
  assert.deepEqual(at(p.fx4_1), [['20 0 50 1', 1]]);
  assert.deepEqual(at(p.chain_1), [['20 0 10 0', 12]]);
  assert.equal(at(p.ctl11_preset)[1][0], '30 0 10 0');
  assert.equal(at(p.ctl23_preset)[1][0], '30 0 10 8');
});

test('the chain always holds seven steps and each block once', () => {
  const p = byKey('patch'), d = obj('patch').init(ctx);
  assert.ok(P.validChain(d));
  for (let n = 0; n < 400; n++) {
    const id = 1 + (n * 7) % 5, v = (n * 5) % 8;
    p[`chain_${id}`].set(d, v);
    assert.equal(p[`chain_${id}`].get(d), v);
    const o = p[`order_${id}`], dyn = o.dynamic(d);
    if (!dyn.hidden) { o.set(d, dyn.options.length); assert.equal(o.get(d), dyn.options.length); }
    assert.ok(P.validChain(d));
  }
});

test('only the settings of the chosen effect and of its delay type show', () => {
  const p = byKey('patch'), ps = obj('patch').params, d = obj('patch').init(ctx);
  const shown = () => ps.filter((q) => q.section === 'fx1' && !q.dynamic?.(d, ctx)?.hidden).map((q) => q.label);
  set(p.fx1_1, d, D.FX_TYPES.indexOf('Delay'));
  const kind = ps.find((q) => q.section === 'fx1' && q.key === 'fx1_65');
  writeParam(d, kind, 0); const single = shown();
  writeParam(d, kind, 3); const dual = shown();
  assert.ok(single.includes('Delay time') && !dual.includes('Delay time'));
  assert.ok(dual.some((l) => /^D1/.test(l)) && !single.some((l) => /^D1/.test(l)));
  for (let t = 0; t < 21; t++) { set(p.fx1_1, d, t); assert.ok(shown().length > 2 && shown().length < 26, D.FX_TYPES[t]); }
});

test('assignments: presets, targets with their own range, no functions on the wave pedal', () => {
  const p = byKey('patch'), d = obj('patch').init(ctx), hid = (k) => !!p[k].dynamic?.(d, ctx)?.hidden;
  p.ctl11_mode.set(d, 0);
  assert.ok(!hid('ctl11_preset') && hid('ctl11_targett') && hid('ctl11_min'));
  p.ctl11_preset.set(d, 11);
  assert.equal(readParam(d, { ...p.ctl11_targett, nibbles: 3 }), 997);
  assert.equal(readParam(d, p.ctl11_src), 0);
  p.ctl11_mode.set(d, 1); assert.ok(!hid('ctl11_min'));
  p.ctl11_mode.set(d, 0); assert.equal(p.ctl11_preset.get(d), 11, 'a preset function stays');
  p.ctl11_mode.set(d, 1); p.ctl11_targett.set(d, 5); p.ctl11_mode.set(d, 0); assert.equal(p.ctl11_preset.get(d), 0, 'another target gives way to OSC1');
  p.ctl11_mode.set(d, 1);
  let n = 0;
  for (const [t, x] of P.TARGETS) {
    p.ctl11_targett.set(d, t);
    assert.equal(p.ctl11_targett.get(d), t);
    assert.deepEqual([readParam(d, p.ctl11_min), readParam(d, p.ctl11_max)], [x.row[2], x.row[3]]);
    assert.ok(p.ctl11_targett.dynamic(d, ctx).options.some(([v]) => v === t)); n++;
  }
  assert.equal(n, 1030);
  p.ctl11_targett.set(d, P.PATCH_SELECT); assert.ok(!hid('ctl11_patch'));
  const wave = obj('patch').params.find((q) => q.section === 'wave' && q.key.endsWith('targett'));
  assert.ok(wave.options.every(([t]) => t <= P.LAST_PARAMETER));
  assert.ok(obj('system').params.filter((q) => /^knob/.test(q.key) && q.key.endsWith('t')).every((q) => q.options.every(([t]) => t <= P.LAST_PARAMETER)));
});

test('the editor reads, selects, stores and edits a demo unit', async () => {
  const { sim, api, sent } = bench(), o = obj('patch');
  const d = await o.fetch(api);
  assert.equal(nameOf(d), 'DEMO PATCH 1');
  assert.equal(nameOf(await o.slots.fetch(api, 0, 41)), 'DEMO PATCH 42');
  assert.equal(nameOf(await o.slots.fetch(api, 1, 3)), D.PRESET_NAMES[3]);
  const e = o.nameField.set(Uint8Array.from(d), 'My sound'), p = byKey('patch');
  for (const m of o.slots.store(0, 98, ctx, e)) { assert.ok(m.length <= 254); sim.handle(Uint8Array.from(m)); }
  assert.deepEqual(await o.slots.fetch(api, 0, 98), Uint8Array.from(e));
  assert.equal(o.slots.store(0, 98, ctx, e).filter((m) => def.gapAfter(m)).length, 1);
  assert.equal(o.sendAll.build(e, ctx).filter((m) => def.gapAfter(m)).length, 0);
  for (const q of [p.com_16, p.osc1_1, p.fx2_1, p.chain_3, p.ctl12_preset]) {
    const last = q.options ? q.options.at(-1)[0] : q.max;
    set(q, d, last); for (const m of list(q.send(last, ctx, d))) sim.handle(Uint8Array.from(m));
  }
  const back = await o.fetch(api); d.set(back.slice(0, 16)); assert.deepEqual(back, d);
  const s = await obj('system').fetch(api); assert.deepEqual(s, obj('system').init(ctx));
  assert.equal((await obj('utility').fetch(api)).length, 18);
  await o.actions[0].run(api); assert.deepEqual(Array.from(sent.at(-1).slice(8, 13)), [0x7f, 0, 0, 1, 1]);
  assert.ok(!o.actions[0].available(api.g) && o.actions[1].available(api.g));
});

test('.syx, complete dump and library', () => {
  const { sim } = bench(), o = obj('patch'), d = o.init(ctx);
  d[20] = 99;
  const { splitAll } = { splitAll: (b) => { const out = []; let i = 0; while (i < b.length) { const j = b.indexOf(0xf7, i); out.push(Uint8Array.from(b.slice(i, j + 1))); i = j + 1; } return out; } };
  assert.deepEqual(o.fromSyx(splitAll(o.toSyx(d, ctx))), d);
  const all = [];
  for (const s of def.fullDump) {
    const b = s.bytes(ctx), got = list(b).flatMap((m) => sim.handle(Uint8Array.from(m)));
    assert.ok(got.every(s.accept) && s.expect(got) && !s.expect(got.slice(1)), s.label);
    all.push(...got);
  }
  const items = def.libraryItems(all);
  assert.equal(items.length, 101);
  assert.equal(items.at(-1).name, 'DEMO PATCH 99');
  assert.equal(nameOf(o.fromSyx(items.at(-1).msgs)), 'DEMO PATCH 99');
  assert.equal(addrToInt([0x20, 0, 0x51, 0x62]) - P.TEMP, T.PATCH_SPAN);
});

test('shared model: exact between SY-300s, sensible from another synth', () => {
  const d = obj('patch').init(ctx), p = byKey('patch');
  set(p.osc1_1, d, 5); set(p.osc1_13, d, 1); set(p.osc1_15, d, 60);
  const c = toCommon(d);
  assert.equal(c.osc[0].wave, 'supersaw'); assert.equal(c.filter.type, 'lpf');
  assert.deepEqual(fromCommon(c).data, d);
  const { extra, ...rest } = c; assert.ok(extra);
  const e = fromCommon({ ...rest, osc: [{ wave: 'saw', coarse: -12, fine: 7, level: 0.5 }, { wave: 'rom:Piano', coarse: 40 }], amp: { env: { attack: 0.5, decay: 1 } } });
  assert.equal(readParam(e.data, p.osc1_1), 1); assert.equal(p.osc1_7.format(readParam(e.data, p.osc1_7)), '-12'); assert.equal(p.osc1_8.format(readParam(e.data, p.osc1_8)), '+7');
  assert.equal(readParam(e.data, p.osc3_0), 0);
  assert.ok(e.report.dropped.length && e.report.approximated.some((x) => /Piano/.test(x)));
  assert.ok(e.data.every((b) => b < 128));
});
