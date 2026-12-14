// The SuperNova has no audio input wave (its OS 4.1 turns one into Saw when a program arrives, queue row 60): a program
// translated to it gets Saw there, reported; the Nova keeps its audio inputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as TR from '../js/devices/defs/novation-supernova2-translate.js';

test('a shared sound with an audio input wave: Saw on the SuperNova, kept on the Nova', () => {
  const c = TR.programToCommon(new Uint8Array(374));
  delete c.extra;
  c.osc[0].wave = 'input:1';
  const sn = TR.sn1ProgramFromCommon(c, new Uint8Array(286), 'novation-supernova');
  assert.equal(sn.data[22], 1);
  assert.ok(sn.report.approximated.some((t) => /Osc 1 wave: Audio input \(1\) → Saw/.test(t)));
  const nova = TR.sn1ProgramFromCommon(c, new Uint8Array(286), 'novation-nova');
  assert.equal(nova.data[22], 2);
});

test('a SuperNova II program with audio inputs into a SuperNova: each becomes Saw', () => {
  const p = new Uint8Array(374);
  p[22] = 2; // osc 1: Audio input (1)
  p[56] = 13; // osc 2: Audio input (2)
  const r = TR.sn1ProgramFromCommon(TR.programToCommon(p), new Uint8Array(286), 'novation-supernova');
  assert.equal(r.data[22], 1);
  assert.equal(r.data[56], 11);
  assert.equal(r.report.approximated.length, 2);
});
