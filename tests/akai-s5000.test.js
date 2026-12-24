// Akai S5000 / S6000 editor (js/devices/defs/akai-s5000*.js): the bytes, the demo unit, programs, multis, effects, samples, files.
// The checks against the unit's own OS: akai-s5000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { newProgram, newMulti, objectsOf, gapAfter } from '../js/devices/defs/akai-s5000.js';
import * as X from '../js/devices/defs/akai-s5000-protocol.js';
import * as L from '../js/devices/defs/akai-s5000-lists.js';
import { TYPES, SLOT_TYPES, paramCount, defaults } from '../js/devices/defs/akai-s5000-fx.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';

const u8 = (x) => Uint8Array.from(x), list = (x) => (!x?.length ? [] : typeof x[0] === 'number' ? [x] : x), par = (o, k) => o.params.find((p) => p.key === k);
/** The editor with its demo unit on the cable. spoil: what happens to an answer on its way. */
function device({ spoil = (b) => b } = {}) {
  const sim = def.simulate(), T = def._test, sent = [], said = [], subs = new Set(), o = Object.fromEntries(def.objects.map((x) => [x.key, x])); let answers = [];
  const go = (b) => { sent.push(u8(b)); const l = sim.handle(u8(b)).map(spoil).filter(Boolean); setImmediate(() => { for (const m of l) for (const f of [...subs]) f(m); }); };
  const g = { def, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy() {}, client: { send: async (b) => { go(b); return { at: performance.now() }; } }, transport: { on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } }, ctx = { loaded: g.loadedKeys, loadedKeys: g.loadedKeys };
  Object.assign(T.cur, { g, cat: null, program: 0, multi: 0, sample: 0 }); T.cur.pending.clear(); T.timing.ms = 300;
  for (const x of def.objects) if (x.receive) subs.add((raw) => { const r = g.loadedKeys.has(x.key) && x.receive(raw, g.objectData[x.key], ctx); if (r) g.setObjectData(x.key, r); });
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  const quiet = () => new Promise((k) => setTimeout(k, 5)), read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return u8(g.objectData[k]); };
  const set = async (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); const l = list(o[k].sendParam(p, v, d, ctx)); l.forEach(go); await quiet(); return l; };
  return { sim, T, g, o, ctx, api, go, sent, said, read, set, quiet, act: async (k, label, ...a) => { answers = a; return o[k].actions.find((x) => x.label === label).run(api(k)); } };
}
const [program, multi] = def.objects, val = (d, p) => readParam(d, p, {});

test('values and messages: there and back; none longer than the unit takes', () => {
  for (const [t, ...l] of [['b', 0, 127], ['s', -100, 0, 50], ['h', -9999, 0, 9999], ['l', 0, 268435455]]) for (const v of l) assert.equal(X.decode(t, X.encode(t, v)), v, `${t} ${v}`);
  const m = X.message([0x2a, 0, 1, 0x14], 300), p = X.parse(m); assert.deepEqual([p.ref, p.code], [300, null]); assert.equal(X.isUnit(u8([0xf0, 0x47, 0, 0, 0x48, 1, 2, 0xf7])), false);
  for (const b of [...X.programFile(newProgram(3, 'A')), ...X.multiFile(newMulti(128, 'M'))]) assert.ok(b.length <= 249 && b.slice(1, -1).every((v) => v < 128));
  for (const a of [...X.programAsks(1, 2), ...X.partsAsks(0, 128), ...X.fxAsks(0)]) assert.ok(X.message(a.body, 1).length <= 249);
});

test('lists have the length the unit counts to, each text once', () => {
  assert.deepEqual([L.FILTERS.length, L.CH32.length, L.NUMBER.length, L.SCALES.length > 5, Object.keys(TYPES).length], [L.FILTERS.length, 32, 129, true, 16]); for (const l of [L.FILTERS, L.CH32, L.LFO_WAVE, L.SCALES]) assert.equal(new Set(l.map((x) => x[1])).size, l.length);
  for (const l of SLOT_TYPES.flat(2)) assert.equal(defaults(l).length, paramCount(l)); assert.equal(L.noteName(60), 'C3'); assert.equal(L.noteName(21), 'A-1');
});

test('every value of a program and a multi: kept, and back from a file', () => {
  for (const o of [program, multi]) {
    const d0 = o === program ? newProgram(2, 'P') : newMulti(32, 'M'); let n = 0;
    for (const p of o.params) {
      const q = { ...p, ...(p.dynamic?.(d0, {}) || {}) }; if (q.readOnly || q.hidden || /Sample_|^prog_|Mute|Solo|^mute\d/.test(p.key)) continue; // (the mutes of the effects belong to the unit, not to a multi)
      n++;
      for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) { const d = u8(d0); writeShown(d, p, v, {}); assert.equal(val(d, p), v, `${o.key} ${p.key} ${v}`); assert.equal(val(o.fromSyx(o.toSyx(d)), p), v, `${o.key} ${p.key} ${v} in a file`); }
    }
    assert.ok(n > 100, `${o.key} ${n}`);
  }
});

test('a file holds only what a new one lacks; the names go with it', () => {
  assert.equal(X.programFile(newProgram(99, 'NEW')).length, 1); const d = newProgram(2, 'Two'); X.pName(d, 'WAVE', X.zoneAt(1, 3)); X.p16(d, X.kgAt(1) + X.K.at(4), 60); const f = X.programFile(d); assert.equal(f.length, 3); assert.deepEqual(program.fromSyx(f), d); assert.ok(f.every((b) => def.recognise(b)));
  const m = newMulti(64, 'M'); X.pName(m, 'Two', X.partAt(5)); X.p16(m, X.partAt(5) + X.T.at(0x12), 1); X.p16(m, X.partAt(6) + X.T.at(0x11), 1); const g = X.multiFile(m); assert.ok(!g.some((b) => X.unbatch(b)?.entries.some((e) => e[0] === 0x11)), 'mutes that a solo makes are not sent'); assert.equal(X.partCount(multi.fromSyx(g)), 64);
  assert.equal(objectsOf([...f, ...g]).length, 2); assert.deepEqual(def.libraryItems([...f, ...g]).map((i) => i.name), ['Two', 'M']);
});

test('program: read, changed live, sent over, added, keygroups, named, deleted', async () => {
  const x = device(); let d = await x.read('program'); assert.equal(X.gName(d), 'BASS'); assert.equal(X.kgCount(d), 2); assert.equal(program.warning(), null);
  assert.equal((await x.set('program', 'high_1', 40)).length, 2, 'its limits are asked for again'); await x.set('program', 'z1Pan_2', 20); assert.deepEqual(await x.read('program'), x.g.objectData.program);
  await x.set('program', 'z2Solo_1', 1); assert.deepEqual([1, 2, 3, 4].map((z) => val(x.g.objectData.program, par(program, `z${z}Mute_1`))), [1, 0, 1, 1], 'a solo mutes the other zones'); await x.set('program', 'z2Solo_1', 0); assert.equal(val(x.g.objectData.program, par(program, 'z1Mute_1')), 0);
  d = newProgram(3, 'KIT'); X.p16(d, X.kgAt(2) + X.K.at(4), 50); x.g.setObjectData('program', d); for (const m of program.sendAll.build(d, x.ctx)) x.go(m); await x.quiet(); const back = await x.read('program'); assert.equal(X.gName(back), 'KIT 2', 'names stay unique'); assert.deepEqual(back.subarray(X.NAME), d.subarray(X.NAME)); assert.equal(x.sim.state.programs.length, 2);
  await x.act('program', 'Add as new'); assert.equal(x.sim.state.programs.length, 3); assert.match(x.said.at(-1), /added/);
  await x.act('program', 'Add keygroup', { from: '2' }); d = await x.read('program'); assert.equal(X.kgCount(d), 4); assert.equal(X.g16(d, X.kgAt(3) + X.K.at(4)), 50); await x.act('program', 'Delete keygroup', { n: '0' }); const e = await x.read('program'); assert.deepEqual(e.subarray(X.kgAt(0)), d.subarray(X.kgAt(1)), 'the first one went');
  const nd = program.nameField.set(e, 'My*Name'); assert.equal(X.gName(nd), 'MyName'); x.go(program.nameField.send(nd, x.ctx, e)); x.g.setObjectData('program', nd); await x.quiet(); assert.ok(x.sim.state.programs.some((p) => X.gName(p) === 'MyName')); await x.act('program', 'Delete program'); assert.equal(x.sim.state.programs.length, 2);
  x.g.setObjectData('program', newProgram(1, 'ELSE')); assert.match(program.warning(), /not in the/); assert.equal((await x.set('program', 'high_1', 90)).length, 0, 'what is not in the unit changes nothing there');
});

test('multi: parts, solo, effects read again when another is chosen; new, sent over with another size', async () => {
  const x = device(); let d = await x.read('multi'); assert.equal(X.partCount(d), 32); assert.equal(multi.multi.count(d), 32); await x.set('multi', 'fx02Type', 8); await x.set('multi', 'fx02P1', par(multi, 'fx02P1').dynamic(x.g.objectData.multi).options?.[1][0] ?? 1); assert.deepEqual(await x.read('multi'), x.g.objectData.multi);
  await x.set('multi', 'fx02Type', 2); assert.deepEqual(await x.read('multi'), x.g.objectData.multi, 'nothing of the effect before is left'); await x.set('multi', 'pSolo_2', 1); assert.equal(val(x.g.objectData.multi, par(multi, 'pMute_1')), 1);
  await x.act('multi', 'New multi', { name: 'BIG', n: '128' }); d = await x.read('multi'); assert.equal(X.partCount(d), 128); const n = newMulti(64, 'SMALL'); X.pName(n, 'KIT', X.partAt(1)); x.g.setObjectData('multi', n); for (const m of multi.sendAll.build(n, x.ctx)) x.go(m); await x.quiet(); assert.deepEqual(await x.read('multi'), n); assert.equal(x.sim.state.multis.length, 2);
  await x.act('multi', 'Delete multi'); assert.equal(x.sim.state.multis.length, 1);
});

test('without the effects board: no effects are asked for or sent', async () => { const x = device(); x.sim.state.board = false; const d = await x.read('multi'); assert.equal(X.g16(d, X.BOARD_AT), 0); assert.ok(!X.multiFile(d).some((b) => X.parse(b).sec === 0x32)); });

test('sample settings and the settings of the unit', async () => {
  const x = device(); await x.read('sample'); await x.set('sample', 'end', 20000); assert.deepEqual(await x.read('sample'), x.g.objectData.sample, 'a loop cut by an end is read again'); await x.act('sample', 'Play');
  await x.read('setup'); const setup = x.o.setup, unknown = setup.params.filter((p) => !p.readOnly && val(x.g.objectData.setup, p) === -1); assert.ok(unknown.length > 100, 'what the unit does not tell stands as not known'); assert.equal(setup.sendAll.build(x.g.objectData.setup).length, 1, 'and is not sent'); assert.equal((await x.set('setup', unknown.at(-1).key, 1)).length, 1); await x.read('setup'); assert.equal(val(x.g.objectData.setup, unknown.at(-1)), 1, 'what was chosen stays');
  await x.act('setup', 'Set the clock'); assert.equal(x.sim.state.clock.length, 8);
});

test('complete dump: sent back into those of the same name, and as new ones', async () => {
  const x = device(); await x.T.survey(x.g); const steps = def.fullDump, real = globalThis.setTimeout; let run; assert.ok(steps.every((t) => t.entry)); globalThis.setTimeout = (f, ms, ...a) => real(f, Math.min(ms ?? 0, 60), ...a);
  try { run = await runFullDump({ transport: x.g.transport, client: x.g.client, ctx: x.ctx }, steps); await def.afterFullDump({ g: x.g, results: run.results.map((r, i) => Object.assign(r, { step: r.step ?? steps[i] })) }); } finally { globalThis.setTimeout = real; }
  const before = [x.sim.state.programs, x.sim.state.multis].map((l) => l.map(u8)), l = run.results.flatMap((r) => r.messages); assert.ok(l.every((m) => def.recognise(m) && !def.isRequest(m) && def.describe(m))); assert.equal(objectsOf(l).length, 3);
  const back = async () => { for (const m of l) for (const q of def.rewriteOnSend(m, x.ctx) || [m]) { assert.equal(def.skipOnSend(q, x.ctx), null); x.go(q); } await x.quiet(); };
  await back(); assert.deepEqual([x.sim.state.programs, x.sim.state.multis].map((s) => s.map(u8)), before); x.sim.state.programs.length = x.sim.state.multis.length = 0; await x.T.catalog(x.api('program')); await back(); assert.deepEqual([x.sim.state.programs, x.sim.state.multis].map((s) => s.map(u8)), before);
});

test('translator: exact between its own programs, usable for another', () => {
  const d = newProgram(1, 'T'); X.p16(d, X.kgAt(0) + X.K.at(0x21), 37); const c = program.toCommon(d), e = program.fromCommon(c); assert.deepEqual(e.data, d); delete c.extra; c.amp.env.attack = 0.5; const f = program.fromCommon(c, newProgram(2, 'X')); assert.equal(val(f.data, par(program, 'aAttack_1')), 50); assert.equal(val(f.data, par(program, 'aAttack_2')), 50); assert.ok(f.report.dropped.length + f.report.mapped.length); assert.equal(X.g16(e.data, X.kgAt(0) + X.K.at(0x21)), 37);
});

test('pauses: more for long messages of a program and for effects, none where an answer is waited for', () => {
  const one = X.message(X.bodies('keygroup', 0, 1, [[0x21, 5]])[0].body), many = X.message(X.bodies('keygroup', 0, 1, Array.from({ length: 40 }, () => [0x21, 5]))[0].body); assert.ok(gapAfter(many) > gapAfter(one) + 200); assert.ok(gapAfter(X.message([0x32, 0, 0, 0x30, 0, 2, 3])) >= 100); assert.equal(gapAfter(X.message([0x0a, 0x03, 1, 65, 0], 5)), 0);
});

test('a unit that does not answer or loses answers: said so, nothing written', async () => {
  const x = device({ spoil: () => null }); await assert.rejects(x.read('program'), /does not answer/); let n = 0; const y = device({ spoil: (b) => (X.parse(b).code === 0x52 && ++n === 8 ? null : b) }); await assert.rejects(y.read('program'), /did not send/); assert.ok(!y.g.loadedKeys.has('program')); assert.ok(y.sent.every((b) => def.isRequest(b)));
});
