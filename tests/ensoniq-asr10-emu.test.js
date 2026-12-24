// The ASR-10 editor's own messages through the unit's own OS 3.53 in an emulator (tools/ensoniq/asr/): needs the ROM under re/
// (git-ignored) and the maker's OS disk; skipped without them. Two processes at a time, some three minutes. By hand:
// node tools/ensoniq/asr/check_editor.mjs <part> ...
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)), tool = path('tools/ensoniq/asr/check_editor.mjs');
const fw = existsSync(path('re/ensoniq/smp/fw/asr10rom.bin')) && existsSync('Z:/firmwares/Ensoniq/ASR-10 OS/ASR-10 OS v353.img') && existsSync(tool);
const shown = existsSync(path('re/ensoniq/smp/asr/h/env1.json')) && existsSync(path('re/ensoniq/smp/asr/h/fx24.json'));
const run = (part) => new Promise((done, fail) => {
  const p = spawn(process.execPath, [tool, part]), out = { stdout: '', stderr: '' }, stop = () => p.kill();
  for (const k of ['stdout', 'stderr']) p[k].on('data', (x) => { out[k] += x; });
  process.once('exit', stop); p.on('error', fail); p.on('close', () => { process.off('exit', stop); done(out); });
});

describe('ASR-10 3.53', { skip: !fw && 'no firmware here', concurrency: 2 }, () => {
  for (const [name, part, least, harvest] of [ // the longest first, so that both processes end together
    ['the display shows what the editor sent', 'shown', 590],
    ['ROM effects 1-27 go there and back as the bank effect', 'effect:0-27', 1500],
    ['ROM effects 28-54 go there and back as the bank effect', 'effect:27-54', 1500],
    ['the complete dump and every sound of it stored back', 'dump', 5200],
    ['another instrument, layer and wavesample; names, zones, places, a layer that the patch leaves out', 'places', 6400],
    ['the display has the editor\'s text for every value', 'texts', 13500, true],
    ['pitch tables: every key, the display\'s texts, what lies beside them, the choice of a layer', 'table', 6800],
    ['every setting of a wavesample', 'wave', 2700], ['of a layer', 'layer', 1300], ['of an instrument', 'instrument', 4300], ['of the tracks', 'tracks', 150], ['of the system and the sequencer', 'system', 240],
    ['the effects\' names and values as the display showed them', 'fxtexts', 6100, true],
    ['the sounds of the maker\'s OS disk lie in the editor\'s ranges', 'disk', 10800],
  ]) test(name, { skip: harvest && !shown && 'no harvest here' }, async () => {
    const { stdout, stderr } = await run(part), m = /: (\d+) compared, (\d+) differ/.exec(stdout);
    if (process.env.SHOW_CHECKS) console.log(stdout);
    assert.ok(m, stderr); assert.ok(+m[1] >= least && +m[2] === 0, stdout);
  });
});
