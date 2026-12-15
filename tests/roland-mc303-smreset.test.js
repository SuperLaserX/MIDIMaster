// Roland MC-303, queue row 56i: Sound Module mode resets two of the MC-303's own settings. OS 1.03: entering it (MODE SET
// 00, the Sound Module screen's entry FFBF2F) stores Sync Mode INT and Sync Out OFF; the switch back (MODE SET 7F, an OS
// restart) keeps them, and no MIDI message reads or sets them. The editor warns under the transport while "Editor plays"
// is chosen (generic preview.warning, opt-in), says it again after Stop (the words and the put-back's toast), and the
// System page and the texts after a Start that was not taken say so too. Fake DOM, the simulator, synthetic data.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as PV from '../js/devices/defs/roland-mc303-preview.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { dt1 } from '../js/core/midi/roland.js';
import { installFakeDom, settle, byText, change } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const MODE = [0, 0x40, 0, 0x7f];
const modeSet = (v) => Uint8Array.from(dt1([0, 3], 0x10, MODE, [v]));
const isModeSet = (m, v) => m[5] === 0x12 && m[6] === 0 && m[7] === 0x40 && m[8] === 0 && m[9] === 0x7f && m[10] === v;

function withToasts() {
  const box = document.createElement('div');
  document.getElementById = (id) => (id === 'toasts' ? box : null);
  return box;
}

/** A fake device for the generic views (as tests/groove-putback.test.js). */
function fakeDevice() {
  const transport = new Emitter();
  const sent = [];
  transport.send = (b) => sent.push(Array.from(b));
  const g = new Emitter();
  Object.assign(g, {
    entry: { id: 'test', model: 'Unit' }, job: null, destroyed: false, transport, connected: true,
    grooveState: {}, objectData: {}, loadedKeys: new Set(), ctx: { deviceId: 0x10, channel: 0 },
    client: { s: {}, hold: null, pending: 0, send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)), sendAt: (b) => sent.push(Array.from(b)) },
    host: { device: { value: {} } },
    setBusy: () => {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); },
    error: (err) => { throw err; },
  });
  return { g, sent };
}
const PATTERN = { ppq: 96, length: 384, tempo: 120, parts: [{ key: 'R', label: 'R', kind: 'drum', channel: 9 }], events: [{ part: 'R', tick: 0, note: 36, vel: 100, gate: 10 }] };
function grooveDef({ warning = null, putBackWords = null } = {}) {
  return {
    groove: {
      parts: PATTERN.parts,
      patterns: { label: 'Pattern', banks: [['U', 'User']], count: 2, empty: () => structuredClone(PATTERN), read: async () => structuredClone(PATTERN), writable: () => true },
      transport: { tempo: { min: 20, max: 240 }, start: () => [0xfa], stop: () => [0xfc], unitNote: 'The unit plays its own.' },
      preview: {
        prepare: async () => {},
        putBack: () => async (io) => { io.send([0xf0, 0x7d, 1, 0xf7]); await io.wait(20); },
        ...(warning ? { warning } : {}), ...(putBackWords ? { putBackWords } : {}),
      },
      putBack: { title: 'Putting the unit back', done: () => 'Unit put back.' },
    },
  };
}
const warnBoxOf = (root) => root.findAll((e) => e.classList?.contains('notice') && e.classList.contains('warn'))[0] ?? null;
const shown = (el) => { for (let e = el; e; e = e.parentNode) if (e.hidden) return false; return true; };

test('preview.warning (generic, opt-in): shown while Editor plays is chosen, hidden for the unit\'s own play, its words after Stop; putBackWords for the toast', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g } = fakeDevice();
    const seen = [];
    const d = grooveDef({ warning: ({ played, song }) => { seen.push({ played, song }); return played ? 'AFTER: set it again at the unit.' : 'BEFORE: playing here resets a setting.'; }, putBackWords: { done: () => 'Unit put back; set it again.' } });
    const root = document.createElement('div');
    const page = view(root, g, d);
    await settle();
    const box = () => warnBoxOf(root);
    assert.equal(box()?.textContent, 'BEFORE: playing here resets a setting.');
    assert.ok(shown(box()), 'Editor plays is chosen (the default): the warning shows');
    const src = root.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('tr-source'))[0];
    change(src, 'unit');
    await settle(1);
    assert.ok(!shown(box()), 'the unit plays: hidden');
    assert.ok(root.textContent.includes('The unit plays its own.'));
    change(src, 'editor');
    await settle(1);
    assert.ok(shown(box()));
    // Play, then Stop: the words after Stop, at once (the put-back still running), and the job's own toast
    byText(root, 'button', 'Play').click();
    await settle();
    assert.equal(box().textContent, 'BEFORE: playing here resets a setting.', 'while it plays: the warning as before');
    byText(root, 'button', 'Stop').click();
    await settle(2);
    assert.equal(box().textContent, 'AFTER: set it again at the unit.');
    assert.ok(shown(box()));
    await g.job?.finished;
    await settle(2);
    assert.ok(toasts.textContent.includes('Unit put back; set it again.'), 'putBackWords over def.groove.putBack');
    assert.ok(!toasts.textContent.includes('Unit put back.'));
    assert.ok(seen.every((x) => x.song === false));
    // a groove page of the device opened afterwards shows the words after Stop too (kept with the device's groove state)
    page.destroy();
    const root2 = document.createElement('div');
    const page2 = view(root2, g, d);
    await settle();
    assert.equal(warnBoxOf(root2)?.textContent, 'AFTER: set it again at the unit.');
    page2.destroy();
  } finally { restore(); }
});

test('preview.warning is opt-in: without it no warning, and the put-back keeps def.groove.putBack\'s words', async () => {
  const restore = installFakeDom();
  try {
    const toasts = withToasts();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const { g } = fakeDevice();
    const root = document.createElement('div');
    const page = view(root, g, grooveDef());
    await settle();
    assert.equal(warnBoxOf(root), null);
    byText(root, 'button', 'Play').click();
    await settle();
    byText(root, 'button', 'Stop').click();
    await settle(2);
    await g.job?.finished;
    await settle(2);
    assert.equal(warnBoxOf(root), null);
    assert.ok(toasts.textContent.includes('Unit put back.'));
    page.destroy();
  } finally { restore(); }
});

test('the MC-303\'s words: what Sound Module mode resets (Sync Mode INT, Sync Out OFF) and the keys that set them back', () => {
  const pv = def.groove.preview;
  assert.equal(pv.warning, PV.smWarning);
  const before = pv.warning({ played: false, song: false });
  assert.match(before, /^Editor plays switches the MC-303 to Sound Module mode, which sets its Sync Mode to INT and Sync Out to OFF and keeps them so\./);
  const keys = /hold SHIFT, press pad 16, SELECT ▶ to 5y1, VALUE to rEt \(Sync Out: SELECT ▶ to 5y2, VALUE to on\), EXIT/;
  assert.match(before, keys);
  const after = pv.warning({ played: true, song: true });
  assert.match(after, /^The MC-303's Sync Mode is now INT and Sync Out OFF \(its Sound Module mode set them\)\. For MC-303 plays, at the unit: /);
  assert.match(after, keys);
  assert.equal(pv.putBackWords.done('2 s', 2140), 'MC-303 put back (2.1 s). Its Sync Mode is now INT and Sync Out OFF: set 5y1 to rEt at the unit for MC-303 plays.');
  // the read's put-back (afterRead) keeps the plain words: a read changes no setting
  assert.equal(def.groove.putBack.done('1 s', 700), 'MC-303 put back (0.7 s).');
  // the choices' tooltips and notes
  assert.match(pv.labelTitle, /its Sync Mode stays INT and Sync Out OFF/);
  assert.match(pv.note, /Sound Module mode also sets the MC-303's Sync Mode to INT and Sync Out to OFF/);
  assert.match(def.groove.transport.unitNote, /Editor plays uses Sound Module mode, which sets Sync Mode to INT and Sync Out to OFF: set 5y1 again after it/);
  // after a Start that was not taken, or the unit found in Sound Module mode
  assert.match(T.NOT_STARTED, /Sound Module mode \(Editor plays uses it\) sets its Sync Mode to INT and Sync Out to OFF\. At the MC-303: hold SHIFT, press pad 16, press SELECT ▶ until 5y1 shows, turn VALUE to rEt, press EXIT\. Then press Play again\.$/);
  assert.doesNotMatch(T.NOT_STARTED, /if it shows rEt/, 'Sound Module mode stores INT: 5y1 shows int');
  assert.match(T.BACK_FROM_SM, /was in Sound Module mode, which set its Sync Mode to INT and Sync Out to OFF/);
  // the System page: the Mode's help and its card's note
  const sys = def.objects.find((o) => o.key === 'system');
  const mode = sys.params.find((p) => p.key === 'mode');
  assert.match(mode.help, /Sound Module mode sets the MC-303's own Sync Mode to INT and Sync Out to OFF and keeps them so.*5y1 to rEt, 5y2 to on/);
  assert.match(sys.groupInfo.System.note, /^Mode: Sound Module mode sets the MC-303's Sync Mode to INT and Sync Out to OFF and keeps them so\. For MC-303 plays afterwards, at the unit: hold SHIFT/);
});

test('the simulator as the unit: REMOTE takes Start (no sequencer read answered while it plays); a Sound Module visit stores INT and Sync Out OFF, then Start is ignored', () => {
  const sim = mc303Simulator();
  const rps = Uint8Array.from([0xf0, 0x41, 0x10, 0x00, 0x03, 0x11, 0x11, 0, 0, 0, 0, 0, 0, 5, 0x6a, 0xf7]);
  assert.deepEqual(sim.settings, { syncMode: 2, syncOut: 1 });
  assert.equal(sim.handle(rps).length, 1, 'stopped: answered');
  sim.handle(Uint8Array.of(0xfa));
  assert.equal(sim.playing, true);
  assert.deepEqual(sim.handle(rps), [], 'playing: no sequencer read answered');
  sim.handle(Uint8Array.of(0xfc));
  assert.equal(sim.handle(rps).length, 1);
  sim.handle(modeSet(0));
  assert.deepEqual(sim.settings, { syncMode: 0, syncOut: 0 }, 'Sound Module mode: INT, Sync Out OFF');
  sim.handle(Uint8Array.of(0xfa));
  assert.equal(sim.playing, false, 'no Start in Sound Module mode');
  sim.handle(modeSet(0x7f));
  assert.deepEqual(sim.settings, { syncMode: 0, syncOut: 0 }, 'the switch back keeps them');
  sim.handle(Uint8Array.of(0xfa));
  assert.equal(sim.playing, false, 'INT: Start ignored');
  assert.equal(sim.handle(rps).length, 1);
  // set at the panel again: taken
  sim.settings.syncMode = 2;
  sim.handle(Uint8Array.of(0xfa));
  assert.equal(sim.playing, true);
  sim.handle(Uint8Array.of(0xfc));
});

/** A device state on the simulator (as tests/roland-mc303-remote.test.js). */
function device(sim = mc303Simulator()) {
  const sent = [];
  const transport = new Emitter();
  const handle = (b) => {
    sent.push(Array.from(b));
    const replies = sim.handle(Uint8Array.from(b)) || [];
    for (const r of replies) setTimeout(() => transport.emit('sysex', Uint8Array.from(r)), 0);
    return replies;
  };
  transport.send = (b) => { handle(b); };
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { id: 'roland-mc303', model: 'MC-303' }, ctx: { deviceId: 0x10 }, objectData: {}, loadedKeys: new Set(), slotNames: {}, loading: new Set(),
    connected: true, demo: false, job: null, grooveState: {}, transport, host: { library: { list: async () => [], put: async () => 1, update: async () => {}, remove: async () => {} } },
    client: {
      s: {}, hold: null, pending: 0,
      sendNow: (b) => handle(b), send: async (b) => { handle(b); }, sendAt: (b) => { handle(b); },
      async request(bytes, opts) { const replies = handle(bytes); for (const r of replies) opts.collect?.(null, Uint8Array.from(r)); if (!replies.length) throw new Error('timeout'); return {}; },
    },
    setBusy() {}, error: (e) => { throw e; },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
  });
  const api = { g, def, get ctx() { return g.ctx; }, send: (m) => handle(m), toast: () => {}, confirm: async () => true, setBusy: () => {}, refresh: () => {} };
  return { g, api, sent, sim };
}

test('MC-303 on the simulator: MC-303 plays starts it; after Editor plays (MODE SET 00, then 7F) Start is not taken and the editor says what to set', async () => {
  const d = device();
  const errors = [];
  d.g.error = (e, ctx) => errors.push([e.message, ctx]);
  // REMOTE (the user's setting): taken, the check after Start says nothing
  assert.equal(await T.unitReady(d.api), true);
  def.groove.transport.start(d.g.ctx);
  d.sim.handle(Uint8Array.of(0xfa));
  assert.equal(await T.checkStarted(d.api), false, 'it plays: the read is not answered');
  def.groove.transport.stop(d.g.ctx);
  d.sim.handle(Uint8Array.of(0xfc));
  // the editor's own play: its prepare switches to Sound Module mode, its put-back back
  const pv = def.groove.preview;
  const pattern = { ppq: 96, length: 384, tempo: 120, parts: [], events: [] };
  assert.equal(await pv.prepare(d.api, pattern), true);
  assert.ok(d.sent.some((m) => isModeSet(m, 0)));
  assert.deepEqual(d.sim.settings, { syncMode: 0, syncOut: 0 });
  d.sim.handle(modeSet(0x7f));
  // MC-303 plays again: Start goes, the unit does not start, the editor says why and what to press
  assert.equal(await T.unitReady(d.api), true);
  def.groove.transport.start(d.g.ctx);
  d.sim.handle(Uint8Array.of(0xfa));
  assert.equal(await T.checkStarted(d.api), true);
  assert.equal(errors.at(-1)[0], T.NOT_STARTED);
  assert.match(errors.at(-1)[0], /sets its Sync Mode to INT.*5y1.*rEt/);
  def.groove.transport.stop(d.g.ctx);
});

test('MC-303 Pattern page: the warning under the transport while Editor plays is chosen, its words after Stop', async () => {
  const restore = installFakeDom();
  try {
    withToasts();
    const d = device();
    const { view } = await import('../js/devices/generic/views/groove-pattern.js');
    const root = document.createElement('div');
    const page = view(root, d.g, def);
    await settle(6);
    const box = () => warnBoxOf(root);
    assert.equal(box()?.textContent, PV.smWarning({ played: false }));
    assert.ok(shown(box()));
    const src = root.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('tr-source'))[0];
    change(src, 'unit');
    await settle(1);
    assert.ok(!shown(box()));
    change(src, 'editor');
    await settle(1);
    // as after Stop (the event the generic player sends once the unit was prepared and stopped)
    d.g.grooveState.preview.played = true;
    d.g.emit('groove-preview', { played: true });
    assert.equal(box()?.textContent, PV.smWarning({ played: true }));
    page.destroy();
  } finally { restore(); }
});
