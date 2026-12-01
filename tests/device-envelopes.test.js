// Envelope graph specs of device cards whose envelopes have more stages than an ADSR (week of 11/30, U21):
// Korg M1 pitch / VDF / VDA EGs, JV-2080 pitch / filter / amplifier envelopes (per tone and per rhythm key).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import m1 from '../js/devices/defs/korg-m1.js';
import jv from '../js/devices/defs/roland-jv2080.js';

const keysOf = (spec) => [...spec.times, ...spec.levels, spec.start].filter((k) => typeof k === 'string');

test('Korg M1: every EG card has a spec whose keys are that card\'s own parameters', () => {
  const o = m1.objects.find((x) => x.key === 'program');
  for (const osc of [1, 2]) for (const eg of ['pitch EG', 'VDF EG', 'VDA EG']) {
    const g = `OSC${osc} ${eg}`;
    const spec = o.groupInfo[g].envelope;
    for (const k of keysOf(spec)) assert.equal(o.params.find((p) => p.key === k)?.group, g, `${g} ${k}`);
  }
  assert.ok(o.groupInfo['OSC1 pitch EG'].envelope.bipolar);
  assert.equal(o.groupInfo['OSC2 VDA EG'].envelope.levels.at(-1), 0, 'the VDA EG releases to silence');
});

test('JV-2080: the envelope specs follow the tone (or key) the card belongs to', () => {
  for (const k of ['patch', 'rhythm']) {
    const o = jv.objects.find((x) => x.key === k);
    for (const sec of o.sections.map((s) => s.key)) for (const g of ['Pitch', 'Filter', 'Amplifier']) {
      const ps = o.params.filter((p) => p.group === g && p.section === sec);
      if (!ps.length) continue;
      const spec = o.groupInfo[g].envelope(ps);
      assert.ok(spec, `${k} ${sec} ${g}`);
      for (const key of keysOf(spec)) assert.ok(ps.some((p) => p.key === key), `${k} ${sec} ${g} ${key}`);
      assert.equal(spec.times.length, 4);
    }
  }
  assert.equal(jv.objects.find((x) => x.key === 'patch').groupInfo.Filter.envelope([]), false, 'a card without the values: no graph');
});
