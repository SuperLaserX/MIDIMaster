// Behringer V-Amp 3: the controller chart and the amp and effect tables of the manual, reading by controllers, the name, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { AMPS, AMP_CABS, PRE, DELAYS, POST, PRESET_ROWS, UNIT_ROWS, presetLabel } from '../js/devices/defs/behringer-v-amp-3.js';
import { GTR_CABS, REVERBS } from '../js/devices/defs/behringer-vamp-format.js';
import { paramRange, readParam, writeParam } from '../js/core/model/memmap.js';

let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
const { P, U, reader, nameOf, putName, ASK } = def._test, [preset, unit] = def.objects, ctx = { channel: 2, settings: {} }, BOOK = 're/circuit/b-V-Amp3.txt';
const lines = () => fs.readFileSync(BOOK, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

test('the controller chart of the manual: every setting is there with its range', { skip: !fs.existsSync(BOOK) }, () => {
  const l = lines(), from = l.indexOf('MIDI IMPLEMENTATION CHART'), to = l.indexOf('Program Change', from), chart = new Map();
  for (let i = from; i < to; i++) if (/^\d+$/.test(l[i]) && /^[YN]\b/.test(l[i + 1])) chart.set(Number(l[i]), l.slice(i + 3, i + 5).join(' '));
  assert.equal(chart.size, 45);
  const mine = new Map(); for (const r of [...PRESET_ROWS, ...UNIT_ROWS]) for (const c of r.cc2 ?? [r.cc]) { assert.ok(!mine.has(c), String(c)); mine.set(c, r); }
  // wah and volume pedals, the two knobs that set more than one thing, tap, the request, the name
  assert.deepEqual([...chart.keys()].filter((c) => !mine.has(c)), [1, 7, 19, 20, 64, 80, 81]); assert.deepEqual([...mine.keys()].filter((c) => !chart.has(c)), []);
  for (const [c, r] of mine) { const m = /\((\d+)(?:-|\/)(?:1-)?(\d+)/.exec(chart.get(c)); if (!m || r.cc2) continue; assert.deepEqual([r.options ? r.options[0][0] : r.min ?? 0, r.options ? r.options.at(-1)[0] : r.max ?? 127], [Number(m[1]), Number(m[2])], `${c} ${chart.get(c)}`); }
});

test('amps with their speakers, and the numbers of the effect types, as printed', { skip: !fs.existsSync(BOOK) }, () => {
  const l = lines(), at = l.indexOf('AMPS 1-16'), end = l.findIndex((x, i) => i > at && x.startsWith('Effects Processor')), rows = [], plain = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (let i = at; i < end; i++) if (/^(clean|blues|metal|rock)$/i.test(l[i])) rows.push([l[i - 1], l[i + 1], l[i + 2]]);
  assert.equal(rows.length, 32); rows.forEach(([a, cab, n], i) => { assert.equal(plain(AMPS[i]), plain(a)); const k = n === '-' ? 0 : Number(n); assert.equal(AMP_CABS[i], k, a); if (k) assert.equal(plain(GTR_CABS[k]), plain(cab)); });
  const list = l.slice(l.indexOf('Tiny Room') - 1, l.indexOf('Long Ambience') + 1).join('|').toLowerCase(); REVERBS.forEach((r, i) => assert.ok(list.includes(`${i + 1}|${r.toLowerCase()}`), r));
  assert.deepEqual([AMPS.length, AMP_CABS.length, GTR_CABS.length], [33, 33, 16]);
  assert.deepEqual([DELAYS[0], DELAYS[1], DELAYS[2], POST[0][0], POST[1][0], POST[2][0], POST[4][0], PRE[1][0], PRE[2][0]], ['Delay', 'Echo', 'Ping pong', 'Rotary', 'Phaser', 'Tremolo', 'Chorus, stereo', 'Compressor', 'Auto wah']);
});

test('every value goes both ways; 19, 20 and the name', () => {
  for (const o of def.objects) {
    const d = fill(o), msgs = o.params.flatMap((p) => p.send(readParam(d, p), ctx, d)); for (const m of msgs) assert.ok(m[0] === 0xb2 && m[1] < 120 && m[2] < 128);
    let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx) ?? back; assert.deepEqual(back, d, o.key); assert.equal(o.receive([0xb1, 12, 3], d, ctx), null);
  }
  const d = putName(P.init(), 'CRUNCH a BLUES'), sent = preset.sendAll.build(d, ctx); assert.equal(nameOf(d), 'CRUNCH a BLUES'); assert.ok(!sent.some((m) => [7, 19, 20, 64, 80, 82, 84].includes(m[1])));
  let back = P.init(); const hear = reader(); for (const m of sent) back = hear(m, back, ctx) ?? back; assert.deepEqual(back, d);
  assert.deepEqual(preset.nameField.send(putName(Uint8Array.from(d), 'CRUNCH a BLUEs'), ctx, d), [[0xb2, 81, 13], [0xb2, 81, 115]]);
  const a = hear([0xb2, 19, 31], d, ctx); assert.deepEqual([P.get(a, 'amp'), P.get(a, 'cab')], [31, 6]); assert.equal(P.get(hear([0xb2, 20, 9], d, ctx), 'fx'), 9);
  assert.deepEqual([presetLabel(0), presetLabel(124)], ['1A', '25E']); assert.equal(P.byKey.get('delayTime').format(117 * 128 + 127), '1933.2 ms');
  const p = preset.params.find((x) => x.key === 'post3'); P.set(d, 'post', 1); assert.deepEqual([p.dynamic(d).label, p.dynamic(d).format(64)], ['Feedback', '0']); P.set(d, 'post', 0); assert.equal(p.dynamic(d).hidden, true);
});

test('reading: one request, the page and the unit settings filled; no answer is an error', async () => {
  const make = (answer) => { const sim = def.simulate(), subs = new Set(); P.set(sim.state.data, 'gain', 77); U.set(sim.state.unit, 'config', 3); const c = { on: (n, f) => { assert.equal(n, 'midi'); subs.add(f); return () => subs.delete(f); } }; return { subs, api: (o) => ({ ctx: { channel: 0 }, data: o.init(), g: { transport: c }, send: (m) => { assert.deepEqual(m, ASK({ channel: 0 })); if (answer) setTimeout(() => { for (const x of sim.handle(m)) for (const f of subs) f(x); }, 5); } }) }; };
  const m = make(true), d = await preset.fetch(m.api(preset)); assert.equal(P.get(d, 'gain'), 77); assert.equal(nameOf(d), 'Demo'); assert.equal(U.get(await unit.fetch(m.api(unit)), 'config'), 3); assert.equal(m.subs.size, 0);
  await assert.rejects(preset.fetch(make(false).api(preset)), /No answer/);
});

test('translator', () => {
  const d = fill(preset), c = JSON.parse(JSON.stringify(preset.toCommon(d))); assert.deepEqual(preset.fromCommon(c, preset.init()).data, d);
  const s = { model: 1, kind: 'effect', effects: { distortion: { type: 'Overdrive', drive: 0.5, level: 0.7 }, delay: { type: 'Tape echo', time: 0.2, feedback: 0.4, level: 0.5 }, modulation: { type: 'Flanger', rate: 0.3, depth: 0.6, level: 0.4 }, reverb: { type: 'Spring', time: 0.08, level: 0.3 } } };
  const b = preset.toCommon(preset.fromCommon(s, preset.init()).data).effects; assert.deepEqual([b.distortion.type, b.delay.type, b.modulation.type, b.reverb.type], ['Brit Blues', 'Echo', 'Flanger, stereo', 'Medium spring']); assert.ok(Math.abs(b.delay.time - 0.2) < 0.01 && Math.abs(b.modulation.depth - 0.6) < 0.01);
});
