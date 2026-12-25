// Roland TD-20 and TD-12 (js/devices/defs/roland-td-*.js, roland-td20*.js, roland-td12*.js): settings, messages, reading from the panel, storing, the
// translator. tests/roland-td-emu.test.js checks the same against the units' own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// Roland TD-20 (js/devices/defs/roland-td20*.js, roland-td-bulk.js): settings, messages, reading from its panel, storing, the translator.
import { patternToSmf, smfToPattern } from '../js/devices/generic/groove/model.js';
import { patternMessages } from '../js/devices/generic/groove/player.js';
import { pack, unpack } from '../js/devices/defs/roland-td-bulk.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { eqBands } from '../js/core/ui/eqgraph.js';

const load = async (id) => { const [e, model, data, notes] = await Promise.all(['', '-model', '-data', '-pattern'].map((x) => import(`../js/devices/defs/roland-${id}${x}.js`))); return { e, M: model.default, D: data, P: notes }; };
const UNITS = { td20: await load('td20'), td12: await load('td12') };

for (const [id, { e: { def, dumpSteps, _test }, M, D, P }] of Object.entries(UNITS)) {
  const other = UNITS[id === 'td20' ? 'td12' : 'td20'].e.def;
  const { B, upTo, NAME, USER } = M, sound = (n) => M.SOUNDS.indexOf(n), obj = (k) => def.objects.find((o) => o.key === k);
  /** An open device in demo mode, with what its pages sent. */
  function open({ form = async () => null } = {}) {
    const sim = def.simulate(), on = new Set(), sent = [], said = [], asked = [];
    const g = { ctx: { channel: 0, deviceId: 0x10, loaded: new Set() }, objectData: {}, emit() {}, setBusy() {}, setObjectData: (k, d) => { g.objectData[k] = d; }, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m) => setTimeout(() => [...on].forEach((f) => f(m)), 1) } };
    g.loadedKeys = g.ctx.loaded;
    const send = (list) => { for (const m of Array.isArray(list?.[0]) || list?.[0]?.length ? list : [list]) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
    const api = { g, get ctx() { return g.ctx; }, data: null, send, toast: (t) => said.push(t), confirm: async (_t, text) => { asked.push(text); return true; }, form, refresh() {} };
    g.client = { send: async (m) => { send([m]); } };
    return { g, sim, sent, said, asked, api };
  }

  test(`${NAME} packing: eight bytes for seven, any length`, () => {
    for (const n of [1, 6, 7, 8, 100, 112]) { const d = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 129) & 255); assert.deepEqual(unpack(Uint8Array.from(pack(d))), d); assert.ok(pack(d).every((v) => v < 128)); }
  });

  test(`${NAME} settings: every value kept, and nothing else moved`, () => {
    const lists = [['kit', M.KIT_PARAMS, M.firstKit()], ['perc', M.PERC_PARAMS.slice(0, 16), M.firstPerc()], ['trig', M.TRIG_PARAMS, M.firstTrig()], ['setup', M.SETUP_PARAMS, M.firstSetup()], ['pattern', M.PATTERN_PARAMS, M.firstPattern()], ['chain', M.CHAIN_PARAMS, M.firstChain()]];
    for (const [name, params, base] of lists) {
      assert.equal(new Set(params.map((p) => p.key)).size, params.length, name);
      for (const p of params) {
        if (p.relayout || p.dynamic?.(base, {}).hidden) continue; // an instrument or a type sets more: checked with the unit
        const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2), max];
        for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
          const d = base.slice(); writeParam(d, p, v);
          assert.equal(readParam(d, p), v, `${name} ${p.key} ${v}`);
          const width = p.size === 2 ? 2 : 1;
          for (let i = 0; i < d.length; i++) if (d[i] !== base[i]) assert.ok(i >= p.offset && i < p.offset + width, `${name} ${p.key} moves ${i.toString(16)}`);
        }
        assert.ok(p.label && p.group, `${name} ${p.key}`);
      }
    }
  });

  test(`${NAME} objects: the first values are values of their settings`, () => {
    for (const o of def.objects) { const d = o.init(); assert.equal(d.length, o.size, o.key); for (const p of o.params) { const q = { ...p, ...p.dynamic?.(d, {}) }; if (q.hidden) continue; const v = readParam(d, q), { min, max } = paramRange(q); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= min && v <= max, `${o.key} ${p.key} ${p.label}: ${v}`); } }
  });

  test(`${NAME} instruments and types: V-Edit shows what the instrument has`, () => {
    const d = M.firstKit(), inst = M.padParam(2, 91), shown = (s) => M.KIT_PARAMS.filter((p) => p.group === M.padGroup(s, 'V-Edit') && p.key.startsWith(`s${s}.`) && !p.dynamic(d).hidden).map((p) => p.label);
    assert.ok(shown(2).includes('Strainer')); writeParam(d, inst, 383);
    assert.deepEqual(shown(2), ['Pitch', 'Decay Time', 'Bend Level', 'Bend Decay', 'Pitch Depth']);
    const type = M.KIT_PARAMS.find((p) => p.key === 'k198'), of = () => M.KIT_PARAMS.filter((p) => p.key.startsWith('m') && !p.dynamic(d).hidden).length;
    for (let t = 0; t < D.MFX.length; t++) { writeParam(d, type, t); assert.equal(of(), D.MFX[t].length); }
  });

  test(`${NAME} reading: one kit, all kits, and a dump with a part lost`, async () => {
    const x = open(), kit = obj('kit');
    assert.deepEqual(await kit.slots.fetch(x.api, 0, 4), x.sim.state.memory.kits[4]);
    assert.ok(x.said[0].includes(dumpSteps('1 DRUM KIT and Kit 5')));
    const names = new Map(); await kit.slots.scanBank(x.api, 0, (i, n) => names.set(i, n));
    assert.equal(names.size, 50); assert.equal(names.get(49), 'Demo Kit 50');
    x.g.transport.sim = null; await kit.slots.fetch(x.api, 0, 9); // from the copy, nothing asked
    assert.equal(kit.slots.names(0, x.g.ctx)[9], 'Demo Kit 10');
    const c = B.collector(), msgs = x.sim.panel('kits', 1);
    msgs.forEach((m, i) => { if (i !== 5) assert.equal(c.feed(m), null); }); assert.ok(c.bad() > 0);
    assert.deepEqual(await obj('perc').fetch(open().api), M.putName(M.firstPerc(), 0, 'Demo Set 1'));
  });

  test(`${NAME} storing: a kit, a chain in the setup, a pattern in the list`, async () => {
    const x = open({ form: async () => ({ to: '3' }) }), d = M.putName(M.firstKit(), 0, 'Mine');
    x.api.send(obj('kit').slots.store(0, 11, x.g.ctx, d)); assert.deepEqual(x.sim.state.memory.kits[11], d);
    assert.match(obj('kit').slots.storeQuestion(0, 11, x.g.ctx), /Kit 12 "Mine"/);
    const before = x.sim.state.memory.setup[0].slice();
    x.api.data = M.putName(M.firstChain(), 0, 'Gig'); x.api.data[12] = 7;
    assert.equal(await obj('chain').actions[0].run(x.api), true);
    const now = x.sim.state.memory.setup[0], at = M.chainAt(3);
    assert.deepEqual(now.slice(at, at + M.CHAIN), x.api.data); now.set(before.slice(at, at + M.CHAIN), at); assert.deepEqual(now, before);
    const pat = obj('pattern'); x.api.data = M.firstPattern();
    assert.equal(await pat.actions[0].run(x.api), false); // no pattern read: its settings belong to notes
    x.api.data = await pat.slots.fetch(x.api, 0, 6); M.putName(x.api.data, 0, 'Intro');
    assert.equal(await pat.actions[0].run(x.api), true);
    assert.equal(M.nameOf(x.sim.state.memory.headers[0], 6 * M.HEADER_SIZE), 'Intro'); assert.equal(M.nameOf(x.sim.state.memory.headers[0], 7 * M.HEADER_SIZE), `Demo ${USER + 8}`);
  });

  test(`${NAME} setup: asks before it replaces, keeps the unit's own number, and gives the kits their program changes`, async () => {
    const x = open(), s = obj('setup'), d = s.init();
    assert.match(s.sendAll.question(d, x.g.ctx), /has not been read/);
    await s.fetch(x.api); assert.doesNotMatch(s.sendAll.question(d, x.g.ctx), /has not been read/);
    d[M.AT.kits + 20] = 99; d[0x323] = 3; d[0x317] = 4; x.api.send(s.sendAll.build(d, x.g.ctx));
    assert.equal(x.sim.state.memory.setup[0][0x323], 0x10);
    const m = obj('kit').slots.recall(0, 20, x.g.ctx); assert.deepEqual(m, [0xc4, 99]); x.sim.handle(m); assert.equal(x.sim.state.kit, 20);
    assert.equal(def.gapAfter(B.messages('kits', 0, M.firstKit())[0]), 55); assert.equal(def.gapAfter(B.messages('kits', 0, M.firstKit()).at(-1)), 2000); assert.equal(def.gapAfter([0xc0, 1]), 0);
  });

  test(`${NAME} complete dump: recognised, listed and named before it is sent`, () => {
    const all = def.simulate().all(); assert.equal(all.length, def.panelDump.expect);
    assert.ok(all.every((m) => def.recognise(m))); assert.ok(!all.some((m) => other.recognise(m)));
    const items = def.libraryItems(all); assert.equal(items.filter((i) => i.object === 'kit').length, 50); assert.equal(items.filter((i) => i.object === 'pattern').length, 100);
    assert.equal(items.reduce((n, i) => n + i.msgs.length, 0), all.length); assert.equal(all.length, id === 'td20' ? 2608 : 2408);
    assert.match(def.sendQuestion(all), /all 50 drum kits/); assert.match(def.sendQuestion(items.find((i) => i.key === 'kits3').msgs), /Kit 4/);
    assert.match(def.describe(all[0]), /Setup, part 1 of 10/);
  });

  test(`${NAME} translator: every byte to another TD-20, instruments by name or note from elsewhere`, () => {
    for (const key of ['kit', 'perc']) {
      const o = obj(key), d = o.init(); d[20] ^= 1;
      const c = o.toCommon(d); assert.equal(c.kind, 'rhythm'); assert.deepEqual(o.fromCommon(c).data, d);
      delete c.extra; const back = o.fromCommon(c); assert.ok(back.report.mapped.length); assert.equal(o.name(back.data), o.name(d));
    }
    const src = { kind: 'rhythm', name: 'Other', notes: [{ note: 36, name: D.INSTS[5], level: 1, pan: -1 }, { note: 38, name: '', level: 0.5 }, { note: 42, name: '' }, { note: 75, name: '' }] };
    const d = obj('kit').fromCommon(src).data, at = (s) => M.u16(d, M.padAt(s) + 12);
    assert.equal(at(0), 5); assert.equal(D.GROUPS[M.groupOf(at(2))][1], 'SNARE'); assert.equal(D.GROUPS[M.groupOf(at(sound('HIHAT HEAD')))][1], 'HI-HAT'); assert.equal(d[M.padAt(sound('AUX1 HEAD')) + 0x18], 75); assert.equal(at(4), M.OFF);
    assert.equal(d[M.padAt(0) + 0x11], 0xf1);
  });

  test(`${NAME} EQ graph: the frequencies the unit shows`, () => {
    const kit = obj('kit'), d = kit.init(), eq = kit.groupInfo[M.padGroup(4, 'equalizer')].eq, get = (key) => { const p = M.KIT_PARAMS.find((x) => x.key === key), v = readParam(d, p); return { v, text: p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v) }; };
    writeParam(d, M.padParam(4, 119), 9); writeParam(d, M.padParam(4, 124), 1); writeParam(d, M.padParam(4, 122), -7);
    assert.deepEqual(eqBands(eq, get).map((b) => b.f).filter((_, i) => i !== 1), [160, 1250]); assert.equal(eqBands(eq, get)[1].g, -7);
    assert.deepEqual(upTo(6).map((n) => _test.channelOf({ loadedKeys: {} }, n)), [0, 1, 2, 3, 10, 9]);
  });

  test(`${NAME} pattern memory: patterns written, changed and cleared; the rest keeps its place; no room is said`, () => {
    const file = (n, dt = 10) => Uint8Array.from(upTo(n).flatMap((i) => [dt, i % P.DRUMS.length, 5, 100, 0, 20])), mem = P.writeFiles(P.emptyMemory(), { 0: file(100), 1: file(42), 99: file(1) });
    assert.equal(P.freeBlocks(mem), 512 - 5);
    const next = P.writeFiles(mem, { 0: file(43), 1: new Uint8Array(0) });
    assert.deepEqual(P.readFile(next, 1), file(43)); assert.equal(P.readFile(next, 2).length, 0); assert.deepEqual(P.readFile(next, 100), file(1)); assert.equal(P.freeBlocks(next), 512 - 3);
    for (let f = 101; f <= 107; f++) assert.deepEqual(next.subarray(0x21800 + 16 * f, 0x21810 + 16 * f), mem.subarray(0x21800 + 16 * f, 0x21810 + 16 * f));
    P.writeFiles(mem, { 5: file(42 * (507 - P.SPARE)) }); assert.throws(() => P.writeFiles(mem, { 5: file(42 * (507 - P.SPARE) + 1) }), /1 blocks? .*too many/);
    const bad = mem.slice(); bad[0x20000 + 12 * 511 + 4] = 3; assert.throws(() => P.readFile(bad, 1), /damaged/);
  });

  test(`${NAME} pattern notes: long gaps, what the unit wrote itself, length and beats`, () => {
    const h = P.toHead(M.firstPattern(), { length: 768, timeSig: [4, 4], tempo: 120 }, new Uint8Array(0)), rest = (n) => [n, 0x80, 0x14, 0, 0, 0];
    const file = Uint8Array.from([...rest(255), ...rest(45), 9, 0xe9, 0, 0, 100, 1, 255, 60, 0, 90, 1, 44, ...rest(45), 0, 0xe6, 5, 0, 4, 77, 159, 0xeb, 1, 255, 0, 64]), p = P.toModel(h, file);
    assert.deepEqual(p.events.map((e) => [e.part, e.tick, e.note ?? e.ctl, e.gate ?? e.value]), [['melody', 300, 'other', 0xe9], ['melody', 309, 60, 300], ['drum', 609, 'pedal', 77], ['bass', 609, 'bend', 8192]]);
    assert.deepEqual(P.toFile(p), file);
    assert.deepEqual(P.toModel(h, P.toFile({ ...p, length: 1536 })).events, p.events);
    const long = P.toHead(h, { ...p, length: 1536, tempo: 133 }, P.toFile({ ...p, length: 1536 }));
    assert.equal(M.u16(long, 12), 2); assert.equal(M.u16(long, 14), 133);
    const three = Uint8Array.from(long); three[0x10] = 3; const f = P.fit(three, P.toFile({ ...p, length: 1536 }));
    assert.equal(P.ticksOf(f.file), 1152); assert.equal(P.toModel(f.head, f.file).length, 1152);
  });

  test(`${NAME} page Pattern: read, edited, waiting, undone, stored; the settings page works on the same patterns`, async () => {
    const x = open(), G = def.groove, W = G.patterns;
    assert.equal(W.open(x.api, 0, 2), null); assert.match(G.batch.empty(x.api), /ALL PATTERNS/);
    const p = await W.read(x.api, 0, 2);
    assert.equal(p.length, 1536); assert.ok(p.events.length > 30); assert.equal(W.slotLabel(0, 2), `U${USER + 3} Demo ${USER + 3}`); assert.equal(G.batch.empty(x.api), null);
    W.keep(x.api, 0, 2, p); assert.equal(G.batch.pending(x.api).length, 0, 'the same is no change');
    const mine = { ...p, tempo: 140, events: [...p.events, { part: 'perc', tick: 100, note: 60, vel: 64, gate: 10 }] };
    W.keep(x.api, 0, 2, mine); W.keep(x.api, 0, 50, { ...W.open(x.api, 0, 50), events: [{ part: 'drum', tick: 0, note: 36, vel: 100, gate: 5 }] });
    assert.deepEqual(G.batch.pending(x.api).map((i) => i.label), [3, 51].map((n) => `U${USER + n} Demo ${USER + n}`));
    G.batch.pending(x.api)[1].undo(); assert.equal(G.batch.pending(x.api).length, 1);
    const pat = obj('pattern'); x.api.data = await pat.slots.fetch(x.api, 0, 2); assert.equal(M.u16(x.api.data, 14), 140);
    M.putName(x.api.data, 0, 'Both'); M.put16(x.api.data, 12, 3);
    x.sent.length = 0; assert.equal(await pat.actions[0].run(x.api), true);
    assert.equal(x.sent.length, B.blocks('headers') + B.blocks('events')); assert.match(x.asked.at(-1), new RegExp(`U${USER + 3} Both.*All 100 user patterns`));
    const unit = x.sim.state.memory, got = P.toModel(P.headOf(unit.headers[0], 2), P.readFile(unit.events[0], 3));
    assert.equal(got.name, 'Both'); assert.equal(got.length, 2304); assert.equal(got.tempo, 140); assert.ok(got.events.some((e) => e.part === 'perc' && e.note === 60));
    assert.deepEqual(got.events.filter((e) => e.part === 'drum'), p.events.filter((e) => e.part === 'drum')); assert.equal(G.batch.pending(x.api).length, 0);
    assert.equal(P.toModel(P.headOf(unit.headers[0], 3), P.readFile(unit.events[0], 4)).tempo, 132);
    // settings alone: the notes are not sent
    x.api.data = await pat.slots.fetch(x.api, 0, 7); M.putName(x.api.data, 0, 'Only this'); x.sent.length = 0; await pat.actions[0].run(x.api); assert.equal(x.sent.length, B.blocks('headers'));
  });

  test(`${NAME} page Pattern: MIDI file out and in, the kit of the unit in the rows and in what is played`, async () => {
    const x = open(), G = def.groove, p = await G.patterns.read(x.api, 0, 0), ctlOf = (part, cc) => G.motion.controls(p, part).find((c) => c.cc === cc)?.key ?? null, cc = (part, key) => G.motion.controls(p, part).find((c) => c.key === key)?.cc;
    const { bytes, report } = patternToSmf(p, { cc }); assert.deepEqual(report, []);
    const back = smfToPattern(bytes, { ...p, events: [] }, { limits: { length: p.length, ...G.patterns.limits }, ctlOf }).pattern;
    const plain = (list) => list.map((e) => JSON.stringify([e.part, e.tick, e.note ?? e.ctl, e.vel ?? e.value, e.gate ?? 0])).sort();
    assert.deepEqual(plain(back.events), plain(p.events));
    assert.equal(G.kits('kit', x.api).map.length, M.SOUNDS.length + 5); assert.equal(G.kits('kit', x.api).map[0].label, 'KICK HEAD');
    const kit = M.firstKit(); kit[M.padAt(0) + 0x18] = 41; B.keep(x.g, 'kits', 0, kit);
    const drum = p.parts.find((q) => q.key === 'drum'); assert.deepEqual(G.audition(drum, 36, 99, x.g.ctx)[0], [0x99, 41, 99]); assert.deepEqual(G.audition(p.parts.find((q) => q.key === 'bass'), 36, 99, x.g.ctx)[0], [0x91, 36, 99]);
    const setup = M.firstSetup(); setup[0x31d] = 11; B.keep(x.g, 'setup', 0, setup);
    const msgs = patternMessages(p, { channel: G.preview.channel, knob: G.preview.knob }).map((m) => m.msg); assert.ok(msgs.some((m) => m[0] === 0xb9 && m[1] === 11));
  });
}

test('TD-20 and TD-12: a kit of one in the other', () => {
  const { td20: A, td12: B } = UNITS, kitOf = (U) => U.e.def.objects.find((o) => o.key === 'kit'), u16 = A.M.u16;
  const d = A.M.putName(A.M.firstKit(), 0, 'Big'), at = (U, x, name) => x.subarray(U.M.padAt(U.M.SOUNDS.indexOf(name)), U.M.padAt(U.M.SOUNDS.indexOf(name)) + 0x44);
  A.M.setMfx(d, 6); A.M.setInst(d, A.M.SOUNDS.indexOf('RIDE HEAD'), 355); d[A.M.padAt(0) + 0x1c] = 105;
  const there = kitOf(B).fromCommon(kitOf(A).toCommon(d)), k = there.data;
  assert.equal(k.length, 0x6f4); assert.match(there.report.dropped.join(), /TOM4, AUX3, AUX4/); assert.equal(B.M.nameOf(k), 'Big');
  for (const s of ['SNARE RIM', 'HIHAT HEAD', 'RIDE HEAD', 'AUX2 RIM']) assert.deepEqual(at(B, k, s), at(A, d, s), s);
  assert.equal(B.D.LISTS.at(B.D.KIT.find((r) => r[0] === 198)[8]).split('|')[k[0x31]], A.D.LISTS[A.D.KIT.find((r) => r[0] === 198)[8]].split('|')[6]);
  assert.equal(u16(k, B.M.padAt(0) + 0x1c), 155, 'user pattern 5'); assert.equal(k[0x15], 1);
  const back = kitOf(A).fromCommon(kitOf(B).toCommon(k)).data;
  assert.equal(u16(back, A.M.padAt(A.M.SOUNDS.indexOf('TOM4 HEAD')) + 12), A.M.OFF); assert.equal(back[0x15], 0);
  for (const s of B.M.SOUNDS) assert.deepEqual(at(A, back, s), at(A, d, s), s);
  A.M.setMfx(d, 8); d[0x30] = 1; const none = kitOf(B).fromCommon(kitOf(A).toCommon(d)); if (none.data[0x30] === 0) assert.match(none.report.dropped.join(), /the effect/);
  const set = A.M.firstPerc(), perc = (U) => U.e.def.objects.find((o) => o.key === 'perc'); assert.deepEqual(perc(B).fromCommon(perc(A).toCommon(set)).data, set);
});
