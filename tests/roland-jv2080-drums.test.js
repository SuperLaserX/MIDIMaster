// JV-2080: part 10 on the MIDI channels page through the generic drum-part hook (obj.multi drumPart /
// drumKits / setDrumKit): every rhythm set part 10 can select, set with one DT1 to part 10 bytes 02-05.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { readParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import def, { _test as T } from '../js/devices/defs/roland-jv2080.js';
import { installFakeDom, settle, change } from './helpers/fakedom.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const perf = def.objects.find((o) => o.key === 'performance');
const m = perf.multi;
const P = (label) => T.perfBuilt.params.find((p) => p.section === 'p9' && p.label === label);

test('JV-2080: part 10 is the drum part, with the rhythm sets of each group', () => {
  assert.equal(m.drumLabel, 'Rhythm set');
  assert.deepEqual(Array.from({ length: 16 }, (_, i) => m.drumPart(i)).flatMap((x, i) => (x ? [i] : [])), [9]);
  const ctx = { deviceId: 0x10, names: { rhythm: new Map([['0:0', 'My Kit']]) } };
  const kits = m.drumKits(ctx);
  assert.deepEqual([...new Set(kits.map((k) => k.group))], ['USER', 'PR-A', 'PR-B', 'PR-C', 'PR-D (GM)', 'PR-E', 'CARD'], 'no boards before Find boards');
  assert.equal(kits.length, 14);
  assert.equal(kits[0].label, 'USER 1 My Kit');
  assert.deepEqual(kits[0].values, { 'Patch group type': 0, 'Patch group ID': 1, 'Patch number': 0 });
  assert.ok(kits.find((k) => k.group === 'PR-A').label.startsWith('PR-A 1 '), 'preset sets named');
});

test('JV-2080: choosing a rhythm set writes bytes 02-05 of part 10 and sends one DT1', () => {
  const d = perf.init();
  const ctx = { deviceId: 0x10 };
  const kit = m.drumKits(ctx).find((k) => k.group === 'PR-B' && k.values['Patch number'] === 1);
  const msg = parseDt1(m.setDrumKit(9, kit, d, ctx), T.MODEL);
  assert.ok(msg.ok);
  assert.equal(addrToInt(msg.addr), T.PERF_BASE + addrToInt([0, 0, 0x19, 2]), '01 00 19 02');
  assert.deepEqual(Array.from(msg.data), [0, 4, 0, 1]);
  assert.deepEqual(['Patch group type', 'Patch group ID', 'Patch number'].map((l) => readParam(d, P(l))), [0, 4, 1]);
});

test('JV-2080: the MIDI channels page shows part 10 with its rhythm set list and sends one DT1', async () => {
  const { multiView } = await import('../js/devices/generic/views/multi.js');
  const sent = [];
  const g = {
    entry: { id: 'roland-jv2080', model: 'JV-2080' }, objectData: { performance: perf.init() }, loadedKeys: new Set(['performance']), loading: new Set(),
    ctx: { deviceId: 0x10 }, connected: false, def,
    client: { send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)) },
    on: () => () => {}, error: (e) => { throw e; }, nav() {},
  };
  const root = document.createElement('div');
  multiView(root, g, {}, perf);
  await settle();
  const rows = root.findAll((e) => e.tagName === 'TR' && e.classList.contains('drum-part'));
  assert.equal(rows.length, 1);
  assert.ok(rows[0].textContent.includes('Part 10'));
  const sel = rows[0].findAll((e) => e.tagName === 'SELECT' && e.classList.contains('drum-kit'))[0];
  assert.deepEqual(sel.findAll((e) => e.tagName === 'OPTGROUP').map((x) => x.getAttribute('label')), ['USER', 'PR-A', 'PR-B', 'PR-C', 'PR-D (GM)', 'PR-E', 'CARD']);
  const kits = m.drumKits(g.ctx);
  const want = kits.findIndex((k) => k.group === 'PR-B' && k.values['Patch number'] === 1);
  change(sel, String(want));
  await settle();
  const msgs = sent.map((x) => parseDt1(Uint8Array.from(x), T.MODEL)).filter(Boolean);
  assert.equal(msgs.length, 1, 'one message');
  assert.deepEqual([addrToInt(msgs[0].addr) - T.PERF_BASE, Array.from(msgs[0].data)], [addrToInt([0, 0, 0x19, 2]), [0, 4, 0, 1]]);
});
