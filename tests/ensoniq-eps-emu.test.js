// The EPS and EPS-M editors' own messages through the unit's own OS in an emulator (tools/ensoniq/eps/): needs the images under re/
// (git-ignored); skipped without them. Two processes at a time, about 80 seconds. By hand: node tools/ensoniq/asr/check_editor.mjs eps|epsm <part> ...
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (x) => fileURLToPath(new URL(`../${x}`, import.meta.url)), tool = path('tools/ensoniq/asr/check_editor.mjs');
const has = (...l) => l.every((f) => existsSync(path(`re/ensoniq/smp/fw/${f}`))) && existsSync(tool), shown = existsSync(path('re/ensoniq/smp/eps/h/env1.json'));
const run = (unit, part) => new Promise((done, fail) => {
  const p = spawn(process.execPath, [tool, unit, part]), out = { stdout: '', stderr: '' }, stop = () => p.kill();
  for (const k of ['stdout', 'stderr']) p[k].on('data', (x) => { out[k] += x; });
  process.once('exit', stop); p.on('error', fail); p.on('close', () => { process.off('exit', stop); done(out); });
});

const PARTS = [ // the longest first, so that both processes end together
  ['the pitch table open on the unit: every key, the display\'s texts, what lies beside it, the refusals', 'opentable', 6800],
  ['the display shows what the editor sent', 'shown', 500],
  ['the display has the editor\'s text for every value', 'texts', 11300, 'eps'],
  ['the complete dump and every sound of it stored back', 'dump', 5200],
  ['another instrument, layer and wavesample; names, zones, places, a layer that a patch leaves out', 'places', 6200],
  ['blocks while the unit loads a part of its OS; on a command page', 'loading', 1000],
  ['every setting of a wavesample', 'wave', 2600], ['of a layer', 'layer', 1300], ['of an instrument', 'instrument', 4300], ['of the tracks', 'tracks', 85], ['of the system and the sequencer', 'system', 230],
];
for (const [unit, name, ...files] of [['eps', 'EPS', 'eps24rom.bin', 'eps249.img'], ['epsm', 'EPS-M', 'epsm.bin', 'eps249.img']]) describe(name, { skip: !has(...files) && 'no firmware here', concurrency: 2 }, () => {
  for (const [what, part, least, only] of PARTS) if (!only || only === unit) test(what, { skip: only && !shown && 'no harvest here' }, async () => {
    const { stdout, stderr } = await run(unit, part), m = /: (\d+) compared, (\d+) differ/.exec(stdout);
    if (process.env.SHOW_CHECKS) console.log(stdout);
    assert.ok(m, stderr); assert.ok(+m[1] >= least && +m[2] === 0, stdout);
  });
});
