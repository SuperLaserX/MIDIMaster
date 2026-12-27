// Arturia DrumBrute: messages, pattern and settings pages, the demo unit, and all of it against the unit's own program 1.2.1 run in
// tools/arturia/drumbrute_emu.py (that part skips without the program or the emulator; both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import def from '../js/devices/defs/arturia-drumbrute.js';
import * as X from '../js/devices/defs/arturia-drumbrute-codec.js';
import * as V from '../js/devices/defs/arturia-drumbrute-params.js';
import * as R from '../js/devices/defs/arturia-drumbrute-groove.js';
import { simulate } from '../js/devices/defs/arturia-drumbrute-sim.js';
import { readParam, writeParam, paramRange, formatParam, parseParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';
import { rng } from '../js/devices/generic/generator.js';

const T = def._test, eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : [])), obj = (key) => def.objects.find((o) => o.key === key);
const random = rng(52), noise = () => X.cleanPattern(Uint8Array.from({ length: X.PATTERN }, (_x, i) => Math.floor(random() * (i === 0 ? 118 : i < X.P.steps ? 110 : i < X.stepAt('velocity', 0, 0) ? 2 : i < X.stepAt('repeat', 0, 0) ? 128 : i < X.stepAt('shift', 0, 0) ? 5 : 101))));

function device({ link = 'usb', confirm = async () => true } = {}) {
  const sim = simulate(), sent = [], said = [], asked = [], port = link === 'usb' ? 'Arturia DrumBrute' : 'UM-ONE', l = def.link({ input: port, output: port });
  const g = {
    objectData: {}, loadedKeys: new Set(), can: (n) => [].concat(n ?? []).every((x) => l.can.includes(x)), cannot: (n) => `needs ${n}`, emit() {}, setBusy() {}, connected: true, link: l,
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); },
    client: { request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(Uint8Array.from(b))) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error('No reply'); } },
  };
  g.ctx = { deviceId: 0, channel: 0, data: g.objectData, loaded: g.loadedKeys, link: l };
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), setData: (d) => g.setObjectData('pattern', d) };
  return { sim, g, api, sent, said, asked, st: T.stateOf(g) };
}

test('DrumBrute: a pattern as messages, and what is never sent', () => {
  assert.equal(X.PIECES.length, 80); assert.equal(new Set(X.PIECES.map((p) => `${p.param}:${p.idx}`)).size, 80);
  const d = noise(), msgs = X.storeMessages(2, 15, d); assert.equal(msgs.length, 82); assert.ok(msgs.every((m) => m.length < 100 && m.slice(1, -1).every((b) => b < 128)));
  const [x, ...more] = X.patternsOf(msgs); assert.deepEqual([x.bank, x.index, x.missing, more.length], [2, 15, 0, 0]); eq(x.data, d); eq(X.cleanPattern(d), d); eq(X.cleanPattern(X.initPattern()), X.initPattern());
  eq(X.askSetting(6), [0xf0, 0, 0x20, 0x6b, 0x7f, 0x42, 1, 0, 0x41, 6, 0xf7]); eq(X.setSetting(6, 3), [0xf0, 0, 0x20, 0x6b, 0x7f, 0x42, 2, 0, 0x41, 6, 3, 0xf7]);
  for (const p of [0x10, 0x70, 0x71, 0x72, 0x7d]) assert.ok(def.skipOnSend(X.message(2, 0, p, 1, 0)), `${p}`);
  for (const m of [...msgs, X.setSetting(6, 3)]) assert.equal(def.skipOnSend(m), null);
  // a store's answers are waited for, in the right order: asked for, written whole, renewed
  assert.ok(X.isRequest(msgs[0]) && X.isRenew(msgs[81])); assert.ok(msgs.slice(1).every((m) => def.awaitOnSend(m))); assert.ok(def.gapAfter(msgs[81]) > 500); assert.ok(def.gapAfter(X.setSetting(6, 3)) >= 100);
});

test('DrumBrute: every value reads back and touches no other; every byte has one', () => {
  for (const o of def.objects) {
    const used = new Set(), keys = new Set();
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), p.key); keys.add(p.key); assert.ok(p.help, p.key); assert.ok(o.layout.some((l) => l.group === p.group), p.group);
      const { min, max } = paramRange(p);
      for (const v of new Set([min, max, Math.round((min + max) / 2)])) {
        const d = o.init(), was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key);
        d.forEach((b, i) => { if (b !== was[i]) { used.add(i); assert.ok(p.key === 'length' || (i >= p.offset && i < p.offset + (p.size ?? 1)), p.key); } });
      }
    }
    if (o.key === 'pattern') assert.equal(used.size, X.PATTERN); else assert.equal(used.size, V.SETTINGS_PARAMS.length);
  }
  const tempo = V.PATTERN_PARAMS[0], d = X.initPattern(); assert.equal(formatParam(tempo, 12050), '120.50'); assert.equal(parseParam(tempo, '98.5', 12000), 9850); writeParam(d, tempo, 9850); assert.match(V.patternTitle(Object.assign(d, { [X.stepAt('on', 0, 0)]: 1 })), /^16 steps, 1 hit, 98.5 BPM$/);
  for (let t = 0; t < X.TRACKS; t++) assert.deepEqual(findStepLanes(V.PATTERN_PARAMS.filter((p) => p.group === V.drumGroup(t)), V.drumGroup(t), true).lanes.map((l) => l.rest), ['', 'velocity', 'repeat', 'shift']);
});

test('DrumBrute: a pattern on the grid and back', () => {
  for (let n = 0; n < 40; n++) {
    const d = noise(); if (!d[X.P.poly]) for (let t = 0; t < X.TRACKS; t++) d[X.trackAt('last', t)] = 16;
    const m = R.patternModel(d); assert.equal(m.length, V.lengthOf(d)); eq(R.patternBytes(m, d), d); eq(R.patternModel(R.patternBytes(m, X.initPattern())).events.map((e) => JSON.stringify(e)), m.events.map((e) => JSON.stringify(e)));
  }
  const d = X.initPattern(), m = R.patternModel(d); m.events.push({ part: 'DB', tick: 3, note: 38, vel: 77, gate: 1 }, { part: 'DB', tick: 4, note: 38, vel: 200, gate: 1, repeat: 3, shift: -20 }); m.length = 20; m.tempo = 100.25;
  const r = R.patternBytes(m, d); assert.deepEqual([3, 4].map((i) => ['on', 'velocity', 'repeat', 'shift'].map((k) => r[X.stepAt(k, 2, i)])), [[1, 77, 1, 50], [1, 127, 3, 30]]); assert.equal(V.lengthOf(r), 20); assert.equal(V.tempoOf(r), 100.25);
  eq(R.patternBytes({ ...m, events: [], length: 16, tempo: 120 }, r).slice(0, 91), d.slice(0, 91)); const short = R.patternBytes({ ...R.patternModel(r), length: 4 }, r); assert.equal(short[X.stepAt('on', 2, 4)], 1, 'a step after the last one stays');
  const poly = X.initPattern(); poly[X.P.poly] = 1; poly[X.trackAt('last', 4)] = 24; const longer = R.patternBytes({ ...R.patternModel(poly), length: 32 }, poly); assert.deepEqual([V.lastOf(longer, 4), V.lastOf(longer, 0)], [32, 16]);
});

test('DrumBrute: reading, changes on both pages, storing and its check', async () => {
  const { g, api, sim, st, sent } = device(), pat = obj('pattern');
  const first = await pat.fetch(api); g.setObjectData('pattern', first); eq(first, sim.stored(0)); assert.equal(sent.length, 80);
  assert.equal(def.groove.patterns.open(api, 3, 3), null); const m = def.groove.patterns.open(api, 0, 0); m.events.push({ part: 'DB', tick: 1, note: 52, vel: 100, gate: 1 }); def.groove.patterns.keep(api, 0, 0, m);
  assert.equal(g.objectData.pattern[X.stepAt('on', 16, 1)], 1, 'the other page has it');
  const p = V.PATTERN_PARAMS.find((x) => x.key === 'swing'), d = Uint8Array.from(g.objectData.pattern); writeParam(d, p, 60); assert.equal(pat.sendParam(p, 60, d, g.ctx), null);
  await def.groove.patterns.read(api, 0, 1); const other = Uint8Array.from(sim.stored(1)); assert.deepEqual(T.pending(api).map((x) => x.label), ['Bank A, pattern 1']);
  assert.deepEqual(await T.sendChanges(api), []); assert.equal(T.pending(api).length, 0); eq(sim.stored(0), d); eq(sim.stored(1), other, 'its neighbour stays');
  R.keep(st, 0, X.initPattern()); T.pending(api)[0].undo(); assert.equal(T.pending(api).length, 0); eq(st.patterns.get(0).data, d);
  // Store on the page itself, two at once from two places
  for (const x of pat.slots.store(1, 6, g.ctx, d)) sim.handle(x); sim.flush(); assert.equal(await pat.slots.stored(api, 1, 6, d), true); assert.equal(st.place, 22); assert.equal(await pat.slots.stored(api, 1, 7, d), false);
  await Promise.all([T.writePattern(g, 0, 4, d), T.readPattern(g, 0, 1), T.readSettings(g)]); sim.flush(); eq(sim.stored(4), d); eq(sim.stored(1), other);
  const no = device({ confirm: async () => false }); def.groove.patterns.keep(no.api, 0, 0, R.patternModel(d)); assert.equal(await T.sendChanges(no.api), null); assert.equal(no.sent.length, 0); assert.match(T.pending(no.api)[0].detail, /not read before/);
  const din = device({ link: 'din' }); await assert.rejects(pat.fetch(din.api), /patterns/); assert.equal(din.sent.length, 0);
});

test('DrumBrute: settings, start, notes, files, the complete dump', async () => {
  const { api, g, sim, st } = device(), o = obj('system'), d = await o.fetch(api); g.setObjectData('system', d); eq(d, sim.state.settings);
  for (const p of V.SETTINGS_PARAMS) { const v = p.options ? p.options.at(-1)[0] : 99; writeParam(d, p, v); sim.handle(o.sendParam(p, v, d, g.ctx)); assert.equal(readParam(sim.state.settings, p), v, p.key); }
  d[V.S.channel] = 4; d[V.S.notes] = 60; o.sendAll.build(d).forEach((m) => sim.handle(m)); g.setObjectData('system', d); assert.deepEqual(def.groove.audition(null, 36, 100, g.ctx)[0], [0x94, 60, 100]);
  st.shown = 35; assert.deepEqual(def.groove.transport.start(g.ctx), [[0xb4, 0, 2], [0xc4, 3], [0xfa]]);
  const steps = fullDumpSteps(def), msgs = []; assert.equal(steps.length, 64 * 80 + V.SETTINGS_PARAMS.length);
  for (const s of steps) { const r = sim.handle(Uint8Array.from(s.bytes)); assert.equal(r.filter((m) => s.accept(Uint8Array.from(m))).length, 1); assert.ok(def.isRequest(s.bytes)); assert.ok(!/undefined/.test(def.describe(s.bytes))); msgs.push(...r.map((m) => Uint8Array.from(m))); }
  const items = def.libraryItems(msgs); assert.equal(items.length, 65); eq(items[1].data, sim.stored(1)); assert.equal(items[17].label, 'Bank B, pattern 2'); assert.equal(items[64].object, 'system'); eq(items[64].data, d); assert.match(def.sendQuestion(msgs).text, /64 patterns and settings/);
  const cut = items[1].msgs.slice(0, 20); assert.match(def.libraryItems(cut)[0].label, /incomplete/); assert.match(def.sendQuestion(cut).text, /mix/);
  for (const m of msgs.slice(0, 200)) { assert.ok(def.isOwn(m)); assert.ok(!/undefined/.test(def.describe(m))); }
  const pat = obj('pattern'), x = noise(), r = pat.fromCommon(pat.toCommon(x), pat.init()); eq(r.data, x); eq(pat.fromSyx(pat.toSyx(x)), x); assert.equal(pat.fromCommon({ kind: 'rhythm', extra: { family: 'x' } }, pat.init()).report.dropped.length, 1); eq(o.fromSyx(o.toSyx(d)), d);
  assert.equal(def.identity(sim.handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0]), true);
});

const TOOL_AT = 'tools/arturia/drumbrute_check.py', ROOTS = ['', '../../../../'], find = (f) => ROOTS.map((r) => r + f).find((x) => fs.existsSync(x));
const BIN = find('re/other/ab/drumbrute/db.bin'), TOOL = find(TOOL_AT);
const opt = { skip: !(BIN && TOOL && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0) };
function run(cases) {
  const r = spawnSync('python', ['-I', TOOL, BIN], { input: JSON.stringify(cases, (_k, v) => (v instanceof Uint8Array ? Array.from(v) : v)), maxBuffer: 1 << 28, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr?.slice(-1500)); const out = JSON.parse(r.stdout); for (const c of out) assert.deepEqual(c.asserts, []); return out.map((c) => c.steps);
}
const send = (msgs) => msgs.map((m) => ['send', m]), read = (b, i) => send(X.PIECES.map((p) => X.askPiece(p, b, i)));
/** The pattern in a run of answers. */
const pattern = (steps, at) => { const [x] = X.patternsOf(steps.slice(at, at + 80).flat().map((m) => Uint8Array.from(m))); assert.equal(x.missing, 0); return x.data; };

test('DrumBrute 1.2.1: patterns, an empty unit, stored and kept without power', opt, () => {
  const places = [[0, 0], [3, 15], [1, 7]], data = places.map(noise);
  const [r] = run([[...read(2, 9), ...places.flatMap(([b, i], n) => [...send(X.storeMessages(b, i, data[n])), ['wait', T.STORE_MS]]), ['copy', 0], ['restart'], ...places.flatMap(([b, i]) => read(b, i)), ...read(2, 9), ['settings']]]);
  eq(pattern(r, 0), X.initPattern(), 'its own empty pattern'); let at = 80;
  for (const _p of places) { for (const a of r.slice(at, at + 82)) assert.ok(a.some((m) => X.isAck(Uint8Array.from(m)))); at += 83; }
  const c = r[at], d = data[0]; assert.deepEqual([c[2], c[3], c[4] | c[5] << 8, c[8], c[12]], [d[X.P.swing], d[X.P.random], d[0] << 8 | d[1], d[X.P.division], d[X.P.poly]], 'the copy it plays from');
  at += 2; places.forEach(([b, i], n) => { eq(pattern(r, at), data[n], `${b} ${i}`); at += 80; }); eq(pattern(r, at), X.initPattern(), 'another one stays empty');
  const own = V.initSettings(); for (const p of V.SETTINGS_PARAMS) assert.equal(r[at + 80][p.offset], own[p.offset], `${p.key} of a new unit`);
});

test('DrumBrute 1.2.1: the demo unit answers the same, its one buffer included', opt, () => {
  const d = noise(), e = noise(), [part] = [X.patternMessages(0, 5, e).slice(3, 30)];
  const list = [...X.storeMessages(0, 5, d).slice(0, 40), ...part, X.askPiece(X.PIECES[12], 0, 5), ...X.patternMessages(0, 6, e).slice(0, 9), ...X.PIECES.slice(0, 30).map((p) => X.askPiece(p, 0, 6)), ...X.PIECES.slice(5, 9).map((p) => X.askPiece(p, 0, 5)), X.askSetting(0x20), X.setSetting(0x20, 90), X.askSetting(0x20), [0xf0, 0x7e, 0x7f, 6, 1, 0xf7]];
  const sim = simulate(); sim.state.patterns.clear(); const [r] = run([send(list)]);
  list.forEach((m, n) => assert.deepEqual(r[n], sim.handle(Uint8Array.from(m)).map((x) => Array.from(x)), `message ${n}: ${m.map((b) => b.toString(16)).join(' ')}`));
});

test('DrumBrute 1.2.1: every setting, and what they do', opt, () => {
  const all = V.SETTINGS_PARAMS.flatMap((p) => { const { min, max } = paramRange(p); return (p.options ? p.options.map(([v]) => v) : [min, max]).map((v) => [p, v]); }), d = V.initSettings();
  for (const p of V.SETTINGS_PARAMS) writeParam(d, p, p.options ? p.options.at(-1)[0] : 77);
  const beat = X.initPattern(); beat[X.stepAt('on', 2, 0)] = 1; beat[X.stepAt('velocity', 2, 0)] = 93; const st = { loaded: new Set(), data: {} }; T.stateOf(st).shown = 3;
  const start = send(def.groove.transport.start(st)), notes = (l) => l.filter(([, m]) => m[0] === 0x99), play = (v) => [...send([X.setSetting(0x17, v)]), ['short'], ...start, ['place'], ['clocks', 6], ['send', def.groove.transport.stop()], ['place'], ['short']];
  const [a, b, c] = run([all.flatMap(([p, v]) => [['send', X.setSetting(p.offset, v)], ['settings'], ['send', X.askSetting(p.offset)]]), [...send(obj('system').toSyx(d)), ['restart'], ['settings']],
    [...send(X.storeMessages(0, 3, beat)), ['wait', T.STORE_MS], ...send([X.setSetting(V.S.autoSync, 1)]), ...[1, 2, 3, 0].flatMap(play)]]);
  all.forEach(([p, v], n) => { assert.equal(a[3 * n + 1][p.offset], v, p.key); assert.deepEqual(X.settingOf(Uint8Array.from(a[3 * n + 2][0])), [p.offset, v]); });
  for (const p of V.SETTINGS_PARAMS) assert.equal(b.at(-1)[p.offset], d[p.offset], p.key);
  // Start plays the pattern shown, as stored; "Sequencer sends notes" names the ports as the list does
  const ports = [1, 2, 3, 0].map((_v, n) => { const o = 84 + 10 * n; assert.deepEqual(c[o + 5], [1, 0, 3]); assert.equal(c[o + 8][0], 0); return notes(c[o + 9]).map(([port, m]) => { eq(m, [0x99, 38, 93]); return port; }); });
  assert.deepEqual(ports, [['usb', 'din'], ['usb'], ['din'], []]);
});
