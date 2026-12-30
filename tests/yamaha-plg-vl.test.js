// The PLG100-VL page in the editors of the units that can carry the board. The board's own operating system: yamaha-plg-vl-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vl70 from '../js/devices/defs/yamaha-vl70m.js';
import * as B from '../js/devices/defs/yamaha-plg-vl.js';
import * as F from '../js/devices/defs/yamaha-vl70m-format.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg'];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const pageOf = (def) => def.objects.find((o) => o.key === B.KEY);
const partsOf = (def) => def.objects.find((o) => o.key === 'parts');
const page = pageOf(defs.mu100);
const open = (def) => { const ctx = { deviceId: 0, data: { parts: partsOf(def).init() } }; ctx.data[B.KEY] = pageOf(def).init(); return ctx; };

for (const h of HOSTS) {
  test(`PLG100-VL on the ${h}: the page only while the box is ticked, one module for all`, async () => {
    const def = defs[h], on = [], settings = { value: {} };
    assert.ok(def.connectOptions.some((o) => o.key === B.SETTING));
    let drawn = 0, gone = false;
    const host = { device: { get value() { return settings.value; } }, settings: { on: (e, f) => { on.push(f); return () => { gone = true; }; } }, shell: { renderNav() { drawn++; } } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: [{ key: 'system' }, { key: B.KEY }], context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['system']);
    settings.value = { [B.SETTING]: true }; on[0]('device');
    assert.deepEqual(inst.pages.map((p) => p.key), ['system', B.KEY]);
    assert.equal(drawn, 1);
    on[0]('device'); assert.equal(drawn, 1);
    inst.destroy(); assert.equal(gone, true);
    assert.equal(pageOf(def).params, page.params);
  });

  test(`PLG100-VL on the ${h}: its page and the Parts page hold the same values`, () => {
    const def = defs[h], ctx = open(def), d = ctx.data[B.KEY], parts = ctx.data.parts, P = 128;
    d[B.ASSIGN] = 3;
    const cut = page.params.find((p) => p.key === 'v08_18');
    writeParam(d, cut, 20);
    assert.deepEqual(list(pageOf(def).sendParam(cut, 20, d, ctx)), [[0xf0, 0x43, 0x10, 0x4c, 8, 3, 0x18, 20, 0xf7]]);
    assert.equal(parts[3 * P + 0x18], 20);
    const theirs = partsOf(def).params.find((p) => p.offset === 3 * P + 0x18);
    writeParam(parts, theirs, 99);
    partsOf(def).sendParam(theirs, 99, parts, ctx);
    assert.equal(d[F.PART + 0x18], 99);
    pageOf(def).slots.recall(1, 6, ctx);
    assert.deepEqual([...parts.slice(3 * P + 1, 3 * P + 4)], [33, 1, 6]);
    assert.deepEqual([...d.slice(F.PART + 1, F.PART + 4)], [33, 1, 6]);
  });

  test(`PLG100-VL on the ${h}: files, recognised and sorted with the unit's own`, () => {
    const def = defs[h], d = B.init(), ctx = { deviceId: 0, data: null };
    F.setName(d, 'Filed'); d[B.SYS + 0x10] = 2;
    const msgs = [...splitSysex(page.toSyx(d, ctx)).map((m) => Array.from(m)), ...page.slots.store(F.CUS, 2, ctx, d), ...page.slots.store(F.INT, 40, ctx, d)];
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m)));
    assert.deepEqual(def.libraryItems(msgs).map((i) => [i.object, i.label, i.name]), [[B.KEY, 'PLG100-VL voice', 'Filed'], [B.KEY, 'PLG100-VL Custom 003', 'Filed'], [B.KEY, 'PLG100-VL Internal 041', 'Filed']]);
    assert.equal(def.neverSend(msgs[0]), null);
  });
}

test('PLG100-VL: every parameter gives its message, texts in range', () => {
  const ctx = open(defs.mu100), d = ctx.data[B.KEY];
  d[B.ASSIGN] = 0;
  page.sendAll.build(d, ctx);
  const seen = new Set();
  for (const p of page.params) {
    assert.ok(!seen.has(p.key), p.key); seen.add(p.key);
    assert.ok(page.sections.some((s) => s.key === p.section), p.key);
    const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
    if (v.hidden) continue;
    for (const x of p.options ? [v.options[0][0], v.options.at(-1)[0]] : [paramRange(v).min, paramRange(v).max]) {
      const e = Uint8Array.from(d);
      writeParam(e, v, x);
      assert.ok(!/undefined|NaN/.test(formatParam(v, readParam(e, v))), p.key);
      const out = list(page.sendParam(p, x, e, ctx));
      if (!(p.kind !== 'assign' && e[B.ASSIGN] === 127)) assert.ok(out.length && out.every((m) => m[0] === 0xf0 && m.at(-1) === 0xf7 && m.slice(1, -1).every((b) => b >= 0 && b < 128)), p.key);
    }
  }
});

test('PLG100-VL: the element goes whole when the board may hold another one', () => {
  const def = defs.mu128, ctx = open(def), d = ctx.data[B.KEY], el = page.params.find((p) => p.kind === 'vl' && !p.whole);
  d[B.ASSIGN] = 0;
  const change = (v) => { writeParam(d, el, v); return list(page.sendParam(el, v, d, ctx))[0].length; };
  assert.ok(change(1) > 1300);
  assert.ok(change(0) < 12);
  for (const load of [[0xc0, 5], [0xf0, 0x43, 0x10, 0x4c, 8, 0, 3, 1, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 0x70, 0, 0, 1, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7e, 0, 0xf7]]) {
    def.gapAfter(load, ctx);
    assert.ok(change(1) > 1300, load.join(' ')); assert.ok(change(0) < 12);
  }
  d[F.ELEMENT + 100] ^= 1; // another voice in the page, not sent yet
  assert.ok(change(1) > 1300);
});

test('PLG100-VL: no part, or a voice of the unit: said plainly', () => {
  const ctx = open(defs.mu100), d = ctx.data[B.KEY];
  d[B.ASSIGN] = 127;
  assert.throws(() => page.sendAll.build(d, ctx), /Part Assign/);
  assert.throws(() => page.slots.recall(0, 0, ctx), /Part Assign/);
  assert.match(page.note(ctx), /plays no part/);
  d[B.ASSIGN] = 0; d[F.PART + 1] = 0;
  assert.throws(() => page.sendAll.build(d, ctx), /voice of the board/);
});

test('PLG100-VL: voices to and from the VL70-m, byte for byte', () => {
  const voice = vl70.objects.find((o) => o.key === 'voice'), v = voice.init();
  F.setName(v, 'Shared'); v[F.PART + 0x18] = 11; v[F.ELEMENT + 200] = 5;
  const { data } = page.fromCommon(voice.toCommon(v), B.init());
  assert.deepEqual(data.slice(F.PART + 4, F.VOICE_SIZE), v.slice(F.PART + 4));
  const back = voice.fromCommon(page.toCommon(data), voice.init()).data;
  assert.deepEqual(back.slice(F.PART + 4), v.slice(F.PART + 4));
  const file = splitSysex(voice.toSyx(v, { deviceId: 0, data: null }));
  assert.deepEqual(page.fromSyx(file).slice(F.PART + 4, F.VOICE_SIZE), v.slice(F.PART + 4));
});
