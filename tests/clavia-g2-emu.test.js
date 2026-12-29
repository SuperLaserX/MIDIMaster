// The Nord Modular G2 editor against the unit's own OS 1.62 in an emulator (tools/clavia/g2/emu.mjs). Skipped without it. The
// OS judges every message: what it holds afterwards is read apart from the editor.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/clavia-g2-format.js';
import * as X from '../js/devices/defs/clavia-g2-protocol.js';
import * as S from '../js/devices/defs/clavia-g2-sysex.js';
import * as D from '../js/devices/defs/clavia-g2-data.js';
import { MODULES } from '../js/devices/defs/clavia-g2-modules.js';
import { maxOf } from '../js/devices/defs/clavia-g2-kit.js';
import { FakeG2, demoPatch } from '../js/devices/defs/clavia-g2-sim.js';
import def from '../js/devices/defs/clavia-nord-modular-g2.js';
import { openUnit, plain, held, editor, rest, unlike } from './helpers/g2.mjs';

const lab = await import('../tools/clavia/g2/emu.mjs').catch(() => null), lab2 = await import('../tools/clavia/g2/callos.mjs').catch(() => null), skip = !lab?.present?.();
/** The USB socket of the pretend unit, with the real OS behind it. */
class OsG2 extends FakeG2 {
  constructor() { super(); this.os = lab.start(); }
  handle(m) {
    const { os } = this, quiet = m[1] & 0x10; os.bulk(lab.frame(m)); const out = [];
    if (quiet) { os.b.run(2e5); return out; }
    for (let n = 0; n < 60; n++) { let a; try { a = lab.message(os, n ? 3e7 : 6e7).slice(0, -2); } catch { break; } if (a.length < 3) continue; out.push(a); if (X.isAnswer(a)) break; } return out;
  }
  midi(m, run = 4e7) { const { b } = this.os; b.midiOut.length = 0; b.midiIn.push(...m); const out = []; let quiet = 0; for (let n = 0; n < 60 && quiet < 6; n++) { const had = b.midiOut.length; b.run(run / 10); quiet = b.midiOut.length === had ? quiet + 1 : 0; } let one = null; for (const x of b.midiOut) { if (x === 0xf0) one = [x]; else if (one) { one.push(x); if (x === 0xf7) { out.push(one); one = null; } } } return out; }
}
const say = (unit) => (m) => unit.handle(m), same = (o, what, i = o.u.at) => assert.deepEqual(unlike(plain(held(say(o.unit), i)), plain(structuredClone(o.u.slots[i].want))).slice(0, 5), [], what);
const mix = (p, seed) => { let s = seed; const R = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; }; for (const A of p.areas) for (const m of A.modules) { const M = MODULES[m.type]; m.vars = m.vars.map((v) => v.map((_, i) => R(M.params[i][1] + 1))); m.values = [...m.vars[p.head.variation], ...M.modes.map((_, i) => R(maxOf(m.type, M.params.length + i) + 1))]; } return p; };

test('the editor and the OS agree', { skip, timeout: 1500e3 }, async (t) => {
  const o = await openUnit(def, { unit: new OsG2() }), { u, unit, g } = o; const clean = (what) => { assert.deepEqual(o.errors, [], what); };
  await t.test('every module, with other values in every variation, goes in and comes back', async () => {
    const types = Object.keys(MODULES).map(Number); for (let i = 0; i < types.length; i += 24) { const p = F.emptyPatch(`Types ${i}`); types.slice(i, i + 24).forEach((ty, n) => p.areas[ty === 127 ? 0 : 1].modules.push(F.newModule(ty, n + 1, n % 8, Math.floor(n / 8) * 12, `T${ty}`))); await u.load(mix(p, i + 1)); await o.settled(); same(o, `types from ${types[i]}`); } clean('types');
  });
  await t.test('edits as the pages make them, one after the other', async () => { const big = F.emptyPatch('Too many'); for (let i = 0; i < 128; i++) big.areas[1].modules.push(F.newModule(7, i + 1, i % 8, Math.floor(i / 8) * 4, `m${i}`)); await assert.rejects(u.L.ask(X.edit.upload(0, 'Too many', F.bytesOf(big)), (m) => m[3] === 0x36, 9000), /refused/); await u.load(demoPatch(1)); await o.settled(); for (const seed of [5, 6]) { const go = editor(u, seed), did = []; for (let i = 0; i < 70; i++) { did.push(go()); if (i % 5 === 4) { await o.settled(); same(o, `${seed} ${i} ${did.slice(-5)}`); } } } clean('edits'); });
  await t.test('module colours: all 25, one by one and with a whole patch', async () => {
    const p = F.emptyPatch('Colours'); for (let i = 0; i < 25; i++) p.areas[1].modules.push(F.newModule(7, i + 1, i % 5, Math.floor(i / 5) * 5, `C${i}`)); await u.load(p); await o.settled(); const told = () => held(say(unit), u.at).areas[1].modules.map((m) => m.color).join();
    u.change(null, (q) => { q.areas[1].modules.forEach((m, i) => { m.color = i; }); }); await o.settled(); assert.equal(told(), Array.from({ length: 25 }, (_, i) => i).join()); u.step(true); await o.settled(); assert.equal(told(), Array(25).fill(0).join()); u.step(false); await o.settled(); await u.load(structuredClone(u.patch)); await o.settled(); assert.equal(told(), Array.from({ length: 25 }, (_, i) => i).join()); clean('colours');
  });
  await t.test('clock start: the OS takes it from no message, and no note starts the clock', async () => {
    const { b } = unit.os, at = () => b.read32(0x302a7c70) >>> 0, call = lab2.caller(unit.os), q = structuredClone(u.perf); q.trig = 1; await u.L.ask(X.edit.perf(F.perfSection(q)), X.isDone); assert.equal((await u.readPerf()).trig, 0);
    call(0x30024cd6, at(), 1, (b.read32(0x302aa610) >>> 0) >>> 16); assert.equal((await u.readPerf()).trig, 1); b.midiIn.push(0x90, 60, 100, 0x80, 60, 0); b.run(4e7); assert.equal((await u.readPerf()).run, 0); await u.L.ask(X.edit.perf(F.perfSection({ ...q, trig: 1 })), X.isDone); assert.equal((await u.readPerf()).trig, 0);
  });
  await t.test('a knob turned on the unit is told and shown', async () => { await u.load(demoPatch(0)); await o.settled(); assert.ok(u.slot.version != null); clean('news'); });
  await t.test('memory: store, names, load, straight into a place, clear, protection', async () => {
    u.change(null, (p) => { p.name = 'In memory'; p.head.category = 5; }); await u.store(3, 100); assert.deepEqual((await u.names('patch', 3)).get(100), ['In memory', 5]); const kept = plain(structuredClone(u.patch)); await u.load(F.emptyPatch('Other')); await u.recall(3, 100); await o.settled(); assert.deepEqual(unlike(plain(structuredClone(u.patch)), kept), []);
    const x = demoPatch(4); await u.keep('patch', { patch: x }, 31, 127); assert.deepEqual(unlike(plain((await u.stored('patch', 31, 127)).patch), plain(x)), []); assert.equal(await u.stored('patch', 31, 126), null); await assert.rejects(u.recall(31, 126), /empty/); await u.clear('patch', 31, 127); assert.equal(await u.stored('patch', 31, 127), null);
    const d = await u.settings(); d[D.AT.protect] |= 128; u.saveSettings(d); await rest(200); await u.L.line; await assert.rejects(u.store(0, 0), /Memory Protect/); await assert.rejects(u.keep('patch', { patch: x }, 0, 0), /Memory Protect/); d[D.AT.protect] &= 127; u.saveSettings(d); await rest(200); await u.L.line; clean('memory');
  });
  await t.test('every setting of the unit is kept as it was set', async () => {
    const S2 = def.objects[2], first = await u.settings(); const want = Uint8Array.from(first); for (const p of S2.params) { if (p.key === 'mode' || p.readOnly) continue; const v = p.options ? p.options.at(-1)[0] : p.max; if (p.set) p.set(want, v); else want[p.offset] = v; }
    const w = D.withName(want, 'My G2'); want[D.AT.clock] |= 128; await u.L.ask(X.edit.settings(D.settingsOut(D.withName(want, 'My G2'))), X.isDone); const got = await u.settings(); await u.L.ask(X.edit.settings(D.settingsOut(first)), X.isDone); for (const p of S2.params) { const r = (d) => (p.get ? p.get(d) : d[p.offset]); assert.equal(r(got), r(w), p.label); } assert.equal(D.nameOf(got), 'My G2'); for (const m of [1, 0]) { await u.mode(m); assert.equal((await u.settings())[D.AT.mode] >> 7, m); } await rest(600); await o.settled(); clean('settings');
  });
  await t.test('performance: head, slots, global knobs, whole, stored', async () => {
    for (let i = 0; i < 4; i++) await u.load(demoPatch(i), i); await u.readPerf(); u.changePerf((q) => { q.tempo = 133; q.zones = 1; q.global = 1; q.slots.forEach((s, i) => Object.assign(s, { on: 1, keyboard: i & 1, hold: i >> 1, low: 10 * i, high: 60 + i })); q.name = 'Night'; q.knobs[17] = { area: 1, module: 2, param: 0, led: 0, slot: 0 }; q.knobs[119] = { area: 1, module: 1, param: 0, led: 0, slot: 3 }; }); await o.settled(); const want = structuredClone(u.perf), look = async () => { const q = await u.readPerf(); return { ...q, slots: q.slots.map((s, i) => ({ ...s, name: '', bank: 0, place: 0, n: i })) }; }, plainPerf = { ...want, slots: want.slots.map((s, i) => ({ ...s, name: '', bank: 0, place: 0, n: i })) };
    assert.deepEqual(unlike(await look(), plainPerf), [], 'head'); await u.storePerf(7, 3); assert.equal((await u.names('perf', 7)).get(3)[0], 'Night'); const st = await u.stored('perf', 7, 3); assert.equal(st.perf.tempo, 133); assert.deepEqual(st.patches.map((p) => p.name), [0, 1, 2, 3].map((i) => demoPatch(i).name));
    await u.load(F.emptyPatch('Gone'), 1); await u.recallPerf(7, 3); await rest(600); await o.settled(); assert.equal(u.slots[1].want.name, demoPatch(1).name); u.perf.tempo = 90; await u.sendPerf(); await rest(600); await o.settled(); assert.equal((await u.readPerf()).tempo, 90); for (let i = 0; i < 4; i++) { if (!u.slots[i].known) await u.read(i); assert.deepEqual(unlike(plain(held(say(unit), i)), plain(demoPatch(i))), [], `slot ${i}`); } clean('performance');
  });
  await t.test('MIDI: the OS sends what the editor reads, and takes what the editor sends', async () => {
    const p = demoPatch(5); await u.load(p, 0); const dump = unit.midi(S.request.slot(0)), [x] = S.undump(dump); assert.ok(x?.patch, `no patch in ${dump.length} messages`); assert.deepEqual(unlike(plain(x.patch), plain(p)), []);
    p.name = 'By SysEx'; p.areas[1].modules[0].name = 'Renamed'; for (const m of S.patchDump(p, 2)) unit.midi(Array.from(m)); assert.deepEqual(unlike(plain(held(say(unit), 2)), plain(p)), []); const bad = S.patchDump(demoPatch(1), 2).map((m) => Array.from(m)); bad[0][60] ^= 1; for (const m of bad) unit.midi(m); assert.equal(held(say(unit), 2).name, 'By SysEx');
    const [y] = S.undump(unit.midi(S.request.storedPerf(7, 3), 4e8)); assert.equal(y.perf.name, 'Night');
  });
  g.emit('destroyed');
});

