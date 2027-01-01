// Nord Piano 5 against the unit's own program (OS 1.34): its parameter table, its calculation of every control change, the texts of its display, its own
// routines that read and write a program file, and the places of programs, pianos and samples (tools/clavia/nordpiano5_emu.py). Skipped where the tool or the
// unpacked program is missing; NORDPIANO5_TOOL and NORDPIANO5_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def from '../js/devices/defs/clavia-nordpiano5.js';
import * as D from '../js/devices/defs/clavia-nordpiano5-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDPIANO5_TOOL ?? place('tools/clavia/nordpiano5_emu.py'), OS = process.env.NORDPIANO5_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/np5_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P } = D, { init, recall, whole, programFile } = def._test, [program] = def.objects, made = [], byKey = new Map(); let unit = null;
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
  }); assert.equal(n, 41 * Object.keys(P.F).length); assert.equal(unit.start, Buffer.from(P.blank().subarray(48)).toString('hex'));
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  assert.equal(byKey.size, Object.keys(P.F).length); for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, u.cc], [f.lo, f.hi, f.start, f.cc], k);
  const own = new Set(Object.values(unit.params).filter((u) => u.into).map((u) => u.cc)); assert.deepEqual([...own].filter((c) => ![2, 41].includes(c)).sort((a, b) => a - b), [...new Set(Object.values(P.F).map((f) => f.cc).filter((c) => c !== null))].sort((a, b) => a - b));
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  let n = 0; for (const [k, [u, f]] of byKey) if (u.into) {
    for (let c = 0; c < 128; c++) assert.equal(D.valueOf(f, c), u.into[c], `${k} cc ${c}`); u.back.forEach((c, i) => { assert.equal(D.ccOf(f, f.lo + (f.hi === 16383 ? i << 7 : i)), c, `${k} value ${f.lo + (f.hi === 16383 ? i << 7 : i)}`); n++; });
  } assert.ok(n > 2000, String(n));
});

const sign = (t) => (Number(t) > 0 ? `+${t}` : t), names = (o) => (t) => o[t] ?? t;
/** Where the page uses other words than the display for the same thing. */
const OURS = { trans: (t) => `${t === 'None' ? 0 : t} semi`, oct: sign, ampType: names({ Dist: 'Distortion' }), acoustics: names({ 'StrRes+Soft': 'String + Soft' }), decRel: (t, i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${t}`), zone: (t, i) => (i === 3 ? 'Off (3)' : t) };
test('every value has the text of the display', { skip }, () => {
  const plain = (t) => String(t).toLowerCase().replace(/\s/g, ''), wrong = new Map(), d = init(); let n = 0;
  for (const [k, [u, f]] of byKey) {
    const p = program.params.find((x) => x.key === f.key); if (!p || !u.text || f.plain === 'timbre' && f.suffix[0] === 'P') continue;
    u.text.forEach((t, i) => { const v = f.lo + i; P.write(d, f.key, v); const q = { ...p, ...p.dynamic?.(d) }, mine = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v), want = OURS[f.plain] ? OURS[f.plain](t, i) : t; n++; if (plain(mine) !== plain(want)) wrong.set(k, [...(wrong.get(k) ?? []), `${v}: ${mine} / ${want}`]); }); P.write(d, f.key, f.start);
  }
  if (process.env.NORDPIANO5_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  ')); assert.ok(n > 2500, String(n)); assert.deepEqual([...wrong.keys()], []);
  const list = (type) => { P.write(d, 'typePA', type); return program.params.find((x) => x.key === 'timbrePA').dynamic(d).options.map(([, t]) => plain(t)); }, short = { 'soft+treble': 'soft+treb', 'soft+brilliant': 'soft+brill', 'treble+brilliant': 'treb+brill', 'soft+treble+brilliant': 'sof+tre+bri' };
  assert.deepEqual([0, 3, 2].flatMap(list).map((t) => short[t] ?? t), unit.timbre.map(plain)); unit.delay.forEach((bpm, i) => assert.ok(Math.abs(60000 / bpm - D.delayMs(i << 7)) < 1e-6, String(i)));
});

test('programs, pianos and samples lie at the places that the unit gives them', { skip }, () => {
  const at = (m) => m[1][2] * 128 + m[2][1], [prog, live, piano, sample] = unit.places, d = init(); prog.forEach((v, n) => assert.equal(at(recall(n + 1, 0)), v, `program ${n}`)); live.forEach((v, n) => assert.equal(at(recall(401 + n, 0)), v, `Live ${n}`));
  const sent = (msb) => { const m = whole(d, 0), i = m.findIndex((x) => x[0] === 0xb0 && x[1] === 0 && x[2] === msb); return m.slice(i, i + 3); };
  piano.forEach((v, n) => { P.write(d, 'typePA', Math.floor(n / 80)); P.write(d, 'variationPA', Math.floor((n % 80) / 20)); P.write(d, 'modelPA', n % 20); assert.equal(at(sent(3)), v, `piano ${n}`); });
  sample.forEach((v, n) => { P.write(d, 'sampleSA', n); assert.equal(at(sent(4)), v, `sample ${n}`); });
});
