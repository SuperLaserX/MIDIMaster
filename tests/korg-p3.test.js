// Korg P3 (js/devices/defs/korg-p3*.js): the settings of the MULTI setup, the messages, demo mode, files, the translator.
// tests/korg-p3-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-p3.js';
import * as P from '../js/devices/defs/korg-p3-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { PARAMS, BY_KEY, M, fnOf, isDump, setupOf, initSetup, tidy, at } = P, [multi] = def.objects, { stateOf } = def._test, u8 = (m) => Uint8Array.from(m);
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; }, get = (d, k) => readParam(d, BY_KEY.get(k));
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]), hex = (m) => [...m].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const CTX = { channel: 0 };
/** An open device in demo mode, with what its pages sent. */
function open() {
  const sim = def.simulate(), sent = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), obj = { data: null }; // the app makes ctx anew each time
  const send = (out) => { let r = []; for (const m of list(out)) { sent.push(u8(m)); r = [...r, ...sim.handle(u8(m)).map(u8)]; } return r; };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, get data() { return obj.data; }, send, toast() {}, setData: (d) => { obj.data = d; },
    request: async (b, match, decode) => { const r = send(b).find((m) => match(m)); if (!r) throw new Error('no answer'); return decode(r); } };
  return { sim, sent, obj, api, get ctx() { return fresh(); } };
}

test('the 73 settings: every value kept in its own byte, as the unit\'s MULTI parameters number them', () => {
  assert.equal(PARAMS.length, 73); assert.equal(new Set(PARAMS.map((p) => p.key)).size, 73); assert.equal(P.SIZE, 73);
  assert.deepEqual(PARAMS.map((p) => p.offset), Array.from({ length: 73 }, (_, i) => i), 'every byte of the message belongs to one setting');
  const base = set(initSetup(), { sound0: 0x40 }); assert.deepEqual(tidy(base), base);
  for (const p of PARAMS) {
    const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    for (const v of values) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`); }
    if (p.key !== 'card') { assert.match(p.help, /MULTI parameter [1-9]\.$/); assert.match(p.section, /^t[0-7]$/); assert.equal(Number(p.help.match(/parameter (\d)/)[1]), ((p.offset - 1) % 9) + 1, 'the panel number is the place in the message'); }
  }
  // the bytes as the unit takes them
  const d = set(initSetup(), { on3: 0, sound3: 0x42, channel3: 15, keyLow3: 21, keyHigh3: 108, octave3: -3, level3: 99, detune3: -4, output3: 1 });
  assert.deepEqual([...d.subarray(at(3), at(3) + 9)], [0, 0x42, 15, 21, 108, 0, 0, 0, 1]); assert.equal(set(d, { level3: 0, octave3: 3, detune3: 4 })[at(3) + 6], 99); assert.deepEqual([d[at(3) + 5], d[at(3) + 7]], [6, 8]);
  assert.equal(formatParam(BY_KEY.get('keyLow0'), 21), 'A0'); assert.equal(formatParam(BY_KEY.get('keyHigh0'), 108), 'C8'); assert.equal(formatParam(BY_KEY.get('keyLow0'), 61), 'C#4'); assert.equal(BY_KEY.get('keyLow0').options.length, 88);
  assert.deepEqual(BY_KEY.get('sound0').options.map(([, l]) => l), ['1', '2', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8']);
  // the card number shows only when a timbre plays a card sound; without one the message carries "any card"
  assert.equal(BY_KEY.get('card').dynamic(initSetup()).hidden, true); assert.equal(BY_KEY.get('card').dynamic(base).hidden, false);
  assert.equal(tidy(set(initSetup(), { card: 5 }))[0], P.ANY_CARD); assert.equal(tidy(set(base.slice(), { card: 5 }))[0], 5); assert.equal(multi.emptySection('common', initSetup()), 'No timbre plays a card sound.');
  // nothing the unit stops at leaves tidy
  const wild = tidy(new Uint8Array(73).fill(0x7f)); assert.ok(isDump(u8(M.dump(CTX, wild)))); assert.deepEqual([...wild.subarray(1, 10)], [1, 0x47, 15, 108, 108, 6, 99, 8, 1]);
  assert.deepEqual([...tidy(new Uint8Array(73)).subarray(1, 10)], [0, 0, 0, 21, 21, 0, 0, 0, 0]); assert.equal(tidy(new Uint8Array(3)).length, 73);
  // the MIDI channels page
  const m = multi.multi; assert.equal(m.count, 8);
  for (const col of m.columns) for (const l of col.params) for (let i = 0; i < 8; i++) assert.ok(PARAMS.find((p) => p.section === m.section(i) && p.label === l), `${l} of timbre ${i + 1}`);
  assert.equal(m.on(0, initSetup()), true); assert.equal(m.on(2, initSetup()), false); assert.equal(m.partLabel(7), 'Timbre 8');
});

test('messages: exact bytes and lengths, and what counts as a setup the unit takes whole', () => {
  assert.equal(hex(M.request({ channel: 3 })), 'f0 42 33 1c 19 f7'); assert.equal(hex(M.identity()), 'f0 7e 7f 06 01 f7');
  const d = initSetup(), dump = M.dump({ channel: 9 }, d); assert.equal(dump.length, 79); assert.equal(P.LENGTH, 79); assert.equal(hex(dump.slice(0, 6)), 'f0 42 39 1c 49 7f'); assert.equal(dump[78], 0xf7);
  assert.deepEqual(setupOf(u8(dump)), d); assert.equal(fnOf(u8(dump)), 0x49); assert.equal(fnOf(u8(M.request(CTX))), 0x19);
  // a wrong length, or one value outside its range: not a setup (the unit would stop at it with E.3)
  assert.equal(fnOf(u8([...dump.slice(0, 40), ...dump.slice(41)])), null, 'a byte short'); assert.equal(fnOf(u8([...dump.slice(0, 40), dump[40], ...dump.slice(40)])), null, 'one byte twice, as the unit sometimes answers');
  const TOP = [1, 0x47, 15, 108, 108, 6, 99, 8, 1];
  for (let t = 0; t < 8; t++) for (let k = 0; k < 9; k++) {
    if (k === 1) continue;
    const over = u8(dump); over[5 + at(t) + k] = TOP[k] + 1; assert.equal(fnOf(over), null, `timbre ${t + 1} value ${k + 1} one above`);
    const top = u8(dump); top[5 + at(t) + k] = TOP[k]; if (k !== 3) assert.equal(fnOf(top), 0x49, `timbre ${t + 1} value ${k + 1} at its top`);
  }
  const low = u8(dump); low[5 + at(0) + 3] = 20; assert.equal(fnOf(low), null, 'a key below A0'); const cs = u8(dump); cs[5 + at(0) + 1] = 0x48; assert.equal(fnOf(cs), null, 'card sound 9');
  assert.equal(fnOf(u8([0xf0, 0x42, 0x30, 0x1d, 0x19, 0xf7])), null, 'another model'); assert.equal(fnOf(u8([0xf0, 0x42, 0x30, 0x1c, 0x19, 0, 0xf7])), null); assert.equal(fnOf(u8([0xf0, 0x42, 0x30, 0x1c, 0x10, 0xf7])), null);
  assert.equal(def.recognise(u8(dump)), true); assert.equal(def.recognise(u8([0x90, 60, 100])), false); assert.equal(def.isRequest(u8(M.request(CTX))), true);
  // identity: Korg, family 1C, member 0; the program's other model (member 1) is not this editor's
  const id = [0xf0, 0x7e, 0, 6, 2, 0x42, 0x1c, 0, 0, 0, 5, 0, 0, 0, 0xf7]; assert.equal(def.identity(u8(id)), true); const other = id.slice(); other[8] = 1; assert.equal(def.identity(u8(other)), false);
  assert.equal(def.deviceId, false); assert.deepEqual(def.sysex, { manufacturer: [0x42], model: 0x1c });
  assert.equal(def.describe(u8(M.request(CTX))), 'request the MULTI setup'); assert.equal(def.describe(u8(dump)), 'MULTI setup (1/1 2/1)'); assert.equal(def.describe(u8(id)), 'P3 is there');
  assert.equal(def.describe(u8([...dump.slice(0, 40), ...dump.slice(41)])), 'MULTI setup, damaged'); assert.equal(def.describe(u8([0x90, 60, 100])), null);
  // pauses
  assert.equal(def.gapAfter(u8(dump)), 30); assert.equal(def.gapAfter(u8(M.request(CTX))), 0);
});

test('demo mode: nothing is sent before the setup was read; then every change sends the whole setup', async () => {
  const x = open(); assert.match(multi.warning(x.ctx), /^Click Get from device first/);
  const first = initSetup(); assert.equal(multi.sendParam(BY_KEY.get('level0'), 50, set(first, { level0: 50 }), x.ctx), null, 'not read yet: nothing goes out');
  x.sim.state.setup = set(initSetup(), { on4: 1, channel4: 9, sound4: 1, level4: 70 });
  const d = await multi.fetch(x.api); assert.equal(get(d, 'channel4'), 9); assert.equal(get(d, 'level4'), 70); assert.equal(multi.warning(x.ctx), null); assert.deepEqual(x.sent.map((m) => m[4]), [0x19]);
  const out = multi.sendParam(BY_KEY.get('octave4'), -2, set(d, { octave4: -2 }), x.ctx); assert.equal(out.length, 1); assert.equal(out[0].length, 79); assert.equal(out.sendKey, 'multi:all');
  assert.deepEqual(x.api.send(out), [], 'the unit answers a setup with nothing'); assert.ok(P.same(x.sim.state.setup, d)); assert.ok(P.same(await multi.fetch(x.api), d));
  // the whole send always asks, so nothing auditions with it
  assert.match(multi.sendAll.question(d, x.ctx), /^This replaces the MULTI setup of the P3\. Go on\?$/); assert.equal(def.sendQuestion([u8(M.dump(CTX, d))]), multi.sendAll.question()); assert.equal(def.sendQuestion([u8(M.request(CTX))]), null);
  // Init: the page's own start values; they go only with Send, and Send makes the editor and the unit the same
  const y = open(); await multi.fetch(y.api); await multi.actions[0].run(y.api); assert.deepEqual(y.obj.data, initSetup()); assert.match(multi.warning(y.ctx), /^Click Get/); assert.equal(multi.sendParam(BY_KEY.get('level0'), 1, y.obj.data, y.ctx), null);
  const all = multi.sendAll.build(y.obj.data, y.ctx); assert.deepEqual(all, [M.dump(CTX, initSetup())]); assert.equal(multi.warning(y.ctx), null); assert.ok(multi.sendParam(BY_KEY.get('level0'), 1, y.obj.data, y.ctx));
  // the state belongs to the device's data, not to the ctx object
  assert.equal(stateOf(x.ctx).read, true); assert.equal(stateOf(open().ctx).read, false);
  // demo: another channel is not answered; the identity request is
  assert.deepEqual(x.sim.handle(u8(M.request({ channel: 4 }))), []); assert.equal(def.identity(u8(x.sim.handle(u8(M.identity()))[0])), true); assert.deepEqual(x.sim.handle(u8([0xf0, 0x42, 0x30, 0x1c, 0x49, 0xf7])), [], 'a damaged setup changes nothing');
  assert.equal(multi.name(), ''); assert.equal(multi.nameField, undefined, 'the setup has no name');
});

test('a damaged answer is asked for again; a setup sent from the unit\'s panel is taken', async () => {
  const good = u8(M.dump(CTX, set(initSetup(), { level1: 33 }))), twice = u8([...good.slice(0, 30), good[29], ...good.slice(30)]); let n = 0;
  const api = (answers) => ({ ctx: { channel: 0, data: {} }, request: async (_b, match, decode) => { const r = answers[n++]; assert.ok(match(r)); return decode(r); } });
  assert.equal(get(await multi.fetch(api([twice, good])), 'level1'), 33); assert.equal(n, 2);
  n = 0; await assert.rejects(multi.fetch(api([twice, twice, twice])), /sent a damaged setup\. Click Get from device again/); assert.equal(n, 3);
  assert.equal(def._test.isAnswer(twice), true); assert.equal(isDump(twice), false);
  const ctx = { channel: 0, data: {} }; assert.equal(multi.receive(twice, initSetup(), ctx), null); assert.equal(multi.receive(u8([0x90, 60, 100]), initSetup(), ctx), null); assert.equal(stateOf(ctx).read, false);
  assert.equal(get(multi.receive(good, initSetup(), ctx), 'level1'), 33); assert.equal(stateOf(ctx).read, true, 'the editor and the unit hold the same: changes are sent');
});

test('files and the complete dump: one entry, sent back on the channel in use, never a factory message', () => {
  const steps = def.fullDump; assert.equal(steps.length, 1); assert.equal(steps[0].entry, 'Multi setup'); assert.deepEqual(steps[0].bytes({ channel: 2 }), M.request({ channel: 2 })); assert.ok(steps[0].retry >= 1, 'a damaged answer does not count: the request goes again');
  const d = set(initSetup(), { on2: 1, channel2: 4, sound2: 0x41, card: 7 }), file = [u8(M.dump({ channel: 9 }, d))];
  assert.ok(steps[0].accept(file[0])); assert.ok(!steps[0].accept(u8([...file[0].slice(0, 30), ...file[0].slice(31)])));
  const items = def.libraryItems(file); assert.equal(items.length, 1); assert.equal(items[0].object, 'multi'); assert.deepEqual(items[0].data, d); assert.equal(items[0].name, '1/1 2/1 C2/5'); assert.deepEqual(items[0].msgs, [M.dump({ channel: 9 }, d)]);
  assert.deepEqual(def.rewriteOnSend(file[0], { channel: 2 }), [M.dump({ channel: 2 }, d)]); assert.equal(def.rewriteOnSend(u8(M.request(CTX)), CTX), null);
  assert.deepEqual(multi.fromSyx(file), d); assert.equal(multi.fromSyx([u8(M.request(CTX))]), null); assert.deepEqual(multi.toSyx(d, CTX), M.dump(CTX, d));
  for (const [m, why] of [[[0xf0, 0x42, 0x22, 0x1c, 0x10, 0, 0xf7], 'factory message'], [[0xf0, 0x42, 0x22, 0x1c, 0x14, 1, 2, 0xf7], 'factory message'], [[0xf0, 0x42, 0x4a, 0x49, 0x47, 0xf7], 'factory message'], [[0xf0, 0x42, 0x30, 0x1c, 0x49, 1, 0xf7], 'damaged message'], [[0xf0, 0x42, 0x30, 0x1c, 0x55, 0xf7], 'damaged message']]) assert.equal(def.skipOnSend(u8(m)), why, hex(m));
  assert.equal(def.skipOnSend(file[0]), null); assert.equal(def.skipOnSend(u8([0x90, 60, 100])), null); assert.equal(def.skipOnSend(u8([0xf0, 0x41, 0x10, 0x16, 0xf7])), null, 'another maker\'s message is not this editor\'s to judge');
});

test('the unit setup and the notes', () => {
  assert.equal(def.unitSetup.length, 2); for (const s of def.unitSetup) { assert.ok(s.name && s.value && s.where); assert.match(s.need, /\.$/); } assert.equal(def.unitSetup[0].required, true);
  assert.ok(def.midiNotes.length >= 6); assert.ok(def.midiNotes.some((t) => /No pitch bend/.test(t))); assert.ok(def.midiNotes.some((t) => /display shows dF/.test(t)));
  assert.match(def.coverage, /not on hardware/); assert.deepEqual(def.deviceIds, ['korg-p3']); assert.deepEqual(multi.needs, ['sysex', 'reply']);
});

test('translator: a setup there and back, and another instrument\'s performance', () => {
  const d = set(initSetup(), { on2: 1, channel2: 4, sound2: 0x41, card: 7, keyLow2: 48, keyHigh2: 72, octave2: -1, level2: 60, detune2: 2 }), c = multi.toCommon(d);
  assert.equal(c.kind, 'performance'); assert.equal(c.parts.length, 8); assert.deepEqual([c.parts[2].on, c.parts[2].channel, c.parts[2].sound, c.parts[2].low, c.parts[2].high, c.parts[2].transpose, c.parts[3].on], [true, 4, 'C2', 48, 72, -12, false]);
  assert.ok(Math.abs(c.parts[2].level - 60 / 99) < 1e-9); assert.deepEqual(multi.fromCommon(c, initSetup()).data, d, 'the same instrument: the whole setup');
  const far = multi.fromCommon({ kind: 'performance', name: 'Band', parts: [{ channel: 0, level: 1 }, { channel: 1, low: 10, high: 60, transpose: 12 }, { on: false }, { channel: 9, transpose: -7 }, ...Array.from({ length: 8 }, () => ({ channel: 2 }))] }, initSetup());
  assert.deepEqual([0, 1, 2, 7].map((t) => far.data[at(t)]), [1, 1, 1, 1]); assert.equal(get(far.data, 'channel2'), 9); assert.equal(get(far.data, 'keyLow1'), 21); assert.equal(get(far.data, 'keyHigh1'), 60); assert.equal(get(far.data, 'octave1'), 1); assert.equal(get(far.data, 'octave2'), -1);
  assert.ok(far.report.dropped.some((t) => /3 more parts/.test(t))); assert.ok(far.report.approximated.some((t) => /whole octaves/.test(t)) && far.report.approximated.some((t) => /Sounds left to choose/.test(t))); assert.deepEqual(tidy(far.data), far.data);
  assert.ok(isDump(u8(M.dump(CTX, far.data))));
});
