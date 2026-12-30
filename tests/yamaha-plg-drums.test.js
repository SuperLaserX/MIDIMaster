// The PLG150-DR and PLG150-PC pages in the editors of the units that can carry the boards, against the tables of their manual
// (docs/devices/yamaha-plg150dr.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/devices/defs/yamaha-plg-drums.js';
import { INSTRUMENTS, KITS, TABLES, TYPES } from '../js/devices/defs/yamaha-plg-drums-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg', 'cs6x', 'cs6r', 's80'], XG = HOSTS.slice(0, 4);
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const pageOf = (h, pc) => defs[h].objects.find((o) => o.key === B.PAGE_KEYS[pc]), pages = [pageOf('mu100', 0), pageOf('mu100', 1)];
const by = (pc, key) => pages[pc].params.find((p) => p.key === key), shown = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const open = () => { const ctx = { deviceId: 2, channel: 9, data: { parts: defs.mu100.objects.find((o) => o.key === 'parts').init() } }; pages.forEach((p) => { ctx.data[p.key] = p.init(); }); return ctx; };
const own = (a, ...v) => [0xf0, 0x43, 0x12, 0x67, ...a, ...v, 0xf7];

for (const h of HOSTS) {
  test(`PLG150-DR / PC on the ${h}: each page only while its box is ticked; its messages recognised and sorted`, async () => {
    const def = defs[h], settings = { value: {} };
    const host = { device: { get value() { return settings.value; } }, settings: { on: () => () => {} }, shell: { renderNav() {} } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: ['system', 'plgvl', 'plgan', 'plgdx', ...B.PAGE_KEYS].map((key) => ({ key })), context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['system']);
    for (const pc of [0, 1]) {
      settings.value = { [B.OPTION_KEYS[pc]]: true };
      assert.deepEqual(inst.pages.map((p) => p.key), ['system', B.PAGE_KEYS[pc]]);
      const page = pageOf(h, pc), d = page.init(); B.startKit(d, pc, 11); d[B.ASSIGN] = h.length > 4 ? 2 : 0;
      const msgs = splitSysex(Uint8Array.from(page.toSyx(d, { deviceId: 0, data: {} }))).map((m) => Array.from(m));
      assert.equal(msgs.length, 4 + 128 + 3);
      assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend?.(m)));
      const items = def.libraryItems(msgs);
      assert.deepEqual(items.map((i) => [i.object, i.name, i.msgs.length]), [[B.PAGE_KEYS[pc], KITS[pc ? 'PC' : 'DR'][11][0], 135]]);
      assert.deepEqual(page.fromSyx(msgs).subarray(0, B.ASSIGN), d.subarray(0, B.ASSIGN));
    }
  });
}

test('PLG150-DR / PC: messages of the manual', () => {
  const ctx = open(), set = (pc, key, v) => { const d = ctx.data[pages[pc].key], p = by(pc, key); writeParam(d, shown(p, d, ctx), v); p.after?.(d, v, ctx); return Array.from(pages[pc].sendParam(p, v, d, ctx)); };
  assert.deepEqual(set(0, 'assign', 4), [0xf0, 0x43, 0x12, 0x4c, 0x70, 5, 0, 4, 0xf7]);
  assert.deepEqual(set(1, 'assign', 9), [0xf0, 0x43, 0x12, 0x4c, 0x70, 6, 0, 9, 0xf7]);
  assert.deepEqual(set(0, 'kit', 79), own([0x14, 0, 0x42], 79));
  assert.deepEqual(set(1, 'volume', 100), own([0x19, 0, 8], 100));
  assert.deepEqual(set(0, 'revReturn', 30), own([0x14, 1, 0x12], 30));
  assert.deepEqual(set(0, 'insSend', 31), own([0x14, 3, 0x1c], 31));
  assert.deepEqual(set(0, 'n36_coarse', -64), own([0x24, 36, 0], 0));
  assert.deepEqual(set(1, 'n108_decay2', 63), own([0x29, 108, 0x0f], 127));
  assert.deepEqual(set(0, 'note2', 40), own([0x50, 4, 2], 0, 40));
  assert.deepEqual(set(1, 'note1', 255), own([0x58, 9, 0], 1, 127));
  assert.deepEqual(set(0, 'note4rev', -127), own([0x51, 4, 0x1a], 0x3f, 1));
  assert.deepEqual(set(1, 'note1pan', 127), own([0x59, 9, 3], 0x40, 127));
  assert.deepEqual(set(1, 'insMore3', 0), own([0x5a, 9, 0x0a], 0x40, 0));
  assert.deepEqual(set(0, 'insEq0', 41), own([0x52, 4, 0], 41));
  // a type goes with its start values, as one dump
  const delay = set(0, 'insertionType', 5 * 128), x = B.parse(delay);
  assert.deepEqual(delay.slice(0, 9), [0xf0, 0x43, 2, 0x67, 0, 29, 0x14, 3, 0]);
  assert.deepEqual([x.at, x.data[0], x.data[2] * 128 + x.data[3], x.data[20] * 128 + x.data[21]], [B.INS, 5, 3333, 32]);
  assert.deepEqual(set(0, 'insertion2', 7150), own([0x14, 3, 4], 55, 110));
  const ctx2 = open(); ctx2.data.plgdr[B.ASSIGN] = 127;
  assert.equal(pages[0].sendParam(by(0, 'volume'), 1, ctx2.data.plgdr, ctx2), null); assert.throws(() => pages[0].sendAll.build(ctx2.data.plgdr, ctx2), /Part Assign/);
});

test('PLG150-DR / PC: every parameter in range with its message, in every effect type', () => {
  for (const pc of [0, 1]) {
    const ctx = open(), page = pages[pc], d = ctx.data[page.key], seen = new Set();
    const check = (p) => {
      const v = shown(p, d, ctx);
      if (v.hidden) return 0;
      assert.ok(page.sections.some((s) => s.key === p.section), p.key); assert.ok(page.layout.some((l) => l.group === p.group), p.group);
      const now = readParam(d, v), r = paramRange(v);
      if (!v.options) assert.ok(now >= r.min && now <= r.max, `${p.key} ${now}`); else assert.ok(v.options.some(([o]) => o === now), `${p.key} ${now}`);
      for (const x of v.options ? [v.options[0][0], v.options.at(-1)[0]] : [r.min, r.max]) {
        const e = Uint8Array.from(d);
        writeParam(e, v, x); p.after?.(e, x, ctx);
        assert.equal(readParam(e, v), x, p.key); assert.ok(!/undefined|NaN/.test(formatParam(v, x)), p.key);
        const m = Array.from(page.sendParam(p, x, e, ctx));
        assert.ok(m.at(-1) === 0xf7 && m.slice(1, -1).every((b) => b >= 0 && b < 128), p.key);
        const back = p.key === 'assign' ? null : B.parse(m); if (back) assert.deepEqual(back.data, Array.from(e.subarray(back.at, back.at + back.data.length)), p.key);
      }
      return 1;
    };
    for (const p of page.params) { assert.ok(!seen.has(p.key), p.key); seen.add(p.key); check(p); }
    for (const key of ['reverb', 'insertion']) {
      const type = by(pc, `${key}Type`), count = {};
      for (const [v, label] of type.options) { writeParam(d, type, v); type.after(d, v); count[label] = page.params.filter((p) => p.section === key && p.group === 'Parameters').reduce((n, p) => n + check(p), 0); }
      assert.equal(count['Hall 1'], key === 'reverb' ? 9 : 10); assert.equal(count['No Effect'], 0);
      if (key === 'insertion') { assert.equal(count['Delay L,C,R'], 12); assert.equal(count.Distortion, 10); assert.equal(count.Echo, 13); assert.ok(!('Tunnel' in count)); } else assert.equal(count.Tunnel, 13);
    }
  }
});

test('PLG150-DR / PC: the lists of the manual', () => {
  assert.deepEqual(TABLES.map((t) => t.length), [128, 128, 61, 70, 128, 45, 128, 105]); assert.equal(TYPES.length, 47);
  assert.deepEqual([KITS.DR.length, KITS.PC.length], [80, 80]);
  assert.deepEqual(B.presetKit(0, 0).get(36), { name: 'Kick 18x22" Maple Room Sw', group: 0, off: false, ins: false });
  assert.equal(B.presetKit(0, 0).get(42).group, 1); // hats cut each other off
  assert.deepEqual(B.presetKit(1, 9).get(13), { name: 'GMSurdo1', group: 3, off: true, ins: false });
  assert.deepEqual([B.presetKit(1, 9).get(81).group, B.presetKit(1, 9).get(82)?.group ?? 0], [2, 0]);
  assert.equal(B.presetKit(1, 28).get(80).ins, true); // an Over Drive kit
  assert.equal(TYPES[KITS.DR[16][1]][0], 'Basement'); assert.equal(TYPES[KITS.DR[16][2]][0], 'Rotary Speaker');
  for (const pc of [0, 1]) for (let i = 0; i < 80; i++) for (const [n, x] of B.presetKit(pc, i)) assert.ok(n >= 13 && n <= 108 && x.name && INSTRUMENTS.includes(x.name) && x.group < 11, `${pc} ${i} ${n}`);
  assert.ok(!INSTRUMENTS.some((n) => /These kits|Alternate|Refers|Example|sound$/.test(n)));
});

test('PLG150-DR / PC: the whole page; the preset first where the part plays no kit of the board', () => {
  const ctx = open(), d = ctx.data.plgpc;
  d[B.ASSIGN] = 3; B.startKit(d, 1, 5);
  assert.deepEqual(pages[1].sendAll.build(d, ctx).slice(0, 4).map((m) => m.slice(4, 8)), [[0x70, 6, 0, 3], [8, 3, 1, 79], [8, 3, 2, 1], [8, 3, 3, 5]]);
  const again = pages[1].sendAll.build(d, ctx);
  assert.equal(again.length, 1 + 132 + 3); assert.equal(pages[1].sendAll.memory, false);
  assert.ok(ctx.data.plgdr && (ctx.data.plgdr[B.ASSIGN] = 3) === 3);
  assert.equal(pages[0].sendAll.build(ctx.data.plgdr, ctx).length, 1 + 3 + 132 + 3); // the part has a kit of the other board
  assert.match(pages[0].note(ctx), /from the board's manual, not checked with the board/);
  assert.ok(defs.mu100.gapAfter(again[1], ctx) >= 10);
  // a CS6x fixes the part; its plug-in voice says which kit plays
  const page = pageOf('cs6x', 0), c = { deviceId: 0, channel: 0, data: { remote: defs.cs6x.objects.find((o) => o.key === 'remote').init(), plgdr: page.init() } };
  const all = page.sendAll.build(c.data.plgdr, c);
  assert.ok(!all.some((m) => m[3] === 0x4c)); assert.equal(all.filter((m) => m[3] === 0x67).length, 135);
  assert.equal(page.sendParam(page.params[0], 0, c.data.plgdr, c), null);
});

test('PLG150-DR / PC: kits: preset, user, start from a kit, names', async () => {
  const ctx = open(), page = pages[0], sent = [], api = { ctx, get data() { return ctx.data.plgdr; }, setData: (d) => { ctx.data.plgdr = d; }, send: (m) => sent.push(m), form: async () => ({ i: '13' }) };
  ctx.data.plgdr[B.ASSIGN] = 2;
  await page.slots.play(api, 79, 21);
  assert.deepEqual(sent.map((m) => m[7]), [79, 0, 21]); assert.equal(page.name(api.data), 'Ethnic'); assert.equal(api.data[B.ASSIGN], 2);
  assert.equal(page.kit.maps(api.data)[0].kit.label, 'Ethnic');
  await page.actions[0].run(api); assert.equal(page.name(api.data), 'Trashed1');
  await assert.rejects(page.slots.fetch(api, 47, 3), /cannot be read/);
  page.setName(api.data, 'My kit');
  const out = page.slots.store(47, 3, ctx, api.data);
  assert.equal(out.length, 132); assert.deepEqual(out[0].slice(6, 9), [0x33, 0, 0]); assert.deepEqual(out.at(-1).slice(6, 9), [0x43, 127, 0]);
  assert.deepEqual(pages[1].slots.store(47, 7, ctx, ctx.data.plgpc)[0].slice(6, 9), [0x3f, 0, 0]);
  assert.equal(page.name(await page.slots.fetch(api, 47, 3)), 'My kit'); assert.equal(page.slots.names(47, ctx)[3], 'My kit');
  assert.deepEqual(defs.mu100.libraryItems(out).map((i) => [i.object, i.label, i.name, i.bank, i.slot]), [['plgdr', 'PLG150-DR User kit 4', 'My kit', 47, 3]]);
  const before = Uint8Array.from(api.data); page.nameField.set(api.data, 'My kid');
  assert.deepEqual(page.nameField.send(api.data, ctx, before), [own([0x12, 0, 5], 100)]);
  const col = page.kit.columns.map((c) => page.kit.param('kit', c.key, 36)); assert.ok(col.every(Boolean)); assert.equal(col.length, 15);
  assert.equal(page.kit.channel('kit', { ctx }), ctx.data.parts[2 * 128 + 4]);
});

test('PLG150-DR / PC: kits to and from the shared model', () => {
  const d = pages[0].init(); B.startKit(d, 0, 4); d[B.KEYS + 38 * 16 + 4] = 0; d[B.KEYS + 38 * 16 + 2] = 120;
  const c = JSON.parse(JSON.stringify(pages[0].toCommon(d)));
  assert.deepEqual(pages[0].fromCommon(c, pages[0].init()).data, d);
  assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.find((x) => x.note === 38).pan, null);
  const other = pages[1].fromCommon(c, pages[1].init()); // the other board: by note
  assert.equal(other.data[13], 1); assert.equal(pages[1].name(other.data), 'RockSt1'); assert.ok(other.report.approximated.length);
  const plain = pages[0].fromCommon({ model: 1, kind: 'rhythm', notes: [{ note: 36, level: 1, pan: -1 }, { note: 1 }] }, pages[0].init());
  assert.deepEqual(Array.from(plain.data.subarray(B.KEYS + 36 * 16 + 2, B.KEYS + 36 * 16 + 5)), [127, 0, 1]); assert.match(plain.report.dropped[0], /1 note/);
});
