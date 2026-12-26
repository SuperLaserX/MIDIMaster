// The Z3 editor against the unit's own system program (tools/korg/z3/check.mjs has the checks and a longer run).
// Skips without the image (it stays on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { M } from '../js/devices/defs/korg-z3-params.js';
import fs from 'node:fs';

const at = (f) => new URL(`../tools/korg/z3/${f}`, import.meta.url), here = fs.existsSync(at('board.mjs')) && (await import(at('board.mjs'))).have(), C = here ? await import(at('check.mjs')) : null, opt = { skip: !here };

test('every setting: the unit has it and its chip plays it', opt, async () => { const r = await C.everyValue(16); assert.ok(r.values > 1250 && r.heard > 400, JSON.stringify(r)); });
test('the LFO settings in any order', opt, () => { C.lfo(60); });
test('reading, playing and storing in every mode of the unit', opt, async () => { for (const m of Object.keys(C.MODES)) assert.ok(await C.inMode(m, 2) > 15, m); });
test('the complete dump and single items sent back: its memory byte for byte', opt, async () => { assert.deepEqual(await C.dumps(), [12806, 11014, 70]); });
test('programs selected over MIDI and on the panel', opt, async () => { assert.equal(await C.selecting(32), 4); C.panel(); });
test('a whole program arrives whole, the channel of string 6 too', opt, () => { assert.equal(C.channels(10), 0); });
test('another maker, model or channel in the header is ignored', opt, async () => { const x = C.open(), c = x.ctx; await ignoresOthers({ write: M.sound(c, C.anySound()), request: M.requestSound(c), send: (m) => x.u.midi(m) }); });
