// The EPS-16 PLUS editor's own messages through the unit's own OS in an emulator (tools/ensoniq/eps/): needs the images under re/
// (git-ignored); skipped without them. Two processes at a time, about 80 seconds. By hand: node tools/ensoniq/asr/check_editor.mjs eps16 <part> ...
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)), tool = path('tools/ensoniq/asr/check_editor.mjs');
const fw = ['eps16rom.bin', 'eps16os.img'].every((f) => existsSync(path(`re/ensoniq/smp/fw/${f}`))) && existsSync(tool), shown = existsSync(path('re/ensoniq/smp/e16/h/env1.json'));
const run = (part) => new Promise((done, fail) => {
  const p = spawn(process.execPath, [tool, 'eps16', part]), out = { stdout: '', stderr: '' }, stop = () => p.kill();
  for (const k of ['stdout', 'stderr']) p[k].on('data', (x) => { out[k] += x; });
  process.once('exit', stop); p.on('error', fail); p.on('close', () => { process.off('exit', stop); done(out); });
});

describe('EPS-16 PLUS', { skip: !fw && 'no firmware here', concurrency: 2 }, () => {
  for (const [name, part, least, harvest] of [ // the longest first, so that both processes end together
    ['the display shows what the editor sent', 'shown', 560],
    ['the pitch table open on the unit: every key, the display\'s texts, what lies beside it, the refusals', 'opentable', 6800],
    ['the display has the editor\'s text for every value', 'texts', 12900, true],
    ['the complete dump and every sound of it stored back', 'dump', 5200],
    ['its first effects, sent as the page does it, with values at both ends and the unit on its effect pages', 'effect:0-7', 426], ['the other effects', 'effect:7-13', 415],
    ['the effects\' values as the display showed them', 'fxtexts', 1200, true],
    ['another instrument, layer and wavesample; names, zones, places, a layer that the patch leaves out', 'places', 6400],
    ['blocks while the unit loads a part of its OS; on a command page', 'loading', 1000],
    ['every setting of a wavesample', 'wave', 2700], ['of a layer', 'layer', 1300], ['of an instrument', 'instrument', 4300], ['of the tracks', 'tracks', 150], ['of the system and the sequencer', 'system', 270],
  ]) test(name, { skip: harvest && !shown && 'no harvest here' }, async () => {
    const { stdout, stderr } = await run(part), m = /: (\d+) compared, (\d+) differ/.exec(stdout);
    if (process.env.SHOW_CHECKS) console.log(stdout);
    assert.ok(m, stderr); assert.ok(+m[1] >= least && +m[2] === 0, stdout);
  });
});
