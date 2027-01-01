// Yamaha PSR-530: messages, lists, the demo unit behind the app's own client, its own bulk dumps and what may never go out (docs/devices/yamaha-psr530.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { dumpFault } from '../js/devices/defs/yamaha-psr530.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { Emitter } from '../js/core/emitter.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k), list = (o) => (!o?.length ? [] : typeof o[0] === 'number' ? [o] : o), hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' '), own = (s) => s.split(' ').map((x) => parseInt(x, 16));
const ctx = { deviceId: 0, channel: 0, names: {} }, X = def._test.X, by = (o, label) => obj(o).params.find((p) => p.label === label);
const sent = (o, label, v, d = obj(o).init()) => { const p = by(o, label); assert.ok(p, `${o} ${label}`); writeParam(d, p, v); return list(p.send ? p.send(v, ctx, d) : obj(o).sendParam(p, v, d, ctx)).map(hex); };

test('PSR-530: single settings, panel functions', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['parts', 'effects', 'drums', 'panel', 'system']); assert.equal(def.fromDocs, undefined);
  assert.deepEqual(sent('parts', 'Volume', 90), ['f0 43 10 4c 08 00 0b 5a f7']); assert.equal(sent('effects', 'Reverb Type', 128 + 17)[0], 'f0 43 10 4c 02 01 00 01 11 f7');
  assert.deepEqual(sent('panel', 'Section', 9), ['f0 43 7e 00 09 7f f7']); assert.deepEqual(sent('panel', 'Tempo', 60), ['f0 43 7e 01 00 3d 04 40 f7']); assert.deepEqual(sent('panel', 'Clock', 3), ['f0 43 73 01 03 f7']); assert.deepEqual(sent('panel', 'DOC Playback', 0x14), ['f0 43 73 01 14 f7']);
  const d = obj('panel').init(); writeParam(d, by('panel', 'Channel'), 4); assert.deepEqual(sent('panel', 'Volume, Expression, Pan', 0, d), ['f0 43 73 01 11 04 45 00 f7']);
  assert.equal(readParam(obj('panel').receive(own('f0 43 73 01 11 04 45 00 f7'), obj('panel').init()), by('panel', 'Channel')), 4);
  assert.ok(!by('panel', 'Chord Root')); assert.equal(obj('panel').receive(own('f0 43 7e 02 31 00 7f 7f f7'), obj('panel').init()), null);
});

test('PSR-530: only what the unit has is on the pages', () => {
  const labels = obj('parts').params.filter((p) => p.section === 'p0').map((p) => p.label);
  for (const l of ['Receive Pitch Bend', 'AC1 Controller', 'Velocity Limit Low', 'EQ Low Gain']) assert.ok(!labels.includes(l), l);
  for (const l of ['Portamento Time', 'Tuning C#', 'Vibrato Delay']) assert.ok(labels.includes(l), l);
  assert.deepEqual(by('parts', 'Same Note Key Assign')?.options.length ?? obj('parts').params.find((p) => p.offset === 6).options.length, 2);
  assert.equal(X.KITS.length, 12); assert.equal(X.PANEL_OPTIONS.length, 212); assert.equal(X.voiceName(0, 112, 0), 'Grand Piano'); assert.equal(X.voiceName(127, 0, 27), 'Dance Kit');
  assert.ok(X.kitNotes(127, 27).some(([n, t]) => n === 36 && t === 'AnBD Dance-3')); assert.ok(X.kitNotes(126, 1).some(([n]) => n === 87));
  assert.deepEqual(['reverb', 'chorus', 'variation'].map((k) => X.EFFECT_TYPES[k].length), [24, 16, 82]);
});

test('PSR-530: every effect type and every setting has a value in its range and a text', () => {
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

test('PSR-530: the demo unit takes and gives every page', async () => {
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

const sum = (a) => a.reduce((s, x) => s + x, 0), end = (a) => [...a, (128 - (sum(a) % 128)) % 128];
const nibbles = (n, k) => Array.from({ length: n }, (_, i) => (i * k) % 16), head = (kind, ...length) => [0xf0, 0x43, 0x73, 0x4b, 6, kind, ...length];
test('PSR-530: its own bulk dumps are kept, and only whole ones go back', () => {
  const styles = [...head(7, 0, 0, 1, 7, 6, 10), ...end(nibbles(5994, 7)), 0xf7], empty = [...head(10, 0, 0, 0, 0, 1, 8), ...Array(25).fill(0), 0xf7], regs = [...head(9, 8, 4, 10, 0), ...nibbles(128, 3), ...Array.from({ length: 32 }, (_, k) => end(nibbles(1056, k + 1))).flat(), 5, 0xf7];
  assert.equal(regs.length, 33964); for (const m of [styles, regs]) { assert.equal(dumpFault(m), null); assert.equal(def.isOwn(m), true); assert.equal(def.neverSend(m), null); assert.equal(def.skipOnSend(m), null); assert.ok(def.gapAfter(m) >= 300); }
  assert.match(def.skipOnSend(empty), /empty user song/);
  for (const m of [styles, regs]) { const bad = [...m]; bad[3000] ^= 2; assert.equal(def.neverSend(bad), 'a damaged dump'); assert.equal(def.neverSend([...m.slice(0, 900), 0xf7]), 'a damaged dump'); }
  assert.deepEqual(def.libraryItems([styles, regs]).map((i) => [i.key, i.msgs.length]), [['dumps', 2]]);
});

test('PSR-530: messages that stop the unit never go out', () => {
  for (const m of ['f0 43 73 01 60 00 f7', 'f0 43 73 01 61 00 f7', 'f0 43 73 4b 1d f7', 'f0 43 73 01 1d f7', 'f0 43 73 01 18 f7', 'f0 43 73 01 11 00 40 00 f7', 'f0 43 7e 02 31 00 7f 7f f7', 'f0 43 7e 00 40 7f f7', 'f0 43 73 4b 06 05 00 f7', 'f0 43 10 47 00 00 00 f7']) assert.ok(def.neverSend(own(m)), m);
  for (const m of ['f0 43 73 01 02 f7', 'f0 43 73 01 13 f7', 'f0 43 7e 00 21 7f f7', 'f0 43 10 4c 00 00 7e 00 f7', 'f0 7e 7f 09 01 f7', 'c0 05']) assert.equal(def.neverSend(own(m)), null, m);
});
