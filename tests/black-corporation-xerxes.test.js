// Xerxes: messages, parameters, the demo unit, dumps, files and translator. The unit's own program: black-corporation-xerxes-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { demoProgram, _test } from '../js/devices/defs/black-corporation-xerxes.js';
import * as P from '../js/devices/defs/black-corporation-xerxes-params.js';
import { toCommon, fromCommon, FAMILY } from '../js/devices/defs/black-corporation-xerxes-translate.js';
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
    output: { name: 'Xerxes' }, input: { name: 'Xerxes' }, connected: true,
    on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); },
    send: (raw) => { for (const r of sim.handle(Uint8Array.from(raw)) || []) setTimeout(() => { for (const f of heard.sysex) f(Uint8Array.from(r)); }, 1); },
  };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'Xerxes' });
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
  // the unit's own settings (volume, channel, display ...) and two controls that do nothing are stored with a program; the rest is filler
  same(Array.from({ length: 154 }, (_, i) => i).filter((i) => !used.has(i)), [13, 23, 37, 38, 39, ...[1, 13, 16, 21, 23, 24, 27, 29, 30, 32, 33, 35, 37, 57, 58, 61, 63, 64, 65, 73, 74, 75, 76, 77, 78, 79, 80, 81, 86, 87, 88, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99].map((x) => 40 + x)]);
  for (const c of P.LAYOUT) { for (const k of c.rows?.flatMap((r) => r.keys) ?? []) assert.ok(by.has(k), k); assert.ok(P.PARAMS.some((p) => p.group === c.group), c.group); }
  for (const p of P.PARAMS) {
    const d = P.initProgram(), texts = new Set();
    for (const v of values(p)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(seen(p, d), v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); texts.add(t); }
    assert.ok(texts.size > 1, p.key);
  }
  const t = (key, v) => formatParam(seen(by.get(key), P.initProgram()), v);
  assert.equal(t('osc1.transpose', 64), '0 st'); assert.equal(t('detune', 64), '0.0 st'); assert.equal(t('vcf.freq', 127), '100.0%'); assert.equal(t('vcf.env', 0), '-100.0%'); assert.equal(t('env2.a', 127), '7.000 s'); assert.equal(t('lfo1.rate', 127), '40.00 Hz'); assert.equal(t('osc1.pw', 64), '50.0%'); assert.equal(t('degrees', 64), '180.0°');
});

test('messages: a stranger\'s are not taken for them, and the update commands are never built', () => {
  const d = demoProgram(3, 4), m = Uint8Array.from(M.program(3, 4, d)); assert.equal(m.length, 265); assert.ok(def.recognise(m) && def.isOwn(m)); assert.match(def.describe(m), /program Bank 3, 5/);
  for (const [i, v] of [[4, 2], [3, 7], [1, 1]]) { const x = Uint8Array.from(m); x[i] = v; assert.ok(!def.isOwn(x) && !def.recognise(x)); }
  assert.equal(M.programIn(m.slice(0, -2)), null); assert.ok(def.isRequest(M.request(0, 0)) && def.isRequest(M.playing()) && !def.isRequest(M.message(0x14, ...d)));
  const all = [...def.fullDump.flatMap((s) => list(s.bytes())), ...def.requests.flatMap((r) => list(r.bytes()))]; for (const x of all) assert.ok([0x13, 0x15, 0x33].includes(x[5]), x.join(' '));
});

test('live changes on their channels, all at once, the panel\'s controllers; settings wait for Store', async () => {
  const { sim, ctx, send, idle, g, heard } = demo(); const p = obj('program'); const d = Uint8Array.from(sim.state.playing); let live = 0;
  for (const q of P.PARAMS) {
    const all = values(q), some = q.options ? all : [37]; const sent = some.map((v) => { writeParam(d, q, v); return p.sendParam(q, v, d, ctx); }); if (!sent.some(Boolean)) { assert.ok(['settings', 'own'].includes(q.section), q.key); continue; }
    live++; for (const v of some) { writeParam(d, q, v); const m = list(p.sendParam(q, v, d, ctx)); send(m); if (m.length) assert.equal(sim.state.playing[q.place], v, `${q.key} ${v}`); else assert.equal(v, q.key === 'playback' ? 2 : 3, q.key); for (const x of m) assert.equal(x[0], q.place < 39 || q.key === 'playback' ? 0xb0 : 0xb1); }
  }
  assert.equal(live, 69);
  assert.equal(p.sendParam(by.get('vcf.freq'), 5, d, { channel: 1 })[0], 0xb0, 'channel 2 is for the buttons'); assert.equal(p.sendParam(by.get('vcf.freq'), 5, d, { channel: 4 })[0], 0xb4);
  d[80] = 0; same(p.sendParam(by.get('lfo2.wave'), 0, d, ctx).flat(), [0xb1, 44, 127, 0xb1, 41, 10, 0xb1, 44, 0]); // the panel shows LFO A: to B and back
  writeParam(d, by.get('glide.mode'), 2); writeParam(d, by.get('glide.on'), 1); assert.equal(d[96], 0, 'Glide switches Portamento off');
  const e = demoProgram(5, 77); send(p.sendAll.build(e, ctx)); await idle(); for (const q of P.PARAMS) if (q.section !== 'settings' && q.section !== 'own' && (!q.sends || q.sends.has(e[q.place]))) assert.equal(sim.state.playing[q.place], e[q.place], q.key);
  const s = P.initProgram(); g.objectData.program = s; for (const f of heard.midi) { f(Uint8Array.of(0xb0, 66, 99)); f(Uint8Array.of(0xb0, 78, 40)); f(Uint8Array.of(0xb0, 31, 40)); }
  const plain = P.initProgram(); plain[24] = 99; plain[35] = 40; same(s, plain); await new Promise((r) => { setTimeout(r, 100); });
});

test('programs: read, play, store and check; the factory banks are read only', async () => {
  const { sim, api, send, ctx, idle } = demo(); const s = obj('program').slots; const d = await s.fetch(api, 4, 20); same(d, demoProgram(4, 20)); assert.deepEqual([sim.state.bank, sim.state.number], [4, 20]);
  d[24] = 77; const msgs = s.store(6, 20, ctx, d); send(msgs); await idle();
  assert.equal(await s.stored(api, 6, 20, d), true); assert.equal(await s.stored(api, 6, 21, d), false); same(sim.get(4, 20), demoProgram(4, 20));
  assert.equal(s.writable(2), false); same(s.store(2, 0, ctx, d), []); assert.equal(def.gapAfter(msgs[1]), 300);
  assert.equal(obj('program').fetch, undefined, 'the unit does not send the sound playing'); same(obj('program').fromSyx([Uint8Array.from(obj('program').toSyx(d))]), P.stored(d));
  sim.state.slots.set('7:0', new Uint8Array(256).fill(127)); await assert.rejects(async () => s.fetch(api, 7, 0), /empty/);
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
  const items = def.libraryItems(msgs); assert.equal(items.length, 129); assert.equal(items[5].label, 'Bank 2, 6'); same(items[5].data, demoProgram(1, 5)); same(items[5].msgs[0], M.bank(1)); assert.ok(isTuning(items[128].msgs[1])); assert.ok(decodeTuning(items[128].msgs[1]));
  same(def.libraryItems([Uint8Array.from(M.program(2, 0, demoProgram(0, 1)))])[0].msgs, [], 'a factory bank is not written');
});

test('translator: the whole program back, a sound from elsewhere', () => {
  for (let k = 0; k < 40; k++) {
    const d = demoProgram(k % 9, k * 3), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const e = fromCommon(c).data;
    for (const key of ['vcf.freq', 'osc2.octave', 'osc1.wave', 'detune', 'env1.a', 'env2.r', 'lfo1.rate', 'osc1.level']) assert.ok(Math.abs(e[by.get(key).place] - d[by.get(key).place]) <= (key === 'detune' ? 6 : 1), `${key} ${k}: ${e[by.get(key).place]} ${d[by.get(key).place]}`);
  }
  const { data, report } = fromCommon({ model: 1, kind: 'patch', voice: { mode: 'legato', portamento: { on: true, time: 0.5 }, bendUp: 12 }, osc: [{ on: true, wave: 'square', coarse: -12, fine: 0, level: 1 }, { on: true, wave: 'saw', coarse: -12, fine: 12, level: 0.5, sync: true }, { on: true, wave: 'triangle', level: 1 }],
    filter: { type: 'hpf', slope: 24, cutoff: 0.5, resonance: 0.25, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.2 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'saw', rate: 0.5 }], pitch: { lfo1: 0.1 }, effects: { reverb: { type: 'reverb', level: 0.5 }, chorus: { type: 'chorus', level: 0.5 } } });
  const get = (k) => readParam(data, by.get(k)); assert.equal(get('osc1.octave'), 0); assert.equal(get('osc1.transpose'), 64); assert.equal(get('osc1.wave'), 2); assert.equal(get('sync'), 1); assert.equal(get('vcf.type'), 3); assert.equal(get('mode'), 0); assert.equal(get('monoMode'), 0); assert.equal(get('glide.mode'), 1); assert.equal(get('bend'), 12); assert.equal(get('lfo1.wave'), 3); assert.equal(get('lfo1.toOsc'), 3); assert.equal(get('lfo1.toVc'), 0); assert.equal(get('chorus'), 1); assert.ok(Math.abs(P.centre(get('detune')) - 0.12) < 0.02);
  assert.ok(report.dropped.some((x) => /reverb/.test(x)) && report.dropped.some((x) => /oscillators 3/.test(x)) && report.approximated.some((x) => /24 dB/.test(x)));
});

test('connection: what each one carries', () => {
  const l = def.link({ output: 'Xerxes', input: 'Xerxes' }); assert.ok(l.can.includes('reply') && l.can.includes('sysex'));
  const m = def.link({ output: 'MIDI (interface)', input: 'MIDI (interface)' }); assert.ok(m.can.includes('sysex') && !m.can.includes('reply'), 'it answers over USB only'); assert.ok(!def.link({ output: 'Xerxes', input: 'other' }).can.includes('reply'));
});
