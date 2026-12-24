// Disks from WAV files in the emulated EPS, EPS-M, EPS-16 PLUS and ASR-10: their own OSes load the instruments, play them and save them
// again (tools/ensoniq/eps/check_disk.mjs). Skipped without the ROMs and OS disks.
import test from 'node:test';
import { existsSync } from 'node:fs';

const file = new URL('../tools/ensoniq/eps/check_disk.mjs', import.meta.url), tool = existsSync(file) ? await import(file) : null;
for (const u of ['eps', 'epsm', 'eps16', 'asr10']) for (const what of ['same', 'changed']) test(`${u}: ${what === 'same' ? 'unchanged files' : 'other lengths, loops and rates'}`, { skip: !tool?.ready(u) && 'no ROM or OS disk here' }, async () => { await tool.checkDisk(u, what); });
