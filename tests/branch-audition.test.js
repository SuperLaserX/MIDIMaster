// Audition in the Head Library panel of a Branch Library (js/devices/generic/views/mainlib-panel.js): the same switch and the
// same rule as on the Head Library page (js/devices/generic/audition.js): the edit buffer of the open unit only, off at first.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cls = (root, c) => root.findAll((e) => e.classList.contains(c));

async function open({ connected = true, change = null } = {}) {
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default, jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const e80 = getDevice('roland-jp8080'), e00 = getDevice('roland-jp8000'), o80 = jp80.objects.find((o) => o.key === 'patch'), o00 = jp00.objects.find((o) => o.key === 'patch');
  const named = (obj, name) => { const d = obj.init(); for (let i = 0; i < 16; i++) d[i] = name.padEnd(16).charCodeAt(i); return d; };
  const sub = await lib.createSub('Test sounds');
  await lib.addPatches(sub, [patchFromObject(e00, jp00, o00, named(o00, 'PD Thousand')), patchFromObject(e00, jp00, o00, named(o00, 'LD Second')), patchFromObject(e80, jp80, o80, named(o80, 'BA Eighty'))]);
  const sent = [], stored = [], errors = [], g = new Emitter();
  const def = change ? { ...jp00, objects: jp00.objects.map((o) => (o.key === 'patch' ? change(o) : o)) } : jp00;
  Object.assign(g, { def, entry: e00, ctx: { deviceId: 0x10, channel: 0 }, objectData: {}, loadedKeys: new Set(), slotNames: {}, connected, fail: null, transport: new Emitter(),
    host: { shell: { mainLibrary: async () => lib }, settings: { value: { midi: { bytesPerSecond: 3125 } } } },
    client: { send: async (b) => { if (g.fail) throw new Error(g.fail); sent.push([...b]); } },
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }, setBusy() {}, setSlotName() {}, nav() {}, error: (e) => errors.push(e) });
  const { mainLibraryPanel } = await import('../js/devices/generic/views/mainlib-panel.js');
  const panel = mainLibraryPanel(g, { sendMessages: async (t, m) => { stored.push(m); } }), root = panel.el;
  await settle(10);
  const row = (name) => cls(root, 'ml-rows')[0].findAll((e) => e.tagName === 'TR' && e.textContent.includes(name))[0];
  const key = (k) => { const el = cls(root, 'ml-rows')[0]; for (const f of el.listeners.keydown) f({ key: k, target: el, preventDefault() {} }); };
  return { g, sent, stored, errors, panel, root, row, key, o00, sw: () => cls(root, 'ml-audition-btn')[0], line: () => cls(root, 'ml-audition')[0], kept: () => cls(root, 'ml-kept')[0] };
}

test('off at first: a click opens the sound and sends nothing; without a MIDI output the switch waits, and follows the output', async () => {
  const p = await open({ connected: false });
  assert.equal(p.sw().textContent, 'Audition'); assert.ok(p.sw().disabled);
  p.g.connected = true; p.g.transport.emit('connection'); assert.ok(!p.sw().disabled); assert.equal(p.sw().getAttribute('aria-pressed'), 'false');
  p.row('PD Thousand').click(); await wait(330); await settle();
  assert.equal(p.sent.length, 0); assert.ok(p.root.textContent.includes('Close'), 'its settings are shown'); assert.ok(p.line().hidden);
  p.panel.destroy();
});

test('on: a selected sound goes to the edit buffer at once, one of another model converted; no slot is written; the keys do the same', async () => {
  const p = await open(), want = (name) => assert.match(p.line().textContent, new RegExp(name));
  p.g.setObjectData('patch', (() => { const d = p.o00.init(); d.set([...'My Own Edit     '].map((c) => c.charCodeAt(0))); return d; })());
  p.sw().click(); assert.equal(p.sw().getAttribute('aria-pressed'), 'true');
  p.row('PD Thousand').click(); await wait(330); await settle(20);
  const expected = [].concat(p.o00.sendAll.build(p.g.objectData.patch, p.g.ctx)).map((m) => [...m]);
  assert.deepEqual(p.sent, expected, 'the whole edit buffer send, and nothing else'); want('^Sent to the JP-8000: "PD Thousand"');
  assert.match(p.kept().textContent, /held "My Own Edit"/); assert.ok(p.row('PD Thousand').classList.contains('sel'));
  p.row('BA Eighty').click(); await wait(330); await settle(20); want('converted from the JP-8080');
  const n = p.sent.length;
  p.key('Home'); p.key('ArrowDown'); p.key('End'); await wait(330); await settle(20);
  assert.equal(p.sent.length, n + expected.length, 'only the last of three quick moves is sent');
  p.sw().click(); const m = p.sent.length; p.key('Home'); await wait(330); assert.equal(p.sent.length, m, 'off again');
  p.key(' '); await wait(60); await settle(20); assert.equal(p.sent.length, m + expected.length, 'Space sends once');
  assert.deepEqual(p.stored, []); assert.deepEqual(p.errors, []); p.panel.destroy();
});

test('a send that writes the memory of the unit is refused in the line; a failed send switches Audition off', async () => {
  const p = await open({ change: (o) => ({ ...o, sendAll: { ...o.sendAll, memory: true } }) });
  p.sw().click(); p.row('PD Thousand').click(); await wait(330); await settle();
  assert.equal(p.sent.length, 0); assert.match(p.line().textContent, /^Not sent\. Audition is not possible: this send writes into the JP-8000's memory/); assert.equal(p.sw().getAttribute('aria-pressed'), 'true'); p.panel.destroy();
  const q = await open(); q.g.fail = 'The port is closed'; q.sw().click(); q.row('LD Second').click(); await wait(330); await settle();
  assert.equal(q.sw().getAttribute('aria-pressed'), 'false'); assert.match(q.line().textContent, /^Audition is off\. The send failed: The port is closed/); q.panel.destroy();
});
