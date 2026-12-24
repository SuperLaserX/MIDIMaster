// Samples of the Dynacord ADD-two, ADS and ADS-K as WAV files and back, with the units' own OS 2.00 in the emulator (tools/dynacord/check_wav.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/dynacord/check_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null;
for (const unit of ['addtwo', 'ads', 'adsk']) test(`${unit} OS: a WAV file becomes a sample, is saved with all its settings and makes the same sample again; the wrong page is told`, { skip: T?.present(unit) ? false : 'no Dynacord firmware here' }, async () => {
  assert.deepEqual(await T.checkWav(unit), []);
});
