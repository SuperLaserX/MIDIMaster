// Sounds of the Dynacord ADD-one as WAV files and back, with the unit's own OS 2.22 and a RAM board in the emulator (tools/dynacord/check_addone_wav.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/dynacord/check_addone_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null, opts = { skip: T?.present() ? false : 'no Dynacord firmware here' };
test('ADD-one OS: a WAV file becomes the same words in RAM and the same file again; other files, rates, a full memory', opts, async () => { assert.deepEqual(await T.checkWav(), []); });
test('ADD-one OS: 24 sounds at most, a stopped transfer, SOUND TYPE on DECAYING, no RAM board', opts, async () => { assert.deepEqual(await T.checkLimits(), []); });
