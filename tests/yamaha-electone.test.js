// Yamaha Electone ELS-01, EL-900m and EL-57 (docs/devices/yamaha-electone.md) against the MIDI Data Format of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';

const load = async (id) => (await import(`../js/devices/defs/yamaha-electone-${id}.js`)).default;
const ELS = await load('els-01'), EL9 = await load('el-900m'), EL5 = await load('el-57');
const obj = (def, k) => def.objects.find((o) => o.key === k), par = (def, o, key) => { const p = obj(def, o).params.find((x) => x.key === key); assert.ok(p, `${o} ${key}`); return p; };
const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' '), bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));
const sent = (def, o, key, v) => par(def, o, key).send(v).map(hex), after = (def, o, key, ...msgs) => { let d = obj(def, o).init(); for (const m of msgs) d = obj(def, o).receive(bytes(m), d) ?? d; const p = par(def, o, key); return formatParam({ ...p, ...p.dynamic?.(d) }, readParam(d, p)); };

test('ELS-01: the messages of its manual, pages 229 to 238', () => {
  assert.deepEqual(sent(ELS, 'voices', 'v7_volume', 99), ['f0 43 70 78 44 10 07 11 63 f7']); assert.deepEqual(sent(ELS, 'voices', 'v0_button13', (1 * 128 + 2) * 3 + 2), ['f0 43 70 78 44 10 00 0d 01 02 02 00 00 f7']);
  assert.deepEqual(sent(ELS, 'voices', 'v2_e1type', 0x42 * 128 + 0x10), ['f0 43 70 78 44 10 02 40 00 42 10 f7']); assert.deepEqual(sent(ELS, 'voices', 'v2_e2p15', 129), ['f0 43 70 78 44 10 02 61 01 01 f7']);
  assert.deepEqual(sent(ELS, 'flutes', 'f1_f8', 5), ['f0 43 70 78 44 11 01 08 05 f7']); assert.deepEqual(sent(ELS, 'rhythm', 's34', 1), ['f0 43 70 78 44 13 05 22 01 f7']); assert.deepEqual(sent(ELS, 'rhythm', 'button11', 130), ['f0 43 70 78 44 13 00 0b 01 02 f7']);
  assert.deepEqual(sent(ELS, 'system', 'menu', (4 * 5 + 3) * 12 + 11), ['f0 43 70 78 44 14 00 0a 04 03 0b f7']); assert.deepEqual(sent(ELS, 'system', 'memory', 15), ['f0 43 70 78 41 0f 0f f7']); assert.deepEqual(sent(ELS, 'system', 'rotarySpeed', 127), ['f0 43 70 78 44 14 03 02 00 7f f7']);
  const menu = par(ELS, 'system', 'menu').options; assert.equal(menu.length, 300); assert.equal(menu[60 + 23][1], 'Pops & Rock 2-12 Ground Beat'); assert.equal(menu[299][1], 'Symphony & World 5-12 Fantasy D');
});

test('EL-900m and EL-57: the messages of their manuals', () => {
  assert.deepEqual(sent(EL9, 'voices', 'v6_pan', 0x75), ['f0 43 70 78 44 00 06 15 75 f7']); assert.equal(formatParam(par(EL9, 'voices', 'v6_pan'), 0x75), 'L3'); assert.deepEqual(sent(EL9, 'flutes', 'f1_f8', 7), ['f0 43 70 78 44 01 01 08 07 f7']); assert.deepEqual(sent(EL9, 'rhythm', 'kbpMenu2', 8), ['f0 43 70 78 44 02 02 11 08 f7']);
  assert.deepEqual(sent(EL9, 'system', 'reverbDepth', 127), ['f0 43 70 78 41 1b 00 f7']); assert.deepEqual(sent(EL9, 'system', 'Distortion1', 3), ['f0 43 70 78 44 04 00 69 03 f7']); assert.deepEqual(sent(EL9, 'rhythm', 'tempo', 120), ['f0 43 70 70 40 50 00 1e f7']);
  assert.deepEqual(sent(EL5, 'panel', 'voice7', 4), ['f0 43 70 78 41 07 04 f7']); assert.deepEqual(sent(EL5, 'panel', 'volume7', 27), ['f0 43 70 78 41 17 64 f7']); assert.deepEqual(sent(EL5, 'panel', 'tempo', 100), ['f0 43 70 70 40 50 7f 00 19 f7']);
  assert.deepEqual(EL5.fullDump.map((s) => hex(s.bytes()[0])).slice(0, 2), ['f0 43 70 78 11 f7', 'f0 43 70 78 12 f7']); assert.equal(EL9.fullDump.length, 6); assert.equal(ELS.fullDump, undefined);
});

test('the pages follow the panel of the unit and say what is not known', () => {
  assert.equal(after(ELS, 'voices', 'v5_volume'), '?'); assert.equal(after(ELS, 'voices', 'v5_volume', 'f0 43 70 78 41 19 00 f7'), '127'); assert.equal(after(ELS, 'voices', 'v5_volume', 'f0 43 70 78 41 19 00 f7', 'f0 43 70 78 42 3c 01 02 03 f7'), '?');
  assert.equal(after(ELS, 'voices', 'v7_brilliance', 'f0 43 70 78 41 48 06 f7'), '127'); assert.equal(after(EL9, 'voices', 'v3_brilliance', 'f0 43 70 78 41 45 01 f7'), 'Brilliant 2'); assert.equal(after(ELS, 'voices', 'v6_lower', 'f0 43 70 78 41 37 01 f7'), 'On');
  assert.equal(after(EL5, 'panel', 'voice2'), '?'); assert.equal(after(EL5, 'panel', 'voice2', 'f0 43 70 78 41 02 03 f7'), 'Button 4'); assert.equal(after(EL5, 'panel', 'voice2', 'f0 43 70 78 41 02 03 f7', 'cf 01'), '?');
  { const o = obj(ELS, 'system'), d = o.init(), p = par(ELS, 'system', 'foot'); assert.deepEqual(p.send(readParam(d, p)), []); assert.equal(o.receive(bytes('cf 01'), d), null); }
  assert.equal(after(ELS, 'voices', 'v1_button2', 'f0 43 70 78 44 10 01 02 05 06 01 00 00 f7'), '5.6.1'); assert.equal(after(EL9, 'voices', 'v4_volume', 'f0 43 70 78 41 16 7f f7', 'cf 03'), '?');
});

test('every setting goes out and comes back; a page sends only what it knows', () => {
  for (const def of [ELS, EL9, EL5]) for (const o of def.objects) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.equal(o._rows.length, new Set(o._rows.map((r) => (r.addr ? r.addr.join('/') : r.ev?.[0] ?? 'tempo'))).size, 'each address once'); assert.deepEqual(o.sendAll.build(o.init()), []);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : [paramRange(p).min, paramRange(p).max]) {
      const [m] = p.send(v); assert.ok(m.slice(1, -1).every((x) => x >= 0 && x < 128), `${p.key} ${v}`); if (p.key === 'memory') continue;
      const d = o.receive(Uint8Array.from(m), o.init()); assert.ok(d, `${def.name} ${p.key} ${v}`); assert.equal(readParam(d, p), v, `${def.name} ${p.key} ${v}`); assert.deepEqual(o.sendAll.build(d).map(hex), [hex(m)]);
      if (p.format && p.parse) assert.equal(p.parse(p.format(v)), v, `${p.key} ${p.format(v)}`);
    }
  }
});

test('the model number and dumps', () => {
  for (const [def, id] of [[ELS, '4e'], [EL9, '49'], [EL5, '3d']]) {
    const [answer] = def.simulate().handle(Uint8Array.from(def.requests[0].bytes())); assert.equal(hex(answer), `f0 43 70 ${id} 00 f7`); assert.ok(def.recognise(Uint8Array.from(answer)));
    for (const s of def.fullDump ?? []) { const [d] = def.simulate().handle(Uint8Array.from(s.bytes()[0])); assert.ok(s.accept(Uint8Array.from(d))); assert.ok(!s.accept(Uint8Array.from(answer))); assert.deepEqual(def.libraryItems([Uint8Array.from(d)]).map((x) => x.label), ['Memory']); }
  }
});
