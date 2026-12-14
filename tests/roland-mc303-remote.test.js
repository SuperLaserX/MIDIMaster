// Roland MC-303, queue row 56g: what "MC-303 plays" does (the unit's own stored pattern; Start only once the unit is
// in its Normal mode and the editor's put-back is done), the transport's choices in the MC-303's words, preset slots
// opening by themselves from the data ROM copy, and the drum kit wording. Fake DOM, the simulator, synthetic data.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc303.js';
import * as SM from '../js/devices/defs/roland-mc303-sm.js';
import * as KIT from '../js/devices/defs/roland-mc303-kits.js';
import { mc303Simulator } from '../js/devices/defs/roland-mc303-sim.js';
import { PRESET_RECORDS, PTIF_SIZE } from '../js/devices/defs/roland-mc303-rom.js';
import { RHYTHM_SETS } from '../js/devices/defs/roland-mc303-lists.js';
import { dt1 } from '../js/core/midi/roland.js';
import * as GK from '../js/devices/generic/groove/kits.js';
import { getDevice } from '../js/devices/registry.js';
import { installFakeDom, settle, change, answer, openDialog } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const JUNGLE = RHYTHM_SETS.find((s) => s.text === 'JGL');
const isModeRead = (m) => m[5] === 0x11 && m[6] === 0 && m[7] === 0x40 && m[8] === 1 && m[9] === 0;
const isModeSet = (m, v) => m[5] === 0x12 && m[6] === 0 && m[7] === 0x40 && m[8] === 0 && m[9] === 0x7f && m[10] === v;

function fakeLibrary() {
  const rows = new Map();
  let id = 0;
  return {
    rows,
    async list(device) { return [...rows.values()].filter((e) => e.device === device).map((e) => ({ ...e })); },
    async put(e) { const row = { created: Date.now() + id, kind: 'sysex', notes: '', ...e, bytes: Uint8Array.from(e.bytes), id: ++id }; rows.set(row.id, row); return row.id; },
    async update(i, patch) { Object.assign(rows.get(i), patch); },
    async remove(i) { rows.delete(i); },
  };
}
/** A device state on the simulator (sent: every message to the unit; transport: the port, its replies as 'sysex'). */
function device({ sim = mc303Simulator(), library = fakeLibrary(), deaf = false } = {}) {
  const sent = [];
  const transport = new Emitter();
  const handle = (b) => {
    sent.push(Array.from(b));
    const replies = deaf ? [] : sim.handle(Uint8Array.from(b)) || [];
    for (const r of replies) setTimeout(() => transport.emit('sysex', Uint8Array.from(r)), 0);
    return replies;
  };
  transport.send = (b) => { handle(b); };
  const g = new Emitter();
  Object.assign(g, {
    def, entry: { ...getDevice('roland-mc303') }, ctx: { deviceId: 0x10 }, objectData: {}, loadedKeys: new Set(), slotNames: {}, loading: new Set(),
    connected: true, demo: false, job: null, grooveState: {}, transport,
    host: { library },
    client: {
      s: {}, hold: null, pending: 0,
      sendNow: (b) => handle(b), send: async (b) => { handle(b); }, sendAt: (b) => { handle(b); },
      async request(bytes, opts) { const replies = handle(bytes); for (const r of replies) opts.collect?.(null, Uint8Array.from(r)); if (!replies.length) throw new Error('timeout'); return {}; },
    },
    setBusy() {}, error: (e) => { throw e; },
    setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
  });
  const api = { g, def, get ctx() { return g.ctx; }, send: (m) => handle(m), toast: () => {}, confirm: async () => true, setBusy: () => {}, refresh: () => {} };
  return { g, api, sent, sim, library };
}

/** A small data ROM: the directory and preset A-01's record (its place from the OS's table) with two notes on part R. */
function fakeRom() {
  const b = new Uint8Array(0x4000);
  b.set([...'RolandMC-303N'].map((c) => c.charCodeAt(0)), 0);
  b.set([...'00-100-09'].map((c) => c.charCodeAt(0)), 0x10);
  const dir = [['PTBD', 0x3000], ['RPBD', 0x3200], ['PTIF', 0x100], ['RPSU', 0x3800], ['nPTN', 0x3ffa], ['nRPS', 0x3ffc]];
  b[0x20] = dir.length;
  dir.forEach(([tag, at], i) => { b.set([...tag].map((c) => c.charCodeAt(0)), 0x22 + i * 16); b.set([at & 255, at >> 8, 0, 0], 0x22 + i * 16 + 8); });
  b.set([133, 0, 213, 0], 0x3ffa);
  const r = PRESET_RECORDS[0] - 1;
  const rec = 0x100 + r * PTIF_SIZE;
  b.set([0, 4, 1, 0, 0xe0, 0x2e], rec);
  b.set([0x40, 0x00], rec + 24 + 7 * 20 + 18);
  b.set([0x00, 0x34, 0x00, 0x00], 0x3000 + r * 4);
  b.set([96, 36, 9, 0, 100, 64, 12, 0, 255, 0x80, 0, 0, 0, 0, 0, 0, 33, 0x80, 0, 0, 0, 0, 0, 0, 0, 0x8f, 0, 0, 0, 0, 0, 0], 0x3400);
  return b;
}

test('transport bar: ready() before Start; Stop meanwhile sends nothing; false sends nothing; the device\'s words', async () => {
  const { transportBar, START } = await import('../js/core/ui/transport.js');
  const calls = [];
  let release = null;
  const bar = transportBar({
    tempo: 120, start: () => calls.push('start'), stop: () => calls.push('stop'), send: (b) => calls.push(b[0]), clock: 'send', clockOn: false,
    clockLabel: 'Send MIDI clock (follows)', now: () => 0, timer: { set: () => 1, clear: () => {} },
    ready: () => new Promise((r) => { release = r; }),
    local: { label: 'Editor plays (edits)', unitLabel: 'Unit plays (its own)', labelTitle: 'A', unitTitle: 'B', on: false, start: async () => {}, stop: async () => {} },
  });
  const btn = (t) => bar.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes(t))[0];
  btn('Play').click();
  await settle(2);
  assert.deepEqual(calls, [], 'nothing before ready');
  release(true);
  await settle(2);
  assert.deepEqual(calls, ['start']);
  // Play again while it plays, Stop before that one is ready: the unit is stopped, the second Start never goes
  btn('Play').click();
  await settle(2);
  btn('Stop').click();
  assert.deepEqual(calls, ['start', 'stop']);
  release(true);
  await settle(2);
  assert.deepEqual(calls, ['start', 'stop']);
  // stopped while it gets ready: neither Start nor Stop
  btn('Play').click();
  await settle(2);
  btn('Stop').click();
  release(true);
  await settle(2);
  assert.deepEqual(calls, ['start', 'stop']);
  // ready says no: nothing, and Play is off again
  btn('Play').click();
  await settle(2);
  release(false);
  await settle(2);
  assert.deepEqual(calls, ['start', 'stop']);
  assert.equal(bar.playing(), false);
  assert.ok(!calls.includes(START));
  // the words
  assert.match(bar.textContent, /Send MIDI clock \(follows\)/);
  const opts = bar.findAll((e) => e.tagName === 'OPTION');
  assert.deepEqual(opts.map((o) => [o.textContent, o.getAttribute('title')]), [['Editor plays (edits)', 'A'], ['Unit plays (its own)', 'B']]);
});

test('MC-303 plays: its mode read first, then the pattern\'s kit, then Start; the choices say what each plays', async () => {
  const d = device();
  d.sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0x19, 0], [0x40, JUNGLE.pc - 1])));
  const parts = SM.partsDefaults();
  parts[9 * 256 + 1] = JUNGLE.pc - 1;
  d.g.setObjectData('parts', parts);
  const v = KIT.setMap(JUNGLE.n);
  v[128 + 40] = 3;
  const id = await GK.saveKit(d.g, { name: 'Forty', bytes: KIT.kitBytes(KIT.makeKit({ name: 'Forty', set: JUNGLE.n, values: v })) });
  await GK.attachKit(d.g, 'pat:0', id);
  const { view } = await import('../js/devices/generic/views/groove-pattern.js');
  const root = document.createElement('div');
  const page = view(root, d.g, def);
  await settle(6);
  const src = root.findAll((e) => e.tagName === 'SELECT' && e.classList.contains('tr-source'))[0];
  assert.deepEqual(src.childNodes.map((o) => o.textContent), ['Editor plays (your edits, through the MC-303\'s sounds)', 'MC-303 plays (the pattern selected on it)']);
  assert.match(src.childNodes[1].getAttribute('title'), /selected on its panel, as stored in it \(the editor cannot select it\)/);
  change(src, 'unit');
  await settle(2);
  assert.match(root.textContent, /Send MIDI clock \(the MC-303 follows the editor's tempo; needs Sync Mode SLAVE\)/);
  assert.match(root.textContent, /The MC-303 plays the pattern or song selected on its own panel, as stored in it/);
  assert.equal(root.findAll((e) => e.tagName === 'LABEL' && e.classList.contains('groove-kit'))[0].textContent.startsWith('Kit sent with this pattern'), true);
  d.sent.length = 0;
  root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Play'))[0].click();
  await settle(12);
  const iRead = d.sent.findIndex(isModeRead);
  const iKit = d.sent.findIndex((m) => m[5] === 0x12 && m[7] === 0x40 && m[8] === 0x19 && m[9] === 0);
  const iStart = d.sent.findIndex((m) => m.length === 1 && m[0] === 0xfa);
  assert.ok(iRead >= 0 && iKit > iRead && iStart > iKit, `mode read ${iRead}, kit ${iKit}, Start ${iStart}`);
  root.findAll((e) => e.tagName === 'BUTTON' && e.textContent.includes('Stop'))[0].click();
  await settle(2);
  assert.ok(d.sent.some((m) => m.length === 1 && m[0] === 0xfc));
  page.destroy();
});

test('MC-303 plays: in Sound Module mode the MC-303 is put back (MODE SET 7F), then no Start: what to set at the unit; no answer, no Start', async () => {
  const d = device();
  d.sim.handle(Uint8Array.from(dt1([0, 3], 0x10, [0, 0x40, 0, 0x7f], [0])));
  // row 56h: after the switch back (an OS restart) the unit takes no Start until Sync Mode is set again in its menu
  await assert.rejects(T.unitReady(d.api, { within: 200, back: 6000 }), (e) => e.message === T.BACK_FROM_SM);
  assert.match(T.BACK_FROM_SM, /was in Sound Module mode.*takes no Start until its Sync Mode is set again.*5y1.*rEt.*EXIT/);
  const i7f = d.sent.findIndex((m) => isModeSet(m, 0x7f));
  assert.ok(i7f > 0 && d.sent.slice(0, i7f).some(isModeRead), 'read GS, then MODE SET 7F');
  assert.ok(d.sent.slice(i7f).some(isModeRead), 'then read again until Normal mode');
  assert.ok(!d.sent.some((m) => m.length === 1 && m[0] === 0xfa), 'no Start');
  // the unit does not answer: an error, nothing more
  const deaf = device({ deaf: true });
  await assert.rejects(T.unitReady(deaf.api, { within: 150, back: 150 }), /does not answer, so Start was not sent/);
  assert.ok(deaf.sent.every(isModeRead));
});

// row 56h: while the MC-303 plays it answers no sequencer read (on the unit: RPS set 1, 16 messages stopped, none while
// playing). 0.7 s after a Start made ready the editor reads RPS set 1's first pad: an answer says it did not start.
test('MC-303 plays: a sequencer read 0.7 s after Start; an answer says the MC-303 did not start (Sync Mode), none says nothing', async () => {
  const d = device();
  let playing = false;
  const errors = [];
  d.g.error = (e, ctx) => errors.push([e.message, ctx]);
  const isSeqRead = (m) => m[5] === 0x11 && m[6] === 0x11;
  const request = d.g.client.request;
  d.g.client.request = async (bytes, opts) => {
    if (isSeqRead(Array.from(bytes))) {
      d.sent.push(Array.from(bytes));
      if (playing) throw new Error('timeout');
      opts.collect?.(null, Uint8Array.from(dt1([0, 3], 0x10, [0x11, 0, 0, 0], [1, 0, 0, 0, 0, 1])));
      return {};
    }
    return request(bytes, opts);
  };
  // the read: RPS set 1, pad 1 (6 bytes), nothing written
  assert.equal(await T.checkStarted(d.api), true);
  const rq = d.sent.filter(isSeqRead).at(-1);
  assert.deepEqual(rq.slice(6, 14), [0x11, 0, 0, 0, 0, 0, 0, 5]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0][0], T.NOT_STARTED);
  assert.match(errors[0][0], /did not start.*Sync Mode REMOTE.*hold SHIFT, press pad 16, press SELECT ▶ until 5y1 shows, turn VALUE to rEt.*press EXIT/);
  playing = true;
  assert.equal(await T.checkStarted(d.api), false, 'no answer: it plays');
  assert.equal(errors.length, 1);
  assert.ok(d.sent.every((m) => !(m[5] === 0x12 && m[6] === 0x11)), 'no DT1 to the sequencer');

  // through the transport: unitReady, then Start; the check 0.7 s later
  playing = false;
  assert.equal(await T.unitReady(d.api), true);
  assert.deepEqual(def.groove.transport.start(d.g.ctx), [0xfa]);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(errors.length, 2, 'not started: said');
  // Stop within the 0.7 s: not checked
  const reads = () => d.sent.filter(isSeqRead).length;
  await T.unitReady(d.api);
  def.groove.transport.start(d.g.ctx);
  const before = reads();
  assert.deepEqual(def.groove.transport.stop(d.g.ctx), [0xfc]);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(reads(), before, 'stopped meanwhile: no read');
  assert.equal(errors.length, 2);
  // Continue made ready and playing: read, nothing said
  playing = true;
  await T.unitReady(d.api);
  assert.deepEqual(def.groove.transport.cont(d.g.ctx), [0xfb]);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(reads(), before + 1);
  assert.equal(errors.length, 2);
  // a Start that unitReady did not make ready (no input port, a test): no check
  def.groove.transport.start(d.g.ctx);
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(reads(), before + 1);
});

test('a preset chosen on the Pattern page opens by itself from the data ROM copy (no Get); without one, asked once', async () => {
  const d = device();
  await d.library.put({ device: 'roland-mc303', name: 'MC-303 data ROM (IC 8) 00-100-09', bytes: fakeRom(), kind: T.ROM_KIND });
  const { view } = await import('../js/devices/generic/views/groove-pattern.js');
  const root = document.createElement('div');
  const page = view(root, d.g, def);
  await settle(6);
  const bankSel = () => root.findAll((e) => e.tagName === 'SELECT' && e.childNodes.some((o) => o.textContent === 'Preset A'))[0];
  change(bankSel(), 'A');
  await settle(10);
  const ps = d.g.grooveState.pattern;
  assert.equal(ps.pattern.name, 'A-01 Goa Trance Pattern 1');
  assert.ok(ps.pattern.events.length > 0, 'its notes, without Get');
  page.destroy();

  // no copy kept: the first preset chosen asks for it once; after a "no", another preset asks nothing
  const e = device();
  e.g.grooveState = {};
  const root2 = document.createElement('div');
  const page2 = view(root2, e.g, def);
  await settle(6);
  const bank2 = () => root2.findAll((x) => x.tagName === 'SELECT' && x.childNodes.some((o) => o.textContent === 'Preset A'))[0];
  change(bank2(), 'A');
  await settle(6);
  assert.match(openDialog()?.textContent ?? '', /data ROM/);
  await answer('Cancel');
  await settle(6);
  const slot = root2.findAll((x) => x.tagName === 'SELECT' && x.childNodes.some((o) => /^A-02/.test(o.textContent)))[0];
  change(slot, '1');
  await settle(6);
  assert.equal(openDialog(), null, 'declined: not asked again when another preset is chosen');
  page2.destroy();
});

test('the drum kit wording: Send a saved kit, Reset to the rhythm set, Kit sent with this pattern / song', async () => {
  const kit = def.objects.find((o) => o.key === 'drums').kit;
  assert.deepEqual(kit.actions.map((a) => a.label), ['Reset to the rhythm set', 'Save kit…', 'Send a saved kit…']);
  assert.match(kit.actions[0].title, /rhythm set's own per-drum settings back/);
  assert.match(kit.actions[2].title, /per-drum settings \(pitch, level, pan, sends, choke group, note on \/ off\) into the MC-303's drum map now/);
  assert.match(kit.actions[2].title, /Temporary.*Nothing is stored on the MC-303 and its rhythm set is not changed/);
  const K = def.groove.drumKits;
  assert.equal(K.label('pattern'), 'Kit sent with this pattern');
  assert.equal(K.label('song'), 'Kit sent with this song');
  assert.match(K.note('song'), /with this song: when you choose it here, when the editor plays it, and when the MC-303 is started from here/);
  const d = device();
  const el = GK.kitSelect(d.g, def, 'song:0', { what: 'song' });
  assert.ok(el.textContent.startsWith('Kit sent with this song'));
  assert.match(el.findAll((x) => x.tagName === 'SELECT')[0].getAttribute('title'), /with this song/);
  const file = def.files.find((f) => f.kind === 'drum-kit');
  assert.equal(file.actions[0].label, 'Send to MC-303');
});
