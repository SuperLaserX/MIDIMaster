// Samples of the ASR-X's Sample files page on a floppy in the emulated unit: its own software 2.67 loads them, saves them again as its
// own files, and those come back from WAV byte for byte. Skipped without re/ensoniq/asrx (the software is not in the repository).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)); const tool = path('tools/ensoniq/asrx/check_wav.mjs');
const skip = !(existsSync(path('re/ensoniq/asrx/fw/asrx267.bin')) && existsSync(tool)) && 'no software here';
const run = (part) => new Promise((done, fail) => { const p = spawn(process.execPath, [tool, part]); let out = ''; const stop = () => p.kill(); for (const k of ['stdout', 'stderr']) p[k].on('data', (x) => { out += x; }); process.once('exit', stop); p.on('error', fail); p.on('close', () => { process.off('exit', stop); done(out); }); });

describe('ASR-X 2.67', { skip, concurrency: 2 }, () => {
  for (const [name, part, n] of [['AIFF files as the page writes them, 1', 'aiff1', 7], ['AIFF files as the page writes them, 2', 'aiff2', 7], ['WAV files on its disk, 1', 'wav1', 7], ['WAV files on its disk, 2', 'wav2', 7], ['it refuses what the page marks', 'limits', 8], ['a saved sound takes its sample by name, at the same length', 'sound', 4]]) test(name, async () => { assert.equal((await run(part)).trim(), `${part}: ${n} checked, 0 differ`); });
});
