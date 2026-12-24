// The Resonator Neuronium editor against the unit's own OS 2.01 in an emulator (tools/jomox/neuronium.mjs): controllers, the
// memory's way there and back, the display's texts. Skipped without the OS image and the dump under re/. The maker's presets
// are only read at run time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as M from '../js/devices/defs/jomox-neuronium-memory.js';
import def from '../js/devices/defs/jomox-neuronium.js';
import { PARAMS, SETTINGS_PARAMS, liveControllers, dumpKeys, loadKeys, homeKeys, seqKeys } from '../js/devices/defs/jomox-neuronium-params.js';
import { simulate, demoPreset } from '../js/devices/defs/jomox-neuronium-sim.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/jomox/neuronium.mjs', import.meta.url), DUMP = fileURLToPath(new URL('../re/jomox/neuronium/docs/ResoSounds20.mid', import.meta.url));
const tool = existsSync(TOOL) ? await import(TOOL) : null;
const skip = !tool?.haveImage() || !existsSync(DUMP) ? 'needs tools/jomox and the files under re/jomox/neuronium' : false;
const P = new Map(PARAMS.map((p) => [p.key, p])), ctx = { channel: 0 };

let started = null;
/** The unit after its start: PrC and CC on, Aft and the sequencer off, preset 003, no demo of its own; each test begins there. */
function unit() {
  if (!started) {
    const u = new tool.Neuronium({ memory: tool.memoryOf(tool.dumpOf(DUMP)) });
    u.ram[0xfff5] = 0x0b03; u.ram[0xfff0] = 0x0500; u.run(9500); u.takeTx();
    started = { u, s: u.save() };
  }
  started.u.load(started.s); return started.u;
}
const bytes = (u, at, n = M.PRESET) => Uint8Array.from({ length: n }, (_, i) => u.ram[at + (i >> 1)] >> 8 * (i & 1));
const edit = (u) => bytes(u, 0x8100), stored = (u, n) => bytes(u, 0x8300 + 312 * n);
const put = (u, at, d) => { for (let i = 0; i < d.length; i += 2) u.ram[at + (i >> 1)] = d[i] | d[i + 1] << 8; };
/** Without the high bytes of the envelope words, where the unit leaves the word's own address. */
const plain = (d) => { const o = Uint8Array.from(d); for (let n = 0; n < 6; n++) for (let w = 47; w < 51; w++) o[M.hi(n, w)] = 0; return o; };
/** Messages with the pauses the editor leaves (a millisecond each for the wire). */
const send = (u, msgs) => { for (const m of msgs) u.midi(Array.from(m), 1 + def.gapAfter(m)); };
const chosen = (d, n = 5) => { const u = unit(); put(u, 0x8300 + 312 * n, d); send(u, [[0xc0, n]]); return u; };
let seed = 7; const next = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
/** A preset with every setting somewhere. */
const anyPreset = (name) => { const d = M.initPreset(); for (const p of PARAMS) { const r = paramRange(p, d); writeParam(d, p, p.options ? p.options[next(p.options.length)][0] : r.min + next(r.max - r.min + 1)); } return M.writeName(d, name); };

test('controllers do in the unit what they do in the demo unit', { skip }, () => {
  const d = anyPreset('Any'), u = chosen(d); assert.deepEqual(edit(u), d, 'the chosen preset is in the edit buffer'); assert.ok(u.line1.startsWith('Any'), u.text);
  const s = u.save();
  const check = (msgs) => { u.load(s); const sim = simulate(); sim.state.edit = Uint8Array.from(d); send(u, msgs); u.run(20); for (const m of msgs) sim.handle(m); assert.deepEqual(plain(edit(u)), plain(sim.state.edit), JSON.stringify(msgs)); };
  for (const n of [0, 1, 7, 13, 14, 15, 16, 17, 18, 19, 20, 64, 74, 99, 110, 115, 116, 117, 118, 119, 120, 121, 122]) for (const v of [0, 37, 127]) check([[0xb0, n, v]]);
  for (let i = 0; i < 4; i++) for (let n = 0; n < 6; n++) check([[0xb0, 88, 7], [0xb0, 88, 14], [0xb0, 88, 2 + i], [0xb0, 100 + n, 20 + n]]);
});

test('each live setting reaches its byte from any place on the panel', { skip }, () => {
  const u = chosen(M.initPreset()), s = u.save();
  for (const place of [[], ['menu'], ['menu', 's3'], ['menu', 's3', 's4'], ['menu', 's1', 's3'], ['menu', 's4', 's4'], ['store'], ['cutoff'], ['fm']]) {
    u.load(s); u.press(...place);
    for (const p of PARAMS.filter((q) => q.send)) {
      const v = p.max === 255 ? 2 * next(128) : 48 + next(32), msgs = p.send(v, ctx); send(u, Array.isArray(msgs[0]) ? msgs : [msgs]); u.run(5);
      if (p.key === 'n4.a') continue; // the unit keeps it as neuron 1's
      assert.equal(readParam(edit(u), p) >> (p.max === 255 ? 1 : 0), v >> (p.max === 255 ? 1 : 0), `${p.key} after ${place}`);
    }
  }
  assert.deepEqual(stored(u, 5), M.initPreset(), 'and nothing was stored');
});

test('a whole preset\'s live part after a program change', { skip }, () => {
  const u = unit(), d = anyPreset('Live'); send(u, [[0xc0, 40], ...liveControllers(d, ctx)]); assert.equal(u.cpu.lost, 0); const now = edit(u);
  for (const p of PARAMS.filter((q) => q.send)) { const v = readParam(d, p); if (p.key === 'n1.a' || p.key === 'n4.a' || (/note/.test(p.key) && (v < 48 || v > 79))) continue; assert.equal(readParam(now, p) >> (p.max === 255 ? 1 : 0), v >> (p.max === 255 ? 1 : 0), p.key); }
  assert.ok(u.line2.includes('Glb Seq Mid Edi') || u.line1.includes('040'), u.text);
});

test('the display shows what the editor stored', { skip }, () => {
  const d = anyPreset('Test 12 abc'), text = (k) => formatParam(P.get(k), readParam(d, P.get(k))), whole = (k) => text(k).replace('.5', '').padStart(3, '0');
  const u = chosen(d), s = u.save(); assert.ok(u.line1.startsWith('Test 12 abc'), u.text);
  const six = (k) => [1, 2, 3, 4, 5, 6].map((n) => whole(`n${n}.${k}`));
  u.press('cutoff'); assert.deepEqual(u.line2.trim().split(/\s+/), six('cutoff'));
  for (const [i, k] of ['a', 'd', 's', 'r'].entries()) { if (!i) continue; u.load(s); u.press('envelope', `s${i + 1}`); assert.deepEqual(u.line2.trim().split(/\s+/), six(k), k); }
  // the net: transmitter, then receiver
  for (const [page, k] of [['input', 'in'], ['fm', 'fm']]) for (let tx = 1; tx < 7; tx++) for (let rx = 1; rx < 7; rx++) {
    u.load(s); u.press(page); u.touch(tx); if (tx !== rx) u.touch(rx); const pot = (v) => u.turn(rx - 1, v);
    const p = P.get(`n${rx}.${k}${tx}`); pot(30); const low = readParam(edit(u), p); pot(201); const v = readParam(edit(u), p); assert.ok(low < 50 && v > 180, `${p.key}: ${u.text}`); const shown = formatParam(p, v).replace('+', '');
    assert.ok(u.line2.trimEnd().endsWith(shown.replace(/\d+/, (x) => x.padStart(3, '0'))), `${p.key} ${shown}: ${u.text}`);
  }
  // recombination: transmitter 2, receiver 5
  u.load(s); u.press('recomb'); u.touch(2); u.touch(5);
  for (const v of [5, 20, 100, 250]) { u.turn(4, v); const e = edit(u); assert.equal(readParam(e, P.get('n5.partner')), 2); const x = readParam(e, P.get('n5.recomb')); assert.ok(x ? u.line2.trimEnd().endsWith(formatParam(P.get('n5.recomb'), x)) : v === 5, `${v}: ${u.text}`); }
  for (const v of [60, 250]) { u.turn(6, v); assert.ok(u.line1.includes(formatParam(P.get('every'), readParam(edit(u), P.get('every'))).slice(0, 3)), u.text); }
});

test('Stimulus Edit shows the steps, the controls and their numbers', { skip }, () => {
  const d = anyPreset('Steps'); for (const k of ['view.layer', 'view.dna', 'view.bars', 'view.input']) writeParam(d, P.get(k), 0);
  for (const [layer, dna, keys] of [[0, 0, (s) => `n3.mom${s + 1}`], [0, 1, (s) => `n3.dad${s + 1}`], [1, 0, (s) => `n3.cut${s + 1}`], [1, 1, (s) => `n3.${['LaSC', 'RevC', 'PMoC', 'NoAv', 'VolG', 'ModG', 'LaSG', 'RevG'][s >> 1]}`]]) {
    writeParam(d, P.get('view.layer'), layer); writeParam(d, P.get('view.dna'), dna); const u = chosen(d); u.press('stimulus'); u.touch(3);
    assert.ok(u.line2.startsWith(`${layer ? 'CuS' : 'GCO'} ${dna ? 'Dad' : 'Mom'} Bar Val`), u.text);
    const at = u.save();
    for (let s = 0; s < 16; s++) {
      u.load(at); u.turn(7, 128); u.turn(7, s * 17); u.turn(6, 60); u.turn(6, 210); const p = P.get(keys(s)), v = readParam(edit(u), p); assert.ok(layer && dna ? v > 11 : v > 200, p.key);
      assert.ok(u.line1.includes(formatParam(p, v)), `${p.key} ${formatParam(p, v)}: ${u.text}`); if (layer && dna) assert.ok(u.line1.includes(p.label), u.text);
    }
  }
});

test('Stimulus Edit switches the steps', { skip }, () => {
  const d = M.writeName(M.initPreset(), 'Switches'); writeParam(d, P.get('view.input'), 1);
  for (const n of [6]) for (const [layer, key] of [[0, 'gon'], [1, 'con']]) {
    writeParam(d, P.get('view.layer'), layer); const u = chosen(d); u.press('stimulus'); u.touch(n); assert.ok(u.line2.includes('Stp'), u.text); const at = u.save();
    for (let s = 0; s < 16; s++) for (const v of [30, 220]) { u.load(at); u.turn(7, 128); u.turn(7, s * 17); u.turn(6, 128); u.turn(6, v); const e = edit(u), p = P.get(`n${n}.${key}${s + 1}`); assert.equal(readParam(e, p), v > 128 ? 1 : 0, p.key); const w = Uint8Array.from(d); writeParam(w, p, readParam(e, p)); assert.deepEqual(plain(e), plain(w), 'and no other'); }
  }
});

test('the settings and the sequencer', { skip }, () => {
  const u = unit(), on = (k) => readParam(bytes(u, 0xfff0, 12), SETTINGS_PARAMS.find((p) => p.key === k)), show = (k) => formatParam(SETTINGS_PARAMS.find((p) => p.key === k), on(k));
  send(u, [...homeKeys(ctx), [0xb0, 88, 0], [0xb0, 88, 4], [0xb0, 88, 4]]); assert.ok(u.line1.startsWith('PrC Aft Pit CC'), u.text); assert.deepEqual(u.line2.trim().split(/\s+/), ['prc', 'aft', 'pit', 'cc'].map(show));
  send(u, [[0xb0, 88, 7], [0xb0, 88, 3]]); assert.deepEqual(u.line2.trim().split(/\s+/), [show('uni'), show('syn'), show('div'), show('bpm')], u.text);
  send(u, [[0xb0, 88, 7], [0xb0, 88, 2]]); assert.deepEqual(u.line2.trim().split(/\s+/), [show('rx'), show('tx')], u.text);
  send(u, seqKeys(ctx)); u.run(50); assert.equal(on('seq'), 1); assert.ok(u.line2.startsWith('on '), u.text); send(u, seqKeys(ctx)); u.run(50); assert.equal(on('seq'), 0);
});

test('the memory: read, changed, taken and read again, all started from here', { skip }, () => {
  const u = unit(); send(u, [[0xc0, 3]]);
  const read = () => { send(u, dumpKeys(ctx)); assert.ok(u.line1.includes('MIDI Bulk Dump'), u.text); for (let i = 0; i < 100 && u.tx.at(-1) !== 0xf7; i++) u.run(500); const raw = Uint8Array.from(u.takeTx()); assert.ok(M.isDump(raw)); send(u, homeKeys(ctx)); return M.memoryOf(raw); };
  const was = read(); for (const i of [0, 3, 77, 99]) assert.deepEqual(M.presetFrom(was, i), stored(u, i));
  const mine = anyPreset('From here'), all = Uint8Array.from(was); all.set(mine, 9 * M.PRESET); all.set(mine, 100 * M.PRESET); const out = M.dumpOf(M.withPresets(was, all));
  send(u, loadKeys(ctx)); assert.match(u.text, /Ready now for reception/);
  for (let i = 0; i < out.length; i += 4096) { u.cpu.midi(Array.from(out.subarray(i, i + 4096))); while (u.cpu.rx.length) u.cpu.step(); }
  u.run(1500); assert.equal(u.cpu.lost, 0); assert.deepEqual(stored(u, 9), mine);
  const again = read(); assert.deepEqual(M.differences(all, again), []); assert.notDeepEqual(M.presetFrom(again, 100), mine, 'the unit wears preset 100 out');
  assert.deepEqual(again.slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE), was.slice(M.SETTINGS, M.SETTINGS + M.SETTINGS_SIZE));
  send(u, [[0xc0, 9]]); assert.ok(u.line1.startsWith('From here'), u.text); assert.deepEqual(edit(u), mine);
});

test('what the editor guards against', { skip }, () => {
  const u = unit(), s = u.save(), step = u.step.bind(u); let envelopes = 0; u.step = () => { if (u.cpu.pc === 0x556) envelopes++; step(); }; // the OS sets an envelope's speed here
  const off = (aft) => { u.load(s); u.ram[0xfff5] = aft ? 0x0f03 : 0x0b03; u.reg(0); u.midi([0x90, 60, 100], 60); envelopes = 0; u.midi([0x80, 60, 0], 60); return envelopes; };
  try {
    assert.ok(off(false) > 0);
    // Aft switched on in the menu, as a user would
    u.load(s); send(u, [...homeKeys(ctx), [0xb0, 88, 0], [0xb0, 88, 4], [0xb0, 88, 4], [0xb0, 88, 3]]); assert.deepEqual(u.line2.trim().split(/\s+/), ['on', 'on', 'on', 'on'], u.text);
    send(u, homeKeys(ctx)); u.midi([0x90, 60, 100], 60); envelopes = 0; u.midi([0x80, 60, 0], 60); assert.equal(envelopes, 0, 'Aft on: key up does nothing');
    // CC switched off: the keys pressed over MIDI do nothing, and no memory comes
    u.load(s); send(u, [...homeKeys(ctx), [0xb0, 88, 0], [0xb0, 88, 4], [0xb0, 88, 4], [0xb0, 88, 5]]); u.takeTx(); send(u, dumpKeys(ctx)); u.run(500); assert.deepEqual(u.takeTx(), []); assert.ok(u.line1.startsWith('PrC'), u.text);
  } finally { delete u.step; }
  u.load(s); u.takeTx(); for (let i = 0; i < 6; i++) { u.press('cutoff'); u.turn(i, 77); } assert.deepEqual(u.takeTx(), [], 'its knobs send nothing');
  // a softkey can never say yes to Store: exit goes first
  u.load(s); const was = u.ram.slice(0x8300, 0xfce0); u.press('store'); send(u, P.get('n2.r').send(99, ctx)); send(u, liveControllers(M.initPreset(), ctx)); assert.deepEqual(u.ram.slice(0x8300, 0xfce0), was);
});
