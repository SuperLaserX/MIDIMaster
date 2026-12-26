// Bank keys of a slot list are numbers on most devices and texts on some ('int', 'pre'). A select gives texts only, so the
// views must take the key from the bank list and not turn the text into a number (NaN: a list without names, a store
// to no bank).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../js/devices/generic/views/', import.meta.url);

test('no view turns the text of a bank select into a number', () => {
  const bad = [];
  for (const f of readdirSync(DIR).filter((n) => n.endsWith('.js'))) {
    readFileSync(new URL(f, DIR), 'utf8').split('\n').forEach((l, i) => {
      if (/Number\(\s*(c\.bank|bankSel|bank)\.value\s*\)/.test(l)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
