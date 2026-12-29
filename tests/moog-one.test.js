// Moog One: the NRPN table, the preset file and the translator. The maker's own document and preset files are read at run time from
// the working copy in re/ and skipped without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { def, internals as I, nrpn, toMidi, fromMidi, receive } from '../js/devices/defs/moog-one.js';
import { ROWS, OWN, ROW, LISTS, KNOBS, SYNTH, HEAD, NRPN_STEP, MAX, envSeconds, envPlace, divisionAt, envDivision, DIVISIONS, lfoHz } from '../js/devices/defs/moog-one-data.js';
import { read, write, initPreset, presetName, putName, readPresetFile, presetFile, valueIn, putOn, synthOn } from '../js/devices/defs/moog-one-file.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const [preset, controls] = def.objects, { PARAMS, unit } = I, ctx = { channel: 2 }, param = (k) => PARAMS.find((p) => p.key === k);
const now = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), show = (k, d) => { const p = now(param(k), d); return p.options ? p.options.find(([v]) => v === readParam(d, p))?.[1] : p.format(readParam(d, p)); };
const HERE = fileURLToPath(new URL('../re/other/pop/one/', import.meta.url)), PACKS = `${HERE}packs`, TABLE = `${HERE}txt/Moog One Midi Learn Addendum.txt`;
const factory = () => (existsSync(PACKS) ? readdirSync(PACKS, { recursive: true, withFileTypes: true }).filter((e) => /\.m1p$/.test(e.name)).map((e) => [e.name, new Uint8Array(readFileSync(`${e.parentPath}/${e.name}`))]) : []);
const text = (b) => new TextDecoder().decode(b), bytes = (s) => new TextEncoder().encode(s);
const diff = (a, b) => { const x = text(a).split('\n'), y = text(b).split('\n'); assert.equal(x.length, y.length); return y.filter((l, i) => l !== x[i]); };

/** A preset file made up for the tests: only the lines that the editor uses, and some that it must not touch. */
function made(version = 14) {
  const v = { l: (r) => LISTS[r.list].find(([x]) => x === r.start)[0] }, L = ['/meta/name "TEST SOUND"', '/meta/comment "A\\nB"', '/meta/category "BASS"', '/meta/mood "DARK"', `/p/version ${version}`, '/p/clk/rate 1.2e2'];
  for (const t of [1, 2, 3]) {
    const at = `/p/part/t/${t}/`; L.push(`${at}en ${t === 1}`, `${at}p/seq/steps/1/note [6e1, 0.50000000000000000000]`);
    for (const r of OWN) {
      if (r.key === 'svfMode') { for (const n of [1, 2]) L.push(`${at}p/fa/${n}/lp true`, `${at}p/fa/${n}/bp false`, `${at}p/fa/${n}/hp false`); continue; }
      const x = r.key === 'noiseSustain' ? 1 : r.kind === 'l' ? v.l(r) : r.start; L.push(`${at}${r.path} ${r.key === 'fmRoute' ? '[3, 1]' : JSON.stringify(x)}${r.key === 'osc1Beat' ? ' #raw' : ''}`);
      if (r.kind === 'time') L.push(`${at}${r.path.replace('knobs/', '')} ${envSeconds(r.start)}`); if (r.kind === 'gate') L.push(`${at}${r.path.replace('knobs/', '')} 0`);
      if (r.kind === 'semi') L.push(`${at}${r.path.replace(/po$/, 'knobs/po')} 0`); if (r.kind === 'rate') L.push(`${at}p/l${r.lfo[3]}/f 3.007`, `${at}p/l${r.lfo[3]}/div 6`);
      if (r.kind === 'vary') for (const w of ['tri', 'pulse', 'saw', 'sh']) L.push(`${at}p/l${r.key[3]}/var_${w} 0`);
    }
    L.push(`${at}a/voice-limit-mode "avail"`, `${at}a/unison/pitch-spread 0`, `${at}p/noise/ar false`);
  }
  return bytes(`${L.join('\n')}\n`);
}
const change = (file, edit) => { const { data } = readPresetFile(file); edit(data); return diff(file, presetFile(data).bytes); };

test('Moog One: 118 NRPN numbers for each synth, none twice; the numbers and parts of a list as in the table of Moog', (t) => {
  const numbers = OWN.flatMap((r) => [r.nrpn, r.nrpnSync]).filter(Number.isFinite); assert.equal(numbers.length, 118); assert.equal(new Set(numbers).size, 118); assert.ok(Math.max(...numbers) < NRPN_STEP);
  assert.deepEqual(nrpn(ctx, 4391, 8191), [[0xb2, 99, 34], [0xb2, 98, 39], [0xb2, 6, 63], [0xb2, 38, 127]]);
  if (!existsSync(TABLE)) return t.skip('the document of Moog is not here');
  const doc = readFileSync(TABLE, 'utf8'), found = new Set([...doc.matchAll(/(\d+) \((\d+), (\d+)\)/g)].map((m) => { assert.equal(Number(m[1]), Number(m[2]) * 128 + Number(m[3]), m[0]); return Number(m[1]); }));
  const ours = new Set([1, 2, ...numbers.flatMap((n) => [n, n + NRPN_STEP, n + 2 * NRPN_STEP])]);
  assert.deepEqual([...ours].filter((n) => !found.has(n)), [], 'ours, not in the table'); assert.deepEqual([...found].filter((n) => !ours.has(n)), [], 'in the table, not ours');
  const parts = (r) => LISTS[r.list].map((_, i) => { let lo = 0; while (fromMidi(r, lo) !== i) lo++; let hi = lo; while (hi < MAX && fromMidi(r, hi + 1) === i) hi++; return `${lo}-${hi}`; });
  for (const r of OWN.filter((x) => x.kind === 'l' && x.nrpn)) for (const [i, p] of parts(r).entries()) { assert.ok(doc.includes(`(${p})`), `${r.key} ${p}`); assert.equal(fromMidi(r, toMidi(r, i)), i); }
  for (const i of DIVISIONS.keys()) { const v = toMidi(ROW.lfo1Rate, i / 12); assert.equal(divisionAt(v / MAX), i); const m = new RegExp(`\\b${DIVISIONS[i].replace('/', '\\/')} \\((\\d+)(?:-(\\d+))?\\)`).exec(doc); assert.ok(v >= Number(m[1]) && v <= Number(m[2] ?? m[1]), `${DIVISIONS[i]} ${v}`); }
});

test('Moog One: every value of each parameter goes in and comes back in each synth, and changes no other', () => {
  for (const t of [0, 1, 2]) {
    unit.synth = t;
    for (const p of PARAMS) {
      const all = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i).filter((_, i, a) => i % 37 === 0 || i === a.length - 1), d = initPreset(), r = ROW[p.key];
      for (const v of all) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (!p.options) { const s = now(p, d).format(v); assert.ok(s && !/NaN|undefined/.test(s), `${p.key} ${v} ${s}`); } }
      const e = initPreset(), from = r?.common ? r.at : p.offset + t * SYNTH; if (!/^lfo\dSync$/.test(p.key)) d.forEach((x, i) => { if (i < from || i >= from + 8) assert.equal(x, e[i], `${p.key} at ${i}`); });
      assert.ok(preset.layout.some((l) => l.group === p.group), p.group); assert.ok(preset.sections.some((s) => s.key === p.section), p.key);
      if (p.parse) for (const v of all) { const back = p.parse(p.format(v)); assert.ok(Math.abs(back - v) <= Math.max(2, 0.012 * (p.max - p.min)), `${p.key} ${p.format(v)}: ${v} ${back}`); }
    }
  }
  unit.synth = 0;
});

test('Moog One: a change goes out as NRPN and comes back from the unit, also when the number is sent once', () => {
  let d = initPreset(); unit.synth = 1; const p = param('svfCutoff'); writeParam(d, p, 500);
  const m = p.send(500, ctx, d); assert.equal((m[0][2] << 7) | m[1][2], 950 + NRPN_STEP); assert.equal((m[2][2] << 7) | m[3][2], 8192);
  assert.equal(param('svfTrack').send(3, ctx, d), null, 'only in the file');
  let e = initPreset(); for (const x of m) e = receive(x, e, ctx) ?? e; assert.equal(readParam(e, p), 500);
  for (const x of [[0xb2, 6, 0], [0xb2, 38, 0]]) e = receive(x, e, ctx) ?? e; assert.equal(readParam(e, p), 0);
  assert.equal(receive([0xb3, 6, 9], e, ctx), null, 'another channel');
  unit.synth = 0;
  // a synced time uses its own number, and the number of the unit tells which one counts
  writeParam(d, param('ampEgSync'), 1); writeParam(d, param('ampEgAttack'), 500); const s = param('ampEgAttack').send(500, ctx, d); assert.equal((s[0][2] << 7) | s[1][2], 722);
  assert.equal(show('ampEgAttack', d), '1'); for (const x of s) e = receive(x, e, ctx) ?? e; assert.equal(read(e, ROW.ampEgSync, 0), 1); assert.equal(show('ampEgAttack', e), '1');
  const sim = def.simulate(), w = I.synthMsgs(d, ctx, 0); assert.equal(w.length, 4 * 105); for (const x of w) sim.handle(x);
  for (const r of I.LIVE) assert.ok(Math.abs(read(sim.state.preset, r, 0) - read(d, r, 0)) < 0.003 * (KNOBS[r.kind] ? KNOBS[r.kind][1] - KNOBS[r.kind][0] : 1) + 1e-9, r.key);
});

test('Moog One: opened and saved without a change, a file stays the same; a change touches its own lines only', () => {
  const f = made(); { const { data, version } = readPresetFile(f); assert.equal(version, 14); assert.equal(presetName(data), 'TEST SOUND'); const o = presetFile(data); assert.deepEqual(o.bytes, f); assert.equal(o.changed, 0); }
  const T = '/p/part/t/1/', put = (k, v) => (d) => writeParam(d, param(k), v);
  assert.deepEqual(change(f, put('mix_o1', 250)), [`${T}p/mix/o1/g 0.25`]);
  assert.deepEqual(change(f, put('fmRoute', 1)), [`${T}p/fm/route [1, 3]`]);
  assert.deepEqual(change(f, put('osc2Pitch', 350)), [`${T}p/o2/po 3.5`, `${T}p/o2/knobs/po 0.5`]);
  assert.deepEqual(change(f, put('svfMode', 3)), [`${T}p/fa/1/hp true`, `${T}p/fa/2/hp true`]);
  assert.deepEqual(change(f, put('noiseSustain', 0)).sort(), [`${T}p/noise/ar true`, `${T}p/noise/s 0`]);
  assert.deepEqual(change(f, put('voices', 6)).sort(), [`${T}a/max-voices 7`, `${T}a/voice-limit-mode "fix"`]);
  assert.deepEqual(change(f, (d) => { d.set(putName(d, 'new "x"')); }), ['/meta/name "NEW X"']);
  { unit.synth = 2; assert.deepEqual(change(f, put('on', 1)), ['/p/part/t/3/en true']); unit.synth = 0; }
  // synced: the lengths follow the tempo of the preset, as in the files of Moog (one whole note at 120 is 2 s)
  const s = change(f, (d) => { put('lfo1Sync', 1)(d); put('lfo1Rate', 250)(d); }); assert.ok(s.includes(`${T}p/l1/div 3`) && s.includes(`${T}p/l1/f 0.0625`) && s.includes(`${T}p/l1/sync true`), s.join('\n'));
  const e = change(f, (d) => { put('ampEgSync', 1)(d); put('ampEgAttack', 500)(d); put('ampEgHold', 1)(d); }); assert.ok(e.includes(`${T}p/e2/a 2`) && e.includes(`${T}p/e2/h 0.03125`) && e.includes(`${T}p/e2/knobs/h 1`), e.join('\n'));
  const short = bytes(text(f).split('\n').filter((l) => !/pan-spread/.test(l)).join('\n')), { data } = readPresetFile(short); put('spread', 400)(data); assert.deepEqual(presetFile(data).missing, ['Spread']);
  assert.throws(() => readPresetFile(made(15)), /newer system/); assert.equal(readPresetFile(bytes('/hello 1\n')), null); assert.equal(readPresetFile(new Uint8Array(20)), null);
});

test('Moog One: a sound without a file goes onto a preset file that the user chooses', () => {
  const d = putName(initPreset(), 'FRESH'); writeParam(d, param('ladderResonance'), 500); assert.equal(presetFile(d), null);
  const o = readPresetFile(presetFile(d, made()).bytes); assert.equal(presetName(o.data), 'FRESH'); assert.equal(readParam(o.data, param('ladderResonance')), 500); assert.match(text(presetFile(o.data).bytes), /seq\/steps\/1\/note \[6e1, 0\.50000000000000000000\]/);
});

test('Moog One: texts', () => {
  const d = initPreset(), put = (k, v) => write(d, ROW[k], v);
  put('ladderCutoff', 69); assert.match(show('ladderCutoff', d), /^4(3[789]|4[012])/); assert.equal(show('svfCutoff', d), '20.00 kHz'); put('lfo1Range', 3); put('lfo1Rate', 1); assert.equal(show('lfo1Rate', d), '1.00 kHz');
  put('pan', 0); assert.equal(show('pan', d), '100% L'); put('filterEgScale', 1); assert.equal(show('filterEgScale', d), '1000%'); put('ampEgCurve_a', -1); assert.equal(show('ampEgCurve_a', d), '100% logarithmic');
  put('osc2Pitch', 14.45); assert.equal(show('osc2Pitch', d), '+14.45 st'); put('ampEgAttack', 1); assert.equal(show('ampEgAttack', d), '10.00 s'); put('ampEgDelay', 0); assert.equal(show('ampEgDelay', d), 'Off');
  for (const x of [0.001, 0.005, 0.01, 0.3, 0.75, 1]) assert.ok(Math.abs(envPlace(envSeconds(Math.max(x, 0.00182406))) - Math.max(x, 0.00182406)) < 2e-3, `${x}`);
  assert.equal(DIVISIONS[envDivision(0)], '1/64'); assert.equal(DIVISIONS[envDivision(1)], '64');
  assert.deepEqual(preset.slots.recall(1, 2, ctx), [[0xc2, 10]]); assert.equal(preset.slots.slotLabel(7, 7), 'H8');
  assert.equal(controls.params.length, 8); assert.deepEqual(controls.params[0].send(1000, ctx)[2], [0xb2, 6, 127]);
});

test('Moog One: a preset becomes a common sound and comes back; one from elsewhere goes into synth 1', () => {
  const d = readPresetFile(made()).data, c = preset.toCommon(d); assert.equal(c.name, 'TEST SOUND'); assert.deepEqual(preset.fromCommon(c).data, d);
  const { extra, ...plain } = c, o = preset.fromCommon(plain).data; assert.equal(o.length, HEAD); assert.ok(synthOn(o, 0) && !synthOn(o, 1));
  const back = preset.toCommon(o); assert.deepEqual(back.osc, plain.osc); assert.deepEqual(back.filter, plain.filter); assert.deepEqual(back.voice, plain.voice); assert.deepEqual(back.lfo.map((x) => x.wave), plain.lfo.map((x) => x.wave));
});

test('Moog One: the 222 presets of Moog open, stay the same when saved, and hold only values that the editor knows', (t) => {
  const all = factory(); if (!all.length) return t.skip('the presets of Moog are not here');
  let packed = 0, other = 0; const seen = new Set();
  for (const [name, b] of all) {
    const { data } = readPresetFile(b), o = presetFile(data); assert.deepEqual(o.bytes, b, name); packed = Math.max(packed, data.length);
    for (const r of ROWS) for (const s of r.common ? [0] : [0, 1, 2]) { const v = read(data, r, s); assert.ok(Number.isFinite(v), `${name} ${r.key}`); if (r.kind === 'l' && v < 0) { other++; seen.add(r.key); } const k = KNOBS[r.kind]; if (k && !['semi', 'gate'].includes(r.kind)) assert.ok(v >= k[0] - 1e-3 && v <= k[1] + 1e-3 || r.key === 'noiseRelease' || r.key === 'noiseAttack', `${name} ${r.key} ${v}`); }
    // each value written again from the editor gives the value that Moog wrote
    const d = Uint8Array.from(data), lines = new Map(text(b).split('\n').map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)]));
    for (const s of [0, 1, 2]) for (const [i, k] of [[1, 'filterEg'], [2, 'ampEg'], [3, 'modEg']]) for (const [x, y] of [['Attack', 'a'], ['Decay', 'd'], ['Release', 'r']]) if (!read(d, ROW[`${k}Sync`], s)) { const have = valueIn(lines.get(`/p/part/t/${s + 1}/p/e${i}/${y}`)), us = envSeconds(read(d, ROW[k + x], s)); assert.ok(Math.abs(us - have) < 0.02 * have + 1e-5, `${name} ${k}${x} ${us} ${have}`); }
    for (const s of [0, 1, 2]) for (const n of [1, 2, 3, 4]) { const at = `/p/part/t/${s + 1}/p/l${n}/`, x = read(d, ROW[`lfo${n}Rate`], s); if (read(d, ROW[`lfo${n}Sync`], s)) assert.equal(divisionAt(x), valueIn(lines.get(`${at}div`)), `${name} LFO ${n}`); else assert.ok(Math.abs(lfoHz(x) - valueIn(lines.get(`${at}f`))) < 0.002, `${name} LFO ${n}`); }
  }
  assert.ok(packed < 200000, `${packed}`); assert.deepEqual([...seen].sort(), ['ladderFmSource', 'svfFmSource', 'unisonCount', 'voices'], 'kept as they are'); assert.ok(other < 8, `${other} values outside the lists`);
  t.diagnostic(`${all.length} files, largest packed ${packed}`);
});
