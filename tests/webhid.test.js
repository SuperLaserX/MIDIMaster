// The WebHID link (js/core/link/webhid.js) against a stand-in for navigator.hid: no real device is ever opened here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HidPort, hidAvailable } from '../js/core/link/webhid.js';

const IDS = { vendorId: 0x1234, productId: 0x5678, usagePage: 0xffab, usage: 0x200 };
const ALLOW = [{ name: 'Connect', head: [0x21, 0, [0, 1]] }, { name: 'Data', head: [0x01, 0], rest: true }];

function unit(over = {}) {
  const d = Object.assign(new EventTarget(), { vendorId: IDS.vendorId, productId: IDS.productId, collections: [{ usagePage: 0xffab, usage: 0x200 }], opened: false, sent: [],
    async open() { this.opened = true; }, async close() { this.opened = false; }, async sendReport(id, b) { this.sent.push([id, [...b]]); } }, over);
  d.says = (bytes) => d.dispatchEvent(Object.assign(new Event('inputreport'), { reportId: 0, data: new DataView(Uint8Array.from(bytes).buffer) }));
  return d;
}
function setup({ known = [], chosen = [], clicked = true, ...opt } = {}) {
  const hid = Object.assign(new EventTarget(), { asked: [], getDevices: async () => known, async requestDevice(o) { this.asked.push(o); return chosen; } });
  hid.fire = (type, device) => hid.dispatchEvent(Object.assign(new Event(type), { device }));
  return { hid, port: new HidPort({ ...IDS, allow: ALLOW, hid, clicked: () => clicked, ...opt }) };
}

test('A HID link opens only after a click, also a unit allowed before', async () => {
  const d = unit(), { hid, port } = setup({ known: [d], clicked: false });
  await assert.rejects(port.open(), { code: 'not-allowed' });
  assert.equal(d.opened, false); assert.equal(hid.asked.length, 0); assert.equal(port.state, 'closed');
  assert.equal(hidAvailable(undefined), false);
});

test('The chooser shows only the unit named, and another device is never opened', async () => {
  const other = unit({ productId: 1 }), face = unit({ collections: [{ usagePage: 1, usage: 6 }] });
  const { hid, port } = setup({ known: [other, face], chosen: [other] });
  await assert.rejects(port.open(), { code: 'none' });
  assert.deepEqual(hid.asked, [{ filters: [IDS] }]);
  assert.equal(other.opened || face.opened, false);
});

test('Only reports on the fixed list go out, filled to the report size', async () => {
  const d = unit(), allow = structuredClone(ALLOW), { port } = setup({ known: [d], allow });
  await port.open();
  allow.push({ name: 'Erase', head: [0x7f] }); allow[0].head[0] = 0x7f;
  for (const b of [[0x7f], [0x21, 0, 2], [0x21, 1, 1], [0x21, 0, 1, 9], [], new Array(65).fill(1), [0x01, 0, 256]]) await assert.rejects(port.send(b), { code: 'blocked' });
  assert.equal(d.sent.length, 0);
  await Promise.all([port.send([0x21, 0, 1]), port.send(Uint8Array.of(0x01, 0, 200, 5))]);
  assert.deepEqual(d.sent.map(([id, b]) => [id, b.length, b.slice(0, 4)]), [[0, 64, [0x21, 0, 1, 0]], [0, 64, [0x01, 0, 200, 5]]]);
});

test('A link without a proper list, or without ids, is not made', () => {
  for (const allow of [undefined, [], [{ name: 'x', head: [] }], [{ head: [1] }], [{ name: 'x', head: [[0, 255]] }], [{ name: 'x', head: [1, 300] }]]) assert.throws(() => setup({ allow }), { code: 'other' });
  assert.throws(() => setup({ usagePage: undefined }), { code: 'other' });
});

test('Reports arrive, a lost unit is noticed and is not opened again by itself', async () => {
  const d = unit(), { hid, port } = setup({ known: [d] }), got = [], states = []; let back = 0;
  port.on('data', (b) => got.push([...b])); port.on('state', (s) => states.push(s)); port.on('back', () => back++);
  await port.open(); d.says([8, 0, 1]);
  hid.fire('disconnect', unit()); assert.equal(port.state, 'open');
  hid.fire('disconnect', d); d.says([8, 0, 2]);
  await assert.rejects(port.send([0x21, 0, 1]), { code: 'lost' });
  hid.fire('connect', unit({ productId: 1 })); hid.fire('connect', unit());
  assert.deepEqual(got, [[8, 0, 1]]); assert.deepEqual(states, ['opening', 'open', 'lost']); assert.equal(back, 1); assert.equal(port.state, 'lost');
  await port.dispose(); assert.equal(port.state, 'closed');
});

test('A unit that takes nothing counts as lost; one in use says so', async () => {
  const slow = unit({ sendReport: () => new Promise(() => {}) }), a = setup({ known: [slow], timeout: 20 }).port;
  await a.open(); await assert.rejects(a.send([0x21, 0, 1]), { code: 'lost' }); assert.equal(a.state, 'lost');
  const b = setup({ known: [unit({ open: async () => { throw new Error('no'); } })] }).port;
  await assert.rejects(b.open(), { code: 'busy' }); assert.equal(b.state, 'closed');
});
