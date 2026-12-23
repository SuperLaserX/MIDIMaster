// Nord Lead A1: controls, messages, stores through the simulator, files, translators. The unit's own OS is run in
// tests/clavia-nordleada1-emu.test.js, -emu2, -emu3 and -emu4.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordleada1.js';
import { D } from '../js/devices/defs/clavia-nordleada1-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [O, P] = def.objects, range = (n) => Array.from({ length: n }, (_, i) => i);
function open(sim = def.simulate()) {
  const ctx = { channel: 0, data: {}, loaded: new Set() }, errors = [], log = []; let inbox = [];
  const put = (m) => { log.push(m); inbox.push(...(sim.handle(m) || [])); };
  const api = {
    ctx, toast: (t) => errors.push(t), setData: (d) => { api.data = d; },
    send: (out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) put(Array.from(m)); },
    request: async (b, match, decode) => { inbox = []; put(Array.from(b)); const r = inbox.find(match); if (!r) throw new Error('No reply from the unit within 10 ms'); return decode(r); },
  };
  return { api, ctx, sim, errors, log };
}
async function connect() {
  const u = open(); await def.connectTasks[0].run(u.api); def._test.unit.slot = 0;
  u.ctx.data.performance = await u.api.request(P.request(u.ctx), P.match, (r) => P.decode(r, u.ctx)); u.ctx.loaded.add('performance'); u.log.length = 0; return u;
}
const idle = () => new Promise((r) => setTimeout(r, 15));

test('every field the OS uses has a control; groups, sections, ranges and texts fit', () => {
  for (const o of [O, P]) {
    const groups = new Set(o.layout.map((l) => l.group)), sections = new Set(o.sections.map((s) => s.key)), d = o.init(), seen = new Set(o.params.map((p) => p.offset));
    assert.equal(d.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      assert.ok(groups.has(p.group), p.group); assert.ok(sections.has(p.section), p.section);
      const { min, max } = paramRange(p), v = readParam(d, p); assert.ok(v >= min && v <= max, `${p.key} ${v}`);
      for (const x of [min, max]) { const e = o.init(); writeParam(e, p, x); assert.equal(readParam(e, p), x, p.key); const t = formatParam(p, x, e); assert.ok(typeof t === 'string' && !/undefined|NaN/.test(t), `${p.key} ${t}`); }
    }
    for (const base of o === O ? [0] : range(4).map((s) => D.PERF_SOUND + s * D.BODY)) {
      range(D.nV).forEach((i) => { if (D.real[i] && i !== 13) assert.ok(seen.has(base + i), `${o.key} field ${i}`); }); // 13: the OS never reads it
      D.morphed.forEach((i) => range(2).forEach((k) => { const at = D.morphAt(i, k); if (at >= 0) assert.ok(seen.has(base + at), `morph ${i}/${k}`); }));
    }
  }
});

test('messages: the unit\'s own lengths; live edits by controller after a slot focus, else the whole sound', async () => {
  const u = await connect(), d = O.init();
  assert.deepEqual([O.sendAll.build(d, u.ctx), D.encodeStored(0, 0, d), D.encodePerf(P.init()), D.encodeStoredPerf(0, 0, P.init())].map((m) => m.length), [153, 155, 501, 503]);
  const m = O.toSyx(d, u.ctx); assert.deepEqual(m.slice(0, 11), [0xf0, 0x33, 0x7f, 0x25, 8, 1, 2, 0, 0, 0x11, 7]); assert.deepEqual(O.fromSyx([m]), d);
  const set = (k, v) => { const p = O.params.find((x) => x.key === k); writeParam(d, p, v); return O.sendParam(p, v, d, u.ctx); };
  assert.deepEqual(set('freq', 33), [[0xb0, 119, 0], [0xb0, 74, 33]]); def._test.unit.slot = 2;
  assert.deepEqual(set('config', 102), [[0xb0, 119, 64], [0xb0, 33, 127]]); assert.deepEqual(set('filterType', 3), [[0xb0, 119, 64], [0xb0, 44, 64]]); assert.deepEqual(set('arpRateClock', 29), [[0xb0, 119, 64], [0xb0, 9, 29]]);
  assert.equal(set('freqWheel', -5).length, 153); assert.equal(set('freqWheel', -5)[7], 2);
  assert.equal(u.ctx.data.performance[D.PERF_SOUND + 2 * D.BODY + 28], 33, 'the Performance page follows');
  assert.equal(O.receive([0xb0, 74, 9], d, u.ctx)[28], 9); O.receive([0xb0, 119, 0], d, u.ctx); assert.equal(O.receive([0xb0, 74, 9], d, u.ctx), null, 'another slot is in focus'); assert.equal(O.receive([0xb3, 74, 9], d, u.ctx), null);
  const q = P.init(); assert.equal(P.sendAll.build(q, u.ctx).length, 5); const pp = (k, v) => { const p = P.params.find((x) => x.key === k); writeParam(q, p, v); return P.sendParam(p, v, q, u.ctx); };
  assert.deepEqual(pp('onB', 1), [0xb0, 115, 24]); assert.deepEqual(pp('focus', 3), [0xb0, 119, 96]); assert.equal(pp('tempo', 300).length, 5); assert.equal(D.wide(q, 4), 270); assert.equal(D.wide(D.decodePerf(D.encodePerf(q)), 4), 270);
  def._test.unit.slot = 0;
});

test('stores are read back, and said not to be there with Memory Protect on; slots, play and recall', async () => {
  const u = await connect(), d = D.withName(O.init(), D.BODY, 'Mine & yours'); assert.equal(O.name(d), 'Mine - yours', 'signs the unit cannot store');
  u.sim.state.protect = true; u.api.send(O.slots.store(6, 9, u.ctx, d)); await idle(); assert.match(u.errors.pop(), /7\.10 was not stored: turn Memory Protect off/);
  await assert.rejects(O.slots.fetch(u.api, 6, 9), /7\.10 is empty/); assert.equal(await O.slots.fetchName(u.api, 6, 9), '(empty)');
  u.sim.state.protect = false; u.api.send(O.slots.store(6, 9, u.ctx, d)); await idle(); assert.deepEqual(u.errors, []); assert.deepEqual(await O.slots.fetch(u.api, 6, 9), D.clean(d));
  const p = D.withName(P.init(), D.PERF_NAME, 'Both'); u.api.send(P.slots.store(3, 49, u.ctx, p)); await idle(); assert.deepEqual(u.errors, []); assert.deepEqual(await P.slots.fetch(u.api, 3, 49), p); assert.equal(P.slots.slotLabel(3, 49), 'D.50');
  def._test.unit.slot = 1; await O.slots.play(u.api, 6, 9); assert.deepEqual(O.decode((u.sim.handle(D.ask(1, 1)))[0], u.ctx), D.clean(d));
  u.api.send(O.slots.recall(1, 3, u.ctx)); assert.match(D.nameAt(D.decodeProgram(u.sim.handle(D.ask(1, 1))[0]), D.BODY), /54$/); def._test.unit.slot = 0;
  await P.slots.play(u.api, 0, 2); const now = D.decodePerf(u.sim.handle(D.ask(5, 0))[0]), kept = await P.slots.fetch(u.api, 0, 2); assert.deepEqual(now, kept, 'in Program Mode too');
  u.api.data = now; u.api.form = async () => ({ s: '3', n: '309' }); await P.actions[0].run(u.api); assert.equal(D.wide(u.api.data, D.slotAt(3)), 309); assert.equal(D.nameAt(D.decodeProgram(u.sim.handle(D.ask(1, 3))[0]), D.BODY), 'Mine - yours');
});

test('files: damaged and newer sounds, the question before a store, a complete dump with its empty places', async () => {
  const u = await connect(), m = D.encodeStored(3, 4, O.init());
  assert.match(def.describe(m), /program 4\. 5/); assert.match(def.sendQuestion([m]).text, /1 program into/); assert.equal(def.sendQuestion([O.toSyx(O.init())]), null); assert.equal(def.skipOnSend(D.ask(1, 0)), 'requests');
  const bad = m.slice(); bad[60] ^= 1; assert.throws(() => O.fromSyx([bad]), /damaged/); assert.deepEqual(def.libraryItems([bad]), []); assert.ok(def.recognise(bad));
  const newer = O.toSyx(O.init()); newer[10] = 9; assert.match(def.describe(newer), /another OS/); assert.deepEqual(def.libraryItems([newer]), []);
  const got = []; let empty = 0;
  for (const s of def.fullDump) { const r = u.sim.handle(s.bytes(u.ctx)).filter(s.accept); if (r.length) got.push(...r); else { empty++; assert.ok(s.silentOk); } assert.ok(s.entry || / now$/.test(s.label)); }
  assert.equal(got.length, 5 + 200 + 50); assert.equal(empty, 350);
  const items = def.libraryItems(got); assert.equal(items.length, got.length); assert.ok(items.every((x) => x.name && x.data.length === def.objects.find((o) => o.key === x.object).size));
});

test('Nord Sound Manager files: places, older and newer formats, into the Branch Library and onto the page', async () => {
  const { files: F } = def._test, bytes = (bits) => range(Math.ceil(bits.length / 8)).map((i) => range(8).reduce((v, k) => v * 2 + (bits[8 * i + k] || 0), 0));
  const file = (kind, bank, at, v, d) => Uint8Array.from([...Buffer.from('CBIN'), 0, 0, 0, 0, ...Buffer.from(kind), bank, 0, at, 0, 1, 0, 0, 0, v, 0, 0, 0, 0, v, ...bytes(D.soundBits(d)), 0, 0]);
  const d = O.init(); d[28] = 77; const one = F.readOne('Program/Bank 4/My Sound 1.nlas', file('nlas', 3, 9, 7, d));
  assert.equal(one.label, 'Program 4.10'); assert.equal(one.name, 'My Sound 1'); assert.equal(one.data[28], 77); assert.deepEqual(O.fromSyx(one.msgs), one.data); assert.deepEqual(def.readFile('a.nlas', file('nlas', 3, 9, 7, d))[0].data[28], 77);
  assert.throws(() => F.readOne('x.nlas', file('nlas', 0, 0, 8, d)), /another OS version/); assert.equal(F.readOne('x.ns2p', file('ns2p', 0, 0, 7, d)), null);
  const kept = [], page = [], said = [], api = { toast: (t) => said.push(t), g: { entry: { id: 'clavia-nordleada1' }, host: { library: { put: async (e) => kept.push(e) } }, setObjectData: (...a) => page.push(a), nav: () => {} } };
  const f = (name, b) => ({ name, arrayBuffer: async () => b.buffer });
  await F.add(api, [f('My Sound 1.nlas', file('nlas', 3, 9, 7, d))]); assert.equal(kept[0].name, 'My Sound 1'); assert.equal(kept[0].bytes.length, 155); assert.equal(page[0][0], 'program'); assert.match(said.pop(), /Nothing was sent/);
  await F.add(api, [f('a.nlas', file('nlas', 0, 0, 7, d)), f('b.nlas', file('nlas', 0, 1, 9, d)), f('c.bin', new Uint8Array(60)), f('d.nlas', file('nlas', 0, 1, 7, d))]); assert.equal(kept.length, 3); assert.match(said.join(), /b\.nlas: This sound is from another OS.*c\.bin holds no sounds.*2 sounds are/);
});

test('translators: exact for its own sounds, close through the shared model', () => {
  const at = (k) => O.params.find((p) => p.key === k), make = (o) => { const d = O.init(); for (const [k, v] of Object.entries(o)) writeParam(d, at(k), v); return d; }, val = (d, k) => readParam(d, at(k));
  const strip = (d) => { const c = O.toCommon(d); delete c.extra; return c; };
  const sounds = [
    { wave: 2, config: 4, control: 38, freq: 60, resonance: 40, filterType: 2, filterEnv: 70, mAttack: 3, mDecay: 50, mRelease: 40, aAttack: 9, aDecay: 127, aRelease: 30, lfoRate: 44, lfoWave: 3, filterLfo: 20, glide: 12, mode: 1, unison: 2, freqVelocity: 40, freqWheel: -30, delayOn: 1, delayTime: 60, delayMix: 50, feedback: 2, reverbOn: 1, reverbType: 2, reverbMix: 33, fxOn: 1, fxType: 1, fxRate: 80, arpOn: 1, arpDir: 2, bend: 8, octave: 1 },
    { wave: 3, config: 2, control: 77, filterType: 5, mInvert: 1, filterEnv: 30, aDecay: 60, track: 2, level: 100 }, { wave: 1, config: 34, control: 90 }, { wave: 0, config: 3, control: 64 }, { wave: 3, config: 1, control: 50, oscLfo: 30 }, { wave: 38, config: 0, control: 40, oscLfo: 9 }, { wave: 25, config: 60, control: 50 }, { wave: 36, config: 4, control: 30 },
  ];
  for (const s of sounds) {
    const d = make(s); assert.deepEqual(O.fromCommon(O.toCommon(d), O.init()).data, D.clean(d));
    const { data: t, report } = O.fromCommon(strip(d), O.init());
    for (const k of Object.keys(s)) {
      if (k === 'config' && s.config > 41 && s.config < 102) { assert.ok(val(t, k) > 40 && val(t, k) < 102); continue; }
      if (k === 'filterType' && s[k] === 2) { assert.equal(val(t, k), 1); continue; }
      assert.ok(Math.abs(val(t, k) - s[k]) <= 1, `${JSON.stringify(s)} ${k}: ${s[k]} -> ${val(t, k)}; ${report.dropped}`);
    }
  }
  const f = O.fromCommon({ model: 1, kind: 'patch', name: 'Test', osc: [{ wave: 'saw' }, { wave: 'saw', coarse: -12 }, { wave: 'noise' }, { wave: 'sine' }], filter: { type: 'notch', slope: 12, cutoff: 0.5 }, amp: { env: { attack: 0, decay: 0.3, sustain: 0.7, release: 1 } }, effects: { delay: { level: 0.5, time: 0.2 } } }, O.init());
  assert.equal(O.name(f.data), 'Test'); assert.equal(val(f.data, 'delayOn'), 1); assert.equal(val(f.data, 'aDecay'), 127); assert.match(f.report.dropped.join(), /Noise/); assert.match(f.report.approximated.join(), /sustain/); assert.ok(f.choices.length);
  const p = P.init(); p.set(make(sounds[0]).subarray(0, D.BODY), D.PERF_SOUND + D.BODY); p[3] = 2; const c = P.toCommon(p); assert.deepEqual(P.fromCommon(c, P.init()).data, p); assert.equal(c.filter.cutoff, 60 / 127); delete c.extra; assert.equal(P.fromCommon(c, P.init()).data[3], 1);
});
