// Yamaha PSR-S900: messages, lists and the demo unit behind the app's own client (docs/devices/yamaha-psr-s900.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/yamaha-psr-s900.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k), list = (o) => (!o?.length ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' '), own = (s) => s.split(' ').map((x) => parseInt(x, 16));
const ctx = { deviceId: 0, channel: 0, names: {} }, X = def._test.X, by = (o, label) => obj(o).params.find((p) => p.label === label);
const sent = (o, label, v, d = obj(o).init()) => { const p = by(o, label); assert.ok(p, `${o} ${label}`); writeParam(d, p, v); return list(p.send ? p.send(v, ctx, d) : obj(o).sendParam(p, v, d, ctx)).map(hex); };

test('PSR-S900: single settings, panel functions', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['parts', 'effects', 'mic', 'drums', 'voices', 'panel', 'system']);
  assert.deepEqual(sent('parts', 'Volume', 90), ['f0 43 10 4c 08 00 0b 5a f7']); assert.deepEqual(sent('panel', 'Tempo', 60), ['f0 43 7e 01 00 3d 04 40 f7']);
  assert.deepEqual(sent('panel', 'Right 2', 127), ['f0 43 73 01 50 08 01 00 7f f7']); assert.deepEqual(sent('panel', 'Left Octave', 0x3f), ['f0 43 73 01 50 08 03 03 3f f7']);
  const p = obj('panel'), d = p.receive(Uint8Array.from(own('f0 43 73 01 50 08 03 00 7f f7')), p.init()); assert.equal(readParam(d, by('panel', 'Left')), 127); assert.equal(readParam(p.receive(Uint8Array.from(own('f0 43 73 01 50 08 01 03 41 f7')), d), by('panel', 'Right 2 Octave')), 0x41);
  assert.equal(p.receive(Uint8Array.from(own('f0 43 73 01 50 08 05 00 7f f7')), d), null);
});

test('PSR-S900: only what the unit has is on the pages', () => {
  const o = obj('effects'), kinds = o.params.filter((p) => p.kind === 'insType'), chorus = o.params.find((p) => p.kind === 'fxType' && p.section === 'chorus');
  assert.equal(kinds.length, 3); assert.equal(kinds[0].options.length, 107); assert.ok(!chorus.options.some(([v]) => v === 72 * 128 + 8));
  assert.ok(!by('panel', 'Mode'), 'no key lights'); assert.ok(!by('voices', 'Soft Pedal Depth')); assert.equal(obj('mic').params.find((p) => p.kind === 'harmonyType').options.length, 61);
  assert.ok(X.PANEL_OPTIONS.some(([, n]) => /SUITCASE EP/.test(n)) && X.PANEL_OPTIONS.length === 86, String(X.PANEL_OPTIONS.length)); assert.ok(by('parts', 'Bank MSB'));
});

test('PSR-S900: every effect type and every setting has a value in its range and a text', () => {
  for (const o of def.objects) for (const p of o.params) {
    const init = o.init(), q = { ...p, ...p.dynamic?.(init, ctx) }; if (q.hidden) continue;
    const v = readParam(init, q), { min, max } = paramRange(q), what = `${o.key} ${p.key} ${q.label}`;
    if (q.options) assert.ok(q.options.some(([x]) => x === v), `${what}: ${v}`); else assert.ok(v >= min && v <= max, `${what}: ${v}`);
    assert.ok(!/undefined|NaN/.test(`${q.label} ${formatParam(q, v)}`), what);
  }
  const o = obj('effects');
  for (const p of o.params.filter((x) => x.kind === 'fxType')) for (const [v, name] of p.options) {
    const d = o.init(); writeParam(d, p, v); p.after(d, v);
    for (const q of o.params.filter((x) => x.section === p.section && /P\d+$/.test(x.key))) { const s = { ...q, ...q.dynamic(d) }, y = readParam(d, q); if (s.hidden) continue; const { min, max } = paramRange(s); assert.ok(y >= min && y <= max, `${name} ${s.label} ${y}`); for (const x of [min, max]) assert.ok(!/undefined|NaN/.test(formatParam(s, x)), `${name} ${s.label}`); }
  }
});

test('PSR-S900: the demo unit takes and gives every page', async () => {
  const sim = def.simulate(), t = new Emitter(); let tail = Promise.resolve();
  t.output = {}; t.send = (m) => { tail = tail.then(() => { for (const x of sim.handle(Uint8Array.from(m)) ?? []) t.emit('sysex', Uint8Array.from(x)); }); };
  const client = new DeviceClient(t, { minGap: 0, timeout: 1000 }), g = { client, ctx, transport: t, demo: true, objectData: {}, emit() {} };
  const api = { g, ctx, send: (o) => { for (const m of list(o)) client.send(Uint8Array.from(m)); }, toast() {}, request: async (m, match, get) => { const r = await client.request(Uint8Array.from(m), { match: (_m, raw) => match(raw), timeout: 1000 }); return get(r.raw ?? r); } };
  for (const o of def.objects.filter((x) => x.fetch)) {
    const d = await o.fetch(api); assert.deepEqual(d, o.init(), o.key);
    for (const [i, p] of o.params.entries()) { const s = { ...p, ...p.dynamic?.(d, ctx) }; if (s.hidden || p.relayout || p.kind || /Type|Mode/.test(p.label)) continue; const r = paramRange(s); writeParam(d, p, s.options ? s.options[i % s.options.length][0] : r.min + ((i * 13) % (r.max - r.min + 1))); }
    for (const m of o.sendAll.build(d, ctx)) assert.equal(def.neverSend(m), null, hex(m)); api.send(o.sendAll.build(d, ctx)); await client.drain(); await tail; assert.deepEqual(await o.fetch(api), d, `${o.key} after a send`);
    assert.deepEqual(o.fromSyx(o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m))), d, `${o.key} from a file`);
  }
});

test('PSR-S900: messages for a test program never go out', () => {
  assert.ok(X.isTestStart); for (const m of ['f0 43 10 4c 00 00 7e 00 f7', 'f0 7e 7f 09 01 f7', 'f0 43 7e 00 21 7f f7', 'c0 05']) assert.equal(def.neverSend(own(m)), null, m);
});
