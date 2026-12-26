// Generic controls: typed values in the parameter's own units (U10), knobs over squeezed wide ranges (U5),
// the control a parameter gets (U15), controller-number lists (U20), envelope (U21) and EQ (U11) graphs, and
// the right-click mapping hook (U17).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { parseParam, parseShown, paramScale, shownNumber, controlKind, isCcParam, ccOptions, formatParam, writeParam, readParam } from '../js/core/model/memmap.js';
import { envelopeShape } from '../js/core/ui/envgraph.js';
import { bandDb, eqResponse, eqBands } from '../js/core/ui/eqgraph.js';
import { installFakeDom, settle, answer } from './helpers/fakedom.js';

let restore;
before(() => {
  restore = installFakeDom();
  // the knob swaps its value for a text input while a value is typed
  Element.prototype.select ??= function select() {};
  Element.prototype.replaceWith ??= function replaceWith(n) { const p = this.parentNode; if (p) { p.insertBefore(n, this); p.removeChild(this); } };
});
after(() => restore?.());

const sgn = (n) => (n > 0 ? `+${n}` : String(n));
// the Virus TI2 Filter Bank Stereo Phase: 0-127 shown as -180..+180 degrees
const phase = { key: 'phase', label: 'Stereo Phase', offset: 0, min: 0, max: 127, format: (v) => sgn(Math.round(((v - 64) * 180) / 64)) };
const floatOf = (v) => { const b = new DataView(new ArrayBuffer(4)); b.setUint32(0, v >>> 0); return b.getFloat32(0); };
const bitsOf = (f) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, f); return b.getUint32(0); };

test('typed values: a -180..180 degree knob stored as 0-127 takes the shown number', () => {
  const shown = (t) => formatParam(phase, parseParam(phase, t, 64));
  assert.equal(shown('90'), '+90', 'not +73 (the stored value 90)');
  assert.equal(shown('+90'), '+90');
  assert.equal(shown('91'), '+90', 'the nearest shown value');
  assert.equal(shown('100'), '+101');
  assert.equal(shown('0'), '0', 'not -180');
  assert.equal(shown('-180'), '-180');
  assert.equal(shown('180'), '+177', 'past the end: the last value');
  assert.equal(shown('45°'), '+45', 'a unit typed with it');
  assert.equal(parseParam(phase, 'abc', 64), null, 'nothing fits: no change');
  assert.equal(parseParam(phase, '0', 64), 64);
});

test('typed values: biased values, units, option lists and names', () => {
  const bias = { offset: 0, bias: 64, min: -64, max: 63 };
  const d = new Uint8Array(1);
  writeParam(d, bias, parseParam(bias, '-12'));
  assert.equal(d[0], 52);
  assert.equal(readParam(d, bias), -12);
  assert.equal(parseParam(bias, '+5'), 5);
  assert.equal(parseParam(bias, '100'), 63);

  // a time shown in ms, then s
  const time = { offset: 0, min: 0, max: 127, format: (v) => (v < 100 ? `${v * 10} ms` : `${((v - 99) * 0.1 + 1).toFixed(1)} s`) };
  assert.equal(formatParam(time, parseParam(time, '500')), '500 ms');
  assert.equal(formatParam(time, parseParam(time, '1.5 s')), '1.5 s');
  assert.equal(formatParam(time, parseParam(time, '2000ms')), '2.0 s', 'units converted');
  assert.equal(formatParam(time, parseParam(time, '1.5s')), '1.5 s');

  // a unit field
  const cents = { offset: 0, bias: 64, min: -50, max: 50, unit: ' cent' };
  assert.equal(parseParam(cents, '-20 cent'), -20);
  assert.equal(parseParam(cents, '20'), 20);

  // an option list with -INF and dB values
  const level = { offset: 0, options: [[0, '-INF'], ...Array.from({ length: 127 }, (_, i) => [i + 1, `${(-53 + i * 0.5).toFixed(1)}dB`])] };
  assert.equal(parseParam(level, '-inf'), 0);
  assert.equal(parseParam(level, '0'), 107);
  assert.equal(parseParam(level, '-3 dB'), 101);
  assert.equal(parseParam(level, '-100'), 1, 'the nearest finite level');

  // names with numbers, notes and pans: text first, a plain number as the stored value when no amount is shown
  const ch = { offset: 0, min: 0, max: 15, format: (v) => `Ch ${v + 1}` };
  assert.equal(parseParam(ch, '5'), 4);
  assert.equal(parseParam(ch, 'ch 16'), 15);
  const note = { offset: 0, min: 0, max: 127, format: (v) => ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][v % 12] + (Math.floor(v / 12) - 1) };
  assert.equal(parseParam(note, 'C4'), 60);
  assert.equal(parseParam(note, 'c#4'), 61);
  assert.equal(parseParam(note, '60'), 60);
  const pan = { offset: 0, min: 0, max: 127, format: (v) => (v < 64 ? `L${64 - v}` : v === 64 ? 'C' : `R${v - 64}`) };
  assert.equal(parseParam(pan, 'R50'), 114);
  assert.equal(parseParam(pan, 'L50'), 14);
  assert.equal(parseParam(pan, 'c'), 64);

  // several stored values show the same text: the current one stays, else the roundest
  const pct = { offset: 0, size: 2, min: 0, max: 1000, format: (v) => `${Math.round(v / 10)}%` };
  assert.equal(parseParam(pct, '50%', 497), 497);
  assert.equal(parseParam(pct, '50', 0), 496, 'the roundest of 495..504');
  // the definition's own parse first
  assert.equal(parseParam({ ...phase, parse: (t) => Number(t) }, '90'), 90);

  assert.deepEqual(shownNumber('8.0 kHz'), { n: 8, unit: 'khz', pre: '', lead: true });
  assert.equal(shownNumber('1/16'), null);
  assert.equal(shownNumber('-INF').n, -Infinity);
});

test('SYSTEM-8 high resolution: a float word 0.0-1.0 turns and types by the float (U5)', () => {
  const fl = { key: 'lfo_rate_h', label: 'LFO RATE (float)', offset: 0, nibbles: 8, min: 0, max: 1065353216, format: (v) => floatOf(v).toFixed(5) };
  assert.equal(parseParam(fl, '0.5'), bitsOf(0.5), 'typing 0.5 gives exactly 0.5 (was 0)');
  assert.equal(parseParam(fl, '1'), bitsOf(1));
  assert.equal(parseParam(fl, '0'), 0);
  assert.equal(parseParam(fl, '0.25'), bitsOf(0.25));
  assert.equal(floatOf(parseParam(fl, '0.123')).toFixed(5), '0.12300');
  const s = paramScale(fl);
  assert.ok(s, 'the knob turns by the shown number');
  assert.equal(s.pos(bitsOf(0.5)), 0.5, 'half way at 0.5 (was 99% of the turn)');
  assert.equal(floatOf(s.value(0.25)), 0.25);
  assert.equal(floatOf(s.value(0.5)), 0.5);
  assert.equal(s.value(0), 0);
  assert.equal(s.value(1), bitsOf(1));
  // a linear wide range keeps turning by the stored value
  assert.equal(paramScale({ offset: 0, size: 2, min: 0, max: 65535 }), null);
  assert.equal(paramScale({ offset: 0, size: 2, min: 400, max: 3000, format: (v) => (v / 10).toFixed(1) }), null);
  assert.ok(paramScale({ offset: 0, size: 2, min: 0, max: 100, knobScale: 'shown', format: (v) => String(v * 2) }), 'knobScale: shown asks for it');
  // the 16384+ value bisection also reads a plain wide range
  assert.equal(parseShown('40000', { min: 0, max: 65535 }), 40000);
});

test('control kinds: long amount lists become knobs, picks stay lists (U15)', () => {
  const depth = { offset: 0, nibbles: 2, label: 'EFFECT DEPTH', options: [[0, 'OFF'], ...Array.from({ length: 255 }, (_, i) => [i + 1, String(i + 1)])] };
  assert.equal(controlKind(depth), 'knob');
  assert.equal(parseParam(depth, 'off'), 0);
  assert.equal(parseParam(depth, '200'), 200);
  assert.equal(controlKind({ ...depth, label: 'Performance number' }), 'select', 'an ID stays a list');
  assert.equal(controlKind({ ...depth, label: 'MIDI Transmit Program Change' }), 'select');
  assert.equal(controlKind({ ...depth, options: depth.options.slice(0, 24) }), 'select', 'a short list stays a list');
  assert.equal(controlKind({ ...depth, options: depth.options.map(([v, l]) => [v, `Wave ${l}`]) }), 'select', 'names stay a list');
  assert.equal(controlKind({ ...depth, readOnly: true }), 'select');
  assert.equal(controlKind({ ...depth, control: 'list' }), 'select', 'control: list overrides');
  assert.equal(controlKind({ offset: 0, label: 'Pattern No.', min: 0, max: 63, control: 'list' }), 'select');
  assert.equal(controlKind({ offset: 0, label: 'Level', min: 0, max: 127 }), 'knob');
  assert.equal(controlKind({ offset: 0, label: 'Byte 12', min: 0, max: 127, input: 'number' }), 'number');
  const dly = { offset: 0, label: 'DlyLDmp', options: [...Array.from({ length: 81 }, (_, i) => [i, `${(-i * 0.5).toFixed(1)}dB`]), [81, '-INF']] };
  assert.equal(controlKind(dly), 'knob');
});

test('controller numbers as a list "Name (n)" (U20)', () => {
  const cc = { offset: 0, label: 'Control Number', min: 0, max: 127 };
  assert.ok(isCcParam(cc));
  assert.equal(controlKind(cc), 'cc');
  const opts = ccOptions(cc);
  assert.equal(opts.length, 128);
  assert.deepEqual(opts[1], [1, 'Modulation (1)']);
  assert.deepEqual(opts[7], [7, 'Volume (7)']);
  assert.deepEqual(opts[3], [3, 'CC 3']);
  assert.deepEqual(opts[64], [64, 'Sustain (64)']);
  // shown as "CC n" (the Matrix-1000's controller numbers), with the shown number kept
  assert.equal(controlKind({ offset: 0, label: 'Pedal 1', min: 0, max: 121, format: (v) => `CC ${v}` }), 'cc');
  assert.deepEqual(ccOptions({ offset: 0, min: 0, max: 3, format: (v) => (v ? `CC ${v + 10}` : 'OFF') }), [[0, 'OFF'], [1, 'Expression (11)'], [2, 'Effect Control 1 (12)'], [3, 'Effect Control 2 (13)']]);
  for (const label of ['Ext 1 Mod wheel Tx CC', 'IN control#', 'Ctrl No.', 'Controller Number']) assert.ok(isCcParam({ offset: 0, label, min: 0, max: 127 }), label);
  for (const label of ['Bank Select MSB (CC# 0)', 'CtrlSpeed', 'TONE CTRL BASS', 'Cutoff']) assert.ok(!isCcParam({ offset: 0, label, min: 0, max: 127 }), label);
  assert.equal(controlKind({ offset: 0, label: 'Knob 1 CC Assign', min: 0, max: 2, options: [[0, 'OFF'], [1, 'CC01 Modulation'], [2, 'CC02 Breath']] }), 'select', 'a named list stays');
});

const values = (m) => (key) => (key in m ? { v: m[key], min: 0, max: 127, text: String(m[key]), label: key } : null);

test('envelope shapes: ADSR, DAHDSR, AD, AR and rate / level envelopes (U21)', () => {
  const adsr = envelopeShape({ keys: { attack: 'a', decay: 'd', sustain: 's', release: 'r' } }, values({ a: 0, d: 64, s: 127, r: 127 }));
  assert.deepEqual(adsr.points.map((p) => +p.l.toFixed(2)), [0, 1, 1, 1, 0]);
  assert.ok(adsr.keyOff > adsr.points[2].t, 'held after the decay');
  assert.equal(adsr.points[1].time, 'a');
  assert.equal(adsr.points[2].level, 's', 'the decay end sets the sustain level');

  const dahdsr = envelopeShape({ keys: { delay: 'dl', attack: 'a', hold: 'h', decay: 'd', sustain: 's', release: 'r' } }, values({ dl: 64, a: 64, h: 64, d: 64, s: 0, r: 64 }));
  assert.deepEqual(dahdsr.points.map((p) => +p.l.toFixed(2)), [0, 0, 1, 1, 0, 0, 0]);
  assert.ok(dahdsr.points[1].t > 0, 'the delay comes first');

  const ad = envelopeShape({ keys: { attack: 'a', decay: 'd' } }, values({ a: 10, d: 10 }));
  assert.deepEqual(ad.points.map((p) => p.l), [0, 1, 0]);
  assert.equal(ad.keyOff, null, 'an AD envelope holds nothing');
  const ar = envelopeShape({ keys: { attack: 'a', release: 'r' } }, values({ a: 10, r: 10 }));
  assert.deepEqual(ar.points.map((p) => p.l), [0, 1, 1, 0]);

  // a sustain slope (Virus Sustain Time): below the centre the held level falls
  const slope = envelopeShape({ keys: { attack: 'a', decay: 'd', sustain: 's', slope: 't', release: 'r' } }, (k) => ({ a: 0, d: 0, s: 100, t: 0, r: 0 }[k] !== undefined ? { v: { a: 0, d: 0, s: 100, t: 0, r: 0 }[k], min: 0, max: k === 't' ? 128 : 100 } : null));
  assert.equal(slope.points[3].l, 0);

  // DX style: 4 rates, 4 levels, start at L4, L3 held
  const dx = envelopeShape({ rates: ['r1', 'r2', 'r3', 'r4'], levels: ['l1', 'l2', 'l3', 'l4'], start: 'l4', sustain: 2 }, (k) => ({ v: { r1: 99, r2: 50, r3: 50, r4: 50, l1: 99, l2: 80, l3: 60, l4: 0 }[k], min: 0, max: 99 }));
  assert.deepEqual(dx.points.map((p) => +p.l.toFixed(2)), [0, 1, 0.81, 0.61, 0.61, 0]);
  assert.ok(dx.points[1].t < dx.points[2].t - dx.points[1].t, 'rate 99 is quicker than rate 50');
  assert.equal(dx.keyOff, dx.points[4].t);
  // pitch envelope: levels around the centre
  const pitch = envelopeShape({ times: ['t1'], levels: ['l1'], start: 'l0', bipolar: true }, (k) => ({ v: { t1: 10, l1: 127, l0: 64 }[k], min: 0, max: 127 }));
  assert.ok(Math.abs(pitch.points[0].l) < 0.02 && pitch.points[1].l > 0.98);
});

test('EQ response: peaks, shelves and cuts (U11)', () => {
  assert.ok(Math.abs(bandDb({ type: 'peak', f: 1000, g: 6, q: 1 }, 1000) - 6) < 1e-9);
  assert.ok(Math.abs(bandDb({ type: 'peak', f: 1000, g: 6, q: 1 }, 50)) < 0.1);
  assert.ok(Math.abs(bandDb({ type: 'lowshelf', f: 200, g: -9 }, 20) + 9) < 0.1);
  assert.ok(Math.abs(bandDb({ type: 'lowshelf', f: 200, g: -9 }, 20000)) < 0.1);
  assert.ok(Math.abs(bandDb({ type: 'highshelf', f: 5000, g: 12 }, 20000) - 12) < 0.5);
  assert.ok(Math.abs(bandDb({ type: 'lowcut', f: 100, q: Math.SQRT1_2 }, 100) + 3.01) < 0.05);
  assert.ok(bandDb({ type: 'highcut', f: 100, q: Math.SQRT1_2 }, 10000) < -70);
  const [sum] = eqResponse([{ type: 'peak', f: 1000, g: 3, q: 2 }, { type: 'peak', f: 1000, g: 3, q: 2 }, { type: 'peak', f: 1000, g: 9, q: 2, on: false }], [1000]);
  assert.ok(Math.abs(sum - 6) < 1e-9, 'bands add up; an off band does nothing');
  // bands from shown values: "8.0 kHz", "-3.5 dB"; the definition's converters first
  const get = (k) => ({ f: { v: 1, min: 0, max: 127, text: '8.0 kHz' }, g: { v: 2, min: 0, max: 127, text: '-3.5 dB' }, q: { v: 3, min: 0, max: 127, text: 'Off' } }[k]);
  const [b] = eqBands({ bands: [{ type: 'peak', freq: 'f', gain: 'g', q: 'q' }] }, get);
  assert.deepEqual([b.f, b.g, b.q], [8000, -3.5, 0]);
  const [c] = eqBands({ hz: (v) => v * 100, bands: [{ type: 'highshelf', freq: 'f', gain: 4 }] }, get);
  assert.deepEqual([c.f, c.g], [100, 4]);
});

test('editor: knobs type in shown units, lists, CC lists, graphs and the right-click hook', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const P = (key, label, extra = {}) => ({ key, label, group: 'Filter Envelope', offset: extra.offset, min: 0, max: 127, ...extra });
  const obj = {
    key: 'patch', label: 'Patch', size: 16, init: () => new Uint8Array(16),
    sendParam: (p, v) => [0xb0, 1, v & 0x7f],
    params: [
      P('att', 'Attack', { offset: 0 }), P('dec', 'Decay', { offset: 1 }), P('sus', 'Sustain', { offset: 2 }), P('rel', 'Release', { offset: 3 }),
      { ...phase, group: 'Filter Bank', offset: 4 },
      { key: 'cc', label: 'Control Number', group: 'Filter Bank', offset: 5, min: 0, max: 127 },
      { key: 'depth', label: 'EFFECT DEPTH', group: 'Filter Bank', offset: 6, options: [[0, 'OFF'], ...Array.from({ length: 127 }, (_, i) => [i + 1, String(i + 1)])] },
      { key: 'lg', label: 'Low Gain', group: 'EQ', offset: 7, min: 0, max: 48, format: (v) => `${v - 24} dB` },
      { key: 'lf', label: 'Low Freq', group: 'EQ', offset: 8, min: 0, max: 100, format: (v) => `${20 * 2 ** (v / 10)} Hz` },
    ],
    groupInfo: { EQ: { eq: { bands: [{ type: 'lowshelf', freq: 'lf', gain: 'lg' }] } } },
  };
  const mapped = [];
  const sent = [];
  let canMap = true;
  const g = {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: {}, objectData: {}, loadedKeys: new Set(), loading: new Set(),
    on: () => () => {}, client: { on() {}, off() {}, sendNow: (b) => sent.push(b), send: async (b) => sent.push(b) }, setBusy() {}, error: (e) => { throw e; }, connected: false,
    host: { shell: { canMapControls: () => canMap, mapControl: async (gg, o, p) => { mapped.push([o.key, p.key]); return null; } } },
  };
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const knobs = root.findAll((e) => e.classList.contains('knob'));
  const byLabel = (label) => knobs.find((k) => k.findAll((e) => e.classList.contains('k-label'))[0]?.textContent === label);
  // U10: type 90 on the Stereo Phase knob
  const ph = byLabel('Stereo Phase');
  const valueEl = ph.findAll((e) => e.classList.contains('k-value'))[0];
  valueEl.click();
  const inp = ph.findAll((e) => e.tagName === 'INPUT')[0];
  assert.equal(inp.value, '-180', 'the input starts with the shown text');
  inp.value = '90';
  inp.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  assert.equal(g.objectData.patch[4], 96, 'stored 96, shown +90');
  assert.deepEqual([...sent.at(-1)], [0xb0, 1, 96], 'sent as the knob would');
  // U15: EFFECT DEPTH as a knob; U20: Control Number as a list of names
  assert.ok(byLabel('EFFECT DEPTH'), 'a long amount list is a knob');
  const sel = root.findAll((e) => e.tagName === 'SELECT')[0];
  assert.ok(sel.textContent.includes('Modulation (1)') && sel.textContent.includes('Volume (7)'));
  // U21 / U11: an envelope graph on the Filter Envelope card, the EQ curve on the EQ card
  const svgs = root.findAll((e) => e.tagName === 'SVG' && /env-svg/.test(e.getAttribute('class') || ''));
  assert.equal(svgs.length, 2);
  assert.ok(svgs.some((s) => /eq-svg/.test(s.getAttribute('class'))));
  assert.ok(svgs.every((s) => s.findAll((e) => e.tagName === 'PATH').length >= 1));
  // a graph drag moves the card's knob along
  const graphSet = root.findAll((e) => e.classList.contains('card-draw'));
  assert.equal(graphSet.length, 2);
  // U17: right-click a control: a menu with "Map to a MIDI input..." calling the shell's mapControl
  const rightClick = (el) => { const ev = new Event('contextmenu'); ev.bubbles = true; el.dispatchEvent(ev); return ev; };
  const ev = rightClick(byLabel('Attack'));
  assert.ok(ev.defaultPrevented);
  const menu = document.body.findAll((e) => e.tagName === 'WA-DROPDOWN').pop();
  const names = (m) => m.findAll((e) => e.tagName === 'WA-DROPDOWN-ITEM').map((e) => e.textContent);
  const item = menu.findAll((e) => e.tagName === 'WA-DROPDOWN-ITEM').pop();
  assert.equal(item.textContent, 'Map to a MIDI input...');
  item.click();
  await settle(2);
  assert.deepEqual(mapped, [['patch', 'att']]);
  assert.ok(!menu.parentNode, 'the menu closes');
  canMap = false;
  const lastMenu = () => names(document.body.findAll((e) => e.tagName === 'WA-DROPDOWN').pop());
  rightClick(byLabel('Decay'));
  assert.ok(lastMenu().includes('Copy value') && !lastMenu().some((x) => /^Map/.test(x)), 'no controller chosen: the menu without the mapping');
  canMap = true;
  delete g.host.shell.mapControl;
  rightClick(byLabel('Decay'));
  assert.ok(!lastMenu().some((x) => /^Map/.test(x)), 'no hook: the same');
  view.destroy();
});

test('editor: a change updates the other controls it affects (lists, labels, shared bytes, shown parameters)', async () => {
  const { editorView } = await import('../js/devices/generic/views/editor.js');
  const WAVES = [['SAW', 'Super Saw'], ['Noise Saw', 'Cowbell'], ['FM 1:1', 'FM 6:1'], ['FM Type A', 'FM Type F']];
  const obj = {
    key: 'patch', label: 'Patch', size: 8, init: () => new Uint8Array(8),
    sendParam: (p, v) => [0xb0, 1, v & 0x7f],
    params: [
      { key: 'var', label: 'OSC VARIATION', group: 'OSC', offset: 0, min: 0, max: 3, options: [[0, '1'], [1, '2'], [2, '3'], [3, '4']] },
      { key: 'wave', label: 'OSC WAVE', group: 'OSC', offset: 1, min: 0, max: 1, dynamic: (d) => ({ options: WAVES[d[0]].map((t, i) => [i, t]) }) },
      { key: 'cut', label: 'CUTOFF', group: 'OSC', offset: 2, min: 0, max: 127, dynamic: (d) => (d[0] === 1 ? { label: 'CUTOFF (Band Interval)' } : {}) },
      { key: 'fm', label: 'FM DEPTH', group: 'OSC', offset: 3, min: 0, max: 127, dynamic: (d) => ({ hidden: d[0] < 2 }) },
      { key: 'level', label: 'Level', group: 'Mix', offset: 4, min: 0, max: 127 },
      { key: 'levelRaw', label: 'Level (stored)', group: 'Mix', offset: 4, min: 0, max: 127, input: 'number' },
    ],
  };
  const g = {
    def: { objects: [obj] }, entry: { model: 'Test' }, ctx: {}, objectData: {}, loadedKeys: new Set(), loading: new Set(),
    on: () => () => {}, client: { on() {}, off() {}, sendNow() {}, send: async () => {} }, setBusy() {}, error: (e) => { throw e; }, connected: false,
  };
  const root = document.createElement('div');
  const view = editorView(root, g, { autoFetch: false }, obj);
  await settle(2);
  const selects = () => root.findAll((e) => e.tagName === 'SELECT');
  const waveText = () => selects()[1].findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent);
  const labels = () => root.findAll((e) => e.classList.contains('k-label') || e.classList.contains('p-label')).map((e) => e.textContent);
  const pick = (sel, v) => { sel.value = String(v); sel.dispatchEvent(new Event('change')); };
  assert.deepEqual(waveText(), ['SAW', 'Super Saw']);
  const level = selects().length; // the page before: two lists
  pick(selects()[0], 1);
  assert.deepEqual(waveText(), ['Noise Saw', 'Cowbell'], 'the wave list follows the variation');
  assert.ok(labels().includes('CUTOFF (Band Interval)'), 'the knob label follows the variation');
  assert.ok(!labels().includes('FM DEPTH'));
  pick(selects()[0], 2);
  assert.deepEqual(waveText(), ['FM 1:1', 'FM 6:1']);
  assert.ok(labels().includes('FM DEPTH'), 'a parameter the variation brings in appears');
  assert.ok(labels().includes('CUTOFF'));
  assert.equal(selects().length, level);
  // two parameters on one byte: turning one moves the other
  const raw = root.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'number')[0];
  const knob = root.findAll((e) => e.classList.contains('knob')).find((k) => k.textContent.includes('Level'));
  knob.findAll((e) => e.classList.contains('k-value'))[0].click();
  const typed = knob.findAll((e) => e.tagName === 'INPUT')[0];
  typed.value = '77';
  typed.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  assert.equal(g.objectData.patch[4], 77);
  assert.equal(String(raw.value), '77', 'the other control on the same byte shows the new value');
  view.destroy();
});

test('mapping dialog: learn: true starts Learn as it opens (U17)', async () => {
  const { editMapping } = await import('../js/core/ui/mappings.js');
  const shell = { settings: { value: { inputs: { slots: [{ port: 'Keys', enabled: true }] } } }, inputs: { access: {}, learn: null } };
  const seed = { id: 'm1', input: 'any', channel: 'any', cc: 1, target: { type: 'param', object: 'patch', param: 'att' } };
  const params = [{ object: 'patch', objectLabel: 'Patch', key: 'att', label: 'Attack' }];
  const done = editMapping(shell, seed, { params, deviceName: 'Test', learn: true });
  await settle(2);
  assert.equal(typeof shell.inputs.learn, 'function', 'listening for a controller');
  shell.inputs.learn({ input: 0, channel: 2, cc: 74 });
  await answer('Save');
  const m = await done;
  assert.deepEqual([m.cc, m.input, m.channel, m.target.param], [74, 0, 2, 'att']);
  assert.equal(shell.inputs.learn, null, 'Learn stops with the dialog');
});
