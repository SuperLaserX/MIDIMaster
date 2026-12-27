// Moog Muse: the patch file and its values, CC numbers and scaling, parameters, slots, files and translator. The factory patches
// are read at run time from the firmware collection's working copy and skipped without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { def, internals as I, initPatch, patchFile, readPatchFile, patchName, putName, read, write, settle, toCC, fromCC } from '../js/devices/defs/moog-muse.js';
import { ROWS, ROW, LISTS, KNOBS, TIMBRE, NAME_AT, NAME, SIZE_ALL, PANEL_CC, DIVISIONS, divisionText, clockText, knobPlace, knobValue, lfoHz, hzPlace, lowUnder, HIGH_MIN } from '../js/devices/defs/moog-muse-data.js';
import * as Q from '../js/devices/defs/moog-muse-seq.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { findStepLanes } from '../js/devices/generic/step-lanes.js';

const { PARAMS, unit } = I, [patch, sequence, chain, map, controls] = def.objects, ctx = { channel: 2 };
const param = (key) => PARAMS.find((p) => p.key === key), show = (key, d) => { const p = param(key), x = p.dynamic?.(d) ?? {}; return (x.format ?? p.format ?? String)(readParam(d, p)); };
const valuesOf = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const HERE = fileURLToPath(new URL('../re/other/pop/muse/', import.meta.url)), BANKS = `${HERE}banks/Firmware 1.4 Patch Banks`;
const factory = () => (existsSync(BANKS) ? readdirSync(BANKS, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /^[^.].*\.mmp$/.test(e.name)).map((e) => [e.name, `${e.parentPath}/${e.name}`]) : []);
const timbreB = (f) => { unit.timbre = 1; try { return f(); } finally { unit.timbre = 0; } };

test('Muse: the data holds every key of the file once, without gaps', () => {
  assert.equal(ROWS.length, 417); assert.equal(new Set(ROWS.map((r) => r.key)).size, 417);
  const used = new Uint8Array(SIZE_ALL);
  for (const r of ROWS) for (const t of r.both ? [0, 1] : [0]) for (let i = 0; i < r.size; i++) used[r.at + t * TIMBRE + i]++;
  assert.ok(used.slice(0, NAME_AT).every((x) => x === 1)); assert.equal(NAME_AT + NAME, SIZE_ALL);
});

test('Muse: every value of each parameter goes in and comes back in both timbres, and changes nothing else', () => {
  const COUPLED = /^modMap(ControllerAmount|FunctionDepth|Function\d|Dest)|^voiceControlTimbre[AB]Count|^vca(Offset|EnvelopeAmount)$|Rate(Low|High)Limit$|Leapfrog|^timbreEdit/;
  for (const t of [0, 1]) {
    unit.timbre = t;
    for (const p of PARAMS) {
      assert.ok(patch.layout.some((l) => l.group === p.group), p.group); assert.ok(patch.sections.some((s) => s.key === p.section), p.key);
      const all = valuesOf(p.options && p.dynamic ? { ...p, ...p.dynamic(initPatch()) } : p), some = all.length > 60 ? all.filter((_, i) => i % 23 === 0 || i === all.length - 1) : all, r = ROW[p.key] ?? ROW.arpRestSteps, from = r.at + (r.both ? t * TIMBRE : 0);
      const d = initPatch();
      for (const v of some) {
        writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (!p.options) assert.ok(show(p.key, d), p.key);
        if (!COUPLED.test(p.key)) { const e = initPatch(); d.forEach((x, i) => { if (i < from || i >= from + r.size) assert.equal(x, e[i], `${p.key} at ${i}`); }); }
      }
    }
  }
  unit.timbre = 0;
});

test('Muse: what the unit changes along: 8 voices, and amounts of a mod map slot within 100', () => {
  const d = initPatch(), set = (k, v) => writeParam(d, param(k), v), get = (k) => readParam(d, param(k));
  set('voiceControlTimbreACount', 5); assert.equal(get('voiceControlTimbreBCount'), 3); set('voiceControlTimbreBCount', 6); assert.equal(get('voiceControlTimbreACount'), 2);
  set('modMapControllerAmount03', 60); set('modMapFunctionDepth03', 90); assert.equal(get('modMapFunctionDepth03'), 40);
  set('modMapFunctionDepth03', -100); assert.equal(get('modMapFunctionDepth03'), -100); set('modMapControllerAmount03', -20); assert.equal(get('modMapControllerAmount03'), 0);
});

test('Muse: a patch is put right as the unit does it when it plays one (seen in its own program)', () => {
  // the lowest rate stays 5 places under the highest: pairs that the program itself wrote
  for (const [high, low] of [[0.212836, 0.11972], [1, 0.782645], [10, 9.283859], [20, 18.98171], [40.000004, 39.041279], [500, 488.01593]]) assert.ok(Math.abs(lowUnder(high) - low) <= 1e-6 * Math.max(low, 1), `${high}`);
  const d = initPatch(), set = (k, v) => writeParam(d, param(k), v), get = (k) => readParam(d, param(k)), at = (l, f) => LISTS[l].findIndex((x) => x.file === f);
  set('vcaOffset', 300); assert.equal(get('vcaEnvelopeAmount'), 700); set('vcaEnvelopeAmount', 1000); assert.equal(get('vcaOffset'), 0);
  set('lfo1RateHighLimit', 5); assert.equal(get('lfo1RateLowLimit'), 0); assert.match(new TextDecoder().decode(patchFile(d)), /lfo1RateHighLimit : \n\{\n  timbreValues = \[ 0\.013304,/); // 0.013302: the unit refuses the file
  set('lfo1RateLowLimit', 995); assert.equal(get('lfo1RateHighLimit'), 1000);
  set('modMapFunction02', at('fn', 'max')); assert.equal(get('modMapFunctionDest02'), at('fnDest', 'dest')); assert.equal(param('modMapFunctionDest02').dynamic(d).options.length, 1);
  set('modMapFunction02', at('fn', 'slew')); assert.equal(get('modMapFunctionDest02'), at('fnDest', 'source')); assert.equal(param('modMapFunctionDest02').dynamic(d).options.length, 4);
  set('modMapSource02', at('source', 'lfo1Bi')); set('modMapController02', at('source', 'velocity')); set('modMapDest02', at('dest', 'delayMix')); assert.equal(get('modMapSource02'), 0); assert.equal(get('modMapController02'), at('source', 'velocity'));
  assert.equal(param('modMapSource02').dynamic(d).options.length, LISTS.source.length - 10);
  set('arpPatternLeapfrogBw', 4); assert.equal(get('arpPatternLeapfrogFw'), 5); set('arpPatternLeapfrogFw', 2); assert.equal(get('arpPatternLeapfrogBw'), 1);
  const e = initPatch(); for (const r of ROWS) if (r.kind === 'hz') for (const t of r.both ? [0, 1] : [0]) write(e, r, /High/.test(r.key) ? 0 : 1000, t);
  settle(e); assert.ok(Math.abs(read(e, ROW.lfo2RateHighLimit, 1) - HIGH_MIN) < 1e-8); const f = settle(Uint8Array.from(e)); assert.deepEqual(f, e);
});

test('Muse: a value that is not on a step of the control stays exact until the control moves', () => {
  const d = initPatch(); write(d, ROW.filter2Cutoff, 0.123456);
  const p = param('filter2Cutoff'), was = read(d, ROW.filter2Cutoff);
  writeParam(d, p, readParam(d, p)); assert.equal(read(d, ROW.filter2Cutoff), was);
});

test('Muse: texts of the display', () => {
  const d = initPatch(), put = (k, v) => write(d, ROW[k], v);
  put('filter2Cutoff', 53.51318 / 119.58942); assert.match(show('filter2Cutoff', d), /^4(3[789]|4[0123])\./);
  put('vcaPan', 0); assert.equal(show('vcaPan', d), '100L'); put('vcaPan', 0.5); assert.equal(show('vcaPan', d), 'Centre');
  put('vcaEnvelopeDecayCurve', 0.62); assert.equal(show('vcaEnvelopeDecayCurve', d), '62% exponential'); put('vcaEnvelopeDecayCurve', 0); assert.equal(show('vcaEnvelopeDecayCurve', d), 'Linear');
  put('oscillator2Pitch', 7); assert.equal(show('oscillator2Pitch', d), '+7.00'); put('oscillatorsSync', 1); assert.equal(show('oscillator2Pitch', d), '+13.00');
  put('delayTimeLeft', 0.5); assert.equal(show('delayTimeLeft', d), '500 ms'); put('delaySync', 1); put('delayTimeLeft', 0); assert.equal(show('delayTimeLeft', d), '1 D'); put('delayTimeLeft', 2); assert.equal(show('delayTimeLeft', d), '1/64 T');
  put('voiceControlSplitPoint', 60); assert.equal(show('voiceControlSplitPoint', d), 'C4'); assert.equal(param('voiceControlSplitPoint').parse('f#3'), 54);
  put('lfo1Rate', 1); assert.equal(show('lfo1Rate', d), '40.00 Hz'); put('lfo1Rate', 0); assert.equal(show('lfo1Rate', d), '0.01 Hz'); put('lfo1Sync', 1); assert.equal(show('lfo1Rate', d), '64 D');
  assert.equal(show('lfo1RateHighLimit', d), '40.00 Hz');
  for (const [k, text, want] of [['filter1Cutoff', '1 kHz', 1000], ['vcaEnvelopeAttack', '250 ms', 0.25], ['lfo1RateHighLimit', '100', 100], ['delayTimeLeft', '750 ms', 750]]) if (param(k).parse) { const d2 = initPatch(); writeParam(d2, param(k), param(k).parse(text)); assert.ok(Math.abs(parseFloat(show(k, d2)) * (/kHz/.test(show(k, d2)) ? 1000 : 1) - want) < want * 0.02, `${k}: ${show(k, d2)}`); }
});

test('Muse: switches with two texts show each its own', () => {
  const two = (k) => param(k).options.map((o) => o[1]);
  assert.deepEqual([two('vcaPanSpreadFixedVoice'), two('arpPatternDirection'), two('gEg1Source'), two('arpOn')], [['Left / right', 'Even'], ['Up', 'Down'], ['Timbre A', 'Timbre B'], ['Off', 'On']]);
  for (const p of PARAMS) if (p.options) assert.equal(new Set(p.options.map((o) => o[1])).size, p.options.length, p.key);
});

test('Muse: tables of note values and rates', () => {
  assert.deepEqual(['combined', 'straight', 'triplet', 'dotted'].map((k) => [DIVISIONS.lfo[k].length, DIVISIONS.arp[k].length]), [[39, 22], [13, 7], [13, 8], [13, 7]]);
  assert.equal(divisionText('lfo', 0, 19 / 38), '1'); assert.equal(divisionText('arp', 0, 1), '1/64 T'); assert.equal(divisionText('arp', 2, 0), '2 T');
  for (const hz of [0.01, 1, 40, 700]) assert.ok(Math.abs(lfoHz(1, 0, hz) - hz) < hz * 0.01, `${hz}`);
  assert.ok(Math.abs(hzPlace(1000) - 1000) < 0.01);
  for (const k of Object.keys(KNOBS)) for (const x of [0.2, 0.5, 0.7]) { const v = knobValue(k, x); assert.ok(Math.abs(knobValue(k, knobPlace(k, v)) - v) < 1e-6 * Math.max(1, Math.abs(v)), k); }
});

test('Muse: a patch file goes out and comes back, also our own Init; wrong files are refused with a reason', () => {
  const d = putName(initPatch(), 'init 1'), b = patchFile(d);
  assert.deepEqual(readPatchFile(b, 'init 1.mmp'), { version: 14, data: d, missing: [] });
  const text = new TextDecoder().decode(b), enc = (s) => new TextEncoder().encode(s);
  assert.throws(() => readPatchFile(enc(text.replace('Version = 14', 'Version = 15'))), /newer system/); assert.throws(() => readPatchFile(enc(text.replace('Version = 14', 'Version = 7'))), /old system/);
  assert.throws(() => readPatchFile(enc(text.replace('"serial"', '"sideways"'))), /filtersOrder/);
  const old = readPatchFile(enc(text.replace('Version = 14', 'Version = 11').replace(/lfo1Env : \n\{[^}]*\};\n/, ''))); assert.deepEqual(old.missing, ['lfo1Env']);
  assert.equal(readPatchFile(enc('hello')), null); assert.equal(readPatchFile(enc('Version = 3;\nSettings : {};')), null);
  assert.equal(patchName(putName(d, 'Ünit "x" pad/1234567890')), 'nit x pad1234567');
});

test('Muse: the maker\'s own patches come back byte for byte', { skip: factory().length ? false : 'no factory patches here' }, () => {
  const list = factory(); assert.equal(list.length, 64);
  for (const [name, path] of list) {
    const b = Uint8Array.from(readFileSync(path)), f = readPatchFile(b, name);
    assert.deepEqual(f.missing, []); assert.equal(patchName(f.data), name.slice(0, -4).trimEnd(), name); assert.equal(Buffer.compare(Buffer.from(patchFile(f.data)), Buffer.from(b)), 0, name); assert.deepEqual(settle(Uint8Array.from(f.data)), f.data, `${name} needs nothing`);
    for (const t of [0, 1]) { unit.timbre = t; for (const p of PARAMS) { const v = readParam(f.data, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${name} ${p.key} ${v}`); } }
    unit.timbre = 0;
    const c = patch.toCommon(f.data), back = patch.fromCommon(c); assert.deepEqual(back.data, f.data, name);
  }
});

test('Muse: CC numbers, channels and scaling', () => {
  assert.equal(ROWS.filter((r) => r.cc !== null).length, 95); assert.equal(new Set(ROWS.map((r) => r.cc).filter((x) => x !== null)).size, 95);
  for (const r of ROWS.filter((x) => x.cc !== null)) {
    if (r.kind === 'l') LISTS[r.arg[0]].forEach((_, i) => assert.equal(fromCC(r, toCC(r, i)), i, r.key)); else if (r.kind === 'b') { assert.equal(fromCC(r, toCC(r, 1)), 1); assert.equal(fromCC(r, 63), 0); } else for (const c of [0, 1, 30, 64, 100, 127]) { const v = fromCC(r, c); assert.equal(fromCC(r, toCC(r, v)), v, `${r.key} ${c}`); }
  }
  const d = initPatch(), send = (key) => param(key).send(null, ctx, d);
  assert.deepEqual(send('filter2Cutoff'), [[0xb2, 72, 127]]); assert.deepEqual(timbreB(() => send('filter2Cutoff')), [[0xb3, 72, 127]]); assert.deepEqual(timbreB(() => send('delayMix')), [[0xb2, 105, 32]]);
  assert.equal(send('modMapFunctionDepth01'), null); assert.match(param('modMapFunctionDepth01').help, /patch file/); assert.match(param('lfo1Rate').help, /panel/);
  const all = patch.sendAll.build(d, ctx), cc = (ch) => all.filter((m) => m[0] === (0xb0 | ch)).map((m) => m[1]);
  assert.ok(all.every((m) => m.length === 3)); assert.ok([...PANEL_CC].every((c) => cc(2).includes(c) && !cc(3).includes(c))); assert.equal(cc(2).length, 95);
  const other = timbreB(() => patch.sendAll.build(d, ctx)); assert.ok([...PANEL_CC].every((c) => !other.some((m) => m[0] === 0xb2 && m[1] === c) && other.some((m) => m[0] === 0xb3 && m[1] === c)));
  assert.equal(new Set(all.map((m) => `${m[0]}/${m[1]}`)).size, all.length);
});

test('Muse: the knobs of the unit move the editor, other messages do not', () => {
  const d = initPatch(), got = patch.receive([0xb2, 67, 64], d, ctx); assert.ok(Math.abs(read(got, ROW.filter1Cutoff) - 64 / 127) < 1e-6);
  assert.ok(Math.abs(read(timbreB(() => patch.receive([0xb2, 67, 64], d, ctx)), ROW.filter1Cutoff, 1) - 64 / 127) < 1e-6);
  for (const m of [[0xb5, 67, 64], [0xb2, 120, 0], [0x92, 67, 64], [0xf0, 0x7e, 0xf7]]) assert.equal(patch.receive(m, d, ctx), null);
});

test('Muse: a patch of the unit is chosen by CC 32 (1-16) and a program change; the demo unit follows', () => {
  assert.deepEqual(patch.slots.recall(3, 4, ctx), [[0xb2, 32, 3], [0xc2, 4]]); assert.equal(patch.slots.writable(1), false);
  const s = def.simulate(); for (const m of patch.slots.recall(16, 15, { channel: 0 })) s.handle(m); assert.deepEqual([s.state.bank, s.state.slot], [16, 15]);
  for (const m of patch.sendAll.build(initPatch(), { channel: 0 })) s.handle(m);
  for (const r of ROWS.filter((x) => x.cc !== null)) assert.equal(toCC(r, read(s.state.patch, r)), toCC(r, read(initPatch(), r)), r.key);
  assert.deepEqual(controls.params.find((p) => p.key === 'cc116').send(127, ctx), [[0xb2, 116, 127]]); assert.equal(formatParam(controls.params[0], 0), '30.0 BPM');
});

test('Muse: rhythm of the arpeggiator as a step grid with 64 steps', () => {
  const steps = PARAMS.filter((p) => p.group === 'Rhythm'), d = initPatch(); assert.equal(steps.length, 64); assert.ok(findStepLanes(steps));
  assert.ok(steps.every((p) => readParam(d, p) === 1)); for (const i of [1, 2, 4, 5]) writeParam(d, steps[i], 0);
  assert.match(new TextDecoder().decode(patchFile(d)), new RegExp(`arpRestSteps : \n\\{\n  value = ${BigInt.asIntN(64, ~BigInt(0b110110))}L;`));
});

test('Muse: timbres are copied and swapped whole', () => {
  const d = initPatch(); write(d, ROW.filter2Resonance, 0.5); write(d, ROW.filter2Resonance, 0.25, 1);
  assert.deepEqual([0, 1].map((t) => read(I.swapTimbres(d), ROW.filter2Resonance, t)), [0.25, 0.5]); assert.equal(read(I.copyTimbre(d), ROW.filter2Resonance, 1), 0.5); assert.deepEqual(I.swapTimbres(I.swapTimbres(d)), d);
});

test('Muse: patch files in the Branch Library', () => {
  const [f] = def.files, b = patchFile(initPatch()); assert.equal(f.identify(b, 'soft pad.mmp').name, 'soft pad'); assert.equal(f.identify(Uint8Array.of(1, 2, 3), 'x'), null);
  const [p] = f.patches(b, { name: 'soft pad' }); assert.equal(p.object, 'patch'); assert.equal(p.data.length, SIZE_ALL); assert.equal(f.patches(b)[0].name, 'Muse patch');
});

test('Muse: patch files into the Head Library, named after the file', async () => {
  const { importFiles } = await import('../js/core/mainlib/importers.js');
  const d = initPatch(); write(d, ROW.filter2Resonance, 0.5, 1); const bytes = patchFile(d);
  const r = await importFiles([{ name: 'Soft Pad.mmp', bytes }]); assert.equal(r.patches.length, 1); const [p] = r.patches;
  assert.deepEqual([p.name, p.device.id, p.source.file], ['Soft Pad', 'moog-muse', 'Soft Pad.mmp']);
  // a file of an old system, and one that is no patch: no patch, with the reason
  const old = await importFiles([{ name: 'Old.mmp', bytes: new TextEncoder().encode(new TextDecoder().decode(bytes).replace(/Version = \d+/, 'Version = 3')) }]);
  assert.equal(old.patches.length, 0); assert.match(old.report[0].error, /old system \(file version 3\)/);
  assert.equal(def.readFile('a.svd', bytes), null); assert.equal(def.readFile('x.mmp', Uint8Array.of(1, 2, 3)), null);
});

test('Muse: sounds from other instruments', () => {
  const c = { name: 'Reso Bass', osc: [{ on: true, wave: 'saw', coarse: -12, fine: 5, level: 0.8 }, { on: true, wave: 'square', coarse: 7, level: 0.4, pulseWidth: 0.3 }, { on: true, wave: 'noise', level: 0.2 }], voice: { mode: 'mono', portamento: { on: true, time: 0.3 }, bendUp: 2, bendDown: 2 }, filter: { type: 'lpf', slope: 24, cutoff: 0.4, resonance: 0.6, envDepth: 0.5, keyTrack: 0.5, lfo1: 0.2, env: { attack: 0, decay: 0.4, sustain: 0.2, release: 0.3 } }, amp: { level: 0.9, env: { attack: 0.1, decay: 0.5, sustain: 0.7, release: 0.4 } }, lfo: [{ wave: 'sine', rate: 0.5 }], pitch: { lfo1: 0.1 } };
  const { data: d, report } = patch.fromCommon(c), g = (k) => read(d, ROW[k]), near = (a, b) => assert.ok(Math.abs(a - b) < 0.011, `${a} ${b}`);
  assert.equal(patchName(d), 'Reso Bass'); assert.equal(g('oscillator1Octave'), 0); near(g('oscillator1Pitch'), 0.05); assert.equal(g('oscillator2Octave'), 2); near(g('oscillator2Pitch'), -5); near(g('oscillator2PulseWidth'), 0.3); near(g('mixerNoise'), 0.2);
  assert.equal(g('voiceControlMono'), 1); assert.equal(g('pitchWheelRange'), 2); near(g('filter2Cutoff'), 0.4); assert.equal(g('filter2KbTrack'), 1); assert.equal(g('modMapDest01'), LISTS.dest.findIndex((x) => x.file === 'filter2Cutoff')); near(g('modMapFunctionDepth01'), 0.2);
  assert.ok(report.mapped.length > 10); const { extra, ...plain } = patch.toCommon(d); assert.ok(extra);
  near(plain.filter.cutoff, 0.4); near(plain.filter.lfo1, 0.2); near(plain.amp.env.decay, 0.5); near(plain.pitch.lfo1, 0.1); assert.equal(plain.lfo[0].wave, 'sine'); assert.equal(plain.osc[0].wave, 'saw'); assert.equal(plain.osc[1].coarse, 7);
  const again = patch.fromCommon(plain).data; for (const k of ['oscillator2Pitch', 'filter2Cutoff', 'vcaEnvelopeDecay', 'glide']) near(read(again, ROW[k]), g(k));
  for (const type of ['hpf', 'bpf']) assert.equal(patch.toCommon(patch.fromCommon({ ...c, filter: { ...c.filter, type } }).data).filter.type, type);
});

// ------------------------------------------------------------------ sequences, chains and chord maps
const enc = (s) => new TextEncoder().encode(s), dec = (b) => new TextDecoder().decode(b);
const of = (obj, key) => obj.params.find((p) => p.key === key), viewOf = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const every = (p, d) => { const v = viewOf(p, d); return v.options ? v.options.map((o) => o[0]) : Array.from({ length: v.max - v.min + 1 }, (_, i) => v.min + i); };

test('Muse: note values of the arpeggiator and the sequencer, as its program shows them', () => {
  assert.deepEqual([0, 0.044, 0.087, 0.131, 0.174, 0.435, 0.522, 0.696, 0.957, 1].map((x) => clockText(0, x)), ['2 D', '2', '1 D', '2 T', '1', '1/4', '1/4 T', '1/16', '1/64', '1/64 T']);
  assert.deepEqual([0, 0.13, 0.131, 0.261, 0.392, 0.522, 0.653, 0.783, 0.914, 1].map((x) => clockText(1, x)), ['2', '2', '1', '1/2', '1/4', '1/8', '1/16', '1/32', '1/64', '1/64']);
  const d = initPatch(); write(d, ROW.arpClockDivType, 1); write(d, ROW.arpClockDiv, 0.72); assert.equal(show('arpClockDiv', d), '1/16');
});

test('Muse: a sequence file goes out and comes back; the empty one is what the unit writes', () => {
  const d = Q.initSequence(), file = Q.sequenceFile(d), at = HERE + 'seq_new_sequence.mmseq.txt';
  if (existsSync(at)) assert.equal(dec(file), readFileSync(at, 'utf8').replaceAll('\r\n', '\n'));
  assert.deepEqual(Q.readSequenceFile(file), { version: 3, data: d, missing: 0 });
  assert.equal(Q.sequenceName(Q.readSequenceFile(file, 'library/my line.mmseq').data), 'my line');
  const r = Uint8Array.from(d); let n = 7; // every value anywhere in its range
  for (const p of sequence.params) { const vs = every(p, r); n = (n * 1103 + 12345) & 0xffff; writeParam(r, p, vs[n % vs.length]); }
  assert.deepEqual(Q.readSequenceFile(Q.sequenceFile(r)).data, r);
  assert.throws(() => Q.readSequenceFile(enc(dec(file).replace('Version = 3', 'Version = 4'))), /newer system/);
  assert.equal(Q.readSequenceFile(patchFile(initPatch())), null); assert.equal(readPatchFile(file), null); assert.equal(Q.readSequenceFile(enc('hello')), null);
  const old = Q.readSequenceFile(enc(dec(file).replace(/^ *\w+Prob\w*B = .*\n/gm, '').replace(/(Prob\w*)A = /g, '$1 = ').replace('NoteProbability = 0.0', 'NoteProbability = 0.25').replace('Swing = 0.0;', 'Swing = 7.0;')));
  assert.equal(old.missing, 0); assert.deepEqual(['A1', 'B1', 'A2'].map((x) => readParam(old.data, of(sequence, `NoteProbability${x}`))), [25, 25, 0]); assert.match(dec(Q.sequenceFile(old.data)), /Swing = 1\.0;/);
});

test('Muse: every setting of a sequence goes in and comes back, for each line of notes', () => {
  const seen = new Set(sequence.params.map((p) => p.key)); assert.equal(seen.size, sequence.params.length);
  for (const line of [0, 5, 15]) {
    sequence.target.set(line);
    for (const p of sequence.params) {
      if (/[2-9]\d$|_\d\d$/.test(p.key)) continue;
      const d = Q.initSequence(), vs = every(p, d);
      for (const v of vs.length > 200 ? vs.filter((_, i) => i % 37 === 0) : vs) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(viewOf(p, d), v), p.key); }
    }
  }
  sequence.target.set(0);
  for (const s of sequence.sections) assert.ok(sequence.params.some((p) => p.section === s.key)); for (const p of sequence.params) assert.ok(sequence.layout.some((l) => l.group === p.group), p.group);
});

test('Muse: the notes of a sequence: rest, gate, lines, and values between the steps of the grid stay', () => {
  const d = Q.initSequence(), note = of(sequence, 'note3'), gate = of(sequence, 'gate3');
  assert.equal(readParam(d, note), -1); assert.equal(formatParam(note, -1), 'Rest'); assert.equal(gate.dynamic(d).hidden, true);
  writeParam(d, note, note.parse('C4')); assert.match(dec(Q.sequenceFile(d)), /Pitch = 60;\n\s+Active = true;/); assert.equal(gate.dynamic(d).hidden, false);
  writeParam(d, note, -1); assert.match(dec(Q.sequenceFile(d)), /Pitch = 60;\n\s+Active = false;/); writeParam(d, note, 60);
  const odd = Q.readSequenceFile(enc(dec(Q.sequenceFile(d)).replace(/(Pitch = 60;\s+Active = true;\s+GateLength = )0\.5/, '$12.37'))).data; assert.equal(formatParam(gate, readParam(odd, gate)), '2.25');
  writeParam(odd, gate, readParam(odd, gate)); assert.match(dec(Q.sequenceFile(odd)), /GateLength = 2\.37;/); writeParam(odd, gate, gate.parse('4')); assert.match(dec(Q.sequenceFile(odd)), /GateLength = 4\.0;/);
  sequence.target.set(8); assert.equal(readParam(d, note), -1); writeParam(d, note, 96); assert.match(dec(Q.sequenceFile(d)), /CoinToss1 : \n\s+\{\n[^}]*Pitch = 96;/); sequence.target.set(0);
  const f = findStepLanes(sequence.params.filter((p) => p.group === 'Notes'), 'Notes', true); assert.deepEqual(f.lanes.map((l) => l.rest), ['Note', 'Gate', 'Velocity', 'Timing', 'Timbre', 'Tie']); assert.equal(f.length, 64);
  assert.equal(sequence.groupInfo.Notes.steps.end(d), 16);
});

test('Muse: note value, swing, recorded controls and the locked patch of a sequence', () => {
  const d = Q.initSequence(), div = of(sequence, 'ClockDiv'), text = () => viewOf(div, d).options.find(([v]) => v === readParam(d, div))[1];
  assert.equal(text(), '1/16'); writeParam(d, of(sequence, 'ClockDivType'), 3); assert.equal(text(), '1/16'); writeParam(d, of(sequence, 'ClockDivType'), 1); assert.equal(text(), '1/16 T');
  for (const type of [0, 1, 2, 3]) { writeParam(d, of(sequence, 'ClockDivType'), type); for (const [v, t] of viewOf(div, d).options) { writeParam(d, div, v); assert.equal(text(), t); assert.equal(clockText([1, 2, 3, 0][type], new DataView(d.buffer).getFloat32(16, true)), t); } }
  writeParam(d, of(sequence, 'Swing'), 75); assert.match(dec(Q.sequenceFile(d)), /Swing = 0\.5;/);
  assert.equal(Q.CONTROLS.size, 102); const lane = of(sequence, 'lane1'); assert.equal(viewOf(lane, d).options.length, 103); lane.set(d, 2); assert.equal(viewOf(lane, d).options.at(-1)[1], 'CC 2');
});

test('Muse: the chain of a bank', () => {
  const d = Q.initChain(), at = HERE + 'seq_bank16.bank.txt'; if (existsSync(at)) assert.equal(dec(Q.chainFile(d)), readFileSync(at, 'utf8').replaceAll('\r\n', '\n'));
  writeParam(d, of(chain, 'chain1'), 15); writeParam(d, of(chain, 'chain2'), 0); writeParam(d, of(chain, 'oneShot'), 1);
  assert.match(dec(Q.chainFile(d)), /ChainOneShot = true;\n  ChainOrder1 = 15;\n  ChainOrder2 = 0;\n  ChainOrder3 = -1;/); assert.deepEqual(Q.readChainFile(Q.chainFile(d)), { version: 0, data: d, missing: 0 });
  assert.equal(Q.readChainFile(Q.sequenceFile(Q.initSequence())), null); assert.equal(Q.readSequenceFile(Q.chainFile(d)), null);
});

test('Muse: a chord map: notes of each key as distances, no gaps, the bytes of the file', () => {
  const d = Q.initMap(), k = (i, key = 48) => of(map, `k${key}_${i}`); assert.equal(d.length, 4612); assert.equal(map.params.length, 1024);
  assert.equal(formatParam(k(1), readParam(d, k(1))), 'C3'); assert.equal(formatParam(k(2), readParam(d, k(2))), '–');
  writeParam(d, k(2), 51); writeParam(d, k(8), 55); assert.deepEqual([1, 2, 3, 4].map((i) => readParam(d, k(i))), [48, 51, 55, -1]);
  assert.deepEqual([Q.chordCount(d, 48), Q.chordOffset(d, 48, 1), Q.chordOffset(d, 48, 2)], [3, 3, 7]);
  writeParam(d, k(1), -1); assert.deepEqual([1, 2, 3].map((i) => readParam(d, k(i))), [51, 55, -1]); writeParam(d, k(1), -1); writeParam(d, k(1), -1); assert.equal(Q.chordCount(d, 48), 0);
  assert.deepEqual(Q.readMapFile(d), { version: 1, data: d }); assert.equal(Q.readMapFile(d.subarray(1)), null); const bad = Uint8Array.from(d); bad[4 + 32] = 9; assert.equal(Q.readMapFile(bad), null);
  assert.equal(new Set(map.params.map((p) => p.group)).size, 128); for (const s of map.sections) assert.ok(map.params.some((p) => p.section === s.key));
});

test('Muse: each kind of file is known by its content', () => {
  const by = (b, name) => def.files.filter((f) => f.identify(b, name)).map((f) => f.kind);
  assert.deepEqual([by(patchFile(initPatch()), 'a.mmp'), by(Q.sequenceFile(Q.initSequence()), 'a.mmseq'), by(Q.chainFile(Q.initChain()), 'bank01.bank'), by(Q.initMap(), 'keymap1.mmc')], [['mmp'], ['mmseq'], ['bank'], ['mmc']]);
});
