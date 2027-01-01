// Ketron Audya editor against a reader of its messages (class Unit): every setting, both inputs, shared channels, files, the panel, what must
// not go out. The unit's own OS takes the same messages in tests/ketron-audya-emu.test.js. docs/devices/ketron-audya.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
const def = (await import('../js/devices/defs/ketron-audya.js')).default;
const T = def._test, { PAGES, Unit, BANKS } = T, KEYS = Object.keys(PAGES), obj = (k) => def.objects.find((o) => o.key === k), hex = (l) => l.map((m) => Buffer.from(m).toString('hex')).join(' ');
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
const unit = (k) => new Unit(k === 'keyboard' ? 'keyboard' : 'gm'), feed = (u, l) => { for (const m of l) u.handle(m); return u; };
const choices = (p, d) => (p.dynamic?.(d).options ?? p.options)?.map(([v]) => v) ?? Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
const write = (p, d, v) => { if (p.set) p.set(d, v); else d[p.offset] = v; };
const local = (k) => PAGES[k].params.filter((p) => p.wire.local), once = (k) => PAGES[k].params.filter((p) => p.wire.once);
/** Without what the unit does not hear: the channel boxes of the pages, and presets on a whole page. */
const heard = (k, d, whole) => { const x = Uint8Array.from(d), z = PAGES[k].init(); for (const p of [...local(k), ...(whole ? once(k) : [])]) x[p.offset] = z[p.offset]; return x; };
function chance(k) { const d = PAGES[k].init(); for (const p of PAGES[k].params) { if (p.label === 'Receive' || p.dynamic?.(d).hidden) continue; const l = choices(p, d); write(p, d, l[rnd(l.length)]); } return d; }

test('every setting reaches the unit alone, with its lowest, highest and one other value', () => {
  for (const k of KEYS) {
    const u = unit(k), d = PAGES[k].init();
    for (const p of PAGES[k].params) {
      if (p.wire.local || (k === 'gm' && ![0, 9, 15].includes(p.part))) continue;
      const l = choices(p, d);
      for (const v of new Set([l[0], l.at(-1), l[rnd(l.length)]])) {
        if (p.key.endsWith('.sound') && p.dynamic(d).hidden) continue;
        write(p, d, v); const msgs = obj(k).sendParam(p, v, d, {}); assert.ok(msgs.length, p.key); feed(u, msgs);
        assert.equal(u.unknown.length, 0, `${p.key} ${v}: ${hex(msgs)}`); assert.ok(T.same(u.pages[k], heard(k, d)), `${p.key} = ${v}: ${hex(msgs)}`);
        for (const m of msgs) { assert.equal(def.neverSend(m), null); if (m[0] === 0xf0) { assert.ok(def.describe(m) && !/unknown/.test(def.describe(m)), hex([m])); assert.ok(m.slice(1, -1).every((b) => b < 128)); } }
      }
    }
  }
});

test('a whole page goes out and is read back from a file, also with shared channels and parts that are Off', () => {
  for (const k of KEYS) for (let n = 0; n < 3; n++) {
    const d = chance(k); if (PAGES[k].parts && n) PAGES[k].rx.forEach((o, i) => { d[o] = n === 1 ? 2 + (i & 1) : rnd(17); });
    const msgs = obj(k).sendAll.build(d, {}), u = feed(unit(k), msgs); assert.equal(u.unknown.length, 0, k); assert.ok(T.same(u.pages[k], heard(k, d, true)), `${k} ${n}`);
    const file = obj(k).toSyx(d); assert.ok(T.same(obj(k).fromSyx(file), heard(k, d, true)), k); const items = def.libraryItems(file); assert.deepEqual(items.map((i) => i.object), [k]);
  }
  assert.deepEqual(def.libraryItems([Uint8Array.of(0xb0, 7, 100)]), []);
});

test('a part among others on its channel changes alone; a part that is Off stays Off', () => {
  for (const k of ['gm', 'keyboard']) {
    const P = PAGES[k], d = P.init(), p = (i, l) => P.params.find((q) => q.part === i && q.label === l), a = k === 'gm' ? 2 : P.parts.findIndex((x) => x.title === 'Voice 1'), off = a + 3; for (const i of [a, a + 1, a + 2]) d[P.rx[i]] = 1; d[P.rx[off]] = 0;
    const u = feed(unit(k), T.allOf(k, d)); for (const [i, l, v] of [[a + 1, 'Volume', 11], [off, 'Pan', 3], [a, 'Cutoff', 99], [a, 'Sound', 40]]) { write(p(i, l), d, v); feed(u, T.messagesOf(k, p(i, l).wire, d)); assert.ok(T.same(u.pages[k], d), `${k} ${i} ${l}`); }
  }
});

test('the messages are those of the manual and of the OS', () => {
  const by = (k, key) => PAGES[k].params.find((p) => p.key === key), of = (k, key, v, d = PAGES[k].init()) => { write(by(k, key), d, v); return hex(T.messagesOf(k, by(k, key).wire, d)); };
  assert.equal(of('gm', 'p1.rx', 0), 'f0267b12000100f7'); assert.equal(of('gm', 'p1.volume', 9), 'b10709'); assert.equal(of('gm', 'p1.bank', 18), 'f0267b33000101f7');
  assert.equal(of('gm', 'p1.bank', T.DRUMS), `f0267b0f000101f7 b100${BANKS[T.DRUMS].bank.toString(16).padStart(2, '0')} c1${BANKS[T.DRUMS].sounds[0][0].toString(16).padStart(2, '0')}`); assert.ok(!of('gm', 'p9.sound', BANKS[T.DRUMS].sounds[1][0]).includes('f0'), 'part 10 refuses the drum message');
  assert.equal(of('master', 'transpose', 66), 'f0267b070042f7'); assert.equal(of('master', 'tune', 100), 'f0267b0c000604f7'); assert.equal(of('effects', 'right.cho', 2), 'f0267b110302f7'); assert.equal(of('micro', 'm1.level', 5), 'f0267b010305f7'); assert.equal(of('drums', 'n36.level', 7), 'ba631a ba6224 ba0607');
  assert.equal(hex([T.songMessage(123), T.button(0x67, true), T.button(0x67, false), T.foot(0x2b, true)]), 'f0267b0b000117f7 f0267c03677ff7 f0267c036700f7 f02679032b7ff7'); assert.equal(hex(T.registrationMessages(130, 15).map((m) => Uint8Array.from(m))), 'bf0001 cf01');
  assert.ok(!PAGES.drums.params[0].options.some(([v]) => v === 10));
});

test('the panel has every button and foot switch once, except those that can delete or overwrite', () => {
  const all = (l) => l.flatMap(([, x]) => x.map(([n]) => n)), b = all(T.BUTTONS), f = all(T.FEET);
  assert.deepEqual([...b, ...T.NO_BUTTON.keys()].sort((x, y) => x - y), Array.from({ length: 128 }, (_, i) => i)); assert.deepEqual([...f, ...T.NO_FOOT].sort((x, y) => x - y), Array.from({ length: 128 }, (_, i) => i));
  for (const n of b) { assert.equal(def.neverSend(T.button(n, true)), null); assert.equal(def.skipOnSend(T.button(n, false)), null); assert.match(def.describe(T.button(n, true)), /button .* pressed/); } for (const n of f) assert.equal(def.neverSend(T.foot(n, true)), null);
});

test('Save, delete, format, record, style by name and bulk loads never go out', () => {
  for (const n of T.NO_BUTTON.keys()) for (const v of [true, false]) { assert.ok(def.neverSend(T.button(n, v)), n.toString(16)); assert.ok(def.skipOnSend(T.button(n, v))); }
  for (const n of T.NO_FOOT) assert.ok(def.neverSend(T.foot(n, true)));
  for (const t of [[0x6a], [0x70], [0x79]]) assert.ok(def.neverSend(Uint8Array.of(0xf0, 0x26, 0x7c, t[0], 0x7f, 0xf7)), 'a button of the SD series that stands for one of them');
  assert.ok(def.neverSend(T.sy(0x60, 65, 0))); assert.ok(def.neverSend(T.sy(0x61, 1, 65, 0))); assert.ok(def.neverSend(Uint8Array.of(0xf0, 0, 0x20, 1, 0xf7)));
  assert.ok(def.skipOnSend(T.sx(0x6e, 1))); assert.ok(def.recognise(T.sx(7, 64)));
  for (const m of [[0xf0, 0x26, 0x7a, 7, 0, 64, 0xf7], [0xf0, 0x41, 0x7b, 7, 0, 64, 0xf7], [0xf0, 0x26, 0xf7], [0xb0, 7, 1]]) { assert.ok(!def.recognise(Uint8Array.from(m))); assert.equal(def.describe(Uint8Array.from(m)), null); }
});

test('Start values asks first; every action sends', async () => {
  for (const o of def.objects) for (const a of o.actions) assert.equal(a.sends, true);
  const g = asContext({ objectData: { gm: chance('gm') }, setObjectData(k, d) { this.objectData[k] = d; } }), u = unit('gm'); let answer = false, n = 0; const run = () => obj('gm').actions[0].run({ g, confirm: async () => answer, send: (l) => { n += l.length; feed(u, l); } });
  assert.equal(await run(), false); assert.equal(n, 0); answer = true; await run(); assert.ok(T.same(g.objectData.gm, PAGES.gm.init())); assert.ok(T.same(u.pages.gm, PAGES.gm.init()));
});

test('the lists, and the sounds in the shared model of the Head Library', () => {
  for (const b of BANKS) { assert.equal(new Set(b.sounds.map(([v]) => v)).size, b.sounds.length); assert.ok(b.sounds.every(([v, l]) => v >= 0 && v < 128 && /^[\x20-\x7e]+$/.test(l)), b.label); }
  for (const k of ['gm', 'keyboard']) {
    const o = obj(k), d = chance(k), c = o.toCommon(d); assert.equal(c.kind, 'performance'); assert.ok(T.same(o.fromCommon(c).data, d));
    const foreign = { ...c, extra: {}, parts: Array.from({ length: 5 }, () => ({ on: true, drum: false, name: 'Grand Piano', pan: -1, level: 0.5, transpose: 90 })) }, r = o.fromCommon(foreign); assert.equal(r.data.length, PAGES[k].size); assert.ok(r.report.approximated.length); assert.deepEqual(o.fromCommon({ parts: [] }).data, o.init());
  }
});

test('the buttons of the Panel pages go through the send queue of the page', async () => {
  const { installFakeDom } = await import('./helpers/fakedom.js'); installFakeDom();
  const audya = await import('../js/devices/defs/ketron-audya-panel.js'), sd = await import('../js/devices/defs/ketron-sd-panel.js');
  for (const page of [audya.panelPage, sd.panelPage('SD9')]) {
    const root = document.createElement('div'); Object.getPrototypeOf(root).querySelector ??= function (s) { return this.findAll((e) => s.toUpperCase().split(/, ?/).includes(e.tagName))[0] ?? null; };
    const sent = [], g = asContext({ connected: true, ctx: {}, objectData: {}, client: { send: async (b) => { sent.push(b); return { sent: true }; }, sendNow: (b) => sent.push(b) } });
    page(root, g); const first = root.findAll((e) => e.tagName === 'BUTTON')[0]; first.click(); assert.equal(sent.length, 2, first.textContent);
  }
});
