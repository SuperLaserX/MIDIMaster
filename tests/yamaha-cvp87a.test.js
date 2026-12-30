import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, control, isPanel, isTuning, own, panelDump, parse, tuningDump } from '../js/devices/defs/yamaha-cvp87a.js';

const ctx = { channel: 0 }, [panel, tuning, channels, drums] = def.objects, param = (o, key) => o.params.find((p) => p.key === key), hex = (l) => Array.from(l, (x) => x.toString(16).padStart(2, '0')).join(' ');
const FIRST = 'f0 43 00 7c 00 22 53 4b 20 20 43 56 50 27 39 33 30 30 00 00 00 00 7f 00 00 27 00 58 58 58 58 36 00 09 40 01 40 00 00 00 00 f7'; // what the program sends after switching on, in the emulator
const bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));

test('CVP-87A: the panel data come and go byte for byte', () => {
  const raw = bytes(FIRST); assert.ok(isPanel(raw)); const d = panel.receive(raw, panel.init(), ctx);
  assert.equal(param(panel, 'tempo').get(d), 39); assert.equal(param(panel, 'voice').options[d[3]][1], '1 PIANO'); assert.equal(hex(panel.toSyx(d, ctx)[0]), FIRST);
  assert.deepEqual(Array.from(panel.fromSyx([raw]).subarray(0, 22)), Array.from(raw.slice(18, 40))); raw[25] ^= 1; assert.equal(isPanel(raw), false); assert.ok(def.skipOnSend(raw)); assert.equal(def.skipOnSend(bytes(FIRST)), null);
});

test('CVP-87A: a change of each setting comes back in the demo unit', () => {
  const sim = def.simulate(), read = () => panel.receive(Uint8Array.from(sim.handle(T.ask(ctx))[0]), panel.init(), ctx); for (const [k, v] of [['solo', 127], ['mode', 1]]) for (const m of [param(panel, k).send(v, ctx, read())].flat(0)) for (const x of Array.isArray(m[0]) ? m : [m]) sim.handle(x);
  for (const p of panel.params.filter((x) => x.offset < 22)) {
    const d = read(), now = p.get ? p.get(d) : d[p.offset], list = p.options?.map(([x]) => x) ?? [p.min, p.max, 90], v = list.find((x) => x !== now && !(p.key === 'pedal' && x === 1)); if (['solo', 'mode'].includes(p.key)) continue;
    if (p.set) p.set(d, v); else d[p.offset] = v; const m = p.send(v, ctx, d); for (const x of Array.isArray(m[0]) ? m : [m]) sim.handle(x);
    const e = read(); assert.equal(p.get ? p.get(e) : e[p.offset], v, p.label);
  }
});

test('CVP-87A: the page follows the panel of the unit', () => {
  const got = (m) => panel.receive(Uint8Array.from(m), panel.init(), ctx);
  assert.equal(got([0xc0, 5])[3], 5); assert.equal(got([0xbf, 91, 12])[18], 12); assert.equal(got(control(0x19, 9, 5))[11], 9); assert.equal(got(control(0x10, 2))[22], 2); assert.equal(got(own(3))[24], 3); assert.equal(got(control(0x5c, 60)), null); assert.equal(got([0xf0, 0x43, 0x73, 1, 0x11, 0, 0x59, 4, 0xf7])[17], 4);
  assert.equal(param(panel, 'tempo').get(got(own(0x11, 0x1f, 0x18, 2))), 280); assert.deepEqual(param(panel, 'abc').send(255, ctx), []);
});

test('CVP-87A: the tuning of the keys', () => {
  const d = tuning.init(), p = tuning.params[39]; assert.equal(p.label, 'C3'); p.set(d, -2); assert.equal(p.get(d), -2); const raw = Uint8Array.from(tuningDump(d)); assert.ok(isTuning(raw)); assert.equal(raw.length, 188); assert.deepEqual(Array.from(tuning.fromSyx([raw])), Array.from(d));
  assert.deepEqual(p.send(-2).map(hex), ['f0 43 73 34 11 00 5e 3c f7', 'f0 43 73 34 11 00 5f 7e f7']); assert.equal(p.format(44), '+51.6 cents'); assert.equal(p.parse('+51.6'), 44); assert.equal(tuning.params[0].label, 'A-1'); assert.equal(tuning.params.at(-1).label, 'C7');
});

test('CVP-87A: channels and drum sounds', () => {
  assert.deepEqual(param(channels, 'voice2').send(5, ctx).map(hex), ['c2 05']); assert.equal(param(channels, 'voice14'), undefined); assert.deepEqual(param(channels, 'bend0').send(7, ctx).map(hex), ['b0 65 00', 'b0 64 00', 'b0 06 07', 'b0 65 7f', 'b0 64 7f']);
  assert.deepEqual(param(drums, 'rev54').send(16, ctx).map(hex), ['f0 43 73 34 11 0e 30 43 36 5b 10 f7']); assert.deepEqual(param(drums, 'pan54').send(0x48, ctx).map(hex), ['f0 43 73 34 11 0e 30 47 36 48 f7']);
  const d = drums.receive(Uint8Array.from(T.drum(1, 54, 0x23)), drums.init(), ctx); assert.equal(param(drums, 'pan54').get(d), 0x20); assert.equal(param(drums, 'pan54').get(drums.receive(Uint8Array.from(T.drum(1, 1, 2)), d, ctx)), T.UNKNOWN);
  assert.equal(new Set(T.DRUM_ROWS.map((r) => r.key)).size, 100);
});

test('CVP-87A: messages of unknown purpose stay out', () => {
  for (const b of [0x16, 0x17, 0x60, 0x61, 0x62]) assert.ok(def.skipOnSend(own(b))); for (const b of [2, 3, 0x13, 0x14, 0x15, 0x18, 0x70]) assert.equal(def.skipOnSend(own(b)), null); assert.equal(parse([0xf0, 0x43, 0x73, 0x39, 2, 0xf7]), null); assert.match(def.describe(own(0x11, 0x1f, 78, 0)), /tempo 78/);
});
