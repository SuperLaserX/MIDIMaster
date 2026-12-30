// TC-Helicon Perform-VG (js/devices/defs/tchelicon-perform-vg.js): messages, controls, live edits, storing and translator, against the simulator.
// Its own program runs in tchelicon-voicelive-touch-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M } from '../js/devices/defs/tchelicon-perform-vg.js';
import * as acoustic from '../js/devices/defs/tchelicon-play-acoustic.js';
import * as X from '../js/devices/defs/tchelicon-vl2-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { range } = X, { u, P } = M, same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), ends = (p) => (p.options ? p.options.map((o) => o[0]) : [p.min, p.max]), get = (d, r) => u.setupVal(d, u.atSetup(r)), put = (d, r, v) => u.setSetup(d, u.atSetup(r), v), by = (r) => P.setupParams.find((p) => p.key === `s.${r}`);
const open = () => { const sim = def.simulate(); Object.assign(M.unit, { dumpAt: -1e9, setupAt: -1e9, sentAt: 0, own: null, undo: [], now: 0, power: undefined }); return { sim, ctx: { channel: 0, deviceId: 0, names: {}, loaded: new Set() }, send: (l) => l.flatMap((m) => sim.handle(Uint8Array.from(m))) }; };

test('Perform-VG: the setup is the only page, and the page says why', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['setup']); assert.match(def.objects[0].note, /three presets hold nothing that it uses/); assert.match(def.coverage, /not seen|not on hardware/); assert.equal(u.MODEL, 0x7e);
  const l = u.presetMessages(0, 1, u.initPreset('PRESET 1')), s = u.setupMessages(0, u.initSetup()), items = def.libraryItems([...l, ...s]); assert.deepEqual(items.map((i) => i.object), [undefined, 'setup']); assert.match(items[0].label, /not used/); assert.deepEqual([l.length, s.length], [2, 4]);
  for (const op of [0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x57, 0x7a, 0x7e]) assert.match(def.skipOnSend(u.msg(0, op, 0, 1)), /delete/);
});

test('Perform-VG: every setting has a control, follows from others, or is not used by the unit', () => {
  const shown = new Set(P.setupParams.map((p) => p.id)), ids = u.SETUP.map((r) => r[0]), rest = ids.filter((i) => !shown.has(i)); assert.deepEqual(rest.filter((i) => u.SETUP.find((r) => r[0] === i)[5]), [71, 72, 167, 504, 521, 551]);
  assert.equal(shown.size, P.setupParams.length); assert.equal(new Set(P.setupParams.map((p) => `${p.group}|${p.label}`)).size, P.setupParams.length); for (const p of P.setupParams) assert.notEqual(p.help, p.label);
});

test('Perform-VG: live, each control, and the unit has the value of the editor', () => {
  const o = open(), s = u.initSetup(); M.unit.own = Uint8Array.from(s); for (const p of P.setupParams.filter((q) => q.label !== 'Phantom power')) for (const v of [ends(p)[0], ends(p).at(-1)]) { writeParam(s, p, v); M.unit.setupAt = -1e9; o.send(M.liveSetup(p, v, s, o.ctx)); assert.equal(readParam(o.sim.state.setup, p), v, `${p.group}: ${p.label}`); }
});

test('Perform-VG: BodyRez, pitch correction and Tap tempo bring their other values along', () => {
  const s = u.initSetup(); same(P.fixSetup(Uint8Array.from(s)), s); by('body.amount').set(s, 6); assert.deepEqual([get(s, 'comp.threshold'), get(s, 'comp.makeup')], [-8, 1]); by('body').set(s, 0); assert.deepEqual([get(s, 'comp.threshold'), get(s, 'comp.makeup')], [0, 0]); by('pitch').set(s, 0); assert.equal(get(s, 'pitch.on'), 0);
  const p = by('btn6.6'); p.set(s, 8); assert.equal(get(s, 'tap.mask'), 1 | 1 << 14); assert.deepEqual(M.liveSetup(p, 8, s, { deviceId: 0 }).map((m) => u.parse(m)).map((m) => [m.n, m.v]), [[548, 8], [504, 1 | 1 << 14]]);
  const list = Object.fromEntries(p.options.map(([v, t]) => [v, t])); assert.deepEqual(['btn3.1', 'btn3.2', 'btn3.3', 'btn6.4', 'btn6.5', 'btn6.6', 'btn.left'].map((r) => list[u.SETUP[u.atSetup(r)][3]]), ['Harmony: HIGH', 'Harmony: LOW', 'Harmony: HIGH & LOW', 'Guitar chorus', 'Guitar echo', 'Guitar boost, 6 dB', 'Echo'], 'the factory choice is that of the manual');
});

test('Perform-VG: a whole setup is sent, read, and put into range', () => {
  const o = open(), s = u.initSetup(); by('harm.style').set(s, 7); by('on.harm').set(s, 1); const r = o.send(M.setupObject.sendAll.build(s, o.ctx)); assert.equal(u.parse(r.at(-1)).code, 1); same(M.setupObject.fromSyx(o.send([u.ask.setup(0)])), s);
});

test('Perform-VG: translator, exact within the unit, by value to and from the Play Acoustic', () => {
  const s = u.initSetup(); put(s, 'on.harm', 1); put(s, 'harm.style', 11); put(s, 'harm.level', -6); put(s, 'on.rev', 1); put(s, 'rev.style', 2); put(s, 'rev.level', -20); put(s, 'on.gdelay', 1); const c = P.toCommon(s); same(P.fromCommon(c, u.initSetup()).data, s);
  const q = acoustic.M.P.fromCommon(c).data, a = acoustic.M.u, name = (r) => a.textFor(a.PRESET[a.at(r)], a.get(q, r)).trim(); assert.deepEqual([name('harm.style'), name('harm.level'), name('rev.style'), name('rev.level'), a.get(q, 'on.harm'), a.get(q, 'on.gdelay')], ['LOWER & LOW', '-6 dB', 'SOFT HALL', '-20 dB', 1, 1]);
  const back = P.fromCommon(acoustic.M.P.toCommon(q), u.initSetup()).data; for (const r of ['on.harm', 'harm.style', 'harm.level', 'on.rev', 'rev.style', 'rev.level', 'on.gdelay']) assert.equal(get(back, r), get(s, r), r);
  const lit = Uint8Array.from(s); put(lit, 'phantom', 1); assert.equal(get(P.fromCommon(P.toCommon(lit), u.initSetup()).data, 'phantom'), 0, 'a sound does not switch phantom power'); assert.equal(get(P.fromCommon(c, lit).data, 'phantom'), 1);
  const other = P.fromCommon({ effects: { delay: { time: 0.12, level: 0.5 }, chorus: { type: 'Flanger' }, wah: {} } }, u.initSetup()); assert.deepEqual([get(other.data, 'on.delay'), get(other.data, 'delay.style'), get(other.data, 'delay.level'), get(other.data, 'gmod.style')], [1, 0, -6, 1]); assert.ok(other.report.dropped.includes('Effect wah'));
});
