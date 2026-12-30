// Yamaha CP88 / CP73 and CK61 / CK88 (from their manuals): messages, every setting, voices, memories, the panel, the dump, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam, parseShown } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import * as P88 from '../js/devices/defs/yamaha-cp88-params.js';
import * as PCK from '../js/devices/defs/yamaha-ck-params.js';

const [CP88, CK] = await Promise.all(['cp88', 'ck61'].map(async (n) => (await import(`../js/devices/defs/yamaha-${n}.js`)).default)), UNITS = [CP88, CK];
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (def, key) => def.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, section) => o.params.find((p) => p.label === label && (!section || p.section === section));
const text = (p, d) => { const v = shown(p, d), x = readParam(d, p); return v.options ? v.options.find(([o]) => o === x)?.[1] : formatParam(v, x); };
function open(def) {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { collect, complete }) => { const messages = handle(b).filter((x) => collect(null, x)).map((raw) => ({ raw })); if (!messages.length || !complete(messages)) throw new Error('no reply'); return { messages }; };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('messages as the manuals print them; the unit\'s way to sum a block is learned', () => {
  const F = CP88.format; F.forget();
  assert.deepEqual(F.ask([0x0e, 3, 5], ctx), [0xf0, 0x43, 0x20, 0x7f, 0x1c, 8, 0x0e, 3, 5, 0xf7]);
  assert.deepEqual(CK.format.change([0x50, 1, 0x17], [36], { deviceId: 2 }), [0xf0, 0x43, 0x12, 0x7f, 0x1c, 0x0b, 0x50, 1, 0x17, 36, 0xf7]);
  assert.deepEqual(F.bulk([0x20, 0x40, 0], [1, 2], ctx), [0xf0, 0x43, 0, 0x7f, 0x1c, 0, 6, 8, 0x20, 0x40, 0, 1, 2, -(8 + 0x60 + 3) & 127, 0xf7]);
  const other = [0xf0, 0x43, 0, 0x7f, 0x1c, 0, 2, 8, 0x20, 0x40, 0, 1, 2, -(2 + 0x60 + 3) & 127, 0xf7], m = F.parse(other); // counts the data alone, sums what the manual says
  assert.ok(m.ok); F.learn(m); assert.deepEqual(F.bulk([0x20, 0x40, 0], [1, 2], ctx), other); F.forget();
  const bad = [...other]; bad[13] ^= 1; assert.equal(F.parse(bad).ok, false); assert.equal(CK.recognise(Uint8Array.from(other)), false); assert.ok(CP88.recognise(Uint8Array.from(other)));
  for (const [def, codes] of [[CP88, [0x59, 0x5a]], [CK, [0x62, 0x63]]]) { const [id] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.ok(def.identity(id)); for (const c of codes) { id[8] = c; assert.ok(def.identity(id)); } id[8] = 0x54; assert.ok(!def.identity(id)); }
  for (const at of [[0x20, 0x70, 0], [0x0d, 0, 0], [0x70, 0, 0]]) assert.ok(CP88.neverSend(Uint8Array.from(F.change(at, [0], ctx))));
});

test('the blocks have the byte counts of the manuals', () => {
  const sum = (L) => L.blocks.map((b) => [b.at.map((x) => x.toString(16).padStart(2, '0')).join(''), b.len].join(':'));
  assert.deepEqual(sum(P88.SOUND), ['460000:48', '4a0000:16', '4a0100:16', '4a0200:16', '4a0300:16', '500000:24', '500100:24', '500200:24', '501000:28', '501100:28', '501200:28']); assert.deepEqual(sum(P88.SYSTEM), ['200000:48', '204000:20']);
  assert.deepEqual(sum(PCK.SOUND), ['007f00:4', '460000:83', '464000:20', '461000:255', '4a0000:16', '4a0100:16', '4a0200:16', '4a0300:16', '500000:105', '500100:105', '500200:105']); assert.deepEqual(sum(PCK.SYSTEM), ['200000:56', '204000:20']);
  assert.deepEqual([P88.VOICES.length, PCK.VOICES.length, PCK.PART_FX.length, PCK.INPUT_FX.length], [57, 363, 36, 35]);
  assert.deepEqual([13, 27, 47, 109, 167, 209, 274, 325, 351].map((v) => PCK.VOICES[v]), ['78Rd', 'H', 'BrassSection1', 'Classic Gt', 'Section Str 1', 'Bell Pad 1', 'Dancy Hook', 'Marimba 1', 'Kalimba']); assert.equal(PCK.VOICES[362], 'Agogo');
});

test('CP88: a voice in both ways of counting, and in the advanced mode', () => {
  const S = object(CP88, 'sound'), d = S.init(), cat = param(S, 'Category', 'sec1'), voice = param(S, 'Voice', 'sec1'), o = P88.SOUND.at('sec1');
  assert.equal(text(cat, d), 'Rd'); assert.equal(text(voice, d), '01 78Rd'); writeShown(d, cat, 3, ctx); writeShown(d, voice, 20, ctx);
  assert.equal(text(voice, d), '03 DX FTine'); assert.deepEqual([d[o], d[o + 4]], [7, 20]); assert.deepEqual(list(S.sendParam(voice, 20, d, ctx)).map((m) => m.slice(6, 10)), [[0x50, 1, 0, 7], [0x50, 1, 4, 20]]);
  const r = S.init(); for (const s of [0, 1, 2]) r.fill(0, P88.SOUND.at(`sec${s}`), P88.SOUND.at(`sec${s}`) + 5); // a unit that counts within the section
  assert.equal(text(voice, r), '01 78Rd'); writeShown(r, cat, 3, ctx); writeShown(r, voice, 20, ctx); assert.deepEqual([r[o], r[o + 4]], [3, 2]); assert.equal(text(voice, r), '03 DX FTine');
  writeShown(d, param(S, 'Advanced mode', 'sec1'), 1, ctx); assert.ok(shown(cat, d).hidden); assert.equal(shown(voice, d).options.length, 57); writeShown(d, voice, 0, ctx); assert.equal(text(voice, d), 'Grand Piano 01 CFX'); assert.equal(d[o + 5], 0); assert.equal(d[o + 4], 20);
  P88.learn(r); const own = S.init(); assert.deepEqual([own[o], own[o + 1]], [0, 0]); P88.forget();
});

test('CK61: voices by category, drawbars with the organ flutes, the names of the effect knobs', () => {
  const S = object(CK, 'sound'), d = S.init(), cat = param(S, 'Category', 'part0'), voice = param(S, 'Voice', 'part0'), bars = param(S, "16'", 'part0'), o = PCK.SOUND.at('part0');
  assert.equal(text(voice, d), '01 CFX Stereo'); assert.ok(shown(bars, d).hidden); writeShown(d, cat, 2, ctx); assert.equal(text(voice, d), '01 H'); assert.ok(!shown(bars, d).hidden);
  writeShown(d, cat, 6, ctx); writeShown(d, voice, 273, ctx); assert.deepEqual([d[o], d[o + 13], d[o + 14]], [6, 2, 17]); assert.equal(text(voice, d), '65 ZEN'); assert.deepEqual(list(S.sendParam(voice, 273, d, ctx)).map((m) => m.slice(6, -1)), [[0x50, 0, 0, 6], [0x50, 0, 13, 2, 17]]);
  const fx = S.params.filter((p) => p.section === 'part0' && p.group === 'Effect 1'), names = () => fx.map((p) => shown(p, d).label); writeShown(d, fx[1], 22, ctx); assert.deepEqual(names(), ['Effect 1', 'Type', 'Distortion', 'Resonance']); assert.equal(text(fx[1], d), 'Pedal Wah');
  const e = S.params.filter((p) => p.group === 'Input effect 1'); assert.equal(text(e[0], d), 'Thru'); assert.ok(shown(e[1], d).hidden);
  const [, folder, file] = S.nameField; file.set(d, 'one.wav'); folder.set(d, 'loops'); assert.deepEqual([folder.get(d), file.get(d)], ['loops', 'one.wav']); folder.set(d, '/'); assert.deepEqual([folder.get(d), file.get(d)], ['/', 'one.wav']); folder.set(d, 'loops'); assert.equal(file.send(d, ctx)[0].length, 13 + 10); assert.deepEqual(S.fromSyx(CK.messages(d, ctx)), d);
  const t = (k) => text(param(S, k), d); assert.equal(t('Tempo'), '120.0'); assert.equal(t('Threshold'), '-45 dB'); assert.equal(t('Low frequency'), '80 Hz'); const Y = object(CK, 'system'); assert.equal(text(param(Y, 'Output gain'), Y.init()), '0 dB'); assert.equal(text(param(Y, 'Master tune'), Y.init()), '440.00 Hz');
});

UNITS.forEach((def) => {
  const { name } = def;
  test(`${name}: every setting has a page and goes into the unit; both ends`, () => {
    let n = 0;
    for (const o of def.objects) {
      assert.deepEqual(o.fromSyx(list(o.key === 'sound' ? def.messages(o.init(), ctx) : o.sendAll.build(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.deepEqual(o.params.filter((p) => !p.group || !o.sections.some((s) => s.key === p.section)).map((p) => p.key), []); assert.deepEqual(o.sections.filter((s) => !o.params.some((p) => p.section === s.key)), []);
      const { sim, api } = open(def), d = o.init(); api.send(o.sendAll.build(d, ctx));
      for (const end of [-1, 0]) for (const p of o.params) {
        const v = shown(p, d); if (v.hidden) continue;
        const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
        writeShown(d, p, x, ctx); api.send(o.sendParam(p, x, d, ctx)); assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); n++;
        const s = shown(p, d); if (s.parse) assert.equal(s.parse(formatParam(s, x)), x, `${p.key} ${formatParam(s, x)}`);
      }
      assert.deepEqual(d, Uint8Array.from(sim.mem[o.key]), o.key);
    }
    assert.ok(n > 400, String(n)); assert.ok(def.fromDocs && def.coverage.includes('not checked') && def.unitSetup.length === 4);
  });

  test(`${name}: memories, names, the dump and its parts`, async () => {
    const o = open(def), S = object(def, 'sound'), Y = object(def, 'system');
    for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size);
    const d = S.setName(S.init(), 'Kept'); S.slots.store(19, 7, ctx, d).forEach(o.handle); assert.deepEqual(await S.slots.fetch(o.api, 19, 7), d); assert.equal(await S.slots.fetchName(o.api, 19, 7), 'Kept');
    S.slots.recall(2, 1, ctx).forEach(o.handle); assert.equal(S.name(await S.fetch(o.api)), await S.slots.fetchName(o.api, 2, 1));
    const b = Uint8Array.from(d); S.nameField[0].set(d, 'Stage one'); assert.equal(S.nameField[0].send(d, ctx, b).length, 8);
    const msgs = [];
    for (const s of fullDumpSteps(def)) { const got = list(s.bytes(ctx)).flatMap((x) => o.handle(x)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
    const all = def.libraryItems(msgs); assert.equal(all.length, 161); assert.ok(all.every((x) => x.object && x.msgs.length)); assert.equal(all[8].label, 'Live Set 2-1');
    const s = await Y.fetch(o.api); s[0x16] = 0; const out = Y.sendAll.build(s, ctx); assert.equal(def.format.parse(out[0]).data[0x16], 1); // a whole send leaves the ports
  });

  test(`${name}: the page follows the panel`, () => {
    const g = { objectData: { sound: object(def, 'sound').init(), system: object(def, 'system').init() }, transport: { fns: [], on(_e, f) { this.fns.push(f); return () => {}; } }, emit() {} }; def.status(g); const cc = (c, v) => g.transport.fns.forEach((f) => f(Uint8Array.of(0xb0, c, v)));
    const S = object(def, 'sound'), Y = object(def, 'system'), t = (o, l, s) => text(param(o, l, s), g.objectData[o.key]);
    if (def === CP88) { cc(18, 23); cc(103, 60); cc(104, 127); cc(109, 86); cc(88, 127); cc(89, 63); assert.deepEqual([t(S, 'Voice', 'sec1'), t(S, 'Split', 'sec0'), t(S, 'Octave', 'sec0'), t(S, 'Type', 'sec1'), t(Y, 'Mid'), t(Y, 'Mid frequency')], ['05 DX Mellow', 'left hand', '+2', 'Pedal wah', '+12 dB', '1.0 kHz']); } else {
      cc(27, 33); cc(9, 100); cc(88, 0); assert.deepEqual([t(S, 'Volume', 'part1'), t(S, 'Speed', 'common'), t(Y, 'High')], ['33', 'fast', '-12 dB']); cc(9, 64); assert.equal(t(S, 'Stop'), 'on');
      g.objectData.sound[PCK.SOUND.at('common', 0x10)] = 1; cc(88, 127); assert.deepEqual([t(Y, 'High'), text(S.params.find((p) => p.key === 'eq_10'), g.objectData.sound)], ['-12 dB', '+12 dB']);
    }
  });

  test(`${name}: the shared sound model`, () => {
    const S = object(def, 'sound'), d = def.simulate().mem.sounds[3], c = S.toCommon(d); assert.equal(c.keyMode, 'split'); assert.deepEqual(S.fromCommon(c, null).data, d);
    const plain = S.fromCommon({ kind: 'performance', name: 'Two', keyMode: 'split', splitPoint: 48, parts: [{ name: 'Bass', level: 0.5, low: 0, high: 47 }, { name: 'rom:Wurlitzer', low: 48, high: 127 }], fx: { delay: { type: 'analog delay', level: 0.5, time: 1 } } }, null), back = S.toCommon(plain.data);
    assert.equal(back.splitPoint, 48); assert.deepEqual(back.parts.filter((p) => p.on).map((p) => [p.low, p.high, /Bass|Wr/.test(p.name)]).sort((a, b) => a[0] - b[0]), [[0, 47, true], [48, 127, true]]); assert.equal(back.fx.delay.type, 'analog delay'); assert.ok(S.category(plain.data));
    const one = S.fromCommon({ kind: 'patch', osc: [{ wave: 'rom:Rhodes Electric Piano 1' }], amp: { level: 1 } }, null); assert.ok(S.toCommon(one.data).parts.find((p) => p.on).name === '78Rd');
  });
});
