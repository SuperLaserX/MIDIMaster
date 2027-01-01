// Nord Stage 3 against the unit's own program (OS 2.64): its parameter table, its calculation of every control change, the texts of its display, and its
// own routines that read and write a program file (tools/clavia/nordstage3_emu.py). Skipped where the tool or the unpacked
// program is missing; NORDSTAGE3_TOOL and NORDSTAGE3_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { programFile } from '../js/devices/defs/clavia-nordstage3.js';
import * as D from '../js/devices/defs/clavia-nordstage3-data.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDSTAGE3_TOOL ?? place('tools/clavia/nordstage3_emu.py'), OS = process.env.NORDSTAGE3_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/Nord_Stage_3_v2.64_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P } = D, [program] = def.objects, { init } = def._test, COUNT = 40; let unit = null; const made = [];
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) { P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); f.morph.forEach((_, i) => P.setMorph(d, f.key, i, (next() % (2 * f.hi + 1)) - f.hi)); } return d; };
/** The keys of the editor in the order of the file, a list a block, without the letter of the panel. */
const ORDER = P.blocks.map((b, i) => Object.values(P.F).filter((f) => f.at > b.at && f.at < (P.blocks[i + 1]?.at ?? Infinity)));
const byKey = new Map();
before(() => {
  if (skip) return; made.push(init(), ...Array.from({ length: COUNT }, (_, i) => mixed(i + 1)));
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 27, input: JSON.stringify(made.map((d) => Buffer.from(programFile(d)).toString('hex'))) }));
  unit.files[0].blocks.forEach((rows, b) => rows.forEach(([id], i) => { const f = ORDER[b][i]; if (f && !byKey.has(f.plain)) byKey.set(f.plain, [unit.params[id], f]); }));
});

test('the unit reads every value and every morph of a file as the editor does, and writes the same bytes', { skip }, () => {
  let n = 0; unit.files.forEach((u, k) => {
    assert.equal(u.blocks.length, ORDER.length); u.blocks.forEach((rows, b) => { assert.ok(rows.length >= ORDER[b].length); ORDER[b].forEach((f, i) => { const [, v, ...m] = rows[i]; assert.equal(v, P.read(made[k], f.key), f.key); n++; f.morph.forEach((_, j) => { assert.equal(m[j], P.morph(made[k], f.key, j), `${f.key} morph ${j}`); n++; }); }); });
    assert.equal(u.back, Buffer.from(programFile(made[k]).subarray(48)).toString('hex'));
  }); assert.ok(n > 20000, String(n));
});

test('the same settings, ranges, start values and control changes', { skip }, () => {
  for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, u.cc], [f.lo, f.hi, f.start, f.cc < 128 ? f.cc : null], k);
  const own = Object.values(unit.params).filter((u) => u.cc !== null).map((u) => u.cc).sort((a, b) => a - b); assert.deepEqual([...byKey.values()].map(([, f]) => f.cc).filter((c) => c !== null && c < 128).sort((a, b) => a - b), own); assert.equal(own.length, 103);
});

test('the controls of the card Now playing are those of the program', { skip }, () => {
  const own = new Set(Object.values(unit.play)), ours = program.params.filter((p) => p.group === 'Now playing' && !['live', 'song', 'songPart'].includes(p.key)).map((p) => Number(/Control change (\d+)/.exec(p.help)[1])); assert.equal(ours.length, 8);
  for (const n of ours) assert.ok(own.has(n), String(n)); assert.deepEqual([...own].filter((n) => n > 0 && n < 128 && !ours.includes(n)).sort((a, b) => a - b), [114]); // not known what 114 (Gate) does
});

test('every control change gives the value that the unit calculates, and every value its control change', { skip }, () => {
  for (const [k, [u, f]] of byKey) if (u.into) {
    for (let n = 0; n < 128; n++) assert.equal(D.valueOf(f, n), u.into[n], `${k} cc ${n}`);
    u.back.forEach((n, i) => { const v = f.lo + (f.hi === 16383 ? i << 7 : i), mine = D.ccOf(f, v); if (mine !== null) assert.equal(mine, n, `${k} value ${v}`); });
  }
});

const names = (o) => (t) => o[t] ?? t, sign = (t) => (Number(t) > 0 ? `+${t}` : t);
/** Where the page uses other words than the display for the same thing. */
const OURS = {
  trans: names({ None: '0 semi' }), bend: (t) => t.replace('\u00a1', '±').replace('\u00a3-', ' / -'), sub: names({ Org: 'Organ', Pno: 'Piano', Syn: 'Synth' }), subDest: (t) => t.replace(/[\u0080-\u009f]/g, ''), type: names({ 'Clav/Harpsi': 'Clav / Harpsi' }), organPreset: (t, i) => (i > 1 ? `${t}, Drawbar Live` : t),
  rotSpeed: (t, i) => (i === 3 ? 'Fast (3)' : t), externSust: names({ None: 'Off', Sustain: 'On' }), extCh: (t) => t.split('\t')[0], pianoOct: sign, synthOct: sign, organOct: sign, externOct: sign, pong: names({}), detune: names({}),
  oscMod: (t, i) => (i === 60 ? t : `${i < 60 ? 'LFO' : 'Env'} ${t}`), freqMod: (t, i) => (i === 60 ? t : `${i < 60 ? 'Vel' : 'Env'} ${t}`), extVal: names({}),
};
/** Texts that the display draws in another way (drawbars, pictures, a table of its own). */
const DRAWN = /^bar\d|^(arpRate|delRate|vibType)$/;
test('every value has the text of the display', { skip }, () => {
  const bare = (t) => String(t).toLowerCase().replace(/\s/g, ''), wrong = new Map(); let n = 0; const d = init(); P.write(d, 'subA', 1); P.write(d, 'panels', 3);
  for (const [k, [u, f]] of byKey) {
    const p = program.params.find((x) => x.key === f.key || x.key === `${k}IA`); if (!p) continue; const q = () => ({ ...p, ...p.dynamic?.(d) }), show = (v) => { const x = q(); return x.options ? x.options.find(([o]) => o === v)?.[1] : x.format ? x.format(v) : String(v); }, at = k === 'delRate' ? (i) => i << 7 : (i) => f.lo + i;
    const look = (list, mark) => list.forEach((t, i) => { if (!t.trim()) return; n++; const want = mark ? t : OURS[k]?.(t, i) ?? t; if (bare(show(at(i))) !== bare(want)) wrong.set(k + mark, [...(wrong.get(k + mark) ?? []), `${at(i)}: ${show(at(i))} / ${want}`]); });
    if (!DRAWN.test(k)) { if (k === 'pianoEq') look(u.text.slice(0, 4), ''); else look(u.text, ''); } if (u.clock.length) { const c = { arpRate: 'arpClkA', lfoRate: 'lfoClkA', fx1Rate: 'fx1ClkA', delRate: 'delClkA' }[k]; P.write(d, c, 1); look(u.clock, ' clock'); P.write(d, c, 0); }
  }
  if (process.env.NORDSTAGE3_SHOW) for (const [k, v] of wrong) console.log(k, v.length, v.slice(0, 4).join('  |  '));
  assert.ok(n > 4000, String(n)); assert.deepEqual([...wrong.keys()], []);
});

test('waveforms and Osc Ctrl', { skip }, () => {
  assert.deepEqual(unit.waves, D.WAVES); unit.ctrl.forEach((row, c) => { if (c && c !== 1 && c !== 4) row.forEach((t, v) => assert.equal(D.ctrlText(c, v), t, `${c} ${v}`)); });
});
