// Alesis Strike editor (js/devices/defs/alesis-strike*.js): kit files, the card, the trigger setup over MIDI, the demo unit and the
// translator. Against the unit's own OS: alesis-strike-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/alesis-strike.js';
import * as F from '../js/devices/defs/alesis-strike-files.js';
import * as P from '../js/devices/defs/alesis-strike-params.js';
import * as U from '../js/devices/defs/alesis-strike-usb.js';
import * as C from '../js/devices/defs/alesis-strike-card.js';
import * as X from '../js/devices/defs/alesis-strike-translate.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key);
const par = (key) => T.KIT_PARAMS.find((p) => p.key === key);
function device({ press = true } = {}) {
  const sim = def.simulate(), sent = [], said = [], subs = new Set();
  const g = { demo: true, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.transport = { sim: press ? sim : null, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); }, _reply: (m) => queueMicrotask(() => subs.forEach((cb) => cb(m))) };
  const api = { g, wait: 30, toast: (t) => said.push(t), confirm: async () => api.yes, yes: true, form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.value])), send: (m) => { sent.push(m); sim.handle(Uint8Array.from(m)); }, get data() { return g.objectData[api.key]; }, key: 'kit' };
  return { sim, g, api, sent, said };
}

test('Strike: a kit file there and back; other files refused', () => {
  const d = T.newKit('My kit', 1), f = F.writeKit(d);
  assert.ok(F.isKitFile(f)); assert.equal(f.length % 4, 0); eq(F.readKit(f, 'My kit.skt'), d);
  assert.equal(F.kitName(F.readKit(f, 'Other.skt')), 'Other');
  for (const bad of [new Uint8Array(0), new Uint8Array(4000), f.subarray(0, 900)]) assert.throws(() => F.readKit(bad, 'x'));
  assert.equal(def.files[0].identify(f, 'a.skt').name, 'a'); assert.equal(def.files[0].identify(new Uint8Array(100), 'a.skt'), null);
});

test('Strike: every kit value is read back as written', () => {
  for (const p of T.KIT_PARAMS) {
    const d = T.newKit(); if (/^fx\d/.test(p.key) && !/type/.test(p.key)) writeParam(d, par(`${p.key.slice(0, 3)}.type`), 14);
    const { min, max } = paramRange(p);
    if (/\.(cat|inst)$|p\d+\.[ab]inst/.test(p.key)) continue;
    for (const v of [max, min, Math.floor((min + max) / 2)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); }
  }
  const d = T.newKit(); writeParam(d, par('p3.ainst'), P.indexOf('Snares/' + P.byFolder().find(([f]) => f === 'Snares')[1][2][1]));
  d[0] = 3; assert.equal(readParam(d, par('pad.a.inst')), readParam(d, par('p3.ainst')));
  writeParam(d, par('pad.a.inst'), P.NONE); assert.equal(F.hasLayer(d, 3, 0), false);
});

test('Strike: the softest hit never passes the hardest', () => {
  const d = T.newKit(); d[0] = 0; writeParam(d, par('pad.a.vhi'), 40); writeParam(d, par('pad.a.vlo'), 90);
  assert.ok(readParam(d, par('pad.a.vlo')) <= readParam(d, par('pad.a.vhi')));
});

test('Strike: the trigger setup is read from the SYSEX page, changes send all of it, and nothing goes out before it was read', async () => {
  const { sim, g, api, sent, said } = device(), t = obj('triggers'); api.key = 'triggers';
  const p = T.TRIGGER_PARAMS.find((x) => x.key === 't3.threshold'), d = t.init(), ctx = { loaded: g.loadedKeys };
  assert.equal(p.send(10, ctx, d), null, 'the start values are never sent by a change');
  sim.state.triggers[4] = 3; sim.state.triggers[P.inputAt(3) + 5] = 77;
  const got = await t.fetch(api); assert.match(said[0], /SEND SYX/); assert.equal(readParam(got, p), 77);
  g.setObjectData('triggers', got); writeParam(got, p, 12);
  const m = p.send(12, ctx, got); assert.equal(m.length, 236); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.ok(F.isSetup(m));
  sim.handle(m); eq(sim.state.triggers, got); eq(t.fromSyx([m]), got);
  const fresh = device(); fresh.api.key = 'triggers'; fresh.g.objectData.triggers = t.init(); fresh.api.yes = false;
  await T.sendTriggers(fresh.api); assert.equal(fresh.sent.length, 0); fresh.api.yes = true; await T.sendTriggers(fresh.api); assert.equal(fresh.sent.length, 1); assert.equal(sent.length, 0);
  await assert.rejects(T.fetchTriggers(device({ press: false }).api), /Nothing arrived/);
});

test('Strike: messages of other units and short setups are not taken', () => {
  const m = F.setupMessage(P.startTriggers());
  assert.ok(def.recognise(m)); assert.equal(def.describe(m), 'Strike trigger setup');
  const other = Uint8Array.from(m); other[4] = 0x19; assert.ok(!def.recognise(other)); assert.equal(def.describe(other), null);
  assert.ok(!def.recognise(m.slice(0, 100))); assert.equal(def.libraryItems([m, other]).length, 1);
  const id = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; assert.ok(def.identity(id));
});

test('Strike: a kit saved on the card is read back; a kit it replaces can be put back', async () => {
  const { g, api } = device(), card = T.demoCard(); C.setCard(g, card);
  const k = card.kits.find((x) => x.name === 'Demo kit 1'), was = Uint8Array.from(await card.read(k));
  const d = await C.openKit(g, k); card.open = k; d[F.layerAt(0, 0) + 2] = 11;
  let asked = 0; const form = api.form;
  assert.equal(await C.saveKit(g, d, { form, confirm: async () => { asked++; return false; } }), null); eq(await card.read(k), was);
  assert.equal((await C.saveKit(g, d, { form, confirm: async () => { asked++; return true; } })).name, 'Demo kit 1'); assert.equal(asked, 2);
  eq(await card.read(k), F.writeKit(d)); await C.putBack(g); eq(await card.read(k), was); assert.equal(await C.putBack(g), null);
  const n = card.kits.length; await C.saveKit(g, d, { form: async () => ({ folder: 'USER', name: ' A/B: new? ' }), confirm: async () => assert.fail('nothing to replace') });
  assert.equal(card.kits.length, n + 1); assert.ok(card.files['USER/AB new']);
  card.read = async () => new Uint8Array(4); await assert.rejects(C.saveKit(g, d, { form: async () => ({ folder: 'USER', name: 'Z' }), confirm: async () => true }), /not the one written/);
});

test('Strike: a card folder: kits by folder, the user\'s own instruments join the list', async () => {
  const file = (bytes) => ({ kind: 'file', getFile: async () => new Blob([bytes]) });
  const dir = (name, items) => ({ kind: 'directory', name, async* entries() { yield* Object.entries(items); } });
  const f = F.writeKit(T.newKit('One'));
  const root = dir('SD', { Kits: dir('Kits', { USER: dir('USER', { 'One.skt': file(f), '._One.skt': file(f) }) }), Instruments: dir('Instruments', { Mine: dir('Mine', { 'Test tone.sin': file(f) }) }) });
  const card = await C.openFolder(root); assert.deepEqual(card.kits.map((k) => [k.folder, k.name]), [['USER', 'One']]); assert.equal(card.own, 1);
  assert.ok(P.byFolder().some(([x, l]) => x === 'Mine' && l.some(([, n]) => n === 'Test tone'))); eq(await card.read(card.kits[0]), f);
  await assert.rejects(C.openFolder(dir('Pictures', {})), /No Kits folder/);
});

test('Strike: a kit to the shared model and back, and a kit of another unit by the names of its drums', () => {
  const d = T.newKit('Trip', 2), c = X.kitToCommon(d); assert.equal(c.kind, 'rhythm'); assert.equal(c.notes.length, 14);
  eq(X.kitFromCommon(c).data, d);
  const r = X.kitFromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: 'Deep Kick', level: 1, pan: 0 }, { note: 38, name: 'Snare 4', level: 0.5, pan: -1, muteGroup: 2 }, { note: 42, name: 'Closed Hat' }, { note: 49, name: 'Crash' }, { note: 100, name: 'Kick X' }] });
  assert.match(F.instrumentAt(r.data, 0, 0), /Kicks\//); assert.match(F.instrumentAt(r.data, 2, 0), /Snares\//); assert.equal(readParam(r.data, par('p2.apan')), -50); assert.equal(readParam(r.data, par('p2.mute')), 2);
  assert.match(JSON.stringify(r.report), /note\(s\) 100/);
  F.readKit(F.writeKit(r.data), 'Other');
});

test('Strike: the card for the computer: asked first, repeated, given back; nothing without a yes', async () => {
  const sent = [], ticks = [], asked = [], handlers = {}; let yes = false;
  const g = { connected: true, leaveGuards: new Map(), emit() {}, on: (e, cb) => { handlers[e] = cb; return () => {}; }, client: { send: async (m) => { sent.push(Buffer.from(m).toString('hex')); } } };
  const opts = { confirm: async (t, m) => { asked.push([t, m]); return yes; }, every: (cb, ms) => { ticks.push([cb, ms]); return 0; }, say() {} };
  assert.equal(await U.start(g, opts), false); assert.deepEqual([sent.length, ticks.length, U.isOn(g)], [0, 0, false]);
  assert.match(U.CAVEATS.join(' '), /Untested.*USB cable.*in use by USB.*Eject/s);
  yes = true; assert.equal(await U.start(g, opts), true); ticks[0][0](); assert.ok(ticks[0][1] <= 5000, 'well inside the ten seconds');
  assert.deepEqual(sent, ['f000000e480e1102f7', 'f000000e480e1102f7']); assert.ok(g.leaveGuards.get('strike-usb').asks());
  yes = false; assert.equal(await U.stop(g, opts), false); assert.ok(U.isOn(g)); yes = true; assert.equal(await g.leaveGuards.get('strike-usb').ask(), true);
  assert.equal(sent.at(-1), 'f000000e480e1103f7'); assert.equal(U.isOn(g), false); assert.equal(g.leaveGuards.size, 0);
  await U.start(g, opts); const n = sent.length; g.connected = false; ticks.at(-1)[0](); assert.equal(sent.length, n, 'nothing is sent without a connection'); assert.equal(U.isOn(g), false);
  g.connected = true; await U.start(g, opts); handlers.destroyed(); assert.equal(U.isOn(g), false);
});
