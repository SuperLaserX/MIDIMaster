// Nord Stage 4 against the unit's own program (OS 1.66): its parameter table, its calculation of every controller, the words of its display, its list of
// waveforms, and its own routines that read and write program and preset files (tools/clavia/nordstage4_emu.py). Skipped where the tool or the unpacked
// program is missing; NORDSTAGE4_TOOL and NORDSTAGE4_OS name other places. The files are made here: no sound of the maker is used.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { programFile, presetFile } from '../js/devices/defs/clavia-nordstage4.js';
import * as D from '../js/devices/defs/clavia-nordstage4-data.js';
import { hasCc } from '../js/devices/defs/clavia-nord-controls.js';

const place = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url)), TOOL = process.env.NORDSTAGE4_TOOL ?? place('tools/clavia/nordstage4_emu.py'), OS = process.env.NORDSTAGE4_OS ?? place('re/clavia/newer/img');
const skip = !(existsSync(TOOL) && existsSync(`${OS}/Nord_Stage_4_v1.66_main_CODE.bin`)) && 'needs the tool and the unpacked program';
const { P, PRESETS } = D, [program] = def.objects, { init } = def._test, byKey = new Map(); let unit = null; const made = [];
const mixed = (seed) => { const d = init(); let n = seed * 7717 + 3; const next = () => (n = (n * 48271) % 2147483647); for (const f of Object.values(P.F)) { P.write(d, f.key, f.lo + (next() % (f.hi - f.lo + 1))); f.morph.forEach((_, i) => P.setMorph(d, f.key, i, (next() % (2 * f.hi + 1)) - f.hi)); } return d; };
/** The settings of the editor in the order of the file, a list a block. */
const order = (K) => K.blocks.map((b, i) => Object.values(K.F).filter((f) => f.at > b.at && f.at < (K.blocks[i + 1]?.at ?? Infinity)));
before(() => {
  if (skip) return; for (const d of [init(), ...Array.from({ length: 30 }, (_, i) => mixed(i + 1))]) { made.push(['ns4p', programFile(d)]); if (made.length < 40) for (const k of Object.keys(PRESETS)) made.push([k, presetFile(d, k)]); }
  unit = JSON.parse(execFileSync('python', ['-I', TOOL, OS], { maxBuffer: 1 << 28, input: JSON.stringify(made.map(([k, b]) => [k, Buffer.from(b).toString('hex')])) }));
  order(P).forEach((list, b) => list.forEach((f, i) => { if (!byKey.has(f.plain)) byKey.set(f.plain, [unit.params[unit.files[0].blocks[b][i][0]], f]); }));
});

test('the unit reads every value and every morph of each kind of file as the editor does, and writes the same bytes', { skip }, () => {
  let n = 0; unit.files.forEach((u, q) => {
    const [kind, b] = made[q], K = PRESETS[kind] ?? P, O = order(K); assert.equal(u.blocks.length, O.length); u.blocks.forEach((rows, i) => { assert.equal(rows.length, O[i].length); O[i].forEach((f, j) => { const [, v, ...m] = rows[j]; assert.equal(v, K.read(b, f.key), f.key); n++; assert.equal(m.length, f.morph.length); f.morph.forEach((_, k) => { assert.equal(m[k], K.morph(b, f.key, k), `${f.key} morph ${k}`); n++; }); }); });
    assert.equal(u.back, Buffer.from(b.subarray(48)).toString('hex'));
  }); assert.ok(n > 35000, String(n));
});

test('the same ranges, start values and controllers; nothing with a controller is left out', { skip }, () => {
  for (const [k, [u, f]] of byKey) assert.deepEqual([u.lo, u.hi, u.start, u.cc], [f.lo, f.hi, f.start, hasCc(f) ? f.cc : null], k);
  const own = new Set(Object.values(P.F).filter(hasCc).map((f) => f.cc)), rest = Object.values(unit.params).filter((u) => u.into && !own.has(u.cc)).map((u) => u.name); assert.deepEqual(rest.sort(), REST);
});

test('the controls of the card Now playing are those of the program', { skip }, () => {
  const own = new Set(Object.values(unit.play)), ours = program.params.filter((p) => p.group === 'Now playing').map((p) => Number(/Control change (\d+)/.exec(p.help)[1])); assert.equal(ours.length, 10);
  for (const n of ours) assert.ok(own.has(n), String(n)); assert.deepEqual([...own].filter((n) => n > 0 && n < 128 && !ours.includes(n)).sort((a, b) => a - b), [70, 114]); // not known what 70 (Variation) and 114 (Gate) do
});
/** Not in a program: a mode of the panel; the rotary speaker, whose controller carries two settings. */
const REST = ['Edt_Com_kSectionEditEnable', 'Edt_OrgCom_kEffectsLeslieSpeed_MIDI'];

test('every controller gives the value that the unit calculates, and every value its controller', { skip }, () => {
  for (const [k, [u, f]] of byKey) if (u.into) {
    if (k === 'sampleId') { assert.deepEqual([u.into[90], u.back[90]], [90, 90]); continue; }
    for (let n = 0; n < 128; n++) assert.equal(D.valueOf(f, n), u.into[n], `${k} controller ${n}`); u.back.forEach((n, i) => assert.equal(D.ccOf(f, f.lo + (f.hi === 16383 ? i << 7 : i)), n, `${k} value ${f.lo + (f.hi === 16383 ? i << 7 : i)}`));
  }
});

test('waveforms and words are the ones of the unit', { skip }, () => {
  assert.equal(unit.waves.length, D.WAVES.flat(2).length); for (const [bank, cat, n, name, group] of unit.waves) { assert.equal(D.WAVES[bank][cat][n], name, `${bank} ${cat} ${n}`); assert.equal(D.OSC_CATS[bank][cat], group); }
  const W = unit.words, d = init(), bare = (t) => String(t).toLowerCase().replace(/[\s()0-9]|oscillator |osc /g, ''), list = (key) => { const p = program.params.find((x) => x.key === key); return p.options ? p.options.map(([, l]) => l) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.format(p.min + i)); };
  for (const [key, want] of [['fx1TypeO', W.fx1], ['fx2TypeO', W.fx2], ['ampTypeO', W.amps], ['delFxO', W.delayFx], ['verbO', W.reverbs], ['delFilterO', W.delayFilter], ['voiceSA', W.voice], ['prioritySA', W.priority], ['vibModeSA', W.vibMode], ['arpModeSA', W.arpMode], ['touchPA', W.touch], ['acousticsPA', W.acoustics], ['modelOA', W.models], ['vibB3', W.vibrato.slice(0, 6)], ['vibVox', W.vibrato.slice(6, 9)], ['vibFarf', W.vibrato.slice(9)], ['sampleCatSA', W.samples], ['lfoDestSA', W.lfoDest]]) assert.deepEqual(list(key).map(bare), want.map(bare), key);
  for (const [key, want] of [['splitLow', W.splits], ['vibDelaySA', W.vibDelay], ['typePA', W.pianos.map((t) => t)], ['ampASA', W.attack], ['ampDSA', W.times.slice(0, 128)], ['ampRSA', W.times.slice(128, 256)], ['freqSA', W.times.slice(256, 384)], ['lfoRateSA', W.times.slice(384)]]) assert.deepEqual(list(key), want, key);
  assert.deepEqual([D.CLOCK.arp, D.CLOCK.lfo, D.CLOCK.fx, D.CLOCK.delay], [W.clockArp, W.clockLfo, W.clockFx, W.clockDelay]); assert.ok(d.length);
});
