// Nord Electro 6 against the unit's own program (OS 2.66): its parameter table, its calculation of every control change, the texts of its display, its own
// routines that read and write a program file, and the places of pianos and samples (tools/clavia/nordelectro6_emu.py). Skipped where the tool or the
// unpacked program is missing; NORDELECTRO6_TOOL and NORDELECTRO6_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { programFile } from '../js/devices/defs/clavia-nordelectro6.js';
import * as D from '../js/devices/defs/clavia-nordelectro6-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDELECTRO6_TOOL ?? place('tools/clavia/nordelectro6_emu.py'), OS = process.env.NORDELECTRO6_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/Nord_Electro_6_v2.66_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P } = D, [program] = def.objects, { init, SIZE } = def._test, made = []; let unit = null; const byKey = new Map();
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); return d; };
/** The keys of the editor in the order of the file, a list a block. */
const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity)));
before(() => {
  if (skip) return; made.push(init(), ...Array.from({ length: 40 }, (_, i) => mixed(i + 1)));
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d)).toString('hex'))) }));
  unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f && !byKey.has(f.plain)) byKey.set(f.plain, [unit.params[id], f]); }));
});

test('the unit reads every value of a file as the editor does, and writes the same bytes', { skip }, () => {
  let n = 0; unit.files.forEach((u, k) => {
    assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.equal(rows.length, ORDER[b].length); ORDER[b].forEach((f, i) => { assert.equal(rows[i][1], P.read(made[k], f.key), f.key); n++; }); });
    assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
  }); assert.equal(n, 41 * Object.keys(P.F).length);
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, k === 'oldVib' ? null : u.cc], [f.lo, f.hi, f.start, f.cc], k);
  const own = new Set(Object.values(unit.params).map((u) => u.cc).filter((c) => c !== null)); assert.deepEqual([...own].sort((a, b) => a - b), [...new Set(Object.values(P.F).map((f) => f.cc).filter((c) => c !== null))].sort((a, b) => a - b)); assert.ok(![36, 37, 38].some((c) => own.has(c)));
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  for (const [k, [u, f]] of byKey) if (u.into) {
    for (let n = 0; n < 128; n++) assert.equal(D.valueOf(f, n), u.into[n], `${k} cc ${n}`); u.back.forEach((n, i) => assert.equal(D.ccOf(f, f.lo + (f.hi === 16383 ? i << 7 : i)), n, `${k} value ${f.lo + (f.hi === 16383 ? i << 7 : i)}`));
  }
});

const names = (o) => (t) => o[t] ?? t, sign = (t) => (Number(t) > 0 ? `+${t}` : t);
/** Where the page uses other words than the display for the same thing. */
const OURS = {
  trans: names({ None: '0 semi' }), type: names({ 'Clav/Harps': 'Clav / Harps' }), pianoOct: sign, synthOct: sign, organOct: sign, splitWidth: names({ Sml: 'Small', Lrg: 'Large' }), rotSpeed: (t, i) => (i === 3 ? 'Fast (3)' : t), pianoSust: names({ None: 'Off', Sustain: 'On' }), synthSust: names({ None: 'Off', Sustain: 'On' }), organSust: names({ None: 'Off', Sustain: 'On' }),
  split: (t, i) => ({ 1: 'Keyboard', 3: 'External keyboard to Lo', 5: 'Dual Organ', 7: 'Dual Organ, external keyboard to Lo' })[i], decRel: (t, i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${t}`), pianoEq: (t, i) => (i > 3 ? `${t} (${i})` : t),
};
/** Texts that the display draws in another way: drawbars, pictures, one text for two settings. */
const DRAWN = /^bar\d|^(delRate|vibType|percFast|percSoft|pong)$/;
test('every value has the text of the display', { skip }, () => {
  const plain = (t) => String(t).toLowerCase().replace(/\s/g, ''), wrong = new Map(), d = init(); let n = 0;
  for (const [k, [u, f]] of byKey) {
    const p = program.params.find((x) => x.key === f.key); if (!p || DRAWN.test(k)) continue;
    u.text.forEach((t, i) => { if (!t.trim()) return; const v = f.lo + i; P.write(d, f.key, v); const q = { ...p, ...p.dynamic?.(d) }, mine = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v), want = OURS[k] ? OURS[k](t, i) : t; if (want === undefined) return; n++; if (plain(mine) !== plain(want)) wrong.set(k, [...(wrong.get(k) ?? []), `${v}: ${mine} / ${want}`]); }); P.write(d, f.key, f.start);
  }
  if (process.env.NORDELECTRO6_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  ')); assert.ok(n > 1500, String(n)); assert.deepEqual([...wrong.keys()], []);
  assert.deepEqual(unit.vibrato, D.VIBRATO); assert.deepEqual(unit.models.map((t) => t.replace(/^Pipe/, 'Pipe ')), D.MODELS); unit.delay.forEach((bpm, i) => assert.ok(Math.abs(60000 / bpm - D.delayMs(i << 7)) < 1e-6, String(i)));
});

test('programs, pianos and samples lie at the places that the unit gives them', { skip }, () => {
  const { recall, whole } = def._test, at = (m) => m[0][2] * 1e6 + m[1][2] * 128 + m[2][1], [prog, piano, sample] = unit.places;
  for (let n = 0; n < 416; n++) assert.equal(at(recall(n + 1, 0)), prog[n], `program ${n}`); const d = new Uint8Array(init()); assert.equal(d.length, SIZE);
  const sent = (msb) => { const m = whole(d, 0), i = m.findIndex((x) => x[0] === 0xb0 && x[1] === 0 && x[2] === msb); return m.slice(i, i + 3); };
  for (let n = 0; n < 480; n++) { P.write(d, 'type', Math.floor(n / 80)); P.write(d, 'variation', Math.floor((n % 80) / 20)); P.write(d, 'model', n % 20); assert.equal(at(sent(3)) - 3e6, piano[n], `piano ${n}`); }
  for (let n = 0; n < 400; n++) { P.write(d, 'sample', n); assert.equal(at(sent(4)) - 4e6, sample[n], `sample ${n}`); }
});
