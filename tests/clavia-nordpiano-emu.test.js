// Nord Piano 4 and Nord Grand against each unit's own program (OS 2.66, OS 1.68): its parameter table, its calculation of every control change, the texts of its
// display, its own routines that read and write a program file, and the places of programs, pianos and samples (tools/clavia/nordpiano_emu.py). Skipped where the
// tool or the unpacked programs are missing; NORDPIANO_TOOL and NORDPIANO_OS name other places. The files are made here: no sound of a maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import piano4 from '../js/devices/defs/clavia-nordpiano4.js';
import grand from '../js/devices/defs/clavia-nordgrand.js';
import * as D from '../js/devices/defs/clavia-nordpiano-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDPIANO_TOOL ?? place('tools/clavia/nordpiano_emu.py'), OS = process.env.NORDPIANO_OS ?? place('re/clavia/newer/img');

for (const [def, short] of [[piano4, 'np4'], [grand, 'ng1']]) {
  const skip = !(existsSync(TOOL) && existsSync(`${OS}/${short}_main_CODE.bin`)) && 'needs the tool and the unpacked program';
  const { P, init, SIZE, programFile } = def._test, [program] = def.objects, made = []; let unit = null; const byKey = new Map();
  const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); return d; };
  /** The keys of the editor in the order of the file, a list a block. */
  const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity)));
  before(() => {
    if (skip) return; made.push(init(), ...Array.from({ length: 40 }, (_, i) => mixed(i + 1)));
    unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS, short], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d)).toString('hex'))) }));
    unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f && !byKey.has(f.plain)) byKey.set(f.plain, [unit.params[id], f]); }));
  });

  test(`${short}: the unit reads every value of a file as the editor does, and writes the same bytes`, { skip }, () => {
    let n = 0; unit.files.forEach((u, k) => {
      assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.equal(rows.length, ORDER[b].length); ORDER[b].forEach((f, i) => { assert.equal(rows[i][1], P.read(made[k], f.key), f.key); n++; }); });
      assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
    }); assert.equal(n, 41 * Object.keys(P.F).length);
    assert.equal(unit.start, Buffer.from(P.blank().subarray(48)).toString('hex')); assert.equal(unit.version, 100);
  });

  test(`${short}: the same settings, ranges, start values and control changes`, { skip }, () => {
    for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, ['oldFocus', 'oldSplitAt'].includes(k) ? null : u.cc], [f.lo, f.hi, f.start, f.cc], k);
    const own = new Set(Object.values(unit.params).map((u) => u.cc).filter((c) => c !== null)); assert.deepEqual([...own].filter((c) => c !== 8).sort((a, b) => a - b), [...new Set(Object.values(P.F).map((f) => f.cc).filter((c) => c !== null))].sort((a, b) => a - b));
  });

  test(`${short}: every control change gives the value that the unit calculates, and every value its control change`, { skip }, () => {
    for (const [k, [u, f]] of byKey) if (u.into) {
      for (let n = 0; n < 128; n++) assert.equal(D.valueOf(f, n), u.into[n], `${k} cc ${n}`); u.back.forEach((n, i) => assert.equal(D.ccOf(f, f.lo + (f.hi === 16383 ? i << 7 : i)), n, `${k} value ${f.lo + (f.hi === 16383 ? i << 7 : i)}`));
    }
  });

  const names = (o) => (t) => o[t] ?? t, sign = (t) => (Number(t) > 0 ? `+${t}` : t);
  /** Where the page uses other words than the display for the same thing. */
  const OURS = {
    trans: names({ None: '0 semi' }), type: names({ 'Clav/Harps': 'Clav / Harps' }), split: names({ 'Pno/Syn': 'Piano / Synth', 'Syn/Pno': 'Synth / Piano' }), ampType: names({ Dist: 'Distortion' }), dynOn: names({ None: 'Off', 'Amp Velocity': 'On' }), pianoOct: sign, synthOct: sign, splitWidth: names({ Sml: 'Small', Lrg: 'Large' }), pianoSust: names({ None: 'Off', Sustain: 'On' }), synthSust: names({ None: 'Off', Sustain: 'On' }),
    decRel: (t, i) => (i === 60 ? 'Sustain' : `${i < 60 ? 'Decay' : 'Release'} ${t}`), pianoEq: (t, i) => (i > 3 ? `${t} (${i})` : t),
  };
  /** Compared with the tempos below. */
  const DRAWN = /^delRate$/;
  test(`${short}: every value has the text of the display`, { skip }, () => {
    const plain = (t) => String(t).toLowerCase().replace(/\s/g, ''), wrong = new Map(), d = init(); let n = 0;
    for (const [k, [u, f]] of byKey) {
      const p = program.params.find((x) => x.key === f.key); if (!p || DRAWN.test(k)) continue;
      u.text.forEach((t, i) => { if (!t.trim()) return; const v = f.lo + i; P.write(d, f.key, v); const q = { ...p, ...p.dynamic?.(d) }, mine = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v), want = OURS[k] ? OURS[k](t, i) : t; if (want === undefined) return; n++; if (plain(mine) !== plain(want)) wrong.set(k, [...(wrong.get(k) ?? []), `${v}: ${mine} / ${want}`]); }); P.write(d, f.key, f.start);
    }
    if (process.env.NORDPIANO_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  ')); assert.ok(n > 1500, String(n)); assert.deepEqual([...wrong.keys()], []);
    unit.delay.forEach((bpm, i) => assert.ok(Math.abs(60000 / bpm - D.delayMs(i << 7)) < 1e-6, String(i)));
  });

  test(`${short}: programs, pianos and samples lie at the places that the unit gives them`, { skip }, () => {
    const { recall, whole } = def._test, at = (m) => m[0][2] * 1e6 + m[1][2] * 128 + m[2][1], [prog, piano, sample] = unit.places;
    for (let n = 0; n < 400; n++) assert.equal(at(recall(n + 1, 0)), prog[n], `program ${n}`); const d = new Uint8Array(init()); assert.equal(d.length, SIZE);
    const sent = (msb) => { const m = whole(d, 0), i = m.findIndex((x) => x[0] === 0xb0 && x[1] === 0 && x[2] === msb); return m.slice(i, i + 3); };
    for (let n = 0; n < 480; n++) { P.write(d, 'type', Math.floor(n / 80)); P.write(d, 'variation', Math.floor((n % 80) / 20)); P.write(d, 'model', n % 20); assert.equal(at(sent(3)) - 3e6, piano[n], `piano ${n}`); }
    for (let n = 0; n < 400; n++) { P.write(d, 'sample', n); assert.equal(at(sent(4)) - 4e6, sample[n], `sample ${n}`); }
  });
}
