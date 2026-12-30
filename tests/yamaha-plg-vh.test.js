// The PLG100-VH page in the editors of the units that can carry the board, against the tables of its manual (docs/devices/yamaha-plg100vh.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../js/devices/defs/yamaha-plg-vh.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { splitSysex } from '../js/core/midi/describe.js';

const HOSTS = ['mu100', 'mu128', 'mu1000', 'sw1000xg'];
const defs = Object.fromEntries(await Promise.all(HOSTS.map(async (h) => [h, (await import(`../js/devices/defs/yamaha-${h}.js`)).default])));
const pageOf = (h) => defs[h].objects.find((o) => o.key === B.KEY), page = pageOf('mu128');
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), list = (m) => (!m ? [] : Array.isArray(m[0]) ? m : [m]), ctx = { deviceId: 2, data: {} };
const own = (...a) => [0xf0, 0x43, 0x12, 0x4c, 4, ...a, 0xf7];

for (const h of HOSTS) {
  test(`PLG100-VH on the ${h}: its page only while its box is ticked; its messages recognised and read back`, async () => {
    const def = defs[h], settings = { value: {} };
    const host = { device: { get value() { return settings.value; } }, settings: { on: () => () => {} }, shell: { renderNav() {} } };
    const inst = await def.wrapModule({ id: h, create: async () => ({ pages: ['system', 'plgap', B.KEY].map((key) => ({ key })), context: { objectData: {}, on: () => () => {} }, destroy() {} }) }).create(host);
    assert.deepEqual(inst.pages.map((p) => p.key), ['system']);
    settings.value = { [B.SETTING]: true };
    assert.deepEqual(inst.pages.map((p) => p.key), ['system', B.KEY]);
    const pg = pageOf(h), d = pg.init(); d[0] = 0x5c; d[1] = 5; d[11] = 64; d[12] = 3; d[16] = 9; d[27] = 1;
    const msgs = splitSysex(Uint8Array.from(pg.toSyx(d, { deviceId: 0, data: {} }))).map((m) => Array.from(m));
    assert.ok(msgs.every((m) => def.recognise(m) && def.isOwn(m) && !def.neverSend?.(m)));
    assert.deepEqual(def.libraryItems(msgs).map((i) => i.object), [B.KEY]);
    assert.deepEqual(pg.fromSyx(msgs), d);
    // the page leaves the unit's own messages alone
    assert.equal(B.isBoard([0xf0, 0x43, 0x10, 0x4c, 3, 0, 0, 0x40, 0, 0xf7]), false);
  });
}

test('PLG100-VH: messages of the manual', () => {
  const d = page.init(), set = (key, v) => { const p = page.params.find((x) => x.key === key); writeParam(d, shown(p, d), v); p.after?.(d, v, ctx); return list(page.sendParam(p, v, d, ctx)); };
  assert.deepEqual(set('type', 0x5a)[0], own(0, 0, 0x5a, 0));
  assert.deepEqual(set('type', 0x5b).slice(-1), [own(0, 0x22, 0)]);
  assert.deepEqual(set('mode', 3), [own(0, 2, 3)]);
  assert.deepEqual(set('balance', 1), [own(0, 0x0b, 1)]);
  assert.deepEqual(set('part', 64), [own(0, 0x0c, 64)]);
  assert.deepEqual(set('vibDepth', 1), [own(0, 0x20, 1)]);
  assert.deepEqual(set('volume2', 90), [], 'no harmony channel yet');
  assert.deepEqual(set('harmonyCh', 9), [own(0, 0x14, 9)]);
  assert.deepEqual(set('melodyCh', 127), [own(0, 0x15, 127)]);
  const nrpn = (msb, lsb, v) => [[0xb9, 99, msb], [0xb9, 98, lsb], [0xb9, 6, v], [0xb9, 99, 127], [0xb9, 98, 127]];
  assert.deepEqual(set('volume2', 90), nrpn(2, 17, 90));
  assert.deepEqual(set('pan3', 0), nrpn(2, 34, 0));
  assert.deepEqual(set('detune1', -64), nrpn(2, 48, 0));
  assert.deepEqual(set('mute', 127), nrpn(0, 0, 127));
  assert.deepEqual(set('board', 1), []);
  assert.deepEqual(set('leadDepth', 63), [own(1, 5, 127)]);
  assert.equal(page.sendAll.build(d, ctx).length, 1 + 10 + 1 + 2 + 3 + 10 * 5);
});

test('PLG100-VH: each type has the parameters, choices and start values of its list', () => {
  const d = page.init(), all = page.params.filter((p) => p.dynamic), start = { mode: 0, gender: 0, leadType: 0, leadDepth: 0, pitch: 0, upperAt: 1, lowerAt: 1, upperDepth: 20, lowerDepth: -20, balance: 64, vibDepth: 39, vibRate: 47, vibDelay: 0 };
  for (const [v, hidden, modes] of [[0, 13, 0], [0x59, 0, 8], [0x5a, 0, 10], [0x5b, 6, 4], [0x5c, 0, 7]]) {
    d[0] = v; B.setType(d);
    assert.equal(all.filter((p) => shown(p, d).hidden).length, hidden);
    if (v) assert.equal(shown(all.find((p) => p.key === 'mode'), d).options.length, modes);
    for (const p of all) { assert.equal(readParam(d, p), start[p.key], p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, readParam(d, p)))); }
  }
  const text = (key, v) => formatParam(page.params.find((p) => p.key === key), v);
  assert.deepEqual([1, 64, 127].map((v) => text('balance', v)), ['L63>H', 'L=H', 'L<H63']);
});
