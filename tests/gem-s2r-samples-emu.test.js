// Samples of the Generalmusic S2R as WAV files and back, with the unit's own MIOS 2.0 and its sample memory in the emulator
// (tools/gem/check_s2r_wav.mjs; its part "limits" with a sample of 100,000 words runs only by hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/gem/check_s2r_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null, opts = { skip: T?.present() ? false : 'no S2R ROMs or emulator here' };
test('S2R OS: WAV files become samples with the same words, loop and rate, and the same files again', opts, async () => { assert.deepEqual(await T.checkWav(), []); });
test('S2R OS: a first word far from the loop, fitted or kept', opts, async () => { assert.deepEqual(await T.checkFirst(), []); });
test('S2R OS: stopped transfers and a message on the display harm no other sample', opts, async () => { assert.deepEqual(await T.checkStops(), []); });
test('S2R OS: a sample saved with a sound comes back with that sound', opts, async () => { assert.deepEqual(await T.checkSound(), []); });
test('S2R OS: another channel, and the page not open', opts, async () => { assert.deepEqual(await T.checkSetup(), []); });
