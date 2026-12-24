// Dynacord ADD-one (js/devices/defs/dynacord-addone*.js): bytes, messages, Hear edits, dumps, translator.
// tests/dynacord-addone-emu.test.js checks the same against the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/dynacord-addone.js';
import * as M from '../js/devices/defs/dynacord-addone-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [prog, global, chain] = def.objects, P = (k) => M.PARAMS.find((p) => p.key === k);
let seed = 5; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const noise = (n) => Uint8Array.from({ length: n }, () => rnd(256));
function open(saved = {}) {
  const sim = def.simulate(), sent = [], g = { objectData: {}, host: { device: { value: { ...saved }, update(o) { Object.assign(this.value, o); } } }, loadedKeys: new Set() };
  g.ctx = { channel: 0, loaded: g.loadedKeys, names: {} };
  const send = (l) => { for (const m of l) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  const api = { g, ctx: g.ctx, send, confirm: async (_t, text) => { api.asked = text; return true; }, refresh() {}, setData(d) { api.data = d; }, request: async (b, match, map) => { const r = sim.handle(Uint8Array.from(b))?.find(match); if (!r) throw new Error('no answer'); return map(r); } };
  return { sim, sent, g, api };
}
const click = (x, label) => { const a = prog.actions.find((q) => q.label === label); assert.ok(a.available?.(x.g) ?? true, label); return a.run(x.api); };

test('ADD-one: every value kept, each in its own byte; only the four unused bytes of a channel are left', () => {
  for (const o of def.objects) for (const p of o.params) {
    const { min, max } = paramRange(p), base = o.init();
    for (const v of new Set([min, min + 1, (min + max) >> 1, max - 1, max])) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(d.every((x, i) => i === p.offset || x === base[i])); }
  }
  const used = new Set([...M.PARAMS.map((p) => p.offset), ...M.upTo(8).flatMap((c) => [32, 33, 34].map((i) => c * 44 + i))]);
  assert.deepEqual(M.upTo(M.PROGRAM).filter((i) => !used.has(i)).map((i) => i % 44).slice(0, 4), [23, 29, 30, 31]); assert.equal(used.size, 40 * 8);
  assert.equal(new Set(M.GLOBAL_PARAMS.map((p) => p.offset)).size, M.GLOBAL);
  const show = (k, v) => formatParam(P(k), v);
  assert.deepEqual([show('c1.volume', 50), show('c1.volume', 49), show('c1.pan', -10), show('c1.pan', 0), show('c1.reso', 20), show('c1.reso', 19), show('c1.repeat', -99), show('c1.pitchBend', -50), show('c1.delay', 3)], ['99', '98', 'L 99', 'Center', 'OSC', '95', '-INF', '-99', '30 ms']);
});

test('ADD-one: messages as the unit makes them; the Add Two\'s and damaged ones are not its own', () => {
  const d = noise(M.PROGRAM), m = M.programMsg(9, d);
  assert.deepEqual([m.length, ...m.slice(0, 7)], [710, 0xf0, 0x30, 0, 1, 9, d[0] & 127, d[0] >> 7]); assert.deepEqual(M.programOf(m), { n: 9, data: d });
  assert.equal(M.globalMsg(noise(M.GLOBAL)).length, 220); assert.equal(chain.toSyx(M.initChain()).length, 134);
  assert.deepEqual(M.askMsg(M.CMD.askProgram, 5), [0xf0, 0x30, 0, 0, 5, 0xf7]);
  for (const bad of [m.slice(0, -2).concat(0xf7), m.with(6, 2), m.with(2, 1), m.with(1, 0x33), m.with(4, 128)]) assert.ok(!def.recognise(bad));
  assert.throws(() => M.programMsg(0, new Uint8Array(351)));
  assert.match(def.describe(m), /program 009/); assert.equal(def.skipOnSend(M.askMsg(0)), 'not a whole program, global or chain message'); assert.equal(def.skipOnSend(m), null);
  const all = [m, M.globalMsg(M.initGlobal()), M.chainMsg(M.initChain())];
  assert.deepEqual(def.libraryItems(all).map((x) => x.object), ['program', 'global', 'chain']);
  assert.equal(def.sendQuestion(all, {}), 'This replaces program 009 and the global settings and the chain of the Add One. Go on?');
  const s = prog.nameField[2].set(d.slice(), 'BD'); assert.equal(prog.nameField[2].get(s), 'BD'); assert.equal(s[2 * 44 + 34], 32);
});

test('ADD-one: reads, stores with a check, dumps all; global and chain are sent only once read', async () => {
  const x = open(), d = noise(M.PROGRAM), before = x.sim.state.programs.map((p) => p.slice());
  assert.deepEqual(await prog.slots.fetch(x.api, 0, 77), before[77]);
  x.api.send([prog.slots.store(0, 5, x.g.ctx, d)]); assert.ok(await prog.slots.stored(x.api, 0, 5, d));
  x.sim.state.protect = true; x.api.send([prog.slots.store(0, 6, x.g.ctx, d)]); assert.ok(!(await prog.slots.stored(x.api, 0, 6, d))); x.sim.state.protect = false;
  assert.equal(def.fullDump.length, 130); assert.deepEqual([...new Set(def.fullDump.map((s) => s.entry))], ['Programs', 'Global settings', 'Chain']);
  for (const s of def.fullDump) assert.ok(x.sim.handle(Uint8Array.from(s.bytes(x.g.ctx))).every(s.accept), s.label);
  for (const o of [global, chain]) {
    const e = o.init(); e[7] = 99; assert.equal(o.sendParam(null, 0, e, x.g.ctx), null); assert.match(o.warning(x.g.ctx), /Get from device/);
    x.g.loadedKeys.add(o.key); assert.equal(o.warning(x.g.ctx), null); x.api.send([o.sendParam(null, 0, e, x.g.ctx)]);
    const [r] = x.sim.handle(Uint8Array.from(o.request())); assert.ok(o.match(r)); assert.deepEqual(o.decode(r), e); assert.deepEqual(o.fromSyx([r]), e);
  }
  assert.ok(generatorOf(prog)); assert.equal(chain.params[0].dynamic(null, { names: { program: new Map([['0:3', 'BDR1']]) } }).options[3][1], '003 BDR1');
});

test('ADD-one: Hear edits plays each change through program 127 and puts it back, after a restart too', async () => {
  const x = open(), old = x.sim.state.programs[127].slice(), d = prog.init();
  assert.equal(prog.sendParam(null, 0, d, x.g.ctx), null); assert.match(prog.sendAll.question(d, x.g.ctx), /overwrites program 127/);
  await click(x, 'Hear edits'); assert.match(x.api.asked, /goes back/);
  M.write(d, 3, 'pitch', -40); x.api.send(prog.sendParam(null, 0, d, x.g.ctx)); assert.deepEqual(x.sim.state.playing, d); assert.equal(x.sim.state.at, 127);
  assert.deepEqual(await prog.slots.fetch(x.api, 0, 127), old); assert.equal(prog.sendAll.question(d, x.g.ctx), null);
  const y = open(x.g.host.device.value); y.sim.state.programs[127] = d.slice(); await def.restore(y.g); // the app was closed meanwhile
  y.sim.state.protect = true; await assert.rejects(click(y, 'Stop hearing edits'), /MEMORY PROTECT/); assert.ok(def._test.stateOf(y.g).back); y.sim.state.protect = false;
  for (const z of [x, y]) { await click(z, 'Stop hearing edits'); assert.deepEqual(z.sim.state.programs[127], old); assert.equal(z.g.host.device.value.addOneBack, null); assert.equal(prog.sendParam(null, 0, d, z.g.ctx), null); }
  // stored into 127 while edits are heard: that is what goes back
  await click(x, 'Hear edits'); prog.slots.store(0, 127, x.g.ctx, d); await click(x, 'Stop hearing edits'); assert.deepEqual(x.sim.state.programs[127], d);
});

test('ADD-one: copy channel, and the translator there and back', () => {
  const d = noise(M.PROGRAM), c = M.copyChannel(d, 1, 6, { sound: false, midi: false });
  assert.deepEqual(c.subarray(264, 296), d.subarray(44, 76)); assert.deepEqual(c.subarray(296, 308), d.subarray(296, 308)); assert.deepEqual(M.copyChannel(d, 1, 6).subarray(264, 308), d.subarray(44, 88));
  const a = def.simulate().state.programs[9], common = M.toCommon(a); assert.deepEqual(M.fromCommon(common, null).data, a);
  assert.equal(common.notes.length, 8); assert.deepEqual(M.toCommon(prog.init()).notes.slice(0, 2).map((n) => n.note), [36, 38]);
  delete common.extra; const back = M.fromCommon(common, prog.init()).data;
  const rows = (p) => M.upTo(8).map((i) => [M.soundText(p, i), ...['low', 'high', 'volume', 'pan', 'pitch'].map((k) => M.read(p, i, k))].join()).sort(); assert.deepEqual(rows(back), rows(a));
  for (let v = -99; v <= 99; v++) assert.equal(M.pitchOf(M.semitones(v)), v);
  const r = M.fromCommon({ kind: 'rhythm', name: 'Kit', notes: M.upTo(20).map((i) => ({ note: 35 + i, name: ['Kick 1', 'Snare A', 'Closed Hat', 'Low Tom', 'Conga'][i % 5], muteGroup: 1 })) }, null);
  assert.deepEqual(M.upTo(5).map((i) => M.soundName(r.data, i)), ['BDR', 'SNA', 'CYM', 'LOT', 'PER']); assert.equal(r.report.dropped.length, 3);
});
