// The ASR-X editor's own messages through the unit's own software 2.67 in an emulator (tools/ensoniq/asrx/): needs the firmware image
// under re/ (git-ignored); skipped without it. Two processes at a time, some five minutes; the full run: node tools/ensoniq/asrx/check_editor.mjs
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)), tool = path('tools/ensoniq/asrx/check_editor.mjs');
const skip = !(existsSync(path('re/ensoniq/asrx/fw/asrx267.bin')) && existsSync(tool)) && 'no firmware here';
const run = (part) => new Promise((done, fail) => {
  const p = spawn(process.execPath, [tool, part]), out = { stdout: '', stderr: '' }, stop = () => p.kill();
  for (const k of ['stdout', 'stderr']) p[k].on('data', (x) => { out[k] += x; });
  process.once('exit', stop); p.on('error', fail); p.on('close', () => { process.off('exit', stop); done(out); });
});

describe('ASR-X 2.67', { skip, concurrency: 2 }, () => {
  for (const [name, part, least] of [ // the longest first, so that both processes end together
    ['the display shows the insert effects 1-10 as the editor does', 'effects:0-9', 2337],
    ['the display shows the insert effects 11-20 as the editor does', 'effects:10-19', 2193],
    ['the display shows the insert effects 21-30 as the editor does', 'effects:20-29', 2985],
    ['the display shows the insert effects 31-40 as the editor does', 'effects:30-39', 3174],
    ['every byte of a sound comes back as the editor sent it', 'bytes', 1254],
    ['the voice chip follows every setting of a layer', 'layers', 360],
    ['the display shows every setting of a track as the editor does', 'tracks', 460],
    ['first settings of effects and reverbs', 'first', 80],
    ['stored sounds and kits, program changes, ROM names', 'places', 340],
    ['the display shows the system as the editor does', 'system', 360],
    ['drum kit', 'kit', 560],
    ['global reverb', 'reverb', 120],
    ['ranges and texts are those of the unit\'s own parameter tables', 'tables', 2100],
  ]) test(name, async () => {
    const { stdout, stderr } = await run(part), m = /(\d+) checks, (\d+) differ/.exec(stdout);
    if (process.env.SHOW_CHECKS) console.log(stdout);
    assert.ok(m, stderr);
    assert.ok(+m[1] >= least && +m[2] === 0, stdout);
    const left = /not followed in this sound: (.*)/.exec(stdout);
    if (left) assert.equal(left[1].trim(), 'none');
  });
});
