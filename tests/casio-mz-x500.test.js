// Casio MZ-X500 / MZ-X300 against Casio's MIDI Implementation (docs/devices/casio-mz-x500.md): messages as printed, the demo unit behind the app's
// own client, stores, files and translators. Nothing here was checked on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/casio-mz-x500.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const { P, MIX } = _test, obj = (k) => def.objects.find((o) => o.key === k), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ').toUpperCase(), bytes = (t) => Uint8Array.from(t.split(' '), (x) => parseInt(x, 16));
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o), MEMORY = ['tone', 'hex', 'drums', 'melody', 'split', 'wave'];
const some = (o, d, k = 3) => { for (const p of o.params) { const s = { ...p, ...p.dynamic?.(d) }; if (s.hidden) continue; const r = paramRange(s, d); writeParam(d, p, s.options ? s.options[k++ % s.options.length][0] : r.min + (k++ * 7) % (r.max - r.min + 1)); } return d; };
function demo() {
  const sim = def.simulate(), t = new Emitter(), log = [], put = []; let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { log.push(Uint8Array.from(m)); tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m))) t.emit('sysex', Uint8Array.from(x)); }); };
  const client = new DeviceClient(t, { minGap: 0, timeout: 300 }), ctx = { names: {}, data: {} }, g = { client, ctx, transport: t, demo: true, entry: { id: 'casio-mz-x500' }, host: { library: { put: async (x) => put.push(x) } } };
  return { sim, log, put, api: { g, ctx, send: (o) => list(o).forEach((m) => client.send(Uint8Array.from(m))), confirm: async () => false, toast: (m) => log.push(m) }, done: async () => { await client.drain(); await tail; } };
}

test('MZ-X: messages of the user memory as the document lays them out', () => {
  // act 01, category 09, area 1, set 200 (48 01), blocks high to low (step 6, layer 5), parameter 26, index 0, length 1
  const im = P.IMAGES.hex, d = im.init(), p = im.params.find((q) => q.group === 'Layer 6: Amp envelope' && q.label === 'Release 2 time'); writeParam(d, p, 5);
  assert.ok(P.write(im, d, 200).map(hex).includes('F0 44 17 02 7F 01 09 01 48 01 00 00 00 00 06 00 05 00 26 00 00 00 00 00 05 F7'));
  assert.equal(hex(P.ask(P.IMAGES.tone, 3)[0].bytes), 'F0 44 17 02 7F 00 03 01 03 00 00 00 00 00 00 00 00 00 00 00 00 00 0F 00 F7', 'the name: 16 characters in one request');
  const w = P.IMAGES.wave, x = w.init(); writeParam(x, w.params.find((q) => q.key === 'coarse'), -12); assert.ok(P.write(w, x, 0).map(hex).some((m) => m.endsWith('01 00 00 00 00 00 00 50 03 F7')), '-1 octave is 1110100.0 00000000');
  for (const k of MEMORY) for (const m of P.write(P.IMAGES[k], P.IMAGES[k].init(), 999)) { assert.ok(m.length <= 48, `${k}: ${m.length} bytes`); assert.ok(m.slice(1, -1).every((b) => b < 128)); }
});

test('MZ-X: the parts, tuning and effects as the document prints them', () => {
  const o = obj('parts'), sent = (key, v, d = o.init()) => { const p = o.params.find((q) => q.key === key); assert.ok(p, key); writeParam(d, p, v); return o.sendParam(p, v, d).map(hex); };
  assert.deepEqual(sent('on3', 0), ['B2 62 00', 'B2 63 22', 'B2 06 00', 'B2 26 00', 'B2 64 7F', 'B2 65 7F']);
  assert.deepEqual(sent('bend1', 24).slice(0, 4), ['B0 64 00', 'B0 65 00', 'B0 06 18', 'B0 26 00']); assert.deepEqual(sent('coarse16', 0x28).slice(0, 3), ['BF 64 02', 'BF 65 00', 'BF 06 28']);
  assert.deepEqual(sent('own2', 0), []); assert.deepEqual(sent('prog2', 9), ['B1 00 00', 'B1 20 00', 'C1 09']); assert.deepEqual(sent('cc65_1', 1), ['B0 41 7F']);
  assert.deepEqual(sent('sys_reverb', 8), ['F0 7F 7F 04 05 01 01 01 01 01 00 08 F7']); assert.deepEqual(sent('sys_toReverb', 9), ['F0 7F 7F 04 05 01 01 01 01 02 04 09 F7']); assert.deepEqual(sent('sys_volume', 5), ['F0 7F 7F 04 01 00 05 F7']);
  for (const [hz, l, m] of [[415.5, 0x43, 0], [415.8, 0x29, 1], [439.9, 0x60, 0x3f], [440, 0, 0x40], [465.6, 0x54, 0x7e], [465.9, 0x30, 0x7f]]) assert.equal(MIX.tuneValue(Math.round(hz * 10)), (m << 7) | l, `${hz} Hz`);
  const l = obj('live'), one = (key, part) => { l.target.set(part); return l.sendParam(l.params.find((p) => p.key === key), 0, l.init()).map(hex).slice(0, 3); };
  assert.deepEqual(one('dsp15', 1), ['B1 62 0F', 'B1 63 23', 'B1 06 40']); assert.deepEqual(one('l5_1', 0), ['B0 62 01', 'B0 63 55', 'B0 06 40']); assert.deepEqual(one('detune', 0), ['B0 62 00', 'B0 63 56', 'B0 06 01']);
});

test('MZ-X: every value of the live pages reaches the demo unit and comes back into the page', () => {
  for (const key of ['parts', 'live']) { const o = obj(key), ctx = { data: {} }; o.target?.set(4); let n = 0;
    for (const p of o.params) { const d = o.init(); if (key === 'parts') for (const q of o.params) if (q.what === 'own') writeParam(d, q, 1); const r = paramRange(p, d);
      for (const v of p.options ? p.options.map((x) => x[0]) : [r.min, Math.floor((r.min + r.max) / 2), r.max]) { writeParam(d, p, v); if (p.what === 'own' && !v) continue; const sim = def.simulate(); let page = o.init(); for (const m of o.sendParam(p, v, d)) { sim.handle(Uint8Array.from(m)); page = o.receive(Uint8Array.from(m), page, ctx) ?? page; } assert.equal(readParam(sim.state[key], p), v, `${p.key} ${v}`); assert.equal(readParam(page, p), v, p.key); assert.ok(formatParam(p, v, d)); n++; } }
    assert.ok(n > 100); }
  const o = obj('parts'), d = some(o, o.init()), sim = def.simulate(); for (const m of o.sendAll.build(d)) sim.handle(Uint8Array.from(m)); for (const p of o.params) if (!['msb', 'prog'].includes(p.what) && p.what !== 'own') assert.equal(readParam(sim.state.parts, p), readParam(d, p), p.key);
});

test('MZ-X: read, store with a question and a copy first, read back', async () => {
  for (const k of MEMORY) {
    const u = demo(), o = obj(k), d = some(o, o.init()), q = o.slots.storeQuestion(0, 7, u.api.ctx, d); assert.match(q, /007 of the user memory\? It replaces what is there\./);
    const msgs = o.slots.store(0, 7, u.api.ctx, d), near = [6, 8].map((n) => Uint8Array.from(u.sim.state.setOf(k, n))); assert.equal(await def.beforeWrite(u.api, msgs), true); assert.equal(u.put.length, 1); assert.match(u.put[0].name, /007 before a store/);
    u.api.send(msgs); await u.done(); assert.deepEqual(u.sim.state.setOf(k, 7), d, k); assert.deepEqual([6, 8].map((n) => u.sim.state.setOf(k, n)), near, 'the neighbours stay');
    if (o.slots.stored) assert.equal(await o.slots.stored(u.api, 0, 7, d), true);
    const got = await o.slots.fetch(u.api, 0, 7); assert.deepEqual(got, d, k); assert.deepEqual(o.fromSyx(o.toSyx(d)), d);
    const items = def.libraryItems([...msgs].map((m) => Uint8Array.from(m))); assert.deepEqual([items.length, items[0].object], [1, k]); assert.match(def.sendQuestion(msgs), /007 in the user memory/);
  }
  const u = demo(), names = []; await obj('tone').slots.scanBank(u.api, 0, (i, t) => names.push(t)); assert.equal(names.length, 12); assert.equal(names[1], 'Demo tone 2');
  await assert.rejects(() => obj('hex').slots.fetch(u.api, 5, 0), /nothing at this number/);
});

test('MZ-X: only settings and system messages leave a file, never requests or whole sets', () => {
  assert.equal(def.skipOnSend(bytes('F0 44 17 02 7F 00 03 01 03 00 00 00 00 00 00 00 00 00 00 00 00 00 0F 00 F7')), 'request'); assert.ok(def.skipOnSend(bytes('F0 44 17 02 7F 08 01 F7'))); assert.ok(def.skipOnSend(bytes('F0 7E 7F 09 01 F7')));
  // a setting of the PX-5S (area 3) belongs to another unit
  assert.equal(def.recognise(bytes('F0 44 17 02 7F 01 02 03 00 00 00 00 00 00 00 00 00 00 03 00 00 00 00 00 7E F7')), false);
});

test('MZ-X: Head Library', () => {
  for (const k of ['tone', 'hex', 'drums', 'parts']) { const o = obj(k), d = some(o, o.init()); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d, k); }
  const lead = { model: 'mm-synth-1', kind: 'patch', name: 'Lead', osc: [{ on: true, wave: 'saw', coarse: -12, fine: 50, level: 1 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.2, env: { attack: 0.1, decay: 0.2, sustain: 0.5, release: 0.3 } }, voice: { mode: 'mono' } };
  const { data, report } = obj('hex').fromCommon(lead, obj('hex').init()), c = obj('hex').toCommon(data); assert.equal(c.osc[0].coarse, -12); assert.equal(c.osc[0].fine, 50); assert.equal(c.osc[1].on, false); assert.ok(Math.abs(c.filter.env.sustain - 0.5) < 0.02); assert.match(report.dropped.join(), /waves/);
});
