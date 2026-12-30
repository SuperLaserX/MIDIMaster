// The PLG150-AN pages in the editors of the units that can carry the board, against the tables of its manual (docs/devices/yamaha-plg150an.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import an1x from '../js/devices/defs/yamaha-an1x.js';
import * as F from '../js/devices/defs/yamaha-an1x-format.js';
import * as B from '../js/devices/defs/yamaha-plg-an.js';
import * as VL from '../js/devices/defs/yamaha-plg-vl.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg'];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const pageOf = (def, key = B.KEY) => def.objects.find((o) => o.key === key);
const page = pageOf(defs.mu100), by = (key) => page.params.find((p) => p.key === key);
const open = (def = defs.mu100) => { const ctx = { deviceId: 0, data: { parts: pageOf(def, 'parts').init() } }; ctx.data[B.KEY] = page.init(); return ctx; };
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const S = F.SCENE[0];

for (const h of HOSTS) {
  test(`PLG150-AN on the ${h}: its pages only while its own box is ticked, beside the PLG100-VL's`, async () => {
    const def = defs[h], on = [], settings = { value: {} };
    const host = { device: { get value() { return settings.value; } }, settings: { on: (e, f) => { on.push(f); return () => {}; } }, shell: { renderNav() {} } };
    let gone = 0;
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: [{ key: 'system' }, { key: VL.KEY }, { key: B.KEY }, { key: B.PATTERN_KEY }], context: { objectData: {}, on: () => () => {} }, destroy() { gone++; } }) }).create(host);
    const keys = () => inst.pages.map((p) => p.key);
    assert.deepEqual(keys(), ['system']);
    settings.value = { [B.SETTING]: true }; assert.deepEqual(keys(), ['system', B.KEY, B.PATTERN_KEY]);
    settings.value = { [VL.SETTING]: true }; assert.deepEqual(keys(), ['system', VL.KEY]);
    inst.destroy(); assert.equal(gone, 1);
    assert.equal(pageOf(def).params, page.params);
  });

  test(`PLG150-AN on the ${h}: files, recognised and sorted with the unit's own`, () => {
    const def = defs[h], d = page.init(), ctx = { deviceId: 0, data: null };
    F.setName(d, 'Filed'); d[B.OWN + 2] = 3; d[B.TAIL + 3] = 9;
    const pattern = pageOf(def, B.PATTERN_KEY), msgs = [...splitSysex(page.toSyx(d, ctx)).map((m) => Array.from(m)), page.slots.store(2, 4, ctx, d), pattern.slots.store(0, 7, ctx, pattern.init())];
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend(m)));
    assert.deepEqual(def.libraryItems(msgs).map((i) => [i.object, i.label, i.name]), [[B.KEY, 'PLG150-AN voice', 'Filed'], [B.KEY, 'PLG150-AN User 005', 'Filed'], [B.PATTERN_KEY, 'PLG150-AN pattern Usr008', '']]);
    assert.deepEqual(page.fromSyx(msgs.slice(0, 6)).subarray(0, B.ASSIGN), d.subarray(0, B.ASSIGN));
    assert.deepEqual(page.fromSyx([msgs[6]]).subarray(0, B.PART), d.subarray(0, B.PART));
  });
}

test('PLG150-AN: sizes, addresses and messages of the manual', () => {
  assert.deepEqual([F.HEAD_SIZE, B.BOARD_SCENE, F.SEQ_SIZE, B.PART_SIZE, B.OWN_SIZE, B.SYS_SIZE], [0x668, 0x7a, 0x46, 0x22, 0x0c, 0x1c]);
  const ctx = open(), d = ctx.data[B.KEY], set = (key, v) => { const p = shown(by(key), d, ctx); writeParam(d, p, v); return page.sendParam(by(key), v, d, ctx); };
  assert.deepEqual(set('assign', 2), [0xf0, 0x43, 0x10, 0x4c, 0x70, 3, 0, 2, 0xf7]);
  const own = (a, ...v) => [0xf0, 0x43, 0x10, 0x5c, ...a, ...v, 0xf7];
  assert.deepEqual(set('ptmp', 200), own([9, 2, 2], 1, 72));
  assert.deepEqual(set('po26', 5), own([9, 2, 0x1e], 69));
  assert.deepEqual(set('pacd', 46), own([9, 2, 0x20], 0x2e));
  assert.deepEqual(set('curve', 5), own([0, 8, 2], 5));
  assert.deepEqual(set('ac4', 96), own([0, 8, 0x0b], 96));
  assert.deepEqual(set('tune', 0), own([0, 0, 0], 4, 0));
  assert.deepEqual(set('c14', 47), own([0, 0, 0x1a], 47));
  assert.deepEqual(set('s1_33', 90), own([0x10, 0x10, 0x33], 90));
  assert.deepEqual(set('oct', -2), own([0x10, 0x10, 0x75], 0x3e));
  assert.deepEqual(set('lfo3', 1), own([0x10, 0x10, 0x78], 8));
  assert.deepEqual(set('fmalg', 1), own([0x10, 0x10, 0x79], 1));
  assert.deepEqual(set('v1', 100), own([0x10, 0, 0x1c], 0, 100));
  assert.deepEqual(set('qn1', 61), own([0x10, 0x0e, 6], 61));
  assert.deepEqual(set('f3p', 59), own([0x10, 0, 0x66], 0x3b));
  assert.deepEqual(set('f3s', 1), own([0x10, 0, 0x67], 1));
  const m = page.slots.store(B.USER, 9, ctx, d);
  assert.deepEqual([m.slice(0, 9), m.length], [[0xf0, 0x43, 0, 0x5c, 0x728 >> 7, 0x728 & 127, 0x20, 9, 0], 0x728 + 11]);
  assert.deepEqual(page.slots.recall(1, 6, ctx).map((x) => x.slice(4, 8)), [[8, 2, 1, 36], [8, 2, 2, 1], [8, 2, 3, 6]]);
  assert.deepEqual([...ctx.data.parts.subarray(2 * 128 + 1, 2 * 128 + 4)], [36, 1, 6]);
  assert.deepEqual(page.slots.names(0).length + page.slots.names(1).length, 256);
});

test('PLG150-AN: every parameter in the manual\'s range, with its message; every used byte has one', () => {
  const ctx = open(), d = ctx.data[B.KEY], seen = new Set(), used = new Set();
  d[B.ASSIGN] = 0;
  const layouts = [d, Uint8Array.from(d), Uint8Array.from(d), Uint8Array.from(d)];
  layouts[1][S + 0x0f] = 1; layouts[1][S + 0x20] = 4; layouts[2][S + 0x17] = 4; layouts[2][F.ARP_SEQ] = 1; layouts[3][F.ARP_SEQ] = 1; layouts[3][F.KBD_MODE] = 2;
  for (const p of page.params) {
    assert.ok(!seen.has(p.key), p.key); seen.add(p.key);
    assert.ok(page.sections.some((s) => s.key === p.section), p.key); assert.ok(page.layout.some((l) => l.group === p.group), p.group);
    for (let i = 0; i < (p.size || 1); i++) used.add(p.offset + i);
    for (const base of layouts) {
      const v = shown(p, base, ctx);
      if (v.hidden || p.curve !== undefined) continue;
      for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [paramRange(v).min, paramRange(v).max]) {
        const e = Uint8Array.from(base);
        writeParam(e, v, x);
        assert.equal(readParam(e, v), x, p.key);
        assert.ok(!/undefined|NaN/.test(formatParam(v, x)), p.key);
        const out = list(page.sendParam(p, x, e, ctx));
        assert.ok(out.length && out.every((m) => m[0] === 0xf0 && m.at(-1) === 0xf7 && m.slice(1, -1).every((b) => b >= 0 && b < 128) && (p.key === 'assign' || defs.mu100.recognise(m))), p.key);
      }
    }
  }
  const free = [];
  for (let i = 0; i < B.SIZE; i++) if (!used.has(i) && !(i >= 10 && i < F.SCENE[0] ? false : i < 10) && !(i >= F.SCENE[1] && i < F.SEQ)) free.push(i);
  const at = (from, ...o) => o.map((x) => from + x), run = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  // what the manual marks NOT USED or fixed
  assert.deepEqual(free, [0x0b, 0x0d, 0x0e, ...run(0x14, 0x1a), ...run(0x24, 0x27), ...run(0x2f, 0x4f), 0x55, ...at(S, 0x43, 0x71, 0x72, 0x73), ...at(F.SEQ, 4, 5), B.TAIL, B.PART + 0x1f, ...at(B.OWN, 0, 1, 3), ...at(B.SYS, 2, 3, 4, 6, 7, 8, 9, 10, 11, 0x1b)]);
});

test('PLG150-AN: the whole page; no part; a part with a voice of the unit', () => {
  const ctx = open(), d = ctx.data[B.KEY];
  d[B.ASSIGN] = 127;
  assert.throws(() => page.sendAll.build(d, ctx), /Part Assign/);
  assert.throws(() => page.slots.recall(0, 0, ctx), /Part Assign/);
  assert.match(page.note(ctx), /plays no part/);
  for (const o of [page.note(ctx), pageOf(defs.mu100, B.PATTERN_KEY).note]) assert.match(o, /from the board's manual, not checked with the board/);
  assert.equal(page.sendParam(by('po0'), 0, d, ctx), null);
  d[B.ASSIGN] = 1;
  assert.equal(page.sendAll.build(d, ctx).filter((m) => m[3] === 0x4c && m[4] === 8).length, 3); // first a voice of the board
  const again = page.sendAll.build(d, ctx);
  assert.equal(again.length, 7);
  assert.ok(again.slice(1).every((m) => B.parseDump(m)));
  assert.equal(page.sendAll.memory, false);
});

test('PLG150-AN: AN1x voices taken byte for byte where both have the setting', () => {
  const V = an1x.objects.find((o) => o.key === 'voice'), v = V.init(), ctx = { deviceId: 0, data: null };
  F.setName(v, 'AN voice'); v[S + 0x33] = 77; v[S + 0x0f] = 2; v[F.VARI] = 13; F.effectStart(v, F.VARI); v.copyWithin(F.SCENE[1], S, F.SCENE[1]);
  const { data, report } = page.fromCommon(V.toCommon(v), page.init());
  assert.equal(F.nameOf(data), 'AN voice'); assert.equal(data[S + 0x33], 77);
  assert.deepEqual([data[S + 0x0f], data[B.TAIL + 5]], [1, 2]);
  assert.deepEqual(report.dropped.filter((t) => /effect/.test(t)), []);
  const back = V.fromCommon(page.toCommon(data), V.init()).data;
  assert.deepEqual(back.subarray(S, S + F.SCENE_SIZE), v.subarray(S, S + F.SCENE_SIZE));
  assert.deepEqual(back.subarray(F.FEG, F.HEAD_SIZE), v.subarray(F.FEG, F.HEAD_SIZE));
  for (const file of [[F.dumpMsg(ctx, F.addressOf.voice(3), v)], F.editDumps(ctx, Uint8Array.from(v))]) {
    const got = page.fromSyx(file);
    assert.equal(F.nameOf(got), 'AN voice'); assert.deepEqual([got[S + 0x33], got[S + 0x0f], got[B.TAIL + 5]], [77, 1, 2]);
  }
  v[0x31] = 40; v[F.LAYER] = 4;
  const lost = page.fromCommon(V.toCommon(v), page.init()).report.dropped.join(' ');
  assert.match(lost, /Scene 2/); assert.match(lost, /Delay and reverb/);
});

test('PLG150-AN: a voice with settings of its own keeps them; to others as a sound', () => {
  const d = page.init();
  F.setName(d, 'Own'); d[S + 0x17] = 4; d[S + 0x20] = 5; d[S + 0x2a] = 100; d[B.TAIL + 2] = 30;
  const c = page.toCommon(d);
  assert.equal(c.extra.family, B.FAMILY); assert.equal(c.osc[1].wave, 'sine');
  assert.deepEqual(page.fromCommon(c, page.init()).data.subarray(0, B.PART), d.subarray(0, B.PART));
  const plain = structuredClone(c); delete plain.extra;
  const r = page.fromCommon(plain, page.init());
  assert.equal(r.data[S + 0x20], 5); assert.equal(F.nameOf(r.data), 'Own');
  const V = an1x.objects.find((o) => o.key === 'voice');
  assert.equal(F.nameOf(V.fromCommon(c, V.init()).data), 'Own');
});
