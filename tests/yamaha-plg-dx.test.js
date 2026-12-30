// The PLG-DX page (PLG150-DX, PLG100-DX) in the editors of the units that can carry the board, against the tables of its manual
// (docs/devices/yamaha-plg150dx.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dx7ii from '../js/devices/defs/yamaha-dx7ii.js';
import * as D2 from '../js/devices/defs/yamaha-dx7ii-data.js';
import * as B from '../js/devices/defs/yamaha-plg-dx.js';
import { bulk, parseBulk } from '../js/devices/defs/yamaha-dx-sysex.js';
import { vcedToVmem } from '../js/devices/defs/yamaha-dx-voice.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg'];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]);
const page = defs.mu100.objects.find((o) => o.key === B.KEY), by = (key) => page.params.find((p) => p.key === key), V = dx7ii.objects[0];
const open = () => { const ctx = { deviceId: 2, channel: 9, data: { parts: defs.mu100.objects.find((o) => o.key === 'parts').init() } }; ctx.data[B.KEY] = page.init(); return ctx; };
const shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

for (const h of HOSTS) {
  test(`PLG-DX on the ${h}: its page only while its box is ticked; its files recognised, a DX7's file left to the DX7`, async () => {
    const def = defs[h], settings = { value: {} };
    const host = { device: { get value() { return settings.value; } }, settings: { on: () => () => {} }, shell: { renderNav() {} } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: ['system', 'plgvl', 'plgan', B.KEY].map((key) => ({ key })), context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['system']);
    settings.value = { [B.SETTING]: true }; assert.deepEqual(inst.pages.map((p) => p.key), ['system', B.KEY]);
    const d = page.init(), msgs = splitSysex(Uint8Array.from(page.toSyx(d, { deviceId: 0, data: {} }))).map((m) => Array.from(m));
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend(m)));
    assert.deepEqual(def.libraryItems(msgs).map((i) => i.object), [B.KEY]);
    assert.deepEqual(page.fromSyx(msgs).subarray(0, B.ASSIGN), d.subarray(0, B.ASSIGN));
    assert.ok(def.prefer(msgs) < dx7ii.prefer(msgs));
    assert.equal(def.prefer([[0xf0, 0x43, 0x10, 0x4c, 8, 0, 11, 100, 0xf7]]), 1);
  });
}

test('PLG-DX: messages of the manual', () => {
  const ctx = open(), d = ctx.data[B.KEY], set = (key, v) => { writeParam(d, shown(by(key), d, ctx), v); return page.sendParam(by(key), v, d, ctx); };
  assert.deepEqual(set('assign', 4), [0xf0, 0x43, 0x12, 0x4c, 0x70, 2, 0, 4, 0xf7]);
  const own = (a, v) => [0xf0, 0x43, 0x12, 0x62, ...a, v, 0xf7];
  assert.deepEqual(set('curve', 6), own([0, 0, 8], 6));
  assert.deepEqual(set('block', 1), own([0, 0, 0x0e], 1));
  assert.deepEqual(set('car1', -64), own([0x60, 4, 0x0b], 0));
  assert.deepEqual(set('mod6', 63), own([0x60, 4, 0x18], 127));
  assert.deepEqual(set('fb', -7), own([0x60, 4, 0x1b], 0x39));
  assert.deepEqual(set('rcv', 1), own([0x60, 4, 0x20], 1));
  assert.deepEqual(set('als', 31), [0xf0, 0x43, 0x12, 1, 6, 31, 0xf7]);
  assert.deepEqual(set('op6_r1', 50), [0xf0, 0x43, 0x12, 0, 0, 50, 0xf7]);
  assert.deepEqual(set('udtn', 7), [0xf0, 0x43, 0x12, 0x18, 0x48, 7, 0xf7]);
  assert.deepEqual(set('pgrs', 5), [0xf0, 0x43, 0x12, 0x18, 0x26, 5, 0xf7]);
  assert.deepEqual(set('op1_ams7', 6), [[0xf0, 0x43, 0x12, 0, 0x77, 3, 0xf7], [0xf0, 0x43, 0x12, 0x18, 0x0b, 6, 0xf7]]);
});

test('PLG-DX: every parameter in range with its message', () => {
  const ctx = open(), d = ctx.data[B.KEY], seen = new Set();
  d[B.ASSIGN] = 0;
  for (const p of page.params) {
    assert.ok(!seen.has(p.key), p.key); seen.add(p.key);
    if (p.hidden) continue;
    assert.ok(page.sections.some((s) => s.key === p.section), p.key); assert.ok(page.layout.some((l) => l.group === p.group), p.group);
    assert.ok(!/DX7II|additional/.test(p.help ?? ''), `${p.key}: ${p.help}`);
    const v = shown(p, d, ctx);
    for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [paramRange(v).min, paramRange(v).max]) {
      const e = Uint8Array.from(d);
      writeParam(e, v, x); p.after?.(e, x, ctx);
      assert.equal(readParam(e, v), x, p.key);
      assert.ok(!/undefined|NaN/.test(formatParam(v, x)), p.key);
      assert.ok(list(page.sendParam(p, x, e, ctx)).every((m) => m.at(-1) === 0xf7 && m.slice(1, -1).every((b) => b >= 0 && b < 128)), p.key);
    }
  }
});

test('PLG-DX: the whole page; no part; a part without a User voice', () => {
  const ctx = open(), d = ctx.data[B.KEY];
  d[B.ASSIGN] = 127;
  assert.throws(() => page.sendAll.build(d, ctx), /Part Assign/); assert.match(page.note(ctx), /plays no part/); assert.match(page.note(ctx), /from the board's manual, not checked with the board/);
  d[B.ASSIGN] = 3;
  assert.deepEqual(page.sendAll.build(d, ctx).slice(1, 4).map((m) => m.slice(4, 8)), [[8, 3, 1, 35], [8, 3, 2, 0], [8, 3, 3, 0]]);
  const again = page.sendAll.build(d, ctx);
  assert.deepEqual(again.filter((m) => parseBulk(m)?.ok).map((m) => [parseBulk(m).format, parseBulk(m).data.length]), [[5, 49], [0, 155]]);
  assert.ok(!again.some((m) => m[3] === 0x4c && m[4] === 8)); assert.equal(page.sendAll.memory, false);
});

test('PLG-DX: the User voices 32 at once, from a file', async () => {
  const ctx = open(), d = ctx.data[B.KEY], one = V.init();
  assert.equal(page.slots.writable(1, ctx), false);
  V.setName(one, 'FILED'); one[14] = 3;
  const vmem = Array.from({ length: 32 }, () => Array.from(vcedToVmem(one))).flat();
  assert.equal(B.openBank(ctx.data, 1, [bulk(0, 0, V.init().subarray(0, 155))]), false);
  assert.equal(B.openBank(ctx.data, 1, [bulk(0, 9, vmem)]), true);
  assert.equal(page.slots.names(1, ctx)[31], 'FILED');
  const got = await page.slots.fetch({ ctx, data: d, g: { objectData: ctx.data } }, 1, 5);
  assert.equal(page.name(got), 'FILED'); assert.equal(got[156 + 6], 3); // the Ams of a DX7 file
  page.setName(d, 'Mine'); d[156 + 11] = 6;
  const out = page.slots.store(1, 5, ctx, d);
  assert.deepEqual(out.map((m) => m.length), [9, 1120 + 8, 4096 + 8, 9]);
  assert.deepEqual([out[0][7], out[3][7]], [1, 0]);
  assert.deepEqual([page.slots.names(1, ctx)[4], page.slots.names(1, ctx)[5]], ['FILED', 'Mine']);
  assert.equal(D2.unpackAmem(parseBulk(out[1]).data.subarray(5 * 35, 6 * 35))[11], 6);
  assert.deepEqual(page.slots.recall(1, 5, ctx).map((m) => m[7]), [35, 0, 37]);
});

test('PLG-DX: voices to and from the DX7II', () => {
  const v = V.init(); V.setName(v, 'Shared'); v[134] = 21; v[156 + 47] = 4;
  const { data } = page.fromCommon(JSON.parse(JSON.stringify(V.toCommon(v))), page.init());
  assert.deepEqual(data.subarray(0, 205), v);
  assert.deepEqual(V.fromCommon(page.toCommon(data), V.init()).data, v);
});
