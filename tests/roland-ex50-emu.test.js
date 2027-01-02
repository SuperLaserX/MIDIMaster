// The E-X50 editor against the unit's own OS 1.09, run in an emulator (tools/roland/arr/ex50.py). Skipped when the tool, the image or Python's unicorn is not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import * as D from '../js/devices/defs/roland-ex50-data.js';
import { mixed, mixedDrums, mixedMic, random } from './helpers/roland-ex50.js';
import { wrongHeaders } from './helpers/roland-header.js';

const TOOL = 'tools/roland/arr/ex50.py', have = fs.existsSync(TOOL) && fs.existsSync('re/roland/arr/ex50.snap') && fs.existsSync('re/roland/arr/dl/e-x50_sys_v109') && !spawnSync('python', ['-I', '-c', 'import unicorn']).status, skip = have ? false : 'no image of the OS';
const say = (m) => ({ send: Buffer.from(m).toString('hex') }), PARTS = { read: ['7512b0', 16 * 0x138] }, DRUMS = { read: ['740fb1', 64 * 32] };
/** The answers of the OS, without those of the messages. */
function run(steps) { const r = spawnSync('python', ['-I', TOOL, 'run'], { input: JSON.stringify(steps), maxBuffer: 1 << 28, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr?.slice(-500)); const a = JSON.parse(r.stdout); return a.filter((_x, i) => !steps[i].send).map((x) => (typeof x === 'string' ? Buffer.from(x, 'hex') : x)); }

// where the engine keeps each byte of the pages, in the 138h bytes of a part: [place, value from the byte]
const s8 = (v) => Math.max(-127, v) & 255, two = (v) => s8(Math.min(127, 2 * (v - 64))), O = D.at(0), EDIT = [3, 7, 2, 0, 1, 5, 6, 4], SOURCE = [0x3a, 0x40, 0x3b, 0x38, 0x39], LFO = [0x3e, 0x41, 0x3f, 0x3c, 0x3d];
function cells(d, n) {
  const o = D.at(n), c = new Map([[0x13, d[o + 4]], [0x2b, d[o + 6]], [0x2a, d[o + 7]], [0x94, (d[o + 5] - 64) & 255], [0x92, (d[o + 19] - 64) & 255], [0x93, (2 * d[o + 20] - 128) & 255], [0x96, (2 * d[o + 21] - 128) & 255], [0x97, two(d[o + 22])], [0x6c, d[o + 23]], [0x6d, d[o + 24]]]);
  EDIT.forEach((at, i) => c.set(at, d[o + 8 + i])); for (let i = 0; i < 12; i++) c.set(0x70 + i, Math.trunc((d[o + 25 + i] - 64) * 1.2799) & 255);
  for (let i = 0; i < 5; i++) { const m = o + 37 + 6 * i, a = SOURCE[i], l = LFO[i]; c.set(a, (d[m] - 64) & 255); c.set(a + 16, two(d[m + 1])); c.set(a + 32, two(d[m + 2])); c.set(l, d[m + 3]); c.set(l + 16, -Math.trunc(d[m + 4] * 0.75) & 255); c.set(l + 32, -d[m + 5] & 255); }
  return c;
}
const flags = (d, n) => (d[D.at(n) + 16] ? 0x80 : 0) | (d[D.at(n) + 3] ? 0x10 : 0);
function same(mem, d, what) { for (const { n } of D.PARTS) { const b = mem.subarray(n * 0x138), bad = []; for (const [at, v] of cells(d, n)) if (b[at] !== v) bad.push(`${at.toString(16)}: ${b[at]} not ${v}`); if ((b[0x24] & 0x90) !== flags(d, n)) bad.push(`flags ${b[0x24].toString(16)}`); assert.deepEqual(bad, [], `${what}, part ${n + 1}`); } }
const drumCells = (e, mem, what) => { for (let k = 0; k < 64; k++) { const b = mem.subarray(k * 32), v = e.subarray(k * 5); assert.deepEqual([b[0], b[6], b[11], b[14], b[13]], [(v[0] - 64) & 255, s8(v[1] - 127), (v[2] - 64) & 255, (2 * v[3] - 128) & 255, (2 * v[4] - 128) & 255], `${what}, key ${k + 21}`); } };

test('the pages start with what the unit has after a GS reset, also after other values', { skip }, () => {
  const d = D.init(), [first, , a, da, b, db] = run([say(D.RESET), PARTS, DRUMS, ...D.allMessages(mixed(3)).map(say), ...D.drumMessages(mixedDrums(3)).map(say), ...D.resetMessages().map(say), PARTS, DRUMS, ...D.allMessages(d).map(say), ...D.drumMessages(D.initDrums()).map(say), PARTS, DRUMS]);
  same(first, d, 'after the reset'); same(a, d, 'reset after other values'); drumCells(D.initDrums(), da, 'reset'); // except the NRPN and RPN numbers that were used last (8C-8F) and marks beside the bender's LFO values, which are 0 (52, 62)
  const own = (m) => m.map((v, i) => ([0x8c, 0x8d, 0x8e, 0x8f, 0x52, 0x62].includes(i % 0x138) ? 0 : v)); assert.deepEqual(own(b), own(first), 'all values of the start sent change nothing'); assert.deepEqual(db, da);
});

test('every value that the editor sends is where the engine keeps it; the demo unit has the same', { skip }, () => {
  for (const seed of [1, 2, 4, 5, 6]) {
    const d = mixed(seed), e = mixedDrums(seed), msgs = [...D.allMessages(d), ...D.drumMessages(e)], sim = D.memory(); for (const m of msgs) sim.take(m); assert.deepEqual([sim.setup, sim.drums], [d, e], `demo unit ${seed}`);
    const [mem, drums] = run([say(D.RESET), ...msgs.map(say), PARTS, DRUMS]); same(mem, d, `setup ${seed}`); drumCells(e, drums, `setup ${seed}`);
    // tuning and pan of a part and of the system act together
    for (const { n } of D.PARTS) { const p = mem.subarray(n * 0x138), o = D.at(n); assert.equal(p.readInt16LE(0x26), 4 * (d[0] - 64) + 4 * (d[o + 20] - 64), `tune ${n}`); assert.equal(p.readInt8(0x25), d[3] + d[o + 19] - 128, `shift ${n}`); assert.equal(p.readInt16LE(0x28), d[4] + d[o + 5] - 128, `pan ${n}`); }
  }
});

test('other messages in any order do in the demo unit what they do in the OS', { skip }, () => {
  const rnd = random(9), sim = D.memory(), msgs = []; const CC = [0, 5, 6, 7, 10, 32, 65, 71, 72, 73, 74, 75, 76, 77, 78, 91, 93, 98, 99, 100, 101];
  for (let i = 0; i < 1500; i++) { const n = rnd(16), k = rnd(12); if (k < 8) { const c = CC[rnd(CC.length)]; msgs.push([0xb0 | n, c, c === 99 ? [0x18, 0x1a, 0x1c, 0x1d, 0x1e, 0x40][rnd(6)] : c === 101 ? rnd(2) * 127 : c === 100 ? rnd(4) : c === 0 ? [0, 120, 121][rnd(3)] : rnd(128)]); } else if (k < 10) msgs.push([0xc0 | n, rnd(128)]); else msgs.push(D.gs(0x10 | rnd(16), [0x1a, 0x1b, 0x1f, 0x20][rnd(4)], rnd(96))); }
  const steps = [say(D.RESET)]; msgs.forEach((m, i) => { steps.push(say(m)); if (i % 50 === 49) steps.push(PARTS); }); const mem = run(steps); msgs.forEach((m, i) => { sim.take(m); if (i % 50 === 49) same(mem[(i - 49) / 50], sim.setup, `message ${i + 1}`); });
});

test('every tone and drum kit of the lists is found by the engine, on a tone part and on part 10', { skip }, () => {
  const at = (x) => ({ read: [(0x40200000 + x).toString(16), 0x20000] }), [S] = run([at(0)]), w = (a) => S.readUInt32LE(a), find = (a, k) => { for (; w(a) !== 0x88888888; a += 8) if (w(a) === k) return 4 * w(a + 4); return -1; }, near = [];
  const list = D.FLAT.map((_t, i) => i), steps = [say(D.RESET)], d = D.init(); for (const i of list) for (const n of [i % 9, 9]) { D.putTone(d, n, i); steps.push(...D.toneMessages(d, n).map(say), { part: n }); }
  const got = run(steps); for (const i of list) { const [, hi, lo, pc, , kit] = D.FLAT[i], own = kit ? find(0x220, hi << 8 | pc) : find(4 * w(0x20 + 4 * pc), hi << 8 | lo); for (const g of [got[2 * i], got[2 * i + 1]]) { assert.equal(g.drums, !!kit, D.FLAT[i][4]); if (own < 0) near.push(i + 1); else assert.equal(parseInt(g.tone, 16), own, D.FLAT[i][4]); } }
  assert.deepEqual([...new Set(near)], [318, 320]); // two tones of its list without a sound of their own
});

test('every reverb and chorus type, reverb time and pre-delay reaches the effects', { skip }, () => {
  const d = D.init(), steps = [{ effects: true }]; for (let v = 0; v < 42; v++) { d[6] = v; steps.push(...D.reverbMessages(d).map(say), { effects: true }); } for (let v = 0; v < 33; v++) { d[9] = v; steps.push(...D.chorusMessages(d).map(say), { effects: true }); }
  const got = run(steps).slice(1), used = (g) => g.presets.map(([t, i]) => `${t}/${i}`); for (let v = 0; v < 42; v++) assert.ok(used(got[v]).includes(`0/${v}`), `reverb ${v}: ${used(got[v])}`); const names = got.slice(42).map((g, v) => { const m = g.presets.find(([t, i]) => t === 12 && i === v); assert.ok(m, `chorus ${v}: ${used(g)}`); return m[2]; }); assert.equal(names.length, 33);
  const sent = (time, pre) => { const e = D.init(); e[7] = time; e[10] = pre; return JSON.stringify(run([{ effects: true }, ...D.reverbMessages(e).map(say), { effects: true }])[1].dsp); }; const all = [sent(0, 0), sent(10, 0), sent(80, 0), sent(0, 100), sent(10, 100)]; assert.equal(new Set(all).size, 5);
});

test('the effects menu of the unit: its names, and it sends its engine what the editor sends', { skip }, () => {
  const text = (p, v) => p.options.find(([x]) => x === v)[1], plain = (s) => s.toLowerCase().replace(/[^a-z0-9&]/g, ''), hex = (ms) => ms.map((m) => Buffer.from(m).toString('hex')), sys = (k) => D.byKey.get(k), mic = (k) => D.MIC.find((p) => p.key === k);
  // items with a list: [menu item, setting, first value, last, number of the first on the display or null, the unit's shorter words]
  const SHORT = { gmcho1: 'gmchorus1', gmcho2: 'gmchorus2', symphonic: 'symphonic', mchrdoub: 'delay1', mchrstd: 'delay2', mdist: 'distortion', movdr: 'overdrive', mpandly: 'pandelay', mdelay: 'delay' }, MIC = { mrevhal: 'hall', mrevpnoh: 'pianohall', mrevrom: 'room', mrevchrh: 'church', mrevgrg: 'garage', mrevstdh: 'stdhall', mchrgmc: 'gmchorus', mchrcel: 'celeste', mchrsym: 'symphonic' };
  const own = (t) => { let s = plain(t); if (SHORT[s]) return SHORT[s]; for (const [a, b] of Object.entries(MIC)) if (s.startsWith(a)) return b + s.slice(a.length); if (/^m(chorus|wah|phaser|pan)/.test(s)) s = s.slice(1); return s; };
  const lists = [[11, sys('reverb'), 31, 41, 1], [17, sys('chorus'), 20, 31, 1], [16, sys('eq'), 0, 5, 1], [22, mic('mrev'), 0, 10, null], [24, mic('mfx'), 20, 36, null], [26, mic('mdly'), 0, 1, null]], steps = [], want = [];
  for (const [item, p, lo, hi, no] of lists) for (let v = lo; v <= hi; v++) { steps.push({ menu: [item, v] }); want.push([p, v, no === null ? null : no + v - lo]); }
  run(steps).forEach((r, i) => {
    const [p, v, no] = want[i]; if (no !== null) assert.equal(r.number, no); const t = own(r.text[p.key === 'eq' ? 0 : 1]); assert.ok(plain(text(p, v)).startsWith(t), `${p.key} ${v}: ${r.text}`);
    const d = p.key[0] === 'm' ? D.micInit() : D.init(); d[p.offset] = v; const sent = hex(p.send(v, {}, d)), first = r.messages[0]; assert.ok(p.key === 'eq' ? JSON.stringify([...r.messages].sort()) === JSON.stringify([...sent].sort()) : sent[0] === first, `${p.key} ${v}: ${r.messages} / ${sent}`);
  });
  // items with a value: the unit has 33 steps of 4 for a level, 21 for a gain
  const values = [[12, sys('rlev'), 1], [18, sys('clev'), 1], [23, mic('mrevlev'), 1], [25, mic('mfxlev'), 1], [29, mic('mdlylev'), 1], [19, mic('miclow'), 0], [20, mic('micmid'), 0], [21, mic('michigh'), 0], [27, mic('mdlytime'), 2], [28, mic('mdlyfb'), 2]], s2 = [], w2 = [];
  for (const [item, p, kind] of values) for (const v of kind === 0 ? [-10, -3, 0, 10] : [0, 1, 7, 19, 29, ...(item === 27 ? [] : [31, 32])]) { s2.push({ menu: [item, v] }); w2.push([p, kind === 1 ? Math.min(127, 4 * v) : v]); }
  run(s2).forEach((r, i) => { const [p, v] = w2[i], d = p.key[0] === 'm' ? D.micInit() : D.init(); d[p.offset] = v + (p.bias ?? 0); assert.deepEqual(hex(p.send(v, {}, d)), r.messages, `${p.key} ${v}`); });
});

test('levels, equalizer, pre-delay and the microphone settings change what the effects get', { skip }, () => {
  const one = (ms) => run([...D.systemMessages(D.init()).map(say), ...D.micMessages(D.micInit()).map(say), { effects: true }, ...ms.map(say), { effects: true }])[1].dsp, d = D.init();
  assert.deepEqual(one([D.byKey.get('pre')].map((p) => p.send(5, {}, Object.assign(D.init(), { 10: 5 })).at(-1))), [['118', 1, [220]]]); // 5 ms at 44.1 kHz
  for (const [k, v] of [['rlev', 50], ['clev', 50], ['eq', 3]]) { const e = Uint8Array.from(d); e[D.byKey.get(k).offset] = v; assert.ok(one(D.byKey.get(k).send(v, {}, e)).length, k); }
  const m = mixedMic(2); for (const p of D.MIC) { const e = D.micInit(); e[p.offset] = m[p.offset]; assert.ok(one(p.send(m[p.offset] - (p.bias ?? 0), {}, e)).length, p.key); }
});

test('whole messages: which GS messages the unit takes', { skip }, () => {
  const right = D.gs(0x11, 0x1a, 0x50), cell = { read: ['751346', 1] }, tries = [['right', right], ...wrongHeaders(right, [0x42]), ['device 20', right.map((v, i) => (i === 2 ? 0x20 : v))]], steps = []; for (const [, m] of tries) steps.push(say(D.RESET), say(m), cell);
  const taken = run(steps).map((b, i) => (b[0] ? tries[i][0] : '')).filter(Boolean); assert.deepEqual(taken, ['right', 'another device ID', 'a wrong checksum']); // the OS looks at neither (device ID 0 to 1F)
});
