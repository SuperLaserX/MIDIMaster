// Nord Grand 2 against the unit's own program (OS 1.22): its parameter table, its calculation of every control change and NRPN, the texts of its display, its own
// routines that read and write a program file, and the places of the programs (tools/clavia/nordgrand2_emu.py). Skipped where the tool or the unpacked program is
// missing; NORDGRAND2_TOOL and NORDGRAND2_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/clavia-nordgrand2.js';
import * as D from '../js/devices/defs/clavia-nordgrand2-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDGRAND2_TOOL ?? place('tools/clavia/nordgrand2_emu.py'), OS = process.env.NORDGRAND2_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/ng2_CODE.bin`) && existsSync(`${OS}/ng2_SRAM.bin`)) && 'needs the tool and the unpacked program';
const { P, LAYERS } = D, { init, recall, programFile } = def._test, [program] = def.objects, made = [], byKey = new Map(); let unit = null;
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); return d; };
/** The keys of the editor in the order of the file, a list a block. */
const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity)));
before(() => {
  if (skip) return; made.push(init(), ...Array.from({ length: 40 }, (_, i) => mixed(i + 1)));
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d)).toString('hex'))) }));
  unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f) byKey.set(f.key, [unit.params[id], f]); }));
});

test('the unit reads every value of a file as the editor does, and writes the same bytes', { skip }, () => {
  let n = 0; unit.files.forEach((u, k) => {
    assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.equal(rows.length, ORDER[b].length); ORDER[b].forEach((f, i) => { assert.equal(rows[i][1], P.read(made[k], f.key), f.key); n++; }); });
    assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
  }); assert.equal(n, 41 * Object.keys(P.F).length); assert.equal(unit.start, Buffer.from(P.blank().subarray(48)).toString('hex')); const [a, b, c] = unit.version; assert.equal(a * 100 + b * 10 + c, 102);
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  assert.equal(byKey.size, Object.keys(P.F).length); for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, f.plain === 'level' ? null : u.cc], [f.lo, f.hi, f.start, f.plain === 'level' ? null : f.cc ?? null], k);
  LAYERS.forEach((l) => assert.deepEqual(unit.levels[P.F[`level${l.suffix}`].cc].slice(1), [l.of === 'synth' ? 1 : 0, l.n], l.label)); assert.equal(Object.keys(unit.levels).length, 4);
  const own = new Set(Object.values(unit.params).filter((u) => u.into).map((u) => u.cc)), mine = new Set(Object.values(P.F).map((f) => f.cc).filter((c) => c !== null && c !== undefined)); for (const l of LAYERS) mine.delete(P.F[`level${l.suffix}`].cc); assert.deepEqual([...own].sort((x, y) => x - y), [...mine].sort((x, y) => x - y));
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  let n = 0; for (const [k, [u, f]] of byKey) if (u.into) {
    const raw = f.plain === 'sample', step = f.hi > 1000 ? 128 : 1; u.into.forEach((v, c) => { if (raw || c < 128) assert.equal(raw ? c : D.valueOf(f, c), v, `${k} cc ${c}`); });
    u.back.forEach((c, i) => { const v = f.lo + i * step; assert.equal(raw ? v : D.ccOf(f, v), c, `${k} value ${v}`); n++; });
  } assert.ok(n > 2000, String(n));
});

const sign = (t) => (Number(t) > 0 ? `+${t}` : t);
/** Where the page uses other words than the display for the same thing. */
const OURS = { trans: (t) => `${sign(t)} semi`, oct: sign, vibButton: (t) => ({ Disabled: 'Off', Enabled: 'On' })[t] };
test('every value has the text of the display', { skip }, () => {
  const plain = (t) => String(t).toLowerCase().replace(/[\s¡]/g, ''), wrong = new Map(), none = new Set(), d = init(); let n = 0;
  for (const [k, [u, f]] of byKey) {
    const p = program.params.find((x) => x.key === f.key); if (!p) continue; if (!u.text) { none.add(f.plain); continue; }
    u.text.forEach((t, i) => { const v = f.lo + i; P.write(d, f.key, v); const q = { ...p, ...p.dynamic?.(d) }, mine = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v), want = OURS[f.plain] ? OURS[f.plain](t, i) : t; n++; if (plain(mine) !== plain(want)) wrong.set(k, [...(wrong.get(k) ?? []), `${v}: ${mine} / ${want}`]); }); P.write(d, f.key, f.start);
  }
  if (process.env.NORDGRAND2_SHOW) { for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  ')); console.log('no text:', [...none].join(' ')); } assert.ok(n > 2500, String(n)); assert.deepEqual([...wrong.keys()], []); assert.deepEqual(unit.splits, D.SPLITS);
  unit.delay.forEach((v, ms) => { if (ms >= 20) assert.ok(Math.abs(D.delayMs(v) - ms) < 1.5, `${ms} ms: ${D.delayMs(v)}`); });
});

test('programs lie at the places that the unit gives them', { skip }, () => {
  const [prog, live] = unit.places, at = (m) => (m[0][2] << 14) | (m[1][2] << 7) | m[2][1]; assert.deepEqual([prog.length, live.length], [576, 6]); prog.forEach((v, n) => assert.equal(at(recall(n + 1, 0)), v, `program ${n}`)); live.forEach((v, n) => assert.equal(at(recall(577 + n, 0)), 16384 + v, `Live ${n}`));
});
