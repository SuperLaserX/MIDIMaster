// Ketron SD7, SD9, SD40, SD60 and SD90 editors (one definition) against a reader of their messages (class Unit): every setting, whole pages,
// files, the panel and what must not go out. The units' own program takes the same messages in tests/ketron-sd9-emu.test.js. docs/devices/ketron-sd9.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const ALL = await Promise.all(['sd7', 'sd9', 'sd40', 'sd60', 'sd90'].map(async (id) => (await import(`../js/devices/defs/ketron-${id}.js`)).default));
const def = ALL[1], T = def._test, { PAGES, Unit, BANKS } = T, KEYS = Object.keys(PAGES), obj = (k) => def.objects.find((o) => o.key === k), hex = (l) => l.map((m) => Buffer.from(m).toString('hex')).join(' ');
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const unit = (k) => new Unit(['keyboard', 'micro', 'voicetron'].includes(k) ? 'keyboard' : 'gm'), feed = (u, l) => { for (const m of l) u.handle(m); return u; };
const choices = (p, d) => (p.dynamic?.(d).options ?? p.options)?.map(([v]) => v) ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
const write = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
/** Settings with the number of the part in the message: they go out without a channel. */
const OFF_TOO = (p) => /:(efx|v\d+|r\d+)$/.test(p.wire.key);
/** What the unit hears of an image: no channel boxes, no presets with a whole page, nothing for a part that is Off. */
const heard = (k, d, whole) => { const x = Uint8Array.from(d), z = PAGES[k].init(), P = PAGES[k], ch = P.parts && P.channels(z); for (const p of P.params) if (p.wire.local || (whole && p.wire.once) || (ch && !ch[p.part] && !OFF_TOO(p))) x[p.offset] = z[p.offset]; return x; };
function chance(k) { const d = PAGES[k].init(); for (const p of PAGES[k].params) { if (p.wire.local) continue; const l = choices(p, d); write(p, d, l[rnd(l.length)]); } return d; }

test('five units, one definition', () => { for (const d of ALL) { assert.deepEqual(d.objects.map((o) => o.key), KEYS); assert.equal(d.sendOnly, true); } assert.equal(new Set(ALL.map((d) => d.coverage)).size, 5); });

test('every setting reaches the unit alone, with its lowest, highest and one other value', () => {
  for (const k of KEYS) {
    const u = unit(k), d = PAGES[k].init(); if (k === 'keyboard') assert.equal(PAGES[k].channels(d).filter(Boolean).length, 14);
    for (const p of PAGES[k].params) {
      if (p.wire.local) continue; const l = choices(p, d), off = PAGES[k].parts && !PAGES[k].channels(d)[p.part] && !OFF_TOO(p);
      for (const v of new Set([l[0], l.at(-1), l[rnd(l.length)]])) {
        write(p, d, v); const msgs = obj(k).sendParam(p, v, d, {}); assert.equal(msgs.length > 0, !off, p.key); feed(u, msgs);
        assert.equal(u.unknown.length, 0, `${p.key} ${v}: ${hex(msgs)}`); assert.deepEqual([...u.pages[k]], [...heard(k, d)], `${p.key} = ${v}: ${hex(msgs)}`);
        for (const m of msgs) { assert.equal(def.neverSend(m), null); if (m[0] === 0xf0) { assert.ok(m.slice(1, -1).every((b) => b < 128)); if (m[1] === 0x26) assert.ok(!/unknown/.test(def.describe(m)), hex([m])); } }
      }
    }
  }
});

test('a whole page goes out and is read back from a file, also after other channels were set', () => {
  for (const k of KEYS) for (let n = 0; n < 3; n++) {
    const d = chance(k), P = PAGES[k], u = feed(unit(k), obj(k).sendAll.build(d, {})); assert.equal(u.unknown.length, 0, k); assert.deepEqual([...u.pages[k]], [...heard(k, d, true)], k);
    if (n && P.at.channel !== undefined) d[P.at.channel] = 7; if (n && k === 'keyboard') d[P.at(4, 'channel')] = 0;
    const file = obj(k).toSyx(d); assert.deepEqual([...obj(k).fromSyx(file)], [...heard(k, d, true)], k); const items = def.libraryItems(file); assert.deepEqual(items.map((i) => i.object), [k]); assert.equal(hex(items[0].msgs), hex(file));
  }
  assert.deepEqual(def.libraryItems([Uint8Array.of(0xb0, 7, 100)]), []);
});

test('the messages are those of the program', () => {
  const of = (k, key, v, d = PAGES[k].init()) => { const p = PAGES[k].params.find((x) => x.key === key); write(p, d, v); return hex(T.messagesOf(k, p.wire, d)); };
  assert.equal(of('gm', 'p2.volume', 9), 'b20709'); assert.equal(of('gm', 'p2.efx', 127), 'f0267b1a05027ff7'); assert.equal(of('gm', 'p2.voicetron', 1), 'f0267b33000201f7'); assert.equal(of('gm', 'p0.bank', T.GROOVE), 'b00004 c000'); assert.equal(of('gm', 'p9.sound', 7), 'b90000 c907'); assert.equal(of('gm', 'p2.bank', 16), 'f0267b33000200f7 b20048 c201'); assert.equal(of('gm', 'p9.velocity', 80), 'f04100421240101a5046f7'); assert.equal(of('gm', 'p2.touch.vibrato', 5), 'f0410042124023240574f7');
  assert.equal(of('keyboard', 'p0.bank', T.PRESETS + 1), 'b00001 c000'); assert.equal(of('keyboard', 'p13.efx', 127), 'f0267b19050d7ff7'); assert.equal(of('keyboard', 'p4.efx', 0), 'f0267b1c050400f7'); assert.equal(of('keyboard', 'p10.efx', 127), 'f0267b1c05027ff7'); assert.equal(of('keyboard', 'p15.efx', 127), 'f0267b1b050f7ff7'); assert.equal(of('keyboard', 'p10.velocity', 64), 'f04100421240131a4053f7'); assert.equal(of('keyboard', 'p4.cutoff', 80), 'b46301 b46220 b40650');
  assert.equal(of('effects', 'rev.level', 5), 'f0267b020505f7'); assert.equal(of('effects', 'rev.macro', 2), 'f041004212400130020df7'); assert.equal(of('effects', 'eq.gain0', 6), 'b06337 b06208 b00606'); assert.equal(of('effects', 'split', 60), 'f0267b03003cf7');
  assert.equal(of('efx', 'efx2.dist.on', 1), 'f0267b2e050101f7'); assert.equal(of('efx', 'efx2.dist.preset', 3), 'f0267b110503f7'); assert.equal(of('efx', 'efx1.eq.gain0', 20), 'b0633a b06272 b00614'); assert.equal(of('efx', 'hq.algorithm', 22), 'b0633d b06215 b00616');
  assert.equal(of('micro', 'eq.gain0', 24), 'b36370 b36261 b30618'); assert.equal(of('voicetron', 'v2.volume', 80), 'b36363 b36208 b30650'); assert.equal(of('drums', 'n36.level', 5), 'b9631a b96224 b90605');
  assert.equal(hex([T.button(0x67, true), T.foot(0x9f, true), T.foot(5, false)]), 'f0267c03677ff7 f0267905011f7ff7 f02679050005 00f7'.replace('0005 00', '000500')); assert.equal(hex(T.registrationMessages(3, 2, 130)), 'b20009 c201'); assert.equal(hex(T.programMessages(1, 42, 6)), 'b0002a c006');
});

test('the panel has every button and foot switch function once, except those that can delete or overwrite', () => {
  const all = (l) => l.flatMap(([, x]) => x.map(([n]) => n)), b = all(T.BUTTONS), f = all(T.FEET);
  assert.deepEqual([...b, ...T.NO_BUTTON.keys()].sort((x, y) => x - y), Array.from({ length: 128 }, (_, i) => i)); assert.deepEqual([...f, ...T.NO_FOOT.keys()].sort((x, y) => x - y), Array.from({ length: 176 }, (_, i) => i));
  for (const n of b) { assert.equal(def.neverSend(T.button(n, true)), null); assert.equal(def.skipOnSend(T.button(n, false)), null); assert.match(def.describe(T.button(n, true)), /button .* pressed/); }
  for (const n of f) { assert.equal(def.neverSend(T.foot(n, true)), null); assert.match(def.describe(T.foot(n, true)), /foot switch .* pressed/); }
});

test('a part with a sound of the bank Grooves becomes a voice part again, and stays a drum part when the whole page goes out', () => {
  const d = PAGES.gm.init(), at = (k) => PAGES.gm.params.find((p) => p.key === k), go = (k, v) => { write(at(k), d, v); return hex(T.messagesOf('gm', at(k).wire, d)); };
  assert.equal(go('p2.bank', T.GROOVE), 'b20004 c200'); assert.match(hex(T.allOf('gm', d)), /f0267b33000200f7 b20004 c200/); assert.equal(go('p2.voicetron', 1), 'f0267b33000201f7'); assert.equal(go('p2.bank', 1), 'b20001 c200'); assert.equal(go('p2.voicetron', 0), 'f0267b33000200f7'); assert.equal(go('p2.sound', 3), 'f0267b33000200f7 b20001 c203');
  const u = unit('gm'); u.handle(Uint8Array.from([0xf0, 0x41, 0, 0x42, 0x12, 0x40, 0x23, 0x10, 0x4c, 0x41, 0xf7])); assert.equal(u.pages.gm[at('p2.range').offset], 12, 'the bend range as a GS message');
});

test('Save, Enter, Disk, Record and presses in an unknown form never go out', () => {
  for (const n of T.NO_BUTTON.keys()) for (const v of [true, false]) assert.ok(def.neverSend(T.button(n, v)), n.toString(16)); for (const n of T.NO_FOOT.keys()) assert.ok(def.neverSend(T.foot(n, true)));
  for (const t of [0x6a, 0x70, 0x79]) assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x7c, t, 0x7f, 0xf7)), 'a tab that stands for one of them'); assert.equal(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x7c, 0x4d, 0x7f, 0xf7)), null);
  assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x7c, 5, 0x0d, 0x7f, 0xf7))); assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x79, 3, 5, 0x7f, 0xf7)));
  assert.ok(def.skipOnSend(T.sx(0x6e, 1))); assert.ok(def.recognise(T.sx(2, 64)));
  for (const m of [[0xf0, 0x26, 0x7a, 7, 0, 64, 0xf7], [0xf0, 0x41, 0x7b, 7, 0, 64, 0xf7], [0xf0, 0x26, 0xf7], [0xb0, 7, 1]]) { assert.ok(!def.recognise(Uint8Array.from(m))); assert.equal(def.describe(Uint8Array.from(m)), null); }
});

test('Start values asks first; every action sends', async () => {
  for (const o of def.objects) for (const a of o.actions) assert.equal(a.sends, true);
  const g = { objectData: { gm: chance('gm') }, setObjectData(k, d) { this.objectData[k] = d; } }, u = unit('gm'); let answer = false, n = 0; const run = () => obj('gm').actions[0].run({ g, confirm: async () => answer, send: (l) => { n++; feed(u, l); } });
  assert.equal(await run(), false); assert.equal(n, 0); answer = true; await run(); assert.deepEqual([...g.objectData.gm], [...PAGES.gm.init()]); assert.deepEqual([...u.pages.gm], [...PAGES.gm.init()]);
});

test('the lists, and the sounds in the shared model of the Head Library', () => {
  for (const b of BANKS) { assert.equal(new Set(b.sounds.map(([v]) => v)).size, b.sounds.length); assert.ok(b.sounds.every(([v, l]) => v >= 0 && v < 128 && /^[\x20-\x7e]+$/.test(l)), b.label); } assert.equal(BANKS[0].sounds.length, 128);
  const has = (i, cc, program, name) => assert.ok(ALL[i]._test.BANKS.some((b) => b.bank === cc && b.takes === (cc < 3 && /Preset/.test(b.label) ? 'r' : b.takes) && b.sounds.some(([v, l]) => v === program && l.endsWith(name))), `${i} ${cc} ${program} ${name}`);
  has(1, 0, 0, 'Grand Piano'); has(1, 0, 7, 'Room'); has(0, 64, 1, 'Classic Grand'); assert.deepEqual(ALL.map((d) => d._test.BANKS.filter((b) => b.takes === 'v').map((b) => b.label).join(' ')), ['Bank A Bank B Bank C Bank D Bank E', ...[1, 0, 1, 1].map((f) => `Bank A Bank B Bank C Bank D Bank E${f ? ' Bank F' : ''}`)]);
  for (const k of ['gm', 'keyboard']) {
    const o = obj(k), d = chance(k), c = o.toCommon(d); assert.equal(c.kind, 'performance'); assert.deepEqual([...o.fromCommon(c).data], [...d]);
    const foreign = { ...c, extra: {}, parts: Array.from({ length: 5 }, () => ({ on: true, drum: false, name: 'Grand Piano', pan: -1, level: 0.5, transpose: 90 })) }, r = o.fromCommon(foreign); assert.equal(r.data.length, d.length); assert.ok(PAGES[k].params.every((p) => choices(p, r.data).includes(p.get ? p.get(r.data) : r.data[p.offset]))); assert.ok(r.report.approximated.some((x) => /5 with/.test(x)));
  }
});
