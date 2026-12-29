// The DigiTech GSP-5 editor: pages, messages, edits by controller, and what it never sends. Against the unit's own program:
// tests/digitech-gsp5-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as M from '../js/devices/defs/digitech-gsp5.js';
import { CONFIGS, TABLES } from '../js/devices/defs/digitech-gsp5-fw.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { program, system } = M._test, { AT, PROG, COUNT, SIZE } = M;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
/** A session whose memory was read; send() plays the app: what goes out is tracked. */
function session(memory = M.initMemory()) {
  const ctx = { channel: 2, data: {} }, u = def.simulate(); memory[AT.channel] = 2; u.state.memory.set(memory);
  M.stateOf(ctx).memory = Uint8Array.from(memory);
  return { ctx, u, state: M.stateOf(ctx), send: (l) => { for (const m of l ?? []) { M.track(m, ctx); u.handle(m); } return l; } };
}

test('GSP-5: every configuration shows its own pages, once each, with the unit\'s texts', () => {
  for (const c of CONFIGS) {
    const d = M.start(c.v), shown = program.params.slice(1).map((p) => view(p, d)).filter((p) => !p.hidden);
    assert.deepEqual(shown.map((p) => p.label.split(' ')[0]).sort(), c.params.map((x) => x.label).sort(), c.name);
    for (const p of shown) for (const [v] of [p.options[0], p.options.at(-1)]) { const e = Uint8Array.from(d); writeParam(e, p, v); assert.equal(readParam(e, p), v); assert.deepEqual(M.fitProgram(e), e); }
    for (const x of c.params) assert.equal(TABLES[x.t].length, x.max + 1);
    assert.deepEqual(M.fitProgram(d), d);
  }
  const d = M.start(1); program.params[0].set(d, 3); assert.deepEqual(d, M.start(3));
});
test('GSP-5: messages there and back; only whole ones are taken', () => {
  const m = M.memoryMessage(M.initMemory(), 4);
  assert.equal(m.length, 7 + 2 * SIZE + 1); assert.deepEqual([...m.slice(0, 7)], [0xf0, 0, 0, 0x10, 4, 4, 0x41]); assert.ok(m.slice(1, -1).every((v) => v < 128));
  const x = M.parse(m); assert.ok(x.complete && x.programs === COUNT); assert.deepEqual(x.data, M.initMemory());
  assert.deepEqual([...M.requestAll(0)], [0xf0, 0, 0, 0x10, 0, 4, 0, 0xf7]);
  assert.equal(M.parse(m.slice(0, -1)), null); assert.equal(M.parse(Uint8Array.from([...m.slice(0, 9), 0xf7])).programs, 0); assert.equal(M.parse(Uint8Array.from([...m.slice(0, 8), 0xf7])), null);
});
test('GSP-5: an edit goes as a controller when one gives exactly that value, else as the programs up to it', () => {
  const s = session(), d = M.programIn(s.state.memory, 7), cc = (l) => l.at(-1).length === 3; M.edit.target = 7;
  const p = (k) => program.params.find((q) => q.key === k), change = (k, v) => { writeParam(d, p(k), v); return s.send(program.sendParam(null, 0, d, s.ctx)); };
  assert.equal(d[0], 8);
  let out = change('distortion2', 5); assert.deepEqual([out.length, [...out[0]], M.parse(out[1]).programs], [2, [0xc2, 7], 8]); assert.deepEqual(M.programIn(s.u.state.memory, 7), d);
  s.send(system.sendAll.build(M.giveControllers(s.state.memory), s.ctx));
  s.send([M.programChange(3, 2)]); out = change('distortion2', 6); assert.ok(out.length === 2 && cc(out), 'the unit plays another program: selected first'); out = change('distortion2', 7); assert.ok(out.length === 1 && cc(out));
  assert.deepEqual(M.programIn(s.u.state.memory, 7), d); assert.deepEqual(s.state.memory, s.u.state.memory);
  out = change('delay9', 101); const odd = change('delay9', 102); assert.ok(cc(out) !== cc(odd), 'the 253 delay times are more than the controller values'); assert.deepEqual(M.programIn(s.u.state.memory, 7), d);
  s.state.memory[AT.channel + 1] = s.state.memory[AT.channel + 2]; assert.equal(M.controllerOf(s.state.memory, 8, 2), 0, 'a controller of two pages moves both');
  for (const max of [2, 9, 12, 60, 99]) for (let v = 0; v <= max; v++) assert.ok(M.controllerValue(v, max) >= 0);
  M.edit.target = 0;
});
test('GSP-5: nothing goes out before the memory was read', () => {
  const ctx = { channel: 0, data: {} };
  assert.equal(program.sendParam(null, 0, M.start(2), ctx), null); assert.deepEqual(program.sendAll.build(M.start(2), ctx), []); assert.throws(() => program.slots.store(0, 3, ctx, M.start(2)), /Get first/);
  assert.equal(program.slots.writable(0, ctx), false); assert.ok(program.warning(ctx)); assert.match(system.sendAll.question(null, ctx), /not read yet/);
});
test('GSP-5: settings are sent with the programs as read, never those of the page', () => {
  const s = session(), page = M.initMemory(); page.set(M.start(9), 0); page[AT.channel] = 2;
  const m = M.parse(system.sendAll.build(page, s.ctx)[0]).data; assert.deepEqual(M.programIn(m, 0), M.programIn(s.state.memory, 0));
  const g = M.giveControllers(page), links = upTo(M.LINKS).map((i) => g[AT.channel + 1 + i]).filter(Boolean); assert.equal(new Set(links).size, links.length); assert.ok(links.length > 50 && links.every((v) => v > 0 && v < 100));
  const scroll = system.params.find((p) => p.key === 'scroll'); scroll.set(page, 3); assert.deepEqual([page[AT.still], page[AT.showMoved]], [1, 2]);
});
test('GSP-5: messages that hang the unit never go out; a dump that holds such bytes is repaired', () => {
  const bad = (at, v) => { const x = M.initMemory(); x[at] = v; return M.memoryMessage(x); };
  for (const m of [bad(0, 14), bad(98 * PROG, 200), bad(AT.demo, 1), bad(AT.foot, 3), bad(AT.scroll, 4), bad(AT.fsPrograms, 99), bad(AT.current, 120), bad(AT.fsLast, 7)]) {
    assert.ok(def.neverSend(m) && def.skipOnSend(m)); const [f] = def.rewriteOnSend(m); assert.equal(def.neverSend(f), null);
  }
  for (const m of [[0xf0, 0, 0, 0x10, 0, 4, 0x40, 1, 2, 3, 4, 0xf7], [0xf0, 0, 0, 0x10, 0, 4, 0x41, 0, 0xf7], [0xf0, 0, 0, 0x10, 0, 4, 0x41, 0, 14, 0xf7]]) assert.ok(def.neverSend(Uint8Array.from(m)));
  for (const m of [M.requestAll(), M.memoryMessage(M.initMemory()), M.memoryMessage(M.start(13)), M.programChange(98)]) { assert.equal(def.neverSend(m), null); assert.equal(def.rewriteOnSend(m), null); }
});
test('GSP-5: factory programs come from the user\'s firmware, by the start programs behind them', async () => {
  assert.ok(program.slots.cannotRead(1, 0, {})); await assert.rejects(program.slots.fetch({ ctx: {} }, 1, 0), /Load from firmware/);
  const rom = new Uint8Array(32768).fill(0x77), own = Uint8Array.from(upTo(COUNT).flatMap((i) => [...M.start(1 + (i * 5) % 13)]));
  rom.set(own, 0x584a); rom.set(upTo(14).flatMap((c) => [...M.start(c)]), 0x584a + own.length);
  def.firmware.use(await def.firmware.read([{ name: 'x.bin', bytes: rom }]));
  try { assert.equal(program.slots.cannotRead(1), null); assert.deepEqual(await program.slots.fetch({ ctx: {} }, 1, 3), M.start(3)); assert.equal(program.slots.names(1).length, COUNT); } finally { def.firmware.clear(); }
});
test('GSP-5: library items, questions, names of messages, the demo unit', () => {
  const s = session(), whole = M.memoryMessage(s.state.memory, 2), items = def.libraryItems([whole]);
  assert.equal(items.length, COUNT + 1); assert.deepEqual([items[3].object, items.at(-1).object], ['program', 'system']);
  assert.match(def.sendQuestion([whole]), /all 99 programs and the settings/); assert.match(def.sendQuestion([M.memoryMessage(s.state.memory.slice(0, 5 * PROG))]), /programs 1 to 5/);
  assert.equal(def.describe(whole), 'GSP-5 memory: 99 programs and settings'); assert.equal(def.describe([0x90, 1, 2]), null);
  assert.deepEqual(s.u.handle(M.requestAll(2))[0], whole); assert.deepEqual(s.u.handle(M.requestAll(3)), []);
  M.edit.target = 6; const d = M.start(12); assert.deepEqual(program.fromSyx([program.toSyx(d, s.ctx)]), d); M.edit.target = 0;
});
test('GSP-5: the translator keeps its own programs exact and picks a configuration for others', () => {
  for (const c of CONFIGS) assert.deepEqual(program.fromCommon(program.toCommon(M.start(c.v))).data, M.start(c.v));
  const of = (effects) => program.fromCommon({ name: 'A', effects }, M.start(1)).data;
  assert.equal(of({ reverb: { seconds: 3 } })[0], 3); assert.equal(program.toCommon(of({ reverb: { seconds: 3 } })).effects.reverb.seconds, 3);
  assert.equal(of({ reverb: {}, delay: {} })[0], 6); assert.equal(of({ chorus: {} })[0], 1); assert.equal(of({ flanger: {} })[0], 2); assert.equal(of({ reverb: { type: 'GATED' } })[0], 10);
  assert.equal(program.toCommon(of({ delay: { ms: 400 } })).effects.delay.ms, 400); assert.deepEqual(of({}), M.start(1));
});
