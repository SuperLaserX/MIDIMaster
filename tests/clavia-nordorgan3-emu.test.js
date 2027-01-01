// Nord Organ 3 against the unit's own program (OS 1.00): its parameter table, its calculation of every control change, the settings that a control change
// reaches on each MIDI channel, the texts of its display, its own routines that read and write a program file, and the places of its programs
// (tools/clavia/nordorgan3_emu.py). Skipped where the tool or the unpacked program is missing; NORDORGAN3_TOOL and NORDORGAN3_OS name other places. The files are made here.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/clavia-nordorgan3.js';
import * as D from '../js/devices/defs/clavia-nordorgan3-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDORGAN3_TOOL ?? place('tools/clavia/nordorgan3_emu.py'), OS = process.env.NORDORGAN3_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/no3_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P } = D, { init, recall, take, programFile } = def._test, [program] = def.objects, made = [], byKey = new Map(), idOf = new Map(); let unit = null;
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); return d; };
/** The keys of the editor in the order of the file, a list a block. */
const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity)));
before(() => {
  if (skip) return; made.push(init(), ...Array.from({ length: 40 }, (_, i) => mixed(i + 1)));
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d)).toString('hex'))) }));
  unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f) { byKey.set(f.key, [unit.params[id], f]); idOf.set(f.key, id); } }));
});
/** The program keeps the speed of the rotary speaker as a copy: its control change belongs to the setting itself. */
const speed = () => Object.values(unit.params).find((u) => u.name === 'Edt_kLeslieSpeed');

test('the unit reads every value of a file as the editor does, and writes the same bytes', { skip }, () => {
  let n = 0; unit.files.forEach((u, k) => {
    assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.equal(rows.length, ORDER[b].length); ORDER[b].forEach((f, i) => { assert.equal(rows[i][1], P.read(made[k], f.key), f.key); n++; }); });
    assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
  }); assert.equal(n, 41 * Object.keys(P.F).length); assert.equal(unit.start, Buffer.from(P.blank().subarray(48)).toString('hex'));
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  assert.equal(byKey.size, Object.keys(P.F).length); for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, k === 'speed' ? speed().cc : u.cc], [f.lo, f.hi, f.start, f.cc], k); assert.deepEqual([speed().lo, speed().hi], [0, 2]);
});

test('a control change reaches the same settings, on each of the three channels', { skip }, () => {
  const { all, ...own } = unit.reach, ways = new Map(Object.values(P.F).flatMap((f) => { const w = D.wayOf(f); return w ? [[f.key, w]] : []; })), id = (k) => (k === 'speed' ? Number(Object.keys(unit.params).find((i) => unit.params[i] === speed())) : idOf.get(k));
  Object.values(own).forEach((row, more) => assert.deepEqual(Object.fromEntries(Object.entries(row).map(([c, v]) => [c, v])), Object.fromEntries([...ways].filter(([k, w]) => D.isBar(P.F[k]) && w[0] === more).map(([k, w]) => [w[1], [id(k)]])), `channel ${more}`));
  const mine = {}; for (const [k, [, c]] of ways) if (!D.isBar(P.F[k])) mine[c] = [...new Set([...(mine[c] ?? []), id(k)])]; const sorted = (x) => Object.fromEntries(Object.entries(x).map(([c, v]) => [c, [...v].sort((a, b) => a - b)])); assert.deepEqual(sorted(mine), sorted(all));
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  let n = 0; for (const [k, [own, f]] of byKey) { const u = k === 'speed' ? speed() : own; if (!u.into) continue; for (let c = 0; c < 128; c++) assert.equal(D.valueOf(f, c), u.into[c], `${k} cc ${c}`); u.back.forEach((c, i) => { assert.equal(D.ccOf(f, f.lo + (k === 'delTime' ? i << 7 : i)), c, `${k} ${i}`); n++; }); } assert.ok(n > 1500, String(n));
  const got = take(init(), 0, 84, 64); for (const k of Object.keys(D.VIB)) assert.equal(P.read(got, k), byKey.get(k)[0].into[64]);
});

test('every value has the text of the display', { skip }, () => {
  const plain = (t) => String(t).toLowerCase().replace(/[\s\u007f-\uffff]/g, ''), wrong = new Map(), d = init(); let n = 0;
  for (const [k, [u, f]] of byKey) {
    const p = program.params.find((x) => x.key === k); if (!u.text || k === 'nine' || ['analog', 'modUpper'].includes(k)) continue;
    u.text.forEach((t, i) => { const v = f.lo + i, mine = p.options ? p.options.find(([o]) => o === v)?.[1] : p.format(v); n++; if (plain(mine) !== plain(t)) wrong.set(k, [...(wrong.get(k) ?? []), `${v}: ${mine} / ${t}`]); });
  }
  if (process.env.NORDORGAN3_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  ')); assert.ok(n > 1300, String(n)); assert.deepEqual([...wrong.keys()], []);
  assert.deepEqual(unit.bass, D.PRESETS); unit.delay.forEach((bpm, i) => assert.ok(Math.abs(60000 / bpm - D.delayMs(i << 7)) < 1e-6, String(i))); assert.ok(program.params.some((x) => x.key === 'preset' && P.read(d, 'preset') === 0));
});

test('programs lie at the places that the unit gives them', { skip }, () => {
  const at = (m) => m[1][2] * 128 + m[2][1]; unit.places[0].forEach((v, n) => assert.equal(at(recall(n + 1, 0)), v, `program ${n}`)); unit.places[1].forEach((v, n) => assert.equal(at(recall(401 + n, 0)), v, `Live ${n}`));
});
