// Envelopes of numbered stages: a card with Rate / Time 1-n and Level 1-n draws its envelope (the user, 2026-12-28, V-Synth VC-1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findStages, envelopeShape } from '../js/core/ui/envgraph.js';
import vc1 from '../js/devices/defs/roland-vsynthxt-vc1.js';

const card = (...labels) => labels.map((label) => ({ key: label, label, knob: true }));
const four = (a, b) => [1, 2, 3, 4].flatMap((k) => [`${a} ${k}`, `${b} ${k}`]);

test('Rate 1-4 and Level 1-4 are one envelope, with notes behind the number too', () => {
  const [e, ...more] = findStages('Envelope 2', card('Rate 1', 'Level 1', 'Rate 2', 'Level 2', 'Rate 3', 'Level 3 (held)', 'Rate 4 (release)', 'Level 4', 'Velocity > rate 1'));
  assert.equal(more.length, 0); assert.deepEqual(e.rates, ['Rate 1', 'Rate 2', 'Rate 3', 'Rate 4 (release)']); assert.equal(e.start, 0); assert.equal(e.bipolar, false);
});

test('pitch and pan envelopes run around their centre and start where they end', () => {
  const [p] = findStages('Pitch EG', card('PEG RATE 1', 'PEG RATE 2', 'PEG RATE 3', 'PEG LEVEL 1', 'PEG LEVEL 2', 'PEG LEVEL 3'));
  assert.equal(p.bipolar, true); assert.equal(p.start, 'PEG LEVEL 3');
  assert.equal(findStages('PAN EG', card(...four('PAN EG R', 'PAN EG L').map((x) => x.replace(/ (\d)$/, '$1'))))[0].start, 'PAN EG L4');
});

test('no envelope from offsets, uneven stages, or numbers on a card without one', () => {
  assert.deepEqual(findStages('Pitch offsets', card(...four('Env Time', 'Env Level').map((x) => `${x} Offset`))), []);
  assert.deepEqual(findStages('Envelope', card('Time 1', 'Time 2', 'Time 3', 'Time 4', 'Level 1', 'Level 2', 'Level 3')), []);
  assert.deepEqual(findStages('Delay', card(...four('Time', 'Level'))), []);
});

test('VC-1: every partial has its TVF and TVA envelope, every tone its pitch envelope', () => {
  const o = vc1.objects.find((x) => x.key === 'patch'), data = o.init?.() ?? new Uint8Array(o.size);
  const get = (key) => { const p = o.params.find((x) => x.key === key); return p && { v: data[p.offset], min: p.min, max: p.max, text: '', label: p.label }; };
  let n = 0;
  for (const section of ['u1', 'u2', 'l1', 'l2', 'upper', 'lower']) for (const group of /^[ul]\d/.test(section) ? ['TVF ENV', 'TVA ENV'] : ['P-ENV']) {
    const spec = o.groupInfo[group].envelope(o.params.filter((p) => p.section === section && p.group === group)); assert.ok(spec, `${section} ${group}`);
    const all = [...spec.times, ...spec.levels, spec.start].filter((k) => typeof k === 'string');
    for (const k of all) assert.equal(o.params.find((p) => p.key === k)?.section, section, k);
    assert.equal(spec.times.length, group === 'P-ENV' ? 4 : 5); assert.match(get(spec.levels[spec.sustain]).label, /Sustain/); assert.match(get(spec.levels.at(-1)).label, /End/);
    assert.ok(envelopeShape(spec, get).points.length > spec.times.length); n++;
  }
  assert.equal(n, 10); assert.ok(!o.params.some((p) => /ENV (Time|Level)$/.test(p.group)));
});
