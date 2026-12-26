// The SP-404MKII editor against the plain half of the unit's own operating system 5.52, run in an emulator (tools/roland/sp404mk2/
// run.py, about 20 s): the effects that controller 83 selects, the knobs of each effect, their first values and the text on the
// screen for every value of a controller. Skipped where the image or Python with unicorn is not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EFFECTS, SELECT, textOf } from '../js/devices/defs/roland-sp404mk2-data.js';

const at = (f) => fileURLToPath(new URL(`../${f}`, import.meta.url)), tool = at('tools/roland/sp404mk2/run.py'), image = at('re/roland/sp404mk2/SP404MKII_APP1.bin');
const here = fs.existsSync(tool) && fs.existsSync(image) && spawnSync('python', ['-c', 'import unicorn']).status === 0;
/** The unit's text as the page writes it: "20[Hz]" is "20 Hz". */
const page = (s) => { const m = /^(.*?)\[(.*)\]$/.exec(s); return !m ? s : /^(FLAT|OFF)$/.test(m[1]) ? m[1] : `${m[1]} ${{ Years: 'years', Bar: 'bar', msec: 'ms' }[m[2]] ?? m[2]}`; };

test('effects, knobs, first values and every text', { skip: here ? false : 'the operating system or the emulator is not here' }, () => {
  const r = spawnSync('python', [tool, image], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 120000 }); assert.equal(r.status, 0, r.stderr?.slice(-400)); const { lists, effects, looper } = JSON.parse(r.stdout); let n = 0;
  assert.deepEqual(SELECT.bus12.slice(6), lists.bus.slice(5)); assert.deepEqual(SELECT.bus34, lists.bus34); assert.deepEqual(SELECT.input, lists.input); assert.deepEqual(SELECT.bus12.slice(0, 6), [0, null, null, null, null, null]);
  for (const id of new Set(Object.values(SELECT).flat().filter(Boolean))) for (let k = 0; k < 6; k++) {
    const ours = EFFECTS[id][k + 1], x = effects[id][k]; assert.equal(!!ours, !!x, `${EFFECTS[id][0]} ${k + 1}`); if (!x) continue;
    assert.equal(ours[0], x.name); const off = Math.min(...x.raw.map((v) => Math.abs(v - x.first))); assert.equal(Math.abs(x.raw[ours[1]] - x.first), off, `${EFFECTS[id][0]} ${x.name}: first value`); assert.equal(ours[3] !== undefined, !!x.on);
    for (let v = 0; v < 128; v++) { assert.equal(textOf(ours[2], v), page(x.text[v]), `${EFFECTS[id][0]} ${x.name} ${v}`); n++; if (x.on) { assert.equal(textOf(ours[3], v), page(x.on[v])); n++; } }
  }
  assert.equal(n, 31232);
  // controller 85 does what [EXIT] pressed four times does (the same five calls), only on channel 1 with 127 while the looper is open; nothing of the delete
  assert.deepEqual(looper, { open: [0, 1, 2, 3, 4], closed: [], 'channel 2': [], 'value 0': [], 'value 126': [] });
});
