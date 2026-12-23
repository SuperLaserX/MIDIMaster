// Arturia MiniFreak over its own USB interface, with a pretend unit on a pretend WebUSB: the preset's values and texts, the
// messages that may go out and those that never do, the session (reads, live changes both ways, stores read back, a lost
// connection), dumps, the translator. The unit's own program: arturia-minifreak-link-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Emitter } from '../js/core/emitter.js';
import { UsbPort } from '../js/core/link/webusb.js';
import * as X from '../js/devices/defs/arturia-minifreak-protocol.js';
import * as P from '../js/devices/defs/arturia-minifreak-preset.js';
import { MiniFreakLink, linkOf } from '../js/devices/defs/arturia-minifreak-link.js';
import { fakeUsb } from '../js/devices/defs/arturia-minifreak-usb-sim.js';
import { pack, unpack, nameOf, completeDump, putBack, readFile } from '../js/devices/defs/arturia-minifreak-library.js';
import { presetToCommon, presetFromCommon } from '../js/devices/defs/arturia-minifreak-preset-translate.js';
import { formatParam, parseParam, readParam, writeShown } from '../js/core/model/memmap.js';
import def from '../js/devices/defs/arturia-minifreak.js';

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
const bytes = (...x) => Uint8Array.from(x.flat(9));
class Editor extends Emitter {
  constructor(usb) { super(); Object.assign(this, { usbForTest: usb, objectData: {}, loadedKeys: new Set(), names: [], entry: { id: 'arturia-minifreak', model: 'MiniFreak' }, def, kept: [], client: {}, job: null, host: { library: { put: async (e) => { this.kept.push(e); } } } }); }
  setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); this.emit('object', k); }
  setSlotName(k, b, i, n) { this.names.push([k, b, i, n]); }
  setBusy() {} error(err) { this.failed = err; }
  get ctx() { return { data: this.objectData, channel: 0, names: {} }; }
}
const start = async (opt = { allowed: true }) => { const usb = fakeUsb(opt); const g = new Editor(usb); const L = linkOf(g); await L.connect({ ask: true }); await wait(20); return { usb, g, L, unit: usb.unit }; };
const preset = def.objects.find((o) => o.key === 'preset'); const settings = def.objects.find((o) => o.key === 'global');
const p = (id) => P.PRESET.find((x) => x.id === id);
const now = (d, x) => ({ ...x, ...(x.dynamic?.(d, { data: {} }) ?? {}) });

test('a preset: every value once, texts that can be typed, reading and writing back changes nothing', () => {
  const d = P.initPreset(); assert.ok(P.checkOk(d)); assert.equal(nameOf(d), 'Init');
  const ids = P.PRESET.map((x) => x.id).filter((x) => x !== undefined); assert.equal(new Set(ids).size, ids.length);
  let typed = 0;
  for (const x of P.PRESET) {
    const q = now(d, x); if (q.hidden) continue;
    const v = readParam(d, x); const y = Uint8Array.from(d); writeShown(y, x, v, { data: {} });
    assert.ok(P.sameSound(d, y), `${x.key} ${x.label}`);
    const t = formatParam(q, v); assert.ok(t !== '' && !/undefined|NaN/.test(t), `${x.label}: ${t}`);
    if (q.options) assert.ok(q.options.some((o) => o[0] === v), `${x.label}: ${v} is in its list`);
    else if (q.parse) { const back = parseParam(q, t); assert.equal(formatParam(q, back), t, `${x.label}: ${t}`); typed++; }
  }
  assert.ok(typed > 100);
  const e = Uint8Array.from(d); P.putValue(e, 0x1019, 5); P.putValue(e, 0x6005, 9); assert.deepEqual(P.differences(d, e), [[0x1019, 5], [0x6005, 9]]);
});

test('never sent: whatever erases, formats, restarts, updates or calibrates', async () => {
  assert.equal(X.NEVER.length, 7);
  const vi = (n) => (n > 127 ? [(n & 127) | 128, n >> 7] : [n]); const f = (n, v) => (typeof v === 'number' ? [vi(n << 3), vi(v)].flat() : [vi((n << 3) | 2), vi(v.flat(9).length), v].flat(9));
  const no = {
    format: X.frame(0, bytes(f(1, 1), f(3, f(1, f(1, f(20, f(1, [...'fs::format'].map((c) => c.charCodeAt(0))))))))),
    remove: X.frame(0, bytes(f(1, 1), f(3, f(2, f(1, f(13, [f(1, [5, 0]), f(2, 3)])))))),
    path: X.frame(0, bytes(f(1, 1), f(3, f(2, f(1, f(11, [f(1, [65, 0]), f(2, 0), f(3, 1), f(4, [1]), f(5, 1)])))))),
    calibrate: X.M.set(1, [[0x7010, 32767]]), hidden: X.M.set(1, [[0x901f, 1]]), other: X.M.set(1, [[0x1019, 1], [0x7004, 1]]), many: X.M.set(1, Array.from({ length: 5 }, (_, i) => [0x1019 + i, 1])),
    place: X.M.write(1, 0x201, true, new Uint8Array(9)), channel: X.frame(1, [0, 0, 5, 1, 0, 1, 0x70, 0, 0]), sysex: bytes(0xf0, 0, 0x20, 0x6b, 9, 0xf7),
  };
  for (const [k, b] of Object.entries(no)) assert.ok(X.refused(b), k);
  for (const b of [X.M.here(), X.M.versions(3), X.M.read(200, 511), X.M.read(1, 0x200, 6, 128), X.M.write(9, 0, true, new Uint8Array(210)), X.M.get(1, [0x9000]), X.M.set(1, [[0x1019, -5], [0x902e, 1]])]) assert.equal(X.refused(b), null);
  // the session has no other way out, and everything that a whole visit sends passes
  const { L, unit, g } = await start(); const n = unit.log.length;
  for (const b of Object.values(no)) await assert.rejects(L.raw(b)); assert.equal(unit.log.length, n);
  for (const id of [0x7004, 0x901f]) await L.set([[id, 1]]);
  assert.equal(unit.log.length, n); await L.store(3, g.objectData.preset);
  assert.ok(unit.log.length > n && unit.log.every((b) => !X.refused(b)));
  assert.ok(!unit.faces[1].claimed, 'the Firmware Updater interface stays closed'); await L.dispose();
});

test('frames in pieces, and what is no frame', () => {
  const F = new X.Frames(); const b = X.frame(1, bytes(0, 0, 5, 2, 0, 0x19, 0x10, 0xff, 0xff, 2, 0xce, 0x10, 65, 0)); const out = [];
  for (const x of [X.frame(0, []), b.slice(0, 7), b.slice(7), bytes(9, 9, 9, 9, 9, 9)]) out.push(...F.feed(x));
  assert.equal(out.length, 1); assert.deepEqual(X.changes(out[0].content), [{ id: 0x1019, value: -1 }, { id: 0x10ce, value: 'A' }]);
});

test('connecting: asked once, by itself later; the reasons when it does not work', async () => {
  const none = new MiniFreakLink(new Editor(), { usb: null }); assert.equal(none.state, 'unsupported'); assert.equal(await none.auto(), false);
  const usb = fakeUsb(); const g = new Editor(usb); const L = linkOf(g);
  assert.equal(await L.auto(), false); assert.equal(usb.asked, 0); assert.equal(L.state, 'idle');
  await L.connect({ ask: true }); assert.equal(usb.asked, 1); await wait(20);
  assert.ok(g.loadedKeys.has('preset') && g.loadedKeys.has('global')); assert.equal(nameOf(g.objectData.preset), 'Demo Keys');
  await L.disconnect(); assert.equal(L.state, 'idle'); assert.equal(await L.auto(), false, 'closed by hand: stays closed');
  await L.connect(); assert.equal(usb.asked, 1); await L.dispose();
  const old = fakeUsb({ allowed: true }); old.unit.version = 'app: 3.0.0.1'; const M = linkOf(new Editor(old));
  await assert.rejects(M.connect(), /OS 5/); assert.equal(M.state, 'failed'); assert.equal(old.unit.opened, false); await M.dispose();
  const port = new UsbPort({ vendorId: 1, productId: 2, usb: fakeUsb({ allowed: true }) }); await assert.rejects(port.open(), { code: 'not-allowed' });
});

test('changes go both ways, and only what changed', async () => {
  const { g, L, unit } = await start(); def.status(g); const d = g.objectData.preset;
  const turn = async (x, v) => { writeShown(d, x, v, g.ctx); preset.sendParam(x, v, d, g.ctx); x.after?.(d, v, g.ctx); await wait(5); };
  let n = unit.log.length; await turn(p(0x1019), 1234); assert.equal(P.valueOf(unit.playing, 0x1019), 1234); assert.ok(unit.log.length - n <= 2);
  await turn(p(0x2001), 3); assert.deepEqual(P.differences(unit.playing, d), []);
  await turn(P.PRESET.find((x) => x.key === 's3m1'), -5000); assert.deepEqual(P.differences(unit.playing, d), []);
  // a sound from the library: only the control moved goes
  const other = P.initPreset(); g.setObjectData('preset', other); assert.equal(L.follows, false);
  const e = g.objectData.preset; P.putValue(e, 0x101a, 99); preset.sendParam(p(0x101a), 99, e, g.ctx); await wait(5);
  assert.equal(P.valueOf(unit.playing, 0x101a), 99); assert.equal(P.valueOf(unit.playing, 0x1019), 1234);
  preset.sendAll.build(e, g.ctx); await wait(20); assert.ok(P.sameSound(unit.playing, e)); assert.ok(L.follows);
  // the unit's own knobs, settings and preset choice
  unit.turn([[0x1019, -7], [0x9002, 32767]]); await wait(500);
  assert.equal(P.valueOf(g.objectData.preset, 0x1019), -7); assert.equal(P.settingValue(g.objectData.global, 2), 32767);
  unit.select(1); await wait(350); assert.equal(nameOf(g.objectData.preset), 'Demo Bass');
  const q = settings.params.find((x) => x.setting === 0x24); writeShown(g.objectData.global, q, 1, g.ctx); settings.sendParam(q, 1, g.objectData.global, g.ctx); await wait(5);
  assert.equal(unit.settings.get(0x24), P.settingValue(g.objectData.global, 0x24)); await L.dispose();
});

test('stores are read back; a block lost on the way is sent again; a lost connection leaves the old preset', async () => {
  const { g, L, unit, usb } = await start(); def.status(g); L.timeout = 60;
  const api = { g, ctx: g.ctx }; const d = P.initPreset(); preset.setName(d, 'My Sound');
  assert.deepEqual(preset.slots.store(1, 4, g.ctx, d), []); assert.equal(await preset.slots.stored(api, 1, 4, d), true);
  assert.equal(await preset.slots.fetchName(api, 1, 4), 'My Sound'); assert.equal(await preset.slots.fetchName(api, 3, 100), '(empty)');
  assert.ok(P.sameSound(await preset.slots.fetch(api, 1, 4), d)); assert.ok(P.sameSound(unit.playing, d));
  let k = 0; unit.deaf = (c) => X.at(c, 3, 2, 1, 11) && ++k === 6; assert.equal(await L.store(40, d), true); assert.ok(k > 17, 'sent again from the start'); unit.deaf = null;
  const wrong = unit.handle.bind(unit); unit.handle = (c) => { const r = wrong(c); if (unit.presets.has(41)) unit.presets.get(41)[0x90] ^= 1; return r; };
  preset.slots.store(0, 41, g.ctx, d); assert.equal(await preset.slots.stored(api, 0, 41, d), false, 'a unit that kept something else'); unit.handle = wrong;
  const before = Uint8Array.from(unit.presets.get(1)); k = 0; unit.deaf = (c) => { if (X.at(c, 3, 2, 1, 11) && ++k === 8) usb.unplug(); return false; };
  await assert.rejects(L.store(1, d), { code: 'lost' }); assert.equal(L.state, 'lost'); assert.deepEqual(unit.presets.get(1), before);
  await assert.rejects(L.preset(1), { code: 'lost' });
  unit.deaf = null; usb.plug(); await wait(30); assert.equal(L.state, 'open'); assert.equal(await L.store(1, d), true);
  const broken = Uint8Array.from(d); broken[200] ^= 1; k = unit.log.length; await assert.rejects(L.write(2, broken)); assert.equal(unit.log.length, k); await L.dispose();
});

test('the complete dump and putting it back', async () => {
  const { g, L, unit } = await start();
  unit.presets.set(300, P.sealed(P.initPreset(), 300)); await completeDump(g);
  assert.equal(g.failed, undefined); assert.deepEqual(g.kept.map((e) => e.name.replace(/ \d+\/.*/, '')), ['Presets 1-128', 'Presets 257-384', 'Settings']);
  const bank = unpack(g.kept[0].bytes); assert.deepEqual(bank.presets.map(nameOf), ['Demo Keys', 'Demo Bass', 'Demo Pad']); assert.equal(unpack(g.kept[2].bytes).settings.length, P.SETTINGS_BYTES);
  assert.equal(readFile('x.mnfbank', g.kept[0].bytes).length, 3); assert.equal(unpack(bytes(1, 2, 3)), null); assert.equal(readFile('x', bytes(1)), null);
  const cut = g.kept[0].bytes; assert.throws(() => unpack(cut.slice(0, 5000))); const bad = Uint8Array.from(cut); bad[100] ^= 1; assert.throws(() => unpack(bad));
  assert.deepEqual(unpack(pack(bank)), { ...bank, settings: null }); 
  // back again: only what differs is written, what it replaces is kept first, everything read back
  P.putValue(unit.playing, 0x1019, 1); unit.presets.set(1, P.sealed(P.initPreset(), 1)); unit.settings.set(2, 32767); const n = g.kept.length, k = unit.log.length;
  await putBack(g, { ...bank, settings: unpack(g.kept[2].bytes).settings }); assert.equal(g.failed, undefined);
  assert.equal(nameOf(unit.presets.get(1)), 'Demo Bass'); assert.equal(unit.settings.get(2), 0); assert.equal(g.kept.length, n + 1); const old = unpack(g.kept.at(-1).bytes);
  assert.deepEqual(old.presets.map(nameOf), ['Init']); assert.equal(P.settingValue(old.settings, 2), 32767);
  assert.equal(unit.log.slice(k).filter((b) => X.at(b.subarray(5), 3, 2, 1, 11)).length, 17, 'one preset written');
  unit.handle = () => { throw new Error('gone'); }; L.timeout = 30; const m = g.kept.length; await putBack(g, bank); assert.ok(g.failed); assert.equal(g.kept.length, m); await L.dispose();
});

test('translator: a preset comes back exactly; without its own data the shared model keeps the sound\'s outline', () => {
  const d = P.initPreset(); P.putValue(d, 0x1019, 12000); P.putValue(d, 0x101d, 9000); preset.setName(d, 'Same');
  const c = presetToCommon(d); assert.deepEqual(presetFromCommon(c).data, d);
  const { extra: _x, ...plain } = c; const { data, report } = presetFromCommon(structuredClone(plain));
  const again = presetToCommon(data); for (const k of ['filter', 'amp', 'osc', 'voice']) assert.deepEqual(JSON.parse(JSON.stringify(again[k], (_k, v) => (typeof v === 'number' ? Math.round(v * 50) / 50 : v))), JSON.parse(JSON.stringify(c[k], (_k, v) => (typeof v === 'number' ? Math.round(v * 50) / 50 : v))), k);
  assert.ok(report.mapped.length > 5); assert.ok(P.checkOk(P.sealed(data)));
});
