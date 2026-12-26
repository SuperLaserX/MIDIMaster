// Kijimi: messages, parameters, the demo unit, dumps, files and translator. The unit's own program: black-corporation-kijimi-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { demoProgram, _test } from '../js/devices/defs/black-corporation-kijimi.js';
import * as P from '../js/devices/defs/black-corporation-kijimi-params.js';
import { toCommon, fromCommon, FAMILY } from '../js/devices/defs/black-corporation-kijimi-translate.js';
import { isTuning, decodeTuning, tuningName } from '../js/devices/defs/oberheim-ob6-tuning.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { M } = _test;
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const by = new Map(P.PARAMS.map((p) => [p.key, p]));
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
const values = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));

/** The demo unit behind the app's own message queue. */
function demo() {
  const sim = def.simulate(); const heard = { sysex: new Set(), midi: new Set() };
  const transport = {
    output: { name: 'Kijimi MK2' }, input: { name: 'Kijimi MK2' }, connected: true,
    on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); },
    send: (raw) => { for (const r of sim.handle(Uint8Array.from(raw)) || []) setTimeout(() => { for (const f of heard.sysex) f(Uint8Array.from(r)); }, 1); },
  };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'Kijimi' });
  client.gapAfterFn = (b) => Math.min(3, def.gapAfter(b));
  const g = { connected: true, objectData: {}, client, transport, can: () => true, emit() {} };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx; def.status(g);
  const send = (o) => { for (const m of list(o)) { if (client.pending) client.send(Uint8Array.from(m)); else transport.send(Uint8Array.from(m)); } };
  const api = { g, ctx, data: P.initProgram(), send, setData: (d) => { api.data = d; }, toasts: [], toast: (t) => api.toasts.push(t) };
  const idle = async () => { while (client.pending || client.running) await new Promise((r) => { setTimeout(r, 2); }); };
  return { sim, g, ctx, api, send, heard, idle };
}

test('every byte of a program has a parameter, every value a text, and is read back as set', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length); assert.equal(new Set(P.PARAMS.map((p) => p.place)).size, P.PARAMS.length);
  const used = new Set(P.PARAMS.map((p) => p.place));
  // the unit's own settings (volume, display, channel ...) are stored with a program and not taken from it; the rest is filler
  same(Array.from({ length: 256 }, (_, i) => i).filter((i) => !used.has(i)), [47, 61, 64, 69, 71, 72, 75, 78, 80, 83, 85, 86, 95, 96, 97, 118, 119, 231, 232, ...Array.from({ length: 20 }, (_, i) => 236 + i)]);
  for (const c of P.LAYOUT) { for (const k of c.rows?.flatMap((r) => r.keys) ?? []) assert.ok(by.has(k), k); assert.ok(P.PARAMS.some((p) => p.group === c.group), c.group); }
  for (const p of P.PARAMS) {
    const d = P.initProgram(), texts = new Set();
    for (const v of values(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(seen(p, d), v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); texts.add(t); }
    assert.ok(texts.size > 1, p.key);
  }
  const t = (key, v) => formatParam(seen(by.get(key), P.initProgram()), v);
  assert.equal(t('vco1.freq', 63), '0 st'); assert.equal(t('vco2.detune', 64), '0.00 st'); assert.equal(t('vcf.freq', 127), '99.3%'); assert.equal(t('vcf.env', 0), '-100.0%');
});

test('messages: a stranger\'s are not taken for them, and the update commands are never built', () => {
  const d = demoProgram(3, 4), m = Uint8Array.from(M.program(3, 4, d)); assert.equal(m.length, 265); assert.ok(def.recognise(m) && def.isOwn(m)); assert.match(def.describe(m), /program Bank 2, 5/);
  for (const [i, v] of [[4, 3], [3, 7], [1, 1]]) { const x = Uint8Array.from(m); x[i] = v; assert.ok(!def.isOwn(x) && !def.recognise(x)); }
  assert.equal(M.programIn(m.slice(0, -2)), null); assert.ok(def.isRequest(M.request(0, 0)) && def.isRequest(M.playing()) && !def.isRequest(M.message(0x14, ...d)));
  const all = [...def.fullDump.flatMap((s) => list(s.bytes())), ...def.requests.flatMap((r) => list(r.bytes()))]; for (const x of all) assert.ok([0x13, 0x14, 0x15, 0x33].includes(x[5]), x.join(' '));
});

test('live changes, all at once, the panel\'s controllers; settings wait for Store', async () => {
  const { sim, ctx, send, idle, g, heard } = demo(); const p = obj('program'); const d = Uint8Array.from(sim.state.playing); let live = 0;
  for (const q of P.PARAMS) {
    const v = values(q).at(-1), m = p.sendParam(q, v, d, ctx); if (!m) { assert.ok(['settings', 'own'].includes(q.section), q.key); continue; }
    live++; for (const w of q.options ? values(q) : [37]) { send(p.sendParam(q, w, d, ctx)); assert.equal(sim.state.playing[q.place], w, `${q.key} ${w}`); }
  }
  assert.equal(live, 81);
  const e = demoProgram(5, 77); send(p.sendAll.build(e, ctx)); await idle(); for (const q of P.PARAMS) if (q.section !== 'settings' && q.section !== 'own') assert.equal(sim.state.playing[q.place], e[q.place], q.key);
  const s = P.initProgram(); g.objectData.program = s; for (const f of heard.midi) { f(Uint8Array.of(0xb0, 65, 99)); f(Uint8Array.of(0xb0, 88, 40)); f(Uint8Array.of(0xb0, 31, 40)); }
  const plain = P.initProgram(); plain[26] = 99; plain[98] = 2; same(s, plain); await new Promise((r) => { setTimeout(r, 100); });
});

test('programs: read, play, store and check; the factory banks are read only', async () => {
  const { sim, api, send, ctx, idle } = demo(); const s = obj('program').slots; const d = await s.fetch(api, 4, 20); same(d, demoProgram(4, 20)); assert.deepEqual([sim.state.bank, sim.state.number], [4, 20]);
  d[24] = 77; const msgs = s.store(6, 20, ctx, d); same(msgs[0], M.bank(6)); send(msgs); await idle(); // the unit stores in the bank selected
  assert.equal(await s.stored(api, 6, 20, d), true); assert.equal(await s.stored(api, 6, 21, d), false); same(sim.get(4, 20), demoProgram(4, 20));
  assert.equal(s.writable(1), false); same(s.store(1, 0, ctx, d), []); assert.equal(def.gapAfter(msgs[1]), 300);
  same(await obj('program').fetch(api), sim.state.playing); same(obj('program').fromSyx([Uint8Array.from(obj('program').toSyx(d))]), P.stamped(d));
  sim.state.slots.set('7:0', new Uint8Array(256).fill(127)); await assert.rejects(async () => s.fetch(api, 7, 0), /empty/);
});

test('the form of the program: older versions converted, the Individual mode kept', () => {
  const d = P.initProgram(); same(d.subarray(252), [127, 2, 0, 0]); d[124] = 1; same(P.stamped(d).subarray(252), [2, 1, 4, 18]);
  const old = new Uint8Array(256).fill(40); old.set([2, 1, 2, 1], 252); assert.ok(P.isOld(old)); assert.equal(P.modern(old, 'user')[17], 80); assert.equal(P.modern(old, 'factory')[17], 40); assert.equal(P.modern(old, 'user')[3], 41); assert.ok(!P.isOld(P.modern(old, 'user')));
  old.set([2, 1, 4, 8], 252); assert.ok(!P.isOld(old)); assert.equal(P.modern(old, 'user')[17], 40);
});

test('an older OS is told', async () => {
  const { sim, api } = demo(); await def.connectTasks[0].run(api); assert.equal(api.toasts.length, 0);
  const h = sim.handle; sim.handle = (raw) => (raw[5] === 0x15 ? [M.message(0x15, 1, 4, 6)] : h(raw)); await def.connectTasks[0].run(api); assert.match(api.toasts[0], /1\.4\.6/);
});

test('microtuning: sent whole after it is on, saved tunings read, an empty one refused', async () => {
  const { sim, api, send, ctx, idle } = demo(); const t = obj('tuning'); assert.equal(t.params.length, 120); const d = t.init(), p = t.params[60]; writeParam(d, p, readParam(d, p) + 4096);
  send(t.sendParam(p, 0, d, ctx)); await idle(); same(sim.state.tuning.subarray(17), d.subarray(17)); assert.equal(sim.state.micro, 1);
  t.actions.find((a) => a.label === 'Switch off').run({ send }); await idle(); assert.equal(sim.state.micro, 0);
  t.actions.find((a) => /Save/.test(a.label)).run({ ...api, data: t.nameField.set(d, 'My tuning') }); await idle(); assert.equal(sim.state.saving, 'My tuning'); assert.equal(sim.state.micro, 1);
  assert.equal(await t.slots.fetchName(api, 0, 0), 'Demo tuning'); assert.equal(await t.slots.fetchName(api, 0, 1), '(empty)'); assert.equal(tuningName(await t.slots.fetch(api, 0, 0)), 'Demo tuning'); await assert.rejects(async () => t.slots.fetch(api, 0, 3), /empty/);
  const c = t.toCommon(d); assert.equal(c.extra.family, FAMILY); same(t.fromCommon(c).data.subarray(17), d.subarray(17)); same(t.fromCommon({ ...c, extra: {} }).data.subarray(17), d.subarray(17));
});

test('dump by bank, Head Library items', () => {
  const { sim } = demo(); same([...new Set(def.fullDump.map((s) => s.entry))], [..._test.BANKS.map((b) => b[1]), 'Tunings']);
  const msgs = def.fullDump.filter((s) => s.entry === 'Bank 2' || s.entry === 'Tunings').flatMap((s) => { const b = Uint8Array.from(s.bytes()); assert.ok(b[5] !== 0x32 || b[6] === 0, 'only a tuning that is there'); return (sim.handle(b) || []).map((m) => { assert.ok(s.accept(Uint8Array.from(m))); return Uint8Array.from(m); }); });
  const items = def.libraryItems(msgs); assert.equal(items.length, 129); assert.equal(items[5].label, 'Bank 2, 6'); same(items[5].data, demoProgram(3, 5)); same(items[5].msgs[0], M.bank(3)); assert.ok(isTuning(items[128].msgs[1])); assert.ok(decodeTuning(items[128].msgs[1]));
  same(def.libraryItems([Uint8Array.from(M.program(2, 0, demoProgram(0, 1)))])[0].msgs, [], 'a factory bank is not written');
});

test('translator: the whole program back, a sound from elsewhere', () => {
  for (let k = 0; k < 40; k++) {
    const d = demoProgram(k % 9, k * 3), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const e = fromCommon(c).data;
    for (const key of ['vcf.freq', 'vco2.freq', 'vco2.detune', 'adsr1.a', 'adsr2.r', 'lfo1.rate']) assert.ok(Math.abs(e[by.get(key).place] - d[by.get(key).place]) <= (key === 'vco2.detune' ? 6 : 1), `${key} ${k}: ${e[by.get(key).place]} ${d[by.get(key).place]}`);
  }
  const { data, report } = fromCommon({ model: 1, kind: 'patch', voice: { mode: 'legato', portamento: { on: true, time: 0.5 }, bendUp: 12 }, osc: [{ on: true, wave: 'square', coarse: -12, fine: 0, level: 1 }, { on: true, wave: 'saw', coarse: -12, fine: 12, level: 0.5, sync: true }, { on: true, wave: 'triangle', level: 1 }],
    filter: { type: 'hpf', slope: 12, cutoff: 0.5, resonance: 0.25, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.2 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'saw', rate: 0.5 }], pitch: { lfo1: 0.1 }, effects: { reverb: { type: 'reverb', level: 0.5 } } });
  const get = (k) => readParam(data, by.get(k)); assert.equal(P.semitones(get('vco1.freq')), -12); assert.equal(get('sync'), 2); assert.equal(get('mode'), 0); assert.equal(get('monoMode'), 0); assert.equal(get('glide'), 1); assert.equal(get('bend'), 12); assert.equal(get('lfo1.wave'), 2); assert.equal(get('lfo1.to0'), 2); assert.equal(get('lfo1.to5'), 1); assert.ok(Math.abs(P.detune(get('vco2.detune')) - 0.12) < 0.02);
  assert.ok(report.dropped.some((x) => /reverb/.test(x)) && report.dropped.some((x) => /oscillators 3/.test(x)) && report.approximated.some((x) => /hpf/.test(x)));
});

test('connection: what each one carries', () => {
  const l = def.link({ output: 'Kijimi MK2', input: 'Kijimi MK2' }); assert.ok(l.can.includes('reply') && l.can.includes('sysex'));
  const m = def.link({ output: 'MIDI (interface)', input: 'MIDI (interface)' }); assert.ok(m.can.includes('sysex') && m.can.includes('reply'), 'it answers at the MIDI socket too'); assert.ok(!def.link({ output: 'Kijimi MK2', input: 'other' }).can.includes('reply'));
});
