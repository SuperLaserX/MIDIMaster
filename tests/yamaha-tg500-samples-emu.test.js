// Samples of the Yamaha TG500 as WAV files and back, with the unit's own OS 1.20 and a wave memory in the emulator (tools/yamaha/check_tg500_wav.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const url = new URL('../tools/yamaha/check_tg500_wav.mjs', import.meta.url), T = fs.existsSync(url) ? await import(url.href) : null, opts = { skip: T?.haveRoms() ? false : 'no TG500 ROMs or emulator here' };
test('TG500 OS: WAV files become samples with the same words, loop and pitch, and the same files again', opts, async () => { assert.deepEqual(await T.checkWav(), []); });
test('TG500 OS: the pitch of all periods; a stopped transfer and a silent unit', opts, async () => { assert.deepEqual([...await T.checkPitch(), ...await T.checkLimits()], []); });
test('TG500 OS: 64 samples at most, the last words of a module', opts, async () => { assert.deepEqual(await T.checkFull(), []); });
test('TG500 OS: no wave memory, Bulk Protect, other device numbers, two modules', opts, async () => { assert.deepEqual(await T.checkSetup(), []); });
