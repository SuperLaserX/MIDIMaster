// Arturia MatrixBrute: the controller list against the maker's manual, "?" for unknown settings, both directions, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { ROWS } from '../js/devices/defs/arturia-matrixbrute.js';
import { readParam } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';
import { checkPage, checkDemo, ccs, param } from './helpers/cc-unknown.js';

const [o] = def.objects, ctx = { channel: 4, settings: {} }, { table, presetName } = def._test, MANUAL = 're/docs_found/Arturia/MatrixBrute/manual-2.0.txt', LIST = 're/docs_found/Arturia/MatrixBrute/midi-guide.csv';

test('every controller once, none that is a channel message', () => { const c = ccs(ROWS); assert.equal(new Set(c).size, c.length); assert.ok(c.every((x) => x > 0 && x < 120)); });
test('the numbers printed in the manual', { skip: !fs.existsSync(MANUAL) }, () => {
  const t = fs.readFileSync(MANUAL, 'utf8'), part = t.slice(t.lastIndexOf('7.1. MIDI Continuous Controller Assignments'), t.lastIndexOf('7.2. MIDI Control Center settings'));
  const printed = [...part.matchAll(/^.*?\S\s{2,}(\d+)\s+7-bit/gm)].map((m) => Number(m[1]));
  assert.equal(printed.length, 80); // 10 stands for Sawtooth and, by mistake, for the Metalizer; 3 and 4 for a pedal and a macro knob
  const own = ccs(ROWS); assert.deepEqual([...new Set(printed)].filter((c) => !own.includes(c)), [64]); // the sustain pedal is no setting
  assert.deepEqual(own.filter((c) => !printed.includes(c)), [70]);
});
test('the public list has the same numbers', { skip: !fs.existsSync(LIST) }, () => {
  const list = fs.readFileSync(LIST, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => Number(/,(\d+),,0,127,/.exec(l)[1]));
  assert.deepEqual([...new Set(list)].filter((c) => c !== 64).sort((a, b) => a - b), ccs(ROWS));
});
test('"?", both directions, exact translation, generator', () => { checkPage(o); checkDemo(def); });
test('a change goes out on its channel; the middle reads 0', () => {
  const d = o.init(), p = param(o, 'l.env'), sent = [];
  assert.equal(change(o, p, 74, d, ctx, (m) => sent.push(m)), true); assert.deepEqual(sent, [[0xb4, 26, 74]]); assert.equal(readParam(d, p), 74);
  assert.equal(p.format(64), '0'); assert.equal(p.format(74), '+10'); assert.equal(p.parse('-4'), 60);
});
test('preset names', () => assert.deepEqual([0, 15, 16, 127].map(presetName), ['A01', 'A16', 'B01', 'H16']));
test('translator: the loudest wave counts, both filters get the sound', () => {
  const d = table.plain(); table.set(d, 'o1.saw', 20); table.set(d, 'o1.tri', 90); const c = o.toCommon(d); assert.equal(c.osc[0].wave, 'triangle'); assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  const { data } = o.fromCommon({ model: 1, kind: 'patch', name: 'T', osc: [{ on: true, wave: 'pulse', level: 1, pulseWidth: 0.25 }], filter: { cutoff: 0.5, resonance: 0.25, envDepth: -0.5 }, amp: { env: { attack: 0.5 } } }, o.init());
  for (const k of ['s', 'l']) { assert.equal(table.value(data, `${k}.cutoff`), 64); assert.equal(table.value(data, `${k}.env`), 33); } assert.equal(table.value(data, 'o1.square'), 127); assert.equal(table.value(data, 'o1.saw'), 0); assert.equal(table.value(data, 'e2.a'), 64);
});
