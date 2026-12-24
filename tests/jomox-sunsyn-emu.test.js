// The SunSyn editor against the SunSyn's own OS 2.02 in an emulator (tools/jomox/sunsyn.mjs): the controllers, the memory's
// way there and back, the display's texts. Skipped without the OS image and the factory dump under re/. The factory sounds
// are only read at run time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as M from '../js/devices/defs/jomox-sunsyn-memory.js';
import { PARAMS, MULTI_PARAMS, SETTINGS_PARAMS, singleControllers, slideTime, bpmWord, speedWord, fromKnob } from '../js/devices/defs/jomox-sunsyn-params.js';
import { controller } from '../js/devices/defs/jomox-sunsyn-sim.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/jomox/sunsyn.mjs', import.meta.url), FACTORY = new URL('../re/jomox/sunsyn/docs/Sun20FactPresets.mid', import.meta.url);
const tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = !tool?.haveImage() || !existsSync(FACTORY) ? 'needs tools/jomox and the files under re/jomox/sunsyn' : false;
const P = new Map(PARAMS.map((p) => [p.key, p])), Q = new Map(MULTI_PARAMS.map((p) => [p.key, p]));
const KEY = { menu: 0x0b, page: 0x16, store: 0x1c, rco1: 9, rco2: 0x0a, lfo1: 0x1e, lfo2: 0x1f, route: 0x22, type: 0x19, s1: 0x0c, s2: 0x0d, s3: 0x0e, s4: 0x0f };

let started = null;
/** The unit after its start, every reception on; each test begins there. */
function unit() {
  if (!started) {
    const u = new tool.SunSyn({ memory: tool.memoryOf(tool.dumpOf(FACTORY)) });
    u.ram[0xfff1] |= 0xff00; u.run(7000); u.takeTx();
    started = { u, s: u.save() };
  }
  return started.u.load(started.s);
}
const press = (u, ...keys) => { for (const k of keys) u.key(0x88, KEY[k], 80); return u; };
const bytes = (u, at, n) => Uint8Array.from({ length: n * 2 }, (_, i) => u.ram[at + (i >> 1)] >> 8 * (i & 1));
const stored = (u, n) => bytes(u, 0x8500 + 64 * n, 64);
/** The sound that is chosen, single `n`, as Store on the unit keeps it. The unit goes on as if nothing was stored. */
const edit = (u, n = 0) => { const s = u.save(); press(u, 'store', 's4'); u.run(150); const d = stored(u, n); u.load(s); return d; };
const put = (u, at, d) => { for (let i = 0; i < d.length; i += 2) u.ram[at + (i >> 1)] = d[i] | d[i + 1] << 8; };
/** Without the bits the unit sets by itself (word 20, bits 13-15) and the numbers behind what is off. */
const plain = (d) => {
  const o = Uint8Array.from(d); o[0x41] &= 0x1f;
  for (let r = 1; r <= 4; r++) for (const k of ['s1', 's2', 'dst']) { const p = P.get(`r${r}.${k}`); if (readParam(o, p) === 8) { writeParam(o, p, 0); writeParam(o, p, 8); } }
  return Array.from(o);
};
const fields = (u) => u.line2.trim().split(/\s+/);
/** Our single in place 0, chosen. */
const chosen = (d) => { const u = unit(); put(u, 0x8500, d); u.midi([0xc0, 0, 0xb0, 119, 0], 150); return u; };

test('every controller does in the unit what the demo unit does', { skip }, () => {
  const u = chosen(M.initSingle()), s = u.save();
  assert.deepEqual(plain(edit(u)), plain(M.initSingle()), 'the chosen single is in the voice');
  const uses = new Set([5, 10, 14, 15, ...Array(11).keys()].map((n) => (n < 11 && ![5, 10].includes(n) ? n + 20 : n)));
  [31, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 65, 68, 102, 103].forEach((n) => uses.add(n));
  const check = (list, word) => { u.load(s); const d = M.initSingle(), st = { element: 0 }; for (const [n, v] of list) { u.midi([0xb0, n, v], 12 + slideTime([0xb0, n])); controller(d, n, v, st); } assert.deepEqual(plain(edit(u)), plain(d), word); };
  for (const n of uses) for (const v of n === 31 || n === 62 || n === 68 ? [0, 1, 5, 8] : n === 63 ? [1, 4, 8] : [0, 1, 37, 64, 127]) check([[n, v]], `controller ${n} at ${v}`);
  for (let v = 0; v < 44; v++) check([[88, v]], `the switch controller at ${v}`);
  for (let e = 0; e < 4; e++) check([[75, e], [31, 3], [62, 6], [63, 5], [68, 4]], `routing element ${e + 1}`), check([[75, e], [63, 5], [75, e], [68, 4]], `routing element ${e + 1} chosen again`);
});

test('a whole single through its controllers, right after a program change', { skip }, () => {
  const u = chosen(M.initSingle()), s = u.save();
  let x = 7; const next = (n) => { x = (x * 1103515245 + 12345) >>> 0; return (x >>> 8) % n; };
  for (let round = 0; round < 6; round++) {
    const d = M.initSingle();
    for (const p of PARAMS) { if (!p.send || p.key === 'rco1.wave' || p.key === 'rco2.wave') continue; const r = paramRange(p, d); writeParam(d, p, p.options ? p.options[next(p.options.length)][0] : p.max === 255 ? 2 * next(128) : r.min + next(r.max - r.min + 1)); }
    // the way from a knob's 7 bits: a delay is kept the other way round
    for (const n of [1, 2]) { const p = P.get(`lfo${n}.delay`); writeParam(d, p, readParam(d, p) & 0xfe); }
    u.load(s); u.midi([[0xc0, 0], [0xb0, 119, 0]].flat(), 100); for (const m of singleControllers(d, { channel: 0 })) u.midi(m, slideTime(m)); u.run(40);
    assert.equal(u.cpu.lost, 0);
    const now = edit(u); for (const p of PARAMS) if (p.send && p.key !== 'morph') assert.equal(readParam(now, p), readParam(d, p), `${p.key}, round ${round}`);
  }
});

test('the unit\'s knobs arrive on the page', { skip }, () => {
  const u = chosen(M.initSingle()); let d = edit(u), moved = 0; u.takeTx();
  for (let k = 0xa0; k < 0xc2; k++) {
    if (k === 0xbb) continue; // Morph: it puts the filter back between its scenes
    u.key(k, 90, 130); const tx = u.takeTx().filter((b) => b !== 0xb0); // running status
    for (let i = -1; i + 2 < tx.length; i += 2) { const n = fromKnob(d, tx[i + 1], tx[i + 2]); if (n) { d = n; moved++; } }
  }
  assert.ok(moved > 25, `${moved} knobs`);
  const now = edit(u); for (const p of PARAMS) if (p.send) assert.equal(readParam(now, p), readParam(d, p), p.key);
});

test('LFO speeds and tempo are the unit\'s own sums', { skip }, () => {
  const u = chosen(M.initSingle()), s = u.save();
  for (const [key, w, cc, lfo] of [['lfo1', 0x840b, 29, 0], ['lfo2', 0x840c, 30, 1]]) {
    u.load(s); for (const v of [0, 3, 17, 40, 99, 127]) { u.midi([0xb0, cc, v], 12); assert.equal(u.ram[w], speedWord(lfo, 0, v)); }
    u.load(s); press(u, key); for (let b = 1; b <= 60; b++) { u.key(0x89, 4, 25); assert.equal(u.ram[w], bpmWord(b), `BPM ${b}`); }
    u.load(s); press(u, key); u.key(0x89, 6); press(u, 'menu', 'menu'); u.midi([0xb0, cc, 50], 20); assert.equal(u.ram[w], speedWord(lfo, 1, 50), 'slow');
  }
});

test('the menus show what the editor stored', { skip }, () => {
  const d = M.initSingle(), set = (o) => { for (const [k, v] of Object.entries(o)) writeParam(d, P.get(k), v); };
  set({ 'rco1.wave': 251, bank: 4, 'rco1.oct': 0, 'rco1.tune': -37, 'rco1.coarse': 6, 'rco1.fine': 11, fm12: 77, 'rco2.wave': 9, 'rco2.oct': 2, 'rco2.tune': 101, 'rco2.coarse': 2, 'rco2.fine': 15, 'rco2.start': 200, 'rco2.loop': 33,
    clkdiv: 17, 'lfo1.sync': 1, bpm: 133, 'lfo1.range': 1, 'lfo2.sync': 2, 'r1.amt': 20, 'r2.amt': 40, 'r3.amt': 60, 'r4.amt': 254, mode: 2, unison: 1, tomix: 1,
    'c1.src': 1, 'c1.dst': 19, 'c1.amt': -55, 'v1.dst': 31, 'v1.amt': 64, 'v1.curve': 2, 'v2.dst': 3, 'v2.amt': -3, 'v2.curve': 3, out: 5 });
  M.writeName(d, M.NAME_AT.singles, 'Test 12 abc');
  const u = chosen(d), s = u.save(), text = (k) => formatParam(P.get(k), readParam(d, P.get(k)));
  assert.ok(u.line1.startsWith('Test 12 abc'), u.line1);
  const sees = (keys, ...want) => { u.load(s); press(u, ...keys); for (const w of want) assert.ok(fields(u).includes(String(w).replace(/^\+/, '').replace(/^(-?)(\d+)$/, (_, m, n) => m + n.padStart(3, '0'))), `${keys}: ${u.text} lacks ${w}`); };
  sees(['rco1'], text('rco1.wave'), text('bank'), text('rco1.oct'), text('rco1.tune')); sees(['rco1', 'page'], text('rco1.coarse'), text('rco1.fine'), text('fm12'));
  sees(['rco2'], text('rco2.wave'), text('rco2.oct'), text('rco2.tune')); sees(['rco2', 'page'], text('rco2.coarse'), text('rco2.fine'), text('rco2.start'), text('rco2.loop'));
  sees(['lfo1'], text('clkdiv'), text('bpm'), 'slow'); sees(['lfo2'], 'Miclk', 'fast'); sees(['route'], text('r1.amt'), text('r2.amt'), text('r3.amt'), text('r4.amt'));
  sees(['menu', 's4', 's4', 's3'], text('mode')); sees(['menu', 's1', 's1'], 'on');
  // the controller menu opens on CTRL0; one step up it is the one after it in the unit's list
  u.load(s); press(u, 'menu', 's4', 's2', 's1'); assert.ok(u.line2.includes('MODWH') && u.line2.includes('CUTOF') && u.line2.includes('-055'), u.line2);
  sees(['menu', 's4', 's2', 's2'], 'R4AMT', 'exp1', '064'); u.key(0x89, 0); assert.ok(u.line2.includes('RC2PI') && u.line2.includes('-003') && u.line2.includes('exp2'), u.line2);
});

test('the memory: BDump, the change, BLoad after a program change; settings and program stay', { skip }, () => {
  const u = unit(); u.midi([0xc0, 3], 200);
  press(u, 'menu', 's3', 's4', 's2'); for (let i = 0; i < 100 && u.tx.at(-1) !== 0xf7; i++) u.run(500);
  const raw = Uint8Array.from(u.takeTx()); assert.ok(M.isDump(raw)); assert.ok(u.line2.includes('finished'), u.text);
  const was = M.memoryOf(raw); assert.deepEqual(Array.from(M.dumpOf(was)), Array.from(raw));
  assert.deepEqual(plain(M.partFrom(was, 'singles', 77)), plain(stored(u, 77)));
  for (const p of SETTINGS_PARAMS) readParam(was.slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE), p);
  assert.equal(was[M.SETTINGS + 3], 0xff, 'every reception on, as it was switched on');

  const next = Uint8Array.from(was), s = M.initSingle(), m = M.initMulti();
  M.writeName(s, M.NAME_AT.singles, 'From here'); writeParam(s, P.get('cutoff'), 123); next.set(s, M.AREAS.singles.at(9)); next.set(s, M.AREAS.singles.at(255));
  M.writeName(m, M.NAME_AT.multis, 'Eight'); for (let v = 1; v <= 8; v++) { writeParam(m, Q.get(`single${v}`), 10 * v); writeParam(m, Q.get(`channel${v}`), 16 - v); writeParam(m, Q.get(`vol${v}`), 2 * (100 + v)); writeParam(m, Q.get(`out${v}`), 8 - v); }
  next.set(m, M.AREAS.multis.at(6));
  u.midi([0xc0, 3, 0xb0, 119, 0], 200); press(u, 'menu', 's3', 's4', 's3'); assert.ok(u.line2.startsWith('Ready now'), u.text);
  const out = M.dumpOf(M.withSounds(was, next)); for (let i = 0; i < out.length; i += 4096) { u.cpu.midi(Array.from(out.subarray(i, i + 4096))); while (u.cpu.rx.length) u.cpu.step(); }
  u.run(1500); assert.equal(u.cpu.lost, 0);
  assert.deepEqual(plain(stored(u, 9)), plain(s)); assert.deepEqual(plain(stored(u, 255)), plain(s)); assert.deepEqual(Array.from(stored(u, 77)), Array.from(M.partFrom(was, 'singles', 77)));
  u.midi([0xc0, 9], 200); assert.ok(u.line1.startsWith('From here'), u.text); assert.equal(readParam(edit(u, 9), P.get('cutoff')), 123);

  // the multi in Multi mode, as its menus show it
  press(u, 'type'); u.midi([0xc0, 6], 300); assert.ok(u.line1.startsWith('Eight'), u.text);
  const at = u.save(), shows = (keys, list) => { u.load(at); press(u, 'menu', 's4', ...keys); assert.deepEqual(fields(u).map((x) => Number(x.replace(/\D/g, ''))), list, u.text); };
  shows(['s1'], [10, 20, 30, 40]); shows(['s1', 'page'], [50, 60, 70, 80]); shows(['s2'], [16, 15, 14, 13]); shows(['s2', 'page'], [12, 11, 10, 9]);
  shows(['s3'], [101, 102, 103, 104]); shows(['s3', 'page'], [105, 106, 107, 108]); shows(['s4', 's2'], [8, 7, 6, 5]); shows(['s4', 's2', 'page'], [4, 3, 2, 1]);
});

test('what the editor guards against: a program change before a SysEx message, reception switched off', { skip }, () => {
  const u = unit(), s = u.save(), start = Array.from(M.dumpOf(M.initMemory())).slice(0, 5 + 4 * 64);
  const load = (before) => { u.load(s); u.midi([0xc0, 3], 200); press(u, 'menu', 's3', 's4', 's3'); before?.(); u.midi(start, 100); return M.nameOf('singles', stored(u, 0)); };
  assert.notEqual(load(), 'Init', 'its bytes were taken for program changes');
  assert.equal(load(() => u.midi([0xb0, 119, 0], 20)), 'Init');
  u.load(s); press(u, 'menu', 's3', 's3', 'page', 's3'); assert.equal(fields(u)[2], 'off', u.text);
  press(u, 'menu', 'menu', 's3', 's4', 's3'); u.midi([0xb0, 119, 0, ...start], 100); assert.notEqual(M.nameOf('singles', stored(u, 0)), 'Init', 'SysEx off: nothing is taken');
});
