// Behringer RD-8 editor (js/devices/defs/behringer-rd8*.js): the messages, every value's place, the grid and the songs, the demo
// unit, storing, the library. Against the unit's own OS: behringer-rd8-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/behringer-rd8.js';
import * as X from '../js/devices/defs/behringer-rd8-codec.js';
import * as V from '../js/devices/defs/behringer-rd8-params.js';
import * as R from '../js/devices/defs/behringer-rd8-groove.js';
import { simulate } from '../js/devices/defs/behringer-rd8-sim.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const T = def._test, { G, P, S, M, SHARED } = X;
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key);
const noise = (n, seed = 7) => { let x = seed; return Uint8Array.from({ length: n }, () => (x = (x * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255); };

/** g and api with the demo unit behind them. link: 'din' as over the MIDI sockets; answer(yes) to questions. */
function device({ link = 'usb', confirm = async () => true, tamper = (x) => x } = {}) {
  const sim = simulate(), sent = [], said = [], asked = [];
  const l = def.link({ input: link === 'usb' ? 'RD-8' : 'UM-ONE', output: link === 'usb' ? 'RD-8' : 'UM-ONE' });
  const g = {
    objectData: {}, loadedKeys: new Set(), can: (n) => [].concat(n ?? []).every((x) => l.can.includes(x)), cannot: (n) => `needs ${n}`, emit() {}, setBusy() {}, connected: true, link: l,
    setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); },
    client: {
      send: async (b) => { sent.push(Array.from(b)); sim.handle(b); },
      request: async (b, { match }) => { sent.push(Array.from(b)); for (const r of sim.handle(b)) if (match(null, Uint8Array.from(r))) return { raw: tamper(Uint8Array.from(r)) }; throw new Error('No reply'); },
    },
  };
  g.ctx = { deviceId: 0, channel: 0, data: g.objectData, loaded: g.loadedKeys, link: l };
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), send: (m) => { for (const x of typeof m[0] === 'number' ? [m] : m) { sent.push(Array.from(x)); sim.handle(x); } }, setData: (d) => g.setObjectData('pattern', d) };
  return { sim, g, api, sent, said, asked, st: T.stateOf(g) };
}

test('RD-8: packing and messages', () => {
  for (const n of [X.PATTERN, X.SONG, X.SETTINGS]) { const d = noise(n), p = X.pack(d); assert.equal(p.length, Math.ceil(n / 7) * 8); assert.ok(p.every((v) => v < 128)); eq(X.unpack(p, n), d); }
  const d = X.cleanPattern(noise(X.PATTERN)), m = M.storePattern(3, 4, 15, d);
  assert.equal(m.length, 1029); eq(m.slice(0, 12), [0xf0, 0, 0x20, 0x32, 0, 1, 0x1e, 3, 0x78, 0x41, 4, 15]);
  const x = X.dumpOf(m); assert.deepEqual([x.kind, x.song, x.pattern], ['pattern', 4, 15]); eq(x.data, d);
  assert.equal(M.storeSong(0, 2, X.initSong()).length, 149); assert.equal(M.storeSong(0, 2, X.initSong())[9], 0x40, 'never 10: the OS stores another song then');
  const s = X.initSettings(), sm = M.settings(0, s); assert.equal(sm.length, 165); eq(X.dumpOf(sm).data, s);
  assert.equal(X.dumpOf(m.slice(0, -3).concat(0xf7)), null, 'a cut dump is no dump');
  assert.equal(X.answerOf([0xf0, 0, 0x20, 0x32, 0, 1, 0x1e, 0, 1, 0, 0, 0xf7]), true); assert.equal(X.answerOf([0xf0, 0, 0x20, 0x32, 0, 1, 0x1e, 0, 1, 1, 0, 0xf7]), false);
  // an old dump becomes a store of the same place
  const old = [0xf0, 0, 0x20, 0x32, 0x30, 0, 0x10, 2, 0x30, 0, 0, 0, 0, 0, 0, 5, 7, ...X.pack(d), 0xf7];
  assert.equal(def.recognise(old), true); eq(def.rewriteOnSend(old)[0], M.storePattern(0, 5, 7, d));
  assert.match(def.skipOnSend([0xf0, 0, 0x20, 0x32, 0, 1, 0x1e, 0, 0x7d, 0xf7]), /erases/); assert.ok(def.skipOnSend([0xf0, 0, 0x20, 0x32, 0, 1, 0x1e, 0, 0x03, 0x30, 0xf7]));
});

test('RD-8: every value reads back and touches no other; every byte has one or is known to be unused', () => {
  const unused = { pattern: [0, 1, 0x30f, 0x374, 0x375, 0x376, 0x377], song: [0, 1, 0x73], system: [0, 1, G.song, G.pattern, 0x2a, G.mark, 0x7d, 0x7e, 0x7f] };
  // the order of a song's parts is on the Song page
  const elsewhere = { song: Array.from({ length: 32 }, (_, i) => S.parts + i), pattern: [], system: [] };
  for (const key of ['pattern', 'song', 'system']) {
    const o = obj(key), ps = o.params, seen = new Set();
    assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort());
    for (const x of o.layout) for (const r of x.rows ?? []) for (const k of r.keys) assert.ok(ps.some((p) => p.key === k), k);
    for (const p of ps) {
      const values = p.options ? p.options.map(([v]) => v) : [paramRange(p).min, paramRange(p).max], d = o.init();
      for (const v of [...values, values[0]]) {
        const was = Uint8Array.from(d); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${key} ${p.key} ${v}`);
        d.forEach((b, i) => { if (b !== was[i]) { seen.add(i); assert.equal(i, p.offset, `${p.key} changed byte ${i}`); } });
      }
      assert.ok(p.help, `${p.key} has a tooltip`); assert.ok(!/undefined/.test(formatParam(p, values.at(-1))));
    }
    eq([...o.init().keys()].filter((i) => !seen.has(i)), [...unused[key], ...elsewhere[key]].sort((a, b) => a - b), `${key}: bytes without a value`);
  }
  // bits of one byte: a value leaves the others alone
  const d = X.initPattern(), by = (k) => V.PATTERN_PARAMS.find((p) => p.key === k), at = P.track(2) + 5;
  for (const [k, v, b] of [['t2.on5', 1, 1], ['t2.prob5', 1, 5], ['t2.flam5', 1, 13], ['t2.rep5', 4, 13 | 0x70], ['t2.rep5', 2, 13 | 0x30], ['t2.on5', 0, 12]]) { writeParam(d, by(k), v); assert.equal(d[at], b, `${k} ${v}`); }
  for (const [g, end] of [['Snare Drum steps', 64], ['Filter steps', 64], ['Random steps', 64]]) { const f = findStepLanes(V.PATTERN_PARAMS.filter((p) => p.group === g), g, true); assert.equal(f.length, end); assert.equal(f.lanes.length, g[0] === 'S' ? 4 : 1); }
});

test('RD-8: a pattern on the grid and back', () => {
  for (let k = 1; k < 9; k++) {
    const d = X.cleanPattern(noise(X.PATTERN, k)); d[P.last] = 1 + (d[P.last] % 64);
    eq(R.patternBytes(R.patternModel(d), d), d, 'nothing changed: the same bytes');
  }
  const d = X.initPattern(), m = R.patternModel(d);
  m.events.push({ part: 'RD', tick: 4, note: 40, vel: 100, gate: 1, repeat: 3, prob: 1 }, { part: 'RD', tick: 4, ctl: 'accent', value: 1 }, { part: 'RD', tick: 9, ctl: 'random', value: 1 }, { part: 'RD', tick: 20, note: 36 }, { part: 'RD', tick: 2, note: 99 });
  m.events.find((e) => e.ctl === 'cutoff' && e.tick === 3).value = 12;
  const r = R.patternBytes({ ...m, tempo: 999 }, d);
  assert.equal(r[P.track(2) + 4], 1 | 4 | 16 | (2 << 5)); assert.equal(r[P.track(0) + 4], 1); assert.equal(r[P.randomSteps + 1], 2); assert.equal(r[SHARED.pattern.cutoff + 3], 12); assert.equal(r[SHARED.pattern.tempo], 240);
  assert.equal(r[P.track(1) + 20], 0, 'after the last step');
  // shorter: the steps cut off stay; longer again: they are not lost
  r[P.track(1) + 12] = 1; const short = R.patternBytes({ ...R.patternModel(r), length: 8 }, r); assert.equal(short[P.track(1) + 12], 1); assert.equal(short[P.last], 8);
  assert.equal(R.patternBytes({ ...R.patternModel(short), length: 16 }, short)[P.track(1) + 12], 1);
  // events replaced by a file: the filter's steps stay
  const f = X.initPattern(); f[SHARED.pattern.cutoff] = 5; assert.equal(R.patternBytes({ ...R.patternModel(f), events: [] }, f)[SHARED.pattern.cutoff], 5);
  assert.equal(R.patternModel(f).ppq, 4); f[SHARED.pattern.stepSize] = 1; assert.equal(R.patternModel(f).ppq, 3);
});

test('RD-8: a song on the Song page and back', () => {
  const d = X.initSong(); d.set([3, 0, 15, 16, 7], S.parts); d.set([0, 4, 200, 9], S.repeats);
  const m = R.songModel(d); assert.deepEqual(m.steps, [{ pattern: 3, repeats: 0 }, { pattern: 0, repeats: 4 }, { pattern: 15, repeats: 200 }]); eq(R.songBytes(m, d), d);
  const s = R.songBytes({ steps: [{ pattern: 1, repeats: 2 }] }, d); eq(s.slice(S.parts, S.parts + 3), [1, 16, 16]);
  assert.equal(R.songModel(R.songBytes({ steps: Array.from({ length: 20 }, () => ({ pattern: 2, repeats: 1 })) }, d)).steps.length, 16);
});

test('RD-8: reading, changes on both pages, storing and its check', async () => {
  const { g, api, sim, sent, st } = device();
  const pat = obj('pattern'), first = await pat.fetch(api); g.setObjectData('pattern', first); assert.equal(st.place, 0); assert.match(pat.name(first), /16 steps, \d+ hits, 118 BPM/);
  const model = def.groove.patterns.open(api, 0, 0); assert.ok(model.events.length); assert.equal(def.groove.patterns.open(api, 3, 3), null);
  model.events.push({ part: 'RD', tick: 1, note: 56, vel: 100, gate: 1 }); def.groove.patterns.keep(api, 0, 0, model);
  assert.equal(g.objectData.pattern[P.track(8) + 1], 1, 'the other page has it');
  const p = V.PATTERN_PARAMS.find((x) => x.key === 'swing'), d = Uint8Array.from(g.objectData.pattern); writeParam(d, p, 60); assert.equal(pat.sendParam(p, 60, d, g.ctx), null);
  assert.deepEqual(T.pending(api).map((x) => x.label), ['Song 1, pattern 1']);
  await def.groove.songs.read(api, 2); def.groove.songs.keep(api, 2, { steps: [{ pattern: 4, repeats: 2 }] });
  assert.deepEqual(await T.sendChanges(api), []); assert.equal(T.pending(api).length, 0);
  eq(sim.state.patterns.get(0), d); assert.equal(sim.state.songs.get(2)[S.parts], 4); assert.ok(sent.every((m) => !(m[8] === 0x78 && m[9] === 0x10)));
  // undone: back to what was read
  def.groove.songs.keep(api, 2, { steps: [] }); T.pending(api)[0].undo(); assert.equal(T.pending(api).length, 0); assert.equal(def.groove.songs.open(api, 2).steps.length, 1);
  // Store on the page itself
  for (const m of [pat.slots.store(5, 6, g.ctx, d)]) sim.handle(m); assert.equal(await pat.slots.stored(api, 5, 6, d), true); assert.equal(st.place, 5 * 16 + 6); assert.equal(T.pending(api).length, 0);
  assert.equal(await pat.slots.stored(api, 5, 7, d), false);
});

test('RD-8: a store it did not keep stays a change; a declined one sends nothing', async () => {
  const a = device(); await def.groove.patterns.read(a.api, 0, 1); const m = def.groove.patterns.open(a.api, 0, 1); m.events = m.events.filter((e) => e.note === undefined); def.groove.patterns.keep(a.api, 0, 1, m);
  const send = a.g.client.send; a.g.client.send = async () => {}; const lines = await T.sendChanges(a.api); assert.match(lines[0], /Not kept/); assert.equal(T.pending(a.api).length, 1); a.g.client.send = send;
  const b = device({ confirm: async () => false }); def.groove.songs.keep(b.api, 0, { steps: [{ pattern: 1, repeats: 1 }] }); assert.equal(await T.sendChanges(b.api), null); assert.equal(b.sent.length, 0);
  assert.match(T.pending(b.api)[0].detail, /not read before/);
});

test('RD-8: over the MIDI sockets no pattern is ever asked for', async () => {
  const { api, g, sent } = device({ link: 'din' });
  await assert.rejects(obj('pattern').fetch(api), /patterns/); await assert.rejects(def.groove.patterns.read(api, 0, 0)); await assert.rejects(obj('pattern').slots.fetch(api, 0, 0));
  await obj('song').fetch(api); await T.readAll(api);
  def.groove.patterns.keep(api, 1, 2, R.patternModel(X.initPattern())); const lines = await T.sendChanges(api); assert.match(lines[0], /not checked/);
  const steps = fullDumpSteps(def); assert.equal(steps.length, 16 * 17 + 1);
  for (const s of steps) sent.push(Array.from(s.bytes(g.ctx)));
  assert.ok(sent.every((m) => !(m[8] === 0x77 && m[9] & 1)));
  assert.equal(def.awaitOnSend(M.storeSong(0, 0, X.initSong()), g.ctx), null); assert.ok(def.awaitOnSend(M.storeSong(0, 0, X.initSong()), device().g.ctx));
  assert.deepEqual([...new Set(steps.map((s) => s.entry))].slice(0, 2), ['Song 1', 'Song 2']);
});

test('RD-8: settings go at once, the global values with Send settings; USB out off is found', async () => {
  const { api, g, sim } = device(), o = obj('system'), d = await o.fetch(api); g.setObjectData('system', d); eq(d, sim.state.settings);
  for (const p of V.SETTINGS_PARAMS.filter((x) => x.live && x.key !== 'usbOut' && x.key !== 'id')) {
    const v = p.options ? p.options.at(-1)[0] : 99; writeParam(d, p, v); const m = o.sendParam(p, v, d, g.ctx); assert.deepEqual(sim.handle(m).map(X.answerOf), [true], p.key); assert.equal(readParam(sim.state.settings, p), v, p.key);
  }
  const tempo = V.SETTINGS_PARAMS.find((x) => x.key === 'g.tempo'); writeParam(d, tempo, 77); assert.equal(o.sendParam(tempo, 77, d, g.ctx), null); sim.handle(o.sendAll.build(d, g.ctx)); eq(sim.state.settings, d);
  assert.equal(def.groove.transport.ready(api), false, 'clock source TRIG'); d[G.clockSource] = 2; g.setObjectData('system', d); assert.equal(def.groove.transport.ready(api), true);
  assert.deepEqual(def.groove.audition(null, 36, 100, g.ctx), [], 'USB in "out": no notes'); d[G.usbIn] = 4; d[G.notes] = 60; g.setObjectData('system', d); assert.deepEqual(def.groove.audition(null, 36, 100, g.ctx)[0], [0x94, 60, 100]);
  sim.state.settings[G.usbOut] = 16; await assert.rejects(o.fetch(api), /USB OUT/);
});

test('RD-8: the library: a dump opens as its patterns, songs and settings, and goes back as stores', () => {
  const sim = simulate(), msgs = [sim.handle(M.request(0, 0x01, 0, 1))[0], sim.handle(M.request(0, 0x00, 0))[0], sim.handle(M.request(0, 0x10, 3))[0], sim.handle(M.request(0, 0x20))[0]];
  assert.deepEqual(msgs.map((m) => m[9]), [1, 0, 0x10, 0x20]);
  const items = def.libraryItems(msgs); assert.deepEqual(items.map((x) => [x.label, x.object]), [['Song 1, pattern 2', 'pattern'], ['Song 1', 'song'], ['Song 4', 'song'], ['Settings', 'system']]);
  assert.deepEqual(items.map((x) => x.msgs[0][9]), [0x41, 0x40, 0x40, 0x20]); assert.match(def.sendQuestion(msgs).text, /4 patterns, songs or settings/);
  for (const m of msgs) { assert.ok(def.isOwn(m)); assert.ok(def.describe(m)); eq(def.rewriteOnSend(m)[0], items[msgs.indexOf(m)].msgs[0]); }
  for (const key of ['pattern', 'song']) { const o = obj(key), d = X[key === 'pattern' ? 'cleanPattern' : 'cleanSong'](noise(o.size)), r = o.fromCommon(o.toCommon(d), o.init()); eq(r.data, d); eq(o.fromSyx([o.toSyx(d)]), d); const other = o.fromCommon({ kind: 'rhythm', extra: { family: 'x' } }, o.init()); eq(other.data, o.init()); assert.equal(other.report.dropped.length, 1); }
  assert.equal(def.isRequest(M.request(0, 1, 0, 0)), true); assert.equal(def.isRequest(msgs[0]), false);
});
