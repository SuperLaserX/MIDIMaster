// Pioneer DJ Toraiz AS-1 (js/devices/defs/toraiz-as1.js): the messages, the sequence, the name, the translator and the demo unit; and, with its
// update file in re/, the same held to the unit's own program 1.0.2.1 (tools/sequential/as1_emu.py).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import def, * as A from '../js/devices/defs/toraiz-as1.js';
import { PROGRAM, KEPT, RANGE, GLOBALS } from '../js/devices/defs/toraiz-as1-data.js';
import { packMS } from '../js/devices/defs/dsi-common.js';

const [prog, glob] = def.objects, k = (key) => prog.params.find((p) => p.key === key), list = (d) => Array.from(d);
const raw = (d, b = 0, p = 0) => [...A.HEAD, 2, b, p, ...packMS(Uint8Array.from(d)), 0xf7]; // as another program would send it: not brought to format 6

test('Toraiz AS-1: every byte of a program has one place, every NRPN one byte', () => {
  const at = new Set([...PROGRAM, ...KEPT].map((r) => r[0]));
  assert.equal(at.size, PROGRAM.length + KEPT.length);
  for (let b = 0; b < 128; b++) assert.ok(at.has(b) || (b >= 107 && b < 127), `byte ${b}`);
  const n = prog.params.filter((p) => p.nrpn != null && p.section !== 'seq').map((p) => p.nrpn);
  assert.equal(new Set(n).size, n.length);
  assert.equal(new Set(prog.params.map((p) => p.key)).size, prog.params.length);
  assert.equal(new Set(glob.params.map((p) => p.nrpn)).size, 48);
});

test('Toraiz AS-1 messages: sizes, addresses, what is never sent', () => {
  const d = A.initProgram(), f = A.programFrame(d, 4, 99), back = A.decodeProgram(f);
  assert.deepEqual([f.length, A.editFrame(d).length, back.bank, back.prog, A.nameOf(back.data)], [1184, 1182, 4, 99, 'Basic Program']);
  assert.deepEqual(list(back.data), list(d));
  assert.equal(def.describe(f), 'Toraiz AS-1 program U5 P100 Basic Program');
  for (const m of [f, A.editFrame(d), A.requestProgram(0, 0), A.requestEdit(), A.requestGlobals(), A.requestIdentity(), [0x90, 60, 1]]) assert.equal(def.neverSend(m), null);
  for (const c of [0x7c, 0x4e, 0x5b, 0x5c, 0x5d, 0x01]) assert.match(def.neverSend([...A.HEAD, c, 0, 0xf7]), /firmware or the memory/);
  assert.ok(prog.slots.writable(4) && !prog.slots.writable(5));
  assert.deepEqual(prog.slots.recall(6, 2, { channel: 1 }), [[0xb1, 0x20, 6], [0xc1, 2]]);
  assert.deepEqual(glob.sendParam(glob.params.find((p) => p.offset === 2), 5, null, {}), [[0xb0, 99, 8], [0xb0, 98, 2], [0xb0, 38, 5], [0xb0, 6, 0]], 'the low part first');
});

test('Toraiz AS-1 texts and controls that follow another setting', () => {
  const d = A.initProgram();
  assert.deepEqual([0, 1, 127, 128, 254].map(A._test.shape), ['Triangle', 'Tri-Saw 1', 'Saw', 'Saw-Pulse 1', 'Pulse']);
  for (let v = 0; v < 255; v++) for (const p of ['p3', 'p2']) assert.equal(k(p).parse(k(p).format(v)), v, `${p} ${v}`);
  for (let v = 0; v < 128; v++) assert.equal(k('s1n').parse(k('s1n').format(v)), v);
  assert.equal(k('p50').dynamic(d).label, 'Parameter 1');
  d[44] = 3; assert.deepEqual([k('p50').dynamic(d).label, k('p52').dynamic(d).label, k('p52').dynamic(d).format(1)], ['Tune', 'Key Follow', 'On']);
  d[45] = 1; assert.equal(k('p53').dynamic(d).label, 'Depth');
  assert.deepEqual(k('p59').dynamic(d), {});
  d[61] = 1; assert.equal(k('p59').dynamic(d).format(98), '1 D (98)');
});

test('Toraiz AS-1 sequence: length, ties, rests and slews keep each other\'s bits', () => {
  const d = A.initProgram();
  assert.deepEqual([A.sequenceLength(d), d[95]], [7, 6]);
  k('seqLength').set(d, 10);
  assert.deepEqual([A.sequenceLength(d), d[95], k('s10v').get(d)], [10, 9, 0]);
  k('s3n').set(d, 50); assert.deepEqual([k('s3n').get(d), k('s3t').get(d)], [50, 1]);
  k('s3t').set(d, 0); assert.equal(d[130], 50);
  k('s3v').set(d, 0); assert.deepEqual([d[194], k('s3v').format(0), A.sequenceLength(d)], [128, 'Rest', 10]);
  assert.equal(k('seqLength').send(10, {}, d).length, 65 * 4);
  assert.deepEqual(A.seqPlay(true, { channel: 2 }), [[0xb2, 99, 1], [0xb2, 98, 40], [0xb2, 6, 0], [0xb2, 38, 1]]);
});

test('Toraiz AS-1 translator and demo unit', () => {
  const d = A.initProgram(), c = prog.toCommon(d);
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(1024)).data, d);
  const other = prog.fromCommon({ ...c, extra: undefined, voice: { mode: 'poly' } }, d);
  assert.ok(other.report.mapped.includes('cutoff') && other.report.approximated.some((x) => /poly/.test(x)));
  const unit = def.simulate(); A.setName(d, 'Brass 1'); unit.handle(A.programFrame(d, 2, 5));
  assert.equal(A.nameOf(A.decodeProgram(unit.handle(A.requestProgram(2, 5))[0]).data), 'Brass 1');
  assert.ok(A.isGlobals(unit.handle(A.requestGlobals())[0]) && A.isIdentity(unit.handle(A.requestIdentity())[0]));
});

// ------------------------------------------------------------------ the unit's own program
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const UPD = at('../re/triage/toraiz/x/TORAIZ_AS_1_UP.upd'), EMU = at('../tools/sequential/as1_emu.py');
const python = fs.existsSync(UPD) && fs.existsSync(EMU) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
const own = (name, f) => test(`Toraiz AS-1 with its own program: ${name}`, { skip: !python && 'needs re/triage/toraiz, tools/sequential/as1_emu.py, Python and unicorn' }, f);
const run = (jobs) => { const r = spawnSync('python', ['-I', EMU, UPD], { input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 28 }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
const midi = (...data) => ({ op: 'midi', data });
const nrpnOf = (msgs) => { const out = []; for (let i = 0; i < msgs.length; i += 4) { const v = Object.fromEntries(msgs.slice(i, i + 4).map((m) => [m[1], m[2]])); out.push(['nrpn', (v[99] << 7) | v[98], (v[6] << 7) | v[38]]); } return out; };
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
const random = (free) => { const d = new Uint8Array(1024); RANGE.forEach(([max], p) => { d[p] = rnd((free ? 255 : max) + 1); }); d[105] = 6; if (!free) d[87] = 30 + rnd(221); return d; };

own('its tables', () => {
  const [t] = run([{ op: 'tables' }]);
  for (const [b, n, , , d, max] of PROGRAM) assert.deepEqual([t.nrpn[n], ...t.range[b]], [b, max, d], `byte ${b}`);
  for (const [g, n, , , d, max, l] of GLOBALS) assert.deepEqual([t.globalNrpn[n - 1024], ...t.globals[g], l.length], [g, max, d, max + 1], `global ${g}`);
  assert.deepEqual(t.range, RANGE);
});

own('a program sent, stored and read; the edit buffer; the answers', () => {
  const a = random(), b = random(), r = run([midi(A.programFrame(a, 3, 42)), { op: 'flash', bank: 3, prog: 42 }, midi(A.requestProgram(3, 42)), midi(A.requestEdit()), midi(A.editFrame(b)), midi(A.requestEdit()), midi(A.requestGlobals()), midi(A.requestIdentity()), { op: 'flash', bank: 3, prog: 42 }]);
  assert.deepEqual(r[1].flash, list(a));
  const sent = (i) => r[i].sent;
  assert.deepEqual(sent(2), A.programFrame(a, 3, 42));
  assert.deepEqual(sent(3), A.editFrame(a), 'a stored program is loaded too');
  assert.deepEqual(sent(5), A.editFrame(b));
  assert.deepEqual(r[8].flash, list(a), 'the edit buffer message does not touch the stored program');
  assert.ok(A.isGlobals(sent(6)));
  assert.deepEqual(list(A.decodeGlobals(sent(6))), r[6].globals.slice(0, 48));
  assert.ok(A.isIdentity(sent(7)));
});

own('values out of range and the formats 0-6 are read as the unit loads them', () => {
  const jobs = [], want = [];
  for (let i = 0; i < 28; i++) {
    const d = random(i < 7); d[105] = i % 7;
    jobs.push(midi(raw(d, 1, i)), { op: 'load', bank: 1, prog: i }); want.push(list(A.decodeProgram(raw(d, 1, i)).data));
  }
  run(jobs).forEach((r, i) => { if (i % 2) assert.deepEqual(r.edit.slice(0, 320).flatMap((v, b) => (v === want[i >> 1][b] ? [] : [[b, v, want[i >> 1][b]]])), [], `case ${i >> 1}: byte, unit, editor`); });
});

own('every control changes its own byte', () => {
  const d = A.initProgram(), jobs = [midi(A.editFrame(d))], want = [];
  for (const p of prog.params) {
    const l = p.options ? p.options.map((o) => o[0]) : [p.min, p.max], v = l.findLast((x) => x !== p.get(d));
    p.set(d, v); jobs.push(midi(...nrpnOf(p.send ? p.send(v, {}, d) : prog.sendParam(p, v, d, {})))); want.push(list(d).slice(0, 320));
  }
  A.setName(d, 'Lead ~ 20 characters'); jobs.push(midi(...nrpnOf(prog.nameField.send(d, {})))); want.push(list(d).slice(0, 320));
  run(jobs).slice(1).forEach((r, i) => assert.deepEqual(r.edit.slice(0, 320), want[i], prog.params[i]?.key ?? 'name'));
});

own('every global setting, and the sequence starts and stops', () => {
  const v = (p) => p.options.findLast((o) => o[0] !== GLOBALS.find((r) => r[0] === p.offset)[4])[0];
  const r = run([midi(...nrpnOf(A.seqPlay(true))), midi(...nrpnOf(A.seqPlay(false))), ...glob.params.map((p) => midi(...nrpnOf(glob.sendParam(p, v(p), null, {}))))]);
  glob.params.forEach((p, i) => assert.equal(r[i + 2].globals[p.offset], v(p), p.label));
  assert.deepEqual(r.slice(0, 2).map((x) => x.playing), [1, 0]);
});
