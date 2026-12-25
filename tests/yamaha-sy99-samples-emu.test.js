// Samples of the Yamaha SY99 as WAV files and back, with the unit's own OS 1.57 and its sample memory in the emulator
// (tools/yamaha/check_sy99_wav.mjs; its part "end" with a sound of the whole memory runs only by hand).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/yamaha/check_sy99_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null, opts = { skip: T?.haveRoms() ? false : 'no SY99 ROMs or emulator here' };
test('SY99 OS: WAV files become samples with the same words, loop and pitch, and the same files again', opts, async () => { assert.deepEqual(await T.checkWav(), []); });
test('SY99 OS: the pitch of all periods', opts, async () => { assert.deepEqual(await T.checkPitch(), []); });
test('SY99 OS: 99 samples at most', opts, async () => { assert.deepEqual(await T.checkEnd({ long: false }), []); });
for (const c of ['at the header', 'on the way', 'silent']) test(`SY99 OS: a stopped transfer harms no other sample: ${c}`, opts, async () => { assert.deepEqual(await T.checkStops([c]), []); });
