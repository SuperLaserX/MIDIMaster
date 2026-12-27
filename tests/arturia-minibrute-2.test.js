// Arturia MiniBrute 2 and 2S: messages, sequence and settings pages, the demo unit, and all of it against their own program 1.0.18 run in
// tools/arturia/minibrute2_emu.py (that part skips without the program or the emulator; both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import key2 from '../js/devices/defs/arturia-minibrute-2.js';
import pad2 from '../js/devices/defs/arturia-minibrute-2s.js';
import * as X from '../js/devices/defs/arturia-minibrute2-codec.js';
import * as V from '../js/devices/defs/arturia-minibrute2-params.js';
import * as R from '../js/devices/defs/arturia-minibrute2-groove.js';
import { simulate } from '../js/devices/defs/arturia-minibrute2-sim.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import { rng } from '../js/devices/generic/generator.js';

const DEFS = [['2', key2], ['2S', pad2]], eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : [])), obj = (def, key) => def.objects.find((o) => o.key === key);
const random = rng(77), noise = (types) => { const d = Uint8Array.from({ length: X.SEQUENCE }, (_x, i) => Math.floor(random() * (i === 0 ? 93 : 128))); for (let t = 1; t < 3; t++) { d[X.trackAt('type', t)] = types?.[t - 1] ?? Math.floor(random() * 6); for (const w of ['division', 'direction', 'scale', 'volts', 'wave']) d[X.trackAt(w, t)] &= 3; } for (const p of ['on0', 'on1', 'on2']) for (let i = 0; i < 64; i++) d[X.stepAt(p, i)] &= 1; return X.cleanSequence(d); };

function device(def, { link = 'usb', confirm = async () => true } = {}) {
  const m = def._test.m, sim = simulate(m), sent = [], said = [], asked = [], port = link === 'usb' ? `Arturia ${m.name}` : 'UM-ONE', l = def.link({ input: port, output: port });
  const g = {
    objectData: {}, loadedKeys: new Set(), can: (n) => [].concat(n ?? []).every((x) => l.can.includes(x)), cannot: (n) => `needs ${n}`, emit() {}, setBusy() {}, connected: true, link: l,
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); },
    client: { request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(Uint8Array.from(b))) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error('No reply'); } },
  };
  g.ctx = { deviceId: 0, channel: 0, data: g.objectData, loaded: g.loadedKeys, link: l };
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), setData: (d) => g.setObjectData('pattern', d) };
  return { sim, g, api, sent, said, asked, st: def._test.stateOf(g) };
}

test('MiniBrute 2: a sequence as messages, and what is never sent', () => {
  assert.equal(X.PIECES.length, 57); assert.equal(new Set(X.PIECES.map((p) => `${p.param}:${p.idx}`)).size, 57);
  const d = noise(), msgs = X.storeMessages(2, 15, d); assert.equal(msgs.length, 60); assert.ok(msgs.every((m) => m.length < 40 && m.slice(1, -1).every((b) => b < 128)));
  const [x, ...more] = X.sequencesOf(msgs); assert.deepEqual([x.bank, x.index, x.used, x.missing, more.length], [2, 15, true, 0, 0]); eq(x.data, d); eq(X.cleanSequence(d), d); eq(X.cleanSequence(X.initSequence()), X.initSequence());
  eq(X.askPiece(X.PIECES[13], 0, 0), [0xf0, 0, 0x20, 0x6b, 0x7f, 0x42, 0x0b, 0, 0x6c, 3, 0x4c, 1, 0, 1, 16, 0xf7]); eq(X.selectBank(1), [0xf0, 0, 0x20, 0x6b, 0x7f, 0x42, 0x0b, 0, 0x5f, 0, 0x4d, 1, 0xf7]);
  for (const def of [key2, pad2]) {
    for (const b of [[2, 0, 0x0f, 1], [2, 0, 0x10, 1], [2, 0, 0x4e, 1], [2, 0, 0x50, 1], [2, 0, 0x7d, 1], [2, 0, 0x41, 0x7d, 1], [4, 0, 0x6d, 1], [0x26, 0]]) assert.ok(def.skipOnSend(Uint8Array.from(X.message(...b))), `${b}`);
    for (const m of [...msgs, X.setSetting(6, 3)]) assert.equal(def.skipOnSend(m), null);
    assert.ok(msgs.every((m) => def.awaitOnSend(m))); assert.ok(def.awaitOnSend(msgs[0]).timeout > 5000);
  }
  // the first message selects the bank, the last one leaves it
  assert.deepEqual([X.bankOf(msgs[0]), X.bankOf(msgs[59]), X.bankOf(msgs[1])], [2, 0, null]);
});

test('MiniBrute 2: every value reads back and touches no other; every byte has one', () => {
  for (const [name, def] of DEFS) for (const o of def.objects) {
    const used = new Set(), keys = new Set(), wide = /^(length|type\d)$/;
    for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), p0.key); keys.add(p0.key); assert.ok(p0.help, p0.key); assert.ok(o.layout.some((l) => l.group === p0.group), p0.group);
      const d0 = o.init(), p = { ...p0, ...p0.dynamic?.(d0) }, { min, max } = paramRange(p);
      for (const v of new Set([min, max, p.options ? p.options[0][0] : Math.round((min + max) / 2)])) {
        const d = o.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key);
        d.forEach((b, i) => { if (b !== d0[i]) { used.add(i); assert.ok(wide.test(p.key) || (i >= p.offset && i < p.offset + (p.size ?? 1)), p.key); } });
      }
    }
    if (o.key === 'system') { assert.equal(used.size, o.params.length); continue; }
    const without = Array.from({ length: X.SEQUENCE }, (_x, i) => i).filter((i) => !used.has(i)), fixed = [X.trackAt('type', 0), X.trackAt('volts', 0), X.trackAt('wave', 0)];
    assert.deepEqual(without, (name === '2S' ? [X.P.gateLength, ...fixed] : [0, 1, ...fixed, ...[0, 1, 2].map((t) => X.trackAt('division', t))]).sort((a, b) => a - b));
    for (const [t, rests] of [[0, ['', 'note', name === '2S' ? 'gate' : 'tie', 'slide', 'repeat']], [1, ['', 'value', 'second']], [2, ['', 'value', 'second']]]) { const group = `${V.trackNames(def._test.m)[t]} steps`; assert.deepEqual(findStepLanes(o.params.filter((p) => p.group === group), group, true).lanes.map((l) => l.rest), rests); }
  }
  const type = obj(pad2, 'pattern').params.find((p) => p.key === 'type1'), d = X.initSequence(); writeParam(d, type, 0); assert.equal(d[X.stepAt('value1', 9)], 96, 'inside the range of notes'); assert.equal(V.titleOf(pad2._test.m)(d), 'Empty');
  const value = obj(pad2, 'pattern').params.find((p) => p.key === 't1.value0'), text = (n, v) => { writeParam(d, type, n); return formatParam({ ...value, ...value.dynamic(d) }, v); };
  assert.deepEqual([text(0, 60), text(1, 100), text(1, 40), text(3, 7), text(5, 0), text(5, 100), text(5, 101), text(5, 104), text(5, 109)], ['C3', 'tied', '40%', '7%', 'hold', '100', '8 bars', '1 bar', '1/32']);
});

test('MiniBrute 2: a sequence on the grid and back', () => {
  for (const [, def] of DEFS) {
    const m = def._test.m;
    for (let n = 0; n < 30; n++) {
      const d = noise([2, n % 6]); for (let i = 0; i < 64; i++) { const v = X.stepAt('value1', i); if (!d[v]) d[v] = 1; if (!m.s && !d[X.stepAt('on0', i)]) d[X.stepAt('gate', i)] = 50; }
      const p = R.sequenceModel(m, d); assert.equal(p.length, V.lengthOf(d) * 2); assert.ok(Number.isInteger(p.ppq)); eq(R.sequenceBytes(m, p, d), d);
    }
    const d = X.initSequence(), p = R.sequenceModel(m, d); p.events.push({ part: 'seq', tick: 6, note: 50, vel: 77, gate: 2 }, { part: 'seq', tick: 8, note: 40, vel: 9, gate: 2 }, { part: 'seq', tick: 8, note: 110, vel: 200, gate: 2, slide: 20, repeat: 3, tie: 1, length: 100 }); p.length = 40; p.tempo = 100.25;
    const r = R.sequenceBytes(m, p, d), at = (i) => ['on0', 'note', 'gate', 'slide', 'repeat', 'on1', 'value1'].map((k) => r[X.stepAt(k, i)]); assert.deepEqual([at(3), at(4), at(5)], [[1, 50, 50, 0, 1, 1, 77], [1, 96, 100, 20, 3, 1, 127], [0, 60, 50, 0, 1, 0, 100]]);
    assert.deepEqual([0, 1, 2].map((t) => V.lengthOf(r, t)), [20, 20, 20]); assert.equal(V.tempoOf(r), m.s ? 100.25 : 120);
    const short = R.sequenceBytes(m, { ...R.sequenceModel(m, r), length: 8 }, r); assert.equal(short[X.stepAt('on0', 4)], 1, 'a step after the last one stays');
    const lfo = X.initSequence(); lfo[X.trackAt('type', 1)] = 5; lfo[X.trackAt('length', 1)] = 7; const kept = R.sequenceBytes(m, p, lfo); assert.equal(kept[X.stepAt('on1', 3)], 0, 'a track of another type is not switched on'); assert.equal(V.lengthOf(kept, 1), 7);
  }
});

test('MiniBrute 2: reading, changes on both pages, storing and its check', async () => {
  for (const [name, def] of DEFS) {
    const T = def._test, { g, api, sim, st, sent, asked } = device(def), pat = obj(def, 'pattern'), P = def.groove.patterns;
    const first = await pat.fetch(api); g.setObjectData('pattern', first); eq(first, sim.stored(0)); assert.equal(sent.length, 58);
    assert.equal(P.open(api, 0, 7), null); const m = P.open(api, 0, 0); m.events.push({ part: 'seq', tick: 2, note: 52, vel: 100, gate: 2 }); P.keep(api, 0, 0, m); assert.equal(g.objectData.pattern[X.stepAt('note', 1)], 52, 'the other page has it');
    const p = pat.params.find((x) => x.key === 'swing'), d = Uint8Array.from(g.objectData.pattern); writeParam(d, p, 60); assert.equal(pat.sendParam(p, 60, d, g.ctx), null);
    const other = Uint8Array.from(sim.stored(1)); await P.read(api, 0, 1); assert.deepEqual(T.pending(api).map((x) => x.label), [name === '2' ? 'Sequence 1' : 'Bank A, pattern 1']);
    if (name === '2S') { P.keep(api, 3, 15, R.sequenceModel(T.m, d)); assert.equal(T.pending(api).length, 2); }
    assert.deepEqual(await T.sendChanges(api), []); assert.match(asked[0][1], /20 s/); assert.equal(T.pending(api).length, 0); sim.leave(); eq(sim.stored(0), d); eq(sim.stored(1), other, 'its neighbour stays'); assert.equal(sim.state.bank, 0);
    if (name === '2S') eq(sim.stored(63).slice(X.P.steps), d.slice(X.P.steps));
    R.keep(st, 0, X.initSequence()); T.pending(api)[0].undo(); assert.equal(T.pending(api).length, 0); eq(st.sequences.get(0).data, d);
    // Store on the page itself; two at once from two places
    const b = T.m.banks - 1; for (const x of pat.slots.store(b, 6, g.ctx, d)) sim.handle(x); eq(sim.stored(b * 16 + 6), d); assert.equal(await pat.slots.stored(api, b, 6, d), true); assert.equal(st.place, b * 16 + 6); assert.equal(await pat.slots.stored(api, b, 7, d), false);
    await Promise.all([T.storeAndCheck(g, [[4, d]]), T.readSequence(g, b, 1), T.readSettings(g)]); eq(sim.stored(4), d); eq(sim.stored(1), other);
    const no = device(def, { confirm: async () => false }); P.keep(no.api, 0, 0, R.sequenceModel(T.m, d)); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.sent.length, 0); assert.match(T.pending(no.api)[0].detail, /not read before/);
    const din = device(def, { link: 'din' }); await assert.rejects(pat.fetch(din.api), /patterns/); assert.equal(din.sent.length, 0);
    const lost = device(def), handle = lost.sim.handle; lost.sim.handle = (raw) => { const x = X.pieceOf(raw); if (x?.piece.param === 0x64) return [X.message(0x1c, 0)]; return handle(raw); }; P.keep(lost.api, 0, 5, { ...R.sequenceModel(T.m, d) }); writeParam(lost.st.sequences.get(5).data, p, 70);
    assert.match((await T.sendChanges(lost.api))[0], /Not kept/); assert.equal(T.pending(lost.api).length, 1);
  }
});

test('MiniBrute 2: settings, notes, files, the complete dump', async () => {
  for (const [name, def] of DEFS) {
    const T = def._test, { api, g, sim } = device(def), o = obj(def, 'system'), d = await o.fetch(api), n = T.m.banks * T.m.count; g.setObjectData('system', d); eq(d, sim.state.settings);
    for (const p of o.params) { const v = p.options ? p.options.at(-1)[0] : p.max; writeParam(d, p, v); sim.handle(o.sendParam(p, v, d, g.ctx)); assert.equal(readParam(sim.state.settings, p), v, p.key); }
    assert.equal(def.groove.audition(null, 60, 100, { loaded: new Set(), data: {} })[0][0], 0x90); d[V.S.input] = 0x41; d[V.S.channel] = 4; o.sendAll.build(d).forEach((m) => sim.handle(m)); g.setObjectData('system', d); assert.deepEqual(def.groove.audition(null, 36, 100, g.ctx)[0], [0x94, 36, 100]); d[V.S.input] = 6; g.setObjectData('system', d); assert.equal(T.channelOf(g.ctx), 6); d[V.S.input] = 0x41;
    const steps = fullDumpSteps(def), msgs = []; assert.equal(steps.length, T.m.banks + n * 58 + o.params.length);
    for (const s of steps) { const r = sim.handle(Uint8Array.from(s.bytes)); assert.equal(r.filter((m) => s.accept(Uint8Array.from(m))).length, 1); assert.ok(def.isRequest(s.bytes)); assert.ok(!/undefined/.test(def.describe(s.bytes))); msgs.push(...r.map((m) => Uint8Array.from(m))); }
    // only used sequences are in the list; the whole dump sent back restores them
    const items = def.libraryItems(msgs); assert.equal(items.length, 4); eq(items[1].data, X.cleanSequence(sim.stored(1))); assert.equal(items[1].label, name === '2' ? 'Sequence 2' : 'Bank A, pattern 2'); assert.equal(items[3].object, 'system'); eq(items[3].data, d); assert.match(def.sendQuestion(msgs).text, new RegExp(`${n} .*and settings`));
    const back = device(def).sim; back.state.stored.clear(); back.state.slots.forEach((x) => { x.used = false; x.data = X.initSequence(); }); for (const m of msgs) if (!def.skipOnSend(m)) back.handle(m); back.leave(); assert.deepEqual([...back.state.stored.keys()], [0, 1, 2]); eq(back.stored(2), X.cleanSequence(sim.stored(2)));
    const cut = items[1].msgs.slice(0, 20); assert.match(def.libraryItems(cut)[0].label, /incomplete/); assert.match(def.sendQuestion(cut).text, /incomplete/); assert.equal(X.bankOf(def.libraryItems(cut)[0].msgs[0]), 0);
    for (const m of msgs.slice(0, 200)) { assert.ok(def.isOwn(m)); assert.ok(!/undefined/.test(def.describe(m))); }
    const pat = obj(def, 'pattern'), x = noise(), r = pat.fromCommon(pat.toCommon(x), pat.init()); eq(r.data, x); eq(pat.fromSyx(pat.toSyx(x)), x); assert.equal(pat.fromCommon({ kind: 'rhythm', extra: { family: 'x' } }, pat.init()).report.dropped.length, 1); eq(o.fromSyx(o.toSyx(d)), d);
    assert.equal(def.identity(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0]), true);
  }
  // the USB name tells the two apart
  const at = (def, port) => def.link({ input: port, output: port }).key;
  assert.deepEqual(['Arturia MiniBrute 2', 'Arturia MiniBrute 2S'].flatMap((p) => [at(key2, p), at(pad2, p)]), ['usb', 'din', 'din', 'usb']);
  const x = noise(), to2 = obj(key2, 'pattern').fromCommon(obj(pad2, 'pattern').toCommon(x), X.initSequence()); eq(to2.data, x); assert.match(to2.report.dropped[0], /tempo/); assert.equal(obj(pad2, 'pattern').fromCommon(obj(key2, 'pattern').toCommon(x), X.initSequence()).report.dropped.length, 0);
});

const TOOL_AT = 'tools/arturia/minibrute2_check.py', ROOTS = ['', '../../../../'], find = (f) => ROOTS.map((r) => r + f).find((x) => fs.existsSync(x));
const BIN = find('re/other/ab/minibrute2/mb2.bin'), TOOL = find(TOOL_AT);
const opt = { skip: !(BIN && TOOL && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) };
function run(cases) {
  const r = spawnSync('python', ['-I', TOOL, BIN], { input: JSON.stringify(cases, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v)), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-1500)); return JSON.parse(r.stdout);
}
const send = (msgs) => msgs.map((m) => ['send', m]), read = (b, i) => send([X.selectBank(b), ...X.PIECES.map((p) => X.askPiece(p, b, i))]);
/** The sequence in a run of answers. */
const sequence = (steps, at) => { const [x] = X.sequencesOf(steps.slice(at + 1, at + 58).flat().map((m) => Uint8Array.from(m))); assert.equal(x.missing, 0); return x.data; };

test('MiniBrute 2 1.0.18: sequences, an empty unit, stored and kept without power', opt, () => {
  const places = [[0, 0], [3, 15], [1, 7], [0, 1]], data = places.map(() => noise());
  const [r] = run([{ model: '2S', steps: [...read(2, 9), ...places.flatMap(([b, i], n) => send(X.storeMessages(b, i, data[n]))), ['restart'], ...places.flatMap(([b, i]) => read(b, i)), ...read(2, 9), ['settings']] }]);
  eq(sequence(r, 0), X.initSequence(), 'its own empty sequence'); let at = 58;
  for (const _p of places) { for (const a of r.slice(at, at + 60)) assert.ok(a.some((m) => X.isAck(Uint8Array.from(m)))); at += 60; }
  at += 1; places.forEach(([b, i], n) => { eq(sequence(r, at), data[n], `${b} ${i}`); at += 58; }); eq(sequence(r, at), X.initSequence(), 'another one stays empty');
  const own = V.initSettings(), now = r[at + 58]; for (const p of [...obj(key2, 'system').params, ...obj(pad2, 'system').params]) assert.equal(now[p.offset], own[p.offset], `${p.key} of a new unit`);
});

test('MiniBrute 2 1.0.18: the demo unit answers the same, its one bank included; other headers do nothing', opt, () => {
  const d = noise(), e = noise(), one = X.PIECES.map((p) => X.askPiece(p, 0, 5)), wrong = [...X.sequenceMessages(0, 5, e).slice(8, 10), one[8]].flatMap((m) => [1, 2, 3, 4, 5].map((k) => m.map((b, i) => (i === k ? b ^ 1 : b))));
  const list = [...X.storeMessages(0, 5, d), X.selectBank(0), ...one.slice(0, 20), ...wrong, ...one.slice(0, 12), ...X.sequenceMessages(0, 6, e).slice(0, -1), X.askUsed(0, 5), X.askUsed(0, 6), X.selectBank(1), ...one.slice(0, 14), X.selectBank(0), ...one.slice(20, 40), ...X.PIECES.slice(0, 20).map((p) => X.askPiece(p, 0, 6)),
    X.askSetting(0x22), X.setSetting(0x22, 4), X.askSetting(0x22), [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]];
  const got = run([{ model: '2', steps: send(list) }, { model: '2S', steps: send(list) }]);
  DEFS.forEach(([, def], k) => { const sim = simulate(def._test.m); sim.state.stored.clear(); sim.state.slots.forEach((x) => { x.used = false; x.data = X.initSequence(); }); list.forEach((m, n) => assert.deepEqual(got[k][n], sim.handle(Uint8Array.from(m)).map((x) => Array.from(x)), `message ${n}: ${m.map((b) => b.toString(16)).join(' ')}`)); });
});

test('MiniBrute 2 1.0.18: every setting is taken and kept', opt, () => {
  const cases = DEFS.map(([model, def]) => { const params = obj(def, 'system').params, all = params.flatMap((p) => (p.options ? p.options.map(([v]) => v) : [p.min, p.max]).map((v) => [p, v])); return { params, all, model, steps: [...all.flatMap(([p, v]) => [['send', X.setSetting(p.offset, v)], ['settings'], ['send', X.askSetting(p.offset)]]), ['skip', 10500], ['restart'], ['settings']] }; });
  run(cases.map(({ model, steps }) => ({ model, steps }))).forEach((r, k) => {
    const { params, all } = cases[k]; all.forEach(([p, v], n) => { assert.equal(r[3 * n + 1][p.offset], v, p.key); assert.deepEqual(X.settingOf(Uint8Array.from(r[3 * n + 2][0])), [p.offset, v]); });
    for (const p of params) assert.equal(r.at(-1)[p.offset], all.filter(([x]) => x === p).at(-1)[1], p.key);
  });
});

test('MiniBrute 2 1.0.18: it plays what the page shows', opt, () => {
  // the emulated 2S has pattern 10 selected (its pads read as pressed), the MiniBrute 2 sequence 1
  const make = (m, change) => { const d = X.initSequence(), p = R.sequenceModel(m, d); p.events = [[0, 60, 10], [1, 61, 11], [3, 66, 12, { tie: 1, length: 100 }], [4, 67, 13, { repeat: 2 }]].map(([i, note, vel, more]) => ({ part: 'seq', tick: i * 2, note, vel, gate: 2, ...more })); p.length = 12; const r = R.sequenceBytes(m, p, d); change?.(r); return r; };
  const changes = [null, (d) => { d[X.trackAt('direction', 0)] = 1; }, (d) => { d[X.trackAt('scale', 0)] = 1; d[X.trackAt('root', 0)] = 60; }];
  const cases = DEFS.flatMap(([model, def]) => changes.map((c) => ({ model, steps: [...send([...X.storeMessages(0, model === '2' ? 0 : 9, make(def._test.m, c)), X.selectBank(0)]), ['skip', 20500], ['play', 740]] })));
  const out = run(cases).map((r) => r.at(-1).filter(([, m]) => (m[0] & 0xf0) === 0x90).map(([t, m]) => [t, m[1], m[2]]));
  [120, 80].forEach((w, k) => { // 1/16; the emulated 2S has 1/16T
    const at = (l) => l.filter(([t]) => t <= 5 * w); const [fwd, rev, scale] = out.slice(3 * k, 3 * k + 3);
    assert.deepEqual(at(fwd).slice(0, 5), [[0, 60, 10], [w, 61, 11], [3 * w, 66, 12], [4 * w, 67, 13], [4.5 * w, 67, 13]]);
    assert.deepEqual(at(rev).map(([t, n]) => [t / w, n]), [[1, 67], [1.5, 67], [2, 66], [4, 61], [5, 60]]);
    assert.deepEqual(at(scale).map(([, n]) => n), [60, 60, 65, 67, 67]);
  });
});
