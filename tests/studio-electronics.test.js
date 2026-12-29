// Studio Electronics SE-1X, ATC-1, Omega 8, Code: the controller lists against the documents, "?" for unknown settings, the translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { UNITS } from '../js/devices/defs/studio-electronics-common.js';
import { readParam } from '../js/core/model/memmap.js';
import { checkPage, checkDemo, ccs as all, param } from './helpers/cc-unknown.js';

const IDS = Object.keys(UNITS), ctx = { channel: 4, settings: {} }, FOLDER = 're/docs_found/Studio Electronics/';
const defs = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, (await import(`../js/devices/defs/${id}.js`)).default])));
const ccs = (id) => all(UNITS[id].rows);

test('the lists: every controller once, as printed', () => {
  const omega = [...Array(10).keys()].map((i) => i + 54).concat(70, 71, 72, 73, 74, 84, 85, 86, 87, 88, 89, 90, 98, 99, ...[...Array(17).keys()].map((i) => i + 102));
  assert.deepEqual(ccs('studio-electronics-omega-8'), omega);
  assert.deepEqual(ccs('studio-electronics-code'), [...omega.filter((c) => c !== 117), 75, 76, 77, 78, 79, 80, 81].sort((a, b) => a - b));
  for (const id of IDS) assert.equal(new Set(ccs(id)).size, ccs(id).length, id);
});
for (const [id, file] of [['studio-electronics-atc-1', 'ATC-1'], ['studio-electronics-se-1x', 'SE-1X']]) {
  const at = `${FOLDER}${file}/midi-guide.csv`;
  test(`${file}: the public list`, { skip: !fs.existsSync(at) }, () => {
    const list = fs.readFileSync(at, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => Number(/,(\d+),,0,127,/.exec(l)?.[1])).filter(Number.isFinite);
    assert.ok(list.length > 30); assert.deepEqual(list.filter((c) => !ccs(id).includes(c)), []); if (file === 'ATC-1') assert.deepEqual(ccs(id).filter((c) => !list.includes(c)), []);
  });
}

test('"?", both directions, exact translation, generator', () => { for (const id of IDS) { checkPage(defs[id].objects[0]); checkDemo(defs[id]); } });

test('a switch reads Off below 64 and On from 64', () => {
  const [o] = defs['studio-electronics-code'].objects, tri = param(o, 'o1.tri'); let b = o.receive([0xb4, 55, 64], o.init(), ctx); assert.equal(readParam(b, tri), 127); b = o.receive([0xb4, 55, 63], b, ctx); assert.equal(readParam(b, tri), 0); assert.deepEqual(tri.send(0, ctx, b), [[0xb4, 55, 0]]);
});

test('translator', () => {
  const s = { model: 1, kind: 'patch', name: 'Test', voice: { portamento: { on: false } }, osc: [{ on: true, wave: 'pulse', pulseWidth: 0.25, level: 1 }, { on: true, wave: 'saw', level: 0.5, coarse: 7 }], mix: { balance: 0 }, filter: { type: 'lpf', cutoff: 0.5, resonance: 0.3, envDepth: 0.4, env: { attack: 0, decay: 0.3, sustain: 0.6, release: 0.2 } }, amp: { level: 1, env: { attack: 0.1, decay: 0.2, sustain: 0.7, release: 0.3 } }, lfo: [{ wave: 'square', rate: 0.6 }] };
  const near = (x, y) => assert.ok(Math.abs(x - y) < 0.01, `${x} ${y}`);
  for (const id of IDS) {
    const [o] = defs[id].objects, { data, report } = o.fromCommon(s, o.init()), b = o.toCommon(data); assert.ok(report.dropped.some((x) => /tuning/.test(x)));
    assert.deepEqual([b.osc[0].wave, b.osc[1].wave, b.osc[1].on], ['pulse', 'saw', true]); near(b.osc[0].pulseWidth, 0.25); near(b.osc[1].level, 0.5); near(b.filter.cutoff, 0.5); near(b.filter.env.sustain, 0.6); near(b.amp.env.attack, 0.1); near(b.lfo[0].rate, 0.6); near(b.filter.envDepth, 0.4);
  }
});
