// Undo, redo and compare while a page edits live over the Korg USB link (obj.liveLink, js/devices/generic/views/editor.js;
// js/devices/defs/korg-opsix-live.js and korg-modwave-live.js step()). The editor pages of the real definitions on a
// simulated link; no bridge, no instrument.
//
// What must hold: a step goes as single settings only, never the whole sound and never a store; a step they do not
// carry is not sent, and the state line and the badge say so; a link that drops before the step has arrived: not sent;
// without the link the steps change the editor only, as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom, settle, byText } from './helpers/fakedom.js';
import opsix from '../js/devices/defs/korg-opsix.js';
import modwave from '../js/devices/defs/korg-modwave.js';
import { liveOf as opsixLive } from '../js/devices/defs/korg-opsix-live.js';
import { liveOf as modwaveLive } from '../js/devices/defs/korg-modwave-live.js';
import { unpack } from '../js/devices/defs/korg-opsix-program.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import { knowsSends, waits } from '../js/devices/generic/edits.js';
import { readParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { LinkError, bytesToB64, b64ToBytes } from '../js/core/link/korg-link.js';

let restore;
before(() => {
  restore = installFakeDom();
  const box = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? box : null);
  document.addEventListener = () => {};
  document.removeEventListener = () => {};
  document.querySelector = () => null;
  const P = Element.prototype;
  P.focus = function focus() { document.activeElement = this; };
  P.contains = function contains(c) { for (let x = c; x; x = x.parentNode) if (x === this) return true; return false; };
  P.querySelectorAll = function all(sel) { const c = sel.replace(/^\./, ''); return this.findAll((e) => e.classList.contains(c)); };
  P.querySelector = function first() { return null; };
  P.matches = () => false;
});
after(() => restore());

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, what) {
  for (let i = 0; i < 1200; i++) { if (await check()) return; await sleep(5); }
  assert.fail(`timed out: ${what}`);
}

const UNITS = {
  opsix: {
    def: opsix, key: 'program', msg: (d) => Uint8Array.from(unpack(d).perf),
    live: (g, link) => { g.opsixLink = link; return opsixLive(g, opsix.objects.find((o) => o.key === 'program'), link); },
    idle: (L) => !L.busy && !L.starting && ['on', 'differs'].includes(L.state),
    value: 'op1level', next: 64, other: 'algorithm', otherNext: 5, whole: 'fType', wholeNext: 6,
  },
  modwave: {
    def: modwave, key: 'perf', msg: (d) => Uint8Array.from(M.unpack(d).msg),
    live: (g, link) => { g.modwaveLink = link; const [perf, prog] = ['perf', 'prog'].map((k) => modwave.objects.find((o) => o.key === k)); return modwaveLive(g, { perf, prog }, link); },
    idle: (L) => !L.busy && L.open && ['on', 'differs'].includes(L.pages.perf.mode),
    value: 'LA.DW.Am.LP2.Va', next: 33, other: 'LB.DW.Am.LP2.Va', otherNext: 44, whole: 'LA.DW.Fi#', wholeNext: null,
  },
};

/** The editor page of the unit's sound on a simulated link; no MIDI output is connected. */
async function page(name, { bridge = true } = {}) {
  const U = UNITS[name];
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const obj = U.def.objects.find((o) => o.key === U.key);
  const start = obj.init();
  const u = { buffer: U.msg(start), calls: [], delay: 0, stop: null, refuse: false, midi: [] };
  const g = new Emitter();
  const session = () => ({
    async liveOp(op, args = {}) {
      u.calls.push(op);
      const shown = U.msg(g.objectData[U.key]);
      if (u.delay) await sleep(u.delay);
      if (u.stop && op !== 'backup') throw u.stop;
      if (op === 'set') {
        u.last = args.values;
        if (u.refuse) return { results: args.values.map((x) => ({ path: x.path, refused: true, reason: 'no' })) };
        u.buffer = shown;
        return { results: args.values.map((x) => ({ path: x.path, result: 'RESULT_OK', text: 'x', taken: true })) };
      }
      if (op === 'edit') { u.buffer = b64ToBytes(args.buffer); return { bytes: u.buffer.length, tries: 1, equal: true, buffer: args.buffer }; }
      return { buffer: bytesToB64(u.buffer) };
    },
    events: (_f, { onState } = {}) => { u.onState = onState; return { stop() {} }; },
    async close() {},
  });
  u.link = {
    probe: async () => bridge, ensure: async () => {}, unit: { address: 'x', adapterAddress: 'y' },
    korg: { open: async () => { if (u.noOpen) throw new LinkError('link-lost', 'The link is gone.'); return session(); } },
  };
  Object.assign(g, {
    def: U.def, entry: { id: `korg-${name}`, model: name, sysex: '42' }, ctx: null, deviceId: 0, objectData: { [U.key]: start }, slotNames: {},
    loadedKeys: new Set([U.key]), unitHolds: new Set([U.key]), loading: new Set(), setBusy() {}, connected: false, pages: [{ key: U.key, label: obj.label }], nav() {},
    transport: { input: null, output: null, on: () => () => {} }, host: { error: () => {} }, error: GenericContext.prototype.error,
    client: { on() {}, off() {}, sendNow: (b) => u.midi.push(b), send: async (b) => { u.midi.push(b); } },
    setObjectData: GenericContext.prototype.setObjectData, setParam: GenericContext.prototype.setParam,
  });
  g.ctx = { deviceId: 0, channel: 0, data: g.objectData };
  const L = U.live(g, u.link);
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  if (bridge) await until(() => U.idle(L), 'live');
  await settle(2);
  const line = () => root.findAll((e) => e.classList.contains('obj-state'))[0];
  const P = (k) => obj.params.find((p) => p.key === k);
  return {
    U, g, u, L, obj, root, P, chip: () => line().findAll((e) => e.classList.contains('state-chip'))[0].textContent,
    button: (t) => byText(line(), 'button', t),
    async click(t) { this.button(t).click(); await settle(2); if (U.idle(L) || L.busy) await until(() => !L.busy, 'the round'); await settle(2); },
    /** A setting changed as a mapped controller does (its own step). */
    async set(k, v) { assert.ok(g.setParam(obj, P(k), v), k); g.emit('object', null); g.emit('badge', U.key); if (bridge && L) await until(() => !L.busy, 'the round'); await settle(2); },
    get: (k) => readParam(g.objectData[U.key], P(k)), badge: () => obj.badge(g)?.text ?? null,
    count: (op) => u.calls.filter((x) => x === op).length,
    end() { view.destroy(); L.close(); },
  };
}

for (const name of Object.keys(UNITS)) {
  test(`${name}: live link: Undo, Redo and Compare go as single settings`, async () => {
    const p = await page(name);
    const { value, next, other, otherNext } = p.U;
    assert.equal(p.obj.notLive, false, 'live: changes do not wait');
    assert.equal(waits(p.obj), false);
    const was = p.get(value), was2 = p.get(other);
    assert.equal(p.chip(), 'As read');
    await p.set(value, next);
    await p.set(other, otherNext);
    assert.equal(p.chip(), 'Changed', 'the change went, so not "not sent"');
    assert.equal(p.count('set'), 2);
    await p.click('Undo');
    assert.deepEqual([p.get(value), p.get(other)], [next, was2]);
    assert.deepEqual([p.count('set'), p.u.last.length, p.chip()], [3, 1, 'Changed']);
    await p.click('Undo');
    assert.equal(p.get(value), was);
    assert.equal(p.chip(), 'As read');
    await p.click('Redo');
    await p.click('Redo');
    assert.deepEqual([p.get(value), p.get(other), p.count('set')], [next, otherNext, 6]);
    await p.click('Compare');
    assert.deepEqual([p.get(value), p.get(other), p.count('set'), p.u.last.length], [was, was2, 7, 2], 'the sound as read, two settings');
    assert.equal(p.chip(), 'Compare: as read');
    await p.click('Compare');
    assert.deepEqual([p.get(value), p.count('set')], [next, 8]);
    assert.deepEqual(p.u.buffer, p.U.msg(p.g.objectData[p.U.key]), 'the unit holds the page');
    assert.equal(p.badge(), 'Live');
    assert.equal(p.count('edit'), 0, 'never the whole sound');
    assert.deepEqual([...new Set(p.u.calls)].sort(), ['backup', 'read', 'set'], 'and never a store');
    assert.equal(p.u.midi.length, 0, 'nothing as MIDI');
    p.end();
    assert.equal(p.obj.notLive, true, 'the link closed: changes wait again');
  });

  test(`${name}: a step that single settings do not carry is not sent, and the page says so`, async () => {
    const p = await page(name);
    const { whole, wholeNext, value, next } = p.U;
    const was = p.get(whole);
    const to = wholeNext ?? p.P(whole).options.map(([v]) => v).find((v) => v !== was);
    // a change that the unit refuses as a single setting (a type): the change itself goes as the whole sound
    p.u.refuse = name === 'modwave';
    await p.set(whole, to);
    assert.equal(p.count('edit'), 1);
    assert.equal(p.chip(), 'Changed');
    await p.click('Undo');
    assert.equal(p.get(whole), was, 'the page has the step');
    assert.equal(p.count('edit'), 1, 'the whole sound was not sent');
    assert.equal(p.badge(), 'Live: not sent yet');
    assert.match(p.chip(), /not sent/);
    // the next change sends what the page shows
    p.u.refuse = false;
    await p.set(value, next);
    assert.equal(p.badge(), 'Live');
    assert.equal(p.chip(), 'Changed');
    assert.deepEqual(p.u.buffer, p.U.msg(p.g.objectData[p.U.key]));
    p.end();
  });

  test(`${name}: the link drops during an Undo: the step counts as not sent`, async () => {
    const p = await page(name);
    const { value, next } = p.U;
    const was = p.get(value);
    await p.set(value, next);
    p.u.delay = 20;
    p.u.stop = new LinkError('link-lost', 'The link is gone.');
    p.u.noOpen = true;
    p.button('Undo').click();
    await until(() => p.L.state === 'unavailable' && !p.L.busy, 'the link lost');
    await settle(2);
    assert.equal(p.get(value), was, 'the page has the step');
    assert.match(p.chip(), /not sent/);
    assert.equal(p.badge(), 'Not live');
    assert.equal(p.obj.notLive, true);
    // steps change the editor only now
    const n = p.u.calls.length;
    await p.click('Redo');
    assert.equal(p.get(value), next);
    assert.equal(p.u.calls.length, n, 'nothing asked of the link');
    p.end();
  });

  test(`${name}: without a link bridge the steps stay in the editor, and a send says that it went`, async () => {
    const p = await page(name, { bridge: false });
    const { value, next } = p.U;
    const was = p.get(value);
    assert.equal(p.obj.notLive, true);
    await p.set(value, next);
    assert.equal(p.chip(), 'Changed, not sent');
    await p.click('Undo');
    assert.equal(p.get(value), was);
    assert.equal(p.chip(), 'As read');
    assert.deepEqual([p.u.calls, p.u.midi], [[], []]);
    const sends = p.obj.actions.filter((a) => /^(Send|Write|Store)/.test(a.label));
    assert.ok(sends.length >= 2);
    for (const a of sends) assert.equal(a.sends, true, a.label);
    assert.equal(knowsSends(p.obj), true);
    p.end();
  });
}
