// The serial transport (js/core/link/webserial.js) on a pretend navigator.serial, and the rules of the desktop app for serial ports.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SerialLink, SerialError, serialAvailable } from '../js/core/link/webserial.js';
import { FakePort, fakeSerial } from '../js/core/link/fake-serial.js';
import { SERIAL_UNITS, serialIds, serialUnit, mayOpen, choose } from '../electron/serial.mjs';

const ID = { vendorId: 0x16d0, productId: 0xcb5 }, rest = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const echo = (more = {}) => new FakePort({ ...ID, hear: (b) => [b], ...more });
const setup = (more = {}) => { const port = echo(more.port), serial = fakeSerial({ ports: [port], allowed: more.allowed }), link = new SerialLink({ units: [ID], serial, timeout: 40, clicked: () => true, ...more.link }), got = [], states = []; link.on('data', (b) => got.push(...b)); link.on('state', (s) => states.push(s)); return { port, serial, link, got, states }; };
const code = (c) => (e) => e instanceof SerialError && e.code === c;

test('opens from a click only, also when the unit was allowed before', async () => {
  const a = setup({ allowed: true, link: { clicked: () => false } }); await assert.rejects(a.link.open(), code('not-allowed')); assert.equal(a.port.opens.length, 0); assert.equal(a.serial.asked.length, 0);
  const b = setup(); await b.link.open(); assert.deepEqual(b.serial.asked, [[{ usbVendorId: 0x16d0, usbProductId: 0xcb5 }]]); assert.deepEqual(b.states, ['opening', 'open']); assert.deepEqual(b.port.opens, [{ baudRate: 115200 }]); await b.link.close(); assert.equal(b.port.isOpen, false);
  await b.link.open(); assert.equal(b.serial.asked.length, 1, 'allowed now: no second question'); await b.link.close();
});
test('only its own unit: other ids are neither offered nor opened', async () => {
  const other = new FakePort({ vendorId: 0x2341, productId: 0x43 }), serial = fakeSerial({ ports: [other], allowed: true }), link = new SerialLink({ units: [ID], serial, clicked: () => true });
  assert.deepEqual(await link.known(), []); await assert.rejects(link.open(), code('none')); serial.requestPort = async () => other; await assert.rejects(link.open(), code('none')); assert.equal(other.opens.length, 0);
  assert.throws(() => new SerialLink({ units: [], serial })); assert.throws(() => new SerialLink({ units: [ID], serial, baudRate: 1200 }), /boot loader/);
});
test('of two such units the user chooses one', async () => {
  const one = echo(), two = echo(), serial = fakeSerial({ ports: [one, two], allowed: true }), link = new SerialLink({ units: [ID], serial, clicked: () => true }); await link.open(); assert.equal(serial.asked.length, 1); await link.close();
});
test('bytes go in turn and come back, whatever the pieces', async () => {
  const { link, got, port } = setup({ port: { cut: 3 } }); await link.open(); await Promise.all([link.send([1, 2, 3, 4]), link.send([5]), link.send([6, 7])]); await rest(); assert.deepEqual(got, [1, 2, 3, 4, 5, 6, 7]); assert.equal(port.log.length, 3); await link.close();
});
test('one owner: a second page is refused, the port is free after close and after dispose', async () => {
  const { link, serial, port } = setup({ allowed: true }), more = new SerialLink({ units: [ID], serial, clicked: () => true }); await link.open(); await assert.rejects(more.open(), code('busy')); assert.equal(port.isOpen, true);
  await link.dispose(); assert.equal(port.isOpen, false); await more.open(); assert.equal(port.isOpen, true); await assert.rejects(link.open(), code('other')); await more.dispose(); assert.equal(serial.listeners(), 0); assert.equal(port.isOpen, false);
});
test('a page closed while its port opens gives it back', async () => {
  const { link, port } = setup({ allowed: true }), was = port.open.bind(port); port.open = async (o) => { await rest(10); return was(o); }; const p = link.open(); await rest(2); const d = link.dispose(); await assert.rejects(p); await d; await rest(); assert.equal(port.isOpen, false);
});
test('held by another program: busy, and it can open later', async () => {
  const { link, port } = setup({ port: {} }); port.taken = true; await assert.rejects(link.open(), code('busy')); assert.equal(link.state, 'closed'); port.taken = false; await link.open(); assert.equal(link.state, 'open'); await link.close();
});
test('a unit that takes nothing counts as lost', async () => {
  const { link, port } = setup(); await link.open(); port.deaf = true; await assert.rejects(link.send([1]), code('lost')); assert.equal(link.state, 'lost'); await assert.rejects(link.send([2]), code('lost')); await link.freed; assert.equal(port.isOpen, false);
});
test('pulled out: lost; plugged in again it says so and waits for a click', async () => {
  const { link, port, serial } = setup(); let back = 0; link.on('back', () => { back++; }); await link.open(); serial.pull(port); await rest(); assert.equal(link.state, 'lost'); await assert.rejects(link.send([1]), code('lost')); serial.plug(port); await rest(); assert.equal(back, 1); assert.equal(port.isOpen, false); await link.open(); await link.send([9]); await link.close();
});
test('a broken byte ends neither the port nor the reading', async () => {
  const { link, port, got } = setup(); await link.open(); port.breaks(); await rest(); port.say([7]); await rest(); assert.deepEqual(got, [7]); assert.equal(link.state, 'open'); await link.close();
});
test('without Web Serial', async () => { assert.equal(serialAvailable(null), false); const link = new SerialLink({ units: [ID], serial: null, clicked: () => true }); await assert.rejects(link.open(), code('unsupported')); assert.deepEqual(await link.known(), []); await link.dispose(); });

test('desktop app: our own origin and the listed ids only', () => {
  const ourOrigin = (o) => o === 'app://midimaster', ours = (u) => typeof u === 'string' && u.startsWith('app://midimaster/'), [u] = SERIAL_UNITS, good = { portId: 'p1', vendorId: String(u.vendorId), productId: String(u.productId) }, win = { portId: 'p2', device_instance_id: 'USB\\VID_16D0&PID_0CB5&MI_02\\6&1' };
  assert.deepEqual(serialIds(win), ID); assert.ok(serialUnit(good) && serialUnit(win) && serialUnit(ID));
  for (const bad of [null, {}, { vendorId: '9025', productId: '67' }, { vendorId: '5840' }, { vendorId: '5840', productId: '4' }, { portName: 'COM3' }, { deviceInstanceId: 'USB\\VID_16D0&PID_0004\\1' }]) assert.equal(serialUnit(bad), false);
  assert.equal(mayOpen({ deviceType: 'serial', origin: 'app://midimaster', device: good }, ourOrigin), true); assert.equal(mayOpen({ deviceType: 'serial', origin: 'https://example.com', device: good }, ourOrigin), false); assert.equal(mayOpen({ deviceType: 'hid', origin: 'app://midimaster', device: good }, ourOrigin), false);
  assert.equal(choose([{ portId: 'x', vendorId: '1', productId: '2' }, good], 'app://midimaster/index.html', ours), 'p1'); assert.equal(choose([good], 'https://example.com/', ours), ''); assert.equal(choose([good], undefined, ours), ''); assert.equal(choose([], 'app://midimaster/', ours), '');
  const main = readFileSync(new URL('../electron/main.mjs', import.meta.url), 'utf8'); assert.match(main, /permission === 'usb' \|\| permission === 'serial' \|\| permission === 'hid' \? ourOrigin\(origin\)/); assert.match(main, /d\.deviceType === 'hid' && ourOrigin\(d\.origin\) && hidUnit\(d\.device\)/); assert.match(main, /const HID_UNITS = \[\{ vendorId: 0x16d0, productId: 0x0daf \}, \{ vendorId: 0x2b73, productId: 0x0049 \}\];/); assert.match(main, /'select-hid-device'.*ours\(details\.frame\?\.url\) \? details\.deviceList\.find\(hidUnit\) : null/); assert.match(main, /\|\| mayOpen\(d, ourOrigin\)/); assert.match(main, /done\(choose\(ports, wc\?\.getURL\?\.\(\), ours\)\)/); assert.doesNotMatch(main.match(/const ALLOWED = .*/)[0], /serial|usb|hid/);
});
