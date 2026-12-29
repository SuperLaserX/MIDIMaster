// Peavey DPM-SP with the demo unit. With the units' own programs: peavey-dpmsp-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-dpmsp.js';
import * as D from '../js/devices/defs/peavey-dpmsp-data.js';
import * as C from '../js/devices/defs/peavey-dpmsp-params.js';
import * as S from '../js/devices/defs/peavey-dpmsp-samples.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav } from '../js/core/wav.js';
import { formatParam, readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const { M } = D, obj = (k) => def.objects.find((o) => o.key === k), same = (a, b, m) => assert.deepEqual([...a], [...b], m), list = (o) => (typeof o[0] === 'number' ? [o] : o), buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
function demo() {
  const sim = def.simulate(), subs = [], out = [], toasts = [], errors = [], saved = [], tell = (raw) => subs.slice().forEach((s) => { if (s.ev === 'midi' || (s.ev === 'sysex' && raw[0] === 0xf0)) s.f(Uint8Array.from(raw)); });
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const s = { ev, f }; subs.push(s); return () => subs.splice(subs.indexOf(s), 1); }, send: (raw) => { out.push(Uint8Array.from(raw)); for (const r of sim.handle(Uint8Array.from(raw))) setImmediate(() => tell(r)); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e7, replyBps: 1e7 }, { deviceName: 'DPM SP' }); client.gapAfterFn = () => 0; client.refusal = def.refusal;
  const ctx = { channel: 0, data: {}, loaded: new Set() }, g = { client, transport, objectData: {}, entry: { id: 'peavey-dpmsp', model: 'DPM SP' }, job: null, emit() {}, on: () => () => {}, setBusy() {}, toast: (t) => toasts.push(t), error: (e) => errors.push(e.message), host: { library: { put: async (x) => saved.push(x) } }, ctx, def };
  const api = { g, ctx, data: null, toast: (t) => toasts.push(t), confirm: async () => true }; return { sim, st: sim.state, g, ctx, api, out, toasts, errors, saved, send: (o) => { for (const m of list(o)) transport.send(m); } };
}
test('every value has one control and a text', () => {
  for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) { const d = o.init(), { min, max } = paramRange(p), v = readParam(d, p); if (!p.readOnly) assert.ok(v >= min && v <= max, `${o.key} ${p.key} = ${v}`); for (const x of [min, max]) { if (p.readOnly) continue; writeParam(d, p, x); assert.equal(readParam(d, p), x, `${o.key} ${p.key}`); const t = formatParam(p, x); assert.ok(t.length, p.key); if (p.parse) assert.equal(p.parse(t), x, `${p.key}: ${t}`); } }
  }
  const text = (o, k, v) => formatParam(obj(o).params.find((p) => p.key === k), v);
  assert.deepEqual([text('tone', 'env1Sustain', 0), text('tone', 'startAmt', 0), text('tone', 'lfoShape', 5), text('preset', 'aPoint1', 128), text('preset', 'aPan', -99), text('preset', 'pivot', 60), text('wave', 'pitch', 6272), text('settings', 'tune', -1250)], ['gt', 'qnt', 'sample/hold', 'off', 'L 99', '60 (C4)', '62.72 (D#4)', '-12.50']);
  // no byte of a tone is left without a control, but for the name, the zeros and bit 6 of 10h
  const covered = new Set(obj('tone').params.map((p) => p.offset)); for (let i = 0x0f; i < 0x3f; i++) assert.ok(covered.has(i), i.toString(16));
});
test('messages: whole ones only, and what the editor never sends', () => {
  const d = D.init.tone('Hello'), raw = M.dump('tone', 300, d); assert.equal(raw.length, 180); assert.equal(D.parse(raw).n, 300); same(D.parse(raw).data, d); assert.equal(D.parse(raw.slice(0, -1)), null); assert.equal(D.parse(Uint8Array.from([...raw.slice(0, -3), 0xf7])), null);
  assert.ok(def.recognise(raw)); assert.ok(!def.recognise(M.ask('tone', 1))); assert.ok(def.isRequest(M.ask('tone', 1)));
  for (const bad of [M.long(3, 0x7f, []), M.long(3, 1, [0, 1]), M.button(7), M.merge(0, 1), Uint8Array.from([0xf0, 0x41, 1, 0xf7]), M.long(0x33, 1, [0, 0])]) assert.ok(def.skipOnSend(bad)); assert.equal(def.skipOnSend(raw), null);
  const m = D.init.map(); writeParam(m, C.map[0], 3); assert.equal(M.dump('map', 0, m).length, 9 + 4 + 6 + 2 * 80 + 1); same(D.parse(M.dump('map', 0, m)).data, m);
  const p = D.init.preset(); p[0x8e] = 30; p[0xff] = 1; assert.ok(D.hasFx(p)); const all = M.long(2, 3, [0, 4, 0, ...p]); assert.ok(D.hasFx(D.parse(all).data)); assert.ok(!D.hasFx(D.parse(def.rewriteOnSend(all)[0]).data)); assert.ok(D.same('preset', p, D.parse(def.rewriteOnSend(all)[0]).data));
});
test('a map: zones are put in order, an overlap is told', () => {
  const m = D.init.map(), set = (k, v) => writeParam(m, C.map.find((p) => p.key === k), v); set('zones', 2); set('z1Low', 60); set('z1High', 90); set('z2Low', 0); set('z2High', 59); const x = C.sortedZones(m); assert.deepEqual([x[0x22], x[0x32]], [0, 60]); set('z2High', 60); assert.throws(() => C.sortedZones(m), /overlap at C4/); set('z2Low', 61); assert.throws(() => C.sortedZones(m), /above the high key/);
});
test('names, stores with a backup, read back, Put back; new numbers stay', async () => {
  const { st, api, g, ctx, saved, toasts, send } = demo();
  for (const kind of ['tone', 'map', 'preset', 'multi']) {
    const { slots } = obj(kind), names = []; await slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, D.COUNT[kind]); assert.equal(names[0], D.nameOf(st[kind].get(0))); assert.equal(names.at(-1), '(empty)'); same(await slots.fetch(api, 0, 0), st[kind].get(0)); await assert.rejects(slots.fetch(api, 0, 15), /is empty/);
    const was = st[kind].get(0), d = obj(kind).init(), out = [slots.store(0, 0, ctx, d), slots.store(0, 9, ctx, d)]; assert.equal(await def.beforeWrite(api, out), true); send(out); assert.equal(await slots.stored(api, 0, 0, d), true); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] });
    assert.ok(T.putBack.available(g)); await T.putBack.run(api); same(st[kind].get(0), was); assert.ok(st[kind].has(9)); assert.match(toasts.at(-1), /undone/);
  }
  assert.equal(saved.length, 1); const items = T.itemsOf(def.fullDump.length ? saved[0].bytes.reduce((a, v) => { (v === 0xf0 ? a[a.push([]) - 1] : a.at(-1)).push(v); return a; }, []).map((x) => Uint8Array.from(x)) : []); assert.deepEqual(['tone', 'map', 'preset', 'multi', 'settings'].map((o) => items.filter((i) => i.object === o).length), [4, 2, 2, 1, 1]);
  assert.match(def.refusal(Uint8Array.from([...D.HEAD, 0, 0x10, 6, 0, 0xf7])), /memory is full/); assert.equal(def.refusal(Uint8Array.from([...D.HEAD, 0, 0x10, 0, 0, 0xf7])), null);
});
test('the multi in use and the settings are live', async () => {
  const { st, api, ctx, send } = demo(), multi = obj('multi'), so = obj('settings'), d = await multi.fetch(api); same(d, st.edit);
  for (const p of multi.params) { writeParam(d, p, readParam(d, p) === paramRange(p).max ? paramRange(p).min : paramRange(p).max); send(multi.sendParam(p, 0, d, ctx)); } same(st.edit, d);
  const s = await so.fetch(api); same(s, st.settings); for (const p of so.params) { writeParam(s, p, paramRange(p).max); send(so.sendParam(p, 0, s, ctx)); } D.setName(s.subarray(D.BANK_AT), 'Other'); send(so.nameField.send(s)); same(st.settings, s); same(so.fromSyx(so.toSyx(s)), s);
});
test('the complete dump: empty numbers end their step without data', () => {
  const { sim } = demo(), got = []; for (const s of def.fullDump) { const [r] = sim.handle(Uint8Array.from(s.bytes({}))); assert.notEqual(s.accept(r), s.end(r), s.label); assert.equal(s.refusal(r), null); if (s.accept(r)) got.push(r); } assert.equal(got.length, 4 + 2 + 2 + 1 + 11);
});
test('samples as WAV files both ways, new numbers only; two waves become stereo', async () => {
  const x = demo(), tools = S.sampleTools(), read = () => startTransfer(x.g, { title: 'list', done: () => null, run: tools.readList }), answer = {}, form = async (_t, f) => ({ ...Object.fromEntries(f.map((q) => [q.key, q.value])), ...answer }), add = (name, bytes) => tools.add(x.g, { form, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }] });
  const l = await read(); assert.deepEqual(l.waves.map((w) => w.n), [0, 1, 2, 3]); let zip; const files = await tools.save(x.g, [l.waves[1]], { save: (b) => { zip = b; } }); assert.equal(files.length, 2);
  Object.assign(answer, { make: 'none', check: 'yes' }); assert.equal(await add('one.zip', zip), 4); assert.deepEqual(x.errors, []); same(x.st.sounds.get(4), x.st.sounds.get(1)); assert.ok(D.same('wave', x.st.wave.get(4), x.st.wave.get(1))); assert.equal(D.nameOf(x.st.wave.get(4)), 'Hum C3');
  const wav = new Uint8Array(writeWav([Int16Array.from({ length: 900 }, (_, i) => 9000 * Math.sin(i / 9))], 32000, { start: 100, end: 800, alternate: true })); answer.make = 'preset'; assert.equal(await add('My sound.wav', wav), 5); assert.equal(S.soundOf(x.st.wave.get(5)).loop.alternate, true);
  const t = [...x.st.tone].find(([, d]) => D.nameOf(d) === 'My sound'), m = [...x.st.map].find(([, d]) => D.nameOf(d) === 'My sound'), p = [...x.st.preset].find(([, d]) => D.nameOf(d) === 'My sound'); assert.deepEqual([t[1][0x0f], m[1][0x21], p[1][0x42], p[1][0xa5]], [5, t[0], m[0], m[0]]);
  assert.equal(await tools.merge(x.g, (await read()).waves, async () => ({ left: '0', right: '4' })), true); assert.ok(!x.st.wave.has(4)); await assert.rejects(tools.merge(x.g, l.waves, async () => ({ left: '2', right: '2' })), /two different/);
  x.st.free = 0; assert.equal(await add('b.wav', wav).catch((e) => e.message.length > 5 && null), null); assert.equal(x.st.wave.size, 5);
});
test('translator: own tones whole, others as one wave with its filter', () => {
  const { st } = demo(), o = obj('tone'); for (const d of st.tone.values()) { const c = o.toCommon(d); same(o.fromCommon(structuredClone(c)).data, d); delete c.extra; const x = o.fromCommon(c), again = o.toCommon(x.data); assert.ok(Math.abs(again.filter.cutoff - c.filter.cutoff) < 0.02); assert.equal(x.choices.length, 1); assert.equal(x.data[0x3e], 0); }
});
