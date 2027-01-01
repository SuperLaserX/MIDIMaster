// Nord Electro 7 against the unit's own program (OS 1.40): its parameter table, its calculation of every control change and NRPN, its lists of display
// texts, and its own routines that read and write a program file (tools/clavia/nordelectro7_emu.py). Skipped where the tool or the unpacked program
// is missing; NORDELECTRO7_TOOL and NORDELECTRO7_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { programFile } from '../js/devices/defs/clavia-nordelectro7.js';
import * as D from '../js/devices/defs/clavia-nordelectro7-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDELECTRO7_TOOL ?? place('tools/clavia/nordelectro7_emu.py'), OS = process.env.NORDELECTRO7_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/Electro_7_v1.40_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P } = D, { init } = def._test, made = [], byKey = new Map(); let unit = null;
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); return d; };
/** The settings in the order of the file, a list a block; the pedal and the wheel bit belong to the setting before them. */
const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity) && !/.(By|Wheel)$/.test(f.plain)));
before(() => {
  if (skip) return; made.push(init(), ...Array.from({ length: 40 }, (_, i) => mixed(i + 1)));
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d).subarray(48)).toString('hex'))) }));
  unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f && !byKey.has(f.plain)) byKey.set(f.plain, [unit.params[id], f]); }));
});

test('the unit reads every value of a file as the editor does, and writes the same bytes', { skip }, () => {
  unit.files.forEach((u, k) => {
    assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.equal(rows.length, ORDER[b].length); ORDER[b].forEach((f, i) => {
      const [id, value, pedal, wheel] = rows[i], both = unit.params[id].lanes === 3; assert.equal(value, P.read(made[k], f.key), f.key); assert.equal(`${f.plain}By${f.suffix}` in P.F, both, f.key);
      if (both) assert.deepEqual([!!pedal, !!wheel], ['By', 'Wheel'].map((s) => !!P.read(made[k], f.plain + s + f.suffix)), f.key);
    }); });
    assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
  });
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  // The unit reads CC 55 (speed and stop of the rotor) outside this table.
  for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, /^old/.test(k) ? null : k === 'rotSpeed' ? 55 : u.cc], [k.endsWith('Id') ? f.lo - 1 : f.lo, f.hi, f.start, f.cc], k);
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  let n = 0; for (const [k, [u, f]] of byKey) if (u.into && f.cc !== null && !['sample', 'rotSpeed'].includes(k)) { n++; u.into.forEach((v, i) => assert.equal(D.valueOf(f, i), v, `${k} cc ${i}`)); u.back.forEach((v, i) => assert.equal(D.ccOf(f, f.lo + (f.hi === 16383 ? i << 7 : i)), v, `${k} value ${f.lo + (f.hi === 16383 ? i << 7 : i)}`)); } assert.ok(n > 80, String(n));
  assert.deepEqual([byKey.get('sample')[0].into[127], byKey.get('sample')[0].back[1]], [127, 97]); // taken as it is: why the editor sends the sample in 14 bits
});

test('the lists of texts and the delay times', { skip }, () => {
  const plain = (t) => String(t).toLowerCase().replace(/[\s:]/g, ''); for (const [k, mine] of Object.entries({ attack: D.ATTACK, decay: D.DECAY, cutoff: D.CUTOFF, modulator: D.MODULATOR, carrier: D.CARRIER, aux: D.AUX })) assert.deepEqual(mine.map(plain), unit.texts[k].map(plain), k);
  unit.delay.forEach((v, ms) => { if (v > 0 && ms > 20) assert.ok(Math.abs(D.delayMs(v) - ms) < 1.5, `${ms} ms: ${v}`); });
});
