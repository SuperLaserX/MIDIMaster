// The pages of the plug-in boards in the editors of the S90, the S90 ES, the Motif ES, the Motif ES Rack and the MOTIF-RACK: the part each unit gives a
// board, the voice of the board through the unit (js/devices/defs/yamaha-plg-board.js, motifHost). The units' own pages have their own tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const HOSTS = [['s90', 'S90', 3, '6b'], ['s90es', 'S90 ES', 3, '7f 01'], ['motif-es', 'Motif ES', 3, '7f 00'], ['motif-es-rack', 'Motif ES Rack', 2, '7f 00'], ['motif-rack', 'MOTIF-RACK', 2, '6f']];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async ([h]) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const PAGES = ['plgvl', 'plgan', 'plgdx', 'plgdr', 'plgpc', 'plgap'], hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const page = (def, key) => def.objects.find((o) => o.key === key), assignOf = (o) => o.params.find((p) => p.key === 'assign' || p.kind === 'assign');
const open = (def, key, part) => { const o = page(def, key), d = o.init(); d[assignOf(o).offset] = part; return { deviceId: 0, channel: 0, data: { [key]: d } }; };

for (const [h, name, boards, model] of HOSTS) {
  const def = defs[h], F = def.format, start = `f0 43 10 ${model}`, two = !!F.KIND.performance;
  const voice = (part, v) => (part ? [...(two ? ['31'] : []), '37'].flatMap((a) => v.map((x, i) => `${start} ${a} ${(0x60 + 15 - part).toString(16)} 0${i} ${hex([x])} f7`)) : v.map((x, i) => `${start} 4c 10 0${i} ${hex([x])} f7`));
  test(`${name}: the boards it can carry, each with its own box; the parts it gives them`, async () => {
    assert.deepEqual(def.connectOptions.map((o) => o.key), ['plgVl', 'plgAn', 'plgDx', 'plgDr', 'plgPc', 'plgAp']);
    for (const key of PAGES) {
      const o = page(def, key), a = assignOf(o), note = o.note(open(def, key, 0));
      assert.deepEqual(a.options.map(([v]) => v), [0, 15, 14, 13].slice(0, boards + 1), key);
      assert.equal(o.sendParam(a, 15, o.init(), open(def, key, 15)), null);
      assert.match(note, /not checked with the board|not with the board/); assert.match(note, /Send only/); assert.ok(note.includes(name) && !/Parts page/.test(note), note);
      if (/Performance/.test(note)) assert.ok(two);
      assert.ok(o.mainlib === false || o.toCommon, key);
    }
    const settings = { value: {} }, keys = ['voice', ...PAGES], host = { device: { get value() { return settings.value; } }, settings: { on: () => () => {} }, shell: { renderNav() {} } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: keys.map((key) => ({ key })), context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['voice']); settings.value = { plgAn: true }; assert.deepEqual(inst.pages.map((p) => p.key), ['voice', 'plgan']);
  });
  test(`${name}: a voice of the board goes to the plug-in voice or the plug-in part, with a pause after it`, () => {
    for (const part of [0, 15, 14, 13].slice(0, boards + 1)) {
      let c = open(def, 'plgap', part); const ap = page(def, 'plgap'), all = ap.sendAll.build(c.data.plgap, c).map(hex), want = voice(part, [32, 1, 0]);
      assert.deepEqual(all.slice(0, want.length), want); assert.equal(all.length, want.length + 3); assert.ok(all.at(-1).startsWith(`f0 43 00 67 00 15 61 ${hex([part])}`));
      assert.deepEqual(page(def, 'plgdx').slots.recall(1, 1, open(def, 'plgdx', part)).map(hex), voice(part, [35, 0, 33]));
      assert.deepEqual(page(def, 'plgan').slots.recall(1, 5, open(def, 'plgan', part)).map(hex), voice(part, [36, 1, 5]));
      assert.deepEqual(page(def, 'plgvl').slots.recall(1, 5, open(def, 'plgvl', part)).map(hex), voice(part, [33, 1, 5]));
      c = open(def, 'plgap', part); assert.ok(def.gapAfter(all.length ? ap.sendAll.build(c.data.plgap, c)[want.length - 1] : [], c) >= 1600, 'the unit sends the board all settings of the part again');
      assert.ok(def.gapAfter(ap.sendAll.build(c.data.plgap, c)[0], c) < 100);
    }
    // no Part Assign: the unit gives the boards their parts
    for (const key of PAGES) { const c = open(def, key, 15), all = page(def, key).sendAll.build(c.data[key], c).map(hex); assert.ok(!all.some((m) => m.startsWith('f0 43 10 4c 70')), key); assert.ok(all.every((m) => m.startsWith('f0 43 10 4c 09') || def.recognise(Uint8Array.from(m.split(' '), (x) => parseInt(x, 16)))), key); }
  });
  test(`${name}: the voice of the board is also on the unit's own page, when only one of the two is open`, () => {
    const c = open(def, 'plgdx', 14); c.data.mixing = F.init('mixing');
    page(def, 'plgdx').slots.recall(1, 1, c);
    const at = F.blockAt('mixing', '376000', 1).at; assert.deepEqual([...c.data.mixing.subarray(at, at + 3)], [35, 0, 33]);
    assert.ok(!page(def, 'plgdx').sendAll.build(c.data.plgdx, c).map(hex).some((m) => m.startsWith(start)), 'the part has a voice of the board already');
    if (two) { c.data.performance = F.init('performance'); assert.ok(page(def, 'plgdx').sendAll.build(c.data.plgdx, c).map(hex)[0].startsWith(`${start} 31`)); }
  });
}

const join = new URL('../re/yamaha/motif/plg/join.mjs', import.meta.url), ready = [join, new URL('./unit.host', join), new URL('../../mu/img/plg150ap.bin', join), new URL('../mres.bin', join), new URL('../tools/yamaha/vl70_emu.mjs', import.meta.url)].every((u) => fs.existsSync(u));
test('the Motif ES Rack\'s OS with a PLG150-AP\'s own program: the whole page reaches the board in the three modes, with this editor\'s pauses', { skip: ready ? false : 'firmware not present', timeout: 300000 }, async () => {
  const { fileURLToPath } = await import('node:url'), { join: joined, ApB, vl } = await import(join.href), h = joined([new ApB(), vl()]), m = h.m, def = defs['motif-es-rack'], ap = page(def, 'plgap');
  const put = (ctx, msgs) => { for (const b of msgs) { m.rx[1].push(...b); h.ms(Math.ceil(Math.max(b.length * 0.32 + 2, def.gapAfter(b, ctx)))); } };
  const ask = (...a) => { // a setting the board holds, asked through the unit
    h.from = [[], []]; m.rx[1].push(0xf0, 0x43, 0x30, 0x67, ...a, 0xf7);
    for (let t = 0; t < 400; t += 5) { h.ms(5); const o = h.from[0].filter((v) => v < 0xf8), i = o.findIndex((v, k) => v === 0xf0 && o[k + 3] === 0x67 && o[k + 2] === 0x10), e = o.indexOf(0xf7, i); if (i >= 0 && e > 0) return o.slice(i + 7, e); }
    return ['no answer'];
  };
  const OWN = ap.params.filter((p) => p.key !== 'assign' && p.key !== 'voice'); let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  for (const [mode, part] of [[0, 0], [1, 15], [3, 15]]) {
    h.load(fileURLToPath(new URL('./unit', join))); h.ms(200);
    put({}, [def.format.change({ deviceId: 0 }, [0x0a, 0, 1], [mode])]); h.ms(2000);
    if (!mode) { m.rx[1].push(0xb0, 0, 63, 0xb0, 32, 24, 0xc0, 0); h.ms(900); } // a plug-in voice of the board
    const ctx = open(def, 'plgap', part), d = ctx.data.plgap; d[0] = 25;
    for (const p of OWN) { const v = p.min + rnd(p.max - p.min + 1); if (p.set) p.set(d, v); else d[p.offset] = v + (p.bias ?? 0); }
    h.to = [[], []]; put(ctx, ap.sendAll.build(d, ctx));
    assert.ok(hex(h.to[0]).includes(`4c 00 29 08 ${hex([part])} 00 02 20 01 19`), `mode ${mode}: the board's voice`);
    for (const p of OWN) assert.deepEqual(p.key === 'curve' ? ask(1, 0, 0) : ask(0x61, part, p.offset - 3), [...d.subarray(p.offset, p.offset + p.size)], `mode ${mode}, ${p.label}`);
  }
});
