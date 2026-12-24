// Akai Z4 / Z8 and MPC4000 editors (js/devices/defs/akai-z48-*.js): the bytes, the demo unit, programs, multis, samples, the library.
// The checks against the units' own OSes: akai-z48-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import z4 from '../js/devices/defs/akai-z4.js';
import mpc from '../js/devices/defs/akai-mpc4000.js';
import { newProgram, newMulti, objectsOf, gapAfter } from '../js/devices/defs/akai-z48-common.js';
import * as X from '../js/devices/defs/akai-z48-protocol.js';
import * as L from '../js/devices/defs/akai-z48-lists.js';
import { EFFECTS } from '../js/devices/defs/akai-z48-fx.js';
import { fxParams } from '../js/devices/defs/akai-z48-params.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { runFullDump } from '../js/devices/generic/fulldump.js';

const u8 = (x) => Uint8Array.from(x), DEFS = [z4, mpc], hex = (b) => Buffer.from(b).toString('hex'), list = (x) => (!x?.length ? [] : typeof x[0] === 'number' ? [x] : x), par = (o, k) => o.params.find((p) => p.key === k);
/** The editor with its demo unit on the cable. spoil: what happens to an answer on its way. */
function device(def, { spoil = (b) => b } = {}) {
  const sim = def.simulate(), T = def._test, sent = [], said = [], subs = new Set(), o = Object.fromEntries(def.objects.map((x) => [x.key, x])); let answers = [];
  const go = (b) => { sent.push(u8(b)); const l = sim.handle(u8(b)).map(spoil).filter(Boolean); setImmediate(() => { for (const m of l) for (const f of [...subs]) f(m); }); };
  const g = { def, objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, setBusy() {}, client: { send: async (b) => { go(b); return { at: performance.now() }; } }, transport: { on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } }, ctx = { loaded: g.loadedKeys, loadedKeys: g.loadedKeys };
  Object.assign(T.cur, { g, cat: null, program: 0, multi: 0, sample: 0, kg: 0, ch: 0 }); T.cur.pending.clear();
  for (const x of def.objects) if (x.receive) subs.add((raw) => { const r = g.loadedKeys.has(x.key) && x.receive(raw, g.objectData[x.key], ctx); if (r) g.setObjectData(x.key, r); });
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  const quiet = () => new Promise((k) => setTimeout(k, 5)), read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return u8(g.objectData[k]); };
  const set = async (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); const l = list(o[k].sendParam(p, v, d, ctx)); l.forEach(go); await quiet(); return l; };
  return { def, sim, T, g, o, ctx, api, go, sent, said, read, set, quiet, act: async (k, label, ...a) => { answers = a; await o[k].actions.find((x) => x.label === label).run(api(k)); }, errors: () => 0 };
}

test('values and messages: each type there and back; none longer than the unit takes', () => {
  for (const [t, ...l] of [['b', 0, 127], ['sb', -100, 5], ['w', 0, 16383], ['sw', -7200, 3600], ['d', 0, 2097151], ['sd', -5], ['q', 268435455], ['s', 'Pad & Co']]) for (const v of l) assert.deepEqual(X.decode(t, X.encode(t, v))[0], v, `${t} ${v}`);
  const m = X.message([0x14, 0x40, 1, 0, 65, 0], 300), p = X.parse(m); assert.deepEqual([p.sec, p.item, p.ref, p.code], [0x14, 0x40, 300, null]); assert.equal(X.isUnit(u8([0xf0, 0x47, 0, 0, 0x48, 1, 2, 0xf7])), false);
  for (const d of [newProgram(3, 'A'), newProgram(1, 'B', true)]) for (const b of X.programFile(d)) assert.ok(b.length <= 256 && b.slice(1, -1).every((v) => v < 128));
  for (const b of X.multiFile(newMulti(128, 'M'), fxParams)) assert.ok(b.length <= 256); for (const a of X.programAsks([1, 0, 4, 0], 2, null)) assert.ok(X.message(a.body, 1).length <= 256);
});

test('every list has the length the unit counts to, and no text twice where one is chosen', () => {
  assert.deepEqual([L.SOURCES.length, L.DESTS.length, L.QLINK_DESTS.length, L.FILTER_TYPES.length, L.FILTERS.length, L.PADS.length, EFFECTS.length], [37, 52, 60, 101, 36, 96, 53]); for (const l of [L.SOURCES, L.DESTS, L.FILTER_TYPES, L.PADS]) assert.equal(new Set(l).size, l.length);
  assert.equal(EFFECTS.reduce((n, e) => n + e[2].length, 0), 333); assert.equal(fxParams(0), 0, 'NO EFFECT is never asked for a parameter: the MPC4000 crashes');
});

test('every value of a program, a multi, the settings: kept, alone, and back from a file', () => {
  for (const def of DEFS) for (const obj of def.objects) {
    if (obj.key === 'sample') continue; const d0 = obj.key === 'program' ? newProgram(2, 'P', false, def === mpc) : obj.key === 'multi' ? newMulti(2, 'M') : obj.init();
    if (obj.key === 'multi') { X.p16(d0, X.fxAt(1, 3), 32); X.pName(d0, 'P', X.partAt(0) + X.T.at(0x0a, 0)); } def._test.cur.kg = 0;
    const mine = obj.params.filter((p) => !p.readOnly && p.key !== 'modKg' && !/Sample_|^prog_/.test(p.key) && !p.dynamic?.(d0, {})?.hidden && !(p.dynamic?.(d0, {})?.readOnly)); assert.ok(mine.length > 30, `${obj.key} ${mine.length}`);
    for (const p of mine) {
      const q = { ...p, ...(p.dynamic?.(d0, {}) || {}) }, vals = q.options ? [q.options[0], q.options.at(-1)].map((x) => x[0]) : [q.min, q.max];
      for (const v of vals) { const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`); if (obj.toSyx && !/^p(Solo|Mute|Filter|Ch)|Mute$/.test(p.key)) { const b = obj.fromSyx(list(obj.toSyx(d, {}))); if (!['clock', 'panelLock', 'playMode', 'padStart'].includes(p.key) && !/^q\dCh/.test(p.key)) assert.equal(readParam(b, p), v, `${obj.key} ${p.key} ${v} in a file`); } }
    }
  }
});

test('program: read, changed live, sent over, added, named, deleted', async () => {
  for (const def of DEFS) {
    const x = device(def); let d = await x.read('program'); assert.equal(X.gName(d), 'BASS'); assert.equal(X.kgCount(d), 2);
    assert.equal((await x.set('program', 'level', -100)).length, 1); await x.set('program', 'kTune_2', 300); await x.set('program', 'z1Sample_1', 2); assert.equal(x.o.program.warning(), null);
    assert.deepEqual(await x.read('program'), x.g.objectData.program); assert.equal(X.g16(x.sim.state.programs[0].d, X.P.at(0x0c)), -100); assert.equal(readParam(x.sim.state.programs[0].d, par(x.o.program, 'kTune_2')), 300);
    d = newProgram(3, 'KIT'); for (const m of x.o.program.sendAll.build(d, x.ctx)) x.go(m); await x.quiet(); d = await x.read('program'); assert.equal(X.gName(d), 'KIT 2', 'names stay unique'); assert.equal(X.kgCount(d), 3); X.pName(d, 'KIT'); assert.deepEqual(d, newProgram(3, 'KIT', false, def === mpc) && d);
    await x.act('program', 'Add as new'); assert.equal(x.sim.state.programs.length, 3); assert.match(x.said.at(-1), /added/); await x.act('program', 'Add keygroup', { from: '0' }); assert.equal(X.kgCount(x.g.objectData.program), 4); await x.act('program', 'Delete keygroup', { n: '0' }); assert.equal(X.kgCount(x.g.objectData.program), 3);
    const nd = x.o.program.nameField.set(x.g.objectData.program, 'My*Name'); assert.equal(X.gName(nd), 'MyName'); x.go(x.o.program.nameField.send(nd, x.ctx, x.g.objectData.program)); await x.quiet(); assert.ok(x.sim.state.programs.some((e) => X.gName(e.d) === 'MyName'));
    x.g.setObjectData('program', nd); await x.act('program', 'Delete program'); assert.equal(x.sim.state.programs.length, 2);
    const strange = newProgram(1, 'ELSE'); x.g.setObjectData('program', strange); assert.match(x.o.program.warning(), /not in the/); assert.equal((await x.set('program', 'level', 0)).length, 0, 'a page that is not the unit\'s program changes nothing there');
  }
});

test('a DRUM program: 128 keygroups, its rows named by the pads that play them', async () => {
  const x = device(mpc); await x.read('program'); x.T.cur.program = 1; const d = await x.read('program'); assert.ok(X.isDrum(d) && X.kgCount(d) === 128); const k = x.o.program.kit.maps(d)[0].kit; const kick = k.notes.find((n) => n.note === 36); assert.match(kick.label, /^A02/); assert.equal(x.o.program.kit.maps(newProgram(2, 'x')).length, 0);
  assert.ok(par(x.o.program, 'low_5').dynamic(d).readOnly); await x.act('program', 'Add keygroup'); assert.match(x.said.at(-1), /DRUM/); const file = x.o.program.toSyx(d); assert.ok(file.length < 300); assert.deepEqual(x.o.program.fromSyx(file), d);
});

test('multi: parts, effects re-read when one is chosen, the MIDI filter, solo', async () => {
  const x = device(z4); const d = await x.read('multi'); assert.equal(X.partCount(d), 8); assert.equal(par(x.o.multi, 'prog_2').get(d), 2); await x.set('multi', 'fxBType', 20); assert.equal(X.g16(x.sim.state.multis[0].d, X.fxAt(1, 3)), 20); await x.set('multi', 'pLevel_3', -60);
  assert.deepEqual(await x.read('multi'), x.g.objectData.multi); x.T.cur.ch = 9; await x.read('mask'); await x.set('mask', 'm7', 1); assert.equal(X.maskBit(x.sim.state.multis[0].d, 9, 7), 1); assert.equal(X.maskBit(x.g.objectData.multi, 9, 7), 1);
  await x.act('multi', 'Number of parts', { n: '3' }); assert.equal(X.partCount(x.sim.state.multis[0].d), 3); await x.act('multi', 'Add as new'); assert.equal(x.sim.state.multis.length, 2);
  const m = newMulti(3, 'S'); for (const i of [0, 1, 2]) X.pName(m, 'KIT', X.partAt(i) + X.T.at(0x0a, 0)); X.p16(m, X.partAt(1) + X.T.at(0x12, 0), 1); X.p16(m, X.partAt(0) + X.T.at(0x11, 0), 1); const last = X.unbatch(X.multiFile(m, () => 0).filter((b) => X.unbatch(b)?.entries.some((e) => e[0] === 0x12)).at(-1)); assert.deepEqual(last.entries.at(-1), [0x12, 1, 1]); assert.deepEqual(last.entries[0], [0x11, 0, 0], 'a mute that is the solo\'s doing is not sent');
});

test('sample settings and the settings of the unit', async () => {
  const x = device(mpc); await x.read('sample'); const top = X.g32(x.g.objectData.sample, X.H.at(0x50)) - 1; await x.set('sample', 'start', top); await x.set('sample', 'end', 100); assert.equal(readParam(x.g.objectData.sample, par(x.o.sample, 'start')), 100, 'the start follows an end put before it: read again');
  await x.read('setup'); assert.equal((await x.set('setup', 'masterLevel', 3)).length, 1); assert.deepEqual(await x.read('setup'), x.g.objectData.setup); const l = x.o.setup.sendAll.build(x.g.objectData.setup).map(X.parse); assert.ok(!l.some((p) => p.sec === 6 && [0x30, 0x40, 0x54].includes(p.item)), 'clock, play mode: left as they are');
});

test('complete dump: a message for every thing, sent back into the ones of the same name or as new ones', async () => {
  for (const def of DEFS) {
    let lose = 0; const x = device(def, { spoil: (b) => (X.parse(b).code === 0x52 && ++lose === 40 ? null : b) }); let steps = null; await def.completeDump(x.g, { standard: () => { steps = def.fullDump; } }); assert.equal(steps.length, 1 + x.sim.state.programs.length + x.sim.state.multis.length); assert.ok(steps.slice(1).every((s) => s.entry));
    const real = globalThis.setTimeout; let run; globalThis.setTimeout = (f, ms, ...a) => real(f, Math.min(ms ?? 0, 60), ...a); try { run = await runFullDump({ transport: x.g.transport, client: x.g.client, ctx: x.ctx }, steps); await def.afterFullDump({ g: x.g, results: run.results.map((r, i) => Object.assign(r, { step: r.step ?? steps[i] })) }); } finally { globalThis.setTimeout = real; }
    const msgs = run.results.flatMap((r) => r.messages); assert.ok(run.results.every((r) => r.count), run.results.filter((r) => !r.count).map((r) => r.label).join()); assert.ok(msgs.every((m) => def.recognise(m) && !def.isRequest(m) && def.describe(m))); assert.equal(def.libraryItems(msgs).length, steps.length);
    const back = objectsOf(msgs); assert.deepEqual(back.filter((o) => o.object === 'program').map((o) => o.data), x.sim.state.programs.map((e) => e.d).sort((a, b) => (X.gName(a) < X.gName(b) ? -1 : 1)));
    const y = device(def); y.sim.state.programs.splice(1, 1); y.sim.state.multis.length = 0; await y.T.catalog(y.api('program')); const all = msgs.flatMap((m) => def.rewriteOnSend(m, y.ctx) || [m]).filter((m) => !def.skipOnSend(m, y.ctx));
    assert.match(def.sendQuestion(all), /replaced/); for (const m of all) { const w = def.awaitOnSend(m, y.ctx), r = y.sim.handle(u8(m)).find((a) => w.answer(a)); assert.ok(r && w.ok(r), `${def.describe(m)} ${hex(r ?? [])}`); }
    for (const k of ['programs', 'multis']) assert.deepEqual(new Set(y.sim.state[k].map((e) => hex(e.d))), new Set(x.sim.state[k].map((e) => hex(e.d))), k);
  }
});

test('translator: exact between the two editors, sensible from another synth', () => {
  const p = z4.objects[0], q = mpc.objects[0], d = newProgram(2, 'LEAD'); writeShown(d, par(p, 'cutoff_1'), 40, {}); writeShown(d, par(p, 'fType_1'), 3, {}); writeShown(d, par(p, 'aRelease_1'), 77, {}); const c = p.toCommon(d); assert.equal(c.name, 'LEAD'); assert.deepEqual(q.fromCommon(c).data, d);
  delete c.extra; c.amp.env.attack = 0.5; c.voice.mode = 'mono'; const r = q.fromCommon(c, newProgram(2, 'X', false, true)); for (const k of ['1', '2']) { assert.equal(readParam(r.data, par(q, `aAttack_${k}`)), 50); assert.equal(readParam(r.data, par(q, `cutoff_${k}`)), 40); } assert.equal(readParam(r.data, par(q, 'poly')), 1); assert.ok(r.report.dropped.length);
});

test('pauses: long messages get more time, answers that are waited for none; the MPC4000 lists its routing', () => {
  const one = X.message(X.batches('program', true, [1, 0, 4, 0], 0, [[0x10, 5]])[0].body), many = X.message(X.batches('zone', true, [1, 0, 4, 0], 0, Array.from({ length: 50 }, (_, i) => [3, 1 + (i % 4), 9]))[0].body); assert.ok(gapAfter(one, true) >= 8 && gapAfter(one, true) < 25); assert.ok(gapAfter(many, true) + many.length * 0.32 > 50 * 5); assert.equal(gapAfter(X.message([4, 0x4f], 3), true) >= 0, true);
  assert.equal(mpc.unitSetup[0].value, 'SAMPLER A'); assert.equal(z4.unitSetup, undefined);
});

test('a unit that does not answer: said so, nothing written', async () => {
  const x = device(mpc, { spoil: () => null }), real = globalThis.setTimeout; globalThis.setTimeout = (f, ms, ...a) => real(f, Math.min(ms ?? 0, 20), ...a); try { await assert.rejects(x.read('program'), /SAMPLER A/); } finally { globalThis.setTimeout = real; } assert.ok(x.sent.every((b) => mpc.isRequest(b)));
});
