// Roland SYSTEM-1 and SYSTEM-1m (js/devices/defs/roland-system1-*.js): the definition, its messages, the demo unit behind the
// app's own client, the complete dump, backup files and the translator. tests/roland-system1-emu.test.js checks the same
// messages against the units' own operating system.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import { COMMON_MODEL } from '../js/core/mainlib/common.js';
import { VALUES, WORDS, BLOCKS, PATCH_SIZE, rateText, timeText } from '../js/devices/defs/roland-system1-data.js';
import { viewParams } from '../js/devices/defs/roland-system1-views.js';
import { TABLES } from '../js/devices/defs/roland-system8-fw.js';
import { readBackup, writeBackup, isBackup } from '../js/devices/defs/roland-system1-files.js';
import jp08 from '../js/devices/defs/roland-jp08.js';
import system1 from '../js/devices/defs/roland-system1.js';
import system1m from '../js/devices/defs/roland-system1m.js';

const list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o), u8 = (m) => Uint8Array.from(m), upTo = (n) => Array.from({ length: n }, (_, i) => i);
const sum = (b) => (128 - (b.reduce((a, v) => a + v, 0) & 127)) & 127;
const dt1 = (...body) => [0xf0, 0x41, 0x10, 0, 0, 0x7e, 0x12, ...body, sum(body), 0xf7], rq1 = (...body) => [0xf0, 0x41, 0x10, 0, 0, 0x7e, 0x11, ...body, sum(body), 0xf7];
const patch = system1.objects[0], P = (k) => patch.params.find((p) => p.key === k), X = system1._test;
const changed = (base, o) => { const d = u8(base); for (const [k, v] of Object.entries(o)) writeParam(d, P(k), v); return d; };

for (const [def, id, name] of [[system1, 'roland-system1', 'SYSTEM-1'], [system1m, 'roland-system1m', 'SYSTEM-1m']]) {
  const [sound, panel, system] = def.objects, m1 = name === 'SYSTEM-1m';
  /** The editor's side as the module wires it: the demo unit behind the client's queue. */
  function open() {
    const t = new LoopbackTransport({ sysex: '41', model: name }, def), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e6 });
    const ctx = { channel: 0, loaded: new Set(), data: {} }, all = []; t.on('sysex', (raw) => all.push(raw));
    const send = async (out) => { for (const m of list(out)) await client.send(u8(m)); await client.drain?.(); };
    return { t, sim: t.sim, client, ctx, all, send, api: { g: { client, objectData: ctx.data }, ctx } };
  }

  test(`${name}: the definition`, () => {
    assert.equal(sound.size, PATCH_SIZE); assert.equal(sound.params.length, 112); assert.equal(VALUES.length + WORDS.length, 112);
    assert.deepEqual(def.sysex, { manufacturer: [0x41], model: [0, 0, 0x7e], deviceIdDefault: 0x10 }); assert.equal(def.deviceId, false);
    assert.ok(def.deviceIds.includes(id));
    assert.equal(deviceFamily({ id, maker: 'Roland', model: name }), 'va');
    for (const obj of def.objects) {
      const laid = obj.layout.flatMap((c) => (c.rows ?? []).flatMap((r) => r.keys)), table = obj.params.filter((p) => obj.groupInfo?.[p.group]?.table).map((p) => p.key);
      assert.deepEqual([...laid, ...table].sort(), obj.params.map((p) => p.key).sort(), 'every value once'); assert.equal(new Set(laid).size, laid.length);
      const first = obj.init();
      for (const p of obj.params) {
        assert.ok(p.label && p.group && Number.isInteger(p.offset) && p.offset >= 0, p.key); const v = readParam(first, p); assert.ok(v >= p.min && v <= p.max, p.key);
        for (const w of [p.min, p.max]) { const d = u8(first); writeParam(d, p, w); assert.equal(readParam(d, p), w, `${p.key} = ${w}`); }
        assert.equal(typeof formatParam(p, p.max), 'string');
      }
    }
    assert.equal(system.params.some((p) => p.key === 'local'), !m1, 'LOCAL is not in the SYSTEM-1m');
    assert.equal(sound.name(sound.init()), 'INIT PATCH'); assert.equal(sound.name(sound.nameField.set(sound.init(), 'Abc ~ 16 letters')), 'Abc ~ 16 letters');
    assert.ok(generatorOf(sound)); assert.equal(generatorOf(panel), null); assert.equal(sound.sendAll.memory, false);
    assert.equal(sound.slots.banks.length, 16); assert.deepEqual([sound.slots.slotLabel(0, 0), sound.slots.slotLabel(15, 7)], ['1-1', '8-8']);
    assert.ok(def.coverage.includes('not on hardware'));
  });

  test(`${name}: the demo unit behind the app's client: read, edit, store, play`, async () => {
    const x = open(), st = x.sim.state;
    const raw = await x.client.identity(0x7f, 500); assert.deepEqual(Array.from(raw), [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x7e, 2, 0, 0, 0, 3, 1, 0, 0xf7]);
    const d = await sound.fetch(x.api); assert.deepEqual(d, st.temp); assert.equal(x.all.length, BLOCKS.length + 1);
    writeParam(d, P('cutoff'), 200); await x.send(P('cutoff').send(200, x.ctx, d)); assert.equal(readParam(st.temp, P('cutoff')), 200);
    const named = sound.nameField.set(d.slice(), 'Demo patch'); await x.send(sound.nameField.send(named, x.ctx, d)); assert.equal(sound.name(st.temp), 'Demo patch');
    for (const [b, i] of [[3, 4], [10, 7]]) {
      const before = st.patches.map((m) => m.slice()), n = b * 8 + i; await x.send(sound.slots.store(b, i, x.ctx, named));
      st.patches.forEach((m, k) => assert.deepEqual(m, k === n ? named : before[k])); assert.deepEqual(await sound.slots.fetch(x.api, b, i), named); assert.equal(await sound.slots.fetchName(x.api, b, i), 'Demo patch');
    }
    await x.send(sound.slots.recall(2, 5, x.ctx)); assert.deepEqual(await sound.fetch(x.api), st.patches[21]);
    await x.send([[0xc0, 1]]); assert.deepEqual(await sound.fetch(x.api), st.patches[17], 'program change: in the same bank');
    for (const obj of [panel, system]) {
      const s = await obj.fetch(x.api);
      for (const q of obj.params.filter((p) => !p.select)) { writeParam(s, q, q.max); await x.send(obj.sendParam(q, q.max, s, x.ctx)); }
      const back = await obj.fetch(x.api); for (const q of obj.params.filter((p) => !p.select)) assert.equal(readParam(back, q), q.max, q.key);
      await x.send(obj.sendAll.build(obj.init(), x.ctx)); const first = await obj.fetch(x.api); for (const q of obj.params.filter((p) => !p.select)) assert.equal(readParam(first, q), q.default, q.key);
    }
    // another model, an address it does not have: no answer
    const n = x.all.length; for (const m of [[0xf0, 0x41, 0x10, 0, 0, 0x7d, 0x11, 3, 0, 0, 0, 0, 0, 0, 2, 0x7b, 0xf7], rq1(3, 0x20, 0, 0, 0, 0, 0, 2)]) x.t.send(m);
    await new Promise((r) => setTimeout(r, 60)); assert.equal(x.all.length, n); x.client.dispose?.();
  });

  test(`${name}: the complete dump and the libraries`, async () => {
    const x = open(), got = []; assert.equal(def.fullDump.length, 131);
    for (const step of def.fullDump) {
      const from = x.all.length; for (const m of list(step.bytes(x.ctx))) { assert.ok(def.isRequest(u8(m))); assert.equal(def.skipOnSend(u8(m)), null); x.t.send(m); }
      for (let i = 0; i < 100 && x.all.length < from + step.expect; i++) await new Promise((r) => setTimeout(r, 5));
      const out = x.all.slice(from); assert.equal(out.length, step.expect, step.label); assert.ok(out.every((m) => step.accept(m)), step.label); got.push(...out);
    }
    assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], [...sound.slots.banks.map(([, text]) => text), 'Patch being played', 'Panel settings', 'System settings']);
    const items = def.libraryItems(got); assert.equal(items.length, 131);
    items.slice(0, 128).forEach((item, i) => { assert.equal(item.object, 'patch'); assert.equal(item.name, sound.name(x.sim.state.patches[i])); assert.deepEqual(sound.fromSyx(item.msgs), x.sim.state.patches[i]); });
    assert.deepEqual(items.slice(0, 1).concat(items.slice(64, 65), items.slice(128)).map((i) => i.label), ['SYSTEM-1 patch 1-1', 'PLUG-OUT patch 1-1', 'Patch being played', 'Panel settings', 'System settings']);
    assert.ok(panel.fromSyx(items[129].msgs)); assert.ok(system.fromSyx(items[130].msgs));
    assert.equal(got.filter((m) => def.skipOnSend(m)).length, 0, 'everything the unit sends may go back');
    assert.ok(!items[129].msgs.some((m) => m[7] === 1 && m[8] === 0), 'the dump leaves out the choice of the patch');
    x.client.dispose?.();
  });
}

test('SYSTEM-1: messages', () => {
  const ctx = { channel: 3, deviceId: 0x55 }, d = changed(patch.init(), { cutoff: 0xa5, scatterDepth: -3, ext40: 0x89abcdef, fine2: 129 });
  assert.deepEqual(Array.from(P('cutoff').send(0xa5, ctx, d)), dt1(3, 0, 0, 2 * VALUES.findIndex((v) => v[1] === 'cutoff'), 0x0a, 0x05), 'two nibbles; device ID 10h whatever the page has');
  assert.deepEqual(Array.from(P('scatterDepth').send(-3, ctx, d)).slice(7, 11), [3, 0, 2, 0x28]);
  assert.deepEqual(Array.from(P('ext40').send(0, ctx, d)), dt1(3, 0, 4, 0x78, 8, 9, 10, 11, 12, 13, 14, 15)); assert.equal(readParam(d, P('ext40')), 0x89abcdef);
  const whole = patch.sendAll.build(d, ctx); assert.equal(whole.length, BLOCKS.length); assert.ok(whole.every((m) => m.length <= 120 + 13 && system1.recognise(u8(m)) && system1.skipOnSend(u8(m)) === null));
  assert.deepEqual(patch.fromSyx(whole.map(u8)), d);
  for (const [b, i, addr] of [[0, 0, [0x20, 0]], [7, 7, [0x27, 7]], [8, 0, [0x40, 0]], [15, 7, [0x47, 7]]]) { const m = patch.slots.store(b, i, ctx, d); assert.ok(m.every((x) => x[7] === addr[0] && x[8] === addr[1] && system1.skipOnSend(u8(x)) === null)); assert.deepEqual(patch.fromSyx(m.map(u8)), d); }
  assert.deepEqual(patch.slots.recall(9, 2, ctx).map((m) => Array.from(m)), [dt1(1, 0, 0, 1, 1), dt1(1, 0, 0, 2, 1), dt1(1, 0, 0, 0, 3)]);
  // both tempos: of the arpeggio and of the sound engine
  const panel = system1.objects[1], q = panel.params.find((p) => p.key === 'tempo'), s = panel.init(); writeParam(s, q, 1234);
  assert.deepEqual(panel.sendParam(q, 1234, s, ctx).map((m) => Array.from(m)), [dt1(1, 0x10, 0, 2, 4, 13, 2), dt1(2, 0, 0, 3, 4, 13, 2)]); assert.equal(formatParam(q, 1234), '123.4');
  const system = system1.objects[2], hpf = system.params.find((p) => p.key === 'delayTap'), y = system.init(); writeParam(y, hpf, 100); assert.deepEqual(Array.from(system.sendParam(hpf, 100, y, ctx)), dt1(0, 0x30, 0, 1, 100), 'one MIDI byte');
  // a message from the unit changes its own page only
  const heard = u8(dt1(3, 0, 0, 0, 0, 2)); assert.equal(readParam(patch.receive(heard, d), P('lfoWave')), 2); assert.equal(panel.receive(heard, panel.init()), null); assert.equal(system1.describe(heard), 'SYSTEM-1 Patch being played: LFO WAVE 2');
  assert.equal(system1.describe(u8(rq1(0x43, 5, 0, 0, 0, 0, 0, 96))), 'SYSTEM-1 request: PLUG-OUT patch 4-6'); assert.equal(system1.describe(u8([0xf0, 0x41, 0x10, 0, 0, 0x7d, 0x12, 0, 0, 0, 0, 0, 0, 0xf7])), null);
  const bad = u8(heard); bad[bad.length - 2] ^= 1; assert.equal(system1.recognise(bad), false); assert.equal(system1.isOwn(bad), true);
  assert.deepEqual([system1.gapAfter(patch.slots.store(0, 0, ctx, d)[0], ctx), system1.gapAfter(heard, ctx), system1.gapAfter([0xc0, 1], ctx), system1.gapAfter([0x90, 60, 100], ctx)], [20, 5, 60, 0]);
});

test('SYSTEM-1: messages that must not go out of a library', () => {
  const stop = (m) => { const r = system1.skipOnSend(u8(m)); assert.ok(r, m.map((b) => b.toString(16)).join(' ')); return r; };
  assert.match(stop(dt1(0x70, 0, 0, 0, 1)), /PLUG-OUTs and updates/); assert.match(stop(rq1(0x70, 0, 0, 0, 0, 0, 0, 1)), /PLUG-OUTs and updates/);
  assert.match(stop(dt1(3, 0, 4, 0x78, ...upTo(9).map(() => 0))), /longer/); assert.match(stop(dt1(0x20, 0, 4, 0x78, ...upTo(16).map(() => 0))), /longer/); // runs on past the last value
  assert.match(stop(dt1(0, 0x30, 1, 0, ...upTo(7).map(() => 0))), /longer/);
  for (const a of [[3, 0, 0, 1], [3, 0, 2, 4], [3, 1, 0, 0], [3, 0, 5, 0], [0x28, 0, 0, 0], [0x20, 8, 0, 0], [0x48, 0, 0, 0], [0, 0, 0, 2], [1, 0x40, 0, 0], [7, 0, 0, 0]]) assert.match(stop(dt1(...a, 0)), /does not have/);
  assert.equal(system1.skipOnSend(u8([0xf0, 0x43, 0x10, 0, 0xf7])), null, 'not its message');
});

test('SYSTEM-1: texts that depend on another value', () => {
  const d = patch.init(), at = (o) => changed(d, o);
  assert.deepEqual(P('wave1').dynamic(at({ extend1: 0 })).options[3], [3, 'SAW 2']); assert.deepEqual(P('wave1').dynamic(at({ extend1: 1 })).options[3], [3, 'FM SYNC']);
  assert.deepEqual(P('lfoRate').dynamic(d), {}); const text = P('lfoRate').dynamic(at({ tempoSync: 1 })).format;
  // the steps are those of the unit's own table (docs/devices/roland-system1.md, "Tempo sync")
  assert.deepEqual([0, 9, 10, 40, 50, 51, 92, 122, 133, 204, 215, 245, 255].map(text), ['2/1', '2/1', '1/1D', '1/2D', '1/2D', '1/1T', '1/4', '1/8', '1/16D', '1/32T', '1/64', '1/128', '1/128']);
  const time = P('delayTime').dynamic(at({ tempoSync: 1 })).format; for (const v of upTo(256)) assert.ok(time(v)); assert.equal(time(255), '1/1');
});

test('SYSTEM-1: with TEMPO SYNC on, rate and delay time are note lengths for every PLUG-OUT too', () => {
  const own = system1.objects.find((o) => o.key === 'patch').params, find = (list, key) => list.find((p) => p.key === key), sync = find(own, 'tempoSync'), d = new Uint8Array(PATCH_SIZE);
  for (const key of ['sh101', 'sh2', 'promars', 'system100', 'system8']) {
    const view = viewParams(own, key), text = (k, v) => { const p = find(view, k), { format } = { ...p, ...p.dynamic(d) }; return format ? format(v) : v; };
    d[sync.offset + sync.nibbles - 1] = 0; assert.notEqual(text('lfoRate', 92), '1/4', key); assert.notEqual(text('delayTime', 255), '1/1', key);
    d[sync.offset + sync.nibbles - 1] = 1; assert.deepEqual([text('lfoRate', 0), text('lfoRate', 92), text('lfoRate', 255), text('delayTime', 0), text('delayTime', 255)], ['2/1', '1/4', '1/128', '1/32', '1/1'], key);
  }
  for (let v = 0; v < 256; v++) assert.deepEqual([rateText(v), timeText(v)], [TABLES.modulatorRate[v], TABLES.efxDelayTime[v]]); // (the texts of the SYSTEM-8's OS)
});

test('SYSTEM-1: backup files', async () => {
  const d = changed(patch.nameField.set(patch.init(), 'File 1'), { cutoff: 77, scatterDepth: -4, coarse2: -7, ext2: 0xfffffff0 }), text = writeBackup(d, X.kind), lines = text.split('\r\n');
  assert.equal(lines.length, 114); assert.equal(lines[0], 'LFO_WAVE(1);'); assert.equal(lines[112], 'PATCH_NAME(File 1);'); assert.ok(lines.includes('PLUGOUT_EXTEND02(-16);')); assert.ok(isBackup(text)); assert.deepEqual(readBackup(text, X.kind, X.firstPatch), d);
  assert.match(writeBackup(patch.nameField.set(d.slice(), 'a(b);c'), X.kind), /PATCH_NAME\(a\[b\],c\);/, 'the unit ends a name at ")" and a line at ";"');
  assert.equal(readParam(readBackup('LFO_WAVE(9);\r\nFLT_LPF(5);\r\n', X.kind, X.firstPatch), P('lfoWave')), 0, 'out of range: the first value');
  const file = system1.files[0], bytes = new TextEncoder().encode(text); assert.equal(file.identify(bytes).name, 'File 1'); assert.equal(file.identify(new TextEncoder().encode('hello')), null); assert.deepEqual(file.patches(bytes)[0].data, d);
  // the two buttons of the page
  const [openIt, saveIt] = patch.actions; let shown = null, saved = null;
  const api = { data: d, setData: (x) => { shown = x; }, toast: () => {}, pickFiles: async () => [{ name: 'x.PRM', arrayBuffer: async () => bytes.buffer }], formDialog: async () => ({ kind: 'PLUGOUT', n: '9' }), download: (t, n) => { saved = [t, n]; } };
  await openIt.run(api); assert.deepEqual(shown, d); await saveIt.run(api); assert.deepEqual(saved, [text, 'PLUGOUT_PATCH9.PRM']);
  await assert.rejects(openIt.run({ ...api, pickFiles: async () => [{ name: 'y.prm', arrayBuffer: async () => new ArrayBuffer(4) }] }), /not a backup file/);
});

test('SYSTEM-1: translator', () => {
  const d = changed(patch.nameField.set(patch.init(), 'Translate me'), { cutoff: 120, reso: 60, porta: 90, bend: 6, delay: 90, ext3: 7 }), c = patch.toCommon(d);
  assert.equal(c.model, COMMON_MODEL); assert.equal(c.kind, 'patch'); assert.equal(c.name, 'Translate me'); assert.equal(c.voice.bendUp, 7);
  const back = patch.fromCommon(c); assert.deepEqual(back.data, d); assert.deepEqual(back.report.mapped, ['the whole patch']); assert.deepEqual(system1m.objects[0].fromCommon(system1.objects[0].toCommon(d)).data, d, 'the SYSTEM-1m has the same patches');
  const ranges = (data) => { for (const p of patch.params) { const v = readParam(data, p); assert.ok(v >= p.min && v <= p.max, p.key); } };
  const again = patch.fromCommon({ ...c, extra: {} }); ranges(again.data); assert.ok(again.report.mapped.length > 5); assert.equal(patch.name(again.data), 'Translate me');
  for (const k of ['cutoff', 'reso', 'bend', 'delay', 'wave1', 'range1', 'fa', 'fd', 'fs', 'ar']) assert.equal(readParam(again.data, P(k)), readParam(d, P(k)), k);
  const o = jp08.objects[0], r = patch.fromCommon(o.toCommon(o.nameField.set(o.init(), 'From JP'))); ranges(r.data); assert.equal(patch.name(r.data), 'From JP'); assert.notDeepEqual(r.report.mapped, ['the whole patch']);
});
