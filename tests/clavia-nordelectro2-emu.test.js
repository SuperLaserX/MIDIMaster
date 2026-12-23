// The Nord Electro 2 editor's data against the unit's own OS 3.04 in the board emulator (tools/clavia/e2-lab.mjs).
// Skipped without the firmware file.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordelectro2.js';
import { clavinet } from '../js/devices/defs/clavia-nordelectro2-params.js';
import { writeParam } from '../js/core/model/memmap.js';
import * as D from '../js/devices/defs/clavia-nordelectro2-data.js';

const lab = await import('../tools/clavia/e2-lab.mjs').catch(() => null);
const skip = !lab?.haveOs?.();
const SHIFT = 34, STORE = 7, OCT_LEFT = 10, UP = 24, DOWN = 16, PROGRAM = [8, 0, 25, 17, 9, 1, 26, 18];
const random = (seed) => { let x = seed + 1; const r = () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 8; }; const d = Uint8Array.from(D.MAX, (m) => r() % (m + 1)); d[D.OCT_PIANO] = 2; return d; }; // no piano is loaded: the octave stays at 2
const diff = (a, b) => [...a].flatMap((v, i) => (v === b[i] ? [] : [`${i}: ${v} / ${b[i]}`])).join(', ');
const slot = (l, n) => l.b.ee.mem.slice(0x20 + 32 * n, 0x40 + 32 * n);
/** The dump menu starts at Ct; up goes to AL, then Pr. */
const dump = (l, ups) => { l.press(OCT_LEFT, [SHIFT]); for (let i = 0; i < ups; i++) l.press(UP); return l.press(STORE); };

test('programs, memories, dumps, controllers and program changes agree with the OS', { skip }, async (t) => {
  const l = lab.E2Lab.open(), fresh = l.save();
  await t.test('version, no identity', () => {
    const r = l.ask(D.askVersion()); assert.ok(D.isVersion(r)); assert.deepEqual(D.versionOf(r), { os: '3.04', model: 0 });
    assert.deepEqual(l.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), []);
  });
  await t.test('a program sent is what the unit has, and what its panel dump sends', () => {
    for (let k = 0; k < 30; k++) { const d = random(k), m = D.encodeProgram(D.EDIT, 0, d); assert.deepEqual(l.ask(m), []); assert.equal(diff(d, l.params()), '', `program ${k}`); if (k < 8) assert.deepEqual(dump(l, 2), m); }
    const before = l.params(), m = D.encodeProgram(D.EDIT, 0, random(99)); m[20] ^= 1; l.ask(m); assert.equal(D.isProgram(m), false); assert.equal(diff(before, l.params()), '');
  });
  await t.test('version 1 programs are converted as the unit does it', () => {
    for (let k = 0; k < 10; k++) { const m = aged(random(200 + k), 1); assert.ok(D.isProgram(m)); l.ask(m); assert.equal(diff(D.decodeProgram(m), l.params()), '', `program ${k}`); }
    const was = l.params(), m = aged(random(300), 3); l.ask(m); assert.equal(D.isProgram(m), false); assert.equal(diff(was, l.params()), '');
  });
  await t.test('all 48 memories: stored, dumped, recalled', () => {
    l.load(fresh); const P = D.range(D.COUNT).map((n) => random(400 + n));
    P.forEach((d, n) => { l.ask(D.encodeProgram(D.STORE, n, d), 1e5); assert.deepEqual([...slot(l, n)], [...D.pack(d)]); });
    const all = dump(l, 1); assert.equal(all.length, D.COUNT * D.LENGTH);
    P.forEach((d, n) => { const m = all.slice(n * D.LENGTH, (n + 1) * D.LENGTH); assert.ok(D.isProgram(m)); assert.equal(D.numberOf(m), n); assert.deepEqual(m, D.encodeProgram(D.STORE, n, d)); });
    for (const n of [47, 0, 13, 30, 31]) { l.ask([0xc0, n]); assert.equal(diff(P[n], l.params()), '', `program change ${n}`); }
    l.ask([0xc0, 48]); assert.equal(diff(P[31], l.params()), ''); // out of range
    l.ask([0xb0, 7, 3]); l.ask([0xc0, 31]); assert.equal(l.params()[D.LEVEL], 3, 'the program already selected is not loaded again');
    const mem = l.b.ee.mem.slice(); l.ask(D.encodeProgram(D.STORE, 48, P[0])); assert.deepEqual(l.b.ee.mem, mem);
  });
  await t.test('STORE, place, STORE keeps the edit buffer, whatever MEM LOCK shows', () => {
    for (const on of [0, 1]) { // the OS shows and keeps the setting (parameter 70) but reads it nowhere else
      l.load(fresh); l.press(PROGRAM[4], [SHIFT]); l.press(on ? UP : DOWN); l.press(3); assert.equal(l.global(70), on);
      const d = random(500 + on); l.ask(D.encodeProgram(D.EDIT, 0, d)); l.press(STORE); l.press(PROGRAM[2]); l.press(STORE); assert.deepEqual([...slot(l, 2)], [...D.pack(d)]);
      l.ask(D.encodeProgram(D.STORE, 5, d)); assert.deepEqual([...slot(l, 5)], [...D.pack(d)]);
    }
  });
  await t.test('every controller, every value; what the unit sends back', () => {
    l.load(fresh); const want = l.params();
    for (const [p, cc] of D.CC.entries()) {
      if (p === D.INSTRUMENT || p === D.OCT_PIANO) continue;
      const top = D.MAX[p]; const vals = top === 127 ? [1, 63, 64, 127] : D.range(128).filter((x) => D.fromCc(p, x) !== D.fromCc(p, x - 1) || x === 127);
      for (const x of vals) { l.b.midiIn.push(0xb0, cc, x); l.settle(5e4); want[p] = D.fromCc(p, x); assert.equal(diff(want, l.params()), '', `controller ${cc} = ${x}`); assert.equal(D.fromCc(p, D.toCc(p, want[p])), want[p]); }
    }
    const d = l.params(), ct = dump(l, 0); assert.equal(ct.length, 64 * 3);
    D.CC.forEach((cc, p) => assert.deepEqual(ct.slice(p * 3, p * 3 + 3), [0xb0, ...D.controllerFor(p, d)], `parameter ${p}`));
    l.ask([0xb0, 13, 0]); assert.equal(l.params()[0], 0); l.ask([0xb0, 13, 127]); assert.equal(l.params()[0], 1);
  });
  await t.test('the editor: every control against the OS', () => {
    const ctx = { channel: 0 }, O = def.objects[0], send = (out) => { for (const m of out) l.ask([...m]); };
    l.load(fresh); const d = Uint8Array.from(l.params()); d[0] = 1; send([[0xb0, 13, 127]]);
    for (const p of O.params) {
      if (p.at === D.OCT_PIANO) continue; // limited by the loaded piano; this memory holds none
      for (const v of p.options ? p.options.map(([x]) => x) : [0, D.MAX[p.at]]) {
        const x = Uint8Array.from(d); writeParam(x, p, v); send(O.sendParam(p, v, x, ctx)); assert.equal(l.params()[p.at], v, `${p.key} = ${v}`); d.set(x);
        if (p.at === D.INSTRUMENT) { d[0] = 1; send([[0xb0, 13, 127]]); }
      }
    }
    for (const n of [6, 7]) l.ask(D.encodeProgram(D.STORE, n, random(600 + n))); l.ask([0xc0, 7]); l.ask([0xb0, 7, 3]); send(O.slots.recall(0, 7, ctx)); assert.deepEqual([...D.pack(l.params())], [...slot(l, 7)], 'Play loads the program selected already');
    send([O.slots.store(0, 9, ctx, d)]); assert.deepEqual([...slot(l, 9)], [...D.pack(d)]);
  });
  await t.test('lists: a lamp picture of its own for each entry, Upper first', () => {
    for (const k of ['percHarmonic', 'percMode', 'vibType', 'modType', 'fxType', 'manual', 'rotaryStop', 'rotaryFast', 'instrument']) {
      const p = def.objects[0].params.find((x) => x.key === k), seen = new Set();
      l.load(fresh); const d = random(7); for (const i of [0, 19, 22, 23, 25, 38, 42, 44, 47, 50]) d[i] = 1; d[D.OCT_LOW] = 2; d[D.STOP] = 0; d[D.MANUAL] = 0;
      for (const [v] of p.options) { d[p.at] = v; l.ask(D.encodeProgram(D.EDIT, 0, d)); seen.add(l.leds().join()); }
      assert.equal(seen.size, p.options.length, k);
    }
    for (const m of [0, 1]) { l.load(fresh); l.ask([0xb0, 13, 127, 0xb0, 26, m * 127]); const was = l.params(); for (const k of [32, 33, 40, 41, 48]) l.press(k); const now = l.params(); assert.deepEqual(D.range(63).filter((i) => now[i] !== was[i]), [0, 4, 8].map((n) => D.drawbar(n, m === 1))); }
  });
  await t.test('the Clavinet choices, as the display writes them', () => {
    l.load(fresh); const cpu = l.b.cpu, step = cpu.step.bind(cpu); let text = '';
    cpu.step = () => { if (cpu.pc === 0x1174aa) { text = ''; for (let a = l.b.read32(cpu.a[7] + 4), c; (c = l.b.read8(a++)) && text.length < 9;) text += String.fromCharCode(c); } step(); };
    l.ask([0xb0, 13, 0, 0xb0, 102, 127, 0xb0, 12, 4, 0xb0, 44, 0]); const d = l.params(); assert.ok(clavinet(d));
    for (const k of ['presenceFreq', 'presenceAmount']) {
      const p = def.objects[0].params.find((x) => x.key === k), list = p.dynamic(d).options; l.ask([0xb0, D.CC[p.at], 127]);
      for (const [i, [v, label]] of list.entries()) for (const x of [v, (list[i + 1]?.[0] ?? 128) - 1]) { l.b.midiIn.push(0xb0, D.CC[p.at], x); l.settle(3e4); assert.equal(text.trim(), label.split(':')[0], `${k} ${x}`); }
    }
    delete cpu.step;
  });
});
/** A program as another version of the format would hold it: byte 29 and the sum. */
function aged(d, v) {
  const m = D.encodeProgram(D.EDIT, 0, d), b = D.pack(d); b[29] = v; let s = 0; for (let i = 0; i < 30; i++) s += b[i]; s = ~s & 0xffff; b[30] = s >> 8; b[31] = s & 255;
  const raw = [0, 0, 0, ...b], o = []; for (let i = 0; i < 35; i += 7) { const g = raw.slice(i, i + 7); o.push(g.reduce((h, x, k) => h | ((x & 1) << k), 0), ...g.map((x) => x >> 1)); } return [...m.slice(0, 5), ...o, 0xf7];
}
