// Samples of the GEM Equinox as WAV files and back, with the sample routines of the unit's own OS in the emulator
// (tools/gem/check_equinox_wav.mjs; its part "limits" runs only by hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/gem/check_equinox_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null, opts = { skip: T?.present() ? false : 'no Equinox OS or emulator here' };
test('Equinox OS: WAV files become samples with the same words, loop and rate, and the same files again, also after an erase', opts, async () => { assert.deepEqual(await T.checkWav(), []); });
test('Equinox OS: stopped transfers and a damaged packet harm no other sample', opts, async () => { assert.deepEqual(await T.checkStops(), []); });
