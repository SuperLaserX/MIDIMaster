// The CX-3 / BX-3 editor against the unit's own system program 2.00 (tools/korg/cx3/check.mjs has the checks). Skips without the image (it stays on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ignoresOthers } from './helpers/korg-wrong-header.js';

const at = new URL('../tools/korg/cx3/check.mjs', import.meta.url), image = new URL('../re/korg/cx3/x/main.bin', import.meta.url), here = fs.existsSync(at) && fs.existsSync(image), C = here ? await import(at) : null, opt = { skip: !here };

test('every setting: its text here is the text on the display', opt, () => { const r = C.texts(6); assert.equal(r.settings, 404); assert.ok(r.values > 3000, JSON.stringify(r)); });
test('programs sent, read back and stored; the wrong bank is refused', opt, async () => { assert.equal(await C.programs(false, 4), 4); assert.equal(await C.programs(true, 4), 4); });
test('programs selected through the program mapper, without it, and without program changes', opt, async () => { assert.equal(await C.selecting(false), 12); });
test('the complete dump and single programs sent back', opt, () => { assert.deepEqual(C.dumps(), [19025, 18732, 300]); });
test('the panel: a controller does to the program here what it does to the sound', opt, () => { assert.ok(C.panel(false, false) > 90); assert.ok(C.panel(true, true) > 90); });
test('drawbars moved here are heard, whatever drawbars were selected on the panel', opt, () => { assert.equal(C.heard(false), 6); });
test('the drawbars selected after power on', opt, () => { assert.deepEqual(C.startup(), [20, undefined, undefined, 20]); });
test('another maker, model or channel in the header is ignored; both models have one identity', opt, async () => {
  await ignoresOthers(C.forHeaders()); assert.deepEqual(C.identity(false), ['f07e000602425b000100010002 00f7'.replace(' ', '')]); assert.deepEqual(C.identity(true), C.identity(false));
});
