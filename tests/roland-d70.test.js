// Roland D-70 (js/devices/defs/roland-d70*.js): settings and their addresses, messages, reading, playing and storing in demo
// mode, files, pauses, the translator. tests/roland-d70-emu.test.js checks the same against the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../js/devices/defs/roland-d70-data.js';
import d70 from '../js/devices/defs/roland-d70.js';
import { readParam, writeParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { readBankNames } from '../js/devices/generic/objects.js';
import { fullDumpSteps, runFullDump } from '../js/devices/generic/fulldump.js';
import { step } from './helpers/random.js';

const obj = (key) => d70.objects.find((o) => o.key === key), byKey = (key, k) => obj(key).params.find((p) => p.key === k);
const [P, T, N, R, S, Y] = ['performance', 'patch', 'tone', 'rhythm', 'userset', 'system'].map(obj), PARAMS = (key) => obj(key).params;
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
let seed = 5; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
function random(key, name = null) {
  const { min, max } = U.limits(key), d = new Uint8Array(U.SIZE[key]);
  for (let i = 0; i < d.length; i++) d[i] = min[i] === 32 ? 65 + rnd(26) : min[i] + rnd(max[i] - min[i] + 1);
  if (name !== null) U.withName(d, name);
  return U.clean(key, d);
}
const ctx = { deviceId: 3, data: {}, loaded: new Set() };
const sum = (raw) => raw.slice(5, -1).reduce((a, b) => a + b, 0) % 128;

function open() {
  const t = new LoopbackTransport({ sysex: '41', model: 'D-70' }, d70), client = new DeviceClient(t, { minGap: 0, timeout: 500, bytesPerSecond: 1e6 }), said = [], names = {};
  const g = {
    client, transport: t, loadedKeys: new Set(), objectData: {}, deviceId: 16, slotNames: names, setSlotName(k, b, i, n) { (names[k] ??= new Map()).set(`${b}:${i}`, n); }, emit() {}, setObjectData(k, d) { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); },
    get ctx() { return { channel: 0, deviceId: g.deviceId, data: g.objectData, loaded: g.loadedKeys, names, settings: {} }; },
  };
  t.on('sysex', (raw) => { const a = d70.answer(raw, g.ctx); if (a) t.send(a); }); // as generic/module.js does
  const send = (out) => { for (const m of out ?? []) client.send(Uint8Array.from(m)).catch(() => {}); };
  const api = { g, get ctx() { return g.ctx; }, send, toast: (x) => said.push(x) };
  const fetch = async (key) => { const d = await obj(key).fetch(api); g.setObjectData(key, d); return d; };
  return { g, t, st: t.sim.state, send, api, said, fetch, busy: () => d70._test.stateOf(g.ctx).busy };
}

test('D-70 settings: one address each, inside their object, with the display\'s ranges', () => {
  assert.deepEqual(d70.objects.map((o) => [o.key, o.size, o.params.length]), [['performance', 241, 230], ['patch', 87, 75], ['tone', 62, 52], ['rhythm', 2662, 2585], ['userset', 5, 5], ['system', 168, 8]]);
  for (const o of d70.objects) {
    const at = new Set(), keys = new Set(), { min, max } = U.limits(o.key), text = max.filter((m, i) => min[i] === 32).length;
    for (const p of o.params) {
      assert.ok(p.offset >= 0 && p.offset < o.size && !at.has(p.offset) && !keys.has(p.key), `${o.key} ${p.key}`); at.add(p.offset); keys.add(p.key); assert.ok(p.label && p.group, `${o.key} ${p.key}`);
      const all = values(p), d = o.init(); for (const v of [all[0], all.at(-1)]) { writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(d[p.offset] <= max[p.offset], `${o.key} ${p.key}`); }
    }
    assert.equal(at.size + text + U.UNUSED[o.key].length, o.size, `${o.key}: every address is a setting, a character or unused`);
    const d = o.init(); assert.deepEqual(U.clean(o.key, d), d); assert.deepEqual(U.clean(o.key, new Uint8Array(o.size).fill(127)), max); assert.equal(o.init().length, o.size);
  }
  // the lists a number picks from
  assert.equal(U.perfLabel(0), 'I-11'); assert.equal(U.perfLabel(127), 'C-88'); assert.equal(U.patchLabel(64), 'B11'); assert.equal(U.toneLabel(63), 'a88'); assert.equal(U.keyName(60), 'C4'); assert.equal(U.keyName(28), 'E1');
  assert.equal(U.ORIGINALS.length, 119); assert.equal(U.originalName(64, 0), 'A.PIANO 1'); assert.equal(U.originalName(65, 0), U.ORIGINALS[47]); assert.equal(U.originalName(66, 27), 'ORCH HIT'); assert.equal(U.originalName(66, 28), null);
  const d = N.init(), media = byKey('tone', 'media'), number = byKey('tone', 'number'); assert.equal(readParam(d, media), 64); assert.match(number.dynamic(d).options[0][1], /^1 A\.PIANO 1$/); assert.deepEqual([0, 5, 127].map((v) => { const e = Uint8Array.from(d); writeShown(e, number, v, {}); return [e[number.offset], readParam(e, number)]; }), [[0, 0], [5, 5], [127, 127]], 'the choice is the byte'); d[media.offset] = 66; assert.match(number.dynamic(d).options[27][1], /28 ORCH HIT/);
  assert.equal(U.textOf(byKey('performance', 'p0_bendDown'), 0), '-48'); assert.equal(U.textOf(byKey('system', 'tune'), 64), '0 (440.0 Hz)'); assert.equal(U.textOf(byKey('performance', 'p2_ch'), 16), 'Off'); assert.equal(U.textOf(byKey('patch', 't0_pan'), 7), '><');
  assert.equal(byKey('system', 'unit').readOnly, true); assert.equal(byKey('system', 'excl').readOnly, true);
  // names: ten characters the unit knows
  for (const o of [P, T, N]) { const e = o.nameField.set(o.init(), 'Hello <1> and more'); assert.equal(o.name(e), 'Hello <1>'); assert.equal(o.nameField.length, 10); }
  assert.equal(Y.nameField.length, 16); const s = Y.nameField[15].set(Y.init(), 'Drums'); assert.equal(Y.nameField[15].get(s), 'Drums'); assert.equal(U.getName(s, 158), 'Drums');
});

test('D-70 messages: one setting, whole objects, files', () => {
  for (const o of d70.objects) {
    const d = random(o.key), out = o.toSyx(d, ctx); assert.ok(out.length && out.every((m) => d70.isOwn(m) && m[2] === 3 && m[4] === 0x12 && m.length <= 266 && sum(m) === 0), o.key);
    const back = o.fromSyx(out), want = d.slice(); if (o.key === 'system') { want[2] = back[2]; want[3] = back[3]; } assert.deepEqual(back, want, o.key);
    for (const p of o.params.filter((_, i) => i < 240 || i % 53 === 0)) {
      const m = o.sendParam(p, 0, d, ctx); if (p.readOnly) { assert.equal(m, null); continue; }
      assert.equal(m.length, SLID.test(`${o.key}.${p.key}`) ? 2 : 1, `${o.key} ${p.key}`); assert.deepEqual(m.at(-1), m[0]); assert.equal(m[0].length, 11); const before = d.slice(); before[p.offset] ^= 1; assert.deepEqual(o.receive(m[0], before), d, `${o.key} ${p.key}`);
    }
  }
  T.target.set('3'); N.target.set('14');
  try {
    assert.deepEqual(Array.from(P.sendParam(byKey('performance', 'p4_level'), 99, Uint8Array.from({ length: 241 }, () => 99), ctx)[0]).slice(0, 9), [0xf0, 0x41, 3, 0x39, 0x12, 0, 2, 0x38, 99]);
    assert.equal(U.N3(T.toSyx(T.init(), ctx)[0].slice(5, 8)), U.liveAddr('patch', 3)); assert.equal(U.N3(N.toSyx(N.init(), ctx)[0].slice(5, 8)), U.liveAddr('tone', 14)); assert.equal(U.N3(R.toSyx(R.init(), ctx)[0].slice(5, 8)), U.MEMORY.rhythm);
    assert.equal(d70.describe(P.sendParam(byKey('performance', 'p4_level'), 99, Uint8Array.from({ length: 241 }, () => 99), ctx)[0]), 'D-70 performance being played part 5: Output Level 99 (unit number 4)');
    assert.equal(d70.describe(N.toSyx(N.init(), ctx)[0]), 'D-70 tone U-3 of part 4 (unit number 4)'); assert.match(d70.describe(d70.requests[0].bytes(ctx)), /^D-70 request: setup \(unit number 4\)$/);
    assert.equal(d70.describe(U.ACK(3)), 'D-70 acknowledge (unit number 4)'); assert.match(d70.describe(R.slots.store(1, 0, ctx, R.init())[0]), /rhythm setup, RAM card and on|rhythm setup, RAM card/);
  } finally { T.target.set('0'); N.target.set('0'); }
  // the whole setup goes around Unit Number and Exclusive Rx
  const setup = Y.sendAll.build(random('system'), ctx).map((m) => U.parse(m)); assert.deepEqual(setup.map((x) => [x.addr, x.data.length]), [[0, 2], [4, 164]]);
  const bad = Uint8Array.from(P.toSyx(P.init(), ctx)[0]); bad[20] ^= 1; assert.equal(d70.describe(bad), 'D-70 message (unit number 4)'); assert.ok(d70.skipOnSend(bad)); assert.equal(d70.recognise(bad), false);
  // messages stop at 256 values and at the end of the map
  assert.deepEqual(U.write(3, 100, new Uint8Array(600)).map((m) => [U.parse(m).addr, U.parse(m).data.length]), [[100, 256], [356, 256], [612, 88]]); assert.deepEqual(U.write(3, U.END - 2, [1, 2, 3]), []);
  assert.deepEqual(U.A3(U.END), [4, 0x55, 0x59]); assert.deepEqual(U.A3(U.MEMORY.rhythm), [0, 0x10, 0x29]); assert.deepEqual(U.A3(U.MEMORY.rhythm + U.CARD), [2, 0x33, 1]);
  assert.deepEqual(Array.from(U.ask(3, 173, 241)), [0xf0, 0x41, 3, 0x39, 0x41, 0, 1, 0x2d, 0, 1, 0x71, 0x60, 0xf7]); assert.deepEqual(Array.from(U.ACK(3)), [0xf0, 0x41, 3, 0x39, 0x43, 0xf7]);
  for (const key of Object.keys(U.MEMORY)) for (const bank of [0, 1]) { const n = U.COUNT[key] - 1; assert.deepEqual(U.where(U.placeAddr(key, bank, n) + 3), { key, live: false, bank, n, at: 3 }); }
  assert.deepEqual(U.where(U.liveAddr('tone', 19) + 61), { key: 'tone', live: true, n: 19, at: 61 }); assert.equal(U.where(U.END), null); assert.equal(U.placeAddr('tone', 1, 127) + 62, U.END);
  // the unit's own words are answered, nothing else
  assert.deepEqual(Array.from(d70.answer(Uint8Array.from([0xf0, 0x41, 9, 0x39, 0x45, 0xf7]))), [0xf0, 0x41, 9, 0x39, 0x43, 0xf7]); for (const cmd of [0x12, 0x43, 0x4e, 0x4f, 0x11]) assert.equal(d70.answer(Uint8Array.from([0xf0, 0x41, 9, 0x39, cmd, 0xf7])), null);
  assert.equal(d70.identity, false); assert.equal(d70.isRequest(U.ask(3, 0, 8)), true); assert.equal(d70.isRequest(U.ACK(3)), false);
});

// what the unit's four sliders stand for on its play, MIDI OUT, Reverb and Chorus screens (tests/roland-d70-emu.test.js runs the OS)
const SLID = /^(patch\.t\d_(level|pan|kshift|ftune|cutoff|reso|attack|release)|performance\.(z\d_(vol|xpose)|rv(Type|Time|Level|Fb)|ch(Level|Rate|Depth|Fb)))$/;
test('D-70 sliders: what they reach is sent twice, a file keeps one copy', () => {
  const where = (msgs) => msgs.map((m) => [U.parse(m).addr, U.parse(m).data.length]), again = (key) => PARAMS(key).filter((p) => SLID.test(`${key}.${p.key}`)).length;
  assert.equal(again('patch'), 32); assert.equal(again('performance'), 16); assert.equal(again('tone') + again('rhythm') + again('userset') + again('system'), 0);
  T.target.set('2');
  try {
    const d = random('patch'), live = U.liveAddr('patch', 2), out = T.sendAll.build(d, ctx); assert.deepEqual(where(out), [[live, 87], [live + 35, 52]]); assert.deepEqual(Array.from(U.parse(out[1]).data), Array.from(d.slice(35)));
    assert.deepEqual(where(T.toSyx(d, ctx)), [[live, 87]]); assert.deepEqual(T.fromSyx(out), d);
    const e = random('performance'), all = P.sendAll.build(e, ctx); assert.deepEqual(where(all), [[173, 241], [173 + 173, 11], [173 + 213, 28]]); assert.deepEqual(where(P.toSyx(e, ctx)), [[173, 241]]);
    assert.deepEqual(where(N.sendAll.build(random('tone'), ctx)).length, 1); assert.equal(where(S.sendAll.build(random('userset'), ctx)).length, 1);
    // a file's message that runs over patches: each patch's tone settings again; the memory has no sliders
    const file = U.write(9, live + 10, new Uint8Array(200).fill(5))[0], sent = d70.rewriteOnSend(file, ctx); assert.deepEqual(where(sent), [[live + 10, 200], [live + 35, 52], [live + 87 + 35, 52]]); assert.ok(sent.every((m) => m[2] === 3));
    assert.equal(d70.rewriteOnSend(U.write(9, U.placeAddr('patch', 0, 5), d)[0], ctx).length, 1);
    // the second copy comes when the slider has taken the first (9 ms with the OS; 15 ms behind is the first that stays)
    const gap = (key, k) => d70.gapAfter(obj(key).sendParam(byKey(key, k), 0, random(key), ctx)[0]);
    for (const [key, k] of [['patch', 't0_level'], ['patch', 't3_pan'], ['performance', 'z2_xpose'], ['performance', 'rvType']]) assert.ok(gap(key, k) >= 2 * 15 && gap(key, k) <= 60, `${k} ${gap(key, k)}`);
    assert.ok(gap('patch', 't0_tone') <= 20); assert.ok(gap('performance', 'p1_level') <= 20); assert.ok(gap('performance', 'chType') <= 20);
  } finally { T.target.set('0'); }
});

test('D-70 pauses: as long as the unit is busy with a message', () => {
  const gap = (addr, n) => d70.gapAfter(U.write(16, addr, new Uint8Array(n).fill(40))[0]), busy = (addr, n) => d70._test.busyMs(U.parse(U.write(16, addr, new Uint8Array(n).fill(40))[0]));
  // measured with the OS (tests/roland-d70-emu.test.js runs it): [what, address, values, the longest it was busy in ms]
  for (const [what, addr, n, ms] of [['performance played', 173, 241, 183], ['patch played', U.liveAddr('patch', 1), 87, 46], ['tone played, another original tone', U.liveAddr('tone', 5), 62, 305], ['five tones played', U.liveAddr('tone', 0), 256, 365],
    ['Original Tone of a played tone', U.liveAddr('tone', 5) + 11, 1, 238], ['setup', 4, 164, 75], ['rhythm setup, start', U.MEMORY.rhythm, 256, 282], ['rhythm setup, end', U.MEMORY.rhythm + 2304, 256, 549], ['a rhythm key', U.MEMORY.rhythm + 2 + 35 * 75, 35, 74],
    ['performances stored', U.placeAddr('performance', 0, 9), 256, 204], ['patches stored', U.placeAddr('patch', 0, 9), 256, 138], ['tones stored', U.placeAddr('tone', 1, 9), 256, 171]]) {
    assert.ok(busy(addr, n) >= ms, `${what}: ${Math.round(busy(addr, n))} of ${ms} ms`); assert.ok(gap(addr, n) >= 1.3 * ms, `${what}: pause ${gap(addr, n)} for ${ms} ms`); assert.ok(gap(addr, n) < 3 * ms + 30, `${what}: pause ${gap(addr, n)}`);
  }
  assert.ok(gap(U.liveAddr('tone', 5) + 41, 1) <= 20, 'one setting of a tone'); assert.ok(gap(U.liveAddr('performance') + 23, 1) <= 20); assert.equal(d70.gapAfter(U.ask(16, 0, 8)), 0); assert.equal(d70.gapAfter(U.ACK(16)), 0); assert.equal(d70.gapAfter([0x90, 60, 100]), 0);
});

test('D-70 pauses: data waits when a read has ended, a request does not', async () => {
  // the unit sets up its tones again when a transfer of its own ends (212 ms at most with the OS): a data message right behind is lost
  const x = open(), one = () => U.write(x.g.deviceId, U.liveAddr('tone', 0) + 20, [5])[0]; await x.fetch('system');
  let t0 = performance.now(); for (let k = 0; k < 3; k++) await x.fetch('tone'); assert.ok(performance.now() - t0 < 450, `three reads in ${Math.round(performance.now() - t0)} ms`);
  t0 = performance.now(); let r = await x.g.client.send(one()); assert.ok(r.at - t0 >= 1.4 * 212 && r.at - t0 < 420, `data ${Math.round(r.at - t0)} ms behind a read`);
  const r2 = await x.g.client.send(one()); assert.ok(r2.at - r.at < 100, 'data behind data');
  await x.fetch('tone'); t0 = performance.now(); const q = x.g.client.send(one()), f = x.fetch('tone'); assert.ok((await q).at - t0 >= 1.4 * 212, 'a read leaves the wait of data that is queued before it'); await f;
});

test('D-70 connects: finds the Unit Number, reads what is played, names the memory', async () => {
  const x = open(); x.st.mem[2] = 18;
  const d = await x.fetch('performance'); assert.equal(x.g.deviceId, 18); assert.match(x.said[0], /Unit Number 19/); assert.deepEqual(d, x.st.mem.slice(173, 173 + 241)); assert.equal(U.getName(d), 'Demo 1'); assert.ok(x.g.loadedKeys.has('system'));
  T.target.set('3'); N.target.set('13');
  try { assert.deepEqual(await x.fetch('patch'), x.st.mem.slice(U.liveAddr('patch', 3), U.liveAddr('patch', 4))); assert.deepEqual(await x.fetch('tone'), x.st.mem.slice(U.liveAddr('tone', 13), U.liveAddr('tone', 14))); } finally { T.target.set('0'); N.target.set('0'); }
  assert.deepEqual(await x.fetch('rhythm'), x.st.get('rhythm', 0, 0)); assert.deepEqual(Array.from(await x.fetch('userset')), [0, 1, 2, 3, 4]); assert.deepEqual(await x.fetch('system'), x.st.mem.slice(0, 168));
  await readBankNames(x.g, T, 0); await readBankNames(x.g, N, 0); await readBankNames(x.g, P, 0);
  assert.match(byKey('performance', 'p0_patch').dynamic(d, x.g.ctx).options[127][1], /B88 Demo I128$/); assert.match(byKey('patch', 't0_tone').dynamic(T.init(), x.g.ctx).options[1][1], /a12 A\.PIANO 2$/); assert.match(byKey('userset', 'f1').dynamic?.(S.init(), x.g.ctx)?.options?.[1]?.[1] ?? 'I-12 Demo 2', /I-12 Demo 2$/);
  assert.equal(P.slots.namesOnOpen(0), true); assert.equal(P.slots.namesOnOpen(1), false); assert.equal(S.slots.namesOnOpen(0), false);
  // the unit keeps its Unit Number and Exclusive Rx whatever a setup says
  const s = (await x.fetch('system')).slice(), other = s.slice(); other[2] = 30; other[3] = 0; other[0] = 99; x.send(Y.sendAll.build(other, x.g.ctx)); await x.g.client.drain(); s[0] = 99; assert.deepEqual(x.st.mem.slice(0, 168), s);
  // a unit that does not answer: Exclusive Rx off, or a message on its display
  x.st.mem[3] = 0; await assert.rejects(() => Y.fetch(x.api), /does not answer.*Press EXIT.*Exclusive Rx must be On/);
});

test('D-70 memory: a place read, stored and read back, played with what lies behind its numbers', async () => {
  const x = open(), c = () => x.g.ctx; await x.fetch('performance'); P.target.options(c()); // the Performance page is drawn
  for (const o of [P, T, N, S, R]) for (const [bank] of o.slots.banks) {
    const n = o.slots.count - 1, d = random(o.key, o.nameField ? 'Kept' : null), at = U.placeAddr(o.key, bank, n), before = x.st.mem.slice(U.MEMORY.rhythm);
    x.send(o.slots.store(bank, n, c(), d)); assert.equal(await o.slots.stored(x.api, bank, n, d), true, o.key); before.set(d, at - U.MEMORY.rhythm); assert.deepEqual(x.st.mem.slice(U.MEMORY.rhythm), before, `only that ${o.key}`);
    assert.deepEqual(await o.slots.fetch(x.api, bank, n), d); assert.match(o.slots.storeQuestion(bank, n, c()), bank ? /^Replace .*RAM card\? The card must be in and not protected\.$/ : /^Replace .*\? Memory Protect must be off\.$/);
  }
  // a performance: as the unit loads it when it is chosen on its panel
  for (const [bank, n] of [[0, 20], [1, 7]]) {
    const twin = d70.simulate().state; twin.mem.set(x.st.mem); twin.choose(bank, n); await P.slots.play(x.api, bank, n); await x.g.client.drain();
    assert.deepEqual(x.st.mem.slice(173, U.MEMORY.rhythm), twin.mem.slice(173, U.MEMORY.rhythm), `performance ${n} of memory ${bank}`); assert.equal(d70._test.stateOf(c()).bank, bank); assert.equal(P.target.value(), String(bank));
    assert.deepEqual(x.g.objectData.performance, twin.mem.slice(173, 414)); assert.ok(!x.g.loadedKeys.has('patch') && !x.g.loadedKeys.has('tone'));
  }
  // a part's patch by its number: the patch and its four tones come from the memory the performance was chosen from (the card now)
  const p = byKey('performance', 'p2_patch'), d = x.g.objectData.performance.slice(); d[p.offset] = 99; x.send(P.sendParam(p, 99, d, c())); await x.busy(); await x.g.client.drain();
  assert.equal(x.st.mem[173 + p.offset], 99); assert.deepEqual(x.st.mem.slice(U.liveAddr('patch', 2), U.liveAddr('patch', 3)), x.st.get('patch', 1, 99)); for (let k = 0; k < 4; k++) assert.deepEqual(x.st.mem.slice(U.liveAddr('tone', 8 + k), U.liveAddr('tone', 9 + k)), x.st.get('tone', 1, (99 + k) % 128));
  assert.equal(U.getName(x.st.get('patch', 1, 99)), 'Demo C100');
  // a tone of the patch of part 2 by its number; the memory chosen on the Performance page
  P.target.set('0'); T.target.set('1');
  try {
    const q = byKey('patch', 't3_tone'), e = (await x.fetch('patch')).slice(); e[q.offset] = 50; x.send(T.sendParam(q, 50, e, c())); await x.busy(); await x.g.client.drain();
    assert.deepEqual(x.st.mem.slice(U.liveAddr('tone', 7), U.liveAddr('tone', 8)), x.st.get('tone', 0, 50)); assert.equal(x.st.mem[U.liveAddr('patch', 1) + q.offset], 50);
    // a stored patch and a stored tone onto the part and the place the pages show
    await T.slots.play(x.api, 0, 70); await x.g.client.drain(); assert.deepEqual(x.st.mem.slice(U.liveAddr('patch', 1), U.liveAddr('patch', 2)), x.st.get('patch', 0, 70)); for (let k = 0; k < 4; k++) assert.deepEqual(x.st.mem.slice(U.liveAddr('tone', 4 + k), U.liveAddr('tone', 5 + k)), x.st.get('tone', 0, 70 + k));
    N.target.set('6'); await N.slots.play(x.api, 1, 3); await x.g.client.drain(); assert.deepEqual(x.st.mem.slice(U.liveAddr('tone', 6), U.liveAddr('tone', 7)), x.st.get('tone', 1, 3));
    await S.slots.play(x.api, 1, 4); await x.g.client.drain(); assert.deepEqual(Array.from(x.st.mem.slice(168, 173)), Array.from(x.st.get('userset', 1, 4)));
  } finally { T.target.set('0'); N.target.set('0'); }
  // no card: the unit refuses, the number's sound is not loaded and the editor says so
  x.st.noCard = true; x.t.sim.state.noCard = true; await assert.rejects(() => P.slots.fetch(x.api, 1, 0), /RAM card does not answer/);
  P.target.set('1'); const said = x.said.length; x.send(P.sendParam(p, 5, d, c())); await x.busy(); assert.match(String(x.said[said]), /RAM card does not answer.*The number was set, its sound was not loaded/); P.target.set('0');
  // Memory Protect on: the store is not there
  x.t.sim.state.noCard = false; x.t.sim.state.protect = true; const kept = random('tone', 'Lost'); x.send(N.slots.store(0, 0, c(), kept)); assert.equal(await N.slots.stored(x.api, 0, 0, kept), false);
});

test('D-70 files: a whole dump as its items, sent to another unit', async () => {
  const x = open(), c = x.g.ctx; await x.fetch('system');
  const steps = fullDumpSteps(d70); assert.deepEqual(steps.map((s) => [s.label, s.group ?? '', !!s.optional]).slice(0, 8), [['Setup and channel names', '', false], ['Being played', '', false], ['Rhythm setup, internal', '', false], ['User sets, internal', '', false], ['Performances, internal', '', false], ['Patches, internal', '', false], ['Tones, internal', '', false], ['Rhythm setup, RAM card', 'RAM card', true]]);
  const r = await runFullDump({ transport: x.t, client: x.g.client, ctx: c }, steps), msgs = r.messages.filter((m) => m[4] === 0x42);
  assert.deepEqual(r.results.map((y) => y.messages.filter((m) => m[4] === 0x42).length), [1, 8, 11, 1, 61, 44, 31, 11, 1, 61, 44, 31]);
  const items = d70.libraryItems(msgs); assert.equal(items.length, 1 + 27 + 2 * 331); assert.ok(items.every((i) => i.object && i.msgs.every((m) => m[4] === 0x12)));
  assert.deepEqual([items[0].label, items[1].label, items[2].label, items[28].label, items[29].label, items[39].label, items.at(-1).label], ['Setup', 'User set in use', 'Performance being played', 'Rhythm setup', 'User set I-1', 'Performance I-11', 'Tone b88, RAM card']);
  assert.equal(items.find((i) => i.label === 'Performance C-12').name, 'Demo 66'); assert.equal(items.filter((i) => i.object === 'tone').length, 20 + 256);
  assert.match(d70.sendQuestion(msgs), /^This replaces the rhythm setup, 20 user sets, 128 performances, 256 patches, 256 tones in the memory of the D-70\. Memory Protect must be off\.$/); assert.equal(d70.sendQuestion(items[40].msgs), null); assert.equal(d70.sendQuestion(items[5].msgs), null);
  // into a unit with another Unit Number and other sounds: its two panel settings stay
  const y = d70.simulate(), to = { deviceId: 7 }; y.state.mem.fill(0); y.state.mem[2] = 7; y.state.mem[3] = 1;
  for (const m of msgs) { assert.equal(d70.skipOnSend(m), null); for (const z of d70.rewriteOnSend(m, to)) { assert.equal(z[2], 7); assert.equal(z[4], 0x12); y.handle(z); } }
  const want = x.st.mem.slice(); want[2] = 7; assert.deepEqual(y.state.mem, want);
  // words of the transfer and requests are left out of a send
  for (const m of [U.ask(16, 0, 8), U.ACK(16), Uint8Array.from([0xf0, 0x41, 16, 0x39, 0x45, 0xf7]), Uint8Array.from([0xf0, 0x41, 16, 0x39, 0x40, 0, 1, 0x28, 0, 0x0f, 1, 0x47, 0xf7])]) { assert.ok(d70.skipOnSend(m)); assert.equal(d70.rewriteOnSend(m, to), null); }
  assert.equal(d70.skipOnSend(Uint8Array.from([0xf0, 0x43, 0, 0, 0xf7])), null, 'another maker\'s message is not ours to judge');
  // half an object stays a message of its own
  assert.equal(d70.libraryItems([U.write(16, U.placeAddr('tone', 0, 4), new Uint8Array(40).fill(65))[0]]).at(-1).key, 'other');
});

test('D-70 translator: exact between D-70 sounds, the nearest original tone for others', () => {
  for (const o of [P, T, N, R]) { const d = random(o.key, o.nameField ? 'Same' : null); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d, o.key); assert.equal(typeof o.sendAll.memory, 'boolean'); }
  assert.deepEqual([P, T, N, R].map((o) => o.sendAll.memory), [false, false, false, true]);
  const t = N.fromCommon({ model: 1, kind: 'patch', name: 'Warm Rhodes Keys', osc: [{ on: true, wave: 'saw', coarse: -12 }, { on: true, wave: 'square' }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.25 }, amp: { level: 1, env: { attack: 1, decay: 0.5, sustain: 0, release: 0 } }, lfo: [{ wave: 'square', rate: 1 }] }, N.init());
  assert.equal(U.originalName(t.data[10], t.data[11]), 'SYN.SAW 1'); assert.equal(U.getName(t.data), 'Warm Rhode'); assert.deepEqual(['coarse', 'filter', 'cutoff', 'reso', 'level', 'aT1', 'aL3', 'aT4', 'lfoWave', 'lfoRate'].map((k) => readParam(t.data, byKey('tone', k))), [-12, 0, 64, 32, 127, 127, 0, 0, 2, 127]);
  assert.ok(t.report.dropped.some((x) => /Further oscillators/.test(x))); assert.deepEqual(U.clean('tone', t.data), t.data);
  const piano = N.fromCommon({ model: 1, kind: 'patch', name: 'Grand', osc: [{ on: true, wave: 'rom:Concert Piano' }] }, N.init()); assert.match(U.originalName(piano.data[10], piano.data[11]), /PIANO/); assert.equal(piano.choices.length, 1);
  const chosen = piano.data.slice(); piano.choices[0].apply(chosen, U.ORIGINALS.indexOf('ORCH HIT'), N.init()); assert.equal(U.originalName(chosen[10], chosen[11]), 'ORCH HIT');
  const kit = R.toCommon(random('rhythm')); delete kit.extra; const back = R.fromCommon(kit, R.init()).data; assert.deepEqual(R.toCommon(back).notes.map((n) => n.note), kit.notes.map((n) => n.note)); assert.deepEqual(U.clean('rhythm', back), back);
  const perf = P.toCommon(random('performance', 'Multi')); delete perf.extra; const p = P.fromCommon(perf, P.init()); assert.equal(U.getName(p.data), 'Multi'); assert.deepEqual(U.clean('performance', p.data), p.data);
  for (const k of [0, 1, 2, 3, 4]) { const want = perf.parts[k]; assert.equal(readParam(p.data, byKey('performance', `p${k}_ch`)), want.on ? want.channel : 16, `part ${k + 1}`); }
  const layer = T.toCommon(random('patch', 'Layer')); delete layer.extra; const q = T.fromCommon(layer, T.init()); assert.deepEqual(U.clean('patch', q.data), q.data); assert.equal(q.report.approximated.length, 4);
  assert.equal(S.toCommon, undefined); assert.equal(Y.toCommon, undefined); assert.equal(S.mainlib, false); assert.equal(Y.mainlib, false);
});
