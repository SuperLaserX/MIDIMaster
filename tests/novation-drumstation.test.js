// Drum Station (js/devices/defs/novation-drumstation*.js): the bytes of a program, reading from the panel, storing, what is never sent, the
// translator. tests/novation-drumstation-emu.test.js checks the same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/novation-drumstation.js';
import * as P from '../js/devices/defs/novation-drumstation-data.js';
import bass from '../js/devices/defs/novation-superbassstation.js';
import jomox from '../js/devices/defs/jomox-airbase99.js';
import nord from '../js/devices/defs/clavia-norddrum2.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step } from './helpers/random.js';

const [program, settings] = def.objects, u8 = (m) => Uint8Array.from(m), hex = (b) => Buffer.from(b).toString('hex'), get = (d, k) => P.getIn(d, k);
let seed = 9; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (o) => { const d = o.init(); for (const p of o.params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
function open(more = {}) {
  const sim = def.simulate(more), sent = [], said = [], data = {}, hear = [];
  const put = (b) => { sent.push(u8(b)); return sim.handle(u8(b)) || []; };
  const transport = { on: (_k, f) => { hear.push(f); return () => hear.splice(hear.indexOf(f), 1); } }, g = { objectData: data, client: { send: async (b) => { put(b); } }, transport }, ctx = { channel: 9 };
  T.on(g);
  return { sim, st: sim.state, sent, said, ctx, hear, put: (l) => l.forEach(put), api: { g, ctx, toast: (t) => said.push(t), send: (l) => l.forEach(put) } };
}

test('every setting alone in its bits, all with a text; every byte but the six spare ones is used', () => {
  for (const o of [program, settings]) {
    const used = new Uint8Array(o.size);
    for (const p of o.params) for (const v of p.options ? p.options.map(([x]) => x) : P.upTo(p.max - p.min + 1).map((x) => x + p.min)) {
      const d = any(o), was = Uint8Array.from(d), a = new Uint8Array(o.size), b = new Uint8Array(o.size).fill(255); writeParam(a, p, v); writeParam(b, p, v); const mask = a.map((x, i) => x | (b[i] ^ 255)); mask.forEach((x, i) => { used[i] |= x; });
      writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(!/undefined|NaN/.test(String(formatParam(p, v, d))), `${p.key} ${v}`); d.forEach((x, i) => { if (i !== p.offset) assert.equal(x, was[i], p.key); }); assert.ok(o.layout.some((l) => l.group === p.group), p.group);
    }
    assert.deepEqual(P.upTo(o.size).filter((i) => !used[i]), o === program ? P.SPARE : [], o.key);
  }
  assert.equal(new Set(program.params.map((p) => p.key)).size, 263); assert.ok(generatorOf(program)); assert.equal(new Set(program.params.filter((p) => p.cc).map((p) => p.cc)).size, 100);
  for (let i = 0; i < 40; i++) { const d = any(program); P.SPARE.forEach((k) => { d[k] = rnd(32); }); const r = P.pack(d); assert.equal(r.length, 136); assert.equal(hex(P.unpack(r)), hex(d)); }
});

test('the table of both kits follows the General MIDI kit', () => {
  const d = program.init(); for (const gm of [0, 1]) { P.setIn(d, 'gm', gm); const [m] = program.kit.maps(d); assert.equal(m.kit.notes.length, 27); assert.equal(new Set(m.kit.notes.map((n) => n.note)).size, 27); m.kit.notes.forEach((n) => assert.equal(program.kit.param(m.key, 'level', n.note).key, `${P.SOUNDS.find((s) => s.label === n.label).id}.level`)); assert.equal(m.kit.notes.find((n) => n.note === 36).label, gm ? '909 Bass Drum' : '808 Bass Drum'); }
});

test('reading: when SAVE is pressed on the unit, SS the program and SA the memory', async () => {
  const x = open(), wait = program.fetch(x.api); assert.match(x.said[0], /shows SS/); assert.equal(x.hear.length, 1); x.hear[0](x.sim.dump(false)[0]); assert.equal(hex(await wait), hex(x.st.edit)); assert.equal(x.hear.length, 0); assert.equal(x.sent.length, 0);
  const all = program.slots.fetch(x.api, 0, 7); assert.match(x.said[1], /shows SA/); x.hear[0](x.sim.dump()[0]); assert.equal(hex(await all), hex(x.sim.stored(32))); assert.equal(hex(await program.slots.fetch(x.api, 0, 14)), hex(x.sim.stored(39))); assert.equal(hex(await settings.fetch(x.api)), hex(P.initSettings()));
  const f = program.slots.fetch(x.api, 1, 7); await new Promise((r) => { setTimeout(r, 5); }); assert.equal(x.st.program, 7); x.hear[0](x.sim.dump(false)[0]); assert.equal(hex(await f), hex(x.sim.stored(7))); assert.equal(program.slots.names(1).length, 25);
});

test('changes: a controller where the unit has one, else the whole program', () => {
  const x = open(), d = any(program); x.put(program.sendAll.build(d, x.ctx)); assert.equal(hex(x.st.edit), hex(d)); let cc = 0;
  for (const p of program.params) { writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max - 1); const out = program.sendParam(p, 0, d, x.ctx); if (out[0][0] === 0xb9) cc += 1; else assert.ok(p.control === 'switch' || p.options || /level|cut|dist/.test(p.key), p.key); x.put(out); assert.equal(hex(x.st.edit), hex(d), p.key); }
  assert.equal(cc, 73); const e = program.init(); assert.equal(program.sendAll.build(e, x.ctx).length, 1); P.setIn(e, '808CB.out', 12); assert.deepEqual(program.sendAll.build(e, x.ctx)[1], [0xb9, 7, 127]);
});

test('a store goes into its program alone; the settings go with the memory', async () => {
  const x = open({ write: true }), d = any(program), want = x.st.mem.slice(); x.put(program.slots.store(0, 5, x.ctx, d)); want.set(P.pack(d), 5 * 136); assert.equal(hex(x.st.mem), hex(want)); assert.equal(x.st.program, 30); assert.ok(def.gapAfter([0xc9, 3]) >= 300);
  assert.throws(() => settings.sendAll.build(P.initSettings()), /Get from device/); const read = settings.actions[0].run(x.api); x.hear[0](x.sim.dump()[0]); await read;
  const e = any(program); x.put(program.slots.store(0, 14, x.ctx, e)); const s = settings.init(); s[3] = 4; x.put(settings.sendAll.build(s)); assert.equal(x.st.mem[0x7fe], 4); assert.equal(hex(x.sim.stored(39)), hex(e)); assert.equal(hex(x.sim.stored(30)), hex(d)); assert.ok(!x.st.damaged);
  open(); assert.throws(() => settings.sendAll.build(s), /Get from device/); // another port: nothing is kept
});

test('knobs and dumps of the unit reach the editor', () => {
  open(); const d = program.init(), hear = (raw, x = d) => program.receive(u8(raw), x, { channel: 9 }); assert.equal(hear([0xb9, 23, 100])[0x37], 100); assert.equal(hear([0xb1, 23, 100]), null); assert.equal(hear([0xb9, 7, 1]), null); assert.equal(get(hear([0xb9, 21, 0]), '808BD.out'), 0); assert.equal(get(hear([0xb9, 21, 63]), '808BD.out'), 4); assert.equal(get(hear([0xb9, 21, 127]), '808BD.out'), 8);
  const e = u8(d); P.setIn(e, '808BD.out', 9); assert.equal(hear([0xb9, 21, 0], e), null); P.setIn(e, '808BD.tuneV', 1); assert.equal(hear([0xb9, 23, 5], e)[0x37], 133); assert.equal(get(hear([0xb9, 20, 127]), '808BD.cut'), 99); const f = any(program); assert.equal(hex(hear(P.single(f))), hex(f));
});

test('what never goes out', () => {
  const m = P.memory(new Uint8Array(P.MEMORY)); assert.equal(m.length, 4104); assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(P.memory(new Uint8Array(2050))), /past the end/); assert.match(def.skipOnSend(P.memory(new Uint8Array(100))), /damaged/); assert.match(def.skipOnSend(P.memory([])), /damaged/); assert.equal(def.skipOnSend(P.memory(new Uint8Array(272))), null); assert.match(def.sendQuestion([P.memory(new Uint8Array(272))]).text, /25 to 26/);
  const s = P.single(program.init()); assert.equal(s.length, 288); assert.equal(def.skipOnSend(s), null); assert.match(def.skipOnSend(u8([...s.slice(0, 287), 0, 0, 0xf7])), /past the end/); assert.match(def.skipOnSend(u8([...s.slice(0, 285), 0xf7])), /damaged/); assert.equal(def.skipOnSend(u8([0x90, 60, 1])), null);
  assert.equal(bass.isOwn(s), false); assert.equal(def.isOwn(P.single(program.init())), true); assert.equal(def.recognise(u8([0xf0, 0, 0x20, 0x29, 1, 1, 0x22, 0, 0xf7])), false);
});

test('files: a complete dump and single programs', () => {
  const x = open(), m = x.sim.dump()[0], items = def.libraryItems([m]); assert.equal(items.length, 17); assert.equal(items[1].label, 'Program 25'); assert.equal(hex(items[15].data), hex(x.sim.stored(39))); assert.match(def.sendQuestion([m]).text, /all user programs and the settings/); assert.equal(hex(settings.fromSyx([m])), hex(P.initSettings())); assert.equal(hex(program.fromSyx([m])), hex(x.sim.stored(25))); assert.match(def.describe(m), /all programs/);
});

test('the common format: the same settings between two units, other drum machines both ways', () => {
  for (let i = 0; i < 20; i++) { const d = any(program); assert.equal(hex(program.fromCommon(program.toCommon(d), program.init()).data), hex(d)); }
  const d = program.init(); for (const [k, v] of Object.entries({ '909BD.tune': 100, '909BD.level': 60, '909BD.decay': 30, '909BD.out': 1, '808BD.level': 20, '909SD.snappy': 90, '808C3.level': 33, '909RC.level': 44, '808CB.level': 12, '909LT.dist': 9 })) P.setIn(d, k, v);
  const c = structuredClone(program.toCommon(d)); delete c.extra; const back = program.fromCommon(c, program.init()).data; for (const s of P.SOUNDS) { assert.equal(get(back, `${s.id}.level`), get(d, `${s.id}.level`), s.id); assert.equal(get(back, `${s.id}.out`), get(d, `${s.id}.out`), s.id); }
  assert.equal(get(back, '909BD.decay'), 30); assert.equal(get(back, '909SD.snappy'), 90); assert.equal(get(back, '909LT.dist'), 9); assert.ok(Math.abs(get(back, '909BD.tune') - 100) < 4);
  for (const other of [jomox.objects[0], nord.objects[0]]) { const o = program.fromCommon(other.toCommon(other.init()), program.init()); assert.equal(o.data.length, 140); assert.ok(o.report.approximated.length); assert.ok(other.fromCommon(program.toCommon(d), other.init()).data); }
  const synth = dw.objects[0], one = program.fromCommon(synth.toCommon(synth.init()), program.init()); assert.match(one.report.approximated.join(), /bass drum/); const s = any(settings); assert.equal(hex(settings.fromCommon(settings.toCommon(s), settings.init()).data), hex(s));
});
