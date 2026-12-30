// Yamaha CP88 / CP73 and CK, YC: messages, every setting, voices, memories, the panel, the dump, the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam, parseShown } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import * as P88 from '../js/devices/defs/yamaha-cp88-params.js';
import * as PCK from '../js/devices/defs/yamaha-ck-params.js';
import * as PYC from '../js/devices/defs/yamaha-yc-params.js';

const [CP88, CK, YC] = await Promise.all(['cp88', 'ck61', 'yc61'].map(async (n) => (await import(`../js/devices/defs/yamaha-${n}.js`)).default)), UNITS = [CP88, CK, YC];
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (def, key) => def.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, section) => o.params.find((p) => p.label === label && (!section || p.section === section));
const text = (p, d) => { const v = shown(p, d), x = readParam(d, p); return v.options ? v.options.find(([o]) => o === x)?.[1] : formatParam(v, x); };
function open(def) {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { collect, complete }) => { const messages = handle(b).filter((x) => collect(null, x)).map((raw) => ({ raw })); if (!messages.length || !complete(messages)) throw new Error('no reply'); return { messages }; };
  return { sim, handle, api: { g: { objectData: {}, client: { request } }, ctx, send: (out) => list(out).forEach(handle) } };
}

test('messages as the programs of the units take them', () => {
  const F = CP88.format;
  assert.deepEqual(F.ask([0x0e, 3, 5], ctx), [0xf0, 0x43, 0x20, 0x7f, 0x1c, 8, 0x0e, 3, 5, 0xf7]);
  assert.deepEqual(CK.format.change([0x50, 1, 0x17], [36], { deviceId: 2 }), [0xf0, 0x43, 0x12, 0x7f, 0x1c, 0x0b, 0x50, 1, 0x17, 36, 0xf7]);
  const block = [0xf0, 0x43, 0, 0x7f, 0x1c, 0, 6, 8, 0x20, 0x40, 0, 1, 2, -(8 + 0x60 + 3) & 127, 0xf7]; assert.deepEqual(F.bulk([0x20, 0x40, 0], [1, 2], ctx), block); assert.ok(F.parse(block).ok);
  for (const i of [6, 13]) { const bad = [...block]; bad[i] ^= 1; assert.equal(F.parse(bad).ok, false); }
  assert.equal(CK.recognise(Uint8Array.from(block)), false); assert.ok(CP88.recognise(Uint8Array.from(block)));
  for (const [def, codes] of [[CP88, [0x59, 0x5a]], [CK, [0x62, 0x63, 0x78]], [YC, [0x5c, 0x5f, 0x60]]]) {
    const sim = def.simulate(), [id] = sim.handle(Uint8Array.of(0xf0, 0x7e, 0, 6, 1, 0xf7)); assert.deepEqual(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)), []); assert.ok(def.identity.ownId);
    for (const c of codes) { id[8] = c; assert.ok(def.identity(id)); } id[8] = 0x54; assert.ok(!def.identity(id));
    assert.deepEqual(def.format.keep(ctx).slice(8, 11), [0x0d, 0, 0]); assert.ok(!def.neverSend(Uint8Array.from(def.format.keep(ctx)))); const store = object(def, 'sound').slots.store(1, 2, ctx, object(def, 'sound').init()).map((x) => Uint8Array.from(x)), keeps = (l) => l.filter((x) => x[8] === 0x0d).length; assert.equal(keeps(store), 1); assert.equal(keeps(def.tidySend([...store, ...store], ctx)), 1); assert.equal(def.tidySend([...store, ...store], ctx).at(-1)[8], 0x0d);
    assert.ok(def.skipOnSend(store.at(-1)) && !def.skipOnSend(store[0])); assert.match(def.sendQuestion(store).text, /^1 Live Set/); assert.equal(def.sendQuestion(def.messages(object(def, 'sound').init(), ctx)), null); // (a file never writes the flash memory)
    for (const at of [[0x20, 0x70, 0], [0x70, 0, 0], [0x0b, 0x10, 0]]) assert.ok(def.neverSend(Uint8Array.from(def.format.change(at, [0], ctx))));
  }
});

test('the blocks of the three units, their voices', () => {
  const sum = (L) => L.blocks.map((b) => [b.at.map((x) => x.toString(16).padStart(2, '0')).join(''), b.len].join(':')), zones = [0, 1, 2, 3].map((z) => `4a0${z}00:16`);
  assert.deepEqual(sum(P88.SOUND), ['204000:20', '460000:48', '460100:16', ...zones, '500000:24', '500100:24', '500200:24', '501000:28', '501100:28', '501200:28', '502000:16', '502100:16', '502200:16']); assert.deepEqual(sum(P88.SYSTEM), ['200000:48', '204000:20']);
  assert.deepEqual(sum(PCK.SOUND), ['007f00:4', '460000:83', '461000:255', '462000:24', '464000:20', ...zones, '500000:105', '500100:105', '500200:105']); assert.deepEqual(sum(PCK.SYSTEM), ['200000:56', '204000:20']);
  assert.deepEqual(sum(PYC.SOUND), ['007f00:4', '204000:20', '460000:72', ...zones, '500000:36', '501000:20', '501100:20', '600000:58', '600100:58']); assert.deepEqual(sum(PYC.SYSTEM), ['200000:49', '204000:20']);
  assert.deepEqual([P88.VOICES.length, PCK.VOICES.length, PYC.VOICES.length, PCK.PART_FX.length, PCK.INPUT_FX.length], [129, 367, 200, 36, 35]); assert.ok(PYC.VOICES.every(Boolean));
  assert.deepEqual([13, 27, 47, 109, 167, 209, 274, 325, 351, 362, 363].map((v) => PCK.VOICES[v]), ['78Rd', 'H', 'BrassSection1', 'Classic Gt', 'Section Str 1', 'Bell Pad 1', 'Dancy Hook', 'Marimba 1', 'Kalimba', 'Agogo', '74Rd Stage']);
  assert.deepEqual([0, 6, 14, 75, 190].map((v) => PYC.VOICES[v]), ['H1', 'CFX', '78Rd', 'Mini Sub Bass', 'H4']);
});

test('CP88: a voice of the section, and any voice in the advanced mode', () => {
  const S = object(CP88, 'sound'), d = S.init(), cat = param(S, 'Category', 'sec1'), voice = param(S, 'Voice', 'sec1'), o = P88.SOUND.at('sec1');
  assert.equal(text(cat, d), 'Rd'); assert.equal(text(voice, d), '01 78Rd'); writeShown(d, cat, 7, ctx); const third = P88.VOICES.indexOf('DX FTine'); writeShown(d, voice, third, ctx);
  assert.equal(text(voice, d), '03 DX FTine'); assert.deepEqual([d[o], d[o + 4]], [7, 2]); assert.deepEqual(list(S.sendParam(voice, third, d, ctx)).map((m) => m.slice(6, 10)), [[0x50, 1, 0, 7], [0x50, 1, 4, 2]]);
  writeShown(d, param(S, 'Advanced mode', 'sec1'), 1, ctx); assert.ok(shown(cat, d).hidden); assert.equal(shown(voice, d).options.length, 129); assert.equal(readParam(d, voice), third);
  writeShown(d, voice, 128, ctx); assert.deepEqual([d[o + 5], d[o + 0x0c]], [127, 1]); assert.match(text(voice, d), /Imperial\+/);
});

test('YC61: the organ and the keys, the effect knobs, the EQ of the sound', () => {
  const S = object(YC, 'sound'), d = S.init(), org = param(S, 'Voice', 'part0'), voice = param(S, 'Voice', 'part1'), cat = param(S, 'Category', 'part1'), perc = param(S, 'Percussion', 'part0'), k = PYC.SOUND.at('keys0');
  assert.equal(text(org, d), 'H4'); assert.ok(!shown(perc, d).hidden); writeShown(d, org, 3, ctx); assert.ok(shown(perc, d).hidden); assert.equal(text(voice, d), 'Grand: CFX');
  writeShown(d, cat, 2, ctx); writeShown(d, voice, 160, ctx); assert.deepEqual([d[k], d[k + 5], d[k + 6]], [2, 1, 32]); assert.ok(!shown(param(S, 'Detune', 'part1'), d).hidden); writeShown(d, cat, 0, ctx); assert.ok(shown(param(S, 'Detune', 'part1'), d).hidden);
  const size = (x) => YC.messages(x, ctx).length; assert.equal(size(d), 13); d[S.eqSwitch] = 1; assert.equal(size(d), 14); // (the unit sends its own EQ only while it is on)
  const up = param(S, 'Vibrato / chorus', 'part0'), low = S.params.find((p) => p.key === 'lower_12'); writeShown(d, up, 1, ctx); up.after(d, 1, ctx); assert.equal(readParam(d, low), 1); // (one switch for both manuals of an F organ)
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
        if (!writeShown(d, p, x, ctx) && readParam(d, p) !== x) continue; p.after?.(d, x, ctx); api.send(o.sendParam(p, x, d, ctx)); n++;
        const s = shown(p, d); if (s.parse) assert.equal(s.parse(formatParam(s, x)), x, `${p.key} ${formatParam(s, x)}`);
      }
      assert.deepEqual(d, Uint8Array.from(sim.mem[o.key]), o.key);
    }
    assert.ok(n > 400, String(n)); assert.ok(!def.fromDocs && def.coverage.includes('not yet with a unit') && def.unitSetup.length === 4);
  });

  test(`${name}: memories, names, the dump and its parts`, async () => {
    const o = open(def), S = object(def, 'sound'), Y = object(def, 'system');
    for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size);
    const d = S.setName(S.init(), 'Kept'); S.slots.store(19, 7, ctx, d).forEach(o.handle); assert.deepEqual(await S.slots.fetch(o.api, 19, 7), d); assert.equal(await S.slots.fetchName(o.api, 19, 7), 'Kept');
    S.slots.recall(2, 1, ctx).forEach(o.handle); assert.equal(S.name(await S.fetch(o.api)), await S.slots.fetchName(o.api, 2, 1));
    const b = Uint8Array.from(d); S.nameField[0].set(d, 'Stage one'); assert.equal(S.nameField[0].send(d, ctx, b).length, 8);
    const msgs = [];
    for (const s of fullDumpSteps(def)) { const got = list(s.bytes(ctx)).flatMap((x) => o.handle(x)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
    const all = def.libraryItems(msgs); assert.equal(all.length, 8 * S.slots.banks.length + 1); assert.ok(all.every((x) => x.object && x.msgs.length)); assert.equal(all[8].label, 'Live Set 2-1');
    const s = await Y.fetch(o.api); s[0x16] = 0; const out = Y.sendAll.build(s, ctx); assert.equal(def.format.parse(out[0]).data[0x16], 1); // a whole send leaves the ports
  });

  test(`${name}: the page follows the panel`, () => {
    const g = { objectData: { sound: object(def, 'sound').init(), system: object(def, 'system').init() }, transport: { fns: [], on(_e, f) { this.fns.push(f); return () => {}; } }, emit() {} }; def.status(g); const cc = (c, v) => g.transport.fns.forEach((f) => f(Uint8Array.of(0xb0, c, v)));
    const S = object(def, 'sound'), Y = object(def, 'system'), t = (o, l, s) => text(param(o, l, s), g.objectData[o.key]);
    if (def === CP88) { cc(18, 23); cc(103, 60); cc(104, 127); cc(109, 86); cc(88, 127); cc(89, 63); assert.deepEqual([t(S, 'Voice', 'sec1'), t(S, 'Split', 'sec0'), t(S, 'Octave', 'sec0'), t(S, 'Type', 'sec1'), t(Y, 'Mid'), t(Y, 'Mid frequency')], ['05 DX Mellow', 'left hand', '+2', 'Pedal wah', '+12 dB', '1.0 kHz']); } else if (def === YC) {
      cc(18, 33); cc(85, 100); cc(102, 45); cc(87, 0); assert.deepEqual([t(S, 'Volume', 'part1'), t(S, 'Speed', 'amp'), t(S, "16'", 'part0'), t(Y, 'High')], ['33', 'fast', '45', '-12 dB']); cc(85, 64); assert.equal(t(S, 'Rotation'), 'off');
    } else {
      cc(27, 33); cc(9, 100); cc(88, 0); assert.deepEqual([t(S, 'Volume', 'part1'), t(S, 'Speed', 'common'), t(Y, 'High')], ['33', 'fast', '-12 dB']); cc(9, 64); assert.equal(t(S, 'Stop'), 'on');
      g.objectData.sound[PCK.SOUND.at('common', 0x10)] = 1; cc(88, 127); assert.deepEqual([t(Y, 'High'), text(S.params.find((p) => p.key === 'eq_10'), g.objectData.sound)], ['-12 dB', '+12 dB']);
    }
  });

  test(`${name}: the shared sound model`, () => {
    const S = object(def, 'sound'), d = def.simulate().mem.sounds[3], c = S.toCommon(d); assert.equal(c.keyMode, 'split'); assert.deepEqual(S.fromCommon(c, null).data, d);
    const plain = S.fromCommon({ kind: 'performance', name: 'Two', keyMode: 'split', splitPoint: 48, parts: [{ name: 'Bass', level: 0.5, low: 0, high: 47 }, { name: 'rom:Wurlitzer', low: 48, high: 127 }], fx: { delay: { type: 'analog delay', level: 0.5, time: 1 } } }, null), back = S.toCommon(plain.data);
    assert.equal(back.splitPoint, 48); assert.deepEqual(back.parts.filter((p) => p.on).map((p) => [p.low, p.high, /Bass|Wr/.test(p.name)]).sort((a, b) => a[0] - b[0]), [[0, 47, true], [48, 127, true]]); if (def !== YC) assert.equal(back.fx.delay.type, 'analog delay'); assert.ok(S.category(plain.data));
    const one = S.fromCommon({ kind: 'patch', osc: [{ wave: 'rom:Rhodes Electric Piano 1' }], amp: { level: 1 } }, null); assert.ok(S.toCommon(one.data).parts.find((p) => p.on).name === '78Rd');
  });
});
